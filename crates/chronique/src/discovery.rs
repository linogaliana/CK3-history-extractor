//! Discovery of game installs, the Documents folder and save files for CK3 and EU4.
//!
//! Everything here is best-effort: a missing registry key, an unreadable file or a
//! malformed VDF turns into `None` or an empty list, never a panic.

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::UNIX_EPOCH;

use keyvalues_parser::{Value, Vdf};
use serde::Serialize;

use crate::game::Game;

/// Number of bytes read from the start of a save for format detection.
const SNIFF_BYTES: u64 = 4096;

/// Creation flag that stops `reg` from opening a console window on Windows.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A save file found in a save directory.
#[derive(Clone, Debug, Serialize)]
pub struct SaveEntry {
    /// File name, without the directory.
    pub name: String,
    /// File size in bytes.
    pub size: u64,
    /// Last modification time, in seconds since the Unix epoch.
    pub modified: u64,
    /// Encoding of the save payload, as far as it can be told from the file header.
    pub format: SaveFormat,
}

/// Encoding of a save file's payload.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SaveFormat {
    /// Plain-text Clausewitz script.
    Text,
    /// Binary-encoded Clausewitz save.
    Binary,
    /// The format could not be determined.
    Unknown,
}

/// Steam app id of the game.
fn steam_app_id(game: Game) -> &'static str {
    match game {
        Game::Ck3 => "1158310",
        Game::Eu4 => "236850",
    }
}

/// Name of the game's folder under `steamapps/common` and under Paradox Interactive.
fn install_dir_name(game: Game) -> &'static str {
    match game {
        Game::Ck3 => "Crusader Kings III",
        Game::Eu4 => "Europa Universalis IV",
    }
}

/// The user's home directory, from `USERPROFILE` on Windows and `HOME` elsewhere.
fn home_dir() -> Option<PathBuf> {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
}

/// Runs `reg query <key> /v <value>` and returns the `(type, data)` pair of the value.
///
/// Errors (including `reg` not existing, as on Linux) are swallowed and yield `None`.
fn reg_query_value(key: &str, value: &str) -> Option<(String, String)> {
    let mut cmd = Command::new("reg");
    cmd.args(["query", key, "/v", value])
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    parse_reg_output(&String::from_utf8_lossy(&output.stdout), value)
}

/// Extracts the `(type, data)` pair for `value` from the text printed by `reg query`.
///
/// Value lines look like `    Personal    REG_EXPAND_SZ    %USERPROFILE%\Documents`.
fn parse_reg_output(output: &str, value: &str) -> Option<(String, String)> {
    for line in output.lines() {
        let trimmed = line.trim();
        let Some((name, rest)) = trimmed.split_once(char::is_whitespace) else {
            continue;
        };
        if !name.eq_ignore_ascii_case(value) {
            continue;
        }
        let Some((kind, data)) = rest.trim_start().split_once(char::is_whitespace) else {
            continue;
        };
        if !kind.starts_with("REG_") {
            continue;
        }
        return Some((kind.to_string(), data.trim().to_string()));
    }
    None
}

