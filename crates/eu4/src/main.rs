//! Extracts the history of a Europa Universalis IV save file into Parquet tables for a DuckDB
//! front-end. Only the sections the tables need are parsed, every other section is skipped.

use std::{error::Error, fs};

use clap::Parser;
use paradox_core::{
    localizer::Localizer,
    parquet_export::write_table,
    parser::{SaveFile, SaveFileError, SaveFileObject},
};
use serde_json::json;

/// Command line arguments.
mod args;
use args::Args;

/// The countries and rulers tables.
mod country;

/// The country_economy table.
mod economy;

/// The diplomacy, rival and country_relations tables.
mod diplomacy;

/// The hre, hre_emperors and great_powers tables.
mod empire;

/// The ledger table.
mod ledger;

/// The meta table.
mod meta;

/// The war_peace_terms table, reconstructed from the traces the peaces leave.
mod peace;

/// The provinces, province_owners, province_history and advisors tables.
mod province;

/// The wars, war_participants and battles tables.
mod war;

/// Helpers for reading the parsed save file objects.
mod util;
use util::to_rows;

/// The top-level sections the tables are built from.
const WANTED_SECTIONS: [&str; 12] = [
    "players_countries",
    "countries",
    "provinces",
    "active_war",
    "previous_war",
    "diplomacy",
    "empire",
    "great_powers",
    "income_statistics",
    "nation_size_statistics",
    "score_statistics",
    "inflation_statistics",
];

