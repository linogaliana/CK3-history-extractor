//! A submodule that reads the dynasty and house definitions from the CK3 game files
//! (`common/dynasties`, `common/dynasty_houses` and `common/named_colors`), the landed titles
//! (`common/landed_titles`, barony -> province and default title colours) and the council task
//! positions (`common/council_tasks`).
//! Historical dynasties and houses in a save carry only their key (e.g. `100009` or
//! `house_british_isles_briain`), their names live in these files. Dynasty keys are numbers and
//! house keys are identifiers, so both fit in one map.
use crate::{parser::GameId, types::HashMap};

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

/// Reads every `*.txt` file in `<game_path>/common/landed_titles/` (files in name order, later ones
/// override earlier ones) and returns (barony key -> province id, title key -> `#rrggbb` default colour).
/// Only `color = { r g b }` (rgb 0-255) is read, `hsv` colours are ignored. Missing directories give empty maps.
pub fn read_landed_titles(game_path: &str) -> (HashMap<String, GameId>, HashMap<String, String>) {
    let mut provinces = HashMap::default();
    let mut colors = HashMap::default();
    let dir = Path::new(game_path).join("common").join("landed_titles");
    let entries = match fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(_) => return (provinces, colors),
    };
    let mut paths: Vec<_> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("txt"))
        .collect();
    paths.sort();
    for path in paths {
        if let Ok(bytes) = fs::read(&path) {
            let raw = String::from_utf8_lossy(&bytes);
            let text = raw.trim_start_matches('\u{feff}');
            parse_landed_titles(text, &mut provinces, &mut colors);
        }
    }
    (provinces, colors)
}

/// Reads every `*.txt` file in `<game_path>/common/council_tasks/` (files in name order, later ones
/// override earlier ones) and returns task key -> council position key (e.g. `councillor_chancellor`).
/// Missing directories give an empty map.
pub fn read_council_task_positions(game_path: &str) -> HashMap<String, String> {
    let mut out = HashMap::default();
    let dir = Path::new(game_path).join("common").join("council_tasks");
    let entries = match fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(_) => return out,
    };
    let mut paths: Vec<_> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && path.extension().and_then(|e| e.to_str()) == Some("txt"))
        .collect();
    paths.sort();
    for path in paths {
        if let Ok(bytes) = fs::read(&path) {
            let raw = String::from_utf8_lossy(&bytes);
            let text = raw.trim_start_matches('\u{feff}');
            parse_council_task_positions(text, &mut out);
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

/// Parses the text of a council tasks file into `out`, see [read_council_task_positions].
/// Top level blocks `<task> = { ... }` are tasks, their `position = <key>` line (depth 1) gives the position.
fn parse_council_task_positions(text: &str, out: &mut HashMap<String, String>) {
    let mut depth: i32 = 0;
    let mut current_task: Option<String> = None;
    for raw_line in text.lines() {
        // strip comments
        let line = match raw_line.find('#') {
            Some(i) => &raw_line[..i],
            None => raw_line,
        };
        let trimmed = line.trim();
        if depth == 0 {
            if let Some(key) = parse_block_start(trimmed) {
                current_task = Some(key);
            }
        } else if depth == 1 {
            if let (Some(task), Some(position)) =
                (current_task.as_ref(), parse_assignment(trimmed, "position"))
            {
                out.insert(task.clone(), position);
            }
        }
        for c in line.chars() {
            match c {
                '{' => depth += 1,
                '}' => {
                    depth -= 1;
                    if depth == 0 {
                        current_task = None;
                    }
                }
                _ => {}
            }
        }
    }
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

/// A token of a game script file, see [tokenize].
#[derive(Clone, Copy, PartialEq)]
enum Token<'a> {
    Open,
    Close,
    Equals,
    Word(&'a str),
}

/// A `key = value` pair or a bare value (`key` is None) inside a block.
struct ScriptEntry<'a> {
    key: Option<&'a str>,
    value: ScriptValue<'a>,
}

/// The value of a [ScriptEntry]: a plain word, or a block with an optional leading word (e.g. `hsv`).
enum ScriptValue<'a> {
    Word(&'a str),
    Block {
        kind: Option<&'a str>,
        entries: Vec<ScriptEntry<'a>>,
    },
}

/// Splits script text into tokens, comments (`#` to end of line) are dropped.
fn tokenize(text: &str) -> Vec<Token<'_>> {
    let mut tokens = Vec::new();
    for line in text.lines() {
        let mut rest = match line.find('#') {
            Some(i) => &line[..i],
            None => line,
        };
        loop {
            rest = rest.trim_start();
            let c = match rest.chars().next() {
                Some(c) => c,
                None => break,
            };
            match c {
                '{' | '}' | '=' => {
                    tokens.push(match c {
                        '{' => Token::Open,
                        '}' => Token::Close,
                        _ => Token::Equals,
                    });
                    rest = &rest[1..];
                }
                '"' => {
                    let end = rest[1..].find('"').map(|i| i + 1).unwrap_or(rest.len());
                    tokens.push(Token::Word(&rest[1..end]));
                    rest = &rest[(end + 1).min(rest.len())..];
                }
                _ => {
                    let end = rest
                        .find(|ch: char| ch.is_whitespace() || matches!(ch, '{' | '}' | '=' | '"'))
                        .unwrap_or(rest.len());
                    tokens.push(Token::Word(&rest[..end]));
                    rest = &rest[end..];
                }
            }
        }
    }
    tokens
}

/// Parses tokens into entries until the closing brace of the current block (or the end of the tokens).
fn parse_entries<'a>(tokens: &[Token<'a>], pos: &mut usize) -> Vec<ScriptEntry<'a>> {
    let mut entries = Vec::new();
    while *pos < tokens.len() {
        let token = tokens[*pos];
        *pos += 1;
        match token {
            Token::Close => return entries,
            Token::Equals => {}
            Token::Open => {
                let inner = parse_entries(tokens, pos);
                entries.push(ScriptEntry {
                    key: None,
                    value: ScriptValue::Block {
                        kind: None,
                        entries: inner,
                    },
                });
            }
            Token::Word(word) => {
                if tokens.get(*pos) == Some(&Token::Equals) {
                    *pos += 1;
                    if let Some(value) = parse_value(tokens, pos) {
                        entries.push(ScriptEntry {
                            key: Some(word),
                            value,
                        });
                    }
                } else {
                    entries.push(ScriptEntry {
                        key: None,
                        value: ScriptValue::Word(word),
                    });
                }
            }
        }
    }
    entries
}

