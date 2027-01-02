// Moteur Access Truck côté serveur : itinéraire poids lourd (Valhalla),
// cascade vers le véhicule plus petit, et récupération automatique des
// limitations le long du trajet. OpenStreetMap (maxweight…) est la source
// principale partout en France ; data.gouv.fr complète là où un jeu de
// données existe et est lisible. L'appli signale seulement : aucun champ
// de dérogation, aucune demande faite à la place de l'exploitant.

export interface Place {
  label: string;
  lat: number;
  lng: number;
}

export interface VehicleProfile {
  name: string;
  weight: number;
  height: number;
  width: number;
  length: number;
  axle: number;
  axles: number;
  hazmat: boolean;
  adrClass: string;
  product: string;
  auto?: boolean;
}

export interface CascadeVehicle {
  name: string;
  weight: number;
  height: number;
  width: number;
  length: number;
  axle: number;
  axles: number;
  auto: boolean;
  use: string;
}

/** Véhicules de repli, du plus grand au plus petit (cascade). */
export const CASCADE_VEHICLES: CascadeVehicle[] = [
  { name: "Camion 32 t", weight: 32, height: 3.8, width: 2.55, length: 12, axle: 11.5, axles: 4, auto: false, use: "camion sans remorque, presque la capacité de la semi-remorque" },
  { name: "Porteur 26 t (3 essieux)", weight: 26, height: 3.6, width: 2.55, length: 10, axle: 11.5, axles: 3, auto: false, use: "gros porteur, presque la capacité du 32 t" },
  { name: "Porteur 19 t (2 essieux)", weight: 19, height: 3.4, width: 2.55, length: 8.5, axle: 10, axles: 2, auto: false, use: "porteur passe-partout en ville" },
  { name: "Porteur 12 t", weight: 12, height: 3.2, width: 2.5, length: 7.5, axle: 8, axles: 2, auto: false, use: "petit porteur pour les rues étroites" },
  { name: "Petit porteur 7,5 t", weight: 7.5, height: 3, width: 2.3, length: 6.5, axle: 6, axles: 2, auto: false, use: "petit porteur pour les accès très serrés" },
  { name: "Fourgon / petit véhicule 3,5 t", weight: 3.5, height: 2.7, width: 2.05, length: 5.9, axle: 2.5, axles: 2, auto: false, use: "fourgon utilitaire ; pour des matières dangereuses, vérifier la quantité autorisée et les exemptions ADR de la classe transportée" },
  { name: "Véhicule léger (voiture)", weight: 1.5, height: 1.9, width: 1.9, length: 4.5, axle: 1, axles: 2, auto: true, use: "voiture de 1,90 m de large environ — repérage et petit matériel seulement" },
];

export const VEHICLE_PRESETS: Record<string, VehicleProfile> = {
  "44": { name: "Semi-remorque 44 t", weight: 44, height: 4, width: 2.55, length: 16.5, axle: 11.5, axles: 5, hazmat: false, adrClass: "3", product: "" },
  "32": { name: "Camion 32 t", weight: 32, height: 3.8, width: 2.55, length: 12, axle: 11.5, axles: 4, hazmat: false, adrClass: "3", product: "" },
  "26": { name: "Porteur 26 t (3 essieux)", weight: 26, height: 3.6, width: 2.55, length: 10, axle: 11.5, axles: 3, hazmat: false, adrClass: "3", product: "" },
  "19": { name: "Porteur 19 t (2 essieux)", weight: 19, height: 3.4, width: 2.55, length: 8.5, axle: 10, axles: 2, hazmat: false, adrClass: "3", product: "" },
  "12": { name: "Porteur 12 t", weight: 12, height: 3.2, width: 2.5, length: 7.5, axle: 8, axles: 2, hazmat: false, adrClass: "3", product: "" },
  "7.5": { name: "Petit porteur 7,5 t", weight: 7.5, height: 3, width: 2.3, length: 6.5, axle: 6, axles: 2, hazmat: false, adrClass: "3", product: "" },
  "3.5": { name: "Fourgon 3,5 t", weight: 3.5, height: 2.7, width: 2.05, length: 5.9, axle: 2.5, axles: 2, hazmat: false, adrClass: "3", product: "" },
  vl: { name: "Véhicule léger (voiture)", weight: 1.5, height: 1.9, width: 1.9, length: 4.5, axle: 1, axles: 2, hazmat: false, adrClass: "3", product: "", auto: true },
};

// ---------- classes ADR ----------

export interface AdrClassInfo {
  key: string;
  label: string;
  examples: string;
  /** Catégories de tunnels qui peuvent concerner cette classe selon le
   * n° ONU, le groupe d'emballage et le code de restriction en tunnels
   * du document de transport (la classe seule ne suffit pas). */
  tunnelCategories: string[];
  tunnelNote: string;
}

export const ADR_CLASSES: AdrClassInfo[] = [
  { key: "1", label: "Matières et objets explosibles", examples: "munitions, artifices de divertissement, détonateurs", tunnelCategories: ["B", "C", "D", "E"], tunnelNote: "restrictions de tunnels les plus sévères selon la division et le groupe de compatibilité ; itinéraires et autorisations spécifiques possibles" },
  { key: "2", label: "Gaz", examples: "propane, butane, GPL, oxygène, ammoniac", tunnelCategories: ["B", "C", "D", "E"], tunnelNote: "en citerne, les gaz inflammables ou toxiques sont restreints dans de nombreux tunnels" },
  { key: "3", label: "Liquides inflammables", examples: "GNR / gazole (UN 1202), essence (UN 1203), fioul", tunnelCategories: ["D", "E"], tunnelNote: "le GNR (UN 1202) a le code de restriction en tunnels D/E : en citerne, tunnels de catégories D et E interdits" },
  { key: "4", label: "Matières solides inflammables", examples: "soufre, charbon, matières autoréactives, matières qui s'enflamment au contact de l'eau", tunnelCategories: ["B", "C", "D", "E"], tunnelNote: "selon la division (4.1, 4.2 ou 4.3) et le groupe d'emballage, les restrictions de tunnels varient fortement" },
  { key: "5", label: "Matières comburantes et peroxydes organiques", examples: "ammonitrate, eau oxygénée, peroxydes organiques", tunnelCategories: ["B", "C", "D", "E"], tunnelNote: "les peroxydes organiques de type B sont parmi les plus restreints en tunnel" },
  { key: "6", label: "Matières toxiques et infectieuses", examples: "pesticides toxiques, déchets médicaux infectieux", tunnelCategories: ["C", "D", "E"], tunnelNote: "les matières très toxiques, surtout en citerne, sont restreintes dès les tunnels de catégorie C" },
  { key: "7", label: "Matières radioactives", examples: "sources médicales ou industrielles, colis radioactifs", tunnelCategories: ["C", "E"], tunnelNote: "transport encadré par des autorisations spécifiques ; certains numéros ONU sont restreints dès les tunnels de catégorie C" },
  { key: "8", label: "Matières corrosives", examples: "acide sulfurique (UN 1830), soude caustique, acide chlorhydrique", tunnelCategories: ["C", "D", "E"], tunnelNote: "l'acide sulfurique (UN 1830) a le code tunnel E : tunnels de catégorie E interdits ; certains corrosifs très toxiques (groupe d'emballage I) sont restreints dès les catégories C ou D" },
  { key: "9", label: "Matières et objets dangereux divers", examples: "batteries au lithium (UN 3480/3481), matières dangereuses pour l'environnement", tunnelCategories: ["D", "E"], tunnelNote: "les batteries au lithium (UN 3480/3481) ont le code tunnel E : tunnels de catégorie E interdits en régime ADR complet, hors exemptions de quantité" },
];

export function adrClassInfo(key: string): AdrClassInfo {
  return ADR_CLASSES.find((c) => c.key === key) || (ADR_CLASSES[2] as AdrClassInfo);
}

/** Profil normalisé : classe ADR ramenée à 1-9 (défaut classe 3 GNR). */
export function normalizeProfile(p: VehicleProfile): VehicleProfile {
  if (!p.hazmat) return { ...p, adrClass: adrClassInfo(p.adrClass).key };
  const info = adrClassInfo(p.adrClass);
  return { ...p, adrClass: info.key, product: p.product || (info.key === "3" ? "GNR" : info.examples.split(",")[0] as string) };
}

function adrShort(p: VehicleProfile): string {
  const info = adrClassInfo(p.adrClass);
  return "ADR classe " + info.key + " (" + info.label.toLowerCase() + ")";
}

function chargement(p: VehicleProfile): string {
  return (p.product || "chargement") + " — " + adrShort(p);
}

/** Catégories de tunnels interdites à coup sûr / possiblement pour ce
 * chargement. Le code de restriction en tunnels dépend du n° ONU :
 * on ne tranche que pour les produits connus (GNR, lithium, acide
 * sulfurique…), sinon on signale les catégories possibles de la classe. */
function tunnelRestriction(p: VehicleProfile): { forbidden: string[]; possible: string[]; codeNote: string } {
  const product = normalizeText(p.product);
  const known: { match: RegExp; forbidden: string[]; codeNote: string }[] = [
    { match: /lithium|3480|3481|3090|3091/, forbidden: ["E"], codeNote: "code de restriction en tunnels E (batteries au lithium UN 3480/3481)" },
    { match: /gnr|gazole|diesel|1202|essence|1203|fioul/, forbidden: ["D", "E"], codeNote: "code de restriction en tunnels D/E (GNR UN 1202, en citerne)" },
    { match: /acide sulfurique|1830/, forbidden: ["E"], codeNote: "code de restriction en tunnels E (acide sulfurique UN 1830)" },
    { match: /ammoniac|1005/, forbidden: ["C", "D", "E"], codeNote: "code de restriction en tunnels C/D (ammoniac UN 1005, en citerne)" },
    { match: /propane|butane|gpl|1965/, forbidden: ["B", "D", "E"], codeNote: "code de restriction en tunnels B/D (GPL UN 1965, en citerne)" },
  ];
  for (const k of known) {
    if (k.match.test(product)) return { forbidden: k.forbidden, possible: [], codeNote: k.codeNote };
  }
  const info = adrClassInfo(p.adrClass);
  return {
    forbidden: ["E"],
    possible: info.tunnelCategories.filter((c) => c !== "E"),
    codeNote:
      "le code de restriction en tunnels de ton document de transport fait foi (il dépend du n° ONU, pas seulement de la classe " +
      info.key + ")",
  };
}

export type AlertSeverity = "red" | "orange" | "green";

export interface RouteAlert {
  sev: AlertSeverity;
  kind: string;
  title: string;
  where: string;
  road: string;
  limit: number | null;
  derogation: boolean;
  travelled: boolean;
  distM: number;
  cumKm: number;
  lat: number;
  lng: number;
  source: string;
  link: string | null;
  lines: [string, string][];
}

export interface RouteStop {
  type: "rest_area" | "fuel";
  /** Libellé affiché : « Aire de repos », « Aire de services » ou « Station-service ». */
  label: string;
  name: string | null;
  /** Position le long de l'itinéraire, en km depuis le départ. */
  cumKm: number;
  /** Écart latéral à l'itinéraire, en mètres. */
  distM: number;
  lat: number;
  lng: number;
}

export interface LegResult {
  fromLabel: string;
  toLabel: string;
  status: "ok" | "difficult" | "vl" | "blocked" | "error";
  vehicleName: string;
  distanceKm: number | null;
  durationSec: number | null;
  gapM: number | null;
  reason: string;
  points: [number, number][];
  maneuvers: { instruction: string; lengthKm: number; timeSec: number }[];
}

export interface SourcesInfo {
  osm: { chunks: number; failedChunks: number; error: boolean; anchors: number; radiusM: number; routeKm: number };
  dataGouv: {
    departments: string[];
    catalogError: boolean;
    datasets: { title: string; org: string; page: string | null; status: string; features: number; near: number }[];
  };
  dialog: {
    /** ok : flux lu ; loading : premier chargement en cours ; error : flux injoignable et aucun cache. */
    status: "ok" | "loading" | "error";
    /** restrictions de tonnage poids lourds lues dans le flux national. */
    regulations: number;
    /** restrictions dont la géométrie est près du trajet. */
    near: number;
    /** date de publication du flux DiaLog. */
    updatedAt: string | null;
  };
  checkedAt: string;
}

export interface RouteComputation {
  verdict: "ok" | "difficult" | "vl" | "blocked" | "verify" | "error";
  verdictTitle: string;
  verdictLines: string[];
  recommendedVehicle: { name: string; specs: string; use: string } | null;
  totalDistanceKm: number | null;
  totalDurationSec: number | null;
  legs: LegResult[];
  alerts: RouteAlert[];
  /** Aires de repos et stations-service près de l'itinéraire, triées par
   * distance sur le trajet. Un bonus : vide si la recherche n'a rien
   * donné ou n'a pas répondu à temps. */
  stops: RouteStop[];
  derogationLines: string[];
  adrReminder: { title: string; lines: [string, string][] } | null;
  sources: SourcesInfo;
  errorMessage: string | null;
}

// ---------- utilitaires ----------

