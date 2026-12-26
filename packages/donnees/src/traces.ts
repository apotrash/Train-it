/** Bibliothèque de traces : fichiers importés et parcours dessinés. La ligne reste dans le fichier GPX d'origine. */
import {
  densifier,
  type Etape,
  ecrireGpx,
  lireGpx,
  type Parcours,
  type PointTrace,
  type Position,
  pointsDe,
  poserAltitudes,
  type Trace,
  tracer,
} from "@train-it/domaine";
import type { Base, Valeur } from "./base.ts";
import { mesures as mesuresSortie } from "./lectures.ts";

const PARCOURS =
  "id, nom, origine, original, distance_m, montee_m, descente_m, altitudes, etapes, difficulte FROM traces WHERE supprime_le IS NULL";
type EnBase = Omit<Parcours, "etapes"> & { etapes: string };

export async function traces(b: Base): Promise<Parcours[]> {
  const l = await b.lire<EnBase>(`SELECT ${PARCOURS} ORDER BY modifie_le DESC, id DESC`);
  return l.map((p) => ({ ...p, etapes: JSON.parse(p.etapes) as Etape[] }));
}

export async function ligneDe(b: Base, original: string): Promise<Trace> {
  const t = lireGpx(new TextDecoder().decode(await b.lireOriginal(original)));
  if (!t) throw { code: "gpx_illisible" };
  return t;
}

type Champs = Partial<Omit<Parcours, "id"> & { recu: string }>;
const ecrire = async (b: Base, champs: Champs, id?: string) =>
  (
    await b.ecrire([
      { action: "enregistrer", table: "traces", ...(id ? { id } : {}), champs: champs as Record<string, Valeur> },
    ])
  )[0]!;
const mesures = (t: Trace) => ({ distance_m: t.distance_m, montee_m: t.denivele_m, descente_m: t.descente_m });

/** Range un fichier GPX reçu. Le même fichier n'est gardé qu'une fois. */
export async function importerTrace(
  b: Base,
  fichier: string,
  octets: Uint8Array,
): Promise<{ id: string; nouvelle: boolean }> {
  const t = lireGpx(new TextDecoder().decode(octets));
  if (!t) throw { code: "gpx_illisible" };
  const { empreinte } = await b.rangerOriginal(fichier, octets);
  const [connue] = await b.lire<{ id: string }>(
    "SELECT id FROM traces WHERE supprime_le IS NULL AND ? IN (recu, original)",
    [empreinte],
  );
  if (connue) return { id: connue.id, nouvelle: false };
  const id = await ecrire(b, {
    nom: t.nom ?? fichier.replace(/\.gpx$/i, ""),
    origine: "import",
    original: empreinte,
    recu: empreinte,
    altitudes: t.denivele_m === null ? null : "fichier",
    ...mesures(t),
  });
  return { id, nouvelle: true };
}

export const renommerTrace = (b: Base, id: string, nom: string) => ecrire(b, { nom }, id);

/** Altitudes de l'IGN pour une liste de points, `null` là où il ne sait pas. */
export type LireAltitudes = (points: readonly PointTrace[]) => Promise<(number | null)[]>;

export type LigneMesuree = {
  points: PointTrace[];
  trace: Trace;
  altitudes: Parcours["altitudes"];
  /** Part des points sans altitude IGN, de 0 à 1. */
  manquantes: number;
};

/** Serre les points puis demande leur altitude à l'IGN. Une panne remonte : l'appelant garde la ligne sans altitude. */
export async function mesurer(ligne: readonly PointTrace[], altitudes: LireAltitudes): Promise<LigneMesuree> {
  const serres = densifier(ligne);
  const { points, manquantes } = poserAltitudes(serres, await altitudes(serres));
  return { points, trace: tracer(points), altitudes: manquantes < 1 ? "ign" : null, manquantes };
}

type Dessin = { nom: string; etapes: Etape[]; difficulte: number; ligne: Omit<LigneMesuree, "manquantes"> };

async function ranger(b: Base, nom: string, points: readonly PointTrace[]): Promise<string> {
  return (await b.rangerOriginal(`${nom}.gpx`, new TextEncoder().encode(ecrireGpx(nom, points)))).empreinte;
}

/** Enregistre un parcours dessiné. Avec un identifiant, remplace la ligne sans effacer l'ancien fichier. */
export async function enregistrerDessin(b: Base, d: Dessin, id?: string): Promise<string> {
  const { nom, etapes, difficulte, ligne } = d;
  // Sans l'IGN, l'altitude du moteur est trop approximative pour être gardée.
  const points = ligne.altitudes === "ign" ? ligne.points : ligne.points.map((p) => ({ ...p, alt: Number.NaN }));
  return ecrire(
    b,
    {
      nom,
      origine: "dessin",
      original: await ranger(b, nom, points),
      altitudes: ligne.altitudes,
      etapes,
      difficulte,
      ...mesures(tracer(points)),
    },
    id,
  );
}

/** Recalcule le dénivelé avec l'IGN. Le fichier reçu reste rangé ; une copie avec les nouvelles altitudes le remplace. */
export async function recalculerAltitudes(b: Base, p: Parcours, altitudes: LireAltitudes): Promise<number> {
  const l = await mesurer(pointsDe((await ligneDe(b, p.original)).mesures), altitudes);
  if (l.altitudes === null) throw { code: "altitudes_absentes" };
  await ecrire(b, { original: await ranger(b, p.nom, l.points), altitudes: "ign", ...mesures(l.trace) }, p.id);
  return l.manquantes;
}

/** Là où la personne a tracé ou couru en dernier, pour ouvrir la carte au bon endroit. */
export async function dernierDepart(b: Base): Promise<Position | null> {
  const [p] = await traces(b);
  const m = p ? (await ligneDe(b, p.original)).mesures : await derniereSortie(b);
  const i = m?.lat.findIndex((v) => !Number.isNaN(v)) ?? -1;
  return m && i >= 0 ? { lat: m.lat[i]!, lon: m.lon[i]! } : null;
}
async function derniereSortie(b: Base) {
  const [s] = await b.lire<{ id: string }>(
    `SELECT s.id FROM sorties s JOIN courbes c ON c.sortie_id = s.id
     WHERE s.supprime_le IS NULL AND s.sport IN ('course', 'trail', 'randonnee') ORDER BY s.debut_utc DESC LIMIT 1`,
  );
  return s ? mesuresSortie(b, s.id) : null;
}
