/** Contenu d'une séance : échauffement, efforts répétés, retour au calme. */
import { repere } from "./reperes.ts";
import type { Bloc, Seance, TypeSeance } from "./types.ts";

export const NOMS_SEANCE: Record<TypeSeance, string> = {
  endurance: "Endurance facile",
  longue: "Sortie longue",
  cotes: "Côtes",
  seuil: "Seuil",
  marche: "Marche rapide en montée",
  descente: "Descente technique",
  renforcement: "Renforcement",
};

type Repetee = { duree_s: number; recup_s: number; effort: [number, number]; fois: () => number };
const REPETEES: Partial<Record<TypeSeance, Repetee>> = {
  cotes: { duree_s: 60, recup_s: 90, effort: [6, 8], fois: () => repere("repetitions_cotes") },
  seuil: { duree_s: 480, recup_s: 120, effort: [6, 8], fois: () => 3 },
  descente: { duree_s: 60, recup_s: 120, effort: [3, 6], fois: () => 6 },
};
const EFFORTS: Partial<Record<TypeSeance, [number, number]>> = { longue: [3, 5], marche: [4, 6] };
const ECHAUFFEMENT_S = 900;
const RETOUR_S = 300;

/** Remplit la durée demandée. `volume` réduit le nombre de répétitions, jamais leur intensité. */
export function composer(type: TypeSeance, duree_s: number, volume = 1): Bloc[] {
  if (type === "renforcement") return [{ nom: "renforcement", duree_s, effort: [3, 6] }];
  const r = REPETEES[type];
  if (!r) return [{ nom: "facile", duree_s, effort: EFFORTS[type] ?? [2, 4] }];
  const place = Math.floor((duree_s - ECHAUFFEMENT_S - RETOUR_S) / (r.duree_s + r.recup_s));
  const fois = Math.min(place, Math.max(1, Math.round(r.fois() * volume)));
  // Trop court pour s'échauffer et répéter : la séance devient facile.
  if (fois < 1) return [{ nom: "facile", duree_s, effort: [2, 4] }];
  const reste = duree_s - ECHAUFFEMENT_S - fois * (r.duree_s + r.recup_s);
  return [
    { nom: "echauffement", duree_s: ECHAUFFEMENT_S, effort: [2, 4] },
    { nom: "effort", duree_s: r.duree_s, effort: r.effort, fois, recup_s: r.recup_s },
    { nom: "retour", duree_s: reste, effort: [2, 4] },
  ];
}

export const TITRE_MARCHE_COURSE = "Marche et course";
const MARCHE = { echauffement_s: 300, course_s: 60, marche_s: 120, retour_s: 240 };
/** Pour qui ne court pas encore : une minute de course facile, deux minutes de marche, et on recommence. */
export function alternerMarcheEtCourse(duree_s: number): Bloc[] {
  const { echauffement_s, course_s, marche_s, retour_s } = MARCHE;
  const fois = Math.max(1, Math.floor((duree_s - echauffement_s - retour_s) / (course_s + marche_s)));
  return [
    { nom: "echauffement", duree_s: echauffement_s, effort: [1, 2] },
    { nom: "effort", duree_s: course_s, effort: [2, 4], fois, recup_s: marche_s },
    { nom: "retour", duree_s: duree_s - echauffement_s - fois * (course_s + marche_s), effort: [1, 2] },
  ];
}

type Taille = Pick<Seance, "duree_s" | "distance_m" | "denivele_m" | "blocs">;

export const dureeBlocs = (blocs: readonly Bloc[]): number =>
  blocs.reduce((t, b) => t + (b.fois ?? 1) * (b.duree_s + (b.recup_s ?? 0)), 0);

const ECHAUFFEMENT_MIN_S = 600;

/**
 * Moins de répétitions et des parties continues plus courtes. Un effort répété garde sa durée et sa cible,
 * et l'échauffement garde ses dix premières minutes.
 */
const plancher = (b: Bloc) => Math.min(b.duree_s, b.nom === "echauffement" ? ECHAUFFEMENT_MIN_S : 60);
const reduireBlocs = (blocs: readonly Bloc[], facteur: number): Bloc[] =>
  blocs.map((b) =>
    b.fois
      ? { ...b, fois: Math.max(1, Math.round(b.fois * facteur)) }
      : { ...b, duree_s: Math.max(plancher(b), Math.round((b.duree_s * facteur) / 60) * 60) },
  );

