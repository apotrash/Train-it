/** Lecture d'une course par l'IA, et relecture régulière des sites déjà enregistrés. */
import { type Course, type Jour, type Lecture, lireGpx, type Trace } from "@train-it/domaine";
import { relireCoursesDues } from "@train-it/donnees";
import { base, codeErreur, ia } from "./pont.ts";

const ILLISIBLES = ["site_illisible", "reponse_inexploitable"];

/** `null` : ce site ne se lit pas. Une clé refusée, un plafond ou une coupure remontent. */
export async function lireSite(c: Course): Promise<Lecture | null> {
  if (c.site === null) return null;
  try {
    return await ia.lireCourse(c.nom, { type: "site", adresse: c.site });
  } catch (e) {
    if (ILLISIBLES.includes(codeErreur(e))) return null;
    throw e;
  }
}

let enCours = false;
export async function relireLesSites(jour: Jour): Promise<void> {
  if (enCours) return;
  enCours = true;
  try {
    if ((await ia.etat()).cle_presente) await relireCoursesDues(base, jour, lireSite, new Date().toISOString());
  } finally {
    enCours = false;
  }
}

export async function lirePdf(nom: string, f: File): Promise<Lecture> {
  const octets = new Uint8Array(await f.arrayBuffer());
  if (new TextDecoder().decode(octets.subarray(0, 4)) !== "%PDF") throw { code: "document_refuse" };
  const { empreinte } = await base.rangerOriginal(f.name, octets);
  return ia.lireCourse(nom, { type: "document", empreinte, nom: f.name });
}

export async function rangerGpx(f: File): Promise<{ trace: Trace; nom: string; empreinte: string }> {
  const octets = new Uint8Array(await f.arrayBuffer());
  const trace = lireGpx(new TextDecoder().decode(octets));
  if (!trace) throw { code: "gpx_illisible" };
  return { trace, nom: f.name, empreinte: (await base.rangerOriginal(f.name, octets)).empreinte };
}

export async function ouvrirGpx(empreinte: string): Promise<Trace> {
  const trace = lireGpx(new TextDecoder().decode(await base.lireOriginal(empreinte)));
  if (!trace) throw { code: "gpx_illisible" };
  return trace;
}
