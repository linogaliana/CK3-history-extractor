//! Jeux pris en charge par Chronique.

use serde::{Deserialize, Serialize};

/// Un jeu Paradox dont on peut extraire les sauvegardes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Game {
    /// Crusader Kings III.
    Ck3,
    /// Europa Universalis IV.
    Eu4,
}

impl Game {
    /// Tous les jeux, dans l'ordre d'affichage.
    pub const ALL: [Game; 2] = [Game::Ck3, Game::Eu4];

    /// Clé courte utilisée dans les URL, les dossiers et le JSON (`ck3`, `eu4`).
    pub fn key(self) -> &'static str {
        match self {
            Game::Ck3 => "ck3",
            Game::Eu4 => "eu4",
        }
    }

    /// Retrouve un jeu à partir de sa clé courte.
    pub fn from_key(key: &str) -> Option<Game> {
        Game::ALL.into_iter().find(|g| g.key() == key)
    }

    /// Nom lisible du jeu, affiché dans l'interface.
    pub fn label(self) -> &'static str {
        match self {
            Game::Ck3 => "Crusader Kings III",
            Game::Eu4 => "Europa Universalis IV",
        }
    }

    /// Nom de l'exécutable extracteur associé (sans suffixe d'exécutable).
    pub fn extractor_name(self) -> &'static str {
        match self {
            Game::Ck3 => "ck3_history_extractor",
            Game::Eu4 => "eu4_history_extractor",
        }
    }

    /// Extension des fichiers de sauvegarde du jeu, sans le point.
    pub fn save_extension(self) -> &'static str {
        match self {
            Game::Ck3 => "ck3",
            Game::Eu4 => "eu4",
        }
    }
}
