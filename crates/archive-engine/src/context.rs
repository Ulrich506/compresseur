use std::cell::{Cell, RefCell};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use archive_domain::{ArchiveError, ArchiveResult, JobPhase, Progress, ProgressTracker};
use uuid::Uuid;

/// Nombre d'avertissements transmis un à un ; les suivants sont totalisés.
const MAX_WARNINGS: u64 = 200;

#[derive(Debug, Clone)]
pub enum JobEvent {
    AnalysisStarted,
    AnalysisCompleted {
        total_bytes: u64,
        file_count: u64,
        folder_count: u64,
    },
    Progress(Progress),
    Warning(String),
}

/// Tout ce qu'une opération partage : annulation, progression, avertissements.
pub struct JobContext<'a> {
    pub id: Uuid,
    pub temp_root: PathBuf,
    cancel: &'a AtomicBool,
    sink: &'a dyn Fn(JobEvent),
    tracker: RefCell<ProgressTracker>,
    warnings: Cell<u64>,
}

impl<'a> JobContext<'a> {
    pub fn new(id: Uuid, temp_root: PathBuf, cancel: &'a AtomicBool, sink: &'a dyn Fn(JobEvent)) -> Self {
        Self {
            id,
            temp_root,
            cancel,
            sink,
            tracker: RefCell::new(ProgressTracker::new()),
            warnings: Cell::new(0),
        }
    }

    pub fn check(&self) -> ArchiveResult<()> {
        if self.cancel.load(Ordering::Relaxed) {
            Err(ArchiveError::cancelled())
        } else {
            Ok(())
        }
    }

    pub fn emit(&self, event: JobEvent) {
        (self.sink)(event);
    }

    pub fn warn(&self, message: impl Into<String>) {
        let count = self.warnings.get() + 1;
        self.warnings.set(count);
        if count <= MAX_WARNINGS {
            self.emit(JobEvent::Warning(message.into()));
        }
    }

    /// Annonce les avertissements au-delà du plafond et renvoie leur nombre total.
    pub fn close_warnings(&self) -> u64 {
        let count = self.warnings.get();
        if count > MAX_WARNINGS {
            self.emit(JobEvent::Warning(format!(
                "{} autres avertissements ne sont pas détaillés.",
                count - MAX_WARNINGS
            )));
        }
        count
    }

    pub fn enter(&self, phase: JobPhase) {
        self.tracker.borrow_mut().enter(phase);
        self.report(true);
    }

    pub fn update(&self, change: impl FnOnce(&mut ProgressTracker)) {
        change(&mut self.tracker.borrow_mut());
        self.report(false);
    }

    /// Point d'annulation et battement de progression.
    pub fn tick(&self) -> ArchiveResult<()> {
        self.check()?;
        self.report(false);
        Ok(())
    }

    fn report(&self, force: bool) {
        let mut tracker = self.tracker.borrow_mut();
        if force || tracker.due() {
            let progress = tracker.snapshot();
            drop(tracker);
            self.emit(JobEvent::Progress(progress));
        }
    }

    pub fn elapsed_ms(&self) -> u64 {
        self.tracker.borrow().elapsed().as_millis() as u64
    }

    pub fn processed_bytes(&self) -> u64 {
        self.tracker.borrow().processed_bytes
    }
}
