# Licences

Rien n'est payant aujourd'hui : `paidFeatures` est vide dans [config/product.json](../config/product.json) et aucune clé n'est configurée. L'application affiche « Version gratuite » et n'ouvre aucune connexion.

## Principe

```text
Site de paiement ──▶ prestataire (Paddle) ──avis signé──▶ licence-server/ (privé, clé privée)
      │                                                        │ licence signée Ed25519
      └──────────── code de retrait ──▶ POST /v1/claim ────────┘
                                                               ▼ fichier .key
                         Application (clé publique seule) : vérifie, enregistre, fonctionne hors connexion
```

| Élément | Où | Public ? |
|---|---|---|
| Clé privée | serveur, fichier chiffré en `chmod 600` | **jamais** |
| Phrase secrète, secret Paddle | variables d'environnement du serveur | **jamais** |
| Clé publique, fonctions payantes | `config/product.json`, embarqué dans l'application | oui |

## Contenu d'une licence

`PAL1.<contenu>.<signature>` : identifiant aléatoire, type (`demo`, `temporary`, `permanent`), dates d'émission et de fin, fonctions ouvertes, dernière version majeure couverte, identifiant de clé. Ni nom, ni adresse, ni donnée matérielle.

L'absence de licence est la licence gratuite. Les fonctions qu'une licence peut réserver sont `create-7z`, `encryption` et `multipart`. **Ouvrir et extraire une archive reste toujours gratuit** : personne ne perd l'accès à ses fichiers.

| Situation | Effet |
|---|---|
| Expirée, révoquée, version non couverte | les fonctions payantes se ferment, le reste fonctionne |
| Serveur ou réseau indisponible | la licence reste valable, la dernière liste connue s'applique |
| Réinstallation, changement d'ordinateur | réinstaller le même fichier `.key` |
| Fichier partagé publiquement | révoquer la licence et en émettre une autre au client |

Une licence n'est pas liée à une machine : c'est un choix, pour ne rien collecter. Elle peut donc être prêtée ; la révocation est la réponse prévue.

La révocation s'applique au plus tard un jour après sa publication, si le poste est connecté. L'application télécharge la liste entière, sans transmettre l'identifiant de la licence. Un poste qui reste hors connexion ne la reçoit pas.

## Mise en service

1. Installer `licence-server/` sur une machine privée avec Node 22.13 ou plus récent. Aucune dépendance à installer.
2. Créer la clé, puis copier la ligne affichée dans `licensing.publicKeys` :

   ```bash
   export LICENCE_KEY_PASSPHRASE='…'      # à garder dans un gestionnaire de mots de passe
   node licence-server/cli.mjs create-key /chemin/prive/licence.pem
   ```

3. Copier `offers.example.json` hors du dépôt, y mettre les vraies offres.
4. Dans `config/product.json`, choisir `paidFeatures` et donner `revocationUrl` (HTTPS obligatoire), puis publier une version de l'application. Une configuration qui réserve des fonctions sans clé publique est refusée.

Délivrer une licence sans paiement en ligne, dès l'étape 3 :

```bash
export LICENCE_KEY_FILE=/chemin/prive/licence.pem LICENCE_DATABASE=/chemin/prive/licences.sqlite LICENCE_OFFERS=/chemin/prive/offres.json
node licence-server/cli.mjs issue annuelle client.key
node licence-server/cli.mjs list
node licence-server/cli.mjs revoke <identifiant> "motif"
```

Sans service en ligne, `revocations` affiche la liste signée : la publier à `revocationUrl` sur n'importe quel hébergement HTTPS suffit.

## Démonstration payante à 2 USD

Le code est prêt et testé avec des avis simulés. Il manque un compte marchand, un hébergement et une page de paiement.

1. Vérifier que le prestataire accepte votre pays et un prix aussi bas : sa commission fixe peut absorber une part importante de 2 USD.
2. Créer le produit à 2 USD et reporter son identifiant de prix dans `offres.json` (`demo-24h` : 24 heures, à ajuster).
3. Lancer le service derrière un proxy inverse HTTPS :

   ```bash
   PADDLE_WEBHOOK_SECRET=… ALLOWED_ORIGIN=https://votre-site TRUST_PROXY=1 node licence-server/cli.mjs serve
   ```

4. Déclarer `https://…/v1/payments` chez Paddle pour `transaction.completed`, `adjustment.created` et `adjustment.updated`.
5. La page de paiement tire un code au hasard, le joint à la commande, puis l'échange contre la licence une fois le paiement confirmé :

   ```js
   const bytes = crypto.getRandomValues(new Uint8Array(32));
   const claim = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
   Paddle.Checkout.open({ items: [{ priceId, quantity: 1 }], customData: { claim } });
   // Après « checkout.completed », répéter tant que la réponse est 404 :
   fetch('https://…/v1/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claim }) });
   ```

   Afficher ce code à l'acheteur : il lui permet de retirer sa licence plus tard.

La durée court à partir de la confirmation du paiement. Un remboursement complet ou une contestation révoque la licence. Un paiement échoué, un produit inconnu ou un avis mal signé n'active rien.

Pour un autre prestataire, écrire l'équivalent de `licence-server/paddle.mjs` (deux fonctions, `verify` et `read`) et le passer à `createLicenceServer` dans `cli.mjs`.

## API

| Route | Accès | Réponse |
|---|---|---|
| `POST /v1/payments` | signature HMAC du prestataire sur les octets reçus, horodatage à 60 s près | 200, 401, 422 |
| `POST /v1/claim` | code de retrait d'au moins 32 caractères | 200, 404, 410 |
| `GET /v1/revocations` | public, signé | 200 |
| `GET /healthz` | public | 200 |

Corps limité à 256 Kio, 30 requêtes par minute et par adresse (hors avis de paiement), CORS réservé à `ALLOWED_ORIGIN`, erreurs sans détail interne. Aucune route d'administration : tout passe par la ligne de commande, sur le serveur. Il n'y a ni compte ni session, donc ni mot de passe à deviner. La base ne contient aucune donnée bancaire et garde seulement l'empreinte du code de retrait.

À sauvegarder : la clé chiffrée et `licences.sqlite`, dans deux endroits séparés.

## Renouveler la clé

1. `create-key` vers un nouveau fichier.
2. **Ajouter** la nouvelle clé publique dans `publicKeys`, sans retirer l'ancienne, et publier une version.
3. Quand les clients ont la nouvelle version, donner la nouvelle clé au serveur. Une version trop ancienne refuserait ses licences et sa liste de révocations.
4. Retirer l'ancienne clé publique quand ses licences ont expiré ou ont été remplacées.

**Clé volée :** publier sans attendre une version sans l'ancienne clé publique, puis émettre de nouvelles licences à tous les clients. **Clé perdue :** même procédure, sans urgence.
