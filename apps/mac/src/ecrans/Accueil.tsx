/** Première ouverture : quelques questions, la première semaine, puis la sauvegarde. */
import { type Jour, lundi, preparationCourte, ZONES_DOULEUR } from "@train-it/domaine";
import {
  allerAEtape,
  avisMedical,
  CADRE_NEUTRE,
  cadre,
  ECRANS_ACCUEIL,
  type EcranAccueil,
  finirAccueil,
  lire,
  niveau,
  regler,
  repondreSante,
  semaineAOuvrir,
} from "@train-it/donnees";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { base, sauvegarde, systeme } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { texteNiveau, textePreparation } from "../textes.ts";
import {
  Bloc,
  Bouton,
  Case,
  Champ,
  Choix,
  Discret,
  Formulaire,
  Ligne,
  Message,
  Page,
  Repli,
  Selon,
} from "../ui/index.tsx";
import { Chiffrement } from "./Chiffrement.tsx";
import { MesCourses } from "./Courses.tsx";
import { ChampsJours, ChampsNiveau, ChampsTrajets, lireCadre, lireNiveau, niveauZero } from "./Disponibilites.tsx";
import { PremiereSemaine } from "./PremiereSemaine.tsx";
import { type Aller, Avis } from "./Reglages.tsx";
import { Restauration } from "./Restauration.tsx";
import { Sauvegarde } from "./Sauvegarde.tsx";

type Props = { jour: Jour; avancer: () => Promise<unknown>; terminer: () => Promise<unknown> };

const TITRES: Record<EcranAccueil, string> = {
  bienvenue: "Bienvenue",
  course: "Quelle course prépares-tu ?",
  niveau: "Qu'as-tu couru ces 30 derniers jours ?",
  sante: "Avant de courir, deux questions",
  jours: "Quand peux-tu courir ?",
  semaine: "Voici ta première semaine",
  proteger: "Mets tes données à l'abri",
};
const CONTENUS: Record<EcranAccueil, (p: Props) => ReactNode> = {
  bienvenue: Bienvenue,
  course: MaCourse,
  niveau: MonNiveau,
  sante: MaSante,
  jours: MesJours,
  semaine: MaSemaine,
  proteger: Proteger,
};

export function Accueil({ jour, etape, aller }: { jour: Jour; etape: EcranAccueil | null; aller: Aller }) {
  useEffect(() => {
    // La fenêtre est encore cachée : requestAnimationFrame ne se déclencherait jamais.
    setTimeout(() => void systeme.pret());
  }, []);
  useEffect(() => {
    // Sans cette trace, la première séance ajoutée ailleurs ferait croire que la base a déjà servi.
    if (etape === "bienvenue") void allerAEtape(base, etape).catch(console.error);
  }, [etape]);
  // Le temps d'un affichage, l'étape est déjà finie et la rubrique pas encore quittée.
  if (etape === null) return null;
  const rang = ECRANS_ACCUEIL.indexOf(etape);
  const vers = (n: number) => allerAEtape(base, ECRANS_ACCUEIL[n]!);
  const Contenu = CONTENUS[etape];
  const terminer = async () => {
    aller("Aujourd'hui");
    await finirAccueil(base);
  };
  return (
    <Page titre={TITRES[etape]}>
      {rang > 0 && (
        <Discret>
          Étape {rang} sur {ECRANS_ACCUEIL.length - 1}
        </Discret>
      )}
      <Contenu key={etape} jour={jour} avancer={() => vers(rang + 1)} terminer={terminer} />
      {rang > 0 && (
        <Ligne>
          <Bouton onClick={() => vers(rang - 1)}>Étape précédente</Bouton>
        </Ligne>
      )}
    </Page>
  );
}

function Bienvenue({ avancer }: Props) {
  return (
    <>
      <p>
        Train-it prépare ta course, semaine après semaine. Quelques questions, puis ta première semaine. Tes données
        restent sur ce Mac.
      </p>
      <Ligne>
        <Bouton principal onClick={avancer}>
          Commencer
        </Bouton>
      </Ligne>
      <Repli titre="J'ai déjà une sauvegarde">
        <Restauration />
      </Repli>
    </>
  );
}

function MaCourse({ jour, avancer }: Props) {
  const r = useRequete(`accueil:course:${jour}`, async () => {
    const [courses, semaine] = await Promise.all([lire.courses(base), semaineAOuvrir(base, jour)]);
    const principale = courses.find((c) => c.role === "principale" && c.jour >= jour);
    return { principale, courte: principale ? preparationCourte(lundi(semaine), principale.jour) : null };
  });
  return (
    <Selon de={r}>
      {({ principale, courte }) => (
        <>
          <p>
            Choisis ta course principale : le plan se construit à rebours depuis sa date. Les courses d'étape peuvent
            attendre.
          </p>
          <MesCourses jour={jour} ajouter={!principale} />
          {courte && <Message>{textePreparation(courte)}</Message>}
          <Ligne>
            <Bouton principal={principale !== undefined} onClick={avancer}>
              {principale ? "Continuer" : "Pas encore de course"}
            </Bouton>
          </Ligne>
        </>
      )}
    </Selon>
  );
}

