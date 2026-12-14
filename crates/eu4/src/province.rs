//! The provinces, province_owners, province_history and advisors tables, extracted from the
//! `provinces` section.

use paradox_core::{
    localizer::Localizer,
    parser::{GameObjectMap, SaveFileValue},
};
use serde::Serialize;

use crate::util::{
    as_map, as_str, dated_entries, get_map, get_num, get_text, get_yes, is_date, localized,
    maps_at, sorted_entries, values_of,
};

/// One row of the provinces table.
#[derive(Serialize)]
pub struct ProvinceRow {
    pub id: u32,
    pub name: Option<String>,
    pub owner: Option<String>,
    pub controller: Option<String>,
    pub culture: Option<String>,
    /// The localised name of `culture`, null if the localisation has no entry for it.
    pub culture_name: Option<String>,
    pub religion: Option<String>,
    /// The localised name of `religion`, null if the localisation has no entry for it.
    pub religion_name: Option<String>,
    pub base_tax: Option<f64>,
    pub base_production: Option<f64>,
    pub base_manpower: Option<f64>,
    pub trade_goods: Option<String>,
    /// The localised name of `trade_goods`, null if the localisation has no entry for it.
    pub trade_goods_name: Option<String>,
    pub is_city: bool,
}

/// One row of the province_owners table: the owner of a province from a given date on.
#[derive(Serialize)]
pub struct ProvinceOwnerRow {
    pub province_id: u32,
    /// The history date of the change. Null for the owner the history starts with, which is
    /// the owner at the start of the recorded history (it may be earlier than the campaign).
    pub date: Option<String>,
    pub owner: String,
}

/// One row of the province_history table: one kept key of a province's history block.
#[derive(Serialize)]
pub struct ProvinceHistoryRow {
    pub province_id: u32,
    /// The date of the history entry. Null for the keys of the start state.
    pub date: Option<String>,
    /// The kind of change, e.g. `culture`, `base_tax`, `building` (set to yes) or
    /// `building_removed` (set to no).
    pub kind: String,
    /// The value set by the entry: the culture, religion or trade good key, the number, the
    /// yes/no flag, the name, or the building key.
    pub value: Option<String>,
    /// The localised name of `value`, null if the localisation has no entry for it.
    pub value_name: Option<String>,
}

/// One row of the advisors table: an advisor found in a province's history block.
#[derive(Serialize)]
pub struct AdvisorRow {
    /// The id of the advisor, it matches the advisor id of the save.
    pub id: Option<i64>,
    pub name: Option<String>,
    #[serde(rename = "type")]
    pub r#type: Option<String>,
    /// The localised name of `type`, null if the localisation has no entry for it.
    pub type_name: Option<String>,
    pub skill: Option<u32>,
    /// The province the advisor was found in.
    pub province_id: u32,
    pub culture: Option<String>,
    /// The localised name of `culture`, null if the localisation has no entry for it.
    pub culture_name: Option<String>,
    pub religion: Option<String>,
    /// The localised name of `religion`, null if the localisation has no entry for it.
    pub religion_name: Option<String>,
    pub date: Option<String>,
    pub death_date: Option<String>,
}

/// The tables built from the provinces section.
pub struct ProvinceTables {
    pub provinces: Vec<ProvinceRow>,
    pub owners: Vec<ProvinceOwnerRow>,
    pub history: Vec<ProvinceHistoryRow>,
    pub advisors: Vec<AdvisorRow>,
}

