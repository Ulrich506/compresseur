//! Parcours des sources : aucun lien suivi, aucun contenu lu, aucune exclusion
//! silencieuse.

use std::collections::HashSet;
use std::fs::{self, File, Metadata, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, NodeKind, SourceStats};
use walkdir::WalkDir;

use crate::names::numbered_name;

const TECHNICAL_FOLDERS: [&str; 6] = [".git", "node_modules", "vendor", ".config", "build", "dist"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScanKind {
    File,
    Dir,
    Symlink(String),
}

#[derive(Debug, Clone)]
pub struct ScannedEntry {
    pub source: PathBuf,
    /// Chemin logique dans l'archive, séparé par `/`.
    pub path: String,
    pub kind: ScanKind,
    pub size: u64,
    pub modified: Option<SystemTime>,
    pub mode: u32,
}

#[derive(Debug, Clone, Copy)]
pub struct ScanOptions {
    pub preserve_structure: bool,
    pub include_hidden: bool,
    /// Le format cible traite `\` comme un séparateur.
    pub backslash_separates: bool,
}

#[derive(Debug, Default)]
pub struct Scan {
    pub entries: Vec<ScannedEntry>,
    pub total_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
}

fn mode_of(meta: &Metadata) -> u32 {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Ni SUID, ni SGID, ni sticky : seulement les droits standard (6.6).
        meta.permissions().mode() & 0o777
    }
    #[cfg(not(unix))]
    {
        match (meta.is_dir(), meta.permissions().readonly()) {
            (true, _) => 0o755,
            (false, true) => 0o444,
            (false, false) => 0o644,
        }
    }
}

fn is_hidden(name: &str, _meta: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if _meta.file_attributes() & 0x2 != 0 {
            return true;
        }
    }
    name.starts_with('.')
}

fn millis(time: Option<SystemTime>) -> Option<i64> {
    time?
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
}

/// Résout une source : le dossier parent est canonisé, pas l'élément lui-même,
/// afin qu'un lien symbolique choisi reste un lien.
fn resolve_source(raw: &str) -> ArchiveResult<PathBuf> {
    let path = Path::new(raw);
    if !path.is_absolute() {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "Un chemin source n'est pas absolu.",
        ));
    }
    fs::symlink_metadata(path).map_err(|e| ArchiveError::io("Lecture de la sélection", e))?;
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "La racine d'un disque ne peut pas être archivée directement.",
        ));
    };
    let parent = fs::canonicalize(parent).map_err(|e| ArchiveError::io("Lecture de la sélection", e))?;
    Ok(parent.join(name))
}

/// Ouvre une source sans suivre un lien qui l'aurait remplacée entre l'analyse
/// et la lecture, et sans bloquer sur un FIFO.
pub fn open_source(path: &Path) -> ArchiveResult<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use rustix::fs::OFlags;
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags((OFlags::NOFOLLOW | OFlags::NONBLOCK).bits() as i32);
    }
    let file = options
        .open(path)
        .map_err(|e| ArchiveError::io("Lecture d'un fichier source", e).with_details(path.display()))?;
    let is_file = file.metadata().is_ok_and(|m| m.is_file());
    if !is_file {
        return Err(ArchiveError::new(
            ErrorCode::SourceChanged,
            "Un fichier source a changé pendant l'opération.",
        )
        .with_details(path.display()));
    }
    Ok(file)
}

