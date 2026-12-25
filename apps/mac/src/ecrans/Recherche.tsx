import type { Jour } from "@train-it/domaine";
import { lire } from "@train-it/donnees";
import { useState } from "react";
import { LEXIQUE } from "../lexique.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { correspond, date, SPORTS } from "../textes.ts";
import { Bloc, Discret, Lien, Liste, Page, Recherche as Saisie, Selon } from "../ui/index.tsx";
import { PAGES_REGLAGES, type PageReglages } from "./Reglages.tsx";

const PAR_GROUPE = 20;
const TOUTES = 100_000;

async function contenu() {
  const [sorties, seances, courses] = await Promise.all([
    lire.sorties(base, TOUTES),
    lire.seancesEntre(base, "0000-01-01", "9999-12-31"),
    lire.courses(base),
  ]);
  return { sorties, seances: seances.reverse(), courses };
}

export type Ouvrir = {
  sortie: (id: string) => void;
  semaine: (jour: Jour) => void;
  courses: () => void;
  reglages: (page: PageReglages) => void;
};

export function Recherche({ ouvrir }: { ouvrir: Ouvrir }) {
  const [demande, setDemande] = useState("");
  const r = useRequete("recherche", contenu);
  const cherche = demande.trim() !== "";
  const mots = LEXIQUE.filter((l) => correspond(`${l.mot} ${l.sens}`, demande));
  return (
    <Page titre="Recherche et aide">
      <Saisie
        libelle="Une sortie, une séance, une course, un réglage ou un mot"
        valeur={demande}
        changer={setDemande}
      />
      {cherche && (
        <Selon de={r}>
          {(d) => {
            const groupes = [
              groupe(
                "Sorties",
                d.sorties.map((s) => ({
                  id: s.id,
                  texte: `${s.titre ?? SPORTS[s.sport]}, ${date(s.jour)}`,
                  aller: () => ouvrir.sortie(s.id),
                })),
              ),
              groupe(
                "Séances",
                d.seances.map((s) => ({
                  id: s.id,
                  texte: `${s.titre}, ${date(s.jour)}`,
                  aller: () => ouvrir.semaine(s.jour),
                })),
              ),
              groupe(
                "Courses",
                d.courses.map((c) => ({ id: c.id, texte: `${c.nom}, ${date(c.jour)}`, aller: ouvrir.courses })),
              ),
              groupe(
                "Réglages",
                PAGES_REGLAGES.map((p) => ({ id: p, texte: p, aller: () => ouvrir.reglages(p) })),
              ),
            ].filter((g) => g.trouves.length > 0);
            if (groupes.length === 0 && mots.length === 0) return <p>Rien ne correspond.</p>;
            return groupes.map((g) => (
              <Bloc key={g.titre} titre={g.titre}>
                <Liste
                  elements={g.trouves.slice(0, PAR_GROUPE)}
                  rendu={(e) => <Lien onClick={e.aller}>{e.texte}</Lien>}
                />
                {g.trouves.length > PAR_GROUPE && (
                  <Discret>
                    Les {PAR_GROUPE} premiers sur {g.trouves.length}. Ajoute une date ou un mot.
                  </Discret>
                )}
              </Bloc>
            ));
          }}
        </Selon>
      )}
      {mots.length > 0 && (
        <Bloc titre="Les mots de l'entraînement">
          <Liste
            elements={mots.map((m) => ({ ...m, id: m.mot }))}
            rendu={(m) => (
              <p>
                <strong>{m.mot}</strong> : {m.sens}
              </p>
            )}
          />
        </Bloc>
      )}
    </Page>
  );

  function groupe(titre: string, elements: { id: string; texte: string; aller: () => void }[]) {
    return { titre, trouves: elements.filter((e) => correspond(e.texte, demande)) };
  }
}
