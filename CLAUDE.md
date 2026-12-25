# Travailler sur Train-it

- Lire `docs/architecture.md` avant de coder, `docs/pieges.md` avant de chercher un bogue. Noter tout piège qui peut revenir.
- Fini veut dire : `pnpm verifier` passe, et `pnpm parcours` si un écran ou Rust a changé.
- **Dépôt public.** Jamais de clé, de donnée de santé, de trace réelle ni d'information personnelle, y compris dans les tests, les exemples et les messages de commit. Les sorties de test se fabriquent avec `packages/fit/test/fabriquer.ts`.
- Une évolution de base publiée ne se modifie pas : en ajouter une, puis son empreinte dans `migrations/empreintes.txt`.
- Changer une formule impose de changer son numéro dans `VERSIONS`. Changer un seuil se fait dans `reperes.json`, avec sa source.
- Le design system est fourni par le propriétaire du dépôt. D'ici là, pas de style inventé : `ui/` et `variables.css` restent neutres.
- À l'écran : « tu », français simple, aucun point d'exclamation, emoji ou tiret long. Une donnée absente se dit absente.
- Unités en base : mètres, secondes, kilogrammes. Instants en temps universel avec leur fuseau.
