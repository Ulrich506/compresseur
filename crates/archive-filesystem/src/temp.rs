//! Temporary file and directory management.

use std::fs;
use std::path::{Path, PathBuf};
use std::mem;
use tempfile::TempDir;
use archive_domain::{ArchiveError, ArchiveResult};

/// Managed temporary directory for a job.
pub struct TempDirectory {
    inner: Option<TempDir>,
    job_id: String,
}

impl TempDirectory {
    /// Create a new temporary directory for a job.
    pub fn new(job_id: &str) -> ArchiveResult<Self> {
        let prefix = format!("project-archive-{}-", job_id);
        let inner = TempDir::with_prefix(&prefix)
            .map_err(|e| ArchiveError::Io(e))?;
        
        Ok(Self {
            inner: Some(inner),
            job_id: job_id.to_string(),
        })
    }

    /// Get the path to the temporary directory.
    pub fn path(&self) -> &Path {
        self.inner.as_ref().expect("TempDirectory already consumed").path()
    }

    /// Create a subdirectory within the temp directory.
    pub fn create_subdir(&self, name: &str) -> ArchiveResult<PathBuf> {
        let path = self.path().join(name);
        fs::create_dir_all(&path).map_err(|e| ArchiveError::Io(e))?;
        Ok(path)
    }

    /// Get path for a staging subdirectory.
    pub fn staging_dir(&self) -> ArchiveResult<PathBuf> {
        self.create_subdir("staging")
    }

    /// Get path for a partial output subdirectory.
    pub fn partial_dir(&self) -> ArchiveResult<PathBuf> {
        self.create_subdir("partial")
    }

    /// Get path for metadata subdirectory.
    pub fn metadata_dir(&self) -> ArchiveResult<PathBuf> {
        self.create_subdir("metadata")
    }

    /// Keep the temp directory (prevent cleanup on drop).
    /// Returns the path and prevents automatic cleanup.
    pub fn keep(mut self) -> PathBuf {
        self.inner.take().expect("TempDirectory already consumed").into_path()
    }

    /// Get the job ID associated with this temp directory.
    pub fn job_id(&self) -> &str {
        &self.job_id
    }
}

impl Drop for TempDirectory {
    fn drop(&mut self) {
        // TempDir automatically cleans up on drop if not kept
        // The Option will drop the TempDir if still present
    }
}

/// Managed temporary file.
pub struct TempFile {
    path: PathBuf,
    _file: fs::File,
}

impl TempFile {
    /// Create a new temporary file.
    pub fn new(_prefix: &str) -> ArchiveResult<Self> {
        let mut options = tempfile::NamedTempFile::new()
            .map_err(|e| ArchiveError::Io(e))?;
        
        let path = options.path().to_path_buf();
        let file = options.into_file();
        
        Ok(Self { path, _file: file })
    }

    /// Create a temporary file in a specific directory.
    pub fn new_in(dir: &Path, _prefix: &str) -> ArchiveResult<Self> {
        let mut options = tempfile::NamedTempFile::new_in(dir)
            .map_err(|e| ArchiveError::Io(e))?;
        
        let path = options.path().to_path_buf();
        let file = options.into_file();
        
        Ok(Self { path, _file: file })
    }

    /// Get the path to the temporary file.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Persist the temp file (prevent cleanup on drop).
    pub fn persist(self) -> PathBuf {
        self.path
    }
}