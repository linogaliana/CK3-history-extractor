use super::{
    super::{
        display::{Localizable, Localizer},
        structures::{
            Artifact, Character, CouncilSeat, Culture, DerivedRef, DummyInit, Dynasty, Faith,
            GameObjectDerived, Memory, Title,
        },
        types::{HashMap, HashMapIter, RefOrRaw, Shared, Wrapper, WrapperMut},
    },
    accolades::{self, AccoladeHolderRow, AccoladeRow, Accolades},
    epidemics::{self, EpidemicProvinceRow, EpidemicRow, Epidemics},
    game_object::{GameId, GameObjectMap, GameString},
    wars::{ActiveWarBattleRow, ActiveWarParticipantRow, ActiveWarRow, ActiveWars},
};

use serde::Serialize;
use serde_json::{json, Value};

use crate::parquet_export::{rows_from_map, write_table};
use crate::title_names::TitleNames;

use std::{error::Error, fs, path::Path};

/// Returns a reference to the object with the given key in the map, or inserts a dummy object if it does not exist and returns a reference to that.
fn get_or_insert_dummy<T: DummyInit>(
    map: &mut HashMap<GameId, Shared<T>>,
    key: &GameId,
) -> Shared<T> {
    if let Some(val) = map.get(key) {
        return val.clone();
    } else {
        let v = Shared::wrap(T::dummy(*key));
        map.insert(*key, v.clone());
        v
    }
}

/// Just like [get_or_insert_dummy], but takes a [GameObjectMap] as input and uses the name field as the key.
fn get_or_insert_dummy_from_value<T: DummyInit>(
    map: &mut HashMap<GameId, Shared<T>>,
    value: &GameObjectMap,
) -> Shared<T> {
    let key = value.get_name().parse::<GameId>().unwrap();
    return get_or_insert_dummy(map, &key);
}

/// A struct representing all known game objects.
/// It is guaranteed to always return a reference to the same object for the same key.
/// Naturally the value of that reference may change as values are added to the game state.
/// This is mainly used during the process of gathering data from the parsed save file.
#[derive(Serialize)]
pub struct GameState {
    /// A character id->Character transform
    characters: HashMap<GameId, Shared<Character>>,
    /// A title id->Title transform
    titles: HashMap<GameId, Shared<Title>>,
    /// A faith id->Title transform
    faiths: HashMap<GameId, Shared<Faith>>,
    /// A culture id->Culture transform
    cultures: HashMap<GameId, Shared<Culture>>,
    /// A dynasty id->Dynasty transform
    dynasties: HashMap<GameId, Shared<Dynasty>>,
    /// A house id->House transform. Houses use the same struct as dynasties but a separate id space.
    houses: HashMap<GameId, Shared<Dynasty>>,
    /// A memory id->Memory transform
    memories: HashMap<GameId, Shared<Memory>>,
    /// A artifact id->Artifact transform
    artifacts: HashMap<GameId, Shared<Artifact>>,
    /// A trait id->Trait identifier transform
    traits_lookup: Vec<GameString>,
    /// A vassal contract id->Character transform
    contract_transform: HashMap<GameId, Shared<DerivedRef<Character>>>,
    /// The current date from the meta section
    current_date: Option<GameString>,
    /// The isolated year from the meta section
    current_year: Option<u32>,
    /// The date from which data should be considered
    offset_date: Option<u32>,
    /// The start year of the game from the bookmark date
    start_year: Option<u32>,
    /// A coat of arms id->coat of arms JSON document, exported as its own table and not part of the JSON extract
    #[serde(skip)]
    coats_of_arms: HashMap<GameId, Value>,
    /// House key->(prefix loc key, name loc key) read from the game files, not part of the extract
    #[serde(skip)]
    house_names: HashMap<String, (Option<String>, String)>,
    /// Province id->holding type (e.g. `city_holding`) from the save's provinces section, exported as provinces.parquet
    #[serde(skip)]
    province_holdings: HashMap<GameId, GameString>,
    /// Barony key->province id read from the game files, exported as provinces.parquet
    #[serde(skip)]
    barony_provinces: HashMap<String, GameId>,
    /// One row per active war, exported as active_wars.parquet
    #[serde(skip)]
    active_wars: Vec<ActiveWarRow>,
    /// One row per participant of an active war, exported as active_war_participants.parquet
    #[serde(skip)]
    active_war_participants: Vec<ActiveWarParticipantRow>,
    /// One row per battle of an active war, exported as active_war_battles.parquet
    #[serde(skip)]
    active_war_battles: Vec<ActiveWarBattleRow>,
    /// One row per knight distinction, exported as accolades.parquet
    #[serde(skip)]
    accolades: Vec<AccoladeRow>,
    /// One row per history entry of a knight distinction, exported as accolade_holders.parquet
    #[serde(skip)]
    accolade_holders: Vec<AccoladeHolderRow>,
    /// One row per epidemic, exported as epidemics.parquet
    #[serde(skip)]
    epidemics: Vec<EpidemicRow>,
    /// One row per province hit by an epidemic, exported as epidemic_provinces.parquet
    #[serde(skip)]
    epidemic_provinces: Vec<EpidemicProvinceRow>,
    /// Council task id->(task type key, owner character id) from the save's council_task_manager, not part of the extract
    #[serde(skip)]
    council_tasks: HashMap<GameId, (GameString, GameId)>,
    /// Council task key->position key read from the game files, not part of the extract
    #[serde(skip)]
    council_positions: HashMap<String, String>,
}

