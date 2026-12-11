use std::path::PathBuf;

use clap_derive::Parser;

/// Command line arguments of the EU4 history extractor.
#[derive(Parser)]
pub struct Args {
    /// The save file to read (.eu4).
    pub filename: String,
    /// The directory the Parquet tables are written to.
    #[arg(long)]
    pub parquet: PathBuf,
    /// The Europa Universalis IV install directory, used to load the localisation files.
    #[arg(long)]
    pub game_path: Option<String>,
    /// The language of the localisation files.
    #[arg(long, default_value = "french")]
    pub language: String,
}
