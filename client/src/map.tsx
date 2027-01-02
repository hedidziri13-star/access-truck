// Carte interactive (remplace MapViewer du SDK Muse, qui utilisait la carte
// Meta). Implémentation Leaflet + tuiles OpenStreetMap, même interface :
// repères (places), tracé d'itinéraire (overlays GeoJSON LineString avec
// couches de style MapLibre), caméra fixe (center/zoom), marqueurs
// personnalisés (marker), sélection (onSelectPlace/selectedIndex) et repli
// (onUnavailable) quand la carte ne peut pas démarrer.

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CSSProperties, ReactElement } from "react";

export interface MapViewerPlace {
  /** Libellé affiché à côté du repère. */
  label: string;
  lat: number;
  lng: number;
}

export interface MapViewerProps {
  /** Repères. Aucun = carte vide. */
  places?: MapViewerPlace[];
  /** Surcouches : GeoJSON LineString avec couches de style (voir RouteMap). */
  overlays?: unknown[];
  baseStyle?: "light" | "dark" | "grayscale";
  /** Caméra fixe. Sans center, la carte cadre les repères. */
  center?: { lat: number; lng: number };
  zoom?: number;
  /** Contenu HTML personnalisé du repère. */
  marker?: (place: MapViewerPlace, index: number, selected: boolean) => string | HTMLElement;
  /** Texte au survol (non utilisé par Access Truck). */
  tooltip?: (feature: unknown) => string;
  /** Appelé avec l'index du repère cliqué, ou null pour un clic ailleurs. */
  onSelectPlace?: (index: number | null) => void;
  /** Repère à mettre en avant. */
  selectedIndex?: number | null;
  /** Appelé quand la carte ne peut pas démarrer : on affiche le repli. */
  onUnavailable: () => void;
  /** Mode conduite : centre suivi en direct (le camion). Prioritaire
   * sur `center` quand il est renseigné ; zoom 16 par défaut. */
  followCenter?: { lat: number; lng: number } | null;
  followZoom?: number;
  /** Position du camion en mode conduite : point bleu sur la carte. */
  truckPosition?: { lat: number; lng: number } | null;
  /** Dimensionner la carte ici : sans hauteur résolue, rien ne s'affiche. */
  className?: string;
  style?: CSSProperties;
}

type RouteLine = {
  coords: [number, number][];
  color: string;
  width: number;
  dash?: string;
};

function routeLineFromOverlays(overlays: unknown[]): RouteLine | null {
  if (!Array.isArray(overlays)) return null;
  for (const o of overlays) {
    const overlay = o as {
      data?: { geometry?: { type?: string; coordinates?: unknown } };
      layers?: { id?: string; type?: string; paint?: Record<string, unknown> }[];
    };
    const coords = overlay?.data?.geometry?.coordinates;
    if (overlay?.data?.geometry?.type !== "LineString" || !Array.isArray(coords)) continue;
    const points = (coords as unknown[]).filter(
      (c): c is [number, number] =>
        Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number",
    );
    if (points.length < 2) continue;
    // Couche « route-line » (tracé) ; sinon la dernière couche de type line.
    const layers = (overlay.layers || []).filter((l) => l?.type === "line");
    const lineLayer =
      layers.find((l) => l?.id === "route-line") || layers[layers.length - 1];
    const paint = lineLayer?.paint || {};
    const color = typeof paint["line-color"] === "string" ? paint["line-color"] : "#0b5fa5";
    const width = typeof paint["line-width"] === "number" ? paint["line-width"] : 5;
    const dashArray = paint["line-dasharray"];
    const dash = Array.isArray(dashArray)
      ? dashArray.map((n) => `${Number(n) * 4}`).join(" ")
      : undefined;
    return { coords: points.map(([lng, lat]) => [lat, lng] as [number, number]), color, width, dash };
  }
  return null;
}

export function MapViewer(props: MapViewerProps): ReactElement {
  const {
    places = [],
    overlays = [],
    center,
    zoom,
    marker,
    onSelectPlace,
    selectedIndex,
    onUnavailable,
    followCenter,
    followZoom,
    truckPosition,
    className,
    style,
  } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const unavailableRef = useRef(false);
  const callbacksRef = useRef({ onSelectPlace, onUnavailable, marker });
  callbacksRef.current = { onSelectPlace, onUnavailable, marker };

  // Création de la carte (une seule fois).
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    let map: L.Map;
    try {
      map = L.map(el, { zoomControl: true, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap et ses contributeurs",
      }).addTo(map);
      map.on("click", () => callbacksRef.current.onSelectPlace?.(null));
      mapRef.current = map;
      layerRef.current = L.layerGroup().addTo(map);
    } catch {
      if (!unavailableRef.current) {
        unavailableRef.current = true;
        callbacksRef.current.onUnavailable();
      }
      return;
    }
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Caméra.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (followCenter) {
      // Mode conduite : la carte suit le camion.
      map.setView([followCenter.lat, followCenter.lng], followZoom ?? 16);
    } else if (center) {
      map.setView([center.lat, center.lng], zoom ?? 12);
    } else if (places.length > 0) {
      const bounds = L.latLngBounds(places.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds.pad(0.15));
    } else {
      map.setView([46.6, 2.4], 5);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lng, zoom, followCenter?.lat, followCenter?.lng, followZoom]);

  // Repères + tracé.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const route = routeLineFromOverlays(overlays);
    if (route) {
      // Liseré blanc puis tracé coloré (même rendu que la version Muse).
      L.polyline(route.coords, { color: "#ffffff", weight: route.width + 3.5, opacity: 0.9 }).addTo(layer);
      L.polyline(route.coords, {
        color: route.color,
        weight: route.width,
        ...(route.dash ? { dashArray: route.dash } : {}),
      }).addTo(layer);
    }
    places.forEach((place, index) => {
      const selected = selectedIndex === index;
      const custom = callbacksRef.current.marker?.(place, index, selected);
      const icon =
        custom !== undefined
          ? L.divIcon({
              html: typeof custom === "string" ? custom : custom.outerHTML,
              className: "",
              iconSize: [30, 30],
              iconAnchor: [15, 15],
            })
          : undefined;
      const m = L.marker([place.lat, place.lng], icon ? { icon } : undefined);
      m.bindTooltip(place.label);
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        callbacksRef.current.onSelectPlace?.(index);
      });
      m.addTo(layer);
    });
    if (truckPosition) {
      // Mode conduite : point bleu du camion, avec halo.
      const icon = L.divIcon({
        html:
          '<div style="position:relative;width:34px;height:34px">' +
          '<div style="position:absolute;inset:0;border-radius:50%;background:rgba(11,95,165,.25)"></div>' +
          '<div style="position:absolute;inset:8px;border-radius:50%;background:#0b5fa5;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.5)"></div>' +
          "</div>",
        className: "",
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      L.marker([truckPosition.lat, truckPosition.lng], { icon, interactive: false }).addTo(layer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, overlays, selectedIndex, truckPosition?.lat, truckPosition?.lng]);

  return <div ref={containerRef} className={className} style={style} />;
}
