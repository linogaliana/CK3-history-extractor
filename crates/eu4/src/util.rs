//! Helpers for reading the generic objects produced by the save file parser.
//!
//! The parser stores repeated keys inside one object as an array, so a single value and a list of
//! values under the same key look alike. The helpers here hide that by always working on lists.

use std::{cmp::Ordering, str::FromStr};

use paradox_core::{
    localizer::Localizer,
    parser::{GameObjectArray, GameObjectMap, SaveFileObject, SaveFileValue},
};
use serde::Serialize;
use serde_json::Value;

/// Parses a `Y.M.D` date key into its numeric parts.
pub fn parse_date(key: &str) -> Option<(u32, u32, u32)> {
    let mut parts = key.split('.');
    let year = parts.next()?.parse().ok()?;
    let month = parts.next()?.parse().ok()?;
    let day = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((year, month, day))
}

/// Returns true if the key is a `Y.M.D` date.
pub fn is_date(key: &str) -> bool {
    parse_date(key).is_some()
}

/// Compares two `Y.M.D` dates numerically (so `1444.11.11` < `1500.1.1`).
/// Anything that is not a date falls back to plain string order.
pub fn compare_dates(a: &str, b: &str) -> Ordering {
    match (parse_date(a), parse_date(b)) {
        (Some(x), Some(y)) => x.cmp(&y),
        _ => a.cmp(b),
    }
}

/// Turns a value into the list of values it stands for.
/// A merged repeated key becomes its elements, any other value is a one-element list.
pub fn values_of(v: &SaveFileValue) -> Vec<&SaveFileValue> {
    match v {
        SaveFileValue::Object(SaveFileObject::Array(arr)) => arr.into_iter().collect(),
        other => vec![other],
    }
}

/// Returns the value of a string, or None for objects.
pub fn as_str(v: &SaveFileValue) -> Option<&str> {
    match v {
        SaveFileValue::String(s) => Some(s.as_str()),
        _ => None,
    }
}

/// Returns the value as a map, or None for strings and arrays.
pub fn as_map(v: &SaveFileValue) -> Option<&GameObjectMap> {
    match v {
        SaveFileValue::Object(SaveFileObject::Map(m)) => Some(m),
        _ => None,
    }
}

/// Returns the value as an array, or None for strings and maps.
pub fn as_array(v: &SaveFileValue) -> Option<&GameObjectArray> {
    match v {
        SaveFileValue::Object(SaveFileObject::Array(a)) => Some(a),
        _ => None,
    }
}

/// Returns the string stored under `key`.
pub fn get_str<'a>(m: &'a GameObjectMap, key: &str) -> Option<&'a str> {
    m.get(key).and_then(as_str)
}

/// Returns the map stored under `key`.
pub fn get_map<'a>(m: &'a GameObjectMap, key: &str) -> Option<&'a GameObjectMap> {
    m.get(key).and_then(as_map)
}

/// Returns the string stored under `key` parsed as a number.
pub fn get_num<T: FromStr>(m: &GameObjectMap, key: &str) -> Option<T> {
    get_str(m, key)?.trim().parse().ok()
}

/// Returns the string stored under `key`, or None if it is missing or empty.
pub fn get_text(m: &GameObjectMap, key: &str) -> Option<String> {
    get_str(m, key).and_then(non_empty)
}

/// Returns true if `key` is set to `yes`.
pub fn get_yes(m: &GameObjectMap, key: &str) -> bool {
    get_str(m, key) == Some("yes")
}

/// Returns the values stored under `key`, as a list.
pub fn values_at<'a>(m: &'a GameObjectMap, key: &str) -> Vec<&'a SaveFileValue> {
    m.get(key).map(values_of).unwrap_or_default()
}

/// Returns the maps stored under `key`, as a list. Other values are ignored.
pub fn maps_at<'a>(m: &'a GameObjectMap, key: &str) -> Vec<&'a GameObjectMap> {
    values_at(m, key).into_iter().filter_map(as_map).collect()
}

