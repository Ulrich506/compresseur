//! Staging area for atomic archive operations.

use std::fs;
use std::path::{Path, PathBuf};
use archive_domain::{ArchiveError, ArchiveResult};
use crate::temp::TempDirectory;

/// Configuration for staging area.
#[derive(Debug, Clone)]
pub struct StagingConfig {
    pub create_in_destination: bool,
    pub destination: Option<PathBuf>,
}

impl Default for StagingConfig {
    fn default() -> Self {
        Self {
            create_in_destination: true,
            destination: None,
        }
    }
}

/// Staging area for atomic file operations.
pub struct StagingArea {
    temp_dir: TempDirectory,
    config: StagingConfig,
    staged_files: Vec<PathBuf>,
}

impl StagingArea {
    /// Create a new staging area for a job.
    pub fn new(job_id: &str, config: StagingConfig) -> ArchiveResult<Self> {
        let temp_dir = TempDirectory::new(job_id)?;
        Ok(Self {
            temp_dir,
            config,
            staged_files: Vec::new(),
        })
    }

    /// Get the staging directory path.
    pub fn path(&self) -> &Path {
        self.temp_dir.path()
    }

    /// Get the path for a staged file.
    pub fn staged_path(&self, name: &str) -> PathBuf {
        self.path().join(name)
    }

    /// Stage a file by copying it to the staging area.
    pub fn stage_file(&mut self, src: &Path, name: &str) -> ArchiveResult<PathBuf> {
        let dst = self.staged_path(name);
        fs::copy(src, &dst).map_err(|e| ArchiveError::Io(e))?;
        self.staged_files.push(dst.clone());
        Ok(dst)
    }

    /// Create a staged file for writing.
    pub fn create_staged(&mut self, name: &str) -> ArchiveResult<PathBuf> {
        let dst = self.staged_path(name);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent).map_err(|e| ArchiveError::Io(e))?;
        }
        self.staged_files.push(dst.clone());
        Ok(dst)
    }

    /// Atomically publish staged files to destination.
    pub fn publish(self, destination: &Path) -> ArchiveResult<Vec<PathBuf>> {
        let mut published = Vec::new();
        
        for staged in self.staged_files {
            let file_name = staged.file_name()
                .ok_or_else(|| ArchiveError::InvalidPath("Invalid staged file name".to_string()))?;
            let dest_path = destination.join(file_name);
            
            // Ensure destination directory exists
            if let Some(parent) = dest_path.parent() {
                fs::create_dir_all(parent).map_err(|e| ArchiveError::Io(e))?;
            }
            
            // Atomic rename (same filesystem) or copy + remove
            if self.config.create_in_destination && staged.parent() == Some(destination) {
                // Already in destination, just verify
                published.push(dest_path);
            } else {
                // Try atomic rename first
                match fs::rename(&staged, &dest_path) {
                    Ok(_) => published.push(dest_path),
                    Err(_) => {
                        // Fallback to copy
                        fs::copy(&staged, &dest_path).map_err(|e| ArchiveError::Io(e))?;
                        fs::remove_file(&staged).map_err(|e| ArchiveError::Io(e))?;
                        published.push(dest_path);
                    }
                }
            }
        }
        
        Ok(published)
    }

    /// Publish a single staged file to a specific destination path.
    pub fn publish_file(&mut self, staged_name: &str, destination: &Path) -> ArchiveResult<PathBuf> {
        let staged = self.staged_path(staged_name);
        
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent).map_err(|e| ArchiveError::Io(e))?;
        }
        
        // Try atomic rename
        match fs::rename(&staged, destination) {
            Ok(_) => Ok(destination.to_path_buf()),
            Err(_) => {
                fs::copy(&staged, destination).map_err(|e| ArchiveError::Io(e))?;
                fs::remove_file(&staged).map_err(|e| ArchiveError::Io(e))?;
                Ok(destination.to_path_buf())
            }
        }
    }

    /// Clean up all staged files (on error/cancel).
    pub fn cleanup(&mut self) -> ArchiveResult<()> {
        for staged in &self.staged_files {
            let _ = fs::remove_file(staged);
        }
        self.staged_files.clear();
        Ok(())
    }

    /// Get the temp directory for manual management.
    pub fn into_temp_dir(self) -> TempDirectory {
        self.temp_dir
    }

    /// Keep the temp directory (prevent cleanup on drop).
    pub fn keep(self) -> PathBuf {
        self.temp_dir.keep()
    }
}