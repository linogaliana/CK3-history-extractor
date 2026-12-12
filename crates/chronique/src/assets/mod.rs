//! Image assets generated from the game files (replaces the Python scripts in tools/).

pub mod dds;
pub mod ck3_coa;
pub mod ck3_map;
pub mod eu4_flags;
pub mod eu4_map;

use std::fs;
use std::path::Path;

use crate::game::Game;

/// Generates every image asset of `game` from the game files into `out_root`
/// (CK3: out_root/coa, out_root/map ; EU4: out_root/eu4map, out_root/eu4flags).
///
/// `game_data_dir` is the game install folder (CK3: its `game` subfolder).
/// Returns the first error, prefixed with the name of the failing asset.
pub fn generate(
    game: Game,
    game_data_dir: &Path,
    out_root: &Path,
    log: &mut dyn FnMut(String),
) -> Result<(), String> {
    fs::create_dir_all(out_root)
        .map_err(|e| format!("création du dossier {} impossible : {e}", out_root.display()))?;

    match game {
        Game::Ck3 => {
            ck3_coa::export(game_data_dir, &out_root.join("coa"), log)
                .map_err(|e| format!("Blasons : {e}"))?;
            ck3_map::export(game_data_dir, &out_root.join("map"), log)
                .map_err(|e| format!("Carte CK3 : {e}"))?;
        }
        Game::Eu4 => {
            eu4_map::export(game_data_dir, &out_root.join("eu4map"), log)
                .map_err(|e| format!("Carte EU4 : {e}"))?;
            eu4_flags::export(game_data_dir, &out_root.join("eu4flags"), log)
                .map_err(|e| format!("Drapeaux EU4 : {e}"))?;
        }
    }
    Ok(())
}
