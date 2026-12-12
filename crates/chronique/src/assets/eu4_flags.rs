//! EU4 country flag icons: TGA flags converted to 128 x 128 PNG files.
//!
//! Rust port of `tools/eu4/export_flags.py`:
//!
//! ```text
//! <game>/gfx/flags/<TAG>.tga -> <out>/<TAG>.png   (RGBA, 128 x 128)
//! written tags               -> <out>/index.json  (sorted JSON array of tags)
//! ```

use std::fs;
use std::path::{Path, PathBuf};

use image::imageops::{self, FilterType};

/// Width and height of the generated icons.
const ICON_SIZE: u32 = 128;

/// Converts every TGA flag of the EU4 install folder to a PNG icon and writes
/// `index.json` listing the tags (sorted) that have a flag.
///
/// `game_data_dir` is the EU4 install folder and `out_dir` the destination
/// folder (created if missing). Flags that cannot be read are reported through
/// `log` and skipped. Returns an error when the game or flags folder is missing
/// or when the output cannot be written.
pub fn export(
    game_data_dir: &Path,
    out_dir: &Path,
    log: &mut dyn FnMut(String),
) -> Result<(), String> {
    if !game_data_dir.is_dir() {
        return Err(format!(
            "dossier du jeu introuvable : {}",
            game_data_dir.display()
        ));
    }
    let flags_dir = game_data_dir.join("gfx").join("flags");
    if !flags_dir.is_dir() {
        return Err(format!(
            "dossier des drapeaux introuvable : {}",
            flags_dir.display()
        ));
    }

    fs::create_dir_all(out_dir)
        .map_err(|e| format!("création du dossier {} impossible : {e}", out_dir.display()))?;

    let sources = list_tga(&flags_dir)?;
    let mut tags: Vec<String> = Vec::new();
    for src in &sources {
        let tag = match src.file_stem().and_then(|s| s.to_str()) {
            Some(t) => t.to_string(),
            None => continue,
        };
        let dst = out_dir.join(format!("{tag}.png"));
        match convert_one(src, &dst) {
            Ok(()) => tags.push(tag),
            Err(e) => {
                let file_name = src
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                log(format!("  avertissement : {file_name} ignoré : {e}"));
            }
        }
    }
    tags.sort();

    let index_path = out_dir.join("index.json");
    let json = serde_json::to_string(&tags).map_err(|e| e.to_string())?;
    fs::write(&index_path, json)
        .map_err(|e| format!("écriture de {} impossible : {e}", index_path.display()))?;

    log(format!(
        "Drapeaux : {} drapeaux écrits dans {}",
        tags.len(),
        out_dir.display()
    ));
    log(format!("index : {}", index_path.display()));
    Ok(())
}

/// Lists the `.tga` files of a folder (extension matched case-insensitively),
/// sorted by file name.
fn list_tga(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("lecture du dossier {} impossible : {e}", dir.display()))?;
    let mut files = Vec::new();
    for entry in entries {
        let path = entry
            .map_err(|e| format!("lecture du dossier {} impossible : {e}", dir.display()))?
            .path();
        let is_tga = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase() == "tga")
            .unwrap_or(false);
        if is_tga && path.is_file() {
            files.push(path);
        }
    }
    files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    Ok(files)
}

/// Reads one TGA flag, resizes it to `ICON_SIZE` square and writes a PNG.
fn convert_one(src: &Path, dst: &Path) -> Result<(), String> {
    let rgba = image::open(src).map_err(|e| e.to_string())?.to_rgba8();
    let icon = imageops::resize(&rgba, ICON_SIZE, ICON_SIZE, FilterType::Lanczos3);
    icon.save(dst).map_err(|e| e.to_string())
}
