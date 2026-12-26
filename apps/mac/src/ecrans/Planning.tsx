import {
  type Alerte,
  ajouterJours,
  enPause,
  type Jour,
  lundi,
  type Proposition,
  type Seance,
  versionCourte,
} from "@train-it/domaine";
import {
  type Blocage,
  cadre,
  choisirCreneau,
  deplacer,
  garderSemaine,
  lire,
  niveau,
  pauses,
  preparerSemaine,
  retablir,
  seancesBloquees,
  semaineAOuvrir,
  supprimer,
} from "@train-it/donnees";
import { type ReactNode, useState } from "react";
import { fuseauActuel, jourActuel, moment } from "../systeme/moment.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, duree, heure, JOURS, km, REFUS, texteAlerte, texteCreneau, texteExplication } from "../textes.ts";
import {
  Bloc,
  Bouton,
  Champ,
  Deplacable,
  Discret,
  Formulaire,
  Ligne,
  Liste,
  Message,
  Onglets,
  Page,
  Repli,
  Selon,
  Semaine,
} from "../ui/index.tsx";
import { Ajustements } from "./Ajustements.tsx";
import { AvisMedical } from "./AvisMedical.tsx";
import { Disponibilites, enMinutes } from "./Disponibilites.tsx";
import { Contenu, EditeurSeance } from "./EditeurSeance.tsx";
import { Nutrition } from "./Nutrition.tsx";
import { EnPause, MettreEnPause } from "./Pause.tsx";
import { SaisieSortie } from "./SaisieSortie.tsx";
import { Saison } from "./Saison.tsx";

const ETATS_SEANCE = { prevue: "", faite: "Faite", manquee: "Manquée", annulee: "Annulée" };

async function planning(semaine: Jour) {
  const m = moment();
  const fin = ajouterJours(semaine, 6);
  const debut = new Date(`${semaine}T00:00:00`).getTime();
  const [seances, occupes, dispo, n, blocages, arrets] = await Promise.all([
    lire.seancesEntre(base, semaine, fin),
    lire.occupesEntre(base, debut, new Date(`${ajouterJours(semaine, 7)}T00:00:00`).getTime()),
    cadre(base),
    niveau(base),
    seancesBloquees(base, m),
    pauses(base),
  ]);
  return { seances, occupes, dispo, niveau: n, blocages, pause: enPause(arrets) };
}

const VUES = ["Semaine", "Saison", "Changements"] as const;

type Props = { jour: Jour; premiere?: Jour; ouvrirSortie: (id: string) => void };
export function Planning({ jour, premiere, ouvrirSortie }: Props) {
  const r = useRequete("planning:ouverture", async () => premiere ?? (await semaineAOuvrir(base, jour)));
  const [vue, setVue] = useState<(typeof VUES)[number]>("Semaine");
  const onglets = <Onglets noms={VUES} actuel={vue} choisir={setVue} />;
  if (vue === "Semaine") {
    return (
      <Selon de={r}>
        {(p) => <VueSemaine jour={jour} premiere={p} onglets={onglets} ouvrirSortie={ouvrirSortie} />}
      </Selon>
    );
  }
  return (
    <Page titre="Planning">
      {onglets}
      {vue === "Saison" ? <Saison jour={jour} /> : <Ajustements jour={jour} />}
    </Page>
  );
}

