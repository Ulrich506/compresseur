//! Directory traversal and entry collection.

use std::path::{Path, PathBuf};
use walkdir::{DirEntry, WalkDir};
use archive_domain::{ArchiveError, ArchiveResult, ArchiveEntry};

/// Information about a filesystem entry for archiving.
#[derive(Debug, Clone)]
pub struct EntryInfo {
    pub path: PathBuf,
    pub relative_path: String,
    pub is_directory: bool,
    pub size: u64,
    pub modified: Option<std::time::SystemTime>,
    pub permissions: Option<u32>,
    pub is_hidden: bool,
    pub is_symlink: bool,
    pub symlink_target: Option<PathBuf>,
}

/// Configuration for directory traversal.
#[derive(Debug, Clone)]
pub struct TraversalConfig {
    pub follow_symlinks: bool,
    pub include_hidden: bool,
    pub max_depth: Option<usize>,
    pub max_entries: Option<usize>,
    pub max_total_size: Option<u64>,
}

impl Default for TraversalConfig {
    fn default() -> Self {
        Self {
            follow_symlinks: false,
            include_hidden: true,
            max_depth: None,
            max_entries: None,
            max_total_size: None,
        }
    }
}

/// Walk a directory and collect all entries for archiving.
pub fn walk_directory(root: &Path, config: &TraversalConfig) -> ArchiveResult<Vec<EntryInfo>> {
    let root = root.canonicalize().map_err(|e| ArchiveError::Io(e))?;
    let root_str = root.to_string_lossy().to_string();
    
    let mut entries = Vec::new();
    let mut total_size: u64 = 0;
    let mut entry_count = 0;

    let walker = WalkDir::new(&root)
        .follow_links(config.follow_symlinks)
        .max_depth(config.max_depth.unwrap_or(usize::MAX));

    for entry in walker.into_iter().filter_map(|e| e.ok()) {
        // Check entry count limit
        if let Some(max) = config.max_entries {
            if entry_count >= max {
                return Err(ArchiveError::Other(anyhow::anyhow!("Maximum entry count exceeded")));
            }
        }

        let path = entry.path();
        let relative = path.strip_prefix(&root)
            .map_err(|_| ArchiveError::InvalidPath("Failed to compute relative path".to_string()))?;
        let relative_str = relative.to_string_lossy().to_string();

        // Skip hidden files if not included
        if !config.include_hidden && is_hidden(&entry) {
            continue;
        }

        let metadata = entry.metadata().map_err(|e| ArchiveError::Io(e.into()))?;
        let is_dir = metadata.is_dir();
        let size = if is_dir { 0 } else { metadata.len() };

        // Check total size limit
        total_size += size;
        if let Some(max) = config.max_total_size {
            if total_size > max {
                return Err(ArchiveError::InsufficientSpace(format!("Total size exceeds limit: {}", max)));
            }
        }

        let modified = metadata.modified().ok();
        let permissions = get_permissions(&metadata);
        let is_hidden = is_hidden(&entry);
        let (is_symlink, symlink_target) = get_symlink_info(&entry);

        entries.push(EntryInfo {
            path: path.to_path_buf(),
            relative_path: relative_str,
            is_directory: is_dir,
            size,
            modified,
            permissions,
            is_hidden,
            is_symlink,
            symlink_target,
        });

        entry_count += 1;
    }

    Ok(entries)
}

/// Collect entries from multiple source paths.
pub fn collect_entries(sources: &[String], config: &TraversalConfig) -> ArchiveResult<Vec<EntryInfo>> {
    let mut all_entries = Vec::new();
    
    for source in sources {
        let path = Path::new(source);
        if path.is_file() {
            // Single file - add as entry
            let metadata = std::fs::metadata(path).map_err(|e| ArchiveError::Io(e))?;
            let name = path.file_name()
                .ok_or_else(|| ArchiveError::InvalidPath("Invalid file name".to_string()))?
                .to_string_lossy().to_string();
            
            all_entries.push(EntryInfo {
                path: path.to_path_buf(),
                relative_path: name.clone(),
                is_directory: false,
                size: metadata.len(),
                modified: metadata.modified().ok(),
                permissions: get_permissions(&metadata),
                is_hidden: name.starts_with('.'),
                is_symlink: false,
                symlink_target: None,
            });
        } else if path.is_dir() {
            // Directory - walk it
            let mut entries = walk_directory(path, config)?;
            all_entries.append(&mut entries);
        } else {
            return Err(ArchiveError::InvalidPath(format!("Source not found: {}", source)));
        }
    }

    Ok(all_entries)
}

/// Convert EntryInfo to ArchiveEntry for archive creation.
pub fn to_archive_entry(info: &EntryInfo, base_path: &Path) -> ArchiveEntry {
    let mut entry = if info.is_directory {
        ArchiveEntry::directory(info.relative_path.clone(), info.path.file_name().unwrap().to_string_lossy().to_string())
    } else {
        ArchiveEntry::file(info.relative_path.clone(), info.path.file_name().unwrap().to_string_lossy().to_string(), info.size)
    };

    entry.modified_time = info.modified.map(|t| format_system_time(t));
    entry.permissions = info.permissions;
    entry.is_hidden = info.is_hidden;
    entry.is_symlink = info.is_symlink;
    entry.symlink_target = info.symlink_target.as_ref().map(|p| p.to_string_lossy().to_string());

    entry
}

fn is_hidden(entry: &DirEntry) -> bool {
    entry.file_name()
        .to_str()
        .map(|s| s.starts_with('.'))
        .unwrap_or(false)
}

fn get_permissions(metadata: &std::fs::Metadata) -> Option<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Some(metadata.mode() & 0o777)
    }
    #[cfg(not(unix))]
    {
        None
    }
}

fn get_symlink_info(entry: &DirEntry) -> (bool, Option<PathBuf>) {
    let path = entry.path();
    if path.symlink_metadata().is_ok() {
        if let Ok(target) = std::fs::read_link(path) {
            return (true, Some(target));
        }
    }
    (false, None)
}

fn format_system_time(time: std::time::SystemTime) -> String {
    let datetime: chrono::DateTime<chrono::Utc> = time.into();
    datetime.to_rfc3339()
}