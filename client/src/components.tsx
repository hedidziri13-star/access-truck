import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  Coffee,
  Copy,
  Download,
  Fuel,
  MapPin,
  Mic,
  MicOff,
  Navigation,
  Printer,
  Route as RouteIcon,
  Send,
  Truck as TruckIcon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { MapViewer } from "./map";
import { actionFields } from "./fields";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  ADR_CLASSES,
  adrClassInfo,
  cleanDictation,
  co2Line,
  downloadGpx,
  fmtDateTime,
  fmtDist,
  fmtNum,
  fmtT,
  fmtTime,
  parseCoordinates,
  profileSpecs,
  routePoints,
  routeSheetText,
  speakOnce,
  stopVoice,
  voiceAvailable,
  VERDICT_STYLE,
  type Place,
  type Preset,
  type Profile,
  type RouteResult,
} from "./lib";

// ---------- logo ----------

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div
        aria-hidden
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-white shadow-sm"
      >
        <TruckIcon size={26} strokeWidth={2.2} />
      </div>
      <div className="leading-none">
        <div className="font-display text-[26px] font-bold uppercase tracking-wide text-white">
          Access <span className="text-[var(--accent)]">Truck</span>
        </div>
        {!compact && (
          <div className="mt-0.5 text-[11px] font-medium uppercase tracking-[0.18em] text-white/70">
            by Dziri Corporate
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- champ adresse : recherche auto, coordonnées, micro ----------

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
    | (new () => SpeechRecognitionLike)
    | undefined;
  return ctor || null;
}

type Suggestion = { label: string; context: string; postcode: string; lat: number; lng: number };

/**
 * Recherche d'adresses directement depuis le navigateur (API Adresse,
 * CORS ouvert ; nouvel hôte officiel data.geopf.fr, l'ancien
 * api-adresse.data.gouv.fr étant décommissionné). Elle est lancée EN
 * PARALLÈLE de l'action serveur (voir runSearch) : la première réponse
 * non vide gagne. Avant, les canaux s'enchaînaient (direct, puis
 * serveur, puis Nominatim, 8 s de timeout chacun) : sur le lien public,
 * quand un canal échouait ou traînait, rien n'apparaissait pendant de
 * longues secondes et l'utilisatrice concluait que « rien ne se
 * produit ».
 */
async function searchBanClient(q: string): Promise<Suggestion[]> {
  const banQuery = async (query: string, postcode?: string) => {
    const url =
      "https://data.geopf.fr/geocodage/search/?autocomplete=1&limit=10" +
      (postcode ? "&postcode=" + postcode : "") +
      "&q=" +
      encodeURIComponent(query);
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("http " + r.status);
      const data = (await r.json()) as {
        features?: { properties?: Record<string, unknown>; geometry?: { coordinates?: number[] } }[];
      };
      return (data.features || [])
        .map((f) => {
          const p = f.properties || {};
          const c = f.geometry?.coordinates || [];
          return {
            label: String(p.label || p.name || query),
            context: String(p.context || ""),
            postcode: String(p.postcode || ""),
            score: typeof p.score === "number" ? p.score : 0,
            lng: c[0] as number,
            lat: c[1] as number,
          };
        })
        .filter((s) => typeof s.lat === "number" && typeof s.lng === "number");
    } finally {
      window.clearTimeout(timer);
    }
  };
  // « rue Roquepertuse 13127 » → Vitrolles, sans taper la ville :
  // recherche nationale + recherche filtrée par le code postal tapé.
  const m = q.match(/\b(\d{5})\b/);
  const jobs = [banQuery(q)];
  if (m && m[1]) {
    const rest = q.replace(m[0], " ").replace(/\s+/g, " ").trim();
    if (rest.length >= 3) jobs.push(banQuery(rest, m[1]));
  }
  const lists = await Promise.all(jobs.map((j) => j.catch(() => null)));
  const ok = lists.filter((l): l is NonNullable<typeof l> => l !== null);
  if (!ok.length) throw new Error("api adresse injoignable");
  const byKey = new Map<string, Suggestion & { score: number }>();
  const rows: (Suggestion & { score: number })[] = [];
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
  return named.slice(0, 8).map(({ label, context, postcode, lat, lng }) => ({ label, context, postcode, lat, lng }));
}