/// Analyse les sources et prépare la liste des entrées à archiver.
///
/// `check` est appelé régulièrement et peut interrompre le parcours ; `warn`
/// reçoit chaque élément non traité : rien n'est ignoré en silence.
pub fn scan_sources(
    sources: &[String],
    destination: &Path,
    options: ScanOptions,
    check: &mut dyn FnMut(u64) -> ArchiveResult<()>,
    warn: &mut dyn FnMut(String),
) -> ArchiveResult<Scan> {
    let mut scan = Scan::default();
    let mut used = UsedNames::default();
    let mut seen_sources = HashSet::new();
    for raw in sources {
        let source = resolve_source(raw)?;
        if !seen_sources.insert(source.clone()) {
            continue;
        }
        let meta = fs::symlink_metadata(&source).map_err(|e| ArchiveError::io("Lecture de la sélection", e))?;
        if meta.is_dir() && destination.starts_with(&source) {
            return Err(ArchiveError::new(
                ErrorCode::DestinationInsideSource,
                "La destination se trouve dans un dossier à compresser : l'archive s'inclurait elle-même. Choisissez un autre dossier.",
            ));
        }
        let root_name = source.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let root_name = used.claim(&clean_name(&root_name, options), meta.is_dir(), warn);
        scan_root(&source, &root_name, options, &mut scan, &mut used, check, warn)?;
    }
    if scan.entries.is_empty() {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "Aucun élément à archiver : la sélection est vide, filtrée ou illisible.",
        ));
    }
    Ok(scan)
}

fn clean_name(name: &str, options: ScanOptions) -> String {
    if options.backslash_separates {
        name.replace('\\', "_")
    } else {
        name.to_string()
    }
}

/// Noms déjà attribués à la racine de l'archive.
#[derive(Default)]
struct UsedNames(HashSet<String>);

impl UsedNames {
    fn claim(&mut self, name: &str, is_dir: bool, warn: &mut dyn FnMut(String)) -> String {
        let mut candidate = name.to_string();
        let mut number = 2;
        while !self.0.insert(candidate.clone()) {
            candidate = numbered_name(name, number, is_dir);
            number += 1;
        }
        if candidate != name {
            warn(format!(
                "Deux éléments portent le nom « {name} » : l'un d'eux est archivé sous « {candidate} »."
            ));
        }
        candidate
    }
}

fn scan_root(
    root: &Path,
    root_name: &str,
    options: ScanOptions,
    scan: &mut Scan,
    used: &mut UsedNames,
    check: &mut dyn FnMut(u64) -> ArchiveResult<()>,
    warn: &mut dyn FnMut(String),
) -> ArchiveResult<()> {
    let walker = WalkDir::new(root)
        .follow_links(false)
        .follow_root_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| {
            // Un élément choisi explicitement est toujours conservé.
            options.include_hidden
                || entry.depth() == 0
                || !entry
                    .metadata()
                    .is_ok_and(|m| is_hidden(&entry.file_name().to_string_lossy(), &m))
        });
    for item in walker {
        check(scan.entries.len() as u64)?;
        let entry = match item {
            Ok(entry) => entry,
            Err(e) => {
                let shown = e.path().unwrap_or(root).display().to_string();
                warn(format!("Élément inaccessible, non archivé : {shown}"));
                continue;
            }
        };
        let source = entry.path();
        // `entry.metadata()` rend sous Windows une copie que le système met à jour
        // avec retard : taille et date peuvent être périmées.
        let meta = match fs::symlink_metadata(source) {
            Ok(meta) => meta,
            Err(_) => {
                warn(format!("Élément inaccessible, non archivé : {}", source.display()));
                continue;
            }
        };
        let kind = if meta.is_dir() {
            ScanKind::Dir
        } else if meta.is_file() {
            ScanKind::File
        } else if meta.file_type().is_symlink() {
            match fs::read_link(source) {
                Ok(target) => ScanKind::Symlink(
                    target
                        .to_string_lossy()
                        .replace('\\', if cfg!(windows) { "/" } else { "\\" }),
                ),
                Err(_) => {
                    warn(format!("Lien illisible, non archivé : {}", source.display()));
                    continue;
                }
            }
        } else {
            warn(format!(
                "Fichier spécial (socket, périphérique ou FIFO), non archivé : {}",
                source.display()
            ));
            continue;
        };

        let path = if options.preserve_structure {
            let mut path = root_name.to_string();
            let relative = source.strip_prefix(root).unwrap_or(Path::new(""));
            for part in relative.components() {
                let part = part.as_os_str();
                let text = part.to_string_lossy();
                if part.to_str().is_none() {
                    warn(format!("Nom non Unicode converti : {}", source.display()));
                }
                path.push('/');
                path.push_str(&clean_name(&text, options));
            }
            path
        } else {
            match kind {
                ScanKind::Dir => continue,
                _ if entry.depth() == 0 => root_name.to_string(),
                _ => {
                    let name = clean_name(&entry.file_name().to_string_lossy(), options);
                    used.claim(&name, false, warn)
                }
            }
        };
        if options.backslash_separates && source.to_string_lossy().contains('\\') && cfg!(unix) {
            warn(format!(
                "Le caractère « \\ » est remplacé par « _ » dans ce format : {}",
                source.display()
            ));
        }

        let size = if kind == ScanKind::File { meta.len() } else { 0 };
        match kind {
            ScanKind::Dir => scan.folder_count += 1,
            _ => scan.file_count += 1,
        }
        scan.total_bytes += size;
        scan.entries.push(ScannedEntry {
            source: source.to_path_buf(),
            path,
            kind,
            size,
            modified: meta.modified().ok(),
            mode: mode_of(&meta),
        });
    }
    Ok(())
}

