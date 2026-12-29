#![allow(dead_code)]

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use archive_domain::{
    ArchiveFormat, ArchiveInfo, ArchiveNode, ArchiveResult, CompressionRequest, ExtractionRequest, InspectRequest,
};
use archive_engine::{JobContext, JobEvent, JobOutcome};
use uuid::Uuid;

pub const CREATABLE: [ArchiveFormat; 4] = [
    ArchiveFormat::Zip,
    ArchiveFormat::TarZst,
    ArchiveFormat::TarGz,
    ArchiveFormat::SevenZip,
];

/// Un banc d'essai : sources, destination et répertoire temporaire isolés.
pub struct Bench {
    _root: tempfile::TempDir,
    pub src: PathBuf,
    pub dst: PathBuf,
    pub tmp: PathBuf,
    pub cancel: AtomicBool,
    pub events: RefCell<Vec<JobEvent>>,
}

impl Bench {
    pub fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        let base = fs::canonicalize(root.path()).unwrap();
        let (src, dst, tmp) = (base.join("src"), base.join("dst"), base.join("tmp"));
        fs::create_dir(&src).unwrap();
        fs::create_dir(&dst).unwrap();
        Self {
            _root: root,
            src,
            dst,
            tmp,
            cancel: AtomicBool::new(false),
            events: RefCell::new(Vec::new()),
        }
    }

    pub fn run<T>(&self, job: impl FnOnce(&JobContext<'_>) -> ArchiveResult<T>) -> ArchiveResult<T> {
        self.events.borrow_mut().clear();
        let sink = |event| self.events.borrow_mut().push(event);
        job(&JobContext::new(Uuid::new_v4(), self.tmp.clone(), &self.cancel, &sink))
    }

    pub fn request(&self, format: ArchiveFormat, sources: &[&Path]) -> CompressionRequest {
        CompressionRequest {
            format,
            level: Default::default(),
            source_paths: sources.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
            destination_path: self.dst.to_string_lossy().into_owned(),
            archive_name: format!("archive{}", format.extension()),
            preserve_structure: true,
            include_hidden_files: true,
            parallel: false,
            password: None,
            volume_bytes: None,
        }
    }

    pub fn compress(&self, request: &CompressionRequest) -> ArchiveResult<JobOutcome> {
        self.run(|ctx| archive_engine::compress(request, ctx))
    }

    pub fn extraction(&self, archive: &Path, to: &Path) -> ExtractionRequest {
        fs::create_dir_all(to).unwrap();
        ExtractionRequest {
            archive_path: archive.to_string_lossy().into_owned(),
            destination_path: to.to_string_lossy().into_owned(),
            selected_entries: None,
            conflict_policy: Default::default(),
            password: None,
            limits: Default::default(),
            expected_bytes: None,
            expected_entries: None,
        }
    }

    pub fn extract(&self, request: &ExtractionRequest) -> ArchiveResult<JobOutcome> {
        self.run(|ctx| archive_engine::extract(request, ctx))
    }

    pub fn inspect(&self, archive: &Path) -> ArchiveResult<ArchiveInfo> {
        self.inspect_with(archive, None)
    }

    pub fn inspect_with(&self, archive: &Path, password: Option<&str>) -> ArchiveResult<ArchiveInfo> {
        let request = InspectRequest {
            archive_path: archive.to_string_lossy().into_owned(),
            password: password.map(|p| p.to_string().into()),
            limits: Default::default(),
        };
        self.run(|ctx| archive_engine::inspect(&request, ctx))
    }

    pub fn warnings(&self) -> Vec<String> {
        let events = self.events.borrow();
        events
            .iter()
            .filter_map(|e| match e {
                JobEvent::Warning(w) => Some(w.clone()),
                _ => None,
            })
            .collect()
    }

    /// Aucun fichier de travail ne doit subsister, ni ici ni dans la destination.
    pub fn assert_clean(&self, dir: &Path) {
        for entry in fs::read_dir(dir).unwrap().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            assert!(!name.starts_with(".project-archive-"), "résidu : {name}");
        }
        let jobs = self.tmp.join("jobs");
        if jobs.exists() {
            assert_eq!(fs::read_dir(jobs).unwrap().count(), 0, "espace de job non nettoyé");
        }
    }
}

