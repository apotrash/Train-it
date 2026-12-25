/** Lectures dont les écrans ont besoin. Une ligne supprimée n'est jamais rendue. */
import {
  type Analyse,
  ajouterJours,
  type Bloc,
  type Course,
  type Denivele,
  type Jour,
  type Mesures,
  type Occupe,
  type Ressenti,
  type SanteJour,
  type Seance,
  type Sortie,
} from "@train-it/domaine";
import type { Base } from "./base.ts";
import { decoder } from "./courbes.ts";

const SEANCE = "id, jour, debut_utc, type, titre, duree_s, distance_m, denivele_m, blocs, etat, origine";
const COURSE = "id, nom, jour, role, lieu, heure_depart, distance_m, denivele_m, temps_max_s";
const SORTIE = `id, cle, original, seance_id, sport, titre, jour, debut_utc, fuseau, montre, distance_m, duree_s,
  duree_totale_s, denivele_m, fc_moyenne, fc_max, ignoree`;
const RESSENTI = `jour, moment, sortie_id, effort, fatigue, jambes, moral, digestion, douleur, douleur_zone,
  foulee_modifiee, malade, signe_alarme, remarque`;
const PRESENTE = "supprime_le IS NULL";

type SeanceEnBase = Omit<Seance, "blocs"> & { blocs: string };
const versSeance = (s: SeanceEnBase): Seance => ({ ...s, blocs: JSON.parse(s.blocs) as Bloc[] });

export async function seancesEntre(b: Base, de: Jour, a: Jour): Promise<Seance[]> {
  const l = await b.lire<SeanceEnBase>(
    `SELECT ${SEANCE} FROM seances WHERE ${PRESENTE} AND jour BETWEEN ? AND ? ORDER BY jour, debut_utc`,
    [de, a],
  );
  return l.map(versSeance);
}

export async function seance(b: Base, id: string): Promise<Seance | null> {
  const l = await b.lire<SeanceEnBase>(`SELECT ${SEANCE} FROM seances WHERE ${PRESENTE} AND id = ?`, [id]);
  return l[0] ? versSeance(l[0]) : null;
}

/** Heures occupées de l'agenda. Seuls le début et la fin sont connus de l'app. */
export const occupesEntre = (b: Base, de: number, a: number) =>
  b.lire<Occupe>(
    `SELECT debut_utc, fin_utc FROM creneaux_occupes WHERE ${PRESENTE} AND fin_utc > ? AND debut_utc < ? ORDER BY debut_utc`,
    [new Date(de).toISOString(), new Date(a).toISOString()],
  );

type SortieEnBase = Omit<Sortie, "ignoree"> & { ignoree: number };
const versSortie = (s: SortieEnBase): Sortie => ({ ...s, ignoree: s.ignoree === 1 });

export async function sorties(b: Base, limite = 200): Promise<Sortie[]> {
  const l = await b.lire<SortieEnBase>(
    `SELECT ${SORTIE} FROM sorties WHERE ${PRESENTE} ORDER BY debut_utc DESC LIMIT ?`,
    [limite],
  );
  return l.map(versSortie);
}

export async function sortie(b: Base, id: string): Promise<Sortie | null> {
  const l = await b.lire<SortieEnBase>(`SELECT ${SORTIE} FROM sorties WHERE ${PRESENTE} AND id = ?`, [id]);
  return l[0] ? versSortie(l[0]) : null;
}

export const mesures = async (b: Base, id: string): Promise<Mesures> => decoder(await b.courbes(id));

export async function indicateurs(b: Base, id: string): Promise<Partial<Analyse>> {
  const l = await b.lire<{ nom: string; valeur: string }>("SELECT nom, valeur FROM indicateurs WHERE sortie_id = ?", [
    id,
  ]);
  return Object.fromEntries(l.map((i) => [i.nom, JSON.parse(i.valeur) as number | Denivele | null]));
}

export const courses = (b: Base) => b.lire<Course>(`SELECT ${COURSE} FROM courses WHERE ${PRESENTE} ORDER BY jour`);

type RessentiEnBase = { [K in keyof Ressenti]: Ressenti[K] extends boolean | null ? number | null : Ressenti[K] };
const ouiNon = (v: number | null) => (v === null ? null : v === 1);
const versRessenti = (r: RessentiEnBase): Ressenti => ({
  ...r,
  foulee_modifiee: ouiNon(r.foulee_modifiee),
  malade: ouiNon(r.malade),
  signe_alarme: ouiNon(r.signe_alarme),
});

export async function ressentiMatin(b: Base, jour: Jour): Promise<Ressenti | null> {
  const l = await b.lire<RessentiEnBase>(
    `SELECT ${RESSENTI} FROM ressentis WHERE ${PRESENTE} AND moment = 'matin' AND jour = ?`,
    [jour],
  );
  return l[0] ? versRessenti(l[0]) : null;
}

export async function ressentiSortie(b: Base, id: string): Promise<Ressenti | null> {
  const l = await b.lire<RessentiEnBase>(`SELECT ${RESSENTI} FROM ressentis WHERE ${PRESENTE} AND sortie_id = ?`, [id]);
  return l[0] ? versRessenti(l[0]) : null;
}

/** Dernier ressenti donné, le matin ou après une sortie, depuis la veille. */
export async function dernierRessenti(b: Base, jour: Jour): Promise<Ressenti | null> {
  const l = await b.lire<RessentiEnBase>(
    `SELECT ${RESSENTI} FROM ressentis WHERE ${PRESENTE} AND jour BETWEEN ? AND ?
     ORDER BY jour DESC, modifie_le DESC LIMIT 1`,
    [ajouterJours(jour, -1), jour],
  );
  return l[0] ? versRessenti(l[0]) : null;
}

export const santeAvant = (b: Base, jour: Jour, jours = 40) =>
  b.lire<SanteJour>(
    `SELECT jour, sommeil_s, vfc_ms, fc_repos FROM sante_jours WHERE ${PRESENTE} AND jour BETWEEN ? AND ? ORDER BY jour`,
    [ajouterJours(jour, -jours), jour],
  );

export async function reglage<T>(b: Base, cle: string, defaut: T): Promise<T> {
  const l = await b.lire<{ valeur: string }>(`SELECT valeur FROM reglages WHERE ${PRESENTE} AND cle = ?`, [cle]);
  return l[0] ? (JSON.parse(l[0].valeur) as T) : defaut;
}