/// Calcule le résumé affiché dans la liste de sélection.
pub fn stat_source(raw: &str, check: &mut dyn FnMut() -> ArchiveResult<()>) -> ArchiveResult<SourceStats> {
    let path = resolve_source(raw)?;
    let meta = fs::symlink_metadata(&path).map_err(|e| ArchiveError::io("Lecture de la sélection", e))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut stats = SourceStats {
        path: path.to_string_lossy().into_owned(),
        kind: if meta.is_dir() {
            NodeKind::Folder
        } else if meta.file_type().is_symlink() {
            NodeKind::Link
        } else {
            NodeKind::File
        },
        size_bytes: 0,
        file_count: 0,
        folder_count: 0,
        hidden: is_hidden(&name, &meta),
        hidden_count: 0,
        technical_folders: Vec::new(),
        modified_ms: millis(meta.modified().ok()),
        warnings: Vec::new(),
        name,
    };
    if path.to_str().is_none() {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "Le nom de cet élément n'est pas en Unicode : renommez-le pour pouvoir l'archiver.",
        ));
    }
    let (mut unreadable, mut special) = (0u64, 0u64);
    for item in WalkDir::new(&path).follow_links(false).follow_root_links(false) {
        check()?;
        let Ok((entry, meta)) = item.and_then(|e| e.metadata().map(|m| (e, m))) else {
            unreadable += 1;
            continue;
        };
        let name = entry.file_name().to_string_lossy();
        if meta.is_dir() {
            if entry.depth() > 0 {
                stats.folder_count += 1;
            }
            if TECHNICAL_FOLDERS.contains(&name.as_ref()) && !stats.technical_folders.iter().any(|t| *t == name) {
                stats.technical_folders.push(name.to_string());
            }
        } else if meta.is_file() || meta.file_type().is_symlink() {
            stats.file_count += 1;
            if meta.is_file() {
                stats.size_bytes += meta.len();
            }
        } else {
            special += 1;
        }
        if entry.depth() > 0 && is_hidden(&name, &meta) {
            stats.hidden_count += 1;
        }
    }
    if unreadable > 0 {
        stats.warnings.push(format!(
            "{unreadable} élément(s) inaccessible(s) ne seront pas archivés."
        ));
    }
    if special > 0 {
        stats
            .warnings
            .push(format!("{special} fichier(s) spécial(aux) ne seront pas archivés."));
    }
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEFAULT: ScanOptions = ScanOptions {
        preserve_structure: true,
        include_hidden: true,
        backslash_separates: false,
    };

    fn run(sources: &[&Path], options: ScanOptions) -> ArchiveResult<(Vec<String>, Vec<String>)> {
        let sources: Vec<String> = sources.iter().map(|p| p.to_string_lossy().into_owned()).collect();
        let mut warnings = Vec::new();
        let scan = scan_sources(&sources, Path::new("/nulle-part"), options, &mut |_| Ok(()), &mut |w| {
            warnings.push(w)
        })?;
        Ok((scan.entries.into_iter().map(|e| e.path).collect(), warnings))
    }

    fn project() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("projet");
        for sub in [".git", "node_modules/x", "vide"] {
            fs::create_dir_all(root.join(sub)).unwrap();
        }
        fs::write(root.join(".git/HEAD"), "ref").unwrap();
        fs::write(root.join("node_modules/x/index.js"), "1").unwrap();
        fs::write(root.join(".env"), "A=1").unwrap();
        dir
    }

    #[test]
    fn everything_is_included_by_default() {
        let dir = project();
        let (paths, warnings) = run(&[&dir.path().join("projet")], DEFAULT).unwrap();
        for expected in [
            "projet",
            "projet/.git/HEAD",
            "projet/node_modules/x/index.js",
            "projet/.env",
            "projet/vide",
        ] {
            assert!(paths.iter().any(|p| p == expected), "{expected} absent");
        }
        assert!(warnings.is_empty());
    }

    #[test]
    fn hidden_filter_prunes_whole_subtrees() {
        let dir = project();
        let options = ScanOptions {
            include_hidden: false,
            ..DEFAULT
        };
        let (paths, _) = run(&[&dir.path().join("projet")], options).unwrap();
        assert!(paths.iter().all(|p| !p.contains("/.")), "{paths:?}");
        assert!(paths.contains(&"projet/node_modules/x/index.js".to_string()));
    }

    #[test]
    fn same_names_are_kept_apart() {
        let dir = tempfile::tempdir().unwrap();
        for sub in ["a", "b"] {
            fs::create_dir(dir.path().join(sub)).unwrap();
            fs::write(dir.path().join(sub).join("notes.txt"), sub).unwrap();
        }
        let (paths, warnings) = run(
            &[
                &dir.path().join("a/notes.txt"),
                &dir.path().join("b/notes.txt"),
                &dir.path().join("a/notes.txt"),
            ],
            DEFAULT,
        )
        .unwrap();
        assert_eq!(paths, ["notes.txt", "notes-2.txt"]);
        assert_eq!(warnings.len(), 1);
    }

    #[test]
    fn flattening_removes_folders_without_losing_files() {
        let dir = project();
        fs::write(dir.path().join("projet/vide/HEAD"), "2").unwrap();
        let options = ScanOptions {
            preserve_structure: false,
            ..DEFAULT
        };
        let (mut paths, _) = run(&[&dir.path().join("projet")], options).unwrap();
        paths.sort();
        assert_eq!(paths, [".env", "HEAD", "HEAD-2", "index.js"]);
    }

    #[test]
    fn destination_inside_source_is_refused() {
        let dir = project();
        let root = fs::canonicalize(dir.path().join("projet")).unwrap();
        let err = scan_sources(
            &[root.to_string_lossy().into_owned()],
            &root.join("vide"),
            DEFAULT,
            &mut |_| Ok(()),
            &mut |_| {},
        )
        .unwrap_err();
        assert_eq!(err.code, ErrorCode::DestinationInsideSource);
    }

    #[cfg(unix)]
    #[test]
    fn links_are_not_followed_and_special_files_are_reported() {
        let dir = project();
        let root = dir.path().join("projet");
        std::os::unix::fs::symlink("/etc", root.join("lien")).unwrap();
        let _socket = std::os::unix::net::UnixListener::bind(root.join("prise")).unwrap();
        let (paths, warnings) = run(&[&root], DEFAULT).unwrap();
        assert!(paths.contains(&"projet/lien".to_string()));
        assert!(!paths.iter().any(|p| p.starts_with("projet/lien/")));
        assert!(!paths.contains(&"projet/prise".to_string()));
        assert!(warnings.iter().any(|w| w.contains("prise")));
        assert!(open_source(&root.join("lien")).is_err());
    }

    #[test]
    fn stats_describe_the_selection() {
        let dir = project();
        let stats = stat_source(&dir.path().join("projet").to_string_lossy(), &mut || Ok(())).unwrap();
        assert_eq!((stats.file_count, stats.folder_count, stats.size_bytes), (3, 4, 7));
        assert_eq!(stats.hidden_count, 2);
        assert_eq!(stats.technical_folders.len(), 2);
        assert!(stat_source("/nexiste/pas", &mut || Ok(())).is_err());
        assert!(stat_source("relatif", &mut || Ok(())).is_err());
    }
}