/// Parses the value after a `=`. A word directly followed by a block (`hsv { ... }`) is the kind of that block.
fn parse_value<'a>(tokens: &[Token<'a>], pos: &mut usize) -> Option<ScriptValue<'a>> {
    match *tokens.get(*pos)? {
        Token::Word(word) => {
            *pos += 1;
            if tokens.get(*pos) == Some(&Token::Open) {
                *pos += 1;
                let entries = parse_entries(tokens, pos);
                return Some(ScriptValue::Block {
                    kind: Some(word),
                    entries,
                });
            }
            Some(ScriptValue::Word(word))
        }
        Token::Open => {
            *pos += 1;
            let entries = parse_entries(tokens, pos);
            Some(ScriptValue::Block {
                kind: None,
                entries,
            })
        }
        Token::Close | Token::Equals => None,
    }
}

/// Returns true for keys of landed titles: `e_`, `k_`, `d_`, `c_` and `b_` prefixes.
fn is_title_key(key: &str) -> bool {
    let mut chars = key.chars();
    matches!(
        (chars.next(), chars.next()),
        (Some('e' | 'k' | 'd' | 'c' | 'b'), Some('_'))
    )
}

/// Converts the three bare numbers of an rgb block to `#rrggbb`, None for anything else.
fn rgb_entries_to_hex(entries: &[ScriptEntry]) -> Option<String> {
    let nums = entries
        .iter()
        .map(|e| match &e.value {
            ScriptValue::Word(w) if e.key.is_none() => w.parse::<f64>().ok(),
            _ => None,
        })
        .collect::<Option<Vec<f64>>>()?;
    if nums.len() != 3 {
        return None;
    }
    Some(rgb_to_hex(nums[0], nums[1], nums[2]))
}

