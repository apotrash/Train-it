/** Première ouverture : où la personne en est, d'une ouverture à l'autre. */
import type { Jour } from "@train-it/domaine";
import { noterRessenti, regler } from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

const CLE = "accueil.etape";
const FINI = "fini";
export const ECRANS_ACCUEIL = ["bienvenue", "course", "niveau", "sante", "jours", "semaine", "proteger"] as const;
export type EcranAccueil = (typeof ECRANS_ACCUEIL)[number];

/** Écran à reprendre, ou `null` si la première ouverture est finie ou inutile. */
export async function etapeAccueil(b: Base): Promise<EcranAccueil | null> {
  // Un nombre vient de l'ancien guide en six étapes.
  const etape = await lire.reglage<EcranAccueil | typeof FINI | number | null>(b, CLE, null);
  if (etape === FINI) return null;
  if (typeof etape === "string") return ECRANS_ACCUEIL.includes(etape) ? etape : "bienvenue";
  const [x] = await b.lire<{ servie: number; regle: number; partie: number; course: number }>(
    `SELECT EXISTS (SELECT 1 FROM seances) OR EXISTS (SELECT 1 FROM sorties) OR EXISTS (SELECT 1 FROM courses)
         OR EXISTS (SELECT 1 FROM reglages WHERE cle = 'plan.cadre') AS servie,
       EXISTS (SELECT 1 FROM reglages WHERE cle = 'plan.cadre') AS regle,
       EXISTS (SELECT 1 FROM reglages WHERE cle = 'plan.depart') AS partie,
       EXISTS (SELECT 1 FROM courses WHERE supprime_le IS NULL AND role = 'principale') AS course`,
  );
  // Une base qui a déjà servi, avant l'arrivée de ces étapes par exemple, n'y repasse pas.
  if (etape === null) return x?.servie ? null : "bienvenue";
  // Ancien guide laissé en route : une semaine déjà gardée suffit, sinon on reprend à la première question sans réponse.
  if (x?.partie) return null;
  if (x?.regle) return "sante";
  return x?.course ? "niveau" : "bienvenue";
}

export const allerAEtape = (b: Base, etape: EcranAccueil) => regler(b, CLE, etape);
export const finirAccueil = (b: Base) => regler(b, CLE, FINI);

/** Seule la conclusion est gardée. Le signe déclaré ne l'est pas. */
export type AvisMedical = { etat: "inutile" | "attendu" | "donne"; jour: Jour };
const CLE_AVIS = "sante.avis";
export const avisMedical = (b: Base) => lire.reglage<AvisMedical | null>(b, CLE_AVIS, null);
export const avisAttendu = async (b: Base): Promise<boolean> => (await avisMedical(b))?.etat === "attendu";
export const donnerAccordMedical = (b: Base, jour: Jour) => regler(b, CLE_AVIS, { etat: "donne", jour });

export type ReponsesSante = {
  douleur: number;
  douleur_zone: string | null;
  foulee_modifiee: boolean;
  alerte: boolean;
};
/** La douleur rejoint le ressenti du matin : les règles de tous les jours s'en servent aussitôt. */
export async function repondreSante(b: Base, jour: Jour, r: ReponsesSante): Promise<void> {
  const { alerte, ...douleur } = r;
  await regler(b, CLE_AVIS, { etat: alerte ? "attendu" : "inutile", jour });
  await noterRessenti(b, jour, { jour, sortie_id: null }, douleur);
}
