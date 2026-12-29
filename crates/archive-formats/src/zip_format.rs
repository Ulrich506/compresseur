use std::io::{self, Read, Seek, SeekFrom};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use archive_domain::{ArchiveError, ArchiveResult, CompressionLevel, ErrorCode, Verification};
use archive_filesystem::{PathRules, ScanKind, ScannedEntry, BUFFER_SIZE};
use chrono::{DateTime, Local, NaiveDateTime, TimeZone};
use zip::result::ZipError;
use zip::write::{ExtendedFileOptions, FileOptions};
use zip::{AesMode, CompressionMethod, ExtraField, ZipArchive, ZipWriter};

use crate::{
    password_error, read_link_target, write_error, Action, EntryKind, EntryMeta, Guard, Input, Mode, Output,
    ReadOptions, ReadSummary, Source, WriteOptions,
};

/// Au-delà, l'entrée utilise les champs ZIP64. Marge pour les données
/// incompressibles, légèrement plus grandes une fois compressées.
const ZIP64_THRESHOLD: u64 = 4_000_000_000;

fn zip_error(e: ZipError, password_given: bool) -> ArchiveError {
    match e {
        ZipError::Io(e) => read_error(e),
        ZipError::InvalidPassword => password_error(true),
        ZipError::UnsupportedArchive(ZipError::PASSWORD_REQUIRED) => password_error(password_given),
        ZipError::UnsupportedArchive(what) => ArchiveError::new(
            ErrorCode::UnsupportedFormat,
            "Cette archive ZIP utilise une fonction non prise en charge.",
        )
        .with_details(what),
        ZipError::CompressionMethodNotSupported(id) => ArchiveError::new(
            ErrorCode::UnsupportedFormat,
            "Cette archive ZIP utilise une méthode de compression non prise en charge.",
        )
        .with_details(format!("méthode {id}")),
        other => ArchiveError::corrupted(other),
    }
}

fn read_error(e: io::Error) -> ArchiveError {
    match e.kind() {
        // Flux deflate invalide, CRC32 ou code d'authentification AES erroné.
        io::ErrorKind::InvalidData | io::ErrorKind::InvalidInput | io::ErrorKind::Other
            if e.get_ref().is_none_or(|i| !i.is::<ArchiveError>()) =>
        {
            ArchiveError::corrupted(e)
        }
        _ => ArchiveError::io("Lecture de l'archive", e),
    }
}

/// Lit le nombre d'entrées annoncé en fin de fichier, avant que l'index ne soit
/// chargé en mémoire. `None` si la structure n'est pas trouvée.
fn announced_entries(input: &mut Input) -> io::Result<Option<u64>> {
    let length = input.seek(SeekFrom::End(0))?;
    let tail_len = length.min(65_557);
    input.seek(SeekFrom::Start(length - tail_len))?;
    let mut tail = vec![0u8; tail_len as usize];
    input.read_exact(&mut tail)?;
    let Some(at) = tail.windows(4).rposition(|w| w == b"PK\x05\x06") else {
        return Ok(None);
    };
    let Some(count) = tail.get(at + 10..at + 12) else {
        return Ok(None);
    };
    let count = u16::from_le_bytes([count[0], count[1]]);
    if count != u16::MAX {
        return Ok(Some(u64::from(count)));
    }
    // ZIP64 : le localisateur (20 octets) précède et donne la position de l'index.
    let Some(locator) = at
        .checked_sub(20)
        .map(|l| &tail[l..at])
        .filter(|l| l.starts_with(b"PK\x06\x07"))
    else {
        return Ok(Some(u64::from(count)));
    };
    let offset = u64::from_le_bytes(locator[8..16].try_into().expect("8 octets"));
    if offset.checked_add(40).is_none_or(|end| end > length) {
        return Ok(None);
    }
    input.seek(SeekFrom::Start(offset + 32))?;
    let mut total = [0u8; 8];
    input.read_exact(&mut total)?;
    Ok(Some(u64::from_le_bytes(total)))
}

fn dos_to_system(date: Option<zip::DateTime>) -> Option<SystemTime> {
    let naive = NaiveDateTime::try_from(date?).ok()?;
    // Les dates MS-DOS sont exprimées en heure locale.
    Local.from_local_datetime(&naive).earliest().map(SystemTime::from)
}

/// Horodatage UTC à la seconde, plus fiable que la date MS-DOS (2 s, heure locale).
fn exact_time<'a>(fields: impl Iterator<Item = &'a ExtraField>) -> Option<SystemTime> {
    let mut seconds = None;
    for field in fields {
        if let ExtraField::ExtendedTimestamp(stamp) = field {
            seconds = stamp.mod_time().or(seconds);
        }
    }
    Some(UNIX_EPOCH + Duration::from_secs(u64::from(seconds?)))
}

