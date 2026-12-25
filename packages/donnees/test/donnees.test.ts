import { mesuresVides, VERSIONS } from "@train-it/domaine";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ajustementEnCours,
  ajuster,
  alertesSeance,
  decoder,
  defaireAjustement,
  encoder,
  enregistrerCourse,
  enregistrerSeance,
  importerSortie,
  lire,
  noterRessenti,
  nouvelId,
  recalculerAnciennes,
  regler,
  retablir,
  type SortieAImporter,
  supprimer,
} from "../src/index.ts";
import { baseMemoire } from "./base-memoire.ts";

const JOUR = "2030-03-05";
let b: ReturnType<typeof baseMemoire>;
beforeEach(() => {
  b = baseMemoire();
});

const seance = (o = {}) =>
  enregistrerSeance(b, {
    jour: JOUR,
    debut_utc: null,
    type: "cotes",
    titre: "Côtes",
    duree_s: 3600,
    distance_m: 9000,
    denivele_m: null,
    ...o,
  });
function sortie(o: Partial<SortieAImporter> = {}): SortieAImporter {
  const m = mesuresVides(1200);
  for (let i = 0; i < m.n; i++) {
    m.t[i] = i;
    m.dist[i] = i * 3;
    m.alt[i] = 100 + i / 10;
  }
  return {
    cle: "fit:1:x",
    sport: "trail",
    jour: JOUR,
    debut_utc: `${JOUR}T17:00:00.000Z`,
    fuseau: "Europe/Paris",
    montre: null,
    distance_m: 3600,
    duree_s: 1200,
    duree_totale_s: 1200,
    denivele_m: 118,
    fc_moyenne: null,
    fc_max: null,
    mesures: m,
    ...o,
  };
}

it("les mesures se relisent à l'identique", () => {
  const m = sortie().mesures;
  m.lat[3] = 45.123456789;
  m.exclu[7] = 1;
  expect(decoder(encoder(m).buffer as ArrayBuffer)).toEqual(m);
});

it("les identifiants sont uniques et rangés par date", () => {
  const ids = Array.from({ length: 1000 }, nouvelId);
  expect(new Set(ids).size).toBe(1000);
  expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

describe("import", () => {
  it("garde une sortie une seule fois, la rattache et la calcule", async () => {
    const prevue = await seance();
    const a = await importerSortie(b, sortie(), null);
    const z = await importerSortie(b, sortie(), null);
    expect([a.nouvelle, z.nouvelle, z.id]).toEqual([true, false, a.id]);
    expect(await lire.sorties(b)).toMatchObject([{ seance_id: prevue, ignoree: false }]);
    expect((await lire.seance(b, prevue))?.etat).toBe("faite");
    const i = await lire.indicateurs(b, a.id);
    expect(Object.keys(i).sort()).toEqual(Object.keys(VERSIONS).sort());
    expect(i.denivele!.positif_m).toBeCloseTo(119, -1);
    expect((await lire.mesures(b, a.id)).n).toBe(1200);
  });
  it("une sortie supprimée ne revient pas au prochain import", async () => {
    const { id } = await importerSortie(b, sortie(), null);
    await supprimer(b, "sorties", id);
    expect((await importerSortie(b, sortie(), null)).nouvelle).toBe(false);
    expect(await lire.sorties(b)).toEqual([]);
    await retablir(b, "sorties", id);
    expect(await lire.sorties(b)).toHaveLength(1);
  });
  it("recalcule seulement les sorties dont la formule a changé", async () => {
    await importerSortie(b, sortie(), null);
    expect(await recalculerAnciennes(b)).toBe(0);
    b.db.exec("UPDATE indicateurs SET version = 0, valeur = '1' WHERE nom = 'denivele'");
    expect(await recalculerAnciennes(b)).toBe(1);
    expect(await recalculerAnciennes(b)).toBe(0);
  });
});

describe("ressenti", () => {
  it("une douleur modifie la prochaine séance et garde la raison", async () => {
    const id = await seance({ jour: "2030-03-06" });
    expect(
      (await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 6, douleur_zone: "genou" })).couleur,
    ).toBe("rouge");
    expect((await lire.seance(b, id))?.etat).toBe("annulee");
    expect(await ajustementEnCours(b, id)).toMatchObject({ raison: "douleur_forte", avant: { etat: "prevue" } });
  });
  it("corriger un ressenti repart de la séance d'origine", async () => {
    const id = await seance();
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 6 });
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 2 });
    expect(await lire.seance(b, id)).toMatchObject({ etat: "prevue", type: "endurance", duree_s: 2400 });
    await ajuster(b, JOUR);
    expect((await lire.seance(b, id))?.duree_s).toBe(2400);
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 0 });
    expect(await lire.seance(b, id)).toMatchObject({ type: "cotes", titre: "Côtes", duree_s: 3600, distance_m: 9000 });
    expect(await ajustementEnCours(b, id)).toBeNull();
  });
  it("un retour en arrière est respecté, sauf raison nouvelle", async () => {
    const id = await seance();
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { fatigue: 8 });
    await defaireAjustement(b, (await ajustementEnCours(b, id))!);
    await ajuster(b, JOUR);
    expect((await lire.seance(b, id))?.duree_s).toBe(3600);
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 7 });
    expect((await lire.seance(b, id))?.etat).toBe("annulee");
  });
  it("une douleur corrigée puis signalée de nouveau compte toujours", async () => {
    const id = await seance();
    for (const douleur of [7, 0, 7]) await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur });
    expect((await lire.seance(b, id))?.etat).toBe("annulee");
  });
  it("un ressenti noté en retard ne change pas les séances passées", async () => {
    const id = await seance();
    const s = await importerSortie(b, sortie({ sport: "velo" }), null);
    await noterRessenti(b, "2030-03-09", { jour: JOUR, sortie_id: s.id }, { douleur: 8 });
    expect((await lire.seance(b, id))?.etat).toBe("prevue");
  });
  it("sans rien savoir, garde le plan", async () => {
    const id = await seance();
    expect((await ajuster(b, JOUR)).couleur).toBe("inconnu");
    expect((await lire.seance(b, id))?.duree_s).toBe(3600);
  });
});

it("une nouvelle course principale remplace l'ancienne", async () => {
  const c = {
    jour: "2030-10-12",
    role: "principale",
    lieu: null,
    heure_depart: null,
    distance_m: null,
    denivele_m: null,
    temps_max_s: null,
  } as const;
  await enregistrerCourse(b, { ...c, nom: "A" });
  await enregistrerCourse(b, { ...c, nom: "B" });
  expect((await lire.courses(b)).map((x) => [x.nom, x.role])).toEqual([
    ["A", "etape"],
    ["B", "principale"],
  ]);
});

it("prévient avant deux séances dures trop proches", async () => {
  await seance();
  const autre = {
    id: "x",
    jour: "2030-03-06",
    debut_utc: null,
    type: "seuil",
    titre: "",
    duree_s: 60,
    distance_m: null,
    denivele_m: null,
    etat: "prevue",
  } as const;
  expect(await alertesSeance(b, autre)).toMatchObject([{ regle: "dures_trop_proches" }]);
});

it("retient un réglage", async () => {
  expect(await lire.reglage(b, "zones", [1])).toEqual([1]);
  await regler(b, "zones", [2, 3]);
  await regler(b, "zones", [4]);
  expect(await lire.reglage(b, "zones", [1])).toEqual([4]);
});
