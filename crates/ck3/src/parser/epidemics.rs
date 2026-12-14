//! Epidemics, read from the top-level `epidemics` section of the save and flattened into two row
//! tables: `epidemics` and `epidemic_provinces`.
//!
//! Every optional key is read tolerantly: a missing or malformed optional value becomes None or an
//! empty list, and an entry that is not a map (such as the bare `none` the save writes) is skipped.

use serde::Serialize;

use crate::display::Localizer;

use super::{
    wars::{array_of, first_localized, float, id_entries, int, scalar, sub_map},
    GameObjectMap,
};

/// One row of `epidemics.parquet`.
#[derive(Serialize)]
pub struct EpidemicRow {
    pub id: i64,
    /// The epidemic type key, e.g. `typhus`. Written as the `type` column.
    #[serde(rename = "type")]
    pub kind: Option<String>,
    /// The localised epidemic type, filled by [localize_epidemics].
    pub type_name: Option<String>,
    /// The intensity key, e.g. `major`.
    pub intensity: Option<String>,
    /// The localised intensity, filled by [localize_epidemics].
    pub intensity_name: Option<String>,
    pub name: Option<String>,
    /// The creation date as the save writes it, `Y.M.D`.
    pub creation_date: Option<String>,
    pub start_province: Option<i64>,
    pub max_provinces: Option<i64>,
    pub num_infected_provinces: Option<i64>,
    pub num_infected_characters: Option<i64>,
    pub num_character_deaths: Option<i64>,
    /// The ids of the infected characters, empty when the save lists none.
    pub characters: Vec<i64>,
}

/// One row of `epidemic_provinces.parquet`, one per province in an epidemic's `provinces`.
#[derive(Serialize)]
pub struct EpidemicProvinceRow {
    pub epidemic_id: i64,
    pub province: i64,
    /// The dates are kept as the save writes them, `Y.M.D`.
    pub start_date: Option<String>,
    pub max_infection_date: Option<String>,
    pub recovery_start_date: Option<String>,
    pub end_date: Option<String>,
    pub infection_rate: Option<f64>,
}

/// The rows of all epidemics found in a save's `epidemics` section.
#[derive(Default)]
pub struct Epidemics {
    pub epidemics: Vec<EpidemicRow>,
    pub provinces: Vec<EpidemicProvinceRow>,
}

/// Reads the rows of the epidemics from the content of the `epidemics` section.
pub fn parse_epidemics(section: &GameObjectMap) -> Epidemics {
    let mut out = Epidemics::default();
    let database = match sub_map(section, "database") {
        Some(m) => m,
        None => return out,
    };
    for (id, epi) in id_entries(database) {
        out.epidemics.push(EpidemicRow {
            id,
            kind: scalar(epi, "type").map(str::to_owned),
            type_name: None,
            intensity: scalar(epi, "intensity").map(str::to_owned),
            intensity_name: None,
            name: scalar(epi, "name").map(str::to_owned),
            creation_date: scalar(epi, "creation_date").map(str::to_owned),
            start_province: int(epi, "start_province"),
            max_provinces: int(epi, "max_provinces"),
            num_infected_provinces: int(epi, "num_infected_provinces"),
            num_infected_characters: int(epi, "num_infected_characters"),
            num_character_deaths: int(epi, "num_character_deaths"),
            characters: array_of::<i64>(epi, "characters"),
        });
        out.provinces.extend(province_rows(id, epi));
    }
    out
}

/// The province rows of one epidemic, sorted by province id.
fn province_rows(epidemic_id: i64, epi: &GameObjectMap) -> Vec<EpidemicProvinceRow> {
    let provinces = match sub_map(epi, "provinces") {
        Some(m) => m,
        None => return Vec::new(),
    };
    id_entries(provinces)
        .into_iter()
        .map(|(province, p)| EpidemicProvinceRow {
            epidemic_id,
            province,
            start_date: scalar(p, "start_date").map(str::to_owned),
            max_infection_date: scalar(p, "max_infection_date").map(str::to_owned),
            recovery_start_date: scalar(p, "recovery_start_date").map(str::to_owned),
            end_date: scalar(p, "end_date").map(str::to_owned),
            infection_rate: float(p, "infection_rate"),
        })
        .collect()
}

/// The keys an epidemic type (e.g. `typhus`) may be localised under, in order.
fn type_candidates(epidemic_type: &str) -> Vec<String> {
    vec![
        format!("epidemic_{epidemic_type}"),
        epidemic_type.to_owned(),
        format!("{epidemic_type}_name"),
        format!("epidemic_type_{epidemic_type}"),
    ]
}

/// The keys an intensity (e.g. `major`) may be localised under, in order.
fn intensity_candidates(intensity: &str) -> Vec<String> {
    vec![
        format!("epidemic_intensity_{intensity}"),
        format!("{intensity}_epidemic"),
        format!("epidemic_{intensity}"),
    ]
}

/// Fills `type_name` and `intensity_name` of every row from the localisation data.
/// A name stays None when none of the candidate keys is known.
pub fn localize_epidemics(rows: &mut [EpidemicRow], localization: &mut Localizer) {
    for row in rows.iter_mut() {
        row.type_name = row
            .kind
            .as_deref()
            .and_then(|t| first_localized(&type_candidates(t), localization));
        row.intensity_name = row
            .intensity
            .as_deref()
            .and_then(|i| first_localized(&intensity_candidates(i), localization));
    }
}

#[cfg(test)]
mod tests {
    use super::{intensity_candidates, type_candidates};

    #[test]
    fn candidates_start_with_the_prefixed_key() {
        assert_eq!(type_candidates("typhus")[0], "epidemic_typhus");
        assert_eq!(intensity_candidates("major")[0], "epidemic_intensity_major");
    }
}
