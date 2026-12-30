//! Lecture RAR par la bibliothèque UnRAR (création interdite par sa licence).
//!
//! UnRAR n'écrit jamais sur le disque ici : il est utilisé en mode « test » et
//! ses données passent par un rappel vers le même [`Guard`] que les autres
//! formats. Les protections de chemins, de liens et de taille sont donc communes.

use std::ffi::{c_int, c_uint};
use std::path::Path;
use std::ptr;

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, Limits, Verification};
use archive_filesystem::PathRules;
use unrar_sys as sys;
use widestring::{WideCStr, WideChar};
use zeroize::Zeroizing;

use crate::seven_zip::filetime_to_system;
use crate::{password_error, Action, EntryKind, EntryMeta, Guard, Mode, ReadOptions, ReadSummary};

// UnRAR emploie le registre et CryptoAPI de Windows, mais `unrar_sys` ne
// déclare pas la bibliothèque correspondante : l'édition de liens MSVC échoue sans elle.
#[cfg(windows)]
#[link(name = "advapi32")]
extern "C" {}

/// RAR 7 autorise des dictionnaires de plusieurs dizaines de Gio.
const MAX_DICTIONARY_KIB: u32 = 1024 * 1024;
const HOST_UNIX: c_uint = 3;
const REDIR_NAME_LEN: usize = 4096;

struct Context<'a, 'g> {
    guard: &'a mut Guard<'g>,
    password: Option<Zeroizing<Vec<WideChar>>>,
    failure: Option<ArchiveError>,
    /// Contenu d'un lien symbolique RAR4, conservé au lieu d'être transmis.
    link: Option<Vec<u8>>,
    forward: bool,
}

extern "C" fn callback(message: sys::UINT, user: sys::LPARAM, p1: sys::LPARAM, p2: sys::LPARAM) -> c_int {
    if user == 0 {
        return 0;
    }
    // SAFETY : `user` pointe vers le `Context` vivant pendant toute la durée de
    // l'appel UnRAR en cours, sur ce même fil d'exécution.
    let context = unsafe { &mut *(user as *mut Context<'_, '_>) };
    match message {
        sys::UCM_PROCESSDATA => {
            let Ok(len) = usize::try_from(p2) else { return -1 };
            if len == 0 {
                return 1;
            }
            // SAFETY : UnRAR garantit `len` octets lisibles à l'adresse `p1`.
            let chunk = unsafe { std::slice::from_raw_parts(p1 as *const u8, len) };
            let result = context.guard.tick(None).and_then(|()| match &mut context.link {
                Some(link) if link.len() + len <= REDIR_NAME_LEN => {
                    link.extend_from_slice(chunk);
                    Ok(())
                }
                Some(_) => Err(Limits::exceeded("cible de lien trop longue")),
                None if context.forward => context.guard.data(chunk),
                None => Ok(()),
            });
            match result {
                Ok(()) => 1,
                Err(e) => {
                    context.failure = Some(e);
                    -1
                }
            }
        }
        sys::UCM_NEEDPASSWORDW => {
            let (Some(password), Ok(capacity)) = (&context.password, usize::try_from(p2)) else {
                return -1;
            };
            if password.len() > capacity {
                return -1;
            }
            // SAFETY : `p1` désigne un tampon de `p2` caractères larges fourni par
            // UnRAR ; le mot de passe, zéro final compris, y tient.
            unsafe { ptr::copy_nonoverlapping(password.as_ptr(), p1 as *mut WideChar, password.len()) };
            1
        }
        sys::UCM_NEEDPASSWORD => -1,
        sys::UCM_CHANGEVOLUMEW | sys::UCM_CHANGEVOLUME if p2 == sys::RAR_VOL_ASK => {
            context.failure = Some(volume_missing());
            -1
        }
        _ => 1,
    }
}

fn volume_missing() -> ArchiveError {
    ArchiveError::new(
        ErrorCode::VolumeMissing,
        "Un volume de l'archive RAR est introuvable. Placez tous les volumes dans le même dossier et ouvrez le premier.",
    )
}

