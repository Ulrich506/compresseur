# Tests

| Commande | Contenu |
|---|---|
| `npm run lint` | typage strict |
| `npm test` | tests unitaires et tests du processus principal avec le vrai worker |
| `npm run test:server` | service de licences : paiements, retrait, révocation, limites, clés |
| `npm run test:rust` | moteur : formats, sécurité, protocole |
| `cargo clippy --workspace --all-targets -- -D warnings` | analyse statique |
| `cargo fmt --all --check` | mise en forme |
| `npm run test:e2e` | application complète : parcours, mise en page, sécurité, arrêt et reprise, CSP de développement, essais physiques, trois langues, licences, moteur altéré |
| `npm run test:package -- <exécutable>` | paquet fabriqué, sans accès de test privilégié |
| `npm run release -- verify dist-electron linux-x64` | présence, taille et nature des paquets |
| `CI=1 node tests/e2e/installed.mjs dist-electron` | installe, contrôle, essaie et désinstalle ; **machine jetable uniquement** |
| `npm run bench -- --scenario big` | mesures, voir [BENCHMARKS.md](BENCHMARKS.md) |

Avant `npm test` et `npm run test:e2e`, compiler avec `npm run build:all`.

Les tests de bout en bout emploient un profil et un dossier temporaire isolés, et sous Linux un affichage virtuel : ni vos réglages ni votre écran ne sont touchés.

Les tests croisés utilisent `tar`, `unzip`, `zip`, `zstd` et `7z` s'ils sont installés.

## Essais physiques

`tests/e2e/physical.test.mjs` crée, inspecte puis extrait un ZIP et un TAR.ZST depuis l'interface, et compare les empreintes SHA-256 des originaux et des fichiers extraits. Il annule aussi une compression en cours et vérifie que le processus du moteur a disparu sans laisser de fichier.

## Scénarios obligatoires (14.3)

| Scénario | Où |
|---|---|
| un ou plusieurs fichiers, dossiers imbriqués et vides, cachés, `.git`, `node_modules`, accents, Unicode, espaces, chemins longs | `every_format_restores_an_identical_tree`, `several_sources_keep_their_own_roots` |
| fichier de plusieurs Gio, dizaines de milliers de fichiers | `npm run bench` |
| fichier déjà présent | `conflict_policies_are_applied`, `existing_archive_is_never_overwritten` |
| archive endommagée ou malveillante | `crates/archive-engine/tests/safety.rs` |
| disque presque plein | `insufficient_space_is_refused_before_writing` |
| permission refusée | `permission_problems_are_explained` |
| arrêt brutal du moteur ou de l'application | `a_killed_worker_is_recovered_by_the_service`, `tests/e2e/lifecycle.test.mjs` |

## Moteur Windows depuis Linux

La suite Rust se compile pour Windows et s'exécute sous Wine :

```bash
npm run test:rust:windows
```

Wine n'est pas Windows : cela ne remplace pas un essai sur une vraie machine.
