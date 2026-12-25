/**
 * Carte d'une sortie : Plan IGN, relief Mapterhorn, trace.
 * Le test du 25 décembre 2026 a montré deux faiblesses, traitées ici :
 * - relief 3D saccadé : il est allégé (définition réduite, ombrage coupé) ;
 * - mémoire de cause inconnue : une seule carte vit à la fois, cache borné, fermeture explicite.
 */
import type { Mesures } from "@train-it/domaine";
import * as ml from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import ouvrier from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

ml.setWorkerUrl(ouvrier);

const PLAN_IGN = "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json";
const RELIEF = "https://tiles.mapterhorn.com/tilejson.json";
const TUILES_GARDEES = 60;

export type CarteSortie = { placer: (i: number) => void; relief: (oui: boolean) => void; fermer: () => void };

const jeton = (nom: string) => {
  // MapLibre ne comprend pas light-dark() : le navigateur résout la couleur.
  const e = document.body.appendChild(document.createElement("i"));
  e.style.color = `var(${nom})`;
  const c = getComputedStyle(e).color;
  e.remove();
  return c;
};

export function ouvrirCarte(cadre: HTMLElement, m: Mesures, surPanne: () => void): CarteSortie {
  const points: [number, number][] = [];
  const bornes = new ml.LngLatBounds();
  for (let i = 0; i < m.n; i++) {
    if (m.exclu[i] || Number.isNaN(m.lat[i]!)) continue;
    const p: [number, number] = [m.lon[i]!, m.lat[i]!];
    points.push(p);
    bornes.extend(p);
  }
  const couleurs = { trace: jeton("--trace"), bord: jeton("--trace-bord"), fond: jeton("--fond-discret") };
  const carte = new ml.Map({
    container: cadre,
    style: {
      version: 8,
      sources: {},
      layers: [{ id: "fond", type: "background", paint: { "background-color": couleurs.fond } }],
    },
    bounds: bornes,
    fitBoundsOptions: { padding: 40 },
    maxPitch: 70,
    maxTileCacheSize: TUILES_GARDEES,
  });
  carte.addControl(new ml.NavigationControl());
  const repere = document.createElement("div");
  repere.className = "repere";
  const marque = new ml.Marker({ element: repere }).setLngLat(points[0]!).addTo(carte);

  let fermee = false;
  const poserTrace = () => {
    carte.addSource("trace", {
      type: "geojson",
      data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } },
    });
    const layout = { "line-join": "round", "line-cap": "round" } as const;
    carte.addLayer({
      id: "trace-bord",
      type: "line",
      source: "trace",
      layout,
      paint: { "line-color": couleurs.bord, "line-width": 7 },
    });
    carte.addLayer({
      id: "trace",
      type: "line",
      source: "trace",
      layout,
      paint: { "line-color": couleurs.trace, "line-width": 4 },
    });
  };
  // La trace s'affiche tout de suite, même sans réseau. Le fond arrive ensuite.
  carte.once("load", async () => {
    poserTrace();
    try {
      const r = await fetch(PLAN_IGN);
      if (!r.ok) throw new Error(`Plan IGN : ${r.status}`);
      const style = (await r.json()) as ml.StyleSpecification;
      if (fermee) return;
      style.sources.relief = { type: "raster-dem", url: RELIEF, encoding: "terrarium" };
      const premierTexte = style.layers.findIndex((l) => l.type === "symbol");
      style.layers.splice(premierTexte < 0 ? style.layers.length : premierTexte, 0, {
        id: "ombre",
        type: "hillshade",
        source: "relief",
        paint: { "hillshade-exaggeration": 0.35 },
      });
      carte.once("style.load", poserTrace);
      carte.setStyle(style, { diff: false });
    } catch {
      if (!fermee) surPanne();
    }
  });

  return {
    placer: (i) => {
      if (!Number.isNaN(m.lat[i]!)) marque.setLngLat([m.lon[i]!, m.lat[i]!]);
    },
    relief: (oui) => {
      if (!carte.getSource("relief")) return;
      carte.setPixelRatio(oui ? 1 : window.devicePixelRatio);
      carte.setLayoutProperty("ombre", "visibility", oui ? "none" : "visible");
      carte.setTerrain(oui ? { source: "relief", exaggeration: 1.2 } : null);
      carte.easeTo({ pitch: oui ? 55 : 0, duration: 500 });
    },
    fermer: () => {
      fermee = true;
      carte.remove();
    },
  };
}
