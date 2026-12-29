# Journal des décisions d'architecture

| N° | Décision | Raison | Alternative écartée |
|---|---|---|---|
| 1 | Grille 8/4 à partir de 1 280 px (`xl`), comme la maquette | point « à décider » du cahier (5.2) : le comportement d'origine est gardé **en attendant la décision du propriétaire** | 1 024 px (`lg`) : deux colonnes dès la fenêtre minimale, mais étroites. Changer d'avis revient à remplacer `xl:` par `lg:` dans `HomePage.tsx` |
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

## Fonctions volontairement absentes

Le cahier les décrit comme futures, sans les rattacher à une phase : règles d'exclusion personnalisées (6.5), reprise technique d'une opération interrompue (12.4), mise à jour automatique (15.3).
