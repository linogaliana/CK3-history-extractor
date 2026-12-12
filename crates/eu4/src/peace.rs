//! The war_peace_terms table: the terms of the peace treaties that ended the wars.
//!
//! This is a reconstruction. An EU4 save does not store the terms of a peace treaty, but it keeps
//! traces dated on the day a participant leaves a war, which is the day of its peace. A province
//! that changes hands on that day was most likely ceded in the treaty, and a relation created on
//! that day (reparations, a dependency, ...) was most likely part of it. Terms that leave no trace,
//! such as gold, humiliation or conversion, are not in the table.

use std::collections::HashMap;

use serde::Serialize;

use crate::{diplomacy::DiplomacyRow, province::ProvinceOwnerRow, war::ParticipantRow};

/// The relation kinds of the diplomacy table that are read as peace terms.
const TERM_KINDS: [&str; 5] = [
    "dependency",
    "war_reparations",
    "concede_colonial_region",
    "transfer_trade_power",
    "annul_treaties",
];

/// One row of the war_peace_terms table.
#[derive(Serialize)]
pub struct PeaceTermRow {
    pub war_id: usize,
    /// The date of the peace: the `left` date of the participant(s) that signed it.
    pub date: String,
    /// `province` for a change of owner, `diplomacy` for a relation created by the peace.
    pub kind: &'static str,
    /// province: the previous owner (who gives). diplomacy: the save's `first`.
    pub first_tag: String,
    /// province: the new owner (who receives). diplomacy: the save's `second`.
    pub second_tag: String,
    /// province only.
    pub province_id: Option<u32>,
    /// diplomacy only: the relation key, e.g. `war_reparations`, `dependency`.
    pub relation: Option<String>,
    /// diplomacy only, dependencies: subject_type and its localised name, copied from the diplomacy row.
    pub subject_type: Option<String>,
    pub subject_type_name: Option<String>,
    /// True if second_tag took part in the war; false for a province given to an outsider (release, core returned).
    pub to_participant: bool,
}

