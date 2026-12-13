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
    /// Key shared by all saves of the same playthrough, if known.
    pub playthrough: Option<String>,
    /// What the player is (character or country), for display, if known.
    pub title: Option<String>,
    /// In-game date as written in the save, e.g. `1452.2.5`, if known.
    pub game_date: Option<String>,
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

/// The game's default save directory, if it exists.
///
/// On Linux, Paradox games keep their saves under
/// `~/.local/share/Paradox Interactive/<game>/save games`, which is checked first. Then
/// `<Documents>/Paradox Interactive/<game>/save games`. Returns the first candidate that
/// is a directory, or `None`.
pub fn default_save_dir(game: Game) -> Option<PathBuf> {
    let name = install_dir_name(game);
    let linux_dir = if cfg!(target_os = "linux") {
        home_dir().map(|home| {
            home.join(".local/share/Paradox Interactive")
                .join(name)
                .join("save games")
        })
    } else {
        None
    };
    let documents_save_dir = documents_dir().map(|docs| {
        docs.join("Paradox Interactive")
            .join(name)
            .join("save games")
    });
    linux_dir
        .into_iter()
        .chain(documents_save_dir)
        .find(|dir| dir.is_dir())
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
            let format = sniff_format(game, &path);
            let save_meta = read_save_meta(game, &path);
            Some(SaveEntry {
                name: entry.file_name().to_string_lossy().into_owned(),
                size: meta.len(),
                modified,
                format,
                playthrough: save_meta.playthrough,
                title: save_meta.title,
                game_date: save_meta.game_date,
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

/// Largest amount of plain text read from a save for its metadata.
const META_LIMIT: u64 = 1024 * 1024;

/// Metadata of a save, read from its header text.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SaveMeta {
    /// Key shared by all saves of the same playthrough.
    pub playthrough: Option<String>,
    /// What the player is, for display.
    pub title: Option<String>,
    /// In-game date as written in the save, e.g. `1452.2.5`.
    pub game_date: Option<String>,
}

/// Reads the playthrough key, title and in-game date of a save.
///
/// Only the first [`META_LIMIT`] bytes of plain text are read, never the whole file.
/// Binary saves are skipped; any failure yields an all-`None` result.
pub fn read_save_meta(game: Game, path: &Path) -> SaveMeta {
    if sniff_format(game, path) == SaveFormat::Binary {
        return SaveMeta::default();
    }
    let meta = match game {
        Game::Ck3 => ck3_meta(path),
        Game::Eu4 => eu4_meta(path),
    };
    meta.unwrap_or_default()
}

/// Returns the first non-empty value of each key in `wanted`, in the same order.
///
/// Lines are `key=value`. With `allow_indent`, leading whitespace before the key is
/// ignored; otherwise only lines starting at column 0 count. A trailing CR is ignored,
/// and one pair of surrounding double quotes is stripped from the value.
fn scan_keys(text: &str, wanted: &[&str], allow_indent: bool) -> Vec<Option<String>> {
    let mut found = vec![None; wanted.len()];
    for line in text.lines() {
        let line = line.trim_end_matches('\r');
        let line = if allow_indent { line.trim_start() } else { line };
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let Some(index) = wanted.iter().position(|w| *w == key) else {
            continue;
        };
        if found[index].is_none() {
            let value = unquote(value.trim());
            if !value.is_empty() {
                found[index] = Some(value.to_string());
            }
        }
    }
    found
}

/// Returns the first value of a single key; see [`scan_keys`].
fn scan_one(text: &str, key: &str, allow_indent: bool) -> Option<String> {
    scan_keys(text, &[key], allow_indent).pop().flatten()
}

/// Strips one pair of surrounding double quotes, if present.
fn unquote(value: &str) -> &str {
    value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .unwrap_or(value)
}

/// Decodes save text: valid UTF-8 as is, otherwise one char per byte (Latin-1, close
/// enough for Windows-1252 names). A character cut off at the end of the buffer by the
/// read limit is dropped, so that it does not force the Latin-1 path.
fn decode_text(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_string(),
        Err(err) if err.error_len().is_none() => {
            String::from_utf8_lossy(&bytes[..err.valid_up_to()]).into_owned()
        }
        Err(_) => bytes.iter().map(|&b| char::from(b)).collect(),
    }
}

/// Reads at most [`META_LIMIT`] bytes from `reader`.
fn read_capped(reader: impl Read) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    reader.take(META_LIMIT).read_to_end(&mut buf).ok()?;
    Some(buf)
}

