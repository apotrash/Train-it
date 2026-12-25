/** Heures libres d'une journée. Tout est en millisecondes universelles ; le fuseau ne sert qu'à lire l'heure locale. */
import type { Jour } from "./temps.ts";

/** Ce que la personne accepte. Les jours commencent au lundi, les heures sont en minutes depuis minuit. */
export type Cadre = {
  jours: boolean[];
  debut_min: number;
  fin_min: number;
  /** Trajet et préparation avant, puis trajet et douche après. */
  avant_min: number;
  apres_min: number;
  duree_max_semaine_min: number;
  moment: "matin" | "midi" | "soir";
  sorties: number;
};
export type Occupe = { debut_utc: string; fin_utc: string };
export type Fenetre = { debut: number; fin: number };

const MIN = 60_000;
const PAS = 5 * MIN;

function decalage(ms: number, fuseau: string): number {
  // Le format suédois donne AAAA-MM-JJ HH:MM:SS, relu ici comme si c'était du temps universel.
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: fuseau, dateStyle: "short", timeStyle: "medium" }).format(
    ms,
  );
  return Date.parse(`${local.replace(" ", "T")}Z`) - Math.floor(ms / 1000) * 1000;
}

/** Instant universel d'une heure locale, changements d'heure compris. */
export function instantLocal(jour: Jour, minutes: number, fuseau: string): number {
  const vise = Date.parse(`${jour}T00:00:00Z`) + minutes * MIN;
  const essai = vise - decalage(vise, fuseau);
  return vise - decalage(essai, fuseau);
}

/** Créneaux libres du jour, à partir de `maintenant`. */
export function fenetresLibres(
  jour: Jour,
  cadre: Cadre,
  occupes: readonly Occupe[],
  fuseau: string,
  maintenant: number,
): Fenetre[] {
  const debut = Math.max(instantLocal(jour, cadre.debut_min, fuseau), maintenant);
  const fin = instantLocal(jour, cadre.fin_min, fuseau);
  const pris = occupes
    .map((o) => ({ debut: Date.parse(o.debut_utc), fin: Date.parse(o.fin_utc) }))
    .filter((o) => o.fin > debut && o.debut < fin)
    .sort((a, b) => a.debut - b.debut);
  const libres: Fenetre[] = [];
  let curseur = debut;
  for (const o of pris) {
    if (o.debut > curseur) libres.push({ debut: curseur, fin: o.debut });
    curseur = Math.max(curseur, o.fin);
  }
  if (curseur < fin) libres.push({ debut: curseur, fin });
  return libres;
}

/** Départ possible le plus proche de l'heure voulue, ou `null` si la séance ne tient nulle part. */
export function placer(fenetres: readonly Fenetre[], duree_s: number, cadre: Cadre, voulu: number): number | null {
  let choix: number | null = null;
  for (const f of fenetres) {
    const tot = Math.ceil((f.debut + cadre.avant_min * MIN) / PAS) * PAS;
    const tard = Math.floor((f.fin - cadre.apres_min * MIN - duree_s * 1000) / PAS) * PAS;
    if (tard < tot) continue;
    const debut = Math.min(Math.max(voulu, tot), tard);
    if (choix === null || Math.abs(debut - voulu) < Math.abs(choix - voulu)) choix = debut;
  }
  return choix;
}

/** Vrai si un rendez-vous empiète sur la séance, trajet et douche compris. */
export function empiete(debut_utc: string, duree_s: number, cadre: Cadre, occupes: readonly Occupe[]): boolean {
  const debut = Date.parse(debut_utc) - cadre.avant_min * MIN;
  const fin = Date.parse(debut_utc) + duree_s * 1000 + cadre.apres_min * MIN;
  return occupes.some((o) => Date.parse(o.debut_utc) < fin && Date.parse(o.fin_utc) > debut);
}
