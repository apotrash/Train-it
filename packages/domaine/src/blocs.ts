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

type Taille = Pick<Seance, "duree_s" | "distance_m" | "denivele_m" | "blocs">;

/** Même séance en plus court, arrondie à la minute. */
export function raccourcir(s: Pick<Seance, "type" | "duree_s" | "distance_m" | "denivele_m">, facteur: number): Taille {
  const reduire = (v: number | null) => (v === null ? null : Math.round(v * facteur));
  const duree_s = Math.max(60, Math.round((s.duree_s * facteur) / 60) * 60);
  return {
    duree_s,
    distance_m: reduire(s.distance_m),
    denivele_m: reduire(s.denivele_m),
    blocs: composer(s.type, duree_s, facteur),
  };
}
