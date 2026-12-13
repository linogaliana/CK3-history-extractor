use clap::Parser;
use human_panic::setup_panic;
use indicatif::{MultiProgress, ProgressBar, ProgressStyle};
use serde::Serialize;
use serde_json::{self, Value};
use std::{
    env, fs,
    io::{stdin, stdout, IsTerminal},
    path::Path,
    time::Duration,
};

// A submodule that provides opaque types commonly used in the project (now in paradox_core)
use paradox_core::types;

/// A submodule that handles save file parsing
mod parser;

/// A submodule that catches parsing panics on unknown save formats and reports them
mod tolerance;
use parser::{process_section, GameState, SaveFile, SaveFileError};

/// A submodule that provides [GameObjectDerived](crate::structures::GameObjectDerived) objects which are serialized and rendered into HTML.
/// You can think of them like frontend DB view objects into parsed save files.
mod structures;
use structures::{GameObjectDerived, Player};

/// The submodule responsible for creating the [minijinja::Environment] and loading of templates.
mod jinja_env;
use jinja_env::create_env;

/// A module for handling the display of the parsed data.
mod display;
use display::{Cullable, GameMap, Grapher, Localizable, Localizer, Renderable, Renderer, Timeline};

/// A submodule for handling the arguments passed to the program
mod args;
use args::Args;

/// A submodule for handling Steam integration
mod steam;

// A submodule that writes the extracted entities as Parquet files for DuckDB frontends (now in paradox_core)
use paradox_core::parquet_export;
use parquet_export::write_table;

/// A submodule that reads the house definitions (names and prefixes) from the game files.
mod game_files;

/// A submodule that maps the default title names of the save to the names in the extraction language.
mod title_names;
use title_names::TitleNames;

/// The name of the file to dump the game state to.
const DUMP_FILE: &str = "game_state.json";

/// The name of the file written in json-only mode.
const JSON_EXTRACT_FILE: &str = "ck3_extract.json";

/// The top-level structure written in json-only mode, meant for external frontends.
#[derive(Serialize)]
struct JsonExtract<'a> {
    players: &'a Vec<Player>,
    game_state: &'a GameState,
}

/// The interval at which the progress bars should update.
const INTERVAL: Duration = Duration::from_secs(1);

