/**
 * Semaine proposée. Des règles fixes choisissent les séances, puis leur trouvent une place.
 * Rien n'est enregistré ici : la personne garde ou refuse.
 */
import { alternerMarcheEtCourse, composer, NOMS_SEANCE, raccourcir, TITRE_MARCHE_COURSE } from "./blocs.ts";
import { type Cadre, empiete, type Fenetre, fenetresLibres, instantLocal, type Occupe, placer } from "./creneaux.ts";
import type { EtatDuJour } from "./etat.ts";
import {
  A_PIED,
  type Alerte,
  estDure,
  hausseSemaine,
  limiteSortie,
  type NomPhase,
  type Passee,
  phases,
  tropProches,
  verifierSeance,
} from "./plan.ts";
import { repere } from "./reperes.ts";
import { enPause, type Pause, palierDeReprise } from "./reprise.ts";
import { ajouterJours, type Jour, joursEntre, lundi } from "./temps.ts";
import type { Course, Seance, TypeSeance } from "./types.ts";

export const REGLE_SEMAINE = { nom: "semaine_proposee", version: 4 } as const;
export const REGLE_CRENEAU = { nom: "creneau_occupe", version: 1 } as const;

/** Point de départ déclaré, tant que les sorties enregistrées ne suffisent pas. Zéro mètre : la personne ne court pas. */
export type Niveau = {
  jour: Jour;
  plus_longue_m: number;
  habituelle_m: number;
  habituelle_s: number;
  /** Absent des niveaux enregistrés avant que la question soit posée. */
  sorties_semaine?: number;
};

export type SortiePassee = Passee & { duree_s: number; seance_id: string | null };

export type Contexte = {
  /** Lundi de la semaine à préparer. */
  semaine: Jour;
  aujourdhui: Jour;
  maintenant: number;
  fuseau: string;
  cadre: Cadre;
  niveau: Niveau | null;
  etat: EtatDuJour["couleur"];
  /** Premier jour du plan. Il fixe les phases et le rythme des semaines allégées. */
  depart: Jour;
  courses: readonly Pick<Course, "jour" | "role">[];
  sorties: readonly SortiePassee[];
  /** Séances à garder telles quelles, avec leur type avant tout allègement. Jours voisins compris. */
  gardees: readonly (Seance & { type_prevu: TypeSeance })[];
  /** Séances déjà proposées, qui seront remplacées. Leur jour est repris quand c'est possible. */
  remplacees: readonly Seance[];
  occupes: readonly Occupe[];
  pauses: readonly Pause[];
  /** Un signe d'alerte a été déclaré et aucun médecin n'a encore donné son accord. */
  avis_attendu?: boolean;
};

export type Proposee = Omit<Seance, "id" | "etat">;
export type Explication =
  | { sujet: "phase"; phase: NomPhase }
  | { sujet: "allegee" | "affutage" | "semaine_de_course" | "apres_course" | "etat_orange" | "deja_commencee" }
  | { sujet: "longue"; distance_m: number; plus_longue_m: number }
  | { sujet: "facile"; distance_m: number }
  | { sujet: "sorties"; prevues: number; voulues: number }
  | { sujet: "calage" | "sans_dure" | "marche_course" }
  | { sujet: "reprise"; rang: number; total: number; jours: number }
  | { sujet: "raccourcies" }
  | { sujet: "retirees"; types: TypeSeance[] };

export type Proposition =
  | { possible: false; raison: "passee" | "avis_medical" | "pause" | "niveau" | "repos" | "complete" | "aucun_creneau" }
  | { possible: true; seances: Proposee[]; explications: Explication[]; alertes: Alerte[] };

type Dose = { type: TypeSeance; duree_s: number; distance_m: number | null; volume: number; marche_course?: true };
type Place = Dose & { jour: Jour; debut: number };

const PAS_M = 500;
const VOULU_MIN = { matin: 8 * 60, midi: 12 * 60, soir: 18 * 60 + 30 };
const VOULU_REPOS_MIN = 9 * 60;
const ENTRE_COURSE_ET_RENFO_S = 300;
const MIN_LONGUES_MESUREES = 4;
/** Longue, facile et dure : la semaine de base, quand on ne sait pas combien de fois la personne court. */
const SORTIES_DE_BASE = 3;

