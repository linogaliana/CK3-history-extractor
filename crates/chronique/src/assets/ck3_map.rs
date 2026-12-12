//! Port of `tools/ck3/export_map_assets.py`: builds the CK3 map assets
//! (`provinces.png`, `provinces.json`, `terrain.jpg`) from the game files.
//!
//! The grid is fixed to the script's defaults: 4608 x 2304 output pixels,
//! sampled from the 9216 x 4608 source files (factor 2).

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::Path;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilter, PngEncoder};
use image::imageops::{self, FilterType};
use image::{DynamicImage, ExtendedColorType, ImageEncoder};

use crate::assets::dds::decode_dds;

const SOURCE_WIDTH: usize = 9216; // width of map_data/provinces.png and rivers.png
const SOURCE_HEIGHT: usize = SOURCE_WIDTH / 2;
const OUT_WIDTH: usize = 4608; // script default: --width
const OUT_HEIGHT: usize = OUT_WIDTH / 2;
const ID_SPACE: usize = 1 << 16; // province ids fit in 16 bits
const COLOUR_SPACE: usize = 1 << 24; // packed r<<16 | g<<8 | b
const JPEG_QUALITY: u8 = 85;

const WATER_COLOR: [f32; 3] = [43.0, 74.0, 94.0]; // 0x2B 0x4A 0x5E
const RIVER_COLOR: [f32; 3] = [61.0, 110.0, 140.0]; // 0x3D 0x6E 0x8C
const WATER_BLEND: f32 = 0.75;
const RIVER_MAX_INDEX: u8 = 254; // palette indices below this are river pixels
const HILLSHADE_Z: f32 = 60.0;
const LIGHT_AZIMUTH: f64 = 315.0; // compass degrees: light from the north-west
const LIGHT_ALTITUDE: f64 = 45.0; // degrees above the horizon

const BOM: [u8; 3] = [0xEF, 0xBB, 0xBF];

