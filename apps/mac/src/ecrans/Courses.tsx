import { type Course, type Jour, joursEntre } from "@train-it/domaine";
import { enregistrerCourse, lire, retablir, supprimer } from "@train-it/donnees";
import { useState } from "react";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, km, metres } from "../textes.ts";
import { Bloc, Bouton, Champ, Choix, Discret, Formulaire, Ligne, Liste, Page, Selon } from "../ui/index.tsx";

const A_COMPLETER = "à compléter";
const ROLES = { principale: "Course principale", etape: "Course d'étape" };

export function Courses({ jour }: { jour: Jour }) {
  const r = useRequete("courses", () => lire.courses(base));
  const [edition, setEdition] = useState<Course | "nouvelle" | null>(null);
  const [supprimee, setSupprimee] = useState<Course | null>(null);
  return (
    <Page
      titre="Courses"
      action={
        <Bouton principal onClick={() => setEdition("nouvelle")}>
          Ajouter une course
        </Bouton>
      }
    >
      {edition && (
        <Fiche
          key={edition === "nouvelle" ? "" : edition.id}
          course={edition === "nouvelle" ? null : edition}
          fermer={() => setEdition(null)}
        />
      )}
      {supprimee && (
        <Ligne>
          <p>{supprimee.nom} supprimée.</p>
          <Bouton onClick={() => retablir(base, "courses", supprimee.id).then(() => setSupprimee(null))}>
            Annuler la suppression
          </Bouton>
        </Ligne>
      )}
      <Bloc>
        <Selon de={r} vide={<p>Aucune course pour le moment.</p>}>
          {(courses) => (
            <Liste
              elements={courses}
              rendu={(c) => (
                <div className="ligne entre">
                  <div>
                    <p>
                      {c.nom}, {dateLongue(c.jour)} {c.jour.slice(0, 4)}
                      {c.jour >= jour && `, dans ${joursEntre(jour, c.jour)} jours`}
                    </p>
                    <Discret>
                      {ROLES[c.role]}. Distance : {c.distance_m === null ? A_COMPLETER : km(c.distance_m)}. Dénivelé :{" "}
                      {c.denivele_m === null ? A_COMPLETER : metres(c.denivele_m)}.
                    </Discret>
                  </div>
                  <Ligne>
                    <Bouton onClick={() => setEdition(c)}>Modifier</Bouton>
                    <Bouton onClick={() => supprimer(base, "courses", c.id).then(() => setSupprimee(c))}>
                      Supprimer
                    </Bouton>
                  </Ligne>
                </div>
              )}
            />
          )}
        </Selon>
      </Bloc>
    </Page>
  );
}

function Fiche({ course, fermer }: { course: Course | null; fermer: () => void }) {
  const envoyer = async (f: FormData) => {
    const nombre = (nom: string, facteur: number) => (f.get(nom) ? Number(f.get(nom)) * facteur : null);
    const champs = {
      nom: String(f.get("nom")).trim(),
      jour: String(f.get("jour")),
      role: f.get("role") as Course["role"],
      lieu: String(f.get("lieu")).trim() || null,
      heure_depart: String(f.get("heure")) || null,
      distance_m: nombre("distance", 1000),
      denivele_m: nombre("denivele", 1),
      temps_max_s: nombre("temps_max", 3600),
    };
    await enregistrerCourse(base, champs, course?.id);
    fermer();
  };
  return (
    <Bloc titre={course ? "Modifier la course" : "Nouvelle course"}>
      <Formulaire envoyer={envoyer} action="Enregistrer" annuler={fermer}>
        <Ligne>
          <Champ nom="nom" libelle="Nom" valeur={course?.nom} requis />
          <Champ nom="jour" libelle="Date" type="date" valeur={course?.jour} requis />
          <Choix nom="role" libelle="Rôle" valeur={course?.role} options={ROLES} />
          <Champ nom="lieu" libelle="Lieu de départ" valeur={course?.lieu} />
          <Champ nom="heure" libelle="Heure de départ" type="time" valeur={course?.heure_depart} />
          <Champ
            nom="distance"
            libelle="Distance en km"
            type="number"
            min={0}
            step="any"
            valeur={course?.distance_m && course.distance_m / 1000}
          />
          <Champ nom="denivele" libelle="Dénivelé positif en m" type="number" min={0} valeur={course?.denivele_m} />
          <Champ
            nom="temps_max"
            libelle="Temps maximal en heures"
            type="number"
            min={0}
            step="any"
            valeur={course?.temps_max_s && course.temps_max_s / 3600}
          />
        </Ligne>
      </Formulaire>
    </Bloc>
  );
}