const mediane = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
const finDeSemaine = (j: Jour) => joursEntre(lundi(j), j) >= 5;
const minutes = (s: number) => Math.max(1, Math.round(s / 60)) * 60;

/** Ajoute le point de départ déclaré à l'historique, pour que les garde-fous fonctionnent dès le premier jour. */
export const avecNiveau = (sorties: readonly Passee[], n: Niveau | null): Passee[] =>
  n ? [...sorties, { jour: n.jour, sport: "course", distance_m: n.plus_longue_m, ignoree: false }] : [...sorties];

/** Distance et allure ordinaires : les siennes dès qu'il y a assez de sorties, sinon celles déclarées. */
function habitude(c: Contexte): { distance_m: number; s_par_m: number } | null {
  const debut = ajouterJours(c.semaine, -repere("fenetre_plus_longue_j"));
  const recentes = c.sorties.filter(
    (s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour >= debut && s.duree_s > 0 && (s.distance_m ?? 0) > 1000,
  );
  if (recentes.length >= MIN_LONGUES_MESUREES) {
    return {
      distance_m: mediane(recentes.map((s) => s.distance_m!)),
      s_par_m: mediane(recentes.map((s) => s.duree_s / s.distance_m!)),
    };
  }
  if (!c.niveau || c.niveau.habituelle_m <= 0) return null;
  return { distance_m: c.niveau.habituelle_m, s_par_m: c.niveau.habituelle_s / c.niveau.habituelle_m };
}

/**
 * Distance visée pour la sortie facile : un pas de plus que la deuxième plus longue sortie des dernières semaines,
 * la première étant la sortie longue. Sans régularité réelle, elle reste à la distance ordinaire.
 */
function facileVisee(c: Contexte, h: { distance_m: number; s_par_m: number }): number {
  const semaines = [1, 2, 3, 4].map((k) => {
    const de = ajouterJours(c.semaine, -7 * k);
    const fin = ajouterJours(de, 6);
    const d = c.sorties
      .filter((s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour >= de && s.jour <= fin)
      .map((s) => s.distance_m ?? 0);
    return d.sort((a, b) => b - a)[1] ?? 0;
  });
  if (semaines.filter((d) => d > 0).length < repere("facile_semaines_regulieres")) return h.distance_m;
  // Le renforcement qui suit doit encore tenir dans la durée maximale d'un soir de semaine.
  const place = c.cadre.duree_max_semaine_min - repere("renforcement_min") - ENTRE_COURSE_ET_RENFO_S / 60;
  const plafond = (Math.min(repere("facile_max_min"), place) * 60) / h.s_par_m;
  const visee = Math.floor(Math.min(Math.max(...semaines) + PAS_M, plafond) / PAS_M) * PAS_M;
  return Math.max(h.distance_m, visee);
}

/**
 * Nombre de sorties de la semaine, sans dépasser celui voulu : le nombre déjà tenu plusieurs semaines, plus une.
 * Sans assez de semaines courues, c'est le nombre déclaré.
 */
function nombreDeSorties(c: Contexte): number {
  const parSemaine = Array.from({ length: repere("sorties_fenetre_semaines") }, (_, k) => {
    const de = ajouterJours(c.semaine, -7 * (k + 1));
    const fin = ajouterJours(de, 6);
    const courues = c.sorties.filter((s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour >= de && s.jour <= fin);
    return new Set(courues.map((s) => s.jour)).size;
  });
  const tenues = parSemaine.sort((a, b) => b - a)[repere("sorties_semaines_tenues") - 1] ?? 0;
  const possibles = tenues > 0 ? tenues + 1 : (c.niveau?.sorties_semaine ?? SORTIES_DE_BASE);
  return Math.max(1, Math.min(c.cadre.sorties, possibles));
}

const PLAFONDS = {
  base: "longue_max_base_h",
  developpement: "longue_max_developpement_h",
  specifique: "longue_max_specifique_h",
  affutage: "longue_max_base_h",
} as const;

/** Une séance dure par semaine, choisie selon la phase. */
function typeDur(phase: NomPhase, rang: number): TypeSeance {
  if (phase === "developpement") return rang % 2 === 0 ? "cotes" : "descente";
  if (phase === "specifique") return rang % 2 === 0 ? "cotes" : "seuil";
  return "cotes";
}

type Besoins = { courses: Dose[]; renfos: number; explications: Explication[] };

/** Jours depuis que la personne a dit ne pas courir, ou `null` si elle courait déjà. */
const joursDepuisZero = (c: Contexte): number | null =>
  c.niveau?.habituelle_m === 0 ? joursEntre(c.niveau.jour, c.semaine) : null;

/** Séances utiles cette semaine, de la plus importante à la moins importante. */
function besoins(c: Contexte): Besoins | null {
  const zero = joursDepuisZero(c);
  if (zero !== null && zero < repere("marche_course_j")) {
    const duree_s = repere("marche_course_min") * 60;
    const dose: Dose = { type: "endurance", duree_s, distance_m: null, volume: 1, marche_course: true };
    const n = Math.min(c.cadre.sorties, SORTIES_DE_BASE);
    return { courses: Array.from({ length: n }, () => dose), renfos: 1, explications: [{ sujet: "marche_course" }] };
  }
  const h = habitude(c);
  const dimanche = ajouterJours(c.semaine, 6);
  const limite = limiteSortie(dimanche, avecNiveau(c.sorties, c.niveau));
  if (!h || limite === null) return null;
  const plus_longue_m = limite / (1 + repere("progression_sortie_pct") / 100);

  const principale = c.courses.find((x) => x.role === "principale" && x.jour >= c.semaine);
  const phase =
    (principale && phases(c.depart, principale.jour).find((p) => c.semaine >= p.debut && c.semaine <= p.fin)?.nom) ??
    "base";
  const rang = Math.floor(joursEntre(lundi(c.depart), c.semaine) / 7);
  const cycle = repere("semaine_allegee_toutes_les");
  const deCourse = c.courses.some((x) => x.jour >= c.semaine && x.jour <= dimanche);
  const apres = c.courses.some((x) => x.jour >= ajouterJours(c.semaine, -7) && x.jour < c.semaine);
  const affutage = phase === "affutage";
  const allegee = !affutage && rang >= 0 && rang % cycle === cycle - 1;

  const explications: Explication[] = [{ sujet: "phase", phase }];
  const facile = (facteur: number, base_m = h.distance_m): Dose => {
    const distance_m = Math.round((base_m * facteur) / PAS_M) * PAS_M;
    return { type: "endurance", distance_m, duree_s: minutes(distance_m * h.s_par_m), volume: facteur };
  };
  if (deCourse || apres) {
    explications.push({ sujet: deCourse ? "semaine_de_course" : "apres_course" });
    const f = repere("affutage_facteur");
    return { courses: [facile(f), facile(f)], renfos: 0, explications };
  }
  const reprise = palierDeReprise(c.semaine, c.pauses);
  const ordinaire = affutage ? repere("affutage_facteur") : allegee ? repere("semaine_allegee_facteur") : 1;
  const f = Math.min(ordinaire, reprise?.facteur ?? 1);
  if (reprise) explications.push({ sujet: "reprise", rang: reprise.rang, total: reprise.total, jours: reprise.jours });
  else if (affutage || allegee) explications.push({ sujet: affutage ? "affutage" : "allegee" });

  // La première semaine vérifie les réponses et l'habitude du ressenti : rien de dur, rien de plus long que d'ordinaire.
  const calage = rang === 0 && !reprise && !affutage;
  const sansDure = calage || (zero !== null && zero < repere("debut_sans_dure_j"));
  if (sansDure) explications.push({ sujet: calage ? "calage" : "sans_dure" });

  // Toujours strictement sous la limite, par paliers de 500 m.
  const visee = calage
    ? Math.floor(plus_longue_m / PAS_M + 1e-9) * PAS_M
    : f < 1
      ? Math.round((plus_longue_m * f) / PAS_M) * PAS_M
      : (Math.ceil(limite / PAS_M - 1e-9) - 1) * PAS_M;
  const plafond = Math.floor((repere(PLAFONDS[phase]) * 3600) / h.s_par_m / PAS_M) * PAS_M;
  const orange = c.etat === "orange";
  const calme = orange || reprise !== null;
  const distance_m = Math.max(PAS_M, Math.min(visee, plafond, calme ? h.distance_m : Number.POSITIVE_INFINITY));
  const longue: Dose = { type: "longue", distance_m, duree_s: minutes(distance_m * h.s_par_m), volume: 1 };
  explications.push({ sujet: "longue", distance_m, plus_longue_m });
  if (orange) explications.push({ sujet: "etat_orange" });

  const visee_facile = calme ? h.distance_m : facileVisee(c, h);
  if (visee_facile > h.distance_m && f === 1) explications.push({ sujet: "facile", distance_m: visee_facile });
  const dure_m = Math.min(h.distance_m, (repere("dure_max_min") * 60) / h.s_par_m);
  const dure: Dose = { ...facile(f, dure_m), type: typeDur(phase, rang) };
  const courses = [longue, facile(f, visee_facile)];
  if (!calme) courses.push(sansDure ? facile(f, visee_facile) : dure);
  // Au-delà de trois, les sorties ajoutées sont courtes et faciles.
  const sorties = nombreDeSorties(c);
  while (courses.length < sorties) courses.push(facile(0.6 * f));
  if (sorties < c.cadre.sorties && f === 1 && !calme) {
    explications.push({ sujet: "sorties", prevues: sorties, voulues: c.cadre.sorties });
  }
  return { courses: courses.slice(0, sorties), renfos: f < 1 || calme ? 1 : 2, explications };
}

const memeRole = (a: TypeSeance, b: TypeSeance) =>
  a === b || (estDure(a) && a !== "longue" && estDure(b) && b !== "longue") || (a === "marche" && b === "endurance");

/** Retire ce qui est déjà fait, prévu, manqué ou annulé : une séance manquée n'est jamais rattrapée. */
function resteAPlacer(c: Contexte, b: Besoins): Besoins {
  const fin = ajouterJours(c.semaine, 6);
  const dedans = c.gardees.filter((s) => s.jour >= c.semaine && s.jour <= fin);
  const libres = c.sorties.filter(
    (s) => s.jour >= c.semaine && s.jour <= fin && s.seance_id === null && !s.ignoree && A_PIED.includes(s.sport),
  );
  const courses = [...b.courses];
  for (const t of [...dedans.map((s) => s.type_prevu), ...libres.map((): TypeSeance => "endurance")]) {
    if (t === "renforcement") continue;
    const i = courses.findIndex((d) => memeRole(t, d.type));
    if (i >= 0) courses.splice(i, 1);
  }
  const renfos = Math.max(0, b.renfos - dedans.filter((s) => s.type_prevu === "renforcement").length);
  const jours = Math.min(7, joursEntre(c.aujourdhui, fin) + 1);
  if (jours === 7) return { ...b, courses, renfos };
  // Semaine entamée : on ne tasse pas tout sur les jours qui restent.
  const aVenir = dedans.filter((s) => s.jour >= c.aujourdhui && s.type !== "renforcement").length;
  const place = Math.max(0, Math.ceil(jours / 2) - aVenir);
  return {
    courses: courses.slice(0, place),
    renfos: Math.min(renfos, place),
    explications: [...b.explications, { sujet: "deja_commencee" }],
  };
}

type Journee = { jour: Jour; fenetres: Fenetre[]; voulu: number; max_s: number };

function journees(c: Contexte): Journee[] {
  // Veille, jour de course et deux jours suivants : rien.
  const bloque = (j: Jour) => c.courses.some((x) => joursEntre(j, x.jour) <= 1 && joursEntre(j, x.jour) >= -2);
  const pris = new Set([
    ...c.gardees.filter((s) => s.type !== "renforcement" && s.etat !== "manquee").map((s) => s.jour),
    ...c.sorties.filter((s) => !s.ignoree && A_PIED.includes(s.sport)).map((s) => s.jour),
  ]);
  return Array.from({ length: 7 }, (_, i) => ajouterJours(c.semaine, i))
    .filter((j, i) => c.cadre.jours[i] && j >= c.aujourdhui && !bloque(j) && !pris.has(j))
    .map((jour) => ({
      jour,
      fenetres: fenetresLibres(jour, c.cadre, c.occupes, c.fuseau, c.maintenant),
      voulu: instantLocal(jour, finDeSemaine(jour) ? VOULU_REPOS_MIN : VOULU_MIN[c.cadre.moment], c.fuseau),
      max_s: finDeSemaine(jour) ? Number.POSITIVE_INFINITY : c.cadre.duree_max_semaine_min * 60,
    }));
}

const iso = (ms: number) => new Date(ms).toISOString();
const enPlace = (p: Place) => ({ jour: p.jour, debut_utc: iso(p.debut) });

/** Meilleure disposition où tout tient, ou `null`. Sept jours et cinq sorties au plus : on essaie tout. */
function disposer(c: Contexte, courses: readonly Dose[], renfos: number, jours: readonly Journee[]): Place[] | null {
  let meilleur: { note: number; places: Place[] } | null = null;
  const actives = c.gardees.filter((s) => s.etat === "prevue" || s.etat === "faite");
  const autresCourses = actives.filter((s) => s.type !== "renforcement");
  const renfo_s = repere("renforcement_min") * 60;

  const noter = (places: Place[]): number => {
    let note = 0;
    const occupes = [...places.map((p) => p.jour), ...autresCourses.map((s) => s.jour)].sort();
    for (let i = 1; i < occupes.length; i++) if (joursEntre(occupes[i - 1]!, occupes[i]!) === 1) note -= 3;
    // Le lundi suit d'ordinaire la sortie longue du dimanche.
    if (places.some((p) => p.jour === c.semaine) && places.some((p) => p.jour === ajouterJours(c.semaine, 6))) {
      note -= 3;
    }
    for (const p of places) {
      const j = jours.find((x) => x.jour === p.jour)!;
      note -= Math.abs(p.debut - j.voulu) / 3_600_000;
      note -= joursEntre(c.semaine, p.jour) * (estDure(p.type) ? 0.2 : 0.1);
      if (c.remplacees.some((s) => s.jour === p.jour && memeRole(s.type, p.type))) note += 4;
      if (p.type === "longue") {
        const large = Math.max(...j.fenetres.map((f) => f.fin - f.debut)) / 3_600_000;
        note += Math.min(large, 14) + (finDeSemaine(p.jour) ? 4 : 0) + joursEntre(c.semaine, p.jour);
      }
    }
    return note;
  };

  /** Le renforcement suit une sortie du même jour, jamais la veille d'une sortie dure ou longue. */
  const ajouterRenfos = (places: Place[]): Place[] | null => {
    const tous = [...places];
    const ordre = [...places].sort((a, b) => Number(b.type !== "longue") - Number(a.type !== "longue"));
    let reste = renfos;
    for (const p of ordre) {
      if (reste === 0) break;
      const demain = ajouterJours(p.jour, 1);
      if ([...places, ...actives].some((s) => s.jour === demain && estDure(s.type))) continue;
      if (actives.some((s) => s.jour === p.jour && s.type === "renforcement")) continue;
      const j = jours.find((x) => x.jour === p.jour)!;
      const total = p.duree_s + ENTRE_COURSE_ET_RENFO_S + renfo_s;
      const debut = total > j.max_s || p.type === "longue" ? null : placer(j.fenetres, total, c.cadre, j.voulu);
      if (debut === null) continue;
      tous[tous.indexOf(p)] = { ...p, debut };
      tous.push({
        type: "renforcement",
        jour: p.jour,
        debut: debut + (p.duree_s + ENTRE_COURSE_ET_RENFO_S) * 1000,
        duree_s: renfo_s,
        distance_m: null,
        volume: 1,
      });
      reste--;
    }
    return reste === 0 ? tous : null;
  };

  const essayer = (rang: number, places: Place[]) => {
    const d = courses[rang];
    if (!d) {
      const complet = ajouterRenfos(places);
      const note = complet ? noter(complet.filter((p) => p.type !== "renforcement")) : 0;
      if (complet && (meilleur === null || note > meilleur.note)) meilleur = { note, places: complet };
      return;
    }
    for (const j of jours) {
      if (d.duree_s > j.max_s || places.some((p) => p.jour === j.jour)) continue;
      const debut = placer(j.fenetres, d.duree_s, c.cadre, j.voulu);
      if (debut === null) continue;
      const p = { ...d, jour: j.jour, debut };
      const dures = [...places.filter((x) => estDure(x.type)).map(enPlace), ...actives.filter((x) => estDure(x.type))];
      if (estDure(d.type) && dures.some((x) => tropProches(x, enPlace(p)))) continue;
      essayer(rang + 1, [...places, p]);
    }
  };
  essayer(0, []);
  return (meilleur as { places: Place[] } | null)?.places ?? null;
}

const reduite = (d: Dose, f: number): Dose => ({
  ...d,
  ...raccourcir({ ...d, denivele_m: null }, f),
  volume: d.volume * f,
});

export function proposerSemaine(c: Contexte): Proposition {
  if (ajouterJours(c.semaine, 6) < c.aujourdhui) return { possible: false, raison: "passee" };
  if (c.avis_attendu) return { possible: false, raison: "avis_medical" };
  if (enPause(c.pauses)) return { possible: false, raison: "pause" };
  if (c.etat === "rouge") return { possible: false, raison: "repos" };
  const tout = besoins(c);
  if (!tout) return { possible: false, raison: "niveau" };
  const b = resteAPlacer(c, tout);
  if (b.courses.length === 0) return { possible: false, raison: "complete" };
  const jours = journees(c);
  const court = repere("duree_orange_facteur");

  // Du plan complet au strict minimum. La sortie longue part en dernier, puis se raccourcit.
  for (let n = b.courses.length; n >= 1; n--) {
    const gardees = b.courses.slice(0, n);
    const raccourcies = gardees.map((d) => (d.type === "longue" && n > 1 ? d : reduite(d, court)));
    const essais: [Dose[], number][] = [];
    for (let r = b.renfos; r >= 0; r--) essais.push([gardees, r]);
    essais.push([raccourcies, 0]);
    for (const [doses, renfos] of essais) {
      const places = disposer(c, doses, renfos, jours);
      if (places) return rendre(c, b, places, doses === raccourcies, n);
    }
  }
  return { possible: false, raison: "aucun_creneau" };
}

function rendre(c: Contexte, b: Besoins, places: Place[], raccourcies: boolean, n: number): Proposition {
  const seances = places
    .sort((x, y) => x.debut - y.debut)
    .map(
      (p): Proposee => ({
        jour: p.jour,
        debut_utc: iso(p.debut),
        type: p.type,
        titre: p.marche_course ? TITRE_MARCHE_COURSE : NOMS_SEANCE[p.type],
        duree_s: p.duree_s,
        distance_m: p.distance_m,
        denivele_m: null,
        blocs: p.marche_course ? alternerMarcheEtCourse(p.duree_s) : composer(p.type, p.duree_s, p.volume),
        origine: "calcul",
      }),
    );
  const explications = [...b.explications];
  if (raccourcies) explications.push({ sujet: "raccourcies" });
  const places_renfo = places.filter((p) => p.type === "renforcement").length;
  const types = [
    ...new Set([
      ...b.courses.slice(n).map((d) => d.type),
      ...(places_renfo < b.renfos ? ["renforcement" as const] : []),
    ]),
  ];
  if (types.length > 0) explications.push({ sujet: "retirees", types });

  const parSemaine = [1, 2, 3, 4].map((k) => {
    const de = ajouterJours(c.semaine, -7 * k);
    const s = c.sorties.filter(
      (x) => !x.ignoree && A_PIED.includes(x.sport) && x.jour >= de && x.jour < ajouterJours(de, 7),
    );
    return s.reduce((t, x) => t + x.duree_s, 0);
  });
  const prevue = seances.filter((s) => s.type !== "renforcement").reduce((t, s) => t + s.duree_s, 0);
  // Une semaine vide serait lue comme une forte hausse : il faut quatre semaines connues.
  const hausse = parSemaine.every((x) => x > 0) ? hausseSemaine(prevue, parSemaine) : null;
  return { possible: true, seances, explications, alertes: hausse ? [hausse] : [] };
}

export type AutreCreneau = { jour: Jour; debut_utc: string; courte: boolean };

export const seanceBloquee = (s: Seance, cadre: Cadre, occupes: readonly Occupe[]): boolean =>
  s.etat === "prevue" && s.debut_utc !== null && empiete(s.debut_utc, s.duree_s, cadre, occupes);

/**
 * Où remettre une séance bloquée par le travail : le même jour, un autre jour de la semaine,
 * ou le même jour en version courte. Les garde-fous s'appliquent comme pour une séance neuve.
 */
export function autresCreneaux(
  s: Seance,
  c: Pick<Contexte, "aujourdhui" | "maintenant" | "fuseau" | "cadre" | "occupes" | "courses"> & {
    autres: readonly Seance[];
    sorties: readonly Passee[];
  },
): AutreCreneau[] {
  const debut = lundi(s.jour);
  const essai = (jour: Jour, duree_s: number, courte: boolean): AutreCreneau[] => {
    if (jour < c.aujourdhui || !c.cadre.jours[joursEntre(debut, jour)]) return [];
    if (!finDeSemaine(jour) && duree_s > c.cadre.duree_max_semaine_min * 60) return [];
    // Les autres séances de la journée occupent aussi leur place.
    const seances = c.autres.flatMap((a) =>
      a.id !== s.id && a.etat === "prevue" && a.debut_utc
        ? [{ debut_utc: a.debut_utc, fin_utc: iso(Date.parse(a.debut_utc) + a.duree_s * 1000) }]
        : [],
    );
    const fenetres = fenetresLibres(jour, c.cadre, [...c.occupes, ...seances], c.fuseau, c.maintenant);
    const actuel = s.debut_utc ? Date.parse(s.debut_utc) + joursEntre(s.jour, jour) * 86_400_000 : null;
    const voulu = actuel ?? instantLocal(jour, VOULU_MIN[c.cadre.moment], c.fuseau);
    const place = placer(fenetres, duree_s, c.cadre, voulu);
    if (place === null) return [];
    const debut_utc = iso(place);
    const alertes = verifierSeance({ ...s, jour, debut_utc }, c.autres, c.sorties);
    return alertes.some((a) => a.bloque && a.regle === "dures_trop_proches") ? [] : [{ jour, debut_utc, courte }];
  };
  const libre = (j: Jour) =>
    j !== s.jour &&
    !c.autres.some((a) => a.id !== s.id && a.jour === j && (a.etat === "prevue" || a.etat === "faite")) &&
    !c.courses.some((x) => joursEntre(j, x.jour) <= 1 && joursEntre(j, x.jour) >= -2) &&
    // Le renforcement ne se place pas la veille d'une séance dure.
    !(s.type === "renforcement" && c.autres.some((a) => a.jour === ajouterJours(j, 1) && estDure(a.type)));
  const memeJour = essai(s.jour, s.duree_s, false);
  const autreJour = Array.from({ length: 7 }, (_, i) => ajouterJours(debut, i))
    .filter(libre)
    .sort((a, b) => Math.abs(joursEntre(s.jour, a)) - Math.abs(joursEntre(s.jour, b)))
    .flatMap((j) => essai(j, s.duree_s, false))
    .slice(0, 1);
  const court = versionCourte(s).duree_s;
  const courte = memeJour.length === 0 && court < s.duree_s ? essai(s.jour, court, true) : [];
  return [...memeJour, ...autreJour, ...courte];
}

/** La séance en version courte, prête à enregistrer. */
export function versionCourte(s: Seance): ReturnType<typeof raccourcir> {
  return raccourcir(s, Math.max(repere("version_courte_facteur"), (repere("version_courte_min") * 60) / s.duree_s));
}
