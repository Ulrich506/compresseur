use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use archive_domain::{ArchiveError, ArchiveResult, ConflictPolicy, ErrorCode, ExtractionRequest, JobPhase, Limits};
use archive_filesystem::{
    ensure_dir_within, normalize_entry_path, numbered_name, rename_noclobber, rename_replace, safe_link_target,
    JobWorkspace, PathRules, VolumeReader,
};
use archive_formats::{detect_format, read_archive, Action, EntryKind, EntryMeta, Mode, ReadOptions, Visitor};

use crate::compress::fs_available;
use crate::{resolve_destination, JobContext, JobEvent, JobOutcome};

/// Extrait une archive : staging dans la destination, contrôle d'intégrité
/// jusqu'à la fin du flux, puis publication selon la politique de conflit.
pub fn extract(request: &ExtractionRequest, ctx: &JobContext<'_>) -> ArchiveResult<JobOutcome> {
    request.limits.validate()?;
    let destination = resolve_destination(&request.destination_path)?;
    ctx.emit(JobEvent::AnalysisStarted);
    ctx.enter(JobPhase::Analyzing);
    let archive_path = Path::new(&request.archive_path);
    if !archive_path.is_absolute() {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "Le chemin de l'archive n'est pas absolu.",
        ));
    }
    let format = detect_format(archive_path)?;
    let archive_bytes = VolumeReader::open(archive_path)?.len();
    if let (Some(needed), Some(free)) = (request.expected_bytes, fs_available(&destination)) {
        if needed > free {
            return Err(ArchiveError::new(
                ErrorCode::DiskFull,
                "Espace disque insuffisant dans la destination pour extraire cette sélection.",
            )
            .with_details(format!("nécessaire : {needed} octets, libre : {free}")));
        }
    }
    let selection = match &request.selected_entries {
        None => None,
        Some(paths) if paths.is_empty() => {
            return Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "Aucun élément sélectionné.",
            ))
        }
        Some(paths) => Some(paths.iter().cloned().collect::<HashSet<_>>()),
    };
    ctx.emit(JobEvent::AnalysisCompleted {
        total_bytes: request.expected_bytes.unwrap_or(0),
        file_count: request.expected_entries.unwrap_or(0),
        folder_count: 0,
    });

    let mut workspace = JobWorkspace::create(&ctx.temp_root, ctx.id)?;
    let staging = workspace.reserve(&destination, "staging")?;
    let result = (|| {
        create_staging(&staging)?;
        ctx.update(|t| {
            t.total_bytes = request.expected_bytes;
            t.total_entries = request.expected_entries;
        });
        ctx.enter(JobPhase::Extracting);
        let mut stage = Stage {
            ctx,
            root: &staging,
            limits: &request.limits,
            selection,
            matched: HashSet::new(),
            dirs: BTreeMap::new(),
            links: Vec::new(),
            open: None,
            files: 0,
            folders: 0,
            uses_ratio: request.expected_bytes.is_none(),
        };
        let options = ReadOptions {
            password: request.password.as_ref(),
            limits: &request.limits,
            mode: Mode::Read,
        };
        let summary = read_archive(archive_path, format, &options, &mut stage)?;
        for warning in summary.warnings {
            ctx.warn(warning);
        }
        stage.create_links()?;
        stage.report_unmatched();
        if stage.files + stage.folders == 0 {
            return Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "Aucun élément de l'archive n'a pu être extrait.",
            ));
        }
        ctx.enter(JobPhase::Verifying);
        ctx.check()?;
        ctx.enter(JobPhase::Publishing);
        let mut publisher = Publisher {
            ctx,
            staging: &staging,
            destination: &destination,
            policy: request.conflict_policy,
            dirs: &stage.dirs,
            published: 0,
            skipped: 0,
            renamed: 0,
            overwritten: 0,
            roots: Vec::new(),
        };
        publisher
            .publish_dir("", "")
            .map_err(|e| publisher.explain(e, stage.files))?;
        Ok((summary.verification, stage.files, stage.folders, publisher.finish()))
    })();
    workspace.cleanup();
    let (verification, file_count, folder_count, published) = result?;

    let output = match published.roots.as_slice() {
        [only] => only.clone(),
        _ => destination,
    };
    Ok(JobOutcome {
        output_path: output.to_string_lossy().into_owned(),
        original_bytes: archive_bytes,
        final_bytes: ctx.processed_bytes(),
        elapsed_ms: ctx.elapsed_ms(),
        verification,
        file_count,
        folder_count,
        volume_count: 1,
        skipped_count: published.skipped,
        renamed_count: published.renamed,
        overwritten_count: published.overwritten,
        warning_count: ctx.close_warnings(),
    })
}