/// Position of the first occurrence of `needle` in `haystack`.
fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// CK3 metadata. The `meta_data` block sits in the header text; the playthrough id, or
/// the house name and bookmark date, come from the gamestate text.
fn ck3_meta(path: &Path) -> Option<SaveMeta> {
    let head = read_prefix(path, META_LIMIT)?;
    let zipped = ck3_header_type(&head).map_or(false, |kind| kind & 2 != 0);
    // In a zipped save the header text ends where the archive begins.
    let header_end = if zipped {
        find_subslice(&head, b"PK\x03\x04").unwrap_or(head.len())
    } else {
        head.len()
    };
    let header = decode_text(&head[..header_end]);
    let gamestate = if zipped {
        decode_text(&zip_gamestate_head(path, META_LIMIT)?)
    } else {
        header.clone()
    };

    let [date, player, title, house]: [Option<String>; 4] = scan_keys(
        &header,
        &["meta_date", "meta_player_name", "meta_title_name", "meta_house_name"],
        true,
    )
    .try_into()
    .ok()?;

    let playthrough = match scan_one(&header, "playthrough_id", true)
        .or_else(|| scan_one(&gamestate, "playthrough_id", true))
    {
        Some(id) => Some(format!("ck3:{id}")),
        None => house.as_ref().map(|house| match scan_one(&gamestate, "bookmark_date", false) {
            Some(bookmark) => format!("ck3:{house}|{bookmark}"),
            None => format!("ck3:{house}"),
        }),
    };

    let title = match (player, title) {
        (Some(player), Some(title)) => Some(format!("{player} \u{2014} {title}")),
        (player, title) => player.or(title),
    };

    Some(SaveMeta {
        playthrough,
        title,
        game_date: date,
    })
}

/// Reads at most [`META_LIMIT`] bytes of the zip entry `name` of a save.
fn zip_entry_capped(path: &Path, name: &str) -> Option<Vec<u8>> {
    let file = File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    let entry = archive.by_name(name).ok()?;
    read_capped(entry)
}

