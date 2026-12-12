//! Construit les assets web de la carte politique d'EU4 (`provinces.png`, `provinces.json`).
//!
//! Port de `tools/eu4/export_map_assets.py`, sans Python ni Pillow :
//!
//! ```text
//! map/provinces.bmp   -> <out>/provinces.png   (id de province par pixel : R + 256 * G)
//! map/definition.csv  -> <out>/provinces.json  (couleur -> id, type, centroïde)
//! map/default.map     -> <out>/provinces.json  (provinces de mer et de lacs)
//! ```

use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::Path;

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ExtendedColorType, ImageEncoder, ImageReader};

/// Les ids de province tiennent sur 16 bits (R + 256 * G).
const ID_SPACE: usize = 1 << 16;
/// La couleur empaquetée `r << 16 | g << 8 | b` tient sur 24 bits.
const COLOUR_SPACE: usize = 1 << 24;

/// Caractères 0x80..=0x9F de Windows-1252 (les autres octets correspondent à latin-1).
/// Les cinq positions non définies (0x81, 0x8D, 0x8F, 0x90, 0x9D) deviennent U+FFFD,
/// comme avec `errors="replace"` en Python.
const CP1252_HIGH: [char; 32] = [
    '\u{20AC}', '\u{FFFD}', '\u{201A}', '\u{0192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}',
    '\u{02C6}', '\u{2030}', '\u{0160}', '\u{2039}', '\u{0152}', '\u{FFFD}', '\u{017D}', '\u{FFFD}',
    '\u{FFFD}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{02DC}', '\u{2122}', '\u{0161}', '\u{203A}', '\u{0153}', '\u{FFFD}', '\u{017E}', '\u{0178}',
];

/// Construit les assets de la carte EU4.
/// `game_data_dir` est le dossier d'installation d'EU4 ; les fichiers sont écrits dans `out_dir`
/// (créé si besoin).
pub fn export(game_data_dir: &Path, out_dir: &Path, log: &mut dyn FnMut(String)) -> Result<(), String> {
    if !game_data_dir.is_dir() {
        return Err(format!(
            "Dossier d'installation d'EU4 introuvable : {}",
            game_data_dir.display()
        ));
    }
    let map_dir = game_data_dir.join("map");
    let bmp_path = map_dir.join("provinces.bmp");
    let definition_path = map_dir.join("definition.csv");
    let default_map_path = map_dir.join("default.map");

    let missing: Vec<String> = [&bmp_path, &definition_path, &default_map_path]
        .iter()
        .filter(|path| !path.is_file())
        .map(|path| path.display().to_string())
        .collect();
    if !missing.is_empty() {
        return Err(format!("Fichier EU4 introuvable : {}", missing.join(", ")));
    }

    fs::create_dir_all(out_dir)
        .map_err(|e| format!("Impossible de créer le dossier {} : {e}", out_dir.display()))?;

    log("Carte EU4 : lecture de definition.csv et default.map".to_string());
    let colours = parse_definitions(&read_cp1252(&definition_path)?);
    let kinds = parse_default_map(&read_cp1252(&default_map_path)?);
    log(format!(
        "Carte EU4 : {} couleurs, {} provinces de mer et de lacs",
        colours.len(),
        kinds.len()
    ));

    log("Carte EU4 : lecture de provinces.bmp…".to_string());
    let (ids, width, height) = build_province_ids(&bmp_path, &colours)?;
    if width == 0 || height == 0 {
        return Err(format!("Image vide : {}", bmp_path.display()));
    }
    let known = ids.iter().filter(|&&id| id != 0).count();
    log(format!(
        "Carte EU4 : provinces.bmp {width}x{height}, {known} pixels de couleur de province connue"
    ));

    log("Carte EU4 : calcul des centroïdes et des types".to_string());
    let mut counts = vec![0u64; ID_SPACE];
    let mut sum_x = vec![0f64; ID_SPACE];
    let mut sum_y = vec![0f64; ID_SPACE];
    for (row, line) in ids.chunks_exact(width).enumerate() {
        // +0.5 place le centroïde au centre du pixel.
        let y = row as f64 + 0.5;
        for (col, &id) in line.iter().enumerate() {
            let id = id as usize;
            counts[id] += 1;
            sum_x[id] += col as f64 + 0.5;
            sum_y[id] += y;
        }
    }

    let mut entries: Vec<String> = Vec::new();
    let mut kind_counts: HashMap<&'static str, usize> = HashMap::new();
    // Ordre croissant des ids, sans l'id 0 (couleurs inconnues).
    for pid in 1..ID_SPACE {
        let n = counts[pid];
        if n == 0 {
            continue;
        }
        let kind = kinds.get(&(pid as u32)).copied().unwrap_or("land");
        let x = format!("{:.1}", sum_x[pid] / n as f64);
        let y = format!("{:.1}", sum_y[pid] / n as f64);
        entries.push(format!("\"{pid}\":{{\"kind\":\"{kind}\",\"x\":{x},\"y\":{y}}}"));
        *kind_counts.entry(kind).or_insert(0) += 1;
    }
    drop(counts);
    drop(sum_x);
    drop(sum_y);

    log("Carte EU4 : écriture de provinces.png et provinces.json".to_string());
    // R + 256 * G est l'id de province, B est inutilisé, alpha est opaque.
    let mut rgba = Vec::with_capacity(ids.len() * 4);
    for &id in &ids {
        rgba.extend_from_slice(&[(id & 0xff) as u8, (id >> 8) as u8, 0, 255]);
    }
    drop(ids);

    let png_path = out_dir.join("provinces.png");
    let file = File::create(&png_path)
        .map_err(|e| format!("Impossible de créer {} : {e}", png_path.display()))?;
    PngEncoder::new_with_quality(BufWriter::new(file), CompressionType::Best, FilterType::Adaptive)
        .write_image(&rgba, width as u32, height as u32, ExtendedColorType::Rgba8)
        .map_err(|e| format!("Écriture de {} impossible : {e}", png_path.display()))?;
    drop(rgba);

    // Même structure et même ordre de clés que le script Python (width, height, provinces).
    let json = format!(
        "{{\"width\":{width},\"height\":{height},\"provinces\":{{{}}}}}",
        entries.join(",")
    );
    let json_path = out_dir.join("provinces.json");
    fs::write(&json_path, json)
        .map_err(|e| format!("Écriture de {} impossible : {e}", json_path.display()))?;

    let total: usize = kind_counts.values().sum();
    log(format!("Carte EU4 : {total} provinces"));
    let mut kind_names: Vec<&&str> = kind_counts.keys().collect();
    kind_names.sort();
    for kind in kind_names {
        log(format!("  {kind} : {}", kind_counts[*kind]));
    }
    log(format!(
        "Carte EU4 : fichiers écrits {} et {}",
        png_path.display(),
        json_path.display()
    ));
    Ok(())
}

