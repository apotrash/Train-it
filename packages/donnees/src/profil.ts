/** Ce que la personne dit d'elle, et ce que ses sorties en montrent. */
import { A_PIED, ajouterJours, type Jour } from "@train-it/domaine";
import { operationsReglages } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

export type OrigineFc = "inconnue" | "effort" | "montre" | "formule";
/** Tout est facultatif : `null` veut dire non renseigné. */
export type Profil = {
  prenom: string | null;
  naissance: number | null;
  fc_max: number | null;
  fc_max_origine: OrigineFc | null;
  /** Limites hautes des quatre premières zones, en battements par minute. */
  zones: number[] | null;
  blessures: string | null;
  allergies: string | null;
  regime: string | null;
  traitements: string | null;
  montre: string | null;
  ceinture: string | null;
  renforcement: string | null;
  boucles: string | null;
};
type Mesure = { valeur: number; jour: Jour };

const CLE = "profil";
const VIDE: Omit<Profil, "prenom"> = {
  naissance: null,
  fc_max: null,
  fc_max_origine: null,
  zones: null,
  blessures: null,
  allergies: null,
  regime: null,
  traitements: null,
  montre: null,
  ceinture: null,
  renforcement: null,
  boucles: null,
};
const PERIODE_J = 28;
/** Un seul profil sert à la fois, choisi par le fichier de données. */
const ACTIF = "(SELECT valeur FROM reglages_locaux WHERE cle = 'profil')";

export async function profil(b: Base, jour: Jour) {
  const [[actif], reponses, mesures] = await Promise.all([
    b.lire<{ prenom: string | null }>(`SELECT prenom FROM profils WHERE id = ${ACTIF}`),
    lire.reglage<Partial<Profil>>(b, CLE, {}),
    mesuresDesSorties(b, jour),
  ]);
  return { saisi: { ...VIDE, ...reponses, prenom: actif?.prenom ?? null } satisfies Profil, mesures };
}

export async function enregistrerProfil(b: Base, { prenom, ...reponses }: Profil): Promise<void> {
  const [actif] = await b.lire<{ id: string }>(`SELECT ${ACTIF} AS id`);
  await b.ecrire([
    { action: "enregistrer", table: "profils", id: actif!.id, champs: { prenom } },
    ...(await operationsReglages(b, { [CLE]: reponses })),
  ]);
}

async function mesuresDesSorties(b: Base, jour: Jour) {
  const gardees = "supprime_le IS NULL AND ignoree = 0";
  const aPied = `sport IN (${A_PIED.map((s) => `'${s}'`).join(", ")})`;
  const debut = ajouterJours(jour, -PERIODE_J);
  const plusHaute = (champ: "fc_max" | "distance_m", filtre: string) =>
    b.lire<Mesure>(
      `SELECT ${champ} AS valeur, jour FROM sorties WHERE ${gardees} AND ${filtre} AND ${champ} > 0
       ORDER BY ${champ} DESC, jour DESC LIMIT 1`,
    );
  const [[plus_longue], [fc_haute], [volume]] = await Promise.all([
    plusHaute("distance_m", aPied),
    plusHaute("fc_max", "1"),
    b.lire<{ premiere: Jour | null; total: number | null }>(
      `SELECT min(jour) AS premiere, sum(distance_m) FILTER (WHERE jour >= ? AND jour < ?) AS total
       FROM sorties WHERE ${gardees} AND ${aPied}`,
      [debut, jour],
    ),
  ]);
  return {
    plus_longue: plus_longue ?? null,
    fc_haute: fc_haute ?? null,
    /** Absent tant que les sorties ne couvrent pas toute la période : la moyenne serait trop basse. */
    volume_semaine_m: volume?.premiere && volume.premiere <= debut ? ((volume.total ?? 0) * 7) / PERIODE_J : null,
  };
}
