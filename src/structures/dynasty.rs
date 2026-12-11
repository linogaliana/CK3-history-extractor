use serde::{ser::SerializeStruct, Serialize};

use super::{
    super::{
        display::{Cullable, GameMap, Grapher, Localizable, Localizer, Renderable, RenderableType},
        jinja_env::DYN_TEMPLATE_NAME,
        parser::{GameObjectMap, GameState, GameString, SaveFileValue},
        types::{Wrapper, WrapperMut},
    },
    serialize_array, Character, Culture, DerivedRef, DummyInit, Faith, GameId, GameObjectDerived,
    Shared,
};

pub struct Dynasty {
    id: GameId,
    parent: Option<Shared<Dynasty>>,
    name: Option<GameString>,
    members: u32,
    member_list: Vec<Shared<Character>>,
    houses: u32,
    prestige_tot: f32,
    prestige: f32,
    perks: Vec<(GameString, u8)>,
    leaders: Vec<Shared<Character>>,
    found_date: Option<GameString>,
    motto: Option<(GameString, Vec<GameString>)>,
    depth: usize,
    /// Localization key of the name prefix (e.g. "de" in "de Briain"), combined with the name on localize
    prefix: Option<GameString>,
    /// The coat of arms of the dynasty or house, if it has one
    coat_of_arms_id: Option<GameId>,
}

impl Dynasty {
    /// Gets the faith of the dynasty.
    /// Really this is just the faith of the current house leader.
    pub fn get_faith(&self) -> Option<Shared<Faith>> {
        if self.leaders.is_empty() {
            return self.member_list.last().unwrap().get_internal().get_faith();
        }
        self.leaders.last().unwrap().get_internal().get_faith()
    }

    /// Gets the culture of the dynasty.
    /// Really this is just the culture of the current house leader.
    pub fn get_culture(&self) -> Option<Shared<Culture>> {
        if self.leaders.is_empty() {
            return self
                .member_list
                .last()
                .unwrap()
                .get_internal()
                .get_culture();
        }
        self.leaders.last().unwrap().get_internal().get_culture()
    }

    /// Registers a new house in the dynasty
    pub fn register_house(&mut self) {
        self.houses += 1;
    }

    /// Registers a new member in the dynasty
    pub fn register_member(&mut self, member: Shared<Character>) {
        self.members += 1;
        self.member_list.push(member.clone());
        if let Some(parent) = &self.parent {
            if let Ok(mut p) = parent.try_get_internal_mut() {
                p.register_member(member);
            }
        }
    }

    /// Gets the founder of the dynasty
    pub fn get_founder(&self) -> Shared<Character> {
        if self.leaders.is_empty() {
            return self.member_list.first().unwrap().clone();
        }
        self.leaders.first().unwrap().clone()
    }

    /// Checks if the dynasty is the same as another dynasty
    pub fn is_same_dynasty(&self, other: &Dynasty) -> bool {
        let id = if let Some(parent) = &self.parent {
            parent.get_internal().id
        } else {
            self.id
        };
        if let Some(other_parent) = &other.parent {
            return id == other_parent.get_internal().id;
        } else {
            return id == other.id;
        }
    }
}

///Gets the perks of the dynasty and appends them to the perks vector
fn get_perks(perks: &mut Vec<(GameString, u8)>, base: &GameObjectMap) {
    if let Some(perks_obj) = base.get("perk") {
        for p in perks_obj.as_object().as_array() {
            let perk = p.as_string();
            //get the split perk by the second underscore
            let mut i: u8 = 0;
            let mut key: Option<&str> = None;
            let mut val: u8 = 0;
            for el in perk.rsplitn(2, '_') {
                if i == 0 {
                    val = el.parse::<u8>().unwrap();
                } else {
                    key = Some(el);
                }
                i += 1;
            }
            if key.is_none() {
                continue;
            }
            let mut added = false;
            for perk in perks.iter_mut() {
                if perk.0.as_str() == key.unwrap() {
                    if perk.1 < val {
                        perk.1 = val;
                    }
                    added = true;
                    break;
                }
            }
            if added {
                continue;
            }
            //if the perk is not found, add it
            perks.push((GameString::wrap(key.unwrap().to_owned()), val));
        }
    }
}

///Gets the leaders of the dynasty and appends them to the leaders vector
fn get_leaders(
    leaders: &mut Vec<Shared<Character>>,
    base: &GameObjectMap,
    game_state: &mut GameState,
) {
    if let Some(leaders_obj) = base.get("historical") {
        if !leaders.is_empty() {
            leaders.clear();
        }
        for l in leaders_obj.as_object().as_array() {
            leaders.push(game_state.get_character(&l.as_id()).clone());
        }
    } else if leaders.is_empty() {
        if let Some(current) = base.get("dynasty_head") {
            leaders.push(game_state.get_character(&current.as_id()));
        } else if let Some(current) = base.get("head_of_house") {
            leaders.push(game_state.get_character(&current.as_id()));
        }
    }
}