/// Builds the CK3 map assets (provinces.png, provinces.json, terrain.jpg) from the game files.
/// `game_data_dir` is the CK3 `game` folder; files are written into `out_dir` (created if missing).
pub fn export(game_data_dir: &Path, out_dir: &Path, log: &mut dyn FnMut(String)) -> Result<(), String> {
    if !game_data_dir.is_dir() {
        return Err(format!("dossier du jeu introuvable : {}", game_data_dir.display()));
    }
    let map_dir = game_data_dir.join("map_data");
    let colormap_path = game_data_dir.join("gfx").join("map").join("terrain").join("colormap.dds");
    let required = [
        map_dir.join("definition.csv"),
        map_dir.join("default.map"),
        map_dir.join("provinces.png"),
        map_dir.join("rivers.png"),
        map_dir.join("heightmap.png"),
        colormap_path.clone(),
    ];
    let missing: Vec<String> = required
        .iter()
        .filter(|p| !p.is_file())
        .map(|p| format!("fichier introuvable : {}", p.display()))
        .collect();
    if !missing.is_empty() {
        return Err(missing.join("; "));
    }

    let factor = SOURCE_WIDTH / OUT_WIDTH;
    fs::create_dir_all(out_dir)
        .map_err(|e| format!("impossible de créer {} : {e}", out_dir.display()))?;
    log(format!(
        "Carte CK3 : {} -> {} ({}x{})",
        game_data_dir.display(),
        out_dir.display(),
        OUT_WIDTH,
        OUT_HEIGHT
    ));

    log("Carte CK3 : lecture de definition.csv et default.map…".to_string());
    let (colours, names) = parse_definitions(&map_dir.join("definition.csv"))?;
    let kinds = parse_default_map(&map_dir.join("default.map"))?;
    log(format!("  {} couleurs, {} provinces classées", colours.len(), kinds.len()));

    log("Carte CK3 : lecture de provinces.png…".to_string());
    let (ids, ids_w, ids_h) = build_province_ids(&map_dir.join("provinces.png"), &colours, factor, log)?;
    drop(colours);
    if ids_w != OUT_WIDTH || ids_h != OUT_HEIGHT {
        return Err(format!(
            "la carte des provinces fait {ids_w}x{ids_h} après sous-échantillonnage, attendu {OUT_WIDTH}x{OUT_HEIGHT}"
        ));
    }

    log("Carte CK3 : centroïdes et provinces.json…".to_string());
    // Pixel counts and coordinate sums per id; +0.5 puts the centroid at the pixel centre.
    let mut counts = vec![0u32; ID_SPACE];
    let mut sum_x = vec![0f64; ID_SPACE];
    let mut sum_y = vec![0f64; ID_SPACE];
    for (i, &pid) in ids.iter().enumerate() {
        let p = pid as usize;
        counts[p] += 1;
        sum_x[p] += (i % ids_w) as f64 + 0.5;
        sum_y[p] += (i / ids_w) as f64 + 0.5;
    }

    // Same layout as json.dump(..., separators=(",", ":")): ids in ascending order,
    // coordinates rounded to one decimal (round-half-even on the exact binary value, as Python's round()).
    let mut json = format!("{{\"width\":{OUT_WIDTH},\"height\":{OUT_HEIGHT},\"provinces\":{{");
    let mut kind_counts: BTreeMap<&str, usize> = BTreeMap::new();
    let mut province_count = 0usize;
    for pid in 1..ID_SPACE {
        let n = counts[pid];
        if n == 0 {
            continue;
        }
        let kind = kinds.get(&(pid as u16)).copied().unwrap_or("land");
        let name = names.get(&(pid as u16)).map(String::as_str).unwrap_or("");
        let x = fmt_float(sum_x[pid] / n as f64);
        let y = fmt_float(sum_y[pid] / n as f64);
        if province_count > 0 {
            json.push(',');
        }
        json.push_str(&format!(
            "\"{pid}\":{{\"name\":{},\"kind\":{},\"x\":{x},\"y\":{y}}}",
            json_string(name),
            json_string(kind)
        ));
        *kind_counts.entry(kind).or_insert(0) += 1;
        province_count += 1;
    }
    json.push_str("}}");
    drop(counts);
    drop(sum_x);
    drop(sum_y);

    let provinces_json = out_dir.join("provinces.json");
    fs::write(&provinces_json, json.as_bytes())
        .map_err(|e| format!("impossible d'écrire {} : {e}", provinces_json.display()))?;
    log(format!("  {province_count} provinces écrites"));

    log("Carte CK3 : écriture de provinces.png…".to_string());
    write_provinces_png(&out_dir.join("provinces.png"), &ids)?;

    log("Carte CK3 : eaux et rivières…".to_string());
    let mut water_lut = vec![false; ID_SPACE];
    for (&pid, &kind) in &kinds {
        if kind == "sea" || kind == "lake" {
            water_lut[pid as usize] = true;
        }
    }
    let water_mask: Vec<bool> = ids.iter().map(|&id| water_lut[id as usize]).collect();
    drop(water_lut);
    drop(ids);
    drop(kinds);
    drop(names);
    let river_mask = read_river_mask(&map_dir.join("rivers.png"), factor, log)?;

    log("Carte CK3 : lecture de heightmap.png…".to_string());
    let height_map = load_heightmap(&map_dir.join("heightmap.png"), OUT_WIDTH, OUT_HEIGHT)?;

    log("Carte CK3 : fond de terrain (colormap.dds, relief)…".to_string());
    let terrain = build_terrain(
        &colormap_path,
        &height_map,
        &water_mask,
        &river_mask,
        OUT_WIDTH,
        OUT_HEIGHT,
    )?;
    drop(height_map);
    drop(water_mask);
    drop(river_mask);

    log("Carte CK3 : écriture de terrain.jpg…".to_string());
    write_terrain_jpg(&out_dir.join("terrain.jpg"), &terrain)?;

    log("Carte CK3 : terminé. Provinces par type :".to_string());
    for (kind, n) in &kind_counts {
        log(format!("  {kind}: {n}"));
    }
    Ok(())
}

fn read_bytes(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| format!("impossible de lire {} : {e}", path.display()))
}

fn open_image(path: &Path) -> Result<DynamicImage, String> {
    image::open(path).map_err(|e| format!("impossible de lire {} : {e}", path.display()))
}

