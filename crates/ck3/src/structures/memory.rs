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
    participants: Vec<(String, Shared<Character>)>,
    location: Option<GameId>,
    depth: usize,
}

/// Gets the participants of the memory and appends them to the participants vector
fn get_participants(
    participants: &mut Vec<(String, Shared<Character>)>,
    base: &GameObjectMap,
    game_state: &mut GameState,
) {
    if let Some(participants_node) = base.get("participants") {
        for part in participants_node.as_object().as_map() {
            participants.push((
                part.0.clone(),
                game_state.get_character(&part.1.as_id()).clone(),
            ));
        }
    }
}

/// Gets the province where the battle of the memory took place, from the
/// `battle_location` entry of `variables.data` when its type is `prov`.
/// Returns None for any missing key or unexpected shape.
fn get_location(base: &GameObjectMap) -> Option<GameId> {
    let variables = match base.get("variables")? {
        SaveFileValue::Object(SaveFileObject::Map(m)) => m,
        _ => return None,
    };
    let entries = match variables.get("data")? {
        SaveFileValue::Object(SaveFileObject::Array(a)) => a,
        _ => return None,
    };
    for entry in entries {
        let entry = match entry {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => continue,
        };
        let is_location = matches!(
            entry.get("flag"),
            Some(SaveFileValue::String(flag)) if flag.as_str() == "battle_location"
        );
        if !is_location {
            continue;
        }
        let data = match entry.get("data")? {
            SaveFileValue::Object(SaveFileObject::Map(m)) => m,
            _ => return None,
        };
        let is_prov = matches!(
            data.get("type"),
            Some(SaveFileValue::String(tp)) if tp.as_str() == "prov"
        );
        if !is_prov {
            return None;
        }
        return match data.get("identity")? {
            SaveFileValue::String(id) => id.parse::<GameId>().ok(),
            _ => None,
        };
    }
    None
}

impl DummyInit for Memory {
    fn dummy(id: GameId) -> Self {
        Memory {
            date: None,
            r#type: None,
            participants: Vec::new(),
            location: None,
            id: id,
            depth: 0,
        }
    }

    fn init(&mut self, base: &GameObjectMap, game_state: &mut GameState) {
        self.date = Some(base.get("creation_date").unwrap().as_string());
        if let Some(tp) = base.get("type") {
            self.r#type = Some(tp.as_string());
        }
        get_participants(&mut self.participants, &base, game_state);
        self.location = get_location(base);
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
        let mut state = serializer.serialize_struct("Memory", 4)?;
        state.serialize_field("date", &self.date)?;
        state.serialize_field("type", &self.r#type)?;
        // serialize the participants as an array of tuples
        let mut participants: Vec<(String, DerivedRef<Character>)> = Vec::new();
        for part in self.participants.iter() {
            participants.push((part.0.clone(), DerivedRef::from_derived(part.1.clone())));
        }
        state.serialize_field("participants", &participants)?;
        // province id of the battle, null when the memory has no battle location
        state.serialize_field("location", &self.location)?;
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
