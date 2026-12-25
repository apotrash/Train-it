import { describe, expect, it } from "vitest";
import {
  adapter,
  ajouterJours,
  allureAjustee,
  analyser,
  chargeSeance,
  coutPente,
  decompte,
  denivele,
  deriveCardiaque,
  etatDuJour,
  hausseSemaine,
  jourLocal,
  limiteSortie,
  lundi,
  type Mesures,
  marquerAberrants,
  mesuresVides,
  phases,
  plageHabituelle,
  type SanteJour,
  type Seance,
  seanceRealisee,
  tempsParZone,
  tendancePoids,
  verifierSeance,
  vitesseAscensionnelle,
  zonesValides,
} from "../src/index.ts";

/** Sortie fictive : une mesure par seconde, vitesse et altitude données par des fonctions. */
function sortie(n: number, o: { v?: number; alt?: (d: number) => number; fc?: (t: number) => number } = {}): Mesures {
  const { v = 3, alt = () => 100, fc = () => 140 } = o;
  const m = mesuresVides(n);
  for (let i = 0; i < n; i++) {
    m.t[i] = i;
    m.dist[i] = i * v;
    m.alt[i] = alt(i * v);
    m.fc[i] = fc(i);
    m.lat[i] = 45 + (i * v) / 111_195;
    m.lon[i] = 5;
  }
  return m;
}
const seance = (o: Partial<Seance> = {}): Seance => ({
  id: "s",
  jour: "2030-03-05",
  debut_utc: null,
  type: "endurance",
  titre: "Facile",
  duree_s: 2700,
  distance_m: null,
  denivele_m: null,
  blocs: [],
  etat: "prevue",
  origine: "saisie",
  ...o,
});

describe("temps", () => {
  it("garde le jour vécu, pas le jour universel", () => {
    expect(jourLocal(new Date("2030-07-01T22:30:00Z"), "Europe/Paris")).toBe("2030-07-02");
    expect(jourLocal(new Date("2030-07-01T22:30:00Z"), "America/Montreal")).toBe("2030-07-01");
  });
  it("traverse le changement d'heure et trouve le lundi", () => {
    expect(ajouterJours("2030-03-30", 2)).toBe("2030-04-01");
    expect(lundi("2030-03-10")).toBe("2030-03-04");
    expect(lundi("2030-03-04")).toBe("2030-03-04");
  });
});

describe("dénivelé", () => {
  it("retrouve une montée et une descente connues", () => {
    const m = sortie(2000, { alt: (d) => 500 + 200 * Math.sin((d / 6000) * Math.PI) });
    expect(denivele(m)!.positif_m).toBeCloseTo(200, -1);
    expect(denivele(m)!.negatif_m).toBeCloseTo(200, -1);
  });
  it("ne compte pas le bruit du baromètre", () => {
    let graine = 1;
    const bruit = () => ((graine = (graine * 16807) % 2147483647) / 2147483647 - 0.5) * 3;
    expect(denivele(sortie(3600, { alt: () => 100 + bruit() }))!.positif_m).toBeLessThan(3);
  });
  it("additionne les bosses", () => {
    const m = sortie(4000, { alt: (d) => 100 + 20 * (1 - Math.cos((d / 1000) * 2 * Math.PI)) });
    const attendu = 12 * 40;
    expect(Math.abs(denivele(m)!.positif_m - attendu) / attendu).toBeLessThan(0.03);
  });
  it("dit qu'il ne sait pas sans altitude", () => {
    const m = sortie(100);
    m.alt.fill(Number.NaN);
    expect(denivele(m)).toBeNull();
    expect(allureAjustee(m)).toBeNull();
  });
});

describe("allure et montées", () => {
  it("suit le coût mesuré par Minetti", () => {
    expect(coutPente(0)).toBeCloseTo(3.6);
    expect(coutPente(0.1)).toBeCloseTo(5.97, 1);
    expect(coutPente(0.9)).toBe(coutPente(0.45));
  });
  it("vaut l'allure réelle sur le plat, et mieux en montée", () => {
    expect(allureAjustee(sortie(1800))).toBeCloseTo(1000 / 3, 0);
    expect(allureAjustee(sortie(1800, { alt: (d) => d * 0.1 }))!).toBeLessThan(1000 / 3 / 1.5);
  });
  it("ignore les pauses", () => {
    const m = sortie(1800);
    for (let i = 900; i < 1800; i++) m.t[i]! += 600;
    expect(allureAjustee(m)).toBeCloseTo(1000 / 3, 0);
  });
  it("mesure la vitesse ascensionnelle des vraies montées seulement", () => {
    expect(vitesseAscensionnelle(sortie(1800, { v: 1, alt: (d) => d * 0.2 }))).toBeCloseTo(720, -1);
    expect(vitesseAscensionnelle(sortie(1800, { alt: (d) => 100 + 15 * Math.sin(d / 200) }))).toBeNull();
  });
});

