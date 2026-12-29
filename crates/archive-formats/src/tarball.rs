use std::cell::Cell;
use std::io::{self, BufReader, Read, Write};
use std::rc::Rc;
use std::time::{Duration, UNIX_EPOCH};

use archive_domain::{
    ArchiveError, ArchiveFormat, ArchiveResult, CompressionLevel, Limits, Verification,
};
use archive_filesystem::{PathRules, ScanKind, ScannedEntry, BUFFER_SIZE};
use flate2::read::MultiGzDecoder;
use flate2::write::GzEncoder;
use tar::{EntryType, Header};

use crate::{
    write_error, Action, EntryKind, EntryMeta, Guard, Input, Output, ReadOptions, ReadSummary, Source,
    WriteOptions,
};

/// Volume maximal lu entre deux entrées. Borne les en-têtes PAX et GNU, que la
/// bibliothèque charge en mémoire et qu'une archive piégée peut gonfler.
const METADATA_BUDGET: u64 = 8 * 1024 * 1024;

/// Compte les octets compressés consommés, seule mesure d'avancement d'un TAR.*.
struct Counted<R> {
    inner: R,
    read: Rc<Cell<u64>>,
}

impl<R: Read> Read for Counted<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        self.read.set(self.read.get() + n as u64);
        Ok(n)
    }
}

struct Budgeted<R> {
    inner: R,
    budget: Rc<Cell<u64>>,
}

impl<R: Read> Read for Budgeted<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let n = self.inner.read(buf)?;
        match self.budget.get().checked_sub(n as u64) {
            Some(left) => self.budget.set(left),
            None => return Err(Limits::exceeded("métadonnées TAR trop volumineuses").into_io()),
        }
        Ok(n)
    }
}

fn read_error(e: io::Error) -> ArchiveError {
    if e.get_ref().is_some_and(|i| i.is::<ArchiveError>()) || e.raw_os_error().is_some() {
        ArchiveError::io("Lecture de l'archive", e)
    } else {
        ArchiveError::corrupted(e)
    }
}

/// Indicateur « content checksum » de l'en-tête de trame Zstandard.
fn zstd_has_checksum(head: &[u8]) -> bool {
    head.starts_with(&[0x28, 0xB5, 0x2F, 0xFD]) && head.get(4).is_some_and(|d| d & 0b100 != 0)
}

pub fn read(
    mut input: Input,
    format: ArchiveFormat,
    options: &ReadOptions<'_>,
    guard: &mut Guard<'_>,
) -> ArchiveResult<ReadSummary> {
    use std::io::BufRead;
    let archive_bytes = input.get_ref().len().max(1);
    let head = input.fill_buf().map_err(read_error)?.to_vec();
    let consumed = Rc::new(Cell::new(0u64));
    let budget = Rc::new(Cell::new(METADATA_BUDGET));
    let counted = BufReader::with_capacity(
        BUFFER_SIZE,
        Counted {
            inner: input,
            read: consumed.clone(),
        },
    );
    let (decoder, verification): (Box<dyn Read>, _) = if format == ArchiveFormat::TarGz {
        (Box::new(MultiGzDecoder::new(counted)), Verification::Passed)
    } else {
        let decoder = zstd::stream::read::Decoder::with_buffer(counted).map_err(read_error)?;
        let verification = if zstd_has_checksum(&head) {
            Verification::Passed
        } else {
            Verification::StructureOnly
        };
        (Box::new(decoder), verification)
    };
    let ratio = || Some(consumed.get() as f64 / archive_bytes as f64);

    let mut archive = tar::Archive::new(Budgeted {
        inner: decoder,
        budget: budget.clone(),
    });
    let mut entries = archive.entries().map_err(read_error)?;
    loop {
        budget.set(METADATA_BUDGET);
        let Some(entry) = entries.next() else { break };
        let mut entry = entry.map_err(read_error)?;
        budget.set(u64::MAX);

        let entry_type = entry.header().entry_type();
        if entry_type.is_pax_global_extensions() {
            continue;
        }
        let name = String::from_utf8_lossy(&entry.path_bytes()).into_owned();
        let link = || -> ArchiveResult<String> {
            entry
                .link_name_bytes()
                .map(|l| String::from_utf8_lossy(&l).into_owned())
                .ok_or_else(|| ArchiveError::corrupted("lien sans cible"))
        };
        let kind = match entry_type {
            EntryType::Directory => EntryKind::Dir,
            // Convention des anciens TAR : un nom terminé par `/` est un dossier.
            EntryType::Regular if name.ends_with('/') => EntryKind::Dir,
            EntryType::Regular | EntryType::Continuous | EntryType::GNUSparse => EntryKind::File,
            EntryType::Symlink => EntryKind::Symlink(Some(link()?)),
            EntryType::Link => EntryKind::Hardlink(link()?),
            _ => EntryKind::Special,
        };
        let is_file = kind == EntryKind::File;
        let meta = EntryMeta {
            path: String::new(),
            size: match kind {
                // La taille d'un fichier creux n'est connue qu'à la lecture.
                EntryKind::File if entry_type == EntryType::GNUSparse => None,
                EntryKind::File => Some(entry.size()),
                _ => Some(0),
            },
            kind,
            compressed: None,
            modified: entry
                .header()
                .mtime()
                .ok()
                .and_then(|s| UNIX_EPOCH.checked_add(Duration::from_secs(s))),
            mode: entry.header().mode().ok(),
            encrypted: false,
        };
        match guard.entry(&name, PathRules::for_host(false), meta)? {
            // Le flux doit être lu même pour une entrée non retenue.
            Some(Action::Read | Action::Skip) if is_file => {
                guard.pump(&mut entry, &ratio, &read_error)?
            }
            _ => guard.skip_entry(),
        }
    }
    drop(entries);

    // L'intégrité d'un TAR.* n'est établie qu'à la toute fin du flux compressé.
    let mut rest = archive.into_inner().inner;
    let mut buffer = vec![0u8; BUFFER_SIZE];
    loop {
        guard.tick(ratio())?;
        match rest.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => guard.count_trailing(n as u64)?,
            Err(e) => return Err(read_error(e)),
        }
    }
    let _ = options;
    Ok(ReadSummary {
        verification,
        encrypted: false,
        warnings: std::mem::take(&mut guard.warnings),
    })
}

