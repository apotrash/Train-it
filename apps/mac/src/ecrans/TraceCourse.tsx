/** Carte de la trace d'une course. Chargée seulement quand la fiche s'ouvre. */
import { ouvrirGpx } from "../systeme/courses.ts";
import { useRequete } from "../systeme/requetes.ts";
import { km, metres } from "../textes.ts";
import { Discret, Selon } from "../ui/index.tsx";
import { Carte } from "./Trace.tsx";

const rien = () => {};

export default function TraceCourse({ empreinte }: { empreinte: string }) {
  const r = useRequete(`gpx:${empreinte}`, () => ouvrirGpx(empreinte));
  return (
    <Selon de={r}>
      {(t) => (
        <>
          <Discret>
            Mesuré sur la trace : {km(t.distance_m)}
            {t.denivele_m === null ? ", sans altitude" : `, ${metres(t.denivele_m)} de dénivelé positif`}.
          </Discret>
          <Carte m={t.mesures} surOuverture={rien} />
        </>
      )}
    </Selon>
  );
}
