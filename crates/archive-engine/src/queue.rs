//! Job queue management for the archive engine.

use std::collections::VecDeque;
use std::sync::Arc;
use tokio::sync::{Mutex, mpsc};
use archive_domain::{JobId, JobStatus, ArchiveResult, ArchiveError};

/// Configuration for the job queue.
#[derive(Debug, Clone)]
pub struct QueueConfig {
    pub max_concurrent: usize,
    pub max_queued: usize,
}

impl Default for QueueConfig {
    fn default() -> Self {
        Self {
            max_concurrent: 1,
            max_queued: 100,
        }
    }
}

/// Job queue for managing concurrent operations.
pub struct JobQueue {
    config: QueueConfig,
    pending: Arc<Mutex<VecDeque<JobId>>>,
    running: Arc<Mutex<Vec<JobId>>>,
    completed: Arc<Mutex<Vec<JobId>>>,
    sender: mpsc::UnboundedSender<JobId>,
    receiver: Arc<Mutex<mpsc::UnboundedReceiver<JobId>>>,
}

impl JobQueue {
    /// Create a new job queue.
    pub fn new(config: QueueConfig) -> Self {
        let (sender, receiver) = mpsc::unbounded_channel();
        
        Self {
            config,
            pending: Arc::new(Mutex::new(VecDeque::new())),
            running: Arc::new(Mutex::new(Vec::new())),
            completed: Arc::new(Mutex::new(Vec::new())),
            sender,
            receiver: Arc::new(Mutex::new(receiver)),
        }
    }

    /// Enqueue a job for processing.
    pub async fn enqueue(&self, job_id: JobId) -> ArchiveResult<()> {
        let mut pending = self.pending.lock().await;
        
        if pending.len() >= self.config.max_queued {
            return Err(ArchiveError::WorkerCommunication("Queue full".to_string()));
        }
        
        pending.push_back(job_id);
        drop(pending);
        
        self.sender.send(job_id).map_err(|_| ArchiveError::WorkerCommunication("Sender closed".to_string()))?;
        Ok(())
    }

    /// Get the next job to process.
    pub async fn dequeue(&self) -> Option<JobId> {
        let mut pending = self.pending.lock().await;
        let mut running = self.running.lock().await;
        
        if running.len() >= self.config.max_concurrent {
            return None;
        }
        
        pending.pop_front().map(|job_id| {
            running.push(job_id);
            job_id
        })
    }

    /// Mark a job as completed.
    pub async fn complete(&self, job_id: JobId) {
        let mut running = self.running.lock().await;
        let mut completed = self.completed.lock().await;
        
        running.retain(|id| *id != job_id);
        completed.push(job_id);
    }

    /// Get the number of pending jobs.
    pub async fn pending_count(&self) -> usize {
        self.pending.lock().await.len()
    }

    /// Get the number of running jobs.
    pub async fn running_count(&self) -> usize {
        self.running.lock().await.len()
    }

    /// Get the number of completed jobs.
    pub async fn completed_count(&self) -> usize {
        self.completed.lock().await.len()
    }

    /// Check if a job is currently running.
    pub async fn is_running(&self, job_id: JobId) -> bool {
        self.running.lock().await.contains(&job_id)
    }

    /// Check if a job is pending.
    pub async fn is_pending(&self, job_id: JobId) -> bool {
        self.pending.lock().await.contains(&job_id)
    }

    /// Get the receiver for processing jobs.
    pub fn receiver(&self) -> Arc<Mutex<mpsc::UnboundedReceiver<JobId>>> {
        self.receiver.clone()
    }
}