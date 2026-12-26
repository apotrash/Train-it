/** « Pour bien démarrer » : une seule chose à la fois, liée au jour, jusqu'à la deuxième semaine gardée. */
import { ajouterJours, type Jour } from "./temps.ts";
import type { Ressenti, Seance } from "./types.ts";

export type CarteDepart =
  | "semaine_suivante"
  | "sortie_longue"
  | "premiere_seance"
  | "noter_seance"
  | "ressenti_sortie"
  | "etat_du_matin"
  | "agenda";

export type SuiviDepart = {
  /** Cartes que la personne ne veut plus voir. */
  ecartees: CarteDepart[];
  /** Cartes remises au lendemain, avec le jour où elles ont été reportées. */
  reportees: Partial<Record<CarteDepart, Jour>>;
};

export type ContexteDepart = {
  jour: Jour;
  /** Premier lundi du plan, ou `null` tant qu'aucune semaine n'est gardée. */
  depart: Jour | null;
  /** Séances des deux premières semaines du plan. */
  seances: readonly Pick<Seance, "jour" | "type" | "etat">[];
  /** Jours des sorties enregistrées depuis le départ. */
  sorties: readonly Jour[];
  ressentis: readonly Pick<Ressenti, "jour" | "moment">[];
  agenda_absent: boolean;
  suivi: SuiviDepart;
};

const AGENDA_APRES_J = 2;

/** Carte à montrer aujourd'hui, ou `null`. L'ordre va de ce qui ne peut pas attendre à ce qui le peut. */
export function carteDepart(c: ContexteDepart): CarteDepart | null {
  const { jour, depart, seances, sorties, ressentis, suivi } = c;
  if (depart === null) return null;
  const suivante = ajouterJours(depart, 7);
  // La deuxième semaine est gardée : la personne sait faire.
  if (seances.some((s) => s.jour >= suivante)) return null;
  const aCourir = seances.filter((s) => s.etat === "prevue" && s.type !== "renforcement" && s.jour >= jour);
  const debute = sorties.length === 0;
  const premiereSortie = sorties.reduce<Jour | null>((min, j) => (min === null || j < min ? j : min), null);
  const matins = ressentis.filter((r) => r.moment === "matin" && premiereSortie !== null && r.jour > premiereSortie);

  const cartes: [CarteDepart, boolean][] = [
    ["semaine_suivante", jour >= ajouterJours(depart, 6)],
    [
      "sortie_longue",
      aCourir.some((s) => s.type === "longue" && (s.jour === jour || s.jour === ajouterJours(jour, 1))),
    ],
    ["noter_seance", debute && aCourir.some((s) => s.jour === jour)],
    ["premiere_seance", debute && aCourir.length > 0],
    ["ressenti_sortie", !debute && !ressentis.some((r) => r.moment === "apres")],
    ["etat_du_matin", premiereSortie !== null && jour > premiereSortie && matins.length === 0],
    ["agenda", c.agenda_absent && jour >= ajouterJours(depart, AGENDA_APRES_J)],
  ];
  const visible = ([nom, utile]: [CarteDepart, boolean]) =>
    utile && !suivi.ecartees.includes(nom) && suivi.reportees[nom] !== jour;
  return cartes.find(visible)?.[0] ?? null;
}
