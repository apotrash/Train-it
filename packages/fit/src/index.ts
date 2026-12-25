/** Lecture d'un fichier FIT. Rien n'est calculé ici : seulement ce que la montre a enregistré. */
import { Decoder, Stream } from "@garmin/fitsdk";
import { type Jour, jourLocal, type Mesures, mesuresVides, type Sport } from "@train-it/domaine";

export type SortieLue = {
  cle: string;
  sport: Sport;
  jour: Jour;
  debut_utc: string;
  fuseau: string;
  montre: string | null;
  distance_m: number | null;
  duree_s: number;
  duree_totale_s: number | null;
  denivele_m: number | null;
  fc_moyenne: number | null;
  fc_max: number | null;
  mesures: Mesures;
};

export class FitIllisible extends Error {}

const DEGRES = 180 / 2 ** 31;
const DECALAGE_LOCAL_MAX_S = 14 * 3600;
/** Les dates locales du format FIT sont comptées depuis cet instant. */
const ORIGINE_FIT_MS = Date.UTC(1989, 11, 31);

export function lireFit(octets: Uint8Array, fuseauDuMac: string): SortieLue {
  const flux = Stream.fromByteArray(octets);
  if (!Decoder.isFIT(flux)) throw new FitIllisible("Ce fichier n'est pas au format FIT.");
  const lecteur = new Decoder(flux);
  if (!lecteur.checkIntegrity()) throw new FitIllisible("Ce fichier est incomplet ou abîmé.");
  const { messages, errors } = lecteur.read({ mergeHeartRates: false });
  if (errors.length > 0) throw new FitIllisible("Ce fichier contient des données illisibles.");

  const seance = messages.sessionMesgs?.[0];
  const points = (messages.recordMesgs ?? []).filter((p) => p.timestamp !== undefined);
  const debut = date(seance?.startTime ?? points[0]?.timestamp);
  if (!seance || !debut) throw new FitIllisible("Ce fichier ne contient pas de sortie.");

  const mesures = mesuresVides(points.length);
  points.forEach((p, i) => {
    mesures.t[i] = (date(p.timestamp)!.getTime() - debut.getTime()) / 1000;
    mesures.lat[i] = p.positionLat === undefined ? Number.NaN : p.positionLat * DEGRES;
    mesures.lon[i] = p.positionLong === undefined ? Number.NaN : p.positionLong * DEGRES;
    mesures.dist[i] = p.distance ?? Number.NaN;
    mesures.alt[i] = p.enhancedAltitude ?? p.altitude ?? Number.NaN;
    mesures.fc[i] = p.heartRate || Number.NaN;
    mesures.cadence[i] = p.cadence ?? Number.NaN;
    mesures.puissance[i] = p.power ?? Number.NaN;
  });

  const id = messages.fileIdMesgs?.[0];
  const activite = messages.activityMesgs?.[0];
  const fuseau = trouverFuseau(debut, date(activite?.timestamp), activite?.localTimestamp, fuseauDuMac);
  const duree_s = seance.totalTimerTime ?? seance.totalElapsedTime ?? mesures.t[points.length - 1] ?? 0;
  return {
    // La même sortie exportée deux fois peut différer de quelques octets, pas de début ni de montre.
    cle: `fit:${id?.serialNumber ?? "0"}:${debut.toISOString()}`,
    sport: sport(String(seance.sport), String(seance.subSport)),
    jour: jourLocal(debut, fuseau),
    debut_utc: debut.toISOString(),
    fuseau,
    montre: [id?.manufacturer, id?.productName].filter(Boolean).join(" ") || null,
    distance_m: seance.totalDistance ?? null,
    duree_s,
    duree_totale_s: seance.totalElapsedTime ?? null,
    denivele_m: seance.totalAscent ?? null,
    fc_moyenne: seance.avgHeartRate || null,
    fc_max: seance.maxHeartRate || null,
    mesures,
  };
}

const date = (v: unknown): Date | null => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

function sport(principal: string, detail: string): Sport {
  if (principal === "running") return detail === "trail" ? "trail" : "course";
  if (principal === "hiking" || principal === "walking" || principal === "mountaineering") return "randonnee";
  if (principal === "cycling") return "velo";
  if (principal === "training" && detail === "strengthTraining") return "renforcement";
  return "autre";
}

/** Le fichier donne un décalage, pas un lieu. Celui du Mac est gardé s'il correspond ce jour-là. */
function trouverFuseau(debut: Date, fin: Date | null, local: unknown, duMac: string): string {
  if (fin === null || typeof local !== "number") return duMac;
  const decalage_s = Math.round((ORIGINE_FIT_MS / 1000 + local - fin.getTime() / 1000) / 900) * 900;
  if (Math.abs(decalage_s) > DECALAGE_LOCAL_MAX_S || decalage_s === decalage(debut, duMac)) return duMac;
  const h = decalage_s / 3600;
  // Attention : dans ces noms, le signe est inversé (Etc/GMT-2 est en avance de deux heures).
  return Number.isInteger(h) ? (h === 0 ? "Etc/UTC" : `Etc/GMT${h > 0 ? "-" : "+"}${Math.abs(h)}`) : duMac;
}

function decalage(instant: Date, fuseau: string): number {
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: fuseau, dateStyle: "short", timeStyle: "medium" }).format(
    instant,
  );
  return Math.round((Date.parse(`${local.replace(" ", "T")}Z`) - instant.getTime()) / 900_000) * 900;
}
