/** Une trace de la bibliothèque : chiffres, carte, profil et ce qu'on peut en faire. */
import type { Parcours } from "@train-it/domaine";
import { attacherTrace, ligneDe, lire, recalculerAltitudes, renommerTrace } from "@train-it/donnees";
import { useRef, useState } from "react";
import { base, itineraires } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { ALTITUDES, km, metres, ou, texteManquantes } from "../textes.ts";
import { Bloc, Bouton, Champ, Choix, Discret, Donnees, Formulaire, Ligne, Repli, Selon } from "../ui/index.tsx";
import type { CarteSortie } from "./carte.ts";
import { Carte, Courbes } from "./Trace.tsx";

type Props = { parcours: Parcours; modifier: () => void; retirer: () => Promise<unknown> };

export default function DetailTrace({ parcours: p, modifier, retirer }: Props) {
  const r = useRequete(`trace:${p.original}`, () => ligneDe(base, p.original));
  const carte = useRef<CarteSortie | null>(null);
  const [dit, setDit] = useState<string | null>(null);

  const recalculer = async () => {
    const manquantes = await recalculerAltitudes(base, p, itineraires.altitudes);
    if (manquantes > 0) setDit(texteManquantes(manquantes));
  };
  const exporter = async () => setDit(`Fichier enregistré : ${await itineraires.exporter(p.original, p.nom)}`);

  return (
    <>
      <Bloc titre={p.nom}>
        <Donnees
          valeurs={[
            ["Distance", km(p.distance_m)],
            ["Dénivelé positif", ou(p.montee_m, metres)],
            ["Dénivelé négatif", ou(p.descente_m, metres)],
          ]}
        />
        <Discret>{ALTITUDES[p.altitudes ?? "aucune"]}.</Discret>
        <Ligne>
          {p.origine === "dessin" && <Bouton onClick={modifier}>Modifier le parcours</Bouton>}
          {p.altitudes !== "ign" && <Bouton onClick={recalculer}>Calculer le dénivelé avec l'IGN</Bouton>}
          <Bouton onClick={exporter}>Exporter en GPX</Bouton>
          <Bouton onClick={retirer}>Supprimer</Bouton>
        </Ligne>
        {dit && <p role="status">{dit}</p>}
        <Repli titre="Renommer">
          <Formulaire
            action="Renommer"
            confirmer
            envoyer={(f) => renommerTrace(base, p.id, String(f.get("nom_trace")).trim())}
          >
            <Champ nom="nom_trace" libelle="Nom" valeur={p.nom} requis />
          </Formulaire>
        </Repli>
        <PourUneCourse parcours={p} />
      </Bloc>
      <Selon de={r}>
        {(t) => (
          <>
            <Carte m={t.mesures} surOuverture={(c) => (carte.current = c)} />
            <Courbes m={t.mesures} surPoint={(i) => carte.current?.placer(i)} />
          </>
        )}
      </Selon>
    </>
  );
}

function PourUneCourse({ parcours: p }: { parcours: Parcours }) {
  const r = useRequete("courses:pour-trace", () => lire.courses(base));
  if (r.etat !== "pret" || r.donnees.length === 0) return null;
  const suivie = r.donnees.find((c) => c.trace === p.original);
  const attacher = async (f: FormData) => {
    const c = r.donnees.find((x) => x.id === f.get("course"));
    if (!c) return;
    await attacherTrace(
      base,
      c,
      { distance_m: p.distance_m, denivele_m: p.montee_m },
      { nom: p.nom, empreinte: p.original },
      new Date().toISOString(),
    );
  };
  return (
    <Repli titre={suivie ? `Trace de la course ${suivie.nom}` : "Utiliser pour une course"}>
      <Formulaire action="Utiliser cette trace" confirmer envoyer={attacher}>
        <Choix
          nom="course"
          libelle="Course"
          valeur={suivie?.id}
          options={Object.fromEntries(r.donnees.map((c) => [c.id, c.nom]))}
        />
      </Formulaire>
    </Repli>
  );
}