/// Expands `%VAR%` references in `input` using the process environment.
///
/// Returns `None` if a referenced variable is unset or a `%` is unterminated.
fn expand_env(input: &str) -> Option<String> {
    let mut out = String::new();
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let end = after.find('%')?;
        out.push_str(&std::env::var(&after[..end]).ok()?);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

/// Windows Documents folder: the registered (possibly OneDrive-redirected) path first,
/// then `%USERPROFILE%\Documents` and `%USERPROFILE%\OneDrive\Documents`.
fn windows_documents_dir() -> Option<PathBuf> {
    let registered = reg_query_value(
        r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
        "Personal",
    )
    .and_then(|(_, data)| expand_env(&data))
    .map(PathBuf::from);
    let home = home_dir();
    registered
        .into_iter()
        .chain(home.as_ref().map(|h| h.join("Documents")))
        .chain(home.as_ref().map(|h| h.join("OneDrive").join("Documents")))
        .find(|p| p.is_dir())
}

/// Returns the current user's Documents folder.
///
/// On Windows this honours folder redirection (e.g. OneDrive). On other systems it is
/// `$HOME/Documents`, falling back to `$HOME` when that folder does not exist.
/// Returns `None` if no candidate folder exists.
pub fn documents_dir() -> Option<PathBuf> {
    if cfg!(windows) {
        windows_documents_dir()
    } else {
        let home = home_dir()?;
        let docs = home.join("Documents");
        Some(if docs.is_dir() { docs } else { home })
    }
}

/// Steam root directories to probe, in priority order.
fn steam_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if cfg!(windows) {
        roots.push(PathBuf::from(r"C:\Program Files (x86)\Steam"));
        roots.push(PathBuf::from(r"C:\Program Files\Steam"));
        if let Some((_, data)) = reg_query_value(r"HKCU\Software\Valve\Steam", "SteamPath") {
            roots.push(PathBuf::from(data));
        }
    } else if let Some(home) = home_dir() {
        if cfg!(target_os = "macos") {
            roots.push(home.join("Library/Application Support/Steam"));
        } else {
            roots.push(home.join(".local/share/Steam"));
            roots.push(home.join(".steam/steam"));
        }
    }
    roots
}

/// Finds the Steam library (from `steamapps/libraryfolders.vdf` under `root`) whose
/// `apps` list contains `app_id`, and returns that library's path.
fn library_for_app(root: &Path, app_id: &str) -> Option<PathBuf> {
    let text = fs::read_to_string(root.join("steamapps").join("libraryfolders.vdf")).ok()?;
    let vdf = keyvalues_parser::parse(&text).map(Vdf::from).ok()?;
    let libraries = match vdf.value {
        Value::Obj(obj) => obj,
        _ => return None,
    };
    for entries in libraries.values() {
        for entry in entries {
            let library = match entry {
                Value::Obj(obj) => obj,
                _ => continue,
            };
            let apps = match library.get("apps") {
                Some(apps) => apps,
                None => continue,
            };
            let has_app = apps.iter().any(|app| match app {
                Value::Obj(obj) => obj.keys().any(|k| &**k == app_id),
                _ => false,
            });
            if !has_app {
                continue;
            }
            let path = library.get("path").and_then(|vals| {
                vals.iter().find_map(|v| match v {
                    Value::Str(s) => Some(&**s),
                    _ => None,
                })
            });
            if let Some(path) = path {
                return Some(PathBuf::from(path));
            }
        }
    }
    None
}

/// Locates the install root (not the `game` subfolder) of `game` in a Steam library.
///
/// For each Steam root, the library that lists the game's app id is checked first, then
/// `<root>/steamapps/common/<dir>` directly. Returns `None` if nothing is found.
pub fn find_install(game: Game) -> Option<PathBuf> {
    let app_id = steam_app_id(game);
    let dir = install_dir_name(game);
    for root in steam_roots() {
        if let Some(library) = library_for_app(&root, app_id) {
            let candidate = library.join("steamapps").join("common").join(dir);
            if candidate.is_dir() {
                return Some(candidate);
            }
        }
        let candidate = root.join("steamapps").join("common").join(dir);
        if candidate.is_dir() {
            return Some(candidate);
        }
    }
    None
}

/// Directory holding the game's data files, given its install root.
///
/// CK3 keeps its data under `game/`; EU4 keeps it at the install root.
///
/// For CK3, if there is no `game/` subfolder but `install` itself looks like the `game`
/// folder (it holds `localization/` or `map_data/`), `install` is returned as is.
pub fn game_data_dir(game: Game, install: &Path) -> PathBuf {
    match game {
        Game::Ck3 => {
            let game_dir = install.join("game");
            let looks_like_game_dir = install.join("localization").is_dir() || install.join("map_data").is_dir();
            if !game_dir.is_dir() && looks_like_game_dir {
                install.to_path_buf()
            } else {
                game_dir
            }
        }
        Game::Eu4 => install.to_path_buf(),
    }
}

