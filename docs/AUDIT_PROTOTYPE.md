# Audit du prototype et de l'état initial (phase 0)

`project-archive.zip` est la maquette d'origine, conservée sans modification. `mockup/` en est la copie décompressée : c'est la référence visuelle. L'état du dépôt avant la remise en conformité est dans le commit `018cc93`.

## Repris de la maquette

Mise en page, thèmes clair et sombre, polices, textes et composants : `Sidebar`, `DropZone`, `DestinationPicker`, `ArchiveTreeViewer`, `OperationRow`, `StatusLabel`, `ToastContainer`, les modales et les quatre pages.

## Simulations remplacées

| Maquette | Produit |
|---|---|
| `archiveService.ts` : progression par minuterie | worker Rust, un processus par opération |
| `demoData.ts` : archives et arborescence fictives | inspection réelle de l'archive choisie |
| `fileIntake.ts` : fichiers du navigateur | dialogues natifs et chemins |
| `localStorage` | SQLite |
| ouverture de dossier par simple notification | gestionnaire de fichiers du système |
| nettoyage temporaire fictif | suppression limitée aux fichiers prouvés de l'application |
| cases « simuler une erreur » | retirées |
| « Prototype local simulé », `AboutPrototypeModal` | fenêtre « À propos » avec les versions réelles |

## Résidus retirés

`@google/genai`, `express`, `dotenv`, `.env.example`, `metadata.json`, réglages `DISABLE_HMR`, et toute dépendance que rien n'importait.

## Défauts relevés dans l'état initial et corrigés

- Le processus principal Electron ne compilait plus ; l'interface et le worker n'avaient pas le même protocole.
- Compresser un dossier échouait en TAR.GZ et TAR.ZST, et donnait en ZIP une archive illisible.
- Des fichiers existants étaient écrasés sans avertissement, et un lien symbolique permettait d'écrire hors de la destination.
- Un TAR.GZ corrompu était déclaré vérifié ; annuler une opération arrêtait aussi les autres.
- Aucune limite contre les archives bombes ; droits et dates perdus à l'extraction.
- Des commandes shell étaient construites avec des chemins saisis par l'utilisateur, et `.git` ou `node_modules` étaient exclus sans le dire.
- L'historique et les paramètres n'étaient pas conservés à la fermeture.
- `icon.png` était un SVG renommé et une police était un fichier vide.
