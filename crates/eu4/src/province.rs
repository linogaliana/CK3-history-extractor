//! The provinces and province_owners tables, extracted from the `provinces` section.

use paradox_core::parser::GameObjectMap;
use serde::Serialize;

use crate::util::{as_map, compare_dates, dated_entries, get_map, get_num, get_text, get_yes};

/// The date given to the owner a province has before any dated owner change.
const START_DATE: &str = "1444.11.11";

/// One row of the provinces table.
#[derive(Serialize)]
pub struct ProvinceRow {
    pub id: u32,
    pub name: Option<String>,
    pub owner: Option<String>,
    pub controller: Option<String>,
    pub culture: Option<String>,
    pub religion: Option<String>,
    pub base_tax: Option<f64>,
    pub base_production: Option<f64>,
    pub base_manpower: Option<f64>,
    pub trade_goods: Option<String>,
    pub is_city: bool,
}

/// One row of the province_owners table: the owner of a province from a given date on.
#[derive(Serialize)]
pub struct ProvinceOwnerRow {
    pub province_id: u32,
    pub date: String,
    pub owner: String,
}

/// Extracts the provinces and their owner history.
///
/// Province blocks are keyed by the negative id (`-183={...}` is province 183).
/// Provinces without an owner (sea, wasteland) are kept with null fields.
pub fn extract(provinces: &GameObjectMap) -> (Vec<ProvinceRow>, Vec<ProvinceOwnerRow>) {
    let mut province_rows = Vec::new();
    let mut owner_rows = Vec::new();
    for (key, value) in provinces {
        let (Some(id), Some(p)) = (province_id(key), as_map(value)) else {
            continue;
        };
        province_rows.push(province_row(id, p));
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
fn province_row(id: u32, p: &GameObjectMap) -> ProvinceRow {
    ProvinceRow {
        id,
        name: get_text(p, "name"),
        owner: get_text(p, "owner"),
        controller: get_text(p, "controller"),
        culture: get_text(p, "culture"),
        religion: get_text(p, "religion"),
        base_tax: get_num(p, "base_tax"),
        base_production: get_num(p, "base_production"),
        base_manpower: get_num(p, "base_manpower"),
        trade_goods: get_text(p, "trade_goods"),
        is_city: get_yes(p, "is_city"),
    }
}

/// Lists the owners of a province in date order.
///
/// The undated `owner` of the history block is dated to [START_DATE], then every dated owner
/// change follows.
fn owner_history(id: u32, p: &GameObjectMap) -> Vec<ProvinceOwnerRow> {
    let Some(history) = get_map(p, "history") else {
        return Vec::new();
    };
    let mut rows = Vec::new();
    if let Some(owner) = get_text(history, "owner") {
        rows.push(owner_row(id, START_DATE, owner));
    }
    for (date, entry) in dated_entries(Some(history)) {
        if let Some(owner) = get_text(entry, "owner") {
            rows.push(owner_row(id, date, owner));
        }
    }
    rows.sort_by(|a, b| compare_dates(&a.date, &b.date));
    rows
}

/// Builds one owner row.
fn owner_row(id: u32, date: &str, owner: String) -> ProvinceOwnerRow {
    ProvinceOwnerRow {
        province_id: id,
        date: date.to_string(),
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
        let (rows, owners) = extract(provinces);

        assert_eq!(rows.len(), 2);
        let paris = rows.iter().find(|r| r.id == 183).expect("Paris");
        assert_eq!(paris.name.as_deref(), Some("Paris"));
        assert!(paris.is_city);
        assert_eq!(paris.base_tax, Some(15.0));
        let sea = rows.iter().find(|r| r.id == 1).expect("sea province");
        assert!(sea.owner.is_none());

        let dates: Vec<(&str, &str)> = owners
            .iter()
            .map(|o| (o.date.as_str(), o.owner.as_str()))
            .collect();
        assert_eq!(
            dates,
            vec![
                ("1444.11.11", "ENG"),
                ("1450.1.1", "BUR"),
                ("1500.1.1", "FRA"),
            ]
        );
        assert!(owners.iter().all(|o| o.province_id == 183));
    }
}
