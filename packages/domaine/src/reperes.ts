/** Repères scientifiques, rangés à part du code avec leur source, leur date et leur solidité. */
import donnees from "./reperes.json" with { type: "json" };

export type Repere = {
  valeur: number;
  source: string | null;
  lu_le: string;
  solidite: "bonne" | "moyenne" | "faible" | "prudence";
  note?: string;
};
export type NomRepere = keyof typeof donnees;

export const REPERES = donnees as Record<NomRepere, Repere>;
export const repere = (nom: NomRepere): number => REPERES[nom].valeur;
