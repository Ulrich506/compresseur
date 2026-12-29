/// Sépare le nom de son extension, en gardant `.tar.*` d'un seul tenant.
pub fn split_extension(name: &str) -> (&str, &str) {
    let lower = name.to_ascii_lowercase();
    for double in [".tar.gz", ".tar.zst", ".tar.xz", ".tar.bz2"] {
        if lower.ends_with(double) && name.len() > double.len() {
            return name.split_at(name.len() - double.len());
        }
    }
    match name.rfind('.') {
        Some(index) if index > 0 => name.split_at(index),
        _ => (name, ""),
    }
}

/// `rapport.pdf` devient `rapport-2.pdf`, `dossier.v1` devient `dossier.v1-2`.
pub fn numbered_name(name: &str, number: u32, is_dir: bool) -> String {
    if is_dir {
        return format!("{name}-{number}");
    }
    let (stem, extension) = split_extension(name);
    format!("{stem}-{number}{extension}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbering_keeps_the_extension() {
        assert_eq!(numbered_name("rapport.pdf", 2, false), "rapport-2.pdf");
        assert_eq!(numbered_name("a.tar.gz", 3, false), "a-3.tar.gz");
        assert_eq!(numbered_name(".env", 2, false), ".env-2");
        assert_eq!(numbered_name("LICENSE", 2, false), "LICENSE-2");
        assert_eq!(numbered_name("v1.2", 2, true), "v1.2-2");
    }
}
