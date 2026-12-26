import { describe, expect, it } from "vitest";
import { ajouterJours, arretConstate, type Pause, palierDeReprise, type RaisonPause } from "../src/index.ts";

const LUNDI = "2030-01-07";
const pause = (jours: number, raison: RaisonPause, reprise = LUNDI): Pause => ({
  debut: ajouterJours(reprise, -jours),
  reprise,
  raison,
  retirees: [],
});
const suite = (p: Pause) =>
  [0, 1, 2, 3].map((n) => palierDeReprise(ajouterJours(LUNDI, 7 * n), [p])?.facteur ?? 1).join(" ");

describe("reprise", () => {
  it.each([
    [3, "vacances", "1 1 1 1"],
    [7, "vacances", "0.75 1 1 1"],
    [14, "vacances", "0.5 0.75 1 1"],
    [30, "autre", "0.5 0.5 0.75 1"],
    [2, "maladie", "0.75 1 1 1"],
    [7, "blessure", "0.5 0.75 1 1"],
    [60, "blessure", "0.5 0.5 0.75 1"],
  ] as const)("après %i jours de %s : %s", (jours, raison, attendu) => {
    expect(suite(pause(jours, raison))).toBe(attendu);
  });
  it("reprendre en fin de semaine n'use pas un palier", () => {
    expect(suite(pause(14, "vacances", ajouterJours(LUNDI, 3)))).toBe("0.5 0.5 0.75 1");
    expect(suite(pause(14, "vacances", ajouterJours(LUNDI, 2)))).toBe("0.5 0.75 1 1");
  });
  it("une pause en cours ou à venir ne donne pas de palier, deux reprises gardent la plus prudente", () => {
    expect(palierDeReprise(LUNDI, [{ ...pause(9, "autre"), reprise: null }])).toBeNull();
    expect(palierDeReprise(ajouterJours(LUNDI, -7), [pause(9, "autre")])).toBeNull();
    expect(palierDeReprise(LUNDI, [pause(5, "autre"), pause(30, "autre")])?.facteur).toBe(0.5);
  });
});

describe("arrêt non déclaré", () => {
  const manquee = (jour: string) => ({ jour, etat: "manquee" as const, type: "endurance" as const });
  const sortie = (jour: string) => ({ jour, sport: "trail" as const, ignoree: false });
  const JOUR = "2030-03-15";
  it("part de la première séance manquée après la dernière sortie", () => {
    const seances = [manquee("2030-03-01"), manquee("2030-03-08"), manquee("2030-03-06")];
    expect(arretConstate(seances, [sortie("2030-03-03")], [], JOUR)).toEqual({
      debut: "2030-03-06",
      jours: 9,
      manquees: 2,
    });
    expect(arretConstate(seances, [sortie("2030-03-09")], [], JOUR)).toBeNull();
  });
  it("se tait pour quelques jours, sans séance manquée, en pause ou après une pause déclarée", () => {
    const pause = { debut: "2030-03-01", raison: "vacances" as const, retirees: [] };
    const l = [manquee("2030-03-06")];
    expect(arretConstate([manquee("2030-03-12")], [], [], JOUR)).toBeNull();
    expect(arretConstate([], [sortie("2030-02-01")], [], JOUR)).toBeNull();
    expect(arretConstate(l, [], [{ ...pause, reprise: null }], JOUR)).toBeNull();
    expect(arretConstate(l, [], [{ ...pause, reprise: JOUR }], JOUR)).toBeNull();
    expect(arretConstate(l, [], [{ ...pause, reprise: "2030-03-06" }], JOUR)).toMatchObject({ manquees: 1 });
  });
});
