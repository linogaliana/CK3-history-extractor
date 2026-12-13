//! État de l'application : dossier de données, réglages, campagnes et chemins.
//!
//! Layout du dossier racine (`home`) :
//! - `chronique.json` : réglages ;
//! - `campagnes/<nom>/manifest.json` et `campagnes/<nom>/data/{fr,en}/{ck3,eu4}/` ;
//! - `assets/<clé du jeu>/` : images générées, avec `version.txt`.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::discovery;
use crate::game::Game;
use crate::jobs::Jobs;

/// Fichier de réglages, à la racine du dossier de données.
const SETTINGS_FILE: &str = "chronique.json";
/// Fichier décrivant une campagne, dans son dossier.
pub const MANIFEST_FILE: &str = "manifest.json";
/// Fichier contenant la version du jeu utilisée pour générer les images.
const ASSET_VERSION_FILE: &str = "version.txt";
/// Langues de jeu acceptées pour l'extraction.
pub const LANGUAGES: [&str; 7] = [
    "english",
    "french",
    "german",
    "korean",
    "russian",
    "simp_chinese",
    "spanish",
];
/// Langue par défaut des extractions.
pub const DEFAULT_LANGUAGE: &str = "french";
/// Langues du site : code du site (dossier `data/<code>/`) et langue de l'extracteur.
/// Chaque sauvegarde est extraite une fois par langue, pour que les noms viennent
/// de la localisation du jeu dans chacune d'elles.
pub const SITE_LANGUAGES: [(&str, &str); 2] = [("fr", "french"), ("en", "english")];

/// Erreur renvoyée par l'API, avec son code HTTP.
#[derive(Debug)]
pub struct ApiError {
    /// Code HTTP à renvoyer.
    pub status: u16,
    /// Message en français, destiné à l'utilisateur.
    pub message: String,
}

impl ApiError {
    /// Requête invalide (400).
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self { status: 400, message: message.into() }
    }

    /// Ressource introuvable (404).
    pub fn not_found(message: impl Into<String>) -> Self {
        Self { status: 404, message: message.into() }
    }

    /// Méthode HTTP non autorisée pour cette route (405).
    pub fn method_not_allowed() -> Self {
        Self { status: 405, message: "Méthode non autorisée pour cette adresse.".into() }
    }

    /// Conflit, typiquement un travail déjà en cours (409).
    pub fn conflict(message: impl Into<String>) -> Self {
        Self { status: 409, message: message.into() }
    }

    /// Erreur interne (500).
    pub fn internal(message: impl Into<String>) -> Self {
        Self { status: 500, message: message.into() }
    }
}

/// Réglages propres à un jeu. `None` signifie « détection automatique ».
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct GameSettings {
    /// Dossier d'installation du jeu, surcharge de la détection.
    pub install_dir: Option<PathBuf>,
    /// Dossier des sauvegardes, surcharge de la détection.
    pub save_dir: Option<PathBuf>,
}

/// Réglages par jeu.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct GamesSettings {
    /// Réglages de Crusader Kings III.
    pub ck3: GameSettings,
    /// Réglages d'Europa Universalis IV.
    pub eu4: GameSettings,
}

impl GamesSettings {
    /// Réglages du jeu donné.
    pub fn get(&self, game: Game) -> &GameSettings {
        match game {
            Game::Ck3 => &self.ck3,
            Game::Eu4 => &self.eu4,
        }
    }

    /// Réglages mutables du jeu donné.
    pub fn get_mut(&mut self, game: Game) -> &mut GameSettings {
        match game {
            Game::Ck3 => &mut self.ck3,
            Game::Eu4 => &mut self.eu4,
        }
    }
}

/// Réglages globaux de Chronique (`chronique.json`).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Nom de la campagne active (celle servie sous `/data/`).
    pub active_campaign: Option<String>,
    /// Langue des extractions (ex. `french`). Conservée pour la compatibilité de
    /// `chronique.json` : elle n'est plus utilisée pour l'extraction, qui couvre
    /// toutes les langues de [`SITE_LANGUAGES`].
    pub language: String,
    /// Réglages par jeu.
    pub games: GamesSettings,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            active_campaign: None,
            language: DEFAULT_LANGUAGE.to_string(),
            games: GamesSettings::default(),
        }
    }
}

/// Modification partielle des réglages d'un jeu, telle que demandée par l'API.
/// Chaque champ est `None` s'il ne doit pas changer, `Some(None)` pour revenir
/// à la détection automatique, `Some(Some(dir))` pour fixer un dossier.
#[derive(Clone, Debug, Default)]
pub struct GamePatch {
    /// Changement du dossier d'installation.
    pub install_dir: Option<Option<PathBuf>>,
    /// Changement du dossier des sauvegardes.
    pub save_dir: Option<Option<PathBuf>>,
}

