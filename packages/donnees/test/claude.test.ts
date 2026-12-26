import { instantLocal, type Seance } from "@train-it/domaine";
import { beforeEach, expect, it } from "vitest";
import {
  accepter,
  enregistrerDepose,
  enregistrerSeance,
  examiner,
  lire,
  nouvelId,
  type PropositionClaude,
  regler,
  supprimer,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const JOUR = "2030-03-05";
const M = { jour: JOUR, maintenant: Date.parse(`${JOUR}T08:00:00Z`), fuseau: "Europe/Paris" };
const a = (jour: string, h: number) => new Date(instantLocal(jour, h * 60, M.fuseau)).toISOString();
let b: ReturnType<typeof baseMemoire>;
beforeEach(() => {
  b = baseMemoire();
});

const prevue = (o: Partial<Seance> = {}) =>
  enregistrerSeance(b, {
    jour: "2030-03-06",
    debut_utc: a("2030-03-06", 18),
    type: "endurance",
    titre: "Endurance facile",
    duree_s: 2700,
    distance_m: 7000,
    denivele_m: null,
    blocs: [{ nom: "facile", duree_s: 2700, effort: [2, 4] }],
    ...o,
  });
const bloc = { fois: 1, recup_s: 0, cible: null };
const COTES: PropositionClaude["contenu"] = {
  type: "cotes",
  titre: "Côtes courtes",
  distance_m: null,
  denivele_m: 200,
  blocs: [
    { ...bloc, nom: "echauffement", duree_s: 900, effort_min: 2, effort_max: 4 },
    {
      nom: "effort",
      duree_s: 60,
      fois: 6,
      recup_s: 90,
      effort_min: 6,
      effort_max: 8,
      cible: { sur: "fc", de: 150, a: 165 },
    },
  ],
};
const proposition = (o: Partial<PropositionClaude>): PropositionClaude => ({
  type: "proposition",
  id: nouvelId(),
  le: "",
  action: "ajouter",
  raison: "Essai",
  seance_id: null,
  jour: null,
  heure: null,
  contenu: null,
  ...o,
});
const seances = () => lire.seancesEntre(b, JOUR, "2030-04-30");

it("une séance proposée ne s'ajoute qu'une fois, avec son heure locale", async () => {
  const p = proposition({ jour: "2030-03-07", heure: "18:30", contenu: COTES });
  expect(await seances()).toHaveLength(0);
  await accepter(b, p, M);
  await accepter(b, p, M);
  const [s, ...autres] = await seances();
  expect(autres).toHaveLength(0);
  expect(s).toMatchObject({ titre: "Côtes courtes", duree_s: 1800, denivele_m: 200, origine: "saisie" });
  expect(s!.debut_utc).toBe(a("2030-03-07", 18.5));
  expect(s!.blocs[1]).toMatchObject({ fois: 6, cible: { sur: "fc", de: 150, a: 165 } });
});

it("déplacer garde le contenu et l'heure, même après le changement d'heure", async () => {
  const id = await prevue();
  await accepter(b, proposition({ action: "modifier", seance_id: id, jour: "2030-04-02" }), M);
  const [s] = await seances();
  expect(s).toMatchObject({ jour: "2030-04-02", debut_utc: a("2030-04-02", 18), distance_m: 7000 });
  expect(s!.blocs).toHaveLength(1);
});

it("changer le contenu ne garde pas l'ancienne distance", async () => {
  const id = await prevue();
  await accepter(b, proposition({ action: "modifier", seance_id: id, contenu: COTES }), M);
  expect((await seances())[0]).toMatchObject({ type: "cotes", jour: "2030-03-06", distance_m: null });
});

it("un garde-fou bloque aussi ce que Claude propose", async () => {
  await prevue({ type: "seuil", titre: "Seuil" });
  const p = proposition({ jour: "2030-03-07", contenu: COTES });
  expect((await examiner(b, p, M))!.alertes[0]).toMatchObject({ bloque: true });
  await expect(accepter(b, p, M)).rejects.toMatchObject({ code: "proposition_bloquee" });
  expect(await seances()).toHaveLength(1);
});

it("une proposition dépassée ne s'applique plus", async () => {
  const id = await prevue();
  const p = proposition({ action: "retirer", seance_id: id });
  expect((await examiner(b, p, M))!.apres).toBeNull();
  await enregistrerSeance(b, { etat: "faite" } as object, id);
  await expect(accepter(b, p, M)).rejects.toMatchObject({ code: "proposition_perimee" });
  await supprimer(b, "seances", id);
  expect(await examiner(b, p, M)).toBeNull();
  expect(await examiner(b, proposition({ jour: "2030-03-04", contenu: COTES }), M)).toBeNull();
  const absurde = { ...COTES!, blocs: [{ ...COTES!.blocs[0]!, effort_max: 1 }] };
  expect(await examiner(b, proposition({ jour: "2030-03-07", contenu: absurde }), M)).toBeNull();
});

it("un ressenti déposé allège la suite comme un ressenti saisi, sans effacer le reste", async () => {
  await prevue();
  const d = { type: "ressenti", id: "1", le: "", jour: JOUR, sortie_id: null } as const;
  expect(await enregistrerDepose(b, JOUR, { ...d, saisie: { douleur: 2 } })).toBe(true);
  expect(await enregistrerDepose(b, JOUR, { ...d, saisie: { fatigue: 8 } })).toBe(true);
  expect(await lire.ressentiMatin(b, JOUR)).toMatchObject({ douleur: 2, fatigue: 8, malade: null });
  expect((await seances())[0]!.duree_s).toBeLessThan(2700);
  expect(await enregistrerDepose(b, JOUR, { ...d, sortie_id: "partie", saisie: { effort: 3 } })).toBe(false);
});
it("n'ajoute pas de séance tant qu'un avis médical est attendu", async () => {
  await regler(b, "sante.avis", { etat: "attendu", jour: M.jour });
  const p = proposition({ action: "ajouter", seance_id: null, jour: "2030-04-02", contenu: COTES });
  await expect(accepter(b, p, M)).rejects.toMatchObject({ code: "avis_attendu" });
});