impl GameState {
    /// Create a new GameState
    pub fn new() -> GameState {
        GameState {
            characters: HashMap::default(),
            titles: HashMap::default(),
            faiths: HashMap::default(),
            cultures: HashMap::default(),
            dynasties: HashMap::default(),
            houses: HashMap::default(),
            memories: HashMap::default(),
            artifacts: HashMap::default(),
            traits_lookup: Vec::new(),
            contract_transform: HashMap::default(),
            current_date: None,
            current_year: None,
            offset_date: None,
            start_year: None,
            coats_of_arms: HashMap::default(),
            house_names: HashMap::default(),
            province_holdings: HashMap::default(),
            barony_provinces: HashMap::default(),
            active_wars: Vec::new(),
            active_war_participants: Vec::new(),
            active_war_battles: Vec::new(),
            accolades: Vec::new(),
            accolade_holders: Vec::new(),
            epidemics: Vec::new(),
            epidemic_provinces: Vec::new(),
            council_tasks: HashMap::default(),
            council_positions: HashMap::default(),
        }
    }

    /// Adds an active council task of the save: its id, type key and owner character id
    pub fn add_council_task(&mut self, id: GameId, task: GameString, owner: GameId) {
        self.council_tasks.insert(id, (task, owner));
    }

    /// Adds the council positions read from the game files (task key -> position key)
    pub fn add_council_task_positions(&mut self, positions: HashMap<String, String>) {
        self.council_positions.extend(positions);
    }

    /// Resolves the council task ids of every character into seats (task, position and councillor).
    /// Must be called after the save sections are processed, the council tasks may be read after the characters.
    pub fn link_council_tasks(&mut self) {
        for character in self.characters.values() {
            let mut seats = Vec::new();
            for task_id in character.get_internal().get_council_ids() {
                // tasks missing from the save are left out
                if let Some((task_key, owner)) = self.council_tasks.get(&task_id) {
                    let position_key = self
                        .council_positions
                        .get(task_key.as_str())
                        .map(|p| GameString::wrap(p.clone()));
                    let councillor = self.find_character(owner);
                    seats.push(CouncilSeat::new(task_key.clone(), position_key, councillor));
                }
            }
            character.get_internal_mut().set_council_seats(seats);
        }
    }

    /// Adds the active wars read from the save's wars section
    pub fn add_active_wars(&mut self, wars: ActiveWars) {
        self.active_wars.extend(wars.wars);
        self.active_war_participants.extend(wars.participants);
        self.active_war_battles.extend(wars.battles);
    }

