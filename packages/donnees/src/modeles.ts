/** Séances composées par la personne et modèles qu'elle garde. */
import type { Modele } from "@train-it/domaine";
import { type NouvelleSeance, regler } from "./actions.ts";
import { type Base, nouvelId, type Operation, type Valeur } from "./base.ts";
import * as lire from "./lectures.ts";

const CLE = "seances.modeles";
export const modeles = (b: Base) => lire.reglage<Modele[]>(b, CLE, []);

/** Un modèle du même nom est remplacé : la personne vient de le corriger. */
export async function garderModele(b: Base, m: Omit<Modele, "id">): Promise<void> {
  const autres = (await modeles(b)).filter((x) => x.titre !== m.titre);
  await regler(b, CLE, [...autres, { ...m, id: nouvelId() }]);
}

export const retirerModele = async (b: Base, id: string): Promise<void> => {
  await regler(
    b,
    CLE,
    (await modeles(b)).filter((m) => m.id !== id),
  );
};

/** Modifie une séance. L'allègement en cours s'efface devant ce choix, sinon il reviendrait par-dessus. */
export async function modifierSeance(b: Base, id: string, champs: NouvelleSeance): Promise<void> {
  const l = await b.lire<{ id: string }>("SELECT id FROM ajustements WHERE seance_id = ? AND decision = 'appliquee'", [
    id,
  ]);
  await b.ecrire([
    {
      action: "enregistrer",
      table: "seances",
      id,
      champs: { ...champs, origine: "saisie" } as Record<string, Valeur>,
    },
    ...l.map(
      (a): Operation => ({
        action: "enregistrer",
        table: "ajustements",
        id: a.id,
        champs: { decision: "refusee" },
      }),
    ),
  ]);
}
