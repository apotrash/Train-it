import { ajouterJours, instantLocal, mesuresVides, type Seance, VERSIONS } from "@train-it/domaine";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ajustementEnCours,
  ajustementsPasses,
  ajuster,
  alertesSeance,
  allegementsDuJour,
  allerAEtape,
  annulerPause,
  arretAExpliquer,
  CADRE_NEUTRE,
  choisirCreneau,
  declarerArret,
  decoder,
  defaireAjustement,
  deplacer,
  ecarterArret,
  encoder,
  enregistrerCourse,
  enregistrerProfil,
  enregistrerSeance,
  etapeAccueil,
  finirAccueil,
  garderModele,
  garderSemaine,
  importerSortie,
  lire,
  marquerManquees,
  mettreEnPause,
  modeles,
  modifierSeance,
  noterGlucides,
  noterPoids,
  noterRessenti,
  nouvelId,
  pauses,
  poidsActuel,
  preparerSemaine,
  profil,
  recalculerAnciennes,
  regler,
  reperesNutrition,
  reprendre,
  resumeALire,
  resumeLu,
  retablir,
  retirerModele,
  type SortieAImporter,
  saison,
  seancesBloquees,
  semaineAResumer,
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
    blocs: [],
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
  it("rend les allègements du jour encore appliqués, pour prévenir", async () => {
    const id = await seance();
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { fatigue: 8 });
    expect(await allegementsDuJour(b, JOUR)).toMatchObject([
      { motifs: ["fatigue_forte"], seance: { id, type: "endurance" } },
    ]);
    await defaireAjustement(b, (await ajustementEnCours(b, id))!);
    expect(await allegementsDuJour(b, JOUR)).toEqual([]);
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
    blocs: [],
    etat: "prevue",
    origine: "saisie",
  } satisfies Seance;
  expect(await alertesSeance(b, autre)).toMatchObject([{ regle: "dures_trop_proches" }]);
});

it("retient un réglage", async () => {
  expect(await lire.reglage(b, "zones", [1])).toEqual([1]);
  await regler(b, "zones", [2, 3]);
  await regler(b, "zones", [4]);
  expect(await lire.reglage(b, "zones", [1])).toEqual([4]);
});