function MonNiveau({ jour, avancer }: Props) {
  const r = useRequete("accueil:niveau", () => niveau(base));
  const [resume, setResume] = useState<string | null>(null);
  const resumer = (e: FormEvent<HTMLElement>) => {
    const formulaire = e.currentTarget.querySelector("form");
    if (!formulaire) return;
    const n = lireNiveau(new FormData(formulaire), jour);
    const complet = n.habituelle_m > 0 && n.habituelle_s > 0 && (n.sorties_semaine ?? 0) > 0;
    setResume(complet ? texteNiveau(n.sorties_semaine!, n.habituelle_m, n.habituelle_s) : null);
  };
  return (
    <Selon de={r}>
      {(actuel) => (
        <Bloc>
          <div onInput={resumer}>
            <Formulaire
              action="Continuer"
              envoyer={async (f) => {
                await regler(base, "plan.niveau", lireNiveau(f, jour));
                await avancer();
              }}
            >
              <ChampsNiveau actuel={actuel} />
              {resume && <p role="status">{resume}</p>}
              <Discret>Des valeurs approchées suffisent. Tes vraies sorties les remplaceront.</Discret>
            </Formulaire>
          </div>
          <Ligne>
            <Bouton
              onClick={async () => {
                await regler(base, "plan.niveau", niveauZero(jour));
                await avancer();
              }}
            >
              Je n'ai pas couru
            </Bouton>
          </Ligne>
        </Bloc>
      )}
    </Selon>
  );
}

const ZONES = { "": "Aucune", ...ZONES_DOULEUR };
const OUI_NON = { "": "Choisis une réponse", non: "Non", oui: "Oui" };

function MaSante({ jour, avancer }: Props) {
  const r = useRequete(`accueil:sante:${jour}`, async () => ({
    avis: await avisMedical(base),
    ressenti: await lire.ressentiMatin(base, jour),
  }));
  const envoyer = async (f: FormData) => {
    await repondreSante(base, jour, {
      douleur: Number(f.get("douleur")),
      douleur_zone: String(f.get("douleur_zone")) || null,
      foulee_modifiee: f.has("foulee_modifiee"),
      alerte: f.get("alerte") === "oui",
    });
    await avancer();
  };
  return (
    <Selon de={r}>
      {({ avis, ressenti }) => (
        <Bloc>
          <Formulaire action="Continuer" envoyer={envoyer}>
            <p>As-tu une douleur aujourd'hui ? Elle allège ou retire les séances proposées.</p>
            <Ligne>
              <Champ
                nom="douleur"
                libelle="Douleur, de 0 (aucune) à 10"
                type="number"
                min={0}
                max={10}
                valeur={ressenti?.douleur}
                requis
              />
              <Choix nom="douleur_zone" libelle="Zone douloureuse" valeur={ressenti?.douleur_zone} options={ZONES} />
            </Ligne>
            <Case nom="foulee_modifiee" cochee={ressenti?.foulee_modifiee} libelle="Cette douleur change ma foulée" />
            <p>
              Depuis un an, as-tu eu une douleur dans la poitrine, un malaise, un essoufflement inhabituel ou une perte
              de connaissance ? Ou penses-tu avoir besoin d'un avis médical avant de courir ?
            </p>
            <Choix
              nom="alerte"
              libelle="Un de ces signes, ou un doute"
              valeur={avis && (avis.etat === "attendu" ? "oui" : "non")}
              options={OUI_NON}
              requis
            />
            <Discret>
              Train-it garde ta douleur du jour et, pour la seconde question, seulement si un avis est attendu. Ces
              questions ne remplacent pas un avis médical.
            </Discret>
          </Formulaire>
        </Bloc>
      )}
    </Selon>
  );
}

function MesJours({ avancer }: Props) {
  const r = useRequete("accueil:jours", async () => ({ dispo: await cadre(base), n: await niveau(base) }));
  return (
    <Selon de={r}>
      {({ dispo, n }) => {
        const actuelles = n?.sorties_semaine || CADRE_NEUTRE.sorties;
        const c = dispo ?? { ...CADRE_NEUTRE, sorties: Math.min(5, actuelles) };
        return (
          <Bloc>
            <Formulaire
              action="Voir ma première semaine"
              envoyer={async (f) => {
                await regler(base, "plan.cadre", lireCadre(f));
                await avancer();
              }}
            >
              <ChampsJours c={c} />
              <Discret>Si tu en souhaites plus qu'aujourd'hui, on y arrivera par étapes.</Discret>
              <Repli titre="Affiner : heures limites et trajets">
                <ChampsTrajets c={c} />
              </Repli>
            </Formulaire>
          </Bloc>
        );
      }}
    </Selon>
  );
}

function MaSemaine({ jour, avancer }: Props) {
  return (
    <>
      <PremiereSemaine jour={jour} />
      <Ligne>
        <Bouton onClick={avancer}>Continuer sans garder de semaine</Bouton>
      </Ligne>
    </>
  );
}

function Proteger({ terminer }: Props) {
  const disque = useRequete("systeme:chiffrement", systeme.etat);
  const copie = useRequete("sauvegarde", sauvegarde.etat);
  const active = copie.etat === "pret" && copie.donnees.active;
  return (
    <>
      <p>Tes réponses sont enregistrées. Il reste à les protéger, et à choisir si Train-it peut te prévenir.</p>
      <Bloc titre="Disque du Mac">
        <Selon de={disque}>{(s) => <Chiffrement actif={s.disque_chiffre} />}</Selon>
      </Bloc>
      <Sauvegarde />
      <Avis />
      <Ligne>
        <Bouton principal={active} onClick={terminer}>
          {active ? "Terminer" : "Terminer, sauvegarder plus tard"}
        </Bouton>
      </Ligne>
    </>
  );
}
