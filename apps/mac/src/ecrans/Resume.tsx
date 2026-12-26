import { ajouterJours, type Jour } from "@train-it/domaine";
import { type Resume as Bilan, resumeLu } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { dateLongue, duree, km, metres, ou, texteVigilance } from "../textes.ts";
import { Bloc, Bouton, Discret, Donnees, Ligne, Liste } from "../ui/index.tsx";
import type { Aller } from "./Reglages.tsx";

const avant = (texte: string, precedente: string) => `${texte} (semaine d'avant : ${precedente})`;

export function Resume({ r, jour, aller }: { r: Bilan; jour: Jour; aller: Aller }) {
  const prochaine = ajouterJours(r.semaine, 7);
  const { total: t, precedente: p } = r;
  return (
    <Bloc titre={`Ta semaine du ${dateLongue(r.semaine)}`}>
      <Donnees
        valeurs={[
          ["Séances faites", r.comptees === 0 ? "Aucune n'était prévue" : `${r.faites} sur ${r.comptees}`],
          ["Distance", avant(km(t.distance_m), km(p.distance_m))],
          ["Durée", avant(duree(t.duree_s), duree(p.duree_s))],
          ["Dénivelé", avant(ou(t.denivele_m, metres), ou(p.denivele_m, metres))],
        ]}
      />
      {r.restantes.length > 0 && <p>Encore prévu : {r.restantes.map((s) => s.titre).join(", ")}.</p>}
      <p>{r.attention ? `À surveiller : ${texteVigilance(r.attention)}` : "Rien de particulier à surveiller."}</p>
      <h3>{prochaine <= jour ? "Cette semaine" : "La semaine prochaine"}</h3>
      {r.suite.length === 0 ? (
        <p>Aucune séance prévue pour le moment.</p>
      ) : (
        <Liste
          elements={r.suite}
          rendu={(s) => (
            <Discret>
              {dateLongue(s.jour)} : {s.titre}, {duree(s.duree_s)}
              {s.distance_m !== null && `, ${km(s.distance_m)}`}
            </Discret>
          )}
        />
      )}
      <Ligne>
        <Bouton principal onClick={() => aller("Planning", prochaine)}>
          {r.suite.length === 0 ? "Préparer la semaine" : "Voir la semaine"}
        </Bouton>
        <Bouton onClick={() => resumeLu(base, r.semaine)}>C'est lu</Bouton>
      </Ligne>
    </Bloc>
  );
}
