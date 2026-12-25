import type { Jour } from "@train-it/domaine";
import { noterPoids, pesees, poidsActuel, supprimer } from "@train-it/donnees";
import { moment } from "../systeme/moment.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, kilos } from "../textes.ts";
import { Bloc, Bouton, Champ, Discret, Formulaire, Ligne, Liste, Repli, Selon } from "../ui/index.tsx";

const HISTORIQUE_J = 90;

export function Poids({ jour }: { jour: Jour }) {
  const r = useRequete(`poids:${jour}`, async () => ({
    actuel: await poidsActuel(base, jour),
    liste: await pesees(base, jour, HISTORIQUE_J),
  }));
  return (
    <Bloc titre="Poids">
      <Selon de={r}>
        {({ actuel, liste }) => (
          <>
            <p>
              {actuel
                ? `${kilos(actuel.kg)}, ${actuel.moyenne ? "moyenne des sept derniers jours" : `pesée du ${dateLongue(actuel.jour)}`}.`
                : "Pas de pesée récente."}
            </p>
            <Discret>
              Il sert seulement à calculer ce qu'il faut manger. Train-it ne propose jamais d'en perdre.
            </Discret>
            <Formulaire
              key={liste.length}
              action="Noter mon poids"
              envoyer={(f) => noterPoids(base, moment(), Number(f.get("poids")))}
            >
              <Champ nom="poids" libelle="Poids du jour, en kg" type="number" min={30} max={250} step="any" requis />
            </Formulaire>
            {liste.length > 0 && (
              <Repli titre="Pesées des 90 derniers jours">
                <Liste
                  elements={liste}
                  rendu={(p) => (
                    <Ligne>
                      <p>
                        {dateLongue(p.jour)} : {kilos(p.poids_kg)}
                      </p>
                      <Bouton onClick={() => supprimer(base, "pesees", p.id)}>Supprimer</Bouton>
                    </Ligne>
                  )}
                />
              </Repli>
            )}
          </>
        )}
      </Selon>
    </Bloc>
  );
}
