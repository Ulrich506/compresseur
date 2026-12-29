//! Erreurs : un code stable, un message pour l'utilisateur et, séparément,
//! des détails techniques.

use std::fmt;
use std::io;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidRequest,
    SourceNotFound,
    SourceChanged,
    PermissionDenied,
    DestinationInvalid,
    DestinationInsideSource,
    FileExists,
    DiskFull,
    UnsupportedFormat,
    CorruptedArchive,
    UnsafePath,
    DuplicateEntry,
    LimitExceeded,
    PasswordRequired,
    WrongPassword,
    VolumeMissing,
    VerificationFailed,
    PartialPublish,
    Cancelled,
    IoError,
    ProtocolError,
    StorageError,
    Internal,
}

impl ErrorCode {
    /// Vrai si relancer la même demande peut réussir une fois la cause levée.
    pub fn retryable(self) -> bool {
        !matches!(
            self,
            Self::InvalidRequest
                | Self::UnsupportedFormat
                | Self::UnsafePath
                | Self::DuplicateEntry
                | Self::DestinationInsideSource
                | Self::ProtocolError
        )
    }
}

#[derive(Debug, Clone)]
pub struct ArchiveError {
    pub code: ErrorCode,
    /// Message destiné à l'utilisateur.
    pub message: String,
    /// Détails techniques (jamais de secret ni de contenu de fichier).
    pub details: Option<String>,
}

pub type ArchiveResult<T> = Result<T, ArchiveError>;

impl ArchiveError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with_details(mut self, details: impl fmt::Display) -> Self {
        self.details = Some(details.to_string());
        self
    }

    pub fn cancelled() -> Self {
        Self::new(ErrorCode::Cancelled, "Opération annulée.")
    }

    pub fn corrupted(details: impl fmt::Display) -> Self {
        Self::new(
            ErrorCode::CorruptedArchive,
            "L'archive est endommagée ou incomplète.",
        )
        .with_details(details)
    }

    pub fn is_cancelled(&self) -> bool {
        self.code == ErrorCode::Cancelled
    }

    /// Convertit une erreur système en précisant l'action en cours.
    pub fn io(action: &str, err: io::Error) -> Self {
        // Une erreur métier a pu traverser une API `std::io` : on la restitue.
        if let Some(inner) = err.get_ref().and_then(|e| e.downcast_ref::<ArchiveError>()) {
            return inner.clone();
        }
        let (code, message) = match err.kind() {
            io::ErrorKind::NotFound => (
                ErrorCode::SourceNotFound,
                format!("{action} : élément introuvable."),
            ),
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => (
                ErrorCode::PermissionDenied,
                format!("{action} : permission refusée."),
            ),
            io::ErrorKind::StorageFull
            | io::ErrorKind::QuotaExceeded
            | io::ErrorKind::FileTooLarge => (
                ErrorCode::DiskFull,
                format!("{action} : espace disque insuffisant."),
            ),
            io::ErrorKind::AlreadyExists => (
                ErrorCode::FileExists,
                format!("{action} : un élément du même nom existe déjà."),
            ),
            io::ErrorKind::InvalidFilename => (
                ErrorCode::IoError,
                format!("{action} : nom trop long ou invalide pour ce disque."),
            ),
            io::ErrorKind::UnexpectedEof => (
                ErrorCode::CorruptedArchive,
                "L'archive est endommagée ou incomplète.".to_string(),
            ),
            _ => (ErrorCode::IoError, format!("{action} : erreur du système.")),
        };
        Self::new(code, message).with_details(err)
    }

    /// Fait passer l'erreur à travers une API `std::io` sans la dénaturer.
    pub fn into_io(self) -> io::Error {
        io::Error::other(self)
    }
}

impl fmt::Display for ArchiveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)?;
        if let Some(details) = &self.details {
            write!(f, " ({details})")?;
        }
        Ok(())
    }
}

impl std::error::Error for ArchiveError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_stable_strings() {
        assert_eq!(
            serde_json::to_string(&ErrorCode::UnsafePath).unwrap(),
            "\"UNSAFE_PATH\""
        );
    }

    #[test]
    fn io_errors_are_classified() {
        let denied = io::Error::from(io::ErrorKind::PermissionDenied);
        assert_eq!(
            ArchiveError::io("Lecture", denied).code,
            ErrorCode::PermissionDenied
        );
        let full = io::Error::from(io::ErrorKind::StorageFull);
        assert_eq!(ArchiveError::io("Écriture", full).code, ErrorCode::DiskFull);
    }

    #[test]
    fn business_error_survives_std_io() {
        let wrapped = ArchiveError::cancelled().into_io();
        assert!(ArchiveError::io("Lecture", wrapped).is_cancelled());
    }
}
