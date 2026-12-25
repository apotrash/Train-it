/** Formulaire d'une course, vide, importé ou déjà enregistré. Rien n'est écrit avant « Enregistrer ». */
import {
  type ChampCourse,
  type Course,
  estVide,
  type Passage,
  type PropositionCourse,
  type Source,
  sourcesApresSaisie,
  type ValeursCourse,
} from "@train-it/domaine";
import { enregistrerCourse } from "@train-it/donnees";
import { type ReactNode, useState } from "react";
import { base } from "../systeme/pont.ts";
import { CHAMPS, instant } from "../textes.ts";
import { Bloc, Bouton, Case, Champ, Choix, Discret, Formulaire, Ligne, Message, ZoneTexte } from "../ui/index.tsx";

export const ROLES = { principale: "Course principale", etape: "Course d'étape" };

/** `site_lu_le` : seulement si le site lui-même a été lu, pas un PDF ni un texte collé. */
export type Brouillon = { nom?: string; site?: string; proposition?: PropositionCourse; site_lu_le?: string };

export function texteSource(s: Source): string {
  if (s.page === null) return `Saisi par toi le ${instant(s.lu_le)}`;
  const reserve = s.verifie ? "" : " À vérifier : l'app n'a pas pu confirmer cette information.";
  return `${s.page}, lu le ${instant(s.lu_le)}.${s.extrait ? ` « ${s.extrait} »` : ""}${reserve}`;
}

type Props = { course: Course | null; brouillon?: Brouillon; role: Course["role"]; fermer: () => void };

