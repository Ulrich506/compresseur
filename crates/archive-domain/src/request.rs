//! Demandes sérialisées : uniquement des chemins et des options.

use serde::{Deserialize, Serialize};

use crate::{ArchiveError, ArchiveFormat, ArchiveResult, CompressionLevel, ErrorCode, Limits, Secret};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictPolicy {
    #[default]
    Rename,
    Skip,
    Overwrite,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompressionRequest {
    pub format: ArchiveFormat,
    #[serde(default)]
    pub level: CompressionLevel,
    pub source_paths: Vec<String>,
    /// Dossier de destination existant.
    pub destination_path: String,
    /// Nom final, extension comprise.
    pub archive_name: String,
    #[serde(default = "yes")]
    pub preserve_structure: bool,
    #[serde(default = "yes")]
    pub include_hidden_files: bool,
    #[serde(default)]
    pub parallel: bool,
    #[serde(default)]
    pub password: Option<Secret>,
    /// Taille maximale d'un volume, en octets (archive multipartie).
    #[serde(default)]
    pub volume_bytes: Option<u64>,
}

/// Plus petit volume accepté : évite de créer des milliers de fichiers par erreur.
pub const MIN_VOLUME_BYTES: u64 = 1024 * 1024;

impl CompressionRequest {
    pub fn validate(&self) -> ArchiveResult<()> {
        let caps = self.format.capabilities();
        if !caps.create {
            return Err(ArchiveError::new(
                ErrorCode::UnsupportedFormat,
                format!("La création d'archives {} n'est pas prise en charge.", self.format.id()),
            ));
        }
        if self.source_paths.is_empty() {
            return Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "Aucun fichier ni dossier sélectionné.",
            ));
        }
        validate_archive_name(&self.archive_name, self.format)?;
        if let Some(password) = &self.password {
            if !caps.encrypt {
                return Err(ArchiveError::new(
                    ErrorCode::UnsupportedFormat,
                    format!("Le format {} ne prend pas en charge le chiffrement.", self.format.id()),
                ));
            }
            if password.is_empty() {
                return Err(ArchiveError::new(
                    ErrorCode::InvalidRequest,
                    "Le mot de passe est vide.",
                ));
            }
        }
        if self.volume_bytes.is_some_and(|v| v < MIN_VOLUME_BYTES) {
            return Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "La taille d'un volume doit être d'au moins 1 Mio.",
            ));
        }
        Ok(())
    }
}

/// Règles communes aux trois systèmes : un nom valide sous Linux mais refusé
/// par Windows rendrait l'archive difficile à partager.
pub fn validate_archive_name(name: &str, format: ArchiveFormat) -> ArchiveResult<()> {
    let refuse = |why: &str| {
        Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            format!("Nom d'archive invalide : {why}."),
        ))
    };
    let Some(stem) = name.strip_suffix(format.extension()) else {
        return refuse("l'extension ne correspond pas au format");
    };
    if stem.trim().is_empty() {
        return refuse("le nom est vide");
    }
    if stem != stem.trim() || stem == "." || stem == ".." {
        return refuse("espaces ou points non autorisés");
    }
    if name
        .chars()
        .any(|c| c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
    {
        return refuse("il contient un caractère interdit");
    }
    if name.len() > 240 {
        return refuse("il est trop long");
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExtractionRequest {
    pub archive_path: String,
    pub destination_path: String,
    /// Chemins logiques retenus ; un dossier inclut ses descendants.
    /// `None` : toute l'archive.
    #[serde(default)]
    pub selected_entries: Option<Vec<String>>,
    #[serde(default)]
    pub conflict_policy: ConflictPolicy,
    #[serde(default)]
    pub password: Option<Secret>,
    #[serde(default)]
    pub limits: Limits,
    /// Volume attendu d'après l'inspection : sert à l'affichage et au contrôle
    /// d'espace disque, jamais à la sécurité.
    #[serde(default)]
    pub expected_bytes: Option<u64>,
    #[serde(default)]
    pub expected_entries: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InspectRequest {
    pub archive_path: String,
    #[serde(default)]
    pub password: Option<Secret>,
    #[serde(default)]
    pub limits: Limits,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AnalyzeRequest {
    pub source_paths: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archive_names_are_checked() {
        let ok = |n| validate_archive_name(n, ArchiveFormat::Zip).is_ok();
        assert!(ok("Projet été.zip"));
        assert!(ok(".config.zip"));
        for bad in [
            ".zip", " .zip", "a/b.zip", "a\\b.zip", "a:b.zip", "a.tar.gz", "a\n.zip", "...zip",
        ] {
            assert!(!ok(bad), "{bad:?} aurait dû être refusé");
        }
    }

    #[test]
    fn encryption_only_where_supported() {
        let json = r#"{"format":"tar.gz","sourcePaths":["/a"],"destinationPath":"/b",
            "archiveName":"x.tar.gz","password":"secret"}"#;
        let request: CompressionRequest = serde_json::from_str(json).unwrap();
        assert_eq!(request.validate().unwrap_err().code, ErrorCode::UnsupportedFormat);
        assert!(request.preserve_structure && request.include_hidden_files);
    }

    #[test]
    fn unknown_fields_are_rejected() {
        let json = r#"{"archivePath":"/a","shell":"rm"}"#;
        assert!(serde_json::from_str::<InspectRequest>(json).is_err());
    }
}
