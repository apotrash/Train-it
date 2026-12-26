/** Gestes de la personne. Chacun est complet : il enregistre, applique les règles et garde la raison. */
import {
  type Alerte,
  adapter,
  ajouterJours,
  analyser,
  avecNiveau,
  type Changement,
  type Course,
  changements,
  controler,
  type EtatDuJour,
  etatDuJour,
  type Jour,
  type Lecture,
  type Mesures,
  type Motif,
  type NatureRappel,
  type Niveau,
  type NomIndicateur,
  REGLE_ETAT,
  type Ressenti,
  relectureDue,
  type Seance,
  type Sortie,
  type Source,
  seanceRealisee,
  type Trace,
  VERSIONS,
  verifierSeance,
} from "@train-it/domaine";
import { type Base, nouvelId, type Operation, type Valeur } from "./base.ts";
import { enBase64, encoder } from "./courbes.ts";
import * as lire from "./lectures.ts";
import { saisieCorrespondante } from "./saisie.ts";

export type SortieAImporter = Omit<Sortie, "id" | "original" | "seance_id" | "titre" | "ignoree"> & {
  mesures: Mesures;
};

/** Enregistre une sortie avec ses mesures et ses indicateurs. Reçue deux fois, elle n'est gardée qu'une fois. */
export async function importerSortie(
  b: Base,
  s: SortieAImporter,
  original: string | null,
): Promise<{ id: string; nouvelle: boolean }> {
  const connue = await b.lire<{ id: string }>("SELECT id FROM sorties WHERE cle = ?", [s.cle]);
  if (connue[0]) return { id: connue[0].id, nouvelle: false };
  const { mesures, ...champs } = s;
  const saisie = await saisieCorrespondante(b, s);
  const id = saisie?.id ?? nouvelId();
  const realisee = saisie?.seance_id
    ? await lire.seance(b, saisie.seance_id)
    : seanceRealisee(s, await lire.seancesEntre(b, s.jour, s.jour));
  const ops: Operation[] = [
    { action: "enregistrer", table: "sorties", id, champs: { ...champs, original, seance_id: realisee?.id ?? null } },
    ...calculs(id, mesures, realisee?.type === "endurance"),
  ];
  if (realisee) ops.push({ action: "enregistrer", table: "seances", id: realisee.id, champs: { etat: "faite" } });
  await b.ecrire(ops);
  return { id, nouvelle: true };
}

function calculs(id: string, m: Mesures, facile: boolean): Operation[] {
  const a = analyser(m, facile);
  return [
    { action: "courbes", sortie_id: id, base64: enBase64(encoder(m)) },
    ...(Object.keys(VERSIONS) as NomIndicateur[]).map(
      (nom): Operation => ({
        action: "indicateur",
        sortie_id: id,
        nom,
        version: VERSIONS[nom],
        valeur: a[nom] as Valeur,
      }),
    ),
  ];
}

/** Recalcule les sorties dont une formule a changé, ou à qui il manque un indicateur. Rend leur nombre. */
export async function recalculerAnciennes(b: Base): Promise<number> {
  const a_jour = Object.entries(VERSIONS)
    .map(([nom, v]) => `(i.nom = '${nom}' AND i.version = ${v})`)
    .join(" OR ");
  const anciennes = await b.lire<{ id: string; type: string | null }>(
    `SELECT s.id, p.type FROM sorties s JOIN courbes c ON c.sortie_id = s.id LEFT JOIN seances p ON p.id = s.seance_id
     WHERE s.supprime_le IS NULL AND (SELECT count(*) FROM indicateurs i WHERE i.sortie_id = s.id AND (${a_jour})) < ?`,
    [Object.keys(VERSIONS).length],
  );
  for (const s of anciennes) await b.ecrire(calculs(s.id, await lire.mesures(b, s.id), s.type === "endurance"));
  return anciennes.length;
}

export type NouvelleSeance = Omit<Seance, "id" | "etat" | "origine">;

/** Garde-fous à montrer avant d'enregistrer. */
export async function alertesSeance(b: Base, s: Seance): Promise<Alerte[]> {
  const [autres, sorties, niveau] = await Promise.all([
    lire.seancesEntre(b, ajouterJours(s.jour, -3), ajouterJours(s.jour, 3)),
    lire.sorties(b),
    lire.reglage<Niveau | null>(b, "plan.niveau", null),
  ]);
  return verifierSeance(s, autres, avecNiveau(sorties, niveau));
}

export async function enregistrerSeance(b: Base, champs: Partial<NouvelleSeance>, id?: string): Promise<string> {
  return (await b.ecrire([{ action: "enregistrer", table: "seances", ...(id ? { id } : {}), champs }]))[0]!;
}

export const supprimer = (b: Base, table: "seances" | "courses" | "sorties" | "pesees" | "traces", id: string) =>
  b.ecrire([{ action: "supprimer", table, id }]);
