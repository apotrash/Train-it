import { expect, it } from "vitest";
import { FitIllisible, lireFit } from "../src/index.ts";
import { fabriquerFit } from "./fabriquer.ts";

const PARIS = "Europe/Paris";

it("lit les totaux et les mesures", () => {
  const s = lireFit(fabriquerFit({ altitude: (t) => 100 + t / 10 }), PARIS);
  expect(s).toMatchObject({
    cle: "fit:1:2030-03-05T17:00:00.000Z",
    sport: "trail",
    jour: "2030-03-05",
    fuseau: PARIS,
    distance_m: 5400,
    duree_s: 1800,
    duree_totale_s: 1860,
    denivele_m: 12,
    fc_moyenne: 140,
  });
  expect(s.mesures.n).toBe(1801);
  expect(s.mesures.t[1800]).toBe(1800);
  expect(s.mesures.alt[1000]).toBeCloseTo(200, 0);
  expect(s.mesures.lat[0]).toBeCloseTo(45, 5);
});

it("laisse vide ce que la montre n'a pas mesuré", () => {
  const s = lireFit(fabriquerFit({ fc: null, gps: false }), PARIS);
  expect(s.fc_moyenne).toBeNull();
  expect(s.mesures.fc.every(Number.isNaN)).toBe(true);
  expect(s.mesures.lat.every(Number.isNaN)).toBe(true);
});

it("garde le jour vécu en voyage", () => {
  const debut = new Date("2030-03-05T23:30:00Z");
  expect(lireFit(fabriquerFit({ debut, decalage_h: 1 }), PARIS)).toMatchObject({ jour: "2030-03-06", fuseau: PARIS });
  expect(lireFit(fabriquerFit({ debut, decalage_h: -5 }), PARIS)).toMatchObject({
    jour: "2030-03-05",
    fuseau: "Etc/GMT+5",
  });
  expect(lireFit(fabriquerFit({ debut, decalage_h: 9 }), PARIS)).toMatchObject({
    jour: "2030-03-06",
    fuseau: "Etc/GMT-9",
  });
});

it("refuse un fichier abîmé ou d'un autre format", () => {
  const f = fabriquerFit();
  f[f.length >> 1]! ^= 0xff;
  expect(() => lireFit(f, PARIS)).toThrow(FitIllisible);
  expect(() => lireFit(fabriquerFit().slice(0, 5000), PARIS)).toThrow(FitIllisible);
  expect(() => lireFit(new TextEncoder().encode("<gpx></gpx> mais pas du FIT"), PARIS)).toThrow(FitIllisible);
});

it("lit une sortie de 10 heures en moins de 10 secondes", () => {
  const f = fabriquerFit({ duree_s: 36_000 });
  const t = performance.now();
  expect(lireFit(f, PARIS).mesures.n).toBe(36_001);
  expect(performance.now() - t).toBeLessThan(10_000);
});
