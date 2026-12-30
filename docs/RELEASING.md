# Publier une version

Les utilisateurs téléchargent les installateurs dans **GitHub → Releases → Assets**. Pousser un tag `vX.Y.Z` suffit pour les y déposer.

## Étapes

1. Mettre la même version dans `package.json` et `Cargo.toml` (puis `npm install --package-lock-only` et `cargo check`).
2. Ajouter une section `## X.Y.Z` dans [CHANGELOG.md](../CHANGELOG.md) : elle devient les notes de version.
3. Vérifier : `npm run release -- check vX.Y.Z`.
4. Pousser sur `main` et attendre que **Contrôles** soit vert dans l'onglet Actions.
5. Publier :

```bash
git tag vX.Y.Z
git push origin vX.Y.Z
```

Un tag comme `v1.1.0-beta.1` crée une préversion.

## Ce que fait la publication

| Étape | Fichier |
|---|---|
| Le tag, `package.json`, `Cargo.toml` et `CHANGELOG.md` doivent concorder | `release.yml` |
| Tests, fabrication, installation, essai et désinstallation sur Linux, Windows, Mac Apple Silicon et Mac Intel | `build.yml` |
| Présence, taille et nature des neuf paquets, sommes SHA-256 | `scripts/release.mjs` |
| Release créée en brouillon, puis rendue visible quand tous les fichiers sont en place | `release.yml` |

Si une étape échoue, rien n'est publié. Seule la dernière tâche peut écrire dans le dépôt ; les actions employées sont fixées par leur empreinte.

## Paquets

| Système | Fichiers |
|---|---|
| Windows x64 | `-windows-x64-setup.exe`, `-windows-x64.msi`, `-windows-x64-portable.exe` |
| Linux x64 | `-linux-amd64.deb`, `-linux-x86_64.AppImage` |
| Mac Apple Silicon | `-macos-arm64.dmg`, `-macos-arm64.pkg` |
| Mac Intel | `-macos-x64.dmg`, `-macos-x64.pkg` |

## Signature (facultative, certificats payants)

Sans certificat, les paquets sont produits non signés : Windows et macOS affichent un avertissement. Pour signer, ajouter dans **Settings → Secrets and variables → Actions** :

| Secret | Contenu |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | certificat Windows `.pfx` encodé en base64, et son mot de passe |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | certificat « Developer ID Application » `.p12` encodé en base64, et son mot de passe |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | notarisation Apple |

Ne jamais mettre ces valeurs dans le dépôt.
