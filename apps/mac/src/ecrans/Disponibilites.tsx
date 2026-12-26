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

/** Zéro mètre : la personne n'a pas couru. Le plan commence alors par de la marche et de la course. */
export const niveauZero = (jour: Jour): Niveau => ({
  jour,
  plus_longue_m: 0,
  habituelle_m: 0,
  habituelle_s: 0,
  sorties_semaine: 0,
});
export function lireNiveau(f: FormData, jour: Jour): Niveau {
  const n = (nom: string) => Number(f.get(nom));
  return {
    jour,
    plus_longue_m: Math.max(n("plus_longue"), n("habituelle")) * 1000,
    habituelle_m: n("habituelle") * 1000,
    habituelle_s: n("habituelle_duree") * 60,
    sorties_semaine: n("sorties_actuelles"),
  };
}
export function lireCadre(f: FormData): Cadre {
  const n = (nom: string) => Number(f.get(nom));
  const [debut_min, fin_min] = [enMinutes(f.get("debut")), enMinutes(f.get("fin"))];
  if (fin_min <= debut_min) throw { code: "heures_inversees" };
  const jours = JOURS.map((_, i) => f.get(`jour${i}`) !== null);
  if (!jours.includes(true)) throw { code: "aucun_jour" };
  return {
    jours,
    debut_min,
    fin_min,
    avant_min: n("avant"),
    apres_min: n("apres"),
    duree_max_semaine_min: n("duree_max"),
    moment: f.get("moment") as Cadre["moment"],
    sorties: n("sorties"),
  };
}

export const ChampsJours = ({ c }: { c: Cadre }) => (
  <>
    <Ligne>
      {JOURS.map((nom, i) => (
        <Case key={nom} nom={`jour${i}`} libelle={nom} cochee={c.jours[i] ?? false} />
      ))}
    </Ligne>
    <Ligne>
      {" "}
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
  </>
);
export const ChampsTrajets = ({ c }: { c: Cadre }) => (
  <Ligne>
    {" "}
    <Champ nom="debut" libelle="Au plus tôt" type="time" valeur={enHeure(c.debut_min)} requis />
    <Champ nom="fin" libelle="Au plus tard" type="time" valeur={enHeure(c.fin_min)} requis />
    <Champ nom="avant" libelle="Trajet avant, en minutes" type="number" min={0} max={180} valeur={c.avant_min} requis />
    <Champ
      nom="apres"
      libelle="Trajet et douche après, en minutes"
      type="number"
      min={0}
      max={180}
      valeur={c.apres_min}
      requis
    />
  </Ligne>
);
export const ChampsNiveau = ({ actuel }: { actuel: Niveau | null }) => (
  <Ligne>
    <Champ
      nom="sorties_actuelles"
      libelle="Sorties par semaine en ce moment"
      type="number"
      min={1}
      max={7}
      valeur={actuel?.sorties_semaine || null}
      requis
    />
    <Champ
      nom="plus_longue"
      libelle="Plus longue sortie, en km"
      type="number"
      min={1}
      max={200}
      step="any"
      valeur={actuel && (actuel.plus_longue_m / 1000 || null)}
      requis
    />
    <Champ
      nom="habituelle"
      libelle="Sortie habituelle, en km"
      type="number"
      min={1}
      max={100}
      step="any"
      valeur={actuel && (actuel.habituelle_m / 1000 || null)}
      requis
    />
    <Champ
      nom="habituelle_duree"
      libelle="Durée de cette sortie, en minutes"
      type="number"
      min={5}
      max={1440}
      valeur={actuel && (actuel.habituelle_s / 60 || null)}
      requis
    />
  </Ligne>
);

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
    await reglerTout(base, { "plan.cadre": lireCadre(f), "plan.niveau": lireNiveau(f, jour) });
    fermer?.();
  };
  return (
    <Bloc titre="Mes disponibilités">
      <Formulaire envoyer={envoyer} action="Enregistrer" annuler={fermer} confirmer>
        <ChampsJours c={c} />
        <ChampsTrajets c={c} />
        <p>Ton niveau des 30 derniers jours. Tes vraies sorties le remplaceront au fil des semaines.</p>
        <ChampsNiveau actuel={actuel} />
      </Formulaire>
    </Bloc>
  );
}
