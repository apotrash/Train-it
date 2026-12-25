# Architecture

```
écrans  ->  donnees  ->  domaine
   |           |
   +-- pont.ts +--->  Rust : base, sauvegarde, trousseau, synchronisation
```

`outils/verifier-couches.mjs` refuse un écran qui contourne `donnees`, un calcul qui lit l'heure ou le réseau, une couleur écrite hors de `variables.css`.

## Décisions

- **Une seule porte d'écriture.** `base_ecrire` ajoute l'identifiant, la date, l'appareil, la marque de suppression et l'historique. Un écran ne peut pas les oublier. La lecture passe par une connexion qui ne peut pas écrire.
- **Évolutions numérotées.** Une évolution publiée ne change plus (`migrations/empreintes.txt`). La base est copiée avant chacune.
- **Fichiers d'origine gardés.** Les mesures et les indicateurs se recalculent depuis eux. Changer une formule impose de changer son numéro dans `VERSIONS` : l'historique est alors recalculé à l'ouverture.
- **Une donnée absente reste absente.** `null` ou `NaN`, jamais zéro.
- **Les règles décident.** `etat.ts` et `plan.ts` allègent ; rien n'augmente la charge sans accord. Les seuils sont dans `reperes.json`, avec source, date et solidité.
- **Un ressenti fort suffit seul.** Une fatigue de 7 sur 10 ou plus, ou une douleur légère, allège la séance même si la montre est rassurante.
- **Corriger un ressenti repart de la séance d'origine.** Un allègement que la personne a annulé n'est pas réimposé le même jour pour la même raison.
- **La semaine se propose, la personne garde.** `semaine.ts` choisit les séances, puis essaie toutes les dispositions possibles. Rien n'est enregistré avant l'accord. Une séance `saisie` ou déplacée n'est plus jamais remplacée ; seule une séance `calcul` l'est.
- **Priorité quand le temps manque** : la longue, une facile, la dure, puis le reste. Le renforcement part en premier. Une séance manquée n'est jamais rattrapée.
- **Une pause vide le plan, une reprise repart plus bas.** Les séances retirées ne reviennent pas : `reprise.ts` donne une à trois semaines réduites et sans séance dure, selon la durée et la raison. Ces paliers sont des choix de prudence.
- **Le niveau se déclare une fois**, puis les sorties réelles le remplacent. Sans sortie ni déclaration de moins de 30 jours, l'app demande au lieu de supposer.
- **Profil, montre et course sont des données**, pas du code.

- **L'agenda ne dit que « occupé ».** L'autorisation demandée à Google ne permet pas de lire un titre, un lieu ou un participant. Un agenda illisible arrête la lecture : le croire vide libérerait des heures de travail. Se déconnecter efface les clés et les heures.

- **Prévenir peu.** `avis.rs` limite à deux notifications par jour, entre 8 h et 21 h, jamais deux fois la même. Ce qui est vu dans l'app n'est pas renvoyé.

## Brancher un service

1. Écrire un `Connecteur` dans son propre fichier Rust. Il ne connaît que la base et son service.
2. Ranger ses clés avec `Coffre`, jamais dans la base.
3. Rendre `Panne::Passagere`, `Panne::Autorisation` ou `Panne::Format` : le moteur s'occupe des nouveaux essais.
4. L'ajouter à la liste `connecteurs` de `lib.rs`.
5. Une sortie reçue doit garder la même `cle` d'une fois à l'autre.
6. Après l'arrivée d'une nuit de mesures, appeler `ajuster` pour réévaluer la séance.

## Poser le design system

Remplacer `styles/variables.css` et les pièces de `ui/index.tsx` en gardant leurs noms. Les écrans n'importent rien d'autre.
