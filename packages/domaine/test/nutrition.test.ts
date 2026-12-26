import { describe, expect, it } from "vitest";
import { composer, consignes, type Essai, palierGlucides, type TypeSeance } from "../src/index.ts";

const seance = (type: TypeSeance, min: number) => ({ type, duree_s: min * 60, blocs: composer(type, min * 60) });

describe("nutrition", () => {
  it.each([
    ["endurance", 45, "facile"],
    ["endurance", 65, "facile"],
    ["cotes", 60, "intense"],
    ["descente", 60, "facile"],
    ["longue", 90, "longue"],
    ["cotes", 90, "longue"],
    ["longue", 180, "tres_longue"],
    ["renforcement", 90, "renforcement"],
  ] as const)("%s de %i min : %s", (type, min, cas) => {
    expect(consignes(seance(type, min), 70, 30).cas).toBe(cas);
  });
  it("une heure facile ne demande qu'un repas normal et de l'eau", () => {
    expect(consignes(seance("endurance", 60), 70, 60)).toMatchObject({
      avant: null,
      pendant: null,
      boisson_ml: null,
      salee: false,
      apres: { glucides: null, proteines: { de: 21, a: 35, par_kg: false } },
    });
  });
  it("une sortie longue donne de quoi remplir le sac, au palier atteint", () => {
    expect(consignes(seance("longue", 120), 70, 30)).toMatchObject({
      avant: { de: 70, a: 140, heures: { de: 1, a: 4 } },
      pendant: { par_heure_g: 30, total_g: 60 },
      boisson_ml: { de: 900, a: 1500 },
      salee: false,
    });
    expect(consignes(seance("longue", 150), 70, 45).salee).toBe(true);
  });
  it("sans poids, rend des grammes par kilo sans en supposer un", () => {
    expect(consignes(seance("longue", 120), null, 30).avant).toMatchObject({ de: 1, a: 2, par_kg: true });
  });
  it("le palier monte après trois sorties bien passées et redescend après des troubles", () => {
    const e = (n: number, g_h: number, digestion: number | null): Essai => ({
      jour: `2030-01-${String(n).padStart(2, "0")}`,
      g_h,
      digestion,
    });
    const trois = [e(1, 30, 0), e(8, 28, 2), e(15, 32, 1)];
    expect(palierGlucides([])).toEqual({ g_h: 30, reussis: 0, requis: 3 });
    expect(palierGlucides([...trois].reverse())).toEqual({ g_h: 45, reussis: 0, requis: 3 });
    expect(palierGlucides([...trois, e(20, 45, 6)]).g_h).toBe(30);
    expect(palierGlucides([...trois, e(20, 45, null), e(21, 10, 0)])).toMatchObject({ g_h: 45, reussis: 0 });
    expect(palierGlucides([...trois, ...[16, 17, 18, 19, 20, 21, 22].map((n) => e(n, 60, 0))]).g_h).toBe(60);
  });
});
