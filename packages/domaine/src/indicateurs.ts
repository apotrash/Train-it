/**
 * Indicateurs d'une sortie. Chacun a une seule formule, numérotée :
 * changer une formule impose de changer son numéro, ce qui recalcule l'historique.
 */
import type { Mesures, Ressenti } from "./types.ts";

export const VERSIONS = {
  aberrants: 1,
  denivele: 1,
  allure_ajustee: 1,
  vitesse_ascensionnelle: 1,
  derive_cardiaque: 1,
} as const;
export type NomIndicateur = keyof typeof VERSIONS;

const FC_POSSIBLE = [30, 230] as const;
const VITESSE_MAX = 12; // m/s, au-delà de tout sprint humain
const LISSAGE_S = 15;
const SEUIL_MONTEE_M = 2;
const PAS_PENTE_M = 30;
const MONTEE_MIN_M = 50;
const PAUSE_S = 10;

/** Effort de 1 à 10 multiplié par la durée en minutes. */
export const chargeSeance = (effort: Ressenti["effort"], duree_s: number): number | null =>
  effort === null ? null : (effort * duree_s) / 60;

/** Marque les valeurs impossibles sans les effacer. Rend le nombre de points écartés. */
export function marquerAberrants(m: Mesures): number {
  let ecartes = 0;
  let dernier = -1;
  for (let i = 0; i < m.n; i++) {
    const fc = m.fc[i]!;
    let faux = fc < FC_POSSIBLE[0] || fc > FC_POSSIBLE[1];
    if (!Number.isNaN(m.lat[i]!)) {
      if (dernier >= 0) {
        const dt = Math.max(1, m.t[i]! - m.t[dernier]!);
        if (distance(m.lat[dernier]!, m.lon[dernier]!, m.lat[i]!, m.lon[i]!) / dt > VITESSE_MAX) faux = true;
        else dernier = i;
      } else dernier = i;
      // Après une minute de désaccord, c'est l'ancien repère qui était faux.
      if (faux && dernier >= 0 && dernier !== i && m.t[i]! - m.t[dernier]! > 60) dernier = i;
    }
    m.exclu[i] = faux ? 1 : 0;
    if (faux) ecartes++;
  }
  return ecartes;
}

/** Distance entre deux positions, en mètres. */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const x = (lon2 - lon1) * r * Math.cos(((lat1 + lat2) / 2) * r);
  return Math.hypot(x, (lat2 - lat1) * r) * 6_371_000;
}

/** Altitude moyennée sur une fenêtre glissante. NaN là où il n'y a aucune mesure autour. */
export function altitudeLissee(m: Mesures): Float32Array {
  const lisse = new Float32Array(m.n).fill(Number.NaN);
  let [debut, fin, somme, nombre] = [0, 0, 0, 0];
  const compte = (i: number, sens: 1 | -1) => {
    const a = m.alt[i]!;
    if (Number.isNaN(a)) return;
    somme += sens * a;
    nombre += sens;
  };
  for (let i = 0; i < m.n; i++) {
    while (fin < m.n && m.t[fin]! <= m.t[i]! + LISSAGE_S / 2) compte(fin++, 1);
    while (m.t[debut]! < m.t[i]! - LISSAGE_S / 2) compte(debut++, -1);
    if (nombre > 0) lisse[i] = somme / nombre;
  }
  return lisse;
}

type Pente = { de: number; a: number; delta: number };

/** Suite des montées et descentes. Une variation plus petite que `seuil` est du bruit. */
function pentes(alt: Float32Array, seuil: number): Pente[] {
  const liste: Pente[] = [];
  let [bas, haut, sens] = [-1, -1, 0];
  let origine = -1;
  const fermer = (fin: number) => {
    if (origine >= 0 && fin > origine) liste.push({ de: origine, a: fin, delta: alt[fin]! - alt[origine]! });
    origine = fin;
  };
  for (let i = 0; i < alt.length; i++) {
    const a = alt[i]!;
    if (Number.isNaN(a)) continue;
    if (bas < 0) {
      bas = haut = origine = i;
      continue;
    }
    if (sens <= 0 && a < alt[bas]!) bas = i;
    if (sens >= 0 && a > alt[haut]!) haut = i;
    if (sens <= 0 && a - alt[bas]! >= seuil) {
      fermer(bas);
      sens = 1;
      haut = i;
    } else if (sens >= 0 && alt[haut]! - a >= seuil) {
      fermer(haut);
      sens = -1;
      bas = i;
    }
  }
  if (sens !== 0) fermer(sens > 0 ? haut : bas);
  return liste;
}

export type Denivele = { positif_m: number; negatif_m: number };

export function denivele(m: Mesures, lisse = altitudeLissee(m)): Denivele | null {
  if (lisse.every(Number.isNaN)) return null;
  const d: Denivele = { positif_m: 0, negatif_m: 0 };
  for (const p of pentes(lisse, SEUIL_MONTEE_M)) {
    if (p.delta > 0) d.positif_m += p.delta;
    else d.negatif_m -= p.delta;
  }
  return d;
}

/**
 * Coût énergétique de la course selon la pente (Minetti et al., 2002), en J/kg/m.
 * Mesuré de -45 à +45 % : au-delà, la pente est ramenée à cette limite.
 */
export function coutPente(pente: number): number {
  const i = Math.max(-0.45, Math.min(0.45, pente));
  return ((((155.4 * i - 30.4) * i - 43.3) * i + 46.3) * i + 19.5) * i + 3.6;
}

