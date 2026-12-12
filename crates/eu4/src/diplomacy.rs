//! The diplomacy, rival and country_relations tables, from the top-level `diplomacy` section, the
//! `rival` blocks of the countries and their `active_relations`.

use paradox_core::{localizer::Localizer, parser::GameObjectMap};
use serde::Serialize;

use crate::util::{
    as_map, existing_countries, get_map, get_num, get_text, localized, maps_at, sorted_entries,
    values_of,
};

/// One row of the diplomacy table: a treaty, a subject relation, a casus belli or a rivalry.
#[derive(Serialize)]
pub struct DiplomacyRow {
    /// The save's relation key, e.g. `alliance`, `dependency`, `casus_belli` or `rival`.
    pub kind: String,
    /// The tag of the first party. The overlord for a dependency, the rival for a rival.
    pub first: String,
    /// The tag of the second party. The subject for a dependency.
    pub second: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    /// Dependencies only: the kind of subject, e.g. `vassal` or `march`.
    pub subject_type: Option<String>,
    /// The localised name of `subject_type`, null if the localisation has no entry for it.
    pub subject_type_name: Option<String>,
    /// Casus belli only: the casus belli type, e.g. `cb_imperial`.
    pub cb_type: Option<String>,
    /// The localised name of `cb_type`, null if the localisation has no entry for it.
    pub cb_type_name: Option<String>,
}

/// One row of the country_relations table: an entry of a country's `active_relations`.
#[derive(Serialize)]
pub struct RelationRow {
    /// The tag of the country whose relations these are.
    pub tag: String,
    /// The tag of the country it has a relation with.
    pub target: String,
    /// The `cached_sum` of the opinions, null if the save does not provide it.
    pub opinion: Option<f64>,
    /// The `attitude` key, e.g. `attitude_friendly`.
    pub attitude: Option<String>,
}

/// Builds the diplomacy rows from the body of the `diplomacy` section.
///
/// Every key of the section is a relation kind, its value is one entry or a list of entries that
/// each have `first` and `second` tags. Entries without both tags are skipped.
pub fn diplomacy_rows(diplomacy: &GameObjectMap, loc: &mut Localizer) -> Vec<DiplomacyRow> {
    let mut rows = Vec::new();
    for (kind, value) in sorted_entries(diplomacy) {
        for entry in values_of(value).into_iter().filter_map(as_map) {
            let (Some(first), Some(second)) = (get_text(entry, "first"), get_text(entry, "second"))
            else {
                continue;
            };
            let subject_type = if kind.as_str() == "dependency" {
                get_text(entry, "subject_type")
            } else {
                None
            };
            let subject_type_name = subject_type
                .as_deref()
                .and_then(|raw| localize_subject_type(loc, raw));
            let cb_type = if kind.as_str() == "casus_belli" {
                get_text(entry, "type")
            } else {
                None
            };
            let cb_type_name = cb_type.as_deref().and_then(|raw| localized(loc, raw));
            rows.push(DiplomacyRow {
                kind: kind.to_string(),
                first,
                second,
                start_date: get_text(entry, "start_date"),
                end_date: get_text(entry, "end_date"),
                subject_type,
                subject_type_name,
                cb_type,
                cb_type_name,
            });
        }
    }
    rows
}

/// Localises a subject type. The save uses the bare key (`vassal`) and the localisation may have it
/// under the bare key or under `<key>_title`.
fn localize_subject_type(loc: &mut Localizer, raw: &str) -> Option<String> {
    localized(loc, raw).or_else(|| localized(loc, &format!("{}_title", raw)))
}

/// Builds one `rival` row per `rival={ country="X" date=... }` block of the existing countries.
/// `countries` is the body of the `countries` section.
pub fn rival_rows(countries: &GameObjectMap) -> Vec<DiplomacyRow> {
    let mut rows = Vec::new();
    for (tag, country) in existing_countries(countries) {
        for rival in maps_at(country, "rival") {
            let Some(second) = get_text(rival, "country") else {
                continue;
            };
            rows.push(DiplomacyRow {
                kind: "rival".to_string(),
                first: tag.clone(),
                second,
                start_date: get_text(rival, "date"),
                end_date: None,
                subject_type: None,
                subject_type_name: None,
                cb_type: None,
                cb_type_name: None,
            });
        }
    }
    rows
}

