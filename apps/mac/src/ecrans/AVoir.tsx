import { type Jour, ouverture, rappels } from "@train-it/domaine";
import { lire } from "@train-it/donnees";
import { base, sauvegarde, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, RAPPELS, SERVICES } from "../textes.ts";
import { Bloc, Lien, Liste } from "../ui/index.tsx";
import type { Aller } from "./Reglages.tsx";

type Point = { id: string; texte: string; ou: Parameters<Aller> };

/** Ce qui attend une décision ailleurs dans l'app. Les séances bloquées se règlent déjà sur cette page. */
async function points(jour: Jour): Promise<Point[]> {
  const [courses, connexions, copie] = await Promise.all([lire.courses(base), systeme.connexions(), sauvegarde.etat()]);
  const aVenir = courses.filter((c) => c.jour >= jour);
  return [
    ...connexions
      .filter((c) => c.etat === "autorisation_expiree")
      .map(
        (c): Point => ({
          id: c.service,
          texte: `${SERVICES[c.service] ?? c.service} : l'accès a expiré`,
          ou: ["Réglages", "Connexions"],
        }),
      ),
    ...aVenir
      .filter((c) => c.changements.length > 0)
      .map(
        (c): Point => ({
          id: `changements:${c.id}`,
          texte: `${c.nom} : le site de l'organisateur a changé`,
          ou: ["Courses"],
        }),
      ),
    ...aVenir.flatMap((c): Point[] => {
      const o = ouverture(c, jour);
      if (o === null) return [];
      const texte = o === "ouverte" ? "inscriptions ouvertes depuis" : "les inscriptions ouvrent";
      return [
        { id: `ouverture:${c.id}`, texte: `${c.nom} : ${texte} ${dateLongue(c.inscription_debut!)}`, ou: ["Courses"] },
      ];
    }),
    ...aVenir.flatMap((c) =>
      rappels(c)
        .filter((r) => !r.fait && r.jour !== null && r.jour < jour)
        .map(
          (r): Point => ({
            id: `${r.nature}:${c.id}`,
            texte: `${c.nom} : ${RAPPELS[r.nature].toLowerCase()}, en retard`,
            ou: ["Courses"],
          }),
        ),
    ),
    ...(copie.active
      ? []
      : [
          {
            id: "sauvegarde",
            texte: "Tes données n'ont pas encore de sauvegarde",
            ou: ["Réglages", "Données et sauvegarde"],
          } satisfies Point,
        ]),
  ];
}

export function AVoir({ jour, aller }: { jour: Jour; aller: Aller }) {
  const r = useRequete(`a-voir:${jour}`, () => points(jour));
  // Une lecture en échec ne doit pas gêner la séance du jour : les pages concernées disent déjà leurs erreurs.
  if (r.etat !== "pret" || r.donnees.length === 0) return null;
  return (
    <Bloc titre="À voir">
      <Liste elements={r.donnees} rendu={(p) => <Lien onClick={() => aller(...p.ou)}>{p.texte}</Lien>} />
    </Bloc>
  );
}
