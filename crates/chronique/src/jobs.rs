//! Travaux de fond : extraction d'une sauvegarde et génération des images.
//!
//! Un seul travail tourne à la fois. Le dernier travail (terminé ou non) reste
//! visible via [`Jobs::snapshot`] jusqu'au lancement d'un nouveau travail.

use std::collections::VecDeque;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde_json::{json, Value};

use crate::assets;
use crate::discovery::{self, SaveFormat};
use crate::game::Game;
use crate::state::{self, lock, now_secs, ApiError, AppState, CampaignGame, SITE_LANGUAGES};

/// Nombre maximal de lignes de journal conservées par travail.
const MAX_LOG_LINES: usize = 200;

/// Message affiché quand la sauvegarde est au format binaire.
const BINARY_SAVE_MESSAGE: &str = "Cette sauvegarde est au format binaire (ironman). Chronique ne lit que les sauvegardes en texte : voir la documentation.";

/// Première ligne de la bannière affichée par `human_panic` quand l'extracteur plante.
const PANIC_BANNER: &str = "Well, this is embarrassing";
/// Code de sortie d'un processus dont le thread principal a paniqué.
const PANIC_EXIT_CODE: i32 = 101;

/// Type de travail.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JobKind {
    /// Extraction d'une sauvegarde vers une campagne.
    Extract,
    /// Génération des images du jeu.
    Assets,
}

/// État d'avancement d'un travail.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JobState {
    /// En cours.
    Running,
    /// Terminé avec succès.
    Done,
    /// Terminé en échec.
    Failed,
}

/// Un travail et son journal.
#[derive(Clone, Debug)]
struct JobRecord {
    id: u64,
    kind: JobKind,
    game: Game,
    campaign: Option<String>,
    state: JobState,
    started_at: u64,
    finished_at: Option<u64>,
    log: VecDeque<String>,
    error: Option<String>,
}

impl JobRecord {
    /// Représentation JSON exposée par l'API.
    fn to_json(&self) -> Value {
        json!({
            "id": self.id,
            "kind": match self.kind {
                JobKind::Extract => "extract",
                JobKind::Assets => "assets",
            },
            "game": self.game.key(),
            "campaign": self.campaign,
            "state": match self.state {
                JobState::Running => "running",
                JobState::Done => "done",
                JobState::Failed => "failed",
            },
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "log": self.log.iter().collect::<Vec<_>>(),
            "error": self.error,
        })
    }
}

/// Emplacement partagé du dernier travail et compteur d'identifiants.
#[derive(Default)]
struct Slot {
    next_id: u64,
    job: Option<JobRecord>,
}

/// Gestionnaire des travaux de fond.
#[derive(Default)]
pub struct Jobs {
    slot: Arc<Mutex<Slot>>,
}

/// Poignée donnée au thread de travail pour journaliser et terminer son travail.
#[derive(Clone)]
struct JobHandle {
    slot: Arc<Mutex<Slot>>,
    id: u64,
}

impl JobHandle {
    /// Ajoute une ligne au journal (les lignes au-delà de la limite sont oubliées).
    fn log(&self, line: impl Into<String>) {
        let mut slot = lock(&self.slot);
        if let Some(job) = slot.job.as_mut().filter(|j| j.id == self.id) {
            job.log.push_back(line.into());
            while job.log.len() > MAX_LOG_LINES {
                job.log.pop_front();
            }
        }
    }

    /// Termine le travail, avec un message d'erreur en cas d'échec.
    fn finish(&self, result: Result<(), String>) {
        let mut slot = lock(&self.slot);
        if let Some(job) = slot.job.as_mut().filter(|j| j.id == self.id) {
            job.finished_at = Some(now_secs());
            match result {
                Ok(()) => job.state = JobState::Done,
                Err(message) => {
                    job.state = JobState::Failed;
                    job.error = Some(message);
                }
            }
        }
    }
}

