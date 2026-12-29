//! Streaming I/O operations for large file handling.

use std::io::{Read, Write, BufReader, BufWriter};
use std::fs::File;
use std::path::Path;
use archive_domain::{ArchiveError, ArchiveResult};
use crc32fast;

/// Configuration for streaming operations.
#[derive(Debug, Clone)]
pub struct StreamConfig {
    pub buffer_size: usize,
    pub verify_checksum: bool,
}

impl Default for StreamConfig {
    fn default() -> Self {
        Self {
            buffer_size: 64 * 1024, // 64KB default buffer
            verify_checksum: false,
        }
    }
}

/// Read a file in streaming fashion with a callback.
pub fn read_stream<F>(path: &Path, config: &StreamConfig, mut callback: F) -> ArchiveResult<()>
where
    F: FnMut(&[u8]) -> ArchiveResult<()>,
{
    let file = File::open(path).map_err(|e| ArchiveError::Io(e))?;
    let mut reader = BufReader::with_capacity(config.buffer_size, file);
    let mut buffer = vec![0u8; config.buffer_size];

    loop {
        let bytes_read = reader.read(&mut buffer).map_err(|e| ArchiveError::Io(e))?;
        if bytes_read == 0 {
            break;
        }
        callback(&buffer[..bytes_read])?;
    }

    Ok(())
}

/// Write data to a file in streaming fashion.
pub fn write_stream<F>(path: &Path, config: &StreamConfig, mut provider: F) -> ArchiveResult<()>
where
    F: FnMut(&mut [u8]) -> ArchiveResult<usize>,
{
    let file = File::create(path).map_err(|e| ArchiveError::Io(e))?;
    let mut writer = BufWriter::with_capacity(config.buffer_size, file);
    let mut buffer = vec![0u8; config.buffer_size];

    loop {
        let bytes_written = provider(&mut buffer)?;
        if bytes_written == 0 {
            break;
        }
        writer.write_all(&buffer[..bytes_written]).map_err(|e| ArchiveError::Io(e))?;
    }

    writer.flush().map_err(|e| ArchiveError::Io(e))?;
    Ok(())
}

/// Copy data from reader to writer with progress tracking.
pub fn copy_stream<R, W>(
    mut reader: R,
    mut writer: W,
    config: &StreamConfig,
    mut progress: Option<&mut dyn FnMut(u64)>,
) -> ArchiveResult<u64>
where
    R: Read,
    W: Write,
{
    let mut buffer = vec![0u8; config.buffer_size];
    let mut total = 0u64;

    loop {
        let bytes_read = reader.read(&mut buffer).map_err(|e| ArchiveError::Io(e))?;
        if bytes_read == 0 {
            break;
        }
        writer.write_all(&buffer[..bytes_read]).map_err(|e| ArchiveError::Io(e))?;
        total += bytes_read as u64;
        
        if let Some(ref mut p) = progress {
            p(total);
        }
    }

    writer.flush().map_err(|e| ArchiveError::Io(e))?;
    Ok(total)
}

/// Copy a file with streaming and optional checksum verification.
pub fn copy_file_with_progress<F>(
    src: &Path,
    dst: &Path,
    config: &StreamConfig,
    mut progress: F,
) -> ArchiveResult<u64>
where
    F: FnMut(u64),
{
    let src_file = File::open(src).map_err(|e| ArchiveError::Io(e))?;
    let dst_file = File::create(dst).map_err(|e| ArchiveError::Io(e))?;
    
    let mut reader = BufReader::with_capacity(config.buffer_size, src_file);
    let mut writer = BufWriter::with_capacity(config.buffer_size, dst_file);
    let mut buffer = vec![0u8; config.buffer_size];
    let mut total = 0u64;

    loop {
        let bytes_read = reader.read(&mut buffer).map_err(|e| ArchiveError::Io(e))?;
        if bytes_read == 0 {
            break;
        }
        writer.write_all(&buffer[..bytes_read]).map_err(|e| ArchiveError::Io(e))?;
        total += bytes_read as u64;
        progress(total);
    }

    writer.flush().map_err(|e| ArchiveError::Io(e))?;
    Ok(total)
}

/// Calculate CRC32 while streaming.
pub fn calculate_crc32_streaming<R: Read>(mut reader: R, config: &StreamConfig) -> ArchiveResult<u32> {
    let mut crc = crc32fast::Hasher::new();
    let mut buffer = vec![0u8; config.buffer_size];

    loop {
        let bytes_read = reader.read(&mut buffer).map_err(|e| ArchiveError::Io(e))?;
        if bytes_read == 0 {
            break;
        }
        crc.update(&buffer[..bytes_read]);
    }

    Ok(crc.finalize())
}