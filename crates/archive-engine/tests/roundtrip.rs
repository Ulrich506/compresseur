//! Création, inspection, extraction et vérification réelles de chaque format.

mod common;

use std::fs;
#[cfg(unix)]
use std::process::Command;
use std::sync::atomic::Ordering;

use archive_domain::{ArchiveFormat, CompressionLevel, ErrorCode, NodeKind, Verification};
use archive_engine::JobEvent;
use common::*;

#[test]
fn every_format_restores_an_identical_tree() {
    for format in CREATABLE {
        for level in [
            CompressionLevel::Fast,
            CompressionLevel::Balanced,
            CompressionLevel::Maximum,
        ] {
            let bench = Bench::new();
            let root = sample_project(&bench.src);
            let before = snapshot(&bench.src);
            let mut request = bench.request(format, &[&root]);
            request.level = level;
            request.parallel = level == CompressionLevel::Fast;
            let made = bench
                .compress(&request)
                .unwrap_or_else(|e| panic!("{format:?} {level:?} : {e}"));
            assert_eq!(made.verification, Verification::Passed);
            assert!(bench.warnings().is_empty(), "{:?}", bench.warnings());
            bench.assert_clean(&bench.dst);

            let archive = std::path::Path::new(&made.output_path);
            let info = bench.inspect(archive).unwrap();
            assert_eq!(info.format, format);
            assert_eq!(
                (info.file_count, info.folder_count),
                (made.file_count, made.folder_count),
                "{format:?}"
            );
            assert_eq!(info.uncompressed_bytes, made.original_bytes);
            assert_eq!(info.size_bytes, made.final_bytes);
            assert_eq!(info.root_nodes.len(), 1);

            let out = bench.dst.join("sortie");
            let done = bench.extract(&bench.extraction(archive, &out)).unwrap();
            assert_eq!(done.verification, Verification::Passed);
            assert_eq!(done.output_path, out.join("Projet été").to_string_lossy());
            assert_same(&snapshot(&out), &before, &format!("{format:?} {level:?}"));
            bench.assert_clean(&out);
            // Les originaux sont intacts.
            assert_same(&snapshot(&bench.src), &before, "originaux");
        }
    }
}

#[test]
fn several_sources_keep_their_own_roots() {
    for format in CREATABLE {
        let bench = Bench::new();
        for (dir, text) in [("x/docs", "un"), ("y/docs", "deux")] {
            fs::create_dir_all(bench.src.join(dir)).unwrap();
            fs::write(bench.src.join(dir).join("a.txt"), text).unwrap();
        }
        fs::write(bench.src.join("seul.txt"), "trois").unwrap();
        let request = bench.request(
            format,
            &[
                &bench.src.join("x/docs"),
                &bench.src.join("y/docs"),
                &bench.src.join("seul.txt"),
            ],
        );
        let made = bench.compress(&request).unwrap();
        assert_eq!(bench.warnings().len(), 1);
        let out = bench.dst.join("o");
        bench
            .extract(&bench.extraction(made.output_path.as_ref(), &out))
            .unwrap();
        assert_eq!(fs::read_to_string(out.join("docs/a.txt")).unwrap(), "un");
        assert_eq!(fs::read_to_string(out.join("docs-2/a.txt")).unwrap(), "deux");
        assert_eq!(fs::read_to_string(out.join("seul.txt")).unwrap(), "trois");
    }
}

#[test]
fn selective_extraction_keeps_parents_and_nothing_else() {
    for format in CREATABLE {
        let bench = Bench::new();
        let root = sample_project(&bench.src);
        let made = bench.compress(&bench.request(format, &[&root])).unwrap();
        let out = bench.dst.join("o");
        let mut request = bench.extraction(made.output_path.as_ref(), &out);
        request.selected_entries = Some(vec!["Projet été/a/b".into(), "Projet été/.env".into()]);
        let done = bench.extract(&request).unwrap();
        assert_eq!(done.file_count, 2, "{format:?}");
        let found: Vec<_> = snapshot(&out).into_keys().collect();
        assert_eq!(
            found,
            [
                "Projet été",
                "Projet été/.env",
                "Projet été/a",
                "Projet été/a/b",
                "Projet été/a/b/c",
                "Projet été/a/b/c/d",
                "Projet été/a/b/c/d/profond.txt"
            ]
        );
    }
}