/// Text files: UTF-8 (with or without BOM), else Latin-1 (each byte is one char).
fn read_text(path: &Path) -> Result<String, String> {
    let raw = read_bytes(path)?;
    let body = raw.strip_prefix(&BOM[..]).unwrap_or(&raw);
    match std::str::from_utf8(body) {
        Ok(text) => Ok(text.to_string()),
        Err(_) => Ok(raw.iter().map(|&b| b as char).collect()),
    }
}

/// Line splitting with the same separators as Python's str.splitlines().
/// Empty pieces (from "\r\n") are harmless for the callers below.
fn split_lines(text: &str) -> impl Iterator<Item = &str> {
    text.split(|c: char| {
        matches!(
            c,
            '\n' | '\r' | '\u{0b}' | '\u{0c}' | '\u{1c}' | '\u{1d}' | '\u{1e}' | '\u{85}' | '\u{2028}' | '\u{2029}'
        )
    })
}

/// Returns ({packed rgb: id}, {id: name}) from definition.csv.
/// Lines are `id;r;g;b;name;x;`. Malformed lines are skipped; the first id for a colour wins.
fn parse_definitions(path: &Path) -> Result<(HashMap<u32, u16>, HashMap<u16, String>), String> {
    let text = read_text(path)?;
    let mut colours: HashMap<u32, u16> = HashMap::new();
    let mut names: HashMap<u16, String> = HashMap::new();
    for line in split_lines(&text) {
        let fields: Vec<&str> = line.split(';').collect();
        if fields.len() < 5 {
            continue;
        }
        let Ok(pid) = fields[0].trim().parse::<i64>() else { continue };
        let mut rgb = [0i64; 3];
        let mut valid = true;
        for k in 0..3 {
            match fields[k + 1].trim().parse::<i64>() {
                Ok(v) => rgb[k] = v,
                Err(_) => valid = false,
            }
        }
        if !valid || !(0..ID_SPACE as i64).contains(&pid) || rgb.iter().any(|v| !(0..=255).contains(v)) {
            continue;
        }
        let key = ((rgb[0] as u32) << 16) | ((rgb[1] as u32) << 8) | rgb[2] as u32;
        colours.entry(key).or_insert(pid as u16);
        names.insert(pid as u16, fields[4].trim().to_string());
    }
    Ok((colours, names))
}

/// Returns {id: kind} for the province classes listed in default.map.
fn parse_default_map(path: &Path) -> Result<HashMap<u16, &'static str>, String> {
    Ok(parse_default_map_text(&read_text(path)?))
}

fn kind_for_class(class: &str) -> Option<&'static str> {
    match class.to_lowercase().as_str() {
        "sea_zones" | "impassable_seas" => Some("sea"),
        "lakes" => Some("lake"),
        "impassable_mountains" => Some("impassable"),
        "river_provinces" => Some("river"),
        _ => None,
    }
}

fn is_word(c: char) -> bool {
    c == '_' || c.is_alphanumeric()
}

fn skip_ws(chars: &[char], mut j: usize) -> usize {
    while j < chars.len() && chars[j].is_whitespace() {
        j += 1;
    }
    j
}

fn matches_ci(chars: &[char], keyword: &str) -> bool {
    keyword
        .chars()
        .enumerate()
        .all(|(k, c)| chars.get(k).is_some_and(|x| x.eq_ignore_ascii_case(&c)))
}

/// Integers in `-?\d+` form, in order of appearance.
fn parse_ints(body: &str) -> Vec<i64> {
    let bytes = body.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let neg = bytes[i] == b'-' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit();
        let start = if neg { i + 1 } else { i };
        if bytes.get(start).is_some_and(|c| c.is_ascii_digit()) {
            let mut j = start;
            while j < bytes.len() && bytes[j].is_ascii_digit() {
                j += 1;
            }
            if let Ok(v) = body[start..j].parse::<i64>() {
                out.push(if neg { -v } else { v });
            }
            i = j;
        } else {
            i += 1;
        }
    }
    out
}

