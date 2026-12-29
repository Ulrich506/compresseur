//! Espace de travail d'un job, et récupération après un arrêt brutal (8.4).
//!
//! `<temp>/jobs/<uuid>/metadata/job.json` recense les fichiers partiels créés
//! dans les destinations. Rien n'est supprimé sans une double preuve
//! d'appartenance : l'inscription au manifeste et un nom contenant l'UUID du job.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const OWNER: &str = "project-archive";

#[derive(Debug, Default, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CleanupReport {
    pub deleted_count: u64,
    pub freed_bytes: u64,
    /// Éléments laissés en place faute de preuve d'appartenance ou de droits.
    pub skipped: Vec<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    owner: String,
    job_id: Uuid,
    outputs: Vec<PathBuf>,
}

pub struct JobWorkspace {
    dir: PathBuf,
    manifest: Manifest,
    finished: bool,
}

fn io_err(e: io::Error) -> ArchiveError {
    ArchiveError::io("Répertoire temporaire", e)
}

/// Le répertoire temporaire doit être un vrai dossier appartenant à l'utilisateur
/// courant : `/tmp` est partagé et un tiers pourrait y préparer un piège.
fn check_ownership(dir: &Path) -> ArchiveResult<()> {
    let meta = fs::symlink_metadata(dir).map_err(io_err)?;
    #[cfg(unix)]
    let owned = {
        use std::os::unix::fs::MetadataExt;
        meta.uid() == rustix::process::geteuid().as_raw()
    };
    #[cfg(not(unix))]
    let owned = true;
    if meta.is_dir() && owned {
        Ok(())
    } else {
        Err(ArchiveError::new(
            ErrorCode::PermissionDenied,
            "Le répertoire temporaire n'appartient pas à l'utilisateur courant.",
        )
        .with_details(dir.display()))
    }
}

fn create_private_dir(dir: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)
}

impl JobWorkspace {
    pub fn create(temp_root: &Path, job_id: Uuid) -> ArchiveResult<Self> {
        create_private_dir(temp_root).map_err(io_err)?;
        check_ownership(temp_root)?;
        let dir = temp_root.join("jobs").join(job_id.to_string());
        create_private_dir(&dir.join("metadata")).map_err(io_err)?;
        let workspace = Self {
            dir,
            manifest: Manifest {
                owner: OWNER.into(),
                job_id,
                outputs: Vec::new(),
            },
            finished: false,
        };
        workspace.save()?;
        Ok(workspace)
    }

    fn save(&self) -> ArchiveResult<()> {
        let json = serde_json::to_vec(&self.manifest)
            .map_err(|e| ArchiveError::new(ErrorCode::Internal, "Manifeste temporaire illisible.").with_details(e))?;
        let target = self.dir.join("metadata/job.json");
        let draft = self.dir.join("metadata/job.json.new");
        fs::write(&draft, json).map_err(io_err)?;
        fs::rename(&draft, &target).map_err(io_err)
    }

    /// Réserve un nom de travail dans la destination, inscrit au manifeste
    /// *avant* sa création pour rester récupérable à tout instant.
    pub fn reserve(&mut self, destination: &Path, suffix: &str) -> ArchiveResult<PathBuf> {
        let path = destination.join(format!(".project-archive-{}.{suffix}", self.manifest.job_id));
        self.manifest.outputs.push(path.clone());
        self.save()?;
        Ok(path)
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Supprime les fichiers partiels et l'espace de travail du job.
    pub fn cleanup(&mut self) -> CleanupReport {
        let mut report = CleanupReport::default();
        self.finished = true;
        remove_job(&self.dir, &self.manifest, &mut report);
        report
    }
}

impl Drop for JobWorkspace {
    fn drop(&mut self) {
        if !self.finished {
            self.cleanup();
        }
    }
}

/// Le nom doit être exactement l'un de ceux produits par [`JobWorkspace::reserve`].
fn is_owned_name(path: &Path, job_id: Uuid) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    let Some(suffix) = name.strip_prefix(&format!(".project-archive-{job_id}.")) else {
        return false;
    };
    matches!(suffix, "partial" | "staging")
        || suffix
            .strip_prefix("partial.")
            .is_some_and(|n| n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn remove_owned(path: &Path, report: &mut CleanupReport) -> io::Result<()> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e),
    };
    // Jamais au travers d'un lien : `remove_dir_all` ne les suit pas non plus.
    if meta.is_file() {
        fs::remove_file(path)?;
        report.freed_bytes += meta.len();
    } else if meta.is_dir() {
        let size = tree_size(path);
        fs::remove_dir_all(path)?;
        report.freed_bytes += size;
    } else {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    report.deleted_count += 1;
    Ok(())
}