/// Builds the country_relations rows from the `active_relations` of the existing countries.
/// `countries` is the body of the `countries` section.
pub fn relation_rows(countries: &GameObjectMap) -> Vec<RelationRow> {
    let mut rows = Vec::new();
    for (tag, country) in existing_countries(countries) {
        let Some(relations) = get_map(country, "active_relations") else {
            continue;
        };
        for (target, value) in sorted_entries(relations) {
            let Some(relation) = as_map(value) else {
                continue;
            };
            rows.push(RelationRow {
                tag: tag.clone(),
                target: target.clone(),
                opinion: get_num(relation, "cached_sum"),
                attitude: get_text(relation, "attitude"),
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
    fn test_diplomacy_entries_by_kind() {
        let body = parse_text(
            "diplomacy={ \
                alliance={ first=\"FRA\" second=\"SPA\" start_date=1500.1.1 } \
                alliance={ first=\"ENG\" second=\"SCO\" start_date=1400.1.1 end_date=1450.1.1 } \
                dependency={ first=\"FRA\" second=\"BRI\" subject_type=\"vassal\" start_date=1600.1.1 } \
                casus_belli={ first=\"FRA\" second=\"ENG\" type=\"cb_imperial\" start_date=1700.1.1 } \
            }",
        );
        let rows = diplomacy_rows(body.as_map(), &mut Localizer::new());

        assert_eq!(rows.len(), 4);
        let alliances: Vec<&DiplomacyRow> = rows.iter().filter(|r| r.kind == "alliance").collect();
        assert_eq!(alliances.len(), 2);
        let ended = alliances
            .iter()
            .find(|r| r.first == "ENG")
            .expect("ENG alliance");
        assert_eq!(ended.second, "SCO");
        assert_eq!(ended.end_date.as_deref(), Some("1450.1.1"));
        assert_eq!(ended.subject_type, None);
        assert_eq!(ended.cb_type, None);

        let dependency = rows.iter().find(|r| r.kind == "dependency").expect("dependency");
        assert_eq!(dependency.first, "FRA");
        assert_eq!(dependency.second, "BRI");
        assert_eq!(dependency.subject_type.as_deref(), Some("vassal"));
        // An empty localizer has no entry, so the localised name is null.
        assert_eq!(dependency.subject_type_name, None);

        let cb = rows.iter().find(|r| r.kind == "casus_belli").expect("casus belli");
        assert_eq!(cb.cb_type.as_deref(), Some("cb_imperial"));
        assert_eq!(cb.cb_type_name, None);
        assert_eq!(cb.subject_type, None);
    }

    #[test]
    fn test_rivals_of_existing_countries_only() {
        let body = parse_text(
            "countries={ \
                FRA={ num_of_cities=145 \
                    rival={ country=\"SPA\" date=1683.10.31 } \
                    rival={ country=\"TUR\" date=1781.5.17 } \
                } \
                DEU={ num_of_cities=0 rival={ country=\"AUS\" date=1600.1.1 } } \
            }",
        );
        let rows = rival_rows(body.as_map());

        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|r| r.kind == "rival" && r.first == "FRA"));
        assert_eq!(rows[0].second, "SPA");
        assert_eq!(rows[0].start_date.as_deref(), Some("1683.10.31"));
        assert_eq!(rows[1].second, "TUR");
    }

    #[test]
    fn test_relations_with_and_without_cached_sum() {
        let body = parse_text(
            "countries={ \
                FRA={ num_of_cities=145 \
                    active_relations={ \
                        SWE={ cached_sum=18 attitude=\"attitude_neutral\" } \
                        NOR={ attitude=\"attitude_hostile\" } \
                    } \
                } \
                DEU={ num_of_cities=0 active_relations={ FRA={ cached_sum=5 } } } \
            }",
        );
        let rows = relation_rows(body.as_map());

        assert_eq!(rows.len(), 2);
        let swe = rows.iter().find(|r| r.target == "SWE").expect("SWE");
        assert_eq!(swe.tag, "FRA");
        assert_eq!(swe.opinion, Some(18.0));
        assert_eq!(swe.attitude.as_deref(), Some("attitude_neutral"));
        let nor = rows.iter().find(|r| r.target == "NOR").expect("NOR");
        assert_eq!(nor.opinion, None);
        assert_eq!(nor.attitude.as_deref(), Some("attitude_hostile"));
    }
}
