# CAHIER DES CHARGES FONCTIONNEL, UX/UI ET TECHNIQUE

## PROJECT ARCHIVE — Logiciel de compression et de décompression

| Champ | Valeur |
|---|---|
| Document | Cahier des charges de référence |
| Version | 1.1 (révision de cohérence) |
| Date | 18 décembre 2026 |
| Nom du produit | Project Archive (nom provisoire) |
| Type | Application desktop locale de gestion d'archives |
| Stack cible | Electron + React + TypeScript + Rust |
| Première plateforme de développement | Linux |
| Plateformes desktop visées | Linux, Windows et macOS |
| Évolution envisagée | Android et iOS, avec réutilisation du moteur Rust |
| Prototype de référence | `project-archive.zip`, généré avec Google AI Studio |

---

# 0. STATUT DU DOCUMENT ET RÈGLE DE RÉFÉRENCE

Ce document définit les exigences du véritable produit Project Archive. Il prend comme référence fonctionnelle et visuelle le prototype fourni dans `project-archive.zip`.

Le prototype actuel est une application React/TypeScript exécutée avec Vite dans un navigateur. Il contient quatre espaces — Accueil, Opérations, Historique et Paramètres — ainsi que des composants de sélection de fichiers, d'arborescence, de progression et de consultation détaillée.

**Le prototype n'est pas encore le logiciel final.** Il simule les traitements de compression, de décompression et d'inspection des archives. Il ne génère pas encore d'archives réellement compressées et ne doit pas être présenté comme le moteur final.

Les exigences de ce document sont réparties en trois catégories :

- **À conserver :** éléments visibles et comportements du prototype qui constituent la référence du produit.
- **À réaliser :** fonctions qui doivent devenir réellement opérationnelles avec Electron et Rust.
- **À décider ou à valider :** éléments qui nécessitent un choix technique, des tests ou une vérification de licence avant d'être annoncés comme disponibles.

En cas de divergence entre une maquette ou une interprétation improvisée et ce document, les exigences de ce cahier des charges prévalent. Les modifications de l'identité visuelle doivent être ciblées : il ne faut pas remplacer sans raison les éléments du prototype qui ont été validés.

# 1. PRÉSENTATION ET OBJECTIFS

## 1.1. Contexte

Project Archive est un logiciel desktop indépendant destiné à compresser et décompresser des fichiers, plusieurs fichiers et des dossiers complets. Il doit pouvoir traiter des projets informatiques, des logiciels, des sauvegardes, des documents et des répertoires volumineux.

L'utilisateur doit pouvoir sélectionner ou déposer ses éléments, configurer une opération, lancer le traitement, suivre sa progression et retrouver le résultat depuis l'application.

Le logiciel doit privilégier une expérience simple, une exécution locale, une bonne maîtrise de la mémoire vive, la préservation des fichiers originaux et une extraction sûre.

## 1.2. Objectifs principaux

1. Compresser un fichier, plusieurs fichiers ou un dossier complet.
2. Décompresser une archive entière ou une sélection d'éléments.
3. Inspecter une archive avant de l'extraire.
4. Préserver l'arborescence et les noms des fichiers.
5. Traiter de gros volumes sans charger intégralement les fichiers en RAM.
6. Garder l'interface réactive pendant les traitements.
7. Afficher une progression fiable, la vitesse, les volumes et les erreurs.
8. Permettre l'annulation et nettoyer les fichiers de travail incomplets.
9. Conserver un historique local, sans supprimer les fichiers du disque lors de son nettoyage.
10. Séparer complètement le moteur Rust de l'interface Electron pour préparer sa réutilisation sur mobile.

## 1.3. Principes non négociables

- Le fonctionnement principal est local et ne nécessite aucune connexion Internet.
- Aucun fichier utilisateur n'est envoyé à un serveur distant.
- Les originaux ne sont jamais supprimés automatiquement.
- Aucun fichier incomplet ne doit être présenté comme une archive terminée.
- Une archive externe est considérée comme potentiellement malveillante jusqu'à validation de ses chemins et de ses métadonnées.
- Les traitements lourds sont exécutés hors du processus de rendu React.
- Le moteur Rust ne dépend pas d'Electron, de React ou du navigateur.
- Chaque format affiché comme pris en charge doit réellement avoir été testé.
- Les données fictives et les fonctions simulées du prototype ne doivent pas subsister dans une version annoncée comme définitive.

# 2. UTILISATEURS ET CAS D'UTILISATION

## 2.1. Utilisateur cible

Le logiciel s'adresse à un utilisateur desktop qui souhaite gérer des archives sans devoir maîtriser des commandes système ou des paramètres complexes.

Les usages prioritaires sont :

- archiver un dossier de projet ou de logiciel ;
- envoyer ou conserver un ensemble de documents dans une seule archive ;
- extraire un ZIP téléchargé ;
- consulter le contenu d'une archive sans tout extraire ;
- extraire quelques fichiers précis ;
- créer des archives pour sauvegarde ou transfert ;
- vérifier qu'une archive générée est lisible.

## 2.2. Cas d'utilisation prioritaires

**CU-01 — Compresser un fichier.** L'utilisateur choisit un fichier, sélectionne le format et la destination, puis crée une archive.

**CU-02 — Compresser plusieurs fichiers.** L'utilisateur sélectionne plusieurs fichiers et les regroupe dans une archive unique.

**CU-03 — Compresser un dossier.** L'utilisateur choisit un répertoire ; le moteur parcourt son contenu récursivement et conserve sa structure.

**CU-04 — Inspecter une archive.** L'utilisateur sélectionne une archive ; le moteur lit son index (ZIP) ou parcourt le flux séquentiellement (TAR.GZ, TAR.ZST) et retourne une arborescence sans extraire le contenu.

**CU-05 — Extraire une archive complète.** L'utilisateur choisit une destination et extrait tous les éléments après contrôles de sécurité.

**CU-06 — Extraire une sélection.** L'utilisateur coche des fichiers ou dossiers dans l'arborescence et n'extrait que les éléments retenus.

**CU-07 — Gérer un conflit.** Le logiciel détecte les fichiers existants et applique la politique choisie, sans écrasement silencieux par défaut.

**CU-08 — Annuler une opération.** L'utilisateur demande l'arrêt ; le moteur ferme ses ressources, supprime ses sorties partielles et confirme l'annulation.

**CU-09 — Reprendre après erreur.** Lorsque les sources sont encore disponibles et que l'erreur est réessayable, l'utilisateur relance l'opération depuis sa fiche.

**CU-10 — Consulter l'historique.** L'utilisateur retrouve les détails des traitements passés ; supprimer une entrée ne supprime jamais l'archive réelle.

# 3. PÉRIMÈTRE ET PRIORITÉS

## 3.1. Version initiale — MVP

La première version distribuable doit se concentrer sur les fonctions fiables suivantes :

- application desktop Electron ;
- interface React/TypeScript issue du prototype ;
- sélection native des fichiers et dossiers ;
- compression et décompression ZIP ;
- compression et décompression TAR.ZST ;
- compression et décompression TAR.GZ ;
- inspection des archives prises en charge ;
- extraction sélective ;
- barre de progression et métriques ;
- annulation ;
- gestion des conflits ;
- vérification de l'archive et de l'extraction ;
- stockage local de l'historique et des paramètres ;
- gestion dédiée des fichiers temporaires ;
- protection contre les chemins d'extraction dangereux ;
- compilation et packaging de la première plateforme cible.

## 3.2. Fonctions à intégrer après validation du MVP

- support 7Z réel ;
- inspection et extraction RAR si une solution maintenue et compatible avec les conditions de redistribution est validée ;
- chiffrement avec des algorithmes modernes, selon les capacités réelles des formats ;
- archives multiparties ;
- règles d'exclusion personnalisées, désactivées par défaut ;
- reprise d'une opération interrompue lorsque le format et l'implémentation le permettent ;
- intégration mobile.

## 3.3. Hors périmètre initial

- stockage cloud ;
- compte utilisateur ou authentification ;
- synchronisation entre appareils ;
- partage de fichiers par serveur ;
- édition du contenu d'une archive sans extraction ;
- gestionnaire de fichiers généraliste ;
- service web distant.

# 4. STACK ET RESPONSABILITÉS TECHNIQUES

## 4.1. Stack officielle

| Élément | Technologie cible | Responsabilité |
|---|---|---|
| Application desktop | Electron | Fenêtres, cycle de vie, dialogues système, processus et intégration OS |
| Interface | React | Pages, composants et états visuels |
| Langage frontend | TypeScript | Contrats, logique de l'interface et validation côté renderer |
| Moteur | Rust | Parcours du système de fichiers, compression, extraction, inspection et vérification |
| Gestion des dépendances Rust | Cargo | Workspace et verrouillage des versions |
| Sérialisation | Serde / JSON | Échanges structurés |
| Base locale | SQLite | Historique, opérations et métadonnées persistantes |
| Préférences | SQLite ou fichier JSON versionné | Paramètres de l'application |
| Tests | Outils TypeScript et Rust | Tests unitaires, intégration, sécurité et performance |

Les versions exactes doivent être sélectionnées au début de l'implémentation, vérifiées pour leur compatibilité, puis verrouillées. Il ne faut pas ajouter une bibliothèque uniquement parce qu'elle est populaire.

## 4.2. Responsabilités d'Electron Main

Le processus principal Electron doit :

- créer et gérer les fenêtres ;
- gérer le cycle de vie de l'application ;
- ouvrir les dialogues natifs de sélection de fichiers et de dossiers ;
- valider les requêtes provenant du renderer ;
- lancer et superviser les processus Rust ;
- appliquer la limite de concurrence des opérations ;
- recevoir les événements du moteur ;
- transmettre des événements filtrés et typés au renderer ;
- enregistrer les résultats et l'historique ;
- ouvrir le dossier ou révéler un fichier via les fonctions système autorisées ;
- gérer les notifications et les paramètres ;
- gérer proprement la fermeture de l'application avec des traitements actifs.

