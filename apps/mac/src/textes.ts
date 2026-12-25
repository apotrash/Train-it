/** Mots et formats affichés. Un terme change ici, pas dans les écrans. */
import {
  type Alerte,
  type AutreCreneau,
  type Bloc,
  type EtatDuJour,
  type Explication,
  type Motif,
  NOMS_SEANCE,
  type NomPhase,
  type Proposition,
  type RaisonPause,
  type Seance,
  type Sport,
  versionCourte,
} from "@train-it/domaine";
import type { Blocage } from "@train-it/donnees";

export const TYPES_SEANCE = NOMS_SEANCE;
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
export const PAUSES: Record<RaisonPause, string> = {
  maladie: "Maladie",
  blessure: "Blessure",
  vacances: "Vacances",
  autre: "Autre",
};
const ERREURS: Record<string, string> = {
  heures_inversees: "L'heure au plus tard doit venir après l'heure au plus tôt.",
  phrase_invalide: "Cette phrase ne correspond pas. Vérifie les douze mots et leur ordre.",
  dossier_absent: "Le dossier de sauvegarde est introuvable.",
  sauvegarde_illisible: "Cette sauvegarde est abîmée. Essaie une date plus ancienne.",
  base_plus_recente: "Ces données viennent d'une version plus récente de Train-it. Mets l'app à jour.",
  identifiants_refuses: "Google ne reconnaît pas ces identifiants. Recopie-les depuis ton projet Google.",
  autorisation_refusee: "L'accès n'a pas été donné. Rien n'est connecté.",
  connexion_abandonnee: "Connexion abandonnée.",
  connexion_expiree: "Pas de réponse dans le navigateur depuis cinq minutes. Recommence quand tu veux.",
  service_injoignable: "Le service ne répond pas. Vérifie ta connexion Internet.",
  trousseau: "Le trousseau du Mac a refusé l'accès.",
};
export const SERVICES: Record<string, string> = { google_agenda: "Google Agenda" };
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

export const heure = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
export const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"] as const;
export const MOMENTS = { matin: "Le matin", midi: "Le midi", soir: "Le soir" };

const BLOCS: Record<Bloc["nom"], string> = {
  echauffement: "Échauffement facile",
  effort: "Effort",
  facile: "À allure régulière",
  retour: "Retour au calme, facile",
  renforcement: "Squat, fentes, mollets et gainage, avec des charges légères",
};
export function texteBloc(b: Bloc): string {
  const effort = `effort ${b.effort[0]} à ${b.effort[1]} sur 10`;
  if (!b.fois) return `${BLOCS[b.nom]} : ${duree(b.duree_s)}, ${effort}`;
  const recup = b.recup_s ? `, puis ${Math.round(b.recup_s)} s de récupération` : "";
  return `${b.fois} fois ${duree(b.duree_s)}, ${effort}${recup}`;
}

export function texteExplication(e: Explication): string {
  switch (e.sujet) {
    case "phase":
      return `Phase : ${PHASES[e.phase].toLowerCase()}.`;
    case "longue":
      return `Sortie longue de ${km(e.distance_m)}. Ta plus longue des 30 derniers jours fait ${km(e.plus_longue_m)}.`;
    case "allegee":
      return "Semaine allégée, comme une semaine sur quatre. C'est un choix de prudence.";
    case "reprise":
      return `Reprise après ${e.jours} ${e.jours > 1 ? "jours" : "jour"} d'arrêt, semaine ${e.rang} sur ${e.total} : moins de volume, rien de dur. C'est un choix de prudence.`;
    case "affutage":
      return "Affûtage : moitié moins de volume, sans supprimer l'intensité.";
    case "semaine_de_course":
      return "Semaine de course : deux sorties courtes et faciles, rien la veille.";
    case "apres_course":
      return "Après ta course : deux jours sans courir, puis deux sorties faciles.";
    case "etat_orange":
      return "Ton état du jour est orange : pas de séance dure cette semaine.";
    case "deja_commencee":
      return "La semaine est entamée : les séances passées ne sont pas rattrapées.";
    case "raccourcies":
      return "Le temps libre est court : les séances sont raccourcies.";
    case "retirees":
      return `Faute de place, retiré cette semaine : ${e.types.map((t) => NOMS_SEANCE[t].toLowerCase()).join(", ")}.`;
  }
}
type Avis = { cle: string; titre: string; texte: string };
export const avisBloquee = ({ seance: s, choix: [c] }: Blocage): Avis => ({
  cle: `bloquee:${s.id}:${s.debut_utc}`,
  titre: `Le travail bloque : ${s.titre}`,
  texte: `${dateLongue(s.jour)}. ${c ? `Autre possibilité : ${texteCreneau(c, duree(versionCourte(s).duree_s))}.` : "Aucun autre créneau cette semaine."}`,
});
export const avisAllegee = (id: string, s: Seance, motifs: Motif[]): Avis => ({
  cle: `allegee:${id}`,
  titre: s.etat === "annulee" ? `Repos : ${s.titre} annulée` : `Séance allégée : ${s.titre}, ${duree(s.duree_s)}`,
  texte: `Raison : ${motifs.map((m) => MOTIFS[m]).join(", ")}. Tu peux revenir en arrière dans Train-it.`,
});
export const REFUS: Record<Extract<Proposition, { possible: false }>["raison"], string> = {
  pause: "Ton plan est en pause. Reprends-le pour recevoir une semaine adaptée.",
  passee: "Cette semaine est passée.",
  niveau: "Train-it ne connaît pas ton niveau des 30 derniers jours. Indique-le dans tes disponibilités.",
  repos: "Ton état du jour est rouge : repos. La semaine se proposera quand ton ressenti ira mieux.",
  complete: "Cette semaine est déjà complète.",
  aucun_creneau: "Aucun créneau libre cette semaine avec tes disponibilités.",
};
export const texteCreneau = (c: AutreCreneau, duree_courte: string) =>
  `${dateLongue(c.jour)} à ${heure(c.debut_utc)}${c.courte ? `, version courte de ${duree_courte}` : ""}`;