fn create_staging(path: &Path) -> ArchiveResult<()> {
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder
        .create(path)
        .map_err(|e| ArchiveError::io("Écriture dans la destination", e))
}

#[derive(Debug, Clone, Copy)]
struct DirMeta {
    mode: Option<u32>,
    modified: Option<SystemTime>,
}

struct Stage<'a> {
    ctx: &'a JobContext<'a>,
    root: &'a Path,
    limits: &'a Limits,
    selection: Option<HashSet<String>>,
    matched: HashSet<String>,
    dirs: BTreeMap<String, DirMeta>,
    links: Vec<(String, String)>,
    open: Option<(File, Option<u32>, Option<SystemTime>)>,
    files: u64,
    folders: u64,
    uses_ratio: bool,
}

fn parent_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(parent, _)| parent)
}

fn duplicate(path: &str) -> ArchiveError {
    ArchiveError::new(
        ErrorCode::DuplicateEntry,
        "L'archive contient plusieurs entrées en conflit pour le même chemin. L'opération est refusée.",
    )
    .with_details(path)
}

fn write_error(path: &str, e: io::Error) -> ArchiveError {
    if e.kind() == io::ErrorKind::AlreadyExists {
        duplicate(path)
    } else {
        ArchiveError::io("Écriture d'un fichier extrait", e)
    }
}

impl Stage<'_> {
    /// Une entrée est retenue si elle, ou l'un de ses dossiers parents, l'est.
    fn is_selected(&mut self, path: &str) -> bool {
        let Some(selection) = &self.selection else {
            return true;
        };
        let mut candidate = path;
        loop {
            if selection.contains(candidate) {
                if !self.matched.contains(candidate) {
                    self.matched.insert(candidate.to_string());
                }
                return true;
            }
            match candidate.rsplit_once('/') {
                Some((parent, _)) => candidate = parent,
                None => return false,
            }
        }
    }

    fn report_unmatched(&self) {
        let Some(selection) = &self.selection else { return };
        for path in selection.difference(&self.matched) {
            self.ctx
                .warn(format!("Élément sélectionné absent de l'archive : {path}"));
        }
    }

    /// Le chemin est revalidé ici, juste avant l'écriture.
    fn target(&self, path: &str) -> ArchiveResult<PathBuf> {
        let checked = normalize_entry_path(path, self.limits, PathRules::for_host(false))?;
        if checked != path {
            return Err(ArchiveError::new(
                ErrorCode::UnsafePath,
                "Chemin dangereux dans l'archive.",
            ));
        }
        let name = path.rsplit('/').next().unwrap_or(path);
        ensure_dir_within(self.root, parent_of(path))
            .map(|dir| dir.join(name))
            .map_err(|e| {
                if e.code == ErrorCode::UnsafePath {
                    duplicate(path)
                } else {
                    e
                }
            })
    }

    fn link_hard(&mut self, path: &str, raw_target: &str) -> ArchiveResult<()> {
        let source = normalize_entry_path(raw_target, self.limits, PathRules::for_host(false))?;
        let original = self.root.join(&source);
        let usable = !source.is_empty()
            && ensure_dir_within(self.root, parent_of(&source)).is_ok()
            && fs::symlink_metadata(&original).is_ok_and(|m| m.is_file());
        if !usable {
            self.ctx.warn(format!(
                "Lien physique non extrait : « {path} » dépend de « {source} », qui n'est pas dans la sélection."
            ));
            return Ok(());
        }
        let target = self.target(path)?;
        // Un lien plutôt qu'une copie : aucune archive ne peut ainsi multiplier
        // l'espace occupé.
        match fs::hard_link(&original, &target) {
            Ok(()) => self.files += 1,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(duplicate(path)),
            Err(_) => self.ctx.warn(format!(
                "Lien physique non pris en charge par ce disque, non extrait : {path}"
            )),
        }
        Ok(())
    }

    /// Les liens sont créés en dernier : aucun fichier ne peut les traverser.
    fn create_links(&mut self) -> ArchiveResult<()> {
        for (path, link_target) in std::mem::take(&mut self.links) {
            self.ctx.check()?;
            let target = self.target(&path)?;
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(&link_target, &target).map_err(|e| write_error(&path, e))?;
                self.files += 1;
            }
            #[cfg(not(unix))]
            {
                let _ = target;
                self.ctx.warn(format!(
                    "Lien symbolique non extrait sur ce système : {path} → {link_target}"
                ));
            }
        }
        Ok(())
    }
}

