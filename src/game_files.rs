//! A submodule that reads the dynasty and house definitions from the CK3 game files
//! (`common/dynasties` and `common/dynasty_houses`).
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
}
