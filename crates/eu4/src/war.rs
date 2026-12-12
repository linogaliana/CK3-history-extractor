//! The wars, war_participants and battles tables, extracted from the `active_war` and
//! `previous_war` sections.

use std::collections::HashMap;

use paradox_core::{
    localizer::Localizer,
    parser::{GameObjectMap, SaveFileObject},
};
use serde::Serialize;

use crate::util::{
    as_array, as_map, as_str, dated_entries, get_map, get_num, get_str, get_text, localized,
    maps_at, strings_at,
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
    /// The `type` of the war goal that gives the casus belli, e.g. `take_capital_imperial`.
    pub war_goal: Option<String>,
    /// The localised name of `casus_belli`, null if the localisation has no entry for it.
    pub casus_belli_name: Option<String>,
    /// The localised name of `war_goal`, null if the localisation has no entry for it.
    pub war_goal_name: Option<String>,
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
/// `loc` gives the French names of the casus belli and war goal types.
pub fn extract_wars(sections: &[(bool, SaveFileObject)], loc: &mut Localizer) -> WarTables {
    let mut tables = WarTables::default();
    for (id, (active, body)) in sections.iter().enumerate() {
        if let SaveFileObject::Map(war) = body {
            extract_war(id, *active, war, &mut tables, loc);
        }
    }
    tables
}

/// Adds the rows of one war to the tables.
fn extract_war(
    id: usize,
    active: bool,
    war: &GameObjectMap,
    tables: &mut WarTables,
    loc: &mut Localizer,
) {
    let history = get_map(war, "history");
    let entries = dated_entries(history);
    let (casus_belli, war_goal) = casus_belli_of(war, history);
    let casus_belli_name = casus_belli.as_deref().and_then(|k| localized(loc, k));
    let war_goal_name = war_goal.as_deref().and_then(|k| localized(loc, k));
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
        casus_belli,
        war_goal,
        casus_belli_name,
        war_goal_name,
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

/// Finds the casus belli of a war and the `type` of the war goal that gives it.
///
/// A previous war keeps it in `history.war_goal`, which wins when present. Otherwise the first
/// top-level value that is a map with a `casus_belli` string gives it (an active war has e.g.
/// `take_capital={ type="take_capital_imperial" ... casus_belli="cb_imperial" }`).
/// The top-level keys are visited in sorted order so the choice does not depend on hash order.
fn casus_belli_of(
    war: &GameObjectMap,
    history: Option<&GameObjectMap>,
) -> (Option<String>, Option<String>) {
    if let Some(goal) = history.and_then(|h| get_map(h, "war_goal")) {
        if let Some(cb) = get_text(goal, "casus_belli") {
            return (Some(cb), get_text(goal, "type"));
        }
    }
    let mut entries: Vec<_> = war.into_iter().collect();
    entries.sort_by(|a, b| a.0.cmp(b.0));
    for (_, value) in entries {
        let Some(goal) = as_map(value) else {
            continue;
        };
        if let Some(cb) = get_text(goal, "casus_belli") {
            return (Some(cb), get_text(goal, "type"));
        }
    }
    (None, None)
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
        let tables = extract_wars(&[(false, body)], &mut Localizer::new());

        assert_eq!(tables.wars.len(), 1);
        let war = &tables.wars[0];
        assert_eq!(war.name.as_deref(), Some("Burgundian Wars"));
        assert!(!war.active);
        assert_eq!(war.start_date.as_deref(), Some("1474.10.21"));
        assert_eq!(war.end_date.as_deref(), Some("1477.1.6"));
        assert_eq!(war.casus_belli.as_deref(), Some("cb_border_war"));
        assert_eq!(war.war_goal.as_deref(), Some("take_border"));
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

    #[test]
    fn test_active_war_casus_belli_from_top_level_war_goal() {
        let body = parse_text(
            "active_war={ \
                name=\"2eme Guerre imperialiste russe contre Japon\" \
                history={ \
                    1816.11.2={ add_attacker=\"RUS\" } \
                    1816.11.2={ add_defender=\"JAP\" } \
                    1816.11.6={ battle={ name=\"Mer d'Amakusa\" location=1389 result=yes \
                        attacker={ galley=13 losses=0 country=\"RUS\" commander=\"\"\n } \
                        defender={ light_ship=2 losses=3 country=\"JAP\" commander=\"\"\n } \
                    } } \
                } \
                take_capital={ \
                    type=\"take_capital_imperial\" \
                    province=1845 \
                    tag=\"JAP\" \
                    casus_belli=\"cb_imperial\" \
                } \
                original_attacker=\"RUS\" \
                original_defender=\"JAP\" \
            }",
        );
        let tables = extract_wars(&[(true, body)], &mut Localizer::new());

        assert_eq!(tables.wars.len(), 1);
        let war = &tables.wars[0];
        assert!(war.active);
        assert_eq!(war.start_date.as_deref(), Some("1816.11.2"));
        assert_eq!(war.end_date, None);
        assert_eq!(war.casus_belli.as_deref(), Some("cb_imperial"));
        assert_eq!(war.war_goal.as_deref(), Some("take_capital_imperial"));
        // An empty localizer has no entry for the keys, so the localised names are null.
        assert_eq!(war.casus_belli_name, None);
        assert_eq!(war.war_goal_name, None);
        assert_eq!(tables.battles.len(), 1);
        assert_eq!(tables.participants.len(), 2);
    }
}
