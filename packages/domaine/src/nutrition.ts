/**
 * Consignes avant, pendant et après une séance. Des repères généraux, jamais un régime ni un avis médical :
 * ni déficit, ni effort à jeun, ni complément, ni consigne de boire au-delà de la soif.
 */
import { repere } from "./reperes.ts";
import type { Jour } from "./temps.ts";
import type { Seance } from "./types.ts";

export type Fourchette = { de: number; a: number };
/** En grammes si le poids est connu, sinon en grammes par kilo : le poids n'est jamais supposé. */
export type Dose = Fourchette & { par_kg: boolean };

export type CasNutrition = "renforcement" | "facile" | "intense" | "longue" | "tres_longue";
export type SourceNutrition = "glucides" | "ultra" | "ventre" | "proteines";

export type Consignes = {
  cas: CasNutrition;
  /** Glucides avant l'effort, ou `null` quand un repas normal suffit. */
  avant: (Dose & { heures: Fourchette }) | null;
  /** Glucides pendant l'effort. `total_g` est ce qu'il faut emporter. */
  pendant: { par_heure_g: number; total_g: number } | null;
  /** Boisson à emporter. Un repère de transport, pas une quantité à finir. */
  boisson_ml: Fourchette | null;
  salee: boolean;
  apres: { glucides: Dose | null; proteines: Dose };
  sources: SourceNutrition[];
};

export const SOURCES_NUTRITION: Record<SourceNutrition, { titre: string; page: string; lu_le: Jour }> = {
  glucides: {
    titre: "Glucides en endurance, revue critique, Nutrients, décembre 2026",
    page: "https://www.mdpi.com/2072-6643/18/24/4300",
    lu_le: "2026-12-25",
  },
  ultra: {
    titre: "Nutrition en ultra, position de l'ISSN, 2019",
    page: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6839090/",
    lu_le: "2026-12-25",
  },
  ventre: {
    titre: "Entraînement du ventre, revue systématique, Sports Medicine, 2023",
    page: "https://d-nb.info/1361888229/34",
    lu_le: "2026-12-25",
  },
  proteines: {
    titre: "Besoins nutritionnels des athlètes, Frontiers in Nutrition, janvier 2024",
    page: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10848936/",
    lu_le: "2026-12-25",
  },
};

const HEURE_S = 3600;
const INTENSE = 7;

function casDe(s: Pick<Seance, "type" | "duree_s" | "blocs">): CasNutrition {
  if (s.type === "renforcement") return "renforcement";
  if (s.duree_s > repere("nutrition_tres_longue_h") * HEURE_S) return "tres_longue";
  if (s.duree_s >= repere("nutrition_longue_min") * 60) return "longue";
  return s.blocs.some((b) => b.effort[1] >= INTENSE) ? "intense" : "facile";
}

export function consignes(
  s: Pick<Seance, "type" | "duree_s" | "blocs">,
  poids_kg: number | null,
  palier_g_h: number,
): Consignes {
  const cas = casDe(s);
  const heures = s.duree_s / HEURE_S;
  const dose = (de: number, a: number): Dose =>
    poids_kg === null
      ? { de, a, par_kg: true }
      : { de: Math.round(de * poids_kg), a: Math.round(a * poids_kg), par_kg: false };
  const proteines = dose(0.3, 0.5);
  const enRoute = cas === "longue" || cas === "tres_longue";
  const avant: Record<CasNutrition, Consignes["avant"]> = {
    renforcement: null,
    facile: null,
    intense: { ...dose(1, 1), heures: { de: 1, a: 1 } },
    longue: { ...dose(1, 2), heures: { de: 1, a: 4 } },
    tres_longue: { ...dose(1, 4), heures: { de: 1, a: 4 } },
  };
  return {
    cas,
    avant: avant[cas],
    pendant: enRoute ? { par_heure_g: palier_g_h, total_g: Math.round((palier_g_h * heures) / 5) * 5 } : null,
    boisson_ml: enRoute ? { de: centaines(450 * heures), a: centaines(750 * heures) } : null,
    salee: heures > 2,
    apres: { glucides: enRoute ? dose(1, 1.2) : null, proteines },
    sources: enRoute ? ["glucides", "ultra", "ventre", "proteines"] : ["glucides", "proteines"],
  };
}

const centaines = (v: number) => Math.round(v / 100) * 100;

export const PALIERS_G_H = [30, 45, 60] as const;
/** Glucides pris pendant une sortie, et troubles digestifs notés ensuite. */
export type Essai = { jour: Jour; g_h: number; digestion: number | null };

/**
 * Glucides par heure à viser, d'après les essais réels. Monte après trois sorties bien passées, redescend
 * d'un cran après des troubles. Un essai sans ressenti digestif ne prouve rien.
 */
export function palierGlucides(essais: readonly Essai[]): { g_h: number; reussis: number; requis: number } {
  const requis = repere("ventre_sorties_par_palier");
  let rang = 0;
  let reussis = 0;
  for (const e of [...essais].sort((a, b) => a.jour.localeCompare(b.jour))) {
    if (e.digestion === null) continue;
    if (e.digestion >= repere("ventre_trouble")) {
      // Des troubles sous le palier visé ne viennent pas de lui, mais invitent quand même à ne pas monter.
      if (e.g_h >= PALIERS_G_H[rang]! * PROCHE) rang = Math.max(0, rang - 1);
      reussis = 0;
    } else if (e.g_h >= PALIERS_G_H[rang]! * PROCHE && ++reussis >= requis && rang < PALIERS_G_H.length - 1) {
      rang++;
      reussis = 0;
    }
  }
  return { g_h: PALIERS_G_H[rang]!, reussis: Math.min(reussis, requis), requis };
}
/** Un gel de 25 g par heure compte pour le palier de 30 g. */
const PROCHE = 0.8;
