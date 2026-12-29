use std::cell::RefCell;
use std::io::{self, Read};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use archive_domain::{ArchiveError, ArchiveResult, CompressionLevel, ErrorCode, Limits, Verification};
use archive_filesystem::{PathRules, ScanKind, ScannedEntry};
use sevenz_rust2::encoder_options::{AesEncoderOptions, Lzma2Options};
use sevenz_rust2::{
    ArchiveEntry, ArchiveReader, ArchiveWriter, EncoderConfiguration, EncoderMethod, EntryDecision, Error,
    NtTime, Password, SourceReader,
};

use crate::{
    password_error, read_link_target, write_error, Action, EntryKind, EntryMeta, Guard, Input, Mode, Output,
    ReadOptions, ReadSummary, Source, WriteOptions,
};

/// Mémoire maximale accordée au décodeur : couvre les dictionnaires de 256 Mio
/// tout en refusant ceux qui épuiseraient la machine.
const DECODER_MEMORY_KIB: usize = 512 * 1024;
/// Petits fichiers compressés ensemble (bloc solide), dans ces limites.
const SOLID_BYTES: u64 = 64 * 1024 * 1024;
const SOLID_FILES: usize = 2000;

const FILETIME_UNIX_EPOCH: u64 = 116_444_736_000_000_000;
const UNIX_ATTRIBUTES: u32 = 0x8000;
const S_IFMT: u32 = 0o170_000;
const S_IFLNK: u32 = 0o120_000;
const S_IFREG: u32 = 0o100_000;
const S_IFDIR: u32 = 0o040_000;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

pub(crate) fn filetime_to_system(ticks: u64) -> Option<SystemTime> {
    let since_epoch = ticks.checked_sub(FILETIME_UNIX_EPOCH)?;
    UNIX_EPOCH.checked_add(Duration::new(
        since_epoch / 10_000_000,
        (since_epoch % 10_000_000) as u32 * 100,
    ))
}

fn map_error(e: Error, password_given: bool) -> ArchiveError {
    match e {
        Error::Io(e, _) | Error::FileOpen(e, _) => io_error(e),
        Error::PasswordRequired => password_error(password_given),
        Error::MaybeBadPassword(_) => password_error(password_given),
        Error::MaxMemLimited { .. } => Limits::exceeded("mémoire nécessaire à la décompression 7Z"),
        Error::EntryLimitExceeded { .. } => Limits::exceeded("trop d'entrées dans l'archive"),
        Error::UnsupportedCompressionMethod(_)
        | Error::Unsupported(_)
        | Error::UnsupportedVersion { .. }
        | Error::ExternalUnsupported => ArchiveError::new(
            ErrorCode::UnsupportedFormat,
            "Cette archive 7Z utilise une méthode non prise en charge.",
        )
        .with_details(e),
        other => ArchiveError::corrupted(other),
    }
}

fn io_error(e: io::Error) -> ArchiveError {
    if e.get_ref().is_some_and(|i| i.is::<ArchiveError>()) || e.raw_os_error().is_some() {
        ArchiveError::io("Lecture de l'archive", e)
    } else {
        ArchiveError::corrupted(e)
    }
}

fn describe(entry: &ArchiveEntry, encrypted: bool) -> EntryMeta {
    let attributes = entry.windows_attributes;
    let unix_mode = (entry.has_windows_attributes && attributes & UNIX_ATTRIBUTES != 0).then_some(attributes >> 16);
    let is_link = unix_mode.is_some_and(|m| m & S_IFMT == S_IFLNK)
        || (entry.has_windows_attributes && attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 && !entry.is_directory);
    EntryMeta {
        path: String::new(),
        kind: if entry.is_directory {
            EntryKind::Dir
        } else if is_link {
            EntryKind::Symlink(None)
        } else {
            EntryKind::File
        },
        size: Some(entry.size),
        compressed: None,
        modified: entry
            .has_last_modified_date
            .then(|| filetime_to_system(entry.last_modified_date.into()))
            .flatten(),
        mode: unix_mode,
        encrypted: encrypted && entry.has_stream,
    }
}

