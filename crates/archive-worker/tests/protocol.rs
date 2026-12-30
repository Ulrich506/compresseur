//! Le worker lancé seul, comme le fait Electron (14.2).

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use uuid::Uuid;

struct Worker {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<Value>,
}

impl Worker {
    fn spawn(args: &[&str]) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_archive-worker"))
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        let (sender, lines) = channel();
        std::thread::spawn(move || {
            for line in stdout.lines().map_while(Result::ok) {
                let value = serde_json::from_str(&line).expect("stdout ne porte que du JSON");
                if sender.send(value).is_err() {
                    break;
                }
            }
        });
        Self {
            stdin: child.stdin.take(),
            child,
            lines,
        }
    }

    fn raw(&mut self, line: &str) {
        let stdin = self.stdin.as_mut().unwrap();
        let _ = writeln!(stdin, "{line}");
    }

    fn send(&mut self, message: Value) {
        self.raw(&message.to_string());
    }

    fn next(&self) -> Value {
        self.lines
            .recv_timeout(Duration::from_secs(30))
            .expect("réponse du worker")
    }

    fn until(&self, kind: &str) -> Vec<Value> {
        let mut seen = Vec::new();
        loop {
            let message = self.next();
            let done = message["type"] == kind;
            seen.push(message);
            if done {
                return seen;
            }
        }
    }

    fn exit_code(&mut self) -> i32 {
        let deadline = Instant::now() + Duration::from_secs(30);
        while Instant::now() < deadline {
            if let Some(status) = self.child.try_wait().unwrap() {
                return status.code().unwrap_or(-1);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("le worker ne s'est pas arrêté");
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Dirs {
    root: tempfile::TempDir,
}

impl Dirs {
    fn new() -> Self {
        let root = tempfile::tempdir().unwrap();
        for dir in ["src", "dst", "out"] {
            fs::create_dir(root.path().join(dir)).unwrap();
        }
        Self { root }
    }

    fn at(&self, name: &str) -> String {
        self.root.path().join(name).to_string_lossy().into_owned()
    }

    fn start(&self, id: Uuid, operation: &str, request: Value) -> Value {
        json!({ "protocolVersion": 1, "type": "start_job", "jobId": id, "operation": operation,
                "tempDirectory": self.at("tmp"), "request": request })
    }

    fn compress(&self, id: Uuid, level: &str) -> Value {
        self.start(
            id,
            "compress",
            json!({
                "format": "tar.zst", "level": level, "sourcePaths": [self.at("src")],
                "destinationPath": self.at("dst"), "archiveName": "a.tar.zst"
            }),
        )
    }
}

fn hidden_files(dir: &str) -> usize {
    fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with('.'))
        .count()
}

/// Données assez longues à compresser au niveau maximum pour être interrompues.
fn slow_source(dirs: &Dirs) {
    let mut state = 1u32;
    let data: Vec<u8> = (0..24_000_000)
        .map(|_| {
            state = state.wrapping_mul(1_103_515_245).wrapping_add(12345);
            b'a' + (state >> 28) as u8
        })
        .collect();
    fs::write(Path::new(&dirs.at("src")).join("lent.bin"), data).unwrap();
}

#[test]
fn a_job_follows_the_protocol_from_start_to_finish() {
    let dirs = Dirs::new();
    fs::write(Path::new(&dirs.at("src")).join("é.txt"), "bonjour").unwrap();
    let id = Uuid::new_v4();
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.compress(id, "balanced"));
    let events = worker.until("job_completed");
    assert_eq!(worker.exit_code(), 0);
    assert_eq!(events[0]["type"], "job_started");
    for (i, event) in events.iter().enumerate() {
        assert_eq!(event["protocolVersion"], 1);
        assert_eq!(event["jobId"], id.to_string());
        assert_eq!(event["sequence"], i as u64 + 1);
        if event["type"] == "progress" {
            assert!(event["progress"].as_u64().unwrap() < 100);
        }
    }
    let kinds: Vec<_> = events.iter().map(|e| e["type"].as_str().unwrap()).collect();
    for kind in ["analysis_started", "analysis_completed", "progress"] {
        assert!(kinds.contains(&kind), "{kind}");
    }
    let done = events.last().unwrap();
    assert_eq!(
        (&done["status"], &done["verification"], &done["progress"]),
        (&json!("completed"), &json!("passed"), &json!(100))
    );

    let archive = done["outputPath"].as_str().unwrap().to_string();
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.start(id, "inspect", json!({ "archivePath": archive })));
    let info = worker.until("job_completed").pop().unwrap()["archive"].take();
    assert_eq!(info["format"], "tar.zst");
    assert_eq!(info["rootNodes"][0]["children"][0]["name"], "é.txt");

    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.start(
        id,
        "extract",
        json!({ "archivePath": archive, "destinationPath": dirs.at("out") }),
    ));
    worker.until("job_completed");
    assert_eq!(
        fs::read_to_string(Path::new(&dirs.at("out")).join("src/é.txt")).unwrap(),
        "bonjour"
    );

    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.start(
        id,
        "analyze_sources",
        json!({ "sourcePaths": [dirs.at("src"), dirs.at("absent")] }),
    ));
    let analysis = worker.until("job_completed").pop().unwrap()["analysis"].take();
    assert_eq!(analysis["entries"][0]["fileCount"], 1);
    assert_eq!(analysis["problems"][0]["code"], "SOURCE_NOT_FOUND");
}

