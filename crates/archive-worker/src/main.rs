//! Archive Worker - Standalone binary for archive operations.
//! Communicates via JSON Lines protocol on stdin/stdout.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use archive_domain::{
    job::VerificationResult, ArchiveError, ArchiveFormat, ArchiveResult, CompressionConfig,
    ExtractionConfig, JobConfig, JobId, Progress, ProgressPhase,
};
use archive_engine::{cleanup_app_temp, Storage, WorkerMessage, WorkerResponse};
use archive_formats::{
    cancellation, FormatHandler, MonitoredReader,
    TarGzHandler, TarZstHandler, ZipHandler,
};
use clap::Parser;
use tokio::sync::Mutex as AsyncMutex;
use tracing::{error, info};
use tracing_subscriber::{fmt, EnvFilter};

#[derive(Parser, Debug)]
#[command(name = "archive-worker", version, about = "Project Archive Worker")]
struct Args {
    /// Run in test mode (process single job from stdin)
    #[arg(long)]
    test: bool,

    /// Job configuration file (for test mode)
    #[arg(long)]
    job_file: Option<std::path::PathBuf>,

    /// Inspect an archive and print JSON info to stdout
    #[arg(long)]
    inspect: Option<std::path::PathBuf>,

    /// Directory dedicated to the application (SQLite database and isolated temp files)
    #[arg(long)]
    data_dir: Option<std::path::PathBuf>,
}

#[tokio::main]
async fn main() -> ArchiveResult<()> {
    fmt()
        .with_env_filter(EnvFilter::from_default_env())
        .with_writer(std::io::stderr)
        .init();

    let args = Args::parse();

    if let Some(path) = args.inspect {
        return run_inspect(path).await;
    }

    if args.test {
        run_test_mode(args.job_file).await
    } else {
        let data_dir = args.data_dir.unwrap_or_else(|| {
            std::env::var_os("PROJECT_ARCHIVE_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|| std::env::temp_dir().join("project-archive"))
        });
        run_worker_mode(data_dir).await
    }
}

fn detect_format(path: &Path) -> ArchiveResult<ArchiveFormat> {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if name.ends_with(".tar.zst") || name.ends_with(".tzst") {
        return Ok(ArchiveFormat::TarZst);
    }
    if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
        return Ok(ArchiveFormat::TarGz);
    }
    if name.ends_with(".zip") {
        return Ok(ArchiveFormat::Zip);
    }
    Err(ArchiveError::UnsupportedFormat(format!(
        "Format non reconnu pour {}",
        path.display()
    )))
}

fn handler_for(format: ArchiveFormat) -> Box<dyn FormatHandler + Send + Sync> {
    match format {
        ArchiveFormat::Zip => Box::new(ZipHandler::new()),
        ArchiveFormat::TarZst => Box::new(TarZstHandler::new()),
        ArchiveFormat::TarGz => Box::new(TarGzHandler::new()),
        _ => Box::new(ZipHandler::new()),
    }
}

async fn run_inspect(path: PathBuf) -> ArchiveResult<()> {
    let format = detect_format(&path)?;
    let mut handler = handler_for(format);
    let mut info = handler.quick_inspect(&path)?;
    info.id = format!(
        "inspect-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
    );
    let mut v = serde_json::to_value(&info).map_err(ArchiveError::Serialization)?;
    if let Some(obj) = v.as_object_mut() {
        obj.insert(
            "sourcePath".to_string(),
            serde_json::Value::String(path.to_string_lossy().to_string()),
        );
        for (alias, source) in [
            ("rootNodes", "root_entries"),
            ("fileName", "file_name"),
            ("sizeBytes", "size_bytes"),
            ("uncompressedBytes", "uncompressed_bytes"),
            ("fileCount", "file_count"),
            ("folderCount", "folder_count"),
            ("createdAt", "created_at"),
        ] {
            let value = obj
                .get(source)
                .cloned()
                .unwrap_or(serde_json::Value::Null);
            obj.insert(alias.to_string(), value);
        }
        obj.insert("isSimulatedTree".to_string(), serde_json::Value::Bool(false));
        obj.insert("source".to_string(), serde_json::Value::String("local".to_string()));
    }
    println!("{}", serde_json::to_string(&v).map_err(ArchiveError::Serialization)?);
    Ok(())
}

