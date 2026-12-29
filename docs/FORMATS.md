# Formats pris en charge et limites

| | ZIP | TAR.ZST | TAR.GZ | 7Z | RAR |
|---|---|---|---|---|---|
| Créer | oui | oui | oui | oui | **non** |
| Inspecter, extraire | oui | oui | oui | oui | oui |
| Chiffrement à la création | AES-256 | — | — | AES-256 | — |
| Lecture d'archives chiffrées | oui | — | — | oui | oui |
| Volumes `.001`, `.002`… | oui | oui | oui | oui | lecture des volumes RAR |
| Inspection sans tout lire | oui | non | non | oui | oui |
| Intégrité | CRC32 par fichier | somme de contrôle Zstandard | CRC32 du flux | CRC32 par fichier | CRC32 ou BLAKE2 par fichier |

Une archive est reconnue à son contenu, jamais à son extension. `.tgz` et `.tzst` sont acceptés en lecture.

## Niveaux

| | Rapide | Équilibré | Maximum |
|---|---|---|---|
| ZIP, TAR.GZ (deflate) | 1 | 6 | 9 |
| TAR.ZST | 1 | 6 | 19 |
| 7Z (LZMA2, dictionnaire) | 1 (1 Mio) | 5 (8 Mio) | 9 (16 Mio) |

Ces niveaux ne donnent pas des ratios comparables d'un format à l'autre ; voir [BENCHMARKS.md](BENCHMARKS.md). La compression multi-cœurs n'existe que pour TAR.ZST et s'active dans les paramètres.

## Particularités

- **TAR.\*** : pas d'index. L'inspection et l'extraction sélective lisent tout le flux ; l'intégrité n'est connue qu'à la fin. Rien n'est publié avant.
- **TAR.ZST sans somme de contrôle** (archive d'un autre outil) : extraite, mais annoncée « structure seule », pas « vérifiée ».
- **ZIP** : les contenus deflate, deflate64, bzip2 et zstd sont lus. L'ancien chiffrement ZipCrypto peut être lu mais n'est jamais proposé à la création, car il est cassé. Un ZIP chiffré laisse voir les noms de fichiers.
- **7Z** : écrit en LZMA2. Le chiffrement couvre aussi les noms de fichiers. Une archive demandant plus de mémoire que la limite du décodeur est refusée.
- **RAR** : lecture seule, voir l'étude ci-dessous.

## Métadonnées

| Donnée | Conservée |
|---|---|
| Arborescence, dossiers vides, date de modification | oui |
| Droits standard (`rwx`) et caractère exécutable | oui sous Linux et macOS |
| SUID, SGID, sticky, propriétaire, ACL | non, volontairement |
| Attributs étendus, flux NTFS, resource forks | non, sur aucune plateforme |

Les liens symboliques sont conservés comme liens, jamais suivis. À l'extraction, un lien absolu ou qui sort de la destination n'est pas créé et un avertissement le signale. Sockets, FIFO et périphériques sont ignorés avec un avertissement.

## Volumes

Les volumes sont un découpage brut du fichier : `cat archive.7z.* > archive.7z` les réunit, et 7-Zip les ouvre directement. Tous les volumes doivent être dans le même dossier. Il s'agit d'un découpage, pas du format ZIP « spanned » (`.z01`), qui n'est pas pris en charge.

## Études de la phase 8

**7Z — retenu.** `sevenz-rust2` est écrit en Rust et lit et écrit LZMA2 et AES-256. Validé par des échanges dans les deux sens avec 7-Zip.

**RAR — lecture seule.** `unrar_sys` embarque le code officiel UnRAR. Sa licence permet de lire les archives gratuitement, mais interdit de s'en servir pour recréer l'algorithme de compression RAR. La création n'est donc pas « à venir » : elle est exclue. Le texte de licence accompagne chaque paquet.

**Chiffrement — retenu pour ZIP et 7Z**, avec l'AES-256 défini par chaque format et aucun algorithme maison. TAR n'a pas de chiffrement standard : l'option y est masquée. Un mot de passe perdu est irrécupérable.

**Multiparties — retenu** sous forme de découpage brut, commun à tous les formats créés.
