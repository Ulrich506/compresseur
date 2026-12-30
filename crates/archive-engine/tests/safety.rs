//! Conflits, archives hostiles et environnements dégradés (9.1 à 9.3, 14.4).

mod common;

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use archive_domain::{ArchiveError, ArchiveFormat, ConflictPolicy, ErrorCode, Verification};
use common::*;

fn zip_with(path: &Path, entries: &[(&str, &[u8])]) {
    let mut writer = zip::ZipWriter::new(fs::File::create(path).unwrap());
    let options = zip::write::SimpleFileOptions::default();
    for (name, data) in entries {
        writer.start_file(*name, options).unwrap();
        writer.write_all(data).unwrap();
    }
    writer.finish().unwrap();
}

/// En-tête TAR brut : la bibliothèque refuse elle-même d'écrire `..`.
fn tar_entry(name: &str, kind: tar::EntryType, link: &str, data: &[u8]) -> Vec<u8> {
    let mut header = tar::Header::new_gnu();
    header.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
    header.as_old_mut().linkname[..link.len()].copy_from_slice(link.as_bytes());
    header.set_entry_type(kind);
    header.set_mode(0o644);
    header.set_size(data.len() as u64);
    header.set_cksum();
    let mut raw = header.as_bytes().to_vec();
    raw.extend_from_slice(data);
    raw.resize(raw.len().div_ceil(512) * 512, 0);
    raw
}

fn targz(path: &Path, entries: &[Vec<u8>]) {
    let mut encoder = flate2::write::GzEncoder::new(fs::File::create(path).unwrap(), flate2::Compression::fast());
    for entry in entries {
        encoder.write_all(entry).unwrap();
    }
    encoder.write_all(&[0; 1024]).unwrap();
    encoder.finish().unwrap();
}

fn refused(bench: &Bench, archive: &Path) -> ArchiveError {
    let out = bench.dst.join("o");
    let error = bench
        .extract(&bench.extraction(archive, &out))
        .expect_err("aurait dû être refusé");
    assert_eq!(fs::read_dir(&out).unwrap().count(), 0, "rien ne doit être publié");
    bench.assert_clean(&out);
    error
}

const HOSTILE: [&str; 9] = [
    "../evasion",
    "a/../../evasion",
    "/tmp/evasion",
    "..\\evasion",
    "a\\..\\..\\evasion",
    "C:\\evasion",
    "\\\\serveur\\partage\\x",
    "a/..\\../evasion",
    "c:/evasion",
];

#[test]
fn hostile_paths_are_refused_in_zip_and_tar() {
    let bench = Bench::new();
    for (i, name) in HOSTILE.iter().enumerate() {
        let archive = bench.src.join(format!("{i}.zip"));
        zip_with(&archive, &[("bon.txt", b"ok"), (name, b"mal")]);
        assert_eq!(refused(&bench, &archive).code, ErrorCode::UnsafePath, "zip {name}");
        assert_eq!(bench.inspect(&archive).unwrap_err().code, ErrorCode::UnsafePath);
        let archive = bench.src.join(format!("{i}.tar.gz"));
        targz(&archive, &[tar_entry(name, tar::EntryType::Regular, "", b"mal")]);
        assert_eq!(refused(&bench, &archive).code, ErrorCode::UnsafePath, "tar {name}");
    }
    assert!(!bench.dst.join("evasion").exists() && !Path::new("/tmp/evasion").exists());
}

