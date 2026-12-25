/** Lecture des fichiers FIT hors de la fenêtre, pour ne jamais la bloquer. */
import { FitIllisible, lireFit } from "@train-it/fit";

export type Demande = { octets: Uint8Array; fuseau: string };
export type Reponse = { sortie: ReturnType<typeof lireFit> } | { illisible: string };

self.onmessage = ({ data }: MessageEvent<Demande>) => {
  let reponse: Reponse;
  try {
    reponse = { sortie: lireFit(data.octets, data.fuseau) };
  } catch (e) {
    reponse = { illisible: e instanceof FitIllisible ? e.message : "Ce fichier n'a pas pu être lu." };
  }
  self.postMessage(reponse);
};
