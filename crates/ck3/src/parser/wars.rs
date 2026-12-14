//! Active wars, read from the top-level `wars` section of the save and flattened into three row
//! tables: `active_wars`, `active_war_participants` and `active_war_battles`.
//!
//! Every optional key is read tolerantly: a missing or malformed optional value becomes None or an
//! empty list, and a war (or participant) without the keys that identify it is skipped.

use std::str::FromStr;

use serde::Serialize;

use crate::display::Localizer;

use super::{GameObjectArray, GameObjectMap, SaveFileObject, SaveFileValue};

/// The value the save uses for "no entity" (4294967295 = u32::MAX).
const NONE_ID: i64 = 4294967295;

/// One row of `active_wars.parquet`.
#[derive(Serialize)]
pub struct ActiveWarRow {
    pub id: i64,
    /// The war name with the localisation markup removed, see [clean_war_name].
    pub name: String,
    /// The start date as the save writes it, `Y.M.D`.
    pub start_date: String,
    /// The raw casus belli type, e.g. `county_conquest_cb`.
    pub cb_type: String,
    /// The attacker character id, from `casus_belli.attacker`.
    pub attacker: i64,
    /// The defender character id, from `casus_belli.defender`.
    pub defender: i64,
    /// The claimant character id, from `casus_belli.claimant`. Null when none.
    pub claimant: Option<i64>,
    /// The title ids the casus belli targets.
    pub targeted_titles: Vec<i64>,
    /// The character ids called to the war.
    pub called_to_war: Vec<i64>,
    /// The attacker side's `ticking_war_score`.
    pub attacker_war_score: Option<f64>,
    /// The defender side's `ticking_war_score`.
    pub defender_war_score: Option<f64>,
}

/// One row of `active_war_participants.parquet`.
#[derive(Serialize)]
pub struct ActiveWarParticipantRow {
    pub war_id: i64,
    /// `attacker` or `defender`.
    pub side: &'static str,
    pub character: i64,
    /// The save's `last_action` date, `Y.M.D`.
    pub last_action: Option<String>,
    /// The three contribution numbers as the save gives them.
    pub contribution: Vec<f64>,
}

/// One row of `active_war_battles.parquet`.
#[derive(Serialize)]
pub struct ActiveWarBattleRow {
    pub war_id: i64,
    /// The index of the battle in the war's `battle_results` array.
    pub position: i64,
    pub province: Option<i64>,
    pub attacker_commander: Option<i64>,
    pub defender_commander: Option<i64>,
    /// A title id.
    pub attacker_owner: Option<i64>,
    /// A title id.
    pub defender_owner: Option<i64>,
    pub attacker_size: Option<i64>,
    pub defender_size: Option<i64>,
    pub war_score: Option<f64>,
    pub attacker_won: Option<bool>,
    pub attacker_initiated: Option<bool>,
}

/// The rows of all active wars found in a save's `wars` section.
#[derive(Default)]
pub struct ActiveWars {
    pub wars: Vec<ActiveWarRow>,
    pub participants: Vec<ActiveWarParticipantRow>,
    pub battles: Vec<ActiveWarBattleRow>,
}

/// The raw text of a scalar key, None if the key is missing or holds an object.
pub(super) fn scalar<'a>(map: &'a GameObjectMap, key: &str) -> Option<&'a str> {
    match map.get(key)? {
        SaveFileValue::String(s) => Some(s.as_str()),
        _ => None,
    }
}

/// An integer key, None if it is missing or not an integer.
pub(super) fn int(map: &GameObjectMap, key: &str) -> Option<i64> {
    scalar(map, key)?.parse::<i64>().ok()
}

/// An entity id key, None if it is missing, malformed or the "none" sentinel.
pub(super) fn entity(map: &GameObjectMap, key: &str) -> Option<i64> {
    int(map, key).filter(|id| *id != NONE_ID)
}

/// A float key, None if it is missing or not a number.
pub(super) fn float(map: &GameObjectMap, key: &str) -> Option<f64> {
    scalar(map, key)?.parse::<f64>().ok()
}

/// A `yes`/`no` key, None if it is missing or has another value.
fn boolean(map: &GameObjectMap, key: &str) -> Option<bool> {
    match scalar(map, key)? {
        "yes" => Some(true),
        "no" => Some(false),
        _ => None,
    }
}

