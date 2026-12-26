import type { Jour } from "@train-it/domaine";
import { donnerAccordMedical } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { REFUS } from "../textes.ts";
import { Bloc, Bouton, Discret, Message } from "../ui/index.tsx";

/** Tant qu'un signe d'alerte attend un avis, aucune semaine ne se propose. */
export const AvisMedical = ({ jour }: { jour: Jour }) => (
  <Bloc titre="Avis médical attendu">
    <p>{REFUS.avis_medical}</p>
    <Message>Si un signe d'alerte est présent maintenant, arrête tout effort et appelle le 112.</Message>
    <Discret>
      Train-it ne propose aucune course avant ta confirmation. Il garde seulement ta réponse et sa date.
    </Discret>
    <div>
      <Bouton onClick={() => donnerAccordMedical(base, jour)}>Un médecin m'a donné son accord</Bouton>
    </div>
  </Bloc>
);