#[test]
fn encryption_protects_and_wrong_passwords_are_reported() {
    for format in [ArchiveFormat::Zip, ArchiveFormat::SevenZip] {
        let bench = Bench::new();
        let root = sample_project(&bench.src);
        let mut request = bench.request(format, &[&root]);
        request.password = Some("clé très secrète 🔑".to_string().into());
        let made = bench.compress(&request).unwrap_or_else(|e| panic!("{format:?} {e}"));
        let raw = fs::read(&made.output_path).unwrap();
        assert!(!raw.windows(20).any(|w| w == b"module.exports = 1;\n"));

        let archive = made.output_path.as_ref();
        if format == ArchiveFormat::SevenZip {
            // 7Z chiffre aussi les noms.
            assert_eq!(bench.inspect(archive).unwrap_err().code, ErrorCode::PasswordRequired);
        }
        let info = bench.inspect_with(archive, Some("clé très secrète 🔑")).unwrap();
        assert!(info.encrypted);

        let out = bench.dst.join("o");
        let mut extraction = bench.extraction(archive, &out);
        assert_eq!(
            bench.extract(&extraction).unwrap_err().code,
            ErrorCode::PasswordRequired
        );
        extraction.password = Some("mauvais".to_string().into());
        assert_eq!(
            bench.extract(&extraction).unwrap_err().code,
            ErrorCode::WrongPassword,
            "{format:?}"
        );
        assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
        extraction.password = Some("clé très secrète 🔑".to_string().into());
        bench.extract(&extraction).unwrap();
        assert_same(&snapshot(&out), &snapshot(&bench.src), "chiffrement");
    }
}

#[test]
fn volumes_can_be_created_and_read_back() {
    for format in CREATABLE {
        let bench = Bench::new();
        fs::write(bench.src.join("gros.bin"), noise(2_500_000)).unwrap();
        let mut request = bench.request(format, &[&bench.src.join("gros.bin")]);
        request.volume_bytes = Some(1024 * 1024);
        let made = bench.compress(&request).unwrap();
        assert_eq!(made.volume_count, 3, "{format:?}");
        assert!(made.output_path.ends_with(".001"));
        let info = bench.inspect(made.output_path.as_ref()).unwrap();
        assert_eq!((info.volume_count, info.size_bytes), (3, made.final_bytes));
        let out = bench.dst.join("o");
        bench
            .extract(&bench.extraction(made.output_path.as_ref(), &out))
            .unwrap();
        assert_eq!(fs::read(out.join("gros.bin")).unwrap(), noise(2_500_000));
        // Un volume perdu est signalé, jamais passé sous silence.
        fs::remove_file(made.output_path.replace(".001", ".002")).unwrap();
        assert_eq!(
            bench.inspect(made.output_path.as_ref()).unwrap_err().code,
            ErrorCode::VolumeMissing
        );
    }
    // Un seul volume suffit : l'archive garde son nom normal.
    let bench = Bench::new();
    fs::write(bench.src.join("petit"), "x").unwrap();
    let mut request = bench.request(ArchiveFormat::Zip, &[&bench.src.join("petit")]);
    request.volume_bytes = Some(1024 * 1024);
    assert!(bench.compress(&request).unwrap().output_path.ends_with("archive.zip"));
}

#[test]
fn progress_is_ordered_and_below_100() {
    let bench = Bench::new();
    fs::write(bench.src.join("a"), noise(3_000_000)).unwrap();
    bench
        .compress(&bench.request(ArchiveFormat::TarGz, &[&bench.src.join("a")]))
        .unwrap();
    let events = bench.events.borrow();
    let progress: Vec<_> = events
        .iter()
        .filter_map(|e| {
            if let JobEvent::Progress(p) = e {
                Some((p.progress, p.phase))
            } else {
                None
            }
        })
        .collect();
    assert!(progress.windows(2).all(|w| w[0].0 <= w[1].0), "{progress:?}");
    assert_eq!(progress.last().unwrap().0, 99);
}