impl Jobs {
    /// Dernier travail (en cours ou terminé), tel que renvoyé par l'API.
    pub fn snapshot(&self) -> Option<Value> {
        lock(&self.slot).job.as_ref().map(JobRecord::to_json)
    }

    /// Enregistre un nouveau travail et le lance dans un thread dédié.
    /// Renvoie une erreur 409 si un travail est déjà en cours.
    fn start(
        &self,
        kind: JobKind,
        game: Game,
        campaign: Option<String>,
        work: impl FnOnce(JobHandle) + Send + 'static,
    ) -> Result<Value, ApiError> {
        let mut slot = lock(&self.slot);
        if matches!(&slot.job, Some(job) if job.state == JobState::Running) {
            return Err(ApiError::conflict("Une autre opération est déjà en cours."));
        }
        slot.next_id += 1;
        let id = slot.next_id;
        let record = JobRecord {
            id,
            kind,
            game,
            campaign,
            state: JobState::Running,
            started_at: now_secs(),
            finished_at: None,
            log: VecDeque::new(),
            error: None,
        };
        let initial = record.to_json();
        slot.job = Some(record);
        drop(slot);

        let handle = JobHandle { slot: self.slot.clone(), id };
        let on_failure = handle.clone();
        let spawned = thread::Builder::new()
            .name(format!("chronique-job-{id}"))
            .spawn(move || work(handle));
        if let Err(e) = spawned {
            on_failure.finish(Err(format!("Impossible de démarrer le travail : {e}")));
            return Err(ApiError::internal("Impossible de démarrer le travail."));
        }
        Ok(initial)
    }

    /// Lance l'extraction de `save` (nom de fichier dans le dossier des sauvegardes
    /// du jeu) vers la campagne `campaign`. Les vérifications synchrones renvoient
    /// une erreur 400 avant tout lancement.
    pub fn start_extract(
        &self,
        state: &Arc<AppState>,
        game: Game,
        save: &str,
        campaign: &str,
    ) -> Result<Value, ApiError> {
        let campaign = state::validate_campaign_name(campaign).map_err(ApiError::bad_request)?;
        let save_path = resolve_save(state, game, save)?;
        let state = state.clone();
        let save_name = save.to_string();
        let campaign_name = campaign.clone();
        self.start(JobKind::Extract, game, Some(campaign), move |job| {
            let result = run_extract(&state, &job, game, &save_name, &save_path, &campaign_name);
            job.finish(result);
        })
    }

    /// Lance la génération des images du jeu. Exige un dossier d'installation connu.
    pub fn start_assets(&self, state: &Arc<AppState>, game: Game) -> Result<Value, ApiError> {
        let Some(install) = state.install_dir(game) else {
            return Err(ApiError::bad_request(
                "Dossier d'installation du jeu introuvable : indiquez-le dans les réglages.",
            ));
        };
        if !discovery::game_data_dir(game, &install).is_dir() {
            return Err(ApiError::bad_request(
                "Dossier du jeu introuvable : vérifiez le dossier d'installation dans les réglages.",
            ));
        }
        let state = state.clone();
        self.start(JobKind::Assets, game, None, move |job| {
            let result = generate_assets(&state, &job, game);
            job.finish(result);
        })
    }
}

/// Vérifie le nom de la sauvegarde et renvoie son chemin complet.
fn resolve_save(state: &AppState, game: Game, save: &str) -> Result<PathBuf, ApiError> {
    let ext = game.save_extension();
    if save.is_empty() || save.contains('/') || save.contains('\\') || save.contains("..") {
        return Err(ApiError::bad_request("Nom de sauvegarde invalide."));
    }
    if !save.to_ascii_lowercase().ends_with(&format!(".{ext}")) {
        return Err(ApiError::bad_request(format!("La sauvegarde doit être un fichier .{ext}.")));
    }
    let dir = state.save_dir(game).ok_or_else(|| {
        ApiError::bad_request("Dossier des sauvegardes introuvable : indiquez-le dans les réglages.")
    })?;
    let path = dir.join(save);
    if !path.is_file() {
        return Err(ApiError::bad_request("Sauvegarde introuvable."));
    }
    if discovery::sniff_format(game, &path) == SaveFormat::Binary {
        return Err(ApiError::bad_request(BINARY_SAVE_MESSAGE));
    }
    Ok(path)
}

