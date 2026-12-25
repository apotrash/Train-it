/** Comparaisons à son propre historique. Sans assez de mesures, le résultat est `null`, jamais une estimation. */
import { repere } from "./reperes.ts";
import { ajouterJours, type Jour } from "./temps.ts";

export type Point = { jour: Jour; valeur: number | null };
export type Plage = { moyenne: number; ecart: number };

const entre = (points: readonly Point[], de: Jour, a: Jour): number[] =>
  points.flatMap((p) => (p.valeur !== null && p.jour >= de && p.jour <= a ? [p.valeur] : []));

const moyenne = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / v.length;

/** Moyenne et variation des 28 jours qui précèdent `jour`, sans compter `jour`. */
export function plageHabituelle(points: readonly Point[], jour: Jour): Plage | null {
  const v = entre(points, ajouterJours(jour, -repere("plage_habituelle_j")), ajouterJours(jour, -1));
  if (v.length < repere("plage_mesures_min")) return null;
  const m = moyenne(v);
  return { moyenne: m, ecart: Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) };
}

function moyenneGlissante(points: readonly Point[], jour: Jour, jours: number, minimum: number): number | null {
  const v = entre(points, ajouterJours(jour, 1 - jours), jour);
  return v.length < minimum ? null : moyenne(v);
}

export const vfcRecente = (p: readonly Point[], jour: Jour) =>
  moyenneGlissante(p, jour, repere("vfc_fenetre_j"), repere("vfc_mesures_min"));

export const tendancePoids = (p: readonly Point[], jour: Jour) =>
  moyenneGlissante(p, jour, repere("poids_fenetre_j"), repere("poids_mesures_min"));
