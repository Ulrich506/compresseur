//! Seuils de protection contre l'épuisement des ressources (9.2).

use serde::{Deserialize, Serialize};

use crate::{ArchiveError, ArchiveResult, ErrorCode};

const GIB: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Limits {
    pub max_entries: u64,
    pub max_total_bytes: u64,
    pub max_entry_bytes: u64,
    pub max_depth: u32,
    pub max_path_bytes: u32,
    /// Taux de compression au-delà duquel l'archive est jugée anormale…
    pub max_ratio: u64,
    /// …une fois ce volume décompressé dépassé.
    pub ratio_floor_bytes: u64,
    pub max_duration_seconds: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_entries: 1_000_000,
            max_total_bytes: 1024 * GIB,
            max_entry_bytes: 1024 * GIB,
            max_depth: 256,
            max_path_bytes: 4096,
            max_ratio: 1000,
            ratio_floor_bytes: GIB,
            max_duration_seconds: 24 * 3600,
        }
    }
}

impl Limits {
    /// Un seuil nul désactiverait silencieusement la protection : il est refusé.
    pub fn validate(&self) -> ArchiveResult<()> {
        let all_set = self.max_entries > 0
            && self.max_total_bytes > 0
            && self.max_entry_bytes > 0
            && (1..=256).contains(&self.max_depth)
            && self.max_path_bytes > 0
            && self.max_ratio > 0
            && self.ratio_floor_bytes > 0
            && self.max_duration_seconds > 0;
        if all_set {
            Ok(())
        } else {
            Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "Une limite de sécurité est nulle ou hors bornes.",
            ))
        }
    }

    pub fn exceeded(what: impl std::fmt::Display) -> ArchiveError {
        ArchiveError::new(
            ErrorCode::LimitExceeded,
            format!("Limite de sécurité dépassée : {what}. L'opération est refusée."),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_valid_and_zero_is_refused() {
        assert!(Limits::default().validate().is_ok());
        let limits = Limits {
            max_entries: 0,
            ..Limits::default()
        };
        assert!(limits.validate().is_err());
    }
}
