import { ajouterJours, type CarteDepart, type Jour, lundi } from "@train-it/domaine";
import { carteDuJour, ecarterCarte, reporterCarte } from "@train-it/donnees";
import { base, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { CARTES_DEPART } from "../textes.ts";
import { Bloc, Bouton, Ligne } from "../ui/index.tsx";
import type { Aller } from "./Reglages.tsx";

const lireCarte = async (jour: Jour) => {
  const connexions = await systeme.connexions();
  const agenda = connexions.find((c) => c.service === "google_agenda");
  return carteDuJour(base, jour, agenda?.etat === "absente");
};

/** Une seule carte à la fois. Elle disparaît d'elle-même quand la chose est faite. */
export function BienDemarrer({ jour, aller }: { jour: Jour; aller: Aller }) {
  const r = useRequete(`bien-demarrer:${jour}`, () => lireCarte(jour));
  // Un conseil qui ne se lit pas ne doit pas gêner la séance du jour.
  if (r.etat !== "pret" || r.donnees === null) return null;
  const carte = r.donnees;
  const { titre, texte, action } = CARTES_DEPART[carte];
  const ou: Partial<Record<CarteDepart, Parameters<Aller>>> = {
    premiere_seance: ["Planning"],
    ressenti_sortie: ["Sorties"],
    agenda: ["Réglages", "Connexions"],
    sortie_longue: ["Courses"],
    // Le dimanche, la semaine qui vient ; ensuite, celle en cours.
    semaine_suivante: ["Planning", lundi(ajouterJours(jour, 1))],
  };
  const vers = ou[carte];
  return (
    <Bloc titre={`Pour bien démarrer : ${titre}`}>
      <p>{texte}</p>
      <Ligne>
        {action && vers && (
          <Bouton principal onClick={() => aller(...vers)}>
            {action}
          </Bouton>
        )}
        <Bouton onClick={() => reporterCarte(base, carte, jour)}>Demain</Bouton>
        <Bouton onClick={() => ecarterCarte(base, carte)}>Ne plus montrer</Bouton>
      </Ligne>
    </Bloc>
  );
}
