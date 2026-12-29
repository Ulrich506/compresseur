//! Archive models for Project Archive.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use crate::progress::Progress;

/// Information about an archive file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveInfo {
    pub id: String,
    pub file_name: String,
    pub format: ArchiveFormat,
    pub size_bytes: u64,
    pub uncompressed_bytes: u64,
    pub file_count: usize,
    pub folder_count: usize,
    pub root_entries: Vec<ArchiveEntry>,
    pub created_at: Option<String>,
    pub is_encrypted: bool,
    pub comment: Option<String>,
}

/// An entry in an archive (file or directory).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveEntry {
    pub path: String,
    pub name: String,
    pub is_directory: bool,
    pub size_bytes: u64,
    pub compressed_bytes: Option<u64>,
    pub modified_time: Option<String>,
    pub permissions: Option<u32>,
    pub is_hidden: bool,
    pub is_symlink: bool,
    pub symlink_target: Option<String>,
    pub crc32: Option<u32>,
    pub children: Option<Vec<ArchiveEntry>>,
}

impl ArchiveEntry {
    /// Create a new file entry.
    pub fn file(path: String, name: String, size_bytes: u64) -> Self {
        Self {
            path,
            name,
            is_directory: false,
            size_bytes,
            compressed_bytes: None,
            modified_time: None,
            permissions: None,
            is_hidden: false,
            is_symlink: false,
            symlink_target: None,
            crc32: None,
            children: None,
        }
    }

    /// Create a new directory entry.
    pub fn directory(path: String, name: String) -> Self {
        Self {
            path,
            name,
            is_directory: true,
            size_bytes: 0,
            compressed_bytes: None,
            modified_time: None,
            permissions: None,
            is_hidden: false,
            is_symlink: false,
            symlink_target: None,
            crc32: None,
            children: Some(Vec::new()),
        }
    }

    /// Get all descendant paths (for selective extraction).
    pub fn all_paths(&self) -> Vec<String> {
        let mut paths = vec![self.path.clone()];
        if let Some(children) = &self.children {
            for child in children {
                paths.extend(child.all_paths());
            }
        }
        paths
    }

    /// Find an entry by path.
    pub fn find(&self, path: &str) -> Option<&ArchiveEntry> {
        if self.path == path {
            return Some(self);
        }
        if let Some(children) = &self.children {
            for child in children {
                if let Some(found) = child.find(path) {
                    return Some(found);
                }
            }
        }
        None
    }

    /// Find an entry by path (mutable).
    pub fn find_mut(&mut self, path: &str) -> Option<&mut ArchiveEntry> {
        if self.path == path {
            return Some(self);
        }
        if let Some(children) = &mut self.children {
            for child in children {
                if let Some(found) = child.find_mut(path) {
                    return Some(found);
                }
            }
        }
        None
    }
}

/// Archive format enumeration.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ArchiveFormat {
    Zip,
    TarZst,
    TarGz,
    TarXz,
    SevenZ,
    Rar,
}

impl ArchiveFormat {
    pub fn from_extension(ext: &str) -> Option<Self> {
        match ext.to_lowercase().as_str() {
            "zip" => Some(ArchiveFormat::Zip),
            "tar.zst" | "tzst" => Some(ArchiveFormat::TarZst),
            "tar.gz" | "tgz" => Some(ArchiveFormat::TarGz),
            "tar.xz" | "txz" => Some(ArchiveFormat::TarXz),
            "7z" => Some(ArchiveFormat::SevenZ),
            "rar" => Some(ArchiveFormat::Rar),
            _ => None,
        }
    }

    pub fn extension(&self) -> &'static str {
        match self {
            ArchiveFormat::Zip => "zip",
            ArchiveFormat::TarZst => "tar.zst",
            ArchiveFormat::TarGz => "tar.gz",
            ArchiveFormat::TarXz => "tar.xz",
            ArchiveFormat::SevenZ => "7z",
            ArchiveFormat::Rar => "rar",
        }
    }

    pub fn mime_type(&self) -> &'static str {
        match self {
            ArchiveFormat::Zip => "application/zip",
            ArchiveFormat::TarZst => "application/x-tar+zstd",
            ArchiveFormat::TarGz => "application/gzip",
            ArchiveFormat::TarXz => "application/x-xz",
            ArchiveFormat::SevenZ => "application/x-7z-compressed",
            ArchiveFormat::Rar => "application/vnd.rar",
        }
    }

    pub fn supports_random_access(&self) -> bool {
        matches!(self, ArchiveFormat::Zip | ArchiveFormat::SevenZ | ArchiveFormat::Rar)
    }

    pub fn supports_streaming(&self) -> bool {
        matches!(self, ArchiveFormat::TarZst | ArchiveFormat::TarGz | ArchiveFormat::TarXz)
    }
}

impl fmt::Display for ArchiveFormat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ArchiveFormat::Zip => write!(f, "ZIP"),
            ArchiveFormat::TarZst => write!(f, "TAR.ZST"),
            ArchiveFormat::TarGz => write!(f, "TAR.GZ"),
            ArchiveFormat::TarXz => write!(f, "TAR.XZ"),
            ArchiveFormat::SevenZ => write!(f, "7Z"),
            ArchiveFormat::Rar => write!(f, "RAR"),
        }
    }
}

use std::fmt;