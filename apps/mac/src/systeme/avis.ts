/** Surveille ce qui mérite une notification. Les limites (nombre, heures, doublons) sont tenues par Rust. */
import { allegementsDuJour, resumeALire, seancesBloquees } from "@train-it/donnees";
import { useEffect } from "react";
import { avisAllegee, avisBloquee, avisResume } from "../textes.ts";
import { moment } from "./moment.ts";
import { avis, base, surModification } from "./pont.ts";

const APRES_MODIFICATION_MS = 3000;
/** Le dimanche soir, une fois les sorties faites. Le lundi, en dernier rappel. */
const HEURE_RESUME = 17;
const REGULIER_MS = 15 * 60_000;

async function verifier() {
  if (!(await avis.actifs())) return;
  const m = moment();
  const [bloquees, allegees] = await Promise.all([seancesBloquees(base, m), allegementsDuJour(base, m.jour)]);
  const vu = document.hasFocus();
  // L'une après l'autre : la plus proche d'abord, car le nombre du jour est limité.
  for (const a of allegees) await avis.envoyer(avisAllegee(a.id, a.seance, a.motifs), vu);
  for (const b of bloquees) await avis.envoyer(avisBloquee(b), vu);
  if (new Date(m.maintenant).getHours() >= HEURE_RESUME) {
    const r = await resumeALire(base, m.jour);
    if (r) await avis.envoyer(avisResume(r.semaine), vu);
  }
}

export function useAvis(pret: boolean) {
  useEffect(() => {
    if (!pret) return;
    const lancer = () => void verifier().catch(console.error);
    let attente: ReturnType<typeof setTimeout> | undefined;
    const plusTard = () => {
      clearTimeout(attente);
      attente = setTimeout(lancer, APRES_MODIFICATION_MS);
    };
    plusTard();
    const reguliere = setInterval(lancer, REGULIER_MS);
    const arreter = surModification(plusTard);
    return () => {
      clearTimeout(attente);
      clearInterval(reguliere);
      void arreter.then((f) => f());
    };
  }, [pret]);
}
