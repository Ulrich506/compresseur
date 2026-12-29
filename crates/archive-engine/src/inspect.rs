use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use archive_domain::{
    AnalyzeRequest, ArchiveInfo, ArchiveNode, ArchiveResult, ErrorCode, InspectRequest, JobPhase, NodeKind, SourceStats,
};
use archive_filesystem::{stat_source, windows_issue, VolumeReader};
use archive_formats::{detect_format, read_archive, Action, EntryKind, EntryMeta, Mode, ReadOptions, Visitor};
use serde::Serialize;

use crate::{JobContext, JobEvent};

/// Lit le contenu d'une archive sans rien extraire.
pub fn inspect(request: &InspectRequest, ctx: &JobContext<'_>) -> ArchiveResult<ArchiveInfo> {
    request.limits.validate()?;
    ctx.emit(JobEvent::AnalysisStarted);
    ctx.enter(JobPhase::Analyzing);
    let path = Path::new(&request.archive_path);
    let format = detect_format(path)?;
    let volumes = VolumeReader::open(path)?;
    let mut tree = Tree {
        ctx,
        nodes: Vec::new(),
        index: HashMap::new(),
        files: 0,
        folders: 0,
        bytes: 0,
        duplicates: 0,
        special: 0,
        unknown_size: None,
    };
    let options = ReadOptions {
        password: request.password.as_ref(),
        limits: &request.limits,
        mode: Mode::List,
    };
    let summary = read_archive(path, format, &options, &mut tree)?;
    let mut warnings = summary.warnings;
    warnings.extend(tree.warnings());
    let modified = std::fs::metadata(path).and_then(|m| m.modified()).ok();
    Ok(ArchiveInfo {
        file_name: path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        source_path: request.archive_path.clone(),
        format,
        size_bytes: volumes.len(),
        uncompressed_bytes: tree.bytes,
        file_count: tree.files,
        folder_count: tree.folders,
        modified_ms: millis(modified),
        encrypted: summary.encrypted,
        volume_count: volumes.volume_count() as u32,
        warnings,
        capabilities: format.capabilities(),
        root_nodes: tree.into_nodes(),
    })
}

fn millis(time: Option<SystemTime>) -> Option<i64> {
    time?.duration_since(UNIX_EPOCH).ok()?.as_millis().try_into().ok()
}

struct Item {
    node: ArchiveNode,
    children: Vec<usize>,
    root: bool,
}

struct Tree<'a> {
    ctx: &'a JobContext<'a>,
    nodes: Vec<Item>,
    index: HashMap<String, usize>,
    files: u64,
    folders: u64,
    bytes: u64,
    duplicates: u64,
    special: u64,
    /// Fichier dont la taille n'est connue qu'une fois lu.
    unknown_size: Option<usize>,
}

impl Tree<'_> {
    fn insert(&mut self, path: &str, kind: NodeKind) -> usize {
        let (parent, name) = match path.rsplit_once('/') {
            Some((parent, name)) => (Some(parent), name),
            None => (None, path),
        };
        // Les dossiers sans entrée propre sont recréés avec leur vrai chemin.
        let parent = parent.map(|p| match self.index.get(p) {
            Some(&index) => index,
            None => self.insert(p, NodeKind::Folder),
        });
        let index = self.nodes.len();
        self.nodes.push(Item {
            node: ArchiveNode {
                name: name.to_string(),
                path: path.to_string(),
                kind,
                size_bytes: 0,
                compressed_bytes: None,
                modified_ms: None,
                hidden: name.starts_with('.'),
                children: Vec::new(),
            },
            children: Vec::new(),
            root: parent.is_none(),
        });
        self.index.insert(path.to_string(), index);
        if kind == NodeKind::Folder {
            self.folders += 1;
        } else {
            self.files += 1;
        }
        if let Some(parent) = parent {
            self.nodes[parent].children.push(index);
        }
        index
    }

    fn warnings(&self) -> Vec<String> {
        let mut warnings = Vec::new();
        if self.duplicates > 0 {
            warnings.push(format!(
                "{} entrée(s) en double : l'extraction complète sera refusée.",
                self.duplicates
            ));
        }
        if self.special > 0 {
            warnings.push(format!(
                "{} fichier(s) spécial(aux) ne seront pas extraits.",
                self.special
            ));
        }
        let mut folded = HashSet::with_capacity(self.index.len());
        let collisions = self.index.keys().filter(|p| !folded.insert(p.to_lowercase())).count();
        if collisions > 0 {
            warnings.push(format!(
                "{collisions} nom(s) ne diffèrent que par la casse : ils entreront en conflit sous Windows et macOS."
            ));
        }
        let reserved = self
            .nodes
            .iter()
            .filter(|i| windows_issue(&i.node.name).is_some())
            .count();
        if reserved > 0 {
            warnings.push(format!("{reserved} nom(s) ne sont pas utilisables sous Windows."));
        }
        warnings
    }

    /// Assemble l'arbre : dossiers d'abord, puis ordre alphabétique.
    fn into_nodes(self) -> Vec<ArchiveNode> {
        let mut slots: Vec<Option<Item>> = self.nodes.into_iter().map(Some).collect();
        let mut roots = Vec::new();
        // Un enfant est toujours créé après son parent : en partant de la fin,
        // chaque nœud est complet lorsqu'on l'attache.
        let mut finished: Vec<Option<ArchiveNode>> = (0..slots.len()).map(|_| None).collect();
        for index in (0..slots.len()).rev() {
            let item = slots[index].take().expect("nœud non traité");
            let mut node = item.node;
            node.children = item.children.iter().filter_map(|&c| finished[c].take()).collect();
            sort(&mut node.children);
            if node.kind == NodeKind::Folder {
                node.size_bytes = node.children.iter().map(|c| c.size_bytes).sum();
            }
            if item.root {
                roots.push(node);
            } else {
                finished[index] = Some(node);
            }
        }
        sort(&mut roots);
        roots
    }
}

