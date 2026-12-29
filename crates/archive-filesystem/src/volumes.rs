//! Archive en un ou plusieurs volumes, vue comme un flux unique.
//!
//! Les volumes sont un découpage brut `nom.ext.001`, `.002`… compatible avec
//! `cat` et 7-Zip.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode};

/// `base` pour un fichier unique, `base.001` pour le premier volume, etc.
pub fn volume_path(base: &Path, index: Option<usize>) -> PathBuf {
    match index {
        None => base.to_path_buf(),
        Some(i) => {
            let mut name = base.as_os_str().to_owned();
            name.push(format!(".{:03}", i + 1));
            PathBuf::from(name)
        }
    }
}

/// `archive.7z.003` → (`archive.7z`, 3).
fn split_volume_suffix(path: &Path) -> Option<(PathBuf, usize)> {
    let text = path.to_str()?;
    let (base, suffix) = text.rsplit_once('.')?;
    if suffix.len() < 3 || !suffix.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some((PathBuf::from(base), suffix.parse().ok()?))
}

pub struct VolumeReader {
    volumes: Vec<(PathBuf, u64)>,
    /// Un seul descripteur ouvert à la fois, quel que soit le nombre de volumes.
    open: Option<(usize, File)>,
    position: u64,
    length: u64,
}

impl VolumeReader {
    /// Ouvre une archive ; à partir de n'importe quel volume, retrouve la série.
    pub fn open(path: &Path) -> ArchiveResult<Self> {
        let paths = match split_volume_suffix(path) {
            Some((base, number)) if number > 0 => series(&base, number)?,
            _ => vec![path.to_path_buf()],
        };
        Self::from_paths(paths)
    }

    pub fn from_paths(paths: Vec<PathBuf>) -> ArchiveResult<Self> {
        let mut volumes = Vec::with_capacity(paths.len());
        let mut length = 0u64;
        for path in paths {
            let meta = fs::metadata(&path).map_err(|e| ArchiveError::io("Ouverture de l'archive", e))?;
            if !meta.is_file() {
                return Err(ArchiveError::new(
                    ErrorCode::InvalidRequest,
                    "L'élément choisi n'est pas un fichier d'archive.",
                ));
            }
            length += meta.len();
            volumes.push((path, meta.len()));
        }
        Ok(Self {
            volumes,
            open: None,
            position: 0,
            length,
        })
    }

    pub fn len(&self) -> u64 {
        self.length
    }

    pub fn is_empty(&self) -> bool {
        self.length == 0
    }

    pub fn volume_count(&self) -> usize {
        self.volumes.len()
    }

    pub fn first_path(&self) -> &Path {
        &self.volumes[0].0
    }
}

fn series(base: &Path, requested: usize) -> ArchiveResult<Vec<PathBuf>> {
    let mut paths = Vec::new();
    loop {
        let path = volume_path(base, Some(paths.len()));
        if !path.is_file() {
            break;
        }
        paths.push(path);
    }
    let next = volume_path(base, Some(paths.len() + 1));
    if paths.len() < requested || next.is_file() {
        return Err(ArchiveError::new(
            ErrorCode::VolumeMissing,
            format!("Le volume {:03} de l'archive est introuvable.", paths.len() + 1),
        ));
    }
    Ok(paths)
}

impl Read for VolumeReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.position >= self.length {
            return Ok(0);
        }
        let mut offset = self.position;
        let mut index = 0;
        while offset >= self.volumes[index].1 {
            offset -= self.volumes[index].1;
            index += 1;
        }
        if self.open.as_ref().is_none_or(|(i, _)| *i != index) {
            self.open = Some((index, File::open(&self.volumes[index].0)?));
        }
        let (_, file) = self.open.as_mut().expect("volume ouvert");
        file.seek(SeekFrom::Start(offset))?;
        let available = self.volumes[index].1 - offset;
        let wanted = buf.len().min(usize::try_from(available).unwrap_or(usize::MAX));
        let read = file.read(&mut buf[..wanted])?;
        if read == 0 {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        self.position += read as u64;
        Ok(read)
    }
}

impl Seek for VolumeReader {
    fn seek(&mut self, target: SeekFrom) -> io::Result<u64> {
        self.position = resolve_seek(target, self.position, self.length)?;
        Ok(self.position)
    }
}