/// The object under a key, None if it is missing or not a map.
pub(super) fn sub_map<'a>(map: &'a GameObjectMap, key: &str) -> Option<&'a GameObjectMap> {
    match map.get(key)? {
        SaveFileValue::Object(SaveFileObject::Map(m)) => Some(m),
        _ => None,
    }
}

/// The array under a key, None if it is missing or not an array.
pub(super) fn sub_array<'a>(map: &'a GameObjectMap, key: &str) -> Option<&'a GameObjectArray> {
    match map.get(key)? {
        SaveFileValue::Object(SaveFileObject::Array(a)) => Some(a),
        _ => None,
    }
}

/// The scalar elements of the array under a key parsed as `T`, skipping the ones that do not parse.
/// Missing arrays give an empty list.
pub(super) fn array_of<T: FromStr>(map: &GameObjectMap, key: &str) -> Vec<T> {
    match sub_array(map, key) {
        Some(array) => array
            .into_iter()
            .filter_map(|v| match v {
                SaveFileValue::String(s) => s.parse::<T>().ok(),
                _ => None,
            })
            .collect(),
        None => Vec::new(),
    }
}

/// The entries of a map keyed by an integer id (such as `database`), sorted by id. Entries whose
/// key is not an integer or whose value is not a map (such as the bare `none` the save writes) are
/// skipped.
pub(super) fn id_entries(map: &GameObjectMap) -> Vec<(i64, &GameObjectMap)> {
    let mut entries: Vec<(i64, &GameObjectMap)> = map
        .into_iter()
        .filter_map(|(key, value)| {
            let id = key.parse::<i64>().ok()?;
            match value {
                SaveFileValue::Object(SaveFileObject::Map(m)) => Some((id, m)),
                _ => None,
            }
        })
        .collect();
    entries.sort_by_key(|(id, _)| *id);
    entries
}

/// The localised text of the first of `keys` the localizer knows, None if it knows none of them.
/// Unknown keys are not looked up with [Localizer::localize], so no demangled fallback is produced.
pub(super) fn first_localized(keys: &[String], localization: &mut Localizer) -> Option<String> {
    let known = keys.iter().find(|key| localization.has(key.as_str()))?;
    Some(localization.localize(known.as_str()).as_str().to_owned())
}

/// Removes the localisation markup from a war name. The save delimits it with U+0015: `\u{15}`
/// followed by a token (`ONCLICK:…`, `TOOLTIP:…`, a style such as `L` or `high`, or `E;`) opens a
/// span and `\u{15}!` closes one. Tokens and closers are dropped, then the whitespace is collapsed.
pub fn clean_war_name(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{15}' {
            out.push(c);
            continue;
        }
        if chars.peek() == Some(&'!') {
            chars.next();
            continue;
        }
        // Skip the token up to the next whitespace, or up to and including a ';'.
        while let Some(&next) = chars.peek() {
            if next.is_whitespace() {
                break;
            }
            chars.next();
            if next == ';' {
                break;
            }
        }
        out.push(' ');
    }
    out.split_whitespace().collect::<Vec<&str>>().join(" ")
}

/// Appends one participant row per entry of `<side>.participants`.
fn push_participants(
    war: &GameObjectMap,
    war_id: i64,
    side: &'static str,
    rows: &mut Vec<ActiveWarParticipantRow>,
) {
    let side_map = match sub_map(war, side) {
        Some(m) => m,
        None => return,
    };
    let entries = match sub_array(side_map, "participants") {
        Some(a) => a,
        None => return,
    };
    for entry in entries {
        let entry = match entry {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => continue,
        };
        let character = match entity(entry, "character") {
            Some(c) => c,
            None => continue,
        };
        rows.push(ActiveWarParticipantRow {
            war_id,
            side,
            character,
            last_action: scalar(entry, "last_action").map(str::to_owned),
            contribution: array_of::<f64>(entry, "contribution"),
        });
    }
}