export function PlaceInput({
  label,
  placeholder,
  token,
  place,
  onPick,
  autoFocus = false,
}: {
  label: string;
  placeholder: string;
  token: string;
  place: Place | null;
  onPick: (place: Place | null) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(place?.label || "");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [micState, setMicState] = useState<"idle" | "listening" | "error">("idle");
  const [micMessage, setMicMessage] = useState("");
  const timer = useRef<number | null>(null);
  const seq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (place) setText(place.label);
  }, [place]);

  const runSearch = (q: string) => {
    const mySeq = ++seq.current;
    setSearching(true);
    setSearchError("");
    setOpen(true);
    // Deux canaux EN PARALLÈLE : directement depuis le téléphone
    // (API Adresse) et l'action serveur (API Adresse + Nominatim).
    // La première réponse non vide gagne ; on n'attend l'autre que si
    // la première échoue ou revient vide. Si les deux échouent,
    // message visible + Réessayer : jamais un silence où « il ne se
    // produit rien ».
    type Outcome = { places: Suggestion[]; ok: boolean };
    const direct: Promise<Outcome> = searchBanClient(q)
      .then((places) => ({ places, ok: true }))
      .catch(() => ({ places: [], ok: false }));
    // Délai maximal côté client aussi pour le canal serveur : sans lui,
    // une action qui traîne (réseau mobile, copie publiée lente) laisse
    // l'indicateur tourner indéfiniment si le canal direct a échoué —
    // exactement le « rien ne se produit » signalé. Au bout de 12 s, on
    // bascule sur le message d'erreur + « Réessayer ».
    const server: Promise<Outcome> = Promise.race([
      api
        .searchPlaces({ token, q })
        .then((res) => ({ places: res.places, ok: true }))
        .catch(() => ({ places: [], ok: false })),
      new Promise<Outcome>((resolve) =>
        window.setTimeout(() => resolve({ places: [], ok: false }), 12000),
      ),
    ]);
    let settled = 0;
    let anyOk = false;
    let done = false;
    const onOutcome = (outcome: Outcome) => {
      if (seq.current !== mySeq || done) return;
      settled++;
      if (outcome.ok) anyOk = true;
      if (outcome.places.length) {
        done = true;
        setSuggestions(outcome.places);
        setOpen(true);
        setSearching(false);
        return;
      }
      if (settled >= 2) {
        done = true;
        setSuggestions([]);
        setOpen(true);
        setSearching(false);
        if (!anyOk) {
          setSearchError(
            "Recherche d'adresse impossible pour le moment (connexion ou service d'adresses). Vérifie ta connexion puis réessaie.",
          );
        }
      }
    };
    void direct.then(onOutcome);
    void server.then(onOutcome);
  };

  const handleChange = (value: string) => {
    setText(value);
    if (place && value !== place.label) onPick(null);
    if (timer.current) window.clearTimeout(timer.current);
    const coords = parseCoordinates(value);
    if (coords) {
      setSuggestions([]);
      setOpen(false);
      onPick(coords);
      return;
    }
    if (value.trim().length < 3) {
      seq.current++;
      setSearching(false);
      setSearchError("");
      setSuggestions([]);
      setOpen(false);
      return;
    }
    // Retour visible immédiat dès la frappe (indicateur « Recherche
    // d'adresses en cours… »), puis recherche automatique.
    setSearching(true);
    setSearchError("");
    setOpen(true);
    timer.current = window.setTimeout(() => runSearch(value.trim()), 250);
  };

  const pick = (p: Place) => {
    setText(p.label);
    setOpen(false);
    setSuggestions([]);
    onPick(p);
  };

  const startMic = () => {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setMicState("error");
      setMicMessage(
        "Micro non disponible sur cet appareil/navigateur. Sur iPhone, essaie Safari ; sinon tape l'adresse.",
      );
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "fr-FR";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setMicState("listening");
      setMicMessage("Je t'écoute… dis l'adresse " + label.toLowerCase() + ".");
      rec.onresult = (e) => {
        const transcript = e.results[0]?.[0]?.transcript || "";
        const cleaned = cleanDictation(transcript);
        setMicState("idle");
        setMicMessage("");
        if (cleaned) {
          setText(cleaned);
          onPick(null);
          runSearch(cleaned);
          inputRef.current?.focus();
        }
      };
      rec.onerror = (e) => {
        setMicState("error");
        setMicMessage(
          e.error === "not-allowed"
            ? "Micro refusé : autorise le micro pour ce site, ou tape l'adresse."
            : "Dictée interrompue, réessaie ou tape l'adresse.",
        );
      };
      rec.onend = () => setMicState((s) => (s === "listening" ? "idle" : s));
      rec.start();
    } catch {
      setMicState("error");
      setMicMessage("Micro non disponible sur cet appareil. Tape l'adresse.");
    }
  };

  const id = useMemo(
    () => "place-" + label.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Math.random().toString(36).slice(2, 7),
    [label],
  );

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <MapPin size={15} className="text-[var(--accent)]" aria-hidden />
        {label}
        {place && <CheckCircle2 size={15} className="text-[var(--ok)]" aria-label="Adresse choisie" />}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            {...FIELDS.searchPlaces.q}
            ref={inputRef}
            id={id}
            type="text"
            autoFocus={autoFocus}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            value={text}
            placeholder={placeholder}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && text.trim().length >= 3 && !place) {
                e.preventDefault();
                if (timer.current) window.clearTimeout(timer.current);
                runSearch(text.trim());
              }
            }}
            onFocus={(e) => {
              if (suggestions.length) setOpen(true);
              // Sur mobile, remonter le champ dans la moitié haute de
              // l'écran pour que les suggestions ne soient pas cachées
              // sous le clavier.
              const el = e.currentTarget;
              window.setTimeout(() => {
                const rect = el.getBoundingClientRect();
                if (window.innerWidth < 768 && rect.top > window.innerHeight * 0.4) {
                  el.scrollIntoView({ block: "start", behavior: "smooth" });
                }
              }, 300);
            }}
            onBlur={() => window.setTimeout(() => setOpen(false), 200)}
            className="w-full scroll-mt-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]"
          />
          {searching && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--dim)]">
              <span className="spinner" aria-label="Recherche en cours" />
            </span>
          )}
          {text && !searching && (
            <button
              type="button"
              aria-label={"Effacer " + label.toLowerCase()}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[var(--dim)]"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                seq.current++;
                setText("");
                setSuggestions([]);
                setSearchError("");
                setSearching(false);
                setOpen(false);
                onPick(null);
                inputRef.current?.focus();
              }}
            >
              <X size={17} />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={startMic}
          aria-label={"Dicter l'adresse " + label.toLowerCase() + " au micro"}
          aria-pressed={micState === "listening"}
          className={
            "flex w-12 shrink-0 items-center justify-center rounded-xl border " +
            (micState === "listening"
              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--navy)] dark:text-[var(--text)]")
          }
        >
          {micState === "error" ? <MicOff size={20} /> : <Mic size={20} />}
        </button>
      </div>
      {micMessage && (
        <p role="status" className="mt-1 text-sm text-[var(--dim)]">
          {micMessage}
        </p>
      )}
      {open && searching && suggestions.length === 0 && text.trim().length >= 3 && !place && (
        <p
          role="status"
          className="absolute left-0 right-14 top-full z-30 mt-1 flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm font-medium shadow-xl"
        >
          <span className="spinner" aria-hidden /> Recherche d'adresses en cours…
        </p>
      )}
      {open && suggestions.length > 0 && (
        <ul
          aria-label={"Suggestions pour " + label.toLowerCase()}
          className="absolute left-0 right-14 top-full z-30 mt-1 max-h-72 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
        >
          {searching && (
            <li className="flex items-center gap-2 px-3 py-2 text-sm text-[var(--dim)]" role="status">
              <span className="spinner" aria-hidden /> Recherche d'adresses en cours…
            </li>
          )}
          {suggestions.map((s, i) => (
            <li key={s.label + i}>
              <button
                type="button"
                className="flex w-full flex-col items-start px-3 py-2.5 text-left hover:bg-[var(--surface-alt)]"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick({ label: s.label, lat: s.lat, lng: s.lng })}
              >
                <span className="font-medium">{s.label}</span>
                {s.context && <span className="text-sm text-[var(--dim)]">{s.context}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {searchError && text.trim().length >= 3 && !place && (
        <div role="alert" className="mt-2 rounded-xl bg-[var(--danger-bg)] p-3 text-sm font-medium text-[var(--danger)]">
          <p>{searchError}</p>
          <button
            type="button"
            className="mt-2 rounded-lg bg-[var(--danger)] px-3 py-2 font-semibold text-white"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runSearch(text.trim())}
          >
            Réessayer la recherche
          </button>
        </div>
      )}
      {open && !searching && !searchError && suggestions.length === 0 && text.trim().length >= 3 && !place && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          Aucune adresse trouvée. Ajoute la ville ou le code postal, ou saisis des coordonnées GPS
          (ex. 43,4601 / 5,2476).
        </p>
      )}
    </div>
  );
}

// ---------- profil véhicule ----------

export function ProfileEditor({
  presets,
  profile,
  presetKey,
  onChange,
  savedTrucks,
  onPickSaved,
}: {
  presets: Preset[];
  profile: Profile;
  presetKey: string;
  onChange: (profile: Profile, presetKey: string) => void;
  savedTrucks?: { id: number; name: string; profile: Profile }[];
  onPickSaved?: (truck: { id: number; name: string; profile: Profile }) => void;
}) {
  const [open, setOpen] = useState(false);
  const num = (label: string, value: number, step: string, set: (n: number) => void) => (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        type="number"
        inputMode="decimal"
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => {
          const n = parseFloat(e.target.value.replace(",", "."));
          if (Number.isFinite(n)) set(n);
        }}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2"
      />
    </label>
  );
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Choix du véhicule">
        {presets
          .filter((p) => p.key === "32" || p.key === "44")
          .map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={presetKey === p.key}
              onClick={() =>
                onChange(
                  { ...p.profile, hazmat: profile.hazmat, adrClass: profile.adrClass, product: profile.product },
                  p.key,
                )
              }
              className={
                "rounded-xl px-4 py-2.5 font-display text-lg font-semibold uppercase tracking-wide " +
                (presetKey === p.key
                  ? "bg-[var(--navy)] text-white dark:bg-[var(--accent)] dark:text-[var(--on-accent)]"
                  : "bg-[var(--surface-alt)] text-[var(--text)]")
              }
            >
              {p.key === "32" ? "Camion 32 t" : "Semi-remorque 44 t"}
            </button>
          ))}
        <select
          aria-label="Autre véhicule"
          value={["32", "44"].includes(presetKey) ? "" : presetKey}
          onChange={(e) => {
            const p = presets.find((x) => x.key === e.target.value);
            if (p) {
              // Le choix ADR du chauffeur est conservé quel que soit le véhicule.
              onChange(
                { ...p.profile, hazmat: profile.hazmat, adrClass: profile.adrClass, product: profile.product },
                p.key,
              );
            }
          }}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
        >
          <option value="">Autre véhicule…</option>
          {presets
            .filter((p) => p.key !== "32" && p.key !== "44")
            .map((p) => (
              <option key={p.key} value={p.key}>
                {p.profile.name}
              </option>
            ))}
        </select>
        {savedTrucks && savedTrucks.length > 0 && onPickSaved && (
          <select
            aria-label="Mes camions sauvegardés"
            value=""
            onChange={(e) => {
              const t = savedTrucks.find((x) => String(x.id) === e.target.value);
              if (t) onPickSaved(t);
            }}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
          >
            <option value="">Mes camions…</option>
            {savedTrucks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({fmtT(t.profile.weight)})
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="mt-3 rounded-xl bg-[var(--surface-alt)] p-3">
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Matières dangereuses transportées (ADR)
          <select
            aria-label="Classe de matières dangereuses ADR"
            value={profile.hazmat ? adrClassInfo(profile.adrClass).key : "none"}
            onChange={(e) => {
              const value = e.target.value;
              if (value === "none") {
                onChange({ ...profile, hazmat: false }, presetKey);
                return;
              }
              const info = adrClassInfo(value);
              const productIsDefault =
                !profile.product.trim() ||
                ADR_CLASSES.some((c) => c.defaultProduct === profile.product.trim());
              onChange(
                {
                  ...profile,
                  hazmat: true,
                  adrClass: info.key,
                  product: productIsDefault ? info.defaultProduct : profile.product,
                },
                presetKey,
              );
            }}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base font-medium"
          >
            <option value="none">Pas de matières dangereuses</option>
            {ADR_CLASSES.map((c) => (
              <option key={c.key} value={c.key}>
                Classe {c.key} — {c.label}
              </option>
            ))}
          </select>
        </label>
        {profile.hazmat ? (
          <>
            <p className="mt-2 text-sm text-[var(--dim)]">
              Exemples : {adrClassInfo(profile.adrClass).examples}. {adrClassInfo(profile.adrClass).note}{" "}
              Le calcul évite les interdictions matières dangereuses répertoriées, et les alertes
              (tunnels, « Autorisation nécessaire ici ») s'adaptent à cette classe.
            </p>
            <label className="mt-2 flex flex-col gap-1 text-sm font-medium">
              Produit transporté
              <input
                {...FIELDS.computeRoute.profile.product}
                type="text"
                value={profile.product}
                aria-label="Produit transporté"
                placeholder={adrClassInfo(profile.adrClass).examples}
                onChange={(e) => onChange({ ...profile, product: e.target.value }, presetKey)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2"
              />
            </label>
          </>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Aucune restriction ADR ne sera appliquée au calcul ni aux alertes.
          </p>
        )}
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="mt-2 flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="text-sm">
          <span className="font-semibold">{profile.name}</span>
          <span className="text-[var(--dim)]"> — {profileSpecs(profile)}</span>
        </span>
        <ChevronDown size={18} className={open ? "rotate-180 transition" : "transition"} aria-hidden />
      </button>
      {open && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {num("Poids total (t)", profile.weight, "0.5", (n) => onChange({ ...profile, weight: n }, "custom"))}
          {num("Hauteur (m)", profile.height, "0.05", (n) => onChange({ ...profile, height: n }, "custom"))}
          {num("Largeur (m)", profile.width, "0.05", (n) => onChange({ ...profile, width: n }, "custom"))}
          {num("Longueur (m)", profile.length, "0.5", (n) => onChange({ ...profile, length: n }, "custom"))}
          {num("Charge par essieu (t)", profile.axle, "0.5", (n) => onChange({ ...profile, axle: n }, "custom"))}
          {num("Nombre d'essieux", profile.axles, "1", (n) =>
            onChange({ ...profile, axles: Math.round(n) }, "custom"),
          )}
        </div>
      )}
    </div>
  );
}

// ---------- résultat d'un calcul ----------

function fitView(points: [number, number][]): { center: { lat: number; lng: number }; zoom: number } {
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const p of points) {
    minLat = Math.min(minLat, p[0]);
    maxLat = Math.max(maxLat, p[0]);
    minLng = Math.min(minLng, p[1]);
    maxLng = Math.max(maxLng, p[1]);
  }
  const latSpan = Math.max(maxLat - minLat, 0.02);
  const lngSpan = Math.max(maxLng - minLng, 0.02);
  let zoom = Math.floor(Math.min(Math.log2(360 / (lngSpan * 1.35)), Math.log2(180 / (latSpan * 1.35))));
  zoom = Math.max(4, Math.min(15, zoom));
  return { center: { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }, zoom };
}

