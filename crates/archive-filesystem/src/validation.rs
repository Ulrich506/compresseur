//! Path validation for security (ZIP Slip, Path Traversal protection).

use std::path::{Path, PathBuf};
use archive_domain::{ArchiveError, ArchiveResult};

/// Errors related to path validation.
#[derive(Debug, thiserror::Error)]
pub enum PathValidationError {
    #[error("Path traversal attempt: {0}")]
    PathTraversal(String),
    #[error("Absolute path not allowed: {0}")]
    AbsolutePath(String),
    #[error("Reserved Windows name: {0}")]
    ReservedName(String),
    #[error("Invalid path: {0}")]
    InvalidPath(String),
    #[error("Path escapes destination: {0}")]
    EscapesDestination(String),
    #[error("Case collision detected: {0}")]
    CaseCollision(String),
}

/// Validate a path for archive entry (prevents ZIP Slip).
pub fn validate_archive_entry_path(path: &str, base: &Path) -> ArchiveResult<PathBuf> {
    let path = Path::new(path);
    
    // Check for absolute paths
    if path.is_absolute() {
        return Err(ArchiveError::PathTraversal(format!("Absolute path not allowed: {}", path.display())));
    }
    
    // Check for path traversal sequences
    for component in path.components() {
        match component {
            std::path::Component::ParentDir => {
                return Err(ArchiveError::PathTraversal(format!("Parent directory reference not allowed: {}", path.display())));
            }
            std::path::Component::CurDir => {
                // Current directory references are OK but we normalize them out
            }
            _ => {}
        }
    }
    
    // Normalize the path
    let normalized = normalize_path(path);
    
    // Check if normalized path escapes base
    let full_path = base.join(&normalized);
    let canonical_base = base.canonicalize().unwrap_or_else(|_| base.to_path_buf());
    let canonical_full = full_path.canonicalize().unwrap_or_else(|_| full_path.clone());
    
    if !canonical_full.starts_with(&canonical_base) {
        return Err(ArchiveError::PathTraversal(format!("Path escapes destination: {}", path.display())));
    }
    
    // Check for reserved Windows names
    if let Some(name) = normalized.file_name() {
        let name_str = name.to_string_lossy().to_uppercase();
        if is_reserved_windows_name(&name_str) {
            return Err(ArchiveError::InvalidPath(format!("Reserved Windows name: {}", name_str)));
        }
    }
    
    Ok(full_path)
}

/// Validate extraction destination path.
pub fn validate_extraction_path(archive_path: &str, destination: &Path) -> ArchiveResult<PathBuf> {
    let path = Path::new(archive_path);
    
    // Same checks as archive entry
    if path.is_absolute() {
        return Err(ArchiveError::PathTraversal(format!("Absolute path not allowed: {}", path.display())));
    }
    
    for component in path.components() {
        if matches!(component, std::path::Component::ParentDir) {
            return Err(ArchiveError::PathTraversal(format!("Parent directory reference not allowed: {}", path.display())));
        }
    }
    
    let normalized = normalize_path(path);
    let full_path = destination.join(&normalized);
    
    let canonical_dest = destination.canonicalize().unwrap_or_else(|_| destination.to_path_buf());
    let canonical_full = full_path.canonicalize().unwrap_or_else(|_| full_path.clone());
    
    if !canonical_full.starts_with(&canonical_dest) {
        return Err(ArchiveError::PathTraversal(format!("Extraction path escapes destination: {}", path.display())));
    }
    
    // Check reserved names
    if let Some(name) = normalized.file_name() {
        let name_str = name.to_string_lossy().to_uppercase();
        if is_reserved_windows_name(&name_str) {
            return Err(ArchiveError::InvalidPath(format!("Reserved Windows name: {}", name_str)));
        }
    }
    
    Ok(full_path)
}

/// Normalize a path by removing . and .. components.
pub fn normalize_path(path: &Path) -> PathBuf {
    let mut components = Vec::new();
    
    for component in path.components() {
        match component {
            std::path::Component::CurDir => {
                // Skip current directory references
            }
            std::path::Component::ParentDir => {
                // Remove last component if not at root
                if !components.is_empty() {
                    components.pop();
                }
            }
            std::path::Component::Normal(name) => {
                components.push(name.to_os_string());
            }
            std::path::Component::Prefix(_) | std::path::Component::RootDir => {
                // Should not happen for relative paths, but handle gracefully
                components.push(component.as_os_str().to_os_string());
            }
        }
    }
    
    PathBuf::from_iter(components)
}

/// Check if a name is a reserved Windows name.
fn is_reserved_windows_name(name: &str) -> bool {
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    
    // Check base name (without extension)
    let base = name.split('.').next().unwrap_or(name);
    RESERVED.contains(&base)
}

/// Validate that a destination directory exists and is writable.
pub fn validate_destination(destination: &Path) -> ArchiveResult<()> {
    if !destination.exists() {
        return Err(ArchiveError::InvalidPath(format!("Destination does not exist: {}", destination.display())));
    }
    
    if !destination.is_dir() {
        return Err(ArchiveError::InvalidPath(format!("Destination is not a directory: {}", destination.display())));
    }
    
    // Check write permission by attempting to create a temp file
    let test_file = destination.join(".project_archive_write_test");
    match std::fs::write(&test_file, b"test") {
        Ok(_) => {
            let _ = std::fs::remove_file(&test_file);
            Ok(())
        }
        Err(e) => Err(ArchiveError::PermissionDenied(format!("Cannot write to destination: {}", e))),
    }
}

/// Check for case-insensitive collisions in a list of paths.
pub fn check_case_collisions(paths: &[String]) -> ArchiveResult<()> {
    let mut seen = std::collections::HashMap::new();
    
    for path in paths {
        let lower = path.to_lowercase();
        if let Some(existing) = seen.get(&lower) {
            if existing != path {
                return Err(ArchiveError::Other(anyhow::anyhow!(
                    "Case collision detected: '{}' vs '{}'", existing, path
                )));
            }
        } else {
            seen.insert(lower, path.clone());
        }
    }
    
    Ok(())
}