//! TAR.GZ format handler implementation.

use std::fs::File;
use std::io::Read;
use std::path::Path;

use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use tar::{Archive, Builder};

use archive_domain::{
    format::CompressionLevel, job::VerificationResult, ArchiveEntry, ArchiveError, ArchiveFormat,
    ArchiveInfo, ArchiveResult, CompressionConfig, Progress, ProgressPhase,
};
use archive_filesystem::validation::validate_extraction_path;

use crate::cancellation::check_cancelled;
use crate::traits::{ArchiveInspector, ArchiveReader, ArchiveWriter, FormatHandler};

/// TAR.GZ format handler.
pub struct TarGzHandler {
    archive_path: Option<std::path::PathBuf>,
    config: Option<CompressionConfig>,
    builder: Option<Builder<GzEncoder<File>>>,
}

impl TarGzHandler {
    pub fn new() -> Self {
        Self {
            archive_path: None,
            config: None,
            builder: None,
        }
    }

    fn gzip_level(&self) -> Compression {
        match self.config.as_ref().map(|c| c.level) {
            Some(CompressionLevel::Fast) => Compression::fast(),
            Some(CompressionLevel::Balanced) => Compression::default(),
            Some(CompressionLevel::Maximum) => Compression::best(),
            None => Compression::default(),
        }
    }

    fn open_archive(path: &Path) -> ArchiveResult<Archive<GzDecoder<File>>> {
        let file = File::open(path).map_err(ArchiveError::Io)?;
        let decoder = GzDecoder::new(file);
        Ok(Archive::new(decoder))
    }

    fn collect_info(path: &Path) -> ArchiveResult<ArchiveInfo> {
        let mut archive = Self::open_archive(path)?;
        let mut entries = Vec::new();
        let mut total_size = 0u64;
        let mut file_count = 0usize;
        let mut folder_count = 0usize;

        for entry in archive.entries().map_err(|e| ArchiveError::Tar(e.to_string()))? {
            check_cancelled()?;
            let entry = entry.map_err(|e| ArchiveError::Tar(e.to_string()))?;
            let header = entry.header();
            let path_str = entry
                .path()
                .map_err(|e| ArchiveError::Tar(e.to_string()))?
                .to_string_lossy()
                .replace('\\', "/");
            let is_dir = header.entry_type().is_dir();
            let size = header.size().map_err(|e| ArchiveError::Tar(e.to_string()))?;
            if is_dir {
                folder_count += 1;
            } else {
                file_count += 1;
                total_size += size;
            }
            entries.push(ArchiveEntry {
                path: path_str.clone(),
                name: path_str
                    .trim_end_matches('/')
                    .split('/')
                    .last()
                    .unwrap_or(&path_str)
                    .to_string(),
                is_directory: is_dir,
                size_bytes: size,
                compressed_bytes: None,
                modified_time: header.mtime().ok().map(|t| t.to_string()),
                permissions: header.mode().ok().map(|m| m as u32),
                is_hidden: path_str.split('/').any(|s| s.starts_with('.')),
                is_symlink: header.entry_type().is_symlink(),
                symlink_target: header
                    .link_name()
                    .ok()
                    .and_then(|p| p.map(|s| s.to_string_lossy().to_string())),
                crc32: None,
                children: None,
            });
        }

        Ok(ArchiveInfo {
            id: format!("tar-gz-{}", uuid::Uuid::new_v4()),
            file_name: path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("archive.tar.gz")
                .to_string(),
            format: ArchiveFormat::TarGz,
            size_bytes: std::fs::metadata(path).map_err(ArchiveError::Io)?.len(),
            uncompressed_bytes: total_size,
            file_count,
            folder_count,
            root_entries: build_entry_tree(entries),
            created_at: None,
            is_encrypted: false,
            comment: None,
        })
    }
}

impl Default for TarGzHandler {
    fn default() -> Self {
        Self::new()
    }
}

impl ArchiveReader for TarGzHandler {
    fn open(&mut self, path: &Path) -> ArchiveResult<()> {
        self.archive_path = Some(path.to_path_buf());
        // Validate readability.
        let _ = Self::collect_info(path)?;
        Ok(())
    }

