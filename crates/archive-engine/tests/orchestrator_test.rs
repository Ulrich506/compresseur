//! Archive engine orchestrator tests.

use std::time::Duration;
use archive_domain::{JobConfig, CompressionConfig, ExtractionConfig, format::CompressionLevel, ArchiveFormat};
use archive_engine::ArchiveEngine;
use archive_engine::EngineConfig;

#[tokio::test]
async fn test_engine_new_default() {
    let engine = ArchiveEngine::new(EngineConfig::default());
    assert_eq!(engine.config.max_concurrent_jobs, 1);
    assert!(engine.config.temp_base_dir.is_none());
    assert_eq!(engine.config.default_buffer_size, 64 * 1024);
}

#[tokio::test]
async fn test_engine_new_custom() {
    let config = EngineConfig {
        max_concurrent_jobs: 4,
        temp_base_dir: Some(std::path::PathBuf::from("/tmp")),
        default_buffer_size: 128 * 1024,
    };
    let engine = ArchiveEngine::new(config);
    assert_eq!(engine.config.max_concurrent_jobs, 4);
    assert!(engine.config.temp_base_dir.is_some());
    assert_eq!(engine.config.default_buffer_size, 128 * 1024);
}

#[tokio::test]
async fn test_engine_submit_job() {
    let mut engine = ArchiveEngine::new(EngineConfig::default());
    let config = JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: "/dest".to_string(),
        archive_name: "test.zip".to_string(),
        preserve_structure: false,
        include_hidden_files: false,
    });
    
    let job_id = engine.submit_job(config).await.unwrap();
    let job = engine.get_job(job_id).await.unwrap();
    assert_eq!(job.config.job_type(), archive_domain::JobType::Compress);
    assert_eq!(job.status, archive_domain::JobStatus::Pending);
}

#[tokio::test]
async fn test_engine_cancel_pending_job() {
    let mut engine = ArchiveEngine::new(EngineConfig::default());
    let config = JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    });
    
    let job_id = engine.submit_job(config).await.unwrap();
    let result = engine.cancel_job(job_id).await;
    // cancel_job returns Ok(()) or Err, so we just check it doesn't panic
    // and the job status changes appropriately
    let job = engine.get_job(job_id).await.unwrap();
    // Job should be in a cancellable state or cancelled
    assert!(job.status == archive_domain::JobStatus::Cancelled || job.status == archive_domain::JobStatus::CancelRequested);
}

#[tokio::test]
async fn test_engine_cancel_not_found_job() {
    let engine = ArchiveEngine::new(EngineConfig::default());
    let result = engine.cancel_job(archive_domain::JobId(uuid::Uuid::new_v4())).await;
    // Job not found should return an error
    assert!(result.is_err());
}

#[tokio::test]
async fn test_engine_process_queue_basic() {
    let mut engine = ArchiveEngine::new(EngineConfig::default());
    let config = JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: "test.zip".to_string(),
        preserve_structure: false,
        include_hidden_files: false,
    });
    
    let job_id = engine.submit_job(config).await.unwrap();
    
    // Process the job (the queue waits for more jobs, so bound the wait)
    let _ = tokio::time::timeout(Duration::from_millis(500), engine.process_queue()).await;

    // The job must have been picked up and reached a terminal state
    let job = engine.get_job(job_id).await.unwrap();
    assert_eq!(job.id, job_id);
    assert!(job.status.is_terminal(), "unexpected status: {:?}", job.status);
}