#[cfg(unix)]
#[test]
fn links_leaving_the_destination_are_not_created() {
    let bench = Bench::new();
    let archive = bench.src.join("a.tar.gz");
    let link = |name, target| tar_entry(name, tar::EntryType::Symlink, target, b"");
    targz(
        &archive,
        &[
            tar_entry("ok.txt", tar::EntryType::Regular, "", b"ok"),
            link("abs", "/etc/passwd"),
            link("d/haut", "../../x"),
            link("bon", "ok.txt"),
            tar_entry("dur", tar::EntryType::Link, "ok.txt", b""),
            tar_entry("fifo", tar::EntryType::Fifo, "", b""),
        ],
    );
    let out = bench.dst.join("liens");
    bench.extract(&bench.extraction(&archive, &out)).unwrap();
    let found: Vec<_> = snapshot(&out).into_keys().collect();
    assert_eq!(found, ["bon", "dur", "ok.txt"]);
    assert_eq!(bench.warnings().len(), 3);

    // Écriture à travers un lien fourni par l'archive elle-même.
    targz(
        &archive,
        &[
            link("piege", "."),
            tar_entry("piege/x", tar::EntryType::Regular, "", b"mal"),
        ],
    );
    assert_eq!(refused(&bench, &archive).code, ErrorCode::DuplicateEntry);
    // Lien physique vers l'extérieur.
    targz(&archive, &[tar_entry("x", tar::EntryType::Link, "/etc/hostname", b"")]);
    assert_eq!(refused(&bench, &archive).code, ErrorCode::UnsafePath);
}

#[cfg(unix)]
#[test]
fn existing_symlink_in_destination_is_never_followed() {
    for policy in [ConflictPolicy::Rename, ConflictPolicy::Skip, ConflictPolicy::Overwrite] {
        let bench = Bench::new();
        let outside = bench.src.join("dehors");
        fs::create_dir(&outside).unwrap();
        fs::write(bench.src.join("cible.txt"), "original").unwrap();
        let archive = bench.src.join("a.zip");
        zip_with(&archive, &[("piege/x.txt", b"mal"), ("f.txt", b"mal")]);
        let out = bench.dst.join("o");
        let mut request = bench.extraction(&archive, &out);
        request.conflict_policy = policy;
        std::os::unix::fs::symlink(&outside, out.join("piege")).unwrap();
        std::os::unix::fs::symlink(bench.src.join("cible.txt"), out.join("f.txt")).unwrap();
        bench.extract(&request).unwrap();
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 0, "{policy:?}");
        assert_eq!(fs::read_to_string(bench.src.join("cible.txt")).unwrap(), "original");
    }
}

#[test]
fn conflict_policies_are_applied() {
    let bench = Bench::new();
    let archive = bench.src.join("a.zip");
    zip_with(
        &archive,
        &[("d/a.txt", b"neuf"), ("d/b.txt", b"neuf"), ("c.tar.gz", b"neuf")],
    );
    let prepare = |name: &str, policy| {
        let out = bench.dst.join(name);
        fs::create_dir_all(out.join("d")).unwrap();
        fs::write(out.join("d/a.txt"), "ancien").unwrap();
        fs::write(out.join("c.tar.gz"), "ancien").unwrap();
        let mut request = bench.extraction(&archive, &out);
        request.conflict_policy = policy;
        (bench.extract(&request).unwrap(), out)
    };
    let read = |out: &Path, name: &str| fs::read_to_string(out.join(name)).unwrap();

    let (done, out) = prepare("renommer", ConflictPolicy::Rename);
    assert_eq!(
        (done.renamed_count, done.skipped_count, done.overwritten_count),
        (2, 0, 0)
    );
    assert_eq!(
        (read(&out, "d/a.txt"), read(&out, "d/a-2.txt")),
        ("ancien".into(), "neuf".into())
    );
    assert_eq!(
        (read(&out, "d/b.txt"), read(&out, "c-2.tar.gz")),
        ("neuf".into(), "neuf".into())
    );

    let (done, out) = prepare("ignorer", ConflictPolicy::Skip);
    assert_eq!((done.renamed_count, done.skipped_count), (0, 2));
    assert_eq!(
        (read(&out, "d/a.txt"), read(&out, "d/b.txt")),
        ("ancien".into(), "neuf".into())
    );

    let (done, out) = prepare("remplacer", ConflictPolicy::Overwrite);
    assert_eq!(done.overwritten_count, 2);
    assert_eq!(
        (read(&out, "d/a.txt"), read(&out, "c.tar.gz")),
        ("neuf".into(), "neuf".into())
    );
    assert_eq!(fs::read_dir(out.join("d")).unwrap().count(), 2);
}

