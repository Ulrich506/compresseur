//! Validation des chemins internes d'archive, tous considérés comme hostiles (9.1).

use archive_domain::{ArchiveError, ArchiveResult, ErrorCode, Limits};

#[derive(Debug, Clone, Copy)]
pub struct PathRules {
    /// ZIP, 7Z et RAR : `\` sépare des dossiers. TAR sous Unix : `\` est un
    /// caractère de nom ordinaire (mais il ne peut jamais servir à remonter).
    pub backslash_separates: bool,
    /// Applique les interdictions de noms propres à Windows.
    pub windows_names: bool,
}

impl PathRules {
    pub fn for_host(backslash_separates: bool) -> Self {
        Self {
            backslash_separates: backslash_separates || cfg!(windows),
            windows_names: cfg!(windows),
        }
    }
}

fn unsafe_path(raw: &str, why: &str) -> ArchiveError {
    let shown: String = raw.chars().take(200).flat_map(char::escape_debug).collect();
    ArchiveError::new(
        ErrorCode::UnsafePath,
        format!("Chemin dangereux dans l'archive ({why}). L'opération est refusée."),
    )
    .with_details(shown)
}

fn has_drive_prefix(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Normalise un chemin d'entrée en `a/b/c`, sans séparateur final.
///
/// Renvoie une chaîne vide pour la racine (`./`). Refuse tout chemin absolu,
/// avec lecteur, UNC, ou contenant `..` quel que soit le séparateur employé.
pub fn normalize_entry_path(raw: &str, limits: &Limits, rules: PathRules) -> ArchiveResult<String> {
    if raw.contains('\0') {
        return Err(unsafe_path(raw, "caractère nul"));
    }
    if raw.len() > limits.max_path_bytes as usize {
        return Err(Limits::exceeded("nom de chemin trop long"));
    }
    if raw.starts_with(['/', '\\']) {
        return Err(unsafe_path(raw, "chemin absolu"));
    }
    if has_drive_prefix(raw) && (rules.backslash_separates || raw[2..].starts_with(['/', '\\'])) {
        return Err(unsafe_path(raw, "lettre de lecteur"));
    }
    if raw.split(['/', '\\']).any(|part| part == "..") {
        return Err(unsafe_path(raw, "remontée de répertoire"));
    }
    let separators: &[char] = if rules.backslash_separates {
        &['/', '\\']
    } else {
        &['/']
    };
    let mut out = String::with_capacity(raw.len());
    let mut depth = 0u32;
    for part in raw.split(separators).filter(|p| !p.is_empty() && *p != ".") {
        if rules.windows_names {
            if let Some(why) = windows_issue(part) {
                return Err(unsafe_path(raw, why));
            }
        }
        depth += 1;
        if depth > limits.max_depth {
            return Err(Limits::exceeded("arborescence trop profonde"));
        }
        if !out.is_empty() {
            out.push('/');
        }
        out.push_str(part);
    }
    Ok(out)
}

/// Raison pour laquelle Windows refuserait ou détournerait ce nom.
pub fn windows_issue(name: &str) -> Option<&'static str> {
    if name.ends_with(['.', ' ']) {
        return Some("nom terminé par un point ou une espace");
    }
    if name
        .chars()
        .any(|c| (c as u32) < 32 || matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\'))
    {
        return Some("caractère interdit sous Windows");
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let numbered = |prefix: &str| {
        stem.strip_prefix(prefix)
            .is_some_and(|n| matches!(n, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"))
    };
    let reserved = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || numbered("COM")
        || numbered("LPT");
    reserved.then_some("nom réservé sous Windows")
}

/// Vrai si le lien `link_path -> target` reste dans la destination.
///
/// Les remontées ne sont admises qu'en tête : `d/x/../..` pourrait sortir si
/// `x` était lui-même un lien, ce qu'une analyse lexicale ne voit pas.
pub fn safe_link_target(link_path: &str, target: &str) -> bool {
    if target.is_empty()
        || target.contains('\0')
        || target.starts_with(['/', '\\'])
        || has_drive_prefix(target)
    {
        return false;
    }
    let parent_depth = link_path.matches('/').count();
    let mut ups = 0usize;
    let mut descended = false;
    for part in target.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." if descended => return false,
            ".." => ups += 1,
            _ => descended = true,
        }
    }
    ups <= parent_depth
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNIX: PathRules = PathRules {
        backslash_separates: false,
        windows_names: false,
    };
    const ZIP: PathRules = PathRules {
        backslash_separates: true,
        windows_names: false,
    };
    const WINDOWS: PathRules = PathRules {
        backslash_separates: true,
        windows_names: true,
    };

    fn norm(raw: &str, rules: PathRules) -> ArchiveResult<String> {
        normalize_entry_path(raw, &Limits::default(), rules)
    }

    #[test]
    fn ordinary_paths_are_normalized() {
        assert_eq!(norm("a/b/c.txt", ZIP).unwrap(), "a/b/c.txt");
        assert_eq!(norm("./a//b/", ZIP).unwrap(), "a/b");
        assert_eq!(norm("dossier\\été.txt", ZIP).unwrap(), "dossier/été.txt");
        assert_eq!(norm("unit\\x2d.mount", UNIX).unwrap(), "unit\\x2d.mount");
        assert_eq!(norm("./", ZIP).unwrap(), "");
        assert_eq!(norm("..hidden/...", UNIX).unwrap(), "..hidden/...");
    }

    #[test]
    fn traversal_is_refused_with_every_separator() {
        for raw in ["../x", "a/../../x", "a/..", "..\\x", "a\\..\\..\\x", "a/..\\../x", ".."] {
            for rules in [UNIX, ZIP, WINDOWS] {
                assert_eq!(norm(raw, rules).unwrap_err().code, ErrorCode::UnsafePath, "{raw}");
            }
        }
    }

    #[test]
    fn absolute_drive_and_unc_are_refused() {
        for raw in ["/etc/passwd", "\\\\srv\\share\\x", "\\x", "C:\\x", "c:/x", "//srv/x", "C:x"] {
            assert_eq!(norm(raw, ZIP).unwrap_err().code, ErrorCode::UnsafePath, "{raw}");
        }
        assert!(norm("C:\\x", UNIX).is_err());
        assert!(norm("a\0b", UNIX).is_err());
    }

    #[test]
    fn windows_reserved_names() {
        for name in ["CON", "nul.txt", "com1", "LPT9.log", "a.", "b ", "f:stream", "AUX .txt"] {
            assert!(windows_issue(name).is_some(), "{name}");
            assert!(norm(name, WINDOWS).is_err(), "{name}");
        }
        for name in ["console", "com", "com10", "nulle.txt", ".git"] {
            assert!(windows_issue(name).is_none(), "{name}");
        }
        assert!(norm("nul.txt", UNIX).is_ok());
    }

    #[test]
    fn depth_and_length_are_limited() {
        assert_eq!(
            norm(&"a/".repeat(300), ZIP).unwrap_err().code,
            ErrorCode::LimitExceeded
        );
        assert_eq!(
            norm(&"a".repeat(5000), ZIP).unwrap_err().code,
            ErrorCode::LimitExceeded
        );
    }

    #[test]
    fn link_targets() {
        assert!(safe_link_target("a/b/link", "../c"));
        assert!(safe_link_target("link", "dossier/fichier"));
        assert!(!safe_link_target("link", "../c"));
        assert!(!safe_link_target("a/link", "../../c"));
        assert!(!safe_link_target("a/link", "/etc/passwd"));
        assert!(!safe_link_target("a/link", "C:\\x"));
        // Remontée masquée derrière un autre lien.
        assert!(!safe_link_target("link", "d/x/../../z"));
    }
}
