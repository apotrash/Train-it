/** Porte vers la base. L'app la branche sur Rust ; les tests, sur une base en mémoire. */

export type Valeur = string | number | boolean | null | object;
export type Table =
  | "profils"
  | "reglages"
  | "courses"
  | "seances"
  | "sorties"
  | "sante_jours"
  | "pesees"
  | "ressentis"
  | "creneaux_occupes"
  | "ajustements"
  | "traces";

export type Operation =
  | { action: "enregistrer"; table: Table; id?: string; champs: Record<string, Valeur> }
  | { action: "supprimer"; table: Table; id: string }
  | { action: "retablir"; table: Table; id: string }
  | { action: "courbes"; sortie_id: string; base64: string }
  | { action: "indicateur"; sortie_id: string; nom: string; version: number; valeur: Valeur };

export interface Base {
  lire<T>(sql: string, parametres?: (string | number | null)[]): Promise<T[]>;
  /** Tout passe ou rien ne passe. Rend l'identifiant touché par chaque opération. */
  ecrire(operations: Operation[]): Promise<string[]>;
  courbes(sortie: string): Promise<ArrayBuffer>;
  rangerOriginal(nom: string, octets: Uint8Array): Promise<{ empreinte: string; deja_recu: boolean }>;
  lireOriginal(empreinte: string): Promise<ArrayBuffer>;
}

/** Identifiant créé ici quand une autre opération du même lot doit s'y référer. */
export function nouvelId(): string {
  const o = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let i = 5; i >= 0; i--) {
    o[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  o[6] = (o[6]! & 0x0f) | 0x70;
  o[8] = (o[8]! & 0x3f) | 0x80;
  const h = Array.from(o, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
