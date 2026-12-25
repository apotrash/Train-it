import { useState } from "react";
import { sauvegarde } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { instant } from "../textes.ts";
import { Bloc, Bouton, Champ, Discret, Formulaire, Ligne, Message, Selon } from "../ui/index.tsx";
import { Restauration } from "./Restauration.tsx";

export function Sauvegarde() {
  const r = useRequete("sauvegarde", sauvegarde.etat);
  const [phrase, setPhrase] = useState<string | null>(null);
  const [ailleurs, setAilleurs] = useState(false);
  const faire = (f: () => Promise<void>) => () => f().then(relireTout);
  return (
    <Bloc titre="Sauvegarde chiffrée">
      <Selon de={r}>
        {(s) => (
          <>
            {!s.active && (
              <Message>Aucune sauvegarde pour le moment. Si ce Mac est perdu, tes données le sont aussi.</Message>
            )}
            {s.active && (
              <p>{s.derniere ? `Dernière sauvegarde ${instant(s.derniere)}.` : "Première sauvegarde en cours."}</p>
            )}
            {s.dernier_essai && <Discret>Dernier essai de restauration réussi {instant(s.dernier_essai)}.</Discret>}
            <Discret>
              {s.dossier ? `Dossier : ${s.dossier}` : "iCloud Drive est introuvable. Choisis un autre dossier."}
            </Discret>
            {(!s.dossier || ailleurs) && (
              <Formulaire
                action="Utiliser ce dossier"
                envoyer={async (f) => {
                  await sauvegarde.choisirDossier(String(f.get("dossier")).trim());
                  setAilleurs(false);
                  relireTout();
                }}
              >
                <Champ nom="dossier" libelle="Chemin complet du dossier" requis />
              </Formulaire>
            )}
            {phrase !== null ? (
              <Activation phrase={phrase} fermer={() => setPhrase(null)} />
            ) : (
              <Ligne>
                {!s.active && s.dossier && (
                  <Bouton principal onClick={async () => setPhrase(await sauvegarde.phrase())}>
                    Activer la sauvegarde
                  </Bouton>
                )}
                {s.active && <Bouton onClick={faire(sauvegarde.maintenant)}>Sauvegarder maintenant</Bouton>}
                {s.active && <Bouton onClick={faire(sauvegarde.essayer)}>Essayer une restauration</Bouton>}
                {s.dossier && !ailleurs && <Bouton onClick={() => setAilleurs(true)}>Changer de dossier</Bouton>}
              </Ligne>
            )}
          </>
        )}
      </Selon>
      <details>
        <summary>Restaurer une sauvegarde</summary>
        <Restauration />
      </details>
    </Bloc>
  );
}

function Activation({ phrase, fermer }: { phrase: string; fermer: () => void }) {
  const [notee, setNotee] = useState(false);
  if (!notee) {
    return (
      <>
        <p>
          Note ces douze mots sur papier, dans l'ordre. Sans eux, la sauvegarde est illisible et personne ne peut la
          récupérer.
        </p>
        <p className="phrase">{phrase}</p>
        <Ligne>
          <Bouton principal onClick={() => setNotee(true)}>
            C'est noté
          </Bouton>
          <Bouton onClick={fermer}>Annuler</Bouton>
        </Ligne>
      </>
    );
  }
  return (
    <Formulaire
      action="Activer"
      annuler={fermer}
      envoyer={async (f) => {
        const saisie = String(f.get("phrase"));
        // Une autre phrase valable serait acceptée par Rust, mais ce n'est pas celle qui est notée.
        if (normaliser(saisie) !== normaliser(phrase)) throw { code: "phrase_invalide" };
        await sauvegarde.activer(saisie);
        fermer();
        relireTout();
      }}
    >
      <Champ nom="phrase" libelle="Recopie les douze mots depuis ton papier" requis />
    </Formulaire>
  );
}

const normaliser = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().split(/\s+/).join(" ");
