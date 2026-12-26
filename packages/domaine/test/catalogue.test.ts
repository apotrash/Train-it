import { describe, expect, it } from "vitest";
import {
  auCatalogue,
  CATALOGUE,
  type Course,
  changements,
  chercherAuCatalogue,
  estJour,
  propositionDuCatalogue,
  sourcesApresSaisie,
} from "../src/index.ts";

const JOUR = "2026-12-26";
const grandTrail = () => chercherAuCatalogue("grand trail templiers", JOUR)[0]!;

describe("catalogue de courses", () => {
  it.each(CATALOGUE.map((c) => [c.nom, c] as const))("%s : relevé cohérent", (_, c) => {
    expect(estJour(c.jour)).toBe(true);
    for (const adresse of [c.site, c.reglement, c.trace ?? c.site]) expect(adresse).toMatch(/^https:\/\//);
    for (const h of c.departs) expect(h).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    expect([...c.departs].sort()).toEqual(c.departs);
    const kms = c.passages.flatMap((p) => (p.km === null ? [] : [p.km]));
    expect([...kms].sort((a, b) => a - b)).toEqual(kms);
    for (const km of kms) expect(km * 1000).toBeLessThan(c.distance_m!);
    for (const p of c.passages) expect(p.barriere ?? "9h30").toMatch(/^\d{1,2}h\d{2}( le lendemain)?$/);
  });
  it("ne contient chaque course qu'une fois", () => {
    expect(new Set(CATALOGUE.map((c) => c.site)).size).toBe(CATALOGUE.length);
  });

  it("se cherche par nom, lieu ou distance, sans les accents", () => {
    expect(grandTrail().nom).toBe("Grand Trail des Templiers");
    expect(chercherAuCatalogue("integrale", JOUR).map((c) => c.nom)).toEqual(["Intégrale des Causses"]);
    expect(chercherAuCatalogue("millau 80 km", JOUR)).toHaveLength(1);
    expect(chercherAuCatalogue("inconnue", JOUR)).toEqual([]);
  });
  it("ne propose plus une course passée", () => {
    expect(chercherAuCatalogue("templiers", "2027-10-24").map((c) => c.nom)).toEqual(["Grand Trail des Templiers"]);
    expect(chercherAuCatalogue("", "2027-10-25")).toEqual([]);
  });

  it("préremplit la fiche, garde les sources, laisse l'absent absent", () => {
    const p = propositionDuCatalogue(grandTrail());
    expect(p.valeurs).toMatchObject({
      jour: "2027-10-24",
      heure_depart: "05:10",
      distance_m: 80_000,
      denivele_m: 3497,
    });
    expect(p.valeurs.prix).toBeUndefined();
    expect(p.sources.materiel?.page).toContain("reglement");
    const s = sourcesApresSaisie({ ...p.valeurs, denivele_m: 3500 }, p, null, "2026-12-27T08:00:00.000Z");
    expect(s.distance_m?.page).toBe(grandTrail().site);
    expect(s.denivele_m?.page).toBeNull();
  });
  it("signale ce que deux documents officiels disent différemment", () => {
    const [boffi] = chercherAuCatalogue("boffi", JOUR);
    expect(propositionDuCatalogue(boffi!).sources.passages?.verifie).toBe(false);
  });
  it("retrouve une course enregistrée par son site", () => {
    expect(auCatalogue(grandTrail().site)?.trace).toContain("tracedetrail.fr");
    expect(auCatalogue(null)).toBeNull();
  });

  it("une relecture ne prend pas « point d'eau » pour un changement", () => {
    const p = propositionDuCatalogue(grandTrail());
    const passages = p.valeurs.passages!;
    const lue = { ...p, valeurs: { passages: passages.map((x) => ({ ...x, nom: x.nom.replace(/ \(.*/, "") })) } };
    const texte = passages.map((x) => `${x.nom.replace(/ \(.*/, "")} ${x.barriere ?? ""}`).join("\n");
    const l = {
      donnees: { informations: [], passages: [], materiel: [] },
      pages: [{ adresse: "a", texte }],
      lu_le: "",
    };
    expect(changements({ ...p.valeurs, sources: p.sources } as Course, lue, l)).toEqual([]);
  });
});