/// The buildings whose yes/no flag is kept in the province history.
const BUILDINGS: &[&str] = &[
    "marketplace",
    "trade_depot",
    "stock_exchange",
    "workshop",
    "counting_house",
    "temple",
    "cathedral",
    "courthouse",
    "town_hall",
    "university",
    "shipyard",
    "grand_shipyard",
    "dock",
    "drydock",
    "barracks",
    "training_fields",
    "regimental_camp",
    "conscription_center",
    "coastal_defence",
    "naval_battery",
    "fort_15th",
    "fort_16th",
    "fort_17th",
    "fort_18th",
    "farm_estate",
    "plantations",
    "textile",
    "mills",
    "weapons",
    "wharf",
    "tradecompany",
    "furnace",
    "ramparts",
    "soldier_households",
    "impressment_offices",
    "state_house",
    "native_earthwork",
    "native_palisade",
    "native_fortified_house",
    "native_three_sisters_field",
    "native_irrigation",
    "native_storehouse",
    "native_longhouse",
    "native_sweat_lodge",
    "native_great_trail",
    "native_ceremonial_fire_pit",
];

/// Extracts the provinces, their owner history, their history entries and their advisors.
///
/// Province blocks are keyed by the negative id (`-183={...}` is province 183).
/// Provinces without an owner (sea, wasteland) are kept with null fields.
pub fn extract(provinces: &GameObjectMap, loc: &mut Localizer) -> ProvinceTables {
    let mut tables = ProvinceTables {
        provinces: Vec::new(),
        owners: Vec::new(),
        history: Vec::new(),
        advisors: Vec::new(),
    };
    for (key, value) in provinces {
        let (Some(id), Some(p)) = (province_id(key), as_map(value)) else {
            continue;
        };
        tables.provinces.push(province_row(id, p, loc));
        tables.owners.extend(owner_history(id, p));
        tables.history.extend(history_rows(id, p, loc));
        tables.advisors.extend(advisor_rows(id, p, loc));
    }
    tables
}

/// Parses a province block key such as `-183` into the province id `183`.
fn province_id(key: &str) -> Option<u32> {
    let id = key.parse::<i64>().ok()?;
    u32::try_from(id.unsigned_abs()).ok()
}

/// Builds the provinces row of one province block.
fn province_row(id: u32, p: &GameObjectMap, loc: &mut Localizer) -> ProvinceRow {
    let culture = get_text(p, "culture");
    let religion = get_text(p, "religion");
    let trade_goods = get_text(p, "trade_goods");
    ProvinceRow {
        id,
        name: get_text(p, "name"),
        owner: get_text(p, "owner"),
        controller: get_text(p, "controller"),
        culture_name: culture.as_deref().and_then(|k| localized(loc, k)),
        culture,
        religion_name: religion.as_deref().and_then(|k| localized(loc, k)),
        religion,
        base_tax: get_num(p, "base_tax"),
        base_production: get_num(p, "base_production"),
        base_manpower: get_num(p, "base_manpower"),
        trade_goods_name: trade_goods.as_deref().and_then(|k| localized(loc, k)),
        trade_goods,
        is_city: get_yes(p, "is_city"),
    }
}

/// Lists the owners of a province: the undated `owner` of the history block first (date null),
/// then every dated owner change in date order.
fn owner_history(id: u32, p: &GameObjectMap) -> Vec<ProvinceOwnerRow> {
    let Some(history) = get_map(p, "history") else {
        return Vec::new();
    };
    let mut rows = Vec::new();
    if let Some(owner) = get_text(history, "owner") {
        rows.push(owner_row(id, None, owner));
    }
    for (date, entry) in dated_entries(Some(history)) {
        if let Some(owner) = get_text(entry, "owner") {
            rows.push(owner_row(id, Some(date), owner));
        }
    }
    rows
}

/// Builds one owner row.
fn owner_row(id: u32, date: Option<&str>, owner: String) -> ProvinceOwnerRow {
    ProvinceOwnerRow {
        province_id: id,
        date: date.map(str::to_string),
        owner,
    }
}

