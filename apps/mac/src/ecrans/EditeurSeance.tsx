/** Composer une séance, à partir d'un modèle, d'une phrase ou d'une séance déjà prévue. */
import {
  type Alerte,
  type Bloc as BlocSeance,
  type Cible,
  dureeBlocs,
  fauteBlocs,
  instantLocal,
  type Jour,
  lireDictee,
  MODELES,
  type Modele,
  type Seance,
  type TypeSeance,
} from "@train-it/domaine";
import {
  alertesSeance,
  enregistrerSeance,
  garderModele,
  modeles,
  modifierSeance,
  retirerModele,
} from "@train-it/donnees";
import { useState } from "react";
import { fuseauActuel } from "../systeme/moment.ts";
import { base, ia } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { CIBLES, duree, NATURES_BLOC, TYPES_SEANCE, texteAlerte, texteBloc } from "../textes.ts";
import {
  Bloc,
  Bouton,
  Case,
  Champ,
  Choix,
  Discret,
  Formulaire,
  Ligne,
  Liste,
  Message,
  Repli,
  Selon,
} from "../ui/index.tsx";
import { enMinutes } from "./Disponibilites.tsx";

/** Deux parties peuvent être identiques : seule leur place les distingue. */
export const Contenu = ({ blocs }: { blocs: readonly BlocSeance[] }) => (
  <Liste
    elements={blocs.map((b, i) => ({ id: String(i), texte: texteBloc(b) }))}
    rendu={(b) => <Discret>{b.texte}</Discret>}
  />
);

type Brouillon = Omit<Modele, "id">;
type Props = { jour: Jour; seance?: Seance; fermer: () => void };

export function EditeurSeance({ jour, seance, fermer }: Props) {
  const [brouillon, setBrouillon] = useState<Brouillon>(seance ?? MODELES[0]!);
  const [version, setVersion] = useState(0);
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const partirDe = (m: Brouillon) => {
    setBrouillon(m);
    setVersion(version + 1);
    setAlertes([]);
  };
  const envoyer = async (f: FormData) => {
    const nombre = (nom: string) => Number(f.get(nom)) || null;
    const type = f.get("type") as TypeSeance;
    const titre = String(f.get("titre")).trim() || TYPES_SEANCE[type];
    const blocs = lireBlocs(f);
    const faute = fauteBlocs(blocs);
    if (faute) throw { code: faute };
    const le = String(f.get("jour"));
    const heure = String(f.get("heure"));
    const km = nombre("distance");
    const s = {
      jour: le,
      debut_utc: heure ? new Date(instantLocal(le, enMinutes(heure), fuseauActuel())).toISOString() : null,
      type,
      titre,
      duree_s: dureeBlocs(blocs),
      distance_m: km && km * 1000,
      denivele_m: nombre("denivele"),
      blocs,
    };
    const a = await alertesSeance(base, { ...s, id: seance?.id ?? "", etat: "prevue", origine: "saisie" });
    setAlertes(a);
    if (a.some((x) => x.bloque)) return;
    if (seance) await modifierSeance(base, seance.id, s);
    else await enregistrerSeance(base, s);
    if (f.has("modele")) await garderModele(base, { titre, type, blocs });
    fermer();
  };
  return (
    <Bloc titre={seance ? `Modifier : ${seance.titre}` : "Nouvelle séance"}>
      <Modeles choisir={partirDe} />
      <Phrase choisir={partirDe} />
      <Formulaire key={version} envoyer={envoyer} action="Enregistrer" annuler={fermer}>
        <Ligne>
          <Champ nom="jour" libelle="Jour" type="date" valeur={jour} requis />
          <Champ
            nom="heure"
            libelle="Heure (facultatif)"
            type="time"
            valeur={seance?.debut_utc && new Date(seance.debut_utc).toLocaleTimeString("sv-SE").slice(0, 5)}
          />
          <Choix nom="type" libelle="Type" valeur={brouillon.type} options={TYPES_SEANCE} />
          <Champ nom="titre" libelle="Titre" valeur={brouillon.titre} />
        </Ligne>
        <Parties valeurs={brouillon.blocs} />
        <Ligne>
          <Champ
            nom="distance"
            libelle="Distance en km (facultatif)"
            type="number"
            min={0}
            step="any"
            valeur={seance?.distance_m && seance.distance_m / 1000}
          />
          <Champ
            nom="denivele"
            libelle="Dénivelé positif en m (facultatif)"
            type="number"
            min={0}
            valeur={seance?.denivele_m}
          />
        </Ligne>
        <Case nom="modele" libelle="Garder aussi comme modèle, sous ce titre" />
        {alertes.map((a) => (
          <Message key={a.regle}>{texteAlerte(a)}</Message>
        ))}
      </Formulaire>
    </Bloc>
  );
}

function Modeles({ choisir }: { choisir: (m: Brouillon) => void }) {
  const r = useRequete("modeles", () => modeles(base));
  const [retire, setRetire] = useState<Modele | null>(null);
  return (
    <>
      <p>Partir d'un modèle</p>
      <Ligne>
        {MODELES.map((m) => (
          <Bouton key={m.id} onClick={() => choisir(m)}>
            {m.titre}
          </Bouton>
        ))}
      </Ligne>
      <Selon de={r} vide={null}>
        {(miens) => (
          <Repli titre="Mes modèles">
            {miens.map((m) => (
              <Ligne key={m.id}>
                <p>
                  {m.titre}, {duree(dureeBlocs(m.blocs))}
                </p>
                <Bouton onClick={() => choisir(m)}>Utiliser</Bouton>
                <Bouton
                  onClick={async () => {
                    await retirerModele(base, m.id);
                    setRetire(m);
                  }}
                >
                  Retirer
                </Bouton>
              </Ligne>
            ))}
          </Repli>
        )}
      </Selon>
      {retire && (
        <Ligne>
          <p>Modèle {retire.titre} retiré.</p>
          <Bouton onClick={() => garderModele(base, retire).then(() => setRetire(null))}>Le remettre</Bouton>
        </Ligne>
      )}
    </>
  );
}