    fn inspect(&mut self) -> ArchiveResult<ArchiveInfo> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        Self::collect_info(path)
    }

    fn extract_all(&mut self, destination: &Path, progress: &mut dyn FnMut(Progress)) -> ArchiveResult<()> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        // Count entries first by reopening (sequential format).
        let info = Self::collect_info(path)?;
        let total_entries = info.file_count + info.folder_count;
        let total_bytes = info.uncompressed_bytes;
        let mut processed = 0usize;
        let mut processed_bytes = 0u64;
        let mut archive = Self::open_archive(path)?;
        for entry in archive.entries().map_err(|e| ArchiveError::Tar(e.to_string()))? {
            check_cancelled()?;
            let mut entry = entry.map_err(|e| ArchiveError::Tar(e.to_string()))?;
            if entry.header().entry_type().is_symlink() || entry.header().entry_type().is_hard_link() {
                return Err(ArchiveError::InvalidStructure(format!("Lien refusé dans l'archive : {}", entry.path().map(|p| p.to_string_lossy().to_string()).unwrap_or_default())));
            }
            let entry_path = entry
                .path()
                .map_err(|e| ArchiveError::Tar(e.to_string()))?
                .to_string_lossy()
                .to_string();
            let dest_path = validate_extraction_path(&entry_path, destination)?;
            if entry.header().entry_type().is_dir() {
                std::fs::create_dir_all(&dest_path).map_err(ArchiveError::Io)?;
            } else {
                if let Some(parent) = dest_path.parent() {
                    std::fs::create_dir_all(parent).map_err(ArchiveError::Io)?;
                }
                let mut outfile = File::create(&dest_path).map_err(ArchiveError::Io)?;
                processed_bytes += std::io::copy(&mut entry, &mut outfile).map_err(ArchiveError::Io)?;
            }
            processed += 1;
            progress(Progress {
                phase: ProgressPhase::Processing,
                percent: if total_entries == 0 { 100.0 } else { (processed as f32 / total_entries as f32) * 100.0 },
                processed_bytes,
                total_bytes,
                processed_entries: processed,
                total_entries,
                current_item: entry_path,
                speed_bytes_per_sec: 0,
                elapsed_ms: 0,
                eta_ms: None,
            });
        }
        Ok(())
    }

    fn extract_selected(
        &mut self,
        selected: &[String],
        destination: &Path,
        progress: &mut dyn FnMut(Progress),
    ) -> ArchiveResult<()> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        let wanted: std::collections::HashSet<String> = selected.iter().cloned().collect();
        let mut archive = Self::open_archive(path)?;
        let total_entries = wanted.len();
        let mut processed = 0usize;
        let mut processed_bytes = 0u64;
        // Total bytes of the entries that will actually be extracted.
        let total_bytes = {
            let mut preview = Self::open_archive(path)?;
            let mut sum = 0u64;
            for item in preview.entries().map_err(|e| ArchiveError::Tar(e.to_string()))? {
                let item = item.map_err(|e| ArchiveError::Tar(e.to_string()))?;
                let p = item.path().map_err(|e| ArchiveError::Tar(e.to_string()))?.to_string_lossy().replace('\\', "/");
                if wanted.contains(&p) || wanted.iter().any(|s| p.starts_with(&format!("{}/", s.trim_end_matches('/')))) {
                    sum += item.header().size().map_err(|e| ArchiveError::Tar(e.to_string()))?;
                }
            }
            sum
        };
        let mut found: std::collections::HashSet<String> = std::collections::HashSet::new();

        for entry in archive.entries().map_err(|e| ArchiveError::Tar(e.to_string()))? {
            check_cancelled()?;
            let mut entry = entry.map_err(|e| ArchiveError::Tar(e.to_string()))?;
            if entry.header().entry_type().is_symlink() || entry.header().entry_type().is_hard_link() {
                return Err(ArchiveError::InvalidStructure(format!("Lien refusé dans l'archive : {}", entry.path().map(|p| p.to_string_lossy().to_string()).unwrap_or_default())));
            }
            let entry_path = entry
                .path()
                .map_err(|e| ArchiveError::Tar(e.to_string()))?
                .to_string_lossy()
                .replace('\\', "/");
            let is_wanted = wanted.contains(&entry_path)
                || wanted.iter().any(|s| entry_path.starts_with(&format!("{}/", s.trim_end_matches('/'))));
            if !is_wanted {
                continue;
            }
            let dest_path = validate_extraction_path(&entry_path, destination)?;
            if entry.header().entry_type().is_dir() {
                std::fs::create_dir_all(&dest_path).map_err(ArchiveError::Io)?;
            } else {
                if let Some(parent) = dest_path.parent() {
                    std::fs::create_dir_all(parent).map_err(ArchiveError::Io)?;
                }
                let mut outfile = File::create(&dest_path).map_err(ArchiveError::Io)?;
                processed_bytes += std::io::copy(&mut entry, &mut outfile).map_err(ArchiveError::Io)?;
            }
            found.insert(entry_path.clone());
            processed += 1;
            progress(Progress {
                phase: ProgressPhase::Processing,
                percent: if total_entries == 0 { 100.0 } else { (processed as f32 / total_entries as f32) * 100.0 },
                processed_bytes,
                total_bytes,
                processed_entries: processed,
                total_entries,
                current_item: entry_path,
                speed_bytes_per_sec: 0,
                elapsed_ms: 0,
                eta_ms: None,
            });
        }

        // If explicit file entries were requested but none matched, report error.
        for name in &wanted {
            let matched = found.iter().any(|f| f == name || f.starts_with(&format!("{}/", name.trim_end_matches('/'))));
            if !matched {
                return Err(ArchiveError::InvalidStructure(format!("Entry not found: {}", name)));
            }
        }
        Ok(())
    }

    fn close(&mut self) -> ArchiveResult<()> {
        self.archive_path = None;
        self.builder = None;
        Ok(())
    }
}