/// Lists the kept keys of a province's history block: the undated ones first (sorted by key),
/// then the dated entries in date order.
fn history_rows(id: u32, p: &GameObjectMap, loc: &mut Localizer) -> Vec<ProvinceHistoryRow> {
    let Some(history) = get_map(p, "history") else {
        return Vec::new();
    };
    let mut rows = Vec::new();
    for (key, value) in sorted_entries(history) {
        if !is_date(key) {
            push_history(&mut rows, id, None, key, value, loc);
        }
    }
    for (date, entry) in dated_entries(Some(history)) {
        for (key, value) in sorted_entries(entry) {
            push_history(&mut rows, id, Some(date), key, value, loc);
        }
    }
    rows
}

/// Adds the rows of one history key. A repeated key stored as a list gives one row per value.
fn push_history(
    rows: &mut Vec<ProvinceHistoryRow>,
    id: u32,
    date: Option<&str>,
    key: &str,
    value: &SaveFileValue,
    loc: &mut Localizer,
) {
    for raw in values_of(value).into_iter().filter_map(as_str) {
        if let Some((kind, value, value_name)) = history_entry(key, raw, loc) {
            rows.push(ProvinceHistoryRow {
                province_id: id,
                date: date.map(str::to_string),
                kind,
                value: Some(value),
                value_name,
            });
        }
    }
}

/// Decides whether a history key is kept. Returns its kind, its value and the localised name of
/// the value. Keys that are not kept give None.
fn history_entry(
    key: &str,
    raw: &str,
    loc: &mut Localizer,
) -> Option<(String, String, Option<String>)> {
    let (kind, value, value_name) = match key {
        "culture" | "religion" | "trade_goods" => (key, raw.to_string(), localized(loc, raw)),
        "base_tax" | "base_production" | "base_manpower" | "is_city" | "hre" | "name"
        | "capital" => (key, raw.to_string(), None),
        _ if BUILDINGS.contains(&key) => {
            let name =
                localized(loc, &format!("building_{}", key)).or_else(|| localized(loc, key));
            match raw {
                "yes" => ("building", key.to_string(), name),
                "no" => ("building_removed", key.to_string(), name),
                _ => return None,
            }
        }
        _ => return None,
    };
    Some((kind.to_string(), value, value_name))
}

/// Builds the advisor rows of one province: the advisors of the undated history first, then the
/// advisors of the dated entries in date order.
fn advisor_rows(id: u32, p: &GameObjectMap, loc: &mut Localizer) -> Vec<AdvisorRow> {
    let Some(history) = get_map(p, "history") else {
        return Vec::new();
    };
    let mut advisors = maps_at(history, "advisor");
    for (_, entry) in dated_entries(Some(history)) {
        advisors.extend(maps_at(entry, "advisor"));
    }
    advisors
        .into_iter()
        .map(|a| advisor_row(id, a, loc))
        .collect()
}