describe("semaine", () => {
  const LUNDI = "2030-03-04";
  const FUSEAU = "Europe/Paris";
  const m = { jour: LUNDI, maintenant: instantLocal(LUNDI, 0, FUSEAU), fuseau: FUSEAU };
  const semaine = () => lire.seancesEntre(b, LUNDI, ajouterJours(LUNDI, 6));
  const occuper = (jour: string, de: number, a: number) =>
    b.ecrire([
      {
        action: "enregistrer",
        table: "creneaux_occupes",
        champs: {
          cle: `${jour}-${de}`,
          debut_utc: new Date(instantLocal(jour, de, FUSEAU)).toISOString(),
          fin_utc: new Date(instantLocal(jour, a, FUSEAU)).toISOString(),
        },
      },
    ]);
  const garder = async () => {
    const p = await preparerSemaine(b, LUNDI, m);
    if (!p?.possible) throw new Error(JSON.stringify(p));
    await garderSemaine(b, LUNDI, m, p);
  };
  beforeEach(async () => {
    expect(await preparerSemaine(b, LUNDI, m)).toBeNull();
    await regler(b, "plan.cadre", CADRE_NEUTRE);
    await regler(b, "plan.niveau", { jour: LUNDI, plus_longue_m: 15000, habituelle_m: 10000, habituelle_s: 3900 });
    // Une semaine plus tôt : la semaine de calage a ses propres essais.
    await regler(b, "plan.depart", ajouterJours(LUNDI, -7));
  });

  it("n'enregistre rien avant l'accord, puis remplace sans doubler", async () => {
    await preparerSemaine(b, LUNDI, m);
    expect(await semaine()).toEqual([]);
    await garder();
    const avant = await semaine();
    expect(avant.map((s) => s.type)).toContain("longue");
    await garder();
    const sansId = (l: Seance[]) => l.map(({ id: _, ...s }) => s);
    expect(sansId(await semaine())).toEqual(sansId(avant));
  });
  it("ne touche pas à une séance déplacée par la personne", async () => {
    await garder();
    const cotes = (await semaine()).find((s) => s.type === "cotes")!;
    const mercredi = ajouterJours(LUNDI, 2);
    expect(await deplacer(b, cotes, mercredi, FUSEAU)).toEqual([]);
    await garder();
    const l = await semaine();
    expect(l.filter((s) => s.type === "cotes").map((s) => [s.id, s.jour])).toEqual([[cotes.id, mercredi]]);
  });
  it("une pause retire les séances à venir, s'annule sans perte et reprend plus bas", async () => {
    await garder();
    const avant = await semaine();
    const mardi = ajouterJours(LUNDI, 1);
    await mettreEnPause(b, mardi, "maladie");
    await mettreEnPause(b, mardi, "vacances");
    expect((await semaine()).every((s) => s.jour < mardi)).toBe(true);
    expect(await preparerSemaine(b, LUNDI, m)).toEqual({ possible: false, raison: "pause" });
    await annulerPause(b);
    expect(await semaine()).toEqual(avant);
    expect(await pauses(b)).toEqual([]);

    await mettreEnPause(b, LUNDI, "maladie");
    const retour = ajouterJours(LUNDI, 14);
    await reprendre(b, retour);
    const p = await preparerSemaine(b, retour, {
      jour: retour,
      maintenant: instantLocal(retour, 0, FUSEAU),
      fuseau: FUSEAU,
    });
    expect(p).toMatchObject({ possible: true });
    expect(p?.possible && p.explications).toContainEqual({ sujet: "reprise", rang: 1, total: 3, jours: 14 });
  });
  it("demande la raison d'un arrêt que personne n'a déclaré, une seule fois", async () => {
    await seance({ jour: LUNDI, etat: "manquee" });
    const retour = ajouterJours(LUNDI, 9);
    const a = (await arretAExpliquer(b, retour))!;
    expect(a).toEqual({ debut: LUNDI, jours: 9, manquees: 1 });
    await ecarterArret(b, a);
    expect(await arretAExpliquer(b, retour)).toBeNull();

    await seance({ jour: ajouterJours(LUNDI, -7), etat: "manquee" });
    const plusTot = (await arretAExpliquer(b, retour))!;
    await declarerArret(b, plusTot, retour, "maladie");
    expect(await arretAExpliquer(b, retour)).toBeNull();
    expect(await pauses(b)).toEqual([
      { debut: ajouterJours(LUNDI, -7), reprise: retour, raison: "maladie", retirees: [] },
    ]);
  });
  it("refuse un déplacement qui rapproche deux séances dures, et garde l'heure locale", async () => {
    await garder();
    const cotes = (await semaine()).find((s) => s.type === "cotes")!;
    expect(await deplacer(b, cotes, ajouterJours(LUNDI, 5), FUSEAU)).toMatchObject([{ regle: "dures_trop_proches" }]);
    expect((await lire.seance(b, cotes.id))!.jour).toBe(cotes.jour);
    const facile = (await semaine()).find((s) => s.type === "endurance")!;
    // L'heure d'été commence le 31 mars.
    await deplacer(b, facile, "2030-04-02", FUSEAU);
    const { debut_utc } = (await lire.seance(b, facile.id))!;
    expect(Date.parse(debut_utc!) - instantLocal("2030-04-02", 0, FUSEAU)).toBe(
      Date.parse(facile.debut_utc!) - instantLocal(facile.jour, 0, FUSEAU),
    );
  });
  it("une réunion ajoutée bloque la séance et propose autre chose en un geste", async () => {
    await garder();
    expect(await seancesBloquees(b, m)).toEqual([]);
    const cotes = (await semaine()).find((s) => s.type === "cotes")!;
    await occuper(cotes.jour, 420, 1190);
    const [blocage, renfo] = await seancesBloquees(b, m);
    expect([blocage!.seance.id, renfo!.seance.type]).toEqual([cotes.id, "renforcement"]);
    const courte = blocage!.choix.find((c) => c.courte)!;
    await choisirCreneau(b, blocage!.seance, courte);
    expect(await lire.seance(b, cotes.id)).toMatchObject({ debut_utc: courte.debut_utc, origine: "saisie" });
    expect((await lire.seance(b, cotes.id))!.duree_s).toBeLessThan(cotes.duree_s);
    expect((await seancesBloquees(b, m)).map((x) => x.seance.id)).not.toContain(cotes.id);
  });
  it("une douleur annule aussi le renforcement du jour, et tout revient ensemble", async () => {
    await garder();
    const mardi = ajouterJours(LUNDI, 1);
    const etats = async () => (await lire.seancesEntre(b, mardi, mardi)).map((s) => s.etat);
    await noterRessenti(b, mardi, { jour: mardi, sortie_id: null }, { douleur: 7 });
    expect(await etats()).toEqual(["annulee", "annulee"]);
    await noterRessenti(b, mardi, { jour: mardi, sortie_id: null }, { douleur: 0 });
    expect(await etats()).toEqual(["prevue", "prevue"]);
  });
  it("marque les séances manquées, et une sortie importée plus tard les retrouve", async () => {
    const id = await seance();
    await marquerManquees(b, JOUR);
    expect((await lire.seance(b, id))!.etat).toBe("prevue");
    await marquerManquees(b, "2030-03-06");
    expect((await lire.seance(b, id))!.etat).toBe("manquee");
    await importerSortie(b, sortie(), null);
    expect((await lire.seance(b, id))!.etat).toBe("faite");
  });
});

