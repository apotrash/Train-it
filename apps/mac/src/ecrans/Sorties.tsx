import { chargeSeance, type Jour, type Sortie } from "@train-it/domaine";
import { enregistrerSortie, estSaisie, glucidesDe, lire, retirerSaisie } from "@train-it/donnees";
import { lazy, Suspense, useRef, useState } from "react";
import { Garde } from "../systeme/Garde.tsx";
import { importerFichiers, type Resultat } from "../systeme/importer.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { allure, dateLongue, duree, km, metres, ou, SPORTS } from "../textes.ts";
import { Bloc, Bouton, Discret, Donnees, Lien, Ligne, Liste, Message, Page, Selon } from "../ui/index.tsx";
import { FormulaireRessenti } from "./Ressenti.tsx";
import { SaisieSortie } from "./SaisieSortie.tsx";

const Trace = lazy(() => import("./Trace.tsx"));

type Props = {
  aujourdhui: Jour;
  ouverte: string | null;
  ouvrir: (id: string | null) => void;
  resultats: Resultat[];
  noter: (r: Resultat[]) => void;
};

export function Sorties({ aujourdhui, ouverte, ouvrir, resultats, noter }: Props) {
  if (ouverte) return <Detail key={ouverte} aujourdhui={aujourdhui} id={ouverte} retour={() => ouvrir(null)} />;
  return <Toutes aujourdhui={aujourdhui} ouvrir={ouvrir} resultats={resultats} noter={noter} />;
}

function Toutes({ aujourdhui, ouvrir, resultats, noter }: Omit<Props, "ouverte">) {
  const [saisie, setSaisie] = useState(false);
  const r = useRequete("sorties", () => lire.sorties(base));
  const champ = useRef<HTMLInputElement>(null);
  const importer = async () => {
    const f = [...(champ.current?.files ?? [])];
    if (champ.current) champ.current.value = "";
    noter(await importerFichiers(f));
  };
  return (
    <Page
      titre="Sorties"
      action={
        <Ligne>
          <Bouton onClick={() => setSaisie(true)}>Noter une sortie</Bouton>
          <Bouton principal onClick={() => champ.current?.click()}>
            Importer des fichiers FIT
          </Bouton>
        </Ligne>
      }
    >
      <input ref={champ} type="file" accept=".fit" multiple hidden onChange={importer} />
      {saisie && <SaisieSortie jour={aujourdhui} fermer={() => setSaisie(false)} noter={ouvrir} />}
      <Bilan resultats={resultats} />
      <Bloc>
        <Selon
          de={r}
          vide={<p>Aucune sortie. Note la première à la main, ou dépose un fichier FIT dans la fenêtre.</p>}
        >
          {(sorties) => (
            <Liste
              elements={sorties}
              rendu={(s) => (
                <>
                  <Lien onClick={() => ouvrir(s.id)}>{`${s.titre ?? SPORTS[s.sport]}, ${dateLongue(s.jour)}`}</Lien>
                  <Discret>
                    {ou(s.distance_m, km)}, {duree(s.duree_s)}
                    {s.ignoree && ", ignorée dans les calculs"}
                  </Discret>
                </>
              )}
            />
          )}
        </Selon>
      </Bloc>
    </Page>
  );
}

function Bilan({ resultats }: { resultats: Resultat[] }) {
  if (resultats.length === 0) return null;
  const nouvelles = resultats.filter((r) => "nouvelle" in r && r.nouvelle).length;
  const connues = resultats.filter((r) => "nouvelle" in r && !r.nouvelle).length;
  return (
    <div role="status">
      {nouvelles > 0 && <p>{nouvelles === 1 ? "1 sortie importée." : `${nouvelles} sorties importées.`}</p>}
      {connues > 0 && <p>{connues === 1 ? "1 sortie était déjà là." : `${connues} sorties étaient déjà là.`}</p>}
      {resultats.map((r) => "erreur" in r && <Message key={r.nom}>{`${r.nom} : ${r.erreur}`}</Message>)}
    </div>
  );
}

async function detail(id: string) {
  const [s, i, r, glucides] = await Promise.all([
    lire.sortie(base, id),
    lire.indicateurs(base, id),
    lire.ressentiSortie(base, id),
    glucidesDe(base, id),
  ]);
  return s && { s, i, r, glucides };
}

