/** Carte et courbes d'une sortie ou d'une trace, avec un curseur commun. Chargé seulement quand on en ouvre une. */
import type { Mesures } from "@train-it/domaine";
import { lire } from "@train-it/donnees";
import { useEffect, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { Bloc, Bouton, Discret, Message, Selon } from "../ui/index.tsx";
import { type CarteSortie, ouvrirCarte } from "./carte.ts";

const couleur = (nom: string) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim();

export default function Trace({ id, ouverture }: { id: string; ouverture: number }) {
  const r = useRequete(`mesures:${id}`, () => lire.mesures(base, id));
  const carte = useRef<CarteSortie | null>(null);
  return (
    <Selon de={r}>
      {(m) => (
        <>
          <Carte m={m} surOuverture={(c) => (carte.current = c)} />
          <Courbes m={m} surPoint={(i) => carte.current?.placer(i)} ouverture={ouverture} />
        </>
      )}
    </Selon>
  );
}

export function Carte({ m, surOuverture }: { m: Mesures; surOuverture: (c: CarteSortie | null) => void }) {
  const cadre = useRef<HTMLDivElement>(null);
  const [carte, setCarte] = useState<CarteSortie | null>(null);
  const [relief, setRelief] = useState(false);
  const [panne, setPanne] = useState(false);
  const [impossible, setImpossible] = useState(false);
  const signaler = useRef(surOuverture);
  signaler.current = surOuverture;
  const situee = m.lat.some((v) => !Number.isNaN(v));

  useEffect(() => {
    if (!cadre.current || !situee) return;
    let c: CarteSortie;
    try {
      c = ouvrirCarte(cadre.current, m, () => setPanne(true));
    } catch (e) {
      // Sans accélération graphique, MapLibre s'arrête. Le reste de la sortie doit rester lisible.
      console.error(e);
      setImpossible(true);
      return;
    }
    setCarte(c);
    signaler.current(c);
    return () => {
      signaler.current(null);
      c.fermer();
    };
  }, [m, situee]);

  if (!situee) return <Discret>Aucune position GPS.</Discret>;
  if (impossible) return <Message>La carte ne peut pas s'afficher sur cet appareil.</Message>;
  return (
    <Bloc titre="Carte">
      <div ref={cadre} className="carte" />
      {panne && <Message>Le fond de carte n'est pas disponible sans réseau. Ta trace reste affichée.</Message>}
      <div>
        <Bouton
          onClick={() => {
            carte?.relief(!relief);
            setRelief(!relief);
          }}
        >
          {relief ? "Revenir à plat" : "Voir en relief"}
        </Bouton>
      </div>
    </Bloc>
  );
}

const COURBES = [
  { nom: "Altitude (m)", colonne: "alt" },
  { nom: "FC (bpm)", colonne: "fc" },
] as const;

type PropsCourbes = { m: Mesures; surPoint: (i: number) => void; ouverture?: number };
export function Courbes({ m, surPoint, ouverture }: PropsCourbes) {
  const cadre = useRef<HTMLDivElement>(null);
  const pointer = useRef(surPoint);
  pointer.current = surPoint;
  const presentes = COURBES.filter((c) => m[c.colonne].some((v) => !Number.isNaN(v)));

  useEffect(() => {
    const el = cadre.current;
    if (!el) return;
    const x = Array.from(m.dist, (d, i) => (Number.isNaN(d) ? m.t[i]! : d) / 1000);
    const graphes = COURBES.filter((c) => m[c.colonne].some((v) => !Number.isNaN(v))).map(
      ({ nom, colonne }) =>
        new uPlot(
          {
            width: el.clientWidth,
            height: 160,
            title: nom,
            legend: { show: false },
            scales: { x: { time: false } },
            cursor: { sync: { key: "sortie" } },
            axes: [axe(), axe()],
            series: [{}, { stroke: couleur("--action"), width: 1.5, spanGaps: false }],
            hooks: { setCursor: [(u) => u.cursor.idx != null && pointer.current(u.cursor.idx)] },
          },
          [x, Array.from(m[colonne], (v, i) => (Number.isNaN(v) || m.exclu[i] ? null : v))],
          el,
        ),
    );
    if (ouverture !== undefined)
      requestAnimationFrame(() => console.info(`Courbes affichées en ${Math.round(performance.now() - ouverture)} ms`));
    const taille = new ResizeObserver(() => {
      for (const g of graphes) g.setSize({ width: el.clientWidth, height: 160 });
    });
    taille.observe(el);
    return () => {
      taille.disconnect();
      for (const g of graphes) g.destroy();
    };
  }, [m, ouverture]);

  if (presentes.length === 0) return null;
  return (
    <Bloc titre="Courbes selon la distance (km)">
      <div ref={cadre} />
    </Bloc>
  );
}

const axe = (): uPlot.Axis => ({ stroke: couleur("--texte-discret"), grid: { stroke: couleur("--bord"), width: 0.5 } });
