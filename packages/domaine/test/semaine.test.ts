import { describe, expect, it } from "vitest";
import {
  ajouterJours,
  autresCreneaux,
  type Bloc,
  type Cadre,
  type CarteDepart,
  type Contexte,
  type ContexteDepart,
  carteDepart,
  composer,
  dureeBlocs,
  estDure,
  fauteBlocs,
  fenetresLibres,
  instantLocal,
  joursEntre,
  lireDictee,
  MODELES,
  type Proposition,
  proposerSemaine,
  raccourcir,
  type Seance,
  type SortiePassee,
} from "../src/index.ts";

const FUSEAU = "Europe/Paris";
const LUNDI = "2030-01-07";
const cadre: Cadre = {
  jours: [true, true, true, true, true, true, true],
  debut_min: 420,
  fin_min: 1260,
  avant_min: 10,
  apres_min: 20,
  duree_max_semaine_min: 120,
  moment: "soir",
  sorties: 3,
};
const contexte = (o: Partial<Contexte> = {}): Contexte => ({
  semaine: LUNDI,
  aujourdhui: LUNDI,
  maintenant: instantLocal(LUNDI, 0, FUSEAU),
  fuseau: FUSEAU,
  cadre,
  niveau: { jour: "2030-01-05", plus_longue_m: 15_000, habituelle_m: 10_000, habituelle_s: 3900 },
  etat: "vert",
  // Une semaine plus tôt : la semaine de calage a ses propres essais.
  depart: ajouterJours(LUNDI, -7),
  courses: [],
  sorties: [],
  gardees: [],
  remplacees: [],
  occupes: [],
  pauses: [],
  ...o,
});
function semaine(o: Partial<Contexte> = {}): Extract<Proposition, { possible: true }> {
  const p = proposerSemaine(contexte(o));
  if (!p.possible) throw new Error(p.raison);
  return p;
}
const occupe = (jour: string, de: number, a: number) => ({
  debut_utc: new Date(instantLocal(jour, de, FUSEAU)).toISOString(),
  fin_utc: new Date(instantLocal(jour, a, FUSEAU)).toISOString(),
});
const course = (jour: string, km: number): SortiePassee => ({
  jour,
  sport: "trail",
  distance_m: km * 1000,
  duree_s: km * 390,
  ignoree: false,
  seance_id: "x",
});
const seance = (o: Partial<Seance>): Seance & { type_prevu: Seance["type"] } => ({
  id: "s",
  jour: LUNDI,
  debut_utc: null,
  type: "endurance",
  titre: "",
  duree_s: 3600,
  distance_m: null,
  denivele_m: null,
  blocs: [],
  etat: "prevue",
  origine: "calcul",
  type_prevu: o.type ?? "endurance",
  ...o,
});
const resume = (p: { seances: { type: string; jour: string }[] }) =>
  p.seances.map((s) => `${joursEntre(LUNDI, s.jour)} ${s.type}`);

describe("heures libres", () => {
  it("suit l'heure locale au changement d'heure", () => {
    expect(new Date(instantLocal("2030-03-30", 480, FUSEAU)).toISOString()).toBe("2030-03-30T07:00:00.000Z");
    expect(new Date(instantLocal("2030-03-31", 480, FUSEAU)).toISOString()).toBe("2030-03-31T06:00:00.000Z");
  });
  it("retire les rendez-vous, même imbriqués ou à cheval", () => {
    const pris = [occupe(LUNDI, 300, 540), occupe(LUNDI, 600, 720), occupe(LUNDI, 630, 660)];
    const min = (ms: number) => (ms - instantLocal(LUNDI, 0, FUSEAU)) / 60_000;
    expect(fenetresLibres(LUNDI, cadre, pris, FUSEAU, 0).map((f) => [min(f.debut), min(f.fin)])).toEqual([
      [540, 600],
      [720, 1260],
    ]);
  });
});

