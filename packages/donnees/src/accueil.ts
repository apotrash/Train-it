/** Première ouverture : où la personne en est, d'une ouverture à l'autre. */
import { regler } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

const CLE = "accueil.etape";
const FINI = "fini";

/** Étape à reprendre, ou `null` si la première ouverture est finie ou inutile. */
export async function etapeAccueil(b: Base): Promise<number | null> {
  const etape = await lire.reglage<number | typeof FINI | null>(b, CLE, null);
  if (etape !== null) return etape === FINI ? null : etape;
  // Une base qui a déjà servi, avant l'arrivée de ces étapes par exemple, n'y repasse pas.
  const [x] = await b.lire<{ servie: number }>(
    `SELECT EXISTS (SELECT 1 FROM seances) OR EXISTS (SELECT 1 FROM sorties) OR EXISTS (SELECT 1 FROM courses)
       OR EXISTS (SELECT 1 FROM reglages WHERE cle = 'plan.cadre') AS servie`,
  );
  return x?.servie ? null : 0;
}

export const allerAEtape = (b: Base, etape: number) => regler(b, CLE, etape);
export const finirAccueil = (b: Base) => regler(b, CLE, FINI);
