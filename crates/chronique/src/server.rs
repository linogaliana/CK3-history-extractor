//! Serveur HTTP local (tiny_http) : fichiers statiques avec support des plages
//! (`Range`), données de la campagne active, images générées et API JSON.

use std::fs::{self, File};
use std::io::{self, Cursor, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

use crate::discovery;
use crate::folder_picker::{self, PickError};
use crate::game::Game;
use crate::state::{write_json_atomic, ApiError, AppState, GamePatch, LANGUAGES};

/// Nombre de ports consécutifs essayés si le port préféré est occupé.
const PORT_ATTEMPTS: u16 = 21;
/// Nombre de threads qui traitent les requêtes en parallèle.
const WORKERS: usize = 4;
/// Taille maximale d'un corps de requête JSON.
const MAX_BODY: usize = 64 * 1024;
/// Types de biographies acceptés par `POST /api/bios`.
const BIO_KINDS: [&str; 3] = ["character", "ruler", "country"];

/// Corps de réponse : flux d'octets de taille connue.
type Body = Box<dyn Read + Send>;
/// Réponse HTTP complète.
type Reply = tiny_http::Response<Body>;

/// Contexte partagé par les threads du serveur.
pub struct Ctx {
    state: Arc<AppState>,
    site: PathBuf,
    port: u16,
}

/// Lie le serveur sur 127.0.0.1 (à partir de `preferred`, puis les ports suivants),
/// lance les threads de traitement et renvoie le port effectivement utilisé.
pub fn start(state: Arc<AppState>, site: PathBuf, preferred: u16) -> Result<u16, String> {
    let mut last_error = String::from("aucun port disponible");
    for offset in 0..PORT_ATTEMPTS {
        let Some(port) = preferred.checked_add(offset) else {
            break;
        };
        match Server::http(("127.0.0.1", port)) {
            Ok(server) => {
                let server = Arc::new(server);
                let ctx = Arc::new(Ctx { state, site, port });
                for _ in 0..WORKERS {
                    let server = server.clone();
                    let ctx = ctx.clone();
                    thread::spawn(move || worker(server, ctx));
                }
                return Ok(port);
            }
            Err(e) => last_error = e.to_string(),
        }
    }
    Err(format!("impossible d'ouvrir un port local à partir de {preferred} : {last_error}"))
}

/// Boucle d'un thread de traitement.
fn worker(server: Arc<Server>, ctx: Arc<Ctx>) {
    loop {
        match server.recv() {
            Ok(request) => handle(&ctx, request),
            Err(e) => {
                eprintln!("Erreur réseau : {e}");
                break;
            }
        }
    }
}

/// Traite une requête et envoie la réponse (les erreurs d'envoi, par exemple un
/// client qui a fermé la connexion, sont ignorées).
fn handle(ctx: &Ctx, mut request: Request) {
    let reply = route(ctx, &mut request);
    let _ = request.respond(reply);
}

/// Aiguille une requête vers l'API ou les fichiers statiques.
fn route(ctx: &Ctx, request: &mut Request) -> Reply {
    let method = request.method().clone();
    let (raw_path, query) = match request.url().split_once('?') {
        Some((path, query)) => (path.to_string(), query.to_string()),
        None => (request.url().to_string(), String::new()),
    };
    let Some(segments) = decode_segments(&raw_path) else {
        return error_reply(400, "Chemin de requête invalide.");
    };

    if method == Method::Post {
        if let Some(origin) = header_value(request, "Origin") {
            if !origin_allowed(&origin, ctx.port) {
                return error_reply(403, "Origine refusée.");
            }
        }
    }

    if segments.first().map(String::as_str) == Some("api") {
        return match dispatch_api(ctx, request, &method, &segments[1..], &query) {
            Ok((status, value)) => json_reply(status, &value),
            Err(e) => json_reply(e.status, &json!({ "error": e.message })),
        };
    }

    match method {
        Method::Get | Method::Head => {
            let range = header_value(request, "Range");
            match resolve_static(ctx, &segments) {
                Ok((path, cache)) => serve_file(&path, method == Method::Head, range.as_deref(), cache),
                Err(reply) => reply,
            }
        }
        _ => error_reply(405, "Méthode non autorisée."),
    }
}

/// Vrai si l'en-tête `Origin` correspond au serveur local.
fn origin_allowed(origin: &str, port: u16) -> bool {
    origin == format!("http://127.0.0.1:{port}") || origin == format!("http://localhost:{port}")
}

/// Valeur d'un en-tête de requête (insensible à la casse du nom).
fn header_value(request: &Request, name: &'static str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str().to_string())
}

/// Décode les pourcentages du chemin puis le découpe en segments sûrs.
/// Renvoie `None` si un segment est `.` ou `..`, ou contient `\`, `:` ou NUL.
fn decode_segments(raw: &str) -> Option<Vec<String>> {
    let decoded = percent_decode(raw)?;
    let mut segments = Vec::new();
    for segment in decoded.split('/') {
        if segment.is_empty() {
            continue;
        }
        if segment == "." || segment == ".." || segment.contains(['\\', ':', '\0']) {
            return None;
        }
        segments.push(segment.to_string());
    }
    Some(segments)
}

/// Décodage des séquences `%XX` ; `None` si mal formé ou non UTF-8.
fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hi = bytes.get(i + 1).and_then(|b| (*b as char).to_digit(16))?;
            let lo = bytes.get(i + 2).and_then(|b| (*b as char).to_digit(16))?;
            out.push((hi * 16 + lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Valeur d'un paramètre de requête (`a=1&b=2`).
fn query_param(query: &str, key: &str) -> Option<String> {
    query
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .find(|(k, _)| *k == key)
        .and_then(|(_, v)| percent_decode(v))
}

/// Associe un chemin d'URL au fichier à servir et à sa politique de cache.
fn resolve_static(ctx: &Ctx, segments: &[String]) -> Result<(PathBuf, &'static str), Reply> {
    let state = &ctx.state;
    let Some((first, rest)) = segments.split_first() else {
        return Ok((ctx.site.join("index.html"), "no-cache"));
    };
    let (base, cache) = match first.as_str() {
        "data" => match state.active_campaign() {
            Some(campaign) => (state.campaign_data_dir(&campaign), "no-store"),
            None => return Err(error_reply(404, "Aucune campagne active.")),
        },
        "coa" => (state.assets_root(Game::Ck3).join("coa"), "no-cache"),
        "map" => (state.assets_root(Game::Ck3).join("map"), "no-cache"),
        "eu4map" => (state.assets_root(Game::Eu4).join("eu4map"), "no-cache"),
        "eu4flags" => (state.assets_root(Game::Eu4).join("eu4flags"), "no-cache"),
        _ => {
            let mut path = ctx.site.clone();
            for segment in segments {
                path.push(segment);
            }
            return Ok((path, "no-cache"));
        }
    };
    let mut path = base;
    for segment in rest {
        path.push(segment);
    }
    Ok((path, cache))
}

/// Sert un fichier, avec `Range` (une seule plage) et HEAD.
fn serve_file(path: &Path, head: bool, range: Option<&str>, cache: &'static str) -> Reply {
    let size = match fs::metadata(path) {
        Ok(meta) if meta.is_file() => meta.len(),
        _ => return error_reply(404, "Fichier introuvable."),
    };
    let mut file = match File::open(path) {
        Ok(file) => file,
        Err(_) => return error_reply(404, "Fichier introuvable."),
    };
    let mut headers = vec![
        header("Content-Type", content_type(path)),
        header("Accept-Ranges", "bytes"),
        header("Cache-Control", cache),
    ];

    match range.and_then(|value| parse_range(value, size)) {
        Some(Err(())) => {
            headers.push(header("Content-Range", &format!("bytes */{size}")));
            Response::new(StatusCode(416), headers, empty_body(), Some(0), None)
        }
        Some(Ok((start, end))) => {
            let len = end - start + 1;
            headers.push(header("Content-Range", &format!("bytes {start}-{end}/{size}")));
            let body: Body = if head {
                Box::new(io::empty())
            } else {
                if file.seek(SeekFrom::Start(start)).is_err() {
                    return error_reply(500, "Lecture du fichier impossible.");
                }
                Box::new(file.take(len))
            };
            Response::new(StatusCode(206), headers, body, Some(len as usize), None)
        }
        None => {
            let body: Body = if head { Box::new(io::empty()) } else { Box::new(file) };
            Response::new(StatusCode(200), headers, body, Some(size as usize), None)
        }
    }
}

/// Analyse un en-tête `Range: bytes=...` pour un fichier de `size` octets.
/// Renvoie `None` pour ignorer l'en-tête (plages multiples ou mal formées),
/// `Some(Err(()))` si la plage est inexploitable (416), sinon `Some(Ok((début, fin)))`
/// avec des bornes inclusives.
fn parse_range(value: &str, size: u64) -> Option<Result<(u64, u64), ()>> {
    let spec = value.trim().strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (first, last) = spec.split_once('-')?;
    let (first, last) = (first.trim(), last.trim());
    if size == 0 {
        return Some(Err(()));
    }
    let (start, end) = if first.is_empty() {
        // Plage « suffixe » : les n derniers octets.
        let n: u64 = last.parse().ok()?;
        if n == 0 {
            return Some(Err(()));
        }
        (size.saturating_sub(n), size - 1)
    } else {
        let start: u64 = first.parse().ok()?;
        let end = if last.is_empty() {
            size - 1
        } else {
            last.parse::<u64>().ok()?.min(size - 1)
        };
        (start, end)
    };
    if start >= size || end < start {
        return Some(Err(()));
    }
    Some(Ok((start, end)))
}

/// Type MIME d'après l'extension du fichier.
fn content_type(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "wasm" => "application/wasm",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        "parquet" => "application/octet-stream",
        _ => "application/octet-stream",
    }
}

/// Aiguille une requête API. Renvoie le code HTTP et le JSON de succès.
fn dispatch_api(
    ctx: &Ctx,
    request: &mut Request,
    method: &Method,
    path: &[String],
    query: &str,
) -> Result<(u16, Value), ApiError> {
    let parts: Vec<&str> = path.iter().map(String::as_str).collect();
    let state = &ctx.state;
    match (method.clone(), parts.as_slice()) {
        (Method::Get, ["status"]) => Ok((200, state.status_json())),
        (Method::Get, ["job"]) => Ok((200, json!({ "job": state.jobs.snapshot() }))),
        (Method::Get, ["saves"]) => saves(state, query),
        (Method::Post, ["extract"]) => {
            #[derive(Deserialize)]
            struct Payload {
                game: String,
                save: String,
                campaign: String,
            }
            let body: Payload = parse_body(request)?;
            let game = parse_game(&body.game)?;
            let job = state.jobs.start_extract(state, game, &body.save, &body.campaign)?;
            Ok((202, json!({ "job": job })))
        }
        (Method::Post, ["assets"]) => {
            #[derive(Deserialize)]
            struct Payload {
                game: String,
            }
            let body: Payload = parse_body(request)?;
            let game = parse_game(&body.game)?;
            let job = state.jobs.start_assets(state, game)?;
            Ok((202, json!({ "job": job })))
        }
        (Method::Post, ["campaigns", "activate"]) => {
            #[derive(Deserialize)]
            struct Payload {
                name: String,
            }
            let body: Payload = parse_body(request)?;
            state.set_active_campaign(&body.name)?;
            Ok((200, state.status_json()))
        }
        (Method::Post, ["settings"]) => {
            let body = read_body(request)?;
            settings_update(state, &body)
        }
        (Method::Post, ["bios"]) => bios_save(state, request),
        (Method::Post, ["pick-folder"]) => pick_folder_route(request),
        (_, ["status"] | ["job"] | ["saves"] | ["extract"] | ["assets"] | ["campaigns", "activate"] | ["settings"] | ["bios"] | ["pick-folder"]) => {
            Err(ApiError::method_not_allowed())
        }
        _ => Err(ApiError::not_found("Route API inconnue.")),
    }
}

/// `GET /api/saves?game=...` : liste des sauvegardes du jeu.
fn saves(state: &AppState, query: &str) -> Result<(u16, Value), ApiError> {
    let key = query_param(query, "game").ok_or_else(|| ApiError::bad_request("Paramètre « game » manquant."))?;
    let game = parse_game(&key)?;
    let dir = state.save_dir(game).filter(|d| d.is_dir());
    let saves = dir
        .as_deref()
        .map(|d| discovery::list_saves(game, d))
        .unwrap_or_default();
    let dir_text = dir.as_ref().map(|d| d.display().to_string());
    Ok((200, json!({ "dir": dir_text, "saves": saves })))
}

/// `POST /api/settings` : langue et dossiers par jeu. Renvoie le statut complet.
fn settings_update(state: &AppState, body: &Value) -> Result<(u16, Value), ApiError> {
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Corps de requête invalide."))?;

    let language = match obj.get("language") {
        None | Some(Value::Null) => None,
        Some(Value::String(lang)) if LANGUAGES.contains(&lang.as_str()) => Some(lang.clone()),
        Some(_) => {
            return Err(ApiError::bad_request(format!(
                "Langue inconnue. Langues acceptées : {}.",
                LANGUAGES.join(", ")
            )))
        }
    };

    let games = match obj.get("games") {
        None | Some(Value::Null) => None,
        Some(value) => Some(
            value
                .as_object()
                .ok_or_else(|| ApiError::bad_request("Réglages des jeux invalides."))?,
        ),
    };
    let mut patches = Vec::new();
    for game in Game::ALL {
        let patch = parse_game_patch(games.and_then(|g| g.get(game.key())))?;
        patches.push((game, patch));
    }

    state
        .apply_settings(language, &patches)
        .map_err(ApiError::internal)?;
    Ok((200, state.status_json()))
}

/// `POST /api/bios` : enregistre une biographie générée par IA dans
/// `campagnes/<nom>/data/bios/<jeu>/<type>/<id>.json` (campagne active).
fn bios_save(state: &AppState, request: &mut Request) -> Result<(u16, Value), ApiError> {
    let body = read_body(request)?;
    let (game, kind, id, bio) = parse_bio_payload(&body)?;
    let campaign = state
        .active_campaign()
        .ok_or_else(|| ApiError::conflict("Aucune campagne active."))?;
    let path = state
        .campaign_data_dir(&campaign)
        .join("bios")
        .join(game.key())
        .join(kind)
        .join(format!("{id}.json"));
    write_json_atomic(&path, bio).map_err(ApiError::internal)?;
    Ok((200, json!({ "ok": true })))
}

/// `POST /api/pick-folder` : ouvre le sélecteur de dossier natif et renvoie
/// `{ "path": ... }` (`null` si annulé). Ne modifie aucun réglage : le front envoie
/// ensuite le chemin via `POST /api/settings`. La boîte de dialogue bloque le thread
/// de travail tant qu'elle est ouverte ; les 4 threads du serveur gardent les autres
/// requêtes servies.
fn pick_folder_route(request: &mut Request) -> Result<(u16, Value), ApiError> {
    let body = read_body(request)?;
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Corps de requête invalide."))?;
    // Un dossier initial qui n'existe pas est ignoré plutôt que refusé.
    let initial = obj
        .get("initial")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .filter(|p| p.is_dir());
    let title = obj
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or("Choisir un dossier");

    match folder_picker::pick_folder(initial.as_deref(), title) {
        Ok(path) => Ok((200, json!({ "path": path.map(|p| p.display().to_string()) }))),
        Err(PickError::Unsupported) => Err(ApiError {
            status: 501,
            message: PickError::Unsupported.to_string(),
        }),
        Err(e) => Err(ApiError::internal(e.to_string())),
    }
}

/// Valide la charge utile de `POST /api/bios` : jeu, type, identifiant et
/// biographie (objet JSON). L'identifiant est renvoyé sous forme de chaîne sûre
/// pour le nom de fichier : un entier (personnage, souverain) ou une étiquette de
/// pays EU4 validée (ne contient jamais de séparateur ni de point).
fn parse_bio_payload(body: &Value) -> Result<(Game, &str, String, &Map<String, Value>), ApiError> {
    let obj = body
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Corps de requête invalide."))?;
    let game_key = obj
        .get("game")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("Jeu manquant."))?;
    let game = parse_game(game_key)?;
    let kind = obj
        .get("kind")
        .and_then(Value::as_str)
        .filter(|k| BIO_KINDS.contains(k))
        .ok_or_else(|| {
            ApiError::bad_request(format!("Type de biographie inconnu. Types acceptés : {}.", BIO_KINDS.join(", ")))
        })?;
    if matches!(kind, "ruler" | "country") && game != Game::Eu4 {
        return Err(ApiError::bad_request(format!(
            "Le type de biographie « {kind} » n'existe que pour EU4, pas pour {}.",
            game.label()
        )));
    }
    let id = match kind {
        "country" => obj
            .get("id")
            .and_then(Value::as_str)
            .filter(|tag| is_eu4_country_tag(tag))
            .map(str::to_string)
            .ok_or_else(|| {
                ApiError::bad_request(
                    "L'étiquette de pays doit faire 3 caractères : une majuscule, puis des majuscules ou des chiffres (ex. FRA, D01).",
                )
            })?,
        _ => obj
            .get("id")
            .and_then(Value::as_u64)
            .map(|n| n.to_string())
            .ok_or_else(|| ApiError::bad_request("L'identifiant doit être un entier positif."))?,
    };
    let bio = obj
        .get("bio")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("La biographie doit être un objet JSON."))?;
    Ok((game, kind, id, bio))
}