/// The game's default save directory, if it exists:
/// `<Documents>/Paradox Interactive/<game>/save games`.
pub fn default_save_dir(game: Game) -> Option<PathBuf> {
    let dir = documents_dir()?
        .join("Paradox Interactive")
        .join(install_dir_name(game))
        .join("save games");
    if dir.is_dir() {
        Some(dir)
    } else {
        None
    }
}

/// Reads the game version from `launcher/launcher-settings.json` in the install root.
///
/// Prefers `rawVersion` and falls back to `version`; only non-empty strings count.
/// Returns `None` on any error.
pub fn game_version(_game: Game, install: &Path) -> Option<String> {
    let path = install.join("launcher").join("launcher-settings.json");
    let text = fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    for key in ["rawVersion", "version"] {
        if let Some(version) = value.get(key).and_then(|v| v.as_str()) {
            if !version.trim().is_empty() {
                return Some(version.to_string());
            }
        }
    }
    None
}

/// Lists the save files of `game` directly inside `dir` (not recursive), newest first.
///
/// Only regular files whose extension matches [`Game::save_extension`] (case-insensitive)
/// are included. Any error yields an empty list or skips the offending entry.
pub fn list_saves(game: Game, dir: &Path) -> Vec<SaveEntry> {
    let extension = game.save_extension();
    let read = match fs::read_dir(dir) {
        Ok(read) => read,
        Err(_) => return Vec::new(),
    };
    let mut saves: Vec<SaveEntry> = read
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let path = entry.path();
            let meta = entry.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let matches_ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map_or(false, |e| e.eq_ignore_ascii_case(extension));
            if !matches_ext {
                return None;
            }
            let modified = meta
                .modified()
                .ok()?
                .duration_since(UNIX_EPOCH)
                .ok()?
                .as_secs();
            Some(SaveEntry {
                name: entry.file_name().to_string_lossy().into_owned(),
                size: meta.len(),
                modified,
                format: sniff_format(game, &path),
            })
        })
        .collect();
    saves.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    saves
}

/// Determines whether a save is text or binary by looking at its header and, when
/// needed, the first few KB of its payload. Never decompresses the whole file.
///
/// Any I/O or zip error yields [`SaveFormat::Unknown`].
pub fn sniff_format(game: Game, path: &Path) -> SaveFormat {
    let head = match read_prefix(path, SNIFF_BYTES) {
        Some(head) => head,
        None => return SaveFormat::Unknown,
    };
    let format = match game {
        Game::Ck3 => sniff_ck3(path, &head),
        Game::Eu4 => sniff_eu4(path, &head),
    };
    format.unwrap_or(SaveFormat::Unknown)
}

/// Reads at most `max` bytes from the start of `path`.
fn read_prefix(path: &Path, max: u64) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    File::open(path).ok()?.take(max).read_to_end(&mut buf).ok()?;
    Some(buf)
}

/// Reads at most `max` bytes of the `gamestate` entry of a zip save (or its first entry).
fn zip_gamestate_head(path: &Path, max: u64) -> Option<Vec<u8>> {
    let file = File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    let name = if archive.file_names().any(|n| n == "gamestate") {
        "gamestate".to_string()
    } else {
        archive.file_names().next()?.to_string()
    };
    let mut entry = archive.by_name(&name).ok()?;
    let mut buf = Vec::new();
    entry.by_ref().take(max).read_to_end(&mut buf).ok()?;
    Some(buf)
}

