//! ZIP format handler implementation (streaming, CRC32 verified).

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use zip::write::FileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use archive_domain::{
    format::CompressionLevel, job::VerificationResult, ArchiveEntry, ArchiveError, ArchiveFormat,
    ArchiveInfo, ArchiveResult, CompressionConfig, Progress, ProgressPhase,
};
use archive_filesystem::validation::validate_extraction_path;

use crate::cancellation::{check_cancelled, Crc32Writer, MonitoredReader};
use crate::traits::{ArchiveInspector, ArchiveReader, ArchiveWriter, FormatHandler};

/// ZIP format handler.
pub struct ZipHandler {
    archive: Option<ZipArchive<File>>,
    archive_path: Option<std::path::PathBuf>,
    writer: Option<ZipWriter<File>>,
    config: Option<CompressionConfig>,
}

impl ZipHandler {
    pub fn new() -> Self {
        Self {
            archive: None,
            archive_path: None,
            writer: None,
            config: None,
        }
    }

    fn compression_method(&self) -> CompressionMethod {
        match self.config.as_ref().map(|c| c.level) {
            Some(CompressionLevel::Fast) => CompressionMethod::Stored,
            Some(CompressionLevel::Balanced) | Some(CompressionLevel::Maximum) | None => {
                CompressionMethod::Deflated
            }
        }
    }

    fn compression_level(&self) -> Option<i32> {
        match self.config.as_ref().map(|c| c.level) {
            Some(CompressionLevel::Fast) => None,
            Some(CompressionLevel::Balanced) => Some(6),
            Some(CompressionLevel::Maximum) => Some(9),
            None => Some(6),
        }
    }

    fn open_archive(path: &Path) -> ArchiveResult<ZipArchive<File>> {
        let file = File::open(path).map_err(ArchiveError::Io)?;
        ZipArchive::new(file).map_err(ArchiveError::Zip)
    }