fn tree_size(path: &Path) -> u64 {
    walkdir::WalkDir::new(path)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok()?.metadata().ok())
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .sum()
}

fn remove_job(dir: &Path, manifest: &Manifest, report: &mut CleanupReport) {
    let mut clean = true;
    for output in &manifest.outputs {
        let mut candidates = vec![output.clone()];
        if output.extension().is_some_and(|e| e == "partial") {
            candidates.extend(
                (0..999)
                    .map(|i| crate::volume_path(output, Some(i)))
                    .take_while(|p| fs::symlink_metadata(p).is_ok()),
            );
        }
        for path in candidates {
            if !is_owned_name(&path, manifest.job_id) || remove_owned(&path, report).is_err() {
                report.skipped.push(path.display().to_string());
                clean = false;
            }
        }
    }
    // Le manifeste est conservé tant qu'un partiel n'a pas pu être supprimé.
    if clean && fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir()) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// Nettoie les jobs abandonnés, hors `active`. Tout ce qui n'est pas identifié
/// comme appartenant à Project Archive est laissé en place et signalé.
pub fn recover_abandoned(temp_root: &Path, active: &[Uuid]) -> ArchiveResult<CleanupReport> {
    let mut report = CleanupReport::default();
    let jobs = temp_root.join("jobs");
    if fs::symlink_metadata(&jobs).is_err() {
        return Ok(report);
    }
    check_ownership(temp_root)?;
    check_ownership(&jobs)?;
    for entry in fs::read_dir(&jobs).map_err(io_err)? {
        let entry = entry.map_err(io_err)?;
        let dir = entry.path();
        let id = entry.file_name().to_str().and_then(|n| Uuid::parse_str(n).ok());
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        let Some(id) = id.filter(|_| is_dir) else {
            report.skipped.push(dir.display().to_string());
            continue;
        };
        if active.contains(&id) {
            continue;
        }
        let manifest = fs::read(dir.join("metadata/job.json"))
            .ok()
            .and_then(|raw| serde_json::from_slice::<Manifest>(&raw).ok())
            .filter(|m| m.owner == OWNER && m.job_id == id);
        match manifest {
            Some(manifest) => remove_job(&dir, &manifest, &mut report),
            None => report.skipped.push(dir.display().to_string()),
        }
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn abandoned_job_is_recovered_and_nothing_else() {
        let temp = tempfile::tempdir().unwrap();
        let dest = tempfile::tempdir().unwrap();
        let (id, active) = (Uuid::new_v4(), Uuid::new_v4());
        let mut job = JobWorkspace::create(temp.path(), id).unwrap();
        let partial = job.reserve(dest.path(), "partial").unwrap();
        let staging = job.reserve(dest.path(), "staging").unwrap();
        fs::write(&partial, "12345").unwrap();
        fs::write(crate::volume_path(&partial, Some(0)), "678").unwrap();
        fs::create_dir(&staging).unwrap();
        fs::write(staging.join("f"), "90").unwrap();
        std::mem::forget(job); // arrêt brutal

        let running = JobWorkspace::create(temp.path(), active).unwrap();
        let precious = dest.path().join("photos.zip");
        fs::write(&precious, "x").unwrap();
        fs::create_dir(temp.path().join("jobs/inconnu")).unwrap();

        let report = recover_abandoned(temp.path(), &[active]).unwrap();
        assert_eq!((report.deleted_count, report.freed_bytes), (3, 10));
        assert_eq!(report.skipped.len(), 1);
        assert!(!partial.exists() && !staging.exists());
        assert!(precious.exists() && running.dir().exists());
        assert!(temp.path().join("jobs/inconnu").exists());
        assert!(!temp.path().join("jobs").join(id.to_string()).exists());
    }

    #[test]
    fn forged_manifest_cannot_delete_user_files() {
        let temp = tempfile::tempdir().unwrap();
        let dest = tempfile::tempdir().unwrap();
        let victim = dest.path().join("these.docx");
        fs::write(&victim, "x").unwrap();
        let id = Uuid::new_v4();
        let mut job = JobWorkspace::create(temp.path(), id).unwrap();
        job.manifest.outputs.push(victim.clone());
        job.save().unwrap();
        std::mem::forget(job);
        let report = recover_abandoned(temp.path(), &[]).unwrap();
        assert!(victim.exists());
        assert_eq!(report.deleted_count, 0);
        assert_eq!(report.skipped.len(), 1);
    }

    #[test]
    fn workspace_disappears_with_the_job() {
        let temp = tempfile::tempdir().unwrap();
        let dir = {
            let job = JobWorkspace::create(temp.path(), Uuid::new_v4()).unwrap();
            assert!(job.dir().is_dir());
            job.dir().to_path_buf()
        };
        assert!(!dir.exists());
    }
}