/// Métadonnées d'un jeu extrait dans une campagne.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CampaignGame {
    /// Nom de fichier de la sauvegarde extraite.
    pub save: String,
    /// Date d'extraction (secondes depuis l'époque Unix).
    pub extracted_at: u64,
    /// Version du jeu au moment de l'extraction, si connue.
    #[serde(default)]
    pub game_version: Option<String>,
}

/// Manifeste d'une campagne (`manifest.json`).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Manifest {
    /// Nom de la campagne.
    pub name: String,
    /// Date de création (secondes depuis l'époque Unix).
    pub created: u64,
    /// Extractions par clé de jeu.
    #[serde(default)]
    pub games: BTreeMap<String, CampaignGame>,
}

/// Résultats de la détection automatique d'un jeu. Chaque champ vaut `None` tant que
/// la détection n'a pas été faite, puis `Some(résultat)` (où `résultat` peut être vide).
#[derive(Clone, Debug, Default)]
struct Detected {
    install: Option<Option<PathBuf>>,
    save: Option<Option<PathBuf>>,
}

/// État partagé de l'application.
pub struct AppState {
    root: PathBuf,
    settings: Mutex<Settings>,
    /// Cache de la détection automatique, rempli à la demande (vidé par `apply_settings`).
    detected: Mutex<HashMap<Game, Detected>>,
    /// Travail de fond en cours ou terminé le plus récemment.
    pub jobs: Jobs,
}

