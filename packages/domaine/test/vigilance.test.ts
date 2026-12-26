import { describe, expect, it } from "vitest";
import { ajouterJours, douleursParZone, type Sortie, totalEntre, vigilances } from "../src/index.ts";

const JOUR = "2030-03-31";
const il_y_a = (n: number) => ajouterJours(JOUR, -n);
const sortie = (n: number, o: Partial<Sortie> = {}) => ({
  jour: il_y_a(n),
  sport: "trail" as const,
  distance_m: 10_000,
  duree_s: 3600,
  denivele_m: 200,
  ignoree: false,
  ...o,
});
const douleur = (n: number, v: number | null, zone: string | null = "mollet") => ({
  jour: il_y_a(n),
  douleur: v,
  douleur_zone: zone,
});
const reguliere = [2, 9, 16, 23, 30].map((n) => sortie(n));

describe("vigilance", () => {
  it("compte les jours de douleur par zone, sans compter deux fois le même jour ni un zéro", () => {
    const l = [douleur(1, 2), douleur(1, 4), douleur(3, 1), douleur(2, 0), douleur(4, 3, "genou"), douleur(40, 5)];
    expect(douleursParZone(l, il_y_a(27))).toEqual([
      { zone: "mollet", jours: 2, max: 4, dernier: il_y_a(1) },
      { zone: "genou", jours: 1, max: 3, dernier: il_y_a(4) },
    ]);
  });
  it("signale une douleur qui revient avant tout le reste", () => {
    const l = [douleur(1, 2), douleur(5, 1), douleur(13, 1)];
    const longue = [...reguliere, sortie(1, { distance_m: 14_000 })];
    expect(vigilances(longue, l, JOUR).map((v) => v.sujet)).toEqual(["douleur", "sortie_longue", "hausse", "hausse"]);
    expect(vigilances(reguliere, [douleur(1, 2), douleur(5, 1), douleur(14, 1)], JOUR)).toEqual([]);
  });
  it("ne crie pas à la hausse sans quatre semaines connues ni avec un dénivelé absent", () => {
    const double = [...reguliere, sortie(1)];
    expect(vigilances(double, [], JOUR)).toEqual([
      { sujet: "hausse", mesure: "duree", hausse_pct: 100 },
      { sujet: "hausse", mesure: "denivele", hausse_pct: 100 },
    ]);
    expect(vigilances(double.slice(1, 4), [], JOUR)).toEqual([]);
    const sans = [...reguliere, sortie(1, { denivele_m: null })];
    expect(vigilances(sans, [], JOUR)).toMatchObject([{ mesure: "duree" }]);
    expect(totalEntre(sans, il_y_a(6), JOUR)).toMatchObject({ sorties: 2, distance_m: 20_000, denivele_m: null });
  });
  it("laisse de côté le vélo et les sorties ignorées", () => {
    const autres = [sortie(1, { sport: "velo", distance_m: 80_000 }), sortie(1, { ignoree: true })];
    expect(vigilances([...reguliere, ...autres], [], JOUR)).toEqual([]);
  });
});
