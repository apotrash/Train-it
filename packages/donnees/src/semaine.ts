/** Semaine proposée, séances bloquées par le travail et déplacements. */
import {
  type Alerte,
  type AutreCreneau,
  ajouterJours,
  autresCreneaux,
  avecNiveau,
  type Cadre,
  type Contexte,
  instantLocal,
  type Jour,
  joursEntre,
  lundi,
  type Niveau,
  type Proposee,
  type Proposition,
  proposerSemaine,
  REGLE_CRENEAU,
  type Seance,
  seanceBloquee,
  type TypeSeance,
  verifierSeance,
  versionCourte,
} from "@train-it/domaine";
import { avisAttendu } from "./accueil.ts";
import { alertesSeance, etatActuel } from "./actions.ts";
import { type Base, nouvelId, type Operation, type Valeur } from "./base.ts";
import * as lire from "./lectures.ts";
import { pauses } from "./pause.ts";

/** Instant et fuseau donnés par l'écran : cette couche ne lit pas l'horloge. */
export type Moment = { jour: Jour; maintenant: number; fuseau: string };

/** Valeurs neutres de départ, à confirmer par la personne avant la première proposition. */
export const CADRE_NEUTRE: Cadre = {
  jours: [true, true, true, true, true, true, true],
  debut_min: 7 * 60,
  fin_min: 21 * 60,
  avant_min: 10,
  apres_min: 20,
  duree_max_semaine_min: 120,
  moment: "soir",
  sorties: 3,
};

export const cadre = (b: Base) => lire.reglage<Cadre | null>(b, "plan.cadre", null);
export const niveau = (b: Base) => lire.reglage<Niveau | null>(b, "plan.niveau", null);

const occupes = (b: Base, de: Jour, a: Jour, fuseau: string) =>
  lire.occupesEntre(b, instantLocal(de, 0, fuseau), instantLocal(ajouterJours(a, 1), 0, fuseau));

/** Type d'origine des séances allégées : une séance dure allégée compte toujours comme la séance dure. */
async function allegees(b: Base, de: Jour, a: Jour): Promise<Map<string, TypeSeance | null>> {
  const l = await b.lire<{ id: string; type: TypeSeance | null }>(
    `SELECT a.seance_id AS id, a.avant ->> 'type' AS type FROM ajustements a JOIN seances s ON s.id = a.seance_id
     WHERE a.decision = 'appliquee' AND s.jour BETWEEN ? AND ?`,
    [de, a],
  );
  return new Map(l.map((x) => [x.id, x.type]));
}

async function contexte(b: Base, semaine: Jour, m: Moment, c: Cadre): Promise<Contexte> {
  const [de, fin, a] = [ajouterJours(semaine, -3), ajouterJours(semaine, 6), ajouterJours(semaine, 9)];
  const [seances, changees, sorties, courses, n, etat, pris, depart, arrets, avis_attendu] = await Promise.all([
    lire.seancesEntre(b, de, a),
    allegees(b, de, a),
    lire.sorties(b),
    lire.courses(b),
    niveau(b),
    etatActuel(b, m.jour),
    occupes(b, semaine, fin, m.fuseau),
    lire.reglage(b, "plan.depart", semaine),
    pauses(b),
    avisAttendu(b),
  ]);
  const remplacable = (s: Seance) =>
    s.origine === "calcul" &&
    s.etat === "prevue" &&
    s.jour >= m.jour &&
    s.jour >= semaine &&
    s.jour <= fin &&
    !changees.has(s.id);
  return {
    semaine,
    aujourdhui: m.jour,
    maintenant: m.maintenant,
    fuseau: m.fuseau,
    cadre: c,
    niveau: n,
    etat: etat.couleur,
    depart,
    courses,
    sorties,
    gardees: seances.filter((s) => !remplacable(s)).map((s) => ({ ...s, type_prevu: changees.get(s.id) ?? s.type })),
    remplacees: seances.filter(remplacable),
    occupes: pris,
    pauses: arrets,
    avis_attendu,
  };
}

