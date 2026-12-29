//! Filesystem operations for Project Archive.
//! Handles directory traversal, path validation, streaming I/O, and temporary file management.

pub mod traversal;
pub mod validation;
pub mod streaming;
pub mod temp;
pub mod staging;

pub use traversal::{walk_directory, collect_entries, EntryInfo};
pub use validation::{validate_extraction_path, normalize_path, PathValidationError};
pub use streaming::{read_stream, write_stream, copy_stream, StreamConfig};
pub use temp::{TempDirectory, TempFile};
pub use staging::{StagingArea, StagingConfig};