export function fmtNum(n: number, d: number): string {
  return n.toFixed(d).replace(".", ",");
}
export function fmtT(t: number): string {
  return fmtNum(t, t % 1 ? 1 : 0) + " t";
}
function fmtM(n: number): string {
  return fmtNum(n, 2).replace(/,00$/, "") + " m";
}

type Pt = [number, number];

function distMeters(a: Pt, b: Pt): number {
  const dLat = (a[0] - b[0]) * 111320;
  const dLng = (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

function samplePoints(points: Pt[], maxCount: number, minGapM: number): Pt[] {
  if (!points.length) return [];
  const first = points[0] as Pt;
  const out: Pt[] = [first];
  let last = first;
  for (let i = 1; i < points.length; i++) {
    const p = points[i] as Pt;
    if (distMeters(p, last) >= minGapM) {
      out.push(p);
      last = p;
    }
  }
  const tail = points[points.length - 1] as Pt;
  if (out[out.length - 1] !== tail) out.push(tail);
  if (out.length > maxCount) {
    const step = out.length / maxCount;
    const reduced: Pt[] = [];
    for (let j = 0; j < maxCount; j++) reduced.push(out[Math.floor(j * step)] as Pt);
    return reduced;
  }
  return out;
}

function parseLimit(v: unknown): number | null {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(",", ".").replace(/[^0-9.]/g, ""));
  return Number.isNaN(n) ? null : n;
}

function parseWeightValue(v: unknown): number | null {
  if (v == null) return null;
  const m = String(v).replace(",", ".").match(/([0-9]+(?:\.[0-9]+)?)/);
  if (!m || !m[1]) return null;
  const n = parseFloat(m[1]);
  return Number.isNaN(n) || n <= 0 || n > 80 ? null : n;
}

function normalizeText(s: string): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function fetchWithTimeout(url: string, opts: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonTimeout(url: string, ms: number): Promise<unknown> {
  const r = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, ms);
  if (!r.ok) throw new Error("http " + r.status);
  return r.json();
}

// ---------- recherche d'adresses ----------

export interface PlaceSuggestion {
  label: string;
  context: string;
  postcode: string;
  lat: number;
  lng: number;
}

async function banQuery(q: string, limit: number, postcode?: string): Promise<(PlaceSuggestion & { score: number })[]> {
  const url =
    "https://data.geopf.fr/geocodage/search/?autocomplete=1&limit=" + limit +
    (postcode ? "&postcode=" + postcode : "") +
    "&q=" + encodeURIComponent(q);
  const data = (await fetchJsonTimeout(url, 6000)) as {
    features?: { properties?: Record<string, unknown>; geometry?: { coordinates?: number[] } }[];
  };
  return (data.features || [])
    .map((f) => {
      const p = f.properties || {};
      const c = f.geometry?.coordinates || [];
      return {
        label: String(p.label || p.name || q),
        context: String(p.context || ""),
        postcode: String(p.postcode || ""),
        score: typeof p.score === "number" ? p.score : 0,
        lng: c[0] as number,
        lat: c[1] as number,
      };
    })
    .filter((p) => typeof p.lat === "number" && typeof p.lng === "number");
}

async function searchBan(q: string, limit: number): Promise<PlaceSuggestion[]> {
  // Recherche nationale + filtrée par code postal si un code postal est
  // tapé (« rue Roquepertuse 13127 » → Vitrolles, sans taper la ville).
  const m = q.match(/\b(\d{5})\b/);
  const fetchLimit = Math.max(limit, 10);
  const jobs: Promise<(PlaceSuggestion & { score: number })[]>[] = [banQuery(q, fetchLimit)];
  if (m && m[1]) {
    const rest = q.replace(m[0], " ").replace(/\s+/g, " ").trim();
    if (rest.length >= 3) jobs.push(banQuery(rest, fetchLimit, m[1]));
  }
  const lists = await Promise.all(jobs.map((j) => j.catch(() => null)));
  const ok = lists.filter((l): l is NonNullable<typeof l> => l !== null);
  if (!ok.length) throw new Error("ban unavailable");
  const byKey = new Map<string, PlaceSuggestion & { score: number }>();
  const rows: (PlaceSuggestion & { score: number })[] = [];
  for (const list of ok) {
    for (const row of list) {
      const key = row.label.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        if (row.score > existing.score) existing.score = row.score;
        continue;
      }
      byKey.set(key, row);
      rows.push(row);
    }
  }
  let named = rows.filter((r) => !/^voie sans nom/i.test(r.label));
  if (named.length < 4) named = rows;
  named.sort((a, b) => {
    const am = m && a.postcode === m[1] ? 0 : 1;
    const bm = m && b.postcode === m[1] ? 0 : 1;
    return am - bm || b.score - a.score;
  });
  return named.slice(0, limit).map(({ label, context, postcode, lat, lng }) => ({ label, context, postcode, lat, lng }));
}

async function searchNominatim(q: string, limit: number): Promise<PlaceSuggestion[]> {
  const url =
    "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=" + limit +
    "&countrycodes=fr&accept-language=fr&q=" + encodeURIComponent(q);
  const rows = (await fetchJsonTimeout(url, 6000)) as { display_name: string; lat: string; lon: string }[];
  return rows.map((row) => ({
    label: row.display_name,
    context: row.display_name.split(",").slice(1, 4).join(",").trim(),
    postcode: "",
    lat: parseFloat(row.lat),
    lng: parseFloat(row.lon),
  }));
}

export async function searchPlaces(q: string, limit: number): Promise<PlaceSuggestion[]> {
  // API Adresse et Nominatim EN PARALLÈLE, première réponse non vide
  // gagnante : enchaînés, leurs timeouts s'additionnaient et la
  // recherche paraissait morte sur le lien public. Si les deux
  // échouent, l'erreur remonte pour le message + « Réessayer ».
  type Outcome = { rows: PlaceSuggestion[]; ok: boolean };
  const wrap = (p: Promise<PlaceSuggestion[]>): Promise<Outcome> =>
    p.then((rows) => ({ rows, ok: true })).catch(() => ({ rows: [], ok: false }));
  const ban = wrap(searchBan(q, limit));
  const nominatim = wrap(searchNominatim(q, limit));
  return new Promise<PlaceSuggestion[]>((resolve, reject) => {
    let settled = 0;
    let anyOk = false;
    let banSettled = false;
    let fallbackRows: PlaceSuggestion[] = [];
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (graceTimer) clearTimeout(graceTimer);
      if (fallbackRows.length) resolve(fallbackRows);
      else if (anyOk) resolve([]);
      else reject(new Error("services d'adresses injoignables"));
    };
    void ban.then((o) => {
      settled++;
      banSettled = true;
      if (o.ok) anyOk = true;
      // L'API Adresse donne les libellés propres (rue + code postal +
      // ville) : elle gagne dès qu'elle répond non vide.
      if (o.rows.length) {
        if (graceTimer) clearTimeout(graceTimer);
        resolve(o.rows);
        return;
      }
      if (settled >= 2) finish();
    });
    void nominatim.then((o) => {
      settled++;
      if (o.ok) anyOk = true;
      if (o.rows.length) fallbackRows = o.rows;
      if (banSettled) {
        finish();
        return;
      }
      // Nominatim a répondu en premier : courte grâce (1,5 s) pour
      // laisser l'API Adresse donner ses libellés, sans retomber dans
      // l'attente enchaînée d'avant.
      if (fallbackRows.length && !graceTimer) {
        graceTimer = setTimeout(finish, 1500);
      }
    });
  });
}

// ---------- itinéraire Valhalla ----------

interface ValhallaLeg {
  shape: string;
  summary: { length: number; time: number };
  maneuvers?: {
    instruction?: string;
    verbal_pre_transition_instruction?: string;
    street_names?: string[];
    length?: number;
    time?: number;
  }[];
}

class RouteError extends Error {
  code: "no-route" | "service";
  constructor(message: string, code: "no-route" | "service") {
    super(message);
    this.code = code;
  }
}

function decodeShape(str: string): Pt[] {
  // Polyline encodée précision 6 (Valhalla).
  const points: Pt[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < str.length) {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0;
    shift = 0;
    do {
      byte = str.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push([lat / 1e6, lng / 1e6]);
  }
  return points;
}

interface RouteAttempt {
  leg: ValhallaLeg;
  points: Pt[];
  gapM: number;
}

async function requestRoute(
  from: Place,
  to: Place,
  vehicle: VehicleProfile,
  avoidTolls: boolean,
  avoidHighways: boolean,
  attempt = 1,
): Promise<RouteAttempt> {
  const locations = [
    { lat: from.lat, lon: from.lng },
    { lat: to.lat, lon: to.lng },
  ];
  const directions = { units: "kilometers", language: "fr-FR" };
  const body = vehicle.auto
    ? {
        locations,
        costing: "auto",
        costing_options: { auto: { use_highways: avoidHighways ? 0 : 1, use_tolls: avoidTolls ? 0 : 0.5 } },
        directions_options: directions,
      }
    : {
        locations,
        costing: "truck",
        costing_options: {
          truck: {
            height: vehicle.height,
            width: vehicle.width,
            length: vehicle.length,
            weight: vehicle.weight,
            axle_load: vehicle.axle,
            axle_count: vehicle.axles,
            hazmat: vehicle.hazmat,
            use_highways: avoidHighways ? 0 : 1,
            use_tolls: avoidTolls ? 0 : 0.5,
          },
        },
        directions_options: directions,
      };
  let r: Response;
  try {
    r = await fetchWithTimeout(
      "https://valhalla1.openstreetmap.de/route",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      45000,
    );
  } catch (e) {
    if (attempt < 2) return requestRoute(from, to, vehicle, avoidTolls, avoidHighways, attempt + 1);
    throw new RouteError("Le calculateur d'itinéraire ne répond pas.", "service");
  }
  const data = (await r.json().catch(() => null)) as {
    trip?: { legs?: ValhallaLeg[] };
    error_code?: number;
  } | null;
  const leg = data?.trip?.legs?.[0];
  if (r.ok && leg) {
    const points = decodeShape(leg.shape);
    const end = points[points.length - 1];
    const gapM = end ? distMeters(end, [to.lat, to.lng]) : Infinity;
    return { leg, points, gapM };
  }
  if (r.status >= 500 && attempt < 2) {
    return requestRoute(from, to, vehicle, avoidTolls, avoidHighways, attempt + 1);
  }
  const noRoute = r.status === 400 || [442, 443, 444].includes(data?.error_code ?? 0);
  throw new RouteError(
    noRoute
      ? "Aucun itinéraire poids lourd trouvé entre ces deux points avec ce profil."
      : "Le calculateur d'itinéraire a renvoyé une erreur.",
    noRoute ? "no-route" : "service",
  );
}

const MAX_REACH_GAP_M = 1000;

interface LegComputation {
  result: LegResult;
  rawPoints: Pt[];
  usedVehicle: VehicleProfile;
}

function toLegResult(
  from: Place,
  to: Place,
  status: LegResult["status"],
  vehicleName: string,
  attempt: RouteAttempt | null,
  reason: string,
): LegResult {
  return {
    fromLabel: from.label,
    toLabel: to.label,
    status,
    vehicleName,
    distanceKm: attempt ? attempt.leg.summary.length : null,
    durationSec: attempt ? attempt.leg.summary.time : null,
    gapM: attempt ? Math.round(attempt.gapM) : null,
    reason,
    points: attempt ? samplePoints(attempt.points, 500, 60) : [],
    maneuvers: attempt
      ? (attempt.leg.maneuvers || []).slice(0, 200).map((m) => ({
          instruction:
            m.instruction ||
            m.verbal_pre_transition_instruction ||
            (m.street_names && m.street_names.length
              ? "Continue sur " + m.street_names.join(" / ") + "."
              : "Continue sur l'itinéraire."),
          lengthKm: m.length || 0,
          timeSec: m.time || 0,
        }))
      : [],
  };
}

async function computeLeg(
  from: Place,
  to: Place,
  profile: VehicleProfile,
  avoidTolls: boolean,
  avoidHighways: boolean,
): Promise<LegComputation> {
  try {
    const attempt = await requestRoute(from, to, profile, avoidTolls, avoidHighways);
    if (attempt.gapM <= MAX_REACH_GAP_M) {
      return {
        result: toLegResult(from, to, "ok", profile.name, attempt, ""),
        rawPoints: attempt.points,
        usedVehicle: profile,
      };
    }
    // L'itinéraire s'arrête loin du point visé : le véhicule n'atteint
    // pas la destination, on descend la cascade.
    return cascadeLeg(from, to, profile, avoidTolls, avoidHighways, attempt.gapM);
  } catch (e) {
    if (e instanceof RouteError && e.code === "no-route") {
      return cascadeLeg(from, to, profile, avoidTolls, avoidHighways, null);
    }
    throw e;
  }
}

async function cascadeLeg(
  from: Place,
  to: Place,
  profile: VehicleProfile,
  avoidTolls: boolean,
  avoidHighways: boolean,
  gapM: number | null,
): Promise<LegComputation> {
  const smaller = CASCADE_VEHICLES.filter((v) => v.weight < profile.weight);
  for (const v of smaller) {
    const vehicle: VehicleProfile = {
      name: v.name,
      weight: v.weight,
      height: v.height,
      width: v.width,
      length: v.length,
      axle: v.axle,
      axles: v.axles,
      hazmat: v.auto ? false : profile.hazmat,
      adrClass: profile.adrClass,
      product: profile.product,
      auto: v.auto,
    };
    try {
      const attempt = await requestRoute(from, to, vehicle, avoidTolls, avoidHighways);
      if (attempt.gapM > MAX_REACH_GAP_M) continue;
      const status = v.auto ? "vl" : "difficult";
      const reason =
        gapM != null
          ? `L'itinéraire du ${fmtT(profile.weight)} s'arrête à environ ${fmtNum(gapM / 1000, 1)} km du point visé : il n'atteint pas la destination.`
          : `Aucun itinéraire ne fait passer le ${fmtT(profile.weight)} jusqu'à destination (tonnage, gabarit ou interdictions).`;
      return {
        result: toLegResult(from, to, status, v.name, attempt, reason),
        rawPoints: attempt.points,
        usedVehicle: vehicle,
      };
    } catch (e) {
      if (e instanceof RouteError && e.code === "no-route") continue;
      throw e;
    }
  }
  return {
    result: toLegResult(
      from,
      to,
      "blocked",
      profile.name,
      null,
      gapM != null
        ? `Même en voiture, l'itinéraire s'arrête à environ ${fmtNum(gapM / 1000, 1)} km du point visé.`
        : "Aucun véhicule, même une voiture, ne peut atteindre ce point par la route d'après les données de la carte.",
    ),
    rawPoints: [],
    usedVehicle: profile,
  };
}

// ---------- relation géométrique tronçon / itinéraire ----------

interface RouteContext {
  points: Pt[];
  sample: Pt[];
  cum: number[];
  totalKm: number;
  bbox: { minLat: number; maxLat: number; minLng: number; maxLng: number };
  cosLat: number;
}

function routeContext(points: Pt[]): RouteContext {
  const sample = samplePoints(points, 1400, 90);
  const cum = [0];
  let total = 0;
  for (let i = 1; i < sample.length; i++) {
    total += distMeters(sample[i] as Pt, sample[i - 1] as Pt);
    cum.push(total / 1000);
  }
  const bbox = { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 };
  for (const pt of points) {
    bbox.minLat = Math.min(bbox.minLat, pt[0]);
    bbox.maxLat = Math.max(bbox.maxLat, pt[0]);
    bbox.minLng = Math.min(bbox.minLng, pt[1]);
    bbox.maxLng = Math.max(bbox.maxLng, pt[1]);
  }
  return {
    points,
    sample,
    cum,
    totalKm: total / 1000,
    bbox,
    cosLat: Math.cos(((points[0] as Pt)[0] * Math.PI) / 180),
  };
}

function fastDist(ctx: RouteContext, a: Pt, b: Pt): number {
  const dLat = (a[0] - b[0]) * 111320;
  const dLng = (a[1] - b[1]) * 111320 * ctx.cosLat;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

function nearestOnRoute(ctx: RouteContext, pt: Pt): { dist: number; idx: number; cumKm: number } {
  let best = 1e12;
  let bestIdx = 0;
  for (let i = 0; i < ctx.sample.length; i++) {
    const d = fastDist(ctx, pt, ctx.sample[i] as Pt);
    if (d < best) {
      best = d;
      bestIdx = i;
    }
  }
  return { dist: best, idx: bestIdx, cumKm: ctx.cum[bestIdx] || 0 };
}

function interpolatePoints(pts: Pt[], stepM: number, maxPts: number): { pts: Pt[]; step: number; length: number } {
  if (pts.length < 2) return { pts: pts.slice(), step: 0, length: 0 };
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = distMeters(pts[i] as Pt, pts[i - 1] as Pt);
    segs.push(d);
    total += d;
  }
  let step = stepM;
  if (total / step > maxPts) step = total / maxPts;
  const out: Pt[] = [pts[0] as Pt];
  let target = step;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = segs[i - 1] as number;
    while (acc + seg >= target && seg > 0) {
      const f = (target - acc) / seg;
      const a = pts[i - 1] as Pt;
      const b = pts[i] as Pt;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      target += step;
    }
    acc += seg;
  }
  out.push(pts[pts.length - 1] as Pt);
  return { pts: out, step, length: total };
}