///Gets the prestige of the dynasty and returns a tuple with the total prestige and the current prestige
fn get_prestige(base: &GameObjectMap) -> (f32, f32) {
    let mut prestige_tot = 0.0;
    let mut prestige = 0.0;
    if let Some(currency) = base.get("prestige") {
        let o = currency.as_object().as_map();
        match o.get("accumulated") {
            Some(v) => match v {
                SaveFileValue::Object(ref o) => {
                    prestige_tot = o.as_map().get_string_ref("value").parse::<f32>().unwrap();
                }
                SaveFileValue::String(ref o) => {
                    prestige_tot = o.parse::<f32>().unwrap();
                }
            },
            None => {}
        }
        match o.get("currency") {
            Some(v) => match v {
                SaveFileValue::Object(ref o) => {
                    prestige = o.as_map().get_string_ref("value").parse::<f32>().unwrap();
                }
                SaveFileValue::String(ref o) => {
                    prestige = o.parse::<f32>().unwrap();
                }
            },
            None => {}
        }
    }
    (prestige_tot, prestige)
}

///Gets the parent dynasty of the dynasty or house
///A dynasty entry has `dynasty` set to its own id: it is then being initialized (mutably borrowed),
///so `try_get_internal_mut` fails and it is never made its own parent.
///A house may share its id with its parent dynasty: they live in separate maps, so this is not a self reference.
fn get_parent(base: &GameObjectMap, game_state: &mut GameState) -> Option<Shared<Dynasty>> {
    let parent_id = base.get("dynasty")?.as_id();
    let p = game_state.get_dynasty(&parent_id).clone();
    let m = p.try_get_internal_mut();
    if m.is_err() {
        return None;
    }
    m.unwrap().register_house();
    Some(p)
}

///Gets the name and the name prefix of the dynasty or house
///The name is looked up in the save, then in the house definitions of the game files, then in the parent dynasty
fn get_name(
    base: &GameObjectMap,
    own_id: GameId,
    parent: Option<Shared<Dynasty>>,
    game_state: &GameState,
) -> (Option<GameString>, Option<GameString>) {
    let save_prefix = base.get("prefix").map(|p| p.as_string());
    if let Some(n) = base.get("name") {
        return (Some(n.as_string()), save_prefix);
    }
    if let Some(n) = base.get("localized_name") {
        return (Some(n.as_string()), save_prefix);
    }
    if let Some(SaveFileValue::String(key)) = base.get("key") {
        if let Some((def_prefix, def_name)) = game_state.get_house_definition(key.as_str()) {
            let prefix = save_prefix
                .or_else(|| def_prefix.as_ref().map(|p| GameString::wrap(p.clone())));
            return (Some(GameString::wrap(def_name.clone())), prefix);
        }
    }
    // a dynasty created during the game has no definition, but its main house shares its id and name
    // (for a house, the entry with its own id is itself, mutably borrowed during init, so it is skipped)
    if let Some(house) = game_state.find_house(&own_id) {
        if let Ok(h) = house.try_borrow() {
            if h.name.is_some() {
                return (h.name.clone(), h.prefix.clone().or(save_prefix));
            }
        }
    }
    if let Some(parent) = parent {
        //this may happen for dynasties with a house with the same name
        let p = parent.get_internal();
        return (p.name.clone(), save_prefix);
    }
    (None, save_prefix)
}

///Uppercases the first character of a string, Unicode-safe
fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

fn get_date(base: &GameObjectMap) -> Option<GameString> {
    if let Some(date) = base.get("found_date") {
        return Some(date.as_string());
    }
    None
}

impl DummyInit for Dynasty {
    fn dummy(id: GameId) -> Self {
        Dynasty {
            name: None,
            parent: None,
            members: 0,
            houses: 0,
            prestige_tot: 0.0,
            prestige: 0.0,
            perks: Vec::new(),
            leaders: Vec::new(),
            found_date: None,
            id: id,
            depth: 0,
            motto: None,
            member_list: Vec::new(),
            prefix: None,
            coat_of_arms_id: None,
        }
    }

    fn init(&mut self, base: &GameObjectMap, game_state: &mut GameState) {
        //NOTE: dynasties can have their main house have the same id
        get_perks(&mut self.perks, &base);
        get_leaders(&mut self.leaders, &base, game_state);
        let res = get_prestige(&base);
        if self.prestige_tot == 0.0 {
            self.prestige_tot = res.0;
            self.prestige = res.1;
        }
        self.parent = get_parent(&base, game_state);
        let (name, prefix) = get_name(&base, self.id, self.parent.clone(), game_state);
        if self.name.is_none() {
            self.name = name;
            self.prefix = prefix;
        }
        self.found_date = get_date(&base);
        if let Some(coat_of_arms_id) = base.get("coat_of_arms_id") {
            self.coat_of_arms_id = Some(coat_of_arms_id.as_id());
        }
        if let Some(motto_node) = base.get("motto") {
            match motto_node {
                SaveFileValue::String(ref s) => {
                    self.motto = Some((s.clone(), Vec::new()));
                }
                SaveFileValue::Object(ref o) => {
                    let o = o.as_map();
                    let key = o.get_string_ref("key");
                    let variables = o.get("variables");
                    let mut vars = Vec::new();
                    for v in variables.unwrap().as_object().as_array() {
                        let value = v.as_object().as_map().get_string_ref("value");
                        vars.push(value.clone());
                    }
                    self.motto = Some((key.clone(), vars));
                }
            }
        }
    }
}

