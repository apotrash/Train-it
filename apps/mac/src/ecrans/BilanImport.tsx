/** Ce que des fichiers déposés ou choisis ont donné. */
import type { Resultat } from "../systeme/importer.ts";
import { Message } from "../ui/index.tsx";

export function BilanImport({ resultats, quoi }: { resultats: readonly Resultat[]; quoi: "sortie" | "trace" }) {
  if (resultats.length === 0) return null;
  const nouvelles = resultats.filter((r) => "nouvelle" in r && r.nouvelle).length;
  const connues = resultats.filter((r) => "nouvelle" in r && !r.nouvelle).length;
  return (
    <div role="status">
      {nouvelles > 0 && <p>{nouvelles === 1 ? `1 ${quoi} importée.` : `${nouvelles} ${quoi}s importées.`}</p>}
      {connues > 0 && <p>{connues === 1 ? `1 ${quoi} était déjà là.` : `${connues} ${quoi}s étaient déjà là.`}</p>}
      {resultats.map((r) => "erreur" in r && <Message key={r.nom}>{`${r.nom} : ${r.erreur}`}</Message>)}
    </div>
  );
}
