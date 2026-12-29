//! Système de fichiers : chemins non fiables, parcours, volumes, staging et
//! publication atomique.

pub mod names;
pub mod paths;
pub mod publish;
pub mod volumes;
pub mod walk;
pub mod workspace;

/// Taille des tampons de copie, centralisée pour tout le moteur (7.1).
/// 128 Kio : au-delà, le débit mesuré ne progresse plus (docs/BENCHMARKS.md).
pub const BUFFER_SIZE: usize = 128 * 1024;

pub use names::{numbered_name, split_extension};
pub use paths::{normalize_entry_path, safe_link_target, windows_issue, PathRules};
pub use publish::{ensure_dir_within, rename_noclobber, rename_replace};
pub use volumes::{volume_path, VolumeReader, VolumeWriter};
pub use walk::{open_source, scan_sources, stat_source, Scan, ScanKind, ScanOptions, ScannedEntry};
pub use workspace::{recover_abandoned, CleanupReport, JobWorkspace};
