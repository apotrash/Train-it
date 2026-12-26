/** Pause du plan, puis retour par paliers d'une semaine. */
import { A_PIED } from "./plan.ts";
import { repere } from "./reperes.ts";
import { ajouterJours, type Jour, joursEntre, lundi } from "./temps.ts";
import type { Seance, Sortie } from "./types.ts";

export type RaisonPause = "maladie" | "blessure" | "vacances" | "autre";
export type Pause = {
  debut: Jour;
  /** Jour où la personne reprend le plan, ou `null` tant que la pause dure. */
  reprise: Jour | null;
  raison: RaisonPause;
  /** Séances retirées en se mettant en pause, pour pouvoir revenir en arrière le jour même. */
  retirees: string[];
};

export const enPause = (pauses: readonly Pause[]): Pause | null => pauses.find((p) => p.reprise === null) ?? null;

export type Palier = { facteur: number; rang: number; total: number; jours: number };

/** Volume de chaque semaine de reprise. Une maladie ou une blessure compte comme une pause plus longue. */
function facteurs(jours: number, raison: RaisonPause): number[] {
  const [petit, moyen] = [repere("reprise_premier_facteur"), repere("reprise_dernier_facteur")];
  const paliers = [[], [moyen], [petit, moyen], [petit, petit, moyen]];
  const seuils = [repere("reprise_sans_palier_j"), repere("reprise_courte_j"), repere("reprise_longue_j")];
  const duree = seuils.filter((s) => jours > s).length;
  const corps = raison === "maladie" || raison === "blessure" ? 1 : 0;
  return paliers[Math.min(paliers.length - 1, duree + corps)]!;
}

/** Palier de cette semaine, ou `null` si le plan est revenu à son volume ordinaire. */
export function palierDeReprise(semaine: Jour, pauses: readonly Pause[]): Palier | null {
  const actifs = pauses.flatMap((p): Palier[] => {
    if (p.reprise === null) return [];
    const premiere = lundi(p.reprise);
    if (semaine < premiere) return [];
    const jours = Math.max(1, joursEntre(p.debut, p.reprise));
    const f = facteurs(jours, p.raison);
    // Reprendre un jeudi ou plus tard laisse trop peu de jours : cette semaine-là ne compte pas comme un palier.
    const depart = joursEntre(premiere, p.reprise) >= 3 ? ajouterJours(premiere, 7) : premiere;
    const rang = Math.max(0, joursEntre(depart, semaine) / 7);
    return rang < f.length ? [{ facteur: f[rang]!, rang: rang + 1, total: f.length, jours }] : [];
  });
  return actifs.sort((a, b) => a.facteur - b.facteur)[0] ?? null;
}

export type Arret = { debut: Jour; jours: number; manquees: number };

/**
 * Arrêt que personne n'a déclaré : des séances manquées, sans aucune sortie depuis.
 * Rend `null` tant qu'il ne dépasse pas la durée qui se reprend sans palier.
 */
export function arretConstate(
  seances: readonly Pick<Seance, "jour" | "etat" | "type">[],
  sorties: readonly Pick<Sortie, "jour" | "sport" | "ignoree">[],
  pauses: readonly Pause[],
  jour: Jour,
): Arret | null {
  if (enPause(pauses)) return null;
  const actifs = [
    ...sorties.filter((s) => !s.ignoree && A_PIED.includes(s.sport)).map((s) => s.jour),
    ...seances.filter((s) => s.etat === "faite").map((s) => s.jour),
  ];
  // Le jour de la reprise compte : une séance manquée ce jour-là ouvre un nouvel arrêt.
  const reprises = pauses.map((p) => ajouterJours(p.reprise!, -1));
  const dernier =
    [...actifs, ...reprises]
      .filter((j) => j <= jour)
      .sort()
      .at(-1) ?? "";
  const manquees = seances
    .filter((s) => s.etat === "manquee" && s.type !== "renforcement" && s.jour > dernier && s.jour < jour)
    .map((s) => s.jour)
    .sort();
  const debut = manquees[0];
  if (!debut) return null;
  const jours = joursEntre(debut, jour);
  return jours > repere("reprise_sans_palier_j") ? { debut, jours, manquees: manquees.length } : null;
}