/// Vrai si `tag` est une étiquette de pays EU4 : exactement 3 caractères ASCII,
/// une majuscule en premier, puis des majuscules ou des chiffres.
fn is_eu4_country_tag(tag: &str) -> bool {
    let bytes = tag.as_bytes();
    bytes.len() == 3
        && bytes[0].is_ascii_uppercase()
        && bytes[1..].iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

/// Lit les réglages d'un jeu. Une clé absente ne change rien ; `null` ou `""`
/// revient à la détection automatique ; un chemin doit être un dossier existant.
fn parse_game_patch(value: Option<&Value>) -> Result<GamePatch, ApiError> {
    let Some(value) = value else {
        return Ok(GamePatch::default());
    };
    let obj = value
        .as_object()
        .ok_or_else(|| ApiError::bad_request("Réglages du jeu invalides."))?;
    Ok(GamePatch {
        install_dir: parse_dir_field(obj, "install_dir")?,
        save_dir: parse_dir_field(obj, "save_dir")?,
    })
}

/// Lit un champ de dossier : `None` si absent, `Some(None)` si vide, sinon le dossier.
fn parse_dir_field(obj: &Map<String, Value>, key: &str) -> Result<Option<Option<PathBuf>>, ApiError> {
    match obj.get(key) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(Some(None)),
        Some(Value::String(text)) => {
            let path = PathBuf::from(text.trim());
            if path.is_dir() {
                Ok(Some(Some(path)))
            } else {
                Err(ApiError::bad_request(format!("Dossier introuvable : {}", text.trim())))
            }
        }
        Some(_) => Err(ApiError::bad_request(format!("Le champ « {key} » doit être un texte."))),
    }
}

