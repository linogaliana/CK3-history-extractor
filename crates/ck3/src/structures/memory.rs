use serde::{ser::SerializeStruct, Serialize};

use super::{
    super::{
        display::{Cullable, Localizable, Localizer, RenderableType},
        parser::{GameId, GameObjectMap, GameState, GameString, SaveFileObject, SaveFileValue},
        types::WrapperMut,
    },
    Character, DerivedRef, DummyInit, GameObjectDerived, Shared,
};

/// A struct representing a memory in the game
pub struct Memory {
    id: GameId,
    date: Option<GameString>,
    r#type: Option<GameString>,
    /// raw memory type key from the save, kept untranslated so consumers can match memories regardless of the localization language
    type_key: Option<GameString>,
    participants: Vec<(String, Shared<Character>)>,
    /// raw participant role keys from the save, same order as `participants`, kept untranslated so consumers can match roles regardless of the localization language
    role_keys: Vec<String>,
    /// province id of the battle, from `battle_location`
    location: Option<GameId>,
    /// raw war casus belli key (e.g. `war_memory_cb_conquest`), from `war_cb`
    war_cb: Option<GameString>,
    /// character id of the attacker, from `war_attacker`
    war_attacker: Option<GameId>,
    /// character id of the claimant, from `war_claimant`
    war_claimant: Option<GameId>,
    /// character id of the ally, from `war_ally`
    war_ally: Option<GameId>,
    /// landed title id of the war, from `war_title`
    war_title: Option<GameId>,
    depth: usize,
}

/// Gets the participants of the memory and appends them to the participants vector,
/// and their raw role keys to the role keys vector in the same order
fn get_participants(
    participants: &mut Vec<(String, Shared<Character>)>,
    role_keys: &mut Vec<String>,
    base: &GameObjectMap,
    game_state: &mut GameState,
) {
    if let Some(participants_node) = base.get("participants") {
        for part in participants_node.as_object().as_map() {
            role_keys.push(part.0.clone());
            participants.push((
                part.0.clone(),
                game_state.get_character(&part.1.as_id()).clone(),
            ));
        }
    }
}

/// The fields of a memory that are read from its `variables.data` list.
#[derive(Default)]
struct MemoryVariables {
    location: Option<GameId>,
    war_cb: Option<GameString>,
    war_attacker: Option<GameId>,
    war_claimant: Option<GameId>,
    war_ally: Option<GameId>,
    war_title: Option<GameId>,
}

/// Reads the war and battle fields of a memory in one pass over `variables.data`.
/// Each entry is `{ flag=<name> data={ type=<t> identity=<id> | flag="<string>" } }`, and an entry
/// only counts when its `type` matches the expected shape (e.g. `prov` for `battle_location`).
/// Missing keys or unexpected shapes leave the field as None.
fn get_variables(base: &GameObjectMap) -> MemoryVariables {
    let mut vars = MemoryVariables::default();
    let entries = match base.get("variables") {
        Some(SaveFileValue::Object(SaveFileObject::Map(variables))) => {
            match variables.get("data") {
                Some(SaveFileValue::Object(SaveFileObject::Array(a))) => a,
                _ => return vars,
            }
        }
        _ => return vars,
    };
    for entry in entries {
        let entry = match entry {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => continue,
        };
        let flag = match entry.get("flag") {
            Some(SaveFileValue::String(flag)) => flag.as_str(),
            _ => continue,
        };
        let data = match entry.get("data") {
            Some(SaveFileValue::Object(SaveFileObject::Map(m))) => m,
            _ => continue,
        };
        let tp = match data.get("type") {
            Some(SaveFileValue::String(tp)) => tp.as_str(),
            _ => continue,
        };
        let identity = match data.get("identity") {
            Some(SaveFileValue::String(id)) => id.parse::<GameId>().ok(),
            _ => None,
        };
        match (flag, tp) {
            ("battle_location", "prov") => vars.location = identity,
            ("war_cb", "flag") => {
                vars.war_cb = match data.get("flag") {
                    Some(SaveFileValue::String(s)) => Some(s.clone()),
                    _ => None,
                }
            }
            ("war_attacker", "char") => vars.war_attacker = identity,
            ("war_claimant", "char") => vars.war_claimant = identity,
            ("war_ally", "char") => vars.war_ally = identity,
            ("war_title", "lt") => vars.war_title = identity,
            _ => {}
        }
    }
    vars
}

impl DummyInit for Memory {
    fn dummy(id: GameId) -> Self {
        Memory {
            date: None,
            r#type: None,
            type_key: None,
            participants: Vec::new(),
            role_keys: Vec::new(),
            location: None,
            war_cb: None,
            war_attacker: None,
            war_claimant: None,
            war_ally: None,
            war_title: None,
            id: id,
            depth: 0,
        }
    }

