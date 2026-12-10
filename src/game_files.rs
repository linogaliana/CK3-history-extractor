//! A submodule that reads the dynasty and house definitions from the CK3 game files
//! (`common/dynasties`, `common/dynasty_houses` and `common/named_colors`).
//! Historical dynasties and houses in a save carry only their key (e.g. `100009` or
//! `house_british_isles_briain`), their names live in these files. Dynasty keys are numbers and
//! house keys are identifiers, so both fit in one map.
use crate::types::HashMap;

use std::{fs, path::Path};

/// Reads every `*.txt` file in `<game_path>/common/dynasty_houses/` and `<game_path>/common/dynasties/`
/// and returns key -> (prefix loc key, name loc key). Missing directories are skipped.
pub fn read_house_definitions(game_path: &str) -> HashMap<String, (Option<String>, String)> {
    let mut out = HashMap::default();
    for sub in ["dynasties", "dynasty_houses"] {
        let dir = Path::new(game_path).join("common").join(sub);
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("txt") {
                continue;
            }
            if let Ok(bytes) = fs::read(&path) {
                let raw = String::from_utf8_lossy(&bytes);
                let text = raw.trim_start_matches('\u{feff}');
                parse_house_definitions(text, &mut out);
            }
        }
    }
    out
}

/// Reads every `*.txt` file in `<game_path>/common/named_colors/` and returns name -> `#rrggbb`.
/// Missing directories give an empty map.
pub fn read_named_colors(game_path: &str) -> HashMap<String, String> {
    let mut out = HashMap::default();
    let dir = Path::new(game_path).join("common").join("named_colors");
    let entries = match fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(_) => return out,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("txt") {
            continue;
        }
        if let Ok(bytes) = fs::read(&path) {
            let raw = String::from_utf8_lossy(&bytes);
            let text = raw.trim_start_matches('\u{feff}');
            parse_named_colors(text, &mut out);
        }
    }
    out
}

/// Parses the text of a named colors file into `out`, see [read_named_colors].
/// Blocks of the form `<name> = hsv|hsv360|rgb { a b c }` are read, every other block (e.g. the `colors = { }` wrapper) is entered.
fn parse_named_colors(text: &str, out: &mut HashMap<String, String>) {
    let stripped: String = text
        .lines()
        .map(|line| match line.find('#') {
            Some(i) => &line[..i],
            None => line,
        })
        .collect::<Vec<&str>>()
        .join("\n");
    let mut rest = stripped.as_str();
    while let Some(open) = rest.find('{') {
        let head: Vec<&str> = rest[..open].split_whitespace().collect();
        let after = &rest[open + 1..];
        if let [.., name, "=", kind] = head.as_slice() {
            if matches!(*kind, "hsv" | "hsv360" | "rgb") {
                let close = match after.find('}') {
                    Some(c) => c,
                    None => break,
                };
                if let Some(hex) = parse_color_body(kind, &after[..close]) {
                    out.insert(name.to_string(), hex);
                }
                rest = &after[close + 1..];
                continue;
            }
        }
        rest = after;
    }
}

/// Converts the three numbers of a color block to `#rrggbb`, see [parse_named_colors] for the kinds.
fn parse_color_body(kind: &str, body: &str) -> Option<String> {
    let nums = body
        .split_whitespace()
        .map(|t| t.parse::<f64>().ok())
        .collect::<Option<Vec<f64>>>()?;
    if nums.len() != 3 {
        return None;
    }
    let (a, b, c) = (nums[0], nums[1], nums[2]);
    match kind {
        "hsv" => {
            let (r, g, bl) = hsv_to_rgb(a, b, c);
            Some(rgb_to_hex(r * 255.0, g * 255.0, bl * 255.0))
        }
        "hsv360" => {
            let (r, g, bl) = hsv_to_rgb(a / 360.0, b / 100.0, c / 100.0);
            Some(rgb_to_hex(r * 255.0, g * 255.0, bl * 255.0))
        }
        "rgb" => Some(rgb_to_hex(a, b, c)),
        _ => None,
    }
}

/// Converts hue (0-1, wrapping), saturation (0-1) and value (0-1) to RGB components in 0-1.
fn hsv_to_rgb(h: f64, s: f64, v: f64) -> (f64, f64, f64) {
    let s = s.clamp(0.0, 1.0);
    let v = v.clamp(0.0, 1.0);
    let h = h.rem_euclid(1.0) * 6.0;
    let chroma = v * s;
    let x = chroma * (1.0 - ((h % 2.0) - 1.0).abs());
    let m = v - chroma;
    let (r, g, b) = match h.floor() as u32 % 6 {
        0 => (chroma, x, 0.0),
        1 => (x, chroma, 0.0),
        2 => (0.0, chroma, x),
        3 => (0.0, x, chroma),
        4 => (x, 0.0, chroma),
        _ => (chroma, 0.0, x),
    };
    (r + m, g + m, b + m)
}

