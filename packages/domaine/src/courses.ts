/** Fiche de course : contrôle de ce que l'IA a relevé, sources, relecture du site, alertes et rappels. */
import { limiteSortie } from "./plan.ts";
import { repere } from "./reperes.ts";
import { ajouterJours, estJour, type Jour, joursEntre } from "./temps.ts";
import type { ChampCourse, Changement, Course, NatureRappel, Passage, Source, ValeurCourse } from "./types.ts";

export const CHAMPS_COURSE: readonly ChampCourse[] = [
  "nom",
  "jour",
  "heure_depart",
  "lieu",
  "distance_m",
  "denivele_m",
  "temps_max_s",
  "inscription_debut",
  "inscription_fin",
  "prix",
  "passages",
  "materiel",
];

/** Réponse de l'IA. Rien n'y est tenu pour vrai avant `controler`. */
export type Lecture = {
  donnees: {
    informations: { champ: string; valeur: string; page: string; extrait: string }[];
    passages: {
      nom: string;
      km: string;
      ravitaillement: boolean;
      barriere: string;
      page: string;
      extrait: string;
    }[];
    materiel: { nom: string; page: string; extrait: string }[];
  };
  /** `texte` vaut `null` pour un PDF : ses extraits ne se vérifient pas seuls. */
  pages: { adresse: string; texte: string | null }[];
  lu_le: string;
};

export type ValeursCourse = Partial<Pick<Course, ChampCourse>>;
export type PropositionCourse = {
  valeurs: ValeursCourse;
  sources: Course["sources"];
  /** Informations rendues par l'IA mais introuvables dans les pages, donc écartées. */
  ecartees: ChampCourse[];
};

