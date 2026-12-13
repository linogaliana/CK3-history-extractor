//! Sélecteur de dossier natif, ouvert par le serveur local.
//!
//! Un navigateur ne peut pas renvoyer un chemin complet : c'est donc le processus
//! Chronique qui affiche la boîte de dialogue. Sous Windows, c'est PowerShell et Windows
//! Forms ; sous macOS, `osascript` avec un script AppleScript ; sous Linux, `zenity` ou,
//! à défaut, `kdialog`. Ailleurs, le sélecteur est indisponible.

use std::fmt;
use std::path::{Path, PathBuf};

/// Script PowerShell. Le titre et le dossier initial arrivent par variables
/// d'environnement (`CHRONIQUE_PICK_TITLE`, `CHRONIQUE_PICK_INITIAL`), jamais
/// interpolés dans le texte du script.
#[cfg(windows)]
const PICK_SCRIPT: &str = "\
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$null = $owner.Handle
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $env:CHRONIQUE_PICK_TITLE
$dialog.ShowNewFolderButton = $false
if ($env:CHRONIQUE_PICK_INITIAL) { $dialog.SelectedPath = $env:CHRONIQUE_PICK_INITIAL }
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) }
$owner.Dispose()
";

/// Script AppleScript passé à `osascript` ligne à ligne (une `-e` par ligne). Le titre
/// et le dossier initial sont reçus dans `argv`, jamais interpolés dans le script.
/// L'annulation (erreur -128) renvoie une chaîne vide.
#[cfg(target_os = "macos")]
const OSASCRIPT_LINES: &[&str] = &[
    "on run argv",
    "activate",
    "try",
    "if (count of argv) > 1 then",
    "set f to choose folder with prompt (item 1 of argv) default location (POSIX file (item 2 of argv))",
    "else",
    "set f to choose folder with prompt (item 1 of argv)",
    "end if",
    "return POSIX path of f",
    "on error number -128",
    "return \"\"",
    "end try",
    "end run",
];

/// Erreur du sélecteur de dossier. Le serveur distingue les deux cas : une plateforme
/// non prise en charge donne `501`, un échec donne `500`.
#[derive(Debug)]
pub enum PickError {
    /// Sélecteur indisponible sur ce système (ni Windows, ni macOS, ni Linux avec
    /// zenity ou kdialog).
    #[allow(dead_code)]
    Unsupported,
    /// Le sélecteur n'a pas pu être ouvert ou a échoué.
    #[allow(dead_code)]
    Failed(String),
}

impl fmt::Display for PickError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unsupported => f.write_str(
                "Sélecteur de dossier indisponible sur ce système (sous Linux, installez zenity ou kdialog).",
            ),
            Self::Failed(message) => f.write_str(message),
        }
    }
}