/// Classifies EU4 content from its magic bytes: `EU4txt` is text, `EU4bin` is binary.
fn eu4_magic(bytes: &[u8]) -> SaveFormat {
    if bytes.starts_with(b"EU4txt") {
        SaveFormat::Text
    } else if bytes.starts_with(b"EU4bin") {
        SaveFormat::Binary
    } else {
        SaveFormat::Unknown
    }
}

/// EU4 saves are either a bare `EU4txt`/`EU4bin` stream or a zip whose `gamestate` has one.
fn sniff_eu4(path: &Path, head: &[u8]) -> Option<SaveFormat> {
    if head.starts_with(b"PK\x03\x04") {
        let inner = zip_gamestate_head(path, 6)?;
        return Some(eu4_magic(&inner));
    }
    Some(eu4_magic(head))
}

/// Parses the CK3 header line `SAV` + 2 version digits + 2 hex digits of type.
///
/// Returns the type byte, or `None` if the header is absent or malformed.
fn ck3_header_type(head: &[u8]) -> Option<u8> {
    if head.len() < 7 || !head.starts_with(b"SAV") {
        return None;
    }
    let version = &head[3..5];
    let kind = &head[5..7];
    if !version.iter().all(u8::is_ascii_digit) || !kind.iter().all(u8::is_ascii_hexdigit) {
        return None;
    }
    let kind = std::str::from_utf8(kind).ok()?;
    u8::from_str_radix(kind, 16).ok()
}

/// Classifies a payload as binary when it contains a NUL byte, text otherwise.
fn nul_format(bytes: &[u8]) -> SaveFormat {
    if bytes.contains(&0) {
        SaveFormat::Binary
    } else {
        SaveFormat::Text
    }
}

/// CK3 saves start with a `SAV` header whose type's bit 0 means binary (00 text,
/// 01 binary, 02 zipped text, 03 zipped binary). Without a header, a zip is inspected
/// (`gamestate`), and a raw file is checked for NUL bytes.
fn sniff_ck3(path: &Path, head: &[u8]) -> Option<SaveFormat> {
    if let Some(kind) = ck3_header_type(head) {
        return Some(if kind & 1 == 1 {
            SaveFormat::Binary
        } else {
            SaveFormat::Text
        });
    }
    if head.starts_with(b"PK\x03\x04") {
        let inner = zip_gamestate_head(path, SNIFF_BYTES)?;
        return Some(nul_format(&inner));
    }
    Some(nul_format(head))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes `bytes` to a uniquely named file in the temp directory.
    fn write_temp(tag: &str, bytes: &[u8]) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "chronique_sniff_{}_{}_{}.sav",
            std::process::id(),
            nanos,
            tag
        ));
        fs::write(&path, bytes).expect("write temp save");
        path
    }

    #[test]
    fn ck3_type_00_is_text() {
        let path = write_temp("ck3_t00", b"SAV0100cbee4b8900007961\nmeta_data={}\n");
        assert_eq!(sniff_format(Game::Ck3, &path), SaveFormat::Text);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn ck3_type_01_is_binary() {
        let path = write_temp("ck3_t01", b"SAV0101cbee4b8900007961\n\x00\x01\x02binary");
        assert_eq!(sniff_format(Game::Ck3, &path), SaveFormat::Binary);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn eu4_txt_is_text() {
        let path = write_temp("eu4_txt", b"EU4txt\nSAVEGAME_VERSION=1\n");
        assert_eq!(sniff_format(Game::Eu4, &path), SaveFormat::Text);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn eu4_bin_is_binary() {
        let path = write_temp("eu4_bin", b"EU4bin\x00\x01\x02\x03");
        assert_eq!(sniff_format(Game::Eu4, &path), SaveFormat::Binary);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn plain_text_without_header_is_text() {
        let path = write_temp("plain", b"just some text\nwithout any header\n");
        assert_eq!(sniff_format(Game::Ck3, &path), SaveFormat::Text);
        let _ = fs::remove_file(&path);
    }
}
