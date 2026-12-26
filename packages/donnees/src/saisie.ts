/** Sorties notées à la main, quand la montre manque ou n'est pas reliée. */
import { A_PIED, instantLocal, type Jour, type Seance, type Sortie, seanceRealisee } from "@train-it/domaine";
import { type Base, nouvelId, type Operation } from "./base.ts";
import * as lire from "./lectures.ts";

const PREFIXE = "saisie:";
/** Écart de durée au-delà duquel deux sorties du même jour restent deux sorties. */
const ECART_DUREE = 0.3;
const MIDI_MIN = 12 * 60;

export type ChampsSaisis = Pick<Sortie, "jour" | "sport" | "duree_s" | "distance_m" | "denivele_m">;

export const estSaisie = (s: Pick<Sortie, "cle">): boolean => s.cle.startsWith(PREFIXE);

/** Note une sortie faite. `seance` : celle que la personne dit avoir réalisée, même un autre jour. */
export async function noterSortie(
  b: Base,
  champs: ChampsSaisis,
  fuseau: string,
  seance: Seance | null = null,
): Promise<string> {
  const id = nouvelId();
  const realisee = seance ?? seanceRealisee(champs, await lire.seancesEntre(b, champs.jour, champs.jour));
  // L'heure n'est pas demandée : celle de la séance prévue, sinon midi.
  const debut_utc =
    realisee?.jour === champs.jour && realisee.debut_utc
      ? realisee.debut_utc
      : new Date(instantLocal(champs.jour, MIDI_MIN, fuseau)).toISOString();
  const ops: Operation[] = [
    {
      action: "enregistrer",
      table: "sorties",
      id,
      champs: { ...champs, cle: PREFIXE + id, debut_utc, fuseau, seance_id: realisee?.id ?? null },
    },
  ];
  if (realisee) ops.push({ action: "enregistrer", table: "seances", id: realisee.id, champs: { etat: "faite" } });
  await b.ecrire(ops);
  return id;
}

export function corrigerSortie(b: Base, s: Sortie, champs: ChampsSaisis): Promise<string[]> {
  const debut_utc = new Date(instantLocal(champs.jour, MIDI_MIN, s.fuseau)).toISOString();
  return b.ecrire([
    {
      action: "enregistrer",
      table: "sorties",
      id: s.id,
      champs: { ...champs, ...(champs.jour !== s.jour && { debut_utc }) },
    },
  ]);
}

/** Retire une sortie notée par erreur. Sa séance redevient prévue, ou manquée si son jour est passé. */
export async function retirerSaisie(b: Base, s: Sortie, aujourdhui: Jour): Promise<void> {
  const ops: Operation[] = [{ action: "supprimer", table: "sorties", id: s.id }];
  const seance = s.seance_id && (await lire.seance(b, s.seance_id));
  if (seance) {
    const etat = seance.jour < aujourdhui ? "manquee" : "prevue";
    ops.push({ action: "enregistrer", table: "seances", id: seance.id, champs: { etat } });
  }
  await b.ecrire(ops);
}

/** Sortie déjà notée à la main que ce fichier de montre décrit aussi. Il la complète, sans la compter deux fois. */
export async function saisieCorrespondante(
  b: Base,
  s: Pick<Sortie, "jour" | "sport" | "duree_s">,
): Promise<Pick<Sortie, "id" | "seance_id"> | null> {
  const l = await b.lire<Pick<Sortie, "id" | "seance_id" | "sport" | "duree_s">>(
    `SELECT id, seance_id, sport, duree_s FROM sorties
     WHERE supprime_le IS NULL AND jour = ? AND cle LIKE '${PREFIXE}%'`,
    [s.jour],
  );
  const famille = (x: Sortie["sport"]) => (A_PIED.includes(x) ? "a_pied" : x);
  const ecart = (x: { duree_s: number }) => Math.abs(x.duree_s / s.duree_s - 1);
  const [proche] = l
    .filter((x) => famille(x.sport) === famille(s.sport) && ecart(x) <= ECART_DUREE)
    .sort((x, y) => ecart(x) - ecart(y));
  return proche ? { id: proche.id, seance_id: proche.seance_id } : null;
}
