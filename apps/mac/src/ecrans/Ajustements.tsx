import type { Jour } from "@train-it/domaine";
import { ajustementsPasses, defaireAjustement } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { DECISIONS, dateLongue, instant, texteChangement, texteRaison } from "../textes.ts";
import { Bloc, Bouton, Discret, Liste, Selon } from "../ui/index.tsx";

export function Ajustements({ jour }: { jour: Jour }) {
  const r = useRequete(`ajustements:${jour}`, () => ajustementsPasses(base, jour));
  return (
    <Bloc titre="Ce qui a changé dans ton plan">
      <Selon de={r} vide={<p>Aucun changement pour le moment.</p>}>
        {(liste) => (
          <Liste
            elements={liste}
            rendu={(a) => (
              <div className="pile serre">
                <p>
                  Séance du {dateLongue(a.seance.jour)} : {texteChangement(a)}
                </p>
                <Discret>
                  Raison : {texteRaison(a.raison)}. {DECISIONS[a.decision]}, {instant(a.le)}.
                </Discret>
                {a.annulable && (
                  <div>
                    <Bouton onClick={() => defaireAjustement(base, a)}>Revenir à la séance d'origine</Bouton>
                  </div>
                )}
              </div>
            )}
          />
        )}
      </Selon>
    </Bloc>
  );
}