/** Même séance en plus court, arrondie à la minute. Avec `blocs`, garde ce que la personne a composé. */
export function raccourcir(
  s: Pick<Seance, "type" | "duree_s" | "distance_m" | "denivele_m"> & { blocs?: Bloc[] },
  facteur: number,
): Taille {
  const reduire = (v: number | null) => (v === null ? null : Math.round(v * facteur));
  const demandee = Math.max(60, Math.round((s.duree_s * facteur) / 60) * 60);
  const composes = s.blocs && s.blocs.length > 0 ? reduireBlocs(s.blocs, facteur) : null;
  const duree_s = composes ? dureeBlocs(composes) : demandee;
  return {
    duree_s,
    distance_m: reduire(s.distance_m),
    denivele_m: reduire(s.denivele_m),
    blocs: composes ?? composer(s.type, duree_s, facteur),
  };
}

export type Modele = { id: string; titre: string; type: TypeSeance; blocs: Bloc[] };

const DEPART_S: Record<TypeSeance, number> = {
  endurance: 2700,
  longue: 5400,
  cotes: 3600,
  seuil: 3600,
  marche: 2700,
  descente: 3600,
  renforcement: 1800,
};
/** Un modèle par type, pour débuter. Tout s'y règle ensuite. */
export const MODELES: readonly Modele[] = (Object.keys(NOMS_SEANCE) as TypeSeance[]).map((type) => ({
  id: type,
  titre: NOMS_SEANCE[type],
  type,
  blocs: composer(type, DEPART_S[type]),
}));

export type FauteBlocs = "sans_bloc" | "duree_bloc" | "repetitions" | "effort_inverse" | "cible_invalide";

const entre = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;
const LIMITES = { fc: [60, 240], allure: [120, 1800] } as const;

/** Première faute d'une séance saisie ou proposée par l'IA, ou `null` si elle tient debout. */
export function fauteBlocs(blocs: readonly Bloc[]): FauteBlocs | null {
  if (blocs.length === 0) return "sans_bloc";
  for (const b of blocs) {
    if (!entre(b.duree_s, 1, 86_400)) return "duree_bloc";
    if (b.fois !== undefined && !(Number.isInteger(b.fois) && entre(b.fois, 1, 100))) return "repetitions";
    if (b.recup_s !== undefined && !(b.fois && entre(b.recup_s, 0, 3600))) return "repetitions";
    if (!entre(b.effort[0], 1, 10) || !entre(b.effort[1], b.effort[0], 10)) return "effort_inverse";
    if (b.cible) {
      const [min, max] = LIMITES[b.cible.sur];
      if (!entre(b.cible.de, min, max) || !entre(b.cible.a, b.cible.de, max)) return "cible_invalide";
    }
  }
  return entre(dureeBlocs(blocs), 60, 86_400) ? null : "duree_bloc";
}

/** Réponse de l'IA : zéro veut dire « non précisé ». */
export type SeanceDictee = {
  comprise: boolean;
  titre: string;
  type: string;
  blocs: {
    nom: string;
    duree_s: number;
    fois: number;
    recup_s: number;
    effort_min: number;
    effort_max: number;
    cible: string;
    cible_de: number;
    cible_a: number;
  }[];
};

const NOMS_BLOC: readonly string[] = [
  "echauffement",
  "effort",
  "facile",
  "retour",
  "renforcement",
] satisfies Bloc["nom"][];

/** Séance prête à relire, ou `null` si la phrase n'en décrit pas une ou si la réponse ne tient pas debout. */
export function lireDictee(d: SeanceDictee): Omit<Modele, "id"> | null {
  if (!d.comprise || !(d.type in NOMS_SEANCE) || d.blocs.some((b) => !NOMS_BLOC.includes(b.nom))) return null;
  const type = d.type as TypeSeance;
  const blocs = d.blocs.map(
    (b): Bloc => ({
      nom: b.nom as Bloc["nom"],
      duree_s: b.duree_s,
      effort: [b.effort_min, b.effort_max],
      ...(b.fois > 1 && { fois: b.fois, recup_s: b.recup_s }),
      ...((b.cible === "fc" || b.cible === "allure") && { cible: { sur: b.cible, de: b.cible_de, a: b.cible_a } }),
    }),
  );
  return fauteBlocs(blocs) ? null : { titre: d.titre.trim() || NOMS_SEANCE[type], type, blocs };
}