describe("profil", () => {
  const sortie = (jour: string, distance_m: number, reste: object = {}) => ({
    action: "enregistrer" as const,
    table: "sorties" as const,
    champs: {
      cle: jour,
      sport: "trail",
      jour,
      debut_utc: `${jour}T08:00:00Z`,
      fuseau: "Europe/Paris",
      distance_m,
      duree_s: 3600,
      duree_totale_s: 3600,
      ...reste,
    },
  });

  it("garde les réponses et laisse le reste absent", async () => {
    const vide = (await profil(b, JOUR)).saisi;
    expect(new Set(Object.values(vide))).toEqual(new Set([null]));
    await enregistrerProfil(b, { ...vide, prenom: "Fictif", fc_max: 190, fc_max_origine: "montre" });
    await enregistrerProfil(b, { ...(await profil(b, JOUR)).saisi, zones: [120, 140, 160, 175] });
    expect((await profil(b, JOUR)).saisi).toEqual({
      ...vide,
      prenom: "Fictif",
      fc_max: 190,
      fc_max_origine: "montre",
      zones: [120, 140, 160, 175],
    });
  });

  it("mesure sur les sorties gardées et tait un volume incomplet", async () => {
    const absent = { plus_longue: null, fc_haute: null, volume_semaine_m: null };
    expect((await profil(b, JOUR)).mesures).toEqual(absent);
    await b.ecrire([
      sortie(ajouterJours(JOUR, -2), 8000, { fc_max: 181 }),
      sortie(ajouterJours(JOUR, -3), 90_000, { ignoree: true, fc_max: 230 }),
      sortie(ajouterJours(JOUR, -4), 60_000, { sport: "velo", fc_max: 170 }),
    ]);
    expect((await profil(b, JOUR)).mesures).toEqual({
      plus_longue: { valeur: 8000, jour: ajouterJours(JOUR, -2) },
      fc_haute: { valeur: 181, jour: ajouterJours(JOUR, -2) },
      volume_semaine_m: null,
    });
    await b.ecrire([sortie(ajouterJours(JOUR, -40), 5000), sortie(ajouterJours(JOUR, -10), 12_000)]);
    expect((await profil(b, JOUR)).mesures.volume_semaine_m).toBe(5000);
  });
});

describe("saison et changements", () => {
  it("rend les phases jusqu'à la course principale, avec les courses d'étape", async () => {
    expect(await saison(b, JOUR)).toBeNull();
    await enregistrerCourse(b, { nom: "But", jour: ajouterJours(JOUR, 280), role: "principale" });
    await enregistrerCourse(b, { nom: "Étape", jour: ajouterJours(JOUR, 100), role: "etape" });
    await regler(b, "plan.depart", ajouterJours(JOUR, -7));
    const s = (await saison(b, JOUR))!;
    expect(s.commencee).toBe(true);
    expect(s.phases.map((p) => p.nom)).toEqual(["base", "developpement", "specifique", "affutage"]);
    expect(s.phases[0]!.debut).toBe(ajouterJours(JOUR, -7));
    expect(s.phases.at(-1)!.fin).toBe(ajouterJours(JOUR, 279));
    expect(s.phases.flatMap((p) => p.courses.map((c) => c.nom))).toEqual(["Étape"]);
  });

  it("garde la trace d'un allègement et ne propose de défaire que le dernier, tant que la séance est à venir", async () => {
    const id = await enregistrerSeance(b, { jour: JOUR, type: "cotes", titre: "Côtes", duree_s: 3600 });
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { fatigue: 8 });
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { fatigue: 8, douleur: 2 });
    const liste = await ajustementsPasses(b, JOUR);
    expect(liste.map((a) => [a.decision, a.annulable])).toEqual([
      ["appliquee", true],
      ["defaite", false],
    ]);
    expect(liste[0]!.avant.titre ?? liste[0]!.seance.titre).toBe("Côtes");
    expect((await ajustementsPasses(b, ajouterJours(JOUR, 1)))[0]!.annulable).toBe(false);
    await defaireAjustement(b, liste[0]!);
    expect((await ajustementsPasses(b, JOUR))[0]!.decision).toBe("refusee");
    expect((await lire.seance(b, id))!.titre).toBe("Côtes");
  });
});

