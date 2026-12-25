/** Affiche d'abord ce qui est connu, puis relit la base après chaque modification. */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { surModification } from "./pont.ts";

export type Requete<T> = { etat: "chargement" } | { etat: "erreur"; erreur: unknown } | { etat: "pret"; donnees: T };
type Entree = { valeur: Requete<unknown>; lire: () => Promise<unknown>; abonnes: Set<() => void>; tour: number };

const CHARGEMENT = { etat: "chargement" } as const;
const entrees = new Map<string, Entree>();

function relire(e: Entree) {
  const tour = ++e.tour;
  const poser = (v: Requete<unknown>) => {
    // Une réponse lente ne doit pas écraser une réponse plus récente.
    if (tour !== e.tour) return;
    e.valeur = v;
    for (const f of e.abonnes) f();
  };
  e.lire().then(
    (donnees) => poser({ etat: "pret", donnees }),
    (erreur) => poser({ etat: "erreur", erreur }),
  );
}

export function relireTout() {
  for (const [cle, e] of entrees) {
    if (e.abonnes.size > 0) relire(e);
    else entrees.delete(cle);
  }
}
void surModification(relireTout);

/** `cle` identifie la lecture : elle doit contenir tout ce dont `lire` dépend. */
export function useRequete<T>(cle: string, lire: () => Promise<T>): Requete<T> {
  let e = entrees.get(cle);
  if (!e) {
    e = { valeur: CHARGEMENT, lire, abonnes: new Set(), tour: 0 };
    entrees.set(cle, e);
  }
  const entree = e;
  const abonner = useCallback(
    (f: () => void) => {
      entree.abonnes.add(f);
      return () => entree.abonnes.delete(f);
    },
    [entree],
  );
  useEffect(() => {
    entrees.set(cle, entree);
    relire(entree);
  }, [cle, entree]);
  return useSyncExternalStore(abonner, () => entree.valeur) as Requete<T>;
}
