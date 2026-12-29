# Project Archive — Prototype interactif desktop

Prototype visuel et fonctionnel de référence pour **Project Archive**, un futur logiciel indépendant de compression et de décompression de fichiers et de dossiers destiné à être développé avec **Electron, React, TypeScript et Rust**.

> **Note importante :** ce prototype fonctionne entièrement en local dans le navigateur. Les opérations de compression, de décompression, d’inspection interne d’archives locales et d’ouverture de dossiers sont **simulées** afin de valider l’expérience utilisateur, les flux d’états et l’architecture logicielle. Aucun fichier n’est envoyé vers Internet et aucune archive valide n’est générée tant que le moteur Rust n’est pas intégré.

## Espaces fonctionnels

1. **Accueil**
   - **Mode Compresser** : glisser-déposer de fichiers ou dossiers complets (lecture récursive via `webkitGetAsEntry`), sélection par explorateur navigateur, retrait individuel, vidage complet, choix du format (`ZIP`, `TAR.ZST`, `TAR.GZ`, `7Z` + `RAR` affiché comme fonctionnalité ultérieure non opérationnelle), niveaux de compression (`Rapide`, `Équilibré` par défaut, `Maximum`), nom de l’archive, destination cible simulée et estimation.
   - **Mode Décompresser** : dépôt d’une archive ou chargement d’une archive de démonstration, consultation des métadonnées, explorateur hiérarchique interactif avec cases à cocher tri-états, filtrage, extraction sélective ou complète et gestion explicite des conflits (`Renommer` par défaut sûr, `Ignorer`, `Remplacer` avec avertissement).
2. **Opérations**
   - File persistante entre tous les onglets.
   - États complets : `En attente`, `Analyse`, `En cours`, `Vérification`, `Terminé`, `Annulé`, `Erreur`.
   - Progression fluide (n’atteint jamais `100 %` avant la fin réelle simulée).
   - Actions : annuler, consulter les détails, ouvrir le dossier (simulé), recommencer après une erreur.
3. **Historique**
   - Stockage local (`localStorage`), recherche, filtres par type/format/état, actualisation, consultation détaillée et suppression individuelle ou globale avec garantie explicite qu’aucun fichier disque n’est supprimé.
4. **Paramètres**
   - Général (langue, thème clair/sombre dédié, destination par défaut, comportement après lancement, notifications).
   - Compression (format et niveau par défaut, conservation de l’arborescence, inclusion des fichiers cachés et dossiers techniques `.git`, `node_modules`, `vendor`, `.config`, `build`, `dist`).
   - Gestion des ressources (opérations simultanées, parallélisme, répertoire temporaire dédié).
   - Confidentialité et maintenance (fonctionnement 100 % local, protection des originaux, nettoyage temporaire simulé).

## Architecture préparée pour Electron + Rust

```text
src/
├── types/archive.ts           # Contrats TypeScript dont l'interface ArchiveService
├── data/demoData.ts           # Données de démonstration séparées de la logique
├── utils/formatters.ts        # Fonctions pures (tailles, durées, vitesses, arbres)
├── services/
│   ├── fileIntake.ts          # Lecture locale des fichiers/dossiers sans exclusions
│   └── archiveService.ts      # Interface ArchiveService + MockArchiveService
├── state/ArchiveContext.tsx   # État global persistant (tâches, historique, réglages)
├── hooks/useArchive.ts        # Hook typé d'accès au contexte
├── components/                # Composants réutilisables (DropZone, Arbre, Modales...)
└── pages/                     # HomePage, OperationsPage, HistoryPage, SettingsPage
```

### Contrat d’abstraction du moteur (`src/types/archive.ts`)

```typescript
export interface ArchiveService {
  inspectArchive(source: File | DemoArchivePreset): Promise<ArchiveInfo>;
  compress(
    request: CompressionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult>;
  extract(
    request: ExtractionRequest,
    onProgress: (update: JobProgressUpdate) => void,
    signal: AbortSignal
  ): Promise<JobResult>;
  cancel(jobId: string): Promise<void>;
  getJobStatus(jobId: string): Promise<JobStatus>;
}
```

Lors du passage à **Electron + Rust**, il suffira de fournir une implémentation `ElectronRustArchiveService` qui communique via IPC (`ipcRenderer.invoke` / flux d’événements) avec un binaire ou module natif Rust (par exemple `zip`, `tar`, `zstd`, `flate2`, `sevenz-rust`), sans modifier les composants React ni l’état UI.

## Fonctionnalités simulées vs à développer réellement

| Fonctionnalité | État dans ce prototype | Cible Electron + Rust |
| --- | --- | --- |
| Interface desktop, thèmes clair/sombre, navigation | Réel | Réutilisable telle quelle |
| Lecture des noms, types, tailles et arborescences déposées | Réel (navigateur) | IPC Node/Rust natif (accès chemins complets) |
| Conservation des fichiers cachés et dossiers techniques | Prise en compte dans l'UI et l'analyse | Parcours disque Rust (`walkdir`) sans exclusions |
| Compression / Décompression (`ZIP`, `TAR.ZST`, `TAR.GZ`, `7Z`) | Simulé (progression & états réalistes) | Exécution native Rust multi-threadée |
| Inspection interne d'une archive locale | Arborescence de démonstration simulée | Lecture réelle de l'en-tête et du sommaire central |
| Support `RAR` | Affiché comme fonctionnalité ultérieure | Décompression via bibliothèque adaptée si retenu |
| Répertoire temporaire et écriture atomique | Présenté et simulé | Dossier temp OS + renommage atomique après vérification |
| Ouverture du dossier de destination | Notification simulée | `shell.showItemInFolder` (Electron) |
| Persistance des réglages et de l’historique | `localStorage` | Fichier de configuration local / SQLite |
