/** Lecture d'une trace GPX. Le dénivelé suit la même formule que celui des sorties. */
import { denivele, distance } from "./indicateurs.ts";
import { type Mesures, mesuresVides } from "./types.ts";

export type Trace = { mesures: Mesures; distance_m: number; denivele_m: number | null };

/** Une trace n'a pas d'horloge. Cette vitesse fictive lisse l'altitude sur une trentaine de mètres. */
const VITESSE_FICTIVE = 2;

const attribut = (balise: string, nom: string) =>
  Number(new RegExp(`\\s${nom}\\s*=\\s*["']([^"']+)["']`).exec(balise)?.[1] ?? Number.NaN);

/** Rend `null` si le fichier ne contient pas de trace. */
export function lireGpx(texte: string): Trace | null {
  const points = (nom: string) => [
    ...texte.matchAll(new RegExp(`<(?:\\w+:)?${nom}(\\s[^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${nom}>)`, "g")),
  ];
  const trouves = [points("trkpt"), points("rtept")].find((p) => p.length > 1);
  if (!trouves) return null;
  const m = mesuresVides(trouves.length);
  let total = 0;
  for (const [i, [, balise, contenu]] of trouves.entries()) {
    const lat = attribut(balise!, "lat");
    const lon = attribut(balise!, "lon");
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
    if (i > 0) total += distance(m.lat[i - 1]!, m.lon[i - 1]!, lat, lon);
    m.lat[i] = lat;
    m.lon[i] = lon;
    m.dist[i] = total;
    m.t[i] = total / VITESSE_FICTIVE;
    const altitude = /<(?:\w+:)?ele>\s*([-+.\d]+)\s*</.exec(contenu ?? "")?.[1];
    if (altitude !== undefined) m.alt[i] = Number(altitude);
  }
  return { mesures: m, distance_m: total, denivele_m: denivele(m)?.positif_m ?? null };
}
