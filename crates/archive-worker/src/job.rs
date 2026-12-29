use std::io;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, JobStatus, Limits, Operation};
use archive_engine::{analyze_sources, compress, extract, inspect, JobContext, JobEvent};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::protocol::{
    error_json, parse_command, protocol_error, read_line, write_line, JobCommand, StartJob, MAX_LINE_BYTES,
    PROTOCOL_VERSION,
};
use crate::{EXIT_CANCELLED, EXIT_FAILED, EXIT_PROTOCOL};

/// Émet les événements d'un job, numérotés dans l'ordre.
struct Emitter {
    job_id: Uuid,
    sequence: AtomicU64,
    cancel: Arc<AtomicBool>,
}

impl Emitter {
    fn send(&self, kind: &str, fields: Value) {
        let mut message = json!({
            "protocolVersion": PROTOCOL_VERSION,
            "type": kind,
            "jobId": self.job_id,
            "sequence": self.sequence.fetch_add(1, Ordering::Relaxed) + 1,
        });
        if let (Some(target), Value::Object(fields)) = (message.as_object_mut(), fields) {
            target.extend(fields);
        }
        if write_line(&message).is_err() {
            // Plus personne n'écoute : inutile de continuer.
            self.cancel.store(true, Ordering::Relaxed);
        }
    }

    fn event(&self, event: JobEvent) {
        match event {
            JobEvent::AnalysisStarted => self.send("analysis_started", json!({})),
            JobEvent::AnalysisCompleted {
                total_bytes,
                file_count,
                folder_count,
            } => self.send(
                "analysis_completed",
                json!({ "totalBytes": total_bytes, "fileCount": file_count, "folderCount": folder_count }),
            ),
            JobEvent::Progress(progress) => self.send("progress", json!(progress)),
            JobEvent::Warning(message) => self.send("warning", json!({ "message": message })),
        }
    }
}

fn fail_protocol(e: &ArchiveError) -> ExitCode {
    let _ = write_line(&json!({
        "protocolVersion": PROTOCOL_VERSION,
        "type": "error",
        "jobId": null,
        "error": error_json(e),
    }));
    ExitCode::from(EXIT_PROTOCOL)
}

pub fn run() -> ExitCode {
    let mut input = io::stdin().lock();
    let start = match read_line(&mut input)
        .and_then(|line| line.ok_or_else(|| protocol_error("aucun message reçu")))
        .and_then(|line| parse_command(&line))
    {
        Ok(JobCommand::Start(start)) => start,
        Ok(JobCommand::Cancel(_)) => return fail_protocol(&protocol_error("aucun job en cours")),
        Err(e) => return fail_protocol(&e),
    };
    drop(input);

    let cancel = Arc::new(AtomicBool::new(false));
    listen_for_cancel(start.job_id, cancel.clone());
    let emitter = Emitter {
        job_id: start.job_id,
        sequence: AtomicU64::new(0),
        cancel: cancel.clone(),
    };
    emitter.send(
        "job_started",
        json!({ "operation": start.operation, "pid": std::process::id() }),
    );

    let result = catch_unwind(AssertUnwindSafe(|| execute(start, &cancel, &emitter)))
        .unwrap_or_else(|_| Err(ArchiveError::new(ErrorCode::Internal, "Erreur interne du moteur.")));
    match result {
        Ok(fields) => {
            emitter.send("job_completed", fields);
            ExitCode::SUCCESS
        }
        Err(e) if e.is_cancelled() => {
            emitter.send("job_cancelled", json!({ "status": JobStatus::Cancelled }));
            ExitCode::from(EXIT_CANCELLED)
        }
        Err(e) => {
            emitter.send(
                "job_failed",
                json!({ "status": JobStatus::Error, "error": error_json(&e) }),
            );
            ExitCode::from(EXIT_FAILED)
        }
    }
}

/// Annule sur demande, ou lorsque le processus parent disparaît (fin de stdin).
fn listen_for_cancel(job_id: Uuid, cancel: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        while let Ok(Some(line)) = read_line(&mut input) {
            match parse_command(&line) {
                Ok(JobCommand::Cancel(id)) if id == job_id => break,
                Ok(_) => eprintln!("message ignoré : il ne concerne pas ce job"),
                Err(_) => eprintln!("message ignoré : format invalide"),
            }
        }
        cancel.store(true, Ordering::Relaxed);
    });
}

fn parse<T: DeserializeOwned>(request: Value) -> ArchiveResult<T> {
    serde_json::from_value(request).map_err(|e| {
        // Une valeur mal typée pourrait être un mot de passe : sa citation est retirée.
        let text = e.to_string();
        let safe = text.split(['"', '`']).step_by(2).collect::<Vec<_>>().join("…");
        ArchiveError::new(
            ErrorCode::InvalidRequest,
            "La demande transmise au moteur est invalide.",
        )
        .with_details(safe)
    })
}

fn default_temp() -> PathBuf {
    std::env::temp_dir().join("ProjectArchive-temp")
}

fn execute(start: StartJob, cancel: &AtomicBool, emitter: &Emitter) -> ArchiveResult<Value> {
    let sink = |event| emitter.event(event);
    let temp = start.temp_directory.unwrap_or_else(default_temp);
    if !temp.is_absolute() {
        return Err(ArchiveError::new(
            ErrorCode::InvalidRequest,
            "Le répertoire temporaire n'est pas un chemin absolu.",
        ));
    }
    let ctx = JobContext::new(start.job_id, temp, cancel, &sink);
    let completed = json!({ "status": JobStatus::Completed, "progress": 100 });
    let merge = |extra: Value| {
        let mut fields = completed;
        if let (Some(target), Value::Object(extra)) = (fields.as_object_mut(), extra) {
            target.extend(extra);
        }
        fields
    };
    let fields = match start.operation {
        Operation::Compress => merge(json!(compress(&parse(start.request)?, &ctx)?)),
        Operation::Extract => merge(json!(extract(&parse(start.request)?, &ctx)?)),
        Operation::Inspect => merge(json!({ "archive": inspect(&parse(start.request)?, &ctx)? })),
        Operation::AnalyzeSources => merge(json!({ "analysis": analyze_sources(&parse(start.request)?, &ctx)? })),
    };
    if start.operation == Operation::Inspect
        && serde_json::to_vec(&fields).is_ok_and(|v| v.len() > MAX_LINE_BYTES - 1024)
    {
        return Err(Limits::exceeded("arborescence trop grande pour être affichée"));
    }
    Ok(fields)
}