    fn init(&mut self, base: &GameObjectMap, game_state: &mut GameState) {
        self.date = Some(base.get("creation_date").unwrap().as_string());
        if let Some(tp) = base.get("type") {
            self.type_key = Some(tp.as_string());
            self.r#type = Some(tp.as_string());
        }
        get_participants(&mut self.participants, &mut self.role_keys, &base, game_state);
        let vars = get_variables(base);
        self.location = vars.location;
        self.war_cb = vars.war_cb;
        self.war_attacker = vars.war_attacker;
        self.war_claimant = vars.war_claimant;
        self.war_ally = vars.war_ally;
        self.war_title = vars.war_title;
    }
}

impl GameObjectDerived for Memory {
    fn get_id(&self) -> GameId {
        self.id
    }

    fn get_name(&self) -> GameString {
        self.r#type.as_ref().unwrap().clone()
    }
}

impl Serialize for Memory {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("Memory", 11)?;
        state.serialize_field("date", &self.date)?;
        state.serialize_field("type", &self.r#type)?;
        state.serialize_field("type_key", &self.type_key)?;
        // serialize the participants as an array of tuples
        let mut participants: Vec<(String, DerivedRef<Character>)> = Vec::new();
        for part in self.participants.iter() {
            participants.push((part.0.clone(), DerivedRef::from_derived(part.1.clone())));
        }
        state.serialize_field("participants", &participants)?;
        // raw role keys, same order as participants
        state.serialize_field("role_keys", &self.role_keys)?;
        // province id of the battle, null when the memory has no battle location
        state.serialize_field("location", &self.location)?;
        // war fields from the memory variables, null when the memory has no such entry
        state.serialize_field("war_cb", &self.war_cb)?;
        state.serialize_field("war_attacker", &self.war_attacker)?;
        state.serialize_field("war_claimant", &self.war_claimant)?;
        state.serialize_field("war_ally", &self.war_ally)?;
        state.serialize_field("war_title", &self.war_title)?;
        state.end()
    }
}

impl Localizable for Memory {
    fn localize(&mut self, localization: &mut Localizer) {
        self.r#type = Some(localization.localize(&self.r#type.as_ref().unwrap()));
        for part in self.participants.iter_mut() {
            part.0 = localization.localize(&part.0).to_string();
        }
    }
}

impl Cullable for Memory {
    fn set_depth(&mut self, depth: usize) {
        if depth <= self.depth {
            return;
        }
        self.depth = depth;
        for part in self.participants.iter_mut() {
            if let Ok(mut part) = part.1.try_get_internal_mut() {
                part.set_depth(depth - 1);
            }
        }
    }

    fn get_depth(&self) -> usize {
        self.depth
    }
}

impl Memory {
    pub fn add_participants(&self, stack: &mut Vec<RenderableType>) {
        for part in self.participants.iter() {
            stack.push(RenderableType::Character(part.1.clone()));
        }
    }
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use super::*;
    use crate::parser::GameObjectArray;

    fn text(s: &str) -> SaveFileValue {
        SaveFileValue::String(Rc::new(s.to_owned()))
    }

    /// Builds one `{ flag=<flag> data={ type=<tp> <key>=<value> } }` entry of `variables.data`
    fn entry(flag: &str, tp: &str, key: &str, value: &str) -> SaveFileValue {
        let mut data = GameObjectMap::new();
        data.insert("type".to_owned(), text(tp));
        data.insert(key.to_owned(), text(value));
        let mut e = GameObjectMap::new();
        e.insert("flag".to_owned(), text(flag));
        e.insert("data".to_owned(), SaveFileValue::Object(SaveFileObject::Map(data)));
        SaveFileValue::Object(SaveFileObject::Map(e))
    }

    #[test]
    fn test_get_variables() {
        let mut data = GameObjectArray::new();
        data.push(entry("war_cb", "flag", "flag", "war_memory_cb_invasion"));
        data.push(entry("war_attacker", "char", "identity", "100729636"));
        data.push(entry("war_title", "lt", "identity", "5912"));
        data.push(entry("battle_location", "prov", "identity", "8027"));
        // a war_ally with an unexpected type must be ignored
        data.push(entry("war_ally", "prov", "identity", "1"));
        let mut variables = GameObjectMap::new();
        variables.insert("data".to_owned(), SaveFileValue::Object(SaveFileObject::Array(data)));
        let mut base = GameObjectMap::new();
        base.insert("variables".to_owned(), SaveFileValue::Object(SaveFileObject::Map(variables)));

        let vars = get_variables(&base);
        assert_eq!(
            vars.war_cb.as_ref().map(|s| s.as_str()),
            Some("war_memory_cb_invasion")
        );
        assert_eq!(vars.war_attacker, Some(100729636));
        assert_eq!(vars.war_title, Some(5912));
        assert_eq!(vars.location, Some(8027));
        assert_eq!(vars.war_claimant, None);
        assert_eq!(vars.war_ally, None);
    }
}