interface Relation {
  dist: number;
  idx: number;
  cumKm: number;
  lat: number;
  lng: number;
  travelled: boolean;
  overlapM: number;
  overlapRatio: number;
}

/** Un tronçon est « traversé » quand l'itinéraire le recouvre sur une
 * longueur réelle, dans le même sens — pas quand une rue limitée croise
 * simplement le trajet. C'est ce qui distingue « Dérogation nécessaire
 * ici » d'une limitation voisine que l'itinéraire évite. */
function geometryRelation(ctx: RouteContext, geomPts: Pt[], threshold: number, oneway: boolean): Relation | null {
  if (!geomPts.length) return null;
  const interp = interpolatePoints(geomPts, 40, 60);
  const sampled = interp.pts;
  let best = 1e12;
  let bestPt = sampled[0] as Pt;
  let bestIdx = 0;
  let bestCum = 0;
  let overlap = 0;
  for (const pt of sampled) {
    const near = nearestOnRoute(ctx, pt);
    if (near.dist < best) {
      best = near.dist;
      bestPt = pt;
      bestIdx = near.idx;
      bestCum = near.cumKm;
    }
    if (near.dist <= threshold) overlap++;
  }
  const overlapM = overlap * (interp.step || 40);
  let travelled = false;
  if (best <= threshold) {
    if (overlapM >= 120) travelled = true;
    else if (interp.length > 0 && interp.length <= 180 && sampled.length >= 2 && overlap >= Math.ceil(sampled.length * 0.75)) travelled = true;
  }
  if (travelled && interp.length > 80 && geomPts.length >= 2) {
    let gi = 0;
    let gd = 1e12;
    geomPts.forEach((pt, i) => {
      const d = fastDist(ctx, pt, bestPt);
      if (d < gd) {
        gd = d;
        gi = i;
      }
    });
    const g0 = geomPts[Math.max(0, gi - 1)] as Pt;
    const g1 = geomPts[Math.min(geomPts.length - 1, gi + 1)] as Pt;
    const r0 = ctx.sample[Math.max(0, bestIdx - 2)] as Pt;
    const r1 = ctx.sample[Math.min(ctx.sample.length - 1, bestIdx + 2)] as Pt;
    const gv: Pt = [g1[0] - g0[0], (g1[1] - g0[1]) * ctx.cosLat];
    const rv: Pt = [r1[0] - r0[0], (r1[1] - r0[1]) * ctx.cosLat];
    const gl = Math.sqrt(gv[0] * gv[0] + gv[1] * gv[1]);
    const rl = Math.sqrt(rv[0] * rv[0] + rv[1] * rv[1]);
    if (gl > 0 && rl > 0) {
      const cos = (gv[0] * rv[0] + gv[1] * rv[1]) / (gl * rl);
      if (oneway ? cos < 0.5 : Math.abs(cos) < 0.5) travelled = false;
    }
  }
  return {
    dist: best,
    idx: bestIdx,
    cumKm: bestCum,
    lat: bestPt[0],
    lng: bestPt[1],
    travelled,
    overlapM,
    overlapRatio: sampled.length ? overlap / sampled.length : 0,
  };
}

function weightLimitFromTags(tags: Record<string, string>): { limit: number; tag: string; raw: string } | null {
  const keys = ["maxweight", "maxweight:hgv", "maxweightrating", "maxweightrating:hgv", "maxweight:conditional"];
  let best: { limit: number; tag: string; raw: string } | null = null;
  for (const k of keys) {
    if (tags[k] == null) continue;
    const v = parseWeightValue(tags[k]);
    if (v != null && (!best || v < best.limit)) best = { limit: v, tag: k, raw: String(tags[k]) };
  }
  return best;
}

/** Normalise un nom de rue pour la comparaison : minuscules, sans accents,
 *  sans ponctuation ni articles (« du », « de », « le »…) — « Boulevard du
 *  Général Leclerc » et « Boulevard Général Leclerc » sont la même rue. */
function normalizeStreetName(s: string): string {
  return (" " + s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "") + " ")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+(du|de|des|le|la|les|au|aux)\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNearTargetStreet(
  b: { road: string; dist: number; distTargets: number[] },
  targets: Place[],
): boolean {
  for (let i = 0; i < targets.length; i++) {
    const distT = b.distTargets[i];
    if (distT == null) continue;
    // Une limitation à moins de 200 m du point de livraison est sur la
    // rue de livraison (ou son accès immédiat), même si le libellé de
    // l'adresse ne porte pas le nom de la rue.
    if (distT <= 200) return true;
    const road = normalizeStreetName((b.road || "").replace(/\s*\(.*\)$/, ""));
    const label = normalizeStreetName((targets[i] as Place).label);
    const sameStreet = road.length > 3 && label.indexOf(road) >= 0;
    if ((sameStreet && distT <= 700) || (distT <= 400 && b.dist <= 60)) return true;
  }
  return false;
}

// ---------- construction des alertes ----------

interface AlertDraft extends Omit<RouteAlert, "where"> {
  distTargets: number[];
}

function buildWeightAlert(
  mw: number,
  road: string,
  rel: Relation,
  distTargets: number[],
  targets: Place[],
  p: VehicleProfile,
  originalWeight: number,
  sourceLine: string,
  link: string | null,
  source: string,
): AlertDraft | null {
  const ptac = /maxweightrating/.test(sourceLine) ? " de PTAC" : "";
  const probe = { road, dist: rel.dist, distTargets };
  const derog = mw < originalWeight && (rel.travelled || isNearTargetStreet(probe, targets));
  const action = rel.travelled
    ? "ton itinéraire doit passer par ce tronçon : sans dérogation, ne t'y engage pas avec le " + fmtT(originalWeight) + "."
    : rel.dist <= 70
      ? "cette limitation est sur ton itinéraire ou juste à côté : vérifie la signalisation avant de t'engager, et ne passe pas si le panneau confirme l'interdiction."
      : "elle est à environ " +
        (rel.dist < 1000 ? Math.round(rel.dist / 50) * 50 + " m" : fmtNum(rel.dist / 1000, 1) + " km") +
        " de ton itinéraire, qui l'évite déjà : ne l'emprunte pas en raccourci.";
  const base = {
    kind: "weight",
    road,
    limit: mw,
    travelled: rel.travelled,
    distM: Math.round(rel.dist),
    cumKm: Math.round(rel.cumKm * 10) / 10,
    lat: rel.lat,
    lng: rel.lng,
    source,
    link,
    distTargets,
  };
  if (mw < originalWeight) {
    const lines: [string, string][] = [
      ["Interdit à", "tout véhicule de plus de " + fmtT(mw) + ptac + " (limitation à " + fmtT(mw) + ptac + " sur " + road + ")."],
      [
        "Pour ton camion",
        "il pèse " + fmtT(originalWeight) + ", soit " + fmtT(originalWeight - mw) + " de trop : passage interdit sans dérogation." +
          (p.weight < originalWeight && mw >= p.weight
            ? " Le véhicule conseillé (" + fmtT(p.weight) + ") passe sous cette limite."
            : ""),
      ],
    ];
    if (derog) {
      lines.push([
        "Dérogation nécessaire ici",
        "ton " + fmtT(originalWeight) + " ne peut passer par " + road + " (limitée à " + fmtT(mw) +
          ") qu'avec une dérogation de tonnage. La demande est à faire par les utilisateurs ; l'appli signale seulement l'endroit précis et la limite.",
      ]);
    }
    lines.push(["Ce que fait l'itinéraire", action], ["Source", sourceLine]);
    return {
      ...base,
      sev: "red",
      derogation: derog,
      title: derog
        ? "Dérogation nécessaire ici : limitation à " + fmtT(mw) + ptac + " sur " + road
        : "Limitation à " + fmtT(mw) + ptac + " sur " + road + " — interdit à ton " + fmtT(originalWeight),
      lines,
    };
  }
  if (mw < p.weight + 3) {
    return {
      ...base,
      sev: "orange",
      derogation: false,
      title: "Limitation à " + fmtT(mw) + " sur " + road + " : proche du poids de ton camion",
      lines: [
        ["Limite affichée", fmtT(mw) + " maximum sur " + road + "."],
        ["Pour ton camion", "il pèse " + fmtT(p.weight) + " : vérifie ta charge réelle avant de passer."],
        ["Ce que fait l'itinéraire", action],
        ["Source", sourceLine],
      ],
    };
  }
  if (rel.travelled) {
    return {
      ...base,
      sev: "green",
      derogation: false,
      title: "Limitation à " + fmtT(mw) + " sur " + road + " : ton camion passe",
      lines: [
        ["Limite affichée", fmtT(mw) + " maximum sur " + road + ", un tronçon de ton itinéraire."],
        ["Pour ton camion", "il pèse " + fmtT(p.weight) + " : il passe sous cette limite."],
        ["Source", sourceLine],
      ],
    };
  }
  return null;
}

