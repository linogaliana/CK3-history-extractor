//! The hre, hre_emperors and great_powers tables, from the top-level `empire` and
//! `great_powers` sections.

use paradox_core::parser::GameObjectMap;
use serde::Serialize;

use crate::util::{compare_dates, get_num, get_text, get_yes, maps_at, strings_at};

/// One row of the hre table: the state of the Holy Roman Empire.
#[derive(Serialize)]
pub struct HreRow {
    /// The tag of the current emperor.
    pub emperor: Option<String>,
    pub imperial_influence: Option<f64>,
    /// The tags of the electors.
    pub electors: Vec<String>,
    pub hre_inheritable: bool,
    pub allows_female_emperor: bool,
}

/// One row of the hre_emperors table: a past emperor, in the order they were elected.
#[derive(Serialize)]
pub struct HreEmperorRow {
    /// The 0-based place of the emperor in the date order.
    pub position: u32,
    pub date: Option<String>,
    pub country: Option<String>,
    /// The id of the ruler, it matches the `id` column of the rulers table.
    pub monarch_id: Option<i64>,
}

/// One row of the great_powers table: an original great power and its rank.
#[derive(Serialize)]
pub struct GreatPowerRow {
    pub rank: Option<u32>,
    pub country: Option<String>,
    pub value: Option<f64>,
}

/// Builds the hre row and the emperor rows from the body of the `empire` section.
/// The emperors are sorted by date.
pub fn hre_rows(empire: &GameObjectMap) -> (Vec<HreRow>, Vec<HreEmperorRow>) {
    let hre = HreRow {
        emperor: get_text(empire, "emperor"),
        imperial_influence: get_num(empire, "imperial_influence"),
        electors: strings_at(empire, "electors"),
        hre_inheritable: get_yes(empire, "hre_inheritable"),
        allows_female_emperor: get_yes(empire, "allows_female_emperor"),
    };
    let mut emperors: Vec<HreEmperorRow> = maps_at(empire, "old_emperor")
        .into_iter()
        .map(|e| HreEmperorRow {
            position: 0,
            date: get_text(e, "date"),
            country: get_text(e, "country"),
            monarch_id: get_num(e, "id"),
        })
        .collect();
    emperors.sort_by(|a, b| {
        compare_dates(
            a.date.as_deref().unwrap_or(""),
            b.date.as_deref().unwrap_or(""),
        )
    });
    for (position, row) in emperors.iter_mut().enumerate() {
        row.position = position as u32;
    }
    (vec![hre], emperors)
}

/// Builds the great_powers rows from the body of the `great_powers` section.
/// Only the `original` entries are kept, sorted by rank.
pub fn great_power_rows(great_powers: &GameObjectMap) -> Vec<GreatPowerRow> {
    let mut rows: Vec<GreatPowerRow> = maps_at(great_powers, "original")
        .into_iter()
        .map(|g| GreatPowerRow {
            rank: get_num(g, "rank"),
            country: get_text(g, "country"),
            value: get_num(g, "value"),
        })
        .collect();
    rows.sort_by_key(|r| r.rank);
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_hre_emperors_are_sorted_and_great_powers_ranked() {
        let body = parse_text(
            "empire={ \
                emperor=\"THU\" imperial_influence=0.000 hre_inheritable=no allows_female_emperor=yes \
                electors={ TRI BRA THU TNT NSA LOR ROT } \
                old_emperor={ id=13051 country=\"HAB\" date=1514.3.26 } \
                old_emperor={ id=3671 country=\"HAB\" date=1493.8.21 } \
            }",
        );
        let (hre, emperors) = hre_rows(body.as_map());

        assert_eq!(hre.len(), 1);
        assert_eq!(hre[0].emperor.as_deref(), Some("THU"));
        assert_eq!(hre[0].imperial_influence, Some(0.0));
        assert!(!hre[0].hre_inheritable);
        assert!(hre[0].allows_female_emperor);
        let electors: Vec<&str> = hre[0].electors.iter().map(String::as_str).collect();
        assert_eq!(electors, vec!["TRI", "BRA", "THU", "TNT", "NSA", "LOR", "ROT"]);

        assert_eq!(emperors.len(), 2);
        assert_eq!(emperors[0].position, 0);
        assert_eq!(emperors[0].date.as_deref(), Some("1493.8.21"));
        assert_eq!(emperors[0].monarch_id, Some(3671));
        assert_eq!(emperors[1].position, 1);
        assert_eq!(emperors[1].monarch_id, Some(13051));
    }

    #[test]
    fn test_great_powers_sorted_by_rank() {
        let body = parse_text(
            "great_powers={ \
                frenzy=600 \
                original={ rank=2 country=\"SPA\" value=2982.000 } \
                original={ rank=1 country=\"TUR\" value=5174.000 } \
                leaving={ } \
            }",
        );
        let rows = great_power_rows(body.as_map());

        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].rank, Some(1));
        assert_eq!(rows[0].country.as_deref(), Some("TUR"));
        assert_eq!(rows[0].value, Some(5174.0));
        assert_eq!(rows[1].country.as_deref(), Some("SPA"));
    }
}
