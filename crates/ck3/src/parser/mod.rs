/// The generic save file parser, provided by the paradox_core crate.
pub use paradox_core::parser::*;

/// A submodule that provides the [GameState] object, which is used as a sort of a dictionary.
/// CK3 save files have a myriad of different objects that reference each other, and in order to allow for centralized storage and easy access, the [GameState] object is used.
mod game_state;
pub use game_state::GameState;

/// A submodule that reads the active wars of the `wars` section into flat row tables.
mod wars;

/// A submodule that reads the knight distinctions of the `accolades` section into flat row tables.
mod accolades;

/// A submodule that reads the epidemics of the `epidemics` section into flat row tables.
mod epidemics;

use super::{
    structures::{FromGameObject, Player},
    tolerance,
    types::{HashMap, Wrapper, WrapperMut},
};

/// A function that processes a section of the save file.
/// Based on the given section, it will update the [GameState] object and the [Player] vector.
/// The [GameState] object is used to store all the data from the save file, while the [Player] vector is used to store the player data.
pub fn process_section(i: &mut Section, game_state: &mut GameState, players: &mut Vec<Player>) {
    match i.get_name() {
        "meta_data" => {
            let r = i.parse().unwrap();
            let r = r.as_map();
            game_state.set_current_date(r.get_string_ref("meta_date"));
            game_state.set_offset_date(r.get_string_ref("meta_real_date"));
        }
        //the order is kept consistent with the order in the save file
        "traits_lookup" => {
            let r = i.parse().unwrap();
            game_state.add_lookup(r.as_array().into_iter().map(|x| x.as_string()).collect());
        }
        "landed_titles" => {
            let r = i.parse().unwrap();
            let landed = r.as_map().get_object_ref("landed_titles").as_map();
            for (_, v) in landed.into_iter() {
                match v {
                    SaveFileValue::Object(o) => {
                        game_state.add_title(o.as_map());
                    }
                    _ => {
                        // apparently this isn't a bug, its a feature. Thats how it is in the savefile v.0=none\n
                        continue;
                    }
                }
            }
        }
        "county_manager" => {
            let r = i.parse().unwrap();
            let counties = r.as_map().get_object_ref("counties").as_map();
            // we create an association between the county key and the faith and culture of the county
            // this is so that we can easily add the faith and culture to the title, so O(n) instead of O(n^2)
            let mut key_assoc = HashMap::default();
            for (key, p) in counties.into_iter() {
                let p = p.as_object().as_map();
                let faith = game_state.get_faith(&p.get("faith").unwrap().as_id());
                let culture = game_state.get_culture(&p.get("culture").unwrap().as_id());
                key_assoc.insert(key.as_str(), (faith, culture));
            }
            for (_, title) in game_state.get_title_iter() {
                let key = title.get_internal().get_key();
                if key.is_none() {
                    continue;
                }
                let assoc = key_assoc.get(key.unwrap().as_str());
                if assoc.is_none() {
                    continue;
                }
                let (faith, culture) = assoc.unwrap();
                title
                    .get_internal_mut()
                    .add_county_data(culture.clone(), faith.clone())
            }
        }
        "dynasties" => {
            let r = i.parse().unwrap();
            for (_, d) in r.as_map().into_iter() {
                match d.as_object() {
                    SaveFileObject::Map(o) => {
                        // houses and dynasties have separate id spaces, so they must not share a map
                        let is_house = o.get_name() == "dynasty_house";
                        if is_house || o.get_name() == "dynasties" {
                            for (_, h) in o.into_iter() {
                                match h {
                                    SaveFileValue::Object(o) => {
                                        if is_house {
                                            game_state.add_house(o.as_map());
                                        } else {
                                            game_state.add_dynasty(o.as_map());
                                        }
                                    }
                                    _ => {
                                        continue;
                                    }
                                }
                            }
                        }
                    }
                    SaveFileObject::Array(_) => {
                        continue;
                    }
                }
            }
        }
        "living" => {
            let r = i.parse().unwrap();
            for (key, l) in r.as_map().into_iter() {
                match l {
                    SaveFileValue::Object(o) => {
                        tolerance::guard(&format!("personnage {}", key.as_str()), || {
                            let chr = o.as_map();
                            game_state.add_character(chr);
                        });
                    }
                    _ => {
                        continue;
                    }
                }
            }
        }
        "dead_unprunable" => {
            let r = i.parse().unwrap();
            for (key, d) in r.as_map().into_iter() {
                match d {
                    SaveFileValue::Object(o) => {
                        tolerance::guard(&format!("personnage {}", key.as_str()), || {
                            let chr = o.as_map();
                            game_state.add_character(chr);
                        });
                    }
                    _ => {
                        continue;
                    }
                }
            }
        }
        "characters" => {
            let r = i.parse().unwrap();
            let dead_prunable = r.as_map().get("dead_prunable");
            if dead_prunable.is_some() {
                for (key, d) in dead_prunable.unwrap().as_object().as_map().into_iter() {
                    match d {
                        SaveFileValue::Object(o) => {
                            tolerance::guard(&format!("personnage {}", key.as_str()), || {
                                let chr = o.as_map();
                                game_state.add_character(chr);
                            });
                        }
                        _ => {
                            continue;
                        }
                    }
                }
            }
        }
        "vassal_contracts" => {
            let r = i.parse().unwrap();
            let r = r.as_map();
            // if version <= 1.12 then the key is active, otherwise it is database, why paradox?
            let active = r
                .get("database")
                .or(r.get("active"))
                .unwrap()
                .as_object()
                .as_map();
            for (key, contract) in active.into_iter() {
                match contract {
                    SaveFileValue::Object(val) => game_state.add_contract(
                        &key.parse::<GameId>().unwrap(),
                        &val.as_map().get("vassal").unwrap().as_id(),
                    ),
                    _ => {
                        continue;
                    }
                }
            }
        }
        "religion" => {
            let r = i.parse().unwrap();
            let faiths = r.as_map().get_object_ref("faiths").as_map();
            for (_, f) in faiths.into_iter() {
                game_state.add_faith(f.as_object().as_map());
            }
        }
        "culture_manager" => {
            let r = i.parse().unwrap();
            let cultures = r.as_map().get_object_ref("cultures").as_map();
            for (_, c) in cultures.into_iter() {
                game_state.add_culture(c.as_object().as_map());
            }
        }
        "character_memory_manager" => {
            let r = i.parse().unwrap();
            let database = r.as_map().get_object_ref("database").as_map();
            for (_, d) in database.into_iter() {
                match d {
                    SaveFileValue::Object(o) => {
                        game_state.add_memory(o.as_map());
                    }
                    _ => {
                        continue;
                    }
                }
            }
        }
        "played_character" => {
            let r = i.parse().unwrap();
            let p = Player::from_game_object(r.as_map(), game_state);
            players.push(p);
        }
        "coat_of_arms" => {
            // the section content holds the database directly, like county_manager holds counties
            let r = i.parse().unwrap();
            let database = r
                .as_map()
                .get_object_ref("coat_of_arms_manager_database")
                .as_map();
            for (key, coa) in database.into_iter() {
                match coa {
                    SaveFileValue::Object(_) => {
                        game_state.add_coat_of_arms(
                            key.parse::<GameId>().unwrap(),
                            game_object::save_value_to_json(coa),
                        );
                    }
                    _ => {
                        continue;
                    }
                }
            }
        }
        "provinces" => {
            let r = i.parse().unwrap();
            let r = r.as_map();
            // the province database is either the section content itself or wrapped in a `provinces` key
            let database = match r.get("provinces") {
                Some(SaveFileValue::Object(SaveFileObject::Map(_))) => {
                    r.get_object_ref("provinces").as_map()
                }
                _ => r,
            };
            for (key, province) in database.into_iter() {
                let holding = match province {
                    SaveFileValue::Object(SaveFileObject::Map(o)) => o.get("holding"),
                    _ => None,
                };
                if let (Ok(id), Some(SaveFileValue::Object(SaveFileObject::Map(holding)))) =
                    (key.parse::<GameId>(), holding)
                {
                    if let Some(SaveFileValue::String(holding_type)) = holding.get("type") {
                        game_state.add_province_holding(id, holding_type.clone());
                    }
                }
            }
        }
        "artifacts" => {
            let artifacts = i.parse().unwrap();
            let arr = artifacts.as_map().get_object_ref("artifacts").as_map();
            for (_, a) in arr.into_iter() {
                match a {
                    SaveFileValue::Object(o) => {
                        game_state.add_artifact(o.as_map());
                    }
                    _ => {
                        continue;
                    }
                }
            }
        }
        "wars" => {
            let r = i.parse().unwrap();
            game_state.add_active_wars(wars::parse_active_wars(r.as_map()));
        }
        "accolades" => {
            let r = i.parse().unwrap();
            game_state.add_accolades(accolades::parse_accolades(r.as_map()));
        }
        "epidemics" => {
            let r = i.parse().unwrap();
            game_state.add_epidemics(epidemics::parse_epidemics(r.as_map()));
        }
        "council_task_manager" => {
            let r = i.parse().unwrap();
            // the active tasks are keyed by their id, the type and owner are kept for the council seats
            if let Some(SaveFileValue::Object(SaveFileObject::Map(active))) = r.as_map().get("active")
            {
                for (key, task) in active.into_iter() {
                    let task = match task {
                        SaveFileValue::Object(SaveFileObject::Map(t)) => t,
                        _ => continue,
                    };
                    let id = match key.parse::<GameId>() {
                        Ok(id) => id,
                        Err(_) => continue,
                    };
                    if let (Some(kind), Some(owner)) = (task.get("type"), task.get("owner")) {
                        game_state.add_council_task(id, kind.as_string(), owner.as_id());
                    }
                }
            }
        }
        _ => {
            i.skip();
        }
    }
}
