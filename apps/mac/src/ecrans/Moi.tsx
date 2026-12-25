import { type NomRepere, REPERES } from "@train-it/domaine";
import { useState } from "react";
import { sauvegarde, systeme } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { instant } from "../textes.ts";
import { Bloc, Bouton, Champ, Discret, Formulaire, Ligne, Message, Page, Selon } from "../ui/index.tsx";
import { CleClaude } from "./CleClaude.tsx";
import { Restauration } from "./Restauration.tsx";

export function Moi() {
  const etat = useRequete("systeme", async () => ({
    ...(await systeme.etat()),
    ouverture: await systeme.pret(),
    auto: await systeme.demarrageAuto(),
  }));
  const connexions = useRequete("connexions", systeme.connexions);
  return (
    <Page titre="Moi">
      <Bloc titre="Connexions">
        <Selon
          de={connexions}
          vide={
            <p>Coros, Withings et l'agenda ne sont pas encore branchés. Les fichiers FIT s'importent dans Sorties.</p>
          }
        >
          {(liste) =>
            liste.map((c) => (
              <Ligne key={c.service}>
                <p>
                  {c.service} :{" "}
                  {c.derniere_reussite ? `dernière mise à jour ${instant(c.derniere_reussite)}` : "jamais synchronisé"}
                </p>
                {c.message && <Message>{c.message}</Message>}
                <Bouton onClick={systeme.synchroniser}>
                  {c.etat === "autorisation_expiree" ? "Reconnecter" : "Synchroniser"}
                </Bouton>
              </Ligne>
            ))
          }
        </Selon>
      </Bloc>
      <CleClaude />
      <Sauvegarde />
      <Bloc titre="Ce Mac">
        <Selon de={etat}>
          {(s) => (
            <>
              {s.disque_chiffre === false && (
                <Message>
                  Le disque de ce Mac n'est pas chiffré. Active FileVault dans Réglages Système, Confidentialité et
                  sécurité.
                </Message>
              )}
              <p>
                Version {s.version}. Ouverture en {s.ouverture} ms.
                {s.memoire_mo !== null && ` Mémoire : ${s.memoire_mo} Mo.`}
              </p>
              <Discret>Données : {s.dossier}</Discret>
              <Ligne>
                <p>{s.auto ? "Train-it s'ouvre avec le Mac." : "Train-it ne s'ouvre pas avec le Mac."}</p>
                <Bouton onClick={() => systeme.reglerDemarrageAuto(!s.auto).then(relireTout)}>
                  {s.auto ? "Désactiver" : "Activer"}
                </Bouton>
              </Ligne>
            </>
          )}
        </Selon>
      </Bloc>
      <Bloc titre="Repères scientifiques">
        <details>
          <summary>Voir les seuils utilisés et leur source</summary>
          <ul>
            {(Object.keys(REPERES) as NomRepere[]).map((nom) => (
              <li key={nom}>
                {nom.replaceAll("_", " ")} : {REPERES[nom].valeur}. Solidité : {REPERES[nom].solidite}.{" "}
                {REPERES[nom].source ?? "Sans étude directe"}, lu le {REPERES[nom].lu_le}.
              </li>
            ))}
          </ul>
        </details>
      </Bloc>
    </Page>
  );
}

function Sauvegarde() {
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
