//! Archive operation orchestrator.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;
use archive_domain::{Job, JobId, JobConfig, JobStatus, job::JobResult, Progress, ProgressPhase, ArchiveResult, ArchiveError, ArchiveFormat, CompressionConfig, ExtractionConfig};
use archive_formats::{FormatHandler, ZipHandler, TarZstHandler, TarGzHandler};
use archive_filesystem::{TempDirectory, StagingArea, StagingConfig};

/// Configuration for the archive engine.
#[derive(Debug, Clone)]
pub struct EngineConfig {
    pub max_concurrent_jobs: usize,
    pub temp_base_dir: Option<std::path::PathBuf>,
    pub default_buffer_size: usize,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            max_concurrent_jobs: 1,
            temp_base_dir: None,
            default_buffer_size: 64 * 1024,
        }
    }
}

/// Main archive engine that orchestrates operations.
pub struct ArchiveEngine {
    pub config: EngineConfig,
    pub jobs: Arc<RwLock<HashMap<JobId, Job>>>,
    pub handlers: HashMap<ArchiveFormat, Box<dyn FormatHandler + Send + Sync>>,
    pub job_sender: mpsc::UnboundedSender<JobId>,
    pub job_receiver: Arc<tokio::sync::Mutex<mpsc::UnboundedReceiver<JobId>>>,
}

impl ArchiveEngine {
    /// Create a new archive engine.
    pub fn new(config: EngineConfig) -> Self {
        let (job_sender, job_receiver) = mpsc::unbounded_channel();
        
        let mut handlers: HashMap<ArchiveFormat, Box<dyn FormatHandler + Send + Sync>> = HashMap::new();
        handlers.insert(ArchiveFormat::Zip, Box::new(ZipHandler::new()));
        handlers.insert(ArchiveFormat::TarZst, Box::new(TarZstHandler::new()));
        handlers.insert(ArchiveFormat::TarGz, Box::new(TarGzHandler::new()));

        Self {
            config,
            jobs: Arc::new(RwLock::new(HashMap::new())),
            handlers,
            job_sender,
            job_receiver: Arc::new(tokio::sync::Mutex::new(job_receiver)),
        }
    }

    /// Submit a new job for processing.
    pub async fn submit_job(&self, config: JobConfig) -> ArchiveResult<JobId> {
        let job = Job::new(config);
        let job_id = job.id;
        
        self.jobs.write().await.insert(job_id, job);
        self.job_sender.send(job_id).map_err(|_| ArchiveError::WorkerCommunication("Job queue full".to_string()))?;
        
        Ok(job_id)
    }

    /// Get a job by ID.
    pub async fn get_job(&self, job_id: JobId) -> Option<Job> {
        self.jobs.read().await.get(&job_id).cloned()
    }

    /// Cancel a job.
    pub async fn cancel_job(&self, job_id: JobId) -> ArchiveResult<()> {
        let mut jobs = self.jobs.write().await;
        if let Some(job) = jobs.get_mut(&job_id) {
            if job.status.can_cancel() {
                job.request_cancel();
                Ok(())
            } else {
                Err(ArchiveError::InvalidJobState(format!("Cannot cancel job in state: {}", job.status)))
            }
        } else {
            Err(ArchiveError::JobNotFound(job_id.to_string()))
        }
    }

    /// Process jobs from the queue (run in background).
    pub async fn process_queue(&mut self) {
        loop {
            let job_id = {
                let mut receiver = self.job_receiver.lock().await;
                match receiver.recv().await {
                    Some(id) => id,
                    None => break,
                }
            };
            
            if let Err(e) = self.process_job(job_id).await {
                tracing::error!("Job {} failed: {}", job_id, e);
            }
        }
    }

