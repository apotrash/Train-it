/** Mots et formats affichés. Un terme change ici, pas dans les écrans. */
import type { Alerte, EtatDuJour, Motif, NomPhase, Sport, TypeSeance } from "@train-it/domaine";

export const TYPES_SEANCE: Record<TypeSeance, string> = {
  endurance: "Endurance facile",
  longue: "Sortie longue",
  cotes: "Côtes",
  seuil: "Seuil",
  marche: "Marche rapide en montée",
  descente: "Descente technique",
  renforcement: "Renforcement",
};
export const SPORTS: Record<Sport, string> = {
  course: "Course à pied",
  trail: "Trail",
  randonnee: "Randonnée",
  velo: "Vélo",
  renforcement: "Renforcement",
  autre: "Autre activité",
};
export const PHASES: Record<NomPhase, string> = {
  base: "Base",
  developpement: "Développement",
  specifique: "Spécifique",
  affutage: "Affûtage",
};
export const ETATS: Record<EtatDuJour["couleur"], string> = {
  vert: "Vert : séance maintenue",
  orange: "Orange : allège aujourd'hui",
  rouge: "Rouge : repos aujourd'hui",
  inconnu: "Pas encore d'information aujourd'hui",
};
export const MOTIFS: Record<Motif, string> = {
  signe_alarme: "signe d'alarme",
  malade: "fièvre ou maladie",
  foulee_modifiee: "douleur qui modifie la foulée",
  douleur_forte: "douleur forte",
  douleur_legere: "douleur légère",
  fatigue_forte: "fatigue forte",
  vfc_basse: "variabilité cardiaque sous ta plage habituelle",
  fc_repos_haute: "fréquence cardiaque de repos au-dessus de ta plage habituelle",
  nuit_courte: "nuit courte",
};
const ERREURS: Record<string, string> = {
  phrase_invalide: "Cette phrase ne correspond pas. Vérifie les douze mots et leur ordre.",
  dossier_absent: "Le dossier de sauvegarde est introuvable.",
  sauvegarde_illisible: "Cette sauvegarde est abîmée. Essaie une date plus ancienne.",
  base_plus_recente: "Ces données viennent d'une version plus récente de Train-it. Mets l'app à jour.",
  trousseau: "Le trousseau du Mac a refusé l'accès.",
};
export const texteErreur = (code: string) => ERREURS[code] ?? "Une erreur est survenue. Rien n'a été perdu.";

export function texteAlerte(a: Alerte): string {
  switch (a.regle) {
    case "sortie_trop_longue":
      return `Trop long pour le moment : reste sous ${km(a.limite_m)}, soit 10 % de plus que ta plus longue sortie des 30 derniers jours.`;
    case "dures_trop_proches":
      return "Une autre séance dure est à moins de 48 heures.";
    case "hausse_de_la_semaine":
      return `Cette semaine dépasse les précédentes de ${Math.round(a.hausse_pct)} %.`;
  }
}

const nombre = (v: number, decimales = 0) =>
  v.toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

export const ABSENT = "Pas de mesure";
export const km = (m: number) => `${nombre(m / 1000, 1)} km`;
export const metres = (m: number) => `${nombre(m)} m`;
export function duree(s: number): string {
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`;
}
export function allure(s_par_km: number): string {
  const s = Math.round(s_par_km);
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} par km`;
}
export const ou = <T>(v: T | null | undefined, f: (v: T) => string) => (v == null ? ABSENT : f(v));

export const dateLongue = (jour: string) =>
  new Date(`${jour}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
export const instant = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
