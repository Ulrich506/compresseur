//! Job models and configuration for archive operations.

use serde::{Deserialize, Serialize};
use std::fmt;
use uuid::Uuid;
use chrono::{DateTime, Utc};

use crate::archive::ArchiveFormat;
use crate::format::{CompressionLevel, ConflictPolicy};
use crate::progress::Progress;
use crate::error::ArchiveResult;

/// Unique identifier for a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct JobId(pub Uuid);

impl JobId {
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }
}

impl Default for JobId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for JobId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl From<Uuid> for JobId {
    fn from(uuid: Uuid) -> Self {
        Self(uuid)
    }
}

/// Type of archive operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JobType {
    Compress,
    Extract,
}

/// Current status of a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Pending,
    Analyzing,
    Processing,
    Verifying,
    Publishing,
    Completed,
    CancelRequested,
    Cancelled,
    Error,
}

impl JobStatus {
    /// Returns true if the job is in a terminal state.
    pub fn is_terminal(&self) -> bool {
        matches!(self, JobStatus::Completed | JobStatus::Cancelled | JobStatus::Error)
    }

    /// Returns true if the job is actively running.
    pub fn is_active(&self) -> bool {
        matches!(
            self,
            JobStatus::Analyzing | JobStatus::Processing | JobStatus::Verifying | JobStatus::Publishing
        )
    }

    /// Returns true if the job can be cancelled.
    pub fn can_cancel(&self) -> bool {
        matches!(
            self,
            JobStatus::Pending | JobStatus::Analyzing | JobStatus::Processing | JobStatus::Verifying
        )
    }
}

impl fmt::Display for JobStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            JobStatus::Pending => write!(f, "pending"),
            JobStatus::Analyzing => write!(f, "analyzing"),
            JobStatus::Processing => write!(f, "processing"),
            JobStatus::Verifying => write!(f, "verifying"),
            JobStatus::Publishing => write!(f, "publishing"),
            JobStatus::Completed => write!(f, "completed"),
            JobStatus::CancelRequested => write!(f, "cancel_requested"),
            JobStatus::Cancelled => write!(f, "cancelled"),
            JobStatus::Error => write!(f, "error"),
        }
    }
}

/// Configuration for a compression job.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompressionConfig {
    pub format: ArchiveFormat,
    pub level: CompressionLevel,
    pub source_paths: Vec<String>,
    pub destination_path: String,
    pub archive_name: String,
    pub preserve_structure: bool,
    pub include_hidden_files: bool,
}

/// Configuration for an extraction job.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractionConfig {
    pub archive_path: String,
    pub selected_entries: Vec<String>, // Paths within archive to extract
    pub destination_path: String,
    pub conflict_policy: ConflictPolicy,
    pub extract_all: bool,
}

/// Unified job configuration.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum JobConfig {
    Compress(CompressionConfig),
    Extract(ExtractionConfig),
}

impl JobConfig {
    pub fn job_type(&self) -> JobType {
        match self {
            JobConfig::Compress(_) => JobType::Compress,
            JobConfig::Extract(_) => JobType::Extract,
        }
    }
}

/// A job representing an archive operation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Job {
    pub id: JobId,
    pub config: JobConfig,
    pub status: JobStatus,
    pub created_at: DateTime<Utc>,
    pub started_at: Option<DateTime<Utc>>,
    pub completed_at: Option<DateTime<Utc>>,
    pub progress: Progress,
    pub result: Option<JobResult>,
    pub error: Option<String>,
    pub temp_directory: Option<String>,
    pub stages: Vec<JobStage>,
}

impl Job {
    pub fn new(config: JobConfig) -> Self {
        Self {
            id: JobId::new(),
            config,
            status: JobStatus::Pending,
            created_at: Utc::now(),
            started_at: None,
            completed_at: None,
            progress: Progress::default(),
            result: None,
            error: None,
            temp_directory: None,
            stages: vec![JobStage {
                status: JobStatus::Pending,
                timestamp: Utc::now(),
                label: "En attente".to_string(),
            }],
        }
    }

    pub fn add_stage(&mut self, status: JobStatus, label: String) {
        self.stages.push(JobStage {
            status,
            timestamp: Utc::now(),
            label,
        });
        self.status = status;
    }

    pub fn mark_started(&mut self) {
        self.started_at = Some(Utc::now());
        self.status = JobStatus::Analyzing;
        self.add_stage(JobStatus::Analyzing, "Analyse".to_string());
    }

    pub fn mark_completed(&mut self, result: JobResult) {
        self.completed_at = Some(Utc::now());
        self.status = JobStatus::Completed;
        self.progress = Progress::completed();
        self.result = Some(result);
        self.add_stage(JobStatus::Completed, "Terminé".to_string());
    }

    pub fn mark_cancelled(&mut self) {
        self.completed_at = Some(Utc::now());
        self.status = JobStatus::Cancelled;
        self.add_stage(JobStatus::Cancelled, "Annulé".to_string());
    }

    pub fn mark_error(&mut self, error: String) {
        self.completed_at = Some(Utc::now());
        self.status = JobStatus::Error;
        self.error = Some(error.clone());
        self.add_stage(JobStatus::Error, format!("Erreur: {}", error));
    }

    pub fn request_cancel(&mut self) {
        if self.status.can_cancel() {
            self.status = JobStatus::CancelRequested;
            self.add_stage(JobStatus::CancelRequested, "Annulation demandée".to_string());
        }
    }
}

/// Result of a completed job.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobResult {
    pub output_path: String,
    pub original_bytes: u64,
    pub compressed_bytes: u64,
    pub elapsed_ms: u64,
    pub verification: VerificationResult,
    pub entries_processed: usize,
}

/// Verification result for an archive operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum VerificationResult {
    Passed,
    Failed,
    Skipped,
    NotApplicable,
}

/// Stage in job lifecycle for history tracking.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobStage {
    pub status: JobStatus,
    pub timestamp: DateTime<Utc>,
    pub label: String,
}