pub fn write(
    output: Output,
    format: ArchiveFormat,
    entries: &[ScannedEntry],
    source: &dyn Source,
    options: &WriteOptions<'_>,
) -> ArchiveResult<Output> {
    if format == ArchiveFormat::TarGz {
        let level = match options.level {
            CompressionLevel::Fast => 1,
            CompressionLevel::Balanced => 6,
            CompressionLevel::Maximum => 9,
        };
        let encoder = GzEncoder::new(output, flate2::Compression::new(level));
        return write_tar(encoder, entries, source)?.finish().map_err(write_error);
    }
    let level = match options.level {
        CompressionLevel::Fast => 1,
        CompressionLevel::Balanced => 6,
        CompressionLevel::Maximum => 19,
    };
    let mut encoder = zstd::stream::write::Encoder::new(output, level).map_err(write_error)?;
    // Obligatoire pour pouvoir annoncer une vérification (6.4).
    encoder.include_checksum(true).map_err(write_error)?;
    if options.threads > 1 {
        encoder.multithread(options.threads).map_err(write_error)?;
    }
    write_tar(encoder, entries, source)?.finish().map_err(write_error)
}

fn write_tar<W: Write>(encoder: W, entries: &[ScannedEntry], source: &dyn Source) -> ArchiveResult<W> {
    let mut builder = tar::Builder::new(encoder);
    for (index, entry) in entries.iter().enumerate() {
        let mut header = Header::new_gnu();
        header.set_mode(entry.mode);
        // Propriétaire non conservé : ni restauration, ni fuite d'identité (6.6).
        header.set_uid(0);
        header.set_gid(0);
        header.set_mtime(
            entry
                .modified
                .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs()),
        );
        header.set_size(entry.size);
        match &entry.kind {
            ScanKind::Dir => {
                header.set_entry_type(EntryType::Directory);
                builder
                    .append_data(&mut header, format!("{}/", entry.path), io::empty())
                    .map_err(write_error)?;
                source.written(index)?;
            }
            ScanKind::Symlink(target) => {
                header.set_entry_type(EntryType::Symlink);
                builder
                    .append_link(&mut header, &entry.path, target)
                    .map_err(write_error)?;
                source.written(index)?;
            }
            ScanKind::File => {
                header.set_entry_type(EntryType::Regular);
                let reader = source.open(index)?;
                builder
                    .append_data(&mut header, &entry.path, reader)
                    .map_err(write_error)?;
            }
        }
    }
    builder.into_inner().map_err(write_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksum_flag_is_read_from_the_frame() {
        for with_checksum in [true, false] {
            let mut encoder = zstd::Encoder::new(Vec::new(), 1).unwrap();
            encoder.include_checksum(with_checksum).unwrap();
            encoder.write_all(b"abc").unwrap();
            assert_eq!(zstd_has_checksum(&encoder.finish().unwrap()), with_checksum);
        }
    }
}