    fn collect_info(path: &Path) -> ArchiveResult<ArchiveInfo> {
        let mut archive = Self::open_archive(path)?;
        let mut entries = Vec::new();
        let mut total_size = 0u64;
        let mut file_count = 0usize;
        let mut folder_count = 0usize;

        for i in 0..archive.len() {
            check_cancelled()?;
            let entry = archive.by_index(i).map_err(ArchiveError::Zip)?;
            let name = entry.name().to_string().replace('\\', "/");
            let is_dir = entry.is_dir();
            let size = entry.size();
            if is_dir {
                folder_count += 1;
            } else {
                file_count += 1;
                total_size += size;
            }
            entries.push(ArchiveEntry {
                path: name.clone(),
                name: name
                    .trim_end_matches('/')
                    .split('/')
                    .last()
                    .unwrap_or(&name)
                    .to_string(),
                is_directory: is_dir,
                size_bytes: size,
                compressed_bytes: Some(entry.compressed_size()),
                modified_time: None,
                permissions: entry.unix_mode(),
                is_hidden: name.split('/').any(|s| s.starts_with('.')),
                is_symlink: false,
                symlink_target: None,
                crc32: Some(entry.crc32()),
                children: None,
            });
        }

        Ok(ArchiveInfo {
            id: format!("zip-{}", uuid::Uuid::new_v4()),
            file_name: path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("archive.zip")
                .to_string(),
            format: ArchiveFormat::Zip,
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

impl Default for ZipHandler {
    fn default() -> Self {
        Self::new()
    }
}

impl ArchiveReader for ZipHandler {
    fn open(&mut self, path: &Path) -> ArchiveResult<()> {
        self.archive = Some(Self::open_archive(path)?);
        self.archive_path = Some(path.to_path_buf());
        Ok(())
    }

    fn inspect(&mut self) -> ArchiveResult<ArchiveInfo> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        Self::collect_info(path)
    }

    fn extract_all(
        &mut self,
        destination: &Path,
        progress: &mut dyn FnMut(Progress),
    ) -> ArchiveResult<()> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        let info = Self::collect_info(path)?;
        let total_entries = info.file_count + info.folder_count;
        let total_bytes = info.uncompressed_bytes;
        let mut archive = Self::open_archive(path)?;
        let mut processed_entries = 0usize;
        let mut processed_bytes = 0u64;

        for i in 0..archive.len() {
            check_cancelled()?;
            let mut entry = archive.by_index(i).map_err(ArchiveError::Zip)?;
            let name = entry.name().to_string().replace('\\', "/");
            let expected_crc = entry.crc32();
            let dest_path = validate_extraction_path(&name, destination)?;

            if entry.is_dir() {
                std::fs::create_dir_all(&dest_path).map_err(ArchiveError::Io)?;
            } else {
                if let Some(parent) = dest_path.parent() {
                    std::fs::create_dir_all(parent).map_err(ArchiveError::Io)?;
                }
                let outfile = File::create(&dest_path).map_err(ArchiveError::Io)?;
                let mut crc_writer = Crc32Writer::new(std::io::BufWriter::new(outfile));
                let copied = std::io::copy(&mut entry, &mut crc_writer).map_err(ArchiveError::Io)?;
                crc_writer.flush().map_err(ArchiveError::Io)?;
                if crc_writer.finish() != expected_crc {
                    return Err(ArchiveError::CrcMismatch(format!("CRC mismatch for {}", name)));
                }
                processed_bytes += copied;
            }

            processed_entries += 1;
            progress(Progress {
                phase: ProgressPhase::Processing,
                percent: if total_entries == 0 {
                    100.0
                } else {
                    (processed_entries as f32 / total_entries as f32) * 100.0
                },
                processed_bytes,
                total_bytes,
                processed_entries,
                total_entries,
                current_item: name,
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
        let names: Vec<String> = (0..archive.len())
            .filter_map(|i| archive.by_index(i).ok().map(|e| e.name().to_string().replace('\\', "/")))
            .collect();
        let matching: Vec<String> = names
            .into_iter()
            .filter(|name| {
                wanted.contains(name)
                    || wanted
                        .iter()
                        .any(|s| name.starts_with(&format!("{}/", s.trim_end_matches('/'))))
            })
            .collect();
        let total_entries = matching.len();
        let total_bytes: u64 = matching
            .iter()
            .filter_map(|n| archive.by_name(n).ok().map(|e| e.size()))
            .sum();
        let mut archive = Self::open_archive(path)?;
        let mut processed_entries = 0usize;
        let mut processed_bytes = 0u64;

        for name in &matching {
            check_cancelled()?;
            let mut entry = archive.by_name(name).map_err(ArchiveError::Zip)?;
            let expected_crc = entry.crc32();
            let dest_path = validate_extraction_path(name, destination)?;
            if entry.is_dir() {
                std::fs::create_dir_all(&dest_path).map_err(ArchiveError::Io)?;
            } else {
                if let Some(parent) = dest_path.parent() {
                    std::fs::create_dir_all(parent).map_err(ArchiveError::Io)?;
                }
                let outfile = File::create(&dest_path).map_err(ArchiveError::Io)?;
                let mut crc_writer = Crc32Writer::new(std::io::BufWriter::new(outfile));
                let copied = std::io::copy(&mut entry, &mut crc_writer).map_err(ArchiveError::Io)?;
                crc_writer.flush().map_err(ArchiveError::Io)?;
                if crc_writer.finish() != expected_crc {
                    return Err(ArchiveError::CrcMismatch(format!("CRC mismatch for {}", name)));
                }
                processed_bytes += copied;
            }
            processed_entries += 1;
            progress(Progress {
                phase: ProgressPhase::Processing,
                percent: if total_entries == 0 {
                    100.0
                } else {
                    (processed_entries as f32 / total_entries as f32) * 100.0
                },
                processed_bytes,
                total_bytes,
                processed_entries,
                total_entries,
                current_item: name.clone(),
                speed_bytes_per_sec: 0,
                elapsed_ms: 0,
                eta_ms: None,
            });
        }
        Ok(())
    }

    fn close(&mut self) -> ArchiveResult<()> {
        self.archive = None;
        self.archive_path = None;
        Ok(())
    }
}

impl ArchiveWriter for ZipHandler {
    fn create(&mut self, path: &Path, config: &CompressionConfig) -> ArchiveResult<()> {
        let file = File::create(path).map_err(ArchiveError::Io)?;
        self.writer = Some(ZipWriter::new(file));
        self.config = Some(config.clone());
        self.archive_path = Some(path.to_path_buf());
        Ok(())
    }

    fn add_file(&mut self, source_path: &Path, archive_path: &str) -> ArchiveResult<()> {
        let file = File::open(source_path).map_err(ArchiveError::Io)?;
        let size = file.metadata().map_err(ArchiveError::Io)?.len();
        self.add_data(archive_path, Box::new(file), size)
    }

    fn add_directory(&mut self, archive_path: &str) -> ArchiveResult<()> {
        let writer = self
            .writer
            .as_mut()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let options = FileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .unix_permissions(0o755);
        let name = if archive_path.ends_with('/') {
            archive_path.to_string()
        } else {
            format!("{}/", archive_path)
        };
        writer.add_directory(&name, options).map_err(ArchiveError::Zip)?;
        Ok(())
    }

    fn add_data(
        &mut self,
        archive_path: &str,
        reader: Box<dyn Read + Send>,
        size: u64,
    ) -> ArchiveResult<()> {
        let compression_method = self.compression_method();
        let compression_level = self.compression_level();
        let writer = self
            .writer
            .as_mut()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        let options = FileOptions::default()
            .compression_method(compression_method)
            .compression_level(compression_level)
            .unix_permissions(0o644);
        writer
            .start_file(archive_path, options)
            .map_err(ArchiveError::Zip)?;
        let mut monitored = MonitoredReader::new(reader, Box::new(|_| { let _ = check_cancelled(); }));
        std::io::copy(&mut monitored, writer).map_err(ArchiveError::Io)?;
        let _ = size;
        Ok(())
    }

    fn finish(&mut self) -> ArchiveResult<()> {
        let mut writer = self
            .writer
            .take()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not created".to_string()))?;
        writer.finish().map_err(ArchiveError::Zip)?;
        Ok(())
    }
}

impl ArchiveInspector for ZipHandler {
    fn quick_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo> {
        Self::collect_info(path)
    }

    fn full_inspect(&mut self, path: &Path) -> ArchiveResult<ArchiveInfo> {
        Self::collect_info(path)
    }
}

impl FormatHandler for ZipHandler {
    fn format(&self) -> ArchiveFormat {
        ArchiveFormat::Zip
    }

    fn verify(&mut self) -> ArchiveResult<VerificationResult> {
        let path = self
            .archive_path
            .as_ref()
            .ok_or_else(|| ArchiveError::InvalidStructure("Archive not opened".to_string()))?;
        let mut archive = Self::open_archive(path)?;
        for i in 0..archive.len() {
            check_cancelled()?;
            let mut entry = archive.by_index(i).map_err(ArchiveError::Zip)?;
            if !entry.is_dir() {
                let expected_crc = entry.crc32();
                let mut crc_writer = Crc32Writer::new(std::io::sink());
                std::io::copy(&mut entry, &mut crc_writer).map_err(ArchiveError::Io)?;
                if crc_writer.finish() != expected_crc {
                    return Ok(VerificationResult::Failed);
                }
            }
        }
        Ok(VerificationResult::Passed)
    }
}

fn build_entry_tree(entries: Vec<ArchiveEntry>) -> Vec<ArchiveEntry> {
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
            insert(children, &parts[1..], full);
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
        let parts: Vec<&str> = e
            .path
            .trim_end_matches('/')
            .split('/')
            .filter(|s| !s.is_empty())
            .collect();
        insert(&mut root, &parts, e);
    }
    to_vec(root)
}
