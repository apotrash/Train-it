import { type Jour, type NomRepere, REPERES } from "@train-it/domaine";
import { cadre, niveau } from "@train-it/donnees";
import { useState } from "react";
import { avis, base, systeme } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { Bloc, Bouton, Discret, Ligne, Message, Onglets, Page, Selon } from "../ui/index.tsx";
import { Affichage } from "./Affichage.tsx";
import { Cartes } from "./Cartes.tsx";
import { Chiffrement } from "./Chiffrement.tsx";
import { ClaudeSurMac } from "./ClaudeSurMac.tsx";
import { CleClaude } from "./CleClaude.tsx";
import { Connexions } from "./Connexions.tsx";
import { Disponibilites } from "./Disponibilites.tsx";
import { MesDonnees } from "./MesDonnees.tsx";
import { Sauvegarde } from "./Sauvegarde.tsx";

export const PAGES_REGLAGES = [
  "Disponibilités",
  "Connexions",
  "Entraînement",
  "Cartes",
  "Notifications",
  "Textes de l'IA",
  "Affichage",
  "Données et sauvegarde",
  "À propos",
] as const;

export type PageReglages = (typeof PAGES_REGLAGES)[number];
/** Ouvre une rubrique, et la page voulue dans les réglages. */
export type Aller = (
  ...ou: ["Aujourd'hui"] | ["Courses"] | ["Planning", Jour?] | ["Sorties"] | ["Réglages", PageReglages]
) => void;

export function Reglages({ jour, premiere = "Disponibilités" }: { jour: Jour; premiere?: PageReglages }) {
  const [page, setPage] = useState(premiere);
  return (
    <Page titre="Réglages">
      <Onglets noms={PAGES_REGLAGES} actuel={page} choisir={setPage} />
      {page === "Disponibilités" && <MesDisponibilites jour={jour} />}
      {page === "Connexions" && (
        <>
          <Connexions />
          <ClaudeSurMac />
        </>
      )}
      {page === "Entraînement" && <Seuils />}
      {page === "Cartes" && <Cartes />}
      {page === "Notifications" && <Avis />}
      {page === "Textes de l'IA" && <CleClaude />}
      {page === "Affichage" && <Affichage />}
      {page === "Données et sauvegarde" && (
        <>
          <Sauvegarde />
          <MesDonnees />
        </>
      )}
      {page === "À propos" && <APropos />}
    </Page>
  );
}

export function MesDisponibilites({ jour }: { jour: Jour }) {
  const r = useRequete("reglages:disponibilites", async () => ({
    dispo: await cadre(base),
    niveau: await niveau(base),
  }));
  return <Selon de={r}>{(d) => <Disponibilites jour={jour} dispo={d.dispo} actuel={d.niveau} />}</Selon>;
}

function Seuils() {
  return (
    <Bloc titre="Entraînement">
      <p>
        Si ton état du jour le demande, Train-it allège la séance puis te le dit. Tu peux toujours revenir à la séance
        d'origine.
      </p>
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
  );
}

export function Avis() {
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
                : "Désactivées. Elles préviennent quand le travail bloque une séance, quand elle est allégée, et le dimanche pour ton résumé."}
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

function APropos() {
  const etat = useRequete("systeme", async () => ({
    ...(await systeme.etat()),
    ouverture: await systeme.pret(),
    auto: await systeme.demarrageAuto(),
  }));
  return (
    <Bloc titre="À propos">
      <Selon de={etat}>
        {(s) => (
          <>
            <Chiffrement actif={s.disque_chiffre} />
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
  );
}
