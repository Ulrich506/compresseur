use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, Operation};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

pub const PROTOCOL_VERSION: u32 = 1;
/// Taille maximale d'une ligne, dans les deux sens.
pub const MAX_LINE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    protocol_version: u32,
    #[serde(rename = "type")]
    kind: String,
    job_id: Uuid,
    #[serde(default)]
    operation: Option<Operation>,
    #[serde(default)]
    request: Option<Value>,
    #[serde(default)]
    temp_directory: Option<PathBuf>,
}

pub struct StartJob {
    pub job_id: Uuid,
    pub operation: Operation,
    pub request: Value,
    pub temp_directory: Option<PathBuf>,
}

pub enum JobCommand {
    Start(StartJob),
    Cancel(Uuid),
}

pub fn protocol_error(details: impl std::fmt::Display) -> ArchiveError {
    ArchiveError::new(ErrorCode::ProtocolError, "Message invalide reçu par le moteur.").with_details(details)
}

/// Lit une ligne sans dépasser la limite. `None` : fin du flux.
pub fn read_line(input: &mut impl BufRead) -> ArchiveResult<Option<Vec<u8>>> {
    let mut line = Vec::new();
    input
        .take(MAX_LINE_BYTES as u64 + 1)
        .read_until(b'\n', &mut line)
        .map_err(protocol_error)?;
    if line.is_empty() {
        return Ok(None);
    }
    if line.len() > MAX_LINE_BYTES {
        return Err(protocol_error("ligne trop longue"));
    }
    Ok(Some(line))
}

pub fn check_version(version: u32) -> ArchiveResult<()> {
    if version == PROTOCOL_VERSION {
        Ok(())
    } else {
        Err(protocol_error(format!("version {version} non prise en charge")))
    }
}

pub fn parse_command(line: &[u8]) -> ArchiveResult<JobCommand> {
    // L'erreur de serde ne cite que des noms de champs et une position.
    let message: Envelope = serde_json::from_slice(line).map_err(protocol_error)?;
    check_version(message.protocol_version)?;
    match (message.kind.as_str(), message.operation, message.request) {
        ("start_job", Some(operation), Some(request)) => Ok(JobCommand::Start(StartJob {
            job_id: message.job_id,
            operation,
            request,
            temp_directory: message.temp_directory,
        })),
        ("start_job", _, _) => Err(protocol_error("`operation` et `request` sont obligatoires")),
        ("cancel_job", None, None) => Ok(JobCommand::Cancel(message.job_id)),
        (other, _, _) => Err(protocol_error(format!("type inattendu « {other} »"))),
    }
}

pub fn error_json(e: &ArchiveError) -> Value {
    json!({ "code": e.code, "message": e.message, "details": e.details, "retryable": e.code.retryable() })
}

/// Écrit une ligne complète et la transmet aussitôt.
pub fn write_line(message: &Value) -> io::Result<()> {
    let mut line = serde_json::to_vec(message)?;
    line.push(b'\n');
    let mut out = io::stdout().lock();
    out.write_all(&line)?;
    out.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "7b1f2c1e-2b6f-4d57-9d2c-0f0c5f4a1d11";

    #[test]
    fn commands_are_strictly_validated() {
        let parse = |s: String| parse_command(s.as_bytes());
        assert!(matches!(
            parse(format!(r#"{{"protocolVersion":1,"type":"cancel_job","jobId":"{ID}"}}"#)),
            Ok(JobCommand::Cancel(_))
        ));
        assert!(matches!(
            parse(format!(
                r#"{{"protocolVersion":1,"type":"start_job","jobId":"{ID}","operation":"compress","request":{{}}}}"#
            )),
            Ok(JobCommand::Start(_))
        ));
        for bad in [
            format!(r#"{{"protocolVersion":2,"type":"cancel_job","jobId":"{ID}"}}"#),
            format!(r#"{{"type":"cancel_job","jobId":"{ID}"}}"#),
            r#"{"protocolVersion":1,"type":"cancel_job","jobId":"../x"}"#.into(),
            format!(r#"{{"protocolVersion":1,"type":"exec","jobId":"{ID}"}}"#),
            format!(r#"{{"protocolVersion":1,"type":"start_job","jobId":"{ID}"}}"#),
            format!(r#"{{"protocolVersion":1,"type":"cancel_job","jobId":"{ID}","extra":1}}"#),
            "pas du json".into(),
        ] {
            assert!(parse(bad.clone()).is_err(), "{bad}");
        }
    }

    #[test]
    fn lines_are_read_one_at_a_time() {
        let mut input = io::Cursor::new(b"a\nb".to_vec());
        assert_eq!(read_line(&mut input).unwrap().unwrap(), b"a\n");
        assert_eq!(read_line(&mut input).unwrap().unwrap(), b"b");
        assert!(read_line(&mut input).unwrap().is_none());
    }
}