export function FicheCourse({ course, brouillon = {}, role, fermer }: Props) {
  const p = brouillon.proposition ?? null;
  const v: ValeursCourse = course ?? { nom: brouillon.nom, ...p?.valeurs };
  const sources = course?.sources ?? p?.sources ?? {};

  const envoyer = async (f: FormData) => {
    const texte = (nom: string) => String(f.get(nom) ?? "").trim() || null;
    const nombre = (nom: string, facteur: number) => (f.get(nom) ? Number(f.get(nom)) * facteur : null);
    const site = texte("site");
    if (site !== null && !/^https?:\/\//.test(site)) throw { code: "adresse_invalide" };
    const saisies = {
      nom: texte("nom") ?? "",
      jour: String(f.get("jour")),
      heure_depart: texte("heure"),
      lieu: texte("lieu"),
      distance_m: nombre("distance", 1000),
      denivele_m: nombre("denivele", 1),
      temps_max_s: nombre("temps_max", 3600),
      inscription_debut: texte("inscription_debut"),
      inscription_fin: texte("inscription_fin"),
      prix: texte("prix"),
      passages: lirePassages(f),
      materiel: String(f.get("materiel"))
        .split("\n")
        .map((m) => m.trim())
        .filter(Boolean),
    };
    const lue = course === null && brouillon.site_lu_le !== undefined;
    const maintenant = new Date().toISOString();
    await enregistrerCourse(
      base,
      {
        ...saisies,
        role: f.get("role") as Course["role"],
        objectif: texte("objectif"),
        site,
        sources: sourcesApresSaisie(saisies, p, course, maintenant),
        ...(lue && { relue_le: brouillon.site_lu_le, relecture_reussie: true }),
        // Un autre site se lit sans attendre la prochaine échéance.
        ...(course && course.site !== site && { relue_le: null, relecture_reussie: null }),
      },
      course?.id,
    );
    fermer();
  };

  const avec = (champ: ChampCourse, entree: ReactNode) => (
    <div className="pile serre">
      {entree}
      {sources[champ] ? (
        <Discret>{texteSource(sources[champ])}</Discret>
      ) : (
        p && <Discret>{estVide(v[champ]) ? "Non trouvé, à compléter" : "Issu de ta recherche"}</Discret>
      )}
    </div>
  );
  return (
    <Bloc titre={course ? "Modifier la course" : p ? "Vérifie avant d'enregistrer" : "Nouvelle course"}>
      {p && p.ecartees.length > 0 && (
        <Message>
          Écarté, car introuvable mot pour mot dans la page :{" "}
          {p.ecartees.map((c) => CHAMPS[c].toLowerCase()).join(", ")}.
        </Message>
      )}
      <Formulaire envoyer={envoyer} action="Enregistrer" annuler={fermer}>
        {avec("nom", <Champ nom="nom" libelle="Nom" valeur={v.nom} requis />)}
        {avec("jour", <Champ nom="jour" libelle="Date" type="date" valeur={v.jour} requis />)}
        <Choix nom="role" libelle="Rôle" valeur={course?.role ?? role} options={ROLES} />
        {avec("heure_depart", <Champ nom="heure" libelle="Heure de départ" type="time" valeur={v.heure_depart} />)}
        {avec("lieu", <Champ nom="lieu" libelle="Lieu de départ" valeur={v.lieu} />)}
        {avec(
          "distance_m",
          <Champ
            nom="distance"
            libelle="Distance en km"
            type="number"
            min={0}
            step="any"
            valeur={v.distance_m && v.distance_m / 1000}
          />,
        )}
        {avec(
          "denivele_m",
          <Champ
            nom="denivele"
            libelle="Dénivelé positif en m"
            type="number"
            min={0}
            step="any"
            valeur={v.denivele_m}
          />,
        )}
        {avec(
          "temps_max_s",
          <Champ
            nom="temps_max"
            libelle="Temps maximal en heures"
            type="number"
            min={0}
            step="any"
            valeur={v.temps_max_s && v.temps_max_s / 3600}
          />,
        )}
        {avec("passages", <Passages valeurs={v.passages ?? []} />)}
        {avec(
          "materiel",
          <ZoneTexte
            nom="materiel"
            libelle="Matériel obligatoire, un par ligne"
            valeur={(v.materiel ?? []).join("\n")}
          />,
        )}
        {avec(
          "inscription_debut",
          <Champ nom="inscription_debut" libelle={CHAMPS.inscription_debut} type="date" valeur={v.inscription_debut} />,
        )}
        {avec(
          "inscription_fin",
          <Champ nom="inscription_fin" libelle={CHAMPS.inscription_fin} type="date" valeur={v.inscription_fin} />,
        )}
        {avec("prix", <Champ nom="prix" libelle="Prix" valeur={v.prix} />)}
        <Champ nom="objectif" libelle="Ton objectif, par exemple finir ou un temps" valeur={course?.objectif} />
        <Champ nom="site" libelle="Site de l'organisateur" valeur={course?.site ?? brouillon.site} />
      </Formulaire>
    </Bloc>
  );
}

function Passages({ valeurs }: { valeurs: Passage[] }) {
  const [lignes, setLignes] = useState(() => valeurs.map((p, cle) => ({ cle, p: p as Passage | null })));
  const ajouter = () => setLignes([...lignes, { cle: (lignes.at(-1)?.cle ?? -1) + 1, p: null }]);
  return (
    <>
      <p>{CHAMPS.passages}</p>
      {lignes.map(({ cle, p }) => (
        <Ligne key={cle}>
          <Champ nom={`passage_km_${cle}`} libelle="Km" type="number" min={0} step="any" valeur={p?.km} />
          <Champ nom={`passage_nom_${cle}`} libelle="Lieu de passage" valeur={p?.nom} requis />
          <Case nom={`passage_ravito_${cle}`} libelle="Ravitaillement" cochee={p?.ravitaillement} />
          <Champ nom={`passage_barriere_${cle}`} libelle="Barrière horaire" valeur={p?.barriere} />
          <Bouton onClick={() => setLignes(lignes.filter((l) => l.cle !== cle))}>Retirer</Bouton>
        </Ligne>
      ))}
      <div>
        <Bouton onClick={ajouter}>Ajouter un point de passage</Bouton>
      </div>
    </>
  );
}

function lirePassages(f: FormData): Passage[] {
  return [...f.keys()]
    .filter((c) => c.startsWith("passage_nom_"))
    .map((c) => {
      const cle = c.slice("passage_nom_".length);
      const km = String(f.get(`passage_km_${cle}`));
      return {
        nom: String(f.get(c)).trim(),
        km: km === "" ? null : Number(km),
        ravitaillement: f.has(`passage_ravito_${cle}`),
        barriere: String(f.get(`passage_barriere_${cle}`)).trim() || null,
      };
    });
}