impl ArchiveWriter for TarGzHandler {
    fn create(&mut self, path: &Path, config: &CompressionConfig) -> ArchiveResult<()> {
        let file = File::create(path).map_err(ArchiveError::Io)?;
        self.config = Some(config.clone());
        let encoder = GzEncoder::new(file, self.gzip_level());
        self.builder = Some(Builder::new(encoder));
        self.archive_path = Some(path.to_path_buf());
        Ok(())
    }

    fn add_file(&mut self, source_path: &Path, archive_path: &str) -> ArchiveResult<()> {
        let builder = self
            .builder
            .as_mut()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let mut file = File::open(source_path).map_err(ArchiveError::Io)?;
        let metadata = file.metadata().map_err(ArchiveError::Io)?;
        let mut header = tar::Header::new_gnu();
        header.set_size(metadata.len());
        header.set_mode(get_permissions(&metadata).unwrap_or(0o644));
        header.set_mtime(
            metadata
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0),
        );
        header.set_cksum();
        builder
            .append_data(&mut header, archive_path, &mut file)
            .map_err(|e| ArchiveError::Tar(e.to_string()))?;
        Ok(())
    }

    fn add_directory(&mut self, archive_path: &str) -> ArchiveResult<()> {
        let builder = self
            .builder
            .as_mut()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(tar::EntryType::Directory);
        header.set_size(0);
        header.set_mode(0o755);
        let name = if archive_path.ends_with('/') {
            archive_path.to_string()
        } else {
            format!("{}/", archive_path)
        };
        header.set_cksum();
        builder
            .append_data(&mut header, &name, std::io::empty())
            .map_err(|e| ArchiveError::Tar(e.to_string()))?;
        Ok(())
    }

    fn add_data(&mut self, archive_path: &str, mut reader: Box<dyn Read + Send>, size: u64) -> ArchiveResult<()> {
        let builder = self
            .builder
            .as_mut()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let mut header = tar::Header::new_gnu();
        header.set_size(size);
        header.set_mode(0o644);
        header.set_cksum();
        builder
            .append_data(&mut header, archive_path, &mut reader)
            .map_err(|e| ArchiveError::Tar(e.to_string()))?;
        Ok(())
    }

    fn finish(&mut self) -> ArchiveResult<()> {
        let builder = self
            .builder
            .take()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let encoder = builder.into_inner().map_err(|e| ArchiveError::Tar(e.to_string()))?;
        encoder.finish().map_err(|e| ArchiveError::Flate2(e.to_string()))?;
        Ok(())
    }
}

