import type { Jour } from "@train-it/domaine";
import { prevention } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, duree, km, metres, ou, texteVigilance, texteZone } from "../textes.ts";
import { Bloc, Discret, Liste, Message, Selon } from "../ui/index.tsx";

export function Prevention({ jour }: { jour: Jour }) {
  const r = useRequete(`prevention:${jour}`, () => prevention(base, jour));
  return (
    <Bloc titre="Prévention des blessures">
      <Selon de={r}>
        {(d) => (
          <>
            {d.vigilances.map((v) => (
              <Message key={texteVigilance(v)}>{texteVigilance(v)}</Message>
            ))}
            {d.vigilances.length === 0 && <p>Rien de particulier à surveiller ces sept derniers jours.</p>}
            <h3>Douleurs notées sur 28 jours</h3>
            {d.zones.length === 0 && (
              <p>{d.ressentis === 0 ? "Aucun ressenti noté sur cette période." : "Aucune douleur notée."}</p>
            )}
            <Liste
              elements={d.zones.map((z) => ({ ...z, id: z.zone ?? "" }))}
              rendu={(z) => (
                <p>
                  {texteZone(z.zone)} : {z.jours} {z.jours > 1 ? "jours" : "jour"}, jusqu'à {z.max} sur 10. La dernière
                  fois : {dateLongue(z.dernier)}.
                </p>
              )}
            />
            <h3>Ta charge à pied, par période de sept jours</h3>
            <Liste
              elements={d.semaines}
              rendu={(s) => (
                <p>
                  Jusqu'au {dateLongue(s.fin)} :{" "}
                  {s.sorties === 0
                    ? "aucune sortie"
                    : `${km(s.distance_m)}, ${duree(s.duree_s)}, ${ou(s.denivele_m, metres)} de dénivelé`}
                </p>
              )}
            />
            <Discret>
              Ces repères aident à voir venir une surcharge. Ils ne prédisent pas une blessure et ne remplacent pas un
              avis médical.
            </Discret>
          </>
        )}
      </Selon>
    </Bloc>
  );
}