interface OsmElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

function buildOsmAlerts(
  elements: OsmElement[],
  p: VehicleProfile,
  ctx: RouteContext,
  targets: Place[],
  originalWeight: number,
  advised: boolean,
): AlertDraft[] {
  const sujet = advised ? "le véhicule conseillé" : "ton camion";
  const aSujet = advised ? "au véhicule conseillé" : "à ton camion";
  const seenEl = new Set<string>();
  const seen = new Set<string>();
  const alerts: AlertDraft[] = [];
  for (const el of elements) {
    const elKey = (el.type || "way") + "/" + el.id;
    if (seenEl.has(elKey)) continue;
    seenEl.add(elKey);
    let geomPts: Pt[] | null = null;
    if (el.geometry && el.geometry.length) geomPts = el.geometry.map((pt) => [pt.lat, pt.lon] as Pt);
    else if (el.lat != null && el.lon != null) geomPts = [[el.lat, el.lon]];
    else if (el.center) geomPts = [[el.center.lat, el.center.lon]];
    if (!geomPts) continue;
    const tags = el.tags || {};
    const rel = geometryRelation(ctx, geomPts, 25, tags.oneway === "yes");
    if (!rel || rel.dist > 1600) continue;
    if (tags.tunnel && tags.tunnel !== "no" && rel.travelled && !(rel.dist <= 12 && rel.overlapRatio >= 0.8)) {
      rel.travelled = false;
    }
    let road = tags.name || tags.ref || "Route sans nom renseigné dans OpenStreetMap";
    const highwayType = tags.highway || "";
    const nearTarget = targets.some((t) => distMeters([rel.lat, rel.lng], [t.lat, t.lng]) <= 400);
    if (
      !rel.travelled &&
      !nearTarget &&
      (tags.amenity === "parking" ||
        tags.parking ||
        ["service", "footway", "path", "pedestrian", "cycleway", "steps", "bridleway", "corridor", "platform", "track"].includes(highwayType))
    ) {
      continue;
    }
    if (tags.name && tags.ref && tags.name.indexOf(tags.ref) < 0) road += " (" + tags.ref + ")";
    const ouvrage = tags.tunnel && tags.tunnel !== "no" ? "Tunnel" : tags.bridge && tags.bridge !== "no" ? "Pont" : "Route";
    const distTargets = targets.map((t) => distMeters([rel.lat, rel.lng], [t.lat, t.lng]));
    const action = rel.travelled
      ? "cette restriction est sur un tronçon de ton itinéraire : vérifie la signalisation avant de t'engager, et ne passe pas si le panneau confirme l'interdiction."
      : rel.dist <= 70
        ? "cette restriction est sur ton itinéraire ou juste à côté : vérifie la signalisation avant de t'engager, et ne passe pas si le panneau confirme l'interdiction."
        : "elle est à environ " +
          (rel.dist < 1000 ? Math.round(rel.dist / 50) * 50 + " m" : fmtNum(rel.dist / 1000, 1) + " km") +
          " de ton itinéraire, qui l'évite déjà : ne l'emprunte pas en raccourci.";
    const items: AlertDraft[] = [];
    const base = {
      road,
      travelled: rel.travelled,
      distM: Math.round(rel.dist),
      cumKm: Math.round(rel.cumKm * 10) / 10,
      lat: rel.lat,
      lng: rel.lng,
      source: "osm",
      link: null as string | null,
      distTargets,
    };
    const gabarit = (valeur: number, limite: number | null, quoi: string, mesure: string, kind: string) => {
      if (limite == null) return;
      const ecart = valeur - limite;
      if (ecart > 0) {
        items.push({
          ...base,
          sev: "red",
          kind,
          limit: limite,
          derogation: false,
          title: ouvrage + " interdit " + aSujet + " : " + quoi + " limitée à " + fmtM(limite) + " sur " + road,
          lines: [
            ["Interdit à", "tout véhicule de plus de " + fmtM(limite) + " de " + quoi + "."],
            ["Pour " + sujet, "il " + mesure + " " + fmtM(valeur) + ", soit " + fmtM(ecart) + " de trop : passage impossible."],
            ["Ce que fait l'itinéraire", action],
            ["Source", "OpenStreetMap"],
          ],
        });
      } else if (ecart > -0.3) {
        items.push({
          ...base,
          sev: "orange",
          kind,
          limit: limite,
          derogation: false,
          title: quoi.charAt(0).toUpperCase() + quoi.slice(1) + " limitée à " + fmtM(limite) + " sur " + road + " : ça passe, mais juste",
          lines: [
            ["Limite affichée", fmtM(limite) + " de " + quoi + " maximum."],
            ["Pour " + sujet, "il " + mesure + " " + fmtM(valeur) + " : marge de seulement " + fmtM(-ecart) + ", avance au pas et vérifie le panneau."],
            ["Ce que fait l'itinéraire", action],
            ["Source", "OpenStreetMap"],
          ],
        });
      }
    };
    gabarit(p.height, parseLimit(tags.maxheight), "hauteur", "fait", "height");
    gabarit(p.width, parseLimit(tags.maxwidth), "largeur", "fait", "width");
    gabarit(p.length, parseLimit(tags.maxlength), "longueur", "fait", "length");
    const wl = weightLimitFromTags(tags);
    if (wl) {
      const wAlert = buildWeightAlert(
        wl.limit, road, rel, distTargets, targets, p, originalWeight,
        "OpenStreetMap — tag " + wl.tag + " = " + wl.raw + " sur ce tronçon", null, "osm",
      );
      if (wAlert) items.push(wAlert);
    }
    const ma = parseLimit(tags.maxaxleload);
    if (ma != null && ma < p.axle) {
      items.push({
        ...base,
        sev: "red",
        kind: "axle",
        limit: ma,
        derogation: false,
        title: ouvrage + " interdit " + aSujet + " : charge par essieu limitée à " + fmtT(ma) + " sur " + road,
        lines: [
          ["Interdit à", "tout véhicule dont un essieu dépasse " + fmtT(ma) + "."],
          ["Pour " + sujet, "ton essieu le plus chargé est réglé à " + fmtT(p.axle) + " : passage interdit."],
          ["Ce que fait l'itinéraire", action],
          ["Source", "OpenStreetMap — tag maxaxleload"],
        ],
      });
    }
    let hgvCond: number | null = null;
    if (tags["hgv:conditional"]) {
      const cm = String(tags["hgv:conditional"]).match(/no\s*@\s*\(?\s*weight\s*>\s*([0-9]+(?:[.,][0-9]+)?)/i);
      if (cm && cm[1]) hgvCond = parseWeightValue(cm[1]);
    }
    if (tags.hgv === "no" || (hgvCond != null && originalWeight > hgvCond)) {
      const probe = { road, dist: rel.dist, distTargets };
      const hgvDerog = rel.travelled || isNearTargetStreet(probe, targets);
      items.push({
        ...base,
        sev: "red",
        kind: "hgv",
        limit: hgvCond != null ? hgvCond : 3.5,
        derogation: hgvDerog,
        title: hgvDerog ? "Dérogation nécessaire ici : interdit aux poids lourds sur " + road : "Interdit aux poids lourds sur " + road,
        lines: [
          ["Interdit à", "tous les poids lourds" + (hgvCond != null ? " de plus de " + fmtT(hgvCond) : "") + ", donc à ton " + fmtT(originalWeight) + "."],
          ["Ce que fait l'itinéraire", action],
          ["Source", "OpenStreetMap — tag " + (tags.hgv === "no" ? "hgv = no" : "hgv:conditional = " + tags["hgv:conditional"])],
        ],
      });
    } else if (tags.hgv === "destination") {
      items.push({
        ...base,
        sev: "orange",
        kind: "hgv",
        limit: null,
        derogation: false,
        title: ouvrage + " interdit aux poids lourds, sauf desserte locale, sur " + road,
        lines: [
          ["Interdit à", "les poids lourds en transit ; seuls ceux qui livrent ou chargent sur place peuvent passer."],
          ["Pour " + sujet, "n'y passe que si ton client ou ton dépôt est dans cette rue."],
          ["Ce que fait l'itinéraire", action],
          ["Source", "OpenStreetMap — tag hgv = destination"],
        ],
      });
    }
    if (p.hazmat) {
      const info = adrClassInfo(p.adrClass);
      const classeSpecifique = tags["hazmat:" + info.key];
      // Panneau « explosifs / facilement inflammables » : concerne d'abord la classe 1.
      const explosif = info.key === "1" ? tags["hazmat:explosive"] : undefined;
      const probe = { road, dist: rel.dist, distTargets };
      const hazDerog = rel.travelled || isNearTargetStreet(probe, targets);
      const autorisationLine: [string, string] = [
        "Autorisation",
        "si tu dois livrer en passant par là, une autorisation de livraison en bonne et due forme est à demander par les utilisateurs ; l'appli signale seulement l'endroit précis et la classe concernée (" +
          chargement(p) + ").",
      ];
      if (classeSpecifique === "no" || explosif === "no" || tags.hazmat === "no") {
        const tagSource =
          classeSpecifique === "no"
            ? "hazmat:" + info.key + " = no"
            : explosif === "no"
              ? "hazmat:explosive = no"
              : "hazmat = no";
        items.push({
          ...base,
          sev: "red",
          kind: "hazmat",
          limit: null,
          derogation: hazDerog,
          title: hazDerog
            ? "Autorisation nécessaire ici : interdit aux matières dangereuses " + adrShort(p) + " sur " + road
            : "Interdit aux matières dangereuses " + adrShort(p) + " sur " + road,
          lines: [
            ["Interdit à", "le transport de matières dangereuses" + (classeSpecifique === "no" ? " de la classe " + info.key + " (" + info.label.toLowerCase() + ")" : " (toutes classes ADR)") + " — exactement ton chargement : " + chargement(p) + ". Exemples de cette classe : " + info.examples + "."],
            autorisationLine,
            ["Ce que fait l'itinéraire", action],
            ["Source", "OpenStreetMap — tag " + tagSource],
          ],
        });
      } else if (tags.hazmat === "destination" || classeSpecifique === "destination" || explosif === "destination") {
        items.push({
          ...base,
          sev: "orange",
          kind: "hazmat",
          limit: null,
          derogation: false,
          title: ouvrage + " interdit aux matières dangereuses " + adrShort(p) + ", sauf desserte locale, sur " + road,
          lines: [
            ["Interdit à", "le transit de matières dangereuses (" + adrShort(p) + " comprise) ; seule la livraison sur place est tolérée."],
            ["Pour " + sujet, "n'y passe avec ton " + (p.product || "chargement") + " que si tu livres dans cette rue."],
            ["Ce que fait l'itinéraire", action],
            ["Source", "OpenStreetMap — tag hazmat = destination"],
          ],
        });
      }
      // Restrictions de tunnels : dans OpenStreetMap, hazmat:B/C/D/E = no
      // marque un tunnel de catégorie B/C/D/E (le suffixe est le code de
      // restriction en tunnels, pas la classe ADR).
      const tunnel = tunnelRestriction(p);
      // Un tunnel de catégorie E est tagué hazmat:B/C/D/E=no, un tunnel
      // de catégorie C hazmat:B/C=no : la catégorie du tunnel est la
      // plus haute lettre interdite, une seule alerte par tunnel.
      const tunnelCats = ["B", "C", "D", "E"].filter((cat) => tags["hazmat:" + cat] === "no");
      const tunnelCat = tunnelCats[tunnelCats.length - 1];
      for (const cat of tunnelCat ? [tunnelCat] : []) {
        if (tunnel.forbidden.includes(cat)) {
          items.push({
            ...base,
            sev: "red",
            kind: "hazmat",
            limit: null,
            derogation: hazDerog,
            title: hazDerog
              ? "Autorisation nécessaire ici : tunnel de catégorie " + cat + " interdit à ton chargement " + adrShort(p) + " sur " + road
              : "Tunnel de catégorie " + cat + " interdit à ton chargement " + adrShort(p) + " sur " + road,
            lines: [
              ["Interdit à", "ton chargement " + chargement(p) + " : " + tunnel.codeNote + ", donc passage interdit dans les tunnels de catégorie " + cat + "."],
              autorisationLine,
              ["Ce que fait l'itinéraire", action],
              ["Source", "OpenStreetMap — tag hazmat:" + cat + " = no (tunnel de catégorie " + cat + ")"],
            ],
          });
        } else if (tunnel.possible.includes(cat)) {
          items.push({
            ...base,
            sev: "orange",
            kind: "hazmat",
            limit: null,
            derogation: false,
            title: "Tunnel de catégorie " + cat + " sur " + road + " : à vérifier pour ton chargement " + adrShort(p),
            lines: [
              ["À vérifier", "les tunnels de catégorie " + cat + " peuvent être interdits à certains produits de la classe " + info.key + " (" + info.examples + ") : " + info.tunnelNote + "."],
              ["Pour " + sujet, tunnel.codeNote + " ; compare-le à la catégorie " + cat + " signalée avant de t'engager."],
              ["Ce que fait l'itinéraire", action],
              ["Source", "OpenStreetMap — tag hazmat:" + cat + " = no (tunnel de catégorie " + cat + ")"],
            ],
          });
        }
        // Catégorie autorisée pour ce chargement (ex. lithium code E dans
        // un tunnel D) : pas d'alerte, le passage est permis.
      }
    }
    for (const it of items) {
      if (!rel.travelled && rel.dist > 250 && it.kind !== "weight" && it.kind !== "hgv" && it.kind !== "hazmat" && !tags.name && !tags.ref) continue;
      if (!rel.travelled && rel.dist > 300 && !nearTarget) continue;
      if (it.sev !== "red" && !rel.travelled && rel.dist > 120 && !nearTarget) continue;
      const key =
        it.sev === "green"
          ? it.kind + "|" + it.limit + "|" + road
          : it.kind === "hazmat"
            ? it.kind + "|" + it.title + "|" + rel.lat.toFixed(2) + "," + rel.lng.toFixed(2)
            : tags.ref
              ? it.kind + "|" + (it.limit ?? "") + "|ref:" + tags.ref
              : it.kind + "|" + (it.limit ?? "") + "|" + road + "|" + rel.lat.toFixed(2) + "," + rel.lng.toFixed(2);
      if (seen.has(key)) continue;
      seen.add(key);
      alerts.push(it);
    }
  }
  return alerts;
}

// ---------- balayage OpenStreetMap (Overpass), partout en France ----------

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

async function overpassQuery(query: string, timeoutMs: number, startIndex: number): Promise<{ elements?: OsmElement[]; remark?: string }> {
  let lastError: Error | null = null;
  for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
    const endpoint = OVERPASS_ENDPOINTS[(startIndex + i) % OVERPASS_ENDPOINTS.length] as string;
    try {
      const r = await fetchWithTimeout(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(query),
        },
        timeoutMs,
      );
      if (!r.ok) throw new Error("overpass http " + r.status);
      const data = (await r.json()) as { elements?: OsmElement[]; remark?: string };
      if (data.remark && /timed out|runtime error/i.test(data.remark)) throw new Error("overpass partial");
      return data;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }
  throw lastError || new Error("overpass unavailable");
}

