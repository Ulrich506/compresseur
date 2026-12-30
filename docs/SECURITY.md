# Sécurité

Toute archive ouverte est supposée hostile. Les tests cités sont dans `crates/archive-engine/tests/safety.rs` (**S**), les tests internes des crates (**U**) et `tests/e2e/security.test.mjs` (**E**).

## Archives

| Menace | Réponse | Preuve |
|---|---|---|
| Traversée (`../`), chemin absolu, lecteur, UNC, séparateurs mixtes | toute l'opération est refusée | S `hostile_paths_are_refused_in_zip_and_tar`, U |
| Lien symbolique sortant | lien non créé, signalé | S `links_leaving_the_destination_are_not_created` |
| Lien déjà présent dans la destination | jamais suivi ; contrôle juste avant chaque écriture | S `existing_symlink_in_destination_is_never_followed` |
| Entrées en double | refus | S `duplicate_entries_are_refused` |
| Collisions de casse, noms réservés Windows | annoncés, refusés là où ils posent problème | S `case_collisions_and_reserved_names_are_announced` |
| Archive bombe, tailles mensongères | compteurs sur les octets **réellement** produits | S `bombs_are_stopped_during_real_extraction`, `announced_size_lies_are_detected` |
| Archive tronquée ou altérée | jamais présentée comme valide | S `damaged_and_truncated_archives_are_never_reported_as_valid` |
| Écrasement silencieux | renommage sans remplacement, atomique | S `existing_archive_is_never_overwritten` |

### Limites par défaut

Un million d'entrées ; 1 Tio au total et par fichier ; 256 niveaux de dossiers ; chemins de 4 096 octets ; taux de 1 000 pour 1 au-delà de 1 Gio ; 24 heures. Elles sont modifiables dans les paramètres, mais une limite nulle est refusée.

## Electron

`contextIsolation`, bac à sable du renderer, `nodeIntegration` et `webviewTag` désactivés ; CSP sans script en ligne ni connexion (en développement, un nonce autorise le seul client Vite, sans `unsafe-inline` ni `unsafe-eval`) ; navigation, nouvelles fenêtres, permissions et toute requête réseau refusées (**E**). Le preload expose 30 fonctions nommées, sans canal générique, et le processus principal valide chaque argument. `openPath` et `revealPath` n'acceptent que des emplacements issus d'un job ou de l'historique.

Le paquet désactive en plus l'exécution comme Node, les options Node et l'inspecteur, et contrôle l'intégrité de `app.asar`. **À revérifier à chaque version majeure d'Electron** avec `npm run test:e2e`.

### Bac à sable sous Ubuntu 23.10 et suivants

Ces versions réservent les espaces de noms utilisateur aux programmes munis d'un profil AppArmor.

- **Paquet deb** : installe ce profil. Le bac à sable est actif. C'est le paquet recommandé.
- **AppImage** : ne peut rien installer. Son lanceur ajoute `--no-sandbox` quand le système bloque les espaces de noms. L'application fonctionne, les autres protections restent, mais celle-ci manque.

## Mots de passe

Transmis au worker par `stdin` uniquement ; effacés de la mémoire du moteur après usage ; absents de l'historique, des journaux et des messages d'erreur. L'application ne les garde pas : « Recommencer » les redemande. JavaScript ne permet pas de garantir l'effacement des copies faites dans l'interface.

## Fichiers et journaux

- Les sources sont ouvertes en lecture seule et ne sont jamais supprimées.
- Le nettoyage exige deux preuves : le fichier est inscrit au manifeste du job **et** son nom contient l'identifiant du job.
- Les journaux sont locaux, limités à trois fichiers de 1 Mio, et les chemins y sont masqués.
- Aucune télémétrie, aucun compte. Aucune connexion réseau dans la configuration actuelle ; voir [LICENSING.md](LICENSING.md) pour la seule prévue.
- Le moteur est comparé à son empreinte de fabrication avant d'être lancé (voir [AUDIT_SECURITE.md](AUDIT_SECURITE.md)).

## Limites connues

- Un programme malveillant exécuté sous le même compte peut modifier les fichiers pendant une opération.
- Les attributs « téléchargé depuis Internet » (Mark of the Web, quarantaine macOS) ne sont pas recopiés sur les fichiers extraits.
- Sous Linux, Electron ne contrôle pas `app.asar` : vérifier la signature du paquet avant de l'installer.
