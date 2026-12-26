import { describe, expect, it } from "vitest";
import {
  boucler,
  densifier,
  type Etape,
  ecrireGpx,
  inserer,
  lireGpx,
  type PointTrace,
  pointsDe,
  poserAltitudes,
  rangs,
  tracer,
} from "../src/index.ts";

const p = (lat: number, lon: number, alt = Number.NaN): PointTrace => ({ lat, lon, alt });
const e = (lat: number, lon: number, droit = false): Etape => ({ lat, lon, droit });
const ligne = (n: number) => Array.from({ length: n }, (_, i) => p(48 + i / 1000, 2, 100 + i));

describe("fichier GPX", () => {
  it("se relit tel qu'il a été écrit, nom compris", () => {
    const nom = `Boucle <d'hiver> & "côtes"`;
    const t = lireGpx(ecrireGpx(nom, [p(48, 2, 100), p(48.01, 2.01), p(48.02, 2, 130.25)]))!;
    expect(t.nom).toBe(nom);
    expect(pointsDe(t.mesures).map((x) => [x.lat, x.lon])).toEqual([
      [48, 2],
      [48.01, 2.01],
      [48.02, 2],
    ]);
    expect([...t.mesures.alt]).toEqual([100, Number.NaN, expect.closeTo(130.3, 1)]);
  });
  it("prend le nom du tracé, sinon celui du fichier, jamais celui d'un point", () => {
    const pts = '<trkpt lat="48" lon="2"><name>Col</name></trkpt><trkpt lat="48.1" lon="2"/>';
    const gpx = (tete: string, trk: string) => `<gpx>${tete}<trk>${trk}<trkseg>${pts}</trkseg></trk></gpx>`;
    expect(lireGpx(gpx("<metadata><name>Fichier</name></metadata>", "<name><![CDATA[A & B]]></name>"))!.nom).toBe(
      "A & B",
    );
    expect(lireGpx(gpx("<metadata><name>Fichier &#233;</name></metadata>", ""))!.nom).toBe("Fichier é");
    expect(lireGpx(gpx("", ""))!.nom).toBeNull();
  });
});

describe("altitudes", () => {
  it("voit une bosse entre deux points éloignés", () => {
    const long = [p(48, 2, 100), p(48.01, 2, 100)];
    const dense = densifier(long);
    expect(tracer(dense).distance_m).toBeCloseTo(tracer(long).distance_m, 0);
    expect(dense.length).toBeGreaterThan(55);
    const milieu = dense.length / 2;
    const { points, manquantes } = poserAltitudes(
      dense,
      dense.map((_, i) => 150 - 50 * Math.abs(i / milieu - 1)),
    );
    expect(manquantes).toBe(0);
    expect(tracer(points).denivele_m!).toBeGreaterThan(45);
    expect(tracer(long).denivele_m).toBe(0);
  });
  it("garde l'altitude d'origine là où l'IGN ne sait pas, et le dit", () => {
    const r = poserAltitudes([p(46, 6, 900), p(46, 7, 800)], [905, null]);
    expect([r.points.map((x) => x.alt), r.manquantes]).toEqual([[905, 800], 0.5]);
  });
});

describe("étapes", () => {
  it("suit l'ordre des étapes sur un aller-retour", () => {
    const aller = ligne(11);
    const tout = [...aller, ...aller.toReversed().slice(1)];
    const etapes = [e(48, 2), e(48.003, 2), e(48.01, 2), e(48.003, 2), e(48, 2)];
    expect(rangs(tout, etapes)).toEqual([0, 3, 10, 17, 20]);
  });
  it("insère au bon endroit et garde un tronçon droit", () => {
    const etapes = [e(48, 2), e(48.005, 2), e(48.01, 2, true)];
    expect(inserer(ligne(11), etapes, { lat: 48.002, lon: 2 }).map((x) => x.lat)).toEqual([48, 48.002, 48.005, 48.01]);
    const r = inserer(ligne(11), etapes, { lat: 48.008, lon: 2 });
    expect(r.map((x) => x.droit)).toEqual([false, false, true, true]);
  });
  it("ferme la boucle une seule fois", () => {
    const b = boucler([e(48, 2), e(48.1, 2)]);
    expect(b).toHaveLength(3);
    expect(boucler(b)).toEqual(b);
    expect(boucler([e(48, 2)])).toHaveLength(1);
  });
});
