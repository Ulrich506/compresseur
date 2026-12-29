//! SQLite persistence for settings and history.
//!
//! Only structured metadata is stored: archive contents never go into the database.
//! All timestamps are ISO-8601 UTC strings.

use std::fs;
use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use uuid::Uuid;

use archive_domain::{ArchiveError, ArchiveResult};

const SCHEMA_VERSION: i64 = 1;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, Default)]
pub struct CleanupReport {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub skipped: Vec<String>,
}

pub struct Storage {
    conn: Connection,
}

impl Storage {
    pub fn open(db_path: &Path) -> ArchiveResult<Self> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent).map_err(ArchiveError::Io)?;
        }
        let conn = Connection::open(db_path).map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        if version < SCHEMA_VERSION {
            conn.execute_batch(
                "BEGIN IMMEDIATE;
                 CREATE TABLE IF NOT EXISTS settings (
                     key TEXT PRIMARY KEY,
                     value TEXT NOT NULL,
                     updated_at TEXT NOT NULL
                 );
                 CREATE TABLE IF NOT EXISTS history (
                     id TEXT PRIMARY KEY,
                     created_at TEXT NOT NULL,
                     type TEXT NOT NULL,
                     status TEXT NOT NULL,
                     format TEXT,
                     source TEXT,
                     destination TEXT,
                     original_bytes INTEGER NOT NULL DEFAULT 0,
                     final_bytes INTEGER NOT NULL DEFAULT 0,
                     elapsed_ms INTEGER NOT NULL DEFAULT 0,
                     error TEXT,
                     details TEXT
                 );
                 CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);
                 CREATE INDEX IF NOT EXISTS idx_history_type ON history(type);
                 CREATE INDEX IF NOT EXISTS idx_history_status ON history(status);
                 CREATE INDEX IF NOT EXISTS idx_history_format ON history(format);
                 PRAGMA user_version = 1;
                 COMMIT;",
            )
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        }
        Ok(Self { conn })
    }

    /// Mark any operation left in an active state by a previous abrupt exit.
    /// Does not touch files on disk.
    pub fn mark_interrupted(&self) -> ArchiveResult<usize> {
        let count = self
            .conn
            .execute(
                "UPDATE history SET status = 'error', error = 'Opération interrompue par la fermeture de l''application'
                 WHERE status IN ('pending','analyzing','processing','verifying','publishing','cancel_requested')",
                [],
            )
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        Ok(count)
    }

    pub fn get_settings(&self) -> ArchiveResult<Option<Value>> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT value FROM settings WHERE key = 'app'", [], |row| row.get(0))
            .optional()
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        match raw {
            Some(s) => Ok(Some(
                serde_json::from_str(&s).map_err(ArchiveError::Serialization)?,
            )),
            None => Ok(None),
        }
    }

    pub fn save_settings(&self, settings: &Value) -> ArchiveResult<()> {
        let json = serde_json::to_string(settings).map_err(ArchiveError::Serialization)?;
        let now = chrono::Utc::now().to_rfc3339();
        self.conn
            .execute(
                "INSERT INTO settings (key, value, updated_at) VALUES ('app', ?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                params![json, now],
            )
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        Ok(())
    }

    pub fn add_history(&self, entry: &Value) -> ArchiveResult<()> {
        let get_str = |key: &str| -> String {
            entry
                .get(key)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        };
        let get_u64 = |key: &str| -> u64 { entry.get(key).and_then(|v| v.as_u64()).unwrap_or(0) };
        let now = chrono::Utc::now().to_rfc3339();
        self.conn
            .execute(
                "INSERT INTO history (id, created_at, type, status, format, source, destination,
                    original_bytes, final_bytes, elapsed_ms, error, details)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                 ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status,
                    original_bytes = excluded.original_bytes,
                    final_bytes = excluded.final_bytes,
                    elapsed_ms = excluded.elapsed_ms,
                    error = excluded.error,
                    details = excluded.details",
                params![
                    get_str("id"),
                    if get_str("createdAt").is_empty() { now } else { get_str("createdAt") },
                    get_str("type"),
                    get_str("status"),
                    get_str("format"),
                    get_str("source"),
                    get_str("destination"),
                    get_u64("originalBytes") as i64,
                    get_u64("finalBytes") as i64,
                    get_u64("elapsedMs") as i64,
                    if get_str("error").is_empty() { None } else { Some(get_str("error")) },
                    Some(entry.to_string()),
                ],
            )
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        Ok(())
    }

    pub fn list_history(&self) -> ArchiveResult<Vec<Value>> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, created_at, type, status, format, source, destination,
                        original_bytes, final_bytes, elapsed_ms, error, details
                 FROM history ORDER BY created_at DESC LIMIT 2000",
            )
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "createdAt": row.get::<_, String>(1)?,
                    "type": row.get::<_, String>(2)?,
                    "status": row.get::<_, String>(3)?,
                    "format": row.get::<_, Option<String>>(4)?,
                    "source": row.get::<_, Option<String>>(5)?,
                    "destination": row.get::<_, Option<String>>(6)?,
                    "originalBytes": row.get::<_, i64>(7)?.max(0) as u64,
                    "finalBytes": row.get::<_, i64>(8)?.max(0) as u64,
                    "elapsedMs": row.get::<_, i64>(9)?.max(0) as u64,
                    "error": row.get::<_, Option<String>>(10)?,
                }))
            })
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?);
        }
        Ok(out)
    }

    pub fn delete_history(&self, id: &str) -> ArchiveResult<()> {
        self.conn
            .execute("DELETE FROM history WHERE id = ?1", params![id])
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        Ok(())
    }

    pub fn clear_history(&self) -> ArchiveResult<()> {
        self.conn
            .execute("DELETE FROM history", [])
            .map_err(|e| ArchiveError::Other(anyhow::anyhow!(e)))?;
        Ok(())
    }
}