Electron ne doit pas compresser les fichiers et ne doit pas effectuer une lecture intégrale de gros fichiers pour les transférer au renderer.

## 4.3. Responsabilités du renderer React

Le renderer doit :

- présenter l'interface ;
- gérer les interactions ;
- afficher les listes, arbres, états et métriques ;
- transmettre des commandes validées via une API limitée exposée par preload ;
- recevoir les événements de progression ;
- ne pas accéder directement au système de fichiers ;
- ne pas lancer de processus système ;
- ne pas transporter le contenu binaire des fichiers dans IPC.

## 4.4. Responsabilités du moteur Rust

Le moteur Rust est responsable de toute logique sensible au volume et au système de fichiers :

- analyse des sources ;
- parcours récursif des dossiers ;
- sélection et normalisation des chemins ;
- compression et décompression ;
- inspection des structures d'archives ;
- extraction sélective ;
- vérification des contrôles d'intégrité propres à chaque format (voir 6.4) ;
- calcul des métriques ;
- gestion des erreurs ;
- création et nettoyage des fichiers temporaires ;
- prévention des extractions hors destination ;
- annulation contrôlée.

Le cœur métier doit être testable en ligne de commande et par tests automatisés sans démarrer Electron.

# 5. CAHIER DES CHARGES UX/UI — RÉFÉRENCE DU PROTOTYPE

Cette section fixe les positions, dimensions, hiérarchies et comportements visuels à respecter. Le but est de conserver l'identité du prototype apprécié par le commanditaire, tout en garantissant sa cohérence dans une vraie fenêtre desktop.

## 5.1. Principes visuels

- Style desktop moderne, sobre et minimaliste.
- Interface dense mais lisible ; éviter les grands espaces inutiles.
- Cartes et panneaux avec bordures fines ; pas d'ombres excessives.
- Coins arrondis modérés et cohérents.
- Une couleur d'accent principale bleue pour les actions standard et la sélection.
- Vert pour les réussites, ambre pour les avertissements/annulations, rouge pour les erreurs/destructions.
- Icônes de la même famille visuelle ; le prototype utilise Lucide.
- La typographie principale reprend Plus Jakarta Sans avec des polices système de secours.
- Les chemins, noms techniques, tailles et valeurs numériques peuvent utiliser IBM Plex Mono ou une police monospace de secours.
- Les chiffres de taille, vitesse, progression et durée doivent utiliser des chiffres tabulaires pour éviter les décalages visuels.
- Respecter le réglage système de réduction des animations.

## 5.2. Dimensions de référence

Les valeurs ci-dessous reprennent les proportions du prototype ou fixent une cible de réalisation lorsqu'une dimension n'est pas codée précisément.

| Zone | Dimension / règle cible |
|---|---|
| Barre latérale desktop | 236 px de largeur, fixe |
| En-tête supérieur de contenu | 56 px de hauteur |
| Largeur maximale du contenu | 1 240 px, centré |
| Marge horizontale du contenu | 16 px sur petit écran, 24 px sur écran moyen, 32 px sur écran large |
| Espacement vertical principal | 20 à 24 px entre groupes majeurs |
| Espacement entre colonnes | 24 px |
| Grille principale Accueil | 12 colonnes ; contenu principal 8/12, panneau de configuration 4/12 à partir de 1 280 px de largeur de fenêtre (breakpoint `xl` du prototype) ; en dessous, les colonnes s'empilent |
| Largeur maximale Paramètres | 920 px |
| Liste des éléments sélectionnés | hauteur maximale de référence 420 px avec défilement |
| Arborescence d'archive | hauteur maximale de référence 380 px avec défilement |
| Tableau Historique | largeur minimale de contenu de référence 760 px ; défilement horizontal si nécessaire |
| Fenêtre desktop recommandée | minimum fonctionnel 1 040 × 680 px (disposition en une colonne) ; confort recommandé 1 280 × 800 px ou plus (disposition 8/4) |

L'interface doit rester utilisable à une taille inférieure au minimum recommandé, mais certains panneaux peuvent s'empiler verticalement ou nécessiter le défilement.

**À décider :** le prototype n'active la grille 8/4 qu'à partir de 1 280 px, donc pas à la taille minimale de 1 040 px. Soit on conserve ce comportement, soit on abaisse le breakpoint à 1 024 px (`lg`) pour que la fenêtre minimale affiche déjà deux colonnes. Le choix doit être documenté avant la Phase 1.

## 5.3. Palette et tokens

### Thème clair — valeurs de référence

| Token | Valeur |
|---|---|
| Fond général | `#F4F5F7` |
| Panneau / carte | `#FFFFFF` |
| Surface secondaire | `#F8F9FB` |
| Bordure | `#E3E7ED` |
| Texte principal | `#0F172A` |
| Texte secondaire | `#475569` |
| Texte discret | `#64748B` |
| Accent principal | bleu de la gamme `#2563EB` |

### Thème sombre — valeurs de référence

| Token | Valeur |
|---|---|
| Fond général | `#0D1117` |
| Panneau / carte | `#141921` |
| Surface secondaire | `#1A212C` |
| Bordure | `#232B38` |
| Texte principal | `#E6ECF2` |
| Texte secondaire | `#9BA7B8` |
| Texte discret | `#768396` |
| Accent principal | bleu de la gamme `#3B82F6` |

Ces couleurs doivent être centralisées en variables de thème. Éviter de multiplier les valeurs hexadécimales directement dans les composants.

## 5.4. Shell global de l'application

### Barre latérale gauche

Position : fixe à gauche, pleine hauteur de la fenêtre, largeur cible 236 px sur desktop.

En-tête de la barre latérale :
- logo de Project Archive à gauche ;
- nom « Project Archive » à côté ;
- hauteur alignée sur l'en-tête supérieur, soit environ 56 px ;
- clic sur le bloc de marque : retour à Accueil.

Navigation verticale principale, dans cet ordre :
1. Accueil — icône maison ;
2. Opérations — icône d'activité ;
3. Historique — icône d'historique ;
4. Paramètres — icône engrenage.

Règles de navigation :
- icône à gauche du libellé ;
- toute la ligne est cliquable ;
- l'entrée active possède un fond de sélection discret et une icône bleue ;
- l'entrée Opérations affiche un badge numérique lorsqu'il existe des opérations actives ;
- l'état actif doit être accessible et identifiable autrement que par la couleur seule.

Zone utilitaire en bas de la barre latérale :
- commande Thème clair / Thème sombre ;
- entrée « À propos » ou informations de version dans le produit final ;
- le libellé « Prototype local simulé » du prototype doit être remplacé par la version réelle, l'état de mise à jour ou les informations du produit.

Sous 768 px de largeur (breakpoint `md` du prototype), la barre latérale devient un tiroir superposé avec fond assombri, bouton de fermeture et fermeture au clic extérieur.

### En-tête supérieur du contenu

Position : en haut de la zone centrale, hauteur 56 px, bordure inférieure fine.

Contenu de gauche :
- bouton de menu sur petite fenêtre ;
- titre de la page active ;
- séparateur discret ;
- sous-titre contextuel sur largeur suffisante.

Contenu de droite :
- indicateur cliquable du nombre d'opérations actives si au moins une opération est active ;
- cet indicateur mène à Opérations.

L'en-tête ne doit pas être confondu avec la barre de titre native Electron. Pour la première version, conserver de préférence le cadre natif du système. Une barre de titre personnalisée n'est autorisée que si sa gestion multiplateforme est correctement spécifiée et testée.

### Zone centrale

- la zone prend tout l'espace restant ;
- elle seule défile verticalement, sans faire défiler la barre latérale ;
- contenu centré avec largeur maximale de 1 240 px ;
- padding vertical de référence : 24 px ;
- les cartes s'alignent sur une grille cohérente ;
- éviter le défilement horizontal global.

## 5.5. Page Accueil — structure commune

L'accueil est l'espace de travail prioritaire.

En haut de la page :
- un sélecteur segmenté « Compresser » / « Décompresser » ;
- mode sélectionné visuellement avec contraste suffisant ;
- une courte indication du fonctionnement local, sans prétendre que le moteur est simulé dans la version finale.

Le contenu principal utilise deux colonnes sur grand écran :
- gauche : 8 colonnes sur 12 ;
- droite : 4 colonnes sur 12 ;
- écart horizontal de 24 px ;
- alignement en haut.

Sur fenêtre plus étroite, les colonnes s'empilent dans cet ordre : zone de sélection, liste ou arborescence, puis configuration/options.

## 5.6. Accueil — mode Compresser

### Colonne gauche

**A. Zone de dépôt**

Elle occupe la largeur de la colonne gauche et constitue le premier bloc.

État sans sélection :
- bordure en pointillés ;
- fond secondaire ;
- icône centrale de dépôt ;
- texte principal : « Déposez vos fichiers ou dossiers ici » ;
- texte secondaire indiquant que la structure est conservée et que les fichiers cachés ne sont pas exclus sans règle explicite ;
- deux boutons : « Ajouter des fichiers » et « Ajouter un dossier ».

État compact, lorsque des éléments sont déjà sélectionnés :
- hauteur réduite ;
- icône, texte et boutons restent visibles ;
- la sélection ne disparaît pas lors d'un nouvel ajout.

Comportements :
- accepter un ou plusieurs fichiers ;
- accepter un dossier complet ;
- accepter le glisser-déposer ;
- accepter l'ajout successif de plusieurs sélections ;
- afficher un état visuel pendant le survol et le dépôt ;
- empêcher le double ajout involontaire d'un même chemin dans la même sélection ;
- afficher les erreurs d'accès ou les fichiers ignorés avec une explication.

**B. État sans sélection**

Sous la zone de dépôt, présenter les cartes de jeux de démonstration du prototype uniquement en mode démo ou dans une zone d'aide clairement identifiée. Dans le produit distribué, elles ne doivent pas être confondues avec les vrais fichiers de l'utilisateur.

**C. Résumé et liste des éléments sélectionnés**