/// Builds one advisor row from an `advisor` block.
fn advisor_row(id: u32, a: &GameObjectMap, loc: &mut Localizer) -> AdvisorRow {
    let r#type = get_text(a, "type");
    let culture = get_text(a, "culture");
    let religion = get_text(a, "religion");
    AdvisorRow {
        id: get_map(a, "id").and_then(|m| get_num(m, "id")),
        name: get_text(a, "name"),
        type_name: r#type.as_deref().and_then(|k| localized(loc, k)),
        r#type,
        skill: get_num(a, "skill"),
        province_id: id,
        culture_name: culture.as_deref().and_then(|k| localized(loc, k)),
        culture,
        religion_name: religion.as_deref().and_then(|k| localized(loc, k)),
        religion,
        date: get_text(a, "date"),
        death_date: get_text(a, "death_date"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_owner_history_is_ordered() {
        let body = parse_text(
            "provinces={ \
                -183={ name=\"Paris\" owner=\"FRA\" is_city=yes base_tax=15.000 \
                    history={ \
                        owner=\"ENG\" \
                        1500.1.1={ owner=\"FRA\" } \
                        1450.1.1={ owner=\"BUR\" } \
                        1400.1.1={ base_tax=3.000 } \
                    } } \
                -1={ name=\"Sea\" } \
            }",
        );
        let provinces = body.as_map();
        let tables = extract(provinces, &mut Localizer::new());

        assert_eq!(tables.provinces.len(), 2);
        let paris = tables.provinces.iter().find(|r| r.id == 183).expect("Paris");
        assert_eq!(paris.name.as_deref(), Some("Paris"));
        assert!(paris.is_city);
        assert_eq!(paris.base_tax, Some(15.0));
        let sea = tables.provinces.iter().find(|r| r.id == 1).expect("sea province");
        assert!(sea.owner.is_none());

        let dates: Vec<(Option<&str>, &str)> = tables
            .owners
            .iter()
            .map(|o| (o.date.as_deref(), o.owner.as_str()))
            .collect();
        assert_eq!(
            dates,
            vec![
                (None, "ENG"),
                (Some("1450.1.1"), "BUR"),
                (Some("1500.1.1"), "FRA"),
            ]
        );
        assert!(tables.owners.iter().all(|o| o.province_id == 183));
    }

    #[test]
    fn test_history_rows_and_advisors() {
        let body = parse_text(
            "provinces={ \
                -183={ name=\"Paris\" history={ \
                    owner=\"FRA\" capital=\"Paris\" is_city=yes culture=cosmopolitan_french \
                    temple=yes \
                    advisor={ name=\"Pierre d'Ailly\" type=natural_scientist skill=1 location=183 \
                        culture=cosmopolitan_french religion=catholic date=1378.1.1 \
                        death_date=1420.8.9 id={ id=383 type=51 } } \
                    1600.1.1={ university=yes } \
                    1450.1.1={ culture=occitain } \
                    1520.3.1={ religion=reformed } \
                    1650.1.1={ temple=no base_tax=10.000 } \
                    1710.1.1={ advisor={ name=\"Someone\" type=statesman skill=2 date=1710.1.1 \
                        id={ id=500 type=12 } } } \
                    1750.1.1={ controller={ tag=\"ENG\" } } \
                } } \
            }",
        );
        let tables = extract(body.as_map(), &mut Localizer::new());

        let history: Vec<(Option<&str>, &str, &str)> = tables
            .history
            .iter()
            .map(|h| {
                (
                    h.date.as_deref(),
                    h.kind.as_str(),
                    h.value.as_deref().unwrap_or(""),
                )
            })
            .collect();
        assert_eq!(
            history,
            vec![
                (None, "capital", "Paris"),
                (None, "culture", "cosmopolitan_french"),
                (None, "is_city", "yes"),
                (None, "building", "temple"),
                (Some("1450.1.1"), "culture", "occitain"),
                (Some("1520.3.1"), "religion", "reformed"),
                (Some("1600.1.1"), "building", "university"),
                (Some("1650.1.1"), "base_tax", "10.000"),
                (Some("1650.1.1"), "building_removed", "temple"),
            ]
        );
        assert!(tables.history.iter().all(|h| h.province_id == 183));

        assert_eq!(tables.advisors.len(), 2);
        let pierre = tables
            .advisors
            .iter()
            .find(|a| a.name.as_deref() == Some("Pierre d'Ailly"))
            .expect("undated advisor");
        assert_eq!(pierre.id, Some(383));
        assert_eq!(pierre.r#type.as_deref(), Some("natural_scientist"));
        assert_eq!(pierre.skill, Some(1));
        assert_eq!(pierre.province_id, 183);
        assert_eq!(pierre.date.as_deref(), Some("1378.1.1"));
        assert_eq!(pierre.death_date.as_deref(), Some("1420.8.9"));
        let someone = tables
            .advisors
            .iter()
            .find(|a| a.name.as_deref() == Some("Someone"))
            .expect("dated advisor");
        assert_eq!(someone.id, Some(500));
        assert_eq!(someone.date.as_deref(), Some("1710.1.1"));
    }
}