    /// Adds the knight distinctions read from the save's accolades section
    pub fn add_accolades(&mut self, data: Accolades) {
        self.accolades.extend(data.accolades);
        self.accolade_holders.extend(data.holders);
    }

    /// Adds the epidemics read from the save's epidemics section
    pub fn add_epidemics(&mut self, data: Epidemics) {
        self.epidemics.extend(data.epidemics);
        self.epidemic_provinces.extend(data.provinces);
    }

    /// Adds house definitions read from the game files (house key -> (prefix loc key, name loc key))
    pub fn add_house_definitions(&mut self, defs: HashMap<String, (Option<String>, String)>) {
        self.house_names.extend(defs);
    }

    /// Adds the holding type of a province from the save's provinces section
    pub fn add_province_holding(&mut self, id: GameId, holding: GameString) {
        self.province_holdings.insert(id, holding);
    }

    /// Adds the landed titles read from the game files: barony key -> province id is stored, and every
    /// title whose key has a default colour in `title_colors` gets it (the colour from the save still wins when serialized).
    /// Must be called after the save sections are processed, so that the titles exist.
    pub fn add_landed_title_data(
        &mut self,
        barony_provinces: HashMap<String, GameId>,
        title_colors: HashMap<String, String>,
    ) {
        for (_, title) in self.titles.iter() {
            let key = title.get_internal().get_key();
            if let Some(hex) = key.and_then(|k| title_colors.get(k.as_str())) {
                title.get_internal_mut().set_default_color(hex.clone());
            }
        }
        self.barony_provinces = barony_provinces;
    }

    /// Sets the liege of every vassal that has none yet, using the vassal contracts of each liege.
    /// Must be called after the save sections are processed, so that the vassal contracts are resolved.
    pub fn link_vassals_to_lieges(&mut self) {
        for (_, liege) in self.characters.iter() {
            let liege_id = liege.get_internal().get_id();
            // collected first so the borrow of the liege is released before the vassals are mutated
            let vassals = liege.get_internal().get_vassal_refs();
            for vassal in vassals {
                let mut v = match vassal.try_get_internal_mut() {
                    Ok(v) => v,
                    Err(_) => continue,
                };
                if v.get_id() == liege_id || v.has_liege() {
                    continue;
                }
                v.set_liege(liege.clone());
            }
        }
    }

    /// Gets the game file definition (prefix loc key, name loc key) of a house by its key
    pub fn get_house_definition(&self, key: &str) -> Option<&(Option<String>, String)> {
        self.house_names.get(key)
    }

    /// Add a lookup table for traits
    pub fn add_lookup(&mut self, array: Vec<GameString>) {
        self.traits_lookup = array;
    }

    /// Get a trait by id
    pub fn get_trait(&self, id: u16) -> GameString {
        self.traits_lookup[id as usize].clone()
    }

    /// Set the current date
    pub fn set_current_date(&mut self, date: GameString) {
        self.current_date = Some(date.clone());
        self.current_year = Some(date.as_str().split_once('.').unwrap().0.parse().unwrap());
    }

    /// Set the number of years that has passed since game start
    pub fn set_offset_date(&mut self, date: GameString) {
        self.offset_date = Some(date.split_once('.').unwrap().0.parse().unwrap());
    }

    /// Set the start year from the bookmark date (e.g. `1066.9.15`), left unset if the year is malformed
    pub fn set_start_date(&mut self, date: &str) {
        self.start_year = date.split('.').next().and_then(|year| year.parse().ok());
    }

    /// Get the current date
    pub fn get_current_date(&self) -> Option<&str> {
        if self.current_date.is_none() {
            return None;
        } else {
            return Some(self.current_date.as_ref().unwrap().as_str());
        }
    }

    /// Get a character by key
    pub fn get_character(&mut self, key: &GameId) -> Shared<Character> {
        get_or_insert_dummy(&mut self.characters, key)
    }

    /// Gets the vassal associated with the contract with the given id
    pub fn get_vassal(&mut self, contract_id: &GameId) -> Shared<DerivedRef<Character>> {
        if !self.contract_transform.contains_key(contract_id) {
            let v = Shared::wrap(DerivedRef::dummy());
            self.contract_transform.insert(*contract_id, v.clone());
            v
        } else {
            self.contract_transform.get(contract_id).unwrap().clone()
        }
    }