describe("semaine proposée", () => {
  it("part du niveau déclaré : côtes mardi, facile jeudi, longue dimanche, renforcement après la course", () => {
    const p = semaine();
    expect(resume(p)).toEqual(["1 cotes", "1 renforcement", "3 endurance", "3 renforcement", "6 longue"]);
    expect(p.seances.at(-1)!.distance_m).toBe(16_000);
    for (const s of p.seances) expect(s.blocs.length).toBeGreaterThan(0);
  });
  it("après le calage, allonge la sortie longue par paliers sous 10 %, puis allège la quatrième semaine", () => {
    const sorties = [course("2030-01-05", 15)];
    const longues = [0, 1, 2, 3].map((k) => {
      const debut = ajouterJours(LUNDI, 7 * k);
      const maintenant = instantLocal(debut, 0, FUSEAU);
      const p = semaine({ semaine: debut, aujourdhui: debut, maintenant, depart: LUNDI, sorties });
      const longue = p.seances.find((s) => s.type === "longue")!;
      sorties.push(course(longue.jour, longue.distance_m! / 1000));
      return longue.distance_m! / 1000;
    });
    expect(longues).toEqual([15, 16, 17.5, 13]);
  });
  it("ne chevauche jamais un créneau occupé et respecte la durée en semaine", () => {
    const occupes = [0, 1, 2, 3, 4].map((i) => occupe(ajouterJours(LUNDI, i), 540, 1110));
    occupes.push(occupe(ajouterJours(LUNDI, 6), 420, 1260));
    const p = semaine({ occupes });
    expect(p.seances.find((s) => s.type === "longue")!.jour).toBe(ajouterJours(LUNDI, 5));
    for (const s of p.seances) {
      const debut = Date.parse(s.debut_utc!);
      for (const o of occupes) {
        expect(Date.parse(o.fin_utc) + 600_000 <= debut || Date.parse(o.debut_utc) >= debut + s.duree_s * 1000).toBe(
          true,
        );
      }
    }
  });
  it("garde 48 heures entre deux séances dures, et rien de musculaire la veille", () => {
    for (let masque = 7; masque < 128; masque++) {
      const p = proposerSemaine(
        contexte({ cadre: { ...cadre, sorties: 4, jours: cadre.jours.map((_, i) => (masque & (1 << i)) !== 0) } }),
      );
      if (!p.possible) continue;
      const dures = p.seances.filter((s) => estDure(s.type));
      for (const a of dures) {
        for (const x of dures) {
          if (a !== x) {
            expect(Math.abs(Date.parse(a.debut_utc!) - Date.parse(x.debut_utc!))).toBeGreaterThanOrEqual(48 * 3.6e6);
          }
        }
        expect(p.seances.some((s) => s.type === "renforcement" && s.jour === ajouterJours(a.jour, -1))).toBe(false);
      }
    }
  });
  it("quand le temps manque, garde la longue puis une facile, et dit ce qui est retiré", () => {
    const jours = [false, false, true, false, false, false, true];
    const p = semaine({ cadre: { ...cadre, jours } });
    expect(p.seances.map((s) => s.type)).toContain("longue");
    expect(p.seances.map((s) => s.type)).not.toContain("cotes");
    expect(p.explications).toContainEqual({ sujet: "retirees", types: expect.arrayContaining(["cotes"]) });
  });
  it("ne rattrape pas une séance manquée et ne tasse pas une semaine entamée", () => {
    const vendredi = ajouterJours(LUNDI, 4);
    const p = semaine({
      aujourdhui: vendredi,
      maintenant: instantLocal(vendredi, 0, FUSEAU),
      gardees: [seance({ id: "c", type: "cotes", jour: ajouterJours(LUNDI, 1), etat: "manquee" })],
    });
    expect(p.seances.filter((s) => s.type !== "renforcement").map((s) => s.type)).toEqual(["endurance", "longue"]);
  });
  it("compte une séance dure allégée comme déjà utilisée", () => {
    const allegee = { ...seance({ jour: ajouterJours(LUNDI, 1) }), type_prevu: "cotes" as const };
    expect(semaine({ gardees: [allegee] }).seances.some((s) => s.type === "cotes")).toBe(false);
  });
  it("après une pause, réduit la semaine et retire les séances dures sauf la sortie longue", () => {
    const pauses = [{ debut: ajouterJours(LUNDI, -10), reprise: LUNDI, raison: "vacances" as const, retirees: [] }];
    const p = semaine({ pauses });
    expect(p.seances.filter((s) => estDure(s.type)).map((s) => s.type)).toEqual(["longue"]);
    expect(p.seances.find((s) => s.type === "longue")!.distance_m).toBe(7500);
    const total = (x: typeof p) => x.seances.reduce((t, s) => t + (s.distance_m ?? 0), 0);
    expect(total(p)).toBeLessThan(0.6 * total(semaine()));
  });
  it("écoute l'état du jour", () => {
    expect(proposerSemaine(contexte({ etat: "rouge" }))).toEqual({ possible: false, raison: "repos" });
    const p = semaine({ etat: "orange" });
    expect(p.seances.some((s) => s.type === "cotes")).toBe(false);
    expect(p.seances.find((s) => s.type === "longue")!.distance_m).toBe(10_000);
  });
  it("ne propose rien autour d'une course", () => {
    const p = semaine({ courses: [{ jour: ajouterJours(LUNDI, 5), role: "etape" }] });
    expect(p.seances.every((s) => s.type === "endurance" && s.jour < ajouterJours(LUNDI, 4))).toBe(true);
    const apres = semaine({ courses: [{ jour: ajouterJours(LUNDI, -1), role: "etape" }] });
    expect(apres.seances.every((s) => s.type === "endurance" && s.jour > ajouterJours(LUNDI, 1))).toBe(true);
  });
  it("réduit le volume de moitié à l'affûtage, en gardant des côtes", () => {
    const p = semaine({
      depart: "2029-06-04",
      sorties: [course("2029-12-20", 30)],
      courses: [{ jour: "2030-01-19", role: "principale" }],
    });
    expect(p.explications).toContainEqual({ sujet: "affutage" });
    expect(p.seances.find((s) => s.type === "longue")!.distance_m).toBe(15_000);
    expect(p.seances.some((s) => s.type === "cotes")).toBe(true);
  });
  it("demande le niveau au lieu de l'inventer", () => {
    expect(proposerSemaine(contexte({ niveau: null }))).toEqual({ possible: false, raison: "niveau" });
    const vieux = { jour: "2029-10-01", plus_longue_m: 15_000, habituelle_m: 10_000, habituelle_s: 3900 };
    expect(proposerSemaine(contexte({ niveau: vieux }))).toEqual({ possible: false, raison: "niveau" });
  });
  it("reste rapide avec cinq sorties et un agenda chargé", () => {
    const occupes = Array.from({ length: 70 }, (_, i) =>
      occupe(ajouterJours(LUNDI, i % 7), 420 + 60 * (i % 10), 450 + 60 * (i % 10)),
    );
    const t = performance.now();
    proposerSemaine(contexte({ cadre: { ...cadre, sorties: 5 }, occupes }));
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("version courte et autres créneaux", () => {
  const mardi = ajouterJours(LUNDI, 1);
  const cotes = seance({
    id: "c",
    type: "cotes",
    jour: mardi,
    debut_utc: new Date(instantLocal(mardi, 1110, FUSEAU)).toISOString(),
  });
  const c = {
    aujourdhui: LUNDI,
    maintenant: instantLocal(LUNDI, 0, FUSEAU),
    fuseau: FUSEAU,
    cadre,
    courses: [],
    autres: [cotes, seance({ id: "l", type: "longue", jour: ajouterJours(LUNDI, 6) })],
    sorties: [],
  };
  it("propose le même jour, puis un autre", () => {
    const l = autresCreneaux(cotes, { ...c, occupes: [occupe(mardi, 1080, 1200)] });
    expect(l.map((x) => [x.jour, x.courte])).toEqual([
      [mardi, false],
      [LUNDI, false],
    ]);
  });
  it("propose une version courte quand la journée déborde", () => {
    const l = autresCreneaux(cotes, { ...c, occupes: [occupe(mardi, 420, 1190)] });
    expect(l.at(-1)).toMatchObject({ jour: mardi, courte: true });
  });
  it("réduit les répétitions, pas l'échauffement", () => {
    expect(composer("cotes", 3900).find((x) => x.nom === "effort")!.fois).toBe(6);
    const court = raccourcir({ type: "cotes", duree_s: 3900, distance_m: 10_000, denivele_m: null }, 0.5);
    expect(court.blocs.map((x) => [x.nom, x.fois])).toEqual([
      ["echauffement", undefined],
      ["effort", 3],
      ["retour", undefined],
    ]);
    const total = court.blocs.reduce((t, x) => t + (x.fois ?? 1) * (x.duree_s + (x.recup_s ?? 0)), 0);
    expect(total).toBe(court.duree_s);
  });
});

describe("séance composée", () => {
  const blocs: Bloc[] = [
    { nom: "echauffement", duree_s: 900, effort: [2, 4] },
    { nom: "effort", duree_s: 30, effort: [7, 9], fois: 6, recup_s: 60, cible: { sur: "allure", de: 240, a: 270 } },
    { nom: "retour", duree_s: 1200, effort: [2, 4] },
  ];
  const s = { type: "cotes" as const, duree_s: dureeBlocs(blocs), distance_m: null, denivele_m: null, blocs };
  it("en version courte, garde ses efforts et ses cibles", () => {
    const c = raccourcir(s, 0.5);
    expect(c.blocs.map((b) => [b.duree_s, b.fois])).toEqual([
      [600, undefined],
      [30, 3],
      [600, undefined],
    ]);
    expect(c.blocs[1]!.cible).toEqual({ sur: "allure", de: 240, a: 270 });
    expect(c.duree_s).toBe(dureeBlocs(c.blocs));
  });
  it("les modèles tiennent debout et durent ce qu'ils annoncent", () => {
    expect(MODELES.map((m) => fauteBlocs(m.blocs))).toEqual(MODELES.map(() => null));
    expect(dureeBlocs(MODELES.find((m) => m.type === "cotes")!.blocs)).toBe(3600);
  });
  it.each([
    [{ duree_s: Number.NaN }, "duree_bloc"],
    [{ fois: 2.5 }, "repetitions"],
    [{ fois: undefined }, "repetitions"],
    [{ effort: [8, 6] }, "effort_inverse"],
    [{ cible: { sur: "allure", de: 300, a: 240 } }, "cible_invalide"],
    [{ cible: { sur: "fc", de: 20, a: 150 } }, "cible_invalide"],
  ])("refuse %o", (faux, faute) => {
    expect(fauteBlocs([{ ...blocs[1]!, ...(faux as Partial<Bloc>) }])).toBe(faute);
    expect(fauteBlocs([])).toBe("sans_bloc");
  });
  it("une phrase comprise devient une séance, une réponse bancale non", () => {
    const vide = { fois: 1, recup_s: 0, cible: "aucune", cible_de: 0, cible_a: 0 };
    const facile = { ...vide, nom: "facile", duree_s: 1800, effort_min: 2, effort_max: 4 };
    const cotes = { ...facile, nom: "effort", duree_s: 30, fois: 6, recup_s: 60 };
    const d = { comprise: true, titre: "", type: "cotes", blocs: [facile, cotes] };
    expect(lireDictee(d)).toEqual({
      titre: "Côtes",
      type: "cotes",
      blocs: [
        { nom: "facile", duree_s: 1800, effort: [2, 4] },
        { nom: "effort", duree_s: 30, effort: [2, 4], fois: 6, recup_s: 60 },
      ],
    });
    expect(lireDictee({ ...d, comprise: false })).toBeNull();
    expect(lireDictee({ ...d, type: "natation" })).toBeNull();
    expect(lireDictee({ ...d, blocs: [{ ...facile, effort_max: 12 }] })).toBeNull();
  });
});

describe("nombre de sorties", () => {
  const voulu = { ...cadre, sorties: 5 };
  const base = contexte().niveau!;
  const nombre = (o: Partial<Contexte>) => semaine(o).seances.filter((s) => s.type !== "renforcement").length;
  /** `n` sorties dans chacune des semaines passées, de la plus récente à la plus ancienne. */
  const passe = (...n: number[]) =>
    n.flatMap((k, i) => Array.from({ length: k }, (_, j) => course(ajouterJours(LUNDI, -7 * (i + 1) + j), 10)));

  it("part du nombre actuel, pas du nombre souhaité, et le dit", () => {
    const o = { cadre: voulu, niveau: { ...base, sorties_semaine: 3 } };
    expect(nombre(o)).toBe(3);
    expect(semaine(o).explications).toContainEqual({ sujet: "sorties", prevues: 3, voulues: 5 });
    expect(nombre({ ...o, niveau: { ...base, sorties_semaine: 2 } })).toBe(2);
    expect(nombre({ ...o, niveau: { ...base, sorties_semaine: 6 } })).toBe(5);
  });

  it("reste à trois quand le nombre actuel n'est pas connu", () => {
    expect(nombre({ cadre: voulu })).toBe(3);
  });

  it("ne dépasse jamais le nombre souhaité", () => {
    expect(nombre({ sorties: passe(5, 5, 5), niveau: { ...base, sorties_semaine: 5 } })).toBe(3);
    expect(semaine().explications.some((e) => e.sujet === "sorties")).toBe(false);
  });

  it("ajoute une sortie après trois semaines tenues, et une course ne fait pas tout recommencer", () => {
    const o = { cadre: voulu, niveau: { ...base, sorties_semaine: 3 } };
    expect(nombre({ ...o, sorties: passe(3, 3) })).toBe(3);
    expect(nombre({ ...o, sorties: passe(3, 3, 3) })).toBe(4);
    expect(nombre({ ...o, sorties: passe(4, 3, 3, 3) })).toBe(4);
    expect(nombre({ ...o, sorties: passe(2, 2, 5, 5, 5) })).toBe(5);
  });
});

describe("premières semaines", () => {
  const zero = { jour: LUNDI, plus_longue_m: 0, habituelle_m: 0, habituelle_s: 0, sorties_semaine: 0 };
  const plusTard = (n: number) => {
    const s = ajouterJours(LUNDI, 7 * n);
    return { semaine: s, aujourdhui: s, maintenant: instantLocal(s, 0, FUSEAU), depart: LUNDI };
  };
  it("la semaine de calage n'a rien de dur ni de plus long que la plus longue sortie récente", () => {
    const p = semaine({ depart: LUNDI });
    const courses = p.seances.filter((s) => s.type !== "renforcement");
    expect(courses.map((s) => s.type).sort()).toEqual(["endurance", "endurance", "longue"]);
    expect(Math.max(...courses.map((s) => s.distance_m!))).toBe(15_000);
    expect(p.explications).toContainEqual({ sujet: "calage" });
    expect(semaine({ ...plusTard(1) }).seances.map((s) => s.type)).toContain("cotes");
  });
  it("sans avoir couru : deux semaines de marche et course, puis le niveau est redemandé", () => {
    for (const n of [0, 1]) {
      const p = semaine({ ...plusTard(n), niveau: zero });
      const courses = p.seances.filter((s) => s.type !== "renforcement");
      expect(courses).toHaveLength(3);
      for (const s of courses) {
        expect([s.type, s.duree_s, s.distance_m]).toEqual(["endurance", 1800, null]);
        expect(dureeBlocs(s.blocs)).toBe(1800);
        expect(fauteBlocs(s.blocs)).toBeNull();
      }
    }
    expect(proposerSemaine(contexte({ ...plusTard(2), niveau: zero }))).toEqual({ possible: false, raison: "niveau" });
  });
  it("sans avoir couru, rien de dur pendant huit semaines, même avec assez de sorties", () => {
    const sorties = [7, 9, 12, 14, 16, 19].map((j) => course(ajouterJours(LUNDI, j), 4));
    const p = semaine({ ...plusTard(4), niveau: zero, sorties });
    expect(p.seances.some((s) => estDure(s.type) && s.type !== "longue")).toBe(false);
    expect(p.explications).toContainEqual({ sujet: "sans_dure" });
  });
  it("un avis médical attendu passe avant tout le reste", () => {
    expect(proposerSemaine(contexte({ avis_attendu: true }))).toEqual({ possible: false, raison: "avis_medical" });
  });
});

describe("pour bien démarrer", () => {
  const J = (n: number) => ajouterJours(LUNDI, n);
  const prevue = (n: number, type: Seance["type"] = "endurance") => ({ jour: J(n), type, etat: "prevue" as const });
  const carte = (n: number, o: Partial<ContexteDepart> = {}): CarteDepart | null =>
    carteDepart({
      jour: J(n),
      depart: LUNDI,
      seances: [prevue(1), prevue(6, "longue")],
      sorties: [],
      ressentis: [],
      agenda_absent: true,
      suivi: { ecartees: [], reportees: {} },
      ...o,
    });
  it("suit la semaine, une carte à la fois", () => {
    expect(carte(0)).toBe("premiere_seance");
    expect(carte(1)).toBe("noter_seance");
    expect(carte(2, { sorties: [J(1)] })).toBe("ressenti_sortie");
    const apres = { jour: J(1), moment: "apres" as const };
    expect(carte(2, { sorties: [J(1)], ressentis: [apres] })).toBe("etat_du_matin");
    const matin = { jour: J(2), moment: "matin" as const };
    expect(carte(2, { sorties: [J(1)], ressentis: [apres, matin] })).toBe("agenda");
    expect(carte(2, { sorties: [J(1)], ressentis: [apres, matin], agenda_absent: false })).toBeNull();
    expect(carte(5)).toBe("sortie_longue");
    expect(carte(6)).toBe("semaine_suivante");
  });
  it("s'arrête quand la deuxième semaine est gardée, et avant le départ du plan", () => {
    expect(carte(6, { seances: [prevue(6, "longue"), prevue(8)] })).toBeNull();
    expect(carte(0, { depart: null })).toBeNull();
  });
  it("respecte demain et ne plus montrer", () => {
    const suivi = { ecartees: ["premiere_seance" as const], reportees: {} };
    expect(carte(0, { suivi })).toBeNull();
    const reportee = { ecartees: [], reportees: { sortie_longue: J(5) } };
    expect(carte(5, { suivi: reportee })).toBe("premiere_seance");
  });
});
