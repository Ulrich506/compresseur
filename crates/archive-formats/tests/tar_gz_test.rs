use archive_domain::{ArchiveFormat, CompressionConfig, format::CompressionLevel};
use archive_formats::{TarGzHandler, ArchiveWriter, ArchiveInspector, ArchiveReader, FormatHandler};
use tempfile::tempdir;
use std::io::Cursor;

#[test]
fn tar_gz_create_inspect_verify() {
    let dir = tempdir().unwrap();
    let out = dir.path().join("test.tar.gz");
    let mut handler = TarGzHandler::new();
    handler.create(&out, &CompressionConfig {
        format: ArchiveFormat::TarGz,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: out.to_string_lossy().to_string(),
        archive_name: "test.tar.gz".to_string(),
        preserve_structure: false,
        include_hidden_files: false,
    }).unwrap();
    handler.add_data("hello.txt", Box::new(Cursor::new(b"hello tar gz")), 12).unwrap();
    handler.add_directory("subdir").unwrap();
    handler.finish().unwrap();

    let mut h2 = TarGzHandler::new();
    h2.open(&out).unwrap();
    let info = h2.inspect().unwrap();
    assert_eq!(info.format, ArchiveFormat::TarGz);
    assert!(info.file_count >= 1);
    assert!(info.folder_count >= 1);
    let verify = h2.verify().unwrap();
    assert_eq!(verify, archive_domain::job::VerificationResult::Passed);
}
