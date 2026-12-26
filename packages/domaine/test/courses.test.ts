import { describe, expect, it } from "vitest";
import {
  alertesCourse,
  type Course,
  changements,
  controler,
  type Lecture,
  lireGpx,
  ouverture,
  rappels,
  relectureDue,
  sourcesApresSaisie,
} from "../src/index.ts";

const LU = "2027-01-04T08:00:00.000Z";
const SITE = "https://trail.test/parcours";
const TEXTE = `# Trail fictif
**Distance :** 42,5 km avec 2 500 m de dénivelé. Départ le samedi 5 juin 2027 à 6h30, place de la Mairie.
| Col du Test | km 18 | ravitaillement | barrière 11h00 |
Matériel : couverture de survie, réserve d’eau d’un litre. Inscription 55 € jusqu'au 15 mai 2027.`;

const info = (champ: string, valeur: string, extrait: string, page = SITE) => ({ champ, valeur, extrait, page });
const lecture = (o: Partial<Lecture["donnees"]> = {}, texte: string | null = TEXTE): Lecture => ({
  donnees: { informations: [], passages: [], materiel: [], ...o },
  pages: [{ adresse: SITE, texte }],
  lu_le: LU,
});
const course = (o: Partial<Course> = {}): Course => ({
  id: "c",
  nom: "Trail fictif",
  jour: "2027-06-05",
  role: "etape",
  lieu: null,
  heure_depart: null,
  distance_m: null,
  denivele_m: null,
  temps_max_s: null,
  objectif: null,
  site: SITE,
  passages: [],
  materiel: [],
  inscription_debut: null,
  inscription_fin: null,
  prix: null,
  trace: null,
  sources: {},
  rappels_faits: [],
  relue_le: null,
  relecture_reussie: null,
  changements: [],
  ...o,
});

describe("contrôle de ce que l'IA a relevé", () => {
  it("convertit et garde la page et l'extrait", () => {
    const p = controler(
      lecture({
        informations: [
          info("distance_km", "42.5", "Distance : 42,5 km"),
          info("denivele_m", "2500", "2 500 m de dénivelé"),
          info("jour", "2027-06-05", "samedi 5 juin 2027"),
          info("heure_depart", "06:30", "à 6h30", `${SITE}/`),
          info("inscription_fin", "2027-05-15", "jusqu'au 15 mai 2027"),
          info("prix", "55 €", "Inscription 55 €"),
        ],
        passages: [
          {
            nom: "Col du Test",
            km: "18",
            ravitaillement: true,
            barriere: "11h00",
            page: SITE,
            extrait: "Col du Test | km 18 | ravitaillement | barrière 11h00",
          },
        ],
        materiel: [{ nom: "Réserve d'eau d'un litre", page: SITE, extrait: "réserve d'eau d'un litre" }],
      }),
    );
    expect(p.ecartees).toEqual([]);
    expect(p.valeurs).toEqual({
      distance_m: 42_500,
      denivele_m: 2500,
      jour: "2027-06-05",
      heure_depart: "06:30",
      inscription_fin: "2027-05-15",
      prix: "55 €",
      passages: [{ nom: "Col du Test", km: 18, ravitaillement: true, barriere: "11h00" }],
      materiel: ["Réserve d'eau d'un litre"],
    });
    expect(p.sources.distance_m).toEqual({ page: SITE, lu_le: LU, extrait: "Distance : 42,5 km", verifie: true });
  });

  it("écarte un extrait inventé, une valeur absente de l'extrait et une forme invalide", () => {
    const p = controler(
      lecture({
        informations: [
          info("distance_km", "80", "Distance : 80 km"),
          info("denivele_m", "3000", "2 500 m de dénivelé"),
          info("jour", "2027-06-31", "samedi 5 juin 2027"),
          info("heure_depart", "16:30", "à 6h30"),
          info("prix", "", "55 €"),
          info("inconnu", "x", "Trail"),
        ],
        materiel: [{ nom: "Bâtons", page: SITE, extrait: "bâtons obligatoires" }],
      }),
    );
    expect(p.valeurs).toEqual({});
    expect(p.ecartees).toEqual(["distance_m", "denivele_m", "heure_depart", "materiel"]);
  });

  it("marque à vérifier ce qui vient d'un PDF ou d'un site qui se contredit", () => {
    const pdf = controler(lecture({ informations: [info("distance_km", "42", "42 km")] }, null));
    expect([pdf.valeurs.distance_m, pdf.sources.distance_m?.verifie]).toEqual([42_000, false]);
    const double = controler(
      lecture({
        informations: [info("denivele_m", "2500", "2 500 m de dénivelé"), info("denivele_m", "18", "km 18")],
      }),
    );
    expect([double.valeurs.denivele_m, double.sources.denivele_m?.verifie]).toEqual([2500, false]);
  });
});