describe("fréquence cardiaque", () => {
  it("mesure la dérive d'une sortie facile et longue", () => {
    const m = sortie(3600, { fc: (t) => (t < 1800 ? 140 : 147) });
    expect(deriveCardiaque(m, true)).toBeCloseTo((1 - 140 / 147) * 100, 0);
    expect(deriveCardiaque(m, false)).toBeNull();
    expect(deriveCardiaque(sortie(2000), true)).toBeNull();
  });
  it("répartit le temps par zone", () => {
    expect(tempsParZone(sortie(601, { fc: (t) => (t <= 200 ? 120 : 160) }), [130, 150])).toEqual([200, 0, 400]);
  });

  it("refuse des zones qui ne montent pas ou dépassent la FC maximale", () => {
    expect(zonesValides([120, 140, 160, 175], 190)).toBe(true);
    expect(zonesValides([120, 140, 160, 175], null)).toBe(true);
    expect(zonesValides([120, 120, 160, 175], 190)).toBe(false);
    expect(zonesValides([120, 140, 160, 190], 190)).toBe(false);
  });
  it("marque un pic et un saut GPS sans les effacer", () => {
    const m = sortie(300);
    m.fc[50] = 250;
    for (let i = 100; i < 110; i++) m.lat[i]! += 0.05;
    expect(marquerAberrants(m)).toBe(11);
    expect(m.fc[50]).toBe(250);
    expect(m.exclu[111]).toBe(0);
  });
});

it("analyse une sortie de 10 heures en moins d'une seconde", () => {
  const m = sortie(36_000, { alt: (d) => 800 + 300 * Math.sin(d / 3000) });
  const t = performance.now();
  expect(analyser(m, true).denivele!.positif_m).toBeGreaterThan(3000);
  expect(performance.now() - t).toBeLessThan(1000);
});

describe("tendances", () => {
  const points = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ jour: ajouterJours("2030-03-01", i), valeur: 60 + (i % 2) }));
  it("attend 14 mesures avant de parler d'habitude", () => {
    expect(plageHabituelle(points(13), "2030-03-15")).toBeNull();
    expect(plageHabituelle(points(14), "2030-03-15")!.moyenne).toBeCloseTo(60.5);
  });
  it("attend 3 pesées avant une tendance", () => {
    expect(tendancePoids(points(2), "2030-03-02")).toBeNull();
    expect(tendancePoids(points(3), "2030-03-03")).toBeCloseTo(60.33);
  });
});

describe("état du jour", () => {
  const jour = "2030-04-01";
  const calme = { douleur: 0, foulee_modifiee: false, malade: false, signe_alarme: false, fatigue: 2 };
  const nuits = (fin: Partial<SanteJour> = {}): SanteJour[] =>
    Array.from({ length: 29 }, (_, i) => ({
      jour: ajouterJours(jour, i - 28),
      sommeil_s: 27_000,
      vfc_ms: 60 + (i % 3),
      fc_repos: 50 + (i % 2),
      ...(i === 28 ? fin : {}),
    }));
  const cas: [string, Parameters<typeof etatDuJour>[1], SanteJour[], string][] = [
    ["tout va bien", calme, nuits(), "vert"],
    ["un seul signal de la montre", calme, nuits({ sommeil_s: 15_000 }), "vert"],
    ["deux signaux de la montre", calme, nuits({ sommeil_s: 15_000, fc_repos: 65 }), "orange"],
    ["fatigue forte malgré une montre rassurante", { ...calme, fatigue: 8 }, nuits(), "orange"],
    ["douleur légère", { ...calme, douleur: 2 }, nuits(), "orange"],
    ["douleur à 5", { ...calme, douleur: 5 }, nuits(), "rouge"],
    ["foulée modifiée, douleur faible", { ...calme, douleur: 1, foulee_modifiee: true }, nuits(), "rouge"],
    ["maladie", { ...calme, malade: true }, nuits(), "rouge"],
    ["aucune donnée", null, [], "inconnu"],
    ["ressenti seul", calme, [], "vert"],
    ["formulaire envoyé vide", { ...calme, douleur: null, fatigue: null }, [], "inconnu"],
  ];
  it.each(cas)("%s", (_, r, s, attendu) => expect(etatDuJour(jour, r, s).couleur).toBe(attendu));

  it("signale une mesure absente au lieu de la compter comme mauvaise", () => {
    const e = etatDuJour(jour, calme, nuits({ sommeil_s: null, vfc_ms: null }));
    expect(e).toMatchObject({ couleur: "vert", absentes: ["sommeil", "vfc"] });
  });
  it("allège, n'augmente jamais, et ne touche pas au passé", () => {
    const orange = etatDuJour(jour, { ...calme, douleur: 2 }, []);
    const s = seance({ type: "cotes", titre: "Côtes", duree_s: 3600, distance_m: 9000 });
    expect(adapter(s, orange)).toMatchObject({ type: "endurance", duree_s: 2400, distance_m: 6030 });
    expect(adapter({ ...s, type: "renforcement" }, orange)).not.toHaveProperty("type");
    expect(adapter({ ...s, etat: "faite" }, orange)).toBeNull();
    expect(adapter(s, etatDuJour(jour, { ...calme, malade: true }, []))).toEqual({ etat: "annulee" });
    expect(adapter(s, etatDuJour(jour, null, []))).toBeNull();
  });
});