    /// Adds a new vassal contract
    pub fn add_contract(&mut self, contract_id: &GameId, character_id: &GameId) {
        let char = self.get_character(character_id);
        if self.contract_transform.contains_key(contract_id) {
            let entry = self.contract_transform.get(contract_id).unwrap();
            entry.get_internal_mut().init(char);
        } else {
            let r = Shared::wrap(DerivedRef::from_derived(char));
            self.contract_transform.insert(*contract_id, r);
        }
    }

    /// Get a title by key
    pub fn get_title(&mut self, key: &GameId) -> Shared<Title> {
        get_or_insert_dummy(&mut self.titles, key)
    }

    /// Get a faith by key
    pub fn get_faith(&mut self, key: &GameId) -> Shared<Faith> {
        get_or_insert_dummy(&mut self.faiths, key)
    }

    /// Get a culture by key
    pub fn get_culture(&mut self, key: &GameId) -> Shared<Culture> {
        get_or_insert_dummy(&mut self.cultures, key)
    }

    /// Get a dynasty by key
    pub fn get_dynasty(&mut self, key: &GameId) -> Shared<Dynasty> {
        get_or_insert_dummy(&mut self.dynasties, key)
    }

    /// Get a house by key
    pub fn get_house(&mut self, key: &GameId) -> Shared<Dynasty> {
        get_or_insert_dummy(&mut self.houses, key)
    }

    /// Get a house by key without inserting a dummy if it is unknown
    pub fn find_house(&self, key: &GameId) -> Option<Shared<Dynasty>> {
        self.houses.get(key).cloned()
    }

    /// Get a memory by key
    pub fn get_memory(&mut self, key: &GameId) -> Shared<Memory> {
        get_or_insert_dummy(&mut self.memories, key)
    }

    /// Get a character by key without inserting a dummy if it is unknown
    pub fn find_character(&self, key: &GameId) -> Option<Shared<Character>> {
        self.characters.get(key).cloned()
    }

    /// Get an artifact by key
    pub fn get_artifact(&mut self, key: &GameId) -> Shared<Artifact> {
        get_or_insert_dummy(&mut self.artifacts, key)
    }