/// Appends one battle row per entry of `battle_results`, `position` being the index in that array.
fn push_battles(war: &GameObjectMap, war_id: i64, rows: &mut Vec<ActiveWarBattleRow>) {
    let results = match sub_array(war, "battle_results") {
        Some(a) => a,
        None => return,
    };
    for (position, result) in results.into_iter().enumerate() {
        let result = match result {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => continue,
        };
        let attacker = sub_map(result, "attacker");
        let defender = sub_map(result, "defender");
        rows.push(ActiveWarBattleRow {
            war_id,
            position: position as i64,
            province: entity(result, "province"),
            attacker_commander: attacker.and_then(|a| entity(a, "commander")),
            defender_commander: defender.and_then(|d| entity(d, "commander")),
            attacker_owner: attacker.and_then(|a| entity(a, "owner")),
            defender_owner: defender.and_then(|d| entity(d, "owner")),
            attacker_size: attacker.and_then(|a| int(a, "size")),
            defender_size: defender.and_then(|d| int(d, "size")),
            war_score: float(result, "war_score"),
            attacker_won: boolean(result, "attacker_won"),
            attacker_initiated: boolean(result, "attacker_initiated"),
        });
    }
}

/// Reads the rows of the active wars from the content of the `wars` section.
/// A war without a parsable id, start date, casus belli type or casus belli attacker/defender is
/// skipped together with its participants and battles.
pub fn parse_active_wars(base: &GameObjectMap) -> ActiveWars {
    let mut out = ActiveWars::default();
    let active = match sub_map(base, "active_wars") {
        Some(m) => m,
        None => return out,
    };
    for (key, value) in active.into_iter() {
        let war_id = match key.parse::<i64>() {
            Ok(id) => id,
            Err(_) => continue,
        };
        let war = match value {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => continue,
        };
        let cb = match sub_map(war, "casus_belli") {
            Some(cb) => cb,
            None => continue,
        };
        let (cb_type, start_date, attacker, defender) = match (
            scalar(cb, "type"),
            scalar(war, "start_date"),
            entity(cb, "attacker"),
            entity(cb, "defender"),
        ) {
            (Some(tp), Some(date), Some(attacker), Some(defender)) => {
                (tp.to_owned(), date.to_owned(), attacker, defender)
            }
            _ => continue,
        };
        out.wars.push(ActiveWarRow {
            id: war_id,
            name: clean_war_name(scalar(war, "name").unwrap_or("")),
            start_date,
            cb_type,
            attacker,
            defender,
            claimant: entity(cb, "claimant"),
            targeted_titles: array_of::<i64>(cb, "targeted_titles"),
            called_to_war: array_of::<i64>(war, "called_to_war"),
            attacker_war_score: sub_map(war, "attacker")
                .and_then(|side| float(side, "ticking_war_score")),
            defender_war_score: sub_map(war, "defender")
                .and_then(|side| float(side, "ticking_war_score")),
        });
        push_participants(war, war_id, "attacker", &mut out.participants);
        push_participants(war, war_id, "defender", &mut out.participants);
        push_battles(war, war_id, &mut out.battles);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::clean_war_name;

    #[test]
    fn test_clean_war_name() {
        // As the save writes it: the markup is delimited by U+0015 characters.
        let raw = "\u{15} \u{15}TOOLTIP:GAME_CONCEPT,holy_war Guerre sainte\u{15}\u{15} pour \u{15}ONCLICK:TITLE,4183 \u{15}TOOLTIP:LANDED_TITLE,4183 \u{15} Cheikat de Sebur\u{15}\u{15}\u{15}";
        assert_eq!(clean_war_name(raw), "Guerre sainte pour Cheikat de Sebur");
        let raw = "Guerre contre la tyrannie du \u{15}ONCLICK:CHARACTER,16984389 \u{15}TOOLTIP:CHARACTER,16984389 \u{15}L \u{15}high Duc\u{15}! \u{15}high Biejan II\u{15}!\u{15}!\u{15}!\u{15}!";
        assert_eq!(clean_war_name(raw), "Guerre contre la tyrannie du Duc Biejan II");
        let raw = " Conquête comtale \u{15}ONCLICK:TITLE,9879 \u{15}TOOLTIP:LANDED_TITLE,9879 \u{15}L; ndenyian\u{15}!\u{15}!\u{15}! de Attié";
        assert_eq!(clean_war_name(raw), "Conquête comtale ndenyian de Attié");
    }
}
