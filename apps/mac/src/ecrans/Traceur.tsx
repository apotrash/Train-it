/** Dessin d'un parcours : la personne pose des points, l'app suit les chemins entre eux. */
import {
  boucler,
  DIFFICULTE_DEFAUT,
  deplacer,
  ETAPES_MAX,
  type Etape,
  inserer,
  type Parcours,
  type Position,
  pointsDe,
  type Trace,
  tracer,
} from "@train-it/domaine";
import { dernierDepart, enregistrerDessin, type LigneMesuree, mesurer } from "@train-it/donnees";
import { useEffect, useRef, useState } from "react";
import { useItineraires } from "../systeme/itineraires.ts";
import { base, codeErreur, itineraires, type Lieu } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { DIFFICULTES, km, metres, ou, texteErreur, texteManquantes } from "../textes.ts";
import {
  Bloc,
  Bouton,
  Champ,
  Choix,
  Discret,
  Donnees,
  Formulaire,
  Lien,
  Ligne,
  Liste,
  Message,
  Selon,
} from "../ui/index.tsx";
import { SOURCES, Telechargement } from "./Cartes.tsx";
import { type CarteTraceur, ouvrirTraceur } from "./carte.ts";
import { Courbes } from "./Trace.tsx";

/** Les altitudes attendent que la personne ait fini de déplacer ses points. */
const REPOS_MS = 500;

type Props = { parcours: Parcours | null; fermer: (id?: string) => void };

export default function Traceur({ parcours, fermer }: Props) {
  const r = useRequete(`traceur:${parcours?.id ?? ""}`, () => dernierDepart(base));
  return <Selon de={r}>{(depart) => <Dessin parcours={parcours} depart={depart} fermer={fermer} />}</Selon>;
}

type LigneCalculee = { trace: Trace; mesuree: LigneMesuree | null };
type Calcul = {
  ligne: LigneCalculee | null;
  /** Zones absentes de ce Mac, ou `null` si rien ne manque. */
  manque: string[] | null;
  erreur: string | null;
  occupe: boolean;
};
const RIEN: Calcul = { ligne: null, manque: null, erreur: null, occupe: false };

/** Recalcule la ligne à chaque changement. Une réponse dépassée est ignorée. */
function useLigne(etapes: readonly Etape[], difficulte: number, installe: string): Calcul {
  const [calcul, setCalcul] = useState(RIEN);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `installe` relance le calcul quand une carte arrive.
  useEffect(() => {
    if (etapes.length < 2) {
      setCalcul(RIEN);
      return;
    }
    let depassee = false;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    setCalcul((c) => ({ ...c, occupe: true, erreur: null }));
    const lancer = async () => {
      try {
        const { points, manquantes } = await itineraires.calculer(etapes, difficulte);
        if (depassee) return;
        if (points.length === 0) {
          setCalcul({ ...RIEN, manque: manquantes });
          return;
        }
        const trace = tracer(points);
        setCalcul({ ...RIEN, ligne: { trace, mesuree: null }, occupe: true });
        minuterie = setTimeout(async () => {
          try {
            const mesuree = await mesurer(points, itineraires.altitudes);
            if (!depassee) setCalcul({ ...RIEN, ligne: { trace, mesuree } });
          } catch (e) {
            console.error(e);
            if (!depassee) {
              const erreur =
                "Le dénivelé n'est pas disponible : l'IGN ne répond pas. Tu pourras le calculer plus tard.";
              setCalcul({ ...RIEN, ligne: { trace, mesuree: null }, erreur });
            }
          }
        }, REPOS_MS);
      } catch (e) {
        console.error(e);
        if (!depassee) setCalcul({ ...RIEN, erreur: texteErreur(codeErreur(e)) });
      }
    };
    void lancer();
    return () => {
      depassee = true;
      clearTimeout(minuterie);
    };
  }, [etapes, difficulte, installe]);
  return calcul;
}