/// Travail d'extraction. Si ce travail crée la campagne et que l'extraction échoue, le
/// dossier de la campagne (sans aucun jeu) est supprimé pour ne pas laisser une campagne vide.
fn run_extract(
    state: &AppState,
    job: &JobHandle,
    game: Game,
    save_name: &str,
    save_path: &Path,
    campaign: &str,
) -> Result<(), String> {
    // Vrai si le dossier de la campagne n'existait pas avant ce travail : un dossier déjà
    // présent, même sans manifeste, n'est jamais supprimé.
    let created = !state.campaign_dir(campaign).exists();
    let result = extract_into_campaign(state, job, game, save_name, save_path, campaign);
    if result.is_err() && created {
        remove_campaign_if_empty(state, job, campaign);
    }
    result
}

/// Supprime le dossier d'une campagne seulement si son manifeste ne contient aucun jeu.
/// En cas d'échec de la suppression, journalise un avertissement (l'erreur d'origine reste la seule renvoyée).
fn remove_campaign_if_empty(state: &AppState, job: &JobHandle, campaign: &str) {
    let empty = state.load_manifest(campaign).is_some_and(|m| m.games.is_empty());
    if !empty {
        return;
    }
    if let Err(message) = remove_dir_if_exists(&state.campaign_dir(campaign)) {
        job.log(format!("Avertissement : {message}"));
    }
}

/// Corps du travail d'extraction : une extraction par langue du site, bascule
/// atomique des données, manifeste, puis génération des images si nécessaire.
fn extract_into_campaign(
    state: &AppState,
    job: &JobHandle,
    game: Game,
    save_name: &str,
    save_path: &Path,
    campaign: &str,
) -> Result<(), String> {
    let exe = extractor_path(game)?;
    let install = state.install_dir(game);
    let key = game.key();

    state.ensure_campaign(campaign)?;
    let data_dir = state.campaign_data_dir(campaign);
    fs::create_dir_all(&data_dir).map_err(|e| format!("création de {} impossible : {e}", data_dir.display()))?;

    job.log(format!("Extraction de {save_name} vers la campagne « {campaign} »…"));
    // Dossier des fichiers du jeu : sans lui, les noms ne sont pas traduits.
    // L'avertissement n'est journalisé qu'une fois, pour toutes les langues.
    let game_dir = install.as_ref().map(|dir| discovery::game_data_dir(game, dir));
    let game_dir_ok = game_dir.as_ref().is_some_and(|dir| dir.is_dir());
    if let Some(dir) = game_dir.as_ref().filter(|_| !game_dir_ok) {
        job.log(format!(
            "Avertissement : dossier du jeu introuvable ({}) : extraction sans les fichiers du jeu, noms non traduits.",
            dir.display()
        ));
    }
    let extract_game_dir = game_dir.as_deref().filter(|_| game_dir_ok);

    // Une extraction par langue du site, chacune dans son dossier temporaire.
    let mut temps: Vec<PathBuf> = Vec::new();
    for (code, language) in SITE_LANGUAGES {
        let tmp = temp_extract_dir(&data_dir, key, code);
        temps.push(tmp.clone());
        let label = match code {
            "fr" => "français",
            "en" => "anglais",
            other => other,
        };
        job.log(format!("Extraction en {label}…"));
        if let Err(message) = extract_language(&exe, job, game, save_path, &tmp, language, extract_game_dir) {
            remove_temps(&temps);
            return Err(message);
        }
    }

    // Bascule atomique : les anciennes extractions ne sont remplacées qu'une fois
    // toutes les langues réussies.
    for (code, _) in SITE_LANGUAGES {
        let tmp = temp_extract_dir(&data_dir, key, code);
        let final_dir = site_language_dir(&data_dir, code, key);
        if let Err(message) = put_in_place(&tmp, &final_dir) {
            remove_temps(&temps);
            return Err(message);
        }
    }
    // Ancienne disposition (données directement dans data/<clé>) : remplacée par data/<langue>/<clé>.
    if let Err(message) = remove_dir_if_exists(&data_dir.join(key)) {
        job.log(format!("Avertissement : {message}"));
    }

    let game_version = install.as_ref().and_then(|dir| discovery::game_version(game, dir));
    let mut manifest = state.ensure_campaign(campaign)?;
    manifest.games.insert(
        key.to_string(),
        CampaignGame {
            save: save_name.to_string(),
            extracted_at: now_secs(),
            game_version: game_version.clone(),
        },
    );
    state.save_manifest(&manifest)?;
    state.update_settings(|s| s.active_campaign = Some(campaign.to_string()))?;
    job.log("Extraction terminée.");

    // Les images ne font pas échouer l'extraction : un avertissement suffit.
    let needs_assets = !state.assets_ready(game) || state.stored_asset_version(game) != game_version;
    if let (Some(dir), true) = (&game_dir, needs_assets) {
        if game_dir_ok {
            job.log("Génération des images du jeu…");
            if let Err(message) = generate_assets(state, job, game) {
                job.log(format!("Avertissement : images non générées : {message}"));
            }
        } else {
            job.log(format!(
                "Avertissement : images non générées : dossier du jeu introuvable ({}).",
                dir.display()
            ));
        }
    }
    Ok(())
}