pub fn read(input: Input, options: &ReadOptions<'_>, guard: &mut Guard<'_>) -> ArchiveResult<ReadSummary> {
    let given = options.password.is_some();
    let password = options
        .password
        .map_or_else(Password::empty, |p| Password::new(p.expose()));
    let mut reader = ArchiveReader::new_with_memory_limit(input, password, DECODER_MEMORY_KIB)
        .map_err(|e| map_error(e, given))?;
    // Un seul fil de décodage : la mémoire reste bornée par la limite ci-dessus.
    reader.set_thread_count(1);
    let archive = reader.archive();
    guard.announce_entries(archive.files.len() as u64)?;
    let encrypted = archive.blocks.iter().any(|block| {
        block
            .coders
            .iter()
            .any(|coder| coder.encoder_method_id() == EncoderMethod::ID_AES256_SHA256)
    });
    let rules = PathRules::for_host(true);
    let summary = |guard: &mut Guard<'_>| ReadSummary {
        verification: Verification::Passed,
        encrypted,
        warnings: std::mem::take(&mut guard.warnings),
    };

    if options.mode == Mode::List {
        for entry in archive.files.iter().filter(|e| !e.is_anti_item) {
            guard.entry(&entry.name, rules, describe(entry, encrypted))?;
            guard.skip_entry();
        }
        return Ok(summary(guard));
    }
    if encrypted && !given {
        return Err(password_error(false));
    }

    let mut failure = None;
    let result = reader.for_each_entries_with_decision(|entry, data| {
        let mut handle = || -> ArchiveResult<()> {
            if entry.is_anti_item {
                return Ok(());
            }
            let mut meta = describe(entry, encrypted);
            match meta.kind {
                EntryKind::Symlink(_) => {
                    meta.kind = EntryKind::Symlink(Some(read_link_target(data)?));
                    guard.entry(&entry.name, rules, meta)?;
                    guard.skip_entry();
                }
                EntryKind::File => match guard.entry(&entry.name, rules, meta)? {
                    // Bloc solide : une entrée non retenue doit être décodée quand même.
                    Some(Action::Read | Action::Skip) => guard.pump(data, &|| None, &io_error)?,
                    None => guard.skip_entry(),
                },
                _ => {
                    guard.entry(&entry.name, rules, meta)?;
                    guard.skip_entry();
                }
            }
            Ok(())
        };
        handle().map(|()| EntryDecision::Continue).map_err(|e| {
            failure = Some(e);
            Error::Other("arrêt demandé".into())
        })
    });
    let error = match (failure, result) {
        (Some(e), _) => e,
        (None, Err(e)) => map_error(e, given),
        (None, Ok(())) => return Ok(summary(guard)),
    };
    // Avec une mauvaise clé, le flux déchiffré n'est que du bruit.
    Err(if encrypted && error.code == ErrorCode::CorruptedArchive {
        password_error(true).with_details(error.details.unwrap_or_default())
    } else {
        error
    })
}

/// Lecteur ouvert au premier octet et refermé à la fin : un bloc solide peut
/// regrouper des milliers de fichiers sans épuiser les descripteurs.
struct Lazy<'a> {
    source: &'a dyn Source,
    index: usize,
    reader: Option<Box<dyn Read + 'a>>,
    done: bool,
}

impl Read for Lazy<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.done {
            return Ok(0);
        }
        if self.reader.is_none() {
            self.reader = Some(self.source.open(self.index).map_err(ArchiveError::into_io)?);
        }
        let n = self.reader.as_mut().expect("lecteur ouvert").read(buf)?;
        if n == 0 && !buf.is_empty() {
            self.done = true;
            self.reader = None;
        }
        Ok(n)
    }
}