const normaliser = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/[*_|#`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
/** « Mas de Bru (point d'eau) » : la précision vient du catalogue, pas toujours de la page. */
const sansPrecision = (nom: string) => nom.replace(/\s*\(.*\)$/, "");
const memeAdresse = (a: string, b: string) =>
  a.replace(/#.*$/, "").replace(/\/$/, "") === b.replace(/#.*$/, "").replace(/\/$/, "");

/** Les nombres écrits dans un texte. « 2 500 », « 2.500 » et « 42,5 » se lisent aussi. */
function nombres(texte: string): Set<number> {
  const trouves = new Set<number>();
  for (const [n] of texte.replace(/(\d)[\s\u00a0\u202f'](?=\d{3}(?!\d))/g, "$1").matchAll(/\d+(?:[.,]\d+)*/g)) {
    trouves.add(Number(n.replace(",", ".")));
    trouves.add(Number(n.replace(/[.,]/g, "")));
  }
  return trouves;
}
const nombre = (s: string): number | null => {
  const n = Number(s.trim().replace(",", "."));
  return s.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : null;
};

type Lu = { champ: ChampCourse; valeur: ValeurCourse; preuve: (extrait: string) => boolean };

/** Convertit une valeur dans l'unité de la base et dit quels chiffres son extrait doit contenir. */
function convertir(champ: string, valeur: string): Lu | null {
  const v = valeur.trim();
  if (v === "") return null;
  const mesure = (nom: ChampCourse, facteur: number): Lu | null => {
    const n = nombre(v);
    return n ? { champ: nom, valeur: n * facteur, preuve: (e) => nombres(e).has(n) } : null;
  };
  switch (champ) {
    case "nom":
    case "lieu":
      return { champ, valeur: v, preuve: () => true };
    case "prix":
      return { champ, valeur: v, preuve: (e) => [...nombres(v)].some((n) => nombres(e).has(n)) };
    case "distance_km":
      return mesure("distance_m", 1000);
    case "denivele_m":
      return mesure("denivele_m", 1);
    case "temps_max_h": {
      const n = nombre(v);
      const heures = Math.floor(n ?? 0);
      return n
        ? { champ: "temps_max_s", valeur: n * 3600, preuve: (e) => nombres(e).has(n) || nombres(e).has(heures) }
        : null;
    }
    case "jour":
    case "inscription_debut":
    case "inscription_fin":
      return estJour(v) ? { champ, valeur: v, preuve: (e) => nombres(e).has(Number(v.slice(8))) } : null;
    case "heure_depart": {
      const [, h, min] = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v) ?? [];
      if (h === undefined || min === undefined) return null;
      const ecrite = new RegExp(
        `(?<!\\d)0?${Number(h)}\\s*(?:h|:|heures?)\\s*${min === "00" ? "(?:00)?" : min}(?!\\d)`,
        "i",
      );
      return { champ, valeur: `${h.padStart(2, "0")}:${min}`, preuve: (e) => ecrite.test(e) };
    }
    default:
      return null;
  }
}

/**
 * Garde une information seulement si son extrait figure dans une page lue et contient bien la valeur.
 * Depuis un PDF, l'extrait ne peut pas être retrouvé : l'information est gardée et marquée à vérifier.
 */
export function controler(l: Lecture): PropositionCourse {
  const pages = l.pages.map((p) => ({ ...p, texte: p.texte === null ? null : normaliser(p.texte) }));
  const source = (page: string, extrait: string): Source | null => {
    const e = normaliser(extrait);
    if (e === "") return null;
    const trouvees = pages.filter((p) => p.texte?.includes(e));
    const lue = trouvees.find((p) => memeAdresse(p.adresse, page)) ?? trouvees[0];
    const pdf = pages.find((p) => p.texte === null && memeAdresse(p.adresse, page));
    const p = lue ?? pdf;
    return p ? { page: p.adresse, lu_le: l.lu_le, extrait: extrait.trim(), verifie: lue !== undefined } : null;
  };
  const r: PropositionCourse = { valeurs: {}, sources: {}, ecartees: [] };
  const ecarter = (c: ChampCourse) => {
    if (!r.ecartees.includes(c)) r.ecartees.push(c);
  };

  for (const i of l.donnees.informations) {
    const lu = convertir(i.champ, i.valeur);
    if (!lu) continue;
    const s = source(i.page, i.extrait);
    if (!s || !lu.preuve(i.extrait)) {
      ecarter(lu.champ);
      continue;
    }
    const deja = r.sources[lu.champ];
    if (!deja) {
      Object.assign(r.valeurs, { [lu.champ]: lu.valeur });
      r.sources[lu.champ] = s;
    } else if (!memeValeur(r.valeurs[lu.champ], lu.valeur)) {
      // Le site se contredit : la première valeur reste, à vérifier.
      deja.verifie = false;
    }
  }

  const liste = <T extends { page: string; extrait: string }>(
    champ: "passages" | "materiel",
    elements: readonly T[],
    juste: (e: T) => boolean,
  ): T[] => {
    const gardes = elements.flatMap((e) => {
      const s = source(e.page, e.extrait);
      if (s && juste(e)) return [{ e, s }];
      ecarter(champ);
      return [];
    });
    const premier = gardes[0];
    if (premier) {
      r.sources[champ] = { ...premier.s, extrait: null, verifie: gardes.every((g) => g.s.verifie) };
    }
    return gardes.map((g) => g.e);
  };
  const passages = liste("passages", l.donnees.passages, (p) =>
    [p.barriere, p.km].every((v) => [...nombres(v)].every((n) => nombres(p.extrait).has(n)) || v.trim() === ""),
  );
  if (passages.length > 0) {
    r.valeurs.passages = passages.map(
      (p): Passage => ({
        nom: p.nom.trim(),
        km: nombre(p.km),
        ravitaillement: p.ravitaillement,
        barriere: p.barriere.trim() || null,
      }),
    );
  }
  const materiel = liste("materiel", l.donnees.materiel, (m) => m.nom.trim() !== "");
  if (materiel.length > 0) r.valeurs.materiel = materiel.map((m) => m.nom.trim());
  return r;
}

export function memeValeur(a: ValeurCourse | undefined, b: ValeurCourse | undefined): boolean {
  if (estVide(a) || estVide(b)) return estVide(a) && estVide(b);
  if (typeof a === "string" && typeof b === "string") return normaliser(a) === normaliser(b);
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.5;
  return JSON.stringify(a) === JSON.stringify(b);
}
export const estVide = (v: ValeurCourse | undefined): boolean =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** D'où vient chaque valeur au moment d'enregistrer : de l'import si elle n'a pas été corrigée, sinon de la personne. */
export function sourcesApresSaisie(
  saisies: ValeursCourse,
  import_: PropositionCourse | null,
  avant: Course | null,
  instant: string,
): Course["sources"] {
  const sources: Course["sources"] = {};
  for (const c of CHAMPS_COURSE) {
    const v = saisies[c];
    if (estVide(v)) continue;
    const importee = import_?.sources[c];
    const connue = avant?.sources[c];
    if (importee && memeValeur(v, import_?.valeurs[c])) sources[c] = importee;
    else if (connue && memeValeur(v, avant?.[c])) sources[c] = connue;
    else sources[c] = { page: null, lu_le: instant, extrait: null, verifie: true };
  }
  return sources;
}

/** Ces champs varient d'une lecture à l'autre dans les mots sans que le site ait changé. */
const REFORMULABLES: readonly ChampCourse[] = ["lieu", "prix", "passages", "materiel"];

/** Ce que le site dit aujourd'hui de différent. Une valeur déjà refusée n'est pas proposée une seconde fois. */
export function changements(course: Course, lue: PropositionCourse, l: Lecture): Changement[] {
  const textes = l.pages.flatMap((p) => (p.texte === null ? [] : [normaliser(p.texte)]));
  const encorePublie = (s: string) => textes.some((t) => t.includes(normaliser(s)));
  const inchange = (c: ChampCourse): boolean => {
    if (c === "passages" || c === "materiel") {
      const mots =
        c === "materiel" ? course.materiel : course.passages.flatMap((p) => [sansPrecision(p.nom), p.barriere ?? ""]);
      return course[c].length === lue.valeurs[c]?.length && mots.every(encorePublie);
    }
    const extrait = course.sources[c]?.extrait;
    return extrait != null && encorePublie(extrait);
  };
  return CHAMPS_COURSE.flatMap((champ) => {
    const apres = lue.valeurs[champ];
    const source = lue.sources[champ];
    // Le nom sert à trouver l'épreuve : il ne change pas de lui-même.
    if (champ === "nom" || apres === undefined || !source) return [];
    if (memeValeur(course[champ], apres) || memeValeur(course.sources[champ]?.refusee, apres)) return [];
    if (REFORMULABLES.includes(champ) && inchange(champ)) return [];
    return [{ champ, apres, source }];
  });
}

const RELECTURE_J = 30;
const RELECTURE_PROCHE_J = 7;

/** Le site est relu chaque mois, puis chaque semaine le dernier mois. Un échec se retente après une semaine. */
export function relectureDue(c: Course, aujourdhui: Jour): boolean {
  if (c.site === null || c.jour < aujourdhui) return false;
  if (c.relue_le === null) return true;
  const proche = joursEntre(aujourdhui, c.jour) <= RELECTURE_J || c.relecture_reussie === false;
  return joursEntre(c.relue_le.slice(0, 10), aujourdhui) >= (proche ? RELECTURE_PROCHE_J : RELECTURE_J);
}

export type AlerteCourse =
  | { regle: "courses_trop_proches"; autre: string; jours: number }
  | { regle: "distance_trop_ambitieuse"; atteignable_m: number };

/** Signale sans bloquer. Sans sortie récente, l'ambition ne se juge pas. */
export function alertesCourse(
  c: Course,
  autres: readonly Course[],
  sorties: Parameters<typeof limiteSortie>[1],
  aujourdhui: Jour,
): AlerteCourse[] {
  if (c.jour < aujourdhui) return [];
  const alertes: AlerteCourse[] = autres
    .filter((a) => a.id !== c.id && Math.abs(joursEntre(a.jour, c.jour)) < repere("ecart_courses_j"))
    .map((a) => ({ regle: "courses_trop_proches", autre: a.nom, jours: Math.abs(joursEntre(a.jour, c.jour)) }));
  const limite = limiteSortie(aujourdhui, sorties);
  if (c.distance_m !== null && limite !== null) {
    const utiles = Math.max(0, joursEntre(aujourdhui, c.jour) - repere("affutage_j"));
    const hausses = Math.floor(utiles / repere("progression_tous_les_j"));
    const atteignable_m = limite * (1 + repere("progression_sortie_pct") / 100) ** hausses;
    if (c.distance_m > atteignable_m) alertes.push({ regle: "distance_trop_ambitieuse", atteignable_m });
  }
  return alertes;
}

/** Délais pratiques avant la course, sans valeur scientifique. */
const DELAIS_J: Record<Exclude<NatureRappel, "inscription">, number> = {
  transport: 60,
  justificatif: 30,
  materiel: 21,
};
export type Rappel = { nature: NatureRappel; jour: Jour | null; fait: boolean };

const PREVENIR_OUVERTURE_J = 7;
/** L'ouverture des inscriptions, d'une semaine avant jusqu'à la clôture, tant que la personne n'est pas inscrite. */
export function ouverture(c: Course, jour: Jour): "bientot" | "ouverte" | null {
  const { inscription_debut: debut, inscription_fin: fin } = c;
  if (!debut || c.rappels_faits.includes("inscription") || (fin ?? c.jour) < jour) return null;
  if (debut <= jour) return "ouverte";
  return joursEntre(jour, debut) <= PREVENIR_OUVERTURE_J ? "bientot" : null;
}

/** Suit la date de la course. L'inscription n'a pas de date tant que sa clôture est inconnue. */
export function rappels(c: Course): Rappel[] {
  const r = (nature: NatureRappel, jour: Jour | null) => ({ nature, jour, fait: c.rappels_faits.includes(nature) });
  return [
    r("inscription", c.inscription_fin),
    ...(["transport", "justificatif", "materiel"] as const).map((n) => r(n, ajouterJours(c.jour, -DELAIS_J[n]))),
  ];
}
