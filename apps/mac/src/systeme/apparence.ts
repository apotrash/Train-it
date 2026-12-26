/** Clair, sombre, ou comme le Mac. Les couleurs suivent `color-scheme` dans variables.css. */
import { lire, regler } from "@train-it/donnees";
import { useEffect } from "react";
import { type Apparence, base, systeme } from "./pont.ts";
import { useRequete } from "./requetes.ts";

const CLE = "affichage.apparence";
const COULEURS: Record<Apparence, string> = { mac: "", clair: "light", sombre: "dark" };

export function useApparence(): Apparence | null {
  const r = useRequete("apparence", () => lire.reglage<Apparence>(base, CLE, "mac"));
  const choix = r.etat === "pret" ? r.donnees : null;
  useEffect(() => {
    if (choix === null) return;
    document.documentElement.style.colorScheme = COULEURS[choix];
    void systeme.apparence(choix);
  }, [choix]);
  return choix;
}

export const choisirApparence = (choix: Apparence) => regler(base, CLE, choix);
