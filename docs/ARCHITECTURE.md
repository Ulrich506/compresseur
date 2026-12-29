# Architecture

```text
React (src/)  ──window.projectArchive──▶  preload  ──IPC validé──▶  Electron main (electron/main/)
                                                                      │
                                     un processus par job, JSON Lines │  un processus de service, JSON Lines
                                                                      ▼
                                                         archive-worker (crates/)
```

Le renderer ne connaît que des chemins et des options. **Aucun contenu de fichier ne passe par React ni par IPC** : le worker lit et écrit directement sur le disque.

## Interface — `src/`

| Élément | Rôle |
|---|---|
| `state/ArchiveContext.tsx` | état global, abonné aux événements de jobs |
| `services/archiveService.ts` | seule façade vers `window.projectArchive` |
| `pages/` | Accueil, Opérations, Historique, Paramètres |
| `components/`, `hooks/`, `utils/` | composants de la maquette, dialogues, formatage |

## Processus principal — `electron/main/`

| Fichier | Rôle |
|---|---|
| `main.ts` | démarrage, récupération après arrêt brutal, fermeture |
| `window-manager.ts`, `app-protocol.ts` | fenêtre durcie, protocole `app://`, CSP, blocage du réseau |
| `ipc/`, `validation.ts` | un canal par fonction, arguments contrôlés un à un |
| `job-manager.ts` | file d'attente, limite de concurrence, annulation, reprise, historique |
| `archive-process-manager.ts` | lancement et arrêt d'un worker, lecture de ses messages |
| `storage-client.ts`, `history-repository.ts`, `settings-repository.ts` | persistance, confiée au worker en mode service |
| `logger.ts` | journal local à rotation, chemins masqués |

`shared/contracts.ts` contient les types sérialisables communs.

## Moteur — `crates/`

| Crate | Rôle | Dépend de |
|---|---|---|
| `archive-domain` | modèles, erreurs, limites, états ; aucune entrée-sortie | — |
| `archive-filesystem` | chemins, parcours, volumes, staging, publication | domain |
| `archive-formats` | adaptateurs ZIP, TAR.\*, 7Z, RAR | domain, filesystem |
| `archive-engine` | opérations complètes, vérification, SQLite | les trois précédents |
| `archive-worker` | exécutable et protocole | domain, engine |

Aucun crate ne connaît Electron : le worker s'utilise depuis un terminal (voir [PROTOCOL.md](PROTOCOL.md)).

## Vie d'une compression

1. Le processus principal valide la demande et met le job en file.
2. Dès qu'une place est libre, il lance un worker et lui envoie la demande sur `stdin`.
3. Le worker analyse les sources, écrit un fichier partiel caché **dans le dossier de destination**, puis le relit entièrement pour le vérifier.
4. Il le renomme sans jamais remplacer un fichier existant. Seulement alors il émet `job_completed` ; la progression ne dépasse pas 99 % avant.
5. L'historique est mis à jour. En cas d'erreur ou d'annulation, le partiel est supprimé.

Une extraction suit le même principe : staging caché dans la destination, contrôles, puis publication selon la politique de conflit.

## Données locales

| Contenu | Emplacement (Linux) |
|---|---|
| Base SQLite (historique, paramètres) | `~/.config/project-archive/data/` |
| Journaux | `~/.config/project-archive/logs/` |
| Travail temporaire | `/tmp/ProjectArchive-temp-<uid>/jobs/<id>/`, modifiable dans les paramètres |

Sous Windows et macOS, la racine est le dossier de données d'application du système.
