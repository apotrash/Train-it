/** Fabrique des fichiers FIT fictifs. Aucune sortie réelle n'entre dans ce dépôt public. */
import { Encoder, Profile } from "@garmin/fitsdk";

export type Options = {
  debut?: Date;
  duree_s?: number;
  /** Décalage local écrit par la montre, en heures. */
  decalage_h?: number;
  altitude?: (t: number) => number;
  fc?: ((t: number) => number) | null;
  gps?: boolean;
  serie?: number;
  subSport?: string;
};

const ORIGINE_FIT_MS = Date.UTC(1989, 11, 31);
const DEGRES = 2 ** 31 / 180;
const N = Profile.MesgNum;

export function fabriquerFit(o: Options = {}): Uint8Array {
  const { debut = new Date("2030-03-05T17:00:00Z"), duree_s = 1800, decalage_h = 1, serie = 1, gps = true } = o;
  const { altitude = () => 100, fc = () => 140, subSport = "trail" } = o;
  const encodeur = new Encoder();
  // Les types du kit ne décrivent pas les champs acceptés par `onMesg`.
  const e = { onMesg: (n: number, m: object) => encodeur.onMesg(n, m), close: () => encodeur.close() };
  const fin = new Date(debut.getTime() + duree_s * 1000);
  e.onMesg(N.FILE_ID!, {
    type: "activity",
    manufacturer: "development",
    product: 1,
    timeCreated: debut,
    serialNumber: serie,
  });
  for (let t = 0; t <= duree_s; t++) {
    e.onMesg(N.RECORD!, {
      timestamp: new Date(debut.getTime() + t * 1000),
      distance: t * 3,
      enhancedAltitude: altitude(t),
      cadence: 85,
      ...(fc ? { heartRate: Math.round(fc(t)) } : {}),
      ...(gps
        ? { positionLat: Math.round((45 + (t * 3) / 111_195) * DEGRES), positionLong: Math.round(5 * DEGRES) }
        : {}),
    });
  }
  e.onMesg(N.SESSION!, {
    timestamp: fin,
    startTime: debut,
    sport: "running",
    subSport,
    totalElapsedTime: duree_s + 60,
    totalTimerTime: duree_s,
    totalDistance: duree_s * 3,
    totalAscent: 12,
    ...(fc ? { avgHeartRate: 140, maxHeartRate: 160 } : {}),
  });
  e.onMesg(N.ACTIVITY!, {
    timestamp: fin,
    localTimestamp: (fin.getTime() - ORIGINE_FIT_MS) / 1000 + decalage_h * 3600,
    numSessions: 1,
    totalTimerTime: duree_s,
  });
  return e.close();
}
