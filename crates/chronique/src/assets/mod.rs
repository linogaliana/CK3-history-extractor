//! Image assets generated from the game files (replaces the Python scripts in tools/).

pub mod dds;
pub mod ck3_coa;
pub mod ck3_map;
pub mod eu4_flags;
pub mod eu4_map;

use std::fs;
use std::path::Path;

use image::imageops::{self, FilterType};
use image::{Rgba, Rgba32FImage, RgbaImage};

use crate::game::Game;

/// Resizes an RGBA image like Pillow's `Image.resize(..., LANCZOS)` on an RGBA image:
/// the filter runs on premultiplied alpha, then colours are divided back by alpha.
///
/// Filtering straight (non-premultiplied) RGBA lets the colour of fully
/// transparent pixels bleed into the visible edges.
pub fn resize_rgba_like_pillow(img: &RgbaImage, width: u32, height: u32) -> RgbaImage {
    if img.width() == width && img.height() == height {
        return img.clone();
    }

    let mut premult = Rgba32FImage::new(img.width(), img.height());
    for (x, y, p) in img.enumerate_pixels() {
        let a = p[3] as f32 / 255.0;
        let r = p[0] as f32 / 255.0 * a;
        let g = p[1] as f32 / 255.0 * a;
        let b = p[2] as f32 / 255.0 * a;
        premult.put_pixel(x, y, Rgba([r, g, b, a]));
    }

    let resized = imageops::resize(&premult, width, height, FilterType::Lanczos3);

    let mut out = RgbaImage::new(width, height);
    for (x, y, p) in resized.enumerate_pixels() {
        let a = p[3].clamp(0.0, 1.0);
        let alpha8 = (a * 255.0).round() as u8;
        if alpha8 == 0 {
            out.put_pixel(x, y, Rgba([0, 0, 0, 0]));
            continue;
        }
        let unpremult = |c: f32| ((c / a).clamp(0.0, 1.0) * 255.0).round() as u8;
        out.put_pixel(
            x,
            y,
            Rgba([unpremult(p[0]), unpremult(p[1]), unpremult(p[2]), alpha8]),
        );
    }
    out
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transparent_colour_does_not_bleed_into_visible_edges() {
        // Left half opaque red, right half fully transparent blue.
        let mut img = RgbaImage::new(4, 4);
        for y in 0..4 {
            for x in 0..4 {
                let px = if x < 2 {
                    Rgba([255, 0, 0, 255])
                } else {
                    Rgba([0, 0, 255, 0])
                };
                img.put_pixel(x, y, px);
            }
        }

        let out = resize_rgba_like_pillow(&img, 2, 2);
        assert_eq!((out.width(), out.height()), (2, 2));

        for (x, y, p) in out.enumerate_pixels() {
            if p[3] > 0 {
                assert!(
                    p[2] <= 10,
                    "pixel ({x}, {y}) = {:?} leaks transparent blue into a visible pixel",
                    p.0
                );
            }
        }

        for y in 0..2 {
            let p = out.get_pixel(0, y);
            assert!(p[3] > 0, "left column pixel ({y}) should stay visible");
            assert!(
                p[0] > p[2],
                "left column pixel ({y}) = {:?} should be red-dominant",
                p.0
            );
        }
    }
}
