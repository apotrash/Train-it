/** Mesures d'une sortie en un seul bloc d'octets : une sortie de 10 heures se relit sans aucune conversion. */
import { COLONNES_32, type Mesures } from "@train-it/domaine";

const FORMAT = 1;
const ENTETE = 8;

export function encoder(m: Mesures): Uint8Array {
  const b = new ArrayBuffer(ENTETE + m.n * (16 + 4 * COLONNES_32.length + 1));
  new Uint32Array(b, 0, 2).set([FORMAT, m.n]);
  let p = ENTETE;
  for (const c of [m.lat, m.lon]) {
    new Float64Array(b, p, m.n).set(c);
    p += 8 * m.n;
  }
  for (const nom of COLONNES_32) {
    new Float32Array(b, p, m.n).set(m[nom]);
    p += 4 * m.n;
  }
  new Uint8Array(b, p, m.n).set(m.exclu);
  return new Uint8Array(b);
}

export function decoder(b: ArrayBuffer): Mesures {
  const [format, n] = new Uint32Array(b, 0, 2) as unknown as [number, number];
  if (format !== FORMAT) throw new Error(`Format de mesures inconnu : ${format}`);
  let p = ENTETE;
  const f64 = () => {
    p += 8 * n;
    return new Float64Array(b, p - 8 * n, n);
  };
  const f32 = () => {
    p += 4 * n;
    return new Float32Array(b, p - 4 * n, n);
  };
  const [lat, lon] = [f64(), f64()];
  const [t, dist, alt, fc, cadence, puissance] = [f32(), f32(), f32(), f32(), f32(), f32()];
  return { n, lat, lon, t, dist, alt, fc, cadence, puissance, exclu: new Uint8Array(b, p, n) };
}

export function enBase64(o: Uint8Array): string {
  let s = "";
  for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(s);
}