#[test]
fn a_folder_is_never_replaced_by_a_file() {
    let bench = Bench::new();
    let archive = bench.src.join("a.zip");
    zip_with(&archive, &[("x", b"fichier")]);
    let out = bench.dst.join("o");
    fs::create_dir_all(out.join("x")).unwrap();
    fs::write(out.join("x/precieux"), "1").unwrap();
    let mut request = bench.extraction(&archive, &out);
    request.conflict_policy = ConflictPolicy::Overwrite;
    bench.extract(&request).unwrap();
    assert!(out.join("x/precieux").exists());
    assert_eq!(fs::read_to_string(out.join("x-2")).unwrap(), "fichier");
}

#[test]
fn existing_archive_is_never_overwritten() {
    let bench = Bench::new();
    fs::write(bench.src.join("a"), "1").unwrap();
    fs::write(bench.dst.join("archive.zip"), "précieux").unwrap();
    let error = bench
        .compress(&bench.request(ArchiveFormat::Zip, &[&bench.src.join("a")]))
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::FileExists);
    assert_eq!(fs::read_to_string(bench.dst.join("archive.zip")).unwrap(), "précieux");
}

#[test]
fn duplicate_entries_are_refused() {
    let bench = Bench::new();
    let archive = bench.src.join("a.tar.gz");
    let file = |name| tar_entry(name, tar::EntryType::Regular, "", b"1");
    targz(&archive, &[file("a"), file("./a")]);
    assert_eq!(refused(&bench, &archive).code, ErrorCode::DuplicateEntry);
    assert!(bench.inspect(&archive).unwrap().warnings[0].contains("double"));
    targz(&archive, &[file("a"), file("a/b")]);
    assert_eq!(refused(&bench, &archive).code, ErrorCode::DuplicateEntry);
}

#[test]
fn case_collisions_and_reserved_names_are_announced() {
    let bench = Bench::new();
    let archive = bench.src.join("a.zip");
    zip_with(&archive, &[("Lisez.txt", b"1"), ("lisez.txt", b"2")]);
    assert!(bench.inspect(&archive).unwrap().warnings[0].contains("casse"));
    zip_with(&archive, &[("Lisez.txt", b"1"), ("lisez.txt", b"2"), ("nul.txt", b"3")]);
    #[cfg(windows)]
    {
        // Les deux premiers fichiers n'en feraient qu'un sur ce système.
        assert_eq!(refused(&bench, &archive).code, ErrorCode::DuplicateEntry);
        // « nul.txt » désigne un périphérique : l'archive est refusée.
        zip_with(&archive, &[("nul.txt", b"3")]);
        assert_eq!(bench.inspect(&archive).unwrap_err().code, ErrorCode::UnsafePath);
        assert_eq!(refused(&bench, &archive).code, ErrorCode::UnsafePath);
    }
    #[cfg(not(windows))]
    assert!(bench
        .inspect(&archive)
        .unwrap()
        .warnings
        .iter()
        .any(|w| w.contains("Windows")));
    #[cfg(target_os = "linux")]
    {
        let out = bench.dst.join("o");
        assert_eq!(bench.extract(&bench.extraction(&archive, &out)).unwrap().file_count, 3);
    }
}

