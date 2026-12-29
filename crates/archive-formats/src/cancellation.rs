//! Cooperative cancellation for archive format operations.
//!
//! The worker processes one job at a time, so a process-wide flag is sufficient
//! and lets streaming readers/writers stop promptly between I/O chunks.

use std::io::{self, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};

static CANCEL_REQUESTED: AtomicBool = AtomicBool::new(false);

pub fn request_cancel() {
    CANCEL_REQUESTED.store(true, Ordering::SeqCst);
}

pub fn reset_cancel() {
    CANCEL_REQUESTED.store(false, Ordering::SeqCst);
}

pub fn is_cancelled() -> bool {
    CANCEL_REQUESTED.load(Ordering::SeqCst)
}

pub fn check_cancelled() -> archive_domain::ArchiveResult<()> {
    if is_cancelled() {
        return Err(archive_domain::ArchiveError::Cancelled);
    }
    Ok(())
}

/// Reader wrapper that checks cancellation and reports bytes read.
pub struct MonitoredReader<R> {
    inner: R,
    on_bytes: Box<dyn FnMut(u64) + Send>,
    buffer_size: usize,
}

impl<R: Read> MonitoredReader<R> {
    pub fn new(inner: R, on_bytes: Box<dyn FnMut(u64) + Send>) -> Self {
        Self {
            inner,
            on_bytes,
            buffer_size: 64 * 1024,
        }
    }
}

impl<R: Read> Read for MonitoredReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        check_cancelled().map_err(io::Error::other)?;
        let max = buf.len().min(self.buffer_size);
        let n = self.inner.read(&mut buf[..max])?;
        if n > 0 {
            (self.on_bytes)(n as u64);
        }
        Ok(n)
    }
}

/// Writer wrapper that computes CRC32 without buffering the whole entry.
pub struct Crc32Writer<W> {
    inner: W,
    hasher: crc32fast::Hasher,
}

impl<W: Write> Crc32Writer<W> {
    pub fn new(inner: W) -> Self {
        Self {
            inner,
            hasher: crc32fast::Hasher::new(),
        }
    }

    pub fn finish(self) -> u32 {
        self.hasher.finalize()
    }
}

impl<W: Write> Write for Crc32Writer<W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        check_cancelled().map_err(io::Error::other)?;
        let n = self.inner.write(buf)?;
        self.hasher.update(&buf[..n]);
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}
