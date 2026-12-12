use super::{
    super::types::{Shared, Wrapper, WrapperMut},
    Section,
};
use std::{
    fmt::Debug,
    fs,
    io::{Cursor, Read},
    rc::Rc,
};
use zip::{read::ZipArchive, result::ZipError};

/// The header of an archive within a save file.
const ARCHIVE_HEADER: &[u8; 4] = b"PK\x03\x04";

/// The zip entry of a save that holds the game state.
const GAMESTATE_ENTRY: &str = "gamestate";

/// The header of a binary EU4 save.
const EU4_BINARY_HEADER: &[u8] = b"EU4bin";

/// The number of leading bytes searched for a NUL byte to detect binary content.
const BINARY_SCAN_LENGTH: usize = 4096;

/// The message shown when a binary (ironman) save is opened.
const BINARY_FORMAT_MESSAGE: &str = "Cette sauvegarde est au format binaire (ironman). Seules les sauvegardes en texte sont prises en charge : pour CK3, rechargez-la en mode debug (-debug_mode) puis sauvegardez ; pour EU4, utilisez une partie non ironman.";

/// Windows-1252 characters for the bytes 0x80..=0x9F.
/// The undefined bytes 0x81, 0x8D, 0x8F, 0x90 and 0x9D map to the control characters of the same value.
const WINDOWS_1252_HIGH: [char; 32] = [
    '\u{20AC}', '\u{0081}', '\u{201A}', '\u{0192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}',
    '\u{02C6}', '\u{2030}', '\u{0160}', '\u{2039}', '\u{0152}', '\u{008D}', '\u{017D}', '\u{008F}',
    '\u{0090}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{02DC}', '\u{2122}', '\u{0161}', '\u{203A}', '\u{0153}', '\u{009D}', '\u{017E}', '\u{0178}',
];

/// Decodes Windows-1252 bytes. Every byte maps to a character, so this never fails.
fn decode_windows_1252(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&byte| match byte {
            0x80..=0x9F => WINDOWS_1252_HIGH[(byte - 0x80) as usize],
            _ => byte as char,
        })
        .collect()
}

/// Decodes the bytes of a save as UTF-8 (CK3), falling back to Windows-1252 (EU4).
/// Valid UTF-8 is returned unchanged.
fn decode_save_bytes(bytes: Vec<u8>) -> String {
    match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(err) => decode_windows_1252(err.as_bytes()),
    }
}

/// Returns true if the zip archive header appears anywhere in the bytes.
fn contains_archive_header(bytes: &[u8]) -> bool {
    bytes
        .windows(ARCHIVE_HEADER.len())
        .any(|window| window == &ARCHIVE_HEADER[..])
}

/// Returns true if the file starts with a CK3 `SAV` header whose type flags binary encoding.
/// The header is `SAV`, two digits for the version and two hex digits for the type.
/// Bit 0 of the type is set for binary saves.
fn has_binary_ck3_header(bytes: &[u8]) -> bool {
    let Some(header) = bytes.get(..7) else {
        return false;
    };
    if !header.starts_with(b"SAV")
        || !header[3..5].iter().all(u8::is_ascii_digit)
        || !header[5..7].iter().all(u8::is_ascii_hexdigit)
    {
        return false;
    }
    match u8::from_str_radix(std::str::from_utf8(&header[5..7]).unwrap_or(""), 16) {
        Ok(kind) => kind & 1 == 1,
        Err(_) => false,
    }
}

/// Returns true if the decoded content of a save is binary.
/// Binary content starts with the `EU4bin` header, or has a NUL byte near the start.
/// Text saves never contain NUL bytes.
fn has_binary_content(bytes: &[u8]) -> bool {
    if bytes.starts_with(EU4_BINARY_HEADER) {
        return true;
    }
    let scanned = &bytes[..bytes.len().min(BINARY_SCAN_LENGTH)];
    scanned.contains(&0)
}

/// Reads one entry of a zip archive and returns its raw bytes.
/// With no entry name, the `gamestate` entry is read, or the first entry if there is none.
fn read_zip_entry(bytes: Vec<u8>, entry: Option<&str>) -> Result<Vec<u8>, SaveFileError> {
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|err| match entry {
        Some(_) => SaveFileError::ParseError("Save file is not a zip archive"),
        None => SaveFileError::DecompressionError(err),
    })?;
    let index = match entry {
        Some(name) => archive
            .index_for_name(name)
            .ok_or(SaveFileError::ParseError("Save file has no such entry"))?,
        None => archive.index_for_name(GAMESTATE_ENTRY).unwrap_or(0),
    };
    let mut file = archive
        .by_index(index)
        .map_err(SaveFileError::DecompressionError)?;
    if file.is_dir() {
        return Err(SaveFileError::ParseError("Save file is a directory"));
    }
    let mut contents = Vec::new();
    file.read_to_end(&mut contents)
        .map_err(SaveFileError::IoError)?;
    Ok(contents)
}

