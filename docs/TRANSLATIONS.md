# Traductions

Langues : français (référence), anglais, malagasy. Au premier lancement, l'application prend la langue du système si elle la connaît, sinon le français. Le choix se fait dans **Paramètres → Général** et il est conservé.

| Fichier | Contenu |
|---|---|
| `shared/locales/ui.ts` | interface, notifications et dialogues natifs |
| `shared/locales/messages.ts` | erreurs et avertissements du moteur et du processus principal |
| `shared/i18n.ts` | `t()`, `translateMessage()`, liste des langues |

Le texte français sert de clé. Les messages du moteur sont enregistrés en français et traduits à l'affichage : l'historique suit donc la langue choisie.

## Modifier un texte

Changer la valeur dans le catalogue. Pour un texte français, changer aussi la clé partout où elle est utilisée : la compilation signale les oublis.

## Contrôles

- La compilation refuse une clé absente ou une traduction manquante.
- `tests/unit/i18n.test.ts` compare les catalogues au code Rust et TypeScript.
- `tests/e2e/i18n.test.mjs` parcourt tous les écrans dans les trois langues et cherche tout texte resté dans une autre langue.

## Limites

- Les traductions anglaise et malagasy n'ont pas été relues par une personne dont c'est la langue maternelle.
- L'installateur Windows existe en français et en anglais : NSIS ne fournit pas le malagasy.
- Le détail technique d'une erreur peut contenir un texte du système d'exploitation, dans la langue de celui-ci.
