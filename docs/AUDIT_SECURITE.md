# Audit de sécurité et de propriété intellectuelle

Version 1.0.0. Statuts : **testé**, **non testé**, **partiel**, **attente externe**, **non réalisable**.

## Constats, par priorité

| N° | Constat | Gravité | État |
|---|---|---|---|
| 1 | Le dépôt GitHub est **public** : tout le code source est lisible | critique | décision du propriétaire |
| 2 | La licence **Apache 2.0** autorise chacun à copier, modifier et vendre le code, et à en retirer un contrôle de licence | critique | décision du propriétaire ; [projet de remplacement](CLUF_PROJET.md) |
| 3 | Le moteur distribué contenait 143 chemins de la machine de fabrication, dont un nom de compte | moyenne | corrigé, testé |
| 4 | Le code du processus principal était livré lisible, noms compris | faible | corrigé, testé |
| 5 | Le moteur n'était couvert par aucun contrôle d'intégrité | moyenne | corrigé, testé |
| 6 | Outils de fabrication vulnérables (`tar` : gravité haute ; `minimatch`, `semver` : moyenne) | moyenne, non distribués | corrigé, 0 restante |
| 7 | `package-lock.json` était refusé par `npm ci` : la fabrication GitHub aurait échoué | fonctionnelle | corrigé |
| 8 | Les versions publiées n'avaient que des empreintes, sans signature | moyenne | signature prête, clé à créer |
| 9 | Dossier des journaux lisible par d'autres comptes (dans un dossier parent déjà fermé) | faible | corrigé pour les nouvelles installations |
| 10 | L'adresse électronique de l'auteur figure dans les commits publics | vie privée | décision du propriétaire |
| 11 | `chrono` 0.4.46 n'a plus de mainteneur (RUSTSEC-2026-0543) ; aucune faille connue | information | à surveiller |

Aucun secret, clé ou mot de passe réel dans le dépôt.

## Ce qui est exposé

Tout ce qui est installé chez un utilisateur peut être étudié. La seule protection forte d'un traitement est de ne pas le distribuer.

| Élément | Exposition | Protection |
|---|---|---|
| Interface et processus principal | extraits d'`app.asar` en une commande | réduits par esbuild et Vite (commentaires et noms locaux perdus), sans carte de sources |
| Moteur Rust | code machine | optimisé, symboles et chemins retirés |
| Algorithmes | ZIP, Zstandard, 7Z, UnRAR : bibliothèques publiques | **aucun algorithme secret à protéger** |
| Émission des licences | jamais distribuée | clé privée sur le serveur seulement |

### Pourquoi pas de traitement côté serveur

Le métier du logiciel est de compresser des fichiers locaux. Le déplacer obligerait à envoyer les fichiers des utilisateurs, supprimerait l'usage hors connexion et contredirait le cahier des charges (3.3), sans protéger de secret puisqu'il n'y en a pas. Seule l'émission des licences est côté serveur.

### Protection du code : options comparées

| Option | Décision | Raison |
|---|---|---|
| Réduction du code | retenue | plus petit, commentaires et noms locaux perdus, aucun risque |
| Moteur compilé, symboles retirés | retenue | déjà le composant le plus difficile à relire |
| Obfuscation JavaScript | écartée | réversible, ralentit, fréquemment signalée par les antivirus, complique le diagnostic |
| Bytecode V8 | écarté | lié à une version exacte d'Electron, incompatible avec les fusibles actuels |
| Compression de l'exécutable (UPX) | écartée | fausses alertes d'antivirus, casse les signatures |

Aucune de ces mesures n'empêche la rétro-ingénierie : elles la ralentissent. La version de développement (`npm run dev`) reste lisible.

## Intégrité

| Composant | Contrôle | Portée |
|---|---|---|
| Moteur (Windows, Linux) | SHA-256 rangé dans `app.asar`, revérifié avant un lancement si le fichier a changé | **testé** |
| Moteur (macOS) | signature du système ; `codesign` le modifie après le calcul de l'empreinte | **non testé** |
| `app.asar` (Windows, macOS) | contrôlé par Electron au chargement | **non testé** sur ces systèmes |
| `app.asar` (Linux) | Electron ne le contrôle pas ; vérifier le paquet avant installation | **non réalisable** dans l'application |
| Paquets publiés | SHA-256 et signature Ed25519 | **testé** localement |

Un moteur altéré n'est pas lancé : bandeau dans l'application, ligne dans le journal, bouton vers la page officielle. Aucun fichier n'est effacé. Une personne qui contrôle l'ordinateur peut modifier à la fois le moteur et son empreinte sous Linux ; ce contrôle vise les altérations accidentelles et les remplacements simples.

Il n'y a pas de mise à jour automatique, donc pas de canal de mise à jour à attaquer.

## Données locales

Base et journaux dans un dossier réservé à l'utilisateur (`0700`), licence en `0600`. Aucun mot de passe enregistré. Chemins masqués dans les journaux. La licence n'est pas un secret d'identification : elle n'a pas besoin du trousseau du système.

## Statut par demande

| Demande | Statut |
|---|---|
| Séparation du code privé et de la distribution publique | **attente externe** : `release.yml` sait publier dans un autre dépôt, à créer |
| Réduction du code, retrait des métadonnées | **testé** |
| Signature Windows et macOS, notarisation | **attente externe** : certificats ; configuration et contrôles prêts, **non testés** (l'outil de signature ne fonctionne pas sur la machine de développement) |
| Signature des versions (Ed25519) | **testé** avec une clé d'essai ; clé réelle à créer |
| Vérification d'intégrité | **testé** sous Linux, **partiel** ailleurs (voir ci-dessus) |
| Licences : émission, vérification, expiration, révocation, renouvellement | **testé** ; clé réelle et choix des fonctions payantes à faire |
| Démonstration à 2 USD | **attente externe** : compte marchand et hébergement ; service testé avec des avis simulés |
| API du service de licences | **testé** localement |
| Traitement métier côté serveur | **non réalisable** sans renoncer au fonctionnement local |

## Limites

- Un contrôle de licence local peut être retiré par une personne compétente. La signature empêche de **fabriquer** une licence, pas de modifier le programme.
- Une démonstration limitée dans le temps peut être prolongée en reculant l'horloge, jusqu'à la date de la dernière liste signée reçue.
- La limite de requêtes est tenue en mémoire : elle vaut pour un seul processus.
