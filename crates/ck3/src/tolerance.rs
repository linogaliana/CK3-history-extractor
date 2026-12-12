//! Tolerance for save formats that changed between game versions.
//!
//! Parsing a section or a single character can panic on an unexpected format.
//! [guard] catches such panics so the extraction goes on, [with_quiet_hook]
//! silences the panic banner while parsing, and [print_report] summarises what
//! was skipped at the end.

use std::panic::{self, AssertUnwindSafe};
use std::sync::{Mutex, MutexGuard};

/// Location and message of the last panic, filled by the quiet hook.
static LAST_PANIC: Mutex<Option<(String, String)>> = Mutex::new(None);

/// Every skipped unit as (location, message, context).
static SKIPPED: Mutex<Vec<(String, String, String)>> = Mutex::new(Vec::new());

/// Maximum number of example contexts kept per group in the report.
const MAX_EXAMPLES: usize = 3;

/// A group of skipped units sharing the same panic location and message.
pub struct SkippedGroup {
    pub location: String,
    pub message: String,
    pub count: usize,
    pub examples: Vec<String>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Runs `f` and catches any panic it raises. On panic, the failure is recorded
/// with the given `context` (for example "personnage 123") and `None` is returned.
pub fn guard<T>(context: &str, f: impl FnOnce() -> T) -> Option<T> {
    match panic::catch_unwind(AssertUnwindSafe(f)) {
        Ok(value) => Some(value),
        Err(_) => {
            let (location, message) = lock(&LAST_PANIC)
                .take()
                .unwrap_or_else(|| ("emplacement inconnu".to_string(), "panique inconnue".to_string()));
            lock(&SKIPPED).push((location, message, context.to_string()));
            None
        }
    }
}

/// Runs `f` with a silent panic hook that only records the panic location and message.
/// The previous hook is restored afterwards, even if `f` panics.
pub fn with_quiet_hook<T>(f: impl FnOnce() -> T) -> T {
    let previous = panic::take_hook();
    panic::set_hook(Box::new(|info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_else(|| "emplacement inconnu".to_string());
        let payload = info.payload();
        let message = if let Some(s) = payload.downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = payload.downcast_ref::<String>() {
            s.clone()
        } else {
            "panique sans message".to_string()
        };
        *lock(&LAST_PANIC) = Some((location, message));
    }));
    let result = panic::catch_unwind(AssertUnwindSafe(f));
    panic::set_hook(previous);
    match result {
        Ok(value) => value,
        Err(payload) => panic::resume_unwind(payload),
    }
}

/// Takes all recorded skips out of the global list, grouped by (location, message)
/// in order of first occurrence.
pub fn take_report() -> Vec<SkippedGroup> {
    let entries = std::mem::take(&mut *lock(&SKIPPED));
    let mut groups: Vec<SkippedGroup> = Vec::new();
    for (location, message, context) in entries {
        let index = groups
            .iter()
            .position(|g| g.location == location && g.message == message);
        match index {
            Some(i) => {
                let group = &mut groups[i];
                group.count += 1;
                if group.examples.len() < MAX_EXAMPLES {
                    group.examples.push(context);
                }
            }
            None => groups.push(SkippedGroup {
                location,
                message,
                count: 1,
                examples: vec![context],
            }),
        }
    }
    groups
}

/// Prints a French summary of the skipped units to stderr. Prints nothing when nothing was skipped.
pub fn print_report() {
    let groups = take_report();
    if groups.is_empty() {
        return;
    }
    for group in &groups {
        let what = if group
            .examples
            .first()
            .is_some_and(|c| c.starts_with("section "))
        {
            "section(s) ignorée(s)"
        } else {
            "personnage(s) ignoré(s)"
        };
        eprintln!(
            "Avertissement : {} {} — {} à {} (ex. {})",
            group.count,
            what,
            group.message,
            group.location,
            group.examples.join(", ")
        );
    }
    eprintln!(
        "Avertissement : format de sauvegarde partiellement reconnu, certaines données manquent."
    );
}