fn code_error(code: c_int, password_given: bool, encrypted: bool) -> ArchiveError {
    match code {
        sys::ERAR_MISSING_PASSWORD | sys::ERAR_BAD_PASSWORD => password_error(password_given),
        // RAR4 ne distingue pas une mauvaise clé de données endommagées.
        sys::ERAR_BAD_DATA if encrypted => password_error(password_given),
        sys::ERAR_NO_MEMORY => Limits::exceeded("mémoire nécessaire à la décompression RAR"),
        sys::ERAR_EOPEN => volume_missing().with_details("UnRAR 15"),
        sys::ERAR_UNKNOWN_FORMAT => ArchiveError::new(
            ErrorCode::UnsupportedFormat,
            "Cette version du format RAR n'est pas prise en charge.",
        ),
        other => ArchiveError::corrupted(format!("UnRAR {other}")),
    }
}

struct Handle(*const sys::Handle);

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY : la poignée vient de RAROpenArchiveEx et n'est fermée qu'ici.
        unsafe { sys::RARCloseArchive(self.0) };
    }
}

#[cfg(target_os = "linux")]
fn native_path(path: &Path) -> ArchiveResult<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt;
    std::ffi::CString::new(path.as_os_str().as_bytes())
        .map_err(|_| ArchiveError::new(ErrorCode::InvalidRequest, "Chemin d'archive invalide."))
}

#[cfg(not(target_os = "linux"))]
fn native_path(path: &Path) -> ArchiveResult<widestring::WideCString> {
    widestring::WideCString::from_os_str(path.as_os_str())
        .map_err(|_| ArchiveError::new(ErrorCode::InvalidRequest, "Chemin d'archive invalide."))
}

fn wide_text(chars: &[sys::WCHAR]) -> String {
    let end = chars.iter().position(|&c| c == 0).unwrap_or(chars.len());
    // SAFETY : `wchar_t` et `WideChar` ont la même taille sur chaque plateforme.
    let chars = unsafe { std::slice::from_raw_parts(chars.as_ptr().cast::<WideChar>(), end) };
    widestring::WideStr::from_slice(chars).to_string_lossy()
}

