//! The ledger table: yearly series per country, from the top-level statistics sections
//! (`income_statistics`, `nation_size_statistics`, `score_statistics`, `inflation_statistics`).

use paradox_core::parser::GameObjectMap;
use serde::Serialize;

use crate::util::{as_str, get_map, get_text, maps_at, sorted_entries};

/// One row of the ledger table: the value of one statistic of one country in one year.
#[derive(Serialize)]
pub struct LedgerRow {
    pub tag: String,
    /// `income`, `nation_size`, `score` or `inflation`.
    pub statistic: &'static str,
    pub year: i64,
    pub value: f64,
}

/// Builds the rows of one statistics section.
///
/// The section holds `ledger_data={ name="TAG" data={ 1445=24 1446=24 ... } }` entries. Entries
/// without data and the `---` placeholder tag are skipped, and so are keys that are not years and
/// values that are not numbers. `statistic` is the name the rows of the section get.
pub fn ledger_rows(statistic: &'static str, section: &GameObjectMap) -> Vec<LedgerRow> {
    let mut rows = Vec::new();
    for entry in maps_at(section, "ledger_data") {
        let Some(tag) = get_text(entry, "name").filter(|t| t.as_str() != "---") else {
            continue;
        };
        let Some(data) = get_map(entry, "data") else {
            continue;
        };
        for (year, value) in sorted_entries(data) {
            let Ok(year) = year.parse::<i64>() else {
                continue;
            };
            let Some(value) = as_str(value).and_then(|s| s.trim().parse::<f64>().ok()) else {
                continue;
            };
            rows.push(LedgerRow {
                tag: tag.clone(),
                statistic,
                year,
                value,
            });
        }
    }
    rows
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_ledger_skips_placeholder_and_empty_entries() {
        let body = parse_text(
            "income_statistics={ \
                ledger_data={ name=\"FRA\" data={ 1445=24 1446=24.5 } } \
                ledger_data={ name=\"---\" data={ 1445=1 } } \
                ledger_data={ name=\"SPA\" } \
                ledger_data={ name=\"ENG\" data={ 1445=3 } } \
            }",
        );
        let rows = ledger_rows("income", body.as_map());

        assert_eq!(rows.len(), 3);
        let fra: Vec<&LedgerRow> = rows.iter().filter(|r| r.tag == "FRA").collect();
        assert_eq!(fra.len(), 2);
        assert_eq!(fra[0].statistic, "income");
        assert_eq!(fra[0].year, 1445);
        assert_eq!(fra[0].value, 24.0);
        assert_eq!(fra[1].year, 1446);
        assert_eq!(fra[1].value, 24.5);
        assert!(rows.iter().all(|r| r.tag != "---"));
        assert!(rows.iter().any(|r| r.tag == "ENG" && r.value == 3.0));
    }
}
