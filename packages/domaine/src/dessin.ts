/** Dessin d'un parcours : étapes posées par la personne, reliées par les chemins ou en ligne droite. */
import { distance } from "./indicateurs.ts";
import type { Etape, Position } from "./types.ts";

export const DIFFICULTE_DEFAUT = 4;
export const ETAPES_MAX = 200;

const plusProche = (ligne: readonly Position[], p: Position, de: number, a: number): number => {
  let [rang, mieux] = [de, Number.POSITIVE_INFINITY];
  for (let i = de; i <= a; i++) {
    const d = distance(ligne[i]!.lat, ligne[i]!.lon, p.lat, p.lon);
    // Sur un aller-retour, le premier passage l'emporte : le suivant ira à l'étape d'après.
    if (d < mieux) [rang, mieux] = [i, d];
  }
  return rang;
};

/** Rang de chaque étape sur la ligne, toujours croissant. */
export function rangs(ligne: readonly Position[], etapes: readonly Position[]): number[] {
  const fin = ligne.length - 1;
  let precedent = 0;
  return etapes.map((e, i) => {
    if (i === 0) return 0;
    precedent = i === etapes.length - 1 ? fin : plusProche(ligne, e, precedent, fin);
    return precedent;
  });
}

/** Ajoute une étape là où la ligne est touchée, entre les deux étapes qui l'entourent. */
export function inserer(ligne: readonly Position[], etapes: readonly Etape[], p: Position): Etape[] {
  const rang = plusProche(ligne, p, 0, ligne.length - 1);
  const suivante = rangs(ligne, etapes).findIndex((r, i) => i > 0 && r >= rang);
  const i = suivante < 0 ? etapes.length - 1 : suivante;
  // Un tronçon droit coupé en deux reste droit des deux côtés.
  return etapes.toSpliced(i, 0, { ...p, droit: etapes[i]!.droit });
}

export const deplacer = (etapes: readonly Etape[], i: number, p: Position): Etape[] =>
  etapes.with(i, { ...p, droit: etapes[i]!.droit });

/** Rejoint le départ. Sans effet si le parcours y est déjà. */
export function boucler(etapes: readonly Etape[]): Etape[] {
  const [depart, arrivee] = [etapes[0], etapes.at(-1)];
  if (!depart || !arrivee || etapes.length < 2 || (depart.lat === arrivee.lat && depart.lon === arrivee.lon))
    return [...etapes];
  return [...etapes, { ...depart, droit: false }];
}
