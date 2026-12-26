import { ajouterJours, instantLocal, mesuresVides, phases, type Seance, type Sport } from "@train-it/domaine";
import { beforeEach, expect, it } from "vitest";
import {
  CADRE_NEUTRE,
  corrigerSortie,
  deplacer,
  enregistrerCourse,
  enregistrerSeance,
  estSaisie,
  garderSemaine,
  importerSortie,
  lire,
  marquerManquees,
  noterRessenti,
  noterSortie,
  preparerSemaine,
  reglerTout,
  retirerSaisie,
  semaineAOuvrir,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const PARIS = "Europe/Paris";
const LUNDI = "2030-01-07";
const moment = (jour: string, h = 8) => ({ jour, maintenant: instantLocal(jour, h * 60, PARIS), fuseau: PARIS });
let b: ReturnType<typeof baseMemoire>;
beforeEach(async () => {
  b = baseMemoire();
  await reglerTout(b, {
    "plan.cadre": CADRE_NEUTRE,
    "plan.niveau": { jour: ajouterJours(LUNDI, -2), plus_longue_m: 15000, habituelle_m: 10000, habituelle_s: 3900 },
  });
});

async function garder(semaine: string, jour = semaine) {
  const p = await preparerSemaine(b, semaine, moment(jour));
  if (!p?.possible) throw new Error(JSON.stringify(p));
  await garderSemaine(b, semaine, moment(jour), p);
  return p;
}
/** Notée exactement comme prévue. */
const faire = (s: Seance) => {
  const sport: Sport = s.type === "renforcement" ? "renforcement" : "trail";
  const { jour, duree_s, distance_m } = s;
  return noterSortie(b, { jour, sport, duree_s, distance_m, denivele_m: null }, PARIS, s);
};
const semaine = (s: string) => lire.seancesEntre(b, s, ajouterJours(s, 6));
const fichier = (jour: string, duree_s: number) =>
  importerSortie(
    b,
    {
      cle: `fit:${duree_s}`,
      sport: "course",
      jour,
      debut_utc: `${jour}T17:40:00.000Z`,
      fuseau: PARIS,
      montre: "Montre fictive",
      distance_m: 10_240,
      duree_s,
      duree_totale_s: duree_s,
      denivele_m: 90,
      fc_moyenne: 140,
      fc_max: 160,
      mesures: mesuresVides(1),
    },
    null,
  );

it("le week-end d'avant, le planning s'ouvre sur le lundi du départ", async () => {
  expect(await semaineAOuvrir(b, "2030-01-03")).toBe("2029-12-31");
  expect(await semaineAOuvrir(b, "2030-01-05")).toBe(LUNDI);
  await garder(LUNDI, "2030-01-05");
  expect((await semaine("2029-12-31")).length).toBe(0);
  expect(await semaineAOuvrir(b, "2030-01-06")).toBe(LUNDI);
  expect(await semaineAOuvrir(b, "2030-01-20")).toBe("2030-01-14");
});

it("quatre semaines notées à la main, sans montre, font progresser le plan", async () => {
  const longues: number[] = [];
  for (let k = 0; k < 5; k++) {
    const s = ajouterJours(LUNDI, 7 * k);
    await garder(s);
    for (const x of await semaine(s)) {
      await faire(x);
      if (x.type === "longue") longues.push(x.distance_m!);
    }
    await marquerManquees(b, ajouterJours(s, 7));
    expect((await semaine(s)).every((x) => x.etat === "faite")).toBe(true);
  }
  expect(longues).toEqual([16000, 17500, 19000, 14500, 20500]);
});

it("une séance manquée se note après coup, même faite un autre jour", async () => {
  const id = await enregistrerSeance(b, { jour: LUNDI, type: "endurance", titre: "Facile", duree_s: 3600 });
  await marquerManquees(b, "2030-01-09");
  const s = (await lire.seance(b, id))!;
  expect(s.etat).toBe("manquee");
  const sortie = await noterSortie(
    b,
    { jour: "2030-01-08", sport: "trail", duree_s: 3000, distance_m: 8000, denivele_m: null },
    PARIS,
    s,
  );
  expect((await lire.seance(b, id))!.etat).toBe("faite");
  const notee = (await lire.sortie(b, sortie))!;
  expect(notee).toMatchObject({ seance_id: id, debut_utc: "2030-01-08T11:00:00.000Z", fc_moyenne: null });
  const { jour, sport, duree_s } = notee;
  await corrigerSortie(b, notee, { jour, sport, duree_s, distance_m: 8500, denivele_m: null });
  expect((await lire.sortie(b, sortie))!.distance_m).toBe(8500);
  await retirerSaisie(b, notee, "2030-01-09");
  expect((await lire.seance(b, id))!.etat).toBe("manquee");
  expect(await lire.sorties(b)).toHaveLength(0);
});

it("le fichier de la montre complète la sortie notée, sans doublon ni perte du ressenti", async () => {
  const seance = await enregistrerSeance(b, { jour: LUNDI, type: "endurance", titre: "Facile", duree_s: 3600 });
  const id = await noterSortie(
    b,
    { jour: LUNDI, sport: "trail", duree_s: 3600, distance_m: 10_000, denivele_m: null },
    PARIS,
  );
  await noterRessenti(b, LUNDI, { jour: LUNDI, sortie_id: id }, { effort: 3 });
  expect(await fichier(LUNDI, 3700)).toEqual({ id, nouvelle: true });
  const [s, ...autres] = await lire.sorties(b);
  expect(autres).toHaveLength(0);
  expect(s).toMatchObject({ seance_id: seance, distance_m: 10_240, fc_moyenne: 140 });
  expect(estSaisie(s!)).toBe(false);
  expect((await lire.ressentiSortie(b, id))!.effort).toBe(3);
  // Une seconde sortie bien plus courte le même jour reste une autre sortie.
  await fichier(LUNDI, 1200);
  expect(await lire.sorties(b)).toHaveLength(2);
});

it("changer de course garde les semaines faites et recalcule la suite", async () => {
  const ancienne = await enregistrerCourse(b, { nom: "Course A", jour: "2030-10-06", role: "principale" });
  await garder(LUNDI);
  const [premiere] = await semaine(LUNDI);
  await faire(premiere!);
  await deplacer(b, (await semaine(LUNDI)).at(-1)!, ajouterJours(LUNDI, 5), PARIS);
  const avant = await semaine(LUNDI);
  await enregistrerCourse(b, { nom: "Course B", jour: "2030-10-27", role: "principale" });
  expect(await semaine(LUNDI)).toEqual(avant);
  expect(await lire.reglage(b, "plan.depart", null)).toBe(LUNDI);
  const courses = await lire.courses(b);
  expect(courses.find((c) => c.id === ancienne)!.role).toBe("etape");
  // Même départ, phases étirées jusqu'à la nouvelle date.
  expect(phases(LUNDI, "2030-10-27").at(-1)!.fin).toBe("2030-10-26");
  expect((await garder(ajouterJours(LUNDI, 7))).seances.length).toBeGreaterThan(2);
});