function Detail({ aujourdhui, id, retour }: { aujourdhui: Jour; id: string; retour: () => void }) {
  const r = useRequete(`sortie:${id}`, () => detail(id));
  const [correction, setCorrection] = useState(false);
  const [retrait, setRetrait] = useState(false);
  const [ouverture] = useState(() => performance.now());
  return (
    <Selon
      de={r}
      vide={<Page titre="Sortie introuvable" action={<Bouton onClick={retour}>Toutes les sorties</Bouton>} />}
    >
      {(d) =>
        d && (
          <Page
            titre={`${d.s.titre ?? SPORTS[d.s.sport]}, ${dateLongue(d.s.jour)}`}
            action={<Bouton onClick={retour}>Toutes les sorties</Bouton>}
          >
            {correction ? (
              <SaisieSortie jour={aujourdhui} sortie={d.s} fermer={() => setCorrection(false)} />
            ) : (
              <Bloc titre={estSaisie(d.s) ? "Noté par toi" : "Donné par la montre"}>
                <Donnees valeurs={estSaisie(d.s) ? totaux(d.s).slice(0, 3) : totaux(d.s)} />
                {estSaisie(d.s) && (
                  <Ligne>
                    <Bouton onClick={() => setCorrection(true)}>Corriger</Bouton>
                    {retrait ? (
                      <>
                        <Bouton onClick={() => retirerSaisie(base, d.s, aujourdhui).then(retour)}>
                          Confirmer la suppression
                        </Bouton>
                        <Bouton onClick={() => setRetrait(false)}>Garder la sortie</Bouton>
                      </>
                    ) : (
                      <Bouton onClick={() => setRetrait(true)}>Supprimer la sortie</Bouton>
                    )}
                  </Ligne>
                )}
              </Bloc>
            )}
            {!estSaisie(d.s) && <Mesuree d={d} id={id} ouverture={ouverture} />}
            <Bloc titre="Ressenti">
              <FormulaireRessenti
                key={JSON.stringify([d.r, d.glucides])}
                aujourdhui={aujourdhui}
                jour={d.s.jour}
                sortie={id}
                actuel={d.r}
                glucides={d.glucides}
              />
            </Bloc>
            <Ligne>
              <Bouton onClick={() => enregistrerSortie(base, id, { ignoree: !d.s.ignoree })}>
                {d.s.ignoree ? "Reprendre cette sortie dans les calculs" : "Ignorer cette sortie dans les calculs"}
              </Bouton>
            </Ligne>
          </Page>
        )
      }
    </Selon>
  );
}

type Detaillee = NonNullable<Awaited<ReturnType<typeof detail>>>;
/** Ce que seules les mesures de la montre permettent : calculs, carte et courbes. */
function Mesuree({ d, id, ouverture }: { d: Detaillee; id: string; ouverture: number }) {
  return (
    <>
      <Bloc titre="Calculé par Train-it">
        <Donnees
          valeurs={[
            ["Dénivelé positif", ou(d.i.denivele, (v) => metres(v.positif_m))],
            ["Dénivelé négatif", ou(d.i.denivele, (v) => metres(v.negatif_m))],
            ["Allure ajustée à la pente", ou(d.i.allure_ajustee, allure)],
            [
              "Vitesse ascensionnelle",
              d.i.vitesse_ascensionnelle ? `${metres(d.i.vitesse_ascensionnelle)} par heure` : "Pas de montée de 50 m",
            ],
            [
              "Dérive cardiaque",
              d.i.derive_cardiaque == null
                ? "Sortie facile de 45 min requise"
                : `${d.i.derive_cardiaque.toFixed(1).replace(".", ",")} %`,
            ],
            ["Charge", chargeSeance(d.r?.effort ?? null, d.s.duree_s)?.toFixed(0) ?? "Effort à noter"],
          ]}
        />
        {!!d.i.aberrants && (
          <Discret>{d.i.aberrants} mesures impossibles ont été écartées des calculs, sans être effacées.</Discret>
        )}
      </Bloc>
      <Garde secours={<Message>La carte et les courbes ne peuvent pas s'afficher.</Message>}>
        <Suspense fallback={<Discret>Chargement</Discret>}>
          <Trace id={id} ouverture={ouverture} />
        </Suspense>
      </Garde>
    </>
  );
}

const totaux = (s: Sortie): [string, string][] => [
  ["Distance", ou(s.distance_m, km)],
  ["Durée", duree(s.duree_s)],
  ["Dénivelé positif", ou(s.denivele_m, metres)],
  ["FC moyenne", ou(s.fc_moyenne, (v) => `${Math.round(v)} bpm`)],
  ["FC maximale", ou(s.fc_max, (v) => `${Math.round(v)} bpm`)],
];