impl Visitor for Stage<'_> {
    fn entry(&mut self, meta: &EntryMeta) -> ArchiveResult<Action> {
        let path = meta.path.as_str();
        if meta.kind == EntryKind::Dir {
            let details = DirMeta {
                mode: meta.mode,
                modified: meta.modified,
            };
            self.dirs.insert(path.to_string(), details);
        }
        if !self.is_selected(path) {
            return Ok(Action::Skip);
        }
        self.ctx.update(|t| {
            t.current_item.clear();
            t.current_item.push_str(path);
            t.processed_entries += u64::from(meta.kind != EntryKind::Dir);
        });
        match &meta.kind {
            EntryKind::Dir => {
                ensure_dir_within(self.root, path).map_err(|e| {
                    if e.code == ErrorCode::UnsafePath {
                        duplicate(path)
                    } else {
                        e
                    }
                })?;
                self.folders += 1;
            }
            EntryKind::File => {
                let target = self.target(path)?;
                let file = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(target)
                    .map_err(|e| write_error(path, e))?;
                self.open = Some((file, meta.mode, meta.modified));
                return Ok(Action::Read);
            }
            EntryKind::Symlink(Some(target)) if safe_link_target(path, target) => {
                self.links.push((path.to_string(), target.clone()));
            }
            EntryKind::Symlink(_) => self.ctx.warn(format!(
                "Lien symbolique refusé (il sort du dossier d'extraction) : {path}"
            )),
            EntryKind::Hardlink(target) => self.link_hard(path, target)?,
            EntryKind::Special => self.ctx.warn(format!("Fichier spécial non extrait : {path}")),
        }
        Ok(Action::Skip)
    }

    fn data(&mut self, chunk: &[u8]) -> ArchiveResult<()> {
        let (file, _, _) = self.open.as_mut().expect("fichier ouvert");
        file.write_all(chunk)
            .map_err(|e| ArchiveError::io("Écriture d'un fichier extrait", e))?;
        self.ctx.update(|t| t.processed_bytes += chunk.len() as u64);
        Ok(())
    }

    fn end_entry(&mut self) -> ArchiveResult<()> {
        let (file, mode, modified) = self.open.take().expect("fichier ouvert");
        let apply = || -> io::Result<()> {
            if let Some(time) = modified {
                file.set_modified(time)?;
            }
            set_mode(&file, mode)
        };
        apply().map_err(|e| ArchiveError::io("Écriture des métadonnées", e))?;
        self.files += 1;
        Ok(())
    }

    fn tick(&mut self, ratio: Option<f64>) -> ArchiveResult<()> {
        if self.uses_ratio && ratio.is_some() {
            self.ctx.update(|t| t.ratio_hint = ratio);
        }
        self.ctx.tick()
    }
}

#[cfg(unix)]
fn set_mode(file: &File, mode: Option<u32>) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    match mode {
        // SUID, SGID et sticky ne sont jamais restaurés.
        Some(mode) => file.set_permissions(fs::Permissions::from_mode(mode & 0o777)),
        None => Ok(()),
    }
}

#[cfg(not(unix))]
fn set_mode(_: &File, _: Option<u32>) -> io::Result<()> {
    Ok(())
}

fn apply_dir_meta(path: &Path, meta: DirMeta) {
    #[cfg(unix)]
    if let Some(mode) = meta.mode {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(mode & 0o777));
    }
    #[cfg(not(unix))]
    let _ = meta.mode;
    if let Some(time) = meta.modified {
        let _ = filetime::set_file_mtime(path, time.into());
    }
}

struct Publisher<'a> {
    ctx: &'a JobContext<'a>,
    staging: &'a Path,
    destination: &'a Path,
    policy: ConflictPolicy,
    dirs: &'a BTreeMap<String, DirMeta>,
    published: u64,
    skipped: u64,
    renamed: u64,
    overwritten: u64,
    roots: Vec<PathBuf>,
}

struct Published {
    skipped: u64,
    renamed: u64,
    overwritten: u64,
    roots: Vec<PathBuf>,
}