type PropsSemaine = { jour: Jour; premiere: Jour; onglets: ReactNode; ouvrirSortie: (id: string) => void };
function VueSemaine({ jour, premiere, onglets, ouvrirSortie }: PropsSemaine) {
  const [semaine, setSemaine] = useState(lundi(premiere));
  const [ajout, setAjout] = useState(false);
  const [reglage, setReglage] = useState(false);
  const [arret, setArret] = useState(false);
  const [edition, setEdition] = useState<Seance | null>(null);
  const [retouche, setRetouche] = useState<Seance | null>(null);
  const [faite, setFaite] = useState<Seance | null>(null);
  const [supprimee, setSupprimee] = useState<Seance | null>(null);
  const [proposition, setProposition] = useState<Proposition | null>(null);
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const r = useRequete(`planning:${semaine}`, () => planning(semaine));
  const aller = (s: Jour) => {
    setSemaine(s);
    setProposition(null);
    setAlertes([]);
  };
  const proposer = async () => {
    const p = await preparerSemaine(base, semaine, moment());
    if (p === null || (!p.possible && p.raison === "niveau")) setReglage(true);
    setProposition(p);
  };
  const deposer = async (seances: Seance[], id: string, vers: Jour) => {
    const s = seances.find((x) => x.id === id);
    if (!s || s.jour === vers) return;
    setAlertes(vers < jourActuel() ? [] : await deplacer(base, s, vers, fuseauActuel()));
  };

  return (
    <Page
      titre={`Semaine du ${dateLongue(semaine)}`}
      action={
        <Ligne>
          <Bouton onClick={() => setAjout(true)}>Ajouter une séance</Bouton>
          <Bouton principal onClick={proposer}>
            Proposer la semaine
          </Bouton>
        </Ligne>
      }
    >
      {onglets}
      <Ligne>
        <Bouton onClick={() => aller(ajouterJours(semaine, -7))}>Semaine précédente</Bouton>
        <Bouton onClick={() => aller(lundi(jour))}>Cette semaine</Bouton>
        <Bouton onClick={() => aller(ajouterJours(semaine, 7))}>Semaine suivante</Bouton>
        <Bouton onClick={() => setReglage(!reglage)}>Mes disponibilités</Bouton>
        {r.etat === "pret" && !r.donnees.pause && !arret && (
          <Bouton onClick={() => setArret(true)}>Mettre le plan en pause</Bouton>
        )}
      </Ligne>
      {r.etat === "pret" && r.donnees.pause && <EnPause p={r.donnees.pause} jour={jour} />}
      {arret && (
        <MettreEnPause
          jour={jour}
          fermer={() => {
            setArret(false);
            setProposition(null);
          }}
        />
      )}
      {reglage && r.etat === "pret" && (
        <Disponibilites
          jour={jour}
          dispo={r.donnees.dispo}
          actuel={r.donnees.niveau}
          fermer={() => setReglage(false)}
        />
      )}
      {ajout && (
        <EditeurSeance
          jour={jour >= semaine && jour <= ajouterJours(semaine, 6) ? jour : semaine}
          fermer={() => setAjout(false)}
        />
      )}
      {retouche && (
        <EditeurSeance key={retouche.id} jour={retouche.jour} seance={retouche} fermer={() => setRetouche(null)} />
      )}
      {edition && <Deplacement key={edition.id} s={edition} jour={jour} fermer={() => setEdition(null)} />}
      {faite && (
        <SaisieSortie key={faite.id} jour={jour} seance={faite} fermer={() => setFaite(null)} noter={ouvrirSortie} />
      )}
      {supprimee && (
        <Ligne>
          <p>{supprimee.titre} supprimée.</p>
          <Bouton onClick={() => retablir(base, "seances", supprimee.id).then(() => setSupprimee(null))}>
            Annuler la suppression
          </Bouton>
        </Ligne>
      )}
      {proposition && !reglage && (
        <Apercu
          p={proposition}
          garder={async (p) => {
            await garderSemaine(base, semaine, moment(), p);
            setProposition(null);
          }}
          fermer={() => setProposition(null)}
        />
      )}
      {alertes.map((a) => (
        <Message key={a.regle}>{texteAlerte(a)}</Message>
      ))}
      <Selon de={r}>
        {(d) => (
          <>
            {d.blocages.map((x) => (
              <SeanceBloquee key={x.seance.id} b={x} />
            ))}
            {d.seances.length === 0 && <p>Aucune séance cette semaine.</p>}
            <Semaine
              colonnes={JOURS.map((nom, i) => {
                const j = ajouterJours(semaine, i);
                return {
                  cle: j,
                  titre: `${nom} ${Number(j.slice(8))}`,
                  actuelle: j === jour,
                  surDepot: (id) => void deposer(d.seances, id, j),
                  contenu: (
                    <>
                      {d.occupes
                        .filter((o) => jourDe(o.debut_utc) <= j && jourDe(o.fin_utc) >= j)
                        .map((o) => (
                          <Discret key={o.debut_utc + o.fin_utc}>
                            Occupé, {heure(o.debut_utc)} à {heure(o.fin_utc)}
                          </Discret>
                        ))}
                      {d.seances
                        .filter((s) => s.jour === j)
                        .map((s) => (
                          <Deplacable key={s.id} id={s.id} actif={s.etat === "prevue"}>
                            <p>{s.titre}</p>
                            <p>
                              {s.debut_utc && `${heure(s.debut_utc)}, `}
                              {duree(s.duree_s)}
                              {s.distance_m !== null && `, ${km(s.distance_m)}`}
                            </p>
                            {ETATS_SEANCE[s.etat] && <Discret>{ETATS_SEANCE[s.etat]}</Discret>}
                            {s.blocs.length > 0 && (
                              <Repli titre="Contenu">
                                <Contenu blocs={s.blocs} />
                              </Repli>
                            )}
                            {(s.etat === "prevue" || s.etat === "manquee") && s.jour <= jour && (
                              <Bouton onClick={() => setFaite(s)}>C'est fait</Bouton>
                            )}
                            {s.etat === "prevue" && (
                              <>
                                <Nutrition s={s} jour={jour} />
                                <Bouton onClick={() => setRetouche(s)}>Modifier</Bouton>
                                <Bouton onClick={() => setEdition(s)}>Déplacer</Bouton>
                              </>
                            )}
                            {s.etat !== "faite" && (
                              <Bouton
                                onClick={async () => {
                                  await supprimer(base, "seances", s.id);
                                  setSupprimee(s);
                                }}
                              >
                                Supprimer
                              </Bouton>
                            )}
                          </Deplacable>
                        ))}
                    </>
                  ),
                };
              })}
            />
          </>
        )}
      </Selon>
    </Page>
  );
}

