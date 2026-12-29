use std::cell::RefCell;
use std::collections::HashMap;
use std::fs::File;
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};

use archive_domain::{
    ArchiveError, ArchiveFormat, ArchiveResult, CompressionLevel, CompressionRequest, ErrorCode, JobPhase, Limits,
    Verification,
};
use archive_filesystem::{
    open_source, rename_noclobber, scan_sources, volume_path, JobWorkspace, Scan, ScanKind, ScanOptions, ScannedEntry,
    VolumeWriter, BUFFER_SIZE,
};
use archive_formats::{
    detect_format, read_archive, write_archive, Action, EntryKind, EntryMeta, Mode, ReadOptions, Source, Visitor,
    WriteOptions,
};

use crate::{resolve_destination, JobContext, JobEvent, JobOutcome};

/// Crée une archive. La destination ne voit le nom final qu'une fois l'archive
/// écrite, relue en entier et comparée aux sources.
pub fn compress(request: &CompressionRequest, ctx: &JobContext<'_>) -> ArchiveResult<JobOutcome> {
    request.validate()?;
    let destination = resolve_destination(&request.destination_path)?;
    let final_path = destination.join(&request.archive_name);
    refuse_existing(&final_path)?;

    ctx.emit(JobEvent::AnalysisStarted);
    ctx.enter(JobPhase::Analyzing);
    let options = ScanOptions {
        preserve_structure: request.preserve_structure,
        include_hidden: request.include_hidden_files,
        backslash_separates: matches!(request.format, ArchiveFormat::Zip | ArchiveFormat::SevenZip),
    };
    let scan = scan_sources(
        &request.source_paths,
        &destination,
        options,
        &mut |found| {
            ctx.check()?;
            ctx.update(|t| t.processed_entries = found);
            Ok(())
        },
        &mut |warning| ctx.warn(warning),
    )?;
    ctx.emit(JobEvent::AnalysisCompleted {
        total_bytes: scan.total_bytes,
        file_count: scan.file_count,
        folder_count: scan.folder_count,
    });
    // La taille finale est inconnue : on prévient sans refuser à tort.
    if fs_available(&destination).is_some_and(|free| free < scan.total_bytes) {
        ctx.warn(
            "L'espace libre est inférieur au volume source : l'opération échouera si la compression ne suffit pas.",
        );
    }

    let mut workspace = JobWorkspace::create(&ctx.temp_root, ctx.id)?;
    let partial = workspace.reserve(&destination, "partial")?;
    let result = build_and_publish(request, ctx, &scan, &partial, &final_path);
    workspace.cleanup();
    let (output_path, final_bytes, volume_count) = result?;

    Ok(JobOutcome {
        output_path: output_path.to_string_lossy().into_owned(),
        original_bytes: scan.total_bytes,
        final_bytes,
        elapsed_ms: ctx.elapsed_ms(),
        verification: Verification::Passed,
        file_count: scan.file_count,
        folder_count: scan.folder_count,
        volume_count,
        skipped_count: 0,
        renamed_count: 0,
        overwritten_count: 0,
        warning_count: ctx.close_warnings(),
    })
}

pub(crate) fn fs_available(path: &Path) -> Option<u64> {
    fs4::available_space(path).ok()
}

fn refuse_existing(final_path: &Path) -> ArchiveResult<()> {
    for path in [final_path.to_path_buf(), volume_path(final_path, Some(0))] {
        if path.symlink_metadata().is_ok() {
            return Err(ArchiveError::new(
                ErrorCode::FileExists,
                "Une archive du même nom existe déjà dans la destination. Choisissez un autre nom.",
            )
            .with_details(path.display()));
        }
    }
    Ok(())
}

/// Cœurs accordés au codec. Le niveau Maximum de Zstandard réserve plusieurs
/// dizaines de Mio par fil : il est limité à deux (docs/BENCHMARKS.md).
fn threads(request: &CompressionRequest) -> u32 {
    if !request.parallel || !request.format.capabilities().parallel {
        return 1;
    }
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get() as u32);
    let cap = if request.level == CompressionLevel::Maximum {
        2
    } else {
        4
    };
    cores.min(cap)
}

