use serde::{Deserialize, Serialize};

/// Opérations qu'un worker peut exécuter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    Compress,
    Extract,
    Inspect,
    AnalyzeSources,
}

/// États stables d'une tâche (cahier des charges, 11.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Pending,
    Analyzing,
    Processing,
    Verifying,
    Completed,
    CancelRequested,
    Cancelled,
    Error,
}

impl JobStatus {
    pub fn is_final(self) -> bool {
        matches!(self, Self::Completed | Self::Cancelled | Self::Error)
    }

    /// Transitions autorisées par le cycle de vie (12.1).
    pub fn can_become(self, next: Self) -> bool {
        use JobStatus::*;
        match (self, next) {
            (from, _) if from.is_final() => false,
            (_, Error) => true,
            (CancelRequested, Cancelled) => true,
            // L'annulation peut arriver trop tard, une fois le résultat publié.
            (CancelRequested, Completed) => true,
            (CancelRequested, _) => false,
            (_, CancelRequested) => true,
            (Pending, Analyzing) | (Analyzing, Processing) | (Processing, Verifying) => true,
            (Verifying, Completed) => true,
            _ => false,
        }
    }
}

/// Phase détaillée à l'intérieur d'un état.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobPhase {
    Analyzing,
    Compressing,
    Extracting,
    Verifying,
    Publishing,
}

impl JobPhase {
    pub fn status(self) -> JobStatus {
        match self {
            Self::Analyzing => JobStatus::Analyzing,
            Self::Compressing | Self::Extracting => JobStatus::Processing,
            Self::Verifying | Self::Publishing => JobStatus::Verifying,
        }
    }
}

/// Résultat du contrôle d'intégrité.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Verification {
    /// Sommes de contrôle vérifiées sur toutes les données traitées.
    Passed,
    /// Structure lue jusqu'au bout, mais l'archive ne contient pas de somme de contrôle.
    StructureOnly,
}

#[cfg(test)]
mod tests {
    use super::JobStatus::*;

    #[test]
    fn nominal_cycle_is_ordered() {
        assert!(Pending.can_become(Analyzing));
        assert!(Analyzing.can_become(Processing));
        assert!(Processing.can_become(Verifying));
        assert!(Verifying.can_become(Completed));
        assert!(!Processing.can_become(Completed));
    }

    #[test]
    fn failure_and_cancel_from_any_active_state() {
        for state in [Pending, Analyzing, Processing, Verifying] {
            assert!(state.can_become(Error));
            assert!(state.can_become(CancelRequested));
            assert!(!state.can_become(Cancelled));
        }
        assert!(CancelRequested.can_become(Cancelled));
    }

    #[test]
    fn final_states_are_final() {
        for state in [Completed, Cancelled, Error] {
            assert!(!state.can_become(Processing));
            assert!(!state.can_become(Error));
        }
    }
}