    /// Process a single job.
    async fn process_job(&mut self, job_id: JobId) -> ArchiveResult<()> {
        // Get job config
        let config = {
            let jobs = self.jobs.read().await;
            jobs.get(&job_id).map(|j| j.config.clone())
        };
        
        let config = match config {
            Some(c) => c,
            None => return Err(ArchiveError::JobNotFound(job_id.to_string())),
        };

        // Update job status to analyzing
        {
            let mut jobs = self.jobs.write().await;
            if let Some(job) = jobs.get_mut(&job_id) {
                job.mark_started();
            }
        }

        // Create temp directory
        let temp_dir = TempDirectory::new(&job_id.to_string())?;
        let staging = StagingArea::new(&job_id.to_string(), StagingConfig::default())?;

        // Process based on job type
        let result = match config {
            JobConfig::Compress(compress_config) => {
                self.process_compression(job_id, compress_config, staging).await
            }
            JobConfig::Extract(extract_config) => {
                self.process_extraction(job_id, extract_config, staging).await
            }
        };

        // Update job with result
        let mut jobs = self.jobs.write().await;
        if let Some(job) = jobs.get_mut(&job_id) {
            match result {
                Ok(job_result) => {
                    job.mark_completed(job_result);
                }
                Err(e) => {
                    if job.status == JobStatus::CancelRequested {
                        job.mark_cancelled();
                    } else {
                        job.mark_error(e.to_string());
                    }
                }
            }
        }

        Ok(())
    }

