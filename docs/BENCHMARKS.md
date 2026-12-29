# Mesures de performance

**Objectif du cahier (7.4) : moins de 256 Mio de mémoire pour le moteur avec une source de 10 Gio. Mesuré : 8,2 Mio** en TAR.ZST rapide. Le maximum observé, tous formats et niveaux confondus, est de 191 Mio (7Z maximum, source de 64 Mio).

## Conditions

Project Archive 1.0.0, 30 décembre 2026. Linux 7.0.0-48, Intel Celeron N5095 (4 cœurs, 2,0 GHz, sans AVX), 31 Gio de RAM, disque interne. **La session de bureau restait ouverte** avec d'autres programmes : les durées sont indicatives, à 20 ou 30 % près. Les pics de mémoire, eux, ne dépendent pas de la charge.

Les données sont synthétiques, moitié texte répétitif et moitié bruit. Les ratios ne représentent donc pas vos fichiers, en particulier pour 7Z, dont le grand dictionnaire retrouve le bruit répété.

« Durée » comprend la relecture de vérification. « Pic RAM » est la valeur `VmHWM` du processus moteur.

## Niveaux

| Mesure | Source (Mio) | Final (Mio) | Durée (s) | Débit (Mio/s) | Pic RAM (Mio) |
|---|---:|---:|---:|---:|---:|
| ZIP rapide | 256 | 201,6 | 9,5 | 27 | 6,9 |
| ZIP équilibré | 256 | 170,1 | 19,6 | 13 | 6,8 |
| ZIP maximum | 256 | 168,4 | 29,7 | 9 | 6,8 |
| TAR.GZ rapide | 256 | 201,6 | 7,0 | 36 | 6,8 |
| TAR.GZ équilibré | 256 | 170,1 | 18,8 | 14 | 7,0 |
| TAR.GZ maximum | 256 | 168,4 | 30,4 | 8 | 6,7 |
| TAR.ZST rapide | 256 | 173,5 | 3,9 | 66 | 8,2 |
| TAR.ZST équilibré | 256 | 168,6 | 12,7 | 20 | 11,9 |
| TAR.ZST équilibré, multi-cœurs | 256 | 168,6 | 4,9 | 52 | 116,6 |
| TAR.ZST maximum | 64 | 40,7 | 65,9 | 1 | 95,9 |
| 7Z rapide | 64 | 42,3 | 35,3 | 2 | 14,5 |
| 7Z équilibré | 64 | 40,8 | 86,6 | 1 | 99,2 |
| 7Z maximum | 64 | 10,2 | 106,0 | 1 | 191,3 |

Sur cette machine, 7Z et TAR.ZST maximum sont très lents : à réserver à l'archivage.

## Gros fichiers (TAR.ZST rapide)

| Mesure | Source (Mio) | Final (Mio) | Durée (s) | Débit (Mio/s) | Pic RAM (Mio) | dont vérification et publication (s) |
|---|---:|---:|---:|---:|---:|---:|
| compression | 10 240 | 6 940,8 | 227,4 | 45 | 8,2 | 47,9 |
| compression | 4 096 | 2 775,9 | 62,8 | 65 | 8,2 | 13,8 |
| inspection | 4 096 | — | 8,4 | 490 | 7,7 | — |
| extraction | 4 096 | 4 096,0 | 25,2 | 163 | 7,5 | — |

De 256 Mio à 10 Gio, le pic reste à 8,2 Mio : la mémoire ne dépend pas de la taille du fichier.

## Nombreux petits fichiers

| Mesure | Fichiers | Durée (s) | Pic RAM (Mio) | Analyse (ms) |
|---|---:|---:|---:|---:|
| ZIP équilibré : compression | 10 000 | 2,0 | 12,2 | 84 |
| ZIP : inspection | 10 000 | 0,14 | 19,2 | — |
| ZIP : extraction | 10 000 | 1,4 | 9,1 | — |
| TAR.ZST équilibré : compression | 10 000 | 0,7 | 13,4 | 94 |
| TAR.ZST : inspection | 10 000 | 0,26 | 19,0 | — |
| TAR.ZST : extraction | 10 000 | 0,8 | 9,1 | — |
| ZIP rapide : compression | 50 000 | 7,0 | 34,9 | 444 |
| ZIP : inspection | 50 000 | 1,2 | 72,0 | — |
| ZIP : extraction | 50 000 | 6,9 | 20,1 | — |
| TAR.ZST rapide : compression | 50 000 | 1,9 | 22,6 | 356 |
| TAR.ZST : inspection | 50 000 | 1,9 | 70,1 | — |
| TAR.ZST : extraction | 50 000 | 4,2 | 7,9 | — |

Ici la mémoire suit le nombre d'éléments : la liste des fichiers est gardée, jamais leur contenu.

## Une ou plusieurs opérations (niveau rapide, 128 Mio chacune)

| Mesure | Durée (s) | Débit total (Mio/s) | Mémoire cumulée (Mio) |
|---|---:|---:|---:|
| ZIP seul | 3,0 | 43 | 6,7 |
| ZIP, trois à la fois | 5,7 | 68 | 20,4 |
| TAR.ZST seul | 3,8 | 34 | 8,5 |
| TAR.ZST, trois à la fois | 5,4 | 71 | 24,9 |

Lancer plusieurs opérations améliore le débit total, mais chacune prend plus de temps. Une seule reste le réglage par défaut.

## Processus Electron

| Processus | Au repos (Mio) | Pendant une compression (Mio) |
|---|---:|---:|
| Principal | 89 | 88 |
| Interface | 67 | 73 |
| Graphique et utilitaire | 51 | 53 |

Mémoire proportionnelle (PSS), source de 512 Mio. L'interface a affiché une image en 20 ms pendant l'opération. Elle ne reçoit que des événements, au plus quelques-uns par seconde.

## Refaire les mesures

```bash
npm run bench -- --scenario levels --size 256 --format zip,tar.zst --level fast,balanced,maximum
npm run bench -- --scenario big --size 4096 --format tar.zst --level fast --dir ~/essais
npm run bench -- --scenario many --files 50000
npm run bench -- --scenario concurrency --jobs 3 --size 128
```

Pour de gros volumes, `--dir` doit désigner un vrai disque : `/tmp` est souvent en mémoire. Prévoir environ trois fois la taille de la source.