describe("plan", () => {
  it("place les phases sans trou, jusqu'à la veille", () => {
    const p = phases("2030-01-07", "2030-10-12");
    expect(p.map((x) => x.nom)).toEqual(["base", "developpement", "specifique", "affutage"]);
    expect(p[0]!.debut).toBe("2030-01-07");
    expect(p[3]).toMatchObject({ debut: "2030-09-30", fin: "2030-10-11" });
    for (let i = 1; i < p.length; i++) expect(p[i]!.debut).toBe(ajouterJours(p[i - 1]!.fin, 1));
  });
  it("raccourcit quand la course est proche", () => {
    expect(phases("2030-01-01", "2030-02-12").map((p) => p.nom)).toHaveLength(4);
    expect(phases("2030-01-01", "2030-01-08").map((p) => p.nom)).toEqual(["affutage"]);
    expect(phases("2030-01-08", "2030-01-01")).toEqual([]);
  });
  it("décompte jusqu'au jour J", () => {
    const c = { jour: "2030-10-12" };
    expect(decompte(c, "2030-01-07", "2030-10-01")).toEqual({ jours: 11, semaines: 1, phase: "affutage" });
    expect(decompte(c, "2030-01-07", "2030-10-12")).toMatchObject({ jours: 0, phase: null });
    expect(decompte(c, "2030-01-07", "2030-10-13")).toBeNull();
  });
  it("limite une sortie à 10 % de plus que la plus longue des 30 derniers jours", () => {
    const h = [
      { jour: "2030-02-20", sport: "course" as const, distance_m: 10_000, ignoree: false },
      { jour: "2030-02-21", sport: "velo" as const, distance_m: 60_000, ignoree: false },
      { jour: "2030-02-22", sport: "trail" as const, distance_m: 40_000, ignoree: true },
      { jour: "2030-01-01", sport: "trail" as const, distance_m: 20_000, ignoree: false },
    ];
    expect(limiteSortie("2030-03-05", h)).toBeCloseTo(11_000);
    expect(verifierSeance(seance({ distance_m: 12_000 }), [], h)[0]).toMatchObject({ regle: "sortie_trop_longue" });
    expect(verifierSeance(seance({ distance_m: 11_000 }), [], h)).toEqual([]);
    expect(limiteSortie("2030-03-05", [])).toBeNull();
  });
  it("sépare les séances dures de 48 heures", () => {
    const s = seance({ type: "cotes" });
    const veille = seance({ id: "v", type: "longue", jour: "2030-03-04" });
    expect(verifierSeance(s, [veille], [])).toHaveLength(1);
    expect(verifierSeance(s, [{ ...veille, jour: "2030-03-03" }], [])).toEqual([]);
    expect(verifierSeance(s, [{ ...veille, etat: "annulee" }], [])).toEqual([]);
    expect(verifierSeance(seance(), [veille], [])).toEqual([]);
  });
  it("signale une forte semaine sans bloquer", () => {
    expect(hausseSemaine(14_000, [10_000, 10_000])).toMatchObject({ bloque: false });
    expect(hausseSemaine(12_000, [10_000, 10_000])).toBeNull();
    expect(hausseSemaine(12_000, [])).toBeNull();
  });
  it("rattache une sortie seulement quand il n'y a pas de doute", () => {
    const s = { jour: "2030-03-05", sport: "trail" as const };
    expect(seanceRealisee(s, [seance(), seance({ id: "r", type: "renforcement" })])?.id).toBe("s");
    expect(seanceRealisee(s, [seance(), seance({ id: "b" })])).toBeNull();
    expect(seanceRealisee({ ...s, sport: "velo" }, [seance()])).toBeNull();
  });
  it("calcule la charge seulement avec un ressenti", () => {
    expect(chargeSeance(4, 3600)).toBe(240);
    expect(chargeSeance(null, 3600)).toBeNull();
  });
});