function Phrase({ choisir }: { choisir: (m: Brouillon) => void }) {
  const r = useRequete("ia", ia.etat);
  if (r.etat !== "pret") return null;
  if (!r.donnees.cle_presente) {
    return <Discret>Avec ta clé Claude, une phrase suffit pour préparer une séance.</Discret>;
  }
  return (
    <Formulaire
      action="Préparer la séance"
      envoyer={async (f) => {
        const lue = lireDictee(await ia.composerSeance(String(f.get("phrase"))));
        if (!lue) throw { code: "seance_incomprise" };
        choisir(lue);
      }}
    >
      <Champ
        nom="phrase"
        libelle="Décris ta séance, par exemple 45 minutes faciles avec 6 côtes de 30 secondes"
        requis
      />
      <Discret>Seule cette phrase part vers Claude. Relis les parties avant d'enregistrer.</Discret>
    </Formulaire>
  );
}

const NOUVELLE: BlocSeance = { nom: "effort", duree_s: 60, effort: [6, 8], fois: 4, recup_s: 60 };

function Parties({ valeurs }: { valeurs: readonly BlocSeance[] }) {
  const [lignes, setLignes] = useState(() => valeurs.map((b, cle) => ({ cle, b })));
  const ajouter = () => {
    const suivante = { cle: Math.max(-1, ...lignes.map((l) => l.cle)) + 1, b: NOUVELLE };
    // Le retour au calme reste à la fin.
    const avant = lignes.at(-1)?.b.nom === "retour" ? lignes.length - 1 : lignes.length;
    setLignes(lignes.toSpliced(avant, 0, suivante));
  };
  return (
    <>
      <p>Parties de la séance, dans l'ordre</p>
      {lignes.map(({ cle, b }) => (
        <Ligne key={cle}>
          <Choix nom={`bloc_nom_${cle}`} libelle="Partie" valeur={b.nom} options={NATURES_BLOC} />
          <Champ nom={`bloc_duree_${cle}`} libelle="Durée, en min:s" valeur={minutes(b.duree_s)} requis />
          <Champ nom={`bloc_fois_${cle}`} libelle="Répétitions" type="number" min={1} max={100} valeur={b.fois ?? 1} />
          <Champ
            nom={`bloc_recup_${cle}`}
            libelle="Récupération, en min:s"
            valeur={b.recup_s ? minutes(b.recup_s) : null}
          />
          <Champ
            nom={`bloc_de_${cle}`}
            libelle="Effort de"
            type="number"
            min={1}
            max={10}
            valeur={b.effort[0]}
            requis
          />
          <Champ nom={`bloc_a_${cle}`} libelle="à" type="number" min={1} max={10} valeur={b.effort[1]} requis />
          <Choix nom={`bloc_cible_${cle}`} libelle="Cible" valeur={b.cible?.sur ?? "aucune"} options={CIBLES} />
          <Champ
            nom={`bloc_cible_de_${cle}`}
            libelle="Cible de"
            valeur={b.cible && texteBorne(b.cible.sur, b.cible.de)}
          />
          <Champ nom={`bloc_cible_a_${cle}`} libelle="à" valeur={b.cible && texteBorne(b.cible.sur, b.cible.a)} />
          <Bouton onClick={() => setLignes(lignes.filter((l) => l.cle !== cle))}>Retirer cette partie</Bouton>
        </Ligne>
      ))}
      <div>
        <Bouton onClick={ajouter}>Ajouter une partie</Bouton>
      </div>
    </>
  );
}

const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
/** « 1:30 » ou « 45 », en minutes. Rend `NaN` pour toute autre saisie. */
const secondes = (v: string): number => {
  const m = /^\s*(\d+)(?::([0-5]\d))?\s*$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : Number.NaN;
};
const texteBorne = (sur: Cible["sur"], v: number) => (sur === "fc" ? v : minutes(v));

/** Les champs gardent l'ordre de l'écran, donc celui de la séance. */
function lireBlocs(f: FormData): BlocSeance[] {
  return [...f.keys()]
    .filter((c) => c.startsWith("bloc_nom_"))
    .map((c) => {
      const lire = (nom: string) => String(f.get(`bloc_${nom}_${c.slice("bloc_nom_".length)}`));
      const fois = Number(lire("fois")) || 1;
      const recup = lire("recup").trim();
      const sur = lire("cible") as Cible["sur"] | "aucune";
      const borne = (nom: string) => (sur === "fc" ? Number(lire(nom)) : secondes(lire(nom)));
      return {
        nom: lire("nom") as BlocSeance["nom"],
        duree_s: secondes(lire("duree")),
        effort: [Number(lire("de")), Number(lire("a"))],
        ...(fois > 1 && { fois }),
        ...(recup && { recup_s: secondes(recup) }),
        ...(sur !== "aucune" && { cible: { sur, de: borne("cible_de"), a: borne("cible_a") } }),
      };
    });
}