impl AppState {
    /// Ouvre (et crée si besoin) le dossier de données `root` et charge les réglages.
    pub fn open(root: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&root)
            .map_err(|e| format!("création du dossier {} impossible : {e}", root.display()))?;
        let settings = load_settings(&root.join(SETTINGS_FILE))?;
        Ok(Self {
            root,
            settings: Mutex::new(settings),
            detected: Mutex::new(HashMap::new()),
            jobs: Jobs::default(),
        })
    }

    /// Copie des réglages courants.
    pub fn settings(&self) -> Settings {
        lock(&self.settings).clone()
    }

    /// Modifie les réglages, les écrit atomiquement sur disque et les garde en mémoire.
    pub fn update_settings(&self, edit: impl FnOnce(&mut Settings)) -> Result<(), String> {
        let mut guard = lock(&self.settings);
        let mut next = guard.clone();
        edit(&mut next);
        write_json_atomic(&self.root.join(SETTINGS_FILE), &next)?;
        *guard = next;
        Ok(())
    }

    /// Applique une demande de changement de réglages (langue et dossiers par jeu).
    /// Vide le cache de détection, pour que « vide = détection automatique » soit relancée.
    pub fn apply_settings(&self, language: Option<String>, patches: &[(Game, GamePatch)]) -> Result<(), String> {
        self.update_settings(|s| {
            if let Some(language) = language {
                s.language = language;
            }
            for (game, patch) in patches {
                let target = s.games.get_mut(*game);
                if let Some(dir) = &patch.install_dir {
                    target.install_dir = dir.clone();
                }
                if let Some(dir) = &patch.save_dir {
                    target.save_dir = dir.clone();
                }
            }
        })?;
        lock(&self.detected).clear();
        Ok(())
    }

    /// Nom de la campagne active, si elle existe.
    pub fn active_campaign(&self) -> Option<String> {
        self.settings().active_campaign
    }

    /// Active une campagne existante.
    pub fn set_active_campaign(&self, name: &str) -> Result<(), ApiError> {
        let name = validate_campaign_name(name).map_err(ApiError::bad_request)?;
        if self.load_manifest(&name).is_none() {
            return Err(ApiError::not_found("Campagne introuvable."));
        }
        self.update_settings(|s| s.active_campaign = Some(name))
            .map_err(ApiError::internal)
    }

    /// Dossier racine des campagnes.
    pub fn campaigns_dir(&self) -> PathBuf {
        self.root.join("campagnes")
    }

    /// Dossier d'une campagne (le nom doit déjà être validé).
    pub fn campaign_dir(&self, name: &str) -> PathBuf {
        self.campaigns_dir().join(name)
    }

    /// Dossier `data/` d'une campagne : contient `<code>/` par langue du site (`fr/`, `en/`),
    /// eux-mêmes découpés par jeu (`ck3/`, `eu4/`).
    pub fn campaign_data_dir(&self, name: &str) -> PathBuf {
        self.campaign_dir(name).join("data")
    }

    /// Lit le manifeste d'une campagne, s'il existe et est valide.
    pub fn load_manifest(&self, name: &str) -> Option<Manifest> {
        let text = fs::read_to_string(self.campaign_dir(name).join(MANIFEST_FILE)).ok()?;
        serde_json::from_str(&text).ok()
    }

    /// Écrit le manifeste d'une campagne.
    pub fn save_manifest(&self, manifest: &Manifest) -> Result<(), String> {
        let path = self.campaign_dir(&manifest.name).join(MANIFEST_FILE);
        write_json_atomic(&path, manifest)
    }

    /// Retourne le manifeste de la campagne, en le créant s'il n'existe pas.
    pub fn ensure_campaign(&self, name: &str) -> Result<Manifest, String> {
        if let Some(manifest) = self.load_manifest(name) {
            return Ok(manifest);
        }
        let manifest = Manifest { name: name.to_string(), created: now_secs(), games: BTreeMap::new() };
        self.save_manifest(&manifest)?;
        Ok(manifest)
    }

    /// Toutes les campagnes, triées par nom.
    pub fn campaigns(&self) -> Vec<Manifest> {
        let Ok(entries) = fs::read_dir(self.campaigns_dir()) else {
            return Vec::new();
        };
        let mut campaigns: Vec<Manifest> = entries
            .flatten()
            .filter(|e| e.path().is_dir())
            .filter_map(|e| {
                let text = fs::read_to_string(e.path().join(MANIFEST_FILE)).ok()?;
                serde_json::from_str::<Manifest>(&text).ok()
            })
            // Une campagne sans jeu est un reste d'extraction échouée (avant le nettoyage des échecs) : on ne la liste pas.
            .filter(|m| !m.games.is_empty())
            .collect();
        campaigns.sort_by(|a, b| a.name.cmp(&b.name));
        campaigns
    }

    /// Dossier d'installation du jeu : surcharge des réglages, sinon détection (mise en cache).
    pub fn install_dir(&self, game: Game) -> Option<PathBuf> {
        if let Some(dir) = self.settings().games.get(game).install_dir.clone() {
            return Some(dir);
        }
        if let Some(found) = lock(&self.detected).get(&game).and_then(|d| d.install.clone()) {
            return found;
        }
        let found = discovery::find_install(game);
        lock(&self.detected).entry(game).or_default().install = Some(found.clone());
        found
    }

    /// Dossier des sauvegardes du jeu : surcharge des réglages, sinon détection (mise en cache).
    pub fn save_dir(&self, game: Game) -> Option<PathBuf> {
        if let Some(dir) = self.settings().games.get(game).save_dir.clone() {
            return Some(dir);
        }
        if let Some(found) = lock(&self.detected).get(&game).and_then(|d| d.save.clone()) {
            return found;
        }
        let found = discovery::default_save_dir(game);
        lock(&self.detected).entry(game).or_default().save = Some(found.clone());
        found
    }

    /// Racine des images générées de tous les jeux : `<root>/assets`.
    pub fn assets_base(&self) -> PathBuf {
        self.root.join("assets")
    }

    /// Racine des images générées d'un jeu : `<root>/assets/<clé>`.
    pub fn assets_root(&self, game: Game) -> PathBuf {
        self.assets_base().join(game.key())
    }

    /// Version du jeu à partir de laquelle les images ont été générées, si connue.
    pub fn stored_asset_version(&self, game: Game) -> Option<String> {
        fs::read_to_string(self.assets_root(game).join(ASSET_VERSION_FILE))
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
    }

    /// Vrai si les fichiers d'images attendus du jeu sont présents.
    pub fn assets_ready(&self, game: Game) -> bool {
        let root = self.assets_root(game);
        match game {
            Game::Ck3 => root.join("coa").join("patterns").is_dir() && root.join("map").join("provinces.png").is_file(),
            Game::Eu4 => root.join("eu4map").join("provinces.png").is_file() && root.join("eu4flags").join("index.json").is_file(),
        }
    }

    /// Réponse de `GET /api/status`.
    pub fn status_json(&self) -> Value {
        let settings = self.settings();
        let mut games = serde_json::Map::new();
        for game in Game::ALL {
            let install = self.install_dir(game);
            let save = self.save_dir(game);
            games.insert(
                game.key().to_string(),
                json!({
                    "label": game.label(),
                    "install_dir": install.as_ref().map(|p| p.display().to_string()),
                    "save_dir": save.as_ref().map(|p| p.display().to_string()),
                    "detected": install.is_some(),
                    // Vrai quand le dossier d'installation existe et contient les données du jeu (même test que jobs.rs).
                    "install_ok": install
                        .as_ref()
                        .is_some_and(|dir| discovery::game_data_dir(game, dir).is_dir()),
                    // Vrai quand le dossier des sauvegardes existe.
                    "save_ok": save.as_ref().is_some_and(|dir| dir.is_dir()),
                    // Vrai quand le dossier a été choisi à la main (et non détecté automatiquement).
                    "install_override": settings.games.get(game).install_dir.is_some(),
                    "save_override": settings.games.get(game).save_dir.is_some(),
                    "assets_ready": self.assets_ready(game),
                }),
            );
        }
        json!({
            "version": env!("CARGO_PKG_VERSION"),
            "home": self.root.display().to_string(),
            "language": settings.language,
            "site_languages": SITE_LANGUAGES.map(|(code, _)| code),
            "active_campaign": settings.active_campaign,
            "campaigns": self.campaigns(),
            "games": games,
            "job": self.jobs.snapshot(),
        })
    }
}