describe("première ouverture", () => {
  it("se reprend à la même étape, puis ne revient plus", async () => {
    expect(await etapeAccueil(b)).toBe("bienvenue");
    await allerAEtape(b, "sante");
    await seance();
    expect(await etapeAccueil(b)).toBe("sante");
    await finirAccueil(b);
    expect(await etapeAccueil(b)).toBeNull();
  });
  it("ne s'impose pas à une base qui a déjà servi", async () => {
    await seance();
    expect(await etapeAccueil(b)).toBeNull();
  });
  it("reprend l'ancien guide, laissé en route, sans reposer une question déjà répondue", async () => {
    await regler(b, "accueil.etape", 2);
    expect(await etapeAccueil(b)).toBe("bienvenue");
    await enregistrerCourse(b, { nom: "Trail fictif", jour: "2030-09-01", role: "principale" });
    expect(await etapeAccueil(b)).toBe("niveau");
    await regler(b, "plan.cadre", CADRE_NEUTRE);
    expect(await etapeAccueil(b)).toBe("sante");
    await regler(b, "plan.depart", "2030-03-04");
    expect(await etapeAccueil(b)).toBeNull();
  });
});

describe("séance composée", () => {
  it("modifier une séance allégée garde ce choix, même si le ressenti est corrigé", async () => {
    const id = await seance();
    const s = (await lire.seance(b, id))!;
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 2 });
    expect((await lire.seance(b, id))!.type).toBe("endurance");
    const { id: _id, etat: _etat, origine: _origine, ...champs } = s;
    await modifierSeance(b, id, { ...champs, titre: "À moi", duree_s: 1800 });
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: null }, { douleur: 0, fatigue: 2 });
    expect(await lire.seance(b, id)).toMatchObject({ titre: "À moi", duree_s: 1800, origine: "saisie" });
  });
  it("un modèle du même nom remplace l'ancien", async () => {
    const m = { titre: "Mardi", type: "cotes" as const, blocs: [] };
    await garderModele(b, m);
    await garderModele(b, { ...m, type: "seuil" });
    const [garde, ...reste] = await modeles(b);
    expect([garde?.type, reste.length]).toEqual(["seuil", 0]);
    await retirerModele(b, garde!.id);
    expect(await modeles(b)).toEqual([]);
  });
});

describe("résumé du dimanche", () => {
  const LUNDI = "2030-03-04";
  const jour = (n: number) => ajouterJours(LUNDI, n);
  it("se montre le dimanche et le lundi, jusqu'à ce qu'il soit lu", async () => {
    expect([5, 6, 7, 8].map((n) => semaineAResumer(jour(n)))).toEqual([null, LUNDI, LUNDI, null]);
    expect(await resumeALire(b, jour(6))).toBeNull();
    await seance({ jour: jour(1), etat: "manquee" });
    await seance({ jour: jour(3), etat: "faite" });
    await seance({ jour: jour(6) });
    await seance({ jour: jour(8) });
    const dimanche = (await resumeALire(b, jour(6)))!;
    expect(dimanche).toMatchObject({ semaine: LUNDI, faites: 1, comptees: 2, attention: null });
    expect([dimanche.restantes.length, dimanche.suite.length]).toEqual([1, 1]);
    expect((await resumeALire(b, jour(7)))!.semaine).toBe(LUNDI);
    await resumeLu(b, LUNDI);
    expect(await resumeALire(b, jour(7))).toBeNull();
  });
});

describe("nutrition", () => {
  const m = (jour: string) => ({ jour, maintenant: Date.parse(`${jour}T08:00:00Z`), fuseau: "Europe/Paris" });
  it("garde une pesée saisie par jour, et oublie une pesée trop ancienne", async () => {
    await expect(noterPoids(b, m(JOUR), 7)).rejects.toMatchObject({ code: "poids_invalide" });
    await noterPoids(b, m(JOUR), 80);
    await noterPoids(b, m(JOUR), 70);
    expect(await poidsActuel(b, JOUR)).toEqual({ kg: 70, jour: JOUR, moyenne: false });
    expect(await poidsActuel(b, ajouterJours(JOUR, 91))).toBeNull();
    await noterPoids(b, m(ajouterJours(JOUR, 1)), 71);
    await noterPoids(b, m(ajouterJours(JOUR, 2)), 72);
    expect(await poidsActuel(b, ajouterJours(JOUR, 2))).toMatchObject({ kg: 71, moyenne: true });
  });
  it("retient les glucides d'une sortie avec la digestion notée", async () => {
    const { id } = await importerSortie(b, { ...sortie(), duree_s: 7200 }, null);
    await noterGlucides(b, id, 60);
    expect((await reperesNutrition(b, JOUR)).palier.reussis).toBe(0);
    await noterRessenti(b, JOUR, { jour: JOUR, sortie_id: id }, { digestion: 1 });
    expect((await reperesNutrition(b, JOUR)).palier).toMatchObject({ g_h: 30, reussis: 1 });
    await noterGlucides(b, id, null);
    expect((await reperesNutrition(b, JOUR)).palier.reussis).toBe(0);
  });
});