export function RouteMap({
  places,
  result,
  followCenter,
  truckPosition,
  mapClassName,
}: {
  places: Place[];
  result: RouteResult;
  /** Mode conduite : centre suivi en direct (le camion). */
  followCenter?: { lat: number; lng: number } | null;
  /** Mode conduite : position du camion (point bleu). */
  truckPosition?: { lat: number; lng: number } | null;
  /** Hauteur de la carte (mode conduite : plus grande). */
  mapClassName?: string;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const points = useMemo(
    () => result.legs.flatMap((l) => l.points),
    [result],
  );
  const mapPlaces = useMemo(
    () =>
      places.map((p, i) => ({
        label:
          i === 0 ? "Départ" : i === places.length - 1 ? "Arrivée" : "Étape " + i,
        lat: p.lat,
        lng: p.lng,
      })),
    [places],
  );
  const overlays = useMemo(() => {
    if (points.length < 2) return [];
    const dashed = result.verdict === "vl" || result.verdict === "difficult";
    return [
      {
        id: "route",
        data: {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: points.map((pt) => [pt[1], pt[0]]),
          },
        },
        layers: [
          {
            id: "route-casing",
            type: "line",
            source: "route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 },
          },
          {
            id: "route-line",
            type: "line",
            source: "route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": dashed ? "#e8590c" : "#0b5fa5",
              "line-width": 5.5,
              ...(dashed ? { "line-dasharray": [1.6, 1.1] } : {}),
            },
          },
        ],
      },
    ];
  }, [points, result.verdict]);

  if (unavailable) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="font-semibold">Carte indisponible sur cet appareil</p>
        <ul className="mt-2 space-y-1 text-sm">
          {places.map((p, i) => (
            <li key={i}>
              <span className="font-semibold">
                {i === 0 ? "Départ" : i === places.length - 1 ? "Arrivée" : "Étape " + i} :
              </span>{" "}
              {p.label}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const view = points.length >= 2 ? fitView(points) : fitView(places.map((p) => [p.lat, p.lng] as [number, number]));
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border)]">
      <MapViewer
        places={mapPlaces}
        overlays={overlays}
        center={view.center}
        zoom={view.zoom}
        followCenter={followCenter}
        truckPosition={truckPosition}
        baseStyle="light"
        className={mapClassName ?? "h-[340px] w-full sm:h-[420px]"}
        onUnavailable={() => setUnavailable(true)}
        marker={(_place, index) => {
          const letter = index === 0 ? "A" : index === places.length - 1 ? "B" : String(index);
          const bg = index === places.length - 1 ? "#f97316" : "#0b2545";
          return (
            '<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:' +
            bg +
            ';color:#fff;font-weight:700;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">' +
            letter +
            "</div>"
          );
        }}
      />
    </div>
  );
}

