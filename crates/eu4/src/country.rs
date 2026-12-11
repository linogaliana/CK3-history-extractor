//! The countries and rulers tables, extracted from the `countries` section.

use std::str::FromStr;

use paradox_core::{localizer::Localizer, parser::GameObjectMap};
use serde::Serialize;

use crate::util::{
    as_array, as_map, as_str, compare_dates, dated_entries, get_map, get_num, get_text, localized,
    maps_at,
};

/// The keys of ruler entries found in a country history, with the kind of row each one gives.
/// Every `monarch*` key is a monarch: the key says how they came to the throne.
const RULER_KEYS: [(&str, &str); 7] = [
    ("monarch", "monarch"),
    ("monarch_heir", "monarch"),
    ("monarch_consort", "monarch"),
    ("monarch_foreign_heir", "monarch"),
    ("heir", "heir"),
    ("queen", "queen"),
    ("consort", "consort"),
];

/// One row of the countries table.
#[derive(Serialize)]
pub struct CountryRow {
    pub tag: String,
    /// The save's own name for the country if it has one, else the localised tag.
    pub name: String,
    pub adjective: Option<String>,
    pub capital: Option<u32>,
    pub government: Option<String>,
    /// The localised name of `government`, null if the localisation has no entry for it.
    pub government_name: Option<String>,
    pub government_rank: Option<u32>,
    pub primary_culture: Option<String>,
    /// The localised name of `primary_culture`, null if the localisation has no entry for it.
    pub culture_name: Option<String>,
    pub religion: Option<String>,
    /// The localised name of `religion`, null if the localisation has no entry for it.
    pub religion_name: Option<String>,
    pub technology_group: Option<String>,
    /// The localised name of `technology_group`, null if the localisation has no entry for it.
    pub technology_group_name: Option<String>,
    /// The map colour as `#rrggbb`.
    pub map_color: Option<String>,
    pub is_player: bool,
    pub num_of_cities: Option<u32>,
}

/// One row of the rulers table: a monarch, heir or queen with the date they appear under.
#[derive(Serialize)]
pub struct RulerRow {
    pub tag: String,
    /// `monarch`, `heir`, `queen` or `consort`.
    pub kind: &'static str,
    /// The history key of a monarch: `monarch`, `monarch_heir`, `monarch_consort` or
    /// `monarch_foreign_heir`. Null for the other kinds.
    pub accession: Option<&'static str>,
    pub id: Option<u32>,
    pub name: Option<String>,
    pub dynasty: Option<String>,
    pub adm: Option<i32>,
    pub dip: Option<i32>,
    pub mil: Option<i32>,
    pub birth_date: Option<String>,
    pub death_date: Option<String>,
    /// The history date key under which the ruler appears.
    pub date: String,
    /// The name of the monarch the heir is going to become. Heirs only.
    pub monarch_name: Option<String>,
    /// The date of the next monarch of the same country. Monarchs only, null for the last one.
    pub reign_end: Option<String>,
}

/// Extracts the countries that ever existed and their rulers.
///
/// A country is kept if it has cities or at least one monarch in its history.
/// `player_tag` marks the player's country.
pub fn extract(
    countries: &GameObjectMap,
    player_tag: Option<&str>,
    loc: &mut Localizer,
) -> (Vec<CountryRow>, Vec<RulerRow>) {
    let mut country_rows = Vec::new();
    let mut ruler_rows = Vec::new();
    for (tag, value) in countries {
        let Some(country) = as_map(value) else {
            continue;
        };
        let rulers = rulers_of(tag, country);
        let cities: u32 = get_num(country, "num_of_cities").unwrap_or(0);
        let has_monarch = rulers.iter().any(|r| r.kind == "monarch");
        if cities == 0 && !has_monarch {
            continue;
        }
        country_rows.push(country_row(tag, country, player_tag, loc));
        ruler_rows.extend(rulers);
    }
    (country_rows, ruler_rows)
}

