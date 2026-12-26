import type { Cadre, Jour, Niveau } from "@train-it/domaine";
import { CADRE_NEUTRE, reglerTout } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { JOURS, MOMENTS } from "../textes.ts";
import { Bloc, Case, Champ, Choix, Formulaire, Ligne } from "../ui/index.tsx";

export const enMinutes = (h: FormDataEntryValue | null) => {
  const [a = 0, b = 0] = String(h).split(":").map(Number);
  return a * 60 + b;
};
const enHeure = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Affiché dans le planning et dans les réglages, où il reste ouvert : `fermer` manque alors. */
export function Disponibilites({
  jour,
  dispo,
  actuel,
  fermer,
}: {
  jour: Jour;
  dispo: Cadre | null;
  actuel: Niveau | null;
  fermer?: () => void;
}) {
  const c = dispo ?? CADRE_NEUTRE;
  const envoyer = async (f: FormData) => {
    const n = (nom: string) => Number(f.get(nom));
    const [debut_min, fin_min] = [enMinutes(f.get("debut")), enMinutes(f.get("fin"))];
    if (fin_min <= debut_min) throw { code: "heures_inversees" };
    const cadre = {
      jours: JOURS.map((_, i) => f.get(`jour${i}`) !== null),
      debut_min,
      fin_min,
      avant_min: n("avant"),
      apres_min: n("apres"),
      duree_max_semaine_min: n("duree_max"),
      moment: f.get("moment") as Cadre["moment"],
      sorties: n("sorties"),
    } satisfies Cadre;
    const niveau = {
      jour,
      plus_longue_m: Math.max(n("plus_longue"), n("habituelle")) * 1000,
      habituelle_m: n("habituelle") * 1000,
      habituelle_s: n("habituelle_duree") * 60,
      sorties_semaine: n("sorties_actuelles"),
    } satisfies Niveau;
    await reglerTout(base, { "plan.cadre": cadre, "plan.niveau": niveau });
    fermer?.();
  };
  return (
    <Bloc titre="Mes disponibilités">
      <Formulaire envoyer={envoyer} action="Enregistrer" annuler={fermer} confirmer>
        <Ligne>
          {JOURS.map((nom, i) => (
            <Case key={nom} nom={`jour${i}`} libelle={nom} cochee={c.jours[i] ?? false} />
          ))}
        </Ligne>
        <Ligne>
          <Champ nom="debut" libelle="Au plus tôt" type="time" valeur={enHeure(c.debut_min)} requis />
          <Champ nom="fin" libelle="Au plus tard" type="time" valeur={enHeure(c.fin_min)} requis />
          <Champ
            nom="avant"
            libelle="Trajet avant, en minutes"
            type="number"
            min={0}
            max={180}
            valeur={c.avant_min}
            requis
          />
          <Champ
            nom="apres"
            libelle="Trajet et douche après, en minutes"
            type="number"
            min={0}
            max={180}
            valeur={c.apres_min}
            requis
          />
          <Champ
            nom="duree_max"
            libelle="Durée maximale en semaine, en minutes"
            type="number"
            min={20}
            max={600}
            valeur={c.duree_max_semaine_min}
            requis
          />
          <Choix nom="moment" libelle="Moment préféré en semaine" valeur={c.moment} options={MOMENTS} />
          <Champ
            nom="sorties"
            libelle="Sorties souhaitées par semaine"
            type="number"
            min={1}
            max={5}
            valeur={c.sorties}
            requis
          />
        </Ligne>
        <p>Ton niveau des 30 derniers jours. Tes vraies sorties le remplaceront au fil des semaines.</p>
        <Ligne>
          <Champ
            nom="sorties_actuelles"
            libelle="Sorties par semaine en ce moment"
            type="number"
            min={1}
            max={7}
            valeur={actuel?.sorties_semaine}
            requis
          />
          <Champ
            nom="plus_longue"
            libelle="Plus longue sortie, en km"
            type="number"
            min={1}
            max={200}
            step="any"
            valeur={actuel && actuel.plus_longue_m / 1000}
            requis
          />
          <Champ
            nom="habituelle"
            libelle="Sortie habituelle, en km"
            type="number"
            min={1}
            max={100}
            step="any"
            valeur={actuel && actuel.habituelle_m / 1000}
            requis
          />
          <Champ
            nom="habituelle_duree"
            libelle="Durée de cette sortie, en minutes"
            type="number"
            min={5}
            max={1440}
            valeur={actuel && actuel.habituelle_s / 60}
            requis
          />
        </Ligne>
      </Formulaire>
    </Bloc>
  );
}
