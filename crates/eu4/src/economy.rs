//! The country_economy table, one row per existing country of the `countries` section.

use paradox_core::parser::GameObjectMap;
use serde::Serialize;

use crate::util::{as_str, existing_countries, get_map, get_num, maps_at, values_of};

/// One row of the country_economy table.
///
/// The `ledger` block gives the income and expense tables: index 0 of the income table is taxes,
/// 1 production, 2 trade, 3 gold. The expense table indices are not labelled.
#[derive(Serialize)]
pub struct EconomyRow {
    pub tag: String,
    pub treasury: Option<f64>,
    /// The save's `estimated_monthly_income`.
    pub monthly_income: Option<f64>,
    /// The save's `ledger.lastmonthincome`.
    pub last_month_income: Option<f64>,
    /// The save's `ledger.lastmonthexpense`.
    pub last_month_expense: Option<f64>,
    pub last_month_income_table: Option<Vec<f64>>,
    pub last_month_expense_table: Option<Vec<f64>>,
    pub last_year_income: Option<Vec<f64>>,
    pub last_year_expense: Option<Vec<f64>>,
    /// The number of `loan` blocks.
    pub loans: i64,
    /// The sum of the `amount` of the loans.
    pub debt: f64,
    pub inflation: Option<f64>,
    pub manpower: Option<f64>,
    pub max_manpower: Option<f64>,
    pub sailors: Option<f64>,
    pub max_sailors: Option<f64>,
    pub development: Option<f64>,
    pub prestige: Option<f64>,
    pub stability: Option<f64>,
    pub legitimacy: Option<f64>,
    pub army_tradition: Option<f64>,
    pub navy_tradition: Option<f64>,
    pub mercantilism: Option<f64>,
    pub great_power_score: Option<f64>,
    pub score_place: Option<i64>,
    pub navy_strength: Option<f64>,
    /// The number of `regiment` entries in the country's `army` blocks.
    pub regiments: i64,
    /// The number of `ship` entries in the country's `navy` blocks.
    pub ships: i64,
}

/// Builds one economy row per existing country. `countries` is the body of the `countries` section.
pub fn economy_rows(countries: &GameObjectMap) -> Vec<EconomyRow> {
    existing_countries(countries)
        .into_iter()
        .map(|(tag, country)| economy_row(tag, country))
        .collect()
}

/// Builds the economy row of one country block.
fn economy_row(tag: &str, c: &GameObjectMap) -> EconomyRow {
    let ledger = get_map(c, "ledger");
    let debt: f64 = maps_at(c, "loan")
        .into_iter()
        .filter_map(|loan| get_num::<f64>(loan, "amount"))
        .sum();
    EconomyRow {
        tag: tag.to_string(),
        treasury: get_num(c, "treasury"),
        monthly_income: get_num(c, "estimated_monthly_income"),
        last_month_income: ledger.and_then(|l| get_num(l, "lastmonthincome")),
        last_month_expense: ledger.and_then(|l| get_num(l, "lastmonthexpense")),
        last_month_income_table: ledger.and_then(|l| number_list(l, "lastmonthincometable")),
        last_month_expense_table: ledger.and_then(|l| number_list(l, "lastmonthexpensetable")),
        last_year_income: ledger.and_then(|l| number_list(l, "lastyearincome")),
        last_year_expense: ledger.and_then(|l| number_list(l, "lastyearexpense")),
        loans: maps_at(c, "loan").len() as i64,
        debt,
        inflation: get_num(c, "inflation"),
        manpower: get_num(c, "manpower"),
        max_manpower: get_num(c, "max_manpower"),
        sailors: get_num(c, "sailors"),
        max_sailors: get_num(c, "max_sailors"),
        development: get_num(c, "development"),
        prestige: get_num(c, "prestige"),
        stability: get_num(c, "stability"),
        legitimacy: get_num(c, "legitimacy"),
        army_tradition: get_num(c, "army_tradition"),
        navy_tradition: get_num(c, "navy_tradition"),
        mercantilism: get_num(c, "mercantilism"),
        great_power_score: get_num(c, "great_power_score"),
        score_place: get_num(c, "score_place"),
        navy_strength: get_num(c, "navy_strength"),
        regiments: count_items(c, "army", "regiment"),
        ships: count_items(c, "navy", "ship"),
    }
}

/// Reads a block of plain numbers, e.g. `lastyearincome={ 1780.7 2023.4 }`.
/// Returns None if the key is missing or an element is not a number.
fn number_list(ledger: &GameObjectMap, key: &str) -> Option<Vec<f64>> {
    let value = ledger.get(key)?;
    values_of(value)
        .into_iter()
        .map(|v| as_str(v)?.trim().parse::<f64>().ok())
        .collect()
}

/// Counts the `item` entries inside every `block` of the country, e.g. the regiments of its armies.
/// Both the block and the item may be a single entry or a list of entries.
fn count_items(c: &GameObjectMap, block: &str, item: &str) -> i64 {
    maps_at(c, block)
        .into_iter()
        .map(|b| maps_at(b, item).len() as i64)
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_economy_row_of_existing_country() {
        let body = parse_text(
            "countries={ \
                FRA={ num_of_cities=145 treasury=2259.699 score_place=3 \
                    estimated_monthly_income=407.979 \
                    ledger={ \
                        lastmonthincome=407.979 \
                        lastmonthincometable={ 150.064 130.702 127.213 0.000 } \
                        lastyearincome={ 1780.764 2023.458 } \
                        lastyearexpense={ 757.321 92.532 } \
                    } \
                    loan={ amount=964 } \
                    loan={ amount=1365 } \
                    army={ regiment={ name=\"a\" } regiment={ name=\"b\" } } \
                    army={ regiment={ name=\"c\" } } \
                    navy={ ship={ name=\"x\" } } \
                } \
                SPA={ num_of_cities=0 treasury=5 } \
            }",
        );
        let rows = economy_rows(body.as_map());

        assert_eq!(rows.len(), 1);
        let fra = &rows[0];
        assert_eq!(fra.tag, "FRA");
        assert_eq!(fra.treasury, Some(2259.699));
        assert_eq!(fra.monthly_income, Some(407.979));
        assert_eq!(fra.score_place, Some(3));
        assert_eq!(fra.last_month_income, Some(407.979));
        assert_eq!(fra.last_month_expense, None);
        assert_eq!(
            fra.last_month_income_table,
            Some(vec![150.064, 130.702, 127.213, 0.0])
        );
        assert_eq!(fra.last_month_expense_table, None);
        assert_eq!(fra.last_year_income, Some(vec![1780.764, 2023.458]));
        assert_eq!(fra.last_year_expense, Some(vec![757.321, 92.532]));
        assert_eq!(fra.loans, 2);
        assert_eq!(fra.debt, 2329.0);
        assert_eq!(fra.regiments, 3);
        assert_eq!(fra.ships, 1);
    }
}
