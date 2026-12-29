use archive_domain::{ArchiveFormat, CompressionConfig, format::CompressionLevel};
use archive_formats::{ZipHandler, ArchiveWriter, ArchiveInspector};
use tempfile::tempdir;
use std::io::Cursor;

#[test]
fn zip_create_and_inspect() {
    let dir = tempdir().unwrap();
    let out = dir.path().join("test.zip");
    let mut handler = ZipHandler::new();
    handler.create(&out, &CompressionConfig {
        format: ArchiveFormat::Zip,
        level: CompressionLevel::Balanced,
        source_paths: vec![],
        destination_path: out.to_string_lossy().to_string(),
        archive_name: "test.zip".to_string(),
        preserve_structure: false,
        include_hidden_files: false,
    }).unwrap();
    handler.add_data("hello.txt", Box::new(Cursor::new(b"hello world")), 11).unwrap();
    handler.finish().unwrap();

    let mut h2 = ZipHandler::new();
    let info = h2.quick_inspect(&out).unwrap();
    assert_eq!(info.format, ArchiveFormat::Zip);
    assert_eq!(info.file_count, 1);
    assert_eq!(info.uncompressed_bytes, 11);
}
