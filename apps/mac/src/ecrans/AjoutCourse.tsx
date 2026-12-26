/** Trouver une course et la faire lire, ou passer à la saisie à la main. */
import {
  type CourseCatalogue,
  chercherAuCatalogue,
  controler,
  type Jour,
  type Lecture,
  propositionDuCatalogue,
} from "@train-it/domaine";
import { lire } from "@train-it/donnees";
import { useState } from "react";
import { lirePdf } from "../systeme/courses.ts";
import { base, type CourseTrouvee, codeErreur, ia } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { date, km, metres, texteErreur } from "../textes.ts";
import {
  Bloc,
  Bouton,
  Champ,
  Discret,
  Fichier,
  Formulaire,
  Ligne,
  Message,
  Recherche,
  Repli,
  Selon,
  ZoneTexte,
} from "../ui/index.tsx";
import type { Brouillon } from "./FicheCourse.tsx";

type Props = { jour: Jour; remplir: (b: Brouillon) => void; fermer: () => void };

export function AjoutCourse({ jour, remplir, fermer }: Props) {
  const r = useRequete("ia", ia.etat);
  const [trouvees, setTrouvees] = useState<CourseTrouvee[] | null>(null);
  const [attente, setAttente] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const pendant = async (dit: string, action: () => Promise<void>) => {
    if (attente) return;
    setAttente(dit);
    setErreur(null);
    try {
      await action();
    } catch (e) {
      console.error(e);
      setErreur(texteErreur(codeErreur(e)));
    } finally {
      setAttente(null);
    }
  };
  const importer = (nom: string, site: string | undefined, lire: () => Promise<Lecture>, du_site = false) =>
    pendant("Lecture en cours. Cela peut prendre quelques minutes.", async () => {
      const l = await lire();
      remplir({ nom, site, proposition: controler(l), site_lu_le: du_site ? l.lu_le : undefined });
    });
  const importerSite = (nom: string, adresse: string) =>
    importer(nom, adresse, () => ia.lireCourse(nom, { type: "site", adresse }), true);

  return (
    <Bloc titre="Ajouter une course">
      <Catalogue jour={jour} remplir={remplir} />
      {attente && <p role="status">{attente}</p>}
      {erreur && <Message>{erreur}</Message>}
      <Selon de={r}>
        {(s) =>
          s.cle_presente ? (
            <>
              <Formulaire
                action="Chercher"
                envoyer={(f) =>
                  pendant("Recherche en cours. Cela peut prendre une minute.", async () => {
                    setTrouvees(null);
                    setTrouvees(await ia.chercherCourse(String(f.get("recherche"))));
                  })
                }
              >
                <Champ nom="recherche" libelle="Nom de la course, ou lieu, période et distance" requis />
              </Formulaire>
              {trouvees && <Trouvees courses={trouvees} importer={importerSite} remplir={remplir} />}
              <Repli titre="Je connais le site, ou j'ai le règlement">
                <Autres importer={importer} importerSite={importerSite} />
              </Repli>
            </>
          ) : (
            <Discret>
              Pour chercher une autre course et lire son site, ajoute ta clé Claude dans Réglages. Tu peux aussi remplir
              la fiche à la main.
            </Discret>
          )
        }
      </Selon>
      <Ligne>
        <Bouton onClick={() => remplir({})}>Remplir à la main</Bouton>
        <Bouton onClick={fermer}>Fermer</Bouton>
      </Ligne>
    </Bloc>
  );
}