fn join(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

fn count_files(path: &Path) -> u64 {
    match fs::read_dir(path) {
        Ok(children) => children
            .flatten()
            .map(|c| match c.file_type() {
                Ok(t) if t.is_dir() => count_files(&c.path()),
                _ => 1,
            })
            .sum(),
        Err(_) => 1,
    }
}

impl Publisher<'_> {
    /// Publie le contenu de `staged` (relatif au staging) dans `dest` (relatif à
    /// la destination). Un dossier absent est déplacé d'un bloc.
    fn publish_dir(&mut self, staged: &str, dest: &str) -> ArchiveResult<()> {
        let source_dir = self.staging.join(staged);
        let mut names: Vec<_> = fs::read_dir(&source_dir)
            .and_then(|children| children.map(|c| c.map(|c| c.file_name())).collect::<io::Result<_>>())
            .map_err(|e| ArchiveError::io("Publication", e))?;
        names.sort();
        for name in names {
            let source = source_dir.join(&name);
            let name = name.to_string_lossy().into_owned();
            let staged_path = join(staged, &name);
            self.publish_one(&source, &staged_path, dest, &name)?;
        }
        Ok(())
    }

    fn publish_one(&mut self, source: &Path, staged_path: &str, dest: &str, name: &str) -> ArchiveResult<()> {
        // Contrôle immédiatement avant l'écriture : aucun composant du chemin de
        // destination ne doit être un lien symbolique.
        let dest_dir = ensure_dir_within(self.destination, dest)?;
        let target = dest_dir.join(name);
        let fail = |e| ArchiveError::io("Publication", e);
        match rename_noclobber(source, &target) {
            Ok(()) => {
                self.record(staged_path, target);
                return Ok(());
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
            // Certains systèmes signalent ainsi un dossier existant.
            Err(e) if e.kind() == io::ErrorKind::DirectoryNotEmpty => {}
            Err(e) => return Err(fail(e)),
        }
        let staged_is_dir = fs::symlink_metadata(source).map_err(fail)?.is_dir();
        let existing = fs::symlink_metadata(&target).map_err(fail)?;
        if staged_is_dir && existing.is_dir() {
            if dest.is_empty() {
                self.roots.push(target);
            }
            return self.publish_dir(staged_path, &join(dest, name));
        }
        let shown = join(dest, name);
        match self.policy {
            ConflictPolicy::Skip => {
                self.skipped += if staged_is_dir { count_files(source) } else { 1 };
                self.ctx.warn(format!("Ignoré, un élément existe déjà : {shown}"));
                return Ok(());
            }
            ConflictPolicy::Overwrite if !staged_is_dir && !existing.is_dir() => {
                rename_replace(source, &target).map_err(fail)?;
                self.overwritten += 1;
                self.record(staged_path, target);
                return Ok(());
            }
            ConflictPolicy::Overwrite => self.ctx.warn(format!(
                "Un dossier n'est jamais remplacé par un fichier, ni l'inverse : « {shown} » est renommé."
            )),
            ConflictPolicy::Rename => {}
        }
        for number in 2..10_000 {
            let candidate = numbered_name(name, number, staged_is_dir);
            let target = dest_dir.join(&candidate);
            match rename_noclobber(source, &target) {
                Ok(()) => {
                    self.renamed += 1;
                    self.ctx
                        .warn(format!("Renommé pour éviter un conflit : {shown} → {candidate}"));
                    self.record(staged_path, target);
                    return Ok(());
                }
                Err(e)
                    if matches!(
                        e.kind(),
                        io::ErrorKind::AlreadyExists | io::ErrorKind::DirectoryNotEmpty
                    ) => {}
                Err(e) => return Err(fail(e)),
            }
        }
        Err(ArchiveError::new(
            ErrorCode::FileExists,
            "Trop de fichiers portent déjà ce nom dans la destination.",
        ))
    }

    /// Applique dates et droits des dossiers une fois leur contenu en place.
    fn record(&mut self, staged_path: &str, target: PathBuf) {
        let prefix = format!("{staged_path}/");
        let children = self
            .dirs
            .range(prefix.clone()..)
            .take_while(|(path, _)| path.starts_with(&prefix));
        let mut found: Vec<_> = children
            .map(|(path, meta)| (target.join(&path[prefix.len()..]), *meta))
            .collect();
        if let Some(meta) = self.dirs.get(staged_path) {
            found.insert(0, (target.clone(), *meta));
        }
        let is_dir = |path: &Path| fs::symlink_metadata(path).is_ok_and(|m| m.is_dir());
        self.published += if is_dir(&target) { count_files(&target) } else { 1 };
        for (path, meta) in found.into_iter().rev() {
            if is_dir(&path) {
                apply_dir_meta(&path, meta);
            }
        }
        if !staged_path.contains('/') {
            self.roots.push(target);
        }
    }

    /// Une publication de plusieurs fichiers n'est pas transactionnelle : en cas
    /// d'échec, le rapport dit exactement où elle s'est arrêtée (8.3).
    fn explain(&self, e: ArchiveError, total: u64) -> ArchiveError {
        if self.published == 0 && self.overwritten == 0 {
            return e;
        }
        let created: Vec<_> = self.roots.iter().take(20).map(|r| r.display().to_string()).collect();
        let missing = total.saturating_sub(self.published + self.skipped);
        ArchiveError::new(
            ErrorCode::PartialPublish,
            format!(
                "Extraction partielle : {} fichier(s) publiés, {missing} non extraits. Cause : {}",
                self.published, e.message
            ),
        )
        .with_details(format!(
            "éléments créés : {} ; {}",
            created.join(", "),
            e.details.unwrap_or_default()
        ))
    }

    fn finish(self) -> Published {
        Published {
            skipped: self.skipped,
            renamed: self.renamed,
            overwritten: self.overwritten,
            roots: self.roots,
        }
    }
}
