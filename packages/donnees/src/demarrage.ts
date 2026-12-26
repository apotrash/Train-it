/** Lecture et gestes de la carte « Pour bien démarrer ». */
import { ajouterJours, type CarteDepart, carteDepart, type Jour, type SuiviDepart } from "@train-it/domaine";
import { regler } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

const CLE = "accueil.cartes";
const RIEN: SuiviDepart = { ecartees: [], reportees: {} };
const suiviDepart = (b: Base) => lire.reglage(b, CLE, RIEN);

export async function carteDuJour(b: Base, jour: Jour, agenda_absent: boolean): Promise<CarteDepart | null> {
  const depart = await lire.reglage<Jour | null>(b, "plan.depart", null);
  if (depart === null) return null;
  const fin = ajouterJours(jour, 30);
  const [seances, sorties, ressentis, suivi] = await Promise.all([
    lire.seancesEntre(b, depart, fin),
    lire.sorties(b),
    lire.ressentisEntre(b, depart, fin),
    suiviDepart(b),
  ]);
  return carteDepart({
    jour,
    depart,
    seances,
    sorties: sorties.filter((s) => s.jour >= depart && !s.ignoree).map((s) => s.jour),
    ressentis,
    agenda_absent,
    suivi,
  });
}

export async function reporterCarte(b: Base, carte: CarteDepart, jour: Jour): Promise<void> {
  const s = await suiviDepart(b);
  await regler(b, CLE, { ...s, reportees: { ...s.reportees, [carte]: jour } });
}
export async function ecarterCarte(b: Base, carte: CarteDepart): Promise<void> {
  const s = await suiviDepart(b);
  await regler(b, CLE, { ...s, ecartees: [...new Set([...s.ecartees, carte])] });
}
