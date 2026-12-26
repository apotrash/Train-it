/** Bibliothèque de traces : importer un GPX, dessiner un parcours, le revoir. */
import type { Parcours } from "@train-it/domaine";
import { importerTrace, retablir, supprimer, traces } from "@train-it/donnees";
import { lazy, Suspense, useState } from "react";
import { Garde } from "../systeme/Garde.tsx";
import type { Resultat } from "../systeme/importer.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { km, metres } from "../textes.ts";
import { Bloc, Bouton, Discret, Fichier, Lien, Ligne, Liste, Message, Selon } from "../ui/index.tsx";
import { BilanImport } from "./BilanImport.tsx";

const DetailTrace = lazy(() => import("./DetailTrace.tsx"));
const Traceur = lazy(() => import("./Traceur.tsx"));

const ORIGINES = { import: "Fichier importé", dessin: "Dessinée dans Train-it" };

type Vue = { ecran: "liste" } | { ecran: "detail"; id: string } | { ecran: "traceur"; parcours: Parcours | null };

export function Traces({ deposees }: { deposees: readonly Resultat[] }) {
  const r = useRequete("traces", () => traces(base));
  const [vue, setVue] = useState<Vue>({ ecran: "liste" });
  const [supprimee, setSupprimee] = useState<Parcours | null>(null);
  const [dit, setDit] = useState<string | null>(null);

  const liste = () => {
    setVue({ ecran: "liste" });
    setDit(null);
  };
  const importer = async (f: File) => {
    const { id, nouvelle } = await importerTrace(base, f.name, new Uint8Array(await f.arrayBuffer()));
    setVue({ ecran: "detail", id });
    setDit(nouvelle ? null : "Cette trace était déjà là.");
  };

  if (vue.ecran !== "liste") {
    return (
      <Garde secours={<Message>La trace ne peut pas s'afficher.</Message>}>
        <Suspense fallback={<Discret>Chargement</Discret>}>
          {vue.ecran === "traceur" ? (
            <Traceur parcours={vue.parcours} fermer={(id) => (id ? setVue({ ecran: "detail", id }) : liste())} />
          ) : (
            <Selon de={r}>
              {(l) => {
                const p = l.find((x) => x.id === vue.id);
                return (
                  <>
                    <div>
                      <Bouton onClick={liste}>Toutes les traces</Bouton>
                    </div>
                    {dit && <p role="status">{dit}</p>}
                    {p && (
                      <DetailTrace
                        key={p.original}
                        parcours={p}
                        modifier={() => setVue({ ecran: "traceur", parcours: p })}
                        retirer={async () => {
                          await supprimer(base, "traces", p.id);
                          setSupprimee(p);
                          liste();
                        }}
                      />
                    )}
                  </>
                );
              }}
            </Selon>
          )}
        </Suspense>
      </Garde>
    );
  }
  return (
    <>
      <Ligne>
        <Bouton principal onClick={() => setVue({ ecran: "traceur", parcours: null })}>
          Dessiner un parcours
        </Bouton>
        <Fichier accepte=".gpx" choisir={importer}>
          Importer un GPX
        </Fichier>
      </Ligne>
      <BilanImport resultats={deposees} quoi="trace" />
      {supprimee && (
        <Ligne>
          <p>{supprimee.nom} supprimée.</p>
          <Bouton onClick={() => retablir(base, "traces", supprimee.id).then(() => setSupprimee(null))}>
            Annuler la suppression
          </Bouton>
        </Ligne>
      )}
      <Bloc>
        <Selon de={r} vide={<p>Aucune trace pour le moment.</p>}>
          {(l) => (
            <Liste
              elements={l}
              rendu={(p) => (
                <>
                  <Lien onClick={() => setVue({ ecran: "detail", id: p.id })}>{p.nom}</Lien>
                  <Discret>
                    {km(p.distance_m)}
                    {p.montee_m === null ? ", dénivelé inconnu" : `, ${metres(p.montee_m)} de dénivelé positif`}.{" "}
                    {ORIGINES[p.origine]}.
                  </Discret>
                </>
              )}
            />
          )}
        </Selon>
      </Bloc>
    </>
  );
}
