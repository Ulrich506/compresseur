//! Job model tests.

use archive_domain::{Job, JobConfig, JobId, CompressionConfig, ExtractionConfig, format::CompressionLevel, ArchiveFormat};
use uuid::Uuid;

#[test]
fn test_job_id_new() {
    let id = JobId::new();
    assert!(!id.to_string().is_empty());
    assert!(id.to_string().len() > 0);
}

#[test]
fn test_job_id_default() {
    let id = JobId::default();
    assert!(!id.to_string().is_empty());
}

#[test]
fn test_job_new_compress() {
    let config = CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec!["/source".to_string()],
        destination_path: "/dest".to_string(),
        archive_name: "test.zip".to_string(),
        preserve_structure: true,
        include_hidden_files: false,
    };
    
    let job = Job::new(JobConfig::Compress(config));
    assert_eq!(job.config.job_type(), archive_domain::JobType::Compress);
    assert_eq!(job.status, archive_domain::JobStatus::Pending);
    assert!(job.id.0 > Uuid::default());
}

#[test]
fn test_job_new_extract() {
    let config = ExtractionConfig {
        archive_path: "/archive.tar.gz".to_string(),
        selected_entries: vec!["file.txt".to_string()],
        destination_path: "/dest".to_string(),
        conflict_policy: archive_domain::ConflictPolicy::Skip,
        extract_all: false,
    };
    
    let job = Job::new(JobConfig::Extract(config));
    assert_eq!(job.config.job_type(), archive_domain::JobType::Extract);
    assert_eq!(job.status, archive_domain::JobStatus::Pending);
}

#[test]
fn test_job_status_is_terminal() {
    assert!(archive_domain::JobStatus::Completed.is_terminal());
    assert!(archive_domain::JobStatus::Cancelled.is_terminal());
    assert!(archive_domain::JobStatus::Error.is_terminal());
    assert!(!archive_domain::JobStatus::Pending.is_terminal());
    assert!(!archive_domain::JobStatus::Analyzing.is_terminal());
}

#[test]
fn test_job_status_is_active() {
    assert!(!archive_domain::JobStatus::Pending.is_active());
    assert!(archive_domain::JobStatus::Analyzing.is_active());
    assert!(archive_domain::JobStatus::Processing.is_active());
    assert!(archive_domain::JobStatus::Verifying.is_active());
    assert!(archive_domain::JobStatus::Publishing.is_active());
    assert!(!archive_domain::JobStatus::Completed.is_active());
}

#[test]
fn test_job_status_can_cancel() {
    assert!(archive_domain::JobStatus::Pending.can_cancel());
    assert!(archive_domain::JobStatus::Analyzing.can_cancel());
    assert!(archive_domain::JobStatus::Processing.can_cancel());
    assert!(archive_domain::JobStatus::Verifying.can_cancel());
    assert!(!archive_domain::JobStatus::Completed.can_cancel());
    assert!(!archive_domain::JobStatus::Cancelled.can_cancel());
    assert!(!archive_domain::JobStatus::Error.can_cancel());
}

#[test]
fn test_job_mark_started() {
    let mut job = Job::new(JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    }));
    
    job.mark_started();
    assert_eq!(job.status, archive_domain::JobStatus::Analyzing);
    assert!(!job.stages.is_empty());
}

#[test]
fn test_job_mark_completed() {
    let mut job = Job::new(JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    }));
    
    let result = archive_domain::job::JobResult {
        output_path: "/output.zip".to_string(),
        original_bytes: 1000,
        compressed_bytes: 200,
        elapsed_ms: 5000,
        verification: archive_domain::job::VerificationResult::Passed,
        entries_processed: 5,
    };
    
    job.mark_completed(result);
    assert_eq!(job.status, archive_domain::JobStatus::Completed);
    assert!(job.completed_at.is_some());
}

#[test]
fn test_job_mark_cancelled() {
    let mut job = Job::new(JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    }));
    
    job.request_cancel();
    assert_eq!(job.status, archive_domain::JobStatus::CancelRequested);
    
    job.mark_cancelled();
    assert_eq!(job.status, archive_domain::JobStatus::Cancelled);
}

#[test]
fn test_job_mark_error() {
    let mut job = Job::new(JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    }));
    
    job.mark_error("Test error".to_string());
    assert_eq!(job.status, archive_domain::JobStatus::Error);
    assert_eq!(job.error, Some("Test error".to_string()));
}

#[test]
fn test_job_config_job_type() {
    let compress = archive_domain::JobConfig::Compress(CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: String::new(),
        archive_name: String::new(),
        preserve_structure: false,
        include_hidden_files: false,
    });
    
    let extract = archive_domain::JobConfig::Extract(ExtractionConfig {
        archive_path: String::new(),
        selected_entries: vec![],
        destination_path: String::new(),
        conflict_policy: archive_domain::ConflictPolicy::Skip,
        extract_all: false,
    });
    
    assert_eq!(compress.job_type(), archive_domain::JobType::Compress);
    assert_eq!(extract.job_type(), archive_domain::JobType::Extract);
}

#[test]
fn test_archive_format_from_extension() {
    assert_eq!(ArchiveFormat::from_extension("zip"), Some(ArchiveFormat::Zip));
    assert_eq!(ArchiveFormat::from_extension("tar.gz"), Some(ArchiveFormat::TarGz));
    assert_eq!(ArchiveFormat::from_extension("tgz"), Some(ArchiveFormat::TarGz));
    assert_eq!(ArchiveFormat::from_extension("tar.zst"), Some(ArchiveFormat::TarZst));
    assert_eq!(ArchiveFormat::from_extension("tzst"), Some(ArchiveFormat::TarZst));
    assert_eq!(ArchiveFormat::from_extension("7z"), Some(ArchiveFormat::SevenZ));
    assert_eq!(ArchiveFormat::from_extension("rar"), Some(ArchiveFormat::Rar));
    assert_eq!(ArchiveFormat::from_extension("unknown"), None);
}

#[test]
fn test_archive_format_extension() {
    assert_eq!(ArchiveFormat::Zip.extension(), "zip");
    assert_eq!(ArchiveFormat::TarGz.extension(), "tar.gz");
    assert_eq!(ArchiveFormat::TarZst.extension(), "tar.zst");
    assert_eq!(ArchiveFormat::SevenZ.extension(), "7z");
    assert_eq!(ArchiveFormat::Rar.extension(), "rar");
}

#[test]
fn test_archive_format_mime_type() {
    assert_eq!(ArchiveFormat::Zip.mime_type(), "application/zip");
    assert_eq!(ArchiveFormat::TarZst.mime_type(), "application/x-tar+zstd");
    assert_eq!(ArchiveFormat::TarGz.mime_type(), "application/gzip");
    assert_eq!(ArchiveFormat::SevenZ.mime_type(), "application/x-7z-compressed");
    assert_eq!(ArchiveFormat::Rar.mime_type(), "application/vnd.rar");
}

#[test]
fn test_archive_format_supports_random_access() {
    assert!(ArchiveFormat::Zip.supports_random_access());
    assert!(!ArchiveFormat::TarGz.supports_random_access());
    assert!(!ArchiveFormat::TarZst.supports_random_access());
}

#[test]
fn test_archive_format_supports_streaming() {
    assert!(!ArchiveFormat::Zip.supports_streaming());
    assert!(ArchiveFormat::TarGz.supports_streaming());
    assert!(ArchiveFormat::TarZst.supports_streaming());
}