export const retablir = (b: Base, table: "seances" | "courses" | "sorties" | "pesees" | "traces", id: string) =>
  b.ecrire([{ action: "retablir", table, id }]);

export type NouvelleCourse = Pick<Course, "nom" | "jour" | "role"> & Partial<Omit<Course, "id">>;

/** Désigner une course principale fait de l'ancienne une course d'étape. */
export async function enregistrerCourse(b: Base, champs: NouvelleCourse, id?: string): Promise<string> {
  const ops: Operation[] = [];
  if (champs.role === "principale") {
    for (const c of await lire.courses(b)) {
      if (c.role === "principale" && c.id !== id) {
        ops.push({ action: "enregistrer", table: "courses", id: c.id, champs: { role: "etape" } });
      }
    }
  }
  ops.push({ action: "enregistrer", table: "courses", ...(id ? { id } : {}), champs });
  return (await b.ecrire(ops)).at(-1)!;
}

const changerCourse = (b: Base, id: string, champs: Partial<Course>) =>
  b.ecrire([{ action: "enregistrer", table: "courses", id, champs: champs as Record<string, Valeur> }]);

export const cocherRappel = (b: Base, c: Course, nature: NatureRappel, fait: boolean) =>
  changerCourse(b, c.id, {
    rappels_faits: fait ? [...new Set([...c.rappels_faits, nature])] : c.rappels_faits.filter((n) => n !== nature),
  });

/** Relit le site d'une course. Rien ne change dans la fiche : les écarts attendent la décision de la personne. */
export async function relireCourse(b: Base, c: Course, lireSite: LireSite, instant: string): Promise<boolean> {
  const l = await lireSite(c);
  // La lecture dure parfois des minutes : la fiche a pu changer entre-temps.
  const actuelle = (await lire.courses(b)).find((x) => x.id === c.id);
  if (!actuelle) return l !== null;
  await changerCourse(b, c.id, {
    relue_le: instant,
    relecture_reussie: l !== null,
    // Une relecture manquée garde les changements déjà signalés.
    ...(l && { changements: changements(actuelle, controler(l), l) }),
  });
  return l !== null;
}

/** Met en attente ce qu'un document dit de différent, en plus des écarts déjà signalés. Rend leur nombre. */
export async function proposerChangements(b: Base, c: Course, l: Lecture): Promise<number> {
  const trouves = changements(c, controler(l), l);
  const autres = c.changements.filter((x) => trouves.every((t) => t.champ !== x.champ));
  await changerCourse(b, c.id, { changements: [...autres, ...trouves] });
  return trouves.length;
}

/** Rend `null` si le site ne peut pas être lu. Toute autre panne arrête la relecture, qui reprendra plus tard. */
export type LireSite = (c: Course) => Promise<Lecture | null>;

export async function relireCoursesDues(b: Base, jour: Jour, lireSite: LireSite, instant: string): Promise<void> {
  for (const c of await lire.courses(b)) {
    if (relectureDue(c, jour)) await relireCourse(b, c, lireSite, instant);
  }
}

/** Accepter change la fiche, donc le décompte et les phases. Refuser garde la valeur et ne la propose plus. */
export function deciderChangement(b: Base, c: Course, ch: Changement, accepte: boolean): Promise<string[]> {
  const { champ, apres, source } = ch;
  const actuelle = c.sources[champ] ?? { page: null, lu_le: source.lu_le, extrait: null, verifie: true };
  return changerCourse(b, c.id, {
    ...(accepte && { [champ]: apres }),
    sources: { ...c.sources, [champ]: accepte ? source : { ...actuelle, refusee: apres } },
    changements: c.changements.filter((x) => x.champ !== champ),
  });
}

/** Attache la trace. Elle complète la distance et le dénivelé absents, sans remplacer ceux qui sont connus. */
export function attacherTrace(
  b: Base,
  c: Course,
  t: Pick<Trace, "distance_m" | "denivele_m">,
  fichier: { nom: string; empreinte: string },
  instant: string,
) {
  const source: Source = { page: fichier.nom, lu_le: instant, extrait: null, verifie: true };
  const manque = (["distance_m", "denivele_m"] as const).filter((n) => c[n] === null && t[n] !== null);
  return changerCourse(b, c.id, {
    trace: fichier.empreinte,
    ...Object.fromEntries(manque.map((n) => [n, Math.round(t[n]!)])),
    sources: { ...c.sources, ...Object.fromEntries(manque.map((n) => [n, source])) },
  });
}

export type SaisieRessenti = Partial<Omit<Ressenti, "jour" | "moment" | "sortie_id">>;