/// Dossier temporaire d'une extraction : `data/.tmp-<clé>-<code>`. Il commence par `.tmp-`,
/// ce que l'export du site ignore.
fn temp_extract_dir(data_dir: &Path, key: &str, code: &str) -> PathBuf {
    data_dir.join(format!(".tmp-{key}-{code}"))
}

/// Dossier définitif d'un jeu dans une langue du site : `data/<code>/<clé>`.
fn site_language_dir(data_dir: &Path, code: &str, key: &str) -> PathBuf {
    data_dir.join(code).join(key)
}

/// Extrait `save_path` dans `tmp` avec la langue `language` de l'extracteur, puis écrit
/// `game.json`. En cas d'échec, renvoie le message à afficher : l'appelant supprime `tmp`.
fn extract_language(
    exe: &Path,
    job: &JobHandle,
    game: Game,
    save_path: &Path,
    tmp: &Path,
    language: &str,
    game_dir: Option<&Path>,
) -> Result<(), String> {
    remove_dir_if_exists(tmp)?;
    let mut cmd = Command::new(exe);
    cmd.arg(save_path).arg("--parquet").arg(tmp);
    if game == Game::Ck3 {
        cmd.arg("--no-interaction");
    }
    cmd.arg("--language").arg(language);
    if let Some(dir) = game_dir {
        cmd.arg("--game-path").arg(dir);
    }
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("impossible de lancer l'extracteur : {e}"))?;
    let last_stderr = Arc::new(Mutex::new(String::new()));
    let crashed = Arc::new(AtomicBool::new(false));
    let readers = [
        spawn_pump(child.stdout.take(), job.clone(), None, crashed.clone()),
        spawn_pump(child.stderr.take(), job.clone(), Some(last_stderr.clone()), crashed.clone()),
    ];
    let status = child.wait().map_err(|e| format!("attente de l'extracteur impossible : {e}"))?;
    for reader in readers.into_iter().flatten() {
        let _ = reader.join();
    }

    if !status.success() {
        // Un plantage ne doit pas afficher la dernière ligne de la bannière : on explique la cause probable.
        if crashed.load(Ordering::Relaxed) || status.code() == Some(PANIC_EXIT_CODE) {
            let version = save_game_version(save_path);
            return Err(format!(
                "L'extracteur a planté sur cette sauvegarde. Elle a peut-être été créée par une version du jeu que Chronique ne sait pas encore lire (version de la sauvegarde : {version})."
            ));
        }
        let last = lock(&last_stderr).clone();
        return Err(if last.is_empty() {
            let code = status.code().map_or_else(|| "inconnu".to_string(), |c| c.to_string());
            format!("L'extracteur a échoué (code {code}).")
        } else {
            last
        });
    }

    let game_json = tmp.join("game.json");
    if !game_json.exists() {
        let body = json!({ "game": game.key() }).to_string();
        fs::write(&game_json, body).map_err(|e| format!("écriture de game.json impossible : {e}"))?;
    }
    Ok(())
}