async function fetchOsmRestrictions(
  points: Pt[],
  p: VehicleProfile,
  ctx: RouteContext,
  targets: Place[],
): Promise<{ elements: OsmElement[]; info: SourcesInfo["osm"] }> {
  const spacing = Math.max(800, Math.min(4500, (ctx.totalKm * 1000) / 110 || 800));
  const anchors = samplePoints(points, 110, spacing);
  for (const t of targets) anchors.push([t.lat, t.lng]);
  const radius = Math.round(Math.max(700, Math.min(1700, spacing * 0.9)));
  const chunks: Pt[][] = [];
  for (let i = 0; i < anchors.length; i += 16) chunks.push(anchors.slice(i, i + 16));
  const elements: OsmElement[] = [];
  let failed = 0;
  let nextChunk = 0;
  async function worker(workerId: number): Promise<void> {
    while (nextChunk < chunks.length) {
      const chunkIndex = nextChunk++;
      const chunk = chunks[chunkIndex] as Pt[];
      const coords = chunk.map((pt) => pt[0].toFixed(5) + "," + pt[1].toFixed(5)).join(",");
      const around = "(around:" + radius + "," + coords + ")";
      const query =
        "[out:json][timeout:20];(" +
        'way' + around + '[~"^(maxweight.*|maxheight|maxwidth|maxlength|maxaxleload|hgv|hgv:conditional' +
        (p.hazmat ? "|hazmat.*" : "") + ')$"~"."];' +
        'node' + around + '[~"^(maxweight.*|maxheight)$"~"."];' +
        ");out geom tags 500;";
      try {
        const data = await overpassQuery(query, 20000, workerId + chunkIndex);
        for (const el of data.elements || []) elements.push(el);
      } catch {
        failed++;
      }
    }
  }
  await Promise.all([worker(0), worker(1), worker(2)]);
  return {
    elements,
    info: {
      chunks: chunks.length,
      failedChunks: failed,
      error: chunks.length > 0 && failed === chunks.length,
      anchors: anchors.length,
      radiusM: radius,
      routeKm: Math.round(ctx.totalKm * 10) / 10,
    },
  };
}

// ---------- aires de repos et stations-service le long du trajet ----------

const STOPS_MAX = 12;
const STOPS_RADIUS_M = 500;
/** Temps maximum accordé à la recherche des aires : au-delà, le trajet
 * s'affiche sans elles — ce sont un bonus, pas un blocage. */
const STOPS_TIMEOUT_MS = 15000;

/** Aires de repos (`highway=rest_area` / `highway=services`) et
 * stations-service (`amenity=fuel`) proches d'un itinéraire, triées par
 * distance sur le trajet. Fonction pure (géométrie + éléments OSM) :
 * testable sans appel réseau. */
export function routeStopsFromElements(points: Pt[], elements: OsmElement[]): RouteStop[] {
  if (points.length < 2 || !elements.length) return [];
  const ctx = routeContext(points);
  const seenEl = new Set<string>();
  const stops: RouteStop[] = [];
  for (const el of elements) {
    const elKey = (el.type || "node") + "/" + el.id;
    if (seenEl.has(elKey)) continue;
    seenEl.add(elKey);
    let geomPts: Pt[] | null = null;
    if (el.geometry && el.geometry.length) geomPts = el.geometry.map((pt) => [pt.lat, pt.lon] as Pt);
    else if (el.lat != null && el.lon != null) geomPts = [[el.lat, el.lon]];
    else if (el.center) geomPts = [[el.center.lat, el.center.lon]];
    if (!geomPts) continue;
    const tags = el.tags || {};
    const isFuel = tags.amenity === "fuel";
    const isServices = tags.highway === "services";
    const type = isFuel ? "fuel" : "rest_area";
    const label = isFuel ? "Station-service" : isServices ? "Aire de services" : "Aire de repos";
    const rel = geometryRelation(ctx, geomPts, STOPS_RADIUS_M, false);
    if (!rel || rel.dist > STOPS_RADIUS_M) continue;
    const name = tags.name || tags.brand || tags.operator || null;
    stops.push({
      type,
      label,
      name,
      cumKm: Math.round(rel.cumKm * 10) / 10,
      distM: Math.round(rel.dist),
      lat: rel.lat,
      lng: rel.lng,
    });
  }
  // Déduplication : une même station peut exister à la fois comme nœud
  // et comme chemin (même nom, à moins de 300 m) — on garde la plus
  // proche du trajet. Une aire d'autoroute est souvent découpée en
  // plusieurs objets (sens aller, sens retour, aire elle-même, avec des
  // noms différents) : pour les aires, on ne garde qu'une ligne par
  // endroit (moins de 400 m), sinon la liste est noyée par un seul
  // endroit. Pour les stations, deux enseignes différentes à 300 m
  // restent deux choix distincts : on ne fusionne que les mêmes noms.
  stops.sort((a, b) => a.distM - b.distM);
  const kept: RouteStop[] = [];
  for (const s of stops) {
    const dup = kept.some((k) => {
      if (k.type !== s.type) return false;
      if (distMeters([k.lat, k.lng], [s.lat, s.lng]) > (s.type === "rest_area" ? 400 : 300)) return false;
      return s.type === "rest_area" || k.name === s.name;
    });
    if (!dup) kept.push(s);
  }
  kept.sort((a, b) => a.cumKm - b.cumKm || a.distM - b.distM);
  return kept.slice(0, STOPS_MAX);
}

async function fetchRouteStops(points: Pt[]): Promise<RouteStop[]> {
  // Un point tous les ~5 km suffit : les aires et stations sont
  // cherchées dans un rayon d'1 km autour de chacun.
  const anchors = samplePoints(points, 40, 5000);
  if (!anchors.length) return [];
  const chunks: Pt[][] = [];
  for (let i = 0; i < anchors.length; i += 16) chunks.push(anchors.slice(i, i + 16));
  const elements: OsmElement[] = [];
  let nextChunk = 0;
  async function worker(workerId: number): Promise<void> {
    while (nextChunk < chunks.length) {
      const chunkIndex = nextChunk++;
      const chunk = chunks[chunkIndex] as Pt[];
      const coords = chunk.map((pt) => pt[0].toFixed(5) + "," + pt[1].toFixed(5)).join(",");
      const around = "(around:" + STOPS_RADIUS_M + "," + coords + ")";
      const query =
        "[out:json][timeout:20];(" +
        "node" + around + "[amenity=fuel];" +
        "way" + around + "[amenity=fuel];" +
        "node" + around + "[highway=rest_area];" +
        "way" + around + "[highway=rest_area];" +
        "node" + around + "[highway=services];" +
        "way" + around + "[highway=services];" +
        ");out geom tags 500;";
      try {
        const data = await overpassQuery(query, 20000, workerId + chunkIndex);
        for (const el of data.elements || []) elements.push(el);
      } catch {
        // Un tronçon manqué n'empêche pas les autres : les aires sont
        // un bonus, le trajet s'affiche quand même.
      }
    }
  }
  await Promise.all([worker(0), worker(1)]);
  return routeStopsFromElements(points, elements);
}

// ---------- data.gouv.fr : complément par territoire ----------

interface DataGouvDataset {
  id?: string;
  title: string;
  organization?: { name?: string };
  page?: string;
  description_short?: string;
  spatial?: { zones?: string[]; geom?: { coordinates?: unknown } };
  resources?: { format?: string; url?: string }[];
}

async function departmentsTraversed(points: Pt[]): Promise<{ departments: { code: string; name: string }[]; failed: number }> {
  const samples = samplePoints(points, 14, 12000);
  const jobs = samples.map(async (pt) => {
    try {
      const rows = (await fetchJsonTimeout(
        "https://geo.api.gouv.fr/communes?lat=" + pt[0] + "&lon=" + pt[1] + "&fields=nom,codeDepartement,departement",
        8000,
      )) as { codeDepartement?: string; departement?: { nom?: string } }[];
      const row = rows && rows[0];
      if (!row || !row.codeDepartement) return null;
      return { code: String(row.codeDepartement), name: row.departement?.nom || "" };
    } catch {
      return null;
    }
  });
  const list = await Promise.all(jobs);
  const seen = new Set<string>();
  const depts: { code: string; name: string }[] = [];
  let failed = 0;
  for (const d of list) {
    if (!d) {
      failed++;
      continue;
    }
    if (seen.has(d.code)) continue;
    seen.add(d.code);
    depts.push(d);
  }
  return { departments: depts, failed };
}

function geomBbox(geom: { coordinates?: unknown } | undefined): { minLat: number; maxLat: number; minLng: number; maxLng: number } | null {
  if (!geom || !geom.coordinates) return null;
  const bbox = { minLat: 90, maxLat: -90, minLng: 180, maxLng: -180 };
  let found = false;
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === "number" && typeof c[1] === "number") {
      found = true;
      bbox.minLng = Math.min(bbox.minLng, c[0]);
      bbox.maxLng = Math.max(bbox.maxLng, c[0]);
      bbox.minLat = Math.min(bbox.minLat, c[1]);
      bbox.maxLat = Math.max(bbox.maxLat, c[1]);
      return;
    }
    for (const x of c) walk(x);
  };
  walk(geom.coordinates);
  return found ? bbox : null;
}

function datasetMatchesRoute(ds: DataGouvDataset, depts: { code: string; name: string }[], ctx: RouteContext): boolean {
  const zones = ds.spatial?.zones || [];
  for (const d of depts) {
    if (zones.includes("fr:departement:" + d.code)) return true;
  }
  const bbox = geomBbox(ds.spatial?.geom);
  if (bbox) {
    const pad = 0.03;
    if (bbox.minLat <= ctx.bbox.maxLat + pad && bbox.maxLat >= ctx.bbox.minLat - pad &&
        bbox.minLng <= ctx.bbox.maxLng + pad && bbox.maxLng >= ctx.bbox.minLng - pad) return true;
  }
  const hay = " " + normalizeText(ds.title + " " + (ds.organization?.name || "") + " " + (ds.description_short || "")) + " ";
  for (const d of depts) {
    if (d.name && hay.includes(" " + normalizeText(d.name) + " ")) return true;
  }
  return false;
}

function featureWeightLimit(props: Record<string, unknown>): number | null {
  const priority = ["tonnage", "limitation", "limton", "poids_limi", "maxweight", "tonnage_max", "limite_tonnage", "ptac", "poids_limite", "limitation_tonnage"];
  for (const k of priority) {
    if (props[k] != null) {
      const v = parseWeightValue(props[k]);
      if (v != null) return v;
    }
  }
  for (const key of Object.keys(props)) {
    const k = normalizeText(key).replace(/ /g, "_");
    if (/tonnage|limitation|limton|ptac/.test(k) || (k.includes("poids") && k.includes("lim"))) {
      const v = parseWeightValue(props[key]);
      if (v != null) return v;
    }
  }
  return null;
}

function featureRoad(props: Record<string, unknown>): string {
  const road =
    props.nom_rue || props.voie || props.nom_voie || props.rue || props.route ||
    (props.axe ? "Axe " + String(props.axe) : null) || props.nom || null;
  return road ? String(road) : "Tronçon limité en tonnage";
}

