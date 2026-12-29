//! Calcul de progression (12.2) : pourcentage < 100 jusqu'à la publication,
//! vitesse lissée et ETA inconnue tant que la base de calcul est insuffisante.

use std::time::{Duration, Instant};

use serde::Serialize;

use crate::{JobPhase, JobStatus};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub status: JobStatus,
    pub phase: JobPhase,
    pub progress: u8,
    pub processed_bytes: u64,
    /// `None` lorsque le format ne permet pas de connaître le total.
    pub total_bytes: Option<u64>,
    pub processed_entries: u64,
    pub total_entries: Option<u64>,
    pub speed_bytes_per_second: u64,
    pub elapsed_ms: u64,
    pub eta_ms: Option<u64>,
    pub current_item: String,
}

/// Plafonds par phase : le traitement s'arrête à 97, la vérification à 98 et
/// la publication à 99. Seul l'état `completed` vaut 100.
const PROCESSING_CAP: f64 = 97.0;
const MIN_INTERVAL: Duration = Duration::from_millis(120);

pub struct ProgressTracker {
    started: Instant,
    phase: JobPhase,
    phase_started: Instant,
    last_emit: Option<Instant>,
    sample: (Instant, u64),
    speed: f64,
    pub processed_bytes: u64,
    pub total_bytes: Option<u64>,
    pub processed_entries: u64,
    pub total_entries: Option<u64>,
    /// Avancement mesuré autrement (octets compressés lus), entre 0 et 1.
    pub ratio_hint: Option<f64>,
    pub current_item: String,
}

impl Default for ProgressTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl ProgressTracker {
    pub fn new() -> Self {
        let now = Instant::now();
        Self {
            started: now,
            phase: JobPhase::Analyzing,
            phase_started: now,
            last_emit: None,
            sample: (now, 0),
            speed: 0.0,
            processed_bytes: 0,
            total_bytes: None,
            processed_entries: 0,
            total_entries: None,
            ratio_hint: None,
            current_item: String::new(),
        }
    }

    pub fn elapsed(&self) -> Duration {
        self.started.elapsed()
    }

    pub fn phase(&self) -> JobPhase {
        self.phase
    }

    pub fn enter(&mut self, phase: JobPhase) {
        let now = Instant::now();
        self.phase = phase;
        self.phase_started = now;
        self.sample = (now, self.processed_bytes);
        self.speed = 0.0;
        self.last_emit = None;
    }

    /// Vrai si un événement peut être émis sans saturer l'IPC.
    pub fn due(&self) -> bool {
        self.last_emit.is_none_or(|t| t.elapsed() >= MIN_INTERVAL)
    }

    fn ratio(&self) -> f64 {
        let ratio = match (self.ratio_hint, self.total_bytes, self.total_entries) {
            (Some(hint), _, _) => hint,
            (_, Some(total), _) if total > 0 => self.processed_bytes as f64 / total as f64,
            (_, _, Some(total)) if total > 0 => self.processed_entries as f64 / total as f64,
            _ => 0.0,
        };
        ratio.clamp(0.0, 1.0)
    }

    pub fn snapshot(&mut self) -> Progress {
        let now = Instant::now();
        self.last_emit = Some(now);
        let window = now.duration_since(self.sample.0);
        if window >= Duration::from_millis(400) {
            let delta = self.processed_bytes.saturating_sub(self.sample.1);
            let instant = delta as f64 / window.as_secs_f64();
            self.speed = if self.speed == 0.0 {
                instant
            } else {
                self.speed * 0.7 + instant * 0.3
            };
            self.sample = (now, self.processed_bytes);
        }
        let ratio = self.ratio();
        let progress = match self.phase {
            JobPhase::Analyzing => 0,
            JobPhase::Compressing | JobPhase::Extracting => (ratio * PROCESSING_CAP) as u8,
            JobPhase::Verifying => 98,
            JobPhase::Publishing => 99,
        };
        let working = self.phase.status() == JobStatus::Processing;
        let spent = now.duration_since(self.phase_started);
        let eta_ms = (working && spent >= Duration::from_secs(1) && (0.01..1.0).contains(&ratio))
            .then(|| (spent.as_millis() as f64 * (1.0 - ratio) / ratio) as u64);
        Progress {
            status: self.phase.status(),
            phase: self.phase,
            progress,
            processed_bytes: self.processed_bytes,
            total_bytes: self.total_bytes,
            processed_entries: self.processed_entries,
            total_entries: self.total_entries,
            speed_bytes_per_second: self.speed as u64,
            elapsed_ms: self.started.elapsed().as_millis() as u64,
            eta_ms,
            current_item: self.current_item.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_reaches_100_before_completion() {
        let mut t = ProgressTracker::new();
        t.total_bytes = Some(100);
        t.enter(JobPhase::Compressing);
        t.processed_bytes = 100;
        assert_eq!(t.snapshot().progress, 97);
        // Un total dépassé ne fait pas déborder le pourcentage.
        t.processed_bytes = 500;
        assert_eq!(t.snapshot().progress, 97);
        t.enter(JobPhase::Verifying);
        assert_eq!(t.snapshot().progress, 98);
        t.enter(JobPhase::Publishing);
        assert_eq!(t.snapshot().progress, 99);
    }

    #[test]
    fn eta_is_unknown_without_enough_data() {
        let mut t = ProgressTracker::new();
        t.enter(JobPhase::Extracting);
        t.processed_bytes = 10;
        assert!(t.snapshot().eta_ms.is_none());
    }

    #[test]
    fn events_are_throttled() {
        let mut t = ProgressTracker::new();
        assert!(t.due());
        t.snapshot();
        assert!(!t.due());
        // Un changement d'état n'est jamais retenu.
        t.enter(JobPhase::Verifying);
        assert!(t.due());
    }
}
