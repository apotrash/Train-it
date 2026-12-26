import type { Jour } from "@train-it/domaine";
import { allerAEtape, cadre, finirAccueil, lire } from "@train-it/donnees";
import { useEffect } from "react";
import { base, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { Bloc, Bouton, Discret, Ligne, Message, Page, Selon } from "../ui/index.tsx";
import { Chiffrement } from "./Chiffrement.tsx";
import { Connexions } from "./Connexions.tsx";
import { Courses } from "./Courses.tsx";
import { type Aller, MesDisponibilites } from "./Reglages.tsx";
import { FormulaireRessenti } from "./Ressenti.tsx";
import { Sauvegarde } from "./Sauvegarde.tsx";

type Props = { jour: Jour; aller: Aller };
type Etape = { titre: string; Contenu: (p: Props) => React.ReactNode };

const ETAPES: readonly Etape[] = [
  { titre: "Protéger tes données", Contenu: Proteger },
  { titre: "Connecter tes services", Contenu: Connexions },
  { titre: "Ton rythme et ton niveau", Contenu: MesDisponibilites },
  { titre: "Ton état aujourd'hui", Contenu: MonEtat },
  { titre: "Tes courses", Contenu: MesCourses },
  { titre: "Ta première semaine", Contenu: PremiereSemaine },
];

/** Chaque étape reprend la page qui sert ensuite tous les jours. Aucune n'est obligatoire. */
export function Accueil({ jour, etape, aller }: Props & { etape: number | null }) {
  useEffect(() => {
    // La fenêtre est encore cachée : requestAnimationFrame ne se déclencherait jamais.
    setTimeout(() => void systeme.pret());
  }, []);
  useEffect(() => {
    // Sans cette trace, la première séance ajoutée ailleurs ferait croire que la base a déjà servi.
    if (etape === 0) void allerAEtape(base, 0).catch(console.error);
  }, [etape]);
  // Le temps d'un affichage, l'étape est déjà finie et la rubrique pas encore quittée.
  if (etape === null) return null;
  const rang = Math.min(etape, ETAPES.length - 1);
  const { titre, Contenu } = ETAPES[rang]!;
  const derniere = rang === ETAPES.length - 1;
  const finir = async () => {
    aller("Planning");
    await finirAccueil(base);
  };
  return (
    <Page titre={titre}>
      <Discret>
        Étape {rang + 1} sur {ETAPES.length}. Tu peux passer une étape : tout se retrouve ensuite dans Réglages, Courses
        et Planning.
      </Discret>
      <Contenu key={titre} jour={jour} aller={aller} />
      <Ligne>
        {rang > 0 && <Bouton onClick={() => allerAEtape(base, rang - 1)}>Étape précédente</Bouton>}
        <Bouton principal onClick={() => (derniere ? finir() : allerAEtape(base, rang + 1))}>
          {derniere ? "Terminer et ouvrir le planning" : "Étape suivante"}
        </Bouton>
      </Ligne>
    </Page>
  );
}

function Proteger() {
  const r = useRequete("systeme:chiffrement", systeme.etat);
  return (
    <>
      <Bloc titre="Disque du Mac">
        <Selon de={r}>{(s) => <Chiffrement actif={s.disque_chiffre} />}</Selon>
      </Bloc>
      <Sauvegarde />
    </>
  );
}

function MonEtat({ jour }: Props) {
  const r = useRequete(`ressenti:${jour}`, () => lire.ressentiMatin(base, jour));
  return (
    <Bloc titre="Comment te sens-tu ce matin ?">
      <p>Une douleur ou une forte fatigue allège les séances proposées.</p>
      <Selon de={r}>
        {(actuel) => (
          <FormulaireRessenti
            key={JSON.stringify(actuel)}
            aujourdhui={jour}
            jour={jour}
            sortie={null}
            actuel={actuel}
          />
        )}
      </Selon>
    </Bloc>
  );
}

function MesCourses({ jour }: Props) {
  return (
    <>
      <p>
        Ajoute ta course principale, puis les courses d'étape qui y mènent. Le plan se construit à rebours depuis la
        principale.
      </p>
      <Courses jour={jour} />
    </>
  );
}

function PremiereSemaine() {
  const r = useRequete("accueil:semaine", async () => ({
    dispo: (await cadre(base)) !== null,
    courses: (await lire.courses(base)).some((c) => c.role === "principale"),
  }));
  return (
    <Bloc>
      <Selon de={r}>
        {(d) => (
          <>
            {!d.dispo && <Message>Il manque tes disponibilités et ton niveau, à l'étape 3.</Message>}
            {!d.courses && <Discret>Sans course principale, le plan reste en phase de base.</Discret>}
            <p>
              Dans Planning, le bouton Proposer la semaine place tes séances selon ton niveau et tes heures libres.
              Relis la proposition : rien n'est enregistré avant ton accord.
            </p>
            <p>
              Après chaque séance, touche C'est fait et corrige la durée et la distance. La semaine suivante part de ce
              que tu as vraiment couru.
            </p>
            <Discret>L'envoi des séances vers la montre viendra avec la connexion Coros.</Discret>
          </>
        )}
      </Selon>
    </Bloc>
  );
}
