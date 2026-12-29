//! Progress tracking for archive operations.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// Progress information for an archive operation.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Progress {
    pub phase: ProgressPhase,
    pub percent: f32,           // 0.0 to 100.0
    pub processed_bytes: u64,
    pub total_bytes: u64,
    pub processed_entries: usize,
    pub total_entries: usize,
    pub current_item: String,
    pub speed_bytes_per_sec: u64,
    pub elapsed_ms: u64,
    pub eta_ms: Option<u64>,
}

impl Progress {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn completed() -> Self {
        Self {
            phase: ProgressPhase::Completed,
            percent: 100.0,
            processed_bytes: 0,
            total_bytes: 0,
            processed_entries: 0,
            total_entries: 0,
            current_item: String::new(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }
    }

    pub fn update_bytes(&mut self, processed: u64, total: u64) {
        self.processed_bytes = processed;
        self.total_bytes = total;
        if total > 0 {
            self.percent = (processed as f32 / total as f32) * 100.0;
        }
    }

    pub fn update_entries(&mut self, processed: usize, total: usize) {
        self.processed_entries = processed;
        self.total_entries = total;
    }

    pub fn set_speed(&mut self, bytes_per_sec: u64) {
        self.speed_bytes_per_sec = bytes_per_sec;
        if bytes_per_sec > 0 && self.total_bytes > self.processed_bytes {
            let remaining = self.total_bytes - self.processed_bytes;
            self.eta_ms = Some((remaining / bytes_per_sec) * 1000);
        } else {
            self.eta_ms = None;
        }
    }

    pub fn set_elapsed(&mut self, elapsed: Duration) {
        self.elapsed_ms = elapsed.as_millis() as u64;
    }
}

/// Phase of the archive operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProgressPhase {
    Initializing,
    Analyzing,
    Processing,
    Verifying,
    Publishing,
    Completed,
    Cancelled,
    Error,
}

impl Default for ProgressPhase {
    fn default() -> Self {
        ProgressPhase::Initializing
    }
}

/// Progress update sent from worker to Electron.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressUpdate {
    pub job_id: String,
    pub sequence: u64,
    pub status: crate::job::JobStatus,
    pub phase: ProgressPhase,
    pub progress: Progress,
    pub message: Option<String>,
}