Quand une sélection existe, afficher un panneau contenant :
- nombre d'éléments sélectionnés ;
- nombre total de fichiers ;
- nombre total de dossiers ;
- volume total ;
- action « Vider la sélection » à droite ;
- liste défilante des éléments, hauteur maximale de référence 420 px.

Chaque ligne doit afficher :
- icône fichier ou dossier ;
- nom ;
- indication éventuelle « Fichier caché inclus » ;
- type MIME pour un fichier ou nombre de fichiers/sous-dossiers pour un dossier ;
- sous-dossiers techniques détectés, sans les exclure automatiquement ;
- taille ;
- action de retrait individuelle.

Le bas du panneau affiche une note sur la conservation de la structure et les dossiers techniques repérés. Les dossiers `.git`, `node_modules`, `vendor`, `.config`, `build` et `dist` ne sont jamais exclus implicitement.

### Colonne droite — Configuration de l'archive

La colonne droite est un panneau vertical, largeur 4/12, padding de référence 20 px.

Ordre des éléments :

1. Titre « Configuration de l'archive ».
2. **Format** : grille de choix en deux colonnes, avec libellé, extension et courte description de la capacité. Un format non encore opérationnel (7Z et RAR dans le prototype) est désactivé et clairement marqué « À venir » ; il ne doit pas pouvoir être sélectionné.
3. **Niveau de compression** : trois choix verticaux — Rapide, Équilibré, Maximum. Équilibré est la valeur par défaut. Chaque choix possède une courte explication. Les niveaux doivent être interprétés par format ; ne pas afficher de promesse de ratio garantie.
4. **Nom de l'archive** : champ texte ; extension affichée séparément et calculée selon le format ; validation des caractères interdits et des noms vides.
5. **Destination** : composant de sélection du dossier cible ; chemin affiché lisiblement ; bouton de sélection natif.
6. **Résumé estimatif** : nom cible, volume source et estimation éventuelle. Si l'estimation n'est pas fiable, afficher « estimation indisponible » plutôt qu'un chiffre inventé.
7. **Action principale** : bouton pleine largeur « Lancer la compression » ; désactivé si la sélection, le nom ou la destination n'est pas valide.

La case de simulation d'erreur présente dans le prototype est exclusivement un outil de développement. Elle doit disparaître des versions utilisateur.

### Validation de la demande de compression

Avant de démarrer, vérifier :
- au moins un élément source ;
- existence des sources ;
- droits de lecture ;
- destination sélectionnée et accessible ;
- espace disque disponible lorsque l'estimation est possible ;
- nom valide ;
- destination différente d'une source lorsqu'elle provoquerait une inclusion récursive ;
- absence de collision non résolue.

## 5.7. Accueil — mode Décompresser

Le mode Décompresser conserve la même grille 8/4.

### Colonne gauche

**A. Zone de dépôt d'archive**

- bordure pointillée ;
- icône archive ;
- texte « Déposez une archive ici » ;
- texte secondaire qui n'énumère que les formats réellement supportés par la version ;
- bouton « Parcourir une archive » ;
- état compact une fois une archive chargée.

Le logiciel ne doit pas choisir silencieusement le premier fichier d'une sélection multiple. Le MVP accepte une archive par demande d'inspection ; une file de plusieurs archives pourra être ajoutée ensuite.

**B. État sans archive**

Dans la zone sous le dépôt, afficher les archives de démonstration uniquement en mode de démonstration. Dans le produit réel, cet espace pourra présenter des instructions ou les dernières archives récemment inspectées, sans inventer des archives présentes sur le disque.

**C. Fiche synthétique de l'archive chargée**

Une fois l'inspection terminée, afficher :
- icône d'archive ;
- nom du fichier ;
- format détecté à partir du contenu ;
- taille compressée ;
- taille totale annoncée/détectée après extraction ;
- nombre de fichiers ;
- action « Changer d'archive ».

Les valeurs inconnues doivent être signalées comme inconnues et non remplacées par des valeurs fictives.

**D. Arborescence de l'archive**

Barre d'outils au-dessus de l'arborescence :
- champ de recherche « Filtrer dans l'archive… » ;
- « Tout sélectionner » ;
- « Désélectionner » ;
- « Tout déplier » ;
- « Réduire ».

Arborescence :
- dossiers développables/réductibles ;
- cases à cocher tri-états (coché, décoché, partiellement coché) ;
- icône de dossier ou fichier ;
- nom et chemin logique ;
- indication « caché » lorsque pertinent ;
- taille par ligne ;
- date de modification si disponible ;
- indentation visuelle cohérente par niveau ;
- défilement interne avec hauteur maximale de référence 380 px.

La sélection d'un dossier sélectionne ses fichiers descendants. Les dossiers vides peuvent être affichés mais doivent être traités correctement lors de l'extraction.

Le filtrage ne doit pas modifier la sélection sous-jacente. Les résultats masqués par une recherche restent sélectionnés tant que l'utilisateur ne les désélectionne pas explicitement.

### Colonne droite — Options d'extraction

Ordre des éléments :

1. Titre « Options d'extraction ».
2. Résumé de la sélection : nombre d'éléments retenus et volume à extraire.
3. **En cas de conflit de nom** : choix Renommer, Ignorer, Remplacer.
   - Renommer est le choix par défaut le plus sûr.
   - Ignorer ne touche pas au fichier existant.
   - Remplacer doit présenter un avertissement très clair et être explicitement choisi.
4. **Destination** : sélection du dossier cible.
5. **Action principale** : « Lancer l'extraction » ou « Extraire la sélection (N) » selon le cas.

La case « Simuler une erreur d'intégrité CRC » du prototype est réservée au développement et doit être retirée du produit final.

Le bouton est désactivé si aucune archive n'est inspectée, si aucun fichier n'est sélectionné ou si la destination est invalide.

## 5.8. Page Opérations

La page affiche le suivi des tâches actives et terminées.

### Bandeau de synthèse

En haut, quatre cartes de métriques, alignées sur une grille :
1. En cours ;
2. Terminées ;
3. Erreurs / Annulées ;
4. Volume traité.

Chaque carte affiche un libellé discret et une valeur plus grande, en chiffres tabulaires.

### Filtres et actions

Sous les métriques, à gauche, onglets segmentés :
- Toutes ;
- Actives ;
- Terminées ;
- Alertes.

Les nombres associés se mettent à jour immédiatement.

À droite, action « Effacer les opérations terminées » si des opérations finalisées existent. Elle ne supprime pas les fichiers résultats et ne doit pas supprimer les entrées de l'historique sans action distincte.

### Carte d'opération

Une carte par opération, avec les informations suivantes :

Ligne supérieure :
- nom de l'archive ou de la source ;
- type Compression / Extraction ;
- format ;
- élément en cours de traitement ;
- badge de statut ;
- pourcentage.

Au centre :
- barre de progression pleine largeur ;
- 100 % uniquement quand le traitement est effectivement finalisé et vérifié.

Sous la barre :
- volume traité / volume total ;
- vitesse ;
- durée écoulée ;
- estimation restante ;
- erreur explicite le cas échéant.

Actions à droite ou en bas selon largeur :
- Annuler pour une tâche active ;
- Recommencer pour une erreur réessayable ;
- Détails ;
- Ouvrir le dossier de résultat lorsque l'opération a réussi.

### Détails d'une opération

La modale de détails doit présenter :
- identifiant de tâche ;
- nom et type ;
- format et niveau ;
- source(s) et destination ;
- date de lancement et date de fin ;
- progression et statistiques ;
- étapes horodatées ;
- avertissements et erreurs ;
- résultat de la vérification ;
- actions valides selon le statut.

Les chemins complets doivent être consultables, copiables si possible, mais ne doivent pas être tronqués sans possibilité de voir la valeur complète.

### États vides

Si aucune opération n'existe, afficher une carte centrale avec une explication et un bouton « Aller à l'Accueil ». Si un filtre ne trouve rien, afficher un message spécifique et ne pas laisser croire qu'aucune opération n'a jamais existé.

## 5.9. Page Historique

### Barre de recherche et filtres

Dans une carte en haut de page :
- champ de recherche flexible, occupant la largeur disponible ;
- filtre Type : Tous, Compression, Extraction ;
- filtre Format ;
- filtre État : Tous, Terminé, Annulé, Erreur ;
- bouton Actualiser.

Sous les filtres :
- nombre d'entrées affichées ;
- rappel indiquant que retirer une entrée ne supprime pas le fichier sur le disque ;
- action Réinitialiser les filtres si des filtres sont actifs ;
- action Vider l'historique, avec confirmation explicite.

### Tableau

Colonnes de référence, dans cet ordre :
1. Nom ;
2. Opération ;
3. Format ;
4. Date ;
5. Durée ;
6. Origine → Final ;
7. État ;
8. Actions.

Le tableau doit être triable lorsque cela apporte une valeur utile, notamment par date, nom et taille. Les lignes doivent rester compactes et lisibles. Sur petite largeur, le tableau doit défiler horizontalement plutôt que casser les colonnes.

Actions par entrée :
- consulter les détails ;
- ouvrir/révéler le résultat si celui-ci existe réellement ;
- supprimer l'entrée de l'historique.

### Détail historique

La modale affiche toutes les informations persistées disponibles, le statut final, les métriques et le message d'erreur éventuel. Pour un résultat supprimé ou déplacé, l'action d'ouverture doit afficher une erreur claire plutôt que faire semblant de réussir.

### Persistance

L'historique doit survivre à la fermeture et au redémarrage de l'application. La suppression de l'historique ne touche jamais aux archives, aux sources ou aux dossiers de l'utilisateur.

## 5.10. Page Paramètres

La page conserve une largeur maximale de référence de 920 px et présente des sections verticales sous forme de cartes blanches/sombres, espacées régulièrement.

Chaque ligne comprend :
- titre à gauche ;
- courte description sous le titre ;
- contrôle associé à droite ;
- sur petit écran, le contrôle passe sous le texte sans chevauchement.

### Section Général

