use std::cmp::Ordering;
use std::slice::Iter;

use serde::{ser::SerializeStruct, Serialize};

use super::{
    super::{
        display::{
            Cullable, GameMap, Grapher, Localizable, Localizer, Renderable, RenderableType,
            TreeNode,
        },
        jinja_env::TITLE_TEMPLATE_NAME,
        parser::{GameId, GameObjectMap, GameState, GameString, SaveFileObject, SaveFileValue},
        title_names::TitleNames,
        types::{OneOrMany, Wrapper, WrapperMut},
    },
    get_save_color, rgb_hex, serialize_array, Character, Culture, DerivedRef, DummyInit, Faith,
    GameObjectDerived, Shared,
};

/// A struct representing a title in the game
pub struct Title {
    id: GameId,
    key: Option<GameString>,
    name: Option<GameString>,
    de_jure: Option<Shared<Title>>,
    de_facto: Option<Shared<Title>>,
    de_jure_vassals: Vec<Shared<Title>>,
    de_facto_vassals: Vec<Shared<Title>>,
    history: Vec<(GameString, Option<Shared<Character>>, GameString)>,
    claims: Vec<Shared<Character>>,
    depth: usize,
    capital: Option<Shared<Title>>,
    /// Only used for counties
    culture: Option<Shared<Culture>>,
    /// Only used for counties
    faith: Option<Shared<Faith>>,
    /// The colour used by the HTML renderer, the save's colour or a default
    color: [u8; 3],
    /// The colour from the save's `color = rgb { }`, if it had one
    save_color: Option<[u8; 3]>,
    /// The default colour (`#rrggbb`) of the key from the game files, if it has one
    default_color: Option<String>,
    /// The coat of arms of the title, if it has one
    coat_of_arms_id: Option<GameId>,
}

/// Compares two date strings in the format "YYYY.MM.DD" and returns the ordering
fn date_string_cmp(a: &str, b: &str) -> Ordering {
    let a_split: Vec<&str> = a.split('.').collect();
    let b_split: Vec<&str> = b.split('.').collect();
    let a_year = a_split[0].parse::<u16>().unwrap();
    let b_year = b_split[0].parse::<u16>().unwrap();
    if a_year < b_year {
        return Ordering::Less;
    } else if a_year > b_year {
        return Ordering::Greater;
    }
    let a_month = a_split[1].parse::<u8>().unwrap();
    let b_month = b_split[1].parse::<u8>().unwrap();
    if a_month < b_month {
        return Ordering::Less;
    } else if a_month > b_month {
        return Ordering::Greater;
    }
    let a_day = a_split[2].parse::<u8>().unwrap();
    let b_day = b_split[2].parse::<u8>().unwrap();
    if a_day < b_day {
        return Ordering::Less;
    } else if a_day > b_day {
        return Ordering::Greater;
    }
    Ordering::Equal
}

///Gets the history of the title and returns a hashmap with the history entries
fn get_history(
    base: &GameObjectMap,
    game_state: &mut GameState,
) -> Vec<(GameString, Option<Shared<Character>>, GameString)> {
    let mut history: Vec<(GameString, Option<Shared<Character>>, GameString)> = Vec::new();
    if let Some(hist) = base.get("history") {
        let hist_obj = hist.as_object().as_map();
        for (h, val) in hist_obj {
            let character;
            let action: GameString;
            match val {
                SaveFileValue::Object(ref o) => {
                    match o {
                        SaveFileObject::Array(arr) => {
                            for entry in arr {
                                let loc_action;
                                let loc_character;
                                match entry {
                                    SaveFileValue::Object(ref o) => {
                                        let o = o.as_map();
                                        loc_action = o.get("type").unwrap().as_string();
                                        let holder = o.get("holder");
                                        match holder {
                                            Some(h) => {
                                                loc_character = Some(
                                                    game_state.get_character(&h.as_id()).clone(),
                                                );
                                            }
                                            None => {
                                                loc_character = None;
                                            }
                                        }
                                    }
                                    SaveFileValue::String(ref o) => {
                                        loc_action = GameString::wrap("Inherited".to_owned());
                                        loc_character = Some(
                                            game_state
                                                .get_character(&o.parse::<GameId>().unwrap())
                                                .clone(),
                                        );
                                    }
                                }
                                history.push((
                                    GameString::wrap(h.to_string()),
                                    loc_character,
                                    loc_action,
                                ))
                            }
                            continue; //if it's an array we handled all the adding already in the loop above
                        }
                        SaveFileObject::Map(o) => {
                            action = o.get("type").unwrap().as_string();
                            let holder = o.get("holder");
                            match holder {
                                Some(h) => {
                                    character = Some(game_state.get_character(&h.as_id()).clone());
                                }
                                None => {
                                    character = None;
                                }
                            }
                        }
                    }
                }
                SaveFileValue::String(ref o) => {
                    action = GameString::wrap("Inherited".to_owned());
                    character = Some(
                        game_state
                            .get_character(&o.parse::<GameId>().unwrap())
                            .clone(),
                    );
                }
            }
            history.push((GameString::wrap(h.to_string()), character, action));
        }
    }
    //sort history by the first element of the tuple (the date) in descending order
    history.sort_by(|a, b| date_string_cmp(a.0.as_str(), b.0.as_str()));
    history
}