function AlertCard({ alert }: { alert: RouteResult["alerts"][number] }) {
  const [open, setOpen] = useState(alert.derogation);
  const styles = {
    red: "border-[var(--danger)] bg-[var(--danger-bg)]",
    orange: "border-[var(--warn)] bg-[var(--warn-bg)]",
    green: "border-[var(--ok)] bg-[var(--ok-bg)]",
  } as const;
  const Icon = alert.sev === "red" ? Ban : alert.sev === "orange" ? AlertTriangle : CheckCircle2;
  return (
    <div className={"rounded-xl border-l-4 border border-[var(--border)] p-3 " + styles[alert.sev]}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-2 text-left"
      >
        <Icon size={20} className="mt-0.5 shrink-0" aria-hidden />
        <span className="flex-1">
          <span className="font-semibold">{alert.title}</span>
          <span className="block text-sm text-[var(--dim)]">
            <MapPin size={13} className="mr-1 inline" aria-hidden />
            {alert.where}
            {alert.cumKm > 0 ? " · à environ " + fmtNum(alert.cumKm, 1) + " km du départ" : ""}
            {alert.travelled ? " · sur ton itinéraire" : ""}
          </span>
        </span>
        <ChevronDown size={18} className={open ? "rotate-180 transition" : "transition"} aria-hidden />
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 pl-7 text-sm">
          {alert.lines.map(([k, v], i) => (
            <p key={i}>
              <span className="font-semibold">{k} :</span> {v}
            </p>
          ))}
          {alert.link && (
            <p>
              <a
                href={alert.link}
                target="_blank"
                rel="noopener"
                className="font-medium text-[var(--navy)] underline dark:text-[var(--accent)]"
              >
                Voir le jeu de données sur data.gouv.fr
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function SourcesPanel({ result, profile }: { result: RouteResult; profile?: Profile }) {
  const { osm, dataGouv, dialog } = result.sources;
  return (
    <section
      aria-label="Sources vérifiées"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm"
    >
      <h3 className="font-display text-xl font-semibold uppercase tracking-wide">Sources vérifiées</h3>
      <p className="mt-1 text-[var(--dim)]">
        Vérifié le {fmtDateTime(result.sources.checkedAt)}. Les limitations sont cherchées sur tout
        le trajet, partout en France.
      </p>
      <ul className="mt-2 space-y-2">
        <li>
          <span className="font-semibold">OpenStreetMap (source principale, toute la France) :</span>{" "}
          {osm.error
            ? "la recherche des limitations (maxweight, gabarit, interdictions) n'a pas répondu — le parcours reste à vérifier, aucune absence de limitation n'est affirmée."
            : "limitations de tonnage, ponts bas et interdictions cherchés le long des " +
              fmtNum(osm.routeKm, 1) +
              " km du trajet" +
              (osm.failedChunks > 0
                ? " ; " + osm.failedChunks + " tronçon(s) de recherche sans réponse, vérification partielle."
                : ".")}{" "}
          Une limitation absente de la carte peut exister sur place : la signalisation fait foi.
        </li>
        <li>
          <span className="font-semibold">data.gouv.fr (complément par territoire) :</span>{" "}
          {dataGouv.catalogError
            ? "catalogue injoignable au moment du calcul."
            : dataGouv.datasets.length === 0
              ? "aucun jeu de données « limitations de tonnage » lisible pour les départements traversés" +
                (dataGouv.departments.length ? " (" + dataGouv.departments.join(", ") + ")" : "") +
                " — OpenStreetMap reste la source pour cette zone."
              : dataGouv.datasets
                  .map(
                    (d) =>
                      "« " + d.title + " »" + (d.org ? " (" + d.org + ")" : "") + " : " +
                      (d.status === "read"
                        ? d.features + " limitations lues, " + d.near + " près du trajet"
                        : d.status === "error"
                          ? "jeu illisible au moment du calcul"
                          : "pas de format lisible automatiquement"),
                  )
                  .join(" ; ") + "."}
        </li>
        <li>
          <span className="font-semibold">DiaLog (arrêtés officiels, DGITM) :</span>{" "}
          {dialog.status === "error"
            ? "données non disponibles au moment du calcul — la zone n'a pas pu être vérifiée dans les arrêtés officiels."
            : dialog.status === "loading"
              ? "données en cours de chargement — la zone n'a pas encore été vérifiée dans les arrêtés officiels."
              : dialog.regulations === 0
                ? "aucun arrêté de tonnage lu dans le flux national."
                : dialog.near === 0
                  ? "aucun arrêté de tonnage pour ce secteur (" + dialog.regulations + " arrêtés lus au niveau national) — la commune n'a peut-être pas numérisé ses arrêtés, à vérifier sur place."
                  : dialog.near + " arrêté(s) de tonnage près du trajet, sur " + dialog.regulations + " lus au niveau national."}{" "}
          Les restrictions DiaLog n'ont pas de valeur juridique, seul l'arrêté fait foi ; la
          signalisation sur place fait foi.{" "}
          <a
            href="https://dialog.beta.gouv.fr/carte"
            target="_blank"
            rel="noopener"
            className="font-medium text-[var(--navy)] underline dark:text-[var(--accent)]"
          >
            Voir la carte DiaLog
          </a>
        </li>
        <li>
          <span className="font-semibold">Itinéraire :</span> calculateur poids lourd OpenStreetMap
          (Valhalla), avec le poids et le gabarit du véhicule choisi
          {profile?.hazmat
            ? ", en évitant les interdictions matières dangereuses répertoriées. Limite à connaître : le calculateur ne distingue pas les classes ADR entre elles, il évite les interdictions génériques ; c'est la classe " +
              adrClassInfo(profile.adrClass).key +
              " choisie qui est appliquée aux alertes et aux restrictions de tunnels ci-dessus. Un tunnel interdit à ta classe mais autorisé à d'autres peut donc rester dans l'itinéraire : il est alors signalé en rouge « Autorisation nécessaire ici », ne t'y engage pas."
            : ", sans matières dangereuses."}
        </li>
        <li>
          <span className="font-semibold">CO2 estimé :</span> à partir de la distance du trajet
          et d'une consommation moyenne de gazole selon le PTAC du véhicule (de 7 L/100 km pour un
          VL à 33 L/100 km pour une semi 44 t), multipliée par le facteur de la Base Carbone de
          l'ADEME : 3,10 kg de CO2e par litre de gazole (cycle de vie). C'est une estimation, pas
          une mesure : la consommation réelle dépend du chargement, du relief et de la conduite.
        </li>
      </ul>
    </section>
  );
}

export function ResultView({
  places,
  profile,
  result,
  title,
  showSheet = true,
}: {
  places: Place[];
  profile: Profile;
  result: RouteResult;
  title: string;
  showSheet?: boolean;
}) {
  const style = VERDICT_STYLE[result.verdict];
  const [voiceOn, setVoiceOn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showManeuvers, setShowManeuvers] = useState(true);
  const spokenFor = useRef<string>("");

  // Voix : pour un parcours difficile, on dit d'abord que l'accès reste
  // possible avec la dérogation (ou l'autorisation) — le véhicule plus
  // petit n'est que l'alternative.
  const weightDerog = result.alerts.some((a) => a.derogation && a.kind === "weight");
  const hazmatDerog = result.alerts.some((a) => a.derogation && a.kind === "hazmat");
  const voicePhrase =
    result.verdict === "vl"
      ? "Accès V L uniquement, type voiture. " + (result.verdictLines[1] || "")
      : result.verdict === "blocked"
        ? "Accès impossible en véhicule. " + (result.verdictLines[1] || result.verdictLines[0] || "")
        : result.verdict === "difficult"
          ? "Parcours difficile. " +
            (weightDerog
              ? "Accès possible en " + fmtT(profile.weight) + " avec une dérogation de tonnage. " +
                (result.recommendedVehicle
                  ? "Sinon, véhicule à engager : " + result.recommendedVehicle.name + "."
                  : "")
              : hazmatDerog
                ? "Accès possible avec une autorisation de livraison. "
                : result.recommendedVehicle
                  ? "Véhicule à engager : " + result.recommendedVehicle.name + "."
                  : "")
          : null;

  useEffect(() => {
    if (!voicePhrase || !voiceOn) return;
    const key = result.sources.checkedAt + result.verdict;
    if (spokenFor.current === key) return;
    spokenFor.current = key;
    speakOnce(voicePhrase);
  }, [voicePhrase, voiceOn, result]);

  const sheet = routeSheetText({ title, places, profile, result });
  const hasGeometry = routePoints(result).length >= 2;

  const copySheet = async () => {
    try {
      await navigator.clipboard.writeText(sheet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const downloadSheet = () => {
    const blob = new Blob([sheet], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "feuille-de-route-access-truck.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Verdict d'accès"
        className="rounded-2xl border border-[var(--border)] p-4"
        style={{ background: style.bg }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2
              className="font-display text-4xl font-bold uppercase leading-none tracking-wide"
              style={{ color: style.fg }}
            >
              {result.verdictTitle}
            </h2>
            {result.totalDistanceKm != null && result.totalDurationSec != null && (
              <p className="mt-2 flex items-center gap-2 font-semibold">
                <RouteIcon size={18} aria-hidden />
                {fmtDist(result.totalDistanceKm)} · environ {fmtTime(result.totalDurationSec)} de
                conduite
              </p>
            )}
            {result.totalDistanceKm != null && (
              <p className="mt-1 text-sm font-medium">
                CO2 estimé : {co2Line(result.totalDistanceKm, profile.weight)}
              </p>
            )}
          </div>
          {voicePhrase &&
            (voiceAvailable() ? (
              <button
                type="button"
                aria-pressed={voiceOn}
                onClick={() => {
                  if (voiceOn) {
                    stopVoice();
                    setVoiceOn(false);
                  } else {
                    setVoiceOn(true);
                    speakOnce(voicePhrase);
                  }
                }}
                className="flex items-center gap-2 rounded-xl bg-[var(--surface)] px-3 py-2 text-sm font-semibold"
              >
                {voiceOn ? <Volume2 size={17} aria-hidden /> : <VolumeX size={17} aria-hidden />}
                {voiceOn ? "Voix activée — couper" : "Voix coupée — réactiver"}
              </button>
            ) : (
              <p className="max-w-[240px] text-sm text-[var(--dim)]">
                Voix indisponible sur cet appareil : ce navigateur ne propose pas de synthèse vocale.
              </p>
            ))}
        </div>
        <div className="mt-2 space-y-1.5">
          {result.verdictLines.map((l, i) => (
            <p key={i}>{l}</p>
          ))}
        </div>
        {result.recommendedVehicle && (
          <div className="mt-3 rounded-xl bg-[var(--surface)] p-3">
            <p className="text-sm font-semibold uppercase tracking-wide text-[var(--dim)]">
              Véhicule à engager
            </p>
            <p className="font-display text-2xl font-bold">{result.recommendedVehicle.name}</p>
            <p className="text-sm">{result.recommendedVehicle.specs}</p>
            <p className="text-sm text-[var(--dim)]">{result.recommendedVehicle.use}</p>
          </div>
        )}
        {result.derogationLines.length > 0 && (
          <div className="mt-3 space-y-2">
            {result.derogationLines.map((l, i) => (
              <p key={i} className="flex gap-2 rounded-xl bg-[var(--surface)] p-3 font-medium">
                <AlertTriangle size={19} className="mt-0.5 shrink-0 text-[var(--warn)]" aria-hidden />
                <span>{l}</span>
              </p>
            ))}
          </div>
        )}
      </section>

      <RouteMap places={places} result={result} />

      <section aria-label="Tronçons" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-display text-xl font-semibold uppercase tracking-wide">
          {result.legs.length > 1 ? "Tronçons, dans l'ordre donné" : "Trajet"}
        </h3>
        <ol className="mt-2 space-y-3">
          {result.legs.map((leg, i) => (
            <li key={i} className="border-b border-[var(--border)] pb-3 last:border-0 last:pb-0">
              <p className="font-medium">
                <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--navy)] text-sm font-bold text-white">
                  {i + 1}
                </span>
                {leg.fromLabel} → {leg.toLabel}
              </p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {leg.distanceKm != null && leg.durationSec != null
                  ? fmtDist(leg.distanceKm) + " · " + fmtTime(leg.durationSec) + " · "
                  : "Pas d'itinéraire · "}
                {leg.vehicleName} ·{" "}
                <span className="font-semibold" style={{ color: VERDICT_STYLE[leg.status === "error" ? "error" : leg.status].fg }}>
                  {leg.status === "ok"
                    ? "Accès possible"
                    : leg.status === "difficult"
                      ? "Parcours difficile"
                      : leg.status === "vl"
                        ? "Accès VL uniquement"
                        : leg.status === "blocked"
                          ? "Accès impossible"
                          : "Calcul impossible"}
                </span>
              </p>
              {leg.reason && <p className="mt-1 text-sm">{leg.reason}</p>}
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-label="Descriptif de l'itinéraire, étape par étape"
        className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-xl font-semibold uppercase tracking-wide">
            <Navigation size={19} className="text-[var(--accent)]" aria-hidden />
            Descriptif de l'itinéraire, étape par étape
          </h3>
          <button
            type="button"
            aria-expanded={showManeuvers}
            onClick={() => setShowManeuvers(!showManeuvers)}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold"
          >
            {showManeuvers ? "Masquer" : "Afficher"}
            <ChevronDown size={16} className={showManeuvers ? "rotate-180 transition" : "transition"} aria-hidden />
          </button>
        </div>
        {showManeuvers &&
          result.legs.map((leg, legIndex) => {
            let cumKm = 0;
            return (
              <div key={legIndex} className={legIndex > 0 ? "mt-5" : "mt-3"}>
                {result.legs.length > 1 && (
                  <h4 className="font-semibold">
                    Tronçon {legIndex + 1} : {leg.fromLabel} → {leg.toLabel}
                    {leg.distanceKm != null && leg.durationSec != null
                      ? " — " + fmtDist(leg.distanceKm) + ", " + fmtTime(leg.durationSec)
                      : ""}
                  </h4>
                )}
                {leg.maneuvers.length === 0 ? (
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    Descriptif non fourni par le calculateur pour ce tronçon.
                  </p>
                ) : (
                  <ol className="mt-2 space-y-0">
                    {leg.maneuvers.map((m, i) => {
                      cumKm += m.lengthKm;
                      const isLast = i === leg.maneuvers.length - 1;
                      return (
                        <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                          {!isLast && (
                            <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-24px)] w-0.5 bg-[var(--border)]" />
                          )}
                          <span
                            aria-hidden
                            className="z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--navy)] text-xs font-bold text-white"
                          >
                            {i + 1}
                          </span>
                          <span className="min-w-0 pt-0.5">
                            <span className="block">{m.instruction}</span>
                            {(m.lengthKm > 0 || cumKm > 0) && (
                              <span className="block text-sm text-[var(--dim)]">
                                {m.lengthKm > 0 ? "Sur " + fmtDist(m.lengthKm) : ""}
                                {i > 0 && cumKm > 0
                                  ? (m.lengthKm > 0 ? " · " : "") + "à " + fmtDist(cumKm) + " du départ du tronçon"
                                  : ""}
                              </span>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            );
          })}
      </section>

      {result.adrReminder && (
        <section
          aria-label="Rappel matières dangereuses"
          className="rounded-2xl border border-[var(--warn)] bg-[var(--warn-bg)] p-4"
        >
          <h3 className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={19} aria-hidden /> {result.adrReminder.title}
          </h3>
          <div className="mt-2 space-y-1.5 text-sm">
            {result.adrReminder.lines.map(([k, v], i) => (
              <p key={i}>
                <span className="font-semibold">{k} :</span> {v}
              </p>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Limitations et interdictions" className="space-y-2">
        <h3 className="font-display text-xl font-semibold uppercase tracking-wide">
          Limitations et interdictions sur le trajet
        </h3>
        {result.alerts.length === 0 ? (
          <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
            {result.sources.osm.error
              ? "La recherche des limitations n'a pas répondu : aucune conclusion possible sur ce trajet. Réessaie le calcul dans un instant et vérifie la signalisation sur place."
              : "Aucune limitation de tonnage, de gabarit ou interdiction répertoriée sur ce trajet dans les sources consultées. La signalisation sur place fait foi."}
          </p>
        ) : (
          result.alerts.map((a, i) => <AlertCard key={a.title + i} alert={a} />)
        )}
      </section>

      {result.stops.length > 0 && (
        <section
          aria-label="Aires de repos et stations-service"
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <h3 className="font-display text-xl font-semibold uppercase tracking-wide">
            Aires et stations sur le trajet
          </h3>
          <p className="mt-1 text-sm text-[var(--dim)]">
            À moins de 500 m de l'itinéraire, dans l'ordre du trajet (OpenStreetMap).
          </p>
          <ul className="mt-3 space-y-2">
            {result.stops.map((s, i) => (
              <li key={s.type + "-" + s.cumKm + "-" + i} className="flex items-center gap-3">
                {s.type === "fuel" ? (
                  <Fuel size={18} className="shrink-0 text-[var(--accent)]" aria-hidden />
                ) : (
                  <Coffee size={18} className="shrink-0 text-[var(--accent)]" aria-hidden />
                )}
                <span className="shrink-0 font-semibold">À {fmtDist(s.cumKm)}</span>
                <span>
                  {s.label}
                  {s.name ? " — " + s.name : ""}
                  {s.distM >= 100 && (
                    <span className="text-sm text-[var(--dim)]"> · à {s.distM} m de la route</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SourcesPanel result={result} profile={profile} />

      {showSheet && (
        <section aria-label="Feuille de route" className="print-sheet rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h3 className="font-display text-xl font-semibold uppercase tracking-wide">Feuille de route</h3>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed">{sheet}</pre>
          <div className="no-print mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copySheet}
              className="flex items-center gap-2 rounded-xl bg-[var(--navy)] px-4 py-2.5 font-semibold text-white"
            >
              <Copy size={17} aria-hidden /> {copied ? "Copiée !" : "Copier"}
            </button>
            <a
              href={"sms:?&body=" + encodeURIComponent(sheet)}
              className="flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-white"
            >
              <Send size={17} aria-hidden /> Envoyer par SMS
            </a>
            <a
              href={"mailto:?subject=" + encodeURIComponent("Feuille de route Access Truck — " + title) + "&body=" + encodeURIComponent(sheet)}
              className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold"
            >
              <Send size={17} aria-hidden /> Envoyer par mail
            </a>
            <button
              type="button"
              onClick={downloadSheet}
              className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold"
            >
              <Download size={17} aria-hidden /> Télécharger
            </button>
            <button
              type="button"
              onClick={() => downloadGpx(result, title)}
              disabled={!hasGeometry}
              title={
                hasGeometry
                  ? "Télécharger le tracé de l'itinéraire en fichier GPX, pour un GPS ou une appli de navigation"
                  : "Pas de tracé à exporter pour cet itinéraire"
              }
              className="flex items-center gap-2 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold disabled:opacity-50"
            >
              <Download size={17} aria-hidden /> Télécharger le GPX
            </button>
            <span className="flex items-center gap-2 px-2 text-sm text-[var(--dim)]">
              <Printer size={16} aria-hidden /> Pour imprimer : menu du navigateur → Imprimer.
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
