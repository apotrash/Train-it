/** Seul fichier qui parle à Rust. L'app iPhone aura le sien, avec les mêmes fonctions. */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Etape, Lecture, PointTrace, SeanceDictee } from "@train-it/domaine";
import type { Base, Depot } from "@train-it/donnees";

export const base: Base = {
  lire: (sql, parametres = []) => invoke("base_lire", { sql, parametres }),
  ecrire: (operations) => invoke("base_ecrire", { operations }),
  courbes: (sortie) => invoke("courbes_lire", { sortie }),
  rangerOriginal: (nom, octets) => invoke("original_ranger", octets, { headers: { nom: encodeURIComponent(nom) } }),
  lireOriginal: (empreinte) => invoke("original_lire", { empreinte }),
};

export type EtatSauvegarde = {
  active: boolean;
  dossier: string | null;
  dossier_present: boolean;
  derniere: string | null;
  dernier_essai: string | null;
};
export type Copie = { fichier: string; jour: string; octets: number };

export const sauvegarde = {
  etat: () => invoke<EtatSauvegarde>("sauvegarde_etat"),
  phrase: () => invoke<string>("sauvegarde_phrase"),
  activer: (phrase: string) => invoke<void>("sauvegarde_activer", { phrase }),
  choisirDossier: (chemin: string) => invoke<void>("sauvegarde_dossier", { chemin }),
  maintenant: () => invoke<void>("sauvegarde_maintenant"),
  essayer: () => invoke<void>("sauvegarde_essayer"),
  copies: (dossier: string | null) => invoke<Copie[]>("sauvegarde_copies", { dossier }),
  restaurer: (fichier: string, phrase: string) => invoke<void>("sauvegarde_restaurer", { fichier, phrase }),
};

export const donnees = {
  /** Rend le chemin du dossier créé dans Téléchargements. */
  exporter: () => invoke<string>("donnees_exporter"),
  /** Sans retour possible. Rend faux si Google n'a pas pu être prévenu. */
  supprimer: (sauvegardes: boolean) => invoke<boolean>("donnees_supprimer", { sauvegardes }),
};

export type Connexion = {
  service: string;
  etat: "absente" | "active" | "autorisation_expiree" | "en_erreur";
  derniere_reussite: string | null;
  message: string | null;
};

export type Identifiants = { client_id: string; client_secret: string; agendas: string[] };

export const agenda = {
  /** Répond quand l'accès est donné dans le navigateur. Sans identifiants, reprend ceux du trousseau. */
  connecter: (identifiants: Identifiants | null) => invoke<void>("agenda_connecter", { identifiants }),
  abandonner: () => invoke<void>("agenda_abandonner"),
  /** Rend faux si Google n'a pas pu être prévenu. */
  deconnecter: () => invoke<boolean>("agenda_deconnecter"),
};

export const avis = {
  actifs: () => invoke<boolean>("avis_etat"),
  /** Rend faux si macOS n'a pas donné son accord. */
  regler: (actif: boolean) => invoke<boolean>("avis_regler", { actif }),
  /** `vu` : la personne a la fenêtre sous les yeux, rien ne s'affiche mais l'avis est retenu. */
  envoyer: (a: { cle: string; titre: string; texte: string }, vu: boolean) =>
    invoke<boolean>("avis_envoyer", { ...a, vu }),
};

export type Apparence = "mac" | "clair" | "sombre";

export const systeme = {
  connexions: () => invoke<Connexion[]>("connexions"),
  synchroniser: () => invoke<void>("synchroniser"),
  etat: () =>
    invoke<{ version: string; disque_chiffre: boolean | null; dossier: string; memoire_mo: number | null }>(
      "systeme_etat",
    ),
  demarrageAuto: () => invoke<boolean>("demarrage_auto"),
  reglerDemarrageAuto: (actif: boolean) => invoke<void>("regler_demarrage_auto", { actif }),
  /** Montre la fenêtre et rend le temps d'ouverture en millisecondes. */
  pret: () => invoke<number>("pret"),
  ouvrirPage: (adresse: string) => invoke<void>("ouvrir_page", { adresse }),
  apparence: (choix: Apparence) => invoke<void>("apparence", { choix }),
  resumeDuJour: (texte: string) => invoke<void>("resume_du_jour", { texte }),
};