impl Title {
    /// Adds a de jure vassal to the title
    pub fn add_jure_vassal(&mut self, vassal: Shared<Title>) {
        self.de_jure_vassals.push(vassal);
    }

    /// Adds a de facto vassal to the title
    pub fn add_facto_vassal(&mut self, vassal: Shared<Title>) {
        self.de_facto_vassals.push(vassal);
    }

    /// Recursively gets all the de facto barony keys of the title
    pub fn get_barony_keys(&self) -> Vec<GameString> {
        let mut provinces = Vec::new();
        if self.key.as_ref().unwrap().starts_with("b_") {
            provinces.push(self.key.clone().unwrap());
        }
        for v in &self.de_facto_vassals {
            provinces.append(&mut v.get_internal().get_barony_keys());
        }
        provinces
    }

    pub fn get_de_jure_barony_keys(&self) -> Vec<GameString> {
        let mut provinces = Vec::new();
        if self.key.as_ref().unwrap().starts_with("b_") {
            provinces.push(self.key.clone().unwrap());
        }
        for v in &self.de_jure_vassals {
            provinces.append(&mut v.get_internal().get_barony_keys());
        }
        provinces
    }

    /// Returns the key of the title
    pub fn get_key(&self) -> Option<GameString> {
        self.key.clone()
    }

    /// Returns an iterator over the history of the title
    pub fn get_history_iter(&self) -> Iter<(GameString, Option<Shared<Character>>, GameString)> {
        self.history.iter()
    }

    /// Returns the capital of the title
    pub fn get_capital(&self) -> Option<Shared<Title>> {
        self.capital.clone()
    }

    /// Adds the culture and faith data to the title
    pub fn add_county_data(&mut self, culture: Shared<Culture>, faith: Shared<Faith>) {
        if !self.key.as_ref().unwrap().starts_with("c_") {
            panic!("Can only add county data to a county title");
        }
        self.culture = Some(culture);
        self.faith = Some(faith);
    }

    /// Returns the culture of the title
    pub fn get_culture(&self) -> Option<Shared<Culture>> {
        if let Some(culture) = &self.culture {
            return Some(culture.clone());
        } else {
            return None;
        }
    }

    /// Returns the faith of the title
    pub fn get_faith(&self) -> Option<Shared<Faith>> {
        if let Some(faith) = &self.faith {
            return Some(faith.clone());
        } else {
            return None;
        }
    }

    /// Returns the holder of the title
    pub fn get_holder(&self) -> Option<Shared<Character>> {
        if let Some(entry) = self.history.last() {
            return entry.1.clone();
        }
        None
    }

    /// Sets the default colour (`#rrggbb`) of the title from the game files, used when the save has no colour
    pub fn set_default_color(&mut self, hex: String) {
        self.default_color = Some(hex);
    }

    /// Replaces a default name from the save with the default name in the extraction language.
    /// A renamed title keeps the name from the save.
    pub fn retranslate_name(&mut self, names: &TitleNames) {
        let new_name = match (self.key.as_ref(), self.name.as_ref()) {
            (Some(key), Some(name)) => names.retranslate(key.as_str(), name.as_str()),
            _ => None,
        };
        if let Some(new_name) = new_name {
            self.name = Some(GameString::wrap(new_name));
        }
    }
}

impl DummyInit for Title {
    fn dummy(id: GameId) -> Self {
        Title {
            key: None,
            name: None,
            de_jure: None,
            de_facto: None,
            de_jure_vassals: Vec::new(),
            de_facto_vassals: Vec::new(),
            history: Vec::new(),
            claims: Vec::new(),
            id: id,
            depth: 0,
            color: [70, 255, 70],
            save_color: None,
            default_color: None,
            capital: None,
            culture: None,
            faith: None,
            coat_of_arms_id: None,
        }
    }

