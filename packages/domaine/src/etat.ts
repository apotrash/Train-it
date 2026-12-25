/** État du jour et effet sur la séance. Des règles fixes décident ; l'IA n'intervient jamais ici. */
import { repere } from "./reperes.ts";
import type { Jour } from "./temps.ts";
import { type Plage, plageHabituelle, vfcRecente } from "./tendances.ts";
import type { Ressenti, SanteJour, Seance } from "./types.ts";

export const REGLE_ETAT = { nom: "etat_du_jour", version: 1 } as const;

export type Motif =
  | "signe_alarme"
  | "malade"
  | "foulee_modifiee"
  | "douleur_forte"
  | "douleur_legere"
  | "fatigue_forte"
  | "vfc_basse"
  | "fc_repos_haute"
  | "nuit_courte";

export type EtatDuJour = {
  /** `inconnu` : ni montre ni ressenti. Le plan est gardé et l'app demande le ressenti. */
  couleur: "vert" | "orange" | "rouge" | "inconnu";
  motifs: Motif[];
  /** Mesures attendues mais absentes, à montrer comme telles. */
  absentes: ("ressenti" | "sommeil" | "vfc" | "fc_repos")[];
};

type Signaux = Pick<Ressenti, "douleur" | "foulee_modifiee" | "malade" | "signe_alarme" | "fatigue">;

const horsPlage = (v: number | null, p: Plage | null, sens: 1 | -1): boolean | null =>
  v === null || p === null ? null : sens * (v - p.moyenne) > p.ecart;

export function etatDuJour(jour: Jour, ressenti: Signaux | null, sante: readonly SanteJour[]): EtatDuJour {
  const serie = (c: "vfc_ms" | "fc_repos") => sante.map((s) => ({ jour: s.jour, valeur: s[c] }));
  const nuit = sante.find((s) => s.jour === jour);
  const douleur = ressenti?.douleur ?? 0;
  const drapeau = ressenti?.malade || ressenti?.foulee_modifiee || ressenti?.signe_alarme;
  // Un formulaire envoyé vide n'est pas un « tout va bien ».
  const repondu = ressenti !== null && (ressenti.fatigue !== null || ressenti.douleur !== null || drapeau === true);

  const rouges: [Motif, boolean][] = [
    ["signe_alarme", ressenti?.signe_alarme === true],
    ["malade", ressenti?.malade === true],
    ["foulee_modifiee", ressenti?.foulee_modifiee === true],
    ["douleur_forte", douleur >= repere("douleur_rouge")],
  ];
  const vfc = horsPlage(vfcRecente(serie("vfc_ms"), jour), plageHabituelle(serie("vfc_ms"), jour), -1);
  const fc = horsPlage(nuit?.fc_repos ?? null, plageHabituelle(serie("fc_repos"), jour), 1);
  const sommeil = nuit?.sommeil_s == null ? null : nuit.sommeil_s < repere("nuit_courte_h") * 3600;
  const montre: [Motif, boolean | null][] = [
    ["vfc_basse", vfc],
    ["fc_repos_haute", fc],
    ["nuit_courte", sommeil],
  ];

  const absentes: EtatDuJour["absentes"] = [];
  if (!repondu) absentes.push("ressenti");
  if (nuit?.sommeil_s == null) absentes.push("sommeil");
  if (nuit?.vfc_ms == null) absentes.push("vfc");
  if (nuit?.fc_repos == null) absentes.push("fc_repos");

  const vrais = (l: [Motif, boolean | null][]) => l.flatMap(([m, v]) => (v === true ? [m] : []));
  const rouge = vrais(rouges);
  if (rouge.length > 0) return { couleur: "rouge", motifs: rouge, absentes };

  // Le ressenti passe avant la montre : douleur légère ou fatigue forte suffisent seules.
  const corps: Motif[] = [];
  if (douleur > 0) corps.push("douleur_legere");
  if ((ressenti?.fatigue ?? 0) >= repere("fatigue_forte")) corps.push("fatigue_forte");
  const motifs = [...corps, ...vrais(montre)];
  if (corps.length > 0 || motifs.length >= 2) return { couleur: "orange", motifs, absentes };

  const rienDeConnu = !repondu && montre.every(([, v]) => v === null);
  return { couleur: rienDeConnu ? "inconnu" : "vert", motifs, absentes };
}

type Changement = Partial<Pick<Seance, "type" | "titre" | "duree_s" | "distance_m" | "denivele_m" | "etat">>;

/** Ce que l'état change à la séance, ou `null` si elle est gardée. Allège toujours, n'augmente jamais. */
export function adapter(s: Seance, etat: EtatDuJour): Changement | null {
  if (s.etat !== "prevue") return null;
  if (etat.couleur === "rouge") return { etat: "annulee" };
  if (etat.couleur !== "orange") return null;
  const f = repere("duree_orange_facteur");
  const reduire = (v: number | null) => (v === null ? null : Math.round(v * f));
  return {
    // Le renforcement raccourci reste du renforcement.
    ...(s.type === "renforcement" ? {} : { type: "endurance", titre: "Endurance facile" }),
    duree_s: Math.max(60, Math.round((s.duree_s * f) / 60) * 60),
    distance_m: reduire(s.distance_m),
    denivele_m: reduire(s.denivele_m),
  };
}
