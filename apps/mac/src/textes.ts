/** Mots et formats affichés. Un terme change ici, pas dans les écrans. */
import {
  type Alerte,
  type AlerteCourse,
  type AutreCreneau,
  type Bloc,
  type CarteDepart,
  type ChampCourse,
  type Cible,
  type EtatDuJour,
  type Explication,
  type Motif,
  type NatureRappel,
  NOMS_SEANCE,
  type NomPhase,
  type Passage,
  type Proposition,
  type RaisonPause,
  type Seance,
  type Sport,
  type TypeSeance,
  type ValeurCourse,
  type Vigilance,
  versionCourte,
  ZONES_DOULEUR,
  type ZoneDouleur,
} from "@train-it/domaine";
import type { AjustementPasse, Blocage, Decision, OrigineFc } from "@train-it/donnees";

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
export const DECISIONS: Record<Decision, string> = {
  appliquee: "Changé par Train-it",
  proposee: "Proposé",
  acceptee: "Choisi par toi",
  refusee: "Annulé par toi",
  defaite: "Retiré par Train-it, car ton état a changé",
};
export const texteRaison = (raison: string) =>
  raison === "creneau_occupe"
    ? "le travail bloquait le créneau"
    : raison
        .split(",")
        .map((m) => MOTIFS[m as Motif] ?? m)
        .join(", ");
