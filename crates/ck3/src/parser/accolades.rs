//! Knight distinctions (accolades), read from the top-level `accolades` section of the save and
//! flattened into two row tables: `accolades` and `accolade_holders`.
//!
//! Every optional key is read tolerantly: a missing or malformed optional value becomes None, and
//! an entry that is not a map (such as the bare `none` the save writes) is skipped.

use serde::Serialize;

use crate::display::Localizer;

use super::{
    wars::{entity, first_localized, float, id_entries, scalar, sub_map},
    GameObjectMap, SaveFileObject, SaveFileValue,
};

/// One row of `accolades.parquet`.
#[derive(Serialize)]
pub struct AccoladeRow {
    pub id: i64,
    pub name: Option<String>,
    /// The primary attribute key, e.g. `master_of_revels_attribute`.
    pub primary: Option<String>,
    /// The secondary attribute key, e.g. `scoundrel_attribute`.
    pub secondary: Option<String>,
    /// The localised primary attribute, filled by [localize_accolades].
    pub primary_name: Option<String>,
    /// The localised secondary attribute, filled by [localize_accolades].
    pub secondary_name: Option<String>,
    pub glory: Option<f64>,
    pub owner: Option<i64>,
    /// The character currently holding the accolade.
    pub acclaimed: Option<i64>,
    pub successor: Option<i64>,
    pub culture: Option<i64>,
    pub faith: Option<i64>,
    pub dynasty: Option<i64>,
    pub house: Option<i64>,
    pub primary_icon: Option<String>,
    pub secondary_icon: Option<String>,
    pub color: Option<String>,
}

/// One row of `accolade_holders.parquet`, one per entry of an accolade's `history`.
#[derive(Serialize)]
pub struct AccoladeHolderRow {
    pub accolade_id: i64,
    pub character: i64,
    /// The date of the entry as the save writes it, `Y.M.D`.
    pub date: Option<String>,
    /// The index of the entry once the history is sorted by date, 0 for the earliest.
    pub position: i64,
}

/// The rows of all accolades found in a save's `accolades` section.
#[derive(Default)]
pub struct Accolades {
    pub accolades: Vec<AccoladeRow>,
    pub holders: Vec<AccoladeHolderRow>,
}

/// Reads the rows of the accolades from the content of the `accolades` section.
pub fn parse_accolades(section: &GameObjectMap) -> Accolades {
    let mut out = Accolades::default();
    let database = match sub_map(section, "database") {
        Some(m) => m,
        None => return out,
    };
    for (id, acc) in id_entries(database) {
        out.accolades.push(AccoladeRow {
            id,
            name: scalar(acc, "name").map(str::to_owned),
            primary: scalar(acc, "primary").map(str::to_owned),
            secondary: scalar(acc, "secondary").map(str::to_owned),
            primary_name: None,
            secondary_name: None,
            glory: float(acc, "glory"),
            owner: entity(acc, "owner"),
            acclaimed: entity(acc, "acclaimed"),
            successor: entity(acc, "successor"),
            culture: entity(acc, "culture"),
            faith: entity(acc, "faith"),
            dynasty: entity(acc, "dynasty"),
            house: entity(acc, "house"),
            primary_icon: scalar(acc, "primary_icon").map(str::to_owned),
            secondary_icon: scalar(acc, "secondary_icon").map(str::to_owned),
            color: scalar(acc, "color").map(str::to_owned),
        });
        out.holders.extend(holder_rows(id, acc));
    }
    out
}

/// The entries of an accolade's `history`. The save writes an array of maps, but a single map is
/// accepted too; a missing key gives no entries.
fn history_maps(accolade: &GameObjectMap) -> Vec<&GameObjectMap> {
    match accolade.get("history") {
        Some(SaveFileValue::Object(SaveFileObject::Array(array))) => array
            .into_iter()
            .filter_map(|v| match v {
                SaveFileValue::Object(SaveFileObject::Map(m)) => Some(m),
                _ => None,
            })
            .collect(),
        Some(SaveFileValue::Object(SaveFileObject::Map(m))) => vec![m],
        _ => Vec::new(),
    }
}

/// Parses a `Y.M.D` date into numbers so that dates compare chronologically, None if malformed.
fn date_key(date: &str) -> Option<(i64, i64, i64)> {
    let mut parts = date.split('.');
    let year: i64 = parts.next()?.parse().ok()?;
    let month: i64 = parts.next()?.parse().ok()?;
    let day: i64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((year, month, day))
}

/// Sorts `(date, character)` history entries by date, undated or malformed dates last.
/// The sort is stable, so entries with the same date keep their order in the save.
fn sort_history(entries: &mut [(Option<String>, i64)]) {
    entries.sort_by_key(|(date, _)| {
        let key = date.as_deref().and_then(date_key);
        (key.is_none(), key)
    });
}

/// The holder rows of one accolade: the history entries that name a character, sorted by date.
fn holder_rows(accolade_id: i64, accolade: &GameObjectMap) -> Vec<AccoladeHolderRow> {
    let mut entries: Vec<(Option<String>, i64)> = history_maps(accolade)
        .into_iter()
        .filter_map(|entry| {
            let character = entity(entry, "acclaimed")?;
            Some((scalar(entry, "date").map(str::to_owned), character))
        })
        .collect();
    sort_history(&mut entries);
    entries
        .into_iter()
        .enumerate()
        .map(|(position, (date, character))| AccoladeHolderRow {
            accolade_id,
            character,
            date,
            position: position as i64,
        })
        .collect()
}

/// The keys an attribute (e.g. `master_of_revels_attribute`) may be localised under, in order.
fn attribute_candidates(attribute: &str) -> Vec<String> {
    vec![
        attribute.to_owned(),
        format!("{attribute}_name"),
        format!("accolade_{attribute}"),
    ]
}

/// Fills `primary_name` and `secondary_name` of every row from the localisation data.
/// A name stays None when none of the candidate keys is known.
pub fn localize_accolades(rows: &mut [AccoladeRow], localization: &mut Localizer) {
    for row in rows.iter_mut() {
        row.primary_name = row
            .primary
            .as_deref()
            .and_then(|k| first_localized(&attribute_candidates(k), localization));
        row.secondary_name = row
            .secondary
            .as_deref()
            .and_then(|k| first_localized(&attribute_candidates(k), localization));
    }
}

#[cfg(test)]
mod tests {
    use super::{attribute_candidates, sort_history};

    #[test]
    fn history_sorts_dates_numerically_with_undated_last() {
        let mut entries = vec![
            (Some("1069.8.31".to_owned()), 1),
            (None, 2),
            (Some("999.12.1".to_owned()), 3),
            (Some("1069.2.1".to_owned()), 4),
        ];
        sort_history(&mut entries);
        let characters: Vec<i64> = entries.iter().map(|(_, c)| *c).collect();
        assert_eq!(characters, vec![3, 4, 1, 2]);
    }

    #[test]
    fn attribute_candidates_start_with_the_key() {
        let candidates = attribute_candidates("scoundrel_attribute");
        assert_eq!(candidates[0], "scoundrel_attribute");
        assert_eq!(candidates[1], "scoundrel_attribute_name");
        assert_eq!(candidates[2], "accolade_scoundrel_attribute");
    }
}
