import { useState } from "react";
import { ia } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { dollars } from "../textes.ts";
import { Bloc, Bouton, Champ, Discret, Formulaire, Ligne, Selon } from "../ui/index.tsx";

export function CleClaude() {
  const r = useRequete("ia", ia.etat);
  const [plafond, setPlafond] = useState(false);
  return (
    <Bloc titre="Clé Claude">
      <Selon de={r}>
        {(s) => (
          <>
            <p>
              {s.cle_presente
                ? "Ta clé est rangée dans le trousseau du Mac. Elle sert à chercher tes courses et à lire leur site."
                : "Sans clé, tu peux ajouter tes courses à la main. Avec une clé, Train-it les cherche et lit leur site."}
            </p>
            {!s.cle_presente && (
              <Formulaire
                action="Vérifier et ranger la clé"
                envoyer={async (f) => {
                  await ia.rangerCle(String(f.get("cle")));
                  relireTout();
                }}
              >
                <Discret>
                  Crée-la sur platform.claude.com, avec des crédits payés d'avance et sans rechargement automatique.
                </Discret>
                <Champ nom="cle" libelle="Clé API" type="password" requis />
              </Formulaire>
            )}
            <Discret>
              Dépense estimée ce mois-ci : {dollars(s.depense_usd)} sur {dollars(s.plafond_usd)}, hors taxes.
            </Discret>
            {plafond ? (
              <Formulaire
                action="Enregistrer le plafond"
                annuler={() => setPlafond(false)}
                envoyer={async (f) => {
                  await ia.reglerPlafond(Number(f.get("plafond")));
                  setPlafond(false);
                  relireTout();
                }}
              >
                <Champ
                  nom="plafond"
                  libelle="Plafond par mois, en dollars"
                  type="number"
                  min={0}
                  step="any"
                  valeur={s.plafond_usd}
                  requis
                />
              </Formulaire>
            ) : (
              <Ligne>
                <Bouton onClick={() => setPlafond(true)}>Changer le plafond</Bouton>
                {s.cle_presente && <Bouton onClick={() => ia.oublierCle().then(relireTout)}>Retirer la clé</Bouton>}
              </Ligne>
            )}
          </>
        )}
      </Selon>
    </Bloc>
  );
}