/** Enregistrer n'attend pas l'écran : la ligne affichée peut dater du geste précédent. */
async function recalculer(etapes: readonly Etape[], difficulte: number): Promise<LigneMesuree> {
  const { points } = etapes.length < 2 ? { points: [] } : await itineraires.calculer(etapes, difficulte);
  if (points.length === 0) throw { code: "parcours_incomplet" };
  return mesurer(points, itineraires.altitudes).catch((e) => {
    console.error(e);
    return { points, trace: tracer(points), altitudes: null, manquantes: 1 };
  });
}

function Dessin({ parcours, depart, fermer }: Props & { depart: Position | null }) {
  const [passe, setPasse] = useState<Etape[][]>([]);
  const [etapes, setEtapes] = useState<Etape[]>(parcours?.etapes ?? []);
  const [choisie, setChoisie] = useState<number | null>(null);
  const [difficulte, setDifficulte] = useState(parcours?.difficulte ?? DIFFICULTE_DEFAUT);
  const suivi = useItineraires();
  const installe = `${suivi.etat?.moteur} ${suivi.etat?.zones.map((z) => z.nom)}`;
  const { ligne, manque, erreur, occupe } = useLigne(etapes, difficulte, installe);
  const cadre = useRef<HTMLDivElement>(null);
  const [carte, setCarte] = useState<CarteTraceur | null>(null);
  const [panne, setPanne] = useState(false);
  const [impossible, setImpossible] = useState(false);

  const trace = ligne?.mesuree?.trace ?? ligne?.trace ?? null;
  const changer = (suivantes: Etape[], choix: number | null = null) => {
    if (suivantes.length > ETAPES_MAX) return;
    setPasse([...passe, etapes]);
    setEtapes(suivantes);
    setChoisie(choix);
  };
  const gestes = {
    toucher: (p: Position, surLigne: boolean) => {
      if (surLigne && ligne) {
        changer(inserer(pointsDe(ligne.trace.mesures), etapes, p));
      } else changer([...etapes, { ...p, droit: false }]);
    },
    deplacer: (i: number, p: Position) => changer(deplacer(etapes, i, p), i),
    choisir: (i: number) => setChoisie(i === choisie ? null : i),
  };
  // La carte vit plus longtemps qu'un rendu : elle doit toujours appeler les gestes du dernier.
  const actuels = useRef(gestes);
  actuels.current = gestes;

  // biome-ignore lint/correctness/useExhaustiveDependencies: la carte s'ouvre une fois, à l'endroit de départ.
  useEffect(() => {
    if (!cadre.current) return;
    let c: CarteTraceur;
    try {
      c = ouvrirTraceur(
        cadre.current,
        etapes.length > 0 ? etapes : depart ? [depart] : [],
        {
          toucher: (...a) => actuels.current.toucher(...a),
          deplacer: (...a) => actuels.current.deplacer(...a),
          choisir: (...a) => actuels.current.choisir(...a),
        },
        () => setPanne(true),
      );
    } catch (e) {
      console.error(e);
      setImpossible(true);
      return;
    }
    setCarte(c);
    return () => c.fermer();
  }, []);

  useEffect(() => {
    carte?.montrer(trace ? pointsDe(trace.mesures) : [], etapes, choisie);
  }, [carte, trace, etapes, choisie]);

  const enregistrer = async (f: FormData) => {
    const nom = String(f.get("nom_trace")).trim();
    const l = !occupe && ligne?.mesuree ? ligne.mesuree : await recalculer(etapes, difficulte);
    fermer(await enregistrerDessin(base, { nom, etapes, difficulte, ligne: l }, parcours?.id));
  };

  if (impossible) {
    return (
      <>
        <Message>La carte ne peut pas s'afficher sur cet appareil.</Message>
        <Bouton onClick={() => fermer(parcours?.id)}>Fermer</Bouton>
      </>
    );
  }
  const point = choisie === null ? null : etapes[choisie];
  return (
    <>
      <Bloc titre={parcours ? `Modifier ${parcours.nom}` : "Nouveau parcours"}>
        <Chercher aller={(l) => carte?.aller(l)} />
        <Discret>
          Clique sur la carte pour poser un point. Glisse un point pour le déplacer, clique sur la ligne pour en ajouter
          un au milieu.
        </Discret>
        <div ref={cadre} className="carte" />
        {panne && <Message>Le fond de carte n'est pas disponible sans réseau.</Message>}
        <Ligne>
          <Bouton
            onClick={() => {
              const avant = passe.at(-1);
              if (!avant) return;
              setPasse(passe.slice(0, -1));
              setEtapes(avant);
              setChoisie(null);
            }}
          >
            Annuler le dernier geste
          </Bouton>
          {etapes.length > 1 && <Bouton onClick={() => changer(boucler(etapes))}>Revenir au départ</Bouton>}
          {etapes.length > 0 && <Bouton onClick={() => changer([])}>Tout retirer</Bouton>}
        </Ligne>
        {point && choisie !== null && (
          <Ligne>
            <p>
              Point {choisie + 1} sur {etapes.length}
            </p>
            <Bouton onClick={() => changer(etapes.toSpliced(choisie, 1))}>Retirer ce point</Bouton>
            {choisie > 0 && (
              <Bouton onClick={() => changer(etapes.with(choisie, { ...point, droit: !point.droit }), choisie)}>
                {point.droit ? "Suivre les chemins jusqu'ici" : "Aller en ligne droite jusqu'ici"}
              </Bouton>
            )}
          </Ligne>
        )}
        {manque && <Telechargement suivi={suivi} zones={manque} />}
        {erreur && <Message>{erreur}</Message>}
        {trace && (
          <Donnees
            valeurs={[
              ["Distance", km(trace.distance_m)],
              ["Dénivelé positif", occupe ? "Calcul en cours" : ou(ligne?.mesuree?.trace.denivele_m, metres)],
              ["Dénivelé négatif", occupe ? "Calcul en cours" : ou(ligne?.mesuree?.trace.descente_m, metres)],
            ]}
          />
        )}
        {ligne?.mesuree && ligne.mesuree.manquantes > 0 && (
          <Message>{texteManquantes(ligne.mesuree.manquantes)}</Message>
        )}
        <Choix
          nom="difficulte"
          libelle="Difficulté maximale des sentiers"
          valeur={difficulte}
          options={DIFFICULTES}
          changer={(v) => setDifficulte(Number(v))}
        />
        <Formulaire action="Enregistrer le parcours" envoyer={enregistrer} annuler={() => fermer(parcours?.id)}>
          <Champ nom="nom_trace" libelle="Nom du parcours" valeur={parcours?.nom} requis />
        </Formulaire>
        <Discret>
          {SOURCES} Les points du parcours et les lieux cherchés sont envoyés à l'IGN pour obtenir ces informations.
        </Discret>
      </Bloc>
      {ligne?.mesuree && <Courbes m={ligne.mesuree.trace.mesures} surPoint={(i) => carte?.placer(i)} />}
    </>
  );
}

function Chercher({ aller }: { aller: (l: Lieu) => void }) {
  const [lieux, setLieux] = useState<Lieu[] | null>(null);
  const chercher = async (f: FormData) => setLieux(await itineraires.lieux(String(f.get("lieu")).trim()));
  return (
    <>
      <Formulaire action="Chercher" envoyer={chercher}>
        <Champ nom="lieu" libelle="Aller à un lieu" requis />
      </Formulaire>
      {lieux?.length === 0 && <p>Aucun lieu trouvé en France.</p>}
      {lieux && lieux.length > 0 && (
        <Liste
          elements={lieux.map((l, i) => ({ ...l, id: `${i}` }))}
          rendu={(l) => (
            <Lien
              onClick={() => {
                aller(l);
                setLieux(null);
              }}
            >
              {l.nom}
            </Lien>
          )}
        />
      )}
    </>
  );
}
