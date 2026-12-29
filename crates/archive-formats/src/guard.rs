use std::io::{self, Read};
use std::time::{Duration, Instant};

use archive_domain::{ArchiveError, ArchiveResult, Limits};
use archive_filesystem::{normalize_entry_path, PathRules, BUFFER_SIZE};

use crate::{Action, EntryKind, EntryMeta, Mode, Visitor};

/// Applique les limites et la validation des chemins entre l'adaptateur et le
/// visiteur. Les compteurs portent sur les octets réellement produits.
pub struct Guard<'a> {
    visitor: &'a mut dyn Visitor,
    limits: &'a Limits,
    mode: Mode,
    archive_bytes: u64,
    deadline: Instant,
    entries: u64,
    total: u64,
    current: Option<Current>,
    pub warnings: Vec<String>,
}

struct Current {
    path: String,
    announced: Option<u64>,
    seen: u64,
    read: bool,
}

impl<'a> Guard<'a> {
    pub fn new(
        visitor: &'a mut dyn Visitor,
        limits: &'a Limits,
        mode: Mode,
        archive_bytes: u64,
    ) -> Self {
        Self {
            visitor,
            limits,
            mode,
            archive_bytes,
            deadline: Instant::now() + Duration::from_secs(limits.max_duration_seconds),
            entries: 0,
            total: 0,
            current: None,
            warnings: Vec::new(),
        }
    }

    pub fn limits(&self) -> &Limits {
        self.limits
    }

    pub fn tick(&mut self, ratio: Option<f64>) -> ArchiveResult<()> {
        if Instant::now() > self.deadline {
            return Err(Limits::exceeded("durée maximale atteinte"));
        }
        self.visitor.tick(ratio)
    }

    /// Refuse d'emblée un index annonçant trop d'entrées.
    pub fn announce_entries(&self, count: u64) -> ArchiveResult<()> {
        if count > self.limits.max_entries {
            return Err(Limits::exceeded("trop d'entrées dans l'archive"));
        }
        Ok(())
    }

    fn count(&mut self, bytes: u64) -> ArchiveResult<()> {
        self.total = self.total.saturating_add(bytes);
        if self.total > self.limits.max_total_bytes {
            return Err(Limits::exceeded("volume décompressé trop important"));
        }
        if self.total > self.limits.ratio_floor_bytes
            && self.total / self.archive_bytes.max(1) > self.limits.max_ratio
        {
            return Err(Limits::exceeded("taux de compression anormal (archive bombe)"));
        }
        Ok(())
    }

    /// Présente une entrée. `None` : la racine de l'archive, sans intérêt.
    pub fn entry(&mut self, raw_path: &str, rules: PathRules, mut meta: EntryMeta) -> ArchiveResult<Option<Action>> {
        self.tick(None)?;
        self.entries += 1;
        self.announce_entries(self.entries)?;
        meta.path = normalize_entry_path(raw_path, self.limits, rules)?;
        meta.mode = meta.mode.map(|m| m & 0o777);
        if meta.path.is_empty() {
            return if meta.kind == EntryKind::Dir {
                Ok(None)
            } else {
                Err(ArchiveError::corrupted("entrée sans nom"))
            };
        }
        if let Some(size) = meta.size {
            if size > self.limits.max_entry_bytes {
                return Err(Limits::exceeded("fichier trop volumineux dans l'archive"));
            }
            if self.mode == Mode::List {
                self.count(size)?;
            }
        }
        let action = self.visitor.entry(&meta)?;
        self.current = Some(Current {
            path: meta.path,
            announced: meta.size.filter(|_| meta.kind == EntryKind::File),
            seen: 0,
            read: action == Action::Read,
        });
        Ok(Some(action))
    }

    /// Octets décompressés de l'entrée courante, transmis ou seulement comptés.
    pub fn data(&mut self, chunk: &[u8]) -> ArchiveResult<()> {
        let current = self.current.as_mut().expect("entrée courante");
        current.seen += chunk.len() as u64;
        if current.announced.is_some_and(|size| current.seen > size) {
            return Err(ArchiveError::corrupted(format!(
                "« {} » est plus volumineux qu'annoncé",
                current.path
            )));
        }
        if current.seen > self.limits.max_entry_bytes {
            return Err(Limits::exceeded("fichier trop volumineux dans l'archive"));
        }
        let read = current.read;
        // En mode liste, une taille annoncée a déjà été comptée.
        if self.mode == Mode::Read || current.announced.is_none() {
            self.count(chunk.len() as u64)?;
        }
        if read {
            self.visitor.data(chunk)?;
        }
        Ok(())
    }

    pub fn end_entry(&mut self) -> ArchiveResult<()> {
        let current = self.current.take().expect("entrée courante");
        if current.announced.is_some_and(|size| current.seen != size) {
            return Err(ArchiveError::corrupted(format!(
                "« {} » est incomplet",
                current.path
            )));
        }
        if current.read {
            self.visitor.end_entry()?;
        }
        Ok(())
    }

    /// Entrée dont le contenu n'est pas lu du tout.
    pub fn skip_entry(&mut self) {
        self.current = None;
    }

    /// Octets hors entrées (bourrage, fin de flux), comptés eux aussi.
    pub fn count_trailing(&mut self, bytes: u64) -> ArchiveResult<()> {
        self.count(bytes)
    }

    /// Lit toute l'entrée courante. `ratio` donne l'avancement si connu.
    pub fn pump(
        &mut self,
        reader: &mut dyn Read,
        ratio: &dyn Fn() -> Option<f64>,
        on_error: &dyn Fn(io::Error) -> ArchiveError,
    ) -> ArchiveResult<()> {
        let mut buffer = vec![0u8; BUFFER_SIZE];
        loop {
            self.tick(ratio())?;
            match reader.read(&mut buffer) {
                Ok(0) => return self.end_entry(),
                Ok(n) => self.data(&buffer[..n])?,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) => return Err(on_error(e)),
            }
        }
    }
}