/// Parses the text of default.map. Comments (`#`) are stripped line by line and the lines
/// are joined so that blocks may span several lines. Matches `name = RANGE|LIST { ... }`
/// blocks, like the script's regex `(\w+)\s*=\s*(RANGE|LIST)\s*\{([^}]*)\}` (case-insensitive).
fn parse_default_map_text(text: &str) -> HashMap<u16, &'static str> {
    let joined: String = split_lines(text)
        .map(|line| line.split_once('#').map_or(line, |(code, _)| code))
        .collect::<Vec<_>>()
        .join("\n");
    let chars: Vec<char> = joined.chars().collect();
    let n = chars.len();
    let mut kinds = HashMap::new();
    let mut i = 0;
    while i < n {
        if !is_word(chars[i]) {
            i += 1;
            continue;
        }
        let mut j = i;
        while j < n && is_word(chars[j]) {
            j += 1;
        }
        let class: String = chars[i..j].iter().collect();
        j = skip_ws(&chars, j);
        if chars.get(j) != Some(&'=') {
            i += 1;
            continue;
        }
        j = skip_ws(&chars, j + 1);
        let is_range = if matches_ci(&chars[j..], "RANGE") {
            j += 5;
            true
        } else if matches_ci(&chars[j..], "LIST") {
            j += 4;
            false
        } else {
            i += 1;
            continue;
        };
        j = skip_ws(&chars, j);
        if chars.get(j) != Some(&'{') {
            i += 1;
            continue;
        }
        let body_start = j + 1;
        let Some(close) = chars[body_start..].iter().position(|&c| c == '}') else {
            break; // no closing brace left: no later match is possible either
        };
        let body: String = chars[body_start..body_start + close].iter().collect();
        // The whole match is consumed, even when the class is not one we keep (as with finditer).
        i = body_start + close + 1;

        let Some(kind) = kind_for_class(&class) else { continue };
        let numbers = parse_ints(&body);
        if is_range {
            // Pairs (a, b) inclusive, as range(a, b + 1). Clamped to the id space.
            for k in (0..numbers.len().saturating_sub(1)).step_by(2) {
                let lo = numbers[k].max(0);
                let hi = numbers[k + 1].min(ID_SPACE as i64 - 1);
                for pid in lo..=hi {
                    kinds.insert(pid as u16, kind);
                }
            }
        } else {
            for &pid in &numbers {
                if (0..ID_SPACE as i64).contains(&pid) {
                    kinds.insert(pid as u16, kind);
                }
            }
        }
    }
    kinds
}

/// Province id raster (u16) of provinces.png, sampled every `factor` pixels from (0, 0)
/// like `ids[::factor, ::factor]`. Returns (ids, width, height) of the sampled raster.
/// Colours missing from definition.csv map to id 0.
fn build_province_ids(
    provinces_png: &Path,
    colours: &HashMap<u32, u16>,
    factor: usize,
    log: &mut dyn FnMut(String),
) -> Result<(Vec<u16>, usize, usize), String> {
    let img = open_image(provinces_png)?.into_rgb8();
    let (src_w, src_h) = (img.width() as usize, img.height() as usize);
    log(format!("  provinces.png : {src_w}x{src_h}"));

    // Dense colour -> id table (2^24 entries, 32 MB). Unknown colours stay 0.
    let mut lut = vec![0u16; COLOUR_SPACE];
    for (&key, &pid) in colours {
        lut[key as usize] = pid;
    }

    let out_w = src_w.div_ceil(factor);
    let out_h = src_h.div_ceil(factor);
    let raw = img.as_raw();
    let stride = src_w * 3;
    let mut ids = Vec::with_capacity(out_w * out_h);
    for oy in 0..out_h {
        let row = &raw[oy * factor * stride..(oy * factor + 1) * stride];
        for ox in 0..out_w {
            let p = &row[ox * factor * 3..ox * factor * 3 + 3];
            let key = ((p[0] as usize) << 16) | ((p[1] as usize) << 8) | p[2] as usize;
            ids.push(lut[key]);
        }
    }
    Ok((ids, out_w, out_h))
}