const MONTREES = 20;
/** Courses livrées avec l'app : sans clé, sans réseau, à vérifier puis à enregistrer comme les autres. */
function Catalogue({ jour, remplir }: Pick<Props, "jour" | "remplir">) {
  const [recherche, setRecherche] = useState("");
  const r = useRequete("courses:sites", () => lire.courses(base));
  const sites = r.etat === "pret" ? r.donnees.map((c) => c.site) : [];
  const courses = chercherAuCatalogue(recherche, jour);
  const choisir = (c: CourseCatalogue) =>
    remplir({ site: c.site, proposition: propositionDuCatalogue(c), site_lu_le: c.releve_le });
  return (
    <>
      <Recherche libelle="Chercher dans les courses déjà préparées" valeur={recherche} changer={setRecherche} />
      {courses.length === 0 && <p>Aucune course préparée ne correspond.</p>}
      <ul className="liste">
        {courses.slice(0, MONTREES).map((c) => (
          <li key={c.site}>
            <div className="ligne entre">
              <div>
                <p>
                  {c.nom}, {c.evenement}
                </p>
                <Discret>
                  {[
                    date(c.jour),
                    c.lieu_evenement,
                    c.distance_m !== null && km(c.distance_m),
                    c.denivele_m !== null && `${metres(c.denivele_m)} de dénivelé`,
                    c.public,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Discret>
              </div>
              {sites.includes(c.site) ? <p>Déjà ajoutée</p> : <Bouton onClick={() => choisir(c)}>Choisir</Bouton>}
            </div>
          </li>
        ))}
      </ul>
      {courses.length > MONTREES && <Discret>{courses.length - MONTREES} autres : précise ta recherche.</Discret>}
    </>
  );
}

type PropsTrouvees = {
  courses: CourseTrouvee[];
  importer: (nom: string, site: string) => Promise<void>;
  remplir: Props["remplir"];
};
function Trouvees({ courses, importer, remplir }: PropsTrouvees) {
  if (courses.length === 0) return <p>Aucune course trouvée. Essaie un autre nom, ou remplis la fiche à la main.</p>;
  return (
    <>
      <Discret>
        La recherche peut oublier des courses. Ces informations aident à choisir ; la fiche vient du site de
        l'organisateur.
      </Discret>
      <ul className="liste">
        {courses.map((c) => {
          const lisible = /^https?:\/\//.test(c.site);
          return (
            <li key={`${c.nom} ${c.jour} ${c.distance_km}`}>
              <div className="ligne entre">
                <div>
                  <p>{c.nom}</p>
                  <Discret>
                    {[
                      /^\d{4}-\d{2}-\d{2}$/.test(c.jour) ? date(c.jour) : "date non trouvée",
                      c.lieu,
                      c.distance_km && `${c.distance_km} km`,
                      c.denivele_m && `${c.denivele_m} m de dénivelé`,
                      lisible ? c.site : "site non trouvé",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </Discret>
                </div>
                <Bouton onClick={() => (lisible ? importer(c.nom, c.site) : remplir({ nom: c.nom }))}>
                  {lisible ? "Lire le site" : "Remplir à la main"}
                </Bouton>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

type PropsAutres = {
  importer: (nom: string, site: string | undefined, lire: () => Promise<Lecture>) => Promise<void>;
  importerSite: (nom: string, site: string) => Promise<void>;
};
function Autres({ importer, importerSite }: PropsAutres) {
  const [pdf, setPdf] = useState<File | null>(null);
  const envoyer = async (f: FormData) => {
    const nom = String(f.get("nom_epreuve")).trim();
    const site = String(f.get("lien")).trim();
    const texte = String(f.get("texte")).trim();
    if (site && !/^https?:\/\//.test(site)) throw { code: "adresse_invalide" };
    // Un document fourni par la personne passe avant le site : elle l'a choisi exprès.
    if (pdf) return importer(nom, site || undefined, () => lirePdf(nom, pdf));
    if (texte) return importer(nom, site || undefined, () => ia.lireCourse(nom, { type: "texte", texte }));
    if (site) return importerSite(nom, site);
    throw { code: "rien_a_lire" };
  };
  return (
    <Formulaire action="Lire" envoyer={envoyer}>
      <Champ nom="nom_epreuve" libelle="Nom de l'épreuve, avec sa distance" requis />
      <Champ nom="lien" libelle="Lien du site de l'organisateur" />
      <Ligne>
        <Fichier accepte=".pdf,application/pdf" choisir={async (f) => setPdf(f)}>
          Choisir le règlement en PDF
        </Fichier>
        {pdf && <p>{pdf.name}</p>}
      </Ligne>
      <ZoneTexte nom="texte" libelle="Ou le texte copié depuis la page" />
    </Formulaire>
  );
}
