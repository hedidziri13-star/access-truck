// ---------- mode conduite : suivi GPS en direct ----------
// S'active depuis l'écran Itinéraire quand un itinéraire est calculé.
// La carte suit le camion, la prochaine étape s'affiche en gros,
// une sortie de route (plus de 100 m du tracé) propose un recalcul
// depuis la position actuelle. Quitter arrête le suivi (clearWatch).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Flag,
  Navigation,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { RouteMap } from "./components";
import {
  fmtDist,
  fmtNum,
  routePoints,
  speakOnce,
  stopVoice,
  voiceAvailable,
  type Place,
  type RouteResult,
} from "./lib";
import {
  flattenManeuvers,
  fmtNextDist,
  nearestOnRoute,
  nextManeuver,
  offRouteState,
  type LatLng,
} from "./driving-logic";

interface DrivingPosition extends LatLng {
  accuracy: number;
}

export function DrivingMode({
  places,
  result,
  calculating,
  onRecalculate,
  onExit,
}: {
  places: Place[];
  result: RouteResult;
  /** Un calcul d'itinéraire est en cours (recalcul après sortie de route). */
  calculating: boolean;
  /** Relance le calcul avec la position actuelle comme départ. */
  onRecalculate: (position: Place) => void;
  /** Quitte le mode conduite (arrête le suivi GPS). */
  onExit: () => void;
}) {
  const [position, setPosition] = useState<DrivingPosition | null>(null);
  const [geoError, setGeoError] = useState<"" | "denied" | "unavailable">("");
  const [offRoute, setOffRoute] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const announcedRef = useRef("");

  const points = useMemo(() => routePoints(result), [result]);
  const maneuvers = useMemo(() => flattenManeuvers(result), [result]);

  // Nouvel itinéraire (après recalcul) : on repart sur le tracé.
  useEffect(() => {
    setOffRoute(false);
    announcedRef.current = "";
  }, [result]);

  // Suivi GPS en direct, haute précision (mobile). Arrêté à la sortie
  // du mode (démontage du composant) via clearWatch.
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      setGeoError("unavailable");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setGeoError("");
      },
      (err) => {
        setGeoError(err.code === 1 ? "denied" : "unavailable");
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      stopVoice();
    };
  }, []);

  const progress = useMemo(
    () => (position ? nearestOnRoute(position, points) : null),
    [position, points],
  );

  // Sortie de route, avec hystérésis (voir driving.ts).
  useEffect(() => {
    if (!progress) return;
    setOffRoute((prev) => offRouteState(progress.distanceM, prev));
  }, [progress]);

  const next = useMemo(
    () => (progress ? nextManeuver(maneuvers, progress.progressKm) : null),
    [progress, maneuvers],
  );
  const remainingKm =
    result.totalDistanceKm != null && progress
      ? Math.max(0, result.totalDistanceKm - progress.progressKm)
      : null;
  const arrived =
    progress !== null &&
    // Distance restante connue : arrivée à 100 m de la destination.
    // Sinon (pas de distance totale), arrivée quand la dernière
    // manœuvre est dépassée.
    (remainingKm !== null ? remainingKm <= 0.1 : next === null);

  // Annonce vocale de la prochaine étape, quand elle change.
  useEffect(() => {
    if (!voiceOn || !next || arrived) return;
    const key = next.legIndex + "-" + next.maneuverIndex;
    if (announcedRef.current === key) return;
    announcedRef.current = key;
    speakOnce("Dans " + fmtNextDist(next.distanceKm) + ", " + next.instruction);
  }, [next, voiceOn, arrived]);

  // Annonce vocale de la sortie de route et de l'arrivée.
  useEffect(() => {
    if (!voiceOn) return;
    if (offRoute) {
      speakOnce("Sortie de route. Appuie sur Recalculer pour un nouvel itinéraire.");
    } else if (arrived && announcedRef.current !== "arrived") {
      announcedRef.current = "arrived";
      speakOnce("Vous êtes arrivé à destination.");
    }
  }, [offRoute, arrived, voiceOn]);

  const destination = places[places.length - 1];

  const recalculate = () => {
    if (!position) return;
    onRecalculate({
      label:
        "Position actuelle " + fmtNum(position.lat, 5) + ", " + fmtNum(position.lng, 5),
      lat: position.lat,
      lng: position.lng,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase tracking-wide">
            Mode conduite
          </h1>
          <p className="text-[var(--dim)]">
            {destination ? "Direction : " + destination.label : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="flex items-center gap-2 rounded-xl bg-[var(--navy)] px-5 py-3 font-display text-xl font-semibold uppercase tracking-wide text-white"
        >
          <X size={20} aria-hidden /> Quitter
        </button>
      </div>

      {geoError !== "" && (
        <p
          role="alert"
          className="rounded-2xl border border-[var(--warn)] bg-[var(--warn-bg)] p-4 text-lg font-medium"
        >
          {geoError === "denied"
            ? "Position refusée : autorise la position pour suivre ton trajet (réglages du navigateur, puis reviens en mode conduite)."
            : "Position indisponible sur cet appareil pour le moment : vérifie que la localisation est activée."}{" "}
          L'itinéraire normal reste disponible : quitte le mode conduite pour le revoir.
        </p>
      )}
      {!position && geoError === "" && (
        <p role="status" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-lg font-medium">
          Recherche de ta position…
        </p>
      )}

      {position && offRoute && (
        <div
          role="alert"
          className="space-y-3 rounded-2xl border border-[var(--danger)] bg-[var(--danger-bg)] p-4"
        >
          <p className="flex items-center gap-2 font-display text-3xl font-bold uppercase tracking-wide text-[var(--danger)]">
            <AlertTriangle size={28} aria-hidden /> Sortie de route
          </p>
          <p className="text-lg">
            Tu t'es éloigné de l'itinéraire de plus de 100 m.
          </p>
          <button
            type="button"
            onClick={recalculate}
            disabled={calculating}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--danger)] px-5 py-4 font-display text-2xl font-semibold uppercase tracking-wide text-white disabled:opacity-50"
          >
            {calculating ? <span className="spinner" aria-hidden /> : <RefreshCw size={22} aria-hidden />}
            {calculating ? "Recalcul en cours…" : "Recalculer"}
          </button>
        </div>
      )}

      {position && !offRoute && arrived && (
        <section
          aria-label="Arrivée"
          className="rounded-2xl border border-[var(--ok)] bg-[var(--ok-bg)] p-4"
        >
          <p className="flex items-center gap-2 font-display text-3xl font-bold uppercase tracking-wide text-[var(--ok)]">
            <Flag size={28} aria-hidden /> Arrivée
          </p>
          <p className="mt-1 text-lg">
            {destination ? "Tu es arrivé à " + destination.label + "." : "Tu es arrivé à destination."}
          </p>
        </section>
      )}

      {position && !offRoute && !arrived && next && (
        <section
          aria-label="Prochaine étape"
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-[var(--dim)]">
            <Navigation size={17} className="text-[var(--accent)]" aria-hidden />
            Prochaine étape
          </p>
          <p className="mt-1 font-display text-3xl font-bold leading-tight">
            {next.instruction}
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-[var(--accent)]">
            {next.distanceKm <= 0.05 ? "Tout de suite" : "dans " + fmtNextDist(next.distanceKm)}
          </p>
          {remainingKm !== null && (
            <p className="mt-1 text-lg text-[var(--dim)]">
              Reste {fmtDist(remainingKm)} jusqu'à l'arrivée
            </p>
          )}
        </section>
      )}

      {calculating && !offRoute && (
        <p role="status" className="text-lg text-[var(--dim)]">
          Recalcul de l'itinéraire en cours…
        </p>
      )}

      <RouteMap
        places={places}
        result={result}
        followCenter={position}
        truckPosition={position}
        mapClassName="h-[52vh] min-h-[320px] w-full"
      />

      <div className="flex flex-wrap gap-2">
        {voiceAvailable() && (
          <button
            type="button"
            aria-pressed={voiceOn}
            onClick={() => {
              if (voiceOn) {
                stopVoice();
                setVoiceOn(false);
              } else {
                setVoiceOn(true);
              }
            }}
            className="flex items-center gap-2 rounded-xl bg-[var(--surface-alt)] px-4 py-3 text-lg font-semibold"
          >
            {voiceOn ? <Volume2 size={20} aria-hidden /> : <VolumeX size={20} aria-hidden />}
            {voiceOn ? "Voix activée — couper" : "Voix coupée — réactiver"}
          </button>
        )}
        <p className="flex items-center px-2 text-sm text-[var(--dim)]">
          Reste concentré sur la route : la voix annonce la prochaine étape.
        </p>
      </div>
    </div>
  );
}