#[test]
fn failures_have_a_stable_code_and_exit_status() {
    let dirs = Dirs::new();
    let id = Uuid::new_v4();
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.start(id, "inspect", json!({ "archivePath": dirs.at("absent.zip") })));
    let failed = worker.until("job_failed").pop().unwrap();
    assert_eq!(failed["error"]["code"], "SOURCE_NOT_FOUND");
    assert_eq!(failed["error"]["retryable"], true);
    assert_eq!(worker.exit_code(), 1);

    // Un mot de passe mal typé n'est jamais recopié dans l'erreur.
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.start(
        id,
        "extract",
        json!({ "archivePath": "/a", "destinationPath": "/b", "conflictPolicy": "hunter2" }),
    ));
    let failed = worker.until("job_failed").pop().unwrap();
    assert_eq!(failed["error"]["code"], "INVALID_REQUEST");
    assert!(!failed.to_string().contains("hunter2"));

    for bad in ["n'importe quoi", "{}", r#"{"protocolVersion":9}"#] {
        let mut worker = Worker::spawn(&[]);
        worker.raw(bad);
        assert_eq!(worker.until("error").pop().unwrap()["error"]["code"], "PROTOCOL_ERROR");
        assert_eq!(worker.exit_code(), 2);
    }
    assert_eq!(Worker::spawn(&["--inconnu"]).exit_code(), 2);
}

#[test]
fn cancelling_one_job_does_not_touch_another() {
    let dirs = Dirs::new();
    slow_source(&dirs);
    let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
    let mut first = Worker::spawn(&[]);
    first.send(dirs.compress(a, "maximum"));
    let mut second = Worker::spawn(&[]);
    second.send(dirs.start(
        b,
        "compress",
        json!({
            "format": "zip", "level": "fast", "sourcePaths": [dirs.at("src")],
            "destinationPath": dirs.at("dst"), "archiveName": "b.zip"
        }),
    ));
    first.until("analysis_completed");
    // Une annulation destinée à un autre job est ignorée.
    first.send(json!({ "protocolVersion": 1, "type": "cancel_job", "jobId": b }));
    first.send(json!({ "protocolVersion": 1, "type": "cancel_job", "jobId": a }));
    let asked = Instant::now();
    first.until("job_cancelled");
    assert!(asked.elapsed() < Duration::from_secs(5));
    assert_eq!(first.exit_code(), 3);
    second.until("job_completed");
    assert_eq!(second.exit_code(), 0);
    assert_eq!(hidden_files(&dirs.at("dst")), 0);
    let left: Vec<_> = fs::read_dir(dirs.at("dst"))
        .unwrap()
        .flatten()
        .map(|e| e.file_name())
        .collect();
    assert_eq!(left, ["b.zip"]);
}

#[test]
fn losing_the_parent_cancels_cleanly() {
    let dirs = Dirs::new();
    slow_source(&dirs);
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.compress(Uuid::new_v4(), "maximum"));
    worker.until("analysis_completed");
    drop(worker.stdin.take());
    assert_eq!(worker.exit_code(), 3);
    assert_eq!(fs::read_dir(dirs.at("dst")).unwrap().count(), 0);
}

#[test]
fn a_killed_worker_is_recovered_by_the_service() {
    let dirs = Dirs::new();
    slow_source(&dirs);
    let id = Uuid::new_v4();
    let mut worker = Worker::spawn(&[]);
    worker.send(dirs.compress(id, "maximum"));
    loop {
        if worker.next()["phase"] == "compressing" {
            break;
        }
    }
    worker.child.kill().unwrap();
    worker.child.wait().unwrap();
    assert_eq!(
        hidden_files(&dirs.at("dst")),
        1,
        "le partiel existe après un arrêt brutal"
    );
    fs::write(Path::new(&dirs.at("dst")).join("perso.txt"), "x").unwrap();

    let data = dirs.at("data");
    let mut service = Worker::spawn(&["--service", "--data-dir", &data]);
    let mut call = |id: u64, kind: &str, payload: Value| {
        let mut message = json!({ "protocolVersion": 1, "requestId": id, "type": kind });
        if !payload.is_null() {
            message["payload"] = payload;
        }
        service.send(message);
        let answer = service.next();
        assert_eq!(answer["requestId"], id, "{answer}");
        assert_eq!(answer["ok"], true, "{answer}");
        answer["result"].clone()
    };
    let clean = |active: Value| json!({ "tempDirectory": dirs.at("tmp"), "activeJobs": active });
    let report = call(1, "clean_temporary", clean(json!([id])));
    assert_eq!(report["deletedCount"], 0, "un job actif est épargné");
    let report = call(2, "clean_temporary", clean(json!([])));
    assert_eq!(report["deletedCount"], 1);
    assert_eq!(hidden_files(&dirs.at("dst")), 0);
    assert!(Path::new(&dirs.at("dst")).join("perso.txt").exists());

    assert!(call(3, "get_settings", Value::Null).is_null());
    call(4, "save_settings", json!({ "theme": "dark" }));
    assert_eq!(call(5, "get_settings", Value::Null)["theme"], "dark");
    call(
        6,
        "save_history",
        json!({ "id": "h1", "type": "compress", "status": "processing", "password": "hunter2" }),
    );
    assert_eq!(call(7, "mark_interrupted", Value::Null), 1);
    let history = call(8, "list_history", Value::Null);
    assert_eq!(history[0]["status"], "interrupted");
    assert!(!history.to_string().contains("hunter2"));
    call(9, "delete_history", json!("h1"));
    call(10, "clear_history", Value::Null);
    assert_eq!(call(11, "capabilities", Value::Null)["formats"]["rar"]["create"], false);

    service.raw("{\"protocolVersion\":1,\"requestId\":12,\"type\":\"rm\"}");
    let answer = service.next();
    assert_eq!(answer["ok"], false);
    drop(service.stdin.take());
    assert_eq!(service.exit_code(), 0);
}
