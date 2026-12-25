/** Poids saisi et glucides essayés, d'où viennent les consignes de nutrition. */
import { A_PIED, ajouterJours, type Essai, type Jour, palierGlucides, repere, tendancePoids } from "@train-it/domaine";
import { regler } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";
import type { Moment } from "./semaine.ts";

const CLE = "nutrition.glucides";
/** Grammes pris pendant chaque sortie, rangés par sortie. */
const glucidesPris = (b: Base) => lire.reglage<Record<string, number>>(b, CLE, {});
export const glucidesDe = async (b: Base, sortie: string): Promise<number | null> =>
  (await glucidesPris(b))[sortie] ?? null;

export async function noterGlucides(b: Base, sortie: string, grammes: number | null): Promise<void> {
  const { [sortie]: ancien, ...autres } = await glucidesPris(b);
  if ((ancien ?? null) === grammes) return;
  await regler(b, CLE, grammes === null ? autres : { ...autres, [sortie]: grammes });
}

type Pesee = { id: string; jour: Jour; poids_kg: number };
export const pesees = (b: Base, jour: Jour, jours: number) =>
  b.lire<Pesee>(
    `SELECT id, jour, poids_kg FROM pesees WHERE supprime_le IS NULL AND jour BETWEEN ? AND ?
     ORDER BY jour DESC, instant_utc DESC`,
    [ajouterJours(jour, -jours), jour],
  );

/** Moyenne récente, sinon dernière pesée, ou `null` si elle est trop ancienne pour servir. */
export async function poidsActuel(b: Base, jour: Jour): Promise<{ kg: number; jour: Jour; moyenne: boolean } | null> {
  const l = await pesees(b, jour, repere("poids_valable_j"));
  if (!l[0]) return null;
  const moyenne = tendancePoids(
    l.map((p) => ({ jour: p.jour, valeur: p.poids_kg })),
    jour,
  );
  return { kg: moyenne ?? l[0].poids_kg, jour: l[0].jour, moyenne: moyenne !== null };
}

/** Une seconde saisie le même jour corrige la première. */
export async function noterPoids(b: Base, m: Moment, kg: number): Promise<void> {
  if (!(kg >= 30 && kg <= 250)) throw { code: "poids_invalide" };
  const [deja] = await b.lire<{ id: string }>(
    "SELECT id FROM pesees WHERE supprime_le IS NULL AND jour = ? AND mesure_par = 'saisie'",
    [m.jour],
  );
  const instant_utc = new Date(m.maintenant).toISOString();
  await b.ecrire([
    {
      action: "enregistrer",
      table: "pesees",
      ...(deja && { id: deja.id }),
      champs: { jour: m.jour, instant_utc, fuseau: m.fuseau, poids_kg: kg, mesure_par: "saisie" },
    },
  ]);
}

async function essais(b: Base): Promise<Essai[]> {
  const pris = await glucidesPris(b);
  const ids = Object.keys(pris);
  if (ids.length === 0) return [];
  const l = await b.lire<{ id: string; jour: Jour; duree_s: number; digestion: number | null }>(
    `SELECT s.id, s.jour, s.duree_s, r.digestion FROM sorties s
     LEFT JOIN ressentis r ON r.sortie_id = s.id AND r.supprime_le IS NULL
     WHERE s.supprime_le IS NULL AND s.ignoree = 0 AND s.sport IN (${A_PIED.map(() => "?").join(", ")})
       AND s.id IN (${ids.map(() => "?").join(", ")})`,
    [...A_PIED, ...ids],
  );
  // Sur une sortie courte, un seul gel ferait croire à un gros débit par heure.
  return l
    .filter((s) => s.duree_s >= repere("nutrition_longue_min") * 60)
    .map((s) => ({ jour: s.jour, g_h: (pris[s.id]! * 3600) / s.duree_s, digestion: s.digestion }));
}

export async function reperesNutrition(b: Base, jour: Jour) {
  const [poids, l, profil] = await Promise.all([
    poidsActuel(b, jour),
    essais(b),
    lire.reglage<{ allergies?: string | null; regime?: string | null; traitements?: string | null }>(b, "profil", {}),
  ]);
  return {
    poids,
    palier: palierGlucides(l),
    allergies: profil.allergies ?? null,
    regime: profil.regime ?? null,
    traitements: profil.traitements ?? null,
  };
}
