/** Lecture et écriture d'une trace GPX. Le dénivelé suit la même formule que celui des sorties. */
import { denivele, distance } from "./indicateurs.ts";
import { type Mesures, mesuresVides, type Position } from "./types.ts";

export type Trace = {
  /** Nom écrit dans le fichier, s'il y en a un. */
  nom: string | null;
  mesures: Mesures;
  distance_m: number;
  denivele_m: number | null;
  descente_m: number | null;
};
/** Altitude `NaN` : pas de mesure. */
export type PointTrace = Position & { alt: number };

/** Une trace n'a pas d'horloge. Cette vitesse fictive lisse l'altitude sur une trentaine de mètres. */
const VITESSE_FICTIVE = 2;

const attribut = (balise: string, nom: string) =>
  Number(new RegExp(`\\s${nom}\\s*=\\s*["']([^"']+)["']`).exec(balise)?.[1] ?? Number.NaN);

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const lireTexte = (s: string) =>
  s
    .replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, (_, t: string) => t.replaceAll("&", "&amp;"))
    .replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|(\w+));/gi, (tout, dec, hexa, nom) =>
      nom ? (ENTITES[nom] ?? tout) : String.fromCodePoint(dec ? Number(dec) : Number.parseInt(hexa, 16)),
    )
    .trim();
const ecrireTexte = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&${Object.keys(ENTITES).find((e) => ENTITES[e] === c)};`);

/** Mesures d'une suite de points : distance cumulée et temps fictif. */
export function tracer(points: readonly PointTrace[], nom: string | null = null): Trace {
  const m = mesuresVides(points.length);
  let total = 0;
  for (const [i, p] of points.entries()) {
    if (i > 0) total += distance(m.lat[i - 1]!, m.lon[i - 1]!, p.lat, p.lon);
    m.lat[i] = p.lat;
    m.lon[i] = p.lon;
    m.alt[i] = p.alt;
    m.dist[i] = total;
    m.t[i] = total / VITESSE_FICTIVE;
  }
  const d = denivele(m);
  return {
    nom,
    mesures: m,
    distance_m: total,
    denivele_m: d?.positif_m ?? null,
    descente_m: d?.negatif_m ?? null,
  };
}

/** Rend `null` si le fichier ne contient pas de trace. */
export function lireGpx(texte: string): Trace | null {
  const balises = (nom: string) => [
    ...texte.matchAll(new RegExp(`<(?:\\w+:)?${nom}(\\s[^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${nom}>)`, "g")),
  ];
  const trouves = [balises("trkpt"), balises("rtept")].find((p) => p.length > 1);
  if (!trouves) return null;
  const points: PointTrace[] = [];
  for (const [, balise, contenu] of trouves) {
    const [lat, lon] = [attribut(balise!, "lat"), attribut(balise!, "lon")];
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
    const alt = /<(?:\w+:)?ele>\s*([-+.\d]+)\s*</.exec(contenu ?? "")?.[1];
    points.push({ lat, lon, alt: alt === undefined ? Number.NaN : Number(alt) });
  }
  // Le nom du tracé vient avant ses points ; celui du fichier, dans `metadata`, sert de secours.
  const nom = [/<(?:\w+:)?(?:trk|rte)>\s*<(?:\w+:)?name>([\s\S]*?)<\//, /<(?:\w+:)?name>([\s\S]*?)<\//]
    .map((r) => lireTexte(r.exec(texte.slice(0, trouves[0]!.index))?.[1] ?? ""))
    .find(Boolean);
  return tracer(points, nom ?? null);
}

export const pointsDe = (m: Mesures): PointTrace[] =>
  Array.from({ length: m.n }, (_, i) => ({ lat: m.lat[i]!, lon: m.lon[i]!, alt: m.alt[i]! }));

export function ecrireGpx(nom: string, points: readonly PointTrace[]): string {
  const lignes = points.map(({ lat, lon, alt }) => {
    const ele = Number.isNaN(alt) ? "" : `<ele>${alt.toFixed(1)}</ele>`;
    return `<trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${ele}</trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Train-it" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${ecrireTexte(nom)}</name><trkseg>
${lignes.join("\n")}
</trkseg></trk>
</gpx>
`;
}

/** Ajoute des points pour qu'aucun écart ne dépasse `pas_m` : le relief entre deux virages compte aussi. */
export function densifier(points: readonly PointTrace[], pas_m = 20): PointTrace[] {
  const liste: PointTrace[] = [];
  for (const [i, p] of points.entries()) {
    const a = points[i - 1];
    if (a) {
      const n = Math.ceil(distance(a.lat, a.lon, p.lat, p.lon) / pas_m);
      for (let k = 1; k < n; k++) {
        const entre = (de: number, vers: number) => de + ((vers - de) * k) / n;
        liste.push({ lat: entre(a.lat, p.lat), lon: entre(a.lon, p.lon), alt: entre(a.alt, p.alt) });
      }
    }
    liste.push(p);
  }
  return liste;
}

/** Là où l'IGN ne sait pas, hors de France surtout, l'altitude d'origine reste. `manquantes` : leur part, de 0 à 1. */
export function poserAltitudes(points: readonly PointTrace[], ign: readonly (number | null)[]) {
  const manquantes = ign.filter((z) => z === null).length / Math.max(1, ign.length);
  return { points: points.map((p, i) => ({ ...p, alt: ign[i] ?? p.alt })), manquantes };
}