- Langue de l'interface : Français / English lorsque la traduction est complète.
- Apparence : Clair / Sombre.
- Dossier de destination par défaut : sélecteur natif.
- Comportement après lancement : rester sur Accueil ou afficher Opérations ; l'ouverture du dossier à la fin peut être une option distincte.
- Notifications discrètes : activation/désactivation.

Ne pas proposer une langue comme disponible tant que tous les libellés et messages ne sont pas traduits.

### Section Compression

- Format par défaut, parmi les formats réellement opérationnels.
- Niveau de compression par défaut : Rapide, Équilibré, Maximum.
- Conserver l'arborescence.
- Inclure les fichiers cachés.
- Ne pas exclure `.git`, `node_modules`, `vendor`, `.config`, `build` ou `dist` par défaut.

### Section Gestion des ressources

- Nombre maximal d'opérations simultanées.
- Traitements parallèles multi-cœurs si pris en charge par le format.
- Répertoire temporaire dédié.
- Nettoyage des fichiers temporaires à la fermeture.

L'interface doit expliquer que davantage de concurrence augmente potentiellement la mémoire et l'utilisation CPU. Une seule opération simultanée constitue la valeur prudente par défaut pour le premier MVP.

### Section Confidentialité et maintenance

- Indication claire « Fonctionnement local ».
- Engagement de préservation des originaux.
- Action « Vérifier et nettoyer » pour les fichiers temporaires appartenant à l'application.
- Nombre d'entrées d'historique et action de nettoyage avec confirmation.
- Informations de version et diagnostic local.

### Réinitialisation

Le bouton « Réinitialiser les paramètres par défaut » rétablit uniquement les préférences. Il ne doit pas effacer l'historique, les archives, les fichiers sources ou les résultats.

## 5.11. Composants transversaux et fenêtres modales

Prévoir des composants réutilisables pour :
- badge de statut ;
- zone de dépôt ;
- sélecteur de destination ;
- ligne d'opération ;
- arborescence ;
- notification/toast ;
- confirmation destructive ;
- détails d'opération ;
- détails d'historique ;
- boîte À propos.

Les modales doivent :
- avoir un titre explicite ;
- posséder une action principale et une action secondaire ;
- pouvoir être fermées par Escape lorsque cela ne risque pas d'annuler une opération dangereusement ;
- conserver le focus dans la modale ;
- rendre le fond inactif ;
- afficher clairement les avertissements.

## 5.12. Responsive et accessibilité

Même si la cible principale est desktop :
- à largeur réduite, la sidebar devient un tiroir ;
- les deux colonnes de l'Accueil s'empilent ;
- les boutons peuvent passer à la ligne ;
- les tableaux utilisent un défilement interne ;
- aucune information ne doit être cachée définitivement ;
- le focus clavier doit être visible ;
- les boutons doivent avoir des noms accessibles ;
- les cases tri-états doivent exposer leur état ;
- les couleurs ne doivent pas être le seul moyen d'identifier un statut ;
- l'application doit respecter `prefers-reduced-motion`.

# 6. FONCTIONNALITÉS MÉTIER DÉTAILLÉES

## 6.1. Admission des fichiers

- Autoriser un fichier individuel, plusieurs fichiers ou un dossier.
- Conserver les chemins relatifs nécessaires à la reconstruction de l'arborescence.
- Calculer les tailles et compteurs sans charger le contenu complet des fichiers.
- Repérer les fichiers cachés selon les règles propres au système.
- Ne pas exclure automatiquement les dossiers techniques.
- Afficher et gérer les éléments inaccessibles, les liens symboliques et les fichiers spéciaux selon les règles de sécurité.
- Détecter les doublons de sélection par chemin canonique ou identité du fichier lorsque possible.
- Ne pas traverser les liens symboliques automatiquement.
- Prévenir l'inclusion récursive de l'archive de sortie à l'intérieur de son propre dossier source.

## 6.2. Compression

La compression doit suivre les étapes suivantes :

1. Validation de la demande.
2. Analyse du périmètre source.
3. Calcul des métriques initiales et détection des avertissements.
4. Création d'un fichier temporaire dédié.
5. Lecture progressive des entrées.
6. Compression en streaming.
7. Écriture de l'archive.
8. Finalisation du format et fermeture des ressources.
9. Vérification de la structure et des contrôles disponibles.
10. Publication du résultat dans la destination finale.
11. Mise à jour de l'historique.
12. Nettoyage des fichiers temporaires résiduels appartenant à l'opération.

En cas d'échec avant publication, la sortie partielle ne doit pas remplacer une archive existante.

## 6.3. Décompression

La décompression doit suivre les étapes suivantes :

1. Identifier réellement le format, sans se fier uniquement à l'extension.
2. Lire et valider les métadonnées de l'archive.
3. Afficher le contenu et les avertissements.
4. Laisser l'utilisateur choisir les entrées et la destination.
5. Normaliser chaque chemin d'entrée.
6. Contrôler qu'aucun chemin ne sort de la destination autorisée.
7. Appliquer la politique de conflit.
8. Extraire les données progressivement vers un dossier temporaire contrôlé ou vers une zone de staging adaptée.
9. Vérifier les données disponibles (CRC, tailles, empreintes lorsque prévues).
10. Publier les résultats selon une stratégie contrôlée.
11. Enregistrer l'opération et nettoyer les temporaires.

L'extraction sélective doit conserver la relation parent/enfant des dossiers sélectionnés.

## 6.4. Formats et niveaux de compression

### Formats du MVP

| Format | Créer | Lire / inspecter | Extraire | Statut cible |
|---|---:|---:|---:|---|
| ZIP | Oui | Oui | Oui | MVP obligatoire |
| TAR.ZST | Oui | Oui | Oui | MVP obligatoire |
| TAR.GZ | Oui | Oui | Oui | MVP obligatoire |
| 7Z | Après validation | Après validation | Après validation | Extension prioritaire, pas de fausse promesse |
| RAR | Non garanti | Selon bibliothèque validée | Selon bibliothèque validée | Étude ultérieure, contraintes de licence à vérifier |

Les formats TAR.ZST et TAR.GZ combinent un empaquetage TAR et un algorithme de compression. Le logiciel doit utiliser les extensions cohérentes `.tar.zst` et `.tar.gz` (et éventuellement accepter `.tgz` comme alias à la lecture).

### Niveaux

- **Rapide :** privilégier la vitesse et limiter le temps CPU.
- **Équilibré :** compromis par défaut entre taille et durée.
- **Maximum :** privilégier la réduction de taille en acceptant un coût CPU et un temps supérieurs.

Le réglage doit être mappé à des niveaux propres à chaque codec. L'interface ne doit jamais promettre le même ratio ou le même comportement entre les formats.

### Particularités par format

| Aspect | ZIP | TAR.GZ | TAR.ZST |
|---|---|---|---|
| Index du contenu | Oui (répertoire central) : inspection quasi instantanée | Non : lecture séquentielle du flux complet | Non : lecture séquentielle du flux complet |
| Extraction sélective | Accès direct aux entrées | Décompression du flux jusqu'aux entrées voulues | Décompression du flux jusqu'aux entrées voulues |
| Contrôle d'intégrité | CRC32 par entrée | CRC32 du flux gzip (en fin de flux) | Somme de contrôle de contenu Zstandard, à activer à la création |
| Permissions et exécutable | Limités | Conservés | Conservés |

Conséquences à respecter :
- l'inspection d'une grosse archive TAR.* peut être longue ; l'interface doit l'indiquer et permettre de l'annuler ;
- l'extraction sélective d'un TAR.* n'économise pas la lecture de l'archive, seulement l'écriture sur disque ;
- l'intégrité d'un TAR.* n'est établie qu'à la fin du flux : un fichier extrait ne doit pas être présenté comme vérifié avant cette étape ;
- l'activation de la somme de contrôle Zstandard à la création est obligatoire pour pouvoir annoncer une vérification sur TAR.ZST.

## 6.5. Fichiers cachés et dossiers techniques

Les fichiers cachés et dossiers de projet doivent être inclus par défaut. Aucun filtrage silencieux ne doit exclure `.git`, `node_modules`, `vendor`, `.config`, `build`, `dist` ou un dossier similaire.

Une future fonction de règles d'exclusion devra être :
- facultative ;
- visible avant le lancement ;
- modifiable par l'utilisateur ;
- présentée dans le résumé de l'opération ;
- désactivée par défaut.

## 6.6. Métadonnées et arborescence

Conserver dans la mesure supportée par le format et le système cible :
- nom et extension ;
- structure des dossiers ;
- dossiers vides ;
- date de modification ;
- permissions standard et caractère exécutable lorsque pertinent.

Ne pas restaurer automatiquement les privilèges élevés, SUID/SGID, propriétaires ou ACL sensibles dans le MVP. Le comportement concernant les attributs étendus doit être documenté par plateforme.

## 6.7. Liens symboliques et fichiers spéciaux

- Ne pas suivre automatiquement les liens symboliques lors de la compression.
- Définir une stratégie explicite de conservation des liens symboliques si elle est prise en charge.
- Refuser les liens d'extraction absolus ou sortant de la destination.
- Ne pas traiter sockets, périphériques et FIFO comme des fichiers ordinaires.
- Tester les différences de comportement entre Linux, Windows et macOS.

# 7. MÉMOIRE, CPU ET PERFORMANCE

## 7.1. Lecture et écriture en streaming

Il est interdit de lire systématiquement le contenu complet d'un fichier en mémoire avant compression ou extraction.

Toutes les opérations principales doivent utiliser des flux et des buffers de taille contrôlée. La taille des buffers sera décidée par benchmark et centralisée dans la configuration du moteur.

Un fichier de plusieurs gigaoctets doit pouvoir être traité sans consommation RAM proportionnelle à sa taille.

## 7.2. Dossiers contenant de nombreux fichiers

L'implémentation doit également limiter les structures en mémoire pour les dossiers contenant des dizaines ou centaines de milliers d'entrées.