    /// Process a compression job.
    async fn process_compression(
        &mut self,
        job_id: JobId,
        config: CompressionConfig,
        mut staging: StagingArea,
    ) -> ArchiveResult<JobResult> {
        let mut handler = self.handlers.get_mut(&config.format)
            .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", config.format)))?;

        // Create archive in staging area
        let archive_name = &config.archive_name;
        let staged_path = staging.create_staged(archive_name)?;
        
        // Update progress - analyzing
        self.update_progress(job_id, Progress {
            phase: ProgressPhase::Analyzing,
            percent: 5.0,
            processed_bytes: 0,
            total_bytes: 0,
            processed_entries: 0,
            total_entries: 0,
            current_item: "Analyzing sources...".to_string(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }).await;

        // Collect source entries
        let traversal_config = archive_filesystem::traversal::TraversalConfig {
            follow_symlinks: false,
            include_hidden: config.include_hidden_files,
            max_depth: None,
            max_entries: None,
            max_total_size: None,
        };

        let entries = archive_filesystem::traversal::collect_entries(&config.source_paths, &traversal_config)?;
        let total_entries = entries.len();
        let total_bytes: u64 = entries.iter().map(|e| e.size).sum();

        // Update progress - processing
        self.update_progress(job_id, Progress {
            phase: ProgressPhase::Processing,
            percent: 10.0,
            processed_bytes: 0,
            total_bytes,
            processed_entries: 0,
            total_entries,
            current_item: "Starting compression...".to_string(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }).await;

        // Create archive
        {
            let mut handler = self.handlers.get_mut(&config.format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", config.format)))?;
            handler.create(&staged_path, &config)?;
        }

        // Add entries
        for (i, entry) in entries.iter().enumerate() {
            // Check for cancellation
            if self.is_cancelled(job_id).await {
                return Err(ArchiveError::Cancelled);
            }

            let archive_path = if config.preserve_structure {
                entry.relative_path.clone()
            } else {
                entry.path.file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string()
            };

            {
                let mut handler = self.handlers.get_mut(&config.format)
                    .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", config.format)))?;
                
                if entry.is_directory {
                    handler.add_directory(&archive_path)?;
                } else {
                    handler.add_file(&entry.path, &archive_path)?;
                }
            }

            // Update progress
            let percent = 10.0 + (i as f32 / total_entries as f32) * 80.0;
            self.update_progress(job_id, Progress {
                phase: ProgressPhase::Processing,
                percent,
                processed_bytes: entries[..=i].iter().map(|e| e.size).sum(),
                total_bytes,
                processed_entries: i + 1,
                total_entries,
                current_item: entry.relative_path.clone(),
                speed_bytes_per_sec: 0,
                elapsed_ms: 0,
                eta_ms: None,
            }).await;
        }

        // Finalize archive
        self.update_progress(job_id, Progress {
            phase: ProgressPhase::Verifying,
            percent: 95.0,
            processed_bytes: total_bytes,
            total_bytes,
            processed_entries: total_entries,
            total_entries,
            current_item: "Finalizing archive...".to_string(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }).await;

        {
            let mut handler = self.handlers.get_mut(&config.format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", config.format)))?;
            handler.finish()?;
        }

        // Verify
        let verification = {
            let mut handler = self.handlers.get_mut(&config.format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", config.format)))?;
            handler.verify()?
        };

        // Publish
        self.update_progress(job_id, Progress {
            phase: ProgressPhase::Publishing,
            percent: 98.0,
            processed_bytes: total_bytes,
            total_bytes,
            processed_entries: total_entries,
            total_entries,
            current_item: "Publishing archive...".to_string(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }).await;

        let destination = Path::new(&config.destination_path);
        let published = staging.publish(destination)?;
        let output_path = published.first()
            .ok_or_else(|| ArchiveError::Other(anyhow::anyhow!("No output file published")))?
            .to_string_lossy()
            .to_string();

        let compressed_bytes = std::fs::metadata(&output_path).map(|m| m.len()).unwrap_or(0);

        Ok(JobResult {
            output_path: output_path.clone(),
            original_bytes: total_bytes,
            compressed_bytes,
            elapsed_ms: 0, // TODO: track actual time
            verification,
            entries_processed: total_entries,
        })
    }

    /// Process an extraction job.
    async fn process_extraction(
        &mut self,
        job_id: JobId,
        config: ExtractionConfig,
        _staging: StagingArea,
    ) -> ArchiveResult<JobResult> {
        let archive_path = Path::new(&config.archive_path);
        
        // Detect format from extension
        let format = ArchiveFormat::from_extension(
            archive_path.extension().and_then(|s| s.to_str()).unwrap_or("")
        ).ok_or_else(|| ArchiveError::UnsupportedFormat("Unknown archive format".to_string()))?;

        // Open archive and get info
        let (info, total_entries, total_bytes) = {
            let mut handler = self.handlers.get_mut(&format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", format)))?;
            
            handler.open(archive_path)?;
            let info = handler.inspect()?;
            let total_entries = info.file_count + info.folder_count;
            let total_bytes = info.uncompressed_bytes;
            (info, total_entries, total_bytes)
        };

        // Update progress - analyzing
        self.update_progress(job_id, Progress {
            phase: ProgressPhase::Analyzing,
            percent: 5.0,
            processed_bytes: 0,
            total_bytes,
            processed_entries: 0,
            total_entries,
            current_item: "Reading archive...".to_string(),
            speed_bytes_per_sec: 0,
            elapsed_ms: 0,
            eta_ms: None,
        }).await;

        // Extract
        let destination = Path::new(&config.destination_path);
        
        {
            let mut handler = self.handlers.get_mut(&format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", format)))?;
            
            if config.extract_all {
                handler.extract_all(destination, &mut |progress| {
                    let _ = progress;
                })?;
            } else {
                handler.extract_selected(&config.selected_entries, destination, &mut |progress| {
                    let _ = progress;
                })?;
            }
        }

        // Verify
        let verification = {
            let mut handler = self.handlers.get_mut(&format)
                .ok_or_else(|| ArchiveError::UnsupportedFormat(format!("{:?}", format)))?;
            handler.verify()?
        };

        Ok(JobResult {
            output_path: config.destination_path,
            original_bytes: info.size_bytes,
            compressed_bytes: total_bytes,
            elapsed_ms: 0,
            verification,
            entries_processed: total_entries,
        })
    }

    /// Update job progress.
    async fn update_progress(&self, job_id: JobId, progress: Progress) {
        let mut jobs = self.jobs.write().await;
        if let Some(job) = jobs.get_mut(&job_id) {
            job.progress = progress;
        }
    }

    /// Check if job is cancelled.
    async fn is_cancelled(&self, job_id: JobId) -> bool {
        let jobs = self.jobs.read().await;
        jobs.get(&job_id).map(|j| j.status == JobStatus::CancelRequested).unwrap_or(false)
    }
}