/// An error that can occur when opening a save file.
pub enum SaveFileError {
    IoError(std::io::Error),
    ParseError(&'static str),
    DecompressionError(ZipError),
    /// The save is binary encoded (ironman), only text saves are supported.
    BinaryFormat,
}

impl Debug for SaveFileError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SaveFileError::IoError(e) => write!(f, "IO error: {}", e),
            SaveFileError::ParseError(s) => write!(f, "Parse error: {}", s),
            SaveFileError::DecompressionError(e) => write!(f, "Decompression error: {}", e),
            SaveFileError::BinaryFormat => write!(f, "{}", BINARY_FORMAT_MESSAGE),
        }
    }
}

impl std::fmt::Display for SaveFileError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SaveFileError::BinaryFormat => write!(f, "{}", BINARY_FORMAT_MESSAGE),
            _ => write!(f, "{:?}", self),
        }
    }
}

/// A struct that represents a ck3 save file.
/// This struct is an iterator that returns sections from the save file.
/// The save file is loaded once, and then parsed iteratively as needed.
/// If the parsing is done correctly the process should be O(n) speed and memory wise.
///
/// # Iterative behavior
///
/// The idea behind the iterative behavior is that the save file is parsed as needed.
/// Some sections are skipped, some are parsed into [SaveFileObject].
/// The choice is up to the user, after they are given the returned [Section] objects
/// where they can check the section name using [Section::get_name].
///
/// # Example
///
/// ```ignore
/// let save = SaveFile::new("save.ck3");
/// for section in save{
///    println!("Section: {}", section.get_name());
/// }
/// ```
pub struct SaveFile {
    /// The contents of the save file, shared between all sections
    contents: Rc<String>,
    /// A single shared byte offset for all sections inside of [SaveFile::contents]
    offset: Shared<usize>,
}

impl SaveFile {
    /// Create a new SaveFile instance.
    /// The filename must be valid of course.
    ///
    /// # Compression
    ///
    /// The save file can be compressed using the zip format.
    /// Function will automatically detect if the save file is compressed and decompress it.
    /// For zip archives the `gamestate` entry is read, or the first entry if there is none.
    ///
    /// # Encoding
    ///
    /// The contents are read as UTF-8, or as Windows-1252 if they are not valid UTF-8 (EU4).
    ///
    /// # Returns
    ///
    /// A new SaveFile instance.
    /// It is an iterator that returns sections from the save file.
    pub fn open(filename: &str) -> Result<SaveFile, SaveFileError> {
        SaveFile::load(filename, None)
    }

    /// Create a new SaveFile instance from one named entry of a zip archive,
    /// for example the `meta` entry of an EU4 save.
    /// The contents are decoded the same way as in [SaveFile::open].
    pub fn open_entry(filename: &str, entry: &str) -> Result<SaveFile, SaveFileError> {
        SaveFile::load(filename, Some(entry))
    }

    /// Reads the file and builds a SaveFile from it.
    /// `entry` selects the zip entry to read, `None` means the default entry.
    fn load(filename: &str, entry: Option<&str>) -> Result<SaveFile, SaveFileError> {
        let bytes = fs::read(filename).map_err(SaveFileError::IoError)?;
        // A CK3 header is checked on the raw file, before any zip extraction.
        if has_binary_ck3_header(&bytes) {
            return Err(SaveFileError::BinaryFormat);
        }
        let content_bytes = if entry.is_some() || contains_archive_header(&bytes) {
            read_zip_entry(bytes, entry)?
        } else {
            bytes
        };
        if has_binary_content(&content_bytes) {
            return Err(SaveFileError::BinaryFormat);
        }
        let contents = decode_save_bytes(content_bytes);
        Ok(SaveFile {
            contents: Rc::new(contents),
            offset: Shared::wrap(0),
        })
    }
}

impl SaveFile {
    /// Get the number of sections in the save file.
    pub fn len(&self) -> usize {
        let mut num = 0;
        let mut depth: u32 = 0;
        for c in self.contents.chars() {
            match c {
                '}' => {
                    depth -= 1;
                }
                '{' => {
                    if depth == 0 {
                        num += 1;
                    }
                    depth += 1;
                }
                _ => {}
            }
        }
        return num;
    }

    /// Returns the top-level scalar lines (`key=value` outside any block), in file order,
    /// with surrounding quotes removed from the value. Does not move the section iterator.
    pub fn top_level_scalars(&self) -> Vec<(String, String)> {
        /// Splits a `key=value` line into its trimmed key and value, with one pair of quotes removed.
        fn parse_scalar_line(line: &str) -> Option<(String, String)> {
            let (key, value) = line.trim().split_once('=')?;
            let key = key.trim();
            if key.is_empty() {
                return None;
            }
            let value = value.trim();
            let value = if value.len() >= 2 && value.starts_with('"') && value.ends_with('"') {
                &value[1..value.len() - 1]
            } else {
                value
            };
            Some((key.to_string(), value.to_string()))
        }

        let mut scalars = Vec::new();
        let mut depth: u32 = 0;
        let mut in_quotes = false;
        let mut line = String::new();
        let mut line_has_brace = false;
        let mut line_depth: u32 = 0;
        for c in self.contents.chars() {
            if in_quotes {
                in_quotes = c != '"';
                line.push(c);
                continue;
            }
            match c {
                '"' => {
                    in_quotes = true;
                    line.push(c);
                }
                '{' => {
                    line_has_brace = true;
                    depth += 1;
                    line.push(c);
                }
                '}' => {
                    depth = depth.saturating_sub(1);
                    line.push(c);
                }
                '\n' => {
                    if line_depth == 0 && !line_has_brace {
                        if let Some(scalar) = parse_scalar_line(&line) {
                            scalars.push(scalar);
                        }
                    }
                    line.clear();
                    line_has_brace = false;
                    line_depth = depth;
                }
                _ => line.push(c),
            }
        }
        if line_depth == 0 && !line_has_brace {
            if let Some(scalar) = parse_scalar_line(&line) {
                scalars.push(scalar);
            }
        }
        scalars
    }
}

impl Iterator for SaveFile {
    type Item = Section;

    /// Get the next section in the save file.
    /// Top-level scalars (`key=value` lines) and header lines are skipped.
    /// Characters inside quotes never count as `{`, `}` or line structure.
    /// If the end of the save file is reached without a section then it will return None.
    fn next(&mut self) -> Option<Section> {
        let mut key = String::new();
        let mut found_block = false;
        let mut in_quotes = false;
        let off = self.offset.get_internal_mut();
        for c in self.contents[*off..].chars() {
            if in_quotes {
                in_quotes = c != '"';
                continue;
            }
            match c {
                '"' => {
                    in_quotes = true;
                }
                '}' => {
                    panic!("Unexpected character at {}", *off);
                }
                '{' => {
                    found_block = true;
                    break;
                }
                '\n' => {
                    key.clear();
                }
                ' ' | '\t' | '=' => {
                    continue;
                }
                _ => {
                    key.push(c);
                }
            }
        }
        if !found_block || key.is_empty() {
            return None;
        }
        return Some(Section::new(
            key,
            self.contents.clone(),
            self.offset.clone(),
        ));
    }
}

#[cfg(test)]
mod tests {

    use std::io::Write;

    use tempfile::NamedTempFile;

    use super::*;

    fn get_test_obj(input: &str) -> SaveFile {
        let mut file = NamedTempFile::new().unwrap();
        file.write_all(input.as_bytes()).unwrap();
        SaveFile::open(file.path().to_str().unwrap()).unwrap()
    }

