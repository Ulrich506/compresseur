//! Persistance SQLite des paramètres et de l'historique.
//!
//! Uniquement des métadonnées structurées : ni contenu de fichier, ni secret.
//! Les horodatages sont en ISO 8601 UTC.

use std::fs;
use std::path::Path;
use std::time::Duration;

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

const SCHEMA_VERSION: i64 = 1;
/// Entrées renvoyées à l'interface, les plus récentes d'abord.
const HISTORY_LIMIT: i64 = 5000;

pub struct Storage {
    conn: Connection,
}

fn storage_error(e: impl std::fmt::Display) -> ArchiveError {
    ArchiveError::new(ErrorCode::StorageError, "La base de données locale est inaccessible.").with_details(e)
}

fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

impl Storage {
    /// Ouvre la base. Un fichier illisible est mis de côté (jamais supprimé) et
    /// remplacé par une base neuve.
    pub fn open(db_path: &Path) -> ArchiveResult<Self> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent).map_err(|e| ArchiveError::io("Base de données", e))?;
        }
        match Self::try_open(db_path) {
            Ok(storage) => Ok(storage),
            Err(e)
                if matches!(
                    e.sqlite_error_code(),
                    Some(rusqlite::ErrorCode::NotADatabase | rusqlite::ErrorCode::DatabaseCorrupt)
                ) =>
            {
                let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%S%3f");
                let aside = db_path.with_extension(format!("corrupt-{stamp}"));
                fs::rename(db_path, &aside).map_err(|e| ArchiveError::io("Base de données", e))?;
                for suffix in ["-wal", "-shm"] {
                    let mut journal = db_path.as_os_str().to_owned();
                    journal.push(suffix);
                    let mut target = aside.as_os_str().to_owned();
                    target.push(suffix);
                    let _ = fs::rename(journal, target);
                }
                Self::try_open(db_path).map_err(storage_error)
            }
            Err(e) => Err(storage_error(e)),
        }
    }

    fn try_open(db_path: &Path) -> rusqlite::Result<Self> {
        let mut conn = Connection::open(db_path)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version < SCHEMA_VERSION {
            // Les migrations futures s'ajoutent ici, une par version.
            let tx = conn.transaction()?;
            tx.execute_batch(
                "CREATE TABLE IF NOT EXISTS settings (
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
                     error TEXT,
                     details TEXT NOT NULL
                 );
                 CREATE INDEX IF NOT EXISTS idx_history_created_at ON history(created_at DESC);
                 CREATE INDEX IF NOT EXISTS idx_history_type ON history(type);
                 CREATE INDEX IF NOT EXISTS idx_history_status ON history(status);
                 CREATE INDEX IF NOT EXISTS idx_history_format ON history(format);",
            )?;
            tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
            tx.commit()?;
        }
        Ok(Self { conn })
    }

    /// Clôt les opérations restées actives après un arrêt brutal.
    pub fn mark_interrupted(&self) -> ArchiveResult<usize> {
        self.conn
            .execute(
                "UPDATE history SET status = 'interrupted',
                     error = 'Opération interrompue par la fermeture de l''application.'
                 WHERE status NOT IN ('completed', 'cancelled', 'error', 'interrupted')",
                [],
            )
            .map_err(storage_error)
    }

    pub fn get_settings(&self) -> ArchiveResult<Option<Value>> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT value FROM settings WHERE key = 'app'", [], |row| row.get(0))
            .optional()
            .map_err(storage_error)?;
        raw.map(|s| serde_json::from_str(&s).map_err(storage_error)).transpose()
    }

    pub fn save_settings(&self, settings: &Value) -> ArchiveResult<()> {
        self.conn
            .execute(
                "INSERT INTO settings (key, value, updated_at) VALUES ('app', ?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                params![settings.to_string(), now()],
            )
            .map(drop)
            .map_err(storage_error)
    }

    pub fn save_history(&self, entry: &Value) -> ArchiveResult<()> {
        let mut entry = entry.clone();
        strip_secrets(&mut entry);
        let text = |key: &str| entry.get(key).and_then(Value::as_str);
        let (Some(id), Some(kind), Some(status)) = (text("id"), text("type"), text("status")) else {
            return Err(ArchiveError::new(
                ErrorCode::ProtocolError,
                "Entrée d'historique incomplète.",
            ));
        };
        let created = text("date").map_or_else(now, str::to_string);
        self.conn
            .execute(
                "INSERT INTO history (id, created_at, type, status, format, error, details)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                    status = excluded.status, format = excluded.format,
                    error = excluded.error, details = excluded.details",
                params![
                    id,
                    created,
                    kind,
                    status,
                    text("format"),
                    text("errorMessage"),
                    entry.to_string()
                ],
            )
            .map(drop)
            .map_err(storage_error)
    }

    pub fn list_history(&self) -> ArchiveResult<Vec<Value>> {
        let mut statement = self
            .conn
            .prepare("SELECT status, error, details FROM history ORDER BY created_at DESC, rowid DESC LIMIT ?1")
            .map_err(storage_error)?;
        let rows = statement
            .query_map([HISTORY_LIMIT], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(storage_error)?;
        let mut entries = Vec::new();
        for row in rows {
            let (status, error, details) = row.map_err(storage_error)?;
            // Les colonnes font foi : elles reflètent la récupération au démarrage.
            let Ok(Value::Object(mut entry)) = serde_json::from_str(&details) else {
                continue;
            };
            entry.insert("status".into(), status.into());
            if let Some(error) = error {
                entry.insert("errorMessage".into(), error.into());
            }
            entries.push(Value::Object(entry));
        }
        Ok(entries)
    }

    pub fn delete_history(&self, id: &str) -> ArchiveResult<usize> {
        self.conn
            .execute("DELETE FROM history WHERE id = ?1", params![id])
            .map_err(storage_error)
    }

    /// Vide l'historique des opérations terminées. Aucun fichier n'est touché.
    pub fn clear_history(&self) -> ArchiveResult<usize> {
        self.conn
            .execute(
                "DELETE FROM history WHERE status IN ('completed', 'cancelled', 'error', 'interrupted')",
                [],
            )
            .map_err(storage_error)
    }
}

