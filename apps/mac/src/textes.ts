/** Mots et formats affichés. Un terme change ici, pas dans les écrans. */
import type {
  Alerte,
  AlerteCourse,
  ChampCourse,
  EtatDuJour,
  Motif,
  NatureRappel,
  NomPhase,
  Passage,
  Sport,
  TypeSeance,
  ValeurCourse,
} from "@train-it/domaine";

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
export const CHAMPS: Record<ChampCourse, string> = {
  nom: "Nom",
  jour: "Date",
  heure_depart: "Heure de départ",
  lieu: "Lieu de départ",
  distance_m: "Distance",
  denivele_m: "Dénivelé positif",
  temps_max_s: "Temps maximal",
  inscription_debut: "Ouverture des inscriptions",
  inscription_fin: "Clôture des inscriptions",
  prix: "Prix",
  passages: "Ravitaillements et barrières horaires",
  materiel: "Matériel obligatoire",
};
export const RAPPELS: Record<NatureRappel, string> = {
  inscription: "S'inscrire",
  transport: "Réserver transport et logement",
  justificatif: "Préparer le justificatif de santé demandé",
  materiel: "Réunir le matériel obligatoire",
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
  cle_absente: "Ajoute d'abord ta clé Claude dans Moi.",
  cle_refusee: "Cette clé Claude est refusée. Vérifie-la dans ton compte Claude Console.",
  credits_epuises: "Ton compte Claude Console n'a plus de crédits.",
  plafond_atteint: "Le plafond de dépense du mois ne permet pas cet appel. Tu peux remplir la fiche à la main.",
  reseau: "Pas de réponse du réseau. Réessaie plus tard, ou remplis la fiche à la main.",
  ia_indisponible: "Le service Claude ne répond pas correctement. Réessaie plus tard, ou remplis la fiche à la main.",
  reponse_inexploitable: "La lecture n'a rien donné d'exploitable. Réessaie, ou remplis la fiche à la main.",
  site_illisible: "Ce site ne se lit pas automatiquement. Dépose le règlement en PDF, ou colle le texte de la page.",
  document_refuse: "Il faut un fichier PDF de 20 Mo au plus.",
  rien_a_lire: "Donne un lien, un PDF ou un texte.",
  gpx_illisible: "Ce fichier ne contient pas de trace GPX.",
  adresse_invalide: "L'adresse doit commencer par https:// ou http://.",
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

export function texteAlerteCourse(a: AlerteCourse): string {
  return a.regle === "courses_trop_proches"
    ? `À ${a.jours} jours seulement de ${a.autre} : la récupération sera courte.`
    : `Distance ambitieuse pour le moment. Au rythme de progression prudent, ta plus longue sortie atteindrait environ ${km(a.atteignable_m)} d'ici là.`;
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
export const date = (jour: string) => `${dateLongue(jour)} ${jour.slice(0, 4)}`;
export const dollars = (v: number) => `${nombre(v, 2)} $`;
export const A_COMPLETER = "à compléter";

const passage = (p: Passage) =>
  [
    p.km === null ? p.nom : `km ${p.km.toLocaleString("fr-FR")}, ${p.nom}`,
    p.ravitaillement && "ravitaillement",
    p.barriere && `barrière ${p.barriere}`,
  ]
    .filter(Boolean)
    .join(", ");

export function valeurCourse(champ: ChampCourse, v: ValeurCourse | undefined): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) return A_COMPLETER;
  if (typeof v === "number") {
    if (champ === "distance_m") return km(v);
    return champ === "temps_max_s" ? duree(v) : metres(v);
  }
  if (typeof v === "string") {
    return champ === "jour" || champ === "inscription_debut" || champ === "inscription_fin" ? date(v) : v;
  }
  return v.map((e) => (typeof e === "string" ? e : passage(e))).join(" ; ");
}
