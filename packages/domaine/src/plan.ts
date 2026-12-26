/** Décompte de course, phases et garde-fous du plan. */
import { repere } from "./reperes.ts";
import { ajouterJours, type Jour, joursEntre } from "./temps.ts";
import type { Course, Seance, Sortie, Sport, TypeSeance } from "./types.ts";

export type NomPhase = "base" | "developpement" | "specifique" | "affutage";
export type Phase = { nom: NomPhase; debut: Jour; fin: Jour };

const SEMAINES_SPECIFIQUE = 12;
const SEMAINES_DEVELOPPEMENT = 13;
const SEMAINES_BASE_MIN = 4;

/** Phases de `depart` à la veille de la course. Changer la date de course les recalcule. */
export function phases(depart: Jour, course: Jour): Phase[] {
  const total = joursEntre(depart, course);
  if (total <= 0) return [];
  const affutage = Math.min(total, repere("affutage_j"));
  const reste = total - affutage;
  let specifique = SEMAINES_SPECIFIQUE * 7;
  let developpement = SEMAINES_DEVELOPPEMENT * 7;
  if (reste < specifique + developpement + SEMAINES_BASE_MIN * 7) {
    // Préparation courte : trois parts presque égales, le reste à la base.
    specifique = Math.floor(reste / 3);
    developpement = Math.floor(reste / 3);
  }
  const durees: [NomPhase, number][] = [
    ["base", reste - specifique - developpement],
    ["developpement", developpement],
    ["specifique", specifique],
    ["affutage", affutage],
  ];
  let debut = depart;
  return durees.flatMap(([nom, jours]) => {
    if (jours <= 0) return [];
    const p = { nom, debut, fin: ajouterJours(debut, jours - 1) };
    debut = ajouterJours(debut, jours);
    return [p];
  });
}

/** Semaines jusqu'à la course et semaines du plan complet, ou `null` si le temps suffit. */
export function preparationCourte(depart: Jour, course: Jour): { semaines: number; completes: number } | null {
  const completes = Math.ceil(
    SEMAINES_SPECIFIQUE + SEMAINES_DEVELOPPEMENT + SEMAINES_BASE_MIN + repere("affutage_j") / 7,
  );
  const semaines = Math.floor(joursEntre(depart, course) / 7);
  return semaines >= 0 && semaines < completes ? { semaines, completes } : null;
}

export type Decompte = { jours: number; semaines: number; phase: NomPhase | null };

export function decompte(course: Pick<Course, "jour">, depart: Jour, aujourdhui: Jour): Decompte | null {
  const jours = joursEntre(aujourdhui, course.jour);
  if (jours < 0) return null;
  const phase = phases(depart, course.jour).find((p) => aujourdhui >= p.debut && aujourdhui <= p.fin);
  return { jours, semaines: Math.floor(jours / 7), phase: phase?.nom ?? null };
}

const DURES: readonly TypeSeance[] = ["longue", "cotes", "seuil", "descente"];
export const estDure = (t: TypeSeance): boolean => DURES.includes(t);
export const A_PIED: readonly Sport[] = ["course", "trail"];

export type Alerte =
  | { regle: "sortie_trop_longue"; bloque: true; limite_m: number }
  | { regle: "dures_trop_proches"; bloque: true; autre: string }
  | { regle: "hausse_de_la_semaine"; bloque: false; hausse_pct: number };

export type Passee = Pick<Sortie, "jour" | "sport" | "distance_m" | "ignoree">;

/** Distance maximale conseillée ce jour-là, ou `null` sans historique récent. */
export function limiteSortie(jour: Jour, sorties: readonly Passee[]): number | null {
  const debut = ajouterJours(jour, -repere("fenetre_plus_longue_j"));
  const longues = sorties
    .filter((s) => !s.ignoree && A_PIED.includes(s.sport) && s.jour >= debut && s.jour < jour)
    .map((s) => s.distance_m ?? 0);
  const max = Math.max(0, ...longues);
  return max > 0 ? max * (1 + repere("progression_sortie_pct") / 100) : null;
}

/** Garde-fous d'une séance placée au milieu des autres. Une course n'est pas une séance : elle y échappe. */
export function verifierSeance(s: Seance, autres: readonly Seance[], sorties: readonly Passee[]): Alerte[] {
  const alertes: Alerte[] = [];
  const limite = limiteSortie(s.jour, sorties);
  if (s.distance_m !== null && limite !== null && s.distance_m > limite) {
    alertes.push({ regle: "sortie_trop_longue", bloque: true, limite_m: limite });
  }
  if (estDure(s.type)) {
    const proche = autres.find((a) => a.id !== s.id && active(a) && estDure(a.type) && tropProches(a, s));
    if (proche) alertes.push({ regle: "dures_trop_proches", bloque: true, autre: proche.id });
  }
  return alertes;
}

const active = (s: Seance) => s.etat === "prevue" || s.etat === "faite";

type Place = Pick<Seance, "jour" | "debut_utc">;
export function tropProches(a: Place, b: Place): boolean {
  const h = repere("repos_entre_dures_h");
  if (a.debut_utc !== null && b.debut_utc !== null) {
    return Math.abs(Date.parse(a.debut_utc) - Date.parse(b.debut_utc)) < h * 3_600_000;
  }
  // Sans heure précise, 48 heures veulent dire un jour plein entre les deux.
  return Math.abs(joursEntre(a.jour, b.jour)) < h / 24;
}

/** Signale une forte hausse de la semaine, sans jamais bloquer. */
export function hausseSemaine(prevue_s: number, precedentes_s: readonly number[]): Alerte | null {
  const m = precedentes_s.reduce((s, x) => s + x, 0) / (precedentes_s.length || 1);
  if (m <= 0) return null;
  const hausse_pct = (prevue_s / m - 1) * 100;
  return hausse_pct > repere("hausse_semaine_signalee_pct")
    ? { regle: "hausse_de_la_semaine", bloque: false, hausse_pct }
    : null;
}

/** Séance prévue que cette sortie réalise. Dans le doute, aucune : la personne choisira. */
export function seanceRealisee(sortie: Pick<Sortie, "jour" | "sport">, seances: readonly Seance[]): Seance | null {
  const renfo = sortie.sport === "renforcement";
  if (!renfo && !A_PIED.includes(sortie.sport)) return null;
  const possibles = seances.filter(
    (s) =>
      s.jour === sortie.jour && (s.etat === "prevue" || s.etat === "manquee") && (s.type === "renforcement") === renfo,
  );
  return possibles.length === 1 ? possibles[0]! : null;
}
