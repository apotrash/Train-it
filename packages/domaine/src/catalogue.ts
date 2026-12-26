/**
 * Courses livrées avec l'app, relevées sur le site de l'organisateur. Un fichier par événement.
 * On n'y met que des faits publiés : ni texte, ni image, ni trace GPX, qui restent à l'organisateur.
 */
import templiers from "./catalogue/templiers.json" with { type: "json" };
import { estVide, type PropositionCourse, type ValeursCourse } from "./courses.ts";
import type { Jour } from "./temps.ts";
import type { ChampCourse, Passage } from "./types.ts";

type Evenement = {
  evenement: string;
  lieu: string;
  releve_le: string;
  reglement: string;
  courses: {
    nom: string;
    site: string;
    /** Page où la personne télécharge elle-même la trace. */
    trace: string | null;
    public: string | null;
    jour: Jour;
    /** Un départ par vague. La fiche retient le premier. */
    departs: string[];
    lieu: string | null;
    distance_m: number | null;
    denivele_m: number | null;
    materiel: string[];
    passages: Passage[];
    /** Deux documents officiels se contredisent. */
    a_verifier?: ChampCourse[];
  }[];
};
export type CourseCatalogue = Omit<Evenement, "courses" | "lieu"> &
  Evenement["courses"][number] & { lieu_evenement: string };

const EVENEMENTS: readonly Evenement[] = [templiers as Evenement];

export const CATALOGUE: readonly CourseCatalogue[] = EVENEMENTS.flatMap(({ courses, lieu, ...e }) =>
  courses.map((c) => ({ ...e, lieu_evenement: lieu, ...c })),
);

const simplifier = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Chaque mot doit figurer dans le nom, l'événement, le lieu ou la distance. Une course passée n'est plus proposée. */
export function chercherAuCatalogue(recherche: string, aujourdhui: Jour): CourseCatalogue[] {
  const mots = simplifier(recherche).split(" ").filter(Boolean);
  return CATALOGUE.filter((c) => {
    if (c.jour < aujourdhui) return false;
    const km = c.distance_m === null ? "" : `${Math.round(c.distance_m / 1000)} km`;
    const texte = simplifier(`${c.nom} ${c.evenement} ${c.lieu_evenement} ${c.lieu ?? ""} ${km}`);
    return mots.every((m) => texte.includes(m));
  });
}

/** La même forme qu'un import : la fiche se préremplit, se corrige, et garde la source de chaque valeur. */
export function propositionDuCatalogue(c: CourseCatalogue): PropositionCourse {
  const valeurs: ValeursCourse = {
    nom: c.nom,
    jour: c.jour,
    heure_depart: c.departs[0] ?? null,
    lieu: c.lieu,
    distance_m: c.distance_m,
    denivele_m: c.denivele_m,
    passages: c.passages,
    materiel: c.materiel,
  };
  const sources: PropositionCourse["sources"] = {};
  for (const champ of Object.keys(valeurs) as ChampCourse[]) {
    if (estVide(valeurs[champ])) continue;
    sources[champ] = {
      page: champ === "materiel" ? c.reglement : c.site,
      lu_le: c.releve_le,
      extrait: champ === "lieu" ? c.lieu : null,
      verifie: !c.a_verifier?.includes(champ),
    };
  }
  return { valeurs, sources, ecartees: [] };
}

/** Ce que le catalogue sait de plus d'une course enregistrée, retrouvée par son site. */
export const auCatalogue = (site: string | null): CourseCatalogue | null =>
  CATALOGUE.find((c) => c.site === site) ?? null;
