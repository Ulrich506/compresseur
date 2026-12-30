<div align="center">

<img src="electron/resources/icons/256x256.png" width="96" height="96" alt="Logo de Project Archive">

# Project Archive

<sub>Édité par <b>RAUV SOCIETY</b> · en français, anglais et malagasy</sub>

**Vos archives, sur votre ordinateur, et nulle part ailleurs.**<br>
Compressez et décompressez vos fichiers et vos dossiers en ZIP, 7Z, TAR.ZST et TAR.GZ.<br>
Ni compte, ni télémétrie, ni connexion réseau.

[![Contrôles](https://img.shields.io/github/actions/workflow/status/Ulrich506/compresseur/ci.yml?branch=main&label=contr%C3%B4les&logo=github)](https://github.com/Ulrich506/compresseur/actions/workflows/ci.yml)
[![Licence](https://img.shields.io/badge/licence-Apache--2.0-blue)](LICENSE)
[![Version](https://img.shields.io/github/v/release/Ulrich506/compresseur?label=version&color=brightgreen)](https://github.com/Ulrich506/compresseur/releases/latest)
[![Systèmes](https://img.shields.io/badge/syst%C3%A8mes-Linux%20%7C%20Windows%20%7C%20macOS-lightgrey)](https://github.com/Ulrich506/compresseur/releases/latest)
[![Étoiles](https://img.shields.io/github/stars/Ulrich506/compresseur?label=%C3%A9toiles&logo=github)](https://github.com/Ulrich506/compresseur/stargazers)

[Télécharger](https://github.com/Ulrich506/compresseur/releases/latest) · [Installer](#installer) · [Documentation](#documentation) · [Sécurité](docs/SECURITY.md) · [Signaler un problème](https://github.com/Ulrich506/compresseur/issues)

</div>

## Formats

| Format | Créer | Ouvrir et extraire | Mot de passe |
|---|---|---|---|
| ZIP | oui | oui | AES-256 |
| TAR.ZST | oui | oui | — |
| TAR.GZ | oui | oui | — |
| 7Z | oui | oui | AES-256 |
| RAR | non (licence) | oui | lecture |

Détails et limites : [docs/FORMATS.md](docs/FORMATS.md).

## Utiliser

### Installer

Télécharger le fichier voulu dans les [Releases](https://github.com/Ulrich506/compresseur/releases), section **Assets** :

- **Windows** : `…-windows-x64-setup.exe` (conseillé), `.msi` ou `-portable.exe` ;
- **Ubuntu, Debian** : `…-linux-amd64.deb`, puis `sudo apt install ./<fichier>` ;
- **Autres Linux** : `…-linux-x86_64.AppImage`, à rendre exécutable avec `chmod +x` ;
- **Mac** : `…-macos-arm64.dmg` (Apple Silicon) ou `…-macos-x64.dmg` (Intel).

La langue se change dans **Paramètres → Général**.

### Compresser

1. Dans **Accueil**, déposer des fichiers ou des dossiers, ou utiliser les boutons d'ajout.
2. Choisir le format, le niveau, le nom et la destination. Un mot de passe et un découpage en volumes sont possibles.
3. **Lancer la compression**. L'archive est relue et vérifiée avant d'apparaître dans la destination.

### Décompresser

1. Passer en mode **Décompresser** et choisir une archive.
2. Cocher ce qu'il faut extraire, puis choisir la destination et la règle en cas de fichier existant : renommer (par défaut), ignorer ou remplacer.
3. **Lancer l'extraction**.

**Opérations** montre l'avancement et permet d'annuler. **Historique** garde la trace des opérations ; en effacer une ligne ne supprime aucun fichier.

### Bon à savoir

- Vos fichiers d'origine ne sont jamais modifiés ni supprimés.
- Les fichiers cachés et les dossiers comme `.git` ou `node_modules` sont inclus par défaut.
- Un mot de passe oublié est irrécupérable.
- Fermer l'application pendant une opération propose d'attendre ou d'annuler. Une opération interrompue ne reprend pas : il faut la recommencer.

## Développer

```bash
npm ci
npm run setup
npm run build:worker
npm run dev
```

Il faut Node.js 22.12, Rust 1.93 et un compilateur C et C++.

| Dossier | Contenu |
|---|---|
| `src/` | interface React |
| `electron/` | processus principal, preload, ressources |
| `shared/` | types communs et traductions |
| `crates/` | moteur Rust, indépendant d'Electron |
| `tests/` | tests unitaires, d'intégration et de bout en bout |
| `scripts/` | compilation, mesures, licences |
| `mockup/`, `project-archive.zip` | maquette de référence, à ne pas modifier |

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Protocole](docs/PROTOCOL.md) · [Décisions](docs/DECISIONS.md)
- [Formats et limites](docs/FORMATS.md) · [Sécurité](docs/SECURITY.md)
- [Compilation et distribution](docs/BUILDING.md) · [Publication](docs/RELEASING.md) · [Traductions](docs/TRANSLATIONS.md) · [Tests](docs/TESTING.md) · [Mesures](docs/BENCHMARKS.md)
- [Dépendances et licences](docs/DEPENDENCIES.md)
- [Audit de sécurité](docs/AUDIT_SECURITE.md)
- [Licences payantes](docs/LICENSING.md)
- [Validation finale](docs/VALIDATION.md) · [Audit du prototype](docs/AUDIT_PROTOTYPE.md) · [Étude mobile](docs/MOBILE.md)
- [Cahier des charges](CAHIER_DES_CHARGES_PROJECT_ARCHIVE_v1.1.md)

## Licence

© 2026 RAUV SOCIETY. [Apache-2.0](LICENSE). La lecture des archives RAR utilise le code UnRAR, soumis à sa propre licence.
