/** Résumé du dimanche et suivi des douleurs. */
import { ajouterJours, douleursParZone, type Jour, joursEntre, lundi, totalEntre, vigilances } from "@train-it/domaine";
import { regler } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

const VU = "resume.vu";
const SUIVI_J = 28;
const SORTIES = 400;

/** Semaine à résumer : le dimanche celle qui finit, le lundi celle d'hier. Les autres jours, `null`. */
export function semaineAResumer(jour: Jour): Jour | null {
  const rang = joursEntre(lundi(jour), jour);
  if (rang === 6) return lundi(jour);
  return rang === 0 ? ajouterJours(jour, -7) : null;
}

export async function resumeSemaine(b: Base, semaine: Jour, jour: Jour) {
  const fin = ajouterJours(semaine, 6);
  const [sorties, ressentis, seances, suite] = await Promise.all([
    lire.sorties(b, SORTIES),
    lire.ressentisEntre(b, ajouterJours(fin, -SUIVI_J), fin),
    lire.seancesEntre(b, semaine, fin),
    lire.seancesEntre(b, ajouterJours(semaine, 7), ajouterJours(semaine, 13)),
  ]);
  // Le dimanche matin, la journée n'est pas finie : une séance encore prévue n'est pas manquée.
  const comptees = seances.filter((s) => s.etat !== "annulee" && (s.etat !== "prevue" || s.jour < jour));
  return {
    semaine,
    total: totalEntre(sorties, semaine, fin),
    precedente: totalEntre(sorties, ajouterJours(semaine, -7), ajouterJours(semaine, -1)),
    faites: comptees.filter((s) => s.etat === "faite").length,
    comptees: comptees.length,
    restantes: seances.filter((s) => s.etat === "prevue" && s.jour >= jour),
    suite: suite.filter((s) => s.etat === "prevue" || s.etat === "faite"),
    /** Un seul point : une liste d'alertes ne se lit plus. */
    attention: vigilances(sorties, ressentis, fin)[0] ?? null,
  };
}
export type Resume = Awaited<ReturnType<typeof resumeSemaine>>;

/** Résumé qui attend d'être lu, ou `null`. Sans séance ni sortie, il n'y a rien à résumer. */
export async function resumeALire(b: Base, jour: Jour): Promise<Resume | null> {
  const semaine = semaineAResumer(jour);
  if (!semaine || (await lire.reglage<Jour | null>(b, VU, null)) === semaine) return null;
  const r = await resumeSemaine(b, semaine, jour);
  return r.comptees + r.total.sorties + r.restantes.length > 0 ? r : null;
}
export const resumeLu = (b: Base, semaine: Jour) => regler(b, VU, semaine);

export async function prevention(b: Base, jour: Jour) {
  const debut = ajouterJours(jour, 1 - SUIVI_J);
  const [sorties, ressentis] = await Promise.all([lire.sorties(b, SORTIES), lire.ressentisEntre(b, debut, jour)]);
  return {
    zones: douleursParZone(ressentis, debut),
    vigilances: vigilances(sorties, ressentis, jour),
    ressentis: ressentis.length,
    /** Quatre périodes de sept jours, de la plus ancienne à celle qui finit aujourd'hui. */
    semaines: [3, 2, 1, 0].map((n) => {
      const de = ajouterJours(jour, -7 * n - 6);
      return { id: de, fin: ajouterJours(de, 6), ...totalEntre(sorties, de, ajouterJours(de, 6)) };
    }),
  };
}
