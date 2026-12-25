import { type Jour, joursEntre } from "@train-it/domaine";
import { type PhaseSuivie, saison } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { date, km, PHASES } from "../textes.ts";
import { Bloc, Discret, Selon } from "../ui/index.tsx";

export function Saison({ jour }: { jour: Jour }) {
  const r = useRequete(`saison:${jour}`, () => saison(base, jour));
  return (
    <Selon de={r} vide={<p>Ajoute ta course principale dans Courses pour voir ta saison.</p>}>
      {(s) =>
        s && (
          <>
            {!s.commencee && (
              <Discret>
                Ces dates supposent un départ cette semaine. Elles se fixent à ta première semaine gardée.
              </Discret>
            )}
            {s.phases.map((p) => (
              <UnePhase key={p.nom} p={p} jour={jour} />
            ))}
            <Bloc titre={s.course.nom}>
              <p>
                {date(s.course.jour)}
                {s.course.distance_m !== null && `, ${km(s.course.distance_m)}`}
              </p>
            </Bloc>
          </>
        )
      }
    </Selon>
  );
}

function UnePhase({ p, jour }: { p: PhaseSuivie; jour: Jour }) {
  const actuelle = jour >= p.debut && jour <= p.fin;
  const jours = joursEntre(p.debut, p.fin) + 1;
  const semaines = Math.round(jours / 7);
  return (
    <Bloc titre={`${PHASES[p.nom]}${actuelle ? ", en ce moment" : ""}`}>
      <p>
        Du {date(p.debut)} au {date(p.fin)}, {jours < 14 ? `${jours} jours` : `environ ${semaines} semaines`}.
      </p>
      {p.debut <= jour && (
        <p>
          {p.sorties === 0 ? "Aucune sortie à pied" : `${compte(p.sorties, "sortie")} à pied, ${km(p.distance_m)}`}
          {p.prevues > 0 && `. ${compte(p.prevues, "séance")} à venir`}
          {p.manquees > 0 && `. ${compte(p.manquees, "séance")} non faite${p.manquees > 1 ? "s" : ""}`}.
        </p>
      )}
      {p.courses.map((c) => (
        <p key={c.id}>
          Course d'étape : {c.nom}, {date(c.jour)}.
        </p>
      ))}
    </Bloc>
  );
}

const compte = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