impl GameObjectDerived for Dynasty {
    fn get_id(&self) -> GameId {
        self.id
    }

    fn get_name(&self) -> GameString {
        if let Some(name) = &self.name {
            return name.clone();
        } else if let Some(parent) = &self.parent {
            return parent.get_internal().get_name();
        } else {
            return GameString::wrap("Unknown".to_owned());
        }
    }
}

impl Serialize for Dynasty {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("Dynasty", 12)?;
        state.serialize_field("id", &self.id)?;
        if let Some(parent) = &self.parent {
            let parent = DerivedRef::<Dynasty>::from_derived(parent.clone());
            state.serialize_field("parent", &parent)?;
        }
        state.serialize_field("name", &self.name)?;
        state.serialize_field("members", &self.members)?;
        state.serialize_field("houses", &self.houses)?;
        state.serialize_field("prestige_tot", &self.prestige_tot)?;
        state.serialize_field("prestige", &self.prestige)?;
        state.serialize_field("perks", &self.perks)?;
        let leaders = serialize_array(&self.leaders);
        state.serialize_field("leaders", &leaders)?;
        state.serialize_field("found_date", &self.found_date)?;
        if let Some(motto_raw) = &self.motto {
            let motto = motto_raw.0.split(' ').collect::<Vec<&str>>();
            let var_len = motto_raw.1.len();
            let rebuilt = if var_len == 0 {
                motto_raw.0.clone()
            } else {
                let mut rebuilt = Vec::new();
                let mut j = 0;
                for part in motto {
                    if part.is_empty() || part == "," {
                        rebuilt.push(motto_raw.1[j].as_str());
                        j += 1;
                        if j >= var_len {
                            j = 0; //TODO why can this happen? `(" Through ", ["Safety"])`
                        }
                    } else {
                        rebuilt.push(part);
                    }
                }
                GameString::wrap(rebuilt.join(" "))
            };
            state.serialize_field("motto", &rebuilt)?;
        }
        state.serialize_field("coat_of_arms_id", &self.coat_of_arms_id)?;
        state.end()
    }
}

impl Renderable for Dynasty {
    fn get_template() -> &'static str {
        DYN_TEMPLATE_NAME
    }

    fn get_subdir() -> &'static str {
        "dynasties"
    }

    fn render(&self, path: &str, _: &GameState, grapher: Option<&Grapher>, _: Option<&GameMap>) {
        if let Some(grapher) = grapher {
            let path = format!("{}/{}/{}.svg", path, Self::get_subdir(), self.id);
            grapher.create_dynasty_graph(self, &path);
        }
    }

    fn append_ref(&self, stack: &mut Vec<RenderableType>) {
        for leader in self.leaders.iter() {
            stack.push(RenderableType::Character(leader.clone()));
        }
        if let Some(parent) = &self.parent {
            stack.push(RenderableType::Dynasty(parent.clone()));
        }
    }
}

impl Localizable for Dynasty {
    fn localize(&mut self, localization: &mut Localizer) {
        let name = match &self.name {
            Some(name) => localization.localize(name.as_str()),
            None => return,
        };
        self.name = Some(match self.prefix.take() {
            Some(prefix) => {
                let prefix = localization.localize(prefix.as_str());
                // the localized prefix usually ends with a space already, e.g. "ua " or "de "
                let mut combined: String = prefix.as_str().to_owned();
                let ends_ok = combined.ends_with(' ')
                    || combined.ends_with('\'')
                    || combined.ends_with('\u{2019}');
                if !ends_ok {
                    combined.push(' ');
                }
                combined.push_str(name.as_str());
                GameString::wrap(capitalize_first(&combined))
            }
            None => name,
        });
        for perk in self.perks.iter_mut() {
            let track_key = format!("{}_track_name", perk.0.as_str());
            perk.0 = localization.localize_first(&[track_key.as_str(), perk.0.as_str()]);
        }
        if let Some(motto) = &mut self.motto {
            motto.0 = localization.localize(motto.0.as_str());
            for v in motto.1.iter_mut() {
                *v = localization.localize(v.as_str());
            }
        }
    }
}

impl Cullable for Dynasty {
    fn set_depth(&mut self, depth: usize) {
        if depth <= self.depth {
            return;
        }
        self.depth = depth;
        for leader in self.leaders.iter() {
            if let Ok(mut o) = leader.try_get_internal_mut() {
                o.set_depth(depth);
            }
        }
        if let Some(parent) = &self.parent {
            if let Ok(mut o) = parent.try_get_internal_mut() {
                o.set_depth(depth);
            }
        }
    }

    fn get_depth(&self) -> usize {
        self.depth
    }
}

// TODO add test, especially for dynastic graphs with incest and multiple marriages
// Probably the weirdest comment I've ever written