export const ORIGINES_FC: Record<OrigineFc, string> = {
  inconnue: "Je ne sais pas",
  effort: "Mesurée pendant un effort maximal",
  montre: "Estimée par ma montre",
  formule: "Estimée par une formule",
};
export const APPARENCES = { mac: "Comme le Mac", clair: "Clair", sombre: "Sombre" };
export const PAUSES: Record<RaisonPause, string> = {
  maladie: "Maladie",
  blessure: "Blessure",
  vacances: "Vacances",
  autre: "Autre",
};
const ERREURS: Record<string, string> = {
  aucun_jour: "Choisis au moins un jour.",
  heures_inversees: "L'heure au plus tard doit venir après l'heure au plus tôt.",
  zones_incompletes: "Remplis les quatre limites de zone, ou laisse-les toutes vides.",
  zones_desordonnees: "Chaque limite de zone doit dépasser la précédente et rester sous ta FC maximale.",
  poids_invalide: "Le poids doit être entre 30 et 250 kg.",
  sortie_a_venir: "Le jour de la sortie ne peut pas être dans le futur.",
  sans_bloc: "Il faut au moins une partie.",
  duree_bloc: "Chaque partie doit durer au moins une seconde, et la séance au moins une minute.",
  repetitions: "Une récupération demande au moins deux répétitions, et 100 au plus.",
  effort_inverse: "L'effort va de 1 à 10, du plus facile au plus dur.",
  cible_invalide: "Vérifie la cible : FC de 60 à 240 bpm, ou allure de 2:00 à 30:00 par km, la plus rapide d'abord.",
  seance_incomprise: "Cette phrase ne décrit pas une séance. Précise la durée et le type d'effort.",
  confirmation_absente: "Écris le mot supprimer pour confirmer.",
  phrase_invalide: "Cette phrase ne correspond pas. Vérifie les douze mots et leur ordre.",
  dossier_absent: "Le dossier de sauvegarde est introuvable.",
  sauvegarde_illisible: "Cette sauvegarde est abîmée. Essaie une date plus ancienne.",
  base_plus_recente: "Ces données viennent d'une version plus récente de Train-it. Mets l'app à jour.",
  cle_absente: "Ajoute d'abord ta clé Claude dans Réglages, Textes de l'IA.",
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
  identifiants_refuses: "Google ne reconnaît pas ces identifiants. Recopie-les depuis ton projet Google.",
  autorisation_refusee: "L'accès n'a pas été donné. Rien n'est connecté.",
  connexion_abandonnee: "Connexion abandonnée.",
  connexion_expiree: "Pas de réponse dans le navigateur depuis cinq minutes. Recommence quand tu veux.",
  service_injoignable: "Le service ne répond pas. Vérifie ta connexion Internet.",
  altitudes_absentes: "L'IGN ne connaît aucune altitude sur cette trace. Elle est sans doute hors de France.",
  chemin_introuvable:
    "Aucun chemin ne relie ces points à cette difficulté. Déplace un point, choisis la ligne droite ou augmente la difficulté.",
  parcours_incomplet: "Pose au moins deux points reliés avant d'enregistrer.",
  moteur_en_panne: "Le moteur de tracé s'est arrêté. Réessaie, ou retélécharge-le dans Réglages, Cartes.",
  telechargement_abandonne: "Téléchargement abandonné.",
  telechargement_abime: "Le fichier reçu est incomplet ou différent de celui attendu. Rien n'a été installé.",
  doublon: "Cet élément existe déjà.",
  claude_absent: "L'app Claude ne s'est pas ouverte. Installe-la depuis claude.com, puis recommence.",
  proposition_perimee: "Le planning a changé depuis cette proposition. Elle ne peut plus s'appliquer.",
  proposition_bloquee: "Un garde-fou bloque cette séance. Demande autre chose à Claude, ou compose-la dans Planning.",
  avis_attendu: "Tu as signalé un signe d'alerte. Confirme d'abord l'accord d'un médecin dans Aujourd'hui.",
  trousseau: "Le trousseau du Mac a refusé l'accès.",
};
export const SERVICES: Record<string, string> = { google_agenda: "Google Agenda" };
export const DIFFICULTES: Record<string, string> = {
  1: "T1, chemins faciles",
  2: "T2, sentiers de montagne",
  3: "T3, sentiers exigeants, parfois exposés",
  4: "T4, sentiers raides, mains parfois utiles",
  5: "T5, terrain alpin exigeant",
  6: "T6, terrain alpin difficile",
};
/** Zones de 5 degrés qui couvrent la France métropolitaine. */
export const ZONES_FRANCE: Record<string, string> = {
  E0_N45: "Bassin parisien, Centre, Auvergne",
  E5_N45: "Jura, Vosges, Alpes du Nord",
  E5_N40: "Alpes du Sud, Provence, Corse",
  E0_N40: "Pyrénées, Cévennes, Languedoc",
  W5_N45: "Bretagne, Normandie, Vendée",
  W5_N40: "Pays basque, Landes",
};
export const texteCarte = (nom: string) => ZONES_FRANCE[nom] ?? `Zone ${nom}`;
export const ALTITUDES = {
  fichier: "Altitudes du fichier reçu",
  ign: "Altitudes de l'IGN",
  aucune: "Aucune altitude dans cette trace",
};
export const texteManquantes = (part: number) =>
  `L'IGN ne connaît pas l'altitude de ${Math.max(1, Math.round(part * 100))} % du parcours, sans doute hors de France. Le dénivelé y est moins sûr.`;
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

export const texteZone = (zone: string | null) =>
  zone === null ? "Endroit non précisé" : (ZONES_DOULEUR[zone as ZoneDouleur] ?? zone);
export function texteVigilance(v: Vigilance): string {
  switch (v.sujet) {
    case "douleur":
      return `douleur notée ${v.jours} jours en deux semaines (${texteZone(v.zone).toLowerCase()}). Si elle dure, consulte un professionnel de santé.`;
    case "sortie_longue":
      return `sortie de ${km(v.distance_m)} ${dateLongue(v.jour)}, au-delà des ${km(v.limite_m)} conseillés. Garde la prochaine plus courte.`;
    case "hausse":
      return `${v.mesure === "duree" ? "temps de course" : "dénivelé"} en hausse de ${Math.round(v.hausse_pct)} % par rapport aux quatre semaines précédentes.`;
  }
}

export function texteAlerteCourse(a: AlerteCourse): string {
  return a.regle === "courses_trop_proches"
    ? `À ${a.jours} jours seulement de ${a.autre} : la récupération sera courte.`
    : `Distance ambitieuse pour le moment. Au rythme de progression prudent, ta plus longue sortie atteindrait environ ${km(a.atteignable_m)} d'ici là.`;
}

