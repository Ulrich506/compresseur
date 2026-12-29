//! Moteur de Project Archive : orchestration, vérification, publication et
//! persistance. Synchrone et sans dépendance à Electron ni au worker.
//!
//! La file d'attente et la limite de concurrence appartiennent à l'appelant
//! (un processus par opération, cahier des charges 10.3).

mod compress;
mod context;
mod extract;
mod inspect;
pub mod storage;

pub use archive_filesystem::{recover_abandoned, CleanupReport};
pub use compress::compress;
pub use context::{JobContext, JobEvent};
pub use extract::extract;
pub use inspect::{analyze_sources, inspect, AnalyzeReport};

use std::path::{Path, PathBuf};

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, Verification};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobOutcome {
    /// Archive créée (premier volume) ou élément extrait à montrer.
    pub output_path: String,
    pub original_bytes: u64,
    pub final_bytes: u64,
    pub elapsed_ms: u64,
    pub verification: Verification,
    pub file_count: u64,
    pub folder_count: u64,
    pub volume_count: u32,
    pub skipped_count: u64,
    pub renamed_count: u64,
    pub overwritten_count: u64,
    pub warning_count: u64,
}

/// Vérifie la destination et résout ses liens une fois pour toutes.
fn resolve_destination(raw: &str) -> ArchiveResult<PathBuf> {
    let invalid = |why: &str| {
        ArchiveError::new(
            ErrorCode::DestinationInvalid,
            format!("Dossier de destination invalide : {why}."),
        )
    };
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err(invalid("le chemin n'est pas absolu"));
    }
    let resolved = std::fs::canonicalize(path)
        .map_err(|e| invalid("il est introuvable ou inaccessible").with_details(e))?;
    if !resolved.is_dir() {
        return Err(invalid("ce n'est pas un dossier"));
    }
    Ok(resolved)
}