    fn init(&mut self, base: &GameObjectMap, game_state: &mut GameState) {
        if let Some(color) = get_save_color(base) {
            self.color = color;
            self.save_color = Some(color);
        }
        self.key = Some(base.get_string_ref("key"));
        if let Some(de_jure_id) = base.get("de_jure_liege") {
            let o = game_state.get_title(&de_jure_id.as_id()).clone();
            self.de_jure = Some(o.clone());
            o.get_internal_mut()
                .add_jure_vassal(game_state.get_title(&self.id).clone());
        }
        if let Some(de_facto_id) = base.get("de_facto_liege") {
            let o = game_state.get_title(&de_facto_id.as_id()).clone();
            self.de_facto = Some(o.clone());
            o.get_internal_mut()
                .add_facto_vassal(game_state.get_title(&self.id).clone());
        }
        if let Some(claims) = base.get("claim") {
            match claims {
                SaveFileValue::Object(claim) => {
                    for claim in claim.as_array() {
                        self.claims
                            .push(game_state.get_character(&claim.as_id()).clone());
                    }
                }
                SaveFileValue::String(claim) => {
                    self.claims.push(
                        game_state
                            .get_character(&claim.parse::<GameId>().unwrap())
                            .clone(),
                    );
                }
            }
        }
        if let Some(capital) = base.get("capital") {
            self.capital = Some(game_state.get_title(&capital.as_id()).clone());
        }
        if let Some(coat_of_arms_id) = base.get("coat_of_arms_id") {
            self.coat_of_arms_id = Some(coat_of_arms_id.as_id());
        }
        self.name = Some(base.get("name").unwrap().as_string().clone());
        let history = get_history(base, game_state);
        self.history = history;
    }
}

impl GameObjectDerived for Title {
    fn get_id(&self) -> GameId {
        self.id
    }

    fn get_name(&self) -> GameString {
        if let Some(name) = &self.name {
            return name.clone();
        } else {
            return GameString::wrap("Unnamed".to_owned());
        }
    }
}

impl TreeNode for Title {
    fn get_children(&self) -> Option<OneOrMany<Self>> {
        if self.de_jure_vassals.is_empty() {
            return None;
        }
        Some(OneOrMany::Many(&self.de_jure_vassals))
    }

    fn get_class(&self) -> Option<GameString> {
        if self.key.is_none() {
            return None;
        }
        let first_char = self.key.as_ref().unwrap().as_str().chars().next().unwrap();
        match first_char {
            'e' => {
                return Some(GameString::wrap("Empire".to_owned()));
            }
            'k' => {
                return Some(GameString::wrap("Kingdom".to_owned()));
            }
            'd' => {
                return Some(GameString::wrap("Duchy".to_owned()));
            }
            'c' => {
                return Some(GameString::wrap("County".to_owned()));
            }
            'b' => {
                return Some(GameString::wrap("Barony".to_owned()));
            }
            _ => {
                return None;
            }
        }
    }

    fn get_parent(&self) -> Option<OneOrMany<Self>> {
        if let Some(de_jure) = &self.de_jure {
            return Some(OneOrMany::One(de_jure));
        }
        None
    }
}

impl Serialize for Title {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("Title", 16)?;
        state.serialize_field("id", &self.id)?;
        state.serialize_field("name", &self.name)?;
        state.serialize_field("key", &self.key)?;
        // the save's colour, else the default colour of the game files, else null
        let color = self.save_color.map(rgb_hex).or_else(|| self.default_color.clone());
        state.serialize_field("color", &color)?;
        let holder = self.get_holder().map(DerivedRef::from_derived);
        state.serialize_field("holder", &holder)?;
        if let Some(tier) = self.get_class() {
            state.serialize_field("tier", &tier)?;
        } else {
            state.serialize_field("tier", "")?;
        }
        if let Some(faith) = &self.faith {
            let faith = DerivedRef::from_derived(faith.clone());
            state.serialize_field("faith", &faith)?;
        }
        if let Some(culture) = &self.culture {
            let culture = DerivedRef::from_derived(culture.clone());
            state.serialize_field("culture", &culture)?;
        }
        if let Some(de_jure) = &self.de_jure {
            let de_jure = DerivedRef::from_derived(de_jure.clone());
            state.serialize_field("de_jure", &de_jure)?;
        }
        if let Some(de_facto) = &self.de_facto {
            let de_facto = DerivedRef::from_derived(de_facto.clone());
            state.serialize_field("de_facto", &de_facto)?;
        }
        state.serialize_field("de_jure_vassals", &serialize_array(&self.de_jure_vassals))?;
        state.serialize_field("de_facto_vassals", &serialize_array(&self.de_facto_vassals))?;
        let mut history = Vec::new();
        for h in self.history.iter() {
            let mut o = (h.0.clone(), None, h.2.clone());
            if let Some(holder) = &h.1 {
                let c = DerivedRef::from_derived(holder.clone());
                o.1 = Some(c);
            }
            history.push(o);
        }
        state.serialize_field("claims", &serialize_array(&self.claims))?;
        state.serialize_field("history", &history)?;
        if let Some(capital) = &self.capital {
            state.serialize_field("capital", &DerivedRef::from_derived(capital.clone()))?;
        }
        state.serialize_field("coat_of_arms_id", &self.coat_of_arms_id)?;
        state.end()
    }
}

