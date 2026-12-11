//! The wars, war_participants and battles tables, extracted from the `active_war` and
//! `previous_war` sections.

use std::collections::HashMap;

use paradox_core::parser::{GameObjectMap, SaveFileObject};
use serde::Serialize;

use crate::util::{
    as_array, as_str, dated_entries, get_map, get_num, get_str, get_text, maps_at, strings_at,
};

/// The two sides of a war, with the history keys that add and remove their members.
const SIDES: [(&str, &str, &str); 2] = [
    ("attacker", "add_attacker", "rem_attacker"),
    ("defender", "add_defender", "rem_defender"),
];

/// One row of the wars table.
#[derive(Serialize)]
pub struct WarRow {
    /// The 0-based index of the war section in the order the sections appear in the save.
    pub id: usize,
    pub name: Option<String>,
    /// True for `active_war`, false for `previous_war`.
    pub active: bool,
    /// The earliest date in the history.
    pub start_date: Option<String>,
    /// The latest date in the history. Null for active wars.
    pub end_date: Option<String>,
    pub original_attacker: Option<String>,
    pub original_defender: Option<String>,
    pub outcome: Option<String>,
    pub casus_belli: Option<String>,
}

/// One row of the war_participants table.
#[derive(Serialize)]
pub struct ParticipantRow {
    pub war_id: usize,
    pub tag: String,
    /// `attacker` or `defender`.
    pub side: &'static str,
    pub joined: String,
    pub left: Option<String>,
    /// The sum of the participant's losses over all unit types, if the save provides them.
    pub losses: Option<i64>,
}

/// One row of the battles table.
#[derive(Serialize)]
pub struct BattleRow {
    pub war_id: usize,
    pub date: String,
    pub name: Option<String>,
    pub location: Option<u32>,
    /// True if the attacker won (`result=yes`).
    pub attacker_won: bool,
    pub attacker_country: Option<String>,
    pub attacker_commander: Option<String>,
    pub attacker_infantry: Option<i64>,
    pub attacker_cavalry: Option<i64>,
    pub attacker_artillery: Option<i64>,
    pub attacker_losses: Option<i64>,
    pub defender_country: Option<String>,
    pub defender_commander: Option<String>,
    pub defender_infantry: Option<i64>,
    pub defender_cavalry: Option<i64>,
    pub defender_artillery: Option<i64>,
    pub defender_losses: Option<i64>,
}

/// The rows of the three war tables.
#[derive(Default)]
pub struct WarTables {
    pub wars: Vec<WarRow>,
    pub participants: Vec<ParticipantRow>,
    pub battles: Vec<BattleRow>,
}

/// The figures of one side of a battle.
#[derive(Default)]
struct SideStats {
    country: Option<String>,
    commander: Option<String>,
    infantry: Option<i64>,
    cavalry: Option<i64>,
    artillery: Option<i64>,
    losses: Option<i64>,
}

/// Extracts the wars, their participants and battles.
///
/// `sections` holds `(is_active, body)` for every war section in the order they appear in the save.
/// The index in that list is the war id. Sections that are not blocks are skipped.
pub fn extract_wars(sections: &[(bool, SaveFileObject)]) -> WarTables {
    let mut tables = WarTables::default();
    for (id, (active, body)) in sections.iter().enumerate() {
        if let SaveFileObject::Map(war) = body {
            extract_war(id, *active, war, &mut tables);
        }
    }
    tables
}

/// Adds the rows of one war to the tables.
fn extract_war(id: usize, active: bool, war: &GameObjectMap, tables: &mut WarTables) {
    let history = get_map(war, "history");
    let entries = dated_entries(history);
    tables.wars.push(WarRow {
        id,
        name: get_text(war, "name")
            .or_else(|| history.and_then(|h| get_text(h, "name"))),
        active,
        start_date: entries.first().map(|(date, _)| date.to_string()),
        end_date: if active {
            None
        } else {
            entries.last().map(|(date, _)| date.to_string())
        },
        original_attacker: get_text(war, "original_attacker"),
        original_defender: get_text(war, "original_defender"),
        outcome: get_text(war, "outcome"),
        casus_belli: history
            .and_then(|h| get_map(h, "war_goal"))
            .and_then(|g| get_text(g, "casus_belli")),
    });
    let losses = losses_by_tag(war);
    tables
        .participants
        .extend(participants(id, &entries, &losses));
    for &(date, entry) in &entries {
        for battle in maps_at(entry, "battle") {
            tables.battles.push(battle_row(id, date, battle));
        }
    }
}

/// Builds the participants of a war from the add and remove events in its history.
///
/// Every `add_*` creates a participant. A `rem_*` closes the latest open participation of the
/// same tag on the same side. Entries are expected in date order.
fn participants(
    war_id: usize,
    entries: &[(&str, &GameObjectMap)],
    losses: &HashMap<String, i64>,
) -> Vec<ParticipantRow> {
    let mut rows: Vec<ParticipantRow> = Vec::new();
    for &(date, entry) in entries {
        for (side, add_key, rem_key) in SIDES {
            for tag in strings_at(entry, add_key) {
                rows.push(ParticipantRow {
                    war_id,
                    tag,
                    side,
                    joined: date.to_string(),
                    left: None,
                    losses: None,
                });
            }
            for tag in strings_at(entry, rem_key) {
                let open = rows
                    .iter_mut()
                    .rev()
                    .find(|r| r.side == side && r.tag == tag && r.left.is_none());
                if let Some(row) = open {
                    row.left = Some(date.to_string());
                }
            }
        }
    }
    for row in &mut rows {
        row.losses = losses.get(&row.tag).copied();
    }
    rows
}