fn new_entry(entry: &ScannedEntry) -> ArchiveEntry {
    let is_dir = entry.kind == ScanKind::Dir;
    let mut out = if is_dir {
        ArchiveEntry::new_directory(&entry.path)
    } else {
        ArchiveEntry::new_file(&entry.path)
    };
    if let Some(date) = entry.modified.and_then(|m| NtTime::try_from(m).ok()) {
        out.last_modified_date = date;
        out.has_last_modified_date = true;
    }
    let file_type = match entry.kind {
        ScanKind::Dir => S_IFDIR,
        ScanKind::Symlink(_) => S_IFLNK,
        ScanKind::File => S_IFREG,
    };
    // Même convention que 7-Zip sous Unix : mode dans les 16 bits de poids fort.
    let dos = if is_dir { 0x10 } else { 0x20 };
    out.has_windows_attributes = true;
    out.windows_attributes = dos | UNIX_ATTRIBUTES | ((file_type | entry.mode) << 16);
    out
}

pub fn write(
    output: Output,
    entries: &[ScannedEntry],
    source: &dyn Source,
    options: &WriteOptions<'_>,
) -> ArchiveResult<Output> {
    let fail = |e: Error| match e {
        Error::Io(e, _) => write_error(e),
        other => ArchiveError::new(ErrorCode::Internal, "Écriture de l'archive 7Z impossible.").with_details(other),
    };
    // Dictionnaires bornés : le compresseur LZMA2 occupe environ onze fois
    // leur taille en mémoire.
    let (level, dictionary) = match options.level {
        CompressionLevel::Fast => (1, 1 << 20),
        CompressionLevel::Balanced => (5, 8 << 20),
        CompressionLevel::Maximum => (9, 16 << 20),
    };
    let mut lzma = Lzma2Options::from_level(level);
    lzma.set_dictionary_size(dictionary);
    let mut methods: Vec<EncoderConfiguration> = Vec::new();
    if let Some(password) = options.password {
        methods.push(AesEncoderOptions::new(Password::new(password.expose())).into());
    }
    methods.push(lzma.into());

    let mut writer = ArchiveWriter::new(output).map_err(fail)?;
    writer.set_content_methods(methods);
    // Les noms de fichiers sont chiffrés avec le contenu.
    writer.set_encrypt_header(options.password.is_some());

    let batch: RefCell<Vec<usize>> = RefCell::new(Vec::new());
    let mut batch_bytes = 0u64;
    let flush = |writer: &mut ArchiveWriter<Output>| -> ArchiveResult<()> {
        let indexes = std::mem::take(&mut *batch.borrow_mut());
        if indexes.is_empty() {
            return Ok(());
        }
        let headers = indexes.iter().map(|&i| new_entry(&entries[i])).collect();
        let readers = indexes
            .iter()
            .map(|&index| {
                SourceReader::new(Lazy {
                    source,
                    index,
                    reader: None,
                    done: false,
                })
            })
            .collect();
        writer.push_archive_entries(headers, readers).map_err(fail)?;
        Ok(())
    };
    for (index, entry) in entries.iter().enumerate() {
        match &entry.kind {
            ScanKind::File if entry.size > 0 => {
                if batch_bytes + entry.size > SOLID_BYTES || batch.borrow().len() >= SOLID_FILES {
                    flush(&mut writer)?;
                    batch_bytes = 0;
                }
                batch.borrow_mut().push(index);
                batch_bytes += entry.size;
            }
            ScanKind::Symlink(target) => {
                writer
                    .push_archive_entry(new_entry(entry), Some(target.as_bytes()))
                    .map_err(fail)?;
                source.written(index)?;
            }
            _ => {
                writer
                    .push_archive_entry(new_entry(entry), None::<&[u8]>)
                    .map_err(fail)?;
                source.written(index)?;
            }
        }
    }
    flush(&mut writer)?;
    writer.finish().map_err(write_error)
}
