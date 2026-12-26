import { ajouterJours, type Cadre, instantLocal, type Jour, repere, type Seance } from "@train-it/domaine";
import { describe, expect, it } from "vitest";
import {
  CADRE_NEUTRE,
  enregistrerCourse,
  garderSemaine,
  lire,
  noterSortie,
  preparerSemaine,
  reglerTout,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const PARIS = "Europe/Paris";
const DEPART = "2030-01-07";
const COURSE = "2030-11-03";
type Faite = Pick<Seance, "type" | "duree_s"> & { distance_m: number };

/** Une saison suivie à la lettre, sauf les semaines de `vides`, où rien n'est couru. */
async function saison(cadre: Partial<Cadre>, km_h = 9.2, vides: number[] = []): Promise<Faite[][]> {
  const b = baseMemoire();
  await reglerTout(b, {
    "plan.cadre": { ...CADRE_NEUTRE, ...cadre },
    "plan.niveau": {
      jour: ajouterJours(DEPART, -2),
      sorties_semaine: 3,
      plus_longue_m: 15_000,
      habituelle_m: 10_000,
      habituelle_s: Math.round(36_000 / km_h),
    },
  });
  await enregistrerCourse(b, { nom: "Course fictive", jour: COURSE, role: "principale" });
  const semaines: Faite[][] = [];
  for (let s: Jour = DEPART; s < COURSE; s = ajouterJours(s, 7)) {
    const m = { jour: s, maintenant: instantLocal(s, 0, PARIS), fuseau: PARIS };
    const p = await preparerSemaine(b, s, m);
    if (!p?.possible) throw new Error(`${s} ${JSON.stringify(p)}`);
    await garderSemaine(b, s, m, p);
    const seances = await lire.seancesEntre(b, s, ajouterJours(s, 6));
    const courues = seances.filter((x) => x.type !== "renforcement");
    if (!vides.includes(semaines.length)) {
      for (const x of courues) {
        const { jour, duree_s, distance_m } = x;
        await noterSortie(b, { jour, sport: "trail", duree_s, distance_m, denivele_m: null }, PARIS, x);
      }
    }
    semaines.push(courues.map((x) => ({ type: x.type, duree_s: x.duree_s, distance_m: x.distance_m! })));
  }
  return semaines;
}
const plusGrande = (s: Faite[], type: Seance["type"]) =>
  Math.max(0, ...s.filter((x) => x.type === type).map((x) => x.distance_m));

describe("une saison entière", () => {
  it.each([3, 4, 5])("à %i sorties, la sortie facile s'allonge peu à peu, sous ses plafonds", async (sorties) => {
    const s = await saison({ sorties });
    const faciles = s.map((x) => plusGrande(x, "endurance"));
    // Le premier mois reste à la distance ordinaire : la sortie longue progresse seule.
    expect(faciles.slice(0, 3)).toEqual([10_000, 10_000, 10_000]);
    expect(Math.max(...faciles)).toBeGreaterThanOrEqual(12_500);
    for (let i = 1; i < faciles.length; i++) {
      expect(faciles[i]! - Math.max(...faciles.slice(0, i))).toBeLessThanOrEqual(500);
    }
    for (const x of s.flat()) {
      if (x.type === "endurance") expect(x.duree_s).toBeLessThanOrEqual(repere("facile_max_min") * 60);
      else if (x.type !== "longue") expect(x.duree_s).toBeLessThanOrEqual(repere("dure_max_min") * 60);
    }
    // Rien n'est retiré du plan pour faire de la place, et la sortie longue reste la plus longue.
    s.slice(0, -1).forEach((x, i) => {
      // Trois sorties au départ, puis une de plus toutes les trois semaines tenues.
      expect(x).toHaveLength(Math.min(sorties, 3 + Math.floor(i / 3)));
      expect(plusGrande(x, "longue")).toBeGreaterThan(plusGrande(x, "endurance"));
    });
  });

  it("des semaines sans courir arrêtent la progression", async () => {
    const s = await saison({}, 9.2, [2, 3]);
    expect(plusGrande(s[4]!, "endurance")).toBe(10_000);
    expect(plusGrande(s[5]!, "endurance")).toBe(10_000);
  });

  it("une durée courte en semaine laisse sa place au renforcement", async () => {
    const s = await saison({ duree_max_semaine_min: 100 });
    for (const x of s.flat()) if (x.type === "endurance") expect(x.duree_s).toBeLessThanOrEqual(65.5 * 60);
  });
});