async fn run_worker_mode(data_dir: PathBuf) -> ArchiveResult<()> {
    info!("Archive worker starting");

    let storage = Arc::new(Storage::open(&data_dir.join("project-archive.sqlite"))?);
    storage.mark_interrupted()?;
    let tmp_dir = data_dir.join("tmp");
    std::fs::create_dir_all(&tmp_dir).map_err(ArchiveError::Io)?;

    let jobs: Arc<AsyncMutex<std::collections::HashMap<JobId, archive_domain::JobStatus>>> =
        Arc::new(AsyncMutex::new(std::collections::HashMap::new()));

    println!("{}", serde_json::to_string(&WorkerResponse::Ready).unwrap());
    let _ = std::io::Write::flush(&mut std::io::stdout());

    let stdin = std::io::stdin();
    let reader = BufReader::new(stdin);

    for line in reader.lines() {
        let line = match line {
            Ok(l) => l,
            Err(e) => {
                error!("Failed to read line: {}", e);
                continue;
            }
        };
        if line.trim().is_empty() {
            continue;
        }

        let message: WorkerMessage = match serde_json::from_str(&line) {
            Ok(m) => m,
            Err(e) => {
                send_response(WorkerResponse::Error {
                    message: format!("Invalid message format: {}", e),
                    code: "PARSE_ERROR".to_string(),
                });
                continue;
            }
        };

        match message {
            WorkerMessage::StartJob { job_id, config } => {
                // Give each job an isolated temp subdirectory owned by the application.
                let job_tmp = tmp_dir.join("jobs").join(job_id.to_string());
                let _ = std::fs::create_dir_all(&job_tmp);
                jobs.lock().await.insert(job_id, archive_domain::JobStatus::Pending);
                send_response(WorkerResponse::JobStarted { job_id });
                let jobs_clone = jobs.clone();
                tokio::spawn(async move {
                    cancellation::reset_cancel();
                    jobs_clone
                        .lock()
                        .await
                        .insert(job_id, archive_domain::JobStatus::Processing);
                    let res = run_job(job_id, config).await;
                    let _ = std::fs::remove_dir_all(&job_tmp);
                    match res {
                        Ok(result) => {
                            jobs_clone
                                .lock()
                                .await
                                .insert(job_id, archive_domain::JobStatus::Completed);
                            send_response(WorkerResponse::JobCompleted { job_id, result });
                        }
                        Err(ArchiveError::Cancelled) => {
                            jobs_clone
                                .lock()
                                .await
                                .insert(job_id, archive_domain::JobStatus::Cancelled);
                            send_response(WorkerResponse::JobCancelled { job_id });
                        }
                        Err(e) => {
                            jobs_clone
                                .lock()
                                .await
                                .insert(job_id, archive_domain::JobStatus::Error);
                            send_response(WorkerResponse::JobFailed {
                                job_id,
                                error: e.to_string(),
                                error_code: "JOB_FAILED".to_string(),
                            });
                        }
                    }
                });
            }
            WorkerMessage::CancelJob { job_id } => {
                cancellation::request_cancel();
                let has_active = {
                    let map = jobs.lock().await;
                    map.get(&job_id)
                        .map(|s| !s.is_terminal())
                        .unwrap_or(false)
                };
                jobs
                    .lock()
                    .await
                    .insert(job_id, archive_domain::JobStatus::CancelRequested);
                // If a job is running, wait for the streaming loop to stop cooperatively.
                if !has_active {
                    send_response(WorkerResponse::JobCancelled { job_id });
                }
            }
            WorkerMessage::GetStatus { job_id } => {
                let status = jobs
                    .lock()
                    .await
                    .get(&job_id)
                    .cloned()
                    .unwrap_or(archive_domain::JobStatus::Pending);
                send_response(WorkerResponse::Status { job_id, status });
            }
            WorkerMessage::StorageRequest {
                request_id,
                action,
                payload,
            } => {
                let storage = storage.clone();
                let result: ArchiveResult<serde_json::Value> = match action.as_str() {
                    "getSettings" => storage.get_settings().map(|v| v.unwrap_or(serde_json::Value::Null)),
                    "saveSettings" => storage
                        .save_settings(&payload)
                        .map(|_| serde_json::Value::Bool(true)),
                    "listHistory" => storage.list_history().map(|v| serde_json::Value::Array(v)),
                    "addHistory" => storage.add_history(&payload).map(|_| serde_json::Value::Bool(true)),
                    "deleteHistory" => storage
                        .delete_history(payload.get("id").and_then(|v| v.as_str()).unwrap_or(""))
                        .map(|_| serde_json::Value::Bool(true)),
                    "clearHistory" => storage.clear_history().map(|_| serde_json::Value::Bool(true)),
                    "cleanupTemp" => cleanup_app_temp(&tmp_dir)
                        .map(|report| serde_json::to_value(report).unwrap_or(serde_json::Value::Null)),
                    _ => Err(ArchiveError::InvalidStructure(format!(
                        "Commande de stockage inconnue: {}",
                        action
                    ))),
                };
                let (ok, data, error) = match result {
                    Ok(v) => (true, v, None),
                    Err(e) => (false, serde_json::Value::Null, Some(e.to_string())),
                };
                send_response(WorkerResponse::StorageResponse {
                    request_id,
                    ok,
                    data,
                    error,
                });
            }
            WorkerMessage::Shutdown => {
                send_response(WorkerResponse::ShuttingDown);
                std::process::exit(0);
            }
        }
    }

    Ok(())
}