/// Reconstructs the peace terms of every war from the participants, the province owner history
/// and the diplomacy rows.
///
/// `owners` must be grouped by province, in chronological order within each province, as
/// `province::extract` returns them.
pub fn peace_terms(
    participants: &[ParticipantRow],
    owners: &[ProvinceOwnerRow],
    diplomacy: &[DiplomacyRow],
) -> Vec<PeaceTermRow> {
    // Per war: every participant tag with its side.
    let mut sides: HashMap<usize, HashMap<&str, &'static str>> = HashMap::new();
    // Per (tag, date): the wars the tag left on that date.
    let mut leaves: HashMap<(&str, &str), Vec<usize>> = HashMap::new();
    for p in participants {
        sides
            .entry(p.war_id)
            .or_default()
            .entry(p.tag.as_str())
            .or_insert(p.side);
        if let Some(date) = &p.left {
            leaves
                .entry((p.tag.as_str(), date.as_str()))
                .or_default()
                .push(p.war_id);
        }
    }
    for wars in leaves.values_mut() {
        wars.sort_unstable();
        wars.dedup();
    }

    let mut rows = Vec::new();

    // Provinces: a change of owner on the day the previous owner left a war.
    for pair in owners.windows(2) {
        let (prev, cur) = (&pair[0], &pair[1]);
        let Some(date) = cur.date.as_deref() else {
            continue;
        };
        if prev.province_id != cur.province_id || prev.owner == cur.owner {
            continue;
        }
        let Some(wars) = leaves.get(&(prev.owner.as_str(), date)) else {
            continue;
        };
        for &war_id in wars {
            let war = &sides[&war_id];
            let prev_side = war[prev.owner.as_str()];
            let new_side = war.get(cur.owner.as_str()).copied();
            // A province passing between two allies on the same side is not a peace term.
            if new_side == Some(prev_side) {
                continue;
            }
            rows.push(PeaceTermRow {
                war_id,
                date: date.to_string(),
                kind: "province",
                first_tag: prev.owner.clone(),
                second_tag: cur.owner.clone(),
                province_id: Some(cur.province_id),
                relation: None,
                subject_type: None,
                subject_type_name: None,
                to_participant: new_side.is_some(),
            });
        }
    }

    // Diplomacy: a relation created on the day one of its parties left a war it fought with the other.
    for row in diplomacy {
        if !TERM_KINDS.contains(&row.kind.as_str()) {
            continue;
        }
        let Some(date) = row.start_date.as_deref() else {
            continue;
        };
        let mut wars: Vec<usize> = Vec::new();
        for tag in [row.first.as_str(), row.second.as_str()] {
            if let Some(found) = leaves.get(&(tag, date)) {
                wars.extend(found);
            }
        }
        wars.sort_unstable();
        wars.dedup();
        for war_id in wars {
            let war = &sides[&war_id];
            if !war.contains_key(row.first.as_str()) || !war.contains_key(row.second.as_str()) {
                continue;
            }
            rows.push(PeaceTermRow {
                war_id,
                date: date.to_string(),
                kind: "diplomacy",
                first_tag: row.first.clone(),
                second_tag: row.second.clone(),
                province_id: None,
                relation: Some(row.kind.clone()),
                subject_type: row.subject_type.clone(),
                subject_type_name: row.subject_type_name.clone(),
                to_participant: true,
            });
        }
    }

    rows.sort_by(|a, b| {
        (a.war_id, &a.date, a.kind, a.province_id)
            .cmp(&(b.war_id, &b.date, b.kind, b.province_id))
            .then_with(|| a.first_tag.cmp(&b.first_tag))
            .then_with(|| a.second_tag.cmp(&b.second_tag))
            .then_with(|| a.relation.cmp(&b.relation))
    });
    rows
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A participant row with the given fields; losses and joined are not used by the module.
    fn participant(war_id: usize, tag: &str, side: &'static str, left: Option<&str>) -> ParticipantRow {
        ParticipantRow {
            war_id,
            tag: tag.to_string(),
            side,
            joined: "1600.1.1".to_string(),
            left: left.map(str::to_string),
            losses: None,
        }
    }

    /// An owner row: `date` None is the initial owner.
    fn owner(province_id: u32, date: Option<&str>, owner: &str) -> ProvinceOwnerRow {
        ProvinceOwnerRow {
            province_id,
            date: date.map(str::to_string),
            owner: owner.to_string(),
        }
    }

    /// A diplomacy row with only the fields the module reads set.
    fn treaty(kind: &str, first: &str, second: &str, start: Option<&str>) -> DiplomacyRow {
        DiplomacyRow {
            kind: kind.to_string(),
            first: first.to_string(),
            second: second.to_string(),
            start_date: start.map(str::to_string),
            end_date: None,
            subject_type: None,
            subject_type_name: None,
            cb_type: None,
            cb_type_name: None,
        }
    }

    /// War 0: CAS attacks POR, both leave on 1605.1.30.
    fn war_cas_por() -> Vec<ParticipantRow> {
        vec![
            participant(0, "CAS", "attacker", Some("1605.1.30")),
            participant(0, "POR", "defender", Some("1605.1.30")),
        ]
    }

    #[test]
    fn province_changing_hands_on_peace_date_is_a_term() {
        let owners = vec![
            owner(231, None, "POR"),
            owner(231, Some("1605.1.30"), "CAS"),
            owner(231, Some("1610.1.1"), "ENG"),
        ];
        let rows = peace_terms(&war_cas_por(), &owners, &[]);
        assert_eq!(rows.len(), 1);
        let row = &rows[0];
        assert_eq!(row.war_id, 0);
        assert_eq!(row.date, "1605.1.30");
        assert_eq!(row.kind, "province");
        assert_eq!(row.first_tag, "POR");
        assert_eq!(row.second_tag, "CAS");
        assert_eq!(row.province_id, Some(231));
        assert!(row.to_participant);
    }

    #[test]
    fn province_given_to_outsider_is_not_a_participant() {
        let owners = vec![owner(100, None, "POR"), owner(100, Some("1605.1.30"), "FAD")];
        let rows = peace_terms(&war_cas_por(), &owners, &[]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].first_tag, "POR");
        assert_eq!(rows[0].second_tag, "FAD");
        assert!(!rows[0].to_participant);
    }

    #[test]
    fn province_between_same_side_allies_is_ignored() {
        let participants = vec![
            participant(0, "CAS", "attacker", Some("1605.1.30")),
            participant(0, "FRA", "attacker", Some("1605.1.30")),
            participant(0, "POR", "defender", Some("1605.1.30")),
        ];
        let owners = vec![owner(7, None, "CAS"), owner(7, Some("1605.1.30"), "FRA")];
        assert!(peace_terms(&participants, &owners, &[]).is_empty());
    }

    #[test]
    fn reparations_on_peace_date_is_a_term_and_alliance_is_ignored() {
        let diplomacy = vec![
            treaty("war_reparations", "POR", "CAS", Some("1605.1.30")),
            treaty("alliance", "POR", "CAS", Some("1605.1.30")),
        ];
        let rows = peace_terms(&war_cas_por(), &[], &diplomacy);
        assert_eq!(rows.len(), 1);
        let row = &rows[0];
        assert_eq!(row.kind, "diplomacy");
        assert_eq!(row.first_tag, "POR");
        assert_eq!(row.second_tag, "CAS");
        assert_eq!(row.relation.as_deref(), Some("war_reparations"));
        assert_eq!(row.province_id, None);
        assert!(row.to_participant);
    }
}