const nu = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Vrai si chaque mot demandé figure dans le texte, sans tenir compte des accents ni des majuscules. */
export const correspond = (texte: string, demande: string): boolean => {
  const t = nu(texte);
  return nu(demande)
    .split(/\s+/)
    .every((m) => t.includes(m));
};

const nombre = (v: number, decimales = 0) =>
  v.toLocaleString("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

export const ABSENT = "Pas de mesure";
export const km = (m: number) => `${nombre(m / 1000, 1)} km`;
export const metres = (m: number) => `${nombre(m)} m`;
export const kilos = (kg: number) => `${nombre(kg, 1)} kg`;
export const litres = (ml: number) => `${nombre(ml / 1000, 1)} L`;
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
export const megaoctets = (o: number) => `${nombre(o / 1e6)} Mo`;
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
/** À la seconde près : une répétition de 30 s ne s'arrondit pas à la minute. */
const dureePrecise = (s: number): string => {
  if (s % 60 === 0) return duree(s);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};
export const NATURES_BLOC: Record<Bloc["nom"], string> = {
  echauffement: "Échauffement",
  effort: "Effort",
  facile: "Allure régulière",
  retour: "Retour au calme",
  renforcement: "Renforcement",
};
export const CIBLES = { aucune: "Effort ressenti seul", fc: "FC, en bpm", allure: "Allure, en min:s par km" };
const texteCible = ({ sur, de, a }: Cible) =>
  sur === "fc" ? `, entre ${de} et ${a} bpm` : `, entre ${allure(de)} et ${allure(a)}`;
export function texteBloc(b: Bloc): string {
  const effort = `effort ${b.effort[0]} à ${b.effort[1]} sur 10${b.cible ? texteCible(b.cible) : ""}`;
  if (!b.fois) return `${BLOCS[b.nom]} : ${dureePrecise(b.duree_s)}, ${effort}`;
  const recup = b.recup_s ? `, puis ${dureePrecise(b.recup_s)} de récupération` : "";
  return `${b.fois} fois ${dureePrecise(b.duree_s)}, ${effort}${recup}`;
}

export function texteExplication(e: Explication): string {
  switch (e.sujet) {
    case "phase":
      return `Phase : ${PHASES[e.phase].toLowerCase()}.`;
    case "longue":
      return `Sortie longue de ${km(e.distance_m)}. Ta plus longue des 30 derniers jours fait ${km(e.plus_longue_m)}.`;
    case "calage":
      return "Semaine de calage : rien de dur, et aucune sortie plus longue que ta plus longue récente. C'est un choix de prudence.";
    case "sans_dure":
      return "Que des sorties faciles tant que ton corps s'habitue à courir. C'est un choix de prudence.";
    case "marche_course":
      return "Tu alternes une minute de course facile et deux minutes de marche. Dans deux semaines, Train-it te demandera où tu en es. C'est un choix de prudence.";
    case "sorties":
      return `Sorties prévues : ${e.prevues}, pour ${e.voulues} souhaitées. J'en ajoute une à la fois, après trois semaines tenues. C'est un choix de prudence.`;
    case "facile":
      return `Sortie facile de ${km(e.distance_m)}, un peu plus longue car tes dernières semaines sont régulières.`;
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
export const avisResume = (semaine: string): Avis => ({
  cle: `resume:${semaine}`,
  titre: "Ta semaine est résumée",
  texte: "Deux minutes pour la relire et préparer la suivante.",
});
/** « Côtes, 1 h 00 devient Endurance facile, 40 min ». Les champs absents n'ont pas changé. */
export function texteChangement({ avant, apres, seance }: AjustementPasse): string {
  const dire = (s: Partial<Seance>) => {
    if (s.etat === "annulee") return "repos";
    const quand = s.jour && `${dateLongue(s.jour)}${s.debut_utc ? ` à ${heure(s.debut_utc)}` : ""}`;
    return [s.titre ?? seance.titre, duree(s.duree_s ?? seance.duree_s), quand].filter(Boolean).join(", ");
  };
  return `${dire(avant)} devient ${dire(apres)}.`;
}
export const REFUS: Record<Extract<Proposition, { possible: false }>["raison"], string> = {
  pause: "Ton plan est en pause. Reprends-le pour recevoir une semaine adaptée.",
  passee: "Cette semaine est passée.",
  niveau: "Train-it ne connaît pas ton niveau des 30 derniers jours. Indique-le dans tes disponibilités.",
  avis_medical: "Vois d'abord un médecin. Ta course et tes réponses sont gardées.",
  repos: "Ton état du jour est rouge : repos. La semaine se proposera quand ton ressenti ira mieux.",
  complete: "Cette semaine est déjà complète.",
  aucun_creneau: "Aucun créneau libre cette semaine avec tes disponibilités.",
};
/** À quoi sert une séance, en une phrase. */
export const UTILITES: Record<TypeSeance, string> = {
  endurance: "Courir sans forcer, en pouvant parler : c'est la base du plan.",
  longue: "Habituer ton corps à durer, sans chercher la vitesse.",
  cotes: "Monter plus fort, pour que les montées de ta course coûtent moins.",
  seuil: "Tenir plus longtemps une allure soutenue.",
  marche: "Monter en marchant vite, comme en course.",
  descente: "Préparer tes cuisses et ton pied aux descentes.",
  renforcement: "Rendre tes jambes et ton dos plus solides.",
};
export const texteNiveau = (sorties: number, habituelle_m: number, habituelle_s: number) =>
  `Environ ${km(sorties * habituelle_m)} par semaine, à ${allure(habituelle_s / (habituelle_m / 1000))}.`;
export const textePreparation = (p: { semaines: number; completes: number }) =>
  `Préparation courte : ${p.semaines} semaines, contre ${p.completes} pour le plan complet. Chaque phase sera réduite. Une distance plus courte ou une date plus lointaine serait plus prudente.`;
export const CARTES_DEPART: Record<CarteDepart, { titre: string; texte: string; action: string | null }> = {
  premiere_seance: {
    titre: "Ta première séance arrive",
    texte:
      "Lis son contenu avant de partir. L'effort va de 1 à 10 : jusqu'à 4, tu peux parler en courant. Rien n'oblige à aller plus vite.",
    action: "Voir ma semaine",
  },
  noter_seance: {
    titre: "Après ta séance",
    texte:
      "Touche C'est fait, puis corrige la durée et la distance. La suite du plan part de ce que tu as vraiment couru.",
    action: null,
  },
  ressenti_sortie: {
    titre: "Raconte ta première sortie",
    texte:
      "Note l'effort et les douleurs : vingt secondes suffisent. Une douleur, même légère, allège la séance suivante.",
    action: "Ouvrir mes sorties",
  },
  etat_du_matin: {
    titre: "Comment te sens-tu ce matin ?",
    texte: "Réponds plus bas. Par exemple, une fatigue de 7 sur 10 ou plus raccourcit la séance du jour.",
    action: null,
  },
  agenda: {
    titre: "Évite tes heures de travail",
    texte:
      "Relie Google Agenda : les prochaines semaines se placeront autour de tes rendez-vous. Train-it voit seulement les heures occupées. Compte une dizaine de minutes, une seule fois.",
    action: "Relier mon agenda",
  },
  sortie_longue: {
    titre: "Prépare ta sortie longue",
    texte: "Regarde quoi boire et manger dans la séance, puis choisis ou dessine un parcours.",
    action: "Choisir un parcours",
  },
  semaine_suivante: {
    titre: "Prépare la semaine suivante",
    texte: "Propose-la, relis-la, garde-la. Ensuite, tu sais tout faire et ces conseils s'arrêtent.",
    action: "Ouvrir la semaine",
  },
};
export const texteCreneau = (c: AutreCreneau, duree_courte: string) =>
  `${dateLongue(c.jour)} à ${heure(c.debut_utc)}${c.courte ? `, version courte de ${duree_courte}` : ""}`;