/// EU4 metadata. The `meta` text (plain, or the zip entry of that name) gives the date,
/// player tag, display name and multiplayer flag. The playthrough key combines the
/// gamestate's top-level `start_date`, which stays the same across sessions, with the
/// player tag. A missing `start_date` is written as `?`.
fn eu4_meta(path: &Path) -> Option<SaveMeta> {
    let head = read_prefix(path, META_LIMIT)?;
    let (meta_text, gamestate_text) = if head.starts_with(b"PK\x03\x04") {
        let meta = decode_text(&zip_entry_capped(path, "meta")?);
        let gamestate = zip_entry_capped(path, "gamestate")
            .map(|bytes| decode_text(&bytes))
            .unwrap_or_default();
        (meta, gamestate)
    } else {
        let text = decode_text(&head);
        (text.clone(), text)
    };

    let [date, player, displayed]: [Option<String>; 3] = scan_keys(
        &meta_text,
        &["date", "player", "displayed_country_name"],
        false,
    )
    .try_into()
    .ok()?;
    let multiplayer = scan_one(&meta_text, "multi_player", false).as_deref() == Some("yes");
    let start_date =
        scan_one(&gamestate_text, "start_date", false).unwrap_or_else(|| "?".to_string());

    let playthrough = player.as_ref().map(|player| {
        let mode = if multiplayer { "mp|" } else { "" };
        format!("eu4:{mode}{start_date}|{player}")
    });

    Some(SaveMeta {
        playthrough,
        title: displayed.or(player),
        game_date: date,
    })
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

    /// Builds an in-memory zip archive holding `entries` (name, text content).
    fn zip_bytes(entries: &[(&str, &str)]) -> Vec<u8> {
        use std::io::{Cursor, Write};
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, content) in entries {
            writer
                .start_file(*name, zip::write::SimpleFileOptions::default())
                .expect("start zip entry");
            writer.write_all(content.as_bytes()).expect("write zip entry");
        }
        writer.finish().expect("finish zip").into_inner()
    }

    #[test]
    fn ck3_meta_uses_house_and_bookmark_date() {
        let text = "SAV0100cbee4b8900007961\nmeta_data={\n\tmeta_date=1452.2.5\n\tmeta_player_name=\"Empereur Amalgaid\"\n\tmeta_title_name=\"Empire de Eire\"\n\tmeta_house_name=\"Briain\"\n}\ngamestate={\n\tplayer={ }\n}\nbookmark_date=1066.9.15\n";
        let path = write_temp("ck3_meta_plain", text.as_bytes());
        let meta = read_save_meta(Game::Ck3, &path);
        assert_eq!(
            meta,
            SaveMeta {
                playthrough: Some("ck3:Briain|1066.9.15".to_string()),
                title: Some("Empereur Amalgaid \u{2014} Empire de Eire".to_string()),
                game_date: Some("1452.2.5".to_string()),
            }
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn ck3_meta_prefers_playthrough_id() {
        let text = "SAV0100cbee4b8900007961\nmeta_data={\n\tmeta_date=1500.1.1\n\tmeta_house_name=\"Briain\"\n\tplaythrough_id=\"f00d-cafe\"\n}\ngamestate={\n}\nbookmark_date=1066.9.15\n";
        let path = write_temp("ck3_meta_pid", text.as_bytes());
        let meta = read_save_meta(Game::Ck3, &path);
        assert_eq!(
            meta,
            SaveMeta {
                playthrough: Some("ck3:f00d-cafe".to_string()),
                title: None,
                game_date: Some("1500.1.1".to_string()),
            }
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn eu4_plain_meta_uses_top_level_keys() {
        let text = "EU4txt\ndate=1821.2.2\nplayer=\"FRA\"\ndisplayed_country_name=\"France\"\nmulti_player=yes\ncountry={\n\tdate=\"nested\"\n}\nstart_date=1508.12.10\n";
        let path = write_temp("eu4_meta_plain", text.as_bytes());
        let meta = read_save_meta(Game::Eu4, &path);
        assert_eq!(
            meta,
            SaveMeta {
                playthrough: Some("eu4:mp|1508.12.10|FRA".to_string()),
                title: Some("France".to_string()),
                game_date: Some("1821.2.2".to_string()),
            }
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn eu4_zip_meta_entry_falls_back_to_player_tag() {
        let meta_text = "date=1821.2.2\nplayer=\"FRA\"\nmulti_player=no\n";
        let gamestate_text = "EU4txt\nmultiplayer_random_seed=42\n\tnation={ }\nstart_date=1508.12.10\n";
        let bytes = zip_bytes(&[("meta", meta_text), ("gamestate", gamestate_text)]);
        let path = write_temp("eu4_meta_zip", &bytes);
        let meta = read_save_meta(Game::Eu4, &path);
        assert_eq!(
            meta,
            SaveMeta {
                playthrough: Some("eu4:1508.12.10|FRA".to_string()),
                title: Some("FRA".to_string()),
                game_date: Some("1821.2.2".to_string()),
            }
        );
        let _ = fs::remove_file(&path);
    }
}