/** Jour local d'un instant, pour ranger les rendez-vous dans les colonnes. */
const jourDe = (iso: string): Jour => new Date(iso).toLocaleDateString("sv-SE");

function Apercu({
  p,
  garder,
  fermer,
}: {
  p: Proposition;
  garder: (p: Extract<Proposition, { possible: true }>) => Promise<void>;
  fermer: () => void;
}) {
  if (!p.possible && p.raison === "avis_medical") return <AvisMedical jour={jourActuel()} />;
  if (!p.possible) return <Message>{REFUS[p.raison]}</Message>;
  return (
    <Bloc titre="Semaine proposée">
      <Liste
        elements={p.seances.map((s) => ({ ...s, id: `${s.jour}${s.type}` }))}
        rendu={(s) => (
          <p>
            {dateLongue(s.jour)}
            {s.debut_utc && `, ${heure(s.debut_utc)}`} : {s.titre}, {duree(s.duree_s)}
            {s.distance_m !== null && `, ${km(s.distance_m)}`}
          </p>
        )}
      />
      {p.explications.map((e) => (
        <Discret key={e.sujet}>{texteExplication(e)}</Discret>
      ))}
      {p.alertes.map((a) => (
        <Message key={a.regle}>{texteAlerte(a)}</Message>
      ))}
      <Ligne>
        <Bouton principal onClick={() => garder(p)}>
          Garder cette semaine
        </Bouton>
        <Bouton onClick={fermer}>Ne pas garder</Bouton>
      </Ligne>
    </Bloc>
  );
}

export function SeanceBloquee({ b }: { b: Blocage }) {
  return (
    <Bloc titre={`Le travail bloque : ${b.seance.titre}, ${dateLongue(b.seance.jour)}`}>
      {b.choix.length === 0 && <p>Aucun autre créneau cette semaine. Tu peux la supprimer sans la rattraper.</p>}
      <Ligne>
        {b.choix.map((c) => (
          <Bouton key={c.debut_utc + c.courte} onClick={() => choisirCreneau(base, b.seance, c)}>
            {texteCreneau(c, duree(versionCourte(b.seance).duree_s))}
          </Bouton>
        ))}
      </Ligne>
    </Bloc>
  );
}

function Deplacement({ s, jour, fermer }: { s: Seance; jour: Jour; fermer: () => void }) {
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const envoyer = async (f: FormData) => {
    const h = String(f.get("heure"));
    const a = await deplacer(base, s, String(f.get("jour")), fuseauActuel(), h ? enMinutes(h) : null);
    setAlertes(a);
    if (!a.some((x) => x.bloque)) fermer();
  };
  return (
    <Bloc titre={`Déplacer : ${s.titre}`}>
      <Formulaire envoyer={envoyer} action="Déplacer la séance" annuler={fermer}>
        <Ligne>
          <Champ nom="jour" libelle="Jour" type="date" min={jour} valeur={s.jour} requis />
          <Champ
            nom="heure"
            libelle="Heure"
            type="time"
            valeur={s.debut_utc && new Date(s.debut_utc).toLocaleTimeString("sv-SE").slice(0, 5)}
          />
        </Ligne>
        {alertes.map((a) => (
          <Message key={a.regle}>{texteAlerte(a)}</Message>
        ))}
      </Formulaire>
    </Bloc>
  );
}