/// Walks the landed titles tree: a `b_` title with `province = N` goes into `provinces`
/// (barony key -> province id), a title with `color = { r g b }` goes into `colors` (title key -> `#rrggbb`).
fn collect_landed_titles(
    entries: &[ScriptEntry],
    provinces: &mut HashMap<String, GameId>,
    colors: &mut HashMap<String, String>,
) {
    for entry in entries {
        if let ScriptValue::Block { entries: inner, .. } = &entry.value {
            if let Some(key) = entry.key.filter(|k| is_title_key(k)) {
                for child in inner {
                    match (child.key, &child.value) {
                        (Some("province"), ScriptValue::Word(p)) if key.starts_with("b_") => {
                            if let Ok(id) = p.parse::<GameId>() {
                                provinces.insert(key.to_owned(), id);
                            }
                        }
                        (
                            Some("color"),
                            ScriptValue::Block {
                                kind: None | Some("rgb"),
                                entries: rgb,
                            },
                        ) => {
                            if let Some(hex) = rgb_entries_to_hex(rgb) {
                                colors.insert(key.to_owned(), hex);
                            }
                        }
                        _ => {}
                    }
                }
            }
            collect_landed_titles(inner, provinces, colors);
        }
    }
}

/// Parses the text of a landed titles file into `provinces` and `colors`, see [read_landed_titles].
fn parse_landed_titles(
    text: &str,
    provinces: &mut HashMap<String, GameId>,
    colors: &mut HashMap<String, String>,
) {
    let tokens = tokenize(text);
    let mut pos = 0;
    let mut top = Vec::new();
    while pos < tokens.len() {
        top.extend(parse_entries(&tokens, &mut pos));
    }
    collect_landed_titles(&top, provinces, colors);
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

    #[test]
    fn landed_titles_provinces_and_colors() {
        let sample = "# header province = 1\ne_test = {\n\tcolor = { 10 20 30 }\n\tk_a = {\n\t\tcolor = hsv { 0.5 0.5 0.5 }\n\t\td_b = {\n\t\t\tc_c = {\n\t\t\t\tb_d = {\n\t\t\t\t\tprovince = 28\n\t\t\t\t}\n\t\t\t\tb_e = { province = 29 color = { 255 0 128 } } # trailing\n\t\t\t}\n\t\t}\n\t}\n}\n";
        let mut provinces = HashMap::default();
        let mut colors = HashMap::default();
        parse_landed_titles(sample, &mut provinces, &mut colors);
        assert_eq!(provinces.get("b_d"), Some(&28));
        assert_eq!(provinces.get("b_e"), Some(&29));
        assert_eq!(provinces.len(), 2);
        assert_eq!(colors.get("e_test"), Some(&"#0a141e".to_owned()));
        assert_eq!(colors.get("b_e"), Some(&"#ff0080".to_owned()));
        assert_eq!(colors.get("k_a"), None);
        assert_eq!(colors.len(), 2);
    }

    #[test]
    fn council_task_positions_skip_comments_and_nested_blocks() {
        let sample = "# header position = councillor_steward\ntask_foreign_affairs = {\n\tposition = councillor_chancellor # comment\n\tcost = { position = councillor_marshal }\n}\ntask_x = {\n\tposition = councillor_steward\n}\n";
        let mut out = HashMap::default();
        parse_council_task_positions(sample, &mut out);
        assert_eq!(out.get("task_foreign_affairs"), Some(&"councillor_chancellor".to_owned()));
        assert_eq!(out.get("task_x"), Some(&"councillor_steward".to_owned()));
        assert_eq!(out.len(), 2);
    }

    #[test]
    fn council_task_positions_missing_directory_gives_empty_map() {
        let out = read_council_task_positions("this/path/does/not/exist");
        assert!(out.is_empty());
    }

    #[test]
    fn landed_titles_missing_directory_gives_empty_maps() {
        let (provinces, colors) = read_landed_titles("this/path/does/not/exist");
        assert!(provinces.is_empty());
        assert!(colors.is_empty());
    }
}