Certaines bibliothèques ZIP gardent des métadonnées jusqu'à la finalisation. Cette consommation doit être mesurée. Si elle devient significative, prévoir une stratégie de stockage temporaire des métadonnées ou un format adapté.

## 7.3. Concurrence

- Une seule opération lourde active par défaut dans le MVP.
- Une file d'attente explicite pour les demandes suivantes.
- La limite de concurrence configurée doit être réellement appliquée par le gestionnaire de tâches.
- Ne pas lancer une tâche Rust par fichier.
- La parallélisation interne n'est activée que lorsque le format et la bibliothèque le permettent.
- Rayon et Tokio ne doivent pas être ajoutés ou activés sans justification mesurée.
- Éviter de cumuler plusieurs pools de threads qui surconsomment CPU et mémoire.

## 7.4. Cibles mesurables

Objectif de référence à vérifier sur une machine de test définie : viser un pic mémoire du moteur Rust inférieur à 256 Mio lors du traitement en streaming d'un fichier source de 10 Gio, si le format et la bibliothèque permettent de respecter cette cible. Cette valeur est un objectif de benchmark, pas une garantie universelle.

Mesurer séparément :
- mémoire du processus Electron ;
- mémoire du processus Rust ;
- CPU ;
- débit ;
- nombre de fichiers ;
- temps d'analyse ;
- temps de finalisation ;
- taille finale.

Les tests doivent couvrir un gros fichier et un grand nombre de petits fichiers : ces deux cas ne sollicitent pas la mémoire de la même façon.

# 8. FICHIERS TEMPORAIRES, ATOMICITÉ ET RÉCUPÉRATION

## 8.1. Répertoire temporaire

Créer un répertoire isolé appartenant à l'application, sous le répertoire temporaire du système ou un emplacement configuré. Ne jamais utiliser un répertoire temporaire global comme cible de nettoyage.

Chaque opération reçoit un identifiant unique et un sous-répertoire propre.

Exemple conceptuel :

```text
ProjectArchive-temp/
  jobs/
    <job-id>/
      staging/
      partial/
      metadata/
```

## 8.2. Publication d'une archive créée

- écrire d'abord dans un fichier temporaire ;
- fermer et finaliser l'archive ;
- vérifier la structure et les contrôles disponibles ;
- s'assurer que la destination ne sera pas écrasée sans politique explicite ;
- déplacer/renommer le fichier vers son nom final ;
- utiliser un renommage atomique lorsque le système de fichiers le permet ;
- créer de préférence le fichier temporaire directement dans le dossier de destination (nom caché et unique appartenant au job), ce qui garantit le même volume et donc un renommage atomique ; si la destination n'accepte pas ce fichier temporaire, refuser l'opération avec une explication plutôt que de copier entre volumes sans contrôle.

Une archive préexistante ne doit pas être corrompue si une nouvelle compression échoue.

## 8.3. Publication d'une extraction

Pour une extraction dans un nouveau dossier, privilégier un dossier de staging, puis publier le dossier final après réussite et vérification.

Pour une fusion avec un dossier existant, appliquer les règles de conflit avant d'écrire. Ne pas prétendre qu'une extraction de plusieurs fichiers est totalement transactionnelle si le système de fichiers ne permet pas de l'assurer ; en cas d'échec partiel, fournir un rapport précis des fichiers créés et des fichiers non extraits.

## 8.4. Nettoyage

Nettoyer uniquement les fichiers créés par Project Archive et identifiés par un job connu.

Le nettoyage doit se produire après réussite, annulation, erreur ou prochain démarrage après un arrêt brutal.

Ne jamais supprimer les sources, les destinations utilisateur ou des chemins arbitraires issus d'une archive.

## 8.5. Fermeture de l'application

Si des opérations sont actives :
- prévenir l'utilisateur ;
- proposer de revenir à l'application, d'attendre ou d'annuler proprement les tâches ;
- définir un comportement stable pour une fermeture forcée ;
- à la prochaine ouverture, détecter les tâches abandonnées et leurs fichiers temporaires ;
- afficher un état cohérent dans l'historique.

Le MVP ne doit pas prétendre continuer un traitement après fermeture si cette capacité n'a pas été réellement développée.

# 9. SÉCURITÉ DES ARCHIVES ET DU SYSTÈME DE FICHIERS

## 9.1. Protection contre Path Traversal / ZIP Slip

Toute entrée d'archive doit être traitée comme non fiable.

Refuser les chemins :
- absolus ;
- contenant des remontées de répertoire qui sortent de la destination (`../`) ;
- conduisant hors de la destination après normalisation/canonicalisation ;
- utilisant des séparateurs mixtes pour contourner les contrôles ;
- contenant des formes équivalentes spécifiques à Windows, notamment les chemins avec lecteur ou UNC ;
- exploitant les liens symboliques pour sortir du dossier autorisé.

Contrôler le chemin final immédiatement avant l'écriture, pas uniquement lors de l'analyse initiale.

## 9.2. Archives bombes et épuisement des ressources

Contrôler et limiter, selon paramètres définis :
- nombre d'entrées ;
- taille totale décompressée annoncée ;
- taille individuelle ;
- profondeur maximale de l'arborescence ;
- taux de compression anormal ;
- taille des noms et métadonnées ;
- durée d'analyse et d'extraction.

Les valeurs annoncées par une archive peuvent être falsifiées : les compteurs doivent aussi être surveillés pendant l'extraction réelle.

Si un seuil est dépassé, suspendre ou refuser l'opération avec une explication claire. Les seuils doivent être configurables sans être désactivés silencieusement.

## 9.3. Liens et collisions

- empêcher l'écriture en dehors de la destination ;
- refuser les collisions de chemin ambiguës ;
- protéger contre les liens symboliques créés précédemment dans la destination ;
- ne pas écraser sans politique explicite ;
- tenir compte des différences de casse et des noms réservés selon la plateforme.

## 9.4. Sécurité Electron

Configuration minimale obligatoire :
- `contextIsolation: true` ;
- `nodeIntegration: false` ;
- sandbox renderer activé ;
- preload limité ;
- API exposée via `contextBridge` ;
- validation de chaque message IPC ;
- aucune exposition directe de `ipcRenderer` ou d'un accès Node général au renderer ;
- Content Security Policy restrictive ;
- aucune exécution de code distant non fiable ;
- navigation externe contrôlée : blocage de `will-navigate` vers des origines non prévues et gestionnaire `setWindowOpenHandler` qui refuse par défaut ;
- `webviewTag` désactivé ;
- refus par défaut des demandes de permissions du renderer ;
- ne pas ouvrir une URL arbitraire sans confirmation/allowlist.

Les réglages Electron doivent être revalidés à chaque mise à niveau majeure.

## 9.5. Gestion des secrets

Le chiffrement n'est pas obligatoire dans le MVP. Lorsqu'il sera ajouté :
- ne jamais créer son propre algorithme ;
- préférer les mécanismes cryptographiques modernes reconnus par le format ;
- ne jamais mettre de mot de passe dans les arguments de ligne de commande ;
- ne jamais stocker les mots de passe dans l'historique ou les journaux ;
- limiter la durée de vie des secrets en mémoire ;
- vérifier les capacités de la bibliothèque choisie ;
- ne pas présenter ZipCrypto comme une protection moderne.

# 10. ARCHITECTURE LOGICIELLE DÉTAILLÉE

## 10.1. Organisation des répertoires proposée

```text
project-archive/
├── apps/
│   └── desktop/
│       ├── electron/
│       │   ├── main/
│       │   │   ├── main.ts
│       │   │   ├── window-manager.ts
│       │   │   ├── archive-process-manager.ts
│       │   │   ├── job-manager.ts
│       │   │   ├── history-repository.ts
│       │   │   ├── settings-repository.ts
│       │   │   └── ipc/
│       │   │       ├── archive.handlers.ts
│       │   │       ├── filesystem.handlers.ts
│       │   │       ├── history.handlers.ts
│       │   │       └── settings.handlers.ts
│       │   ├── preload/
│       │   │   ├── index.ts
│       │   │   └── api.types.ts
│       │   └── resources/
│       │       └── binaries/
│       └── renderer/
│           └── src/
│               ├── app/
│               ├── pages/
│               ├── components/
│               ├── hooks/
│               ├── services/
│               ├── state/
│               ├── types/
│               ├── utils/
│               └── styles/
├── crates/
│   ├── archive-domain/
│   ├── archive-filesystem/
│   ├── archive-formats/
│   ├── archive-engine/
│   └── archive-worker/
├── tests/
│   ├── fixtures/
│   ├── integration/
│   ├── security/
│   └── performance/
├── docs/
│   ├── ARCHITECTURE.md
│   ├── PROTOCOL.md
│   ├── SECURITY.md
│   ├── FORMATS.md
│   ├── TESTING.md
│   └── BUILDING.md
├── scripts/
├── Cargo.toml
├── Cargo.lock
├── package.json
├── README.md
├── LICENSE
└── .gitignore
```

L'organisation peut être ajustée, mais les responsabilités doivent rester séparées. Le domaine ne doit dépendre ni de la couche Electron, ni du binaire worker.

## 10.2. Crates Rust

**archive-domain**
- modèles communs : Job, ArchiveInfo, ArchiveEntry, Progress, Error ;
- énumérations de statut ;
- contrats et règles métier ;
- aucun accès direct à Electron.

**archive-filesystem**
- parcours de dossiers ;
- normalisation et validation des chemins ;
- lecture/écriture streaming ;
- métadonnées ;
- staging et fichiers temporaires ;
- gestion des permissions et des liens selon les règles définies.

**archive-formats**
- adaptateurs ZIP, TAR.ZST, TAR.GZ ;
- plus tard adaptateur 7Z et éventuellement lecture RAR ;
- capacité par format : créer, lire, inspecter, extraire, vérifier, chiffrer si supporté.

**archive-engine**
- orchestration des opérations ;
- file et états des tâches ;
- calcul de progression ;
- annulation ;
- vérification et publication des résultats ;
- coordination du filesystem et des adaptateurs.

