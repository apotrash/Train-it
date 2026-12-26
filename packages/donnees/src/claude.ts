/** Ce que Claude a déposé pour la personne : un ressenti à enregistrer, ou une proposition à trancher. */
import {
  type Alerte,
  type Cible,
  dureeBlocs,
  type Jour,
  lireDictee,
  type Seance,
  type SeanceDictee,
} from "@train-it/domaine";
import { avisAttendu } from "./accueil.ts";
import {
  alertesSeance,
  enregistrerSeance,
  type NouvelleSeance,
  noterRessenti,
  type SaisieRessenti,
  supprimer,
} from "./actions.ts";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";
import { modifierSeance } from "./modeles.ts";
import { debutDeplace, deplacer, type Moment } from "./semaine.ts";

export type PropositionClaude = {
  type: "proposition";
  id: string;
  le: string;
  action: "ajouter" | "modifier" | "retirer";
  raison: string;
  seance_id: string | null;
  jour: Jour | null;
  heure: string | null;
  contenu: {
    type: string;
    titre: string;
    distance_m: number | null;
    denivele_m: number | null;
    blocs: (Omit<SeanceDictee["blocs"][number], "cible" | "cible_de" | "cible_a"> & { cible: Cible | null })[];
  } | null;
};
export type RessentiDepose = {
  type: "ressenti";
  id: string;
  le: string;
  jour: Jour;
  sortie_id: string | null;
  saisie: SaisieRessenti;
};
export type Depot = PropositionClaude | RessentiDepose;

/** Rend faux si la sortie n'existe plus : le ressenti n'a alors plus d'objet. */
export async function enregistrerDepose(b: Base, aujourdhui: Jour, d: RessentiDepose): Promise<boolean> {
  if (d.sortie_id !== null && !(await lire.sortie(b, d.sortie_id))) return false;
  await noterRessenti(b, aujourdhui, { jour: d.jour, sortie_id: d.sortie_id }, d.saisie);
  return true;
}

export type Examen = {
  /** Séance visée, telle qu'elle est aujourd'hui. */
  avant: Seance | null;
  /** Séance obtenue en acceptant, ou `null` si la proposition la retire. */
  apres: NouvelleSeance | null;
  alertes: Alerte[];
};

const minutesDe = (heure: string | null): number | null => {
  if (heure === null) return null;
  const [h = 0, m = 0] = heure.split(":").map(Number);
  return h * 60 + m;
};

/** Relit la proposition avec le planning du moment. Rend `null` si elle n'a plus de sens. */
export async function examiner(b: Base, p: PropositionClaude, m: Moment): Promise<Examen | null> {
  const avant = p.seance_id === null ? null : await lire.seance(b, p.seance_id);
  if (p.action !== "ajouter" && (avant?.etat !== "prevue" || avant.jour < m.jour)) return null;
  if (p.action === "retirer") return { avant, apres: null, alertes: [] };
  const jour = p.jour ?? avant?.jour;
  if (!jour || jour < m.jour) return null;
  const depart = avant ?? { jour, debut_utc: null };
  const debut_utc = debutDeplace(depart, jour, m.fuseau, minutesDe(p.heure));
  let apres: NouvelleSeance;
  if (p.contenu) {
    const c = p.contenu;
    const lue = lireDictee({
      ...c,
      comprise: true,
      blocs: c.blocs.map((x) => ({
        ...x,
        cible: x.cible?.sur ?? "aucune",
        cible_de: x.cible?.de ?? 0,
        cible_a: x.cible?.a ?? 0,
      })),
    });
    if (!lue) return null;
    const duree_s = dureeBlocs(lue.blocs);
    apres = { ...lue, jour, debut_utc, duree_s, distance_m: c.distance_m, denivele_m: c.denivele_m };
  } else {
    if (!avant) return null;
    const { id: _, etat: __, origine: ___, ...reste } = avant;
    apres = { ...reste, jour, debut_utc };
  }
  const alertes = await alertesSeance(b, { ...apres, id: avant?.id ?? p.id, etat: "prevue", origine: "saisie" });
  return { avant, apres, alertes };
}

/** Applique la proposition, avec les mêmes garde-fous qu'une séance composée à la main. */
export async function accepter(b: Base, p: PropositionClaude, m: Moment): Promise<void> {
  const e = await examiner(b, p, m);
  if (!e) throw { code: "proposition_perimee" };
  if (e.alertes.some((a) => a.bloque)) throw { code: "proposition_bloquee" };
  if (p.action === "ajouter" && (await avisAttendu(b))) throw { code: "avis_attendu" };
  if (!e.apres) await supprimer(b, "seances", e.avant!.id);
  // L'identifiant du dépôt sert à la séance : accepter deux fois n'en crée pas deux.
  else if (!e.avant) await enregistrerSeance(b, e.apres, p.id);
  else if (p.contenu) await modifierSeance(b, e.avant.id, e.apres);
  else await deplacer(b, e.avant, e.apres.jour, m.fuseau, minutesDe(p.heure));
}