/**
 * Semaine à montrer en ouvrant le planning. Le week-end, un plan pas encore commencé s'ouvre sur lundi :
 * proposer les deux jours restants ferait partir le plan une semaine trop tôt.
 */
export async function semaineAOuvrir(b: Base, jour: Jour): Promise<Jour> {
  const cette = lundi(jour);
  const depart = await lire.reglage<Jour | null>(b, "plan.depart", null);
  if (depart !== null) return depart > jour ? depart : cette;
  return joursEntre(cette, jour) >= 5 ? ajouterJours(cette, 7) : cette;
}

/** Prépare une semaine sans rien enregistrer. `null` tant que les disponibilités ne sont pas réglées. */
export async function preparerSemaine(b: Base, semaine: Jour, m: Moment): Promise<Proposition | null> {
  const c = await cadre(b);
  return c && proposerSemaine(await contexte(b, semaine, m, c));
}

/** Enregistre la semaine acceptée. Les séances faites, saisies ou allégées ne sont pas touchées. */
export async function garderSemaine(
  b: Base,
  semaine: Jour,
  m: Moment,
  p: Extract<Proposition, { possible: true }>,
): Promise<void> {
  const c = await cadre(b);
  if (!c) return;
  const { remplacees } = await contexte(b, semaine, m, c);
  const ops: Operation[] = remplacees.map((s) => ({ action: "supprimer", table: "seances", id: s.id }));
  for (const s of p.seances) ops.push({ action: "enregistrer", table: "seances", champs: s });
  // La première semaine gardée fixe le départ du plan.
  if ((await lire.reglage<Jour | null>(b, "plan.depart", null)) === null) {
    ops.push({
      action: "enregistrer",
      table: "reglages",
      champs: { cle: "plan.depart", valeur: JSON.stringify(semaine) },
    });
  }
  await b.ecrire(ops);
}

/**
 * Change de jour une séance proposée, avant que la semaine soit gardée. Une course emmène le renforcement qui la suit.
 * Un garde-fou qui bloque laisse la semaine telle quelle et rend la raison.
 */
export async function deplacerProposee(
  b: Base,
  seances: readonly Proposee[],
  s: Proposee,
  jour: Jour,
  fuseau: string,
): Promise<{ seances: Proposee[]; alertes: Alerte[] }> {
  const poser = (x: Proposee): Proposee => ({
    ...x,
    jour,
    debut_utc: debutDeplace(x, jour, fuseau),
    origine: "saisie",
  });
  const suit = (x: Proposee) =>
    x === s || (s.type !== "renforcement" && x.type === "renforcement" && x.jour === s.jour);
  const enPlace = (x: Proposee, i: number): Seance => ({ ...x, id: String(i), etat: "prevue" });
  const apres = seances.map((x) => (suit(x) ? poser(x) : x));
  const [voisines, sorties, n] = await Promise.all([
    lire.seancesEntre(b, ajouterJours(jour, -3), ajouterJours(jour, 3)),
    lire.sorties(b),
    niveau(b),
  ]);
  const i = seances.indexOf(s);
  // Une séance calculée de cette semaine sera remplacée : elle ne gêne pas.
  const autres = [...apres.map(enPlace).filter((_, k) => k !== i), ...voisines.filter((x) => x.origine === "saisie")];
  const alertes = verifierSeance(enPlace(apres[i]!, i), autres, avecNiveau(sorties, n));
  const ordre = (x: Proposee) => x.debut_utc ?? x.jour;
  return alertes.some((a) => a.bloque)
    ? { seances: [...seances], alertes }
    : { seances: apres.sort((x, y) => ordre(x).localeCompare(ordre(y))), alertes };
}

export type Blocage = { seance: Seance; choix: AutreCreneau[] };

