# Train-it

App Mac personnelle de préparation au trail : planning, sorties, récupération et courses, au même endroit.

État : les fondations. Coros, Withings et l'agenda ne sont pas encore branchés, et l'habillage est provisoire.

## Installer sur un Mac Apple Silicon

```sh
./installer.command            # installe ou met à jour dans ~/Applications
./installer.command --retour   # remet la version précédente
```

## Développer

```sh
pnpm install
pnpm dev         # l'app, rechargée à chaque modification
pnpm verifier    # tout ce qui doit passer avant de dire « fini »
pnpm app --no-bundle --debug && pnpm parcours   # essai de bout en bout, sous Linux
```

Pour essayer sans toucher à ses vraies données : `train-it --donnees <dossier>`.

## Où est quoi

| Dossier               | Rôle                                                     |
| --------------------- | -------------------------------------------------------- |
| `packages/domaine`    | Calculs et règles, sans écran, sans réseau, sans horloge |
| `packages/donnees`    | Lectures, gestes, ajustement des séances                 |
| `packages/fit`        | Lecture des fichiers de la montre                        |
| `apps/mac/src/ui`     | Pièces provisoires, à remplacer par le design system     |
| `apps/mac/src/ecrans` | Les cinq rubriques                                       |
| `apps/mac/src-tauri`  | Base SQLite, sauvegarde, trousseau, synchronisation      |

Lire aussi [l'architecture](docs/architecture.md), [la sauvegarde](docs/sauvegarde.md) et [les pièges](docs/pieges.md).

## Dépôt public

Aucune clé, aucune donnée de santé, aucune trace réelle, aucune information personnelle : ni dans le code, ni dans les tests, ni dans l'historique. Les tests fabriquent des sorties fictives.