fn send_response(response: WorkerResponse) {
    if let Ok(json) = serde_json::to_string(&response) {
        println!("{}", json);
        let _ = std::io::Write::flush(&mut std::io::stdout());
    }
}

struct ProgressReporter {
    started: Instant,
    last_emit: Mutex<Instant>,
}

impl ProgressReporter {
    fn new() -> Self {
        Self {
            started: Instant::now(),
            last_emit: Mutex::new(Instant::now() - std::time::Duration::from_millis(100)),
        }
    }

    fn emit(
        &self,
        job_id: JobId,
        phase: &str,
        stage: &str,
        percent: f32,
        processed_bytes: u64,
        total_bytes: u64,
        processed_entries: usize,
        total_entries: usize,
        current_item: &str,
        force: bool,
    ) {
        let now = Instant::now();
        {
            let mut last = self.last_emit.lock().unwrap();
            if !force && now.duration_since(*last) < std::time::Duration::from_millis(45) {
                return;
            }
            *last = now;
        }
        let elapsed_ms = self.started.elapsed().as_millis() as u64;
        let speed_bytes_per_sec = if elapsed_ms > 0 {
            (processed_bytes as u128 * 1000 / elapsed_ms as u128) as u64
        } else {
            0
        };
        let eta_ms = if speed_bytes_per_sec > 0 && total_bytes > processed_bytes {
            Some(((total_bytes - processed_bytes) / speed_bytes_per_sec) * 1000)
        } else {
            None
        };
        let progress = Progress {
            phase: match phase {
                "analyzing" => ProgressPhase::Analyzing,
                "verifying" => ProgressPhase::Verifying,
                "publishing" => ProgressPhase::Publishing,
                "completed" => ProgressPhase::Completed,
                _ => ProgressPhase::Processing,
            },
            percent: percent.clamp(0.0, 99.0),
            processed_bytes,
            total_bytes,
            processed_entries,
            total_entries,
            current_item: current_item.to_string(),
            speed_bytes_per_sec,
            elapsed_ms,
            eta_ms,
        };
        let msg = serde_json::json!({
            "type": "Progress",
            "job_id": job_id.to_string(),
            "stage": stage,
            "progress": progress,
        });
        if let Ok(json) = serde_json::to_string(&msg) {
            println!("{}", json);
            let _ = std::io::Write::flush(&mut std::io::stdout());
        }
    }
}

async fn run_job(job_id: JobId, config: JobConfig) -> ArchiveResult<archive_domain::job::JobResult> {
    match config {
        JobConfig::Compress(cfg) => run_compress(job_id, cfg).await,
        JobConfig::Extract(cfg) => run_extract(job_id, cfg).await,
    }
}