/** Enregistre le ressenti puis applique tout de suite les règles à la prochaine séance. */
export async function noterRessenti(
  b: Base,
  aujourdhui: Jour,
  { jour, sortie_id }: { jour: Jour; sortie_id: string | null },
  saisie: SaisieRessenti,
): Promise<EtatDuJour> {
  const moment = sortie_id === null ? "matin" : "apres";
  const [existant] = await b.lire<{ id: string }>(
    `SELECT id FROM ressentis WHERE supprime_le IS NULL AND moment = ? AND ${sortie_id === null ? "jour" : "sortie_id"} = ?`,
    [moment, sortie_id ?? jour],
  );
  await b.ecrire([
    existant
      ? { action: "enregistrer", table: "ressentis", id: existant.id, champs: saisie }
      : { action: "enregistrer", table: "ressentis", champs: { ...saisie, jour, moment, sortie_id } },
  ]);
  // Un ressenti noté en retard compte pour la suite. Les séances passées ne changent jamais.
  return ajuster(b, aujourdhui);
}

export async function etatActuel(b: Base, jour: Jour): Promise<EtatDuJour> {
  const [r, s] = await Promise.all([lire.dernierRessenti(b, jour), lire.santeAvant(b, jour)]);
  return etatDuJour(jour, r, s);
}

type EnBase = { id: string; seance_id: string; avant: string; motifs: string; decision: string };

/**
 * Adapte le prochain jour de séance, aujourd'hui ou demain, renforcement compris. Repart toujours de la séance d'origine :
 * corriger un ressenti défait donc l'ajustement précédent au lieu d'en empiler un second.
 */
export async function ajuster(b: Base, jour: Jour): Promise<EtatDuJour> {
  const etat = await etatActuel(b, jour);
  const demain = ajouterJours(jour, 1);
  const precedents = await b.lire<EnBase>(
    `SELECT a.id, a.seance_id, a.avant, a.donnees ->> 'motifs' AS motifs, a.decision FROM ajustements a
     JOIN seances s ON s.id = a.seance_id
     WHERE s.supprime_le IS NULL AND s.jour BETWEEN ? AND ? AND a.donnees ->> 'jour' = ? AND a.decision IN ('appliquee', 'refusee')
     ORDER BY a.cree_le`,
    [jour, demain, jour],
  );
  const appliquees = precedents.filter((p) => p.decision === "appliquee");
  const origine = new Map(appliquees.map((a) => [a.seance_id, JSON.parse(a.avant) as Partial<Seance>]));
  const seances = (await lire.seancesEntre(b, jour, demain)).map((s) => ({ ...s, ...origine.get(s.id) }));
  const prochaine = seances.find((s) => s.etat === "prevue");
  const cibles = seances.filter((s) => s.etat === "prevue" && s.jour === prochaine?.jour);
  const motifs = JSON.stringify(etat.motifs);
  const ops: Operation[] = [];
  const gardees = new Set<string>();
  for (const a of appliquees) {
    if (a.motifs === motifs && cibles.some((s) => s.id === a.seance_id)) {
      gardees.add(a.seance_id);
      continue;
    }
    ops.push(
      {
        action: "enregistrer",
        table: "seances",
        id: a.seance_id,
        champs: origine.get(a.seance_id) as Record<string, Valeur>,
      },
      { action: "enregistrer", table: "ajustements", id: a.id, champs: { decision: "defaite" } },
    );
  }
  for (const s of cibles) {
    const changement = adapter(s, etat);
    // La personne a déjà refusé cet allègement pour les mêmes raisons : on ne l'impose pas une seconde fois.
    const refuse = precedents.some((p) => p.decision === "refusee" && p.seance_id === s.id && p.motifs === motifs);
    if (!changement || refuse || gardees.has(s.id)) continue;
    const avant = Object.fromEntries(Object.keys(changement).map((c) => [c, s[c as keyof Seance]]));
    ops.push(
      { action: "enregistrer", table: "seances", id: s.id, champs: changement },
      {
        action: "enregistrer",
        table: "ajustements",
        champs: {
          seance_id: s.id,
          regle: REGLE_ETAT.nom,
          regle_version: REGLE_ETAT.version,
          raison: etat.motifs.join(","),
          donnees: { jour, motifs: etat.motifs, couleur: etat.couleur, absentes: etat.absentes },
          avant,
          apres: changement,
          decision: "appliquee",
        },
      },
    );
  }
  if (ops.length > 0) await b.ecrire(ops);
  return etat;
}

export type Ajustement = {
  id: string;
  seance_id: string;
  raison: string;
  avant: Partial<Seance>;
  apres: Partial<Seance>;
};

export async function ajustementEnCours(b: Base, seance: string): Promise<Ajustement | null> {
  const [a] = await b.lire<Omit<Ajustement, "avant" | "apres"> & { avant: string; apres: string }>(
    `SELECT id, seance_id, raison, avant, apres FROM ajustements
     WHERE seance_id = ? AND decision = 'appliquee' ORDER BY cree_le DESC LIMIT 1`,
    [seance],
  );
  return a ? { ...a, avant: JSON.parse(a.avant), apres: JSON.parse(a.apres) } : null;
}