pub fn read(mut input: Input, options: &ReadOptions<'_>, guard: &mut Guard<'_>) -> ArchiveResult<ReadSummary> {
    if let Some(count) = announced_entries(&mut input).map_err(read_error)? {
        guard.announce_entries(count)?;
    }
    input.seek(SeekFrom::Start(0)).map_err(read_error)?;
    let password = options.password.map(|p| p.expose().as_bytes());
    let mut archive = ZipArchive::new(input).map_err(|e| zip_error(e, false))?;
    guard.announce_entries(archive.len() as u64)?;
    let mut any_encrypted = false;
    let mut legacy_crypto = false;

    for index in 0..archive.len() {
        let (name, mut meta, method_is_aes) = {
            let entry = archive.by_index_data(index).map_err(|e| zip_error(e, false))?;
            let name = match entry.name() {
                Ok(name) => name.into_owned(),
                Err(_) => String::from_utf8_lossy(entry.name_raw()).into_owned(),
            };
            let kind = if entry.is_dir() {
                EntryKind::Dir
            } else if entry.is_symlink() {
                EntryKind::Symlink(None)
            } else {
                EntryKind::File
            };
            let meta = EntryMeta {
                path: String::new(),
                kind,
                size: Some(entry.size()),
                compressed: Some(entry.compressed_size()),
                modified: dos_to_system(entry.last_modified()),
                mode: entry.unix_mode(),
                encrypted: entry.encrypted(),
            };
            (name, meta, entry.compression() == CompressionMethod::Aes)
        };
        any_encrypted |= meta.encrypted;
        legacy_crypto |= meta.encrypted && !method_is_aes;
        let rules = PathRules::for_host(true);

        if options.mode == Mode::List || meta.kind == EntryKind::Dir {
            if options.mode == Mode::Read {
                let raw = archive.by_index_raw(index).map_err(|e| zip_error(e, false))?;
                meta.modified = exact_time(raw.extra_data_fields()).or(meta.modified);
            }
            guard.entry(&name, rules, meta)?;
            guard.skip_entry();
            continue;
        }

        let is_link = meta.kind != EntryKind::File;
        let encrypted = meta.encrypted;
        if encrypted && password.is_none() {
            return Err(password_error(false));
        }
        let opened = match password {
            Some(password) if encrypted => archive.by_index_decrypt(index, password),
            _ => archive.by_index(index),
        };
        let mut file = opened.map_err(|e| zip_error(e, password.is_some()))?;
        meta.modified = exact_time(file.extra_data_fields()).or(meta.modified);
        let on_error = |e: io::Error| {
            let e = read_error(e);
            if encrypted && e.code == ErrorCode::CorruptedArchive {
                password_error(true).with_details(e.details.unwrap_or_default())
            } else {
                e
            }
        };
        if is_link {
            let target = read_link_target(&mut file).map_err(|e| if encrypted { password_error(true) } else { e })?;
            meta.kind = EntryKind::Symlink(Some(target));
            guard.entry(&name, rules, meta)?;
            guard.skip_entry();
        } else if guard.entry(&name, rules, meta)? == Some(Action::Read) {
            // La fin du flux déclenche le contrôle CRC32 (ou HMAC pour AES).
            guard.pump(&mut file, &|| None, &on_error)?;
        } else {
            // Accès direct : une entrée non retenue n'est pas décompressée.
            guard.skip_entry();
        }
    }
    let mut warnings = std::mem::take(&mut guard.warnings);
    if legacy_crypto {
        warnings
            .push("Cette archive utilise l'ancien chiffrement ZipCrypto, qui n'est plus une protection fiable.".into());
    }
    Ok(ReadSummary {
        verification: Verification::Passed,
        encrypted: any_encrypted,
        warnings,
    })
}

pub fn write(
    output: Output,
    entries: &[ScannedEntry],
    source: &dyn Source,
    options: &WriteOptions<'_>,
) -> ArchiveResult<Output> {
    let fail = |e: ZipError| match e {
        ZipError::Io(e) => write_error(e),
        other => ArchiveError::new(ErrorCode::Internal, "Écriture de l'archive ZIP impossible.").with_details(other),
    };
    let level = match options.level {
        CompressionLevel::Fast => 1,
        CompressionLevel::Balanced => 6,
        CompressionLevel::Maximum => 9,
    };
    let mut writer = ZipWriter::new(output);
    for (index, entry) in entries.iter().enumerate() {
        let mut file_options: FileOptions<'_, '_, ExtendedFileOptions> = FileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(level))
            .unix_permissions(entry.mode)
            .large_file(entry.size >= ZIP64_THRESHOLD);
        if let Some(modified) = entry.modified {
            let local: DateTime<Local> = modified.into();
            if let Ok(date) = zip::DateTime::try_from(local.naive_local()) {
                file_options = file_options.last_modified_time(date);
            }
            // Horodatage UTC à la seconde, limité à 2038 par le format.
            let seconds = modified
                .duration_since(UNIX_EPOCH)
                .ok()
                .and_then(|d| i32::try_from(d.as_secs()).ok());
            if let Some(seconds) = seconds {
                file_options = file_options
                    .with_extended_timestamp(Some(seconds as u32), None, None)
                    .map_err(fail)?;
            }
        }
        if let (Some(password), true) = (options.password, entry.kind != ScanKind::Dir) {
            file_options = file_options.with_aes_encryption(AesMode::Aes256, password.expose());
        }
        match &entry.kind {
            ScanKind::Dir => {
                writer.add_directory(entry.path.as_str(), file_options).map_err(fail)?;
                source.written(index)?;
            }
            ScanKind::Symlink(target) => {
                writer
                    .add_symlink(entry.path.as_str(), target.as_str(), file_options)
                    .map_err(fail)?;
                source.written(index)?;
            }
            ScanKind::File => {
                writer.start_file(entry.path.as_str(), file_options).map_err(fail)?;
                let mut reader = source.open(index)?;
                copy(&mut *reader, &mut writer)?;
            }
        }
    }
    writer.finish().map_err(fail)
}

pub(crate) fn copy(reader: &mut dyn Read, writer: &mut dyn io::Write) -> ArchiveResult<()> {
    let mut buffer = vec![0u8; BUFFER_SIZE];
    loop {
        let read = match reader.read(&mut buffer) {
            Ok(0) => return Ok(()),
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(ArchiveError::io("Lecture d'un fichier source", e)),
        };
        writer.write_all(&buffer[..read]).map_err(write_error)?;
    }
}