/// Formats RGB components in 0-255 as `#rrggbb`, rounding and clamping each component.
fn rgb_to_hex(r: f64, g: f64, b: f64) -> String {
    let channel = |v: f64| v.round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", channel(r), channel(g), channel(b))
}

/// Parses the text of a dynasty house file into `out`, see [read_house_definitions].
/// Only top level blocks are considered, and a block is kept if it has a `name` field.
fn parse_house_definitions(text: &str, out: &mut HashMap<String, (Option<String>, String)>) {
    let mut depth: i32 = 0;
    let mut current_key: Option<String> = None;
    let mut prefix: Option<String> = None;
    let mut name: Option<String> = None;
    for raw_line in text.lines() {
        // strip comments
        let line = match raw_line.find('#') {
            Some(i) => &raw_line[..i],
            None => raw_line,
        };
        let trimmed = line.trim();
        if depth == 0 {
            if let Some(key) = parse_block_start(trimmed) {
                current_key = Some(key);
                prefix = None;
                name = None;
            }
        } else if depth == 1 && current_key.is_some() {
            if let Some(value) = parse_assignment(trimmed, "prefix") {
                prefix = Some(value);
            } else if let Some(value) = parse_assignment(trimmed, "name") {
                name = Some(value);
            }
        }
        for c in line.chars() {
            match c {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        if let (Some(key), Some(n)) = (current_key.take(), name.take()) {
                            out.insert(key, (prefix.take(), n));
                        }
                        current_key = None;
                        prefix = None;
                        name = None;
                    }
                }
                _ => {}
            }
        }
    }
}

/// Returns the identifier of a line of the form `<ident> = {`, if it is one.
fn parse_block_start(line: &str) -> Option<String> {
    let ident_end = line.find(|c: char| c.is_whitespace() || c == '=')?;
    let ident = &line[..ident_end];
    if ident.is_empty() {
        return None;
    }
    let rest = line[ident_end..].trim_start().strip_prefix('=')?.trim_start();
    if rest.starts_with('{') {
        Some(ident.to_owned())
    } else {
        None
    }
}

/// Returns the value of a line of the form `<field> = <value>`, with quotes and whitespace trimmed.
fn parse_assignment(line: &str, field: &str) -> Option<String> {
    let rest = line.strip_prefix(field)?.trim_start();
    let value = rest.strip_prefix('=')?.trim().trim_matches('"').trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_prefix_name_and_skips_comments() {
        let sample = "house_chiny = { # Karling cadets\n\tprefix = \"dynnp_de\"\n\tname = \"dynn_Chiny\"\n\tdynasty = 25061#Karling\n}\nhouse_x = {\n\tname = dynn_X\n}";
        let mut out = HashMap::default();
        parse_house_definitions(sample, &mut out);
        assert_eq!(
            out.get("house_chiny"),
            Some(&(Some("dynnp_de".to_owned()), "dynn_Chiny".to_owned()))
        );
        assert_eq!(out.get("house_x"), Some(&(None, "dynn_X".to_owned())));
    }

    #[test]
    fn parses_numeric_dynasty_keys() {
        let mut out = HashMap::default();
        parse_house_definitions("100009 = {\n\tname = \"dynn_DA_l_gCais\"\n\tculture = \"irish\"\n}\n", &mut out);
        assert_eq!(out.get("100009"), Some(&(None, "dynn_DA_l_gCais".to_owned())));
    }

    #[test]
    fn missing_directory_gives_empty_map() {
        let out = read_house_definitions("this/path/does/not/exist");
        assert!(out.is_empty());
    }

    #[test]
    fn named_colors_hsv() {
        let mut out = HashMap::default();
        parse_named_colors("colors = {\n\twhite = hsv { 0.08 0.02 0.8 }\n}", &mut out);
        assert_eq!(out.get("white"), Some(&"#cccac8".to_owned()));
    }

    #[test]
    fn named_colors_hsv360() {
        let mut out = HashMap::default();
        parse_named_colors("colors = {\n\tbrown = hsv360 { 021 074 045 }\n}", &mut out);
        assert_eq!(out.get("brown"), Some(&"#733c1e".to_owned()));
    }

    #[test]
    fn named_colors_rgb() {
        let mut out = HashMap::default();
        parse_named_colors("colors = {\n\tx = rgb { 7 50 90 }\n}", &mut out);
        assert_eq!(out.get("x"), Some(&"#07325a".to_owned()));
    }

    #[test]
    fn named_colors_skip_comments() {
        let mut out = HashMap::default();
        let sample = "# header = rgb { 1 1 1 }\ncolors = {\n\t# nope = rgb { 1 1 1 }\n\tgreen = rgb { 0 255 0 } # trailing = rgb { 2 2 2 }\n}";
        parse_named_colors(sample, &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out.get("green"), Some(&"#00ff00".to_owned()));
    }

    #[test]
    fn named_colors_missing_directory_gives_empty_map() {
        let out = read_named_colors("this/path/does/not/exist");
        assert!(out.is_empty());
    }
}
