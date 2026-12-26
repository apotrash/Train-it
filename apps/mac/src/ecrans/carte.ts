/**
 * Cartes : Plan IGN, relief Mapterhorn, trace. Une pour regarder une ligne, une pour la dessiner.
 * Le test du 25 décembre 2026 a montré deux faiblesses, traitées ici :
 * - relief 3D saccadé : il est allégé (définition réduite, ombrage coupé) ;
 * - mémoire de cause inconnue : une seule carte vit à la fois, cache borné, fermeture explicite.
 */
import type { Mesures, Position } from "@train-it/domaine";
import * as ml from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import ouvrier from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

ml.setWorkerUrl(ouvrier);

const PLAN_IGN = "https://data.geopf.fr/annexes/ressources/vectorTiles/styles/PLAN.IGN/standard.json";
const RELIEF = "https://tiles.mapterhorn.com/tilejson.json";
const TUILES_GARDEES = 60;

/** France métropolitaine, quand rien ne dit où regarder. */
const FRANCE = new ml.LngLatBounds([-5, 42], [8.5, 51.2]);
/** Largeur de saisie autour de la ligne, en pixels : une ligne de 4 pixels se touche mal. */
const PRISE = 8;

export type CarteSortie = { placer: (i: number) => void; relief: (oui: boolean) => void; fermer: () => void };

const jeton = (nom: string) => {
  // MapLibre ne comprend pas light-dark() : le navigateur résout la couleur.
  const e = document.body.appendChild(document.createElement("i"));
  e.style.color = `var(${nom})`;
  const c = getComputedStyle(e).color;
  e.remove();
  return c;
};

type Paire = [number, number];
const paire = (p: Position): Paire => [p.lon, p.lat];
const cadrer = (points: readonly Paire[]) => points.reduce((b, p) => b.extend(p), new ml.LngLatBounds());

function fonder(cadre: HTMLElement, bornes: ml.LngLatBounds, ligne: readonly Paire[], surPanne: () => void) {
  const couleurs = { trace: jeton("--trace"), bord: jeton("--trace-bord"), fond: jeton("--fond-discret") };
  let points = ligne;
  const carte = new ml.Map({
    container: cadre,
    style: {
      version: 8,
      sources: {},
      layers: [{ id: "fond", type: "background", paint: { "background-color": couleurs.fond } }],
    },
    bounds: bornes,
    fitBoundsOptions: { padding: 40, maxZoom: 15 },
    maxPitch: 70,
    maxTileCacheSize: TUILES_GARDEES,
  });
  carte.addControl(new ml.NavigationControl());

  let fermee = false;
  const geojson = () =>
    ({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: points as Paire[] },
    }) as const;
  const poserTrace = () => {
    carte.addSource("trace", { type: "geojson", data: geojson() });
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
    carte,
    tracer: (suivants: readonly Paire[]) => {
      points = suivants;
      // Pendant un changement de fond, la source manque : elle reviendra avec les points à jour.
      carte.getSource<ml.GeoJSONSource>("trace")?.setData(geojson());
    },
    repere: (p: Paire) => {
      const element = document.createElement("div");
      element.className = "repere";
      return new ml.Marker({ element }).setLngLat(p).addTo(carte);
    },
    relief: (oui: boolean) => {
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

export function ouvrirCarte(cadre: HTMLElement, m: Mesures, surPanne: () => void): CarteSortie {
  const points: Paire[] = [];
  for (let i = 0; i < m.n; i++) if (!m.exclu[i] && !Number.isNaN(m.lat[i]!)) points.push([m.lon[i]!, m.lat[i]!]);
  const { repere, relief, fermer } = fonder(cadre, cadrer(points), points, surPanne);
  const marque = repere(points[0]!);
  return {
    placer: (i) => {
      if (!Number.isNaN(m.lat[i]!)) marque.setLngLat([m.lon[i]!, m.lat[i]!]);
    },
    relief,
    fermer,
  };
}

export type GestesTraceur = {
  /** Clic sur la carte. `surLigne` : le parcours passe à cet endroit. */
  toucher: (p: Position, surLigne: boolean) => void;
  deplacer: (i: number, p: Position) => void;
  choisir: (i: number) => void;
};
export type CarteTraceur = CarteSortie & {
  montrer: (ligne: readonly Position[], etapes: readonly Position[], choisie: number | null) => void;
  aller: (p: Position) => void;
};

/** `vue` : ce qui doit être visible à l'ouverture. */
export function ouvrirTraceur(
  cadre: HTMLElement,
  vue: readonly Position[],
  gestes: GestesTraceur,
  surPanne: () => void,
): CarteTraceur {
  const { carte, tracer, repere, relief, fermer } = fonder(
    cadre,
    vue.length > 0 ? cadrer(vue.map(paire)) : FRANCE,
    [],
    surPanne,
  );
  let ligne: readonly Position[] = [];
  let marques: ml.Marker[] = [];
  let posees: { etapes: readonly Position[]; choisie: number | null } | null = null;
  let curseur: ml.Marker | null = null;
  const position = ({ lng, lat }: ml.LngLat): Position => ({ lat, lon: lng });

  carte.getCanvas().style.cursor = "crosshair";
  carte.on("click", (e) => {
    const { x, y } = e.point;
    const autour: [ml.PointLike, ml.PointLike] = [
      [x - PRISE, y - PRISE],
      [x + PRISE, y + PRISE],
    ];
    const touchee = carte.getLayer("trace") && carte.queryRenderedFeatures(autour, { layers: ["trace"] }).length > 0;
    gestes.toucher(position(e.lngLat), touchee === true);
  });

  const poser = (p: Position, i: number, choisie: boolean) => {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "etape";
    element.textContent = String(i + 1);
    element.setAttribute("aria-pressed", String(choisie));
    const marque = new ml.Marker({ element, draggable: true }).setLngLat(paire(p)).addTo(carte);
    // MapLibre donne à toute marque le même nom : celui-ci dit laquelle.
    element.setAttribute("aria-label", `Point ${i + 1}`);
    // Le navigateur ajoute un clic à la fin d'un glissement : il ne doit pas défaire le choix du point.
    let glissee = false;
    marque.on("dragstart", () => {
      glissee = true;
    });
    element.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!glissee) gestes.choisir(i);
    });
    marque.on("dragend", () => gestes.deplacer(i, position(marque.getLngLat())));
    return marque;
  };

  return {
    montrer: (suivante, etapes, choisie) => {
      ligne = suivante;
      tracer(ligne.map(paire));
      // Une ligne recalculée ne doit pas retirer un point que la personne est en train de glisser.
      if (posees?.etapes !== etapes || posees.choisie !== choisie) {
        for (const m of marques) m.remove();
        marques = etapes.map((p, i) => poser(p, i, i === choisie));
        posees = { etapes, choisie };
      }
      if (ligne.length === 0) {
        curseur?.remove();
        curseur = null;
      }
    },
    placer: (i) => {
      const p = ligne[i];
      if (!p) return;
      curseur ??= repere(paire(p));
      curseur.setLngLat(paire(p));
    },
    aller: (p) => carte.easeTo({ center: paire(p), zoom: 14 }),
    relief,
    fermer,
  };
}
