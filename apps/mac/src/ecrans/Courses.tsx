import {
  type AlerteCourse,
  alertesCourse,
  auCatalogue,
  CHAMPS_COURSE,
  type Course,
  type Decompte,
  decompte,
  type Jour,
  lundi,
  rappels,
} from "@train-it/domaine";
import {
  attacherTrace,
  cocherRappel,
  deciderChangement,
  lire,
  proposerChangements,
  relireCourse,
  retablir,
  supprimer,
} from "@train-it/donnees";
import { lazy, Suspense, useState } from "react";
import { lirePdf, lireSite, rangerGpx } from "../systeme/courses.ts";
import { Garde } from "../systeme/Garde.tsx";
import type { Resultat } from "../systeme/importer.ts";
import { base, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { CHAMPS, date, instant, PHASES, RAPPELS, texteAlerteCourse, valeurCourse } from "../textes.ts";
import { Bloc, Bouton, Discret, Fichier, Ligne, Liste, Message, Onglets, Page, Repli, Selon } from "../ui/index.tsx";
import { AjoutCourse } from "./AjoutCourse.tsx";
import { type Brouillon, FicheCourse, ROLES, texteSource } from "./FicheCourse.tsx";
import { Traces } from "./Traces.tsx";

const TraceCourse = lazy(() => import("./TraceCourse.tsx"));

type CourseSuivie = Course & { decompte: Decompte | null; alertes: AlerteCourse[] };

async function tableau(jour: Jour): Promise<CourseSuivie[]> {
  const [courses, sorties, depart] = await Promise.all([
    lire.courses(base),
    lire.sorties(base),
    lire.reglage(base, "plan.depart", lundi(jour)),
  ]);
  return courses.map((c) => ({
    ...c,
    decompte: decompte(c, depart, jour),
    alertes: alertesCourse(c, courses, sorties, jour),
  }));
}

type Edition = { ajout: true } | { course: Course | null; brouillon?: Brouillon };

const ONGLETS = ["Mes courses", "Traces"] as const;

/** `deposees` : ce que des GPX déposés dans la fenêtre ont donné. */
export function Courses({ jour, deposees = [] }: { jour: Jour; deposees?: readonly Resultat[] }) {
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number]>(deposees.length > 0 ? "Traces" : "Mes courses");
  const onglets = <Onglets noms={ONGLETS} actuel={onglet} choisir={setOnglet} />;
  return (
    <Page titre="Courses">
      {onglets}
      {onglet === "Traces" ? <Traces deposees={deposees} /> : <MesCourses jour={jour} />}
    </Page>
  );
}

/** `ajouter` : donné par la première ouverture seulement ; vrai, il ouvre tout de suite le choix d'une course. */
export function MesCourses({ jour, ajouter }: { jour: Jour; ajouter?: boolean }) {
  const r = useRequete(`courses:${jour}`, () => tableau(jour));
  const [edition, setEdition] = useState<Edition | null>(ajouter ? { ajout: true } : null);
  const [supprimee, setSupprimee] = useState<Course | null>(null);
  const fermer = () => setEdition(null);
  return (
    <>
      <Ligne>
        <Bouton principal={ajouter === undefined} onClick={() => setEdition({ ajout: true })}>
          Ajouter une course
        </Bouton>
      </Ligne>
      {edition && "ajout" in edition && (
        <AjoutCourse jour={jour} remplir={(brouillon) => setEdition({ course: null, brouillon })} fermer={fermer} />
      )}
      {edition && "course" in edition && (
        <FicheCourse
          key={edition.course?.id ?? ""}
          course={edition.course}
          brouillon={edition.brouillon}
          role={r.etat === "pret" && r.donnees.some((c) => c.role === "principale") ? "etape" : "principale"}
          fermer={fermer}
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
                <UneCourse
                  c={c}
                  jour={jour}
                  modifier={() => setEdition({ course: c })}
                  retirer={() => supprimer(base, "courses", c.id).then(() => setSupprimee(c))}
                />
              )}
            />
          )}
        </Selon>
      </Bloc>
    </>
  );
}

type PropsCourse = { c: CourseSuivie; jour: Jour; modifier: () => void; retirer: () => Promise<unknown> };
function UneCourse({ c, jour, modifier, retirer }: PropsCourse) {
  const [ouverte, setOuverte] = useState(false);
  return (
    <div className="pile">
      <div className="ligne entre">
        <div>
          <p>
            {c.nom}, {date(c.jour)}
            {c.decompte && `, dans ${c.decompte.jours} jours`}
          </p>
          <Discret>
            {ROLES[c.role]}. Distance : {valeurCourse("distance_m", c.distance_m)}. Dénivelé :{" "}
            {valeurCourse("denivele_m", c.denivele_m)}.{c.decompte && ` ${c.decompte.semaines} semaines pleines.`}
            {c.decompte?.phase && c.role === "principale" && ` Phase ${PHASES[c.decompte.phase]}.`}
            {c.objectif && ` Objectif : ${c.objectif}.`}
          </Discret>
        </div>
        <Ligne>
          <Bouton onClick={() => setOuverte(!ouverte)}>{ouverte ? "Fermer la fiche" : "Voir la fiche"}</Bouton>
          <Bouton onClick={modifier}>Modifier</Bouton>
          <Bouton onClick={retirer}>Supprimer</Bouton>
        </Ligne>
      </div>
      {c.alertes.map((a) => (
        <Message key={texteAlerteCourse(a)}>{texteAlerteCourse(a)}</Message>
      ))}
      <Changements c={c} />
      {c.jour >= jour && <Rappels c={c} jour={jour} />}
      {ouverte && <Detail c={c} jour={jour} />}
    </div>
  );
}