impl Renderable for Title {
    fn get_template() -> &'static str {
        TITLE_TEMPLATE_NAME
    }

    fn get_subdir() -> &'static str {
        "titles"
    }

    fn append_ref(&self, stack: &mut Vec<RenderableType>) {
        if let Some(de_jure) = &self.de_jure {
            stack.push(RenderableType::Title(de_jure.clone()));
        }
        if let Some(de_facto) = &self.de_facto {
            stack.push(RenderableType::Title(de_facto.clone()));
        }
        for v in &self.de_jure_vassals {
            stack.push(RenderableType::Title(v.clone()));
        }
        for o in &self.history {
            if let Some(character) = &o.1 {
                stack.push(RenderableType::Character(character.clone()));
            }
        }
        if let Some(capital) = &self.capital {
            stack.push(RenderableType::Title(capital.clone()));
        }
    }

    fn render(
        &self,
        path: &str,
        game_state: &GameState,
        _: Option<&Grapher>,
        map: Option<&GameMap>,
    ) {
        if map.is_some() && self.de_facto_vassals.len() > 0 {
            let map = map.unwrap();
            let path = format!("{}/{}/{}.png", path, Self::get_subdir(), self.id);
            let label = format!(
                "{} at {}",
                self.name.as_ref().unwrap(),
                game_state.get_current_date().unwrap()
            );
            map.create_map_file(self.get_barony_keys(), &self.color, &path, &label);
        }
    }
}

impl Localizable for Title {
    fn localize(&mut self, localization: &mut Localizer) {
        if self.key.is_none() {
            return;
        }
        if self.name == self.key {
            self.name = Some(localization.localize(self.key.as_ref().unwrap().as_str()));
        }
        //for o in self.history.iter_mut() {
        //    o.2 = localization.localize(o.2.as_str());
        //}
    }
}

impl Cullable for Title {
    fn set_depth(&mut self, depth: usize) {
        if depth <= self.depth {
            return;
        }
        self.depth = depth;
        if let Some(de_jure) = &self.de_jure {
            if let Ok(mut c) = de_jure.try_get_internal_mut() {
                c.set_depth(depth - 1);
            }
        }
        if let Some(de_facto) = &self.de_facto {
            if let Ok(mut c) = de_facto.try_get_internal_mut() {
                c.set_depth(depth);
            }
        }
        for v in &self.de_jure_vassals {
            if let Ok(mut v) = v.try_get_internal_mut() {
                v.set_depth(depth);
            }
        }
        for v in &self.de_facto_vassals {
            if let Ok(mut v) = v.try_get_internal_mut() {
                v.set_depth(depth);
            }
        }
        for o in self.history.iter_mut() {
            if let Some(character) = &o.1 {
                if let Ok(mut c) = character.try_get_internal_mut() {
                    c.set_depth(depth);
                }
            }
        }
        if let Some(capital) = &self.capital {
            if let Ok(mut c) = capital.try_get_internal_mut() {
                if c.id != self.id {
                    c.set_depth(depth);
                }
            }
        }
        if let Some(faith) = &self.faith {
            if let Ok(mut f) = faith.try_get_internal_mut() {
                f.set_depth(depth);
            }
        }
        if let Some(culture) = &self.culture {
            if let Ok(mut c) = culture.try_get_internal_mut() {
                c.set_depth(depth);
            }
        }
    }

    fn get_depth(&self) -> usize {
        self.depth
    }
}
