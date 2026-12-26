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
- **Une séance est une suite de parties.** Sa durée est leur somme. En version courte, `raccourcir` retire des répétitions sans toucher aux efforts ni aux cibles. Allégée par l'état du jour, elle devient une séance facile.
- **Ce que la personne modifie gagne.** `modifierSeance` clôt l'allègement en cours, sinon corriger un ressenti ramènerait l'ancienne séance.
- **Le résumé du dimanche montre un seul point à surveiller**, choisi dans l'ordre de `vigilances` : une douleur qui revient passe avant la charge. Ces signes ne changent pas le plan.
- **La nutrition donne des repères, jamais un régime.** `nutrition.ts` ne propose ni déficit, ni effort à jeun, ni complément. Sans poids, il rend des grammes par kilo. Le palier de glucides vient des essais notés avec leur digestion.
- **Un arrêt non déclaré se demande.** Des séances manquées sans sortie depuis plus de trois jours : l'app demande la raison, qui change la reprise, au lieu de la supposer.
- **La première ouverture mène à une semaine gardée.** `Accueil.tsx` pose les questions dont le plan a besoin, puis `PremiereSemaine.tsx` propose la semaine sur place. L'écran en cours est retenu par son nom dans `accueil.etape`. Une base qui a déjà servi n'y repasse pas. Le reste (agenda, ressenti, parcours) vient ensuite, une carte à la fois : `demarrage.ts` la déduit des données, jusqu'à la deuxième semaine gardée.
- **Un signe d'alerte arrête les propositions.** Aucune semaine ne se propose, et aucune séance de Claude ne s'ajoute, tant que la personne n'a pas confirmé l'accord d'un médecin. Seuls l'état de cet avis et sa date sont gardés, jamais le signe. Qui n'a jamais vu la question n'est pas bloqué.
- **La première semaine est un calage** : rien de dur, rien de plus long que la plus longue sortie récente. Qui n'a pas couru alterne marche et course deux semaines, puis redonne son niveau ; rien de dur pendant huit semaines. Ce sont des choix de prudence.
- **Le niveau se déclare une fois**, puis les sorties réelles le remplacent. Sans sortie ni déclaration de moins de 30 jours, l'app demande au lieu de supposer. Le nombre de sorties part de ce qui est déjà couru, pas de ce qui est souhaité, puis monte d'une sortie à la fois.
- **Profil, montre et course sont des données**, pas du code.

- **L'agenda ne dit que « occupé ».** L'autorisation demandée à Google ne permet pas de lire un titre, un lieu ou un participant. Un agenda illisible arrête la lecture : le croire vide libérerait des heures de travail. Se déconnecter efface les clés et les heures.

- **Prévenir peu.** `avis.rs` limite à deux notifications par jour, entre 8 h et 21 h, jamais deux fois la même. Ce qui est vu dans l'app n'est pas renvoyé.

## Courses et IA

- **L'IA propose, le code contrôle.** `ia/` (Rust) rend les pages lues avec la réponse. `controler` ne garde une information que si son extrait figure dans la page et contient la valeur. Un PDF ne se compare pas mot à mot : ses valeurs sont marquées à vérifier.
- **Rien ne s'enregistre seul.** Un import remplit un formulaire. Une relecture met ses écarts dans `courses.changements`, en attente d'un accord. Une valeur refusée est retenue dans sa source.
- **Le plafond passe avant l'appel.** Chaque tâche a un coût réservé (`reserve_usd`). Si le reste du mois ne le couvre pas, l'appel n'a pas lieu. Chaque appel laisse son coût dans `ia_appels`, jamais son contenu.
- **La clé entre et ne ressort pas.** Elle est vérifiée puis rangée dans le trousseau ; l'écran sait seulement si elle existe.
- **Le catalogue ne contient que des faits.** `domaine/src/catalogue/*.json` : dates, distances, barrières, matériel, relevés chez l'organisateur, avec la date du relevé. Ni texte, ni image, ni trace GPX : la personne télécharge la trace elle-même. Ajouter un événement : un fichier JSON, puis `EVENEMENTS` dans `catalogue.ts`.
- **Une course du catalogue suit le même chemin qu'un import** : fiche préremplie, corrigée, enregistrée, puis relue sur le site.
- Les calendriers de courses sont bloqués (`CALENDRIERS`) : leurs conditions interdisent la collecte ou n'ont pas été vérifiées.
- Changer de modèle : `MODELE` et les prix juste en dessous, dans `ia/mod.rs`.

## Sorties notées à la main

`saisie.ts` : sans montre, « C'est fait » crée une sortie sans mesures, dont la clé commence par `saisie:`. Elle compte comme les autres dans le plan. Quand une sortie de montre arrive le même jour, avec une activité et une durée proches, `importerSortie` complète la même ligne : ressenti et séance restent liés. Toute nouvelle source de sorties doit passer par `importerSortie`.

## Traces et itinéraires

- **Une trace est un fichier GPX d'origine et une ligne dans `traces`.** Un parcours dessiné garde en plus ses points de passage : il reste modifiable. La même trace importée deux fois ne compte qu'une fois.
- **Le tracé se calcule sur le Mac.** `itineraire.rs` lance BRouter le temps d'un calcul, sans serveur ni port ouvert. Le moteur et les zones de carte se téléchargent à la demande ; un programme dont l'empreinte diffère est refusé.
- **Le dénivelé vient de l'IGN**, tous les 20 m : celui du moteur se trompe trop en forêt. Hors de France, ou sans réseau, il reste absent jusqu'à un nouvel essai. `traces.altitudes` dit d'où viennent les altitudes.
- **Ce qui sort du Mac** : les points du parcours pour les altitudes, et les mots d'une recherche de lieu, vers l'IGN. L'écran le dit.
- **La difficulté est un plafond**, sur l'échelle des sentiers de T1 à T6. T4 par défaut.
- Changer de moteur ou de Java : adresses et empreintes dans `Sources::officielles`, puis `cargo test -- --ignored`, qui installe le vrai moteur et trace une île.

## Le compte Claude de la personne

- L'app Claude lance ce même programme avec `--claude` (`claude/serveur.rs`, protocole MCP, sans fenêtre ni réseau). L'extension `.mcpb`, fabriquée sur le Mac, ne contient qu'un lanceur : mettre Train-it à jour suffit.
- **Claude lit, il n'écrit jamais dans la base.** Un ressenti ou une proposition est un fichier posé dans `claude/depots`. L'app enregistre le ressenti avec les mêmes règles qu'une saisie ; une proposition attend l'accord de la personne et passe par les mêmes garde-fous qu'une séance composée.
- L'accord se vérifie à chaque question : le couper dans Réglages agit tout de suite.
- Ajouter un outil : `claude/outils.json` pour ce que Claude en sait, `repondre` pour la réponse. Une trace, une position ou une clé n'en sort jamais.

## Brancher un service

1. Écrire un `Connecteur` dans son propre fichier Rust. Il ne connaît que la base et son service.
2. Ranger ses clés avec `Coffre`, jamais dans la base.
3. Rendre `Panne::Passagere`, `Panne::Autorisation` ou `Panne::Format` : le moteur s'occupe des nouveaux essais.
4. L'ajouter à la liste `connecteurs` de `lib.rs`.
5. Une sortie reçue doit garder la même `cle` d'une fois à l'autre.
6. Après l'arrivée d'une nuit de mesures, appeler `ajuster` pour réévaluer la séance.

## Poser le design system

Remplacer `styles/variables.css` et les pièces de `ui/index.tsx` en gardant leurs noms. Les écrans n'importent rien d'autre.
