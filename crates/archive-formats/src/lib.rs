//! Adaptateurs de formats derrière deux contrats uniques.
//!
//! * [`read_archive`] parcourt une archive et pousse ses données, bloc par
//!   bloc, vers un [`Visitor`]. L'inspection, la vérification et l'extraction
//!   sont trois visiteurs différents du même code.
//! * [`write_archive`] lit des sources ouvertes à la demande et écrit l'archive.
//!
//! Les chemins, tailles et taux sont contrôlés par [`guard::Guard`] pour tous
//! les formats, pendant la lecture réelle et pas seulement d'après les en-têtes.

mod guard;
mod rar;
mod seven_zip;
mod tarball;
mod zip_format;

use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::time::SystemTime;

use archive_domain::{
    ArchiveError, ArchiveFormat, ArchiveResult, CompressionLevel, ErrorCode, Limits, Secret,
    Verification,
};
use archive_filesystem::{ScannedEntry, VolumeReader, VolumeWriter, BUFFER_SIZE};

pub use guard::Guard;

type Input = BufReader<VolumeReader>;
type Output = BufWriter<VolumeWriter>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EntryKind {
    File,
    Dir,
    /// Cible inconnue tant que le contenu n'est pas lu (ZIP, 7Z en inspection).
    Symlink(Option<String>),
    Hardlink(String),
    /// Périphérique, FIFO… : jamais extrait.
    Special,
}

#[derive(Debug, Clone)]
pub struct EntryMeta {
    /// Chemin normalisé et contrôlé, jamais vide.
    pub path: String,
    pub kind: EntryKind,
    pub size: Option<u64>,
    pub compressed: Option<u64>,
    pub modified: Option<SystemTime>,
    /// Droits standard uniquement (0o777).
    pub mode: Option<u32>,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Read,
    Skip,
}

pub trait Visitor {
    fn entry(&mut self, meta: &EntryMeta) -> ArchiveResult<Action>;
    /// Données d'un fichier pour lequel `entry` a répondu [`Action::Read`].
    fn data(&mut self, chunk: &[u8]) -> ArchiveResult<()>;
    fn end_entry(&mut self) -> ArchiveResult<()>;
    /// Appelé très souvent : point d'annulation et de progression.
    /// `ratio` est l'avancement dans l'archive lorsqu'il est connu.
    fn tick(&mut self, ratio: Option<f64>) -> ArchiveResult<()>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// Métadonnées seules. Les TAR.* restent lus en entier, faute d'index.
    List,
    Read,
}

pub struct ReadOptions<'a> {
    pub password: Option<&'a Secret>,
    pub limits: &'a Limits,
    pub mode: Mode,
}

#[derive(Debug, Clone)]
pub struct ReadSummary {
    pub verification: Verification,
    pub encrypted: bool,
    pub warnings: Vec<String>,
}

