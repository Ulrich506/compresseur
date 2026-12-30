# Dépendances et licences

Les versions sont verrouillées par `package-lock.json` et `Cargo.lock`. L'inventaire complet, dépendances indirectes et textes de licence compris, est produit par `npm run build:licenses` dans `THIRD_PARTY_LICENSES.txt` et joint à chaque paquet.

## Moteur Rust

| Bibliothèque | Version | Utilité | Licence |
|---|---|---|---|
| `zip` | 9.10.1 | lecture et écriture ZIP, AES-256 | MIT |
| `tar` | 0.4.47 | empaquetage TAR | MIT ou Apache-2.0 |
| `flate2` | 1.2.0 | deflate et gzip, avec zlib-rs | MIT ou Apache-2.0 |
| `zstd` | 0.14.6 | Zstandard, liaison avec le code de référence | BSD-3-Clause |
| `sevenz-rust2` | 0.30.0 | lecture et écriture 7Z | Apache-2.0 |
| `unrar_sys` | 0.5.8 | lecture RAR, code officiel UnRAR inclus | MIT ou Apache-2.0 ; **licence UnRAR** pour le code inclus |
| `widestring` | 1.2.1 | chaînes attendues par UnRAR | MIT ou Apache-2.0 |
| `rusqlite` | 0.44.0 | historique et paramètres, SQLite inclus | MIT ; SQLite : domaine public |
| `serde` | 1.0.230 | sérialisation | MIT ou Apache-2.0 |
| `serde_json` | 1.0.157 | messages JSON | MIT ou Apache-2.0 |
| `walkdir` | 2.5.1 | parcours des dossiers sans suivre les liens | Unlicense ou MIT |
| `fs4` | 1.1.1 | espace disque disponible | MIT ou Apache-2.0 |
| `filetime` | 0.2.30 | dates de modification | MIT ou Apache-2.0 |
| `rustix` | 1.1.6 | renommage sans remplacement et droits (Unix) | Apache-2.0 ou MIT |
| `windows-sys` | 0.61.2 | renommage sans remplacement (Windows) | MIT ou Apache-2.0 |
| `crc32fast` | 1.5.6 | contrôle des fichiers publiés | MIT ou Apache-2.0 |
| `chrono` | 0.4.46 | dates | MIT ou Apache-2.0 |
| `uuid` | 1.29.3 | identifiants de jobs | Apache-2.0 ou MIT |
| `zeroize` | 1.9.2 | effacement des mots de passe | Apache-2.0 ou MIT |
| `tempfile` | 3.27.0 | tests seulement | MIT ou Apache-2.0 |

**UnRAR** n'est pas une licence libre : elle autorise l'usage et la redistribution, mais interdit de recréer l'algorithme de compression RAR. L'application ne crée donc pas de RAR. Pour distribuer une version entièrement libre, il faudrait retirer ce format.

Ni Rayon ni Tokio : un worker traite un job, et la seule parallélisation est celle, interne et facultative, de Zstandard.

## Application

| Paquet | Version | Utilité | Licence |
|---|---|---|---|
| `@fontsource-variable/plus-jakarta-sans` | 6.0.1 | police de la maquette, embarquée | OFL-1.1 |
| `@fontsource/ibm-plex-mono` | 6.0.1 | police de la maquette, embarquée | OFL-1.1 |
| `@tailwindcss/vite` | 4.3.5 | fabrication | MIT |
| `@testing-library/react` | 16.3.3 | tests de composants | MIT |
| `@types/node` | 22.20.8 | types TypeScript | MIT |
| `@types/react` | 19.3.4 | types TypeScript | MIT |
| `@types/react-dom` | 19.3.0 | types TypeScript | MIT |
| `@vitejs/plugin-react` | 6.4.0 | fabrication | MIT |
| `electron` | 45.8.2 | application de bureau | MIT |
| `electron-builder` | 26.18.0 | paquets | MIT |
| `esbuild` | 0.28.2 | fabrication du processus principal et du preload | MIT |
| `jsdom` | 31.3.0 | tests de composants | MIT |
| `lucide-react` | 0.546.0 | icônes de la maquette | ISC |
| `playwright-core` | 1.66.1 | tests de l’application complète | Apache-2.0 |
| `react` | 19.3.1 | interface | MIT |
| `react-dom` | 19.3.1 | interface | MIT |
| `tailwindcss` | 4.3.5 | styles de la maquette | MIT |
| `typescript` | 7.1.2 | typage | Apache-2.0 |
| `vite` | 8.4.6 | fabrication de l’interface | MIT |
| `vitest` | 5.1.2 | tests | MIT |

Tout est déclaré en `devDependencies` : l’interface est assemblée à la fabrication et le paquet ne contient aucun `node_modules`.

## Vulnérabilités connues

`npm audit` signale `tar`, `minimatch` et `semver`, employés par `electron-builder` 26.18.0. Ils servent uniquement à fabriquer les paquets, ne traitent que des fichiers du projet ou des téléchargements d'outils, et **ne sont pas distribués**. Aucune version stable d'`electron-builder` ne les corrige encore (la 27 est en préversion) ; `npm audit fix --force` installerait une version plus ancienne. À revoir à chaque mise à jour.
