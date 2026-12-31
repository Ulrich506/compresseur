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

Si **Contrôles** a déjà réussi sur le commit du tag, ses paquets peuvent être publiés sans nouvelle fabrication, pendant sept jours : `gh workflow run release.yml -f tag=vX.Y.Z -f run=<numéro de l'exécution>`. La publication refuse une exécution qui n'est pas verte ou qui porte sur un autre commit.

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

## Signature des versions (gratuite, recommandée)

Une signature Ed25519 de `SHA256SUMS.txt` prouve que les fichiers viennent de RAUV SOCIETY. Une seule fois :

```bash
export RELEASE_SIGNING_PASSPHRASE='…'     # 12 caractères au moins
npm run release -- create-key ~/cles-rauv/release.pem
```

1. Enregistrer `config/release-key.pub.pem` dans le dépôt.
2. Ajouter les secrets `RELEASE_SIGNING_KEY` (contenu de `release.pem`) et `RELEASE_SIGNING_PASSPHRASE`.
3. Garder une copie de `release.pem` hors ligne.

Vérifier des fichiers téléchargés : `npm run release -- authenticate <dossier>`, ou la commande `openssl` donnée dans les notes de version. Sans clé configurée, la version est publiée sans signature et les notes n'en parlent pas.

**Renouveler la clé** : déplacer l'ancienne clé privée, relancer `create-key`, remplacer les deux secrets et la clé publique, puis l'annoncer dans les notes. Les anciennes versions se vérifient avec la clé publique jointe à leur Release.

## Signature Windows et macOS (facultative, certificats payants)

Sans certificat, les paquets sont produits non signés : Windows et macOS affichent un avertissement. Pour signer, ajouter dans **Settings → Secrets and variables → Actions** :

| Secret | Contenu |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | certificat Windows `.pfx` encodé en base64, et son mot de passe |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | certificat « Developer ID Application » `.p12` encodé en base64, et son mot de passe |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | notarisation Apple |

Dès qu'un certificat est configuré, la fabrication échoue si un paquet n'est pas réellement signé. Un certificat Windows récent peut être fourni sur une clé matérielle ou un service en ligne plutôt qu'en `.pfx` : demander au vendeur un mode utilisable depuis GitHub Actions. Le fichier `.pkg` exige aussi un certificat « Developer ID Installer », à placer dans le même `.p12`.

**Renouvellement** : les certificats expirent. Remplacer les secrets avant l'échéance, avec le même nom d'éditeur. Pour un certificat Windows, les fichiers horodatés restent valables après l'expiration.

Ne jamais mettre ces valeurs dans le dépôt.
