//! CK3 coat of arms textures: DDS patterns and emblems converted to PNG.
//!
//! Rust port of `tools/ck3/export_coa_textures.py`. Sources (inside the game
//! folder) and outputs (inside `out_dir`):
//!
//! ```text
//! gfx/coat_of_arms/patterns/*.dds        -> <out>/patterns/<stem>.png
//! gfx/coat_of_arms/colored_emblems/*.dds -> <out>/emblems/<stem>.png
//! ```

use std::fs;
use std::path::{Path, PathBuf};

use image::imageops::{self, FilterType};

use super::dds::decode_dds;

/// Maximum width and height of the PNG files (`--size` default of the script).
const SIZE: u32 = 256;

/// Log a progress line every this many files.
const PROGRESS_EVERY: usize = 100;

/// Game sub-folder -> output sub-folder.
const FOLDERS: [(&str, &str); 2] = [("patterns", "patterns"), ("colored_emblems", "emblems")];

/// Converts every coat of arms DDS texture of the CK3 `game` folder to PNG.
///
/// `game_data_dir` is the CK3 `game` folder and `out_dir` the destination
/// root (`patterns/` and `emblems/` are created inside it). Returns an error
/// only when a source folder is missing or cannot be listed; unreadable
/// textures are reported through `log` and skipped. Always regenerates.
pub fn export(
    game_data_dir: &Path,
    out_dir: &Path,
    log: &mut dyn FnMut(String),
) -> Result<(), String> {
    let coa_dir = game_data_dir.join("gfx").join("coat_of_arms");
    for &(game_folder, _) in FOLDERS.iter() {
        let src = coa_dir.join(game_folder);
        if !src.is_dir() {
            return Err(format!("dossier introuvable : {}", src.display()));
        }
    }

    let mut processed = 0usize;
    let mut total_ok = 0usize;
    let mut total_failed = 0usize;
    for &(game_folder, out_folder) in FOLDERS.iter() {
        let src_dir = coa_dir.join(game_folder);
        let dst_dir = out_dir.join(out_folder);
        let sources = list_dds(&src_dir)?;
        let mut ok = 0usize;
        let mut failed = 0usize;

        for src in &sources {
            processed += 1;
            let file_name = src
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let stem = src
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let dst = dst_dir.join(format!("{stem}.png"));

            match convert_one(src, &dst) {
                Ok(()) => ok += 1,
                Err(e) => {
                    failed += 1;
                    log(format!("avertissement : conversion impossible de {file_name} : {e}"));
                }
            }
            if processed % PROGRESS_EVERY == 0 {
                log(format!("{processed} fichiers traités..."));
            }
        }

        log(format!("{out_folder} : {ok} converties, {failed} en échec"));
        total_ok += ok;
        total_failed += failed;
    }

    log(format!(
        "Blasons : {total_ok} images converties, {total_failed} en échec"
    ));
    Ok(())
}

/// Lists the `.dds` files of a folder, sorted by file name.
fn list_dds(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| format!("lecture du dossier {} impossible : {e}", dir.display()))?;
    let mut files = Vec::new();
    for entry in entries {
        let path = entry
            .map_err(|e| format!("lecture du dossier {} impossible : {e}", dir.display()))?
            .path();
        let is_dds = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase() == "dds")
            .unwrap_or(false);
        if is_dds && path.is_file() {
            files.push(path);
        }
    }
    files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    Ok(files)
}

/// Decodes one DDS texture, resizes it if needed and writes it as PNG.
fn convert_one(src: &Path, dst: &Path) -> Result<(), String> {
    let bytes = fs::read(src).map_err(|e| e.to_string())?;
    let img = decode_dds(&bytes)?;
    let img = if img.width() > SIZE || img.height() > SIZE {
        imageops::resize(&img, SIZE, SIZE, FilterType::Lanczos3)
    } else {
        img
    };
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    img.save(dst).map_err(|e| e.to_string())
}
