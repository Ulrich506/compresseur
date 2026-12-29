use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ArchiveFormat {
    #[serde(rename = "zip")]
    Zip,
    #[serde(rename = "tar.zst")]
    TarZst,
    #[serde(rename = "tar.gz")]
    TarGz,
    #[serde(rename = "7z")]
    SevenZip,
    #[serde(rename = "rar")]
    Rar,
}

/// Capacités réelles d'un format. Une capacité n'est à `true` que si elle est
/// couverte par des tests.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatCapabilities {
    pub create: bool,
    pub inspect: bool,
    pub extract: bool,
    pub verify: bool,
    /// Création d'archives chiffrées (AES-256).
    pub encrypt: bool,
    /// Lecture d'archives chiffrées.
    pub decrypt: bool,
    /// Index du contenu disponible sans lire tout le flux.
    pub indexed: bool,
    /// Compression multi-cœurs disponible.
    pub parallel: bool,
}

impl ArchiveFormat {
    pub const ALL: [Self; 5] = [
        Self::Zip,
        Self::TarZst,
        Self::TarGz,
        Self::SevenZip,
        Self::Rar,
    ];

    pub fn id(self) -> &'static str {
        match self {
            Self::Zip => "zip",
            Self::TarZst => "tar.zst",
            Self::TarGz => "tar.gz",
            Self::SevenZip => "7z",
            Self::Rar => "rar",
        }
    }

    /// Extension, point compris.
    pub fn extension(self) -> &'static str {
        match self {
            Self::Zip => ".zip",
            Self::TarZst => ".tar.zst",
            Self::TarGz => ".tar.gz",
            Self::SevenZip => ".7z",
            Self::Rar => ".rar",
        }
    }

    /// Identifie le format à partir des premiers octets, jamais de l'extension.
    pub fn from_magic(head: &[u8]) -> Option<Self> {
        if head.starts_with(b"PK\x03\x04")
            || head.starts_with(b"PK\x05\x06")
            || head.starts_with(b"PK\x07\x08")
        {
            Some(Self::Zip)
        } else if head.starts_with(&[0x28, 0xB5, 0x2F, 0xFD])
            || (head.len() >= 4 && head[0] & 0xF0 == 0x50 && head[1..4] == [0x2A, 0x4D, 0x18])
        {
            Some(Self::TarZst)
        } else if head.starts_with(&[0x1F, 0x8B]) {
            Some(Self::TarGz)
        } else if head.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) {
            Some(Self::SevenZip)
        } else if head.starts_with(b"Rar!\x1A\x07") {
            Some(Self::Rar)
        } else {
            None
        }
    }

    pub fn capabilities(self) -> FormatCapabilities {
        let base = FormatCapabilities {
            create: true,
            inspect: true,
            extract: true,
            verify: true,
            encrypt: false,
            decrypt: false,
            indexed: false,
            parallel: false,
        };
        match self {
            Self::Zip | Self::SevenZip => FormatCapabilities {
                encrypt: true,
                decrypt: true,
                indexed: true,
                ..base
            },
            Self::TarZst => FormatCapabilities {
                parallel: true,
                ..base
            },
            Self::TarGz => base,
            // La licence UnRAR interdit de recréer l'algorithme de compression.
            Self::Rar => FormatCapabilities {
                create: false,
                decrypt: true,
                indexed: true,
                ..base
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CompressionLevel {
    Fast,
    #[default]
    Balanced,
    Maximum,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiers_round_trip() {
        for format in ArchiveFormat::ALL {
            let json = serde_json::to_string(&format).unwrap();
            assert_eq!(json, format!("\"{}\"", format.id()));
            assert_eq!(
                serde_json::from_str::<ArchiveFormat>(&json).unwrap(),
                format
            );
        }
    }

    #[test]
    fn detection_uses_content() {
        assert_eq!(
            ArchiveFormat::from_magic(b"PK\x03\x04...."),
            Some(ArchiveFormat::Zip)
        );
        assert_eq!(
            ArchiveFormat::from_magic(&[0x1f, 0x8b, 8, 0]),
            Some(ArchiveFormat::TarGz)
        );
        assert_eq!(ArchiveFormat::from_magic(b"hello"), None);
        assert_eq!(ArchiveFormat::from_magic(b""), None);
    }

    #[test]
    fn rar_is_read_only() {
        let caps = ArchiveFormat::Rar.capabilities();
        assert!(!caps.create && caps.extract);
    }
}
