import type { Jour } from "@train-it/domaine";
import { etapeAccueil, lire, marquerManquees, recalculerAnciennes } from "@train-it/donnees";
import { useEffect, useState } from "react";
import { Accueil } from "./ecrans/Accueil.tsx";
import { Aujourdhui } from "./ecrans/Aujourdhui.tsx";
import { Courses } from "./ecrans/Courses.tsx";
import { Moi } from "./ecrans/Moi.tsx";
import { Planning } from "./ecrans/Planning.tsx";
import { Recherche } from "./ecrans/Recherche.tsx";
import { type PageReglages, Reglages } from "./ecrans/Reglages.tsx";
import { Secours } from "./ecrans/Restauration.tsx";
import { Sorties } from "./ecrans/Sorties.tsx";
import { useApparence } from "./systeme/apparence.ts";
import { useAvis } from "./systeme/avis.ts";
import { useDepots } from "./systeme/claude.ts";
import { relireLesSites } from "./systeme/courses.ts";
import { Garde } from "./systeme/Garde.tsx";
import { estGpx, importerFichiers, importerTraces, type Resultat } from "./systeme/importer.ts";
import { jourActuel } from "./systeme/moment.ts";
import { base, codeErreur, systeme } from "./systeme/pont.ts";
import { useRequete } from "./systeme/requetes.ts";
import { Message } from "./ui/index.tsx";

const RUBRIQUES = ["Aujourd'hui", "Planning", "Sorties", "Courses", "Moi"] as const;
type Rubrique = (typeof RUBRIQUES)[number] | "Première ouverture" | "Recherche et aide" | "Réglages";

const RACCOURCIS: Record<string, Rubrique> = { ",": "Réglages", k: "Recherche et aide" };

/** L'app reste ouverte des semaines : le jour change sans la relancer. */
function useJour() {
  const [jour, setJour] = useState(jourActuel);
  useEffect(() => {
    const verifier = () => setJour(jourActuel());
    const minuterie = setInterval(verifier, 60_000);
    window.addEventListener("focus", verifier);
    return () => {
      clearInterval(minuterie);
      window.removeEventListener("focus", verifier);
    };
  }, []);
  return jour;
}

