//! Core domain models and contracts for Project Archive.
//! This crate contains no I/O operations - pure domain logic.

pub mod error;
pub mod job;
pub mod archive;
pub mod progress;
pub mod format;

pub use error::{ArchiveError, ArchiveResult};
pub use job::{Job, JobId, JobType, JobStatus, JobConfig, CompressionConfig, ExtractionConfig};
pub use archive::{ArchiveInfo, ArchiveEntry, ArchiveFormat};
pub use progress::{Progress, ProgressPhase, ProgressUpdate};
pub use format::{FormatCapabilities, CompressionLevel, ConflictPolicy};