function featureGeomPts(feature: { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }): Pt[] {
  const pts: Pt[] = [];
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (c.length >= 2 && typeof c[0] === "number" && typeof c[1] === "number") {
      if (c[0] >= -6 && c[0] <= 11 && c[1] >= 41 && c[1] <= 52) pts.push([c[1], c[0]]);
      return;
    }
    for (const x of c) walk(x);
  };
  if (feature.geometry) walk(feature.geometry.coordinates);
  const gp = feature.properties?.geo_point_2d as { lat?: number; lon?: number } | undefined;
  if (gp && typeof gp.lat === "number" && typeof gp.lon === "number") pts.push([gp.lat, gp.lon]);
  if (pts.length > 400) {
    const stride = Math.ceil(pts.length / 400);
    return pts.filter((_, i) => i % stride === 0);
  }
  return pts;
}

async function fetchDataGouvTonnage(
  points: Pt[],
  p: VehicleProfile,
  ctx: RouteContext,
  targets: Place[],
  originalWeight: number,
): Promise<{ alerts: AlertDraft[]; info: SourcesInfo["dataGouv"] }> {
  const [deptInfo, catalog] = await Promise.all([
    departmentsTraversed(points),
    fetchJsonTimeout("https://www.data.gouv.fr/api/1/datasets/?q=tonnage&page_size=50", 15000)
      .then((data) => {
        const rows = ((data as { data?: DataGouvDataset[] }).data || []).filter((ds) => {
          const t = normalizeText(ds.title);
          return t.includes("tonnage") && (t.includes("limitation") || t.includes("restriction"));
        });
        return rows;
      })
      .catch(() => null),
  ]);
  const info: SourcesInfo["dataGouv"] = {
    departments: deptInfo.departments.map((d) => (d.name ? d.name + " (" + d.code + ")" : d.code)),
    catalogError: !catalog,
    datasets: [],
  };
  if (!catalog) return { alerts: [], info };
  const matched = catalog.filter((ds) => datasetMatchesRoute(ds, deptInfo.departments, ctx)).slice(0, 3);
  const alerts: AlertDraft[] = [];
  await Promise.all(
    matched.map(async (ds) => {
      const entry = {
        title: ds.title,
        org: ds.organization?.name || "",
        page: ds.page || null,
        status: "unreadable",
        features: 0,
        near: 0,
      };
      info.datasets.push(entry);
      const urls: string[] = [];
      for (const r of ds.resources || []) {
        const f = (r.format || "").toLowerCase();
        const url = r.url || "";
        if (!url.startsWith("https://")) continue;
        if (f === "geojson" || /geojson/i.test(url)) urls.push(url);
        else if (f.includes("ogc api")) {
          const pad = 0.02;
          const bboxParam = (ctx.bbox.minLng - pad) + "," + (ctx.bbox.minLat - pad) + "," + (ctx.bbox.maxLng + pad) + "," + (ctx.bbox.maxLat + pad);
          urls.push(url + (url.includes("?") ? "&" : "?") + "limit=2000&bbox=" + bboxParam);
        }
      }
      if (!urls.length) return;
      let features: { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }[] | null = null;
      for (const url of urls.slice(0, 3)) {
        try {
          const data = (await fetchJsonTimeout(url, 20000)) as { features?: unknown[] };
          if (!Array.isArray(data.features)) throw new Error("not geojson");
          features = data.features as { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }[];
          break;
        } catch {
          // ressource suivante
        }
      }
      if (!features) {
        entry.status = "error";
        return;
      }
      entry.status = "read";
      entry.features = features.length;
      const seen = new Set<string>();
      for (const feature of features.slice(0, 3000)) {
        const props = feature.properties || {};
        const mw = featureWeightLimit(props);
        if (mw == null) continue;
        const geomPts = featureGeomPts(feature);
        if (!geomPts.length) continue;
        const rel = geometryRelation(ctx, geomPts, 45, false);
        if (!rel || rel.dist > 1600) continue;
        const road = featureRoad(props);
        const key = mw + "|" + road + "|" + rel.lat.toFixed(2) + "," + rel.lng.toFixed(2);
        if (seen.has(key)) continue;
        seen.add(key);
        const distTargets = targets.map((t) => distMeters([rel.lat, rel.lng], [t.lat, t.lng]));
        const alert = buildWeightAlert(
          mw, road, rel, distTargets, targets, p, originalWeight,
          "data.gouv.fr — « " + ds.title + " »" + (entry.org ? " (" + entry.org + ")" : ""),
          ds.page || null, "datagouv",
        );
        if (!alert) continue;
        entry.near++;
        alerts.push(alert);
      }
    }),
  );
  return { alerts, info };
}

// ---------- DiaLog (DGITM) : arrêtés officiels, en complément d'OSM ----------
//
// Source : « Base de données nationale de la réglementation de
// circulation » (DiaLog, DGITM, Licence Ouverte 2.0), flux national
// DATEX II : https://dialog.beta.gouv.fr/api/regulations/datex
// (jeu data.gouv.fr 64947a4af5faf2f1f9eee299).
//
// Ce que le flux contient : les arrêtés de circulation numérisés par
// les collectivités (communes, métropoles, départements) : interdiction
// d'accès aux poids lourds au-dessus d'un tonnage, avec la géométrie
// exacte du tronçon. Dans le flux, une restriction est un
// <trafficRegulation> de type AccessRestriction / noEntry, avec une
// condition véhicule heavyGoodsVehicle et un
// <grossWeightCharacteristic> lessThanOrEqualTo X : X est le poids
// maximum autorisé sur le tronçon (les véhicules au-dessus sont
// interdits) — c'est confirmé par le texte même des arrêtés dans le
// flux (ex. « Interdiction aux véhicules de +7,5T de la traversée de
// l'agglomération de MAISSE » ↔ valeur 7,5).
//
// Limites à connaître : le flux ne couvre que les collectivités qui ont
// numérisé leurs arrêtés (une petite partie de la France) — une absence
// de donnée DiaLog pour un secteur ne veut PAS dire qu'il n'y a pas de
// limitation ; l'appli le dit honnêtement (« à vérifier »). Les
// restrictions DiaLog n'ont pas de valeur juridique : seul l'arrêté
// fait foi, et la signalisation sur place prime toujours.
//
// Le flux national fait ~85 Mo : on ne le télécharge pas à chaque
// calcul. Il est lu une fois, mis en cache en mémoire (24 h) et sur
// disque (cache compact), puis rafraîchi en arrière-plan. Un calcul
// fait pendant le premier chargement se passe de DiaLog et le signale
// (« données en cours de chargement ») au lieu d'inventer un verdict.

const DIALOG_URL = "https://dialog.beta.gouv.fr/api/regulations/datex";
const DIALOG_TTL_MS = 24 * 3600 * 1000;

interface DialogRestriction {
  id: string;
  authority: string;
  street: string;
  /** Poids maximum autorisé (t). null = interdiction totale aux poids lourds. */
  weight: number | null;
  pts: Pt[];
  timeLimited: boolean;
  since: string | null;
}

interface DialogIndex {
  loadedAt: number;
  publishedAt: string | null;
  regulations: DialogRestriction[];
}

let dialogIndex: DialogIndex | null = null;
let dialogRefresh: Promise<DialogIndex | null> | null = null;
let dialogFailed = false;