/// Writes provinces.png: RGB8, id = R + 256 * G (B = 0), as the front-end expects.
fn write_provinces_png(path: &Path, ids: &[u16]) -> Result<(), String> {
    let mut buf = vec![0u8; ids.len() * 3];
    for (px, &id) in buf.chunks_exact_mut(3).zip(ids) {
        px[0] = (id & 0xFF) as u8;
        px[1] = (id >> 8) as u8;
    }
    let file = File::create(path).map_err(|e| format!("impossible d'écrire {} : {e}", path.display()))?;
    PngEncoder::new_with_quality(BufWriter::new(file), CompressionType::Best, PngFilter::Adaptive)
        .write_image(&buf, OUT_WIDTH as u32, OUT_HEIGHT as u32, ExtendedColorType::Rgb8)
        .map_err(|e| format!("encodage de {} impossible : {e}", path.display()))
}

fn write_terrain_jpg(path: &Path, rgb: &[u8]) -> Result<(), String> {
    let file = File::create(path).map_err(|e| format!("impossible d'écrire {} : {e}", path.display()))?;
    JpegEncoder::new_with_quality(BufWriter::new(file), JPEG_QUALITY)
        .write_image(rgb, OUT_WIDTH as u32, OUT_HEIGHT as u32, ExtendedColorType::Rgb8)
        .map_err(|e| format!("encodage de {} impossible : {e}", path.display()))
}

/// Round to one decimal (Python's round(x, 1)) and print like Python's float repr:
/// integers keep a ".0" suffix.
fn fmt_float(value: f64) -> String {
    // Rust's precision formatting rounds the exact binary value, half to even, like Python.
    let rounded: f64 = format!("{value:.1}").parse().unwrap_or(value);
    if rounded.fract() == 0.0 {
        format!("{rounded:.1}")
    } else {
        format!("{rounded}")
    }
}

/// JSON string with ensure_ascii=False, as Python's json module writes it.
fn json_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Extracts the PLTE palette of a PNG (RGB triples, in file order).
/// Returns Ok(None) when the image is not a palette image (IHDR colour type != 3, or no PLTE).
fn read_png_palette(bytes: &[u8]) -> Result<Option<Vec<[u8; 3]>>, String> {
    const SIGNATURE: [u8; 8] = [137, 80, 78, 71, 13, 10, 26, 10];
    if !bytes.starts_with(&SIGNATURE) {
        return Err("fichier PNG invalide".to_string());
    }
    let mut pos = 8;
    let mut colour_type = None;
    let mut palette = None;
    while pos + 8 <= bytes.len() {
        let len = u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]]) as usize;
        let kind = &bytes[pos + 4..pos + 8];
        let start = pos + 8;
        let end = start
            .checked_add(len)
            .filter(|&e| e + 4 <= bytes.len())
            .ok_or_else(|| "fichier PNG tronqué".to_string())?;
        let data = &bytes[start..end];
        match kind {
            b"IHDR" if data.len() >= 10 => colour_type = Some(data[9]),
            b"PLTE" => {
                palette = Some(data.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect::<Vec<_>>());
            }
            b"IEND" => break,
            _ => {}
        }
        pos = end + 4; // skip the CRC
    }
    if colour_type != Some(3) {
        return Ok(None);
    }
    Ok(palette.filter(|p| !p.is_empty()))
}

