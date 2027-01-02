import type { ApiResponse } from "./api";
import { api } from "./api";

export type User = NonNullable<ApiResponse<typeof api, "me">["user"]>;
export type Truck = ApiResponse<typeof api, "listTrucks">["trucks"][number];
export type RouteResult = ApiResponse<typeof api, "computeRoute">;
export type Preset = ApiResponse<typeof api, "getPresets">["presets"][number];
export type Profile = Preset["profile"];

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export function fmtNum(n: number, d: number): string {
  return n.toFixed(d).replace(".", ",");
}
export function fmtT(t: number): string {
  return fmtNum(t, t % 1 ? 1 : 0) + " t";
}
export function fmtDist(km: number): string {
  return km < 10 ? fmtNum(km, 1) + " km" : Math.round(km) + " km";
}
export function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  let m = Math.round((sec % 3600) / 60);
  if (m === 60) m = 0;
  const hh = m === 0 && sec % 3600 > 3540 ? h + 1 : h;
  return hh > 0 ? hh + " h " + (m < 10 ? "0" : "") + m : m + " min";
}
export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ---------- CO2 estimé par trajet ----------

/** Facteur d'émission du gazole routier B7, Base Carbone de l'ADEME
 * (V23.6) : 3,10 kg CO2e par litre, cycle de vie (extraction, raffinage,
 * transport et combustion). */
export const CO2_PER_LITRE_DIESEL = 3.1;

/** Consommation moyenne estimée (L/100 km, camion chargé, route mixte)
 * selon le PTAC du véhicule. Ordres de grandeur usuels pour des poids
 * lourds diesel ; la consommation réelle varie avec le chargement, le
 * relief et la conduite. */
export function fuelConsumptionL100Km(weightT: number): number {
  if (weightT <= 2) return 7;
  if (weightT <= 3.5) return 11;
  if (weightT <= 7.5) return 16;
  if (weightT <= 12) return 20;
  if (weightT <= 19) return 24;
  if (weightT <= 26) return 27;
  if (weightT <= 32) return 30;
  return 33;
}

/** CO2 estimé d'un trajet : litres de gazole et kg de CO2e. */
export function co2ForTrip(
  distanceKm: number,
  weightT: number,
): { litres: number; kgCO2: number } {
  const litres = (distanceKm * fuelConsumptionL100Km(weightT)) / 100;
  return { litres, kgCO2: litres * CO2_PER_LITRE_DIESEL };
}

/** Formate un poids de CO2 : kg en dessous d'une tonne, tonnes au-delà. */
export function fmtCO2(kg: number): string {
  return kg >= 1000 ? fmtNum(kg / 1000, 1) + " t de CO2" : Math.round(kg) + " kg de CO2";
}

/** Ligne d'affichage du CO2 estimé d'un trajet,
 * ex. « ≈ 42 kg de CO2 · 13,5 L de gazole estimés ». */
export function co2Line(distanceKm: number, weightT: number): string {
  const { litres, kgCO2 } = co2ForTrip(distanceKm, weightT);
  return "≈ " + fmtCO2(kgCO2) + " · " + fmtNum(litres, 1) + " L de gazole estimés";
}

// ---------- classes ADR ----------

export interface AdrClassInfo {
  key: string;
  label: string;
  examples: string;
  defaultProduct: string;
  note: string;
}

