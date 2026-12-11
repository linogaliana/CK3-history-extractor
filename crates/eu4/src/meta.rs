//! The meta table: the player of the save.
//!
//! The date of the save lives in the zip entry `meta`, which is not read yet, so `date` stays
//! empty for now. The player comes from the `players_countries` block of the gamestate.

use paradox_core::parser::SaveFileObject;
use serde::Serialize;

use crate::util::as_str;

/// One row of the meta table.
#[derive(Serialize)]
pub struct MetaRow {
    /// The name of the player, as written in `players_countries`.
    pub player_name: Option<String>,
    /// The tag of the player country.
    pub player_tag: Option<String>,
    /// The date of the save as `Y.M.D`, when known.
    pub date: Option<String>,
}

/// Builds the meta row from the parsed `players_countries` block.
///
/// The block is a flat list of `name tag` pairs. Only the first pair is used.
pub fn meta_row(players: Option<&SaveFileObject>) -> MetaRow {
    let items: Vec<String> = match players {
        Some(SaveFileObject::Array(arr)) => arr
            .into_iter()
            .filter_map(as_str)
            .map(str::to_string)
            .collect(),
        _ => Vec::new(),
    };
    MetaRow {
        player_name: items.first().cloned(),
        player_tag: items.get(1).cloned(),
        date: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::test_support::parse_text;

    #[test]
    fn test_first_pair_is_player() {
        let body = parse_text("players_countries={ \"France\" FRA \"Austria\" HAB }");
        let meta = meta_row(Some(&body));
        assert_eq!(meta.player_name.as_deref(), Some("France"));
        assert_eq!(meta.player_tag.as_deref(), Some("FRA"));
        assert!(meta.date.is_none());
    }
}