impl ArchiveInspector for TarGzHandler {
    fn quick_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo> {
        Self::collect_info(path)
    }

    fn full_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo> {
        Self::collect_info(path)
    }
}

impl FormatHandler for TarGzHandler {
    fn format(&self) -> ArchiveFormat {
        ArchiveFormat::TarGz
    }

    fn verify(&mut self) -> ArchiveResult<VerificationResult> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        let mut archive = Self::open_archive(path)?;
        for entry in archive.entries().map_err(|e| ArchiveError::Tar(e.to_string()))? {
            check_cancelled()?;
            let mut entry = entry.map_err(|e| ArchiveError::Tar(e.to_string()))?;
            if entry.header().entry_type().is_symlink() || entry.header().entry_type().is_hard_link() {
                return Err(ArchiveError::InvalidStructure(format!("Lien refusé dans l'archive : {}", entry.path().map(|p| p.to_string_lossy().to_string()).unwrap_or_default())));
            }
            // Fully read to validate stream.
            let mut sink = std::io::sink();
            std::io::copy(&mut entry, &mut sink).map_err(ArchiveError::Io)?;
        }
        Ok(VerificationResult::Passed)
    }
}

fn build_entry_tree(entries: Vec<ArchiveEntry>) -> Vec<ArchiveEntry> {
    // Simple flat-to-tree: keep as top-level for now; UI can handle flat lists too.
    // Group by first path segment.
    use std::collections::BTreeMap;

    #[derive(Clone)]
    enum Node {
        File(ArchiveEntry),
        Dir(ArchiveEntry, BTreeMap<String, Node>),
    }

    fn insert(nodes: &mut BTreeMap<String, Node>, parts: &[&str], full: &ArchiveEntry) {
        if parts.is_empty() {
            return;
        }
        if parts.len() == 1 {
            let name = parts[0].to_string();
            if full.is_directory {
                match nodes.get_mut(&name) {
                    Some(Node::Dir(_, _)) => {}
                    _ => {
                        nodes.insert(name, Node::Dir(full.clone(), BTreeMap::new()));
                    }
                }
            } else {
                nodes.insert(name, Node::File(full.clone()));
            }
            return;
        }
        let head = parts[0].to_string();
        let rest = &parts[1..];
        let entry = nodes.entry(head.clone()).or_insert_with(|| {
            Node::Dir(
                ArchiveEntry {
                    path: head.clone(),
                    name: head.clone(),
                    is_directory: true,
                    size_bytes: 0,
                    compressed_bytes: None,
                    modified_time: None,
                    permissions: None,
                    is_hidden: head.starts_with('.'),
                    is_symlink: false,
                    symlink_target: None,
                    crc32: None,
                    children: Some(vec![]),
                },
                BTreeMap::new(),
            )
        });
        if let Node::Dir(_, children) = entry {
            insert(children, rest, full);
        }
    }

    fn to_vec(map: BTreeMap<String, Node>) -> Vec<ArchiveEntry> {
        map.into_values()
            .map(|n| match n {
                Node::File(e) => e,
                Node::Dir(mut d, children) => {
                    let kids = to_vec(children);
                    d.size_bytes = kids.iter().map(|k| k.size_bytes).sum();
                    d.children = Some(kids);
                    d
                }
            })
            .collect()
    }

    let mut root: BTreeMap<String, Node> = BTreeMap::new();
    for e in &entries {
        let parts: Vec<&str> = e.path.trim_end_matches('/').split('/').filter(|s| !s.is_empty()).collect();
        if parts.is_empty() {
            continue;
        }
        insert(&mut root, &parts, e);
    }
    to_vec(root)
}

#[cfg(unix)]
fn get_permissions(metadata: &std::fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    Some(metadata.permissions().mode())
}

#[cfg(not(unix))]
fn get_permissions(_metadata: &std::fs::Metadata) -> Option<u32> {
    None
}