    pub fn add_artifact(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.artifacts, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a character to the game state    
    pub fn add_character(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.characters, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a title to the game state
    pub fn add_title(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.titles, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a faith to the game state
    pub fn add_faith(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.faiths, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a culture to the game state
    pub fn add_culture(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.cultures, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a dynasty to the game state
    pub fn add_dynasty(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.dynasties, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a house to the game state
    pub fn add_house(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.houses, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Add a coat of arms (as its JSON document) to the game state
    pub fn add_coat_of_arms(&mut self, id: GameId, coa: Value) {
        self.coats_of_arms.insert(id, coa);
    }

    /// Add a memory to the game state
    pub fn add_memory(&mut self, value: &GameObjectMap) {
        get_or_insert_dummy_from_value(&mut self.memories, value)
            .get_internal_mut()
            .init(value, self);
    }

    /// Creates a hashmap death year->number of deaths
    pub fn get_total_yearly_deaths(&self) -> HashMap<u32, u32> {
        let mut result = HashMap::default();
        for (_, character) in &self.characters {
            let char = character.get_internal();
            let death_date = char.get_death_date();
            if death_date.is_none() {
                continue;
            }
            let death_date = death_date.unwrap();
            let death_year: u32 = death_date.split_once('.').unwrap().0.parse().unwrap();
            if let Some(offset) = self.offset_date {
                if death_year < self.current_year.unwrap() - offset {
                    continue;
                }
            }
            let count = result.entry(death_year).or_insert(0);
            *count += 1;
        }
        return result;
    }

    /// Returns a hashmap of classes of characters and their associated yearly death graphs
    /// So for example if you provide a function that returns the dynasty of a character
    /// you will get a hashmap of dynasties and their yearly death counts
    pub fn get_yearly_deaths<F>(
        &self,
        associate: F,
        total: &HashMap<u32, u32>,
    ) -> HashMap<GameId, Vec<(u32, f64)>>
    where
        F: Fn(RefOrRaw<Character>) -> Option<GameId>,
    {
        let mut result = HashMap::default();
        for (_, character) in &self.characters {
            let char = character.get_internal();
            let death_date = char.get_death_date();
            if death_date.is_none() {
                continue;
            }
            let key = associate(char);
            if key.is_none() {
                continue;
            }
            let death_date = death_date.unwrap();
            let death_year: u32 = death_date.split_once('.').unwrap().0.parse().unwrap();
            if let Some(offset) = self.offset_date {
                if death_year < self.current_year.unwrap() - offset {
                    continue;
                }
            }
            let entry = result.entry(key.unwrap()).or_insert(HashMap::default());
            let count = entry.entry(death_year).or_insert(0);
            *count += 1;
        }
        // convert the internal hashmaps to vectors
        let mut res = HashMap::default();
        for (id, data) in result {
            let mut v = Vec::new();
            for (year, count) in &data {
                v.push((*year, *count as f64 / *total.get(year).unwrap() as f64));
            }
            let max_yr = data.keys().max().unwrap();
            for yr in 0..=*max_yr {
                if !data.contains_key(&yr)
                    && ((yr != 0 && data.contains_key(&(yr - 1))) || data.contains_key(&(yr + 1)))
                {
                    v.push((yr, 0.0));
                }
            }
            v.sort_by(|a, b| a.0.cmp(&b.0));
            res.insert(id, v);
        }
        return res;
    }

    /// Returns a iterator over the titles
    pub fn get_title_iter(&self) -> HashMapIter<GameId, Shared<Title>> {
        self.titles.iter()
    }

    /// Replaces the default title names from the save with the names in the extraction language.
    /// Meant to run after [Localizable::localize], which does not touch names that are not keys.
    pub fn retranslate_titles(&mut self, names: &TitleNames) {
        for (_, title) in &mut self.titles {
            title.get_internal_mut().retranslate_name(names);
        }
    }

    /// Writes every entity table of the game state as a Parquet file into `dir`.
    pub fn write_parquet(&self, dir: &Path) -> Result<(), Box<dyn Error>> {
        fs::create_dir_all(dir)?;
        write_table(
            &dir.join("characters.parquet"),
            rows_from_map(self.characters.iter()),
        )?;
        write_table(&dir.join("titles.parquet"), rows_from_map(self.titles.iter()))?;
        write_table(&dir.join("faiths.parquet"), rows_from_map(self.faiths.iter()))?;
        write_table(
            &dir.join("cultures.parquet"),
            rows_from_map(self.cultures.iter()),
        )?;
        write_table(
            &dir.join("dynasties.parquet"),
            rows_from_map(self.dynasties.iter()),
        )?;
        write_table(
            &dir.join("houses.parquet"),
            rows_from_map(self.houses.iter()),
        )?;
        write_table(
            &dir.join("memories.parquet"),
            rows_from_map(self.memories.iter()),
        )?;
        write_table(
            &dir.join("artifacts.parquet"),
            rows_from_map(self.artifacts.iter()),
        )?;
        let active_wars = self
            .active_wars
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("active_wars.parquet"), active_wars)?;
        let active_war_participants = self
            .active_war_participants
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(
            &dir.join("active_war_participants.parquet"),
            active_war_participants,
        )?;
        let active_war_battles = self
            .active_war_battles
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("active_war_battles.parquet"), active_war_battles)?;
        let accolade_rows = self
            .accolades
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("accolades.parquet"), accolade_rows)?;
        let accolade_holder_rows = self
            .accolade_holders
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("accolade_holders.parquet"), accolade_holder_rows)?;
        let epidemic_rows = self
            .epidemics
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("epidemics.parquet"), epidemic_rows)?;
        let epidemic_province_rows = self
            .epidemic_provinces
            .iter()
            .map(serde_json::to_value)
            .collect::<Result<Vec<Value>, _>>()?;
        write_table(&dir.join("epidemic_provinces.parquet"), epidemic_province_rows)?;
        // one row per province known from the save or from the game files, barony_id is the title whose key is the barony key
        let title_ids: HashMap<String, GameId> = self
            .titles
            .iter()
            .filter_map(|(id, title)| {
                title
                    .get_internal()
                    .get_key()
                    .map(|key| (key.as_str().to_owned(), *id))
            })
            .collect();
        let mut barony_of: HashMap<GameId, GameId> = HashMap::default();
        for (barony_key, province) in self.barony_provinces.iter() {
            if let Some(id) = title_ids.get(barony_key) {
                barony_of.insert(*province, *id);
            }
        }
        let mut province_ids: Vec<GameId> = self
            .province_holdings
            .keys()
            .copied()
            .chain(self.barony_provinces.values().copied())
            .collect();
        province_ids.sort_unstable();
        province_ids.dedup();
        let provinces: Vec<Value> = province_ids
            .iter()
            .map(|id| {
                json!({
                    "id": id,
                    "barony_id": barony_of.get(id),
                    "holding": self.province_holdings.get(id).map(|h| h.as_str()),
                })
            })
            .collect();
        write_table(&dir.join("provinces.parquet"), provinces)?;
        let coats_of_arms: Vec<Value> = self
            .coats_of_arms
            .iter()
            .map(|(id, coa)| json!({"id": id, "coa": coa.to_string()}))
            .collect();
        write_table(&dir.join("coats_of_arms.parquet"), coats_of_arms)?;
        let traits: Vec<Value> = self
            .traits_lookup
            .iter()
            .enumerate()
            .map(|(index, name)| json!({"id": index, "name": name.as_str()}))
            .collect();
        write_table(&dir.join("traits.parquet"), traits)?;
        let meta = vec![json!({
            "current_date": self.get_current_date(),
            "current_year": self.current_year,
            "offset_date": self.offset_date,
            "start_year": self.start_year,
        })];
        write_table(&dir.join("meta.parquet"), meta)?;
        Ok(())
    }
}

impl Localizable for GameState {
    fn localize(&mut self, localization: &mut Localizer) {
        accolades::localize_accolades(&mut self.accolades, localization);
        epidemics::localize_epidemics(&mut self.epidemics, localization);
        for (_, character) in &mut self.characters {
            character.get_internal_mut().localize(localization);
        }
        for (_, title) in &mut self.titles {
            title.get_internal_mut().localize(localization);
        }
        for (_, faith) in &mut self.faiths {
            faith.get_internal_mut().localize(localization);
        }
        for (_, culture) in &mut self.cultures {
            culture.get_internal_mut().localize(localization);
        }
        for (_, dynasty) in &mut self.dynasties {
            dynasty.get_internal_mut().localize(localization);
        }
        for (_, house) in &mut self.houses {
            house.get_internal_mut().localize(localization);
        }
        for (_, memory) in &mut self.memories {
            memory.get_internal_mut().localize(localization);
        }
        for (_, artifact) in &mut self.artifacts {
            artifact.get_internal_mut().localize(localization);
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::structures::GameObjectDerived;

    use super::*;

    #[test]
    fn test_get_or_insert_dummy() {
        let mut map = HashMap::default();
        let key = 1;
        let val = get_or_insert_dummy::<Artifact>(&mut map, &key);
        assert_eq!(val.get_internal().get_id(), key);
        let val2 = get_or_insert_dummy(&mut map, &key);
        assert_eq!(val.get_internal().get_id(), val2.get_internal().get_id());
    }

    #[test]
    fn test_get_or_insert_dummy_from_value() {
        let mut map = HashMap::default();
        let key = 1;
        let mut value = GameObjectMap::new();
        value.rename("1".to_owned());
        let val = get_or_insert_dummy_from_value::<Artifact>(&mut map, &value);
        assert_eq!(val.get_internal().get_id(), key);
        let val2 = get_or_insert_dummy(&mut map, &key);
        assert_eq!(val.get_internal().get_id(), val2.get_internal().get_id());
    }
}