#[test]
fn cancellation_leaves_nothing_behind() {
    for format in CREATABLE {
        let bench = Bench::new();
        fs::write(bench.src.join("a"), noise(500_000)).unwrap();
        let archive = bench
            .compress(&bench.request(format, &[&bench.src.join("a")]))
            .unwrap()
            .output_path;
        bench.cancel.store(true, Ordering::Relaxed);
        let mut again = bench.request(format, &[&bench.src.join("a")]);
        again.archive_name = format!("autre{}", format.extension());
        assert!(bench.compress(&again).unwrap_err().is_cancelled());
        let out = bench.dst.join("o");
        assert!(bench
            .extract(&bench.extraction(archive.as_ref(), &out))
            .unwrap_err()
            .is_cancelled());
        assert!(bench.inspect(archive.as_ref()).unwrap_err().is_cancelled());
        bench.assert_clean(&bench.dst);
        assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
        assert!(!bench.dst.join(&again.archive_name).exists());
        assert!(bench.src.join("a").exists());
    }
}

#[cfg(unix)]
fn tool(name: &str) -> bool {
    let found = Command::new(name).arg("--help").output().is_ok();
    if !found {
        eprintln!("outil absent, contrôle croisé ignoré : {name}");
    }
    found
}

#[cfg(unix)]
fn sh(dir: &std::path::Path, program: &str, args: &[&str]) {
    let output = Command::new(program).current_dir(dir).args(args).output().unwrap();
    assert!(
        output.status.success(),
        "{program} {args:?} : {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

/// `-snld` autorise les versions récentes à restaurer les liens symboliques ;
/// p7zip 16 ne connaît pas cette option et les restaure sans elle.
#[cfg(unix)]
fn seven_extract(dir: &std::path::Path, program: &str, archive: &str) {
    let recent = Command::new(program)
        .current_dir(dir)
        .args(["x", "-snld", archive])
        .output()
        .unwrap();
    if recent.status.success() {
        return;
    }
    let text = [recent.stdout, recent.stderr].concat();
    let text = String::from_utf8_lossy(&text);
    assert!(text.contains("Incorrect switch"), "{program} x -snld : {text}");
    sh(dir, program, &["x", archive]);
}

/// Sur macOS, p7zip 16 décompose les accents des noms (« e » suivi de l'accent).
/// Le système y voit le même nom : seules les lettres du projet d'essai comptent ici.
#[cfg(unix)]
fn recompose(name: &str) -> String {
    name.replace("e\u{301}", "é").replace("и\u{306}", "й")
}

#[cfg(unix)]
#[test]
fn common_tools_read_our_archives() {
    let seven = ["7zz", "7z"].into_iter().find(|t| tool(t));
    for format in CREATABLE {
        let bench = Bench::new();
        let root = sample_project(&bench.src);
        let made = bench.compress(&bench.request(format, &[&root])).unwrap();
        let out = bench.dst.join("o");
        fs::create_dir(&out).unwrap();
        let path = made.output_path.as_str();
        match format {
            ArchiveFormat::Zip if tool("unzip") => sh(&out, "unzip", &["-q", path]),
            ArchiveFormat::TarGz if tool("tar") => sh(&out, "tar", &["-xzf", path]),
            ArchiveFormat::TarZst if tool("tar") && tool("zstd") => sh(&out, "tar", &["--zstd", "-xf", path]),
            ArchiveFormat::SevenZip if seven.is_some() => seven_extract(&out, seven.unwrap(), path),
            _ => continue,
        }
        let mut expected = snapshot(&bench.src);
        let mut found = snapshot(&out);
        if format == ArchiveFormat::SevenZip {
            // 7-Zip ne restaure pas partout les dates des dossiers.
            expected.retain(|_, v| !v.starts_with("dir"));
            found.retain(|_, v| !v.starts_with("dir"));
            if cfg!(target_os = "macos") {
                found = found.into_iter().map(|(name, v)| (recompose(&name), v)).collect();
            }
        }
        assert_same(&found, &expected, &format!("{format:?}"));
    }
}

#[cfg(unix)]
#[test]
fn archives_from_common_tools_are_read() {
    let seven = ["7zz", "7z"].into_iter().find(|t| tool(t));
    let bench = Bench::new();
    sample_project(&bench.src);
    let expected = snapshot(&bench.src);
    let at = |name: &str| bench.dst.join(name).to_string_lossy().into_owned();
    let mut made = Vec::new();
    if tool("zip") {
        sh(&bench.src, "zip", &["-qry", &at("a.zip"), "Projet été"]);
        made.push("a.zip");
    }
    if tool("tar") {
        sh(&bench.src, "tar", &["-czf", &at("a.tgz"), "./Projet été"]);
        sh(
            &bench.src,
            "tar",
            &["--format=pax", "-czf", &at("pax.tar.gz"), "Projet été"],
        );
        made.extend(["a.tgz", "pax.tar.gz"]);
        if tool("zstd") {
            sh(&bench.src, "tar", &["--zstd", "-cf", &at("a.tar.zst"), "Projet été"]);
            made.push("a.tar.zst");
        }
    }
    if let Some(seven) = seven {
        sh(&bench.src, seven, &["a", "-snl", &at("a.7z"), "Projet été"]);
        sh(
            &bench.src,
            seven,
            &["a", "-snl", "-psecret", "-mhe=on", &at("chiffre.7z"), "Projet été"],
        );
        sh(
            &bench.src,
            seven,
            &["a", "-snl", "-psecret", "-mem=AES256", &at("chiffre.zip"), "Projet été"],
        );
        made.extend(["a.7z", "chiffre.7z", "chiffre.zip"]);
    }
    for name in made {
        let out = bench.dst.join(format!("{name}.d"));
        let mut request = bench.extraction(&bench.dst.join(name), &out);
        if name.starts_with("chiffre") {
            request.password = Some("secret".to_string().into());
        }
        bench.extract(&request).unwrap_or_else(|e| panic!("{name} : {e}"));
        let (mut found, mut expected) = (snapshot(&out), expected.clone());
        if name == "chiffre.zip" {
            // 7-Zip n'y écrit que la date MS-DOS, précise à deux secondes près.
            for text in found
                .values_mut()
                .chain(expected.values_mut())
                .filter(|t| !t.starts_with("link"))
            {
                *text = text
                    .split(' ')
                    .enumerate()
                    .filter(|(i, _)| *i != 2)
                    .map(|(_, p)| p)
                    .collect();
            }
        }
        assert_same(&found, &expected, name);
    }
}

#[test]
fn rar_archives_are_read_only_but_really_read() {
    let bench = Bench::new();
    let fixture = |name: &str| {
        // Un chemin compilé sous Linux n'a pas de lecteur lorsque le test tourne sous Wine.
        std::path::absolute(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/fixtures/rar")
                .join(name),
        )
        .unwrap()
    };
    let info = bench.inspect(&fixture("version.rar")).unwrap();
    assert_eq!(info.format, ArchiveFormat::Rar);
    assert!(!info.capabilities.create);
    assert_eq!(info.root_nodes[0].name, "VERSION");
    assert_eq!(info.root_nodes[0].kind, NodeKind::File);

    let out = bench.dst.join("o");
    bench.extract(&bench.extraction(&fixture("version.rar"), &out)).unwrap();
    assert_eq!(fs::read_to_string(out.join("VERSION")).unwrap(), "unrar-0.4.0");

    // Chiffrée : mot de passe absent, erroné, puis exact.
    let secret = bench.dst.join("s");
    let mut request = bench.extraction(&fixture("crypted.rar"), &secret);
    assert_eq!(bench.extract(&request).unwrap_err().code, ErrorCode::PasswordRequired);
    request.password = Some("mauvais".to_string().into());
    assert_eq!(bench.extract(&request).unwrap_err().code, ErrorCode::WrongPassword);
    request.password = Some("unrar".to_string().into());
    bench.extract(&request).unwrap();
    assert_eq!(
        fs::read_to_string(secret.join(".gitignore")).unwrap(),
        "target\nCargo.lock\n"
    );
    // En-têtes chiffrés.
    assert_eq!(
        bench.inspect(&fixture("comment-hpw-password.rar")).unwrap_err().code,
        ErrorCode::PasswordRequired
    );
    assert!(
        bench
            .inspect_with(&fixture("comment-hpw-password.rar"), Some("password"))
            .unwrap()
            .encrypted
    );

    // Volumes : la suite manque, ou ce n'est pas le premier.
    let volumes = bench.extraction(&fixture("archive.part1.rar"), &bench.dst.join("v"));
    assert_eq!(bench.extract(&volumes).unwrap_err().code, ErrorCode::VolumeMissing);
    assert_eq!(
        bench.inspect(&fixture("100M.part00002.rar")).unwrap_err().code,
        ErrorCode::VolumeMissing
    );

    // Chemin d'archive accentué.
    let accent = bench.src.join("été 日本.rar");
    fs::copy(fixture("version.rar"), &accent).unwrap();
    assert_eq!(bench.inspect(&accent).unwrap().file_count, 1);

    let error = bench
        .compress(&bench.request(ArchiveFormat::Rar, &[&accent]))
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::UnsupportedFormat);
}