type Tranche = { duree_s: number; distance_m: number; ajustee_m: number; fc: number; fin_s: number };

/** Découpe la sortie en tranches d'environ 30 m, hors pauses, avec leur distance ramenée au plat. */
function tranches(m: Mesures, lisse: Float32Array): Tranche[] {
  const liste: Tranche[] = [];
  let de = -1;
  let precedent = -1;
  let [mouvement, sommeFc, dureeFc] = [0, 0, 0];
  for (let i = 0; i < m.n; i++) {
    if (m.exclu[i] || Number.isNaN(m.dist[i]!) || Number.isNaN(lisse[i]!)) continue;
    if (de < 0) {
      de = precedent = i;
      continue;
    }
    const dt = m.t[i]! - m.t[precedent]!;
    if (dt <= PAUSE_S && m.dist[i]! > m.dist[precedent]!) {
      mouvement += dt;
      if (!Number.isNaN(m.fc[i]!)) {
        sommeFc += m.fc[i]! * dt;
        dureeFc += dt;
      }
    }
    precedent = i;
    const d = m.dist[i]! - m.dist[de]!;
    if (d < PAS_PENTE_M) continue;
    if (mouvement > 0) {
      const facteur = coutPente((lisse[i]! - lisse[de]!) / d) / coutPente(0);
      const fc = dureeFc > 0 ? sommeFc / dureeFc : Number.NaN;
      liste.push({ duree_s: mouvement, distance_m: d, ajustee_m: d * facteur, fc, fin_s: m.t[i]! });
    }
    de = i;
    mouvement = sommeFc = dureeFc = 0;
  }
  return liste;
}

/** Allure équivalente sur le plat, en secondes par kilomètre. */
export function allureAjustee(m: Mesures, lisse = altitudeLissee(m)): number | null {
  let [duree, ajustee] = [0, 0];
  for (const t of tranches(m, lisse)) {
    duree += t.duree_s;
    ajustee += t.ajustee_m;
  }
  return ajustee >= 500 ? (duree / ajustee) * 1000 : null;
}

/** Mètres montés par heure, sur les montées d'au moins 50 m seulement. */
export function vitesseAscensionnelle(m: Mesures, lisse = altitudeLissee(m)): number | null {
  let [gain, duree] = [0, 0];
  // Une bosse de moins de 10 m ne coupe pas une montée en deux.
  for (const p of pentes(lisse, 10)) {
    if (p.delta < MONTEE_MIN_M) continue;
    gain += p.delta;
    duree += m.t[p.a]! - m.t[p.de]!;
  }
  return duree > 0 ? (gain / duree) * 3600 : null;
}

/**
 * Baisse du rapport vitesse ajustée sur FC entre les deux moitiés, en pour cent.
 * N'a de sens que sur une sortie facile de 45 minutes ou plus : l'appelant dit si elle était facile.
 */
export function deriveCardiaque(m: Mesures, facile: boolean, lisse = altitudeLissee(m)): number | null {
  const liste = tranches(m, lisse).filter((t) => !Number.isNaN(t.fc));
  const total = liste.reduce((s, t) => s + t.duree_s, 0);
  if (!facile || total < 45 * 60) return null;
  const moities = [
    { duree: 0, ajustee: 0, battements: 0 },
    { duree: 0, ajustee: 0, battements: 0 },
  ];
  let ecoule = 0;
  for (const t of liste) {
    const p = moities[ecoule < total / 2 ? 0 : 1]!;
    p.duree += t.duree_s;
    p.ajustee += t.ajustee_m;
    p.battements += t.fc * t.duree_s;
    ecoule += t.duree_s;
  }
  const [a, b] = moities.map((p) => p.ajustee / p.battements) as [number, number];
  return (1 - b / a) * 100;
}

/** Des limites se suivent en montant et restent sous la FC maximale, si elle est connue. */
export const zonesValides = (limites: readonly number[], fcMax: number | null): boolean =>
  limites.every((l, i) => (i === 0 || l > limites[i - 1]!) && (fcMax === null || l < fcMax));

/** Temps passé dans chaque zone, en secondes. `limites` : bornes hautes croissantes, sauf la dernière zone. */
export function tempsParZone(m: Mesures, limites: readonly number[]): number[] | null {
  const zones = new Array<number>(limites.length + 1).fill(0);
  let mesure = false;
  for (let i = 1; i < m.n; i++) {
    const dt = m.t[i]! - m.t[i - 1]!;
    const fc = m.fc[i]!;
    if (m.exclu[i] || Number.isNaN(fc) || dt > PAUSE_S) continue;
    const z = limites.findIndex((l) => fc < l);
    zones[z < 0 ? limites.length : z]! += dt;
    mesure = true;
  }
  return mesure ? zones : null;
}

export type Analyse = {
  aberrants: number;
  denivele: Denivele | null;
  allure_ajustee: number | null;
  vitesse_ascensionnelle: number | null;
  derive_cardiaque: number | null;
};

/** Tout ce qui se calcule une fois, à l'import. Marque aussi les points aberrants dans `m`. */
export function analyser(m: Mesures, facile: boolean): Analyse {
  const aberrants = marquerAberrants(m);
  const lisse = altitudeLissee(m);
  return {
    aberrants,
    denivele: denivele(m, lisse),
    allure_ajustee: allureAjustee(m, lisse),
    vitesse_ascensionnelle: vitesseAscensionnelle(m, lisse),
    derive_cardiaque: deriveCardiaque(m, facile, lisse),
  };
}
