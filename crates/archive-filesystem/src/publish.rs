//! Écritures contrôlées dans la destination de l'utilisateur.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode};

/// Renomme sans jamais remplacer un élément existant.
///
/// Atomique sous Linux, macOS et Windows. Sur un système de fichiers qui ne le
/// permet pas, un fichier passe par un lien physique (atomique aussi), puis en
/// dernier recours par un contrôle suivi d'un renommage.
pub fn rename_noclobber(from: &Path, to: &Path) -> io::Result<()> {
    match native_noclobber(from, to) {
        Err(e) if e.kind() == io::ErrorKind::Unsupported => {}
        result => return result,
    }
    let is_file = fs::symlink_metadata(from)?.is_file();
    if is_file {
        match fs::hard_link(from, to) {
            Ok(()) => return fs::remove_file(from),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => return Err(e),
            Err(_) => {}
        }
    }
    if fs::symlink_metadata(to).is_ok() {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn native_noclobber(from: &Path, to: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    use rustix::io::Errno;
    match renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE) {
        Ok(()) => Ok(()),
        Err(Errno::INVAL | Errno::NOSYS | Errno::NOTSUP) => Err(io::ErrorKind::Unsupported.into()),
        Err(e) => Err(e.into()),
    }
}

#[cfg(windows)]
fn native_noclobber(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() };
    let (from, to) = (wide(from), wide(to));
    // SAFETY : deux chaînes UTF-16 terminées par un zéro, vivantes pendant l'appel.
    // Sans MOVEFILE_REPLACE_EXISTING, l'appel échoue si la cible existe.
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::MoveFileExW(from.as_ptr(), to.as_ptr(), 0)
    };
    if ok != 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn native_noclobber(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

/// Remplace explicitement un fichier existant (politique « Remplacer »).
pub fn rename_replace(from: &Path, to: &Path) -> io::Result<()> {
    fs::rename(from, to)
}

/// Garantit que `root/relative` est une suite de vrais dossiers, en créant ceux
/// qui manquent. Un lien symbolique en chemin est refusé : il ferait écrire
/// hors de la destination. À appeler juste avant chaque écriture.
pub fn ensure_dir_within(root: &Path, relative: &str) -> ArchiveResult<PathBuf> {
    let mut current = root.to_path_buf();
    for part in relative.split('/').filter(|p| !p.is_empty()) {
        if part == ".." || part == "." || Path::new(part).components().count() != 1 {
            return Err(ArchiveError::new(
                ErrorCode::UnsafePath,
                "Chemin dangereux dans l'archive. L'opération est refusée.",
            ));
        }
        current.push(part);
        match fs::symlink_metadata(&current) {
            Ok(meta) if meta.is_dir() => {}
            Ok(_) => {
                return Err(ArchiveError::new(
                    ErrorCode::UnsafePath,
                    "Un lien ou un fichier occupe la place d'un dossier de destination.",
                )
                .with_details(current.display()));
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => match fs::create_dir(&current) {
                Ok(()) => {}
                // Créé entre-temps : n'accepter qu'un vrai dossier.
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                    let real_dir = fs::symlink_metadata(&current).is_ok_and(|m| m.is_dir());
                    if !real_dir {
                        return Err(ArchiveError::io("Création d'un dossier", e));
                    }
                }
                Err(e) => return Err(ArchiveError::io("Création d'un dossier", e)),
            },
            Err(e) => return Err(ArchiveError::io("Accès à la destination", e)),
        }
    }
    Ok(current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn noclobber_never_replaces() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (dir.path().join("a"), dir.path().join("b"));
        fs::write(&a, "nouveau").unwrap();
        fs::write(&b, "ancien").unwrap();
        assert_eq!(
            rename_noclobber(&a, &b).unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(fs::read_to_string(&b).unwrap(), "ancien");
        fs::remove_file(&b).unwrap();
        rename_noclobber(&a, &b).unwrap();
        assert_eq!(fs::read_to_string(&b).unwrap(), "nouveau");
        assert!(!a.exists());
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_parent_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), dir.path().join("piege")).unwrap();
        let err = ensure_dir_within(dir.path(), "piege/sous").unwrap_err();
        assert_eq!(err.code, ErrorCode::UnsafePath);
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
        assert!(ensure_dir_within(dir.path(), "a/b/c").unwrap().is_dir());
        assert!(ensure_dir_within(dir.path(), "a/../b").is_err());
    }
}