**archive-worker**
- binaire exécutable par Electron ;
- protocole JSONL sur stdin/stdout ;
- diagnostics sur stderr ;
- lancement d'une opération, progression et résultat ;
- arrêt propre et code de sortie documenté.

## 10.3. Architecture du worker

Le worker Rust est lancé par Electron en processus enfant. Pour le MVP, une instance de worker par opération active est une approche acceptable, contrôlée par le gestionnaire de concurrence. Ne pas lancer un worker par fichier.

Electron utilise un lancement non bloquant avec un exécutable connu et des arguments fixes. Ne pas construire de commande shell à partir des noms de fichiers ou des chemins utilisateur.

Les chemins et options de l'opération sont transmis dans un message JSON sur stdin ou via un fichier de requête temporaire protégé. Les données des fichiers ne transitent jamais dans JSONL.

Le gestionnaire Electron doit :
- conserver le PID et l'identifiant de tâche ;
- lire stdout et stderr en continu ;
- parser chaque ligne JSON ;
- gérer les lignes partielles dues au découpage des buffers ;
- détecter les messages invalides ;
- gérer `error`, `close`, `exit` et la fermeture du flux ;
- éviter l'accumulation illimitée de stdout/stderr ;
- demander une annulation au worker avant un arrêt forcé ;
- associer tous les événements à un job id.

## 10.4. Protocole JSON Lines

Chaque message occupe une ligne JSON complète terminée par `\n`.

Exemple de demande de lancement :

```json
{
  "protocolVersion": 1,
  "type": "start_job",
  "jobId": "job_01H...",
  "operation": "compress",
  "request": {
    "format": "zip",
    "level": "balanced",
    "sourcePaths": ["/home/user/Projet"],
    "destinationPath": "/home/user/Archives",
    "archiveName": "Projet.zip",
    "preserveStructure": true,
    "includeHiddenFiles": true
  }
}
```

Exemple d'événement de progression :

```json
{
  "protocolVersion": 1,
  "type": "progress",
  "jobId": "job_01H...",
  "sequence": 14,
  "status": "processing",
  "phase": "compressing",
  "progress": 42,
  "processedBytes": 440401920,
  "totalBytes": 1048576000,
  "processedEntries": 186,
  "totalEntries": 420,
  "speedBytesPerSecond": 12582912,
  "elapsedMs": 35200,
  "etaMs": 48400,
  "currentItem": "src/main.rs"
}
```

Exemple de résultat :

```json
{
  "protocolVersion": 1,
  "type": "job_completed",
  "jobId": "job_01H...",
  "status": "completed",
  "outputPath": "/home/user/Archives/Projet.zip",
  "originalBytes": 1048576000,
  "finalBytes": 382730240,
  "elapsedMs": 84100,
  "verification": "passed"
}
```

Le protocole doit aussi définir `cancel_job`, `job_started`, `analysis_started`, `analysis_completed`, `warning`, `error`, `job_cancelled` et `job_failed`.

Contraintes du protocole :
- numéro de version obligatoire ;
- identifiant de job obligatoire ;
- numéro de séquence pour ordonner les événements ;
- tailles en entiers non signés sûrs ou chaînes décimales si le transport TypeScript risque de dépasser la précision sûre ;
- valeurs inconnues explicites (`null`) ;
- erreurs avec code stable, message utilisateur et détails techniques séparés ;
- pas de secret ni de données binaires ;
- limites de taille sur les messages ;
- validation stricte à la réception.

## 10.5. API preload / IPC

Le renderer ne reçoit pas les accès Node. Le preload expose uniquement des fonctions ciblées, par exemple :

- `selectFiles()` ;
- `selectFolder()` ;
- `selectDestination()` ;
- `inspectArchive(path)` ;
- `startCompression(request)` ;
- `startExtraction(request)` ;
- `cancelJob(jobId)` ;
- `getJob(jobId)` ;
- `subscribeToJobEvents(callback)` ;
- `openPath(path)` ;
- `retryJob(jobId)` ;
- `revealPath(path)` ;
- `getHistory(query)` ;
- `deleteHistoryEntry(id)` ;
- `clearHistory()` ;
- `getSettings()` ;
- `updateSettings(patch)` ;
- `resetSettings()` ;
- `cleanTemporaryFiles()` ;
- `getAppInfo()` (version, diagnostic local).

Le glisser-déposer pose un point technique propre à Electron : le renderer reçoit des objets `File` dont le chemin réel n'est plus exposé directement. Le preload doit résoudre le chemin avec `webUtils.getPathForFile` et ne transmettre au main que des chemins, qui seront revalidés (existence, droits, type) avant tout traitement.

Les événements d'abonnement doivent retourner une fonction de désabonnement. Ne pas exposer une méthode générique permettant au renderer d'envoyer n'importe quel canal IPC.

## 10.6. Adaptation de l'abstraction existante

Le prototype définit `ArchiveService` avec des objets navigateur tels que `File`, `AbortSignal` et des callbacks directs. Cette interface est pratique pour un mock dans le navigateur, mais ces objets ne doivent pas traverser directement IPC.

Le produit final doit distinguer :
- contrat métier sérialisable partagé ;
- façade renderer `ArchiveService` ;
- implémentation mock de test ;
- implémentation `ElectronArchiveService` utilisant preload/IPC ;
- moteur Rust qui reçoit des chemins et des options sérialisées.

Les composants React doivent dépendre de l'abstraction, pas connaître le détail du protocole Rust.

# 11. MODÈLES DE DONNÉES ET PERSISTANCE

## 11.1. Job

Champs minimaux :
- id ;
- type (`compress` / `extract`) ;
- état ;
- format ;
- niveau ;
- chemins sources ;
- destination ;
- nom de sortie ;
- date de création ;
- date de début ;
- date de fin ;
- progression ;
- octets traités / totaux ;
- entrées traitées / totales ;
- vitesse ;
- temps écoulé ;
- ETA ;
- résultat ;
- code et message d'erreur ;
- chemin de travail temporaire ;
- étapes horodatées.

Les états doivent être stables : `pending`, `analyzing`, `processing`, `verifying`, `completed`, `cancel_requested`, `cancelled`, `error`.

## 11.2. ArchiveInfo / ArchiveEntry

ArchiveInfo :
- nom de l'archive ;
- format détecté ;
- taille de l'archive ;
- taille annoncée ou calculée après extraction ;
- compteurs ;
- liste des entrées racines ;
- date disponible ;
- informations de chiffrement disponibles ;
- avertissements ;
- capacité de lecture réelle.

ArchiveEntry :
- chemin logique relatif ;
- nom ;
- type fichier/dossier ;
- taille compressée si disponible ;
- taille décompressée ;
- date si disponible ;
- identifiant interne ;
- éventuels avertissements de sécurité.

Ne jamais exposer un chemin d'écriture calculé par l'archive sans le revalider dans le moteur.

## 11.3. Historique

Champs minimaux :
- id ;
- job id ;
- nom affiché ;
- type ;
- format ;
- date ;
- durée ;
- taille d'origine ;
- taille finale ;
- statut ;
- destination ;
- chemin du résultat ;
- nombre d'éléments ;
- avertissement ou erreur éventuelle.

Ne pas enregistrer de mot de passe, contenu de fichier ou donnée binaire.

## 11.4. Paramètres

Reprendre les réglages du prototype :
- langue ;
- thème ;
- destination par défaut ;
- comportement après lancement ;
- notifications ;
- format par défaut ;
- niveau par défaut ;
- conservation de l'arborescence ;
- inclusion des fichiers cachés ;
- opérations simultanées maximales ;
- parallélisme ;
- répertoire temporaire ;
- nettoyage automatique des temporaires.

Ajouter un numéro de version de schéma et une migration lors de l'évolution de la configuration.

## 11.5. Stockage

Utiliser SQLite pour l'historique et les métadonnées structurées. Les paramètres peuvent être en JSON versionné ou en SQLite. Les données doivent être stockées sous le répertoire utilisateur dédié de l'application.

- transactions pour les opérations sur l'historique ;
- index sur la date, le type, le statut et le format ;
- migration de schéma ;
- sauvegarde/robustesse en cas d'arrêt brutal ;
- pas de stockage des données binaires des archives dans SQLite.

# 12. FILE D'ATTENTE, STATUTS ET PROGRESSION

## 12.1. Cycle d'une tâche

```text
PENDING
   |
   v
ANALYZING
   |
   v
PROCESSING
   |
   v
VERIFYING
   |
   v
COMPLETED

Depuis PENDING, ANALYZING, PROCESSING ou VERIFYING :
   |-------> ERROR
   |-------> CANCEL_REQUESTED -> CANCELLED
```

Une tâche ne doit pas passer directement à `completed` si une étape de finalisation ou de vérification reste nécessaire.

La publication du résultat (renommage final, déplacement du staging) fait partie de l'état `verifying` et se signale par une phase dédiée (`publishing`) ; l'état `completed` n'est émis qu'une fois la publication réussie.

## 12.2. Progression

La progression combine autant que possible :
- volume traité ;
- volume total ;
- entrées traitées ;
- entrées totales ;
- phase actuelle.

L'ETA est `null` si la base de calcul est insuffisante ou instable. Les tailles d'archives ne permettent pas toujours de calculer un pourcentage exact à toutes les phases.

Règle impérative : le pourcentage reste inférieur à 100 tant que le résultat final n'est pas publié et validé. Le passage à 100 % accompagne l'état `completed`.

La fréquence des événements doit être limitée pour ne pas surcharger IPC et React. Regrouper les mises à jour trop fréquentes sans perdre les événements de changement d'état.

## 12.3. Annulation

- demande d'annulation visible ;
- le moteur arrête le traitement au prochain point sûr ;
- fermeture des flux et des fichiers ;
- suppression des artefacts partiels appartenant au job ;
- préservation des sources ;
- retour d'un état `cancelled` ;
- historique mis à jour.