/// Maps each participant tag to its summed losses, from the `participants` blocks of the war.
fn losses_by_tag(war: &GameObjectMap) -> HashMap<String, i64> {
    maps_at(war, "participants")
        .into_iter()
        .filter_map(|p| Some((get_text(p, "tag")?, losses_sum(p)?)))
        .collect()
}

/// Sums the `losses.members` numbers of a participant block.
fn losses_sum(p: &GameObjectMap) -> Option<i64> {
    let members = get_map(p, "losses")
        .and_then(|l| l.get("members"))
        .and_then(as_array)?;
    Some(
        members
            .into_iter()
            .filter_map(|v| as_str(v)?.parse::<i64>().ok())
            .sum(),
    )
}

/// Builds one battle row from a `battle={...}` block.
fn battle_row(war_id: usize, date: &str, b: &GameObjectMap) -> BattleRow {
    let attacker = get_map(b, "attacker").map(side_stats).unwrap_or_default();
    let defender = get_map(b, "defender").map(side_stats).unwrap_or_default();
    BattleRow {
        war_id,
        date: date.to_string(),
        name: get_text(b, "name"),
        location: get_num(b, "location"),
        attacker_won: get_str(b, "result") == Some("yes"),
        attacker_country: attacker.country,
        attacker_commander: attacker.commander,
        attacker_infantry: attacker.infantry,
        attacker_cavalry: attacker.cavalry,
        attacker_artillery: attacker.artillery,
        attacker_losses: attacker.losses,
        defender_country: defender.country,
        defender_commander: defender.commander,
        defender_infantry: defender.infantry,
        defender_cavalry: defender.cavalry,
        defender_artillery: defender.artillery,
        defender_losses: defender.losses,
    }
}

/// Reads the figures of one side of a battle.
fn side_stats(s: &GameObjectMap) -> SideStats {
    SideStats {
        country: get_text(s, "country"),
        commander: get_text(s, "commander"),
        infantry: get_num(s, "infantry"),
        cavalry: get_num(s, "cavalry"),
        artillery: get_num(s, "artillery"),
        losses: get_num(s, "losses"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_war_with_battles_and_repeated_attacker() {
        let body = parse_text(
            "previous_war={ \
                name=\"Burgundian Wars\" \
                history={ \
                    name=\"Burgundian Wars\" \
                    war_goal={ type=\"take_border\" province=165 casus_belli=\"cb_border_war\" } \
                    1474.10.21={ add_attacker=\"BUR\" add_attacker=\"SAV\" add_defender=\"SWI\" } \
                    1475.11.30={ rem_defender=\"SWI\" } \
                    1476.3.2={ battle={ name=\"Grandson\" location=165 result=no \
                        attacker={ cavalry=4000 infantry=3000 losses=211 country=\"BUR\" commander=\"Charles I\" } \
                        defender={ cavalry=8000 infantry=12000 losses=200 country=\"SWI\" commander=\"Hans von Hallwyl\" } \
                    } } \
                    1476.6.22={ battle={ name=\"Morat\" location=165 result=yes \
                        attacker={ infantry=10000 losses=5320 country=\"BUR\" } \
                        defender={ losses=2400 country=\"SWI\" } \
                    } } \
                    1477.1.6={ rem_attacker=\"BUR\" rem_attacker=\"SAV\" } \
                } \
                participants={ tag=\"BUR\" losses={ members={ 1 2 3 } } } \
                original_attacker=\"SAV\" \
                original_defender=\"SWI\" \
            }",
        );
        let tables = extract_wars(&[(false, body)]);

        assert_eq!(tables.wars.len(), 1);
        let war = &tables.wars[0];
        assert_eq!(war.name.as_deref(), Some("Burgundian Wars"));
        assert!(!war.active);
        assert_eq!(war.start_date.as_deref(), Some("1474.10.21"));
        assert_eq!(war.end_date.as_deref(), Some("1477.1.6"));
        assert_eq!(war.casus_belli.as_deref(), Some("cb_border_war"));
        assert_eq!(war.original_attacker.as_deref(), Some("SAV"));

        assert_eq!(tables.battles.len(), 2);
        let grandson = tables
            .battles
            .iter()
            .find(|b| b.name.as_deref() == Some("Grandson"))
            .expect("Grandson");
        assert_eq!(grandson.location, Some(165));
        assert!(!grandson.attacker_won);
        assert_eq!(grandson.attacker_country.as_deref(), Some("BUR"));
        assert_eq!(grandson.attacker_commander.as_deref(), Some("Charles I"));
        assert_eq!(grandson.attacker_cavalry, Some(4000));
        assert_eq!(grandson.defender_losses, Some(200));
        let morat = tables
            .battles
            .iter()
            .find(|b| b.name.as_deref() == Some("Morat"))
            .expect("Morat");
        assert!(morat.attacker_won);
        assert_eq!(morat.attacker_commander, None);

        let bur = tables
            .participants
            .iter()
            .find(|p| p.tag == "BUR")
            .expect("BUR participant");
        assert_eq!(bur.side, "attacker");
        assert_eq!(bur.joined, "1474.10.21");
        assert_eq!(bur.left.as_deref(), Some("1477.1.6"));
        assert_eq!(bur.losses, Some(6));

        let swi = tables
            .participants
            .iter()
            .find(|p| p.tag == "SWI")
            .expect("SWI participant");
        assert_eq!(swi.side, "defender");
        assert_eq!(swi.left.as_deref(), Some("1475.11.30"));
        assert_eq!(swi.losses, None);
        assert_eq!(tables.participants.len(), 3);
    }
}