/** Séances des sept prochains jours qu'un rendez-vous empêche, avec les autres possibilités. */
export async function seancesBloquees(b: Base, m: Moment): Promise<Blocage[]> {
  const c = await cadre(b);
  if (!c) return [];
  const [de, a] = [ajouterJours(m.jour, -9), ajouterJours(m.jour, 16)];
  const [seances, pris] = await Promise.all([lire.seancesEntre(b, de, a), occupes(b, m.jour, a, m.fuseau)]);
  const bloquees = seances.filter(
    (s) =>
      s.jour >= m.jour &&
      s.jour <= ajouterJours(m.jour, 6) &&
      s.debut_utc !== null &&
      Date.parse(s.debut_utc) > m.maintenant &&
      seanceBloquee(s, c, pris),
  );
  if (bloquees.length === 0) return [];
  const [sorties, courses] = await Promise.all([lire.sorties(b), lire.courses(b)]);
  // Une séance bloquée ne retient plus sa place : une autre peut la prendre.
  const autres = seances.map((s) => (bloquees.includes(s) ? { ...s, debut_utc: null } : s));
  return bloquees.map((seance) => ({
    seance,
    choix: autresCreneaux(seance, {
      aujourdhui: m.jour,
      maintenant: m.maintenant,
      fuseau: m.fuseau,
      cadre: c,
      occupes: pris,
      courses,
      autres,
      sorties,
    }),
  }));
}

/** Applique le créneau choisi. La séance devient celle de la personne : une proposition ne la déplacera plus. */
export async function choisirCreneau(b: Base, s: Seance, choix: AutreCreneau): Promise<void> {
  const apres = {
    jour: choix.jour,
    debut_utc: choix.debut_utc,
    origine: "saisie" as const,
    ...(choix.courte ? versionCourte(s) : {}),
  };
  const avant = Object.fromEntries(Object.keys(apres).map((k) => [k, s[k as keyof Seance]]));
  await b.ecrire([
    { action: "enregistrer", table: "seances", id: s.id, champs: apres as Record<string, Valeur> },
    {
      action: "enregistrer",
      table: "ajustements",
      id: nouvelId(),
      champs: {
        seance_id: s.id,
        regle: REGLE_CRENEAU.nom,
        regle_version: REGLE_CRENEAU.version,
        raison: "creneau_occupe",
        donnees: { courte: choix.courte },
        avant,
        apres,
        decision: "acceptee",
      },
    },
  ]);
}

/** Sans heure donnée, l'heure locale est gardée, même si l'heure change entre les deux jours. */
export function debutDeplace(
  s: Pick<Seance, "jour" | "debut_utc">,
  jour: Jour,
  fuseau: string,
  minutes: number | null = null,
): string | null {
  if (minutes !== null) return new Date(instantLocal(jour, minutes, fuseau)).toISOString();
  if (s.debut_utc === null) return null;
  const heure = Math.round((Date.parse(s.debut_utc) - instantLocal(s.jour, 0, fuseau)) / 60_000);
  return new Date(instantLocal(jour, heure, fuseau)).toISOString();
}

/** Déplace une séance prévue. Un garde-fou qui bloque la laisse en place et rend la raison. */
export async function deplacer(
  b: Base,
  s: Seance,
  jour: Jour,
  fuseau: string,
  minutes: number | null = null,
): Promise<Alerte[]> {
  const debut_utc = debutDeplace(s, jour, fuseau, minutes);
  const alertes = await alertesSeance(b, { ...s, jour, debut_utc });
  if (alertes.some((a) => a.bloque)) return alertes;
  await b.ecrire([
    { action: "enregistrer", table: "seances", id: s.id, champs: { jour, debut_utc, origine: "saisie" } },
  ]);
  return alertes;
}

/** Une séance d'hier jamais faite devient manquée. Une sortie importée plus tard la retrouve quand même. */
export async function marquerManquees(b: Base, jour: Jour): Promise<void> {
  const l = await b.lire<{ id: string }>(
    "SELECT id FROM seances WHERE supprime_le IS NULL AND etat = 'prevue' AND jour < ?",
    [jour],
  );
  if (l.length === 0) return;
  await b.ecrire(l.map(({ id }) => ({ action: "enregistrer", table: "seances", id, champs: { etat: "manquee" } })));
}