/// River mask from rivers.png, at the output grid: a pixel is river when its palette index
/// is below RIVER_MAX_INDEX. The image is decoded to RGB and each colour is mapped back to its
/// PLTE index. If a colour appears several times in PLTE, the first index wins. Colours not in
/// PLTE count as index 255 (not river).
fn read_river_mask(rivers_png: &Path, factor: usize, log: &mut dyn FnMut(String)) -> Result<Vec<bool>, String> {
    let palette = {
        let bytes = read_bytes(rivers_png)?;
        read_png_palette(&bytes)?
            .ok_or_else(|| format!("rivers.png n'est pas une image à palette : {}", rivers_png.display()))?
    };
    let mut lookup: HashMap<[u8; 3], u8> = HashMap::new();
    for (index, colour) in palette.iter().take(256).enumerate() {
        lookup.entry(*colour).or_insert(index as u8);
    }

    let img = open_image(rivers_png)?.into_rgb8();
    let (w, h) = (img.width() as usize, img.height() as usize);
    if (w, h) != (SOURCE_WIDTH, SOURCE_HEIGHT) {
        return Err(format!(
            "rivers.png fait {w}x{h}, attendu {SOURCE_WIDTH}x{SOURCE_HEIGHT}"
        ));
    }
    let raw = img.as_raw();
    let stride = w * 3;
    let mut hist = [0u64; 256];
    let mut unmatched = 0u64;
    let mut mask = Vec::with_capacity(OUT_WIDTH * OUT_HEIGHT);
    for oy in 0..OUT_HEIGHT {
        let row = &raw[oy * factor * stride..(oy * factor + 1) * stride];
        for ox in 0..OUT_WIDTH {
            let p = &row[ox * factor * 3..ox * factor * 3 + 3];
            let index = match lookup.get(&[p[0], p[1], p[2]]) {
                Some(&index) => index,
                None => {
                    unmatched += 1;
                    255
                }
            };
            hist[index as usize] += 1;
            mask.push(index < RIVER_MAX_INDEX);
        }
    }
    drop(img);

    // Histogram of the six most frequent indices, to check the river threshold.
    let total: u64 = hist.iter().sum();
    let mut ranked: Vec<(usize, u64)> = hist.iter().copied().enumerate().collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    log("  indices de palette les plus fréquentes dans rivers.png :".to_string());
    for (index, count) in ranked.into_iter().take(6) {
        let share = 100.0 * count as f64 / total as f64;
        log(format!("    index {index:3} : {count} pixels ({share:.2}%)"));
    }
    if unmatched > 0 {
        log(format!("  {unmatched} pixels de couleur absente de la palette (ignorés)"));
    }
    let river_pixels = mask.iter().filter(|&&r| r).count();
    log(format!("  pixels de rivière : {river_pixels}"));
    Ok(mask)
}

/// Heightmap as f32 in 0..1, block-averaged to (height, width). Accepts 8-bit and 16-bit
/// greyscale images. Scaling follows the script: the mean is divided by 65535.
fn load_heightmap(path: &Path, width: usize, height: usize) -> Result<Vec<f32>, String> {
    let img = open_image(path)?;
    match &img {
        DynamicImage::ImageLuma8(g) => {
            block_average(g.as_raw(), g.width() as usize, g.height() as usize, width, height, path)
        }
        DynamicImage::ImageLuma16(g) => {
            block_average(g.as_raw(), g.width() as usize, g.height() as usize, width, height, path)
        }
        _ => Err(format!("heightmap is not a greyscale image: {}", path.display())),
    }
}

fn block_average<T: Copy + Into<f32>>(
    src: &[T],
    src_w: usize,
    src_h: usize,
    width: usize,
    height: usize,
    path: &Path,
) -> Result<Vec<f32>, String> {
    let factor = src_w / width;
    if factor == 0 || src_w != width * factor || src_h != height * factor {
        return Err(format!(
            "heightmap de taille {src_w}x{src_h} incompatible avec la grille {width}x{height} : {}",
            path.display()
        ));
    }
    let block = (factor * factor) as f32;
    let mut out = vec![0f32; width * height];
    for y in 0..height {
        let acc = &mut out[y * width..(y + 1) * width];
        for dy in 0..factor {
            let row = &src[(y * factor + dy) * src_w..(y * factor + dy + 1) * src_w];
            for (x, cell) in acc.iter_mut().enumerate() {
                let mut sum = 0f32;
                for dx in 0..factor {
                    let v: f32 = row[x * factor + dx].into();
                    sum += v;
                }
                *cell += sum;
            }
        }
        for cell in acc.iter_mut() {
            *cell = (*cell / block) / 65535.0;
        }
    }
    Ok(out)
}

/// Central differences in the interior and one-sided differences at the edges (spacing 1),
/// as numpy.gradient does. Requires width, height >= 2.
fn gradients(h: &[f32], w: usize, height: usize, x: usize, y: usize) -> (f32, f32) {
    let at = |xx: usize, yy: usize| h[yy * w + xx];
    let gx = if x == 0 {
        at(1, y) - at(0, y)
    } else if x == w - 1 {
        at(w - 1, y) - at(w - 2, y)
    } else {
        (at(x + 1, y) - at(x - 1, y)) / 2.0
    };
    let gy = if y == 0 {
        at(x, 1) - at(x, 0)
    } else if y == height - 1 {
        at(x, height - 1) - at(x, height - 2)
    } else {
        (at(x, y + 1) - at(x, y - 1)) / 2.0
    };
    (gx, gy)
}