fn build_and_publish(
    request: &CompressionRequest,
    ctx: &JobContext<'_>,
    scan: &Scan,
    partial: &Path,
    final_path: &Path,
) -> ArchiveResult<(PathBuf, u64, u32)> {
    let output = VolumeWriter::create(partial, request.volume_bytes).map_err(|e| {
        let e = ArchiveError::io("Écriture dans la destination", e);
        if e.code == ErrorCode::PermissionDenied {
            ArchiveError::new(
                ErrorCode::PermissionDenied,
                "La destination n'autorise pas l'écriture. Choisissez un autre dossier.",
            )
        } else {
            e
        }
    })?;
    ctx.update(|t| {
        t.processed_entries = 0;
        t.total_entries = Some(scan.entries.len() as u64);
        t.total_bytes = Some(scan.total_bytes);
    });
    ctx.enter(JobPhase::Compressing);
    let sources = Sources {
        ctx,
        entries: &scan.entries,
        checksums: RefCell::new(vec![None; scan.entries.len()]),
    };
    let options = WriteOptions {
        level: request.level,
        threads: threads(request),
        password: request.password.as_ref(),
    };
    let volumes = write_archive(output, request.format, &scan.entries, &sources, &options)?;
    let (partials, final_bytes) = (volumes.paths(), volumes.len());
    drop(volumes);

    ctx.enter(JobPhase::Verifying);
    verify(
        request,
        ctx,
        &scan.entries,
        &sources.checksums.into_inner(),
        &partials[0],
    )?;

    ctx.check()?;
    ctx.enter(JobPhase::Publishing);
    let split = request.volume_bytes.is_some();
    let targets: Vec<PathBuf> = (0..partials.len())
        // Un seul volume produit : inutile de garder le suffixe `.001`.
        .map(|i| volume_path(final_path, (split && partials.len() > 1).then_some(i)))
        .collect();
    for (done, (from, to)) in partials.iter().zip(&targets).enumerate() {
        if let Err(e) = rename_noclobber(from, to) {
            // Une série incomplète est inutilisable : retour aux noms de travail.
            for (from, to) in partials.iter().zip(&targets).take(done) {
                let _ = rename_noclobber(to, from);
            }
            return Err(ArchiveError::io("Publication de l'archive", e));
        }
    }
    Ok((targets[0].clone(), final_bytes, targets.len() as u32))
}

struct Sources<'a> {
    ctx: &'a JobContext<'a>,
    entries: &'a [ScannedEntry],
    /// CRC32 de ce qui a réellement été lu, comparé ensuite à l'archive relue.
    checksums: RefCell<Vec<Option<u32>>>,
}

impl Source for Sources<'_> {
    fn open(&self, index: usize) -> ArchiveResult<Box<dyn Read + '_>> {
        let entry = &self.entries[index];
        self.ctx.check()?;
        self.ctx.update(|t| t.current_item.clone_from(&entry.path));
        Ok(Box::new(ExactReader {
            file: BufReader::with_capacity(BUFFER_SIZE, open_source(&entry.source)?),
            remaining: entry.size,
            hasher: Some(crc32fast::Hasher::new()),
            index,
            sources: self,
        }))
    }

    fn written(&self, index: usize) -> ArchiveResult<()> {
        self.checksums.borrow_mut()[index] = Some(0);
        self.ctx.update(|t| t.processed_entries += 1);
        self.ctx.check()
    }
}

/// Fournit exactement la taille annoncée dans l'en-tête, même si le fichier
/// grandit pendant la lecture ; échoue s'il raccourcit.
struct ExactReader<'a> {
    file: BufReader<File>,
    remaining: u64,
    hasher: Option<crc32fast::Hasher>,
    index: usize,
    sources: &'a Sources<'a>,
}

impl Read for ExactReader<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let ctx = self.sources.ctx;
        ctx.check().map_err(ArchiveError::into_io)?;
        if buf.is_empty() {
            return Ok(0);
        }
        if self.remaining == 0 {
            if let Some(hasher) = self.hasher.take() {
                self.sources.checksums.borrow_mut()[self.index] = Some(hasher.finalize());
                ctx.update(|t| t.processed_entries += 1);
            }
            return Ok(0);
        }
        let wanted = buf.len().min(usize::try_from(self.remaining).unwrap_or(usize::MAX));
        let entry = &self.sources.entries[self.index];
        let n = self
            .file
            .read(&mut buf[..wanted])
            .map_err(|e| ArchiveError::io("Lecture d'un fichier source", e).into_io())?;
        if n == 0 {
            return Err(ArchiveError::new(
                ErrorCode::SourceChanged,
                format!("« {} » a été modifié pendant la compression.", entry.path),
            )
            .into_io());
        }
        self.remaining -= n as u64;
        if let Some(hasher) = &mut self.hasher {
            hasher.update(&buf[..n]);
        }
        ctx.update(|t| t.processed_bytes += n as u64);
        Ok(n)
    }
}