/// Valide un nom de campagne (après `trim`) : 1 à 64 caractères, lettres, chiffres,
/// espaces, `-` et `_` uniquement.
pub fn validate_campaign_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    let len = name.chars().count();
    if len == 0 || len > 64 {
        return Err("Le nom de la campagne doit contenir entre 1 et 64 caractères.".into());
    }
    let allowed = |c: char| c.is_alphabetic() || c.is_numeric() || matches!(c, ' ' | '-' | '_');
    if !name.chars().all(allowed) {
        return Err(
            "Le nom de la campagne ne peut contenir que des lettres, des chiffres, des espaces, des tirets et des tirets bas."
                .into(),
        );
    }
    if is_windows_reserved(name) {
        return Err("Ce nom est réservé par Windows : choisissez un autre nom de campagne.".into());
    }
    Ok(name.to_string())
}

/// Vrai si `name` est un nom de périphérique réservé par Windows (CON, PRN, AUX, NUL,
/// COM1 à COM9, LPT1 à LPT9), sans tenir compte de la casse.
fn is_windows_reserved(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    if matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return true;
    }
    upper
        .strip_prefix("COM")
        .or_else(|| upper.strip_prefix("LPT"))
        .map_or(false, |n| matches!(n, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_plain_and_accented_names() {
        assert_eq!(validate_campaign_name("Irlande 1066"), Ok("Irlande 1066".to_string()));
        assert_eq!(validate_campaign_name("  Éire  "), Ok("Éire".to_string()));
    }

    #[test]
    fn rejects_invalid_characters_and_lengths() {
        assert!(validate_campaign_name("a/b").is_err());
        assert!(validate_campaign_name("..").is_err());
        assert!(validate_campaign_name("").is_err());
        assert!(validate_campaign_name(&"a".repeat(65)).is_err());
        assert!(validate_campaign_name(&"a".repeat(64)).is_ok());
    }

    #[test]
    fn rejects_windows_reserved_names() {
        assert!(validate_campaign_name("con").is_err());
        assert!(validate_campaign_name("NUL").is_err());
        assert!(validate_campaign_name("Com1").is_err());
        assert!(validate_campaign_name("lpt9").is_err());
        assert!(validate_campaign_name("COM10").is_ok());
        assert!(validate_campaign_name("conquête").is_ok());
    }

    #[test]
    fn campaigns_skips_campaigns_without_games() {
        let root = std::env::temp_dir().join(format!("chronique-test-campaigns-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let state = AppState::open(root.clone()).expect("ouverture du dossier de test");
        state.ensure_campaign("Vide").expect("campagne vide");
        let mut with_game = state.ensure_campaign("Pleine").expect("campagne");
        with_game.games.insert(
            "ck3".to_string(),
            CampaignGame { save: "partie.ck3".to_string(), extracted_at: 1, game_version: None },
        );
        state.save_manifest(&with_game).expect("manifeste");
        let names: Vec<String> = state.campaigns().into_iter().map(|m| m.name).collect();
        let _ = fs::remove_dir_all(&root);
        assert_eq!(names, vec!["Pleine".to_string()]);
    }
}

/// Secondes écoulées depuis l'époque Unix.
pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Verrouille un mutex en ignorant l'empoisonnement (les données restent utilisables).
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Charge les réglages ; un fichier absent donne les valeurs par défaut.
fn load_settings(path: &Path) -> Result<Settings, String> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text)
            .map_err(|e| format!("fichier de réglages illisible ({}) : {e}", path.display())),
        Err(_) => Ok(Settings::default()),
    }
}

/// Écrit `value` en JSON dans `path` de façon atomique (fichier temporaire puis renommage).
pub fn write_json_atomic<T: Serialize + ?Sized>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("création de {} impossible : {e}", parent.display()))?;
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("écriture de {} impossible : {e}", tmp.display()))?;
    fs::rename(&tmp, path).map_err(|e| format!("écriture de {} impossible : {e}", path.display()))
}
