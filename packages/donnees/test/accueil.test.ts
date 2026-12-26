import { ajouterJours, instantLocal, type Proposee } from "@train-it/domaine";
import { beforeEach, expect, it } from "vitest";
import {
  avisAttendu,
  avisMedical,
  CADRE_NEUTRE,
  carteDuJour,
  deplacerProposee,
  donnerAccordMedical,
  ecarterCarte,
  garderSemaine,
  lire,
  preparerSemaine,
  reglerTout,
  repondreSante,
  reporterCarte,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const PARIS = "Europe/Paris";
const LUNDI = "2030-01-07";
const M = { jour: LUNDI, maintenant: instantLocal(LUNDI, 0, PARIS), fuseau: PARIS };
const SANS_DOULEUR = { douleur: 0, douleur_zone: null, foulee_modifiee: false, alerte: false };
let b: ReturnType<typeof baseMemoire>;
beforeEach(async () => {
  b = baseMemoire();
  await reglerTout(b, {
    "plan.cadre": CADRE_NEUTRE,
    "plan.niveau": { jour: LUNDI, plus_longue_m: 15000, habituelle_m: 10000, habituelle_s: 3900, sorties_semaine: 3 },
  });
});
async function proposer() {
  const p = await preparerSemaine(b, LUNDI, M);
  if (!p?.possible) throw new Error(JSON.stringify(p));
  return p;
}

it("un signe d'alerte arrête les propositions jusqu'à l'accord d'un médecin, sans garder le signe", async () => {
  await repondreSante(b, LUNDI, { ...SANS_DOULEUR, alerte: true });
  expect(await preparerSemaine(b, LUNDI, M)).toEqual({ possible: false, raison: "avis_medical" });
  expect(await avisMedical(b)).toEqual({ etat: "attendu", jour: LUNDI });
  await donnerAccordMedical(b, ajouterJours(LUNDI, 1));
  expect(await avisAttendu(b)).toBe(false);
  await proposer();
});
it("sans réponse sur la santé, un plan déjà commencé continue", async () => {
  expect(await avisAttendu(b)).toBe(false);
  await proposer();
});
it("la douleur déclarée devient le ressenti du matin", async () => {
  await repondreSante(b, LUNDI, { ...SANS_DOULEUR, douleur: 2, douleur_zone: "mollet" });
  expect(await lire.ressentiMatin(b, LUNDI)).toMatchObject({ douleur: 2, douleur_zone: "mollet" });
});
it("une séance proposée change de jour avec son renforcement, puis reste à sa place", async () => {
  const p = await proposer();
  const s = p.seances.find((x) => p.seances.some((y) => y.type === "renforcement" && y.jour === x.jour && y !== x))!;
  const libre = [0, 1, 2, 3, 4].map((n) => ajouterJours(LUNDI, n)).find((j) => !p.seances.some((x) => x.jour === j))!;
  const { seances, alertes } = await deplacerProposee(b, p.seances, s, libre, PARIS);
  expect(alertes.filter((a) => a.bloque)).toEqual([]);
  const ici = (l: Proposee[]) => l.filter((x) => x.jour === libre).map((x) => [x.type, x.origine]);
  expect(ici(seances)).toEqual([
    [s.type, "saisie"],
    ["renforcement", "saisie"],
  ]);
  await garderSemaine(b, LUNDI, M, { ...p, seances });
  expect(await lire.reglage(b, "plan.depart", null)).toBe(LUNDI);
  expect((await lire.seancesEntre(b, libre, libre)).length).toBe(2);
});
it("la carte du jour se reporte au lendemain ou se retire", async () => {
  expect(await carteDuJour(b, LUNDI, true)).toBeNull();
  await garderSemaine(b, LUNDI, M, await proposer());
  const premiere = (await carteDuJour(b, LUNDI, true))!;
  expect(premiere).not.toBeNull();
  await reporterCarte(b, premiere, LUNDI);
  expect(await carteDuJour(b, LUNDI, true)).not.toBe(premiere);
  await ecarterCarte(b, "noter_seance");
  await ecarterCarte(b, "premiere_seance");
  expect(await carteDuJour(b, ajouterJours(LUNDI, 1), false)).toBeNull();
});
