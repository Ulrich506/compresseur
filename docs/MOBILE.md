# Étude : moteur Rust sur mobile (phase 9)

Aucune version mobile n'existe. Ce document décrit ce qui est réutilisable et ce qu'il faudrait écrire.

## Réutilisable tel quel

`archive-domain`, `archive-filesystem`, `archive-formats` et `archive-engine` sont des bibliothèques sans lien avec Electron. Les opérations s'appellent directement en Rust :

```rust
let ctx = JobContext::new(id, dossier_temporaire, &annulation, &|evenement| { /* interface */ });
archive_engine::compress(&demande, &ctx)?;
```

Progression, annulation et erreurs passent déjà par ces paramètres, sans variable globale.

## À écrire

| Sujet | Travail |
|---|---|
| Liaison | un crate `archive-mobile` exposant l'API à Kotlin et Swift ; UniFFI est le candidat naturel |
| Processus | iOS interdit les processus enfants : le moteur tournerait dans un fil d'exécution de l'application. L'isolation d'un plantage serait perdue |
| Accès aux fichiers | Android fournit des URI, pas des chemins ; iOS des URL à portée limitée. Le plus simple est de copier vers l'espace privé, au prix du double d'espace disque. L'alternative est d'abstraire l'ouverture des fichiers dans `archive-filesystem` |
| Publication | le renommage atomique n'est garanti que dans l'espace privé |
| Arrière-plan | service de premier plan sous Android, durée très limitée sous iOS |
| Mémoire | réduire le dictionnaire 7Z et le niveau Zstandard 19 |
| Licences | vérifier la compatibilité de la licence UnRAR avec chaque magasin d'applications |

## Ordre proposé

1. Compiler les quatre crates pour `aarch64-linux-android` et `aarch64-apple-ios`. Le code C et C++ (Zstandard, SQLite, UnRAR) est le principal risque.
2. Inspecter un ZIP depuis l'espace privé d'une application Android.
3. Décider alors entre copie et abstraction des fichiers, mesures à l'appui.

Ces compilations n'ont pas été essayées.
