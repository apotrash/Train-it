/** Signes à surveiller pour éviter une blessure. Ils se disent, sans rien changer au plan ni poser de diagnostic. */
import { A_PIED, hausseSemaine, limiteSortie } from "./plan.ts";
import { repere } from "./reperes.ts";
import { ajouterJours, type Jour } from "./temps.ts";
import type { Ressenti, Sortie } from "./types.ts";

export const ZONES_DOULEUR = {
  pied: "Pied",
  cheville: "Cheville",
  tendon: "Tendon d'Achille",
  mollet: "Mollet",
  tibia: "Tibia",
  genou: "Genou",
  cuisse: "Cuisse",
  hanche: "Hanche",
  dos: "Dos",
  autre: "Autre",
} as const;
export type ZoneDouleur = keyof typeof ZONES_DOULEUR;

type Douleur = Pick<Ressenti, "jour" | "douleur" | "douleur_zone">;
export type SuiviZone = { zone: string | null; jours: number; max: number; dernier: Jour };

/** Douleurs notées depuis `depuis`, zone par zone. Le matin et la sortie d'un même jour ne comptent qu'une fois. */
export function douleursParZone(ressentis: readonly Douleur[], depuis: Jour): SuiviZone[] {
  const zones = new Map<string | null, { jours: Set<Jour>; max: number }>();
  for (const r of ressentis) {
    if (!r.douleur || r.jour < depuis) continue;
    const z = zones.get(r.douleur_zone) ?? { jours: new Set(), max: 0 };
    z.jours.add(r.jour);
    z.max = Math.max(z.max, r.douleur);
    zones.set(r.douleur_zone, z);
  }
  return [...zones]
    .map(([zone, z]) => ({ zone, jours: z.jours.size, max: z.max, dernier: [...z.jours].sort().at(-1)! }))
    .sort((a, b) => b.jours - a.jours || b.max - a.max);
}

export type Vigilance =
  | { sujet: "douleur"; zone: string | null; jours: number }
  | { sujet: "sortie_longue"; jour: Jour; distance_m: number; limite_m: number }
  | { sujet: "hausse"; mesure: "duree" | "denivele"; hausse_pct: number };

type Courue = Pick<Sortie, "jour" | "sport" | "distance_m" | "duree_s" | "denivele_m" | "ignoree">;

/** Du plus important au moins important, sur les sept jours qui finissent à `jour` compris. */
export function vigilances(sorties: readonly Courue[], ressentis: readonly Douleur[], jour: Jour): Vigilance[] {
  const lundi = ajouterJours(jour, -6);
  const courues = sorties.filter((s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour <= jour);
  const l: Vigilance[] = douleursParZone(ressentis, ajouterJours(jour, 1 - repere("douleur_fenetre_j")))
    .filter((z) => z.jours >= repere("douleur_repetee_j"))
    .map((z) => ({ sujet: "douleur", zone: z.zone, jours: z.jours }));

  for (const s of courues.filter((x) => x.jour >= lundi)) {
    const limite = limiteSortie(s.jour, sorties);
    if (s.distance_m !== null && limite !== null && s.distance_m > limite) {
      l.push({ sujet: "sortie_longue", jour: s.jour, distance_m: s.distance_m, limite_m: limite });
    }
  }

  const semaine = (n: number, champ: "duree_s" | "denivele_m"): number | null => {
    const de = ajouterJours(lundi, -7 * n);
    const valeurs = courues.filter((s) => s.jour >= de && s.jour <= ajouterJours(de, 6)).map((s) => s[champ]);
    // Une mesure absente rendrait la somme trop basse, donc la hausse trop forte.
    return valeurs.length === 0 || valeurs.includes(null) ? null : valeurs.reduce<number>((t, v) => t + v!, 0);
  };
  for (const [mesure, champ] of [
    ["duree", "duree_s"],
    ["denivele", "denivele_m"],
  ] as const) {
    const actuelle = semaine(0, champ);
    const avant = [1, 2, 3, 4].map((n) => semaine(n, champ));
    if (actuelle === null || !avant.every((v) => v !== null)) continue;
    const a = hausseSemaine(actuelle, avant);
    if (a?.regle === "hausse_de_la_semaine") l.push({ sujet: "hausse", mesure, hausse_pct: a.hausse_pct });
  }
  return l;
}

export type Total = { sorties: number; distance_m: number; duree_s: number; denivele_m: number | null };

/** Total à pied entre deux jours. Le dénivelé est absent si une seule sortie n'en a pas. */
export function totalEntre(sorties: readonly Courue[], de: Jour, a: Jour): Total {
  const l = sorties.filter((s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour >= de && s.jour <= a);
  return {
    sorties: l.length,
    distance_m: l.reduce((t, s) => t + (s.distance_m ?? 0), 0),
    duree_s: l.reduce((t, s) => t + s.duree_s, 0),
    denivele_m: l.some((s) => s.denivele_m === null) ? null : l.reduce((t, s) => t + s.denivele_m!, 0),
  };
}
