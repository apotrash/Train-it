import { importerSortie, importerTrace } from "@train-it/donnees";
import { texteErreur } from "../textes.ts";
import type { Demande, Reponse } from "./lecteur-fit.ts";
import { base, codeErreur } from "./pont.ts";

export type Resultat = { nom: string } & ({ id: string; nouvelle: boolean } | { erreur: string });

function lire(octets: Uint8Array): Promise<Reponse> {
  const ouvrier = new Worker(new URL("./lecteur-fit.ts", import.meta.url), { type: "module" });
  return new Promise<Reponse>((ok, ko) => {
    ouvrier.onmessage = (e: MessageEvent<Reponse>) => ok(e.data);
    ouvrier.onerror = (e) => ko(new Error(e.message));
    ouvrier.postMessage({ octets, fuseau: Intl.DateTimeFormat().resolvedOptions().timeZone } satisfies Demande);
  }).finally(() => ouvrier.terminate());
}

/** Importe les fichiers un par un. Un fichier illisible n'arrête pas les suivants. */
export async function importerFichiers(fichiers: readonly File[]): Promise<Resultat[]> {
  const resultats: Resultat[] = [];
  for (const f of fichiers) {
    try {
      const octets = new Uint8Array(await f.arrayBuffer());
      const r = await lire(octets);
      if ("illisible" in r) {
        resultats.push({ nom: f.name, erreur: r.illisible });
        continue;
      }
      // Le fichier d'origine est rangé d'abord : tout le reste peut se recalculer depuis lui.
      const { empreinte } = await base.rangerOriginal(f.name, octets);
      resultats.push({ nom: f.name, ...(await importerSortie(base, r.sortie, empreinte)) });
    } catch (e) {
      console.error(e);
      resultats.push({ nom: f.name, erreur: "Ce fichier n'a pas pu être enregistré." });
    }
  }
  return resultats;
}

export const estGpx = (f: File) => /\.gpx$/i.test(f.name);

/** Un GPX est un parcours à garder, pas une sortie faite. */
export async function importerTraces(fichiers: readonly File[]): Promise<Resultat[]> {
  const resultats: Resultat[] = [];
  for (const f of fichiers) {
    try {
      const octets = new Uint8Array(await f.arrayBuffer());
      resultats.push({ nom: f.name, ...(await importerTrace(base, f.name, octets)) });
    } catch (e) {
      console.error(e);
      resultats.push({ nom: f.name, erreur: texteErreur(codeErreur(e)) });
    }
  }
  return resultats;
}
