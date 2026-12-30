# Rapport de validation (section 20)

Version 1.0.0, contrôlée le 30 décembre 2026 sous Ubuntu, avec un paquet deb installé sous Debian 12.

**Bilan : 32 exigences réussies, 1 partielle (Windows), 1 non faite (macOS).**

Abréviations : **e2e** = application réelle pilotée (`tests/e2e/`), **R** = tests d'opérations (`roundtrip.rs`), **S** = tests de sécurité (`safety.rs`), **P** = test du protocole (`protocol.rs`).

| ID | État | Preuve |
|---|---|---|
| UI-01 Sidebar | réussi | e2e `layout` : 236 px |
| UI-02 Header | réussi | e2e `layout` : 56 px |
| UI-03 Accueil | réussi | e2e `layout` : panneau à droite et aligné dans les deux modes dès 1 040 px, grille 8/4 à 1 440 px |
| UI-04 Dropzone | réussi | e2e `app` : fichiers, dossiers, glisser-déposer |
| UI-05 Sélection | réussi | e2e `app` : compteurs, doublons, retrait, vidage |
| UI-06 Configuration | réussi | e2e `app` : nom, format et destination constatés sur le disque |
| UI-07 Extraction | réussi | e2e `app` : arborescence issue de l'archive |
| UI-08 Arbre | réussi | e2e `app` : état mixte, extraction sélective |
| UI-09 Opérations | réussi | e2e `app` et `lifecycle` : progression, détails, annulation |
| UI-10 Historique | réussi | e2e `app` : conservé après redémarrage, fichiers intacts après vidage |
| UI-11 Paramètres | réussi | e2e `app` : thème et concurrence conservés ; `i18n` : trois langues sur tous les écrans |
| BE-01 ZIP | réussi | R `every_format_restores_an_identical_tree`, échanges avec `zip` et `unzip` ; e2e `physical` : SHA-256 identiques |
| BE-02 TAR.ZST | réussi | idem, avec `tar` et `zstd` ; e2e `physical` : SHA-256 identiques |
| BE-03 TAR.GZ | réussi | idem, avec `tar` |
| BE-04 Streaming | réussi | 8,2 Mio de mémoire pour une source de 10 Gio |
| BE-05 Worker | réussi | P : codes de sortie, perte du parent, arrêt forcé |
| BE-06 JSONL | réussi | P : version, ordre, identifiant de job |
| BE-07 File | réussi | e2e `lifecycle`, tests unitaires `job-manager` |
| BE-08 Annulation | réussi | R `cancellation_leaves_nothing_behind` ; e2e `lifecycle` et `physical` : processus réellement arrêté |
| FS-01 Arborescence | réussi | R : dossiers vides et imbriqués, noms longs et Unicode |
| FS-02 Cachés | réussi | R ; `everything_is_included_by_default` |
| FS-03 Originaux | réussi | R : sources comparées avant et après |
| FS-04 Temporaires | réussi | `forged_manifest_cannot_delete_user_files` ; e2e `lifecycle` |
| FS-05 Conflits | réussi | S `conflict_policies_are_applied` |
| SEC-01 Path Traversal | réussi | S `hostile_paths_are_refused_in_zip_and_tar`, tests de liens |
| SEC-02 Archive bombe | réussi | S `bombs_are_stopped_during_real_extraction` |
| SEC-03 IPC | réussi | e2e `security` : appels invalides refusés |
| SEC-04 Logs | réussi | e2e `app` : mot de passe introuvable dans le profil ; chemins masqués |
| SEC-05 Electron | réussi | e2e `security` et `dev-csp` ; fusibles relus dans le paquet |
| PERF-01 Gros fichier | réussi | [BENCHMARKS.md](BENCHMARKS.md) : 4 et 10 Gio |
| PERF-02 Nombreux fichiers | réussi | [BENCHMARKS.md](BENCHMARKS.md) : 10 000 et 50 000 fichiers |
| DIST-01 Linux | réussi | deb installé, utilisé et désinstallé sous Debian 12 ; AppImage lancée sous Ubuntu |
| DIST-02 Windows | **partiel** | installateur et version portable fabriqués, éditeur et logo contrôlés ; MSI prévu sur GitHub seulement ; sous Wine : 70 tests du moteur réussis, l’application s’ouvre et son moteur répond. Parcours complet non testé : Chromium s’y arrête faute d’affichage graphique. Jamais essayé sur un vrai Windows |
| DIST-03 macOS | **non fait** | fabrication et essai (DMG et PKG, Apple Silicon et Intel) écrits pour GitHub Actions, jamais exécutés : il faut un Mac |

## Critères de sortie du MVP (14.6)

Les dix critères sont remplis sous Linux. « L'interface reste réactive » a été mesuré : 20 ms par image pendant une compression.

## Phases

| Phase | État |
|---|---|
| 0 à 8 | terminées. RAR reste en lecture seule, comme l'impose sa licence |
| 9 | Windows partiel, macOS configuré mais non vérifié, étude mobile rédigée |

## Reste à faire

1. Pousser la branche sur GitHub et vérifier que le contrôle automatique réussit : il fabrique, installe et essaie les paquets sur de vrais Windows et macOS. Il n'a encore jamais été exécuté.
2. Publier la première version par un tag (voir [RELEASING.md](RELEASING.md)).
3. Signer les paquets Windows et macOS : des certificats payants sont nécessaires.
4. Faire relire les traductions anglaise et malagasy (voir [TRANSLATIONS.md](TRANSLATIONS.md)).