/// Photographie d'une arborescence : type, contenu, droits et date.
pub fn snapshot(root: &Path) -> BTreeMap<String, String> {
    fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<String, String>) {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let meta = fs::symlink_metadata(&path).unwrap();
            let seconds = meta
                .modified()
                .unwrap()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_secs();
            #[cfg(unix)]
            let mode = std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & 0o777;
            #[cfg(not(unix))]
            let mode = 0;
            let text = if meta.is_dir() {
                format!("dir {mode:o} {seconds}")
            } else if meta.is_file() {
                let data = fs::read(&path).unwrap();
                format!("file {mode:o} {seconds} {} {:08x}", data.len(), crc32fast::hash(&data))
            } else {
                format!("link {}", fs::read_link(&path).unwrap().display())
            };
            let key = path.strip_prefix(root).unwrap().to_string_lossy();
            out.insert(key.replace(std::path::MAIN_SEPARATOR, "/"), text);
            if meta.is_dir() {
                walk(root, &path, out);
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

pub fn flatten(nodes: &[ArchiveNode]) -> Vec<String> {
    let mut out = Vec::new();
    for node in nodes {
        out.push(node.path.clone());
        out.extend(flatten(&node.children));
    }
    out
}

/// Données peu compressibles et reproductibles.
pub fn noise(len: usize) -> Vec<u8> {
    let mut state = 0x9E37_79B9_7F4A_7C15u64;
    (0..len)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            state as u8
        })
        .collect()
}

/// Projet couvrant les scénarios fonctionnels de la section 14.3.
pub fn sample_project(src: &Path) -> PathBuf {
    let root = src.join("Projet été");
    for dir in [
        ".git/refs",
        "node_modules/lib",
        "vide",
        "a/b/c/d",
        "logo 日本",
        "build",
        ".config",
    ] {
        fs::create_dir_all(root.join(dir)).unwrap();
    }
    fs::write(root.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    fs::write(root.join(".env"), "CLE=valeur").unwrap();
    fs::write(
        root.join("node_modules/lib/index.js"),
        "module.exports = 1;\n".repeat(500),
    )
    .unwrap();
    fs::write(root.join("a/b/c/d/profond.txt"), "fond").unwrap();
    fs::write(root.join("logo 日本/имя файла.txt"), "unicode").unwrap();
    fs::write(root.join("vide.txt"), "").unwrap();
    fs::write(root.join("données.bin"), noise(700_000)).unwrap();
    fs::write(root.join("x".repeat(200)), "nom long").unwrap();
    let long = root.join("p".repeat(120)).join("q".repeat(120)).join("r".repeat(120));
    fs::create_dir_all(&long).unwrap();
    fs::write(long.join("fin.txt"), "chemin long").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::{symlink, PermissionsExt};
        fs::write(root.join("run.sh"), "#!/bin/sh\n").unwrap();
        fs::set_permissions(root.join("run.sh"), fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(root.join("secret.key"), "k").unwrap();
        fs::set_permissions(root.join("secret.key"), fs::Permissions::from_mode(0o600)).unwrap();
        symlink("a/b/c/d/profond.txt", root.join("lien")).unwrap();
        symlink("../run.sh", root.join("a/lien-parent")).unwrap();
    }
    let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_500_000_001);
    fs::File::options()
        .write(true)
        .open(root.join("données.bin"))
        .unwrap()
        .set_modified(old)
        .unwrap();
    // Windows n'ouvre pas un dossier comme un fichier.
    filetime::set_file_mtime(root.join("vide"), old.into()).unwrap();
    root
}

/// Compare deux arborescences en ne montrant que les différences.
pub fn assert_same(found: &BTreeMap<String, String>, expected: &BTreeMap<String, String>, what: &str) {
    let mut differences = Vec::new();
    for key in found.keys().chain(expected.keys()) {
        if found.get(key) != expected.get(key) {
            differences.push(format!(
                "{key} : obtenu {:?}, attendu {:?}",
                found.get(key),
                expected.get(key)
            ));
        }
    }
    assert!(differences.is_empty(), "{what}\n{}", differences.join("\n"));
}