/// Affiche une boîte de dialogue de choix de dossier et renvoie le dossier choisi,
/// ou `None` si l'utilisateur a annulé. `initial` pré-sélectionne un dossier (ignoré
/// par Windows s'il n'existe pas). Bloque le thread appelant pendant que la boîte
/// est ouverte.
#[cfg(windows)]
pub fn pick_folder(initial: Option<&Path>, title: &str) -> Result<Option<PathBuf>, PickError> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    /// Empêche PowerShell d'ouvrir une fenêtre console.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-STA", "-Command", PICK_SCRIPT])
        .env("CHRONIQUE_PICK_TITLE", title)
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);
    match initial {
        Some(path) => cmd.env("CHRONIQUE_PICK_INITIAL", path),
        None => cmd.env_remove("CHRONIQUE_PICK_INITIAL"),
    };

    let output = cmd
        .output()
        .map_err(|e| PickError::Failed(format!("impossible de lancer PowerShell : {e}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = if stderr.is_empty() { output.status.to_string() } else { stderr };
        return Err(PickError::Failed(format!("le sélecteur de dossier a échoué : {detail}")));
    }

    let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(if chosen.is_empty() { None } else { Some(PathBuf::from(chosen)) })
}

/// Sous macOS, la boîte de dialogue est ouverte par AppleScript via `osascript`.
#[cfg(target_os = "macos")]
pub fn pick_folder(initial: Option<&Path>, title: &str) -> Result<Option<PathBuf>, PickError> {
    use std::process::{Command, Stdio};

    let mut cmd = Command::new("osascript");
    for line in OSASCRIPT_LINES {
        cmd.arg("-e").arg(line);
    }
    cmd.arg(title);
    if let Some(path) = initial.filter(|p| p.is_dir()) {
        cmd.arg(path);
    }

    let output = cmd
        .stdin(Stdio::null())
        .output()
        .map_err(|e| PickError::Failed(format!("impossible de lancer osascript : {e}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = if stderr.is_empty() { output.status.to_string() } else { stderr };
        return Err(PickError::Failed(format!("le sélecteur de dossier a échoué : {detail}")));
    }

    let mut chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
    // AppleScript renvoie les dossiers avec un '/' final ; on le retire, sauf pour "/".
    if chosen.len() > 1 {
        if let Some(stripped) = chosen.strip_suffix('/') {
            chosen = stripped.to_string();
        }
    }
    Ok(if chosen.is_empty() { None } else { Some(PathBuf::from(chosen)) })
}

/// Sous Linux, la boîte est ouverte par `zenity` ou, si celui-ci est absent, par `kdialog`.
#[cfg(target_os = "linux")]
pub fn pick_folder(initial: Option<&Path>, title: &str) -> Result<Option<PathBuf>, PickError> {
    use std::io::ErrorKind;
    use std::process::Command;

    let mut zenity = Command::new("zenity");
    zenity
        .args(["--file-selection", "--directory"])
        .arg(format!("--title={title}"));
    if let Some(path) = initial {
        // Le '/' final fait ouvrir zenity à l'intérieur du dossier.
        zenity.arg(format!("--filename={}/", path.display()));
    }
    match run_linux_dialog("zenity", &mut zenity) {
        Ok(result) => return result,
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(PickError::Failed(format!("impossible de lancer zenity : {e}"))),
    }

    let start = match initial {
        Some(path) => path.as_os_str().to_os_string(),
        None => std::env::var_os("HOME")
            .filter(|home| !home.is_empty())
            .unwrap_or_else(|| ".".into()),
    };
    let mut kdialog = Command::new("kdialog");
    kdialog
        .arg("--getexistingdirectory")
        .arg(start)
        .arg("--title")
        .arg(title);
    match run_linux_dialog("kdialog", &mut kdialog) {
        Ok(result) => result,
        Err(e) if e.kind() == ErrorKind::NotFound => Err(PickError::Unsupported),
        Err(e) => Err(PickError::Failed(format!("impossible de lancer kdialog : {e}"))),
    }
}

/// Lance un outil de dialogue Linux et interprète son code de sortie : `0` donne le
/// chemin choisi (ou `None` s'il est vide), `1` une annulation, tout autre code un échec.
/// L'erreur externe porte uniquement l'échec de lancement, pour que l'appelant puisse
/// tester `NotFound`.
#[cfg(target_os = "linux")]
fn run_linux_dialog(
    tool: &str,
    cmd: &mut std::process::Command,
) -> std::io::Result<Result<Option<PathBuf>, PickError>> {
    use std::process::Stdio;

    let output = cmd.stdin(Stdio::null()).output()?;
    Ok(match output.status.code() {
        Some(0) => {
            let chosen = String::from_utf8_lossy(&output.stdout).trim().to_string();
            Ok(if chosen.is_empty() { None } else { Some(PathBuf::from(chosen)) })
        }
        Some(1) => Ok(None),
        _ => {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let detail = if stderr.is_empty() { output.status.to_string() } else { stderr };
            Err(PickError::Failed(format!("le sélecteur de dossier ({tool}) a échoué : {detail}")))
        }
    })
}

/// Sur les autres systèmes, le sélecteur n'est pas disponible.
#[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
pub fn pick_folder(initial: Option<&Path>, title: &str) -> Result<Option<PathBuf>, PickError> {
    let _ = (initial, title);
    Err(PickError::Unsupported)
}
