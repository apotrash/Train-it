import { type NomRepere, REPERES } from "@train-it/domaine";
import { useState } from "react";
import { agenda, avis, type Connexion, codeErreur, type Identifiants, sauvegarde, systeme } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { instant, SERVICES, texteErreur } from "../textes.ts";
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
        <Selon de={connexions}>{(liste) => liste.map((c) => <Service key={c.service} c={c} />)}</Selon>
        <Discret>Coros et Withings ne sont pas encore branchés. Les fichiers FIT s'importent dans Sorties.</Discret>
      </Bloc>
      <Avis />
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

function Service({ c }: { c: Connexion }) {
  const [etape, setEtape] = useState<"repos" | "saisie" | "navigateur">("repos");
  const [message, setMessage] = useState<string | null>(null);
  const nom = SERVICES[c.service] ?? c.service;
  const connecter = async (identifiants: Identifiants | null) => {
    setMessage(null);
    setEtape("navigateur");
    try {
      await agenda.connecter(identifiants);
      setEtape("repos");
    } catch (e) {
      setMessage(texteErreur(codeErreur(e)));
      // Après une restauration, le trousseau est vide : la saisie est le seul moyen de continuer.
      setEtape("saisie");
    }
  };
  const deconnecter = async () => {
    const prevenu = await agenda.deconnecter();
    setMessage(
      prevenu
        ? null
        : `${nom} est déconnecté, mais Google n'a pas pu être prévenu. Retire aussi l'accès sur myaccount.google.com/connections.`,
    );
    setEtape("repos");
  };
  if (etape === "navigateur") {
    return (
      <Ligne>
        <p>Donne l'accès dans ton navigateur, puis reviens ici.</p>
        <Bouton onClick={agenda.abandonner}>Annuler</Bouton>
      </Ligne>
    );
  }
  return (
    <>
      <Ligne>
        <p>
          {nom} : {etatDe(c)}
        </p>
        {c.etat === "absente" && etape === "repos" && <Bouton onClick={() => setEtape("saisie")}>Connecter</Bouton>}
        {c.etat === "autorisation_expiree" && (
          <Bouton principal onClick={() => connecter(null)}>
            Reconnecter
          </Bouton>
        )}
        {(c.etat === "active" || c.etat === "en_erreur") && (
          <Bouton onClick={systeme.synchroniser}>Synchroniser</Bouton>
        )}
        {c.etat !== "absente" && etape === "repos" && (
          <>
            <Bouton onClick={() => setEtape("saisie")}>Changer les agendas</Bouton>
            <Bouton onClick={deconnecter}>Déconnecter</Bouton>
          </>
        )}
      </Ligne>
      {c.message && <Message>{c.message}</Message>}
      {message && <Message>{message}</Message>}
      {etape === "saisie" && (
        <Formulaire
          action="Continuer dans le navigateur"
          annuler={() => {
            setMessage(null);
            setEtape("repos");
          }}
          envoyer={(f) =>
            connecter({
              client_id: String(f.get("client_id")),
              client_secret: String(f.get("client_secret")),
              agendas: String(f.get("agendas")).split(/[\s,;]+/),
            })
          }
        >
          <Discret>
            Train-it lit seulement tes heures occupées, jamais le titre, le lieu ni les participants. Les identifiants
            viennent de ton projet Google et restent dans le trousseau de ce Mac.
          </Discret>
          <Champ nom="client_id" libelle="ID client" requis />
          <Champ nom="client_secret" libelle="Code secret du client" type="password" requis />
          <Champ nom="agendas" libelle="Autres agendas à lire, par leur identifiant (facultatif)" />
        </Formulaire>
      )}
    </>
  );
}

function etatDe(c: Connexion): string {
  if (c.etat === "absente") return "pas connecté.";
  if (c.etat === "autorisation_expiree") return "l'accès a expiré. Tes heures déjà lues restent utilisées.";
  return c.derniere_reussite ? `heures lues ${instant(c.derniere_reussite)}.` : "première lecture en cours.";
}

function Avis() {
  const r = useRequete("avis", avis.actifs);
  const [refus, setRefus] = useState(false);
  const regler = async (actif: boolean) => setRefus(!(await avis.regler(actif)) && actif);
  return (
    <Bloc titre="Notifications">
      <Selon de={r}>
        {(actifs) => (
          <Ligne>
            <p>
              {actifs
                ? "Activées : deux par jour au plus, entre 8 h et 21 h."
                : "Désactivées. Elles préviennent quand le travail bloque une séance ou quand elle est allégée."}
            </p>
            <Bouton onClick={() => regler(!actifs)}>
              {actifs ? "Désactiver les notifications" : "Activer les notifications"}
            </Bouton>
          </Ligne>
        )}
      </Selon>
      {refus && (
        <Message>macOS n'a pas donné son accord. Autorise Train-it dans Réglages Système, Notifications.</Message>
      )}
    </Bloc>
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
