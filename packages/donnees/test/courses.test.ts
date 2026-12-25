import type { Lecture } from "@train-it/domaine";
import { expect, it } from "vitest";
import {
  attacherTrace,
  cocherRappel,
  deciderChangement,
  enregistrerCourse,
  lire,
  relireCoursesDues,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const INSTANT = "2027-02-01T08:00:00.000Z";
const SITE = "https://trail.test";
const annonce = (jour: string, mots: string): Lecture => ({
  donnees: {
    informations: [{ champ: "jour", valeur: jour, page: SITE, extrait: mots }],
    passages: [],
    materiel: [],
  },
  pages: [{ adresse: SITE, texte: `Rendez-vous le ${mots}` }],
  lu_le: INSTANT,
});
const seule = async (b: ReturnType<typeof baseMemoire>) => (await lire.courses(b))[0]!;

it("un changement du site attend une décision, puis se retient", async () => {
  const b = baseMemoire();
  await enregistrerCourse(b, { nom: "Fictive", jour: "2027-06-12", role: "etape", site: SITE });
  let lectures = 0;
  const site = async () => {
    lectures++;
    return annonce("2027-06-05", "5 juin 2027");
  };
  await relireCoursesDues(b, "2027-02-01", site, INSTANT);
  await relireCoursesDues(b, "2027-02-02", site, INSTANT);
  expect(lectures).toBe(1);
  let c = await seule(b);
  expect([c.jour, c.changements[0]?.apres, c.relecture_reussie]).toEqual(["2027-06-12", "2027-06-05", true]);

  await deciderChangement(b, c, c.changements[0]!, false);
  await relireCoursesDues(b, "2027-04-01", site, INSTANT);
  c = await seule(b);
  expect([c.jour, c.changements]).toEqual(["2027-06-12", []]);

  await relireCoursesDues(b, "2027-04-01", async () => annonce("2027-06-19", "19 juin 2027"), INSTANT);
  c = await seule(b);
  await deciderChangement(b, c, c.changements[0]!, true);
  c = await seule(b);
  expect([c.jour, c.sources.jour?.page, c.changements]).toEqual(["2027-06-19", SITE, []]);
});

it("un site illisible garde la fiche, une panne laisse la relecture à refaire", async () => {
  const b = baseMemoire();
  await enregistrerCourse(b, { nom: "Fictive", jour: "2027-06-12", role: "etape", site: SITE });
  await expect(
    relireCoursesDues(b, "2027-02-01", () => Promise.reject(new Error("coupure")), INSTANT),
  ).rejects.toThrow();
  expect((await seule(b)).relue_le).toBeNull();
  await relireCoursesDues(b, "2027-02-01", async () => null, INSTANT);
  expect((await seule(b)).relecture_reussie).toBe(false);
});

it("la trace complète ce qui manque sans remplacer ce qui est connu", async () => {
  const b = baseMemoire();
  await enregistrerCourse(b, { nom: "Fictive", jour: "2027-06-12", role: "etape", distance_m: 40_000 });
  const trace = { distance_m: 41_234.5, denivele_m: 1800.4 } as Parameters<typeof attacherTrace>[2];
  b.db.exec("INSERT INTO originaux VALUES ('e', 'a.gpx', 1, '')");
  await attacherTrace(b, await seule(b), trace, { nom: "a.gpx", empreinte: "e" }, INSTANT);
  await cocherRappel(b, await seule(b), "transport", true);
  const c = await seule(b);
  expect([c.distance_m, c.denivele_m, c.sources.denivele_m?.page, c.rappels_faits]).toEqual([
    40_000,
    1800,
    "a.gpx",
    ["transport"],
  ]);
});