/// Lit un fichier de données EU4 (Windows-1252).
fn read_cp1252(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Impossible de lire {} : {e}", path.display()))?;
    Ok(decode_cp1252(&bytes))
}

fn decode_cp1252(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&b| match b {
            0x80..=0x9F => CP1252_HIGH[(b - 0x80) as usize],
            _ => b as char,
        })
        .collect()
}

/// Équivalent de `int(text)` pour les champs de definition.csv (espaces tolérés).
fn parse_int(field: &str) -> Option<i64> {
    field.trim().parse::<i64>().ok()
}

/// Lit definition.csv : `province;red;green;blue;name;x`.
/// Renvoie `couleur empaquetée (r << 16 | g << 8 | b) -> id`. L'en-tête et les lignes mal formées
/// sont ignorées ; si deux provinces partagent une couleur, la première gagne.
fn parse_definitions(text: &str) -> HashMap<u32, u16> {
    let mut colours = HashMap::new();
    for line in text.replace("\r\n", "\n").replace('\r', "\n").split('\n') {
        let fields: Vec<&str> = line.split(';').collect();
        if fields.len() < 4 {
            continue;
        }
        let Some(pid) = parse_int(fields[0]) else {
            continue;
        };
        let (Some(r), Some(g), Some(b)) = (parse_int(fields[1]), parse_int(fields[2]), parse_int(fields[3]))
        else {
            continue;
        };
        if !(0..ID_SPACE as i64).contains(&pid) || [r, g, b].iter().any(|v| !(0..=255).contains(v)) {
            continue;
        }
        let key = ((r as u32) << 16) | ((g as u32) << 8) | b as u32;
        colours.entry(key).or_insert(pid as u16);
    }
    colours
}

/// Mappe le nom d'un bloc de default.map vers le type de province écrit dans provinces.json.
fn water_kind(block: &str) -> Option<&'static str> {
    match block {
        "sea_starts" => Some("sea"),
        "lakes" => Some("lake"),
        _ => None,
    }
}