function Changements({ c }: { c: Course }) {
  return c.changements.map((ch) => (
    <div key={ch.champ} className="pile serre">
      <Message>
        {CHAMPS[ch.champ]} : {valeurCourse(ch.champ, c[ch.champ])} dans ta fiche, {valeurCourse(ch.champ, ch.apres)}{" "}
        selon l'organisateur.
      </Message>
      <Discret>{texteSource(ch.source)}</Discret>
      <Ligne>
        <Bouton onClick={() => deciderChangement(base, c, ch, true)}>Accepter</Bouton>
        <Bouton onClick={() => deciderChangement(base, c, ch, false)}>Garder ma valeur</Bouton>
      </Ligne>
    </div>
  ));
}

function Rappels({ c, jour }: { c: Course; jour: Jour }) {
  const liste = rappels(c);
  const restants = liste.filter((r) => !r.fait);
  const enRetard = restants.filter((r) => r.jour !== null && r.jour < jour).length;
  return (
    <Repli
      titre={
        restants.length === 0
          ? "Tout est prêt"
          : `À préparer : ${restants.length} sur ${liste.length} à faire${enRetard > 0 ? `, dont ${enRetard} en retard` : ""}`
      }
    >
      {liste.map((r) => (
        <Ligne key={r.nature}>
          <p>
            {RAPPELS[r.nature]}
            {r.jour ? `, avant le ${date(r.jour)}` : ", date de clôture à compléter"}
            {r.fait ? ", fait" : r.jour && r.jour < jour ? ", en retard" : ""}
          </p>
          <Bouton onClick={() => cocherRappel(base, c, r.nature, !r.fait)}>{r.fait ? "Pas fait" : "Fait"}</Bouton>
        </Ligne>
      ))}
    </Repli>
  );
}

function Detail({ c, jour }: { c: Course; jour: Jour }) {
  const [dit, setDit] = useState<string | null>(null);
  const fiche = auCatalogue(c.site);
  const pageTrace = c.trace ? null : fiche?.trace;
  const relire = async () => {
    setDit("Lecture du site en cours. Cela peut prendre quelques minutes.");
    try {
      const lue = await relireCourse(base, c, lireSite, new Date().toISOString());
      setDit(lue ? "Site relu. Les changements, s'il y en a, attendent ton accord." : "Ce site ne se lit pas.");
    } catch (e) {
      setDit(null);
      throw e;
    }
  };
  const completer = async (f: File) => {
    setDit("Lecture du PDF en cours.");
    try {
      const n = await proposerChangements(base, c, await lirePdf(c.nom, f));
      setDit(n === 0 ? "Rien de nouveau dans ce PDF." : "Les informations trouvées attendent ton accord.");
    } catch (e) {
      setDit(null);
      throw e;
    }
  };
  const tracer = async (f: File) => {
    const g = await rangerGpx(f);
    await attacherTrace(base, c, g.trace, g, new Date().toISOString());
  };
  return (
    <>
      <dl className="donnees">
        {CHAMPS_COURSE.filter((n) => n !== "nom").map((n) => (
          <div key={n}>
            <dt>{CHAMPS[n]}</dt>
            <dd>{valeurCourse(n, c[n])}</dd>
            {c.sources[n] && <Discret>{texteSource(c.sources[n])}</Discret>}
          </div>
        ))}
      </dl>
      <Discret>
        Site : {c.site ?? "à compléter"}.
        {c.relue_le && ` ${c.relecture_reussie ? "Relu" : "Lecture manquée"} le ${instant(c.relue_le)}.`}
      </Discret>
      {fiche && fiche.departs.length > 1 && (
        <Discret>Départs par vagues : {fiche.departs.join(", ")}. Ta vague dépend de ton dossard.</Discret>
      )}
      {pageTrace && (
        <Discret>
          La trace officielle se télécharge sur Trace de Trail. Ouvre la page, télécharge le fichier GPX, puis ajoute-le
          ici.
        </Discret>
      )}
      {dit && <p role="status">{dit}</p>}
      <Ligne>
        {c.site && c.jour >= jour && <Bouton onClick={relire}>Relire le site</Bouton>}
        <Fichier accepte=".pdf,application/pdf" choisir={completer}>
          Compléter avec un PDF
        </Fichier>
        {pageTrace && <Bouton onClick={() => systeme.ouvrirPage(pageTrace)}>Ouvrir la page de la trace</Bouton>}
        <Fichier accepte=".gpx" choisir={tracer}>
          {c.trace ? "Remplacer la trace GPX" : "Ajouter la trace GPX"}
        </Fichier>
      </Ligne>
      {c.trace && (
        <Garde secours={<Message>La trace ne peut pas s'afficher.</Message>}>
          <Suspense fallback={<Discret>Chargement</Discret>}>
            <TraceCourse key={c.trace} empreinte={c.trace} />
          </Suspense>
        </Garde>
      )}
    </>
  );
}
