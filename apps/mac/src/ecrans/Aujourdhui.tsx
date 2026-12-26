import { decompte, enPause, type Jour, lundi, type Seance } from "@train-it/domaine";
import {
  type Ajustement,
  ajustementEnCours,
  arretAExpliquer,
  avisAttendu,
  defaireAjustement,
  etatActuel,
  lire,
  pauses,
  resumeALire,
  seancesBloquees,
} from "@train-it/donnees";
import { useEffect, useState } from "react";
import { moment } from "../systeme/moment.ts";
import { base, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { ABSENT, dateLongue, duree, ETATS, heure, km, MOTIFS, PHASES } from "../textes.ts";
import { Bloc, Bouton, Discret, Liste, Message, Page, Selon } from "../ui/index.tsx";
import { AVoir } from "./AVoir.tsx";
import { AvisMedical } from "./AvisMedical.tsx";
import { BienDemarrer } from "./BienDemarrer.tsx";
import { Contenu } from "./EditeurSeance.tsx";
import { Nutrition } from "./Nutrition.tsx";
import { EnPause } from "./Pause.tsx";
import { SeanceBloquee } from "./Planning.tsx";
import { Propositions } from "./Propositions.tsx";
import type { Aller } from "./Reglages.tsx";
import { FormulaireRessenti } from "./Ressenti.tsx";
import { Resume } from "./Resume.tsx";
import { RetourApresAbsence } from "./RetourApresAbsence.tsx";
import { SaisieSortie } from "./SaisieSortie.tsx";

async function tableau(jour: Jour) {
  const [seances, etat, ressenti, courses, sorties, blocages, arrets, arret, resume, avis_attendu] = await Promise.all([
    lire.seancesEntre(base, jour, jour),
    etatActuel(base, jour),
    lire.ressentiMatin(base, jour),
    lire.courses(base),
    lire.sorties(base, 20),
    seancesBloquees(base, moment()),
    pauses(base),
    arretAExpliquer(base, jour),
    resumeALire(base, jour),
    avisAttendu(base),
  ]);
  const [ajustements, sansRessenti] = await Promise.all([
    Promise.all(seances.map((s) => ajustementEnCours(base, s.id))),
    Promise.all(sorties.slice(0, 3).map(async (s) => ((await lire.ressentiSortie(base, s.id)) ? null : s))),
  ]);
  const course = courses.find((c) => c.role === "principale" && c.jour >= jour) ?? null;
  const depart = await lire.reglage(base, "plan.depart", lundi(jour));
  return {
    seances: seances.map((s, i) => ({ ...s, ajustement: ajustements[i] ?? null })),
    etat,
    ressenti,
    depart,
    course: course && { ...course, decompte: decompte(course, depart, jour) },
    blocages,
    pause: enPause(arrets),
    arret,
    resume,
    avis_attendu,
    aNoter: sansRessenti.filter((s) => s !== null),
  };
}

type Props = { jour: Jour; ouvrirSortie: (id: string) => void; aller: Aller };
export function Aujourdhui({ jour, ouvrirSortie, aller }: Props) {
  const r = useRequete(`aujourdhui:${jour}`, () => tableau(jour));
  const pret = r.etat !== "chargement";
  const seances = r.etat === "pret" ? r.donnees.seances : null;

  useEffect(() => {
    // La fenêtre est encore cachée : requestAnimationFrame ne se déclencherait jamais.
    if (pret) setTimeout(() => void systeme.pret());
  }, [pret]);
  useEffect(() => {
    if (seances) void systeme.resumeDuJour(seances.map(enBref).join(", ") || "Pas de séance aujourd'hui");
  }, [seances]);

  return (
    <Page titre={dateLongue(jour)}>
      <Selon de={r}>
        {(d) => (
          <>
            {d.avis_attendu && <AvisMedical jour={jour} />}
            {!d.avis_attendu && !d.pause && <BienDemarrer jour={jour} aller={aller} />}
            {d.pause && <EnPause p={d.pause} jour={jour} />}
            {d.arret && <RetourApresAbsence a={d.arret} jour={jour} aller={aller} />}
            <Bloc titre="Séance du jour">
              {d.seances.length === 0 && <p>Pas de séance prévue aujourd'hui.</p>}
              <Liste
                elements={d.seances}
                rendu={(s) => <SeanceDuJour s={s} jour={jour} ajustement={s.ajustement} ouvrirSortie={ouvrirSortie} />}
              />
            </Bloc>
            {d.blocages.map((b) => (
              <SeanceBloquee key={b.seance.id} b={b} />
            ))}
            <Propositions />
            {d.resume && <Resume r={d.resume} jour={jour} aller={aller} />}
            <AVoir jour={jour} aller={aller} />
            <Bloc titre="Ton état">
              <p>{ETATS[d.etat.couleur]}</p>
              {d.etat.motifs.length > 0 && <p>Raison : {d.etat.motifs.map((m) => MOTIFS[m]).join(", ")}.</p>}
              {d.etat.motifs.includes("signe_alarme") && (
                <Message>
                  Arrête tout effort. Douleur dans la poitrine, malaise ou essoufflement inhabituel : appelle le 112.
                </Message>
              )}
              {d.etat.absentes.some((a) => a !== "ressenti") && (
                <Discret>Montre : {ABSENT.toLowerCase()} cette nuit.</Discret>
              )}
            </Bloc>
            <Bloc titre={d.ressenti ? "Corriger le ressenti du matin" : "Comment te sens-tu ce matin ?"}>
              <FormulaireRessenti
                key={JSON.stringify(d.ressenti)}
                aujourdhui={jour}
                jour={jour}
                sortie={null}
                actuel={d.ressenti}
              />
            </Bloc>
            {d.aNoter.length > 0 && (
              <Bloc titre="Sorties sans ressenti">
                <Liste
                  elements={d.aNoter}
                  rendu={(s) => (
                    <Bouton onClick={() => ouvrirSortie(s.id)}>{`Noter la sortie du ${dateLongue(s.jour)}`}</Bouton>
                  )}
                />
              </Bloc>
            )}
            <Bloc titre="Prochaine course">
              {d.course ? (
                <p>
                  {d.course.nom} :{" "}
                  {d.course.decompte?.jours === 0 ? "c'est aujourd'hui" : `dans ${d.course.decompte?.jours} jours`}
                  {d.course.decompte?.phase && `, phase ${PHASES[d.course.decompte.phase]}`}
                  {d.depart > jour && `. Ton plan commence ${dateLongue(d.depart)}`}
                </p>
              ) : (
                <p>Aucune course principale. Ajoute-la dans Courses.</p>
              )}
            </Bloc>
          </>
        )}
      </Selon>
    </Page>
  );
}

const enBref = (s: Seance) => (s.etat === "annulee" ? `${s.titre} (repos)` : `${s.titre}, ${duree(s.duree_s)}`);

type PropsSeance = { s: Seance; jour: Jour; ajustement: Ajustement | null; ouvrirSortie: (id: string) => void };
function SeanceDuJour({ s, jour, ajustement, ouvrirSortie }: PropsSeance) {
  const [saisie, setSaisie] = useState(false);
  const etat = { prevue: "", faite: "Faite", manquee: "Manquée", annulee: "Annulée, repos" }[s.etat];
  return (
    <div className="pile serre">
      <p>
        {s.titre}, {duree(s.duree_s)}
        {s.distance_m !== null && `, ${km(s.distance_m)}`}
        {s.debut_utc && `, à ${heure(s.debut_utc)}`}
      </p>
      {s.etat === "prevue" && <Contenu blocs={s.blocs} />}
      {s.etat !== "annulee" && <Nutrition s={s} jour={jour} />}
      {etat && <p>{etat}</p>}
      {s.etat === "prevue" && !saisie && (
        <div>
          <Bouton onClick={() => setSaisie(true)}>C'est fait</Bouton>
        </div>
      )}
      {saisie && <SaisieSortie jour={jour} seance={s} fermer={() => setSaisie(false)} noter={ouvrirSortie} />}
      {ajustement && s.etat !== "faite" && (
        <>
          <Discret>
            Séance d'origine : {ajustement.avant.titre ?? s.titre}, {duree(ajustement.avant.duree_s ?? s.duree_s)}
          </Discret>
          <div>
            <Bouton onClick={() => defaireAjustement(base, ajustement)}>Revenir à la séance d'origine</Bouton>
          </div>
        </>
      )}
    </div>
  );
}