export function App() {
  const jour = useJour();
  const [choisie, setRubrique] = useState<Rubrique | null>(null);
  const [pageReglages, setPageReglages] = useState<PageReglages>();
  const [semaine, setSemaine] = useState<Jour>();
  const [sortie, setSortie] = useState<string | null>(null);
  const [resultats, setResultats] = useState<Resultat[]>([]);
  /** Un nouveau dépôt rouvre la page des traces, d'où le numéro. */
  const [traces, setTraces] = useState<{ depot: number; resultats: Resultat[] }>({ depot: 0, resultats: [] });
  const [survol, setSurvol] = useState(false);
  const acces = useRequete("acces", () => base.lire("SELECT 1"));
  const secours =
    acces.etat === "erreur" && ["base_indisponible", "base_plus_recente"].includes(codeErreur(acces.erreur));

  useAvis(acces.etat === "pret");
  useDepots(acces.etat === "pret");
  useApparence();

  const accueil = useRequete("accueil", () => etapeAccueil(base));
  const etape = accueil.etat === "pret" ? accueil.donnees : null;
  const parDefaut = etape === null ? "Aujourd'hui" : "Première ouverture";
  // Rien ne s'affiche avant de savoir : la page du jour ne doit pas apparaître puis disparaître.
  const rubrique = choisie ?? (accueil.etat === "chargement" ? null : parDefaut);

  const courses = useRequete("courses:signales", () => lire.courses(base));
  const signales = courses.etat === "pret" ? courses.donnees.reduce((n, c) => n + c.changements.length, 0) : 0;
  /** `detail` : la page des réglages, ou un jour de la semaine à montrer. */
  const aller = (r: Rubrique, detail?: string) => {
    setRubrique(r);
    setPageReglages(r === "Réglages" ? (detail as PageReglages | undefined) : undefined);
    setSemaine(r === "Planning" ? detail : undefined);
    setSortie(null);
    setResultats([]);
    setTraces((t) => ({ ...t, resultats: [] }));
  };
  const ouvrirSortie = (id: string) => {
    setRubrique("Sorties");
    setSortie(id);
  };

  useEffect(() => {
    if (secours) void systeme.pret();
    else void recalculerAnciennes(base).catch(console.error);
  }, [secours]);

  useEffect(() => {
    if (!secours) void marquerManquees(base, jour).catch(console.error);
  }, [secours, jour]);

  useEffect(() => {
    // Attend que la séance du jour soit affichée : la relecture ne doit pas ralentir l'ouverture.
    if (secours) return;
    const minuterie = setTimeout(() => void relireLesSites(jour).catch(console.error), 10_000);
    return () => clearTimeout(minuterie);
  }, [jour, secours]);

  useEffect(() => {
    const clavier = (e: KeyboardEvent) => {
      const r = RACCOURCIS[e.key] ?? RUBRIQUES[Number(e.key) - 1];
      if (!e.metaKey || !r) return;
      e.preventDefault();
      setRubrique(r);
      setPageReglages(undefined);
      setSemaine(undefined);
      setSortie(null);
    };
    window.addEventListener("keydown", clavier);
    return () => window.removeEventListener("keydown", clavier);
  }, []);

  useEffect(() => {
    const survoler = (e: DragEvent) => {
      e.preventDefault();
      setSurvol(true);
    };
    const quitter = (e: DragEvent) => {
      if (e.relatedTarget === null) setSurvol(false);
    };
    const deposer = async (e: DragEvent) => {
      e.preventDefault();
      setSurvol(false);
      const fichiers = [...(e.dataTransfer?.files ?? [])];
      if (fichiers.length === 0) return;
      const sorties = fichiers.filter((f) => !estGpx(f));
      const importees = await importerTraces(fichiers.filter(estGpx));
      if (sorties.length === 0) {
        setTraces((t) => ({ depot: t.depot + 1, resultats: importees }));
        setRubrique("Courses");
        return;
      }
      setRubrique("Sorties");
      setSortie(null);
      // Avec des sorties dans le même dépôt, seules les traces illisibles se signalent ici.
      setResultats([...(await importerFichiers(sorties)), ...importees.filter((r) => "erreur" in r)]);
    };
    window.addEventListener("dragover", survoler);
    window.addEventListener("dragleave", quitter);
    window.addEventListener("drop", deposer);
    return () => {
      window.removeEventListener("dragover", survoler);
      window.removeEventListener("dragleave", quitter);
      window.removeEventListener("drop", deposer);
    };
  }, []);

  if (secours) {
    return (
      <main className="page">
        <Secours />
      </main>
    );
  }
  return (
    <div className="app">
      <nav className="menu">
        {[...(etape === null ? [] : (["Première ouverture"] as const)), ...RUBRIQUES].map((r) => (
          <button type="button" key={r} aria-current={r === rubrique ? "page" : undefined} onClick={() => aller(r)}>
            {r}
            {r === "Courses" && signales > 0 && ` (${signales})`}
          </button>
        ))}
        <div className="bas">
          {(["Recherche et aide", "Réglages"] as const).map((r) => (
            <button type="button" key={r} aria-current={r === rubrique ? "page" : undefined} onClick={() => aller(r)}>
              {r}
            </button>
          ))}
        </div>
      </nav>
      <main className="page">
        <Garde key={rubrique} secours={<Message>Cette page ne peut pas s'afficher.</Message>}>
          {rubrique === "Première ouverture" && <Accueil jour={jour} etape={etape} aller={aller} />}
          {rubrique === "Aujourd'hui" && <Aujourdhui jour={jour} ouvrirSortie={ouvrirSortie} aller={aller} />}
          {rubrique === "Planning" && <Planning jour={jour} premiere={semaine} ouvrirSortie={ouvrirSortie} />}
          {rubrique === "Sorties" && (
            <Sorties aujourdhui={jour} ouverte={sortie} ouvrir={setSortie} resultats={resultats} noter={setResultats} />
          )}
          {rubrique === "Courses" && <Courses key={traces.depot} jour={jour} deposees={traces.resultats} />}
          {rubrique === "Moi" && <Moi jour={jour} />}
          {rubrique === "Recherche et aide" && (
            <Recherche
              ouvrir={{
                sortie: ouvrirSortie,
                semaine: (j) => aller("Planning", j),
                courses: () => aller("Courses"),
                reglages: (p) => aller("Réglages", p),
              }}
            />
          )}
          {rubrique === "Réglages" && <Reglages jour={jour} premiere={pageReglages} />}
        </Garde>
      </main>
      {survol && <div className="depot">Dépose tes fichiers FIT ou GPX</div>}
    </div>
  );
}
