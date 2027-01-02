// Hors-ligne : le dernier itinéraire calculé est gardé sur le téléphone
// (localStorage) et réaffiché quand on est sans réseau. Le calcul lui-même
// reste côté serveur (Valhalla) : sans réseau, on consulte le trajet
// enregistré, on ne peut pas en recalculer un.

import { useEffect, useState } from "react";
import type { Place, Profile, RouteResult } from "./lib";

/** Tout ce qu'il faut pour réafficher un itinéraire sans refaire d'appel. */
export interface OfflineRoute {
  places: Place[];
  profile: Profile;
  presetKey: string;
  avoidTolls: boolean;
  avoidHighways: boolean;
  result: RouteResult;
  title: string;
  savedAt: string;
}

const KEY = "at_offline_route";

// localStorage peut être refusé dans certains navigateurs/iframes :
// l'appli doit quand même fonctionner, simplement sans trajet hors-ligne.
export function saveOfflineRoute(route: OfflineRoute): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(route));
  } catch {
    // Quota dépassé (gros tracé) ou localStorage refusé : pas de
    // trajet hors-ligne, l'appli en ligne n'est pas affectée.
  }
}

export function readOfflineRoute(): OfflineRoute | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineRoute;
    if (!parsed || !parsed.result || !Array.isArray(parsed.places)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Vrai quand le navigateur dit être en ligne ; se met à jour en direct. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