it("sépare ce qui vient du site de ce que la personne a corrigé", () => {
  const p = controler(
    lecture({ informations: [info("distance_km", "42.5", "42,5 km"), info("denivele_m", "2500", "2 500 m")] }),
  );
  const s = sourcesApresSaisie({ distance_m: 42_500, denivele_m: 2600, lieu: "", nom: "A" }, p, null, "plus tard");
  expect([s.distance_m?.page, s.denivele_m?.page, s.nom?.page, s.lieu]).toEqual([SITE, null, null, undefined]);
});

describe("relecture du site", () => {
  const l = (jour: string, texte = TEXTE) =>
    lecture({ informations: [info("jour", jour, "5 juin 2027"), info("lieu", "Mairie", "place de la Mairie")] }, texte);

  it("signale une nouvelle date, pas une simple reformulation", () => {
    const c = course({
      jour: "2027-06-12",
      lieu: "Place de la Mairie",
      sources: { lieu: { page: SITE, lu_le: LU, extrait: "place de la Mairie", verifie: true } },
    });
    const lue = l("2027-06-05");
    expect(changements(c, controler(lue), lue).map((x) => [x.champ, x.apres])).toEqual([["jour", "2027-06-05"]]);
  });

  it("ne repropose pas une valeur refusée", () => {
    const refus = { page: null, lu_le: LU, extrait: null, verifie: true, refusee: "2027-06-05" };
    const lue = l("2027-06-05");
    const c = course({ jour: "2027-06-12", lieu: "Mairie", sources: { jour: refus } });
    expect(changements(c, controler(lue), lue)).toEqual([]);
  });

  it("passe d'un mois à une semaine quand la course approche", () => {
    const c = course({ relue_le: "2027-03-01T08:00:00.000Z", relecture_reussie: true });
    expect([relectureDue(c, "2027-03-30"), relectureDue(c, "2027-03-31")]).toEqual([false, true]);
    const proche = { ...c, relue_le: "2027-05-20T08:00:00.000Z" };
    expect([relectureDue(proche, "2027-05-26"), relectureDue(proche, "2027-05-27")]).toEqual([false, true]);
    expect(relectureDue({ ...c, relecture_reussie: false }, "2027-03-08")).toBe(true);
    expect(relectureDue({ ...c, site: null }, "2027-05-30")).toBe(false);
    expect(relectureDue(c, "2027-06-06")).toBe(false);
  });
});

it("signale deux courses proches et une distance trop ambitieuse", () => {
  const sorties = [{ jour: "2027-03-20", sport: "trail" as const, distance_m: 15_000, ignoree: false }];
  const c = course({ distance_m: 60_000 });
  const autre = course({ id: "d", nom: "Autre", jour: "2027-06-20" });
  const a = alertesCourse(c, [c, autre], sorties, "2027-04-01");
  expect(a.map((x) => x.regle)).toEqual(["courses_trop_proches", "distance_trop_ambitieuse"]);
  expect(alertesCourse({ ...c, distance_m: 20_000 }, [c], sorties, "2027-04-01")).toEqual([]);
  expect(alertesCourse(c, [], [], "2027-04-01")).toEqual([]);
});

it("les rappels suivent la date de la course", () => {
  const r = rappels(course({ rappels_faits: ["materiel"] }));
  expect(r.map((x) => [x.nature, x.jour, x.fait])).toEqual([
    ["inscription", null, false],
    ["transport", "2027-04-06", false],
    ["justificatif", "2027-05-06", false],
    ["materiel", "2027-05-15", true],
  ]);
});

describe("trace GPX", () => {
  const gpx = (n: number, ele: (i: number) => string) =>
    `<gpx><trk><trkseg>${Array.from({ length: n }, (_, i) => `<trkpt lon='6.1' lat="${46 + i / 10_000}">${ele(i)}</trkpt>`).join("")}</trkseg></trk></gpx>`;

  it("mesure la distance et le dénivelé", () => {
    const t = lireGpx(gpx(501, (i) => `<ele>${500 + i}</ele>`))!;
    expect(t.distance_m).toBeCloseTo(5560, -1);
    expect(Math.abs(t.denivele_m! - 500)).toBeLessThan(5);
  });
  it("dit qu'il ne sait pas sans altitude, et refuse un autre fichier", () => {
    expect(lireGpx(gpx(10, () => ""))!.denivele_m).toBeNull();
    expect(lireGpx("<html></html>")).toBeNull();
    expect(lireGpx('<trkpt lat="999" lon="0"/><trkpt lat="1" lon="0"/>')).toBeNull();
  });
});

it("l'ouverture des inscriptions s'annonce une semaine avant, jusqu'à l'inscription", () => {
  const c = course({ jour: "2030-10-20", inscription_debut: "2030-01-18", inscription_fin: null });
  expect(ouverture(c, "2030-01-10")).toBeNull();
  expect(ouverture(c, "2030-01-11")).toBe("bientot");
  expect(ouverture(c, "2030-01-18")).toBe("ouverte");
  expect(ouverture({ ...c, rappels_faits: ["inscription"] }, "2030-01-18")).toBeNull();
  expect(ouverture({ ...c, inscription_fin: "2030-01-20" }, "2030-01-21")).toBeNull();
});
