import { type Jour, type Ressenti, ZONES_DOULEUR } from "@train-it/domaine";
import { noterGlucides, noterRessenti } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { Case, Champ, Choix, Formulaire, Ligne } from "../ui/index.tsx";

const ZONES = { "": "Aucune", ...ZONES_DOULEUR };

const note = (f: FormData, nom: string) => {
  const v = f.get(nom);
  return v === null || v === "" ? null : Number(v);
};
const texte = (f: FormData, nom: string) => String(f.get(nom) ?? "").trim() || null;

/** Un champ laissé vide reste vide : une journée sans saisie ne casse rien. */
type Props = { aujourdhui: Jour; jour: Jour; sortie: string | null; actuel: Ressenti | null; glucides?: number | null };
export function FormulaireRessenti({ aujourdhui, jour, sortie, actuel, glucides }: Props) {
  const apres = sortie !== null;
  const envoyer = async (f: FormData) => {
    if (sortie) await noterGlucides(base, sortie, note(f, "glucides"));
    await noterRessenti(
      base,
      aujourdhui,
      { jour, sortie_id: sortie },
      {
        ...(apres
          ? {
              effort: note(f, "effort"),
              jambes: note(f, "jambes"),
              moral: note(f, "moral"),
              digestion: note(f, "digestion"),
            }
          : { fatigue: note(f, "fatigue"), malade: f.has("malade") }),
        douleur: note(f, "douleur"),
        douleur_zone: texte(f, "douleur_zone"),
        foulee_modifiee: f.has("foulee_modifiee"),
        signe_alarme: f.has("signe_alarme"),
      },
    );
  };
  const echelle = (
    nom: "effort" | "jambes" | "moral" | "digestion" | "fatigue" | "douleur",
    libelle: string,
    min = 0,
  ) => <Champ nom={nom} libelle={libelle} type="number" min={min} max={10} valeur={actuel?.[nom]} />;
  return (
    <Formulaire envoyer={envoyer} action="Enregistrer le ressenti">
      <Ligne>
        {apres ? (
          <>
            {echelle("effort", "Effort, de 1 à 10", 1)}
            {echelle("jambes", "Jambes lourdes, de 0 à 10")}
            {echelle("moral", "Moral, de 0 à 10")}
            {echelle("digestion", "Troubles digestifs, de 0 à 10")}
            <Champ
              nom="glucides"
              libelle="Glucides pris pendant, en g au total (facultatif)"
              type="number"
              min={0}
              max={2000}
              valeur={glucides}
            />
          </>
        ) : (
          echelle("fatigue", "Fatigue, de 0 à 10")
        )}
        {echelle("douleur", "Douleur, de 0 à 10")}
        <Choix nom="douleur_zone" libelle="Zone douloureuse" valeur={actuel?.douleur_zone} options={ZONES} />
      </Ligne>
      <Case nom="foulee_modifiee" cochee={actuel?.foulee_modifiee} libelle="Cette douleur change ma foulée" />
      {!apres && <Case nom="malade" cochee={actuel?.malade} libelle="Fièvre ou maladie" />}
      <Case
        nom="signe_alarme"
        cochee={actuel?.signe_alarme}
        libelle="Douleur dans la poitrine, malaise ou essoufflement inhabituel"
      />
    </Formulaire>
  );
}
