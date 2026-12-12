//! Chronique : application locale qui sert le front web, extrait les sauvegardes
//! des jeux Paradox et expose une petite API JSON au navigateur.

mod assets;
mod discovery;
mod folder_picker;
mod game;
mod jobs;
mod server;
mod state;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;

use clap::Parser;

use crate::game::Game;
use crate::state::AppState;

/// Port préféré du serveur local (les suivants sont essayés si celui-ci est occupé).
const DEFAULT_PORT: u16 = 8642;

/// Arguments de la ligne de commande.
#[derive(clap_derive::Parser)]
#[command(name = "chronique", version, about = "Chronique : encyclopédie locale des parties CK3 et EU4")]
struct Cli {
    /// Port préféré du serveur local.
    #[arg(long)]
    port: Option<u16>,
    /// Dossier de données de Chronique (par défaut Documents\Chronique).
    #[arg(long)]
    home: Option<PathBuf>,
    /// Dossier du site web à servir (par défaut détecté automatiquement).
    #[arg(long)]
    site: Option<PathBuf>,
    /// Ne pas ouvrir le navigateur au démarrage.
    #[arg(long)]
    no_open: bool,
    /// Exporte le site statique et la campagne active dans ce dossier, puis quitte.
    #[arg(long, value_name = "DIR")]
    export_site: Option<PathBuf>,
}

fn main() {
    let cli = Cli::parse();
    if let Err(message) = run(cli) {
        eprintln!("Erreur : {message}");
        std::process::exit(1);
    }
}

/// Exécute la commande demandée (serveur ou export).
fn run(cli: Cli) -> Result<(), String> {
    let site = resolve_site(cli.site.as_deref())?;
    let root = cli.home.unwrap_or_else(default_home);
    let state = Arc::new(AppState::open(root)?);

    if let Some(dir) = cli.export_site {
        return export_site(&state, &site, &dir);
    }

    let port = server::start(state.clone(), site, cli.port.unwrap_or(DEFAULT_PORT))?;
    let url = format!("http://127.0.0.1:{port}/");
    println!("Chronique est disponible sur {url} — fermez cette fenêtre pour arrêter.");
    if !cli.no_open {
        // L'ouverture du navigateur est facultative : on ignore les erreurs.
        let _ = open::that(&url);
    }
    // Le serveur tourne dans ses propres threads ; on bloque jusqu'à fermeture.
    loop {
        thread::park();
    }
}

/// Dossier de données par défaut : `Documents\Chronique`, sinon `./Chronique`.
fn default_home() -> PathBuf {
    discovery::documents_dir()
        .map(|docs| docs.join("Chronique"))
        .unwrap_or_else(|| PathBuf::from("Chronique"))
}

/// Trouve le dossier du site web : option explicite, `<exe>/site`, ou `front/dist`
/// dans les dossiers parents (disposition de développement).
fn resolve_site(explicit: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(dir) = explicit {
        return if dir.join("index.html").is_file() {
            Ok(dir.to_path_buf())
        } else {
            Err(format!("Site introuvable (index.html absent) : {}", dir.display()))
        };
    }
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
        .ok_or("dossier de l'exécutable introuvable")?;
    let bundled = exe_dir.join("site");
    if bundled.join("index.html").is_file() {
        return Ok(bundled);
    }
    // Dossier de développement : target/release -> ... -> racine du dépôt.
    for ancestor in exe_dir.ancestors().take(5) {
        let dist = ancestor.join("front").join("dist");
        if dist.join("index.html").is_file() {
            return Ok(dist);
        }
    }
    Err("site web introuvable : aucun dossier « site » à côté de l'exécutable ni front/dist".into())
}

/// Copie le site, la campagne active et les images générées dans `dir`
/// (version publiable, sans serveur).
fn export_site(state: &AppState, site: &Path, dir: &Path) -> Result<(), String> {
    let campaign = state
        .active_campaign()
        .ok_or("aucune campagne active : extrayez d'abord une sauvegarde")?;

    copy_dir(site, dir, &|_: &str| false)?;

    let data_src = state.campaign_data_dir(&campaign);
    if data_src.is_dir() {
        copy_dir(&data_src, &dir.join("data"), &|name: &str| name.starts_with(".tmp-"))?;
    }
    for game in Game::ALL {
        let assets = state.assets_root(game);
        let folders: &[&str] = match game {
            Game::Ck3 => &["coa", "map"],
            Game::Eu4 => &["eu4map", "eu4flags"],
        };
        for folder in folders {
            let src = assets.join(folder);
            if src.is_dir() {
                copy_dir(&src, &dir.join(folder), &|_: &str| false)?;
            }
        }
    }

    println!("Site exporté dans {}", dir.display());
    println!(
        "Attention : publier ces fichiers rend publiques les données de la sauvegarde de la campagne « {campaign} »."
    );
    Ok(())
}

/// Copie récursive de `src` vers `dst`, en ignorant les entrées dont le nom
/// satisfait `skip`.
fn copy_dir(src: &Path, dst: &Path, skip: &dyn Fn(&str) -> bool) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("création de {} impossible : {e}", dst.display()))?;
    let entries = fs::read_dir(src).map_err(|e| format!("lecture de {} impossible : {e}", src.display()))?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if skip(&name_str) {
            continue;
        }
        let target = dst.join(&name);
        let file_type = entry.file_type().map_err(|e| e.to_string())?;
        if file_type.is_dir() {
            copy_dir(&entry.path(), &target, skip)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target)
                .map_err(|e| format!("copie de {} impossible : {e}", target.display()))?;
        }
    }
    Ok(())
}
