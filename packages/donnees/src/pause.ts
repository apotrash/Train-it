/** Mettre le plan en pause et le reprendre. */
import { enPause, type Jour, type Pause, type RaisonPause } from "@train-it/domaine";
import { reglerTout } from "./actions.ts";
import type { Base, Operation } from "./base.ts";
import * as lire from "./lectures.ts";

const CLE = "plan.pauses";
export const pauses = (b: Base) => lire.reglage<Pause[]>(b, CLE, []);

/** Retire les séances à venir : pendant une pause, rien n'est prévu ni compté comme manqué. */
export async function mettreEnPause(b: Base, jour: Jour, raison: RaisonPause): Promise<void> {
  const connues = await pauses(b);
  if (enPause(connues)) return;
  const l = await b.lire<{ id: string }>(
    "SELECT id FROM seances WHERE supprime_le IS NULL AND etat = 'prevue' AND jour >= ?",
    [jour],
  );
  const retirees = l.map((s) => s.id);
  // La pause d'abord : si la suite échoue, les séances restent visibles et le geste peut être annulé.
  await reglerTout(b, { [CLE]: [...connues, { debut: jour, reprise: null, raison, retirees }] });
  await b.ecrire(retirees.map((id): Operation => ({ action: "supprimer", table: "seances", id })));
}

/** Les séances retirées ne reviennent pas : une semaine adaptée à l'arrêt se propose à la place. */
export async function reprendre(b: Base, jour: Jour): Promise<void> {
  const connues = await pauses(b);
  await reglerTout(b, { [CLE]: connues.map((p) => (p.reprise === null ? { ...p, reprise: jour } : p)) });
}

/** Geste fait par erreur : tout revient comme avant. */
export async function annulerPause(b: Base): Promise<void> {
  const connues = await pauses(b);
  const p = enPause(connues);
  if (!p) return;
  await b.ecrire(p.retirees.map((id): Operation => ({ action: "retablir", table: "seances", id })));
  await reglerTout(b, { [CLE]: connues.filter((x) => x !== p) });
}
