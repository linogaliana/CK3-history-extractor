//! The meta table: the date and the player of the save.
//!
//! The date, the player's country name and the player tag fallback come from the top-level
//! scalars of the save's `meta` entry (or of the file itself for plain-text saves). The start
//! date comes from the gamestate scalars. The player tag comes from the `players_countries`
//! block of the gamestate.

use paradox_core::parser::SaveFileObject;
use serde::Serialize;

use crate::util::as_str;

/// One row of the meta table.
#[derive(Serialize)]
pub struct MetaRow {
    /// Always `None`: the account name in `players_countries` is never written to the output
    /// (privacy). The field is kept so the eu4_meta schema is unchanged.
    pub player_name: Option<String>,
    /// The tag of the player country: from `players_countries`, else the `player` scalar.
    pub player_tag: Option<String>,
    /// The name the player's country is displayed with (`displayed_country_name`).
    pub player_country_name: Option<String>,
    /// The date of the save as `Y.M.D`, when known.
    pub date: Option<String>,
    /// The date the campaign started as `Y.M.D`, when known.
    pub start_date: Option<String>,
}

/// Builds the meta row.
///
/// `players` is the parsed `players_countries` block: a flat list of `account_name tag` pairs, of
/// which only the first pair's tag is used; the account name is deliberately dropped, so
/// `player_name` is always `None`. `meta_scalars` are the top-level `key=value` pairs of the meta
/// entry, and `start_date` is the start date from the gamestate.
pub fn meta_row(
    players: Option<&SaveFileObject>,
    meta_scalars: &[(String, String)],
    start_date: Option<String>,
) -> MetaRow {
    let items: Vec<String> = match players {
        Some(SaveFileObject::Array(arr)) => arr
            .into_iter()
            .filter_map(as_str)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    };
    let scalar = |key: &str| {
        meta_scalars
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.clone())
            .filter(|v| !v.is_empty())
    };
    MetaRow {
        // Never output the account name from `players_countries` (privacy).
        player_name: None,
        player_tag: items.get(1).cloned().or_else(|| scalar("player")),
        player_country_name: scalar("displayed_country_name"),
        date: scalar("date"),
        start_date,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_first_pair_is_player() {
        let body = parse_text("players_countries={ \"France\" FRA \"Austria\" HAB }");
        let scalars = vec![
            ("date".to_string(), "1500.1.1".to_string()),
            ("player".to_string(), "HAB".to_string()),
            (
                "displayed_country_name".to_string(),
                "Kingdom of France".to_string(),
            ),
        ];
        let meta = meta_row(Some(&body), &scalars, Some("1444.11.11".to_string()));
        assert_eq!(meta.player_name, None);
        assert_eq!(meta.player_tag.as_deref(), Some("FRA"));
        assert_eq!(
            meta.player_country_name.as_deref(),
            Some("Kingdom of France")
        );
        assert_eq!(meta.date.as_deref(), Some("1500.1.1"));
        assert_eq!(meta.start_date.as_deref(), Some("1444.11.11"));
    }

    #[test]
    fn test_player_tag_falls_back_to_scalar() {
        let scalars = vec![("player".to_string(), "HAB".to_string())];
        let meta = meta_row(None, &scalars, None);
        assert_eq!(meta.player_name, None);
        assert_eq!(meta.player_tag.as_deref(), Some("HAB"));
        assert_eq!(meta.date, None);
        assert_eq!(meta.start_date, None);
    }
}