/// Identifie le format d'après le contenu.
pub fn detect_format(path: &Path) -> ArchiveResult<ArchiveFormat> {
    let volumes = VolumeReader::open(path)?;
    let mut head = [0u8; 16];
    let mut filled = 0;
    let mut file = File::open(volumes.first_path())
        .map_err(|e| ArchiveError::io("Ouverture de l'archive", e))?;
    while filled < head.len() {
        match file.read(&mut head[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(e) => return Err(ArchiveError::io("Lecture de l'archive", e)),
        }
    }
    ArchiveFormat::from_magic(&head[..filled]).ok_or_else(|| {
        ArchiveError::new(
            ErrorCode::UnsupportedFormat,
            "Ce fichier n'est pas une archive ZIP, TAR.ZST, TAR.GZ, 7Z ou RAR reconnue.",
        )
    })
}

/// Parcourt toute l'archive. Le succès signifie que le flux a été lu jusqu'au
/// bout et que les sommes de contrôle disponibles sont exactes.
pub fn read_archive(
    path: &Path,
    format: ArchiveFormat,
    options: &ReadOptions<'_>,
    visitor: &mut dyn Visitor,
) -> ArchiveResult<ReadSummary> {
    let volumes = VolumeReader::open(path)?;
    let mut guard = Guard::new(visitor, options.limits, options.mode, volumes.len());
    if format == ArchiveFormat::Rar {
        return rar::read(volumes.first_path(), options, &mut guard);
    }
    let input = BufReader::with_capacity(BUFFER_SIZE, volumes);
    match format {
        ArchiveFormat::Zip => zip_format::read(input, options, &mut guard),
        ArchiveFormat::SevenZip => seven_zip::read(input, options, &mut guard),
        ArchiveFormat::TarGz | ArchiveFormat::TarZst => tarball::read(input, format, options, &mut guard),
        ArchiveFormat::Rar => unreachable!("traité plus haut"),
    }
}

/// Ouvre à la demande le contenu des fichiers à archiver. Le lecteur renvoyé
/// doit fournir exactement la taille annoncée ou échouer.
pub trait Source {
    fn open(&self, index: usize) -> ArchiveResult<Box<dyn Read + '_>>;
    /// Une entrée sans contenu (dossier, lien, fichier vide) est écrite.
    fn written(&self, index: usize) -> ArchiveResult<()>;
}

pub struct WriteOptions<'a> {
    pub level: CompressionLevel,
    /// Nombre de cœurs que le codec peut utiliser (1 : séquentiel).
    pub threads: u32,
    pub password: Option<&'a Secret>,
}

/// Écrit l'archive complète et la force sur le disque. Renvoie les volumes.
pub fn write_archive(
    output: VolumeWriter,
    format: ArchiveFormat,
    entries: &[ScannedEntry],
    source: &dyn Source,
    options: &WriteOptions<'_>,
) -> ArchiveResult<VolumeWriter> {
    let output = BufWriter::with_capacity(BUFFER_SIZE, output);
    let output = match format {
        ArchiveFormat::Zip => zip_format::write(output, entries, source, options)?,
        ArchiveFormat::TarGz | ArchiveFormat::TarZst => {
            tarball::write(output, format, entries, source, options)?
        }
        ArchiveFormat::SevenZip => seven_zip::write(output, entries, source, options)?,
        ArchiveFormat::Rar => {
            return Err(ArchiveError::new(
                ErrorCode::UnsupportedFormat,
                "La création d'archives RAR n'est pas prise en charge.",
            ))
        }
    };
    let mut output = output;
    output.flush().map_err(write_error)?;
    let volumes = output
        .into_inner()
        .map_err(|e| write_error(e.into_error()))?;
    volumes.sync().map_err(write_error)?;
    Ok(volumes)
}

fn write_error(e: std::io::Error) -> ArchiveError {
    ArchiveError::io("Écriture de l'archive", e)
}

fn password_error(given: bool) -> ArchiveError {
    if given {
        ArchiveError::new(
            ErrorCode::WrongPassword,
            "Mot de passe incorrect, ou données chiffrées endommagées.",
        )
    } else {
        ArchiveError::new(
            ErrorCode::PasswordRequired,
            "Cette archive est protégée par un mot de passe.",
        )
    }
}

/// Cible d'un lien stockée comme contenu : petite et en texte.
const MAX_LINK_BYTES: u64 = 4096;

fn read_link_target(reader: &mut dyn Read) -> ArchiveResult<String> {
    let mut raw = Vec::new();
    reader
        .take(MAX_LINK_BYTES + 1)
        .read_to_end(&mut raw)
        .map_err(|e| ArchiveError::io("Lecture de l'archive", e))?;
    if raw.len() as u64 > MAX_LINK_BYTES {
        return Err(Limits::exceeded("cible de lien trop longue"));
    }
    String::from_utf8(raw).map_err(|_| ArchiveError::corrupted("cible de lien illisible"))
}
