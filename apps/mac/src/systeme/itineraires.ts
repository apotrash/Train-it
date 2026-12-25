/** Suivi du moteur de tracé et de ses cartes. Un téléchargement continue même si l'écran change. */
import { useCallback, useEffect, useState } from "react";
import { type EtatItineraires, itineraires } from "./pont.ts";

const ENTRE_LECTURES_MS = 500;

export function useItineraires() {
  const [etat, setEtat] = useState<EtatItineraires | null>(null);
  const relire = useCallback(() => itineraires.etat().then(setEtat), []);
  const occupe = etat?.en_cours != null;

  useEffect(() => {
    void relire().catch(console.error);
    if (!occupe) return;
    const minuterie = setInterval(() => void relire().catch(console.error), ENTRE_LECTURES_MS);
    return () => clearInterval(minuterie);
  }, [relire, occupe]);

  const telecharger = async (zones: readonly string[]) => {
    const fin = itineraires.telecharger(zones);
    // La demande est partie : la première lecture montre l'avancement et lance le suivi.
    void relire().catch(console.error);
    try {
      await fin;
    } finally {
      await relire();
    }
  };
  const supprimer = (zone: string) => itineraires.supprimerZone(zone).then(relire);
  return { etat, telecharger, supprimer };
}