export const ADR_CLASSES: AdrClassInfo[] = [
  {
    key: "1",
    label: "Matières et objets explosibles",
    examples: "munitions, artifices de divertissement, détonateurs",
    defaultProduct: "Matières explosibles",
    note: "Restrictions de tunnels les plus sévères selon la division et le groupe de compatibilité ; itinéraires et autorisations spécifiques possibles.",
  },
  {
    key: "2",
    label: "Gaz",
    examples: "propane, butane, GPL, oxygène, ammoniac",
    defaultProduct: "Gaz (propane / butane)",
    note: "En citerne, les gaz inflammables ou toxiques sont restreints dans de nombreux tunnels ; le code de restriction du document de transport fait foi.",
  },
  {
    key: "3",
    label: "Liquides inflammables",
    examples: "GNR / gazole (UN 1202), essence (UN 1203), fioul",
    defaultProduct: "GNR",
    note: "Le GNR (UN 1202) a le code de restriction en tunnels D/E : en citerne, tunnels de catégories D et E interdits.",
  },
  {
    key: "4",
    label: "Matières solides inflammables",
    examples: "soufre, charbon, matières autoréactives, matières qui s'enflamment au contact de l'eau",
    defaultProduct: "Matières solides inflammables",
    note: "Selon la division (4.1, 4.2 ou 4.3) et le groupe d'emballage, les restrictions de tunnels varient fortement.",
  },
  {
    key: "5",
    label: "Matières comburantes et peroxydes organiques",
    examples: "ammonitrate, eau oxygénée, peroxydes organiques",
    defaultProduct: "Matières comburantes",
    note: "Les peroxydes organiques de type B sont parmi les plus restreints en tunnel ; vérifie le code du document de transport.",
  },
  {
    key: "6",
    label: "Matières toxiques et infectieuses",
    examples: "pesticides toxiques, déchets médicaux infectieux",
    defaultProduct: "Matières toxiques",
    note: "Les matières très toxiques, surtout en citerne, sont restreintes dès les tunnels de catégorie C.",
  },
  {
    key: "7",
    label: "Matières radioactives",
    examples: "sources médicales ou industrielles, colis radioactifs",
    defaultProduct: "Matières radioactives",
    note: "Transport encadré par des autorisations spécifiques ; certains numéros ONU sont restreints dès les tunnels de catégorie C.",
  },
  {
    key: "8",
    label: "Matières corrosives",
    examples: "acide sulfurique (UN 1830), soude caustique, acide chlorhydrique",
    defaultProduct: "Produit corrosif",
    note: "L'acide sulfurique (UN 1830) a le code tunnel E : tunnels de catégorie E interdits. Certains corrosifs très toxiques (groupe d'emballage I) sont restreints dès les catégories C ou D.",
  },
  {
    key: "9",
    label: "Matières et objets dangereux divers",
    examples: "batteries au lithium (UN 3480/3481), matières dangereuses pour l'environnement",
    defaultProduct: "Batteries au lithium (UN 3480/3481)",
    note: "Les batteries au lithium (UN 3480/3481) ont le code tunnel E : tunnels de catégorie E interdits en régime ADR complet, hors exemptions de quantité.",
  },
];

export function adrClassInfo(key: string): AdrClassInfo {
  return ADR_CLASSES.find((c) => c.key === key) || (ADR_CLASSES[2] as AdrClassInfo);
}

/** Libellé ADR du profil, ex. « ADR classe 9 — Matières et objets dangereux divers ». */
export function adrLabel(p: Profile): string {
  if (!p.hazmat) return "Pas de matières dangereuses";
  const info = adrClassInfo(p.adrClass);
  return "ADR classe " + info.key + " — " + info.label;
}

export function profileSpecs(p: Profile): string {
  return (
    fmtT(p.weight) + " · " + fmtNum(p.height, 2) + " m de haut · " +
    fmtNum(p.width, 2) + " m de large · " + fmtNum(p.length, p.length % 1 ? 1 : 0) + " m de long" +
    (p.hazmat
      ? " · " + adrLabel(p) + (p.product ? " (" + p.product + ")" : "")
      : " · pas de matières dangereuses")
  );
}

/** Coordonnées GPS saisies directement, comme une adresse.
 * Formats : décimal « 43.5, 5.4 », « 43,5 5,4 », « 42,0 / 6,0 »,
 * hémisphères « 43.5 N 5.4 E », DMS « 43°30'00"N 5°24'00"E » (O = Ouest). */