function dialogCachePath(): string | null {
  if (process.env.DIALOG_CACHE_PATH) return process.env.DIALOG_CACHE_PATH;
  // Sur Railway le volume persistant est monté sur /data (DATABASE_PATH=/data/app.db).
  return "/data/dialog-cache.json";
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function dialogGeomPts(geo: unknown): Pt[] {
  const g = geo as { type?: string; coordinates?: unknown; geometries?: unknown[] };
  if (!g || typeof g !== "object") return [];
  if (g.type === "GeometryCollection" && Array.isArray(g.geometries)) {
    const out: Pt[] = [];
    for (const sub of g.geometries) {
      out.push(...featureGeomPts({ geometry: sub as { coordinates?: unknown } }));
    }
    return out;
  }
  return featureGeomPts({ geometry: g as { coordinates?: unknown } });
}

/** Extrait les restrictions de tonnage poids lourds du flux DATEX II. */
export function parseDialogXml(xml: string): DialogIndex | null {
  const pubM = xml.match(/<com:publicationTime>([^<]+)<\/com:publicationTime>/);
  const regulations: DialogRestriction[] = [];
  const orders = xml.split("<trafficRegulationOrder ");
  for (let oi = 1; oi < orders.length; oi++) {
    const order = orders[oi];
    if (!order) continue;
    const idM = order.match(/<regulationId>([^<#<]+)/);
    const authM = order.match(/<issuingAuthority>[\s\S]{0,400}?<com:value>([^<]+)<\/com:value>/);
    const regs = order.split("<trafficRegulation>");
    for (let ri = 1; ri < regs.length; ri++) {
      const r = regs[ri];
      if (!r) continue;
      const statusM = r.match(/<status>([^<]+)<\/status>/);
      if (statusM && statusM[1] !== "active") continue;
      if (!/accessRestrictionType>noEntry</.test(r)) continue;
      const vtM = r.match(/<com:vehicleType>([^<]+)<\/com:vehicleType>/);
      if (!vtM || vtM[1] !== "heavyGoodsVehicle") continue;
      // Poids maximum autorisé ; absent = interdiction totale aux poids
      // lourds sur le tronçon (on le garde aussi, en alerte « hgv »).
      const wM = r.match(/<com:grossVehicleWeight>([^<]+)<\/com:grossVehicleWeight>/);
      const weight = wM && wM[1] ? parseWeightValue(wM[1]) : null;
      const geomM = r.match(/<dx:geoJsonGeometry>([\s\S]+?)<\/dx:geoJsonGeometry>/);
      const geomRaw = geomM ? geomM[1] : undefined;
      if (!geomRaw) continue;
      let geo: unknown;
      try {
        geo = JSON.parse(decodeXmlEntities(geomRaw));
      } catch {
        continue;
      }
      const pts = dialogGeomPts(geo);
      if (!pts.length) continue;
      // Arrêtés temporaires terminés : on ne les signale plus.
      const endM = r.match(/<com:overallEndTime>([^<]+)<\/com:overallEndTime>/);
      const endRaw = endM ? endM[1] : undefined;
      if (endRaw && Date.parse(endRaw) < Date.now()) continue;
      const startM = r.match(/<com:overallStartTime>([^<]+)<\/com:overallStartTime>/);
      const startRaw = startM ? startM[1] : undefined;
      const streetM =
        r.match(/<loc:locationDescription>[\s\S]{0,300}?<com:value>([^<]+)<\/com:value>/) ||
        r.match(/<loc:roadName>([^<]+)<\/loc:roadName>/);
      const streetRaw = streetM ? streetM[1] : undefined;
      const idRaw = idM ? idM[1] : undefined;
      const authRaw = authM ? authM[1] : undefined;
      regulations.push({
        id: idRaw ? idRaw.trim() : "arrêté DiaLog",
        authority: authRaw ? decodeXmlEntities(authRaw).trim() : "",
        street: streetRaw ? decodeXmlEntities(streetRaw).trim() : "Tronçon limité en tonnage",
        weight,
        pts,
        timeLimited: /<com:recurringTimePeriodOfDay>/.test(r),
        since: startRaw ? startRaw.slice(0, 10) : null,
      });
    }
  }
  if (!regulations.length) return null;
  const publishedAt = pubM ? pubM[1] : undefined;
  return { loadedAt: Date.now(), publishedAt: publishedAt ?? null, regulations };
}

async function refreshDialogIndex(): Promise<DialogIndex | null> {
  if (dialogRefresh) return dialogRefresh;
  dialogRefresh = (async () => {
    try {
      const r = await fetchWithTimeout(
        DIALOG_URL,
        { headers: { Accept: "application/xml, text/xml" } },
        180000,
      );
      if (!r.ok) throw new Error("dialog http " + r.status);
      const parsed = parseDialogXml(await r.text());
      if (!parsed) throw new Error("dialog empty");
      dialogIndex = parsed;
      dialogFailed = false;
      // Cache disque compact (best effort) pour redémarrage à froid.
      const path = dialogCachePath();
      if (path) {
        try {
          const { writeFile, mkdir } = await import("node:fs/promises");
          const { dirname } = await import("node:path");
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, JSON.stringify(parsed), "utf8");
        } catch {
          // le cache disque est un bonus, pas une obligation
        }
      }
      return parsed;
    } catch {
      dialogFailed = true;
      return dialogIndex;
    } finally {
      dialogRefresh = null;
    }
  })();
  return dialogRefresh;
}

async function loadDialogCacheFromDisk(): Promise<void> {
  const path = dialogCachePath();
  if (!path) return;
  try {
    const { readFile } = await import("node:fs/promises");
    const parsed = JSON.parse(await readFile(path, "utf8")) as DialogIndex;
    if (parsed && Array.isArray(parsed.regulations) && parsed.regulations.length) {
      dialogIndex = parsed;
    }
  } catch {
    // pas de cache disque : le flux sera téléchargé en arrière-plan
  }
}

/** Pré-chargement DiaLog au démarrage du serveur (non bloquant). */
export function warmDialogCache(): void {
  void loadDialogCacheFromDisk().then(() => {
    if (!dialogIndex || Date.now() - dialogIndex.loadedAt > DIALOG_TTL_MS) void refreshDialogIndex();
  });
}

function dialogSnapshot(): { index: DialogIndex | null; status: "ok" | "loading" | "error" } {
  if (dialogIndex) {
    if (Date.now() - dialogIndex.loadedAt > DIALOG_TTL_MS && !dialogRefresh) void refreshDialogIndex();
    return { index: dialogIndex, status: "ok" };
  }
  if (!dialogRefresh) void refreshDialogIndex();
  return { index: null, status: dialogFailed ? "error" : "loading" };
}

async function fetchDialogTonnage(
  p: VehicleProfile,
  ctx: RouteContext,
  targets: Place[],
  originalWeight: number,
): Promise<{ alerts: AlertDraft[]; info: SourcesInfo["dialog"] }> {
  const snap = dialogSnapshot();
  if (!snap.index) {
    return { alerts: [], info: { status: snap.status, regulations: 0, near: 0, updatedAt: null } };
  }
  const idx = snap.index;
  const info: SourcesInfo["dialog"] = { status: "ok", regulations: idx.regulations.length, near: 0, updatedAt: idx.publishedAt };
  const alerts: AlertDraft[] = [];
  // Pré-filtre par bbox : le flux national ne concerne qu'une petite
  // partie du trajet.
  const pad = 0.05;
  const inBbox = (pt: Pt) =>
    pt[0] >= ctx.bbox.minLat - pad && pt[0] <= ctx.bbox.maxLat + pad &&
    pt[1] >= ctx.bbox.minLng - pad && pt[1] <= ctx.bbox.maxLng + pad;
  const seen = new Set<string>();
  for (const reg of idx.regulations) {
    if (!reg.pts.some(inBbox)) continue;
    const rel = geometryRelation(ctx, reg.pts, 45, false);
    if (!rel || rel.dist > 1600) continue;
    const distTargets = targets.map((t) => distMeters([rel.lat, rel.lng], [t.lat, t.lng]));
    const sourceLine =
      "DiaLog (DGITM) — arrêté « " + reg.id + " »" +
      (reg.authority ? " (" + reg.authority + ")" : "") +
      (reg.since ? ", en vigueur depuis " + reg.since.slice(0, 4) : "") +
      (reg.timeLimited ? " — restriction à certaines heures seulement" : "") +
      ". Les restrictions DiaLog n'ont pas de valeur juridique, seul l'arrêté fait foi.";
    const action = rel.travelled
      ? "cette restriction est sur un tronçon de ton itinéraire : vérifie la signalisation avant de t'engager, et ne passe pas si le panneau confirme l'interdiction."
      : rel.dist <= 70
        ? "cette restriction est sur ton itinéraire ou juste à côté : vérifie la signalisation avant de t'engager, et ne passe pas si le panneau confirme l'interdiction."
        : "elle est à environ " +
          (rel.dist < 1000 ? Math.round(rel.dist / 50) * 50 + " m" : fmtNum(rel.dist / 1000, 1) + " km") +
          " de ton itinéraire, qui l'évite déjà : ne l'emprunte pas en raccourci.";
    const key = (reg.weight ?? "hgv") + "|" + reg.street + "|" + rel.lat.toFixed(2) + "," + rel.lng.toFixed(2);
    if (seen.has(key)) continue;
    seen.add(key);
    if (reg.weight == null) {
      // Interdiction totale aux poids lourds (sans seuil de tonnage).
      const hgvDerog = rel.travelled || isNearTargetStreet({ road: reg.street, dist: rel.dist, distTargets }, targets);
      alerts.push({
        kind: "hgv",
        road: reg.street,
        limit: 3.5,
        travelled: rel.travelled,
        distM: Math.round(rel.dist),
        cumKm: Math.round(rel.cumKm * 10) / 10,
        lat: rel.lat,
        lng: rel.lng,
        source: "dialog",
        link: null,
        distTargets,
        sev: "red",
        derogation: hgvDerog,
        title: hgvDerog
          ? "Dérogation nécessaire ici : interdit aux poids lourds sur " + reg.street
          : "Interdit aux poids lourds sur " + reg.street,
        lines: [
          ["Interdit à", "tous les poids lourds, donc à ton " + fmtT(originalWeight) + "."],
          ["Ce que fait l'itinéraire", action],
          ["Source", sourceLine],
        ],
      });
      info.near++;
      continue;
    }
    const alert = buildWeightAlert(
      reg.weight, reg.street, rel, distTargets, targets, p, originalWeight,
      sourceLine, null, "dialog",
    );
    if (!alert) continue;
    info.near++;
    alerts.push(alert);
  }
  return { alerts, info };
}

// ---------- orchestration ----------

function adrReminder(p: VehicleProfile, advised: boolean): RouteComputation["adrReminder"] {
  if (!p.hazmat) return null;
  const info = adrClassInfo(p.adrClass);
  const tunnel = tunnelRestriction(p);
  const pourQui = advised ? "Pour le véhicule conseillé" : "Pour ton camion";
  const tunnelLine =
    tunnel.possible.length > 0
      ? "ton chargement relève de la classe " + info.key + " (" + info.examples + ") : " + info.tunnelNote +
        ". Les tunnels de catégorie E sont interdits à presque toutes les matières dangereuses, et ceux de catégorie " +
        tunnel.possible.join(", ") + " peuvent concerner ton produit selon son n° ONU — " + tunnel.codeNote + "."
      : "pour ton chargement, " + tunnel.codeNote + " : tunnels de catégorie " + tunnel.forbidden.join(" et ") +
        " interdits, les autres catégories sont autorisées pour ce produit (hors interdiction locale signalée).";
  return {
    title: "Matières dangereuses " + adrShort(p) + " : communes, axes et tunnels à surveiller",
    lines: [
      ["Ton chargement", chargement(p) + ". Exemples de cette classe : " + info.examples + "."],
      ["Interdit à", "tous les véhicules transportant des matières dangereuses, dont ton " + (p.product || "chargement") + " (" + adrShort(p) + "), là où un arrêté ou la signalisation l'interdit."],
      ["Ce qui est interdit", "la traversée de certaines communes en matières dangereuses — un maire peut l'interdire par arrêté sur sa commune — et la circulation sur certains axes routiers interdits aux matières dangereuses, en particulier de nombreux tunnels, interdits ou soumis à des conditions particulières selon leur catégorie (A à E)."],
      ["Tunnels, pour ta classe", tunnelLine],
      [pourQui, fmtT(p.weight) + " et " + fmtM(p.height) + " de haut, en " + adrShort(p) + " : vérifie chaque panneau d'interdiction matières dangereuses et chaque panonceau de catégorie de tunnel avant de t'engager."],
      ["Ce que fait l'itinéraire", "il évite les interdictions ADR génériques répertoriées le long du trajet. Le calculateur ne distingue pas les classes entre elles : un tunnel interdit à ta classe " + info.key + " mais autorisé à d'autres peut rester dans l'itinéraire, il est alors signalé ci-dessous en rouge « Autorisation nécessaire ici » — ne t'y engage pas. Les tunnels répertoriés interdits à ta classe sont signalés ci-dessous. Reste sur les axes autorisés et suis la signalisation matières dangereuses ; ne t'engage jamais dans une commune, un axe ou un tunnel signalé interdit à ton chargement."],
      ["Autorisation de livraison", "si un tronçon précis de ton trajet ou l'accès à ta destination est interdit aux matières dangereuses de ta classe, il est signalé ci-dessous « Autorisation nécessaire ici » avec le lieu exact, pour que les utilisateurs puissent faire une demande d'autorisation de livraison en bonne et due forme. L'appli signale seulement, elle ne fait pas la demande."],
    ],
  };
}

function blockerReasonText(b: AlertDraft): string {
  if (b.kind === "weight") return "tonnage limité à " + fmtT(b.limit ?? 0);
  if (b.kind === "height") return "hauteur limitée à " + fmtM(b.limit ?? 0);
  if (b.kind === "width") return "largeur limitée à " + fmtM(b.limit ?? 0);
  if (b.kind === "length") return "longueur limitée à " + fmtM(b.limit ?? 0);
  if (b.kind === "axle") return "charge par essieu limitée à " + fmtT(b.limit ?? 0);
  if (b.kind === "hgv") return "interdit aux poids lourds";
  if (b.kind === "hazmat") return "interdit aux matières dangereuses";
  return b.title;
}

function recommendFromBlockers(
  blockers: AlertDraft[],
  profile: VehicleProfile,
): { vehicle: CascadeVehicle | null; adr: boolean; hard: boolean } {
  const adr = blockers.some((b) => b.kind === "hazmat" && b.sev === "red");
  if (adr) return { vehicle: null, adr: true, hard: true };
  const max = { weight: Infinity, height: Infinity, width: Infinity, length: Infinity, axle: Infinity };
  let hard = false;
  for (const b of blockers) {
    if (/^parking/i.test(b.road)) continue; // barre de parking : pas un accès de livraison
    if (b.kind === "hgv" && b.sev === "red") {
      max.weight = Math.min(max.weight, 3.5);
      hard = true;
    } else if (b.kind in max && b.limit != null) {
      const k = b.kind as keyof typeof max;
      max[k] = Math.min(max[k], b.limit);
      if (b.sev === "red") hard = true;
    }
  }
  if (!hard) return { vehicle: null, adr: false, hard: false };
  const cand = CASCADE_VEHICLES.filter(
    (v) =>
      v.weight < profile.weight &&
      v.weight <= max.weight + 0.001 &&
      v.height <= max.height + 0.001 &&
      v.width <= max.width + 0.001 &&
      v.length <= max.length + 0.001 &&
      v.axle <= max.axle + 0.001,
  );
  return { vehicle: cand[0] || null, adr: false, hard: true };
}

function vehicleSpecs(v: { weight: number; height: number; length: number }): string {
  return fmtT(v.weight) + " max · " + fmtM(v.height) + " de haut · " + fmtNum(v.length, v.length % 1 ? 1 : 0) + " m de long";
}

export async function computeRoute(input: {
  places: Place[];
  profile: VehicleProfile;
  avoidTolls: boolean;
  avoidHighways: boolean;
}): Promise<RouteComputation> {
  const { places, avoidTolls, avoidHighways } = input;
  const profile = normalizeProfile(input.profile);
  const targets = places.slice(1);
  const legComputations: LegComputation[] = [];
  for (let i = 0; i < places.length - 1; i++) {
    const from = places[i] as Place;
    const to = places[i + 1] as Place;
    legComputations.push(await computeLeg(from, to, profile, avoidTolls, avoidHighways));
  }
  const legs = legComputations.map((l) => l.result);
  const allPoints: Pt[] = [];
  for (const l of legComputations) allPoints.push(...l.rawPoints);
  const advisedLeg = legComputations.find((l) => l.result.status === "difficult" || l.result.status === "vl");
  const effectiveProfile = advisedLeg ? advisedLeg.usedVehicle : profile;
  const advised = !!advisedLeg;

  let alerts: AlertDraft[] = [];
  let stops: RouteStop[] = [];
  let sources: SourcesInfo = {
    osm: { chunks: 0, failedChunks: 0, error: true, anchors: 0, radiusM: 0, routeKm: 0 },
    dataGouv: { departments: [], catalogError: true, datasets: [] },
    dialog: { status: "loading", regulations: 0, near: 0, updatedAt: null },
    checkedAt: new Date().toISOString(),
  };
  if (allPoints.length >= 2) {
    const ctx = routeContext(allPoints);
    // Les aires sont un bonus : si leur recherche dépasse le délai, le
    // trajet s'affiche sans elles (la course se résout en liste vide,
    // la requête en cours est simplement abandonnée).
    const stopsJob: Promise<RouteStop[]> = Promise.race([
      fetchRouteStops(allPoints).catch(() => [] as RouteStop[]),
      new Promise<RouteStop[]>((resolve) => setTimeout(() => resolve([]), STOPS_TIMEOUT_MS)),
    ]);
    const [osm, dg, dlg, stopsFound] = await Promise.all([
      fetchOsmRestrictions(allPoints, effectiveProfile, ctx, targets),
      fetchDataGouvTonnage(allPoints, effectiveProfile, ctx, targets, profile.weight).catch(() => ({
        alerts: [] as AlertDraft[],
        info: { departments: [] as string[], catalogError: true, datasets: [] as SourcesInfo["dataGouv"]["datasets"] },
      })),
      fetchDialogTonnage(effectiveProfile, ctx, targets, profile.weight),
      stopsJob,
    ]);
    stops = stopsFound;
    const osmAlerts = osm.info.error
      ? []
      : buildOsmAlerts(osm.elements, effectiveProfile, ctx, targets, profile.weight, advised);
    // Fusion : une limitation déjà vue dans une autre source (même limite,
    // à moins de 300 m) n'est pas affichée deux fois. Les alertes d'une
    // même source ne se dédupliquent pas entre elles : deux rues
    // différentes avec la même limite restent deux alertes.
    const merged = osmAlerts.slice();
    for (const a of dg.alerts) {
      const dup = osmAlerts.some(
        (o) => o.kind === "weight" && o.limit === a.limit && distMeters([o.lat, o.lng], [a.lat, a.lng]) <= 300,
      );
      if (!dup) merged.push(a);
    }
    const beforeDialog = merged.slice();
    for (const a of dlg.alerts) {
      const dup = beforeDialog.some(
        (o) =>
          o.kind === a.kind &&
          (a.kind === "weight" ? o.limit === a.limit : normalizeText(o.road) === normalizeText(a.road)) &&
          distMeters([o.lat, o.lng], [a.lat, a.lng]) <= 300,
      );
      if (!dup) merged.push(a);
    }
    alerts = merged;
    sources = { osm: osm.info, dataGouv: dg.info, dialog: dlg.info, checkedAt: new Date().toISOString() };
  } else if (targets.length) {
    // Aucun itinéraire (accès impossible) : on cherche quand même la
    // raison autour de la destination finale.
    const dest = targets[targets.length - 1] as Place;
    const around: Pt[] = [[dest.lat, dest.lng]];
    const ctx = routeContext([[dest.lat, dest.lng], [dest.lat + 0.001, dest.lng + 0.001]]);
    const osm = await fetchOsmRestrictions(around, profile, ctx, targets).catch(() => null);
    if (osm) {
      alerts = osm.info.error ? [] : buildOsmAlerts(osm.elements, profile, ctx, targets, profile.weight, false);
      sources = { ...sources, osm: osm.info };
    }
    const dlg = await fetchDialogTonnage(profile, ctx, targets, profile.weight);
    if (dlg.alerts.length) alerts = [...alerts, ...dlg.alerts];
    sources = { ...sources, dialog: dlg.info };
  }

  // Commune précise de chaque alerte (géocodage inverse API Adresse).
  const finalAlerts: RouteAlert[] = await Promise.all(
    alerts.slice(0, 60).map(async (a) => {
      let where = a.road;
      try {
        const data = (await fetchJsonTimeout(
          "https://data.geopf.fr/geocodage/reverse/?lat=" + a.lat + "&lon=" + a.lng,
          5000,
        )) as { features?: { properties?: { city?: string; postcode?: string; name?: string } }[] };
        const f = data.features?.[0];
        if (f?.properties?.city) {
          const street = /^Tronçon limité/.test(a.road) && f.properties.name ? f.properties.name : a.road;
          where = street + " — " + f.properties.city + (f.properties.postcode ? " (" + f.properties.postcode + ")" : "");
        }
      } catch {
        // la rue seule suffit
      }
      const { distTargets: _ignored, ...rest } = a;
      return { ...rest, where };
    }),
  );
  const sevRank = { red: 0, orange: 1, green: 2 } as const;
  finalAlerts.sort(
    (a, b) =>
      Number(b.derogation) - Number(a.derogation) ||
      sevRank[a.sev] - sevRank[b.sev] ||
      a.cumKm - b.cumKm,
  );
  const trimmedAlerts = finalAlerts.slice(0, 40);

  const derogationBlockers = alerts.filter(
    (b) =>
      b.sev === "red" &&
      (b.kind === "weight" || b.kind === "hgv" || b.kind === "hazmat") &&
      (b.travelled || isNearTargetStreet({ road: b.road, dist: b.distM, distTargets: b.distTargets }, targets)),
  );
  const seenDerog = new Set<string>();
  const derogationLines: string[] = [];
  for (const b of derogationBlockers) {
    const key = b.kind + "|" + (b.limit ?? "") + "|" + b.road;
    if (seenDerog.has(key)) continue;
    seenDerog.add(key);
    if (derogationLines.length >= 4) break;
    const where = finalAlerts.find((a) => a.road === b.road && a.kind === b.kind)?.where || b.road;
    if (b.kind === "weight") {
      derogationLines.push(
        "Dérogation nécessaire ici : " + where + ", limitée à " + fmtT(b.limit ?? 0) + ", pour ton " + fmtT(profile.weight) +
          " — ton camion ne peut y passer qu'avec une dérogation de tonnage. La demande est à faire par les utilisateurs ; l'appli signale seulement l'endroit précis et la limite.",
      );
    } else if (b.kind === "hazmat") {
      derogationLines.push(
        "Autorisation nécessaire ici : " + where + ", interdit aux matières dangereuses " + adrShort(profile) +
          " — ton chargement (" + chargement(profile) + ") ne peut y passer qu'avec une autorisation de livraison en bonne et due forme, à demander par les utilisateurs ; l'appli signale seulement l'endroit précis et la classe concernée.",
      );
    } else {
      derogationLines.push(
        "Dérogation nécessaire ici : " + where + ", interdit aux poids lourds — ton " + fmtT(profile.weight) +
          " ne peut y passer qu'avec une dérogation. La demande est à faire par les utilisateurs ; l'appli signale seulement l'endroit précis.",
      );
    }
  }

  // Verdict global.
  const hasBlocked = legs.some((l) => l.status === "blocked");
  const hasVl = legs.some((l) => l.status === "vl");
  const hasDifficult = legs.some((l) => l.status === "difficult");
  const nearBlockers = alerts.filter(
    (b) => b.sev === "red" && (b.travelled || isNearTargetStreet({ road: b.road, dist: b.distM, distTargets: b.distTargets }, targets)),
  );
  let verdict: RouteComputation["verdict"];
  let verdictTitle: string;
  const verdictLines: string[] = [];
  let recommendedVehicle: RouteComputation["recommendedVehicle"] = null;

  const cascadeVehicleName = advisedLeg?.result.vehicleName;
  const cascadeVehicle = CASCADE_VEHICLES.find((v) => v.name === cascadeVehicleName);

  if (hasBlocked) {
    verdict = "blocked";
    verdictTitle = "Accès impossible en véhicule";
    const blockedLeg = legs.find((l) => l.status === "blocked");
    if (blockedLeg?.reason) verdictLines.push(blockedLeg.reason);
    const widthBlocker = nearBlockers.find((b) => b.kind === "width" && b.limit != null);
    if (widthBlocker) {
      verdictLines.push(
        "Raison probable : ruelle trop étroite — largeur limitée à " + fmtM(widthBlocker.limit ?? 0) +
          " (" + widthBlocker.road + ").",
      );
    } else if (nearBlockers.length) {
      const reasons = [...new Set(nearBlockers.map((b) => b.road + " : " + blockerReasonText(b)))].slice(0, 3);
      verdictLines.push("Raison probable : " + reasons.join(" ; ") + ".");
    }
    verdictLines.push("D'après les données de la carte, à vérifier sur place.");
  } else if (hasVl) {
    verdict = "vl";
    verdictTitle = "Accès VL uniquement — type voiture";
    const vlLeg = legs.find((l) => l.status === "vl");
    if (vlLeg?.reason) verdictLines.push(vlLeg.reason);
    const widthBlocker = nearBlockers.find((b) => b.kind === "width" && b.limit != null);
    if (widthBlocker) {
      verdictLines.push(
        "Raison probable : ruelle trop étroite — largeur limitée à " + fmtM(widthBlocker.limit ?? 0) +
          " (" + widthBlocker.road + ") : seule une voiture de 1,90 m de large passe.",
      );
    } else if (nearBlockers.length) {
      const reasons = [...new Set(nearBlockers.map((b) => b.road + " : " + blockerReasonText(b)))].slice(0, 3);
      verdictLines.push("Raison probable : " + reasons.join(" ; ") + " : seule une voiture passe.");
    }
    verdictLines.push("D'après les données de la carte, à vérifier sur place.");
    if (cascadeVehicle) {
      recommendedVehicle = { name: cascadeVehicle.name, specs: vehicleSpecs(cascadeVehicle), use: cascadeVehicle.use };
    }
  } else if (hasDifficult) {
    verdict = "difficult";
    verdictTitle = "Parcours difficile";
    const diffLeg = legs.find((l) => l.status === "difficult");
    if (diffLeg?.reason) verdictLines.push(diffLeg.reason);
    // Même quand le calculateur ne fait pas passer le camion, l'accès
    // reste possible avec la dérogation signalée ci-dessous.
    if (derogationLines.length) {
      verdictLines.push(
        "Avec le " + fmtT(profile.weight) + ", l'accès est possible mais il faut la dérogation ou l'autorisation signalée ci-dessous ; sinon, engage un véhicule sous la limite indiquée.",
      );
    }
    if (cascadeVehicle) {
      recommendedVehicle = { name: cascadeVehicle.name, specs: vehicleSpecs(cascadeVehicle), use: cascadeVehicle.use };
      verdictLines.push("Véhicule à engager : " + cascadeVehicle.name + " (" + vehicleSpecs(cascadeVehicle) + ").");
    }
  } else if (nearBlockers.length) {
    verdict = "difficult";
    verdictTitle = "Parcours difficile";
    verdictLines.push(
      "L'itinéraire du " + fmtT(profile.weight) + " existe, mais une restriction bloquante barre un tronçon du trajet ou la rue d'un arrêt.",
    );
    const reco = recommendFromBlockers(nearBlockers, profile);
    // L'accès reste possible avec le camion choisi : c'est la dérogation
    // (ou l'autorisation) qui débloque — le véhicule plus petit n'est
    // que l'alternative, pas la seule option.
    if (derogationLines.length) {
      verdictLines.push(
        "Avec le " + fmtT(profile.weight) + ", l'accès est possible mais il faut la dérogation ou l'autorisation signalée ci-dessous ; sinon, engage un véhicule sous la limite indiquée.",
      );
    }
    if (reco.adr) {
      verdictLines.push("Le blocage concerne les matières dangereuses : une autorisation de livraison est nécessaire, aucun véhicule plus petit ne règle ce point.");
    } else if (reco.vehicle) {
      recommendedVehicle = { name: reco.vehicle.name, specs: vehicleSpecs(reco.vehicle), use: reco.vehicle.use };
      verdictLines.push("Véhicule à engager : " + reco.vehicle.name + " (" + vehicleSpecs(reco.vehicle) + ").");
    }
  } else if (sources.osm.error && sources.dataGouv.catalogError && sources.dialog.status !== "ok") {
    verdict = "verify";
    verdictTitle = "Parcours à vérifier";
    verdictLines.push(
      "L'itinéraire du " + fmtT(profile.weight) + " existe, mais aucune source de limitations n'a répondu (OpenStreetMap, data.gouv.fr et DiaLog) : impossible de confirmer l'absence de limitation de tonnage, de pont bas ou d'interdiction sur ce trajet.",
    );
  } else {
    verdict = "ok";
    verdictTitle = "Accès possible";
    verdictLines.push(
      "L'itinéraire du " + fmtT(profile.weight) + " atteint chaque arrêt, et aucune limitation bloquante n'a été trouvée sur le trajet dans les sources consultées.",
    );
    if (sources.osm.error) {
      verdictLines.push(
        "Attention : la recherche OpenStreetMap n'a pas répondu, la vérification est partielle — à vérifier sur place.",
      );
    } else if (sources.osm.failedChunks > 0) {
      verdictLines.push(
        "Attention : " + sources.osm.failedChunks + " tronçon(s) de la recherche OpenStreetMap n'ont pas répondu, la vérification est partielle.",
      );
    }
    // Honnêteté sur DiaLog : le flux ne couvre que les collectivités qui
    // ont numérisé leurs arrêtés. Une absence de donnée DiaLog pour un
    // secteur ne veut pas dire qu'il n'y a pas de limitation : on le dit.
    if (sources.dialog.status === "loading") {
      verdictLines.push(
        "DiaLog (arrêtés officiels) : données en cours de chargement au moment du calcul — la zone n'a pas encore été vérifiée dans les arrêtés officiels, à vérifier sur place.",
      );
    } else if (sources.dialog.status === "error") {
      verdictLines.push(
        "DiaLog (arrêtés officiels) : données non disponibles au moment du calcul — la zone n'a pas pu être vérifiée dans les arrêtés officiels, à vérifier sur place.",
      );
    } else if (sources.dialog.near === 0) {
      verdictLines.push(
        "DiaLog (arrêtés officiels) : aucune donnée pour ce secteur — la commune n'a peut-être pas numérisé ses arrêtés, la zone reste à vérifier sur place.",
      );
    }
  }

  const totalDistanceKm = legs.every((l) => l.distanceKm != null)
    ? legs.reduce((s, l) => s + (l.distanceKm || 0), 0)
    : null;
  const totalDurationSec = legs.every((l) => l.durationSec != null)
    ? legs.reduce((s, l) => s + (l.durationSec || 0), 0)
    : null;

  return {
    verdict,
    verdictTitle,
    verdictLines,
    recommendedVehicle,
    totalDistanceKm,
    totalDurationSec,
    legs,
    alerts: trimmedAlerts,
    stops,
    derogationLines,
    adrReminder: adrReminder(effectiveProfile, advised),
    sources,
    errorMessage: null,
  };
}
