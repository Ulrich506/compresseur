//! Modèles, erreurs et contrats métier de Project Archive.
//!
//! Cette crate ne fait aucune entrée/sortie et ne dépend ni d'Electron, ni du
//! worker, ni d'une bibliothèque d'archive : elle est réutilisable telle quelle
//! sur mobile.

pub mod archive;
pub mod error;
pub mod format;
pub mod job;
pub mod limits;
pub mod progress;
pub mod request;
pub mod secret;

pub use archive::{ArchiveInfo, ArchiveNode, NodeKind, SourceStats};
pub use error::{ArchiveError, ArchiveResult, ErrorCode};
pub use format::{ArchiveFormat, CompressionLevel, FormatCapabilities};
pub use job::{JobPhase, JobStatus, Operation, Verification};
pub use limits::Limits;
pub use progress::{Progress, ProgressTracker};
pub use request::{
    AnalyzeRequest, CompressionRequest, ConflictPolicy, ExtractionRequest, InspectRequest,
};
pub use secret::Secret;
