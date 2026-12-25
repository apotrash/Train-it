/** Jour local au format AAAA-MM-JJ. L'ordre alphabétique est aussi l'ordre du temps. */
export type Jour = string;

const MS_JOUR = 86_400_000;
const versMs = (j: Jour) => Date.parse(`${j}T00:00:00Z`);

export const estJour = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && ajouterJours(s, 0) === s;

export function jourLocal(instant: Date, fuseau: string): Jour {
  // Le format suédois est AAAA-MM-JJ.
  return new Intl.DateTimeFormat("sv-SE", { timeZone: fuseau, dateStyle: "short" }).format(instant);
}

export function ajouterJours(j: Jour, n: number): Jour {
  const ms = versMs(j) + n * MS_JOUR;
  return Number.isNaN(ms) ? "" : new Date(ms).toISOString().slice(0, 10);
}

/** Nombre de jours de `a` à `b`, négatif si `b` est passé. */
export const joursEntre = (a: Jour, b: Jour): number => Math.round((versMs(b) - versMs(a)) / MS_JOUR);

/** Lundi de la semaine qui contient ce jour. */
export const lundi = (j: Jour): Jour => ajouterJours(j, -((new Date(versMs(j)).getUTCDay() + 6) % 7));
