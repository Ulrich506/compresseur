# Développement, compilation et distribution

## Prérequis

- Node.js 22.12 ou plus récent ;
- Rust 1.93 ou plus récent (`rustup`) ;
- un compilateur C et C++ (`build-essential` sous Debian et Ubuntu), pour Zstandard, SQLite et UnRAR.

L'utilisateur final n'a besoin d'aucun de ces outils.

## Développer

```bash
npm ci
npm run setup          # installe le binaire Electron si npm ne l'a pas fait
npm run build:worker   # compile le moteur
npm run dev            # Vite et Electron, rechargement automatique
```

`npm run setup` gère aussi les processeurs sans AVX, sur lesquels l'extracteur officiel d'Electron s'arrête.

`npm start` compile tout et lance l'application comme en production.

## Paquets Linux

```bash
npm run package:linux   # AppImage et deb, dans dist-electron/
npm run test:package -- dist-electron/linux-unpacked/project-archive
```

Installer le deb : `sudo apt install ./dist-electron/project-archive-1.0.0-linux-amd64.deb`.
L'AppImage se lance directement après `chmod +x`. Sous Ubuntu 23.10 et suivants, préférer le deb : voir [SECURITY.md](SECURITY.md#bac-à-sable-sous-ubuntu-2310-et-suivants).

## Paquets Windows

Depuis Windows, avec la chaîne MSVC : `npm run build:all`, puis `npx electron-builder --win --x64`.

Depuis Linux : `npm run package:win`, sans le MSI, qui exige Windows. Il faut la cible Rust `x86_64-pc-windows-gnu`, MinGW-w64 et Wine. S'il existe, le dossier `.toolchain/` (ignoré par git) est utilisé : `rustup/`, `cargo/` et `bin/` pour MinGW.

Le moteur de chaque système a son dossier sous `electron/resources/binaries/` : fabriquer un paquet Windows ne touche pas au moteur Linux. `scripts/check-package.mjs` arrête la fabrication si le moteur embarqué n’est pas celui du système visé.

## Paquets macOS

Uniquement depuis un Mac : `npm run package:mac` produit un `dmg` et un `pkg`.

## Avant une publication

1. Signer (voir aussi [RELEASING.md](RELEASING.md)). Sans signature, Windows SmartScreen avertit l'utilisateur et macOS bloque l'ouverture.
   - Windows : variables `CSC_LINK` et `CSC_KEY_PASSWORD`.
   - macOS : certificat « Developer ID », puis `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` et `APPLE_TEAM_ID` pour la notarisation.
2. Passer tous les contrôles de [TESTING.md](TESTING.md) sur chaque système annoncé.
3. Publier par un tag, comme décrit dans [RELEASING.md](RELEASING.md).

Il n'y a pas de mise à jour automatique : elle est facultative au cahier des charges et supposerait des connexions réseau.

## Logo

Le logo d'origine est `electron/resources/icon.svg`, identique à celui de l'interface. `npm run build:icons` en tire les PNG, l'ICO, l'ICNS et les images de l'installateur Windows. Les fichiers produits sont conservés dans le dépôt.