/// Builds the countries row of one country block.
fn country_row(
    tag: &str,
    c: &GameObjectMap,
    player_tag: Option<&str>,
    loc: &mut Localizer,
) -> CountryRow {
    let history = get_map(c, "history");
    let name = get_text(c, "name")
        .unwrap_or_else(|| localized(loc, tag).unwrap_or_else(|| tag.to_string()));
    let adjective = localized(loc, &format!("{}_ADJ", tag));
    let government = get_map(c, "government")
        .and_then(|g| get_text(g, "government"))
        .or_else(|| text_field(c, history, "government"));
    let primary_culture = text_field(c, history, "primary_culture");
    let culture_name = primary_culture.as_deref().and_then(|k| localized(loc, k));
    let religion = text_field(c, history, "religion");
    let religion_name = religion.as_deref().and_then(|k| localized(loc, k));
    let government_name = government.as_deref().and_then(|k| localized(loc, k));
    let technology_group = text_field(c, history, "technology_group");
    let technology_group_name = technology_group.as_deref().and_then(|k| localized(loc, k));
    CountryRow {
        tag: tag.to_string(),
        name,
        adjective,
        capital: num_field(c, history, "capital"),
        government,
        government_name,
        government_rank: num_field(c, history, "government_rank"),
        primary_culture,
        culture_name,
        religion,
        religion_name,
        technology_group,
        technology_group_name,
        map_color: get_map(c, "colors").and_then(map_color_hex),
        is_player: player_tag == Some(tag),
        num_of_cities: get_num(c, "num_of_cities"),
    }
}

/// Reads a number from the country block, falling back to the history block.
fn num_field<T: FromStr>(c: &GameObjectMap, history: Option<&GameObjectMap>, key: &str) -> Option<T> {
    get_num(c, key).or_else(|| history.and_then(|h| get_num(h, key)))
}

/// Reads a text from the country block, falling back to the history block.
fn text_field(c: &GameObjectMap, history: Option<&GameObjectMap>, key: &str) -> Option<String> {
    get_text(c, key).or_else(|| history.and_then(|h| get_text(h, key)))
}

/// Turns `colors.map_color={ r g b }` into a `#rrggbb` string.
fn map_color_hex(colors: &GameObjectMap) -> Option<String> {
    let rgb = colors.get("map_color").and_then(as_array)?;
    let channels: Vec<u8> = rgb
        .into_iter()
        .map(|v| as_str(v)?.parse::<u8>().ok())
        .collect::<Option<_>>()?;
    match channels.as_slice() {
        [r, g, b] => Some(format!("#{:02x}{:02x}{:02x}", r, g, b)),
        _ => None,
    }
}

/// Collects the monarchs, heirs and queens of one country, sorted by date, with their reign ends.
pub fn rulers_of(tag: &str, country: &GameObjectMap) -> Vec<RulerRow> {
    let mut rulers = Vec::new();
    for (date, entry) in dated_entries(get_map(country, "history")) {
        for (key, kind) in RULER_KEYS {
            for m in maps_at(entry, key) {
                rulers.push(ruler_row(tag, kind, key, date, m));
            }
        }
    }
    set_reign_ends(&mut rulers);
    rulers
}

/// Builds one ruler row from its block. `key` is the history key the block was found under.
fn ruler_row(
    tag: &str,
    kind: &'static str,
    key: &'static str,
    date: &str,
    m: &GameObjectMap,
) -> RulerRow {
    RulerRow {
        tag: tag.to_string(),
        kind,
        accession: (kind == "monarch").then_some(key),
        id: get_map(m, "id").and_then(|i| get_num(i, "id")),
        name: get_text(m, "name"),
        dynasty: get_text(m, "dynasty"),
        adm: get_num(m, "ADM"),
        dip: get_num(m, "DIP"),
        mil: get_num(m, "MIL"),
        birth_date: get_text(m, "birth_date"),
        death_date: get_text(m, "death_date"),
        date: date.to_string(),
        monarch_name: if kind == "heir" {
            // Heirs only: the name of the monarch they are going to become.
            get_text(m, "monarch_name")
        } else {
            None
        },
        reign_end: None,
    }
}