/// Terrain background (RGB8, row-major): Lanczos-resized colormap, hillshade, water and rivers.
fn build_terrain(
    colormap_path: &Path,
    height_map: &[f32],
    water_mask: &[bool],
    river_mask: &[bool],
    width: usize,
    height: usize,
) -> Result<Vec<u8>, String> {
    let dds = read_bytes(colormap_path)?;
    let rgba = decode_dds(&dds).map_err(|e| format!("colormap.dds : {e}"))?;
    drop(dds);
    let rgb = DynamicImage::ImageRgba8(rgba).into_rgb8();
    let cmap = imageops::resize(&rgb, width as u32, height as u32, FilterType::Lanczos3);
    drop(rgb);

    // Light direction: zenith from the altitude; compass azimuth -> maths angle.
    let zenith = (90.0 - LIGHT_ALTITUDE).to_radians();
    let cos_zenith = zenith.cos() as f32;
    let sin_zenith = zenith.sin() as f32;
    let azimuth = (90.0 - LIGHT_AZIMUTH).to_radians() as f32;

    let mut out = vec![0u8; width * height * 3];
    for y in 0..height {
        for x in 0..width {
            let i = y * width + x;
            let (grad_east, grad_south) = gradients(height_map, width, height, x, y);
            let d_east = grad_east * HILLSHADE_Z;
            let d_north = -(grad_south * HILLSHADE_Z);
            let slope = d_east.hypot(d_north).atan();
            let aspect = d_north.atan2(d_east);
            let shade = (cos_zenith * slope.cos()
                + sin_zenith * slope.sin() * (azimuth - aspect).cos())
            .clamp(0.0, 1.0);
            let scale = 0.75 + 0.25 * shade;

            let colour = cmap.get_pixel(x as u32, y as u32).0;
            for k in 0..3 {
                let mut v = colour[k] as f32 * scale;
                if water_mask[i] {
                    v = (1.0 - WATER_BLEND) * v + WATER_BLEND * WATER_COLOR[k];
                }
                if river_mask[i] {
                    v = RIVER_COLOR[k];
                }
                out[i * 3 + k] = (v + 0.5).clamp(0.0, 255.0) as u8;
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::{parse_default_map_text, read_png_palette};

    fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        out.extend_from_slice(&[0, 0, 0, 0]); // CRC: not checked by the parser
        out
    }

    /// Minimal 1x1 PNG with the given IHDR colour type and optional PLTE data.
    fn png(colour_type: u8, plte: Option<&[u8]>) -> Vec<u8> {
        let mut bytes = vec![137, 80, 78, 71, 13, 10, 26, 10];
        bytes.extend(chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, colour_type, 0, 0, 0]));
        if let Some(p) = plte {
            bytes.extend(chunk(b"PLTE", p));
        }
        bytes.extend(chunk(b"IEND", &[]));
        bytes
    }

    #[test]
    fn plte_chunk_gives_palette_in_order() {
        let bytes = png(3, Some(&[255, 0, 0, 0, 0, 255]));
        assert_eq!(
            read_png_palette(&bytes).unwrap(),
            Some(vec![[255, 0, 0], [0, 0, 255]])
        );
    }

    #[test]
    fn non_palette_png_is_rejected() {
        assert_eq!(read_png_palette(&png(0, None)).unwrap(), None);
        assert_eq!(read_png_palette(&png(2, Some(&[1, 2, 3]))).unwrap(), None);
        assert_eq!(read_png_palette(&png(3, None)).unwrap(), None);
    }

    #[test]
    fn default_map_ranges_lists_and_comments() {
        let text = "sea_zones = RANGE { 1 3 } # comment\nlakes = LIST { 7 }\nfoo = LIST { 5 }\n";
        let kinds = parse_default_map_text(text);
        assert_eq!(kinds.get(&1), Some(&"sea"));
        assert_eq!(kinds.get(&3), Some(&"sea"));
        assert_eq!(kinds.get(&7), Some(&"lake"));
        assert_eq!(kinds.get(&5), None);
        assert_eq!(kinds.len(), 4);
    }
}
