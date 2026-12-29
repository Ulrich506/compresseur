//! Format capabilities and configuration for archive operations.

use serde::{Deserialize, Serialize};
use crate::{ArchiveFormat, Progress};

/// Compression level for archive operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CompressionLevel {
    Fast,
    Balanced,
    Maximum,
}

impl CompressionLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            CompressionLevel::Fast => "fast",
            CompressionLevel::Balanced => "balanced",
            CompressionLevel::Maximum => "maximum",
        }
    }

    pub fn zip_level(&self) -> i64 {
        match self {
            CompressionLevel::Fast => 1,
            CompressionLevel::Balanced => 6,
            CompressionLevel::Maximum => 9,
        }
    }

    pub fn zstd_level(&self) -> i32 {
        match self {
            CompressionLevel::Fast => 1,
            CompressionLevel::Balanced => 3,
            CompressionLevel::Maximum => 19,
        }
    }

    pub fn gzip_level(&self) -> u32 {
        match self {
            CompressionLevel::Fast => 1,
            CompressionLevel::Balanced => 6,
            CompressionLevel::Maximum => 9,
        }
    }
}

impl Default for CompressionLevel {
    fn default() -> Self {
        CompressionLevel::Balanced
    }
}

/// Conflict resolution policy for extraction.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConflictPolicy {
    Rename,
    Skip,
    Overwrite,
}

impl Default for ConflictPolicy {
    fn default() -> Self {
        ConflictPolicy::Rename
    }
}

/// Capabilities of an archive format.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormatCapabilities {
    pub format: ArchiveFormat,
    pub can_create: bool,
    pub can_read: bool,
    pub can_inspect: bool,
    pub can_extract: bool,
    pub can_extract_selective: bool,
    pub supports_encryption: bool,
    pub supports_multipart: bool,
    pub supports_permissions: bool,
    pub supports_symlinks: bool,
    pub supports_hardlinks: bool,
    pub max_file_size: Option<u64>,
    pub max_entries: Option<usize>,
}

impl FormatCapabilities {
    pub fn for_format(format: ArchiveFormat) -> Self {
        match format {
            ArchiveFormat::Zip => Self {
                format,
                can_create: true,
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: true,
                supports_multipart: true,
                supports_permissions: true,
                supports_symlinks: true,
                supports_hardlinks: false,
                max_file_size: Some(4_294_967_295), // 4GB for ZIP64
                max_entries: None,
            },
            ArchiveFormat::TarZst => Self {
                format,
                can_create: true,
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: false,
                supports_multipart: false,
                supports_permissions: true,
                supports_symlinks: true,
                supports_hardlinks: true,
                max_file_size: None,
                max_entries: None,
            },
            ArchiveFormat::TarGz => Self {
                format,
                can_create: true,
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: false,
                supports_multipart: false,
                supports_permissions: true,
                supports_symlinks: true,
                supports_hardlinks: true,
                max_file_size: None,
                max_entries: None,
            },
            ArchiveFormat::TarXz => Self {
                format,
                can_create: true,
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: false,
                supports_multipart: false,
                supports_permissions: true,
                supports_symlinks: true,
                supports_hardlinks: true,
                max_file_size: None,
                max_entries: None,
            },
            ArchiveFormat::SevenZ => Self {
                format,
                can_create: true,
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: true,
                supports_multipart: true,
                supports_permissions: true,
                supports_symlinks: true,
                supports_hardlinks: false,
                max_file_size: None,
                max_entries: None,
            },
            ArchiveFormat::Rar => Self {
                format,
                can_create: false, // Read-only for now
                can_read: true,
                can_inspect: true,
                can_extract: true,
                can_extract_selective: true,
                supports_encryption: true,
                supports_multipart: true,
                supports_permissions: true,
                supports_symlinks: false,
                supports_hardlinks: false,
                max_file_size: None,
                max_entries: None,
            },
        }
    }
}