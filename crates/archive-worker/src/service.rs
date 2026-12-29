//! Persistance au service d'Electron : une requête par ligne, une réponse par
//! ligne, corrélées par `requestId`.

use std::io;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use archive_domain::{ArchiveError, ArchiveFormat, ArchiveResult, ErrorCode};
use archive_engine::{recover_abandoned, storage::Storage};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use uuid::Uuid;

use crate::protocol::{check_version, error_json, protocol_error, read_line, write_line, PROTOCOL_VERSION};
use crate::{EXIT_FAILED, EXIT_PROTOCOL};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    protocol_version: u32,
    request_id: u64,
    #[serde(flatten)]
    command: Command,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "payload", rename_all = "snake_case")]
enum Command {
    GetSettings,
    SaveSettings(Map<String, Value>),
    ListHistory,
    SaveHistory(Map<String, Value>),
    DeleteHistory(String),
    ClearHistory,
    MarkInterrupted,
    #[serde(rename_all = "camelCase")]
    CleanTemporary {
        temp_directory: PathBuf,
        active_jobs: Vec<Uuid>,
    },
    Capabilities,
}

fn handle(storage: &Storage, command: Command) -> ArchiveResult<Value> {
    Ok(match command {
        Command::GetSettings => json!(storage.get_settings()?),
        Command::SaveSettings(settings) => {
            storage.save_settings(&Value::Object(settings))?;
            Value::Null
        }
        Command::ListHistory => json!(storage.list_history()?),
        Command::SaveHistory(entry) => {
            storage.save_history(&Value::Object(entry))?;
            Value::Null
        }
        Command::DeleteHistory(id) => json!(storage.delete_history(&id)?),
        Command::ClearHistory => json!(storage.clear_history()?),
        Command::MarkInterrupted => json!(storage.mark_interrupted()?),
        Command::CleanTemporary {
            temp_directory,
            active_jobs,
        } => {
            if !temp_directory.is_absolute() {
                return Err(ArchiveError::new(
                    ErrorCode::InvalidRequest,
                    "Le répertoire temporaire n'est pas un chemin absolu.",
                ));
            }
            json!(recover_abandoned(&temp_directory, &active_jobs)?)
        }
        Command::Capabilities => {
            let formats: Map<String, Value> = ArchiveFormat::ALL
                .iter()
                .map(|f| (f.id().to_string(), json!(f.capabilities())))
                .collect();
            json!({ "version": env!("CARGO_PKG_VERSION"), "formats": formats })
        }
    })
}

pub fn run(data_dir: &Path) -> ExitCode {
    let storage = match Storage::open(&data_dir.join("project-archive.sqlite")) {
        Ok(storage) => storage,
        Err(e) => {
            eprintln!("stockage : {e}");
            let _ = write_line(&json!({
                "protocolVersion": PROTOCOL_VERSION, "type": "error", "requestId": null, "error": error_json(&e)
            }));
            return ExitCode::from(EXIT_FAILED);
        }
    };
    let mut input = io::stdin().lock();
    loop {
        let line = match read_line(&mut input) {
            Ok(Some(line)) => line,
            Ok(None) => return ExitCode::SUCCESS,
            Err(_) => return ExitCode::from(EXIT_PROTOCOL),
        };
        let (id, result) = match serde_json::from_slice::<Request>(&line) {
            Ok(request) => {
                let result = check_version(request.protocol_version).and_then(|()| handle(&storage, request.command));
                (Some(request.request_id), result)
            }
            Err(e) => (None, Err(protocol_error(e))),
        };
        let mut response = json!({
            "protocolVersion": PROTOCOL_VERSION, "type": "response", "requestId": id, "ok": result.is_ok()
        });
        match result {
            Ok(value) => response["result"] = value,
            Err(e) => response["error"] = error_json(&e),
        }
        if write_line(&response).is_err() {
            return ExitCode::SUCCESS;
        }
    }
}