/// Sets `reign_end` of every monarch to the date of the next monarch of the same country.
/// The rulers must belong to one country.
fn set_reign_ends(rulers: &mut [RulerRow]) {
    let mut monarchs: Vec<usize> = (0..rulers.len())
        .filter(|&i| rulers[i].kind == "monarch")
        .collect();
    monarchs.sort_by(|&a, &b| compare_dates(&rulers[a].date, &rulers[b].date));
    for pair in monarchs.windows(2) {
        let next_date = rulers[pair[1]].date.clone();
        rulers[pair[0]].reign_end = Some(next_date);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_rulers_with_reign_end() {
        let body = parse_text(
            "countries={ FRA={ history={ \
                1380.9.16={ monarch={ name=\"Charles VI\" ADM=0 DIP=0 MIL=0 dynasty=\"de Valois\" \
                    birth_date=1368.12.3 id={ id=3049 type=48 } } } \
                1403.2.22={ heir={ name=\"Charles\" DIP=2 monarch_name=\"Charles VII\" \
                    birth_date=1403.2.22 death_date=1461.7.22 id={ id=3050 type=48 } } } \
                1422.10.22={ monarch={ name=\"Charles VII\" ADM=4 DIP=2 MIL=4 dynasty=\"de Valois\" \
                    birth_date=1403.2.22 id={ id=3051 type=48 } } } \
                1422.10.22={ queen={ name=\"Marie\" female=yes id={ id=3052 type=48 } } } \
                1461.8.30={ monarch_heir={ name=\"Louis XI\" ADM=3 DIP=3 MIL=3 dynasty=\"de Valois\" \
                    birth_date=1423.7.3 id={ id=3053 type=48 } } } \
                1498.4.7={ monarch_consort={ name=\"Anne\" ADM=3 DIP=3 MIL=3 dynasty=\"de Bretagne\" \
                    birth_date=1477.1.25 id={ id=3054 type=48 } } } \
            } } }",
        );
        let countries = body.as_map();
        let fra = get_map(countries, "FRA").expect("FRA block");
        let rulers = rulers_of("FRA", fra);

        let monarchs: Vec<&RulerRow> = rulers.iter().filter(|r| r.kind == "monarch").collect();
        assert_eq!(monarchs.len(), 4);
        assert_eq!(monarchs[0].name.as_deref(), Some("Charles VI"));
        assert_eq!(monarchs[0].date, "1380.9.16");
        assert_eq!(monarchs[0].id, Some(3049));
        assert_eq!(monarchs[0].accession, Some("monarch"));
        assert_eq!(monarchs[0].reign_end.as_deref(), Some("1422.10.22"));

        assert_eq!(monarchs[1].name.as_deref(), Some("Charles VII"));
        assert_eq!(monarchs[1].accession, Some("monarch"));
        assert_eq!(monarchs[1].reign_end.as_deref(), Some("1461.8.30"));

        assert_eq!(monarchs[2].name.as_deref(), Some("Louis XI"));
        assert_eq!(monarchs[2].accession, Some("monarch_heir"));
        assert_eq!(monarchs[2].reign_end.as_deref(), Some("1498.4.7"));

        assert_eq!(monarchs[3].name.as_deref(), Some("Anne"));
        assert_eq!(monarchs[3].accession, Some("monarch_consort"));
        assert_eq!(monarchs[3].reign_end, None);

        let heir = rulers.iter().find(|r| r.kind == "heir").expect("heir");
        assert_eq!(heir.monarch_name.as_deref(), Some("Charles VII"));
        assert_eq!(heir.accession, None);
        assert_eq!(heir.reign_end, None);

        let queen = rulers.iter().find(|r| r.kind == "queen").expect("queen");
        assert_eq!(queen.name.as_deref(), Some("Marie"));
        assert_eq!(queen.accession, None);
        assert_eq!(queen.reign_end, None);
    }
}