fn sort(nodes: &mut [ArchiveNode]) {
    nodes.sort_by(|a, b| {
        (a.kind != NodeKind::Folder)
            .cmp(&(b.kind != NodeKind::Folder))
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
}

impl Visitor for Tree<'_> {
    fn entry(&mut self, meta: &EntryMeta) -> ArchiveResult<Action> {
        let kind = match meta.kind {
            EntryKind::Dir => NodeKind::Folder,
            EntryKind::File => NodeKind::File,
            EntryKind::Symlink(_) | EntryKind::Hardlink(_) => NodeKind::Link,
            EntryKind::Special => {
                self.special += 1;
                return Ok(Action::Skip);
            }
        };
        let index = match self.index.get(&meta.path) {
            Some(&index) if kind == NodeKind::Folder && self.nodes[index].node.kind == NodeKind::Folder => index,
            Some(_) => {
                self.duplicates += 1;
                return Ok(Action::Skip);
            }
            None => self.insert(&meta.path, kind),
        };
        let node = &mut self.nodes[index].node;
        node.modified_ms = millis(meta.modified);
        node.compressed_bytes = meta.compressed.filter(|_| kind == NodeKind::File);
        if kind == NodeKind::File {
            match meta.size {
                Some(size) => {
                    node.size_bytes = size;
                    self.bytes += size;
                }
                None => {
                    self.unknown_size = Some(index);
                    return Ok(Action::Read);
                }
            }
        }
        let count = self.files + self.folders;
        self.ctx.update(|t| t.processed_entries = count);
        Ok(Action::Skip)
    }

    fn data(&mut self, chunk: &[u8]) -> ArchiveResult<()> {
        if let Some(index) = self.unknown_size {
            self.nodes[index].node.size_bytes += chunk.len() as u64;
            self.bytes += chunk.len() as u64;
        }
        Ok(())
    }

    fn end_entry(&mut self) -> ArchiveResult<()> {
        self.unknown_size = None;
        Ok(())
    }

    fn tick(&mut self, ratio: Option<f64>) -> ArchiveResult<()> {
        self.ctx.update(|t| t.ratio_hint = ratio);
        self.ctx.check()
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceProblem {
    pub path: String,
    pub code: ErrorCode,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeReport {
    pub entries: Vec<SourceStats>,
    pub problems: Vec<SourceProblem>,
}

/// Mesure les éléments choisis, sans lire le contenu des fichiers.
pub fn analyze_sources(request: &AnalyzeRequest, ctx: &JobContext<'_>) -> ArchiveResult<AnalyzeReport> {
    let mut report = AnalyzeReport {
        entries: Vec::new(),
        problems: Vec::new(),
    };
    let mut seen = HashSet::new();
    for path in &request.source_paths {
        match stat_source(path, &mut || ctx.check()) {
            Ok(stats) => {
                if seen.insert(stats.path.clone()) {
                    report.entries.push(stats);
                }
            }
            Err(e) if e.is_cancelled() => return Err(e),
            Err(e) => report.problems.push(SourceProblem {
                path: path.clone(),
                code: e.code,
                message: e.message,
            }),
        }
    }
    Ok(report)
}