/// Main function. This is the entry point of the program.
///
/// # Process
///
/// 1. Reads the save file name from user
/// 2. Parses the save file.
///     1. Initializes a [SaveFile] object using the provided file name
///     2. Iterates over the Section objects in the save file
///         If the section is of interest to us (e.g. `living`, `dead_unprunable`, etc.):
///         1. We parse the section into [SaveFileObject](crate::parser::SaveFileObject) objects
///         2. We parse the objects into [Derived](structures::GameObjectDerived) objects
///         3. We store the objects in the [GameState] object
/// 3. Initializes a [minijinja::Environment] and loads the templates from the `templates` folder
/// 4. Foreach encountered [structures::Player] in game:
///     1. Creates a folder with the player's name
///     2. Renders the objects into HTML using the templates and writes them to the folder
/// 5. Prints the time taken to parse the save file
///
fn main() {
    if cfg!(debug_assertions) {
        env::set_var("RUST_BACKTRACE", "1");
    }
    setup_panic!();
    //User IO
    let args = if env::args().len() < 2 {
        Args::get_from_user()
    } else {
        Args::parse()
    };
    // arguments passed
    let p = Path::new(&args.filename);
    if !p.exists() || !p.is_file() {
        panic!("File does not exist");
    }
    let bar_style = ProgressStyle::default_bar()
        .template("[{elapsed_precise}] [{bar:40.cyan/blue}] {pos}/{len} {msg}")
        .unwrap()
        .progress_chars("#>-");
    let mut include_paths = args.include;
    //even though we don't need these for parsing, we load them here to error out early
    if args.game_path.is_some() {
        include_paths.insert(0, args.game_path.unwrap());
    }
    let mut localizer = Localizer::new();
    let mut map = None;
    if !include_paths.is_empty() {
        println!("Using game files from: {:?}", include_paths);
        let progress_bar = ProgressBar::new(include_paths.len() as u64);
        progress_bar.set_style(bar_style.clone());
        // "items" in this case are huge, 8s on my ssd, so we enable the steady tick
        progress_bar.enable_steady_tick(INTERVAL);
        progress_bar.set_message(include_paths.last().unwrap().to_owned());
        for path in progress_bar.wrap_iter(include_paths.iter().rev()) {
            let loc_path = path.clone() + "/localization/" + args.language;
            localizer.add_from_path(loc_path);
            if !args.no_vis && !args.json_only && args.parquet.is_none() && map.is_none() {
                let map_data = path.clone() + "/map_data";
                let p = Path::new(&map_data);
                if p.exists() && p.is_dir() {
                    map = Some(GameMap::new(path));
                }
            }
        }
        progress_bar.finish_with_message("Game files loaded");
    }
    localizer.resolve();
    //initialize the save file
    let save = match SaveFile::open(args.filename.as_str()) {
        Ok(save) => save,
        Err(SaveFileError::BinaryFormat) => {
            eprintln!("{}", SaveFileError::BinaryFormat);
            std::process::exit(1);
        }
        Err(e) => {
            eprintln!("cannot open {}: {:?}", args.filename, e);
            std::process::exit(1);
        }
    };
    // the bookmark date is the game's start date, a top level scalar that the section iterator skips
    let bookmark_date = save
        .top_level_scalars()
        .into_iter()
        .find(|(key, _)| key == "bookmark_date")
        .map(|(_, value)| value);
    // this is sort of like the first round of filtering where we store the objects we care about
    let mut game_state: GameState = GameState::new();
    if let Some(date) = bookmark_date {
        game_state.set_start_date(&date);
    }
    // houses have no name in the save, so their definitions come from the game files
    // iterated in the same order as the localization, so higher priority paths override
    for path in include_paths.iter().rev() {
        game_state.add_house_definitions(game_files::read_house_definitions(path));
    }
    // the landed titles give barony -> province and default title colours, same override order
    let mut barony_provinces: types::HashMap<String, parser::GameId> = types::HashMap::default();
    let mut title_colors: types::HashMap<String, String> = types::HashMap::default();
    for path in include_paths.iter().rev() {
        let (provinces, colors) = game_files::read_landed_titles(path);
        barony_provinces.extend(provinces);
        title_colors.extend(colors);
    }
    // the council position of each council task, same override order
    let mut council_positions: types::HashMap<String, String> = types::HashMap::default();
    for path in include_paths.iter().rev() {
        council_positions.extend(game_files::read_council_task_positions(path));
    }
    game_state.add_council_task_positions(council_positions);
    let mut players: Vec<Player> = Vec::new();
    let progress_bar = ProgressBar::new(save.len() as u64);
    progress_bar.set_style(bar_style.clone());
    tolerance::with_quiet_hook(|| {
        for mut i in progress_bar.wrap_iter(save.into_iter()) {
            progress_bar.set_message(i.get_name().to_owned());
            let context = format!("section {}", i.get_name());
            tolerance::guard(&context, || {
                process_section(&mut i, &mut game_state, &mut players);
            });
        }
    });
    progress_bar.finish_with_message("Save parsing complete");
    tolerance::print_report();
    // needs the titles of the save, so it runs after the save sections are processed
    game_state.add_landed_title_data(barony_provinces, title_colors);
    // living characters only know their liege from the liege side of the vassal contracts, which are resolved by now
    game_state.link_vassals_to_lieges();
    // council tasks are resolved to their position and councillor, once every character is known
    game_state.link_council_tasks();
    //prepare things for rendering
    game_state.localize(&mut localizer);
    // default title names of the save are stored in the language the player used, so they are translated again
    if !include_paths.is_empty() {
        let title_names = TitleNames::load(&include_paths, args.language);
        game_state.retranslate_titles(&title_names);
    }
    if args.json_only || args.parquet.is_some() {
        for player in players.iter_mut() {
            player.localize(&mut localizer);
        }
        if args.json_only {
            let out_dir = args.output.clone().unwrap_or_else(|| ".".to_string());
            let out_path = Path::new(&out_dir).join(JSON_EXTRACT_FILE);
            let extract = JsonExtract {
                players: &players,
                game_state: &game_state,
            };
            let json = serde_json::to_string(&extract).unwrap();
            fs::write(&out_path, json).unwrap();
            println!("Extracted data written to {}", out_path.display());
        }
        if let Some(dir) = &args.parquet {
            let dir = Path::new(dir);
            game_state.write_parquet(dir).unwrap();
            let mut player_rows: Vec<Value> = Vec::new();
            let mut lineage_rows: Vec<Value> = Vec::new();
            for player in players.iter() {
                // nested characters are replaced by their id, so the frontend can join on characters.parquet
                let mut value = serde_json::to_value(player).unwrap();
                if let Value::Object(fields) = &mut value {
                    fields.remove("character");
                    fields.remove("lineage");
                    let character_id = player.character.as_ref().map(|c| c.borrow().get_id());
                    fields.insert("character_id".to_string(), Value::from(character_id));
                }
                for (position, node) in player.lineage.iter().enumerate() {
                    let mut row = serde_json::to_value(node).unwrap();
                    if let Value::Object(fields) = &mut row {
                        fields.remove("character");
                        let character_id = node.get_character().borrow().get_id();
                        fields.insert("character_id".to_string(), Value::from(character_id));
                        fields.insert("player_id".to_string(), Value::from(player.id));
                        fields.insert("position".to_string(), Value::from(position));
                    }
                    lineage_rows.push(row);
                }
                player_rows.push(value);
            }
            write_table(&dir.join("players.parquet"), player_rows).unwrap();
            write_table(&dir.join("lineage.parquet"), lineage_rows).unwrap();
            // the named colors of the game files, later include paths override earlier ones
            let mut named_colors: types::HashMap<String, String> = types::HashMap::default();
            for path in include_paths.iter().rev() {
                named_colors.extend(game_files::read_named_colors(path));
            }
            let color_rows: Vec<Value> = named_colors
                .iter()
                .map(|(name, hex)| serde_json::json!({"name": name, "hex": hex}))
                .collect();
            // an empty table writes no file, so nothing is written when no game path is known
            write_table(&dir.join("colors.parquet"), color_rows).unwrap();
            // Tells the front-end which game the tables belong to.
            fs::write(dir.join("game.json"), serde_json::json!({"game": "ck3"}).to_string()).unwrap();
        }
        return;
    }
    let grapher;
    if !args.no_vis {
        grapher = Some(Grapher::new(&game_state));
    } else {
        grapher = None;
    }
    let env = create_env(args.use_internal, map.is_some(), args.no_vis);
    let timeline;
    if !args.no_vis {
        let mut tm = Timeline::new(&game_state);
        tm.set_depth(args.depth);
        timeline = Some(tm);
    } else {
        timeline = None;
    }
    // a big progress bar to show the progress of rendering that contains multiple progress bars
    let rendering_progress_bar = MultiProgress::new();
    let player_progress = rendering_progress_bar.add(ProgressBar::new(players.len() as u64));
    player_progress.set_style(bar_style);
    player_progress.enable_steady_tick(INTERVAL);
    let spinner_style = ProgressStyle::default_spinner()
        .template("[{elapsed_precise}] {spinner} {msg}")
        .unwrap();
    for player in player_progress.wrap_iter(players.iter_mut()) {
        player.localize(&mut localizer);
        //render each player
        let mut folder_name = player.name.to_string() + "'s history";
        player_progress.set_message(format!("Rendering {}", folder_name));
        if let Some(output_path) = &args.output {
            folder_name = output_path.clone() + "/" + folder_name.as_str();
        }
        let cull_spinner = rendering_progress_bar.add(ProgressBar::new_spinner());
        cull_spinner.set_style(spinner_style.clone());
        cull_spinner.enable_steady_tick(INTERVAL);
        player.set_depth(args.depth);
        cull_spinner.finish_with_message("Tree traversed");
        let mut renderer = Renderer::new(
            &env,
            folder_name.clone(),
            &game_state,
            map.as_ref(),
            grapher.as_ref(),
        );
        let render_spinner = rendering_progress_bar.add(ProgressBar::new_spinner());
        render_spinner.set_style(spinner_style.clone());
        render_spinner.enable_steady_tick(INTERVAL);
        if !args.no_vis {
            render_spinner.inc(renderer.render_all(timeline.as_ref().unwrap()));
        }
        render_spinner.inc(renderer.render_all(player));
        render_spinner.finish_with_message("Rendering complete");
        if stdin().is_terminal() && stdout().is_terminal() && !args.no_interaction {
            open::that(player.get_path(&folder_name)).unwrap();
        }
        rendering_progress_bar.remove(&cull_spinner);
        rendering_progress_bar.remove(&render_spinner);
    }
    player_progress.finish_with_message("Players rendered");
    if args.dump {
        let json = serde_json::to_string_pretty(&game_state).unwrap();
        fs::write(DUMP_FILE, json).unwrap();
    }
}