pub fn read(path: &Path, options: &ReadOptions<'_>, guard: &mut Guard<'_>) -> ArchiveResult<ReadSummary> {
    let given = options.password.is_some();
    let listing = options.mode == Mode::List;
    let native = native_path(path)?;
    let mut password = None;
    if let Some(secret) = options.password {
        let wide = widestring::WideCString::from_str(secret.expose())
            .map_err(|_| ArchiveError::new(ErrorCode::InvalidRequest, "Mot de passe invalide."))?;
        password = Some(Zeroizing::new(wide.into_vec_with_nul()));
    }
    let mut context = Context {
        guard,
        password,
        failure: None,
        link: None,
        forward: false,
    };
    // Un seul pointeur brut, partagé avec le rappel C, sert à tous les accès.
    let shared: *mut Context<'_, '_> = &mut context;

    let mut open = sys::OpenArchiveDataEx::new(
        native.as_ptr().cast(),
        if listing { sys::RAR_OM_LIST } else { sys::RAR_OM_EXTRACT },
    );
    open.callback = Some(callback);
    open.user_data = shared as sys::LPARAM;
    // SAFETY : structure initialisée, chemin terminé par un zéro et vivant.
    let raw = unsafe { sys::RAROpenArchiveEx(ptr::addr_of_mut!(open).cast_const()) };
    // SAFETY : aucun appel UnRAR n'est en cours, l'accès est exclusif.
    let context = unsafe { &mut *shared };
    if raw.is_null() {
        let headers_encrypted = open.flags & sys::ROADF_ENCHEADERS != 0;
        return Err(context
            .failure
            .take()
            .unwrap_or_else(|| code_error(open.open_result as c_int, given, headers_encrypted)));
    }
    let handle = Handle(raw);
    if open.flags & sys::ROADF_VOLUME != 0 && open.flags & sys::ROADF_FIRSTVOLUME == 0 {
        return Err(ArchiveError::new(
            ErrorCode::VolumeMissing,
            "Ce fichier n'est pas le premier volume de l'archive RAR. Ouvrez le premier volume.",
        ));
    }
    let headers_encrypted = open.flags & sys::ROADF_ENCHEADERS != 0;
    let mut any_encrypted = headers_encrypted;
    let mut redir = vec![0 as sys::WCHAR; REDIR_NAME_LEN];

    loop {
        redir.fill(0);
        let mut header = Box::<sys::HeaderDataEx>::default();
        header.redir_name = redir.as_mut_ptr();
        header.redir_name_size = REDIR_NAME_LEN as c_uint;
        // SAFETY : poignée valide ; `header` et `redir` vivent pendant l'appel.
        let code = unsafe { sys::RARReadHeaderEx(handle.0, ptr::from_mut(&mut *header).cast_const()) };
        // SAFETY : l'appel UnRAR est terminé.
        let context = unsafe { &mut *shared };
        match code {
            sys::ERAR_SUCCESS => {}
            sys::ERAR_END_ARCHIVE => break,
            other => {
                return Err(context
                    .failure
                    .take()
                    .unwrap_or_else(|| code_error(other, given, headers_encrypted)))
            }
        }
        if header.dict_size > MAX_DICTIONARY_KIB {
            return Err(Limits::exceeded("mémoire nécessaire à la décompression RAR"));
        }
        let encrypted = header.flags & sys::RHDF_ENCRYPTED != 0;
        any_encrypted |= encrypted;
        let unix_mode = (header.host_os == HOST_UNIX).then_some(header.file_attr);
        let is_dir = header.flags & sys::RHDF_DIRECTORY != 0;
        // SAFETY : tampon terminé par un zéro (dernier élément jamais écrit).
        let redir_target = unsafe { WideCStr::from_ptr_str(redir.as_ptr().cast::<WideChar>()) }.to_string_lossy();
        let rar4_link = !is_dir && header.redir_type == 0 && unix_mode.is_some_and(|m| m & 0o170_000 == 0o120_000);
        let kind = match header.redir_type {
            1..=3 => EntryKind::Symlink(Some(redir_target.replace('\\', "/"))),
            4 | 5 => EntryKind::Hardlink(redir_target.replace('\\', "/")),
            _ if is_dir => EntryKind::Dir,
            _ if rar4_link => EntryKind::Symlink(None),
            _ => EntryKind::File,
        };
        let filetime = u64::from(header.mtime_high) << 32 | u64::from(header.mtime_low);
        let mut meta = EntryMeta {
            path: String::new(),
            size: Some(if kind == EntryKind::File {
                u64::from(header.unp_size_high) << 32 | u64::from(header.unp_size)
            } else {
                0
            }),
            compressed: Some(u64::from(header.pack_size_high) << 32 | u64::from(header.pack_size)),
            modified: filetime_to_system(filetime),
            mode: unix_mode,
            encrypted,
            kind,
        };
        let name = wide_text(&header.filename_w);
        let rules = PathRules::for_host(true);
        let is_file = meta.kind == EntryKind::File;

        let mut operation = sys::RAR_SKIP;
        if rar4_link && !listing {
            context.link = Some(Vec::new());
            operation = sys::RAR_TEST;
        } else {
            let action = context.guard.entry(&name, rules, meta.clone())?;
            if is_file && action == Some(Action::Read) && !listing {
                operation = sys::RAR_TEST;
                context.forward = true;
            }
        }
        // SAFETY : poignée valide ; aucune destination, donc aucune écriture disque.
        let code = unsafe { sys::RARProcessFileW(handle.0, operation, ptr::null(), ptr::null()) };
        // SAFETY : l'appel UnRAR est terminé.
        let context = unsafe { &mut *shared };
        let forwarded = std::mem::take(&mut context.forward);
        if let Some(failure) = context.failure.take() {
            return Err(failure);
        }
        if code != sys::ERAR_SUCCESS {
            return Err(code_error(code, given, encrypted));
        }
        if let Some(target) = context.link.take() {
            let target = String::from_utf8(target).map_err(|_| ArchiveError::corrupted("cible de lien illisible"))?;
            meta.kind = EntryKind::Symlink(Some(target));
            context.guard.entry(&name, rules, meta)?;
            context.guard.skip_entry();
        } else if forwarded {
            context.guard.end_entry()?;
        } else {
            context.guard.skip_entry();
        }
    }
    // SAFETY : plus aucun appel UnRAR en cours.
    let context = unsafe { &mut *shared };
    Ok(ReadSummary {
        verification: Verification::Passed,
        encrypted: any_encrypted,
        warnings: std::mem::take(&mut context.guard.warnings),
    })
}
