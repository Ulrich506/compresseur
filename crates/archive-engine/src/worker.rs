//! Worker process communication for the archive engine.

use serde::{Deserialize, Serialize};
use archive_domain::{JobId, JobConfig, JobStatus, Progress, job::JobResult, ArchiveFormat, ArchiveError, ArchiveResult};
use tokio::io::AsyncBufReadExt;

/// Messages sent from Electron to the worker.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum WorkerMessage {
    /// Start a new job.
    StartJob {
        job_id: JobId,
        config: JobConfig,
    },
    /// Cancel a running job.
    CancelJob {
        job_id: JobId,
    },
    /// Get job status.
    GetStatus {
        job_id: JobId,
    },
    /// Structured storage / cache command (settings, history, temp cleanup).
    StorageRequest {
        request_id: String,
        action: String,
        payload: serde_json::Value,
    },
    /// Shutdown the worker.
    Shutdown,
}

/// Responses sent from the worker to Electron.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum WorkerResponse {
    /// Job started successfully.
    JobStarted {
        job_id: JobId,
    },
    /// Progress update.
    Progress {
        job_id: JobId,
        progress: Progress,
    },
    /// Job completed successfully.
    JobCompleted {
        job_id: JobId,
        result: JobResult,
    },
    /// Job failed with error.
    JobFailed {
        job_id: JobId,
        error: String,
        error_code: String,
    },
    /// Job cancelled.
    JobCancelled {
        job_id: JobId,
    },
    /// Current job status.
    Status {
        job_id: JobId,
        status: JobStatus,
    },
    /// Error response.
    Error {
        message: String,
        code: String,
    },
    /// Response to a storage / cache command.
    StorageResponse {
        request_id: String,
        ok: bool,
        data: serde_json::Value,
        error: Option<String>,
    },
    /// Worker ready.
    Ready,
    /// Worker shutting down.
    ShuttingDown,
}

/// Handle for communicating with a worker process.
pub struct WorkerHandle {
    stdin: tokio::process::ChildStdin,
    stdout: tokio::io::Lines<tokio::io::BufReader<tokio::process::ChildStdout>>,
    _process: tokio::process::Child,
}

impl WorkerHandle {
    /// Spawn a new worker process.
    pub async fn spawn(worker_path: &std::path::Path) -> ArchiveResult<Self> {
        let mut child = tokio::process::Command::new(worker_path)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| ArchiveError::WorkerCommunication(e.to_string()))?;

        let stdin = child.stdin.take()
            .ok_or_else(|| ArchiveError::WorkerCommunication("Failed to get stdin".to_string()))?;
        let stdout = child.stdout.take()
            .ok_or_else(|| ArchiveError::WorkerCommunication("Failed to get stdout".to_string()))?;
        
        let stdout_reader = tokio::io::BufReader::new(stdout).lines();

        Ok(Self {
            stdin,
            stdout: stdout_reader,
            _process: child,
        })
    }

    /// Send a message to the worker.
    pub async fn send(&mut self, message: WorkerMessage) -> ArchiveResult<()> {
        let json = serde_json::to_string(&message)
            .map_err(|e| ArchiveError::Serialization(e))?;
        
        use tokio::io::AsyncWriteExt;
        self.stdin.write_all(json.as_bytes()).await
            .map_err(|e| ArchiveError::WorkerCommunication(e.to_string()))?;
        self.stdin.write_all(b"\n").await
            .map_err(|e| ArchiveError::WorkerCommunication(e.to_string()))?;
        self.stdin.flush().await
            .map_err(|e| ArchiveError::WorkerCommunication(e.to_string()))?;
        
        Ok(())
    }

    /// Receive a response from the worker.
    pub async fn receive(&mut self) -> ArchiveResult<Option<WorkerResponse>> {
        use tokio::io::AsyncBufReadExt;
        
        if let Some(line) = self.stdout.next_line().await
            .map_err(|e| ArchiveError::WorkerCommunication(e.to_string()))? {
            
            if line.trim().is_empty() {
                return Ok(None);
            }
            
            let response: WorkerResponse = serde_json::from_str(&line)
                .map_err(|e: serde_json::Error| ArchiveError::Serialization(e))?;
            
            Ok(Some(response))
        } else {
            Ok(None)
        }
    }

    /// Start a job and wait for completion.
    pub async fn start_job_and_wait(&mut self, job_id: JobId, config: JobConfig) -> ArchiveResult<JobResult> {
        self.send(WorkerMessage::StartJob { job_id, config }).await?;
        
        loop {
            if let Some(response) = self.receive().await? {
                match response {
                    WorkerResponse::JobCompleted { result, .. } => return Ok(result),
                    WorkerResponse::JobFailed { error, .. } => {
                        return Err(ArchiveError::Other(anyhow::anyhow!(error)));
                    }
                    WorkerResponse::JobCancelled { .. } => {
                        return Err(ArchiveError::Cancelled);
                    }
                    WorkerResponse::Progress { .. } => {
                        // Progress updates handled separately
                        continue;
                    }
                    _ => continue,
                }
            } else {
                return Err(ArchiveError::WorkerCommunication("Worker closed connection".to_string()));
            }
        }
    }

    /// Shutdown the worker.
    pub async fn shutdown(&mut self) -> ArchiveResult<()> {
        self.send(WorkerMessage::Shutdown).await?;
        Ok(())
    }
}