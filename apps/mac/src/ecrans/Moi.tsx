import { type Jour, zonesValides } from "@train-it/domaine";
import { enregistrerProfil, type OrigineFc, type Profil, profil } from "@train-it/donnees";
import { fuseauActuel } from "../systeme/moment.ts";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { date, km, ORIGINES_FC, ou } from "../textes.ts";
import { Bloc, Champ, Choix, Discret, Donnees, Formulaire, Ligne, Page, Selon, ZoneTexte } from "../ui/index.tsx";
import { Poids } from "./Poids.tsx";
import { Prevention } from "./Prevention.tsx";

const ZONES = [1, 2, 3, 4] as const;

export function Moi({ jour }: { jour: Jour }) {
  const r = useRequete(`profil:${jour}`, () => profil(base, jour));
  return (
    <Page titre="Moi">
      <Poids jour={jour} />
      <Prevention jour={jour} />
      <Selon de={r}>{(d) => <MonProfil {...d} />}</Selon>
    </Page>
  );
}

function MonProfil({ saisi: p, mesures: m }: Awaited<ReturnType<typeof profil>>) {
  const envoyer = async (f: FormData) => {
    const texte = (nom: string) => String(f.get(nom) ?? "").trim() || null;
    const nombre = (nom: string) => (texte(nom) === null ? null : Number(f.get(nom)));
    const fc_max = nombre("fc_max");
    const bornes = ZONES.map((z) => nombre(`zone${z}`));
    if (bornes.some((b) => b === null) && bornes.some((b) => b !== null)) throw { code: "zones_incompletes" };
    const zones = bornes[0] === null ? null : (bornes as number[]);
    if (zones && !zonesValides(zones, fc_max)) throw { code: "zones_desordonnees" };
    await enregistrerProfil(base, {
      prenom: texte("prenom"),
      naissance: nombre("naissance"),
      fc_max,
      fc_max_origine: fc_max === null ? null : (f.get("fc_max_origine") as OrigineFc),
      zones,
      blessures: texte("blessures"),
      allergies: texte("allergies"),
      regime: texte("regime"),
      traitements: texte("traitements"),
      montre: texte("montre"),
      ceinture: texte("ceinture"),
      renforcement: texte("renforcement"),
      boucles: texte("boucles"),
    } satisfies Profil);
  };
  return (
    <>
      <Bloc titre="Mesuré par tes sorties">
        <Donnees
          valeurs={[
            ["Plus longue sortie", ou(m.plus_longue, (s) => `${km(s.valeur)}, ${date(s.jour)}`)],
            ["Volume habituel", ou(m.volume_semaine_m, (v) => `${km(v)} par semaine, sur 28 jours`)],
            ["FC la plus haute", ou(m.fc_haute, (s) => `${Math.round(s.valeur)} bpm, ${date(s.jour)}`)],
          ]}
        />
        <Discret>Une montre au poignet se trompe parfois : cette FC ne remplace pas ta FC maximale.</Discret>
      </Bloc>
      <Bloc titre="Mon profil">
        <Discret>
          Tout est facultatif. Tes réponses restent sur ce Mac et dans ta sauvegarde chiffrée. Elles ne changent pas
          encore tes séances.
        </Discret>
        <Formulaire envoyer={envoyer} action="Enregistrer mon profil" confirmer>
          <Ligne>
            <Champ nom="prenom" libelle="Prénom" valeur={p.prenom} />
            <Champ
              nom="naissance"
              libelle="Année de naissance"
              type="number"
              min={1920}
              max={2020}
              valeur={p.naissance}
            />
          </Ligne>
          <Discret>Fuseau horaire : celui du Mac, {fuseauActuel()}.</Discret>
          <Ligne>
            <Champ
              nom="fc_max"
              libelle="FC maximale, en battements par minute"
              type="number"
              min={100}
              max={240}
              valeur={p.fc_max}
            />
            <Choix nom="fc_max_origine" libelle="D'où vient cette FC" valeur={p.fc_max_origine} options={ORIGINES_FC} />
          </Ligne>
          <p>Zones de FC : la limite haute des quatre premières. La cinquième va jusqu'à ta FC maximale.</p>
          <Ligne>
            {ZONES.map((z) => (
              <Champ
                key={z}
                nom={`zone${z}`}
                libelle={`Fin de la zone ${z}`}
                type="number"
                min={60}
                max={240}
                valeur={p.zones?.[z - 1]}
              />
            ))}
          </Ligne>
          <ZoneTexte nom="blessures" libelle="Blessures passées" valeur={p.blessures} />
          <Ligne>
            <Champ nom="allergies" libelle="Allergies" valeur={p.allergies} />
            <Champ nom="regime" libelle="Régime alimentaire" valeur={p.regime} />
            <Champ nom="traitements" libelle="Traitements" valeur={p.traitements} />
          </Ligne>
          <Ligne>
            <Champ nom="montre" libelle="Montre" valeur={p.montre} />
            <Champ nom="ceinture" libelle="Ceinture cardiaque" valeur={p.ceinture} />
            <Champ nom="renforcement" libelle="Matériel de renforcement" valeur={p.renforcement} />
          </Ligne>
          <ZoneTexte nom="boucles" libelle="Boucles habituelles" valeur={p.boucles} />
        </Formulaire>
      </Bloc>
    </>
  );
}