Le moteur doit vérifier régulièrement son indicateur d'annulation dans les boucles d'entrées/sorties.

## 12.4. Reprise

Le bouton Recommencer ne relance pas aveuglément une opération avec des paramètres devenus invalides. Il doit revalider l'existence des sources, les droits, l'espace, le format et la destination. Le comportement de reprise après une fermeture de processus ne sera annoncé que si une vraie reprise technique a été implémentée.

# 13. JOURNAUX, DIAGNOSTIC ET CONFIDENTIALITÉ

- Journaux locaux uniquement.
- Niveau de log configurable pour diagnostic.
- Ne jamais enregistrer le contenu des fichiers.
- Masquer les chemins complets dans les logs de diagnostic exportés, sauf consentement explicite.
- Ne jamais enregistrer un mot de passe ou un secret.
- Rotation des journaux pour empêcher leur croissance illimitée.
- Les messages techniques détaillés sont séparés des messages destinés à l'utilisateur.
- Aucune télémétrie obligatoire.
- Aucune connexion réseau pour compresser ou extraire.

# 14. TESTS ET VALIDATION

## 14.1. Tests unitaires Rust

Tester :
- normalisation de chemins ;
- filtrage des entrées invalides ;
- parcours de dossiers ;
- calcul de taille ;
- gestion de buffers ;
- compression par format ;
- extraction par format ;
- calcul de progression ;
- gestion de l'annulation ;
- conversion des erreurs ;
- nettoyage de répertoires propres au job.

## 14.2. Tests d'intégration

Tester :
- worker lancé seul ;
- protocole JSONL ;
- démarrage et fin d'un job ;
- annulation pendant lecture/écriture ;
- arrêt inattendu du worker ;
- flux stdout/stderr volumineux ;
- IPC Electron ;
- persistance SQLite ;
- redémarrage de l'application ;
- ouverture du résultat final.

## 14.3. Tests fonctionnels

Scénarios obligatoires :
- un fichier ;
- plusieurs fichiers ;
- dossier imbriqué ;
- dossier vide ;
- fichier caché ;
- dossier `.git` ;
- dossier `node_modules` ;
- nom accentué ;
- nom Unicode ;
- espaces ;
- chemin très long ;
- fichier de plusieurs Gio ;
- dizaines de milliers de petits fichiers ;
- archive avec fichier existant à destination ;
- archive endommagée ;
- archive avec chemin malveillant ;
- disque presque plein ;
- permission refusée.

## 14.4. Tests de sécurité

Inclure explicitement :
- ZIP Slip / Path Traversal ;
- chemins absolus ;
- chemins UNC et lettres de lecteur ;
- séparateurs mixtes ;
- noms réservés Windows ;
- liens symboliques ;
- liens sortant du dossier d'extraction ;
- entrées dupliquées ;
- collisions de noms selon casse ;
- archive bombe ;
- taille décompressée trompeuse ;
- grand nombre d'entrées ;
- archive tronquée ;
- archive chiffrée ou mot de passe incorrect si le format est supporté.

## 14.5. Tests de performance

Mesurer sur une configuration documentée :
- fichier de 1 Gio puis de plusieurs Gio ;
- dossier de 10 000 fichiers ;
- dossier de 50 000 fichiers ou plus ;
- fichiers petits, moyens et volumineux ;
- profils Rapide, Équilibré et Maximum ;
- comparaison mémoire entre 1 et plusieurs opérations ;
- temps d'inspection d'une grande archive.

Chaque benchmark doit enregistrer OS, CPU, RAM, version du logiciel, format, niveau, taille source, taille finale, durée, débit et pic mémoire.

## 14.6. Critères de sortie MVP

Le MVP est considéré prêt uniquement si :
- les formats annoncés sont réellement lisibles/écrits et testés ;
- les fichiers extraits correspondent aux fichiers originaux selon les contrôles retenus ;
- aucun fichier original n'est modifié ou supprimé ;
- le moteur traite les fichiers volumineux par streaming ;
- l'interface reste réactive ;
- les progressions et annulations sont fiables ;
- les extractions malveillantes sont bloquées ;
- les fichiers partiels ne sont jamais présentés comme terminés ;
- l'historique et les paramètres survivent à un redémarrage ;
- le packaging fonctionne sur la plateforme annoncée.

# 15. BUILD, INSTALLATION ET DISTRIBUTION

## 15.1. Binaire Rust

- Compiler le worker pour chaque OS et architecture cible.
- Intégrer le binaire correspondant dans le package Electron.
- Ne pas exiger Rust ou Cargo sur l'ordinateur utilisateur.
- Vérifier les droits d'exécution et les signatures éventuelles.
- Ne pas télécharger un moteur exécutable à la volée sans mécanisme de vérification.

## 15.2. Packaging Electron

Prévoir un mécanisme de packaging maintenu et documenté.

Livrables attendus selon les plateformes :
- Linux : paquet adapté aux premiers utilisateurs (AppImage ou autre format choisi) ;
- Windows : installateur et/ou version portable selon choix de distribution ;
- macOS : application signée/notarisée lorsque les conditions de distribution l'exigent.

Les cibles exactes doivent être validées en fonction des utilisateurs visés et des outils de packaging.

## 15.3. Mises à jour

Le système de mise à jour est facultatif pour le MVP. Lorsqu'il sera développé, vérifier l'origine et l'intégrité des packages. La mise à jour ne doit pas remplacer ou supprimer les fichiers utilisateur.

# 16. PRÉPARATION À LA VERSION MOBILE

La version mobile ne fait pas partie du MVP desktop.

Le moteur Rust doit cependant être organisé pour pouvoir être compilé comme bibliothèque réutilisable ou exposé via une liaison native compatible avec Android/iOS.

Les éléments à conserver indépendants :
- domaine métier ;
- modèles ;
- algorithmes de compression ;
- adaptateurs de formats ;
- validations communes ;
- logique de progression lorsque possible.

Les éléments spécifiques desktop :
- Electron ;
- dialogues natifs desktop ;
- chemins de fichiers OS ;
- gestion des processus enfants ;
- stockage desktop.

Une future version mobile devra adapter l'accès aux documents aux autorisations et fournisseurs de fichiers Android/iOS. Il n'est pas nécessaire de promettre la même intégration de fichiers ou les mêmes limites sur toutes les plateformes.

# 17. DOCUMENTATION ET LIVRABLES

Le projet doit fournir :

1. code source Electron ;
2. code source React/TypeScript ;
3. code source Rust et workspace Cargo ;
4. worker Rust compilable indépendamment ;
5. protocole IPC/JSONL documenté ;
6. documentation des formats supportés et de leurs limites ;
7. documentation de sécurité ;
8. procédure de développement local ;
9. procédure de tests ;
10. procédure de compilation et packaging ;
11. inventaire des dépendances et licences ;
12. tests automatisés ;
13. benchmarks reproductibles ;
14. README utilisateur et développeur ;
15. journal des décisions d'architecture importantes.

# 18. PLAN DE RÉALISATION

## Phase 0 — Audit et conservation du prototype

- archiver le ZIP original sans modification ;
- importer le prototype dans le dépôt ;
- vérifier son installation et sa compilation ;
- identifier les composants à conserver ;
- séparer les données de démonstration ;
- établir une baseline visuelle et fonctionnelle ;
- noter les simulations qui devront être remplacées ;
- retirer les résidus de Google AI Studio : dépendances `@google/genai`, `express` et `dotenv`, fichier `.env.example` (clé Gemini et URL Cloud Run), `metadata.json`, commentaires et réglages `DISABLE_HMR` du `vite.config.ts` ;
- supprimer les entrées inutilisées du `package.json` après vérification qu'aucun fichier ne les importe.

**Livrable :** prototype de référence versionné et audit des écarts.

## Phase 1 — Socle Electron

- ajouter Electron au projet existant ;
- configurer le processus main et preload ;
- sécuriser BrowserWindow ;
- configurer les dialogues natifs ;
- créer une API preload typée ;
- conserver React et le style validé ;
- tester le packaging de développement.

**Livrable :** application desktop qui démarre et navigue sans moteur de compression.

## Phase 2 — Worker Rust indépendant

- créer le workspace Cargo ;
- créer les crates domain, filesystem, formats, engine et worker ;
- définir le protocole JSONL ;
- tester le worker depuis un terminal ;
- brancher Electron au worker ;
- implémenter progression, erreur et annulation.

**Livrable :** Electron lance, surveille et arrête un worker Rust.

## Phase 3 — ZIP réel

- inspection ZIP ;
- compression ZIP ;
- extraction ZIP ;
- extraction sélective ;
- streaming ;
- CRC et vérification ;
- protections de chemins ;
- tests d'intégration.

**Livrable :** premier format entièrement fonctionnel.

## Phase 4 — TAR.ZST et TAR.GZ

- intégration des flux TAR ;
- codecs Zstandard et GZIP ;
- support des dossiers et fichiers ;
- inspection et extraction ;
- conservation des métadonnées retenues ;
- tests croisés avec des outils courants.

**Livrable :** formats prioritaires opérationnels.

## Phase 5 — Persistance et opérations

- SQLite ;
- historique ;
- paramètres persistants ;
- file d'attente effective ;
- reprise après erreur ;
- récupération après arrêt ;
- nettoyage temporaire sécurisé.

**Livrable :** application utilisable au quotidien.

## Phase 6 — Sécurité, performance et fiabilité

- campagnes de tests sécurité ;
- benchmarks RAM/CPU ;
- tests de gros fichiers et de nombreux fichiers ;
- résolution des fuites et blocages ;
- tests d'annulation et de fermeture.

**Livrable :** version candidate stable.

## Phase 7 — Packaging Linux et publication du MVP

- compilation du worker Linux et intégration au package Electron ;
- packaging de la première plateforme cible (AppImage ou autre format choisi) ;
- vérification des critères de sortie du MVP (section 14.6) ;
- documentation de distribution.

**Livrable :** MVP distribuable sur Linux.

## Phase 8 — Formats additionnels

