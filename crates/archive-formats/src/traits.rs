//! Common traits for archive format handlers.

use std::io::Read;
use std::path::Path;
use archive_domain::{ArchiveInfo, ArchiveEntry, ArchiveFormat, ArchiveError, ArchiveResult, CompressionConfig, ExtractionConfig, Progress, job::VerificationResult};

/// Trait for reading archive entries.
pub trait ArchiveReader: Send + Sync {
    /// Open an archive for reading.
    fn open(&mut self, path: &Path) -> ArchiveResult<()>;
    
    /// Get archive information without extracting.
    fn inspect(&mut self) -> ArchiveResult<ArchiveInfo>;
    
    /// Extract all entries to a destination.
    fn extract_all(&mut self, destination: &Path, progress: &mut dyn FnMut(Progress)) -> ArchiveResult<()>;
    
    /// Extract selected entries to a destination.
    fn extract_selected(&mut self, entries: &[String], destination: &Path, progress: &mut dyn FnMut(Progress)) -> ArchiveResult<()>;
    
    /// Close the archive.
    fn close(&mut self) -> ArchiveResult<()>;
}

/// Trait for writing archive entries.
pub trait ArchiveWriter: Send + Sync {
    /// Create a new archive.
    fn create(&mut self, path: &Path, config: &CompressionConfig) -> ArchiveResult<()>;
    
    /// Add a file entry from a path.
    fn add_file(&mut self, source_path: &Path, archive_path: &str) -> ArchiveResult<()>;
    
    /// Add a directory entry.
    fn add_directory(&mut self, archive_path: &str) -> ArchiveResult<()>;
    
    /// Add data from a reader (using boxed reader for dyn compatibility).
    fn add_data(&mut self, archive_path: &str, reader: Box<dyn Read + Send>, size: u64) -> ArchiveResult<()>;
    
    /// Finalize and close the archive.
    fn finish(&mut self) -> ArchiveResult<()>;
}

/// Trait for inspecting archive contents.
pub trait ArchiveInspector: Send + Sync {
    /// Quick inspection - just read metadata.
    fn quick_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo>;
    
    /// Full inspection - read all entries.
    fn full_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo>;
}

/// Combined format handler trait.
pub trait FormatHandler: ArchiveReader + ArchiveWriter + ArchiveInspector {
    /// Get the format this handler supports.
    fn format(&self) -> ArchiveFormat;
    
    /// Get format capabilities.
    fn capabilities(&self) -> archive_domain::format::FormatCapabilities {
        archive_domain::format::FormatCapabilities::for_format(self.format())
    }
    
    /// Verify archive integrity.
    fn verify(&mut self) -> ArchiveResult<VerificationResult>;
}