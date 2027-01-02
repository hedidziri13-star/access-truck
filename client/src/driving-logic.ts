// ---------- mode conduite : logique pure (sans navigateur) ----------
// Distance à la géométrie de l'itinéraire, progression le long du tracé,
// prochaine manœuvre et détection de sortie de route. Testable avec Bun.

import type { RouteResult } from "./lib";

export interface LatLng {
  lat: number;
  lng: number;
}

/** Seuil de sortie de route : au-delà, on propose un recalcul. */
export const OFF_ROUTE_M = 100;
/** En dessous de ce seuil, on considère qu'on est revenu sur le tracé
 * (hystérésis, pour éviter que l'alerte clignote avec le bruit GPS). */
export const BACK_ON_ROUTE_M = 60;

const EARTH_R_M = 6_371_000;

function toRad(d: number): number {
  return (d * Math.PI) / 180;
}

/** Distance orthodromique entre deux points, en mètres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Distance d'un point à un segment [a, b], en mètres, et position
 * du projeté sur le segment (0 = a, 1 = b). Projection équidistante,
 * largement suffisante pour des segments de quelques dizaines de mètres. */
export function distanceToSegmentM(
  p: LatLng,
  a: LatLng,
  b: LatLng,
): { distanceM: number; t: number } {
  const lat0 = toRad((a.lat + b.lat) / 2);
  const kx = Math.cos(lat0);
  const px = toRad(p.lng) * kx;
  const py = toRad(p.lat);
  const ax = toRad(a.lng) * kx;
  const ay = toRad(a.lat);
  const bx = toRad(b.lng) * kx;
  const by = toRad(b.lat);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = 0;
  if (len2 > 0) {
    t = ((px - ax) * dx + (py - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { distanceM: Math.hypot(px - cx, py - cy) * EARTH_R_M, t };
}

export interface RouteProgress {
  /** Distance à la géométrie, en mètres. */
  distanceM: number;
  /** Distance parcourue le long du tracé depuis le départ, en km. */
  progressKm: number;
}

/** Position du camion par rapport à la géométrie de l'itinéraire :
 * distance au tracé et progression le long du tracé. */
export function nearestOnRoute(
  position: LatLng,
  points: [number, number][],
): RouteProgress | null {
  if (points.length < 2) return null;
  let best: RouteProgress | null = null;
  let cumKm = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = { lat: points[i]![0], lng: points[i]![1] };
    const b = { lat: points[i + 1]![0], lng: points[i + 1]![1] };
    const segLenM = haversineM(a, b);
    const { distanceM, t } = distanceToSegmentM(position, a, b);
    if (!best || distanceM < best.distanceM) {
      best = { distanceM, progressKm: cumKm + (segLenM * t) / 1000 };
    }
    cumKm += segLenM / 1000;
  }
  return best;
}

export interface FlatManeuver {
  instruction: string;
  /** Distance du départ du tracé au début de cette manœuvre, en km. */
  startKm: number;
  lengthKm: number;
  legIndex: number;
  maneuverIndex: number;
}

/** Manœuvres de tous les tronçons, aplaties avec leur distance
 * cumulée depuis le départ de l'itinéraire. */
export function flattenManeuvers(result: RouteResult): FlatManeuver[] {
  const out: FlatManeuver[] = [];
  let cumKm = 0;
  result.legs.forEach((leg, legIndex) => {
    leg.maneuvers.forEach((m, maneuverIndex) => {
      out.push({
        instruction: m.instruction,
        startKm: cumKm,
        lengthKm: m.lengthKm,
        legIndex,
        maneuverIndex,
      });
      cumKm += m.lengthKm;
    });
    // Tronçon sans manœuvre : on avance quand même de sa longueur,
    // sinon les manœuvres du tronçon suivant seraient décalées.
    if (leg.maneuvers.length === 0 && leg.distanceKm != null) {
      cumKm += leg.distanceKm;
    }
  });
  return out;
}

export interface NextManeuver extends FlatManeuver {
  /** Distance restante avant cette manœuvre, en km. */
  distanceKm: number;
}

/** Prochaine manœuvre à partir de la progression sur le tracé.
 * C'est la première manœuvre dont le début est encore devant le
 * camion (on garde la manœuvre en cours 50 m après son début, pour
 * ne pas changer d'instruction au moment même du virage, quand le
 * GPS hésite). Renvoie null quand on a dépassé la dernière manœuvre
 * (arrivée). */
export function nextManeuver(
  maneuvers: FlatManeuver[],
  progressKm: number,
): NextManeuver | null {
  for (const m of maneuvers) {
    if (m.startKm > progressKm - 0.05) {
      return { ...m, distanceKm: Math.max(0, m.startKm - progressKm) };
    }
  }
  return null;
}

/** Sortie de route ? true au-delà du seuil, false en dessous du seuil
 * de retour (hystérésis) ; sinon on garde l'état précédent. */
export function offRouteState(
  distanceM: number,
  wasOffRoute: boolean,
): boolean {
  if (distanceM > OFF_ROUTE_M) return true;
  if (distanceM < BACK_ON_ROUTE_M) return false;
  return wasOffRoute;
}

/** Distance affichée avant la prochaine étape : mètres en dessous
 * d'un kilomètre, sinon « 1,2 km ». */
export function fmtNextDist(km: number): string {
  if (km < 1) return Math.round(km * 1000) + " m";
  return (Math.round(km * 10) / 10).toString().replace(".", ",") + " km";
}
