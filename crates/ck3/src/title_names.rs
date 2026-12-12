use std::{fs, path::PathBuf};

use paradox_core::{localizer::parse_loc_file, types::HashMap};

use crate::args::LANGUAGES;

/// The title name files of one language: the landed titles and the cultural names.
fn title_files(game_path: &str, language: &str) -> Vec<PathBuf> {
    let dir = PathBuf::from(game_path)
        .join("localization")
        .join(language);
    vec![
        dir.join(format!("titles_l_{language}.yml")),
        dir.join(format!("titles_cultural_names_l_{language}.yml")),
    ]
}

/// The default title names of the game, used to translate the names stored in a save.
///
/// The save stores each title's name already localized in the language the player used,
/// so this maps a key and its name in any language back to the name in the extraction language.
pub struct TitleNames {
    /// key -> default name in the extraction language
    target: HashMap<String, String>,
    /// default name in any game language -> keys having that name
    by_name: HashMap<String, Vec<String>>,
}

impl TitleNames {
    /// Loads the title names of every game language from each game path.
    /// `game_paths` is in the same order as the localization paths: the first path has the highest priority.
    /// Missing files are skipped.
    pub fn load(game_paths: &[String], target_language: &str) -> Self {
        let mut names = TitleNames {
            target: HashMap::default(),
            by_name: HashMap::default(),
        };
        // iterated in reverse so that higher priority paths override, like the localizer does
        for game_path in game_paths.iter().rev() {
            for language in LANGUAGES {
                for file in title_files(game_path, language) {
                    let contents = match fs::read_to_string(file) {
                        Ok(contents) => contents,
                        Err(_) => continue,
                    };
                    for (key, value) in parse_loc_file(&contents) {
                        // values with references or function calls are not plain names
                        if value.contains('[') || value.contains('$') {
                            continue;
                        }
                        if language == target_language {
                            names.target.insert(key.clone(), value.clone());
                        }
                        let keys = names.by_name.entry(value).or_default();
                        if !keys.contains(&key) {
                            keys.push(key);
                        }
                    }
                }
            }
        }
        names
    }

    /// Returns the name in the extraction language for a title whose save name is `name`,
    /// if `name` is one of the game's default names for `key`.
    /// Returns None when the name is already the target name, when it is not a default name
    /// (a renamed title), or when the target language has no name for the chosen key.
    pub fn retranslate(&self, key: &str, name: &str) -> Option<String> {
        if self.target.get(key).map(String::as_str) == Some(name) {
            return None;
        }
        let candidates = self.by_name.get(name)?;
        // the title's own key wins, otherwise the first cultural name that has this default name
        let chosen = if candidates.iter().any(|k| k == key) {
            key
        } else {
            candidates.iter().find(|k| k.starts_with("cn_"))?.as_str()
        };
        self.target.get(chosen).cloned()
    }

    #[cfg(test)]
    fn from_maps(target: HashMap<String, String>, by_name: HashMap<String, Vec<String>>) -> Self {
        TitleNames { target, by_name }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names() -> TitleNames {
        let mut target: HashMap<String, String> = HashMap::default();
        target.insert("k_papal_state".to_string(), "Papacy".to_string());
        target.insert("d_gwynedd".to_string(), "Gwynedd".to_string());
        target.insert("cn_gaelic_dublin".to_string(), "Dublin (Gaelic)".to_string());
        let mut by_name: HashMap<String, Vec<String>> = HashMap::default();
        by_name.insert("Papauté".to_string(), vec!["k_papal_state".to_string()]);
        by_name.insert("Papacy".to_string(), vec!["k_papal_state".to_string()]);
        by_name.insert("Gwynedd".to_string(), vec!["d_gwynedd".to_string()]);
        by_name.insert(
            "Dublin gaélique".to_string(),
            vec!["cn_gaelic_dublin".to_string()],
        );
        TitleNames::from_maps(target, by_name)
    }

    #[test]
    fn default_french_name_becomes_english() {
        assert_eq!(
            names().retranslate("k_papal_state", "Papauté"),
            Some("Papacy".to_string())
        );
    }

    #[test]
    fn already_target_name_is_none() {
        assert_eq!(names().retranslate("k_papal_state", "Papacy"), None);
    }

    #[test]
    fn renamed_title_is_none() {
        assert_eq!(names().retranslate("d_gwynedd", "Mon royaume"), None);
    }

    #[test]
    fn cultural_name_uses_target_cultural_name() {
        assert_eq!(
            names().retranslate("c_dublin", "Dublin gaélique"),
            Some("Dublin (Gaelic)".to_string())
        );
    }

    #[test]
    fn parse_loc_file_reads_pairs() {
        let sample = "\u{feff}l_english:\n k_papal_state:0 \"Papacy\"\n d_gwynedd:1 \"Gwynedd\" \n c_empty:0 \"\"\n";
        assert_eq!(
            parse_loc_file(sample),
            vec![
                ("k_papal_state".to_string(), "Papacy".to_string()),
                ("d_gwynedd".to_string(), "Gwynedd".to_string()),
            ]
        );
    }
}