/// Supprime les dossiers temporaires d'extraction (ceux déjà renommés n'existent plus).
fn remove_temps(temps: &[PathBuf]) {
    for tmp in temps {
        let _ = fs::remove_dir_all(tmp);
    }
}

/// Remplace `final_dir` par `tmp` (renommage), en créant le dossier parent si besoin.
fn put_in_place(tmp: &Path, final_dir: &Path) -> Result<(), String> {
    if let Some(parent) = final_dir.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("création de {} impossible : {e}", parent.display()))?;
    }
    remove_dir_if_exists(final_dir)?;
    retry_io(|| fs::rename(tmp, final_dir)).map_err(|e| format!("mise en place des données impossible : {e}"))
}

/// Version du jeu écrite dans l'en-tête d'une sauvegarde texte (`version="1.17.1"`,
/// cherchée dans les 4 premiers Kio), ou « inconnue ».
fn save_game_version(path: &Path) -> String {
    let Ok(file) = fs::File::open(path) else {
        return "inconnue".to_string();
    };
    let mut head = Vec::new();
    if file.take(4096).read_to_end(&mut head).is_err() {
        return "inconnue".to_string();
    }
    String::from_utf8_lossy(&head)
        .lines()
        .find_map(|line| line.trim().strip_prefix("version="))
        .map(|rest| rest.trim().trim_matches('"').trim())
        .filter(|version| !version.is_empty())
        .unwrap_or("inconnue")
        .to_string()
}

/// Corps du travail de génération des images : génère dans un dossier temporaire,
/// remplace le dossier final, puis écrit la version du jeu.
fn generate_assets(state: &AppState, job: &JobHandle, game: Game) -> Result<(), String> {
    let install = state
        .install_dir(game)
        .ok_or("dossier d'installation du jeu introuvable")?;
    let data_dir = discovery::game_data_dir(game, &install);
    let base = state.assets_base();
    fs::create_dir_all(&base).map_err(|e| format!("création de {} impossible : {e}", base.display()))?;
    let tmp = base.join(format!(".tmp-{}", game.key()));
    remove_dir_if_exists(&tmp)?;

    job.log(format!("Génération des images de {}…", game.label()));
    let mut log = |line: String| job.log(line);
    if let Err(message) = assets::generate(game, &data_dir, &tmp, &mut log) {
        let _ = fs::remove_dir_all(&tmp);
        return Err(message);
    }

    let final_dir = state.assets_root(game);
    remove_dir_if_exists(&final_dir)?;
    retry_io(|| fs::rename(&tmp, &final_dir))
        .map_err(|e| format!("mise en place des images impossible : {e}"))?;
    match discovery::game_version(game, &install) {
        Some(version) => fs::write(final_dir.join("version.txt"), version)
            .map_err(|e| format!("écriture de version.txt impossible : {e}"))?,
        None => {
            let _ = fs::remove_file(final_dir.join("version.txt"));
        }
    }
    job.log("Images générées.");
    Ok(())
}

/// Chemin de l'extracteur : même dossier que l'exécutable courant.
fn extractor_path(game: Game) -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| format!("exécutable courant introuvable : {e}"))?;
    let dir = exe.parent().ok_or("dossier de l'exécutable introuvable")?;
    let path = dir.join(format!("{}{}", game.extractor_name(), std::env::consts::EXE_SUFFIX));
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!(
            "extracteur introuvable : {} (réinstallez Chronique ou placez l'extracteur à côté de chronique)",
            path.display()
        ))
    }
}

