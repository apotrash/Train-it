import type { Arret, Jour, RaisonPause } from "@train-it/domaine";
import { declarerArret, ecarterArret } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { dateLongue, PAUSES } from "../textes.ts";
import { Bloc, Bouton, Choix, Discret, Formulaire, Ligne } from "../ui/index.tsx";
import type { Aller } from "./Reglages.tsx";

/** Demande la raison d'un arrêt au lieu de la supposer : elle change la reprise. */
export function RetourApresAbsence({ a, jour, aller }: { a: Arret; jour: Jour; aller: Aller }) {
  return (
    <Bloc titre="Content de te revoir">
      <p>
        Aucune sortie depuis {dateLongue(a.debut)}, et{" "}
        {a.manquees === 1 ? "une séance manquée" : `${a.manquees} séances manquées`}. Elles ne sont pas à rattraper.
      </p>
      <Formulaire
        action="Reprendre en douceur"
        envoyer={async (f) => {
          await declarerArret(base, a, jour, f.get("raison") as RaisonPause);
          aller("Planning");
        }}
      >
        <Choix nom="raison" libelle="Raison de l'arrêt" valeur="autre" options={PAUSES} />
        <Discret>
          Propose ensuite ta semaine dans Planning : elle sera plus légère, selon la durée et la raison de l'arrêt.
        </Discret>
      </Formulaire>
      <Ligne>
        <Bouton onClick={() => aller("Sorties")}>J'ai des sorties à importer</Bouton>
        <Bouton onClick={() => ecarterArret(base, a)}>J'ai couru sans ma montre</Bouton>
      </Ligne>
    </Bloc>
  );
}