fn is_word(c: char) -> bool {
    c == '_' || c.is_alphanumeric()
}

/// Lit default.map et renvoie `id -> type` pour les provinces de mer et de lacs.
/// Équivalent de `(\w+)\s*=\s*\{([^{}]*)\}` appliqué après suppression des commentaires `#`.
fn parse_default_map(text: &str) -> HashMap<u32, &'static str> {
    // Commentaires retirés ligne à ligne, puis lignes rejointes pour que les blocs puissent
    // s'étendre sur plusieurs lignes.
    let stripped = text
        .split(|c: char| matches!(c, '\n' | '\r' | '\x0b' | '\x0c' | '\x1c' | '\x1d' | '\x1e'))
        .map(|line| line.split('#').next().unwrap_or(""))
        .collect::<Vec<_>>()
        .join("\n");
    let chars: Vec<char> = stripped.chars().collect();

    let mut kinds = HashMap::new();
    for open in 0..chars.len() {
        if chars[open] != '{' {
            continue;
        }
        // Le contenu va jusqu'à la prochaine accolade, qui doit être une '}' (pas de '{' imbriqué).
        let Some(rel) = chars[open + 1..].iter().position(|&c| c == '{' || c == '}') else {
            continue;
        };
        let close = open + 1 + rel;
        if chars[close] != '}' {
            continue;
        }
        // Avant '{' : espaces, '=', espaces, puis le nom du bloc.
        let mut pos = open;
        while pos > 0 && chars[pos - 1].is_whitespace() {
            pos -= 1;
        }
        if pos == 0 || chars[pos - 1] != '=' {
            continue;
        }
        pos -= 1;
        while pos > 0 && chars[pos - 1].is_whitespace() {
            pos -= 1;
        }
        let name_end = pos;
        while pos > 0 && is_word(chars[pos - 1]) {
            pos -= 1;
        }
        if pos == name_end {
            continue;
        }
        let name: String = chars[pos..name_end].iter().collect();
        let Some(kind) = water_kind(&name) else {
            continue;
        };
        let content: String = chars[open + 1..close].iter().collect();
        for digits in content.split(|c: char| !c.is_ascii_digit()).filter(|d| !d.is_empty()) {
            // Un nombre trop grand ne peut pas être un id de province : il est ignoré.
            if let Ok(n) = digits.parse::<u32>() {
                kinds.insert(n, kind);
            }
        }
    }
    kinds
}

/// Décode provinces.bmp et renvoie l'id de province de chaque pixel (ligne par ligne),
/// avec la largeur et la hauteur de l'image.
fn build_province_ids(bmp_path: &Path, colours: &HashMap<u32, u16>) -> Result<(Vec<u16>, usize, usize), String> {
    let image = ImageReader::open(bmp_path)
        .map_err(|e| format!("Impossible d'ouvrir {} : {e}", bmp_path.display()))?
        .decode()
        .map_err(|e| format!("Impossible de décoder {} : {e}", bmp_path.display()))?;
    let rgb = image.into_rgb8();
    let (width, height) = (rgb.width() as usize, rgb.height() as usize);

    // Table couleur -> id dense : 2^24 entrées u16 (32 Mo). Les couleurs inconnues restent à 0.
    let mut lut = vec![0u16; COLOUR_SPACE];
    for (&key, &pid) in colours {
        lut[key as usize] = pid;
    }
    let ids: Vec<u16> = rgb
        .as_raw()
        .chunks_exact(3)
        .map(|px| lut[((px[0] as usize) << 16) | ((px[1] as usize) << 8) | px[2] as usize])
        .collect();
    Ok((ids, width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_definitions_skips_bad_lines_and_keeps_first_colour() {
        let text = "province;red;green;blue;name;x\r\n\
                    1;10;20;30;Stockholm;x\n\
                    2;10;20;30;Duplicate;x\n\
                    bad line\n\
                    3;300;0;0;OutOfRange;x\n\
                    4;1;2;3;Four;x\n";
        let colours = parse_definitions(text);
        assert_eq!(colours.len(), 2);
        assert_eq!(colours.get(&((10u32 << 16) | (20 << 8) | 30)), Some(&1));
        assert_eq!(colours.get(&((1u32 << 16) | (2 << 8) | 3)), Some(&4));
    }
}