- étude et intégration réelle de 7Z ;
- étude RAR ;
- étude du chiffrement ;
- archives multiparties si justifiées.

**Livrable :** extension documentée, uniquement pour les formats validés.

## Phase 9 — Windows, macOS et mobile

- compilation Windows ;
- compilation macOS ;
- signature et vérification si requises ;
- tests des chemins et permissions propres à chaque système ;
- étude d'intégration du moteur Rust sur mobile.

**Livrable :** packages desktop multiplateformes et base d'évolution mobile.

# 19. RÈGLES STRICTES POUR LES AGENTS DE DÉVELOPPEMENT

Ces règles doivent être ajoutées au futur `AGENTS.md` et respectées par GitHub Copilot ou tout autre agent de code.

1. Lire ce cahier des charges et le README avant toute modification.
2. Utiliser le ZIP de prototype comme référence visuelle ; ne pas refaire l'interface de zéro sans demande explicite.
3. Préserver les quatre espaces et leurs interactions existantes sauf décision documentée.
4. Ne pas supprimer ou réorganiser massivement les composants qui fonctionnent sans expliquer pourquoi.
5. Ne pas remplacer les opérations simulées par une fausse réussite : une fonction non implémentée doit rester identifiée comme indisponible ou en démonstration.
6. Ne jamais déclarer un format pris en charge avant de réussir les tests de création, lecture et extraction qui s'appliquent.
7. Garder le moteur Rust indépendant d'Electron.
8. Ne pas faire transiter le contenu des fichiers par React ou IPC.
9. Ne pas charger un gros fichier entier en mémoire sans justification documentée.
10. Ne jamais construire une commande shell à partir des entrées utilisateur.
11. Valider les chemins dans Rust juste avant chaque écriture.
12. Ne jamais supprimer les fichiers sources.
13. Ne jamais nettoyer un chemin dont l'appartenance à l'application ou au job n'est pas démontrée.
14. Ajouter des tests pour toute fonction sensible au système de fichiers, aux formats ou à la sécurité.
15. Vérifier la compilation TypeScript et Rust après les changements.
16. Documenter les dépendances ajoutées, leur version, leur utilité et leur licence.
17. Ne pas ajouter de cloud, de compte utilisateur ou de transfert réseau au produit sans demande explicite.
18. Ne pas promettre de reprise après arrêt, de chiffrement ou de support mobile si cette fonction n'est pas réellement testée.
19. Conserver un journal des décisions d'architecture.
20. Livrer les changements par étapes petites et vérifiables.

# 20. MATRICE DE VALIDATION FINALE

| ID | Exigence | Critère de validation |
|---|---|---|
| UI-01 | Sidebar | largeur desktop de référence 236 px, navigation cohérente |
| UI-02 | Header | hauteur de référence 56 px, titre et sous-titre adaptés |
| UI-03 | Accueil | modes Compresser/Décompresser et grille 8/4 préservés |
| UI-04 | Dropzone | ajout fichier/dossier et drag-and-drop réels |
| UI-05 | Sélection | compteurs, tailles, retrait individuel et vidage exacts |
| UI-06 | Configuration | format/niveau/nom/destination réellement appliqués |
| UI-07 | Extraction | inspection réelle et arborescence issue de l'archive |
| UI-08 | Arbre | sélection tri-états et extraction sélective correctes |
| UI-09 | Opérations | métriques, progression, filtres et annulation réels |
| UI-10 | Historique | persistant après redémarrage, sans supprimer les fichiers |
| UI-11 | Paramètres | modifications sauvegardées et réutilisées |
| BE-01 | ZIP | création, inspection, extraction et vérification réelles |
| BE-02 | TAR.ZST | création, inspection et extraction réelles |
| BE-03 | TAR.GZ | création, inspection et extraction réelles |
| BE-04 | Streaming | aucune lecture intégrale systématique des gros fichiers |
| BE-05 | Worker | lancement/arrêt et code de sortie maîtrisés |
| BE-06 | JSONL | messages versionnés, parsés et associés au bon job |
| BE-07 | File | limite de concurrence réellement appliquée |
| BE-08 | Annulation | arrêt contrôlé et nettoyage des partiels |
| FS-01 | Arborescence | structure et dossiers vides gérés conformément aux capacités du format |
| FS-02 | Cachés | fichiers cachés inclus par défaut |
| FS-03 | Originaux | aucune modification ou suppression automatique |
| FS-04 | Temporaires | dossier isolé et nettoyage limité aux fichiers du produit |
| FS-05 | Conflits | Renommer, Ignorer et Remplacer appliqués, aucun écrasement silencieux |
| SEC-01 | Path Traversal | toute sortie du répertoire autorisé est bloquée |
| SEC-02 | Archive bombe | limites vérifiées pendant extraction |
| SEC-03 | IPC | API preload limitée et arguments validés |
| SEC-04 | Logs | aucun contenu fichier ou secret enregistré |
| SEC-05 | Electron | réglages de la section 9.4 vérifiés par test automatisé |
| PERF-01 | Gros fichier | benchmark multi-Gio réussi avec RAM mesurée |
| PERF-02 | Nombreux fichiers | benchmark sur plusieurs dizaines de milliers d'entrées |
| DIST-01 | Linux | package installé et testé sur OS cible |
| DIST-02 | Windows | package et chemins Windows testés |
| DIST-03 | macOS | package et permissions macOS testés |

# 21. DÉCISIONS TECHNIQUES À NE PAS CONFONDRE AVEC DES FONCTIONS DÉJÀ DISPONIBLES

- Le ZIP fourni est un prototype de référence, pas encore une application Electron.
- Les traitements actuels dans `archiveService.ts` sont simulés.
- `localStorage` du prototype devra être remplacé ou complété par une persistance desktop robuste.
- L'interface `ArchiveService` actuelle accepte des objets navigateur (`File`, `AbortSignal`, callback) ; une passerelle IPC sérialisable devra être construite.
- Le prototype permet de sélectionner des fichiers dans le navigateur, mais la version Electron devra utiliser un accès natif maîtrisé et transmettre des chemins au moteur Rust.
- L'arborescence de démonstration ne constitue pas une inspection réelle d'archive.
- La limite des opérations simultanées affichée dans les paramètres doit être appliquée par le futur gestionnaire de tâches.
- Les formats visibles dans le prototype sont des choix de démonstration ; leur présence dans l'interface ne prouve pas leur support réel.
- Le prototype embarque encore des résidus de Google AI Studio (`@google/genai`, `express`, `dotenv`, `.env.example`) sans rapport avec le produit : ils doivent être retirés.
- Les ouvertures de dossiers, le nettoyage temporaire et les résultats de compression doivent être branchés sur les API natives et le worker avant d'être annoncés comme opérationnels.

# 22. CONCLUSION

Project Archive doit devenir un logiciel desktop local de gestion d'archives, fondé sur le prototype Google AI Studio fourni et sur une architecture Electron + React + TypeScript + Rust.

La priorité n'est pas de multiplier les formats dès le premier jour. La priorité est de créer un moteur de compression/décompression fiable, sécurisé, efficace en mémoire et correctement intégré à l'application.

Le produit doit conserver les quatre espaces et l'organisation générale du prototype : Accueil, Opérations, Historique et Paramètres. Les modifications visuelles futures doivent être ciblées, documentées et non destructrices.

La réussite du projet sera évaluée sur la fiabilité des archives, la préservation des données, la sécurité des extractions, la fluidité de l'application, la maîtrise des ressources, la qualité de l'expérience desktop et la possibilité de réutiliser le cœur Rust sur mobile.

**Principe directeur :** « Project Archive doit rendre la compression et la décompression simples pour l'utilisateur, tout en traitant les fichiers avec rigueur, en protégeant les données originales et en maîtrisant les ressources de l'ordinateur. »

---

## Références techniques officielles à consulter pendant l'implémentation

- Electron — Context Isolation : https://www.electronjs.org/docs/latest/tutorial/context-isolation
- Electron — Security : https://www.electronjs.org/docs/latest/tutorial/security
- Electron — Process Sandboxing : https://www.electronjs.org/docs/latest/tutorial/sandbox
- Electron — Preload : https://www.electronjs.org/docs/latest/tutorial/tutorial-preload
- Node.js — child_process : https://nodejs.org/api/child_process.html
- Electron — webUtils : https://www.electronjs.org/docs/latest/api/web-utils
- Rust ZIP crate : https://docs.rs/zip/latest/zip/
- Rust Cargo Workspaces : https://doc.rust-lang.org/cargo/reference/workspaces.html

Les versions de bibliothèques et les recommandations de sécurité doivent être revérifiées lors de la mise en œuvre, car elles évoluent.

---

## Journal des modifications — v1.1

- Nom du ZIP de référence corrigé : `project-archive.zip` (et non `project-archive(1).zip`).
- Inspection, extraction sélective et vérification d'intégrité : distinction ZIP / TAR.* ajoutée (6.4), car TAR n'a ni index ni CRC par entrée.
- Breakpoints alignés sur le prototype (`xl` 1 280 px pour la grille 8/4, `md` 768 px pour le tiroir) ; incohérence avec la fenêtre minimale de 1 040 px signalée en « À décider » (5.2).
- Cycle de vie des tâches (12.1) : `ERROR` et `CANCEL_REQUESTED` possibles depuis tout état actif ; phase `publishing` ajoutée.
- Publication d'archive (8.2) : fichier temporaire créé dans le dossier de destination pour garantir un renommage atomique.
- API preload (10.5) : fonctions manquantes ajoutées et gestion du glisser-déposer via `webUtils.getPathForFile`.
- Sécurité Electron (9.4) : navigation, `webviewTag` et permissions.
- Plan (18) : packaging Linux déplacé avant les formats additionnels, pour rester cohérent avec les critères de sortie du MVP ; Phase 0 complétée avec le nettoyage des résidus AI Studio.
- Matrice (20) : SEC-05 et FS-05 ajoutés ; référence Tokio remplacée par Node.js `child_process` (c'est Electron qui lance le worker).