fn is_uuid(s: &str) -> bool {
    Uuid::parse_str(s).is_ok()
}

/// Clean up only temporary artifacts created by Project Archive itself.
///
/// Accepted locations, strictly inside `app_temp_dir`:
///   - `jobs/<uuid>/...` (per-job isolation directories)
///   - `<uuid>.partial` or `.<uuid>.partial` (staging files)
///   - files whose name starts with `project-archive-` and ends with `.tmp`
/// Symlinks are never followed and are reported as skipped.
pub fn cleanup_app_temp(app_temp_dir: &Path) -> ArchiveResult<CleanupReport> {
    let mut report = CleanupReport::default();
    if !app_temp_dir.exists() {
        return Ok(report);
    }
    let root = fs::canonicalize(app_temp_dir).map_err(ArchiveError::Io)?;
    let jobs_dir = root.join("jobs");

    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    if jobs_dir.is_dir() {
        for entry in fs::read_dir(&jobs_dir).map_err(ArchiveError::Io)? {
            let entry = entry.map_err(ArchiveError::Io)?;
            let name = entry.file_name().to_string_lossy().to_string();
            let meta = fs::symlink_metadata(entry.path()).map_err(ArchiveError::Io)?;
            if meta.file_type().is_symlink() {
                report.skipped.push(name);
                continue;
            }
            if is_uuid(&name) {
                candidates.push(entry.path());
            } else {
                report.skipped.push(name);
            }
        }
    }

    for entry in fs::read_dir(&root).map_err(ArchiveError::Io)? {
        let entry = entry.map_err(ArchiveError::Io)?;
        let name = entry.file_name().to_string_lossy().to_string();
        let meta = fs::symlink_metadata(entry.path()).map_err(ArchiveError::Io)?;
        if meta.file_type().is_symlink() {
            continue;
        }
        let stem = name.trim_start_matches('.').trim_end_matches(".partial");
        let owned = (name.ends_with(".partial") && is_uuid(stem))
            || (name.starts_with("project-archive-") && name.ends_with(".tmp"));
        if owned && meta.is_file() {
            candidates.push(entry.path());
        }
    }

    for path in candidates {
        // Re-validate containment right before removal; never follow symlinks.
        let Ok(canon) = fs::canonicalize(&path) else {
            report.skipped.push(path.display().to_string());
            continue;
        };
        if !canon.starts_with(&root) {
            report.skipped.push(path.display().to_string());
            continue;
        }
        match safe_remove(&path, &root, &mut report) {
            Ok(bytes) => {
                report.deleted_count += 1;
                report.freed_bytes += bytes;
            }
            Err(_) => report.skipped.push(path.display().to_string()),
        }
    }
    Ok(report)
}