/// Dernière barrière : aucun champ de mot de passe n'atteint la base.
fn strip_secrets(value: &mut Value) {
    match value {
        Value::Object(map) => {
            map.retain(|key, _| !key.to_ascii_lowercase().contains("password"));
            map.values_mut().for_each(strip_secrets);
        }
        Value::Array(items) => items.iter_mut().for_each(strip_secrets),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn entry(id: &str, status: &str) -> Value {
        json!({ "id": id, "date": format!("2026-01-01T00:00:0{}Z", id.len()), "type": "compress",
                "status": status, "format": "zip", "originalBytes": 1234, "outputPath": "/tmp/é.zip" })
    }

    #[test]
    fn data_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("data/app.sqlite");
        {
            let storage = Storage::open(&db).unwrap();
            assert!(storage.get_settings().unwrap().is_none());
            storage.save_settings(&json!({ "maxConcurrentJobs": 2 })).unwrap();
            storage.save_history(&entry("a", "completed")).unwrap();
            storage.save_history(&entry("bb", "processing")).unwrap();
        }
        let storage = Storage::open(&db).unwrap();
        assert_eq!(storage.get_settings().unwrap().unwrap()["maxConcurrentJobs"], 2);
        assert_eq!(storage.mark_interrupted().unwrap(), 1);
        let history = storage.list_history().unwrap();
        assert_eq!(history[0]["id"], "bb");
        assert_eq!(history[0]["status"], "interrupted");
        assert!(history[0]["errorMessage"].as_str().unwrap().contains("interrompue"));
        assert_eq!(history[1]["status"], "completed");
        assert_eq!(history[1]["outputPath"], "/tmp/é.zip");
    }

    #[test]
    fn deletion_is_targeted_and_clear_keeps_active_jobs() {
        let dir = tempfile::tempdir().unwrap();
        let storage = Storage::open(&dir.path().join("a.sqlite")).unwrap();
        for (id, status) in [("a", "completed"), ("bb", "error"), ("ccc", "processing")] {
            storage.save_history(&entry(id, status)).unwrap();
        }
        assert_eq!(storage.delete_history("a").unwrap(), 1);
        assert_eq!(storage.delete_history("' OR 1=1 --").unwrap(), 0);
        assert_eq!(storage.clear_history().unwrap(), 1);
        assert_eq!(storage.list_history().unwrap()[0]["id"], "ccc");
    }

    #[test]
    fn passwords_never_reach_the_database() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("a.sqlite");
        let storage = Storage::open(&db).unwrap();
        let mut value = entry("a", "completed");
        value["password"] = "hunter2".into();
        value["request"] = json!({ "archivePassword": "hunter2", "list": [{ "PASSWORD": "hunter2" }] });
        storage.save_history(&value).unwrap();
        assert!(!storage.list_history().unwrap()[0].to_string().contains("hunter2"));
    }

    #[test]
    fn corrupt_database_is_set_aside() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("a.sqlite");
        fs::write(&db, vec![b'x'; 5000]).unwrap();
        let storage = Storage::open(&db).unwrap();
        assert!(storage.list_history().unwrap().is_empty());
        let kept = fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .any(|f| f.file_name().to_string_lossy().contains("corrupt-"));
        assert!(kept);
    }
}