    #[test]
    fn test_save_file() {
        let mut save_file = get_test_obj(
            "
            test={
                test2={
                    test3=1
                }
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2").as_map();
        let test3 = test2.get_string_ref("test3");
        assert_eq!(*(test3), "1".to_string());
    }

    #[test]
    fn test_save_file_array() {
        let mut save_file = get_test_obj(
            "
            test={
                test2={
                    1
                    2
                    3
                }
                test3={ 1 2 3}
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2");
        let test2_val = test2.as_array();
        assert_eq!(
            *(test2_val.get_index(0).unwrap().as_string()),
            "1".to_string()
        );
        assert_eq!(
            *(test2_val.get_index(1).unwrap().as_string()),
            "2".to_string()
        );
        assert_eq!(
            *(test2_val.get_index(2).unwrap().as_string()),
            "3".to_string()
        );
        let test3 = object.as_map().get_object_ref("test3");
        let test3_val = test3.as_array();
        assert_eq!(
            *(test3_val.get_index(0).unwrap().as_string()),
            "1".to_string()
        );
        assert_eq!(
            *(test3_val.get_index(1).unwrap().as_string()),
            "2".to_string()
        );
        assert_eq!(
            *(test3_val.get_index(2).unwrap().as_string()),
            "3".to_string()
        );
    }

    #[test]
    fn test_weird_syntax() {
        let mut save_file = get_test_obj(
            "
            test={
                test2={1=2
                    3=4}
                test3={1 2 
                    3}
                test4={1 2 3}
                test5=42
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2").as_map();
        assert_eq!(*(test2.get_string_ref("1")), "2".to_string());
        assert_eq!(*(test2.get_string_ref("3")), "4".to_string());
    }

    #[test]
    fn test_array_syntax() {
        let mut save_file = get_test_obj(
            "
            test={
                test2={ 1 2 3 }
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2").as_array();
        assert_eq!(*(test2.get_index(0).unwrap().as_string()), "1".to_string());
        assert_eq!(*(test2.get_index(1).unwrap().as_string()), "2".to_string());
        assert_eq!(*(test2.get_index(2).unwrap().as_string()), "3".to_string());
        assert_eq!(test2.len(), 3);
    }

    #[test]
    fn test_unnamed_obj() {
        let mut save_file = get_test_obj(
            "
        3623={
            name=\"dynn_Sao\"
            variables={
                data={ 
                        {
                            flag=\"ai_random_harm_cooldown\"
                            tick=7818
                            data={
                                type=boolean
                                identity=1
                            }
                        }
                        {
                            something_else=\"test\"
                        }
                    }
                }
            }
        }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        let variables = object.as_map().get_object_ref("variables").as_map();
        let data = variables.get_object_ref("data").as_array();
        assert_ne!(data.len(), 0)
    }

    #[test]
    fn test_example_1() {
        let mut save_file = get_test_obj("
        3623={
            name=\"dynn_Sao\"
            variables={
                data={ {
                        flag=\"ai_random_harm_cooldown\"
                        tick=7818
                        data={
                            type=boolean
                            identity=1
                        }
        
                    }
         }
            }
            found_date=750.1.1
            head_of_house=83939093
            dynasty=3623
            historical={ 4440 5398 6726 10021 33554966 50385988 77977 33583389 50381158 50425637 16880568 83939093 }
            motto={
                key=\"motto_with_x_I_seek_y\"
                variables={ {
                        key=\"1\"
                        value=\"motto_the_sword_word\"
                    }
         {
                        key=\"2\"
                        value=\"motto_bravery\"
                    }
         }
            }
            artifact_claims={ 83888519 }
        }");
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "3623".to_string());
        assert_eq!(
            *(object.as_map().get_string_ref("name")),
            "dynn_Sao".to_string()
        );
        let historical = object.as_map().get_object_ref("historical").as_array();
        assert_eq!(
            *(historical.get_index(0).unwrap().as_string()),
            "4440".to_string()
        );
        assert_eq!(
            *(historical.get_index(1).unwrap().as_string()),
            "5398".to_string()
        );
        assert_eq!(
            *(historical.get_index(2).unwrap().as_string()),
            "6726".to_string()
        );
        assert_eq!(
            *(historical.get_index(3).unwrap().as_string()),
            "10021".to_string()
        );
        assert_eq!(
            *(historical.get_index(4).unwrap().as_string()),
            "33554966".to_string()
        );
        assert_eq!(historical.len(), 12);
    }

    #[test]
    fn test_space() {
        let mut save_file = get_test_obj(
            "
        test = {
            test2 = {
                test3 = 1
            }
            test4 = { a b c}
        }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2").as_map();
        let test3 = test2.get_string_ref("test3");
        assert_eq!(*(test3), "1".to_string());
        let test4 = object.as_map().get_object_ref("test4");
        let test4_val = test4.as_array();
        assert_eq!(
            *(test4_val.get_index(0).unwrap().as_string()),
            "a".to_string()
        );
        assert_eq!(
            *(test4_val.get_index(1).unwrap().as_string()),
            "b".to_string()
        );
        assert_eq!(
            *(test4_val.get_index(2).unwrap().as_string()),
            "c".to_string()
        );
    }

    #[test]
    fn test_landed() {
        let mut save_file = get_test_obj(
            "
        c_derby = {
            color = { 255 50 20 }

            cultural_names = {
                name_list_norwegian = cn_djuraby
                name_list_danish = cn_djuraby
                name_list_swedish = cn_djuraby
                name_list_norse = cn_djuraby
            }

            b_derby = {
                province = 1621

                color = { 255 89 89 }

                cultural_names = {
                    name_list_norwegian = cn_djuraby
                    name_list_danish = cn_djuraby
                    name_list_swedish = cn_djuraby
                    name_list_norse = cn_djuraby
                }
            }
            b_chesterfield = {
                province = 1622

                color = { 255 50 20 }
            }
            b_castleton = {
                province = 1623

                color = { 255 50 20 }
            }
        }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "c_derby".to_string());
        let b_derby = object.as_map().get_object_ref("b_derby").as_map();
        assert_eq!(*(b_derby.get_string_ref("province")), "1621".to_string());
        let b_chesterfield = object.as_map().get_object_ref("b_chesterfield").as_map();
        assert_eq!(
            *(b_chesterfield.get_string_ref("province")),
            "1622".to_string()
        );
        let b_castleton = object.as_map().get_object_ref("b_castleton").as_map();
        assert_eq!(
            *(b_castleton.get_string_ref("province")),
            "1623".to_string()
        );
    }

    #[test]
    fn test_invalid_line() {
        let mut save_file = get_test_obj(
            "
            some nonsense idk
            nonsense
            nonsense=idk
            test={
                test2={
                    test3=1
                }
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
        let test2 = object.as_map().get_object_ref("test2").as_map();
        let test3 = test2.get_string_ref("test3");
        assert_eq!(*(test3), "1".to_string());
    }

    #[test]
    fn test_empty() {
        let mut save_file = get_test_obj(
            "
            test={
            }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "test".to_string());
    }

    #[test]
    fn test_arr_index() {
        let mut save_file = get_test_obj(
            "
            duration={ 2 0=7548 1=2096 }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "duration".to_string());
        assert_eq!(object.as_array().len(), 3);
    }

    #[test]
    fn test_multi_key() {
        let mut save_file = get_test_obj(
            "
        test={
            a=hello
            a=world
        }
        ",
        );
        let object = save_file.next().unwrap().parse().unwrap();
        let arr = object.as_map().get_object_ref("a").as_array();
        assert_eq!(arr.len(), 2);
    }

    #[test]
    fn test_invalid_syntax_1() {
        let mut save_file = get_test_obj(
            "
        test={
            a=hello
            b
        }
        ",
        );
        let object = save_file.next().unwrap().parse();
        assert!(object.is_err())
    }

    #[test]
    fn test_invalid_syntax_2() {
        let mut save_file = get_test_obj(
            "
        test={
            b
            a=hello
        }
        ",
        );
        let object = save_file.next().unwrap().parse();
        assert!(object.is_err())
    }
    #[test]
    fn test_invalid_syntax_3() {
        let mut save_file = get_test_obj(
            "
        b
        ",
        );
        let object = save_file.next();
        assert!(object.is_none())
    }
    #[test]
    fn test_invalid_syntax_4() {
        let mut save_file = get_test_obj(
            "
        b={
        ",
        );
        let object = save_file.next().unwrap().parse();
        assert!(object.is_err())
    }

    #[test]
    fn test_decode_windows_1252() {
        assert_eq!(decode_windows_1252(b"Br\xe9sil"), "Brésil");
        assert_eq!(decode_windows_1252(&[0x80]), "€");
        assert_eq!(decode_windows_1252(&[0x81]), "\u{0081}");
    }

    #[test]
    fn test_decode_save_bytes_keeps_utf8() {
        let text = "name=\"Brésil\"";
        assert_eq!(decode_save_bytes(text.as_bytes().to_vec()), text);
    }

    #[test]
    fn test_top_level_scalars_are_skipped() {
        let save_file = get_test_obj(
            "EU4txt
speed=3
current_age=\"a{b\"
foo={
 a=1
}
start_date=1508.12.10
bar={
 b=2
}
",
        );
        let names: Vec<String> = save_file
            .map(|mut section| {
                let name = section.get_name().to_string();
                section.parse().unwrap();
                name
            })
            .collect();
        assert_eq!(names, vec!["foo".to_string(), "bar".to_string()]);
    }

    #[test]
    fn test_top_level_scalars() {
        let mut save_file = get_test_obj(
            "EU4txt
date=1821.2.2
player=\"FRA\"
savegame_version={
\tfirst=1
}
multi_player=no
",
        );
        assert_eq!(
            save_file.top_level_scalars(),
            vec![
                ("date".to_string(), "1821.2.2".to_string()),
                ("player".to_string(), "FRA".to_string()),
                ("multi_player".to_string(), "no".to_string()),
            ]
        );
        let section = save_file.next().unwrap();
        assert_eq!(section.get_name(), "savegame_version");
    }

    /// Writes a zip archive with the given entries, in order, to `path`.
    fn write_zip(path: &std::path::Path, entries: &[(&str, &[u8])]) {
        let file = std::fs::File::create(path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        for (name, bytes) in entries {
            zip.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn test_open_entry_reads_named_entry() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("save.eu4");
        write_zip(
            &path,
            &[
                ("meta", &b"EU4txt\nm={\n name=\"Br\xe9sil\"\n}\n"[..]),
                ("gamestate", &b"EU4txt\ng={\n b=2\n}\n"[..]),
            ],
        );
        let mut save_file = SaveFile::open_entry(path.to_str().unwrap(), "meta").unwrap();
        let object = save_file.next().unwrap().parse().unwrap();
        assert_eq!(object.get_name(), "m".to_string());
        assert_eq!(
            *(object.as_map().get_string_ref("name")),
            "Brésil".to_string()
        );
        assert!(save_file.next().is_none());
    }

    #[test]
    fn test_open_prefers_gamestate_entry() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("save.eu4");
        write_zip(
            &path,
            &[
                ("meta", &b"EU4txt\nm={\n a=1\n}\n"[..]),
                ("gamestate", &b"EU4txt\ng={\n b=2\n}\n"[..]),
            ],
        );
        let mut save_file = SaveFile::open(path.to_str().unwrap()).unwrap();
        let section = save_file.next().unwrap();
        assert_eq!(section.get_name(), "g");
    }

    /// Writes raw bytes to a file in a fresh directory and returns the open error.
    fn open_error(dir: &tempfile::TempDir, name: &str, bytes: &[u8]) -> SaveFileError {
        let path = dir.path().join(name);
        std::fs::write(&path, bytes).unwrap();
        match SaveFile::open(path.to_str().unwrap()) {
            Ok(_) => panic!("binary save was opened"),
            Err(err) => err,
        }
    }

    #[test]
    fn test_binary_ck3_header_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let err = open_error(&dir, "save.ck3", b"SAV0101\x00\x01binary gamestate");
        assert!(matches!(err, SaveFileError::BinaryFormat));
    }

    #[test]
    fn test_binary_eu4_header_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let err = open_error(&dir, "save.eu4", b"EU4bin\x01\x02\x03");
        assert!(matches!(err, SaveFileError::BinaryFormat));
    }

    #[test]
    fn test_binary_eu4_header_inside_zip_is_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("save.eu4");
        write_zip(
            &path,
            &[
                ("meta", &b"EU4txt\nm={\n a=1\n}\n"[..]),
                ("gamestate", &b"EU4bin\x01\x02\x03"[..]),
            ],
        );
        let err = match SaveFile::open(path.to_str().unwrap()) {
            Ok(_) => panic!("binary save was opened"),
            Err(err) => err,
        };
        assert!(matches!(err, SaveFileError::BinaryFormat));
    }

    #[test]
    fn test_nul_byte_is_binary() {
        let dir = tempfile::tempdir().unwrap();
        let err = open_error(&dir, "save.eu4", b"EU4txt\nname=\"a\x00b\"\n");
        assert!(matches!(err, SaveFileError::BinaryFormat));
    }

    #[test]
    fn test_text_saves_are_not_binary() {
        let dir = tempfile::tempdir().unwrap();
        let eu4 = dir.path().join("text.eu4");
        std::fs::write(&eu4, "EU4txt\ndate=1821.2.2\nfoo={\n a=1\n}\n").unwrap();
        let mut save_file = SaveFile::open(eu4.to_str().unwrap()).unwrap();
        assert_eq!(save_file.next().unwrap().get_name(), "foo");

        let ck3 = dir.path().join("text.ck3");
        std::fs::write(&ck3, "SAV01000000\nfoo={\n a=1\n}\n").unwrap();
        let mut save_file = SaveFile::open(ck3.to_str().unwrap()).unwrap();
        assert_eq!(save_file.next().unwrap().get_name(), "foo");
    }
}
