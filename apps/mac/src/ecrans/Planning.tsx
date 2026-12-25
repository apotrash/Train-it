import { type Alerte, ajouterJours, type Jour, lundi, type Seance, type TypeSeance } from "@train-it/domaine";
import { alertesSeance, enregistrerSeance, lire, retablir, supprimer } from "@train-it/donnees";
import { useState } from "react";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, duree, km, TYPES_SEANCE, texteAlerte } from "../textes.ts";
import { Bloc, Bouton, Champ, Choix, Discret, Formulaire, Ligne, Liste, Message, Page, Selon } from "../ui/index.tsx";

export function Planning({ jour }: { jour: Jour }) {
  const [semaine, setSemaine] = useState(lundi(jour));
  const [ajout, setAjout] = useState(false);
  const [supprimee, setSupprimee] = useState<Seance | null>(null);
  const fin = ajouterJours(semaine, 6);
  const r = useRequete(`planning:${semaine}`, () => lire.seancesEntre(base, semaine, fin));
  const retirer = async (s: Seance) => {
    await supprimer(base, "seances", s.id);
    setSupprimee(s);
  };
  return (
    <Page
      titre={`Semaine du ${dateLongue(semaine)}`}
      action={
        <Bouton principal onClick={() => setAjout(true)}>
          Ajouter une séance
        </Bouton>
      }
    >
      <Ligne>
        <Bouton onClick={() => setSemaine(ajouterJours(semaine, -7))}>Semaine précédente</Bouton>
        <Bouton onClick={() => setSemaine(lundi(jour))}>Cette semaine</Bouton>
        <Bouton onClick={() => setSemaine(ajouterJours(semaine, 7))}>Semaine suivante</Bouton>
      </Ligne>
      {ajout && (
        <NouvelleSeance jour={jour >= semaine && jour <= fin ? jour : semaine} fermer={() => setAjout(false)} />
      )}
      {supprimee && (
        <Ligne>
          <p>{supprimee.titre} supprimée.</p>
          <Bouton onClick={() => retablir(base, "seances", supprimee.id).then(() => setSupprimee(null))}>
            Annuler la suppression
          </Bouton>
        </Ligne>
      )}
      <Bloc>
        <Selon de={r} vide={<p>Aucune séance cette semaine.</p>}>
          {(seances) => (
            <Liste
              elements={seances}
              rendu={(s) => (
                <div className="ligne entre">
                  <div>
                    <p>
                      {s.titre}, {duree(s.duree_s)}
                      {s.distance_m !== null && `, ${km(s.distance_m)}`}
                    </p>
                    <Discret>
                      {dateLongue(s.jour)}
                      {s.etat !== "prevue" && `, ${{ faite: "faite", manquee: "manquée", annulee: "annulée" }[s.etat]}`}
                    </Discret>
                  </div>
                  {s.etat !== "faite" && <Bouton onClick={() => retirer(s)}>Supprimer</Bouton>}
                </div>
              )}
            />
          )}
        </Selon>
      </Bloc>
    </Page>
  );
}

function NouvelleSeance({ jour, fermer }: { jour: Jour; fermer: () => void }) {
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const envoyer = async (f: FormData) => {
    const type = f.get("type") as TypeSeance;
    const distance = Number(f.get("distance"));
    const s = {
      jour: String(f.get("jour")),
      debut_utc: null,
      type,
      titre: String(f.get("titre")).trim() || TYPES_SEANCE[type],
      duree_s: Number(f.get("duree")) * 60,
      distance_m: distance > 0 ? distance * 1000 : null,
      denivele_m: null,
    };
    const a = await alertesSeance(base, { ...s, id: "", etat: "prevue" });
    setAlertes(a);
    if (a.some((x) => x.bloque)) return;
    await enregistrerSeance(base, s);
    fermer();
  };
  return (
    <Bloc titre="Nouvelle séance">
      <Formulaire envoyer={envoyer} action="Enregistrer" annuler={fermer}>
        <Ligne>
          <Champ nom="jour" libelle="Jour" type="date" valeur={jour} requis />
          <Choix nom="type" libelle="Type" options={TYPES_SEANCE} />
          <Champ nom="titre" libelle="Titre (facultatif)" />
          <Champ nom="duree" libelle="Durée en minutes" type="number" min={1} max={1440} requis />
          <Champ nom="distance" libelle="Distance en km (facultatif)" type="number" min={0} step="any" />
        </Ligne>
        {alertes.map((a) => (
          <Message key={a.regle}>{texteAlerte(a)}</Message>
        ))}
      </Formulaire>
    </Bloc>
  );
}
