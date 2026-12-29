# AGENTS.md — Règles pour les agents de développement

Ce fichier s'applique à GitHub Copilot et à tout autre agent de code travaillant sur **Project Archive**.

## 1. Source de vérité

Le fichier `CAHIER_DES_CHARGES_PROJECT_ARCHIVE_v1.1.md` (racine du dépôt) fait référence. En cas de conflit entre ce document et une interprétation, le cahier des charges prévaut.

Avant toute modification :

1. Lire `CAHIER_DES_CHARGES_PROJECT_ARCHIVE_v1.1.md` en entier, puis `README.md`.
2. Relire la section concernée avant chaque tâche.
3. Identifier la phase en cours dans le plan (section 18) et ne pas anticiper les phases suivantes.

Si une exigence est ambiguë, ou si deux sections se contredisent, **ne pas deviner** : signaler le point, proposer une option, attendre la décision du propriétaire du projet.

Point en attente de décision : breakpoint de la grille 8/4 (cahier des charges, section 5.2, « À décider »).

## 2. Objectif

Réaliser complètement le produit décrit dans le cahier des charges, phase par phase et dans l'ordre :

| Phase | Contenu |
|---|---|
| 0 | Import de la maquette, retrait des simulations et des résidus Google AI Studio |
| 1 | Socle Electron |
| 2 | Worker Rust indépendant |
| 3 | ZIP réel |
| 4 | TAR.ZST et TAR.GZ |
| 5 | Persistance (SQLite) et opérations |
| 6 | Sécurité, performance, fiabilité |
| 7 | Packaging Linux et publication du MVP |
| 8 | Formats additionnels (7Z, RAR, chiffrement, multiparties) |
| 9 | Windows, macOS, mobile |

Les phases 8 et 9 ne commencent qu'après validation des critères de sortie du MVP (section 14.6). Ne passer à la phase suivante que lorsque le livrable de la phase en cours est vérifié.

## 3. Règles strictes

1. Utiliser la maquette (`project-archive.zip`) comme référence **visuelle** ; ne pas refaire l'interface de zéro sans demande explicite.
2. Préserver les quatre espaces (Accueil, Opérations, Historique, Paramètres) et leurs interactions, sauf décision documentée.
3. Ne pas supprimer ni réorganiser massivement des composants qui fonctionnent sans expliquer pourquoi.
4. Aucune simulation dans le produit : chaque fonction branchée à l'interface doit réellement fonctionner. Une fonction non réalisée reste désactivée et marquée « À venir », jamais simulée ni présentée comme réussie.
5. Ne jamais déclarer un format pris en charge avant d'avoir réussi les tests de création, d'inspection et d'extraction qui s'appliquent.
6. Garder le moteur Rust indépendant d'Electron, de React et du navigateur.
7. Ne pas faire transiter le contenu des fichiers par React ni par IPC : seuls des chemins et des options sérialisées circulent.
8. Ne pas charger un gros fichier entier en mémoire sans justification documentée. Traiter en streaming avec des buffers de taille contrôlée.
9. Ne jamais construire une commande shell à partir d'entrées utilisateur.
10. Valider les chemins dans Rust **juste avant** chaque écriture, pas uniquement à l'analyse.
11. Ne jamais supprimer ni modifier les fichiers sources ou originaux.
12. Ne jamais nettoyer un chemin dont l'appartenance à l'application ou à un job connu n'est pas démontrée.
13. Ne pas ajouter de cloud, de compte utilisateur, de télémétrie ou de transfert réseau sans demande explicite.
14. Ne pas promettre de reprise après arrêt, de chiffrement ou de support mobile si la fonction n'est pas réellement testée.

## 3 bis. Maquette et code réel

Le ZIP fourni est une maquette d'interface, pas une base fonctionnelle. Son contenu se traite ainsi :

- **À conserver** : mise en page, composants visuels, thème, textes, comportements d'interface.
- **À remplacer** : `archiveService.ts` (traitements simulés), `demoData.ts`, `localStorage` (par SQLite), sélection de fichiers navigateur (par dialogues natifs et chemins), arborescence de démonstration, ouverture de dossier simulée, nettoyage simulé.
- **À supprimer** : cases de simulation d'erreur, archives et jeux de démonstration, mention « Prototype local simulé », résidus Google AI Studio (`@google/genai`, `express`, `dotenv`, `.env.example`, `metadata.json`).
- Ne pas écrire de couche simulée « en attendant » : brancher directement l'interface sur Electron et le worker Rust, phase par phase. Une implémentation factice n'est tolérée que dans les tests automatisés, jamais dans l'application.

## 4. Particularités techniques à respecter

- **ZIP** : index central, CRC32 par entrée, inspection quasi instantanée.
- **TAR.GZ / TAR.ZST** : pas d'index ni de CRC par entrée. Inspection par lecture séquentielle, intégrité établie seulement en fin de flux. La somme de contrôle Zstandard doit être activée à la création (cahier des charges, section 6.4).
- **Progression** : le pourcentage reste inférieur à 100 tant que le résultat n'est pas publié et vérifié. L'état `completed` n'est émis qu'après la phase `publishing`.
- **Archives externes** : toujours considérées comme potentiellement malveillantes (ZIP Slip, archives bombes, liens symboliques, noms réservés Windows, collisions de casse).
- **Publication** : fichier temporaire créé dans le dossier de destination, puis renommage atomique.
- **Electron** : `contextIsolation: true`, `nodeIntegration: false`, sandbox, preload limité, `contextBridge`, validation de chaque message IPC, CSP restrictive, `webviewTag` désactivé (section 9.4).
- **Glisser-déposer** : résoudre les chemins dans le preload avec `webUtils.getPathForFile`, puis les revalider côté main.
- **Fichiers cachés et dossiers techniques** (`.git`, `node_modules`, `vendor`, `.config`, `build`, `dist`) : jamais exclus implicitement.

## 5. Méthode de travail

1. Avant chaque phase, résumer en quelques lignes ce qui sera fait et quelles sections du cahier des charges s'appliquent.
2. Livrer par étapes petites et vérifiables.
3. Après chaque étape, compiler et tester :
   - TypeScript : `npm run lint` et `npm run build` ;
   - Rust (à partir de la Phase 2) : `cargo build`, `cargo test`, `cargo clippy`.
4. Écrire des tests pour toute fonction sensible au système de fichiers, aux formats ou à la sécurité (cahier des charges, sections 14.1 à 14.5).
5. Documenter toute dépendance ajoutée : version, utilité, licence. Ne pas ajouter une bibliothèque uniquement parce qu'elle est populaire ; ne pas activer Rayon ou Tokio sans justification mesurée.
6. Tenir à jour le journal des décisions d'architecture (`docs/`) et les documents listés en section 17 du cahier des charges.
7. Verrouiller les versions (`Cargo.lock`, `package-lock.json`).

## 6. Définition de « terminé »

Une phase est terminée lorsque :

- son livrable (section 18) est démontrable ;
- la compilation TypeScript et Rust passe sans erreur ;
- les tests associés existent et réussissent ;
- aucune simulation ne subsiste dans l'application.

Le projet est terminé lorsque tous les critères de la section 14.6 sont vérifiés. L'agent produit alors un rapport confrontant le résultat à la matrice de validation (section 20) : pour chaque identifiant, « réussi », « partiel » ou « non fait », avec la preuve (test, benchmark ou capture).