/// Relit l'archive écrite et la compare entrée par entrée aux sources.
fn verify(
    request: &CompressionRequest,
    ctx: &JobContext<'_>,
    entries: &[ScannedEntry],
    checksums: &[Option<u32>],
    archive: &Path,
) -> ArchiveResult<()> {
    let failed = |why: String| {
        ArchiveError::new(
            ErrorCode::VerificationFailed,
            "L'archive créée ne correspond pas aux sources. Elle a été supprimée.",
        )
        .with_details(why)
    };
    if detect_format(archive)? != request.format {
        return Err(failed("format inattendu".into()));
    }
    let mut visitor = VerifyVisitor {
        ctx,
        expected: entries
            .iter()
            .zip(checksums)
            .map(|(entry, crc)| (entry.path.as_str(), (entry, crc.unwrap_or(0))))
            .collect(),
        current: None,
        mismatch: None,
    };
    // Nos propres données : les seuils anti-bombe ne s'appliquent pas.
    let limits = Limits {
        max_entries: u64::MAX,
        max_total_bytes: u64::MAX,
        max_entry_bytes: u64::MAX,
        max_depth: u32::MAX,
        max_path_bytes: u32::MAX,
        max_ratio: u64::MAX,
        max_duration_seconds: 365 * 24 * 3600,
        ..Limits::default()
    };
    let options = ReadOptions {
        password: request.password.as_ref(),
        limits: &limits,
        mode: Mode::Read,
    };
    let result = read_archive(archive, request.format, &options, &mut visitor);
    if let Some(path) = visitor.mismatch {
        return Err(failed(format!("contenu différent pour « {path} »")));
    }
    match result {
        Err(e) if e.is_cancelled() || e.code == ErrorCode::DiskFull => return Err(e),
        Err(e) => return Err(failed(e.to_string())),
        Ok(summary) if summary.verification != Verification::Passed => {
            return Err(failed("somme de contrôle absente".into()))
        }
        Ok(_) => {}
    }
    if let Some(missing) = visitor.expected.keys().next() {
        return Err(failed(format!("entrée absente : « {missing} »")));
    }
    Ok(())
}

struct VerifyVisitor<'a> {
    ctx: &'a JobContext<'a>,
    expected: HashMap<&'a str, (&'a ScannedEntry, u32)>,
    current: Option<(String, u32, crc32fast::Hasher)>,
    mismatch: Option<String>,
}

impl VerifyVisitor<'_> {
    fn reject<T>(&mut self, path: &str) -> ArchiveResult<T> {
        self.mismatch = Some(path.to_string());
        Err(ArchiveError::corrupted("vérification"))
    }
}

impl Visitor for VerifyVisitor<'_> {
    fn entry(&mut self, meta: &EntryMeta) -> ArchiveResult<Action> {
        let Some((entry, crc)) = self.expected.remove(meta.path.as_str()) else {
            return self.reject(&meta.path);
        };
        let same = match (&entry.kind, &meta.kind) {
            (ScanKind::Dir, EntryKind::Dir) => true,
            (ScanKind::File, EntryKind::File) => meta.size == Some(entry.size),
            (ScanKind::Symlink(a), EntryKind::Symlink(Some(b))) => a == b,
            _ => false,
        };
        if !same {
            return self.reject(&meta.path);
        }
        if entry.kind != ScanKind::File {
            return Ok(Action::Skip);
        }
        self.ctx.update(|t| t.current_item.clone_from(&meta.path));
        self.current = Some((meta.path.clone(), crc, crc32fast::Hasher::new()));
        Ok(Action::Read)
    }

    fn data(&mut self, chunk: &[u8]) -> ArchiveResult<()> {
        if let Some((_, _, hasher)) = &mut self.current {
            hasher.update(chunk);
        }
        Ok(())
    }

    fn end_entry(&mut self) -> ArchiveResult<()> {
        match self.current.take() {
            Some((path, expected, hasher)) => {
                if hasher.finalize() == expected {
                    Ok(())
                } else {
                    self.reject(&path)
                }
            }
            None => Ok(()),
        }
    }

    fn tick(&mut self, _ratio: Option<f64>) -> ArchiveResult<()> {
        self.ctx.tick()
    }
}