export type EtatIa = { cle_presente: boolean; depense_usd: number; plafond_usd: number };
export type CourseTrouvee = {
  nom: string;
  jour: string;
  lieu: string;
  distance_km: string;
  denivele_m: string;
  site: string;
};
export type ALire =
  | { type: "site"; adresse: string }
  | { type: "texte"; texte: string }
  | { type: "document"; empreinte: string; nom: string };

/** La clé part vers le trousseau et ne revient jamais ici. */
export const ia = {
  etat: () => invoke<EtatIa>("ia_etat"),
  rangerCle: (cle: string) => invoke<void>("ia_ranger_cle", { cle }),
  oublierCle: () => invoke<void>("ia_oublier_cle"),
  reglerPlafond: (usd: number) => invoke<void>("ia_regler_plafond", { usd }),
  chercherCourse: (demande: string) =>
    invoke<{ courses: CourseTrouvee[] }>("course_chercher", { demande }).then((r) => r.courses),
  lireCourse: (course: string, quoi: ALire) => invoke<Lecture>("course_lire", { course, quoi }),
  composerSeance: (phrase: string) => invoke<SeanceDictee>("seance_composer", { phrase }),
};

/** L'app Claude de ce Mac, avec le compte de la personne. Elle ne passe jamais par la clé API. */
export const claude = {
  etat: () => invoke<{ autorise: boolean; dernier_acces: string | null }>("claude_etat"),
  /** Donne l'accès, puis ouvre l'extension dans l'app Claude. */
  autoriser: () => invoke<void>("claude_autoriser"),
  couper: () => invoke<void>("claude_couper"),
  depots: () => invoke<Depot[]>("claude_depots"),
  retirer: (id: string) => invoke<void>("claude_retirer", { id }),
};

export type Zone = { nom: string; octets: number; recue_le: string };
export type EtatItineraires = {
  moteur: boolean;
  zones: Zone[];
  /** `zone` vaut `null` pendant l'installation du moteur. */
  en_cours: { zone: string | null; recus: number; total: number | null } | null;
};
export type Lieu = { nom: string; lat: number; lon: number };

export const itineraires = {
  etat: () => invoke<EtatItineraires>("itineraire_etat"),
  /** Installe le moteur s'il manque, puis reçoit les zones. Répond quand tout est là. */
  telecharger: (zones: readonly string[]) => invoke<void>("itineraire_telecharger", { zones }),
  abandonner: () => invoke<void>("itineraire_abandonner"),
  supprimerZone: (zone: string) => invoke<void>("itineraire_supprimer_zone", { zone }),
  /** `points` est vide s'il manque le moteur ou des zones. Leur altitude est celle, approximative, du moteur. */
  calculer: async (
    etapes: readonly Etape[],
    difficulte: number,
  ): Promise<{ points: PointTrace[]; manquantes: string[] }> => {
    type Recu = { points: [number, number, number | null][]; manquantes: string[] };
    const r = await invoke<Recu>("itineraire_calculer", { etapes, difficulte });
    return { ...r, points: r.points.map(([lon, lat, alt]) => ({ lat, lon, alt: alt ?? Number.NaN })) };
  },
  altitudes: (points: readonly PointTrace[]) =>
    invoke<(number | null)[]>("itineraire_altitudes", { points: points.map((p) => [p.lon, p.lat]) }),
  lieux: (demande: string) => invoke<Lieu[]>("itineraire_lieux", { demande }),
  /** Copie la trace dans Téléchargements. Rend son chemin. */
  exporter: (empreinte: string, nom: string) => invoke<string>("gpx_exporter", { empreinte, nom }),
};

export const surModification = (f: () => void) => listen("donnees-modifiees", f);

/** Code stable de l'erreur, donné par Rust. */
export function codeErreur(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e ? String(e.code) : "inattendue";
}
