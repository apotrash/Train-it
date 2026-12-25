import { useState } from "react";
import { agenda, type Connexion, codeErreur, type Identifiants, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { instant, SERVICES, texteErreur } from "../textes.ts";
import { Bloc, Bouton, Champ, Discret, Formulaire, Ligne, Message, Selon } from "../ui/index.tsx";

export function Connexions() {
  const connexions = useRequete("connexions", systeme.connexions);
  return (
    <Bloc titre="Connexions">
      <Selon de={connexions}>{(liste) => liste.map((c) => <Service key={c.service} c={c} />)}</Selon>
      <Discret>Coros et Withings ne sont pas encore branchés. Les fichiers FIT s'importent dans Sorties.</Discret>
    </Bloc>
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
