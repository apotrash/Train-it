import { ecrireGpx, type PointTrace } from "@train-it/domaine";
import { expect, it } from "vitest";
import {
  enregistrerDessin,
  importerTrace,
  ligneDe,
  mesurer,
  recalculerAltitudes,
  retablir,
  supprimer,
  traces,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const p = (lat: number, alt = Number.NaN): PointTrace => ({ lat, lon: 2, alt });
const octets = (nom: string, points: PointTrace[]) => new TextEncoder().encode(ecrireGpx(nom, points));
/** Une montée régulière de 100 m par centième de degré. */
const montee = async (l: readonly PointTrace[]) => l.map((x) => (x.lat - 48) * 10_000);
const etapes = [48, 48.01].map((lat) => ({ lat, lon: 2, droit: false }));

it("garde une fois le même fichier, sous le nom écrit dedans", async () => {
  const b = baseMemoire();
  const f = octets("Boucle fictive", [p(48, 100), p(48.01, 150)]);
  const a = await importerTrace(b, "a.gpx", f);
  expect(await importerTrace(b, "a.gpx", f)).toEqual({ id: a.id, nouvelle: false });
  const [t, ...reste] = await traces(b);
  expect([t!.nom, t!.origine, t!.altitudes, t!.montee_m, reste.length]).toEqual([
    "Boucle fictive",
    "import",
    "fichier",
    50,
    0,
  ]);
  await expect(importerTrace(b, "b.gpx", new TextEncoder().encode("<html/>"))).rejects.toEqual({
    code: "gpx_illisible",
  });
  await supprimer(b, "traces", a.id);
  expect(await traces(b)).toEqual([]);
  await retablir(b, "traces", a.id);
  expect(await traces(b)).toHaveLength(1);
});

it("un fichier sans altitude le dit, puis reçoit celles de l'IGN et reste reconnu", async () => {
  const b = baseMemoire();
  const f = octets("", [p(48), p(48.01)]);
  const { id } = await importerTrace(b, "sans-nom.gpx", f);
  let [t] = await traces(b);
  expect([t!.nom, t!.altitudes, t!.montee_m]).toEqual(["sans-nom", null, null]);
  await expect(recalculerAltitudes(b, t!, async (l) => l.map(() => null))).rejects.toEqual({
    code: "altitudes_absentes",
  });
  expect(await recalculerAltitudes(b, t!, montee)).toBe(0);
  [t] = await traces(b);
  expect(t!.altitudes).toBe("ign");
  expect(Math.abs(t!.montee_m! - 100)).toBeLessThan(3);
  expect(await importerTrace(b, "sans-nom.gpx", f)).toEqual({ id, nouvelle: false });
});

it("un dessin se modifie sans doublon, et sans altitude IGN il ne promet aucun dénivelé", async () => {
  const b = baseMemoire();
  const ligne = await mesurer([p(48, 0), p(48.01, 0)], montee);
  const id = await enregistrerDessin(b, { nom: "Dessin", etapes, difficulte: 4, ligne });
  const [t] = await traces(b);
  expect([t!.etapes, t!.difficulte, t!.altitudes]).toEqual([etapes, 4, "ign"]);

  const sans = { ...ligne, altitudes: null };
  await enregistrerDessin(b, { nom: "Dessin 2", etapes, difficulte: 2, ligne: sans }, id);
  const l = await traces(b);
  expect([l.length, l[0]!.nom, l[0]!.montee_m, l[0]!.altitudes]).toEqual([1, "Dessin 2", null, null]);
  expect((await ligneDe(b, l[0]!.original)).denivele_m).toBeNull();
});
