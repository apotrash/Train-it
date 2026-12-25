/** Enregistre les ressentis que Claude a déposés. Les propositions, elles, attendent la personne. */
import { enregistrerDepose } from "@train-it/donnees";
import { useEffect } from "react";
import { jourActuel } from "./moment.ts";
import { base, claude, surModification } from "./pont.ts";

async function recevoir() {
  for (const d of await claude.depots()) {
    if (d.type !== "ressenti") continue;
    await enregistrerDepose(base, jourActuel(), d);
    await claude.retirer(d.id);
  }
}

export function useDepots(pret: boolean) {
  useEffect(() => {
    if (!pret) return;
    // Enregistrer modifie les données, ce qui relance la réception : une seule à la fois.
    let suite = Promise.resolve();
    const lancer = () => {
      suite = suite.then(recevoir).catch(console.error);
    };
    lancer();
    const arreter = surModification(lancer);
    return () => void arreter.then((f) => f());
  }, [pret]);
}
