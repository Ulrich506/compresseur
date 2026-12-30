# Journal des décisions d'architecture

| N° | Décision | Raison | Alternative écartée |
|---|---|---|---|
| 1 | Panneau d’options à droite dès 1 024 px (`lg`), proportions 8/4 à partir de 1 280 px (`xl`) | **décision du propriétaire** sur le point « à décider » du cahier (5.2) : jamais sous la zone de dépôt, même à la taille minimale de la fenêtre | 1 280 px seulement, comme la maquette |
| 2 | Un processus worker par opération | un plantage ou une fuite reste isolé ; fermer l'entrée suffit à annuler | module natif chargé dans Electron |
| 3 | Fermeture de `stdin` = annulation | aucun worker orphelin si l'application disparaît | surveillance par PID |
| 4 | SQLite dans le worker, en mode service | pas de module natif à recompiler pour chaque Electron | `better-sqlite3` |
| 5 | Partiel caché dans la destination, puis renommage sans remplacement | même volume, donc atomique ; rien n'est écrasé | écrire dans `/tmp` puis copier |
| 6 | Relecture complète avant publication | seul moyen d'annoncer « vérifié » ; coûte une lecture | se fier à l'absence d'erreur d'écriture |
| 7 | Interface servie par `app://` | CSP réelle et origine stable, contrairement à `file://` | `file://` |
| 8 | Une seule opération active par défaut | cahier, 7.3 | exécution simultanée |
| 9 | Parallélisme limité à TAR.ZST et désactivé par défaut | seul codec retenu qui le propose sans autre pool de threads | Rayon |
| 10 | « Maximum » vaut 19 en Zstandard et 16 Mio de dictionnaire en 7Z | garde le moteur sous 256 Mio | niveau 22, dictionnaire de 64 Mio |
| 11 | RAR en lecture seule | licence UnRAR | — |
| 12 | Chiffrement AES-256 des formats, jamais ZipCrypto à la création | ZipCrypto est cassé | — |
| 13 | Volumes par découpage brut | identique pour tous les formats, réuni par `cat` | ZIP « spanned » |
| 14 | Le mot de passe n'est pas conservé pour « Recommencer » | limiter la durée de vie des secrets | mémoire du processus principal |
| 15 | Paquets AppImage et deb | l'AppImage ne s'installe pas ; le deb fournit le profil AppArmor nécessaire au bac à sable | Flatpak, Snap |
| 16 | Lanceur AppImage statique (`toolsets.appimage`) | l'ancien exige `libfuse2`, absente d'Ubuntu récent : l'AppImage ne démarrait pas | demander l'installation de `libfuse2` |
| 17 | Français seul ; l'anglais est affiché « à venir » | aucune traduction n'est prévue dans une phase du cahier | traduction partielle |
| 18 | En développement, Vite reçoit un nonce CSP aléatoire à chaque lancement | son client crée des balises `<style>` : le nonce les autorise seules | `unsafe-inline` |
| 19 | Balise `<progress>` native, sans valeur quand le total est inconnu | aucun style en ligne, aucun pourcentage inventé | `div` dont la largeur est calculée |
| 20 | États `starting` et `interrupted` distincts | « Initialisation » n’est pas une analyse, un arrêt brutal n’est pas une erreur du moteur | les confondre avec `analyzing` et `error` |
| 21 | Un dossier de moteur par système, contrôlé à la fabrication (`scripts/check-package.mjs`) | un paquet Windows avait embarqué le moteur Linux : la fabrication s’arrête désormais | un dossier commun |

## Fonctions volontairement absentes

Le cahier les décrit comme futures, sans les rattacher à une phase : règles d'exclusion personnalisées (6.5), reprise technique d'une opération interrompue (12.4), mise à jour automatique (15.3).
