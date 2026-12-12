//! Sélecteur de dossier natif, ouvert par le serveur local.
//!
//! Un navigateur ne peut pas renvoyer un chemin complet : c'est donc le processus
//! Chronique qui affiche la boîte de dialogue, via PowerShell et Windows Forms.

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

/// Erreur du sélecteur de dossier. Le serveur distingue les deux cas : une plateforme
/// non prise en charge donne `501`, un échec donne `500`.
#[derive(Debug)]
pub enum PickError {
    /// Sélecteur indisponible sur ce système (hors Windows).
    #[cfg_attr(windows, allow(dead_code))]
    Unsupported,
    /// Le sélecteur n'a pas pu être ouvert ou a échoué.
    #[cfg_attr(not(windows), allow(dead_code))]
    Failed(String),
}

impl fmt::Display for PickError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unsupported => f.write_str("Sélecteur de dossier disponible uniquement sous Windows."),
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

/// Hors Windows, le sélecteur n'est pas disponible.
#[cfg(not(windows))]
pub fn pick_folder(initial: Option<&Path>, title: &str) -> Result<Option<PathBuf>, PickError> {
    let _ = (initial, title);
    Err(PickError::Unsupported)
}
