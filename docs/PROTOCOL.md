# Protocole du worker (version 1)

Une ligne JSON par message, en UTF-8, de 64 Mio au plus. Les messages vont sur `stdout`, les diagnostics sur `stderr`. Toute version inconnue est refusée.

## Mode job

Un processus traite un seul job. Première ligne envoyée sur `stdin` :

```json
{"protocolVersion":1,"type":"start_job","jobId":"7b1f2c1e-2b6f-4d57-9d2c-0f0c5f4a1d11","operation":"compress","request":{"format":"zip","level":"balanced","sourcePaths":["/home/moi/projet"],"destinationPath":"/home/moi/sauvegardes","archiveName":"projet.zip","preserveStructure":true,"includeHiddenFiles":true,"parallel":false}}
```

`tempDirectory` (chemin absolu) est facultatif, à côté de `request`.

Pour annuler : `{"protocolVersion":1,"type":"cancel_job","jobId":"…"}`. **Fermer `stdin` annule aussi** : le worker ne survit pas à l'application. Pour un essai au terminal, garder donc l'entrée ouverte :

```bash
(cat demande.json; sleep 60) | electron/resources/binaries/linux/archive-worker
```

### Demandes

| Opération | Champs |
|---|---|
| `compress` | `format`, `level`, `sourcePaths`, `destinationPath`, `archiveName` (avec extension), `preserveStructure`, `includeHiddenFiles`, `parallel`, `password?`, `volumeBytes?` |
| `extract` | `archivePath`, `destinationPath`, `selectedEntries?`, `conflictPolicy` (`rename`, `skip`, `overwrite`), `password?`, `limits?`, `expectedBytes?`, `expectedEntries?` |
| `inspect` | `archivePath`, `password?`, `limits?` |
| `analyze_sources` | `sourcePaths` |

Un champ inconnu est refusé. Le mot de passe ne circule que par `stdin`, jamais en argument.

### Événements

Chacun porte `protocolVersion`, `type`, `jobId` et `sequence`, croissant à partir de 1.

| Type | Contenu |
|---|---|
| `job_started` | `operation`, `pid` |
| `analysis_started`, `analysis_completed` | `totalBytes`, `fileCount`, `folderCount` |
| `progress` | phase, octets et éléments traités, vitesse, temps restant, élément courant ; toujours inférieur à 100 |
| `warning` | `message` |
| `job_completed` | `status`, `progress: 100` et le résultat |
| `job_cancelled` | `status` |
| `job_failed` | `status`, `error` |
| `error` | message d'entrée invalide, avant tout job |

### Codes de sortie

`0` réussi, `1` échoué, `2` protocole, `3` annulé.

### Erreurs

`{"code","message","details","retryable"}`. `message` s'adresse à l'utilisateur, `details` au diagnostic.

`INVALID_REQUEST`, `SOURCE_NOT_FOUND`, `SOURCE_CHANGED`, `PERMISSION_DENIED`, `DESTINATION_INVALID`, `DESTINATION_INSIDE_SOURCE`, `FILE_EXISTS`, `DISK_FULL`, `UNSUPPORTED_FORMAT`, `CORRUPTED_ARCHIVE`, `UNSAFE_PATH`, `DUPLICATE_ENTRY`, `LIMIT_EXCEEDED`, `PASSWORD_REQUIRED`, `WRONG_PASSWORD`, `VOLUME_MISSING`, `VERIFICATION_FAILED`, `PARTIAL_PUBLISH`, `CANCELLED`, `IO_ERROR`, `PROTOCOL_ERROR`, `STORAGE_ERROR`, `INTERNAL`.

## Mode service

`archive-worker --service --data-dir <dossier>` répond à des requêtes successives :

```json
{"protocolVersion":1,"requestId":1,"type":"list_history"}
{"protocolVersion":1,"type":"response","requestId":1,"ok":true,"result":[]}
```

| Type | `payload` | Résultat |
|---|---|---|
| `get_settings`, `list_history`, `clear_history`, `mark_interrupted`, `capabilities` | aucun | données ou nombre d'éléments |
| `save_settings`, `save_history` | objet | `null` |
| `delete_history` | identifiant | nombre supprimé |
| `clean_temporary` | `{tempDirectory, activeJobs}` | `{deletedCount, freedBytes, skipped}` |

`clear_history` conserve les jobs encore actifs.

## IPC Electron

La liste complète des 26 fonctions exposées et de leurs canaux est dans [api.types.ts](../electron/preload/api.types.ts). Chaque réponse vaut `{ok: true, value}` ou `{ok: false, error}`.