export function parseCoordinates(raw: string): Place | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const finish = (lat: number, lng: number): Place | null => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return {
      lat,
      lng,
      label: "Coordonnées GPS " + fmtNum(lat, 5) + ", " + fmtNum(lng, 5),
    };
  };
  // DMS : 43°30'00"N 5°24'00"E
  const dms = s.match(
    /(\d{1,3})\s*°\s*(\d{1,2})?\s*['′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*["″]?\s*([NSEO])\D+(\d{1,3})\s*°\s*(\d{1,2})?\s*['′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*["″]?\s*([NSEO])/i,
  );
  if (dms) {
    const conv = (d: string, m: string | undefined, sec: string | undefined, hemi: string) => {
      let v = parseFloat(d) + (m ? parseFloat(m) / 60 : 0) + (sec ? parseFloat(sec.replace(",", ".")) / 3600 : 0);
      if (/[SO]/i.test(hemi)) v = -v;
      return v;
    };
    return finish(
      conv(dms[1] as string, dms[2], dms[3], dms[4] as string),
      conv(dms[5] as string, dms[6], dms[7], dms[8] as string),
    );
  }
  // Décimal avec hémisphères ou séparateurs , ; / espace
  const cleaned = s.replace(/\//g, " ");
  const m = cleaned.match(
    /(-?\d{1,3}(?:[.,]\d+)?)\s*([NSEO])?[\s,;]+(-?\d{1,3}(?:[.,]\d+)?)\s*([NSEO])?/i,
  );
  if (!m) return null;
  // Évite de prendre un code postal + numéro de rue pour des coordonnées :
  // il faut un séparateur décimal ou un hémisphère ou un slash.
  const hasDecimal = /[.,]\d/.test(s) || /[NSEO]/i.test(s) || s.includes("/");
  if (!hasDecimal) return null;
  let lat = parseFloat((m[1] as string).replace(",", "."));
  let lng = parseFloat((m[3] as string).replace(",", "."));
  if (m[2] && /S/i.test(m[2])) lat = -Math.abs(lat);
  if (m[4] && /O/i.test(m[4])) lng = -Math.abs(lng);
  return finish(lat, lng);
}

/** Nettoyage d'une dictée micro : « rue de la république à marseille ». */
export function cleanDictation(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .trim();
}

// ---------- voix d'annonce ----------

export function voiceAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speakOnce(phrase: string): void {
  if (!voiceAvailable()) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(phrase);
    u.lang = "fr-FR";
    u.rate = 1;
    u.volume = 1;
    const fr = synth.getVoices().find((v) => /^fr/i.test(v.lang || ""));
    if (fr) u.voice = fr;
    synth.speak(u);
  } catch {
    // voix indisponible : le message écrit suffit
  }
}

export function stopVoice(): void {
  if (voiceAvailable()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

// ---------- feuille de route / message chauffeur ----------

export function routeSheetText(input: {
  title: string;
  places: Place[];
  profile: Profile;
  result: RouteResult;
}): string {
  const { places, profile, result } = input;
  const lines: string[] = [];
  lines.push("ACCESS TRUCK by Dziri Corporate — Feuille de route");
  lines.push(input.title);
  lines.push("Véhicule : " + profile.name + " (" + profileSpecs(profile) + ")");
  lines.push("");
  lines.push("Trajet, dans l'ordre :");
  places.forEach((p, i) => {
    const role = i === 0 ? "Départ" : i === places.length - 1 ? "Destination" : "Étape " + i;
    lines.push("  " + role + " : " + p.label);
  });
  if (result.totalDistanceKm != null && result.totalDurationSec != null) {
    lines.push("");
    lines.push(
      "Total : " + fmtDist(result.totalDistanceKm) + " · environ " + fmtTime(result.totalDurationSec) +
        " de conduite (estimation, hors pauses et livraisons).",
    );
    lines.push(
      "CO2 estimé : " + co2Line(result.totalDistanceKm, profile.weight) +
        " — estimation (gazole, facteur ADEME 3,10 kg CO2e/L, consommation selon le PTAC).",
    );
  }
  result.legs.forEach((leg, i) => {
    lines.push(
      "  Tronçon " + (i + 1) + " : " + leg.fromLabel + " → " + leg.toLabel +
        (leg.distanceKm != null && leg.durationSec != null
          ? " — " + fmtDist(leg.distanceKm) + ", " + fmtTime(leg.durationSec)
          : " — pas d'itinéraire") +
        " (" + leg.vehicleName + ")",
    );
  });
  if (result.stops.length) {
    lines.push("");
    lines.push("Aires et stations sur le trajet (à moins de 500 m de l'itinéraire, OpenStreetMap) :");
    for (const s of result.stops) {
      lines.push("  À " + fmtDist(s.cumKm) + " : " + s.label + (s.name ? " " + s.name : ""));
    }
  }
  // Descriptif GPS, étape par étape, pour chaque tronçon.
  lines.push("");
  lines.push("Descriptif de l'itinéraire, étape par étape :");
  result.legs.forEach((leg, i) => {
    if (result.legs.length > 1) {
      lines.push("  Tronçon " + (i + 1) + " : " + leg.fromLabel + " → " + leg.toLabel);
    }
    if (leg.maneuvers.length === 0) {
      lines.push("    Descriptif non fourni par le calculateur pour ce tronçon.");
      return;
    }
    let cumKm = 0;
    leg.maneuvers.forEach((m, j) => {
      cumKm += m.lengthKm;
      lines.push(
        "    " + (j + 1) + ". " + m.instruction +
          (m.lengthKm > 0 ? " (" + fmtDist(m.lengthKm) + ")" : "") +
          (j > 0 && cumKm > 0 ? " — à " + fmtDist(cumKm) + " du départ du tronçon" : ""),
      );
    });
  });
  lines.push("");
  lines.push("Verdict d'accès : " + result.verdictTitle);
  for (const l of result.verdictLines) lines.push("  " + l);
  if (result.recommendedVehicle) {
    lines.push(
      "Véhicule à engager : " + result.recommendedVehicle.name + " (" + result.recommendedVehicle.specs + ") — " +
        result.recommendedVehicle.use,
    );
  }
  if (result.derogationLines.length) {
    lines.push("");
    lines.push("Dérogations / autorisations à prévoir (l'appli signale seulement) :");
    for (const l of result.derogationLines) lines.push("  ⚠️ " + l);
  }
  if (result.adrReminder) {
    lines.push("");
    lines.push(result.adrReminder.title + " :");
    for (const [k, v] of result.adrReminder.lines) lines.push("  " + k + " : " + v);
  }
  const reds = result.alerts.filter((a) => a.sev === "red");
  if (reds.length) {
    lines.push("");
    lines.push("Restrictions signalées sur le trajet :");
    for (const a of reds.slice(0, 10)) lines.push("  ⛔ " + a.title + " — " + a.where);
  }
  lines.push("");
  lines.push(
    "Sources vérifiées le " + fmtDateTime(result.sources.checkedAt) +
      " : OpenStreetMap (limitations partout en France)" +
      (result.sources.osm.error ? " — n'a pas répondu, parcours à vérifier" : "") +
      ", DiaLog (arrêtés officiels DGITM)" +
      (result.sources.dialog.status === "ok"
        ? result.sources.dialog.near > 0
          ? " — " + result.sources.dialog.near + " arrêté(s) près du trajet"
          : " — aucune donnée pour ce secteur"
        : " — non disponible au moment du calcul") +
      ", data.gouv.fr en complément. La signalisation sur place fait foi.",
  );
  return lines.join("\n");
}

// ---------- export GPX de l'itinéraire ----------

/** Points de l'itinéraire, tronçon par tronçon : [lat, lng].
 * C'est la géométrie calculée (échantillonnée, ~60 m entre points) :
 * sans elle, pas de tracé à exporter. */
export function routePoints(result: RouteResult): [number, number][] {
  return result.legs.flatMap((l) => l.points);
}

/** Nom de fichier sûr pour le GPX, à partir d'un libellé,
 * ex. « camion-3-karim-access-truck.gpx ». */
export function gpxFilename(label: string): string {
  const slug = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return (slug || "itineraire") + "-access-truck.gpx";
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** XML GPX 1.1 standard : une trace, un point par coordonnée
 * de la géométrie de l'itinéraire, sans fioritures. */
export function buildGpx(name: string, points: [number, number][]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Access Truck" xmlns="http://www.topografix.com/GPX/1/1">',
    "  <trk>",
    "    <name>" + escapeXml(name) + "</name>",
    "    <trkseg>",
  ];
  for (const [lat, lon] of points) {
    lines.push('      <trkpt lat="' + lat.toFixed(6) + '" lon="' + lon.toFixed(6) + '"/>');
  }
  lines.push("    </trkseg>", "  </trk>", "</gpx>");
  return lines.join("\n") + "\n";
}

/** Télécharge l'itinéraire en fichier .gpx. Renvoie false (et ne fait
 * rien) quand la géométrie est absente : le bouton doit alors être
 * désactivé. */
export function downloadGpx(result: RouteResult, name: string): boolean {
  const points = routePoints(result);
  if (points.length < 2) return false;
  const blob = new Blob([buildGpx(name, points)], {
    type: "application/gpx+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = gpxFilename(name);
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export const VERDICT_STYLE: Record<
  RouteResult["verdict"],
  { bg: string; fg: string; label: string }
> = {
  ok: { bg: "var(--ok-bg)", fg: "var(--ok)", label: "Accès possible" },
  difficult: { bg: "var(--warn-bg)", fg: "var(--warn)", label: "Parcours difficile" },
  vl: { bg: "var(--warn-bg)", fg: "var(--warn)", label: "Accès VL uniquement" },
  blocked: { bg: "var(--danger-bg)", fg: "var(--danger)", label: "Accès impossible" },
  verify: { bg: "var(--warn-bg)", fg: "var(--warn)", label: "Parcours à vérifier" },
  error: { bg: "var(--danger-bg)", fg: "var(--danger)", label: "Calcul impossible" },
};