async fn run_compress(
    job_id: JobId,
    config: CompressionConfig,
) -> ArchiveResult<archive_domain::job::JobResult> {
    let reporter = Arc::new(ProgressReporter::new());
    reporter.emit(
        job_id,
        "analyzing",
        "Analyse des sources…",
        0.0,
        0,
        0,
        0,
        0,
        "",
        true,
    );

    let format = config.format;
    let mut handler = handler_for(format);
    let dest_dir = Path::new(&config.destination_path);
    std::fs::create_dir_all(dest_dir).map_err(ArchiveError::Io)?;
    let ext = format.extension();
    let archive_name = sanitize_name(&config.archive_name);
    let final_name = if archive_name
        .to_lowercase()
        .ends_with(&format!(".{}", ext))
    {
        archive_name
    } else {
        format!("{}.{}", archive_name, ext)
    };
    let final_path = dest_dir.join(&final_name);
    let staging_path = dest_dir.join(format!(".{}.partial", final_name));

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

    reporter.emit(
        job_id,
        "analyzing",
        "Analyse des sources…",
        3.0,
        0,
        total_bytes,
        0,
        total_entries,
        "",
        true,
    );

    let cleanup_staging = || {
        let _ = std::fs::remove_file(&staging_path);
    };
    handler.create(&staging_path, &config)?;

    let processed_bytes_atomic = Arc::new(AtomicU64::new(0));
    let result: ArchiveResult<()> = (|| {
        for (i, entry) in entries.iter().enumerate() {
            cancellation::check_cancelled()?;
            let archive_path = if config.preserve_structure {
                entry.relative_path.clone()
            } else {
                entry
                    .path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string()
            };
            if entry.is_directory {
                handler.add_directory(&archive_path)?;
            } else {
                let source = std::fs::File::open(&entry.path).map_err(ArchiveError::Io)?;
                let read_bytes = processed_bytes_atomic.clone();
                let rep = reporter.clone();
                let jid = job_id;
                let item = archive_path.clone();
                let tb = total_bytes;
                let te = total_entries;
                let callback = Box::new(move |chunk: u64| {
                    let done = read_bytes.fetch_add(chunk, Ordering::SeqCst) + chunk;
                    let pct = if tb > 0 {
                        5.0 + done.min(tb) as f32 / tb as f32 * 87.0
                    } else {
                        5.0 + ((i + 1) as f32 / te.max(1) as f32) * 87.0
                    };
                    rep.emit(
                        jid,
                        "processing",
                        "Compression en cours…",
                        pct,
                        done,
                        tb,
                        i,
                        te,
                        &item,
                        false,
                    );
                });
                let monitored = MonitoredReader::new(source, callback);
                handler.add_data(&archive_path, Box::new(monitored), entry.size)?;
            }
            let done = processed_bytes_atomic.load(Ordering::SeqCst);
            let pct = if total_bytes > 0 {
                5.0 + done.min(total_bytes) as f32 / total_bytes as f32 * 87.0
            } else {
                5.0 + ((i + 1) as f32 / total_entries.max(1) as f32) * 87.0
            };
            reporter.emit(
                job_id,
                "processing",
                "Compression en cours…",
                pct,
                done,
                total_bytes,
                i + 1,
                total_entries,
                &archive_path,
                true,
            );
        }
        reporter.emit(
            job_id,
            "verifying",
            "Vérification de l'archive…",
            94.0,
            total_bytes,
            total_bytes,
            total_entries,
            total_entries,
            "",
            true,
        );
        handler.finish()?;
        let verification = match handler.quick_inspect(&staging_path) {
            Ok(_) => VerificationResult::Passed,
            Err(e) if matches!(e, ArchiveError::Cancelled) => return Err(e),
            Err(_) => VerificationResult::Failed,
        };
        if verification == VerificationResult::Failed {
            return Err(ArchiveError::CorruptedArchive(
                "La vérification de l'archive a échoué".to_string(),
            ));
        }
        reporter.emit(
            job_id,
            "publishing",
            "Publication du fichier…",
            98.0,
            total_bytes,
            total_bytes,
            total_entries,
            total_entries,
            "",
            true,
        );
        std::fs::rename(&staging_path, &final_path).map_err(ArchiveError::Io)?;
        Ok(())
    })();

    if let Err(e) = result {
        cleanup_staging();
        return Err(e);
    }

    let compressed_bytes = std::fs::metadata(&final_path)
        .map(|m| m.len())
        .unwrap_or(0);
    Ok(archive_domain::job::JobResult {
        output_path: final_path.to_string_lossy().to_string(),
        original_bytes: total_bytes,
        compressed_bytes,
        elapsed_ms: reporter.started.elapsed().as_millis() as u64,
        verification: VerificationResult::Passed,
        entries_processed: total_entries,
    })
}