export type Decision = "appliquee" | "proposee" | "acceptee" | "refusee" | "defaite";
export type AjustementPasse = Ajustement & {
  le: string;
  decision: Decision;
  seance: Pick<Seance, "titre" | "jour" | "duree_s" | "debut_utc">;
  /** Seul le dernier changement d'une séance à venir se défait : un plus ancien rendrait un état déjà remplacé. */
  annulable: boolean;
};

/** Ce que l'app a changé et ce que la personne a choisi, du plus récent au plus ancien. */
export async function ajustementsPasses(b: Base, jour: Jour, limite = 100): Promise<AjustementPasse[]> {
  type Ligne = Pick<AjustementPasse, "id" | "seance_id" | "raison" | "le" | "decision"> &
    AjustementPasse["seance"] & { avant: string; apres: string; etat: Seance["etat"]; presente: number };
  const l = await b.lire<Ligne>(
    `SELECT a.id, a.seance_id, a.raison, a.cree_le AS le, a.decision, a.avant, a.apres,
       s.titre, s.jour, s.duree_s, s.debut_utc, s.etat, s.supprime_le IS NULL AS presente
     FROM ajustements a JOIN seances s ON s.id = a.seance_id
     WHERE a.supprime_le IS NULL ORDER BY a.cree_le DESC, a.id DESC LIMIT ?`,
    [limite],
  );
  const vues = new Set<string>();
  return l.map(({ titre, jour: prevu, duree_s, debut_utc, etat, presente, avant, apres, ...a }) => {
    const derniere = !vues.has(a.seance_id);
    vues.add(a.seance_id);
    return {
      ...a,
      avant: JSON.parse(avant),
      apres: JSON.parse(apres),
      seance: { titre, jour: prevu, duree_s, debut_utc },
      annulable:
        derniere &&
        a.decision === "appliquee" &&
        presente === 1 &&
        prevu >= jour &&
        (etat === "prevue" || etat === "annulee"),
    };
  });
}

/** Allègements décidés aujourd'hui par les règles, et toujours appliqués. */
export async function allegementsDuJour(
  b: Base,
  jour: Jour,
): Promise<{ id: string; motifs: Motif[]; seance: Seance }[]> {
  const l = await b.lire<{ id: string; seance_id: string; motifs: string }>(
    `SELECT a.id, a.seance_id, a.donnees ->> 'motifs' AS motifs FROM ajustements a JOIN seances s ON s.id = a.seance_id
     WHERE s.supprime_le IS NULL AND a.regle = ? AND a.decision = 'appliquee' AND a.donnees ->> 'jour' = ? ORDER BY a.cree_le`,
    [REGLE_ETAT.nom, jour],
  );
  const seances = await Promise.all(l.map((a) => lire.seance(b, a.seance_id)));
  return l.flatMap((a, i) => (seances[i] ? [{ id: a.id, motifs: JSON.parse(a.motifs), seance: seances[i] }] : []));
}

/** Retour en arrière : la séance d'origine revient, et la même raison ne la changera plus aujourd'hui. */
export const defaireAjustement = (b: Base, a: Ajustement) =>
  b.ecrire([
    { action: "enregistrer", table: "seances", id: a.seance_id, champs: a.avant as Record<string, Valeur> },
    { action: "enregistrer", table: "ajustements", id: a.id, champs: { decision: "refusee" } },
  ]);

export async function operationsReglages(b: Base, valeurs: Record<string, Valeur>): Promise<Operation[]> {
  const connus = await b.lire<{ id: string; cle: string }>("SELECT id, cle FROM reglages WHERE supprime_le IS NULL");
  return Object.entries(valeurs).map(([cle, v]): Operation => {
    const id = connus.find((r) => r.cle === cle)?.id;
    const valeur = JSON.stringify(v);
    return {
      action: "enregistrer",
      table: "reglages",
      ...(id ? { id, champs: { valeur } } : { champs: { cle, valeur } }),
    };
  });
}
/** Enregistre plusieurs réglages d'un coup : tous ou aucun. */
export async function reglerTout(b: Base, valeurs: Record<string, Valeur>): Promise<void> {
  await b.ecrire(await operationsReglages(b, valeurs));
}
export const regler = (b: Base, cle: string, valeur: Valeur) => reglerTout(b, { [cle]: valeur });

export const enregistrerSortie = (
  b: Base,
  id: string,
  champs: Partial<Pick<Sortie, "ignoree" | "titre" | "seance_id">>,
) => b.ecrire([{ action: "enregistrer", table: "sorties", id, champs }]);
