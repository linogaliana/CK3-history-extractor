//! The provinces and province_owners tables, extracted from the `provinces` section.

use paradox_core::{localizer::Localizer, parser::GameObjectMap};
use serde::Serialize;

use crate::util::{as_map, dated_entries, get_map, get_num, get_text, get_yes, localized};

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

/// Extracts the provinces and their owner history.
///
/// Province blocks are keyed by the negative id (`-183={...}` is province 183).
/// Provinces without an owner (sea, wasteland) are kept with null fields.
pub fn extract(
    provinces: &GameObjectMap,
    loc: &mut Localizer,
) -> (Vec<ProvinceRow>, Vec<ProvinceOwnerRow>) {
    let mut province_rows = Vec::new();
    let mut owner_rows = Vec::new();
    for (key, value) in provinces {
        let (Some(id), Some(p)) = (province_id(key), as_map(value)) else {
            continue;
        };
        province_rows.push(province_row(id, p, loc));
        owner_rows.extend(owner_history(id, p));
    }
    (province_rows, owner_rows)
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
        let (rows, owners) = extract(provinces, &mut Localizer::new());

        assert_eq!(rows.len(), 2);
        let paris = rows.iter().find(|r| r.id == 183).expect("Paris");
        assert_eq!(paris.name.as_deref(), Some("Paris"));
        assert!(paris.is_city);
        assert_eq!(paris.base_tax, Some(15.0));
        let sea = rows.iter().find(|r| r.id == 1).expect("sea province");
        assert!(sea.owner.is_none());

        let dates: Vec<(Option<&str>, &str)> = owners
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
        assert!(owners.iter().all(|o| o.province_id == 183));
    }
}
