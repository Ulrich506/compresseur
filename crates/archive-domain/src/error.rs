//! Error types for Project Archive.

use thiserror::Error;

/// Result type alias for archive operations.
pub type ArchiveResult<T> = Result<T, ArchiveError>;

/// Main error type for archive operations.
#[derive(Error, Debug)]
pub enum ArchiveError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Path traversal attempt detected: {0}")]
    PathTraversal(String),

    #[error("Archive format not supported: {0}")]
    UnsupportedFormat(String),

    #[error("Archive corrupted: {0}")]
    CorruptedArchive(String),

    #[error("Invalid archive structure: {0}")]
    InvalidStructure(String),

    #[error("Compression error: {0}")]
    Compression(String),

    #[error("Decompression error: {0}")]
    Decompression(String),

    #[error("CRC verification failed: {0}")]
    CrcMismatch(String),

    #[error("Checksum verification failed: {0}")]
    ChecksumMismatch(String),

    #[error("File already exists: {0}")]
    FileExists(String),

    #[error("Permission denied: {0}")]
    PermissionDenied(String),

    #[error("Disk space insufficient: {0}")]
    InsufficientSpace(String),

    #[error("Operation cancelled")]
    Cancelled,

    #[error("Job not found: {0}")]
    JobNotFound(String),

    #[error("Invalid job state: {0}")]
    InvalidJobState(String),

    #[error("Configuration error: {0}")]
    Configuration(String),

    #[error("Worker communication error: {0}")]
    WorkerCommunication(String),

    #[error("Protocol error: {0}")]
    Protocol(String),

    #[error("Serialization error: {0}")]
    Serialization(#[from] serde_json::Error),

    #[error("Walkdir error: {0}")]
    Walkdir(#[from] walkdir::Error),

    #[error("ZIP error: {0}")]
    Zip(#[from] zip::result::ZipError),

    #[error("TAR error: {0}")]
    Tar(String),

    #[error("Zstd error: {0}")]
    Zstd(String),

    #[error("Flate2 error: {0}")]
    Flate2(String),

    #[error("Other error: {0}")]
    Other(#[from] anyhow::Error),
}

impl ArchiveError {
    /// Returns true if this error is retryable.
    pub fn is_retryable(&self) -> bool {
        matches!(
            self,
            ArchiveError::Io(_) |
            ArchiveError::InsufficientSpace(_) |
            ArchiveError::PermissionDenied(_) |
            ArchiveError::WorkerCommunication(_)
        )
    }

    /// Returns a user-friendly error code.
    pub fn error_code(&self) -> &'static str {
        match self {
            ArchiveError::Io(_) => "IO_ERROR",
            ArchiveError::InvalidPath(_) => "INVALID_PATH",
            ArchiveError::PathTraversal(_) => "PATH_TRAVERSAL",
            ArchiveError::UnsupportedFormat(_) => "UNSUPPORTED_FORMAT",
            ArchiveError::CorruptedArchive(_) => "CORRUPTED_ARCHIVE",
            ArchiveError::InvalidStructure(_) => "INVALID_STRUCTURE",
            ArchiveError::Compression(_) => "COMPRESSION_ERROR",
            ArchiveError::Decompression(_) => "DECOMPRESSION_ERROR",
            ArchiveError::CrcMismatch(_) => "CRC_MISMATCH",
            ArchiveError::ChecksumMismatch(_) => "CHECKSUM_MISMATCH",
            ArchiveError::FileExists(_) => "FILE_EXISTS",
            ArchiveError::PermissionDenied(_) => "PERMISSION_DENIED",
            ArchiveError::InsufficientSpace(_) => "INSUFFICIENT_SPACE",
            ArchiveError::Cancelled => "CANCELLED",
            ArchiveError::JobNotFound(_) => "JOB_NOT_FOUND",
            ArchiveError::InvalidJobState(_) => "INVALID_JOB_STATE",
            ArchiveError::Configuration(_) => "CONFIGURATION_ERROR",
            ArchiveError::WorkerCommunication(_) => "WORKER_COMM_ERROR",
            ArchiveError::Protocol(_) => "PROTOCOL_ERROR",
            ArchiveError::Serialization(_) => "SERIALIZATION_ERROR",
            ArchiveError::Walkdir(_) => "WALKDIR_ERROR",
            ArchiveError::Zip(_) => "ZIP_ERROR",
            ArchiveError::Tar(_) => "TAR_ERROR",
            ArchiveError::Zstd(_) => "ZSTD_ERROR",
            ArchiveError::Flate2(_) => "FLATE2_ERROR",
            ArchiveError::Other(_) => "UNKNOWN_ERROR",
        }
    }
}