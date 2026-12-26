/** Noter une sortie sans montre. Prérempli avec la séance prévue : il ne reste qu'à corriger. */
import type { Jour, Seance, Sortie, Sport } from "@train-it/domaine";
import { type ChampsSaisis, corrigerSortie, noterSortie } from "@train-it/donnees";
import { fuseauActuel } from "../systeme/moment.ts";
import { base } from "../systeme/pont.ts";
import { SPORTS } from "../textes.ts";
import { Bloc, Champ, Choix, Discret, Formulaire, Ligne } from "../ui/index.tsx";

const sportDe = (s: Seance): Sport =>
  s.type === "renforcement" ? "renforcement" : s.type === "marche" ? "randonnee" : "trail";

const nombre = (f: FormData, nom: string) => (f.get(nom) ? Number(f.get(nom)) : null);

type Props = { jour: Jour; seance?: Seance; sortie?: Sortie; fermer: () => void; noter?: (id: string) => void };
export function SaisieSortie({ jour, seance, sortie, fermer, noter }: Props) {
  const depart = sortie ?? (seance && { ...seance, sport: sportDe(seance) });
  const km = depart?.distance_m == null ? null : Math.round(depart.distance_m / 10) / 100;
  const envoyer = async (f: FormData) => {
    const distance = nombre(f, "distance");
    const champs: ChampsSaisis = {
      jour: String(f.get("jour")),
      sport: f.get("sport") as Sport,
      duree_s: Number(f.get("duree")) * 60,
      distance_m: distance === null ? null : distance * 1000,
      denivele_m: nombre(f, "denivele"),
    };
    if (champs.jour > jour) throw { code: "sortie_a_venir" };
    if (sortie) await corrigerSortie(base, sortie, champs);
    else {
      const id = await noterSortie(base, champs, fuseauActuel(), seance);
      noter?.(id);
    }
    fermer();
  };
  return (
    <Bloc titre={sortie ? "Corriger la sortie" : seance ? `C'est fait : ${seance.titre}` : "Noter une sortie"}>
      <Formulaire envoyer={envoyer} action="Enregistrer la sortie" annuler={fermer}>
        <Ligne>
          <Champ nom="jour" libelle="Jour" type="date" valeur={depart?.jour ?? jour} requis />
          <Choix nom="sport" libelle="Activité" valeur={depart?.sport ?? "trail"} options={SPORTS} />
          <Champ
            nom="duree"
            libelle="Durée, en minutes"
            type="number"
            min={1}
            max={2880}
            step="any"
            valeur={depart && Math.round(depart.duree_s / 60)}
            requis
          />
          <Champ nom="distance" libelle="Distance, en km" type="number" min={0} max={300} step="any" valeur={km} />
          <Champ
            nom="denivele"
            libelle="Dénivelé positif, en m (facultatif)"
            type="number"
            min={0}
            max={20000}
            valeur={depart?.denivele_m}
          />
        </Ligne>
        <Discret>
          La distance sert à faire progresser ta sortie longue. Si le fichier de ta montre arrive ensuite, il complète
          cette sortie sans la compter deux fois.
        </Discret>
      </Formulaire>
    </Bloc>
  );
}