fn safe_remove(path: &Path, root: &Path, report: &mut CleanupReport) -> ArchiveResult<u64> {
    let meta = fs::symlink_metadata(path).map_err(ArchiveError::Io)?;
    if meta.file_type().is_symlink() {
        report.skipped.push(path.display().to_string());
        return Ok(0);
    }
    if meta.is_file() {
        let size = meta.len();
        fs::remove_file(path).map_err(ArchiveError::Io)?;
        return Ok(size);
    }
    if meta.is_dir() {
        let mut freed = 0u64;
        for child in fs::read_dir(path).map_err(ArchiveError::Io)? {
            let child = child.map_err(ArchiveError::Io)?;
            let child_meta = fs::symlink_metadata(child.path()).map_err(ArchiveError::Io)?;
            if child_meta.file_type().is_symlink() {
                report.skipped.push(child.path().display().to_string());
                continue;
            }
            let Ok(canon) = fs::canonicalize(child.path()) else {
                report.skipped.push(child.path().display().to_string());
                continue;
            };
            if !canon.starts_with(root) {
                report.skipped.push(child.path().display().to_string());
                continue;
            }
            freed += safe_remove(&child.path(), root, report)?;
        }
        fs::remove_dir(path).map_err(ArchiveError::Io)?;
        return Ok(freed);
    }
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn settings_and_history_persist() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("data").join("app.sqlite");
        {
            let storage = Storage::open(&db).unwrap();
            assert!(storage.get_settings().unwrap().is_none());
            storage
                .save_settings(&serde_json::json!({ "language": "fr", "maxConcurrentJobs": 20 }))
                .unwrap();
            storage
                .add_history(&serde_json::json!({
                    "id": "job-1",
                    "createdAt": "2026-01-01T00:00:00Z",
                    "type": "compress",
                    "status": "processing",
                    "source": "/tmp/a",
                    "destination": "/tmp/b.zip",
                    "originalBytes": 1234,
                }))
                .unwrap();
        }
        let storage = Storage::open(&db).unwrap();
        assert_eq!(
            storage.get_settings().unwrap().unwrap()["maxConcurrentJobs"],
            20
        );
        let history = storage.list_history().unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0]["id"], "job-1");
        assert_eq!(history[0]["originalBytes"], 1234);
        assert_eq!(storage.mark_interrupted().unwrap(), 1);
        assert_eq!(storage.list_history().unwrap()[0]["status"], "error");
        storage.delete_history("job-1").unwrap();
        assert!(storage.list_history().unwrap().is_empty());
    }

    #[test]
    fn cleanup_only_removes_app_owned_temp() {
        let dir = tempdir().unwrap();
        let tmp = dir.path().join("tmp");
        let jobs = tmp.join("jobs");
        let owned_job = jobs.join(Uuid::new_v4().to_string());
        fs::create_dir_all(&owned_job).unwrap();
        let owned_file = owned_job.join("staging.bin");
        fs::File::create(&owned_file)
            .unwrap()
            .write_all(b"0123456789")
            .unwrap();
        let partial = tmp.join(format!(".{}.partial", Uuid::new_v4()));
        fs::File::create(&partial)
            .unwrap()
            .write_all(b"abc")
            .unwrap();
        let foreign = tmp.join("user-photos.txt");
        fs::File::create(&foreign)
            .unwrap()
            .write_all(b"keep")
            .unwrap();

        let report = cleanup_app_temp(&tmp).unwrap();
        assert_eq!(report.deleted_count, 2);
        assert_eq!(report.freed_bytes, 13);
        assert!(!owned_job.exists());
        assert!(!partial.exists());
        assert!(foreign.exists());
    }
}