/// Nombre maximal de tentatives pour une opération sur le système de fichiers.
const RETRY_ATTEMPTS: u32 = 10;
/// Attente entre deux tentatives : antivirus ou indexeur peuvent garder un handle ouvert.
const RETRY_DELAY: Duration = Duration::from_millis(300);

/// Vrai si l'erreur est transitoire sous Windows (accès refusé, fichier verrouillé).
fn is_transient_io_error(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::PermissionDenied || matches!(err.raw_os_error(), Some(5) | Some(32))
}

/// Exécute `op` en réessayant (jusqu'à `RETRY_ATTEMPTS` fois) sur les erreurs transitoires.
fn retry_io<T>(mut op: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let mut attempt = 1;
    loop {
        match op() {
            Ok(value) => return Ok(value),
            Err(e) if attempt < RETRY_ATTEMPTS && is_transient_io_error(&e) => {
                attempt += 1;
                thread::sleep(RETRY_DELAY);
            }
            Err(e) => return Err(e),
        }
    }
}

/// Supprime un dossier s'il existe.
fn remove_dir_if_exists(path: &Path) -> Result<(), String> {
    if path.exists() {
        retry_io(|| fs::remove_dir_all(path))
            .map_err(|e| format!("suppression de {} impossible : {e}", path.display()))?;
    }
    Ok(())
}

/// Lit un flux de l'extracteur ligne par ligne (`\n` ou `\r` comme séparateurs),
/// retire les séquences ANSI et journalise chaque ligne non vide.
/// Si `last_stderr` est fourni, la dernière ligne est mémorisée pour le message d'erreur.
/// `crashed` passe à vrai dès que la bannière de plantage apparaît dans le flux.
fn spawn_pump<R: Read + Send + 'static>(
    stream: Option<R>,
    job: JobHandle,
    last_stderr: Option<Arc<Mutex<String>>>,
    crashed: Arc<AtomicBool>,
) -> Option<JoinHandle<()>> {
    let mut stream = stream?;
    Some(thread::spawn(move || {
        let mut line: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            match stream.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    for &byte in &chunk[..n] {
                        if byte == b'\n' || byte == b'\r' {
                            emit_line(&mut line, &job, last_stderr.as_ref(), &crashed);
                        } else {
                            line.push(byte);
                        }
                    }
                }
            }
        }
        emit_line(&mut line, &job, last_stderr.as_ref(), &crashed);
    }))
}

/// Vide le tampon `line` vers le journal, après nettoyage.
fn emit_line(
    line: &mut Vec<u8>,
    job: &JobHandle,
    last_stderr: Option<&Arc<Mutex<String>>>,
    crashed: &AtomicBool,
) {
    let raw = String::from_utf8_lossy(line).into_owned();
    line.clear();
    let clean = strip_ansi(&raw).trim().to_string();
    if clean.is_empty() {
        return;
    }
    if clean.contains(PANIC_BANNER) {
        crashed.store(true, Ordering::Relaxed);
    }
    if let Some(last) = last_stderr {
        *lock(last) = clean.clone();
    }
    job.log(clean);
}

/// Retire les séquences d'échappement ANSI (CSI `ESC [ ... lettre` et `ESC x`).
fn strip_ansi(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            out.push(c);
            continue;
        }
        match chars.peek() {
            Some('[') => {
                chars.next();
                // Paramètres puis octet final compris entre '@' et '~'.
                for d in chars.by_ref() {
                    if ('@'..='~').contains(&d) {
                        break;
                    }
                }
            }
            Some(_) => {
                chars.next();
            }
            None => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_layout_per_site_language() {
        let data = Path::new("data");
        assert_eq!(temp_extract_dir(data, "ck3", "fr"), data.join(".tmp-ck3-fr"));
        assert_eq!(site_language_dir(data, "en", "ck3"), data.join("en").join("ck3"));
    }
}
