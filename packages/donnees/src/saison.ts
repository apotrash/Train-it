/** Vue d'ensemble, du début du plan à la course principale. */
import { A_PIED, type Course, type Jour, lundi, type Phase, phases } from "@train-it/domaine";
import type { Base } from "./base.ts";
import * as lire from "./lectures.ts";

export type PhaseSuivie = Phase & {
  courses: Course[];
  distance_m: number;
  sorties: number;
  prevues: number;
  manquees: number;
};
export type Saison = {
  course: Course;
  /** Faux tant qu'aucune semaine n'a été gardée : les dates supposent alors un départ cette semaine. */
  commencee: boolean;
  phases: PhaseSuivie[];
};

export async function saison(b: Base, jour: Jour): Promise<Saison | null> {
  const [courses, garde] = await Promise.all([lire.courses(b), lire.reglage<Jour | null>(b, "plan.depart", null)]);
  const course = courses.find((c) => c.role === "principale" && c.jour >= jour);
  if (!course) return null;
  const liste = phases(garde ?? lundi(jour), course.jour);
  if (liste.length === 0) return { course, commencee: garde !== null, phases: [] };
  const [seances, sorties] = await Promise.all([
    lire.seancesEntre(b, liste[0]!.debut, course.jour),
    b.lire<{ jour: Jour; distance_m: number | null }>(
      `SELECT jour, distance_m FROM sorties WHERE supprime_le IS NULL AND ignoree = 0 AND jour >= ?
       AND sport IN (${A_PIED.map(() => "?").join(", ")})`,
      [liste[0]!.debut, ...A_PIED],
    ),
  ]);
  return {
    course,
    commencee: garde !== null,
    phases: liste.map((p) => {
      const dedans = <T extends { jour: Jour }>(l: readonly T[]) =>
        l.filter((x) => x.jour >= p.debut && x.jour <= p.fin);
      const faites = dedans(sorties);
      const plan = dedans(seances);
      return {
        ...p,
        courses: dedans(courses).filter((c) => c.id !== course.id),
        distance_m: faites.reduce((t, s) => t + (s.distance_m ?? 0), 0),
        sorties: faites.length,
        prevues: plan.filter((s) => s.etat === "prevue").length,
        manquees: plan.filter((s) => s.etat === "manquee").length,
      };
    }),
  };
}
