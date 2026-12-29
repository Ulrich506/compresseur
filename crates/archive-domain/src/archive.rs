use serde::Serialize;

use crate::{ArchiveFormat, FormatCapabilities};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeKind {
    File,
    Folder,
    /// Lien symbolique ou physique.
    Link,
}

/// Nœud de l'arborescence logique. Le chemin est normalisé, mais reste une
/// donnée non fiable : il est revalidé par le moteur avant toute écriture.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveNode {
    pub name: String,
    pub path: String,
    pub kind: NodeKind,
    pub size_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub compressed_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_ms: Option<i64>,
    pub hidden: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<ArchiveNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveInfo {
    pub file_name: String,
    pub source_path: String,
    pub format: ArchiveFormat,
    pub size_bytes: u64,
    /// Volume annoncé (ZIP, 7Z, RAR) ou mesuré (TAR.*) après extraction.
    pub uncompressed_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub modified_ms: Option<i64>,
    pub encrypted: bool,
    pub volume_count: u32,
    pub warnings: Vec<String>,
    pub capabilities: FormatCapabilities,
    pub root_nodes: Vec<ArchiveNode>,
}

/// Résumé d'un élément choisi par l'utilisateur, calculé sans lire son contenu.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceStats {
    pub path: String,
    pub name: String,
    pub kind: NodeKind,
    pub size_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
    pub hidden: bool,
    pub hidden_count: u64,
    pub technical_folders: Vec<String>,
    pub modified_ms: Option<i64>,
    pub warnings: Vec<String>,
}