fn resolve_seek(target: SeekFrom, position: u64, length: u64) -> io::Result<u64> {
    let resolved = match target {
        SeekFrom::Start(offset) => Some(offset),
        SeekFrom::Current(delta) => position.checked_add_signed(delta),
        SeekFrom::End(delta) => length.checked_add_signed(delta),
    };
    resolved.ok_or_else(|| io::ErrorKind::InvalidInput.into())
}

/// Écrit un fichier unique ou une série de volumes de taille fixe.
pub struct VolumeWriter {
    base: PathBuf,
    limit: Option<u64>,
    files: Vec<File>,
    position: u64,
    length: u64,
}

impl VolumeWriter {
    pub fn create(base: &Path, limit: Option<u64>) -> io::Result<Self> {
        let mut writer = Self {
            base: base.to_path_buf(),
            limit,
            files: Vec::new(),
            position: 0,
            length: 0,
        };
        writer.add_volume()?;
        Ok(writer)
    }

    fn add_volume(&mut self) -> io::Result<()> {
        // 999 volumes : limite du suffixe à trois chiffres et des descripteurs ouverts.
        if self.files.len() >= 999 {
            return Err(ArchiveError::new(
                ErrorCode::InvalidRequest,
                "Trop de volumes : choisissez une taille de volume plus grande.",
            )
            .into_io());
        }
        let path = volume_path(&self.base, self.limit.map(|_| self.files.len()));
        self.files
            .push(OpenOptions::new().write(true).create_new(true).open(path)?);
        Ok(())
    }

    pub fn len(&self) -> u64 {
        self.length
    }

    pub fn is_empty(&self) -> bool {
        self.length == 0
    }

    pub fn paths(&self) -> Vec<PathBuf> {
        (0..self.files.len())
            .map(|i| volume_path(&self.base, self.limit.map(|_| i)))
            .collect()
    }

    pub fn sync(&self) -> io::Result<()> {
        self.files.iter().try_for_each(File::sync_all)
    }
}

impl Write for VolumeWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        let limit = self.limit.unwrap_or(u64::MAX);
        let index = (self.position / limit) as usize;
        let offset = self.position % limit;
        while self.files.len() <= index {
            self.add_volume()?;
        }
        let room = usize::try_from(limit - offset).unwrap_or(usize::MAX);
        let file = &mut self.files[index];
        file.seek(SeekFrom::Start(offset))?;
        let written = file.write(&buf[..buf.len().min(room)])?;
        self.position += written as u64;
        self.length = self.length.max(self.position);
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Seek for VolumeWriter {
    fn seek(&mut self, target: SeekFrom) -> io::Result<u64> {
        self.position = resolve_seek(target, self.position, self.length)?;
        Ok(self.position)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volumes_round_trip_with_header_rewrite() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("a.7z");
        let data: Vec<u8> = (0..2500u32).map(|i| i as u8).collect();
        let mut writer = VolumeWriter::create(&base, Some(1000)).unwrap();
        writer.write_all(&data).unwrap();
        writer.seek(SeekFrom::Start(998)).unwrap();
        writer.write_all(b"ABCD").unwrap();
        assert_eq!((writer.paths().len(), writer.len()), (3, 2500));

        let mut expected = data;
        expected[998..1002].copy_from_slice(b"ABCD");
        // N'importe quel volume permet de retrouver la série.
        let mut reader = VolumeReader::open(&dir.path().join("a.7z.002")).unwrap();
        let mut read = Vec::new();
        reader.read_to_end(&mut read).unwrap();
        assert_eq!(read, expected);
        reader.seek(SeekFrom::End(-3)).unwrap();
        read.clear();
        reader.read_to_end(&mut read).unwrap();
        assert_eq!(read, expected[2497..]);

        // Windows ne retire vraiment un fichier qu'une fois fermé.
        drop((writer, reader));
        fs::remove_file(dir.path().join("a.7z.002")).unwrap();
        let err = VolumeReader::open(&dir.path().join("a.7z.001")).err().unwrap();
        assert_eq!(err.code, ErrorCode::VolumeMissing);
    }

    #[test]
    fn single_file_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("a.zip");
        fs::write(&base, "x").unwrap();
        assert!(VolumeWriter::create(&base, None).is_err());
    }
}