/// Returns the strings stored under `key`, as a list. Other values are ignored.
pub fn strings_at(m: &GameObjectMap, key: &str) -> Vec<String> {
    values_at(m, key)
        .into_iter()
        .filter_map(as_str)
        .map(str::to_string)
        .collect()
}

/// Returns the maps stored under dated keys (`Y.M.D={...}`), sorted by date.
/// Each entry is the date key together with one map stored under it.
pub fn dated_entries(map: Option<&GameObjectMap>) -> Vec<(&str, &GameObjectMap)> {
    let mut entries: Vec<(&str, &GameObjectMap)> = Vec::new();
    if let Some(map) = map {
        for (key, value) in map {
            if is_date(key) {
                entries.extend(
                    values_of(value)
                        .into_iter()
                        .filter_map(as_map)
                        .map(|m| (key.as_str(), m)),
                );
            }
        }
    }
    entries.sort_by(|a, b| compare_dates(a.0, b.0));
    entries
}

/// Returns the entries of a map sorted by key, so the output does not depend on hash order.
pub fn sorted_entries(m: &GameObjectMap) -> Vec<(&String, &SaveFileValue)> {
    let mut entries: Vec<_> = m.into_iter().collect();
    entries.sort_by(|a, b| a.0.cmp(b.0));
    entries
}

/// Returns the countries that exist, i.e. have cities, sorted by tag.
/// `countries` is the body of the `countries` section.
pub fn existing_countries(countries: &GameObjectMap) -> Vec<(&String, &GameObjectMap)> {
    sorted_entries(countries)
        .into_iter()
        .filter_map(|(tag, value)| {
            let country = as_map(value)?;
            let cities: u32 = get_num(country, "num_of_cities").unwrap_or(0);
            (cities > 0).then_some((tag, country))
        })
        .collect()
}

/// Returns the string, or None if it is empty.
pub fn non_empty(s: &str) -> Option<String> {
    if s.is_empty() {
        None
    } else {
        Some(s.to_string())
    }
}

/// Localizes `key`, returning None if the localizer has no entry for it.
///
/// The localizer falls back to a demangled form of the key (underscores become spaces and the first
/// letter is capitalised), which is recognised here and reported as missing.
pub fn localized(loc: &mut Localizer, key: &str) -> Option<String> {
    let text = loc.localize(key);
    let spaced = key.replace('_', " ");
    let mut chars = spaced.chars();
    let fallback = match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    };
    if text.as_str() == fallback.as_str() {
        None
    } else {
        Some(text.to_string())
    }
}

/// Serializes rows into JSON values, ready for [paradox_core::parquet_export::write_table].
pub fn to_rows<T: Serialize>(rows: &[T]) -> Vec<Value> {
    rows.iter()
        .map(|r| serde_json::to_value(r).expect("rows serialize to JSON"))
        .collect()
}

#[cfg(test)]
pub mod test_support {
    use std::{cell::RefCell, rc::Rc};

    use paradox_core::parser::{Section, SaveFileObject};

    /// Parses a snippet of save file text of the form `name={ ... }` and returns the body of the block.
    pub fn parse_text(text: &str) -> SaveFileObject {
        let mut section = Section::new(
            "test".to_string(),
            Rc::new(text.to_string()),
            Rc::new(RefCell::new(0usize)),
        );
        section.parse().expect("test input parses")
    }
}

#[cfg(test)]
mod tests {
    use std::cmp::Ordering;

    use super::*;

    #[test]
    fn test_dates_compare_numerically() {
        assert_eq!(compare_dates("1444.11.11", "1500.1.1"), Ordering::Less);
        assert_eq!(compare_dates("1500.10.1", "1500.9.1"), Ordering::Greater);
        assert!(is_date("1821.2.2"));
        assert!(!is_date("history"));
    }
}