#[test]
fn bombs_are_stopped_during_real_extraction() {
    let bench = Bench::new();
    let zeros = vec![0u8; 8 * 1024 * 1024];
    let mut archives: Vec<PathBuf> = Vec::new();
    for format in CREATABLE {
        fs::write(bench.src.join("zeros"), &zeros).unwrap();
        archives.push(
            bench
                .compress(&bench.request(format, &[&bench.src.join("zeros")]))
                .unwrap()
                .output_path
                .into(),
        );
    }
    let out = bench.dst.join("o");
    for archive in &archives {
        let check = |change: &dyn Fn(&mut archive_domain::Limits)| {
            let mut request = bench.extraction(archive, &out);
            change(&mut request.limits);
            let error = bench.extract(&request).unwrap_err();
            assert_eq!(fs::read_dir(&out).unwrap().count(), 0);
            error.code
        };
        assert_eq!(check(&|l| l.max_total_bytes = 1_000_000), ErrorCode::LimitExceeded);
        assert_eq!(check(&|l| l.max_entry_bytes = 1_000_000), ErrorCode::LimitExceeded);
        assert_eq!(
            check(&|l| {
                l.ratio_floor_bytes = 1_000_000;
                l.max_ratio = 50
            }),
            ErrorCode::LimitExceeded
        );
        // Un seuil ne peut pas être désactivé en silence.
        assert_eq!(check(&|l| l.max_total_bytes = 0), ErrorCode::InvalidRequest);
    }
    let many = bench.src.join("many.zip");
    let names: Vec<String> = (0..200).map(|i| format!("f{i}")).collect();
    zip_with(&many, &names.iter().map(|n| (n.as_str(), &b""[..])).collect::<Vec<_>>());
    let mut request = bench.extraction(&many, &out);
    request.limits.max_entries = 100;
    assert_eq!(bench.extract(&request).unwrap_err().code, ErrorCode::LimitExceeded);
}

#[test]
fn oversized_tar_metadata_is_refused() {
    let bench = Bench::new();
    let archive = bench.src.join("a.tar.gz");
    let long = vec![b'a'; 20 * 1024 * 1024];
    targz(
        &archive,
        &[
            tar_entry("././@LongLink", tar::EntryType::GNULongName, "", &long),
            tar_entry("x", tar::EntryType::Regular, "", b"1"),
        ],
    );
    assert_eq!(refused(&bench, &archive).code, ErrorCode::LimitExceeded);
}

#[test]
fn announced_size_lies_are_detected() {
    let bench = Bench::new();
    let archive = bench.src.join("a.zip");
    zip_with(&archive, &[("a", &noise(50_000))]);
    let mut raw = fs::read(&archive).unwrap();
    let at = raw.windows(4).rposition(|w| w == b"PK\x01\x02").unwrap();
    raw[at + 24..at + 28].copy_from_slice(&10u32.to_le_bytes());
    fs::write(&archive, raw).unwrap();
    assert_eq!(refused(&bench, &archive).code, ErrorCode::CorruptedArchive);
}

#[test]
fn damaged_and_truncated_archives_are_never_reported_as_valid() {
    for format in CREATABLE {
        let bench = Bench::new();
        fs::write(bench.src.join("a"), noise(400_000)).unwrap();
        fs::write(bench.src.join("b"), "texte".repeat(1000)).unwrap();
        let made = bench
            .compress(&bench.request(format, &[&bench.src.join("a"), &bench.src.join("b")]))
            .unwrap();
        let good = fs::read(&made.output_path).unwrap();
        let broken = bench.src.join("casse");
        let mut damaged = good.clone();
        damaged[good.len() / 2] ^= 0xFF;
        let mut trailer = good.clone();
        // Somme de contrôle finale du flux (CRC32 gzip, XXH64 zstd).
        let last = good.len() - if format == ArchiveFormat::TarGz { 6 } else { 2 };
        trailer[last] ^= 0xFF;
        let mut cases = vec![
            damaged,
            good[..good.len() - 5].to_vec(),
            good[..good.len() / 3].to_vec(),
        ];
        if matches!(format, ArchiveFormat::TarGz | ArchiveFormat::TarZst) {
            cases.push(trailer);
        }
        for (i, case) in cases.into_iter().enumerate() {
            fs::write(&broken, case).unwrap();
            let code = refused(&bench, &broken).code;
            assert_eq!(code, ErrorCode::CorruptedArchive, "{format:?} cas {i}");
        }
    }
}

#[test]
fn missing_zstd_checksum_is_not_presented_as_verified() {
    let bench = Bench::new();
    let archive = bench.src.join("a.tar.zst");
    let mut encoder = zstd::Encoder::new(fs::File::create(&archive).unwrap(), 1).unwrap();
    encoder
        .write_all(&tar_entry("x", tar::EntryType::Regular, "", b"1"))
        .unwrap();
    encoder.write_all(&[0; 1024]).unwrap();
    encoder.finish().unwrap();
    let out = bench.dst.join("o");
    let done = bench.extract(&bench.extraction(&archive, &out)).unwrap();
    assert_eq!(done.verification, Verification::StructureOnly);
}

