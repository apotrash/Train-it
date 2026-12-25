import type { Jour, Pause, RaisonPause } from "@train-it/domaine";
import { annulerPause, mettreEnPause, reprendre } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { dateLongue, PAUSES } from "../textes.ts";
import { Bloc, Bouton, Choix, Discret, Formulaire, Ligne } from "../ui/index.tsx";

export function EnPause({ p, jour }: { p: Pause; jour: Jour }) {
  return (
    <Bloc titre="Plan en pause">
      <p>
        Depuis {dateLongue(p.debut)}. Raison : {PAUSES[p.raison].toLowerCase()}.
      </p>
      {p.raison === "blessure" && (
        <Discret>Si la douleur dure plus de quelques jours, consulte un professionnel de santé.</Discret>
      )}
      <Ligne>
        <Bouton principal onClick={() => reprendre(base, jour)}>
          Reprendre le plan
        </Bouton>
        {p.debut === jour && <Bouton onClick={() => annulerPause(base)}>Annuler la pause</Bouton>}
      </Ligne>
    </Bloc>
  );
}

export function MettreEnPause({ jour, fermer }: { jour: Jour; fermer: () => void }) {
  return (
    <Bloc titre="Mettre le plan en pause">
      <Formulaire
        action="Mettre en pause"
        annuler={fermer}
        envoyer={async (f) => {
          await mettreEnPause(base, jour, f.get("raison") as RaisonPause);
          fermer();
        }}
      >
        <Choix nom="raison" libelle="Raison" valeur="maladie" options={PAUSES} />
        <Discret>
          Les séances à venir sont retirées. À ton retour, Train-it propose des semaines plus légères, selon la durée de
          l'arrêt.
        </Discret>
      </Formulaire>
    </Bloc>
  );
}
