import { choisirApparence, useApparence } from "../systeme/apparence.ts";
import type { Apparence } from "../systeme/pont.ts";
import { APPARENCES } from "../textes.ts";
import { Bloc, Discret, Onglets } from "../ui/index.tsx";

const CHOIX = Object.keys(APPARENCES) as Apparence[];

export function Affichage() {
  const actuelle = useApparence();
  return (
    <Bloc titre="Affichage">
      <p>Couleurs de l'app</p>
      <Onglets
        noms={CHOIX.map((c) => APPARENCES[c])}
        actuel={actuelle ? APPARENCES[actuelle] : ""}
        choisir={(nom) => void choisirApparence(CHOIX.find((c) => APPARENCES[c] === nom)!)}
      />
      <Discret>Le fond de carte reste clair dans les deux cas.</Discret>
    </Bloc>
  );
}
