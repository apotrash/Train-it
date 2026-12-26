import type { Jour } from "./temps.ts";

/** Unités fixes partout : mètres, secondes, kilogrammes. L'affichage seul convertit. */

export type TypeSeance = "endurance" | "longue" | "cotes" | "seuil" | "marche" | "descente" | "renforcement";
export type EtatSeance = "prevue" | "faite" | "manquee" | "annulee";

/** Fourchette visée : battements par minute, ou secondes par kilomètre de la plus rapide à la plus lente. */
export type Cible = { sur: "fc" | "allure"; de: number; a: number };

/** Effort de 1 à 10. Un bloc répété indique `fois` et sa récupération. */
export type Bloc = {
  nom: "echauffement" | "effort" | "facile" | "retour" | "renforcement";
  duree_s: number;
  effort: [number, number];
  fois?: number;
  recup_s?: number;
  cible?: Cible;
};

export type Seance = {
  id: string;
  jour: Jour;
  debut_utc: string | null;
  type: TypeSeance;
  titre: string;
  duree_s: number;
  distance_m: number | null;
  denivele_m: number | null;
  blocs: Bloc[];
  etat: EtatSeance;
  /** `calcul` : proposée par Train-it et jamais retouchée. Elle seule peut être remplacée. */
  origine: "saisie" | "calcul";
};

export type Sport = "course" | "trail" | "randonnee" | "velo" | "renforcement" | "autre";

export type Sortie = {
  id: string;
  cle: string;
  original: string | null;
  seance_id: string | null;
  sport: Sport;
  titre: string | null;
  jour: Jour;
  debut_utc: string;
  fuseau: string;
  montre: string | null;
  distance_m: number | null;
  duree_s: number;
  duree_totale_s: number | null;
  denivele_m: number | null;
  fc_moyenne: number | null;
  fc_max: number | null;
  ignoree: boolean;
};

export type Course = {
  id: string;
  nom: string;
  jour: Jour;
  role: "principale" | "etape";
  lieu: string | null;
  heure_depart: string | null;
  distance_m: number | null;
  denivele_m: number | null;
  temps_max_s: number | null;
  objectif: string | null;
  site: string | null;
  passages: Passage[];
  materiel: string[];
  inscription_debut: Jour | null;
  inscription_fin: Jour | null;
  /** Tel que publié, avec sa monnaie. */
  prix: string | null;
  /** Empreinte du fichier GPX rangé avec les originaux. */
  trace: string | null;
  sources: Partial<Record<ChampCourse, Source>>;
  rappels_faits: NatureRappel[];
  relue_le: string | null;
  relecture_reussie: boolean | null;
  changements: Changement[];
};

/** `barriere` garde les mots de l'organisateur : une heure, ou une durée depuis le départ. */
export type Passage = { nom: string; km: number | null; ravitaillement: boolean; barriere: string | null };

export type ChampCourse =
  | "nom"
  | "jour"
  | "heure_depart"
  | "lieu"
  | "distance_m"
  | "denivele_m"
  | "temps_max_s"
  | "inscription_debut"
  | "inscription_fin"
  | "prix"
  | "passages"
  | "materiel";
export type ValeurCourse = Course[ChampCourse];

/** `page` vaut `null` quand la personne a saisi la valeur. `refusee` : valeur du site qu'elle a écartée. */
export type Source = {
  page: string | null;
  lu_le: string;
  extrait: string | null;
  verifie: boolean;
  refusee?: ValeurCourse;
};
export type Changement = { champ: ChampCourse; apres: ValeurCourse; source: Source };
export type NatureRappel = "inscription" | "justificatif" | "transport" | "materiel";

export type Ressenti = {
  jour: Jour;
  moment: "matin" | "apres";
  sortie_id: string | null;
  effort: number | null;
  fatigue: number | null;
  jambes: number | null;
  moral: number | null;
  digestion: number | null;
  douleur: number | null;
  douleur_zone: string | null;
  foulee_modifiee: boolean | null;
  malade: boolean | null;
  signe_alarme: boolean | null;
  remarque: string | null;
};

export type SanteJour = { jour: Jour; sommeil_s: number | null; vfc_ms: number | null; fc_repos: number | null };

/**
 * Mesures d'une sortie, une colonne par grandeur. NaN signifie « pas de mesure ».
 * `exclu` vaut 1 pour un point aberrant : il est gardé, mais les calculs l'ignorent.
 */
export type Mesures = {
  n: number;
  lat: Float64Array;
  lon: Float64Array;
  t: Float32Array;
  dist: Float32Array;
  alt: Float32Array;
  fc: Float32Array;
  cadence: Float32Array;
  puissance: Float32Array;
  exclu: Uint8Array;
};
export const COLONNES_32 = ["t", "dist", "alt", "fc", "cadence", "puissance"] as const;

export function mesuresVides(n: number): Mesures {
  const f = () => new Float32Array(n).fill(Number.NaN);
  return {
    n,
    lat: new Float64Array(n).fill(Number.NaN),
    lon: new Float64Array(n).fill(Number.NaN),
    t: new Float32Array(n),
    dist: f(),
    alt: f(),
    fc: f(),
    cadence: f(),
    puissance: f(),
    exclu: new Uint8Array(n),
  };
}

export type Position = { lat: number; lon: number };

/** Point posé sur la carte. `droit` : rejoint depuis l'étape précédente sans suivre les chemins. */
export type Etape = Position & { droit: boolean };

/** Parcours de la bibliothèque. Sa ligne est dans le fichier GPX rangé sous `original`. */
export type Parcours = {
  id: string;
  nom: string;
  origine: "import" | "dessin";
  original: string;
  distance_m: number;
  montee_m: number | null;
  descente_m: number | null;
  altitudes: "fichier" | "ign" | null;
  /** Vide pour un fichier importé. */
  etapes: Etape[];
  difficulte: number | null;
};