/// Convertit la clé de jeu reçue en [`Game`].
fn parse_game(key: &str) -> Result<Game, ApiError> {
    Game::from_key(key).ok_or_else(|| ApiError::bad_request(format!("Jeu inconnu : {key}.")))
}

/// Lit le corps JSON (limité à 64 KiB) et le désérialise dans `T`.
fn parse_body<T: DeserializeOwned>(request: &mut Request) -> Result<T, ApiError> {
    let value = read_body(request)?;
    serde_json::from_value(value).map_err(|_| ApiError::bad_request("Requête incomplète ou invalide."))
}

/// Lit le corps JSON de la requête. Un corps vide vaut `{}`.
fn read_body(request: &mut Request) -> Result<Value, ApiError> {
    let mut buf = Vec::new();
    request
        .as_reader()
        .take(MAX_BODY as u64 + 1)
        .read_to_end(&mut buf)
        .map_err(|_| ApiError::bad_request("Corps de requête illisible."))?;
    if buf.len() > MAX_BODY {
        return Err(ApiError { status: 413, message: "Requête trop volumineuse.".into() });
    }
    if buf.iter().all(u8::is_ascii_whitespace) {
        return Ok(json!({}));
    }
    serde_json::from_slice(&buf).map_err(|_| ApiError::bad_request("Corps de requête JSON invalide."))
}