fn main() -> Result<(), Box<dyn Error>> {
    let args = Args::parse();

    let mut localizer = Localizer::new();
    if let Some(game_path) = &args.game_path {
        let dir = format!("{}/localisation", game_path);
        println!("Loading localisation from {}", dir);
        localizer.add_from_path_with_suffix(dir, &format!("_l_{}.yml", args.language));
    }
    localizer.resolve();

    println!("Reading {}", args.filename);
    let save = SaveFile::open(&args.filename).map_err(|e| match e {
        SaveFileError::BinaryFormat => e.to_string(),
        _ => format!("cannot open {}: {:?}", args.filename, e),
    })?;
    // The start date is a top-level scalar of the gamestate, read before the sections are consumed.
    let start_date = save
        .top_level_scalars()
        .into_iter()
        .find(|(key, _)| key == "start_date")
        .map(|(_, value)| value);
    // The date and the displayed name are in the meta entry of a zip save. A plain-text save has
    // the same lines at the top of the file itself.
    let meta_scalars = match SaveFile::open_entry(&args.filename, "meta") {
        Ok(meta_file) => meta_file.top_level_scalars(),
        Err(_) => SaveFile::open(&args.filename)
            .map(|file| file.top_level_scalars())
            .unwrap_or_default(),
    };

    // Sections repeat (every war is its own section), so the wanted ones are collected in order.
    let mut players = None;
    let mut countries = None;
    let mut provinces = None;
    let mut diplomacy_section = None;
    let mut empire_section = None;
    let mut great_powers_section = None;
    // The statistics sections, each with the name its ledger rows get.
    let mut ledgers: Vec<(&'static str, SaveFileObject)> = Vec::new();
    let mut wars: Vec<(bool, SaveFileObject)> = Vec::new();
    for mut section in save {
        let name = section.get_name().to_string();
        if !WANTED_SECTIONS.contains(&name.as_str()) {
            section.skip();
            continue;
        }
        let body = match section.parse() {
            Ok(body) => body,
            Err(e) => {
                eprintln!("Skipping unreadable section {}: {:?}", name, e);
                continue;
            }
        };
        match name.as_str() {
            "players_countries" => players = Some(body),
            "countries" => countries = Some(body),
            "provinces" => provinces = Some(body),
            "diplomacy" => diplomacy_section = Some(body),
            "empire" => empire_section = Some(body),
            "great_powers" => great_powers_section = Some(body),
            "income_statistics" => ledgers.push(("income", body)),
            "nation_size_statistics" => ledgers.push(("nation_size", body)),
            "score_statistics" => ledgers.push(("score", body)),
            "inflation_statistics" => ledgers.push(("inflation", body)),
            "active_war" => wars.push((true, body)),
            _ => wars.push((false, body)),
        }
    }

    let out = &args.parquet;
    fs::create_dir_all(out)?;

    let meta = meta::meta_row(players.as_ref(), &meta_scalars, start_date);
    write_table(&out.join("meta.parquet"), to_rows(std::slice::from_ref(&meta)))?;

    if let Some(SaveFileObject::Map(map)) = &countries {
        println!("Extracting countries and rulers");
        let (country_rows, ruler_rows) =
            country::extract(map, meta.player_tag.as_deref(), &mut localizer);
        write_table(&out.join("countries.parquet"), to_rows(&country_rows))?;
        write_table(&out.join("rulers.parquet"), to_rows(&ruler_rows))?;
    }

    // Kept after the block: the peace terms are built from the owner history.
    let mut owner_rows = Vec::new();
    if let Some(SaveFileObject::Map(map)) = &provinces {
        println!("Extracting provinces");
        let tables = province::extract(map, &mut localizer);
        write_table(&out.join("provinces.parquet"), to_rows(&tables.provinces))?;
        write_table(&out.join("province_owners.parquet"), to_rows(&tables.owners))?;
        write_table(&out.join("province_history.parquet"), to_rows(&tables.history))?;
        write_table(&out.join("advisors.parquet"), to_rows(&tables.advisors))?;
        owner_rows = tables.owners;
    }

    // The HRE and the great powers are small top-level sections of their own.
    println!("Extracting HRE and great powers");
    let (hre_table, hre_emperor_table) = match &empire_section {
        Some(SaveFileObject::Map(map)) => empire::hre_rows(map),
        _ => (Vec::new(), Vec::new()),
    };
    write_table(&out.join("hre.parquet"), to_rows(&hre_table))?;
    write_table(&out.join("hre_emperors.parquet"), to_rows(&hre_emperor_table))?;
    let great_power_table = match &great_powers_section {
        Some(SaveFileObject::Map(map)) => empire::great_power_rows(map),
        _ => Vec::new(),
    };
    write_table(&out.join("great_powers.parquet"), to_rows(&great_power_table))?;

    // Tells the front-end which game the tables belong to.
    fs::write(out.join("game.json"), json!({ "game": "eu4" }).to_string())?;

    println!("Extracting {} war sections", wars.len());
    let tables = war::extract_wars(&wars, &mut localizer);
    write_table(&out.join("wars.parquet"), to_rows(&tables.wars))?;
    write_table(&out.join("war_participants.parquet"), to_rows(&tables.participants))?;
    write_table(&out.join("battles.parquet"), to_rows(&tables.battles))?;

    if let Some(SaveFileObject::Map(map)) = &countries {
        println!("Extracting country relations and economy");
        let relations = diplomacy::relation_rows(map);
        write_table(&out.join("country_relations.parquet"), to_rows(&relations))?;
        let economy_table = economy::economy_rows(map);
        write_table(&out.join("country_economy.parquet"), to_rows(&economy_table))?;
    }

    // The diplomacy section holds the treaties; the rivals come from the countries.
    println!("Extracting diplomacy");
    let mut diplomacy_table = match &diplomacy_section {
        Some(SaveFileObject::Map(map)) => diplomacy::diplomacy_rows(map, &mut localizer),
        _ => Vec::new(),
    };
    if let Some(SaveFileObject::Map(map)) = &countries {
        diplomacy_table.extend(diplomacy::rival_rows(map));
    }
    write_table(&out.join("diplomacy.parquet"), to_rows(&diplomacy_table))?;

    println!("Extracting peace terms");
    let peace_table = peace::peace_terms(&tables.participants, &owner_rows, &diplomacy_table);
    write_table(&out.join("war_peace_terms.parquet"), to_rows(&peace_table))?;

    println!("Extracting ledger from {} statistics sections", ledgers.len());
    let mut ledger_table = Vec::new();
    for (statistic, body) in ledgers {
        if let SaveFileObject::Map(map) = &body {
            ledger_table.extend(ledger::ledger_rows(statistic, map));
        }
    }
    write_table(&out.join("ledger.parquet"), to_rows(&ledger_table))?;

    println!("Done");
    Ok(())
}