async fn run_extract(
    job_id: JobId,
    config: ExtractionConfig,
) -> ArchiveResult<archive_domain::job::JobResult> {
    let reporter = Arc::new(ProgressReporter::new());
    reporter.emit(
        job_id,
        "analyzing",
        "Lecture de l'archive…",
        0.0,
        0,
        0,
        0,
        0,
        "",
        true,
    );

    let archive_path = Path::new(&config.archive_path);
    let format = detect_format(archive_path)?;
    let mut handler = handler_for(format);
    handler.open(archive_path)?;
    let info = handler.inspect()?;
    let total_entries = info.file_count + info.folder_count;
    let total_bytes = info.uncompressed_bytes;

    let dest = Path::new(&config.destination_path);
    std::fs::create_dir_all(dest).map_err(ArchiveError::Io)?;

    reporter.emit(
        job_id,
        "analyzing",
        "Lecture de l'archive…",
        3.0,
        0,
        total_bytes,
        0,
        total_entries,
        "",
        true,
    );
    reporter.emit(
        job_id,
        "processing",
        "Extraction en cours…",
        5.0,
        0,
        total_bytes,
        0,
        total_entries,
        "",
        true,
    );

    let rep = reporter.clone();
    let mut progress_cb = |p: Progress| {
        let fraction = if total_bytes > 0 {
            p.processed_bytes.min(total_bytes) as f32 / total_bytes as f32
        } else {
            p.processed_entries as f32 / total_entries.max(1) as f32
        };
        let percent = 5.0 + fraction * 89.0;
        rep.emit(
            job_id,
            "processing",
            "Extraction en cours…",
            percent,
            p.processed_bytes,
            total_bytes,
            p.processed_entries,
            total_entries,
            &p.current_item,
            false,
        );
    };

    if config.extract_all {
        handler.extract_all(dest, &mut progress_cb)?;
    } else {
        handler.extract_selected(&config.selected_entries, dest, &mut progress_cb)?;
    }

    reporter.emit(
        job_id,
        "verifying",
        "Vérification de l'intégrité…",
        96.0,
        total_bytes,
        total_bytes,
        total_entries,
        total_entries,
        "",
        true,
    );
    let verification = handler.verify()?;
    if verification == VerificationResult::Failed {
        return Err(ArchiveError::CorruptedArchive(
            "La vérification de l'archive a échoué".to_string(),
        ));
    }
    reporter.emit(
        job_id,
        "publishing",
        "Publication des fichiers…",
        98.0,
        total_bytes,
        total_bytes,
        total_entries,
        total_entries,
        "",
        true,
    );

    Ok(archive_domain::job::JobResult {
        output_path: dest.to_string_lossy().to_string(),
        original_bytes: info.size_bytes,
        compressed_bytes: total_bytes,
        elapsed_ms: reporter.started.elapsed().as_millis() as u64,
        verification,
        entries_processed: total_entries,
    })
}

fn sanitize_name(name: &str) -> String {
    let trimmed = name.trim();
    let base = if trimmed.is_empty() { "archive" } else { trimmed };
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => '-',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim().trim_end_matches('.').to_string();
    if cleaned.is_empty() {
        "archive".to_string()
    } else {
        cleaned
    }
}

async fn run_test_mode(job_file: Option<std::path::PathBuf>) -> ArchiveResult<()> {
    let config: JobConfig = if let Some(path) = job_file {
        let content = std::fs::read_to_string(path).map_err(ArchiveError::Io)?;
        serde_json::from_str(&content).map_err(ArchiveError::Serialization)?
    } else {
        let mut buffer = String::new();
        std::io::Read::read_to_string(&mut std::io::stdin(), &mut buffer).map_err(ArchiveError::Io)?;
        serde_json::from_str(&buffer).map_err(ArchiveError::Serialization)?
    };
    let job_id = JobId::new();
    let result = run_job(job_id, config).await?;
    println!(
        "{}",
        serde_json::to_string(&result).map_err(ArchiveError::Serialization)?
    );
    Ok(())
}
