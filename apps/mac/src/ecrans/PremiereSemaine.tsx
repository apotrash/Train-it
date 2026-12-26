/** La première semaine, affichée et ajustée avant d'être gardée. */
import {
  type Alerte,
  ajouterJours,
  type Jour,
  joursEntre,
  type Proposee,
  type Proposition,
  phases,
} from "@train-it/domaine";
import {
  allerAEtape,
  deplacerProposee,
  type EcranAccueil,
  garderSemaine,
  lire,
  preparerSemaine,
  semaineAOuvrir,
} from "@train-it/donnees";
import { useState } from "react";
import { fuseauActuel, moment } from "../systeme/moment.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import {
  dateLongue,
  duree,
  heure,
  JOURS,
  km,
  PHASES,
  REFUS,
  texteAlerte,
  texteExplication,
  UTILITES,
} from "../textes.ts";
import { Bloc, Bouton, Choix, Deplacable, Discret, Ligne, Message, Selon, Semaine } from "../ui/index.tsx";
import { AvisMedical } from "./AvisMedical.tsx";

type Possible = Extract<Proposition, { possible: true }>;

async function preparer(jour: Jour) {
  const semaine = await semaineAOuvrir(base, jour);
  const [p, courses] = await Promise.all([preparerSemaine(base, semaine, moment()), lire.courses(base)]);
  const course = courses.find((c) => c.role === "principale" && c.jour >= semaine);
  const [actuelle, suivante] = course ? phases(semaine, course.jour) : [];
  return { semaine, p, actuelle, suivante };
}

export function PremiereSemaine({ jour }: { jour: Jour }) {
  const r = useRequete(`accueil:semaine:${jour}`, () => preparer(jour));
  return (
    <Selon de={r}>
      {({ semaine, p, actuelle, suivante }) => {
        if (p === null) return <Refus texte={REFUS.niveau} vers="jours" action="Indiquer mes jours" />;
        if (!p.possible) {
          if (p.raison === "avis_medical") return <AvisMedical jour={jour} />;
          if (p.raison === "niveau") return <Refus texte={REFUS.niveau} vers="niveau" action="Indiquer mon niveau" />;
          if (p.raison === "aucun_creneau")
            return <Refus texte={REFUS.aucun_creneau} vers="jours" action="Changer mes jours" />;
          return <Message>{REFUS[p.raison]}</Message>;
        }
        return (
          <>
            <Ajustable key={JSON.stringify(p.seances)} p={p} semaine={semaine} jour={jour} />
            {actuelle && (
              <Discret>
                Phase : {PHASES[actuelle.nom].toLowerCase()} jusqu'au {dateLongue(actuelle.fin)}
                {suivante && `, puis ${PHASES[suivante.nom].toLowerCase()}`}.
              </Discret>
            )}
          </>
        );
      }}
    </Selon>
  );
}

const Refus = ({ texte, vers, action }: { texte: string; vers: EcranAccueil; action: string }) => (
  <>
    <Message>{texte}</Message>
    <Ligne>
      <Bouton onClick={() => allerAEtape(base, vers)}>{action}</Bouton>
    </Ligne>
  </>
);

/** Rien n'est enregistré avant « Garder cette semaine » : les gestes ne changent que la proposition. */
function Ajustable({ p, semaine, jour }: { p: Possible; semaine: Jour; jour: Jour }) {
  const [{ seances, alertes, geste }, setEtat] = useState<{ seances: Proposee[]; alertes: Alerte[]; geste: number }>({
    seances: p.seances,
    alertes: p.alertes,
    geste: 0,
  });
  const deplacer = async (s: Proposee | undefined, vers: Jour) => {
    if (!s || s.jour === vers || vers < jour) return;
    const suite = await deplacerProposee(base, seances, s, vers, fuseauActuel());
    // `geste` recrée les listes de jours : un déplacement refusé y laisserait sinon le mauvais jour.
    setEtat({ ...suite, geste: geste + 1 });
  };
  const retirer = (s: Proposee) => setEtat({ seances: seances.filter((x) => x !== s), alertes: [], geste: geste + 1 });
  const garder = async () => {
    await garderSemaine(base, semaine, moment(), { ...p, seances });
    await allerAEtape(base, "proteger");
  };
  const possibles = Object.fromEntries(
    JOURS.map((nom, i) => [ajouterJours(semaine, i), nom] as const).filter(([j]) => j >= jour),
  );
  return (
    <Bloc titre={`Semaine du ${dateLongue(semaine)}`}>
      <Semaine
        colonnes={JOURS.map((nom, i) => {
          const j = ajouterJours(semaine, i);
          return {
            cle: j,
            titre: `${nom} ${Number(j.slice(8))}`,
            actuelle: joursEntre(j, jour) === 0,
            surDepot: (id) => void deplacer(seances[Number(id)], j),
            contenu: seances.map((s, k) =>
              s.jour !== j ? null : (
                <Deplacable key={`${geste}:${s.type}:${s.debut_utc}`} id={String(k)} actif>
                  <p>{s.titre}</p>
                  <p>
                    {s.debut_utc && `${heure(s.debut_utc)}, `}
                    {duree(s.duree_s)}
                    {s.distance_m !== null && `, ${km(s.distance_m)}`}
                  </p>
                  <Discret>{UTILITES[s.type]}</Discret>
                  <Choix
                    nom={`jour_${k}`}
                    libelle="Jour"
                    valeur={s.jour}
                    options={possibles}
                    changer={(v) => void deplacer(s, v)}
                  />
                  <Bouton onClick={() => retirer(s)}>Retirer</Bouton>
                </Deplacable>
              ),
            ),
          };
        })}
      />
      {alertes.map((a) => (
        <Message key={a.regle}>{texteAlerte(a)}</Message>
      ))}
      {p.explications
        .filter((e) => e.sujet !== "phase")
        .map((e) => (
          <Discret key={e.sujet}>{texteExplication(e)}</Discret>
        ))}
      <Discret>
        Glisse une séance sur un autre jour, ou choisis son jour. Une fois la semaine gardée, tu peux changer le contenu
        d'une séance dans Planning.
      </Discret>
      <Ligne>
        {seances.length > 0 && (
          <Bouton principal onClick={garder}>
            Garder cette semaine
          </Bouton>
        )}
        {(geste > 0 || seances.length === 0) && (
          <Bouton onClick={() => setEtat({ seances: p.seances, alertes: p.alertes, geste: geste + 1 })}>
            Revenir à la proposition
          </Bouton>
        )}
      </Ligne>
    </Bloc>
  );
}