#[test]
fn format_is_detected_from_content() {
    let bench = Bench::new();
    let fake = bench.src.join("image.png");
    zip_with(&fake, &[("a", b"1")]);
    assert_eq!(bench.inspect(&fake).unwrap().format, ArchiveFormat::Zip);
    fs::write(bench.src.join("faux.zip"), "pas une archive").unwrap();
    assert_eq!(
        bench.inspect(&bench.src.join("faux.zip")).unwrap_err().code,
        ErrorCode::UnsupportedFormat
    );
    fs::write(bench.src.join("vide.zip"), "").unwrap();
    assert_eq!(
        bench.inspect(&bench.src.join("vide.zip")).unwrap_err().code,
        ErrorCode::UnsupportedFormat
    );
    let gz = bench.src.join("texte.gz");
    let mut encoder = flate2::write::GzEncoder::new(fs::File::create(&gz).unwrap(), flate2::Compression::fast());
    encoder.write_all(&[b'a'; 5000]).unwrap();
    encoder.finish().unwrap();
    assert_eq!(bench.inspect(&gz).unwrap_err().code, ErrorCode::CorruptedArchive);
}

#[cfg(unix)]
#[test]
fn permission_problems_are_explained() {
    use std::os::unix::fs::PermissionsExt;
    let bench = Bench::new();
    fs::write(bench.src.join("a"), "1").unwrap();
    fs::set_permissions(&bench.dst, fs::Permissions::from_mode(0o555)).unwrap();
    let result = bench.compress(&bench.request(ArchiveFormat::Zip, &[&bench.src.join("a")]));
    fs::set_permissions(&bench.dst, fs::Permissions::from_mode(0o755)).unwrap();
    // Sans objet pour root, qui ignore les droits.
    if let Err(error) = result {
        assert_eq!(error.code, ErrorCode::PermissionDenied);
    }
    let dir = bench.src.join("prive");
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("x"), "1").unwrap();
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o000)).unwrap();
    let _ = bench.compress(&bench.request(ArchiveFormat::TarGz, &[&dir, &bench.src.join("a")]));
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(bench.warnings().iter().any(|w| w.contains("inaccessible")));
}

/// Un vrai disque plein : `/dev/shm` ou autre montage ne se prête pas au test
/// sans privilèges, la limite de taille de fichier du processus produit la même
/// erreur d'écriture (voir aussi le test du worker).
#[test]
fn insufficient_space_is_refused_before_writing() {
    let bench = Bench::new();
    let archive = bench.src.join("a.zip");
    zip_with(&archive, &[("a", b"1")]);
    let out = bench.dst.join("o");
    let mut request = bench.extraction(&archive, &out);
    request.expected_bytes = Some(u64::MAX / 2);
    assert_eq!(bench.extract(&request).unwrap_err().code, ErrorCode::DiskFull);
}

#[test]
fn a_source_that_shrinks_is_detected() {
    use archive_engine::{compress, JobContext, JobEvent};
    for format in CREATABLE {
        let bench = Bench::new();
        let victim = bench.src.join("journal.log");
        fs::write(&victim, noise(300_000)).unwrap();
        let request = bench.request(format, &[&victim]);
        // Le fichier est tronqué entre l'analyse et la lecture.
        let sink = |event| {
            if matches!(event, JobEvent::AnalysisCompleted { .. }) {
                fs::write(&victim, "court").unwrap();
            }
        };
        let ctx = JobContext::new(uuid::Uuid::new_v4(), bench.tmp.clone(), &bench.cancel, &sink);
        assert_eq!(
            compress(&request, &ctx).unwrap_err().code,
            ErrorCode::SourceChanged,
            "{format:?}"
        );
        bench.assert_clean(&bench.dst);
        assert_eq!(fs::read_dir(&bench.dst).unwrap().count(), 0);
    }
}
