# Project Archive

Logiciel de bureau pour compresser et décompresser des fichiers et des dossiers, **entièrement en local** : ni compte, ni télémétrie, ni connexion réseau.

| Format | Créer | Ouvrir et extraire | Mot de passe |
|---|---|---|---|
| ZIP | oui | oui | AES-256 |
| TAR.ZST | oui | oui | — |
| TAR.GZ | oui | oui | — |
| 7Z | oui | oui | AES-256 |
| RAR | non (licence) | oui | lecture |

Détails et limites : [docs/FORMATS.md](docs/FORMATS.md).

## Utiliser

### Installer sous Linux

- **Ubuntu, Debian** : `sudo apt install ./project-archive-1.0.0-amd64.deb`
- **Autres** : `chmod +x project-archive-1.0.0-x86_64.AppImage`, puis lancer le fichier.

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
| `shared/` | types communs |
| `crates/` | moteur Rust, indépendant d'Electron |
| `tests/` | tests unitaires, d'intégration et de bout en bout |
| `scripts/` | compilation, mesures, licences |
| `mockup/`, `project-archive.zip` | maquette de référence, à ne pas modifier |

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [Protocole](docs/PROTOCOL.md) · [Décisions](docs/DECISIONS.md)
- [Formats et limites](docs/FORMATS.md) · [Sécurité](docs/SECURITY.md)
- [Compilation et distribution](docs/BUILDING.md) · [Tests](docs/TESTING.md) · [Mesures](docs/BENCHMARKS.md)
- [Dépendances et licences](docs/DEPENDENCIES.md)
- [Validation finale](docs/VALIDATION.md) · [Audit du prototype](docs/AUDIT_PROTOTYPE.md) · [Étude mobile](docs/MOBILE.md)
- [Cahier des charges](CAHIER_DES_CHARGES_PROJECT_ARCHIVE_v1.1.md)

## Licence

[Apache-2.0](LICENSE). La lecture des archives RAR utilise le code UnRAR, soumis à sa propre licence.
# compresseur