/// Crée un en-tête HTTP à partir de chaînes valides.
fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("en-tête HTTP valide")
}

/// Corps vide de taille connue.
fn empty_body() -> Body {
    Box::new(io::empty())
}

/// Réponse JSON (sans cache).
fn json_reply(status: u16, value: &Value) -> Reply {
    let body = serde_json::to_vec(value).unwrap_or_default();
    bytes_reply(status, "application/json; charset=utf-8", body, "no-store")
}

/// Réponse d'erreur JSON `{"error": message}`.
fn error_reply(status: u16, message: &str) -> Reply {
    json_reply(status, &json!({ "error": message }))
}

/// Réponse à partir d'un tampon mémoire, avec type et cache donnés.
fn bytes_reply(status: u16, content_type: &str, body: Vec<u8>, cache: &str) -> Reply {
    let len = body.len();
    let headers = vec![header("Content-Type", content_type), header("Cache-Control", cache)];
    let data: Body = Box::new(Cursor::new(body));
    Response::new(StatusCode(status), headers, data, Some(len), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bio_payload_accepts_valid_character() {
        let body = json!({ "game": "ck3", "kind": "character", "id": 123, "bio": { "fr": "texte" } });
        let (game, kind, id, bio) = parse_bio_payload(&body).expect("charge valide");
        assert_eq!(game, Game::Ck3);
        assert_eq!(kind, "character");
        assert_eq!(id, "123");
        assert!(bio.contains_key("fr"));
    }

    #[test]
    fn bio_payload_accepts_valid_ruler_on_eu4() {
        let body = json!({ "game": "eu4", "kind": "ruler", "id": 42, "bio": { "fr": "texte" } });
        let (game, kind, id, _) = parse_bio_payload(&body).expect("charge valide");
        assert_eq!(game, Game::Eu4);
        assert_eq!(kind, "ruler");
        assert_eq!(id, "42");
    }

    #[test]
    fn bio_payload_rejects_ruler_on_ck3() {
        let body = json!({ "game": "ck3", "kind": "ruler", "id": 42, "bio": {} });
        let err = parse_bio_payload(&body).expect_err("doit être refusé");
        assert_eq!(err.status, 400);
    }

    #[test]
    fn bio_payload_accepts_valid_country_tag_on_eu4() {
        let body = json!({ "game": "eu4", "kind": "country", "id": "FRA", "bio": {} });
        let (game, kind, id, _) = parse_bio_payload(&body).expect("charge valide");
        assert_eq!(game, Game::Eu4);
        assert_eq!(kind, "country");
        assert_eq!(id, "FRA");
    }

    #[test]
    fn bio_payload_accepts_country_tag_with_digits() {
        for tag in ["D01", "K12"] {
            let body = json!({ "game": "eu4", "kind": "country", "id": tag, "bio": {} });
            let (_, _, id, _) = parse_bio_payload(&body).expect("charge valide");
            assert_eq!(id, tag);
        }
    }

    #[test]
    fn bio_payload_rejects_invalid_country_tags() {
        let tags = [json!("fra"), json!("FRAN"), json!("../"), json!("F.A"), json!(12), json!("")];
        for tag in tags {
            let body = json!({ "game": "eu4", "kind": "country", "id": tag, "bio": {} });
            let err = parse_bio_payload(&body).expect_err("doit être refusé");
            assert_eq!(err.status, 400, "étiquette {tag}");
        }
    }

    #[test]
    fn bio_payload_rejects_country_on_ck3() {
        let body = json!({ "game": "ck3", "kind": "country", "id": "FRA", "bio": {} });
        let err = parse_bio_payload(&body).expect_err("doit être refusé");
        assert_eq!(err.status, 400);
    }

    #[test]
    fn bio_payload_rejects_unknown_kind() {
        let body = json!({ "game": "eu4", "kind": "empire", "id": 1, "bio": {} });
        let err = parse_bio_payload(&body).expect_err("doit être refusé");
        assert_eq!(err.status, 400);
    }

    #[test]
    fn bio_payload_rejects_invalid_fields() {
        let base = json!({ "game": "ck3", "kind": "character", "id": 1, "bio": {} });
        let cases = [
            ("game", json!("hoi4")),
            ("kind", json!("empire")),
            ("id", json!(-1)),
            ("id", json!("1")),
            ("id", json!(1.5)),
            ("bio", json!([])),
        ];
        for (field, value) in cases {
            let mut body = base.clone();
            body[field] = value;
            let err = parse_bio_payload(&body).expect_err("doit être refusé");
            assert_eq!(err.status, 400, "champ « {field} »");
        }
    }
}
