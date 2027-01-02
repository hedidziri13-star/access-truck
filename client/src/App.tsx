import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Building2,
  CheckCircle2,
  Download,
  HelpCircle,
  Home,
  LayoutDashboard,
  LogOut,
  Mail,
  Navigation,
  Package,
  Plus,
  Route as RouteIcon,
  Save,
  Scale,
  ShieldCheck,
  Trash2,
  Truck as TruckIcon,
  Users,
  X,
} from "lucide-react";
import { SafeAreaTopScrim } from "./safe-area";
import { actionFields } from "./fields";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();
import { Logo, PlaceInput, ProfileEditor, ResultView } from "./components";
import { readOfflineRoute, saveOfflineRoute, useOnlineStatus, type OfflineRoute } from "./offline";
import { DrivingMode } from "./driving";
import {
  computeChargement,
  craneMomentTm,
  craneType,
  craneWeightKg,
  fmtBed,
  fmtCraneT,
  fmtFloorM,
  fmtItemDims,
  fmtKg,
  fmtM3,
  itemVolumeM3,
  type ChargementItem,
} from "./chargement";
import {
  ADR_CLASSES,
  adrClassInfo,
  adrLabel,
  downloadGpx,
  fmtDateTime,
  fmtDist,
  fmtNum,
  fmtT,
  fmtTime,
  profileSpecs,
  routePoints,
  routeSheetText,
  VERDICT_STYLE,
  type Place,
  type Preset,
  type Profile,
  type RouteResult,
  type Truck,
  type User,
} from "./lib";

// localStorage peut être refusé dans certains navigateurs/iframes
// (version publiée) : la session doit quand même fonctionner en mémoire.
function readToken(): string {
  try {
    return localStorage.getItem("at_token") || "";
  } catch {
    return "";
  }
}
function writeToken(token: string) {
  try {
    if (token) localStorage.setItem("at_token", token);
    else localStorage.removeItem("at_token");
  } catch {
    // session gardée en mémoire seulement
  }
}

type Screen =
  | "accueil"
  | "itineraire"
  | "tournee"
  | "camions"
  | "chargement"
  | "admin"
  | "legal"
  | "contact"
  | "aide";

const FALLBACK_PRESETS: Preset[] = [
  { key: "44", profile: { name: "Semi-remorque 44 t", weight: 44, height: 4, width: 2.55, length: 16.5, axle: 11.5, axles: 5, hazmat: false, adrClass: "3", product: "" } },
  { key: "32", profile: { name: "Camion 32 t", weight: 32, height: 3.8, width: 2.55, length: 12, axle: 11.5, axles: 4, hazmat: false, adrClass: "3", product: "" } },
  { key: "26", profile: { name: "Porteur 26 t (3 essieux)", weight: 26, height: 3.6, width: 2.55, length: 10, axle: 11.5, axles: 3, hazmat: false, adrClass: "3", product: "" } },
  { key: "19", profile: { name: "Porteur 19 t (2 essieux)", weight: 19, height: 3.4, width: 2.55, length: 8.5, axle: 10, axles: 2, hazmat: false, adrClass: "3", product: "" } },
  { key: "12", profile: { name: "Porteur 12 t", weight: 12, height: 3.2, width: 2.5, length: 7.5, axle: 8, axles: 2, hazmat: false, adrClass: "3", product: "" } },
  { key: "7.5", profile: { name: "Petit porteur 7,5 t", weight: 7.5, height: 3, width: 2.3, length: 6.5, axle: 6, axles: 2, hazmat: false, adrClass: "3", product: "" } },
  { key: "3.5", profile: { name: "Fourgon 3,5 t", weight: 3.5, height: 2.7, width: 2.05, length: 5.9, axle: 2.5, axles: 2, hazmat: false, adrClass: "3", product: "" } },
  { key: "vl", profile: { name: "Véhicule léger (voiture)", weight: 1.5, height: 1.9, width: 1.9, length: 4.5, axle: 1, axles: 2, hazmat: false, adrClass: "3", product: "", auto: true } },
];

function truckToProfile(t: Truck): Profile {
  return {
    name: t.name,
    weight: t.weight,
    height: t.height,
    width: t.width,
    length: t.length,
    axle: t.axle,
    axles: t.axles,
    hazmat: t.hazmat,
    adrClass: t.adrClass,
    product: t.product,
  };
}

/** Un camion de la flotte recommandée par « Matériel à transporter ». */
interface FleetTruck {
  key: string;
  profile: Profile;
}

/** Résumé d'une flotte : « 3 × Camion 32 t » ou « Semi-remorque 44 t, Camion 32 t ». */
function fleetSummary(fleet: FleetTruck[]): string {
  const counts = new Map<string, { name: string; n: number }>();
  for (const f of fleet) {
    const c = counts.get(f.key);
    if (c) c.n += 1;
    else counts.set(f.key, { name: f.profile.name, n: 1 });
  }
  return [...counts.values()]
    .map((c) => (c.n > 1 ? c.n + " × " : "") + c.name)
    .join(", ");
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-base outline-none focus:border-[var(--accent)]";
const primaryBtn =
  "flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 font-display text-xl font-semibold uppercase tracking-wide text-white disabled:opacity-50";
const navyBtn =
  "flex items-center justify-center gap-2 rounded-xl bg-[var(--navy)] px-4 py-2.5 font-semibold text-white disabled:opacity-50";

export function App() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string>(readToken);
  const [screen, setScreen] = useState<Screen>("accueil");
  // Flotte recommandée par « Matériel à transporter », à envoyer vers
  // l'itinéraire (1 camion) ou la tournée (plusieurs camions).
  const [routeFleet, setRouteFleet] = useState<FleetTruck[] | null>(null);
  const goRouteWithFleet = (fleet: FleetTruck[]) => {
    setRouteFleet(fleet);
    setScreen(fleet.length === 1 ? "itineraire" : "tournee");
  };

  const me = useQuery({
    queryKey: ["me", token],
    queryFn: () => api.me({ token: token || undefined }),
  });
  const presetsQuery = useQuery({ queryKey: ["presets"], queryFn: () => api.getPresets({}) });
  const presets = presetsQuery.data?.presets || FALLBACK_PRESETS;
  const settingsQuery = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}) });

  const user: User | null = me.data?.user || null;
  const isSpaceOwner = !!me.data?.isSpaceOwner;
  const isAdmin = isSpaceOwner || user?.role === "owner";

  const trucksQuery = useQuery({
    queryKey: ["trucks", token],
    queryFn: () => api.listTrucks({ token }),
    enabled: !!user,
  });
  const savedQuery = useQuery({
    queryKey: ["saved", token],
    queryFn: () => api.listSavedRoutes({ token }),
    enabled: !!user,
  });
  const trucks = trucksQuery.data?.trucks || [];
  const saved = savedQuery.data?.routes || [];

  const setSession = (newToken: string) => {
    writeToken(newToken);
    setToken(newToken);
    setScreen("accueil");
    queryClient.invalidateQueries();
  };
  const logout = async () => {
    try {
      await api.logout({ token });
    } catch {
      // session déjà fermée
    }
    writeToken("");
    setToken("");
    setScreen("accueil");
    queryClient.invalidateQueries();
  };

  const publicScreen = screen === "legal" || screen === "contact" || screen === "aide";
  const online = useOnlineStatus();

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--navy)" />
      <header className="no-print bg-[var(--navy)] text-white shadow-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button type="button" onClick={() => setScreen("accueil")} aria-label="Accueil Access Truck">
            <Logo />
          </button>
          {user ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden text-sm text-white/80 sm:block">
                {user.name}
                {user.company ? " · " + user.company : ""}
                {user.role === "owner" ? " · Propriétaire" : ""}
              </span>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setScreen("admin")}
                  className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
                >
                  <LayoutDashboard size={16} aria-hidden /> Tableau de bord
                </button>
              )}
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"
              >
                <LogOut size={16} aria-hidden /> Déconnexion
              </button>
            </div>
          ) : (
            <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-bold uppercase tracking-wide">
              Phase de test
            </span>
          )}
        </div>
        {user && (
          <nav aria-label="Navigation principale" className="border-t border-white/10">
            <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 py-2">
              {(
                [
                  ["accueil", "Accueil", Home],
                  ["itineraire", "Itinéraire", RouteIcon],
                  ["chargement", "Matériel à transporter", Package],
                  ["tournee", "Tournée", Users],
                  ["camions", "Mes camions", TruckIcon],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  aria-current={screen === key ? "page" : undefined}
                  onClick={() => setScreen(key)}
                  className={
                    "flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 font-display text-lg font-semibold uppercase tracking-wide " +
                    (screen === key ? "bg-[var(--accent)] text-white" : "text-white/85 hover:bg-white/10")
                  }
                >
                  <Icon size={17} aria-hidden /> {label}
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>

      {!online && (
        <div
          role="status"
          className="bg-[var(--warn-bg)] px-4 py-2 text-center text-sm font-semibold text-[var(--warn)]"
        >
          Hors-ligne : le trajet enregistré reste consultable, mais le recalcul est impossible
          sans réseau.
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 pb-10 pt-5">
        {me.isPending ? (
          <p className="py-16 text-center text-[var(--dim)]">
            <span className="spinner mr-2" aria-hidden /> Chargement d'Access Truck…
          </p>
        ) : !user && !publicScreen ? (
          <AuthScreen
            hasAnyAccount={!!me.data?.hasAnyAccount}
            emailConfigured={settingsQuery.data?.emailConfigured ?? false}
            isSpaceOwner={isSpaceOwner}
            onSession={setSession}
            goAdmin={() => setScreen("admin")}
            goPublic={setScreen}
          />
        ) : screen === "admin" && isAdmin ? (
          <AdminScreen token={token} />
        ) : screen === "legal" ? (
          <LegalScreen legalText={settingsQuery.data?.legalText || ""} />
        ) : screen === "contact" ? (
          <ContactScreen token={token} user={user} contactEmail={settingsQuery.data?.contactEmail || ""} />
        ) : screen === "aide" ? (
          <HelpScreen />
        ) : !user ? (
          <AuthScreen
            hasAnyAccount={!!me.data?.hasAnyAccount}
            emailConfigured={settingsQuery.data?.emailConfigured ?? false}
            isSpaceOwner={isSpaceOwner}
            onSession={setSession}
            goAdmin={() => setScreen("admin")}
            goPublic={setScreen}
          />
        ) : screen === "itineraire" ? (
          <ItineraireScreen
            token={token}
            presets={presets}
            trucks={trucks}
            saved={saved}
            initialPreset={routeFleet && routeFleet.length === 1 ? routeFleet[0] : undefined}
            onPrefillUsed={() => setRouteFleet(null)}
          />
        ) : screen === "tournee" ? (
          <TourneeScreen
            token={token}
            presets={presets}
            trucks={trucks}
            saved={saved}
            initialFleet={routeFleet && routeFleet.length > 1 ? routeFleet : undefined}
            onPrefillUsed={() => setRouteFleet(null)}
          />
        ) : screen === "camions" ? (
          <CamionsScreen token={token} presets={presets} trucks={trucks} />
        ) : screen === "chargement" ? (
          <ChargementScreen presets={presets} onFaireItineraire={goRouteWithFleet} />
        ) : (
          <HomeScreen
            user={user}
            isAdmin={isAdmin}
            saved={saved}
            go={setScreen}
            token={token}
          />
        )}
      </main>

      <footer className="no-print border-t border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-[var(--dim)]">
          <span>
            Access Truck by {settingsQuery.data?.companyName || "Dziri Corporate"} — phase de test,
            non publié.{" "}
            <span className="font-medium">
              Version du 30 décembre 2026 (recherche d'adresses corrigée).
            </span>
          </span>
          <nav aria-label="Pages d'information" className="flex gap-2">
            <button type="button" onClick={() => setScreen("legal")} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 font-medium hover:bg-[var(--surface-alt)]">
              <Scale size={15} aria-hidden /> Mentions légales
            </button>
            <button type="button" onClick={() => setScreen("contact")} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 font-medium hover:bg-[var(--surface-alt)]">
              <Mail size={15} aria-hidden /> Contact
            </button>
            <button type="button" onClick={() => setScreen("aide")} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 font-medium hover:bg-[var(--surface-alt)]">
              <HelpCircle size={15} aria-hidden /> Aide
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}

// ---------- connexion / inscription / mot de passe oublié ----------

function AuthScreen({
  hasAnyAccount,
  emailConfigured,
  isSpaceOwner,
  onSession,
  goAdmin,
  goPublic,
}: {
  hasAnyAccount: boolean;
  emailConfigured: boolean;
  isSpaceOwner: boolean;
  onSession: (token: string) => void;
  goAdmin: () => void;
  goPublic: (s: Screen) => void;
}) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">(
    hasAnyAccount ? "login" : "register",
  );
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const login = useMutation({
    mutationFn: () => api.login({ email, password }),
    onSuccess: (res) => onSession(res.token),
    onError: (e) => setError(e instanceof Error ? e.message : "Connexion impossible."),
  });
  const register = useMutation({
    mutationFn: () => api.register({ name, company, email, password }),
    onSuccess: (res) => onSession(res.token),
    onError: (e) => setError(e instanceof Error ? e.message : "Inscription impossible."),
  });
  const requestReset = useMutation({
    mutationFn: () => api.requestReset({ email }),
    onSuccess: (res) => setNotice(res.message),
    onError: (e) => setError(e instanceof Error ? e.message : "Demande impossible."),
  });
  const resetPassword = useMutation({
    mutationFn: () => api.resetPassword({ email, code, newPassword }),
    onSuccess: (res) => {
      setNotice(res.message);
      setMode("login");
      setPassword("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Réinitialisation impossible."),
  });

  return (
    <div className="mx-auto max-w-md">
      <div className="rounded-3xl bg-[var(--navy)] p-6 text-white shadow-lg">
        <h1 className="font-display text-4xl font-bold uppercase leading-tight">
          Le poids lourd passe-t-il <span className="text-[var(--accent)]">vraiment</span> ?
        </h1>
        <p className="mt-2 text-white/85">
          Itinéraires 32 t et 44 t partout en France : on vous signale les limitations et
          interdictions diverses sur tout le trajet, à l'endroit précis.
        </p>
      </div>

      <div className="mt-4 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm">
        {mode !== "forgot" && (
          <div className="mb-4 grid grid-cols-2 gap-2" role="tablist" aria-label="Connexion ou inscription">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => { setMode("login"); setError(""); }}
              className={
                "rounded-xl py-2.5 font-display text-xl font-semibold uppercase tracking-wide " +
                (mode === "login" ? "bg-[var(--navy)] text-white" : "bg-[var(--surface-alt)]")
              }
            >
              Connexion
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => { setMode("register"); setError(""); }}
              className={
                "rounded-xl py-2.5 font-display text-xl font-semibold uppercase tracking-wide " +
                (mode === "register" ? "bg-[var(--navy)] text-white" : "bg-[var(--surface-alt)]")
              }
            >
              Inscription
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="mb-3 rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mb-3 rounded-xl bg-[var(--ok-bg)] p-3 font-medium text-[var(--ok)]">
            {notice}
          </p>
        )}

        {mode === "register" && (
          <form
            onSubmit={(e) => { e.preventDefault(); setError(""); register.mutate(); }}
            className="space-y-3"
          >
            {!hasAnyAccount && isSpaceOwner && (
              <p className="rounded-xl bg-[var(--warn-bg)] p-3 text-sm font-medium">
                Tu es le propriétaire de l'espace : ce compte recevra le rôle{" "}
                <strong>propriétaire</strong>, avec le tableau de bord (inscrits, connexions,
                blocage de comptes).
              </p>
            )}
            <label className="block text-sm font-semibold">
              Nom
              <input {...FIELDS.register.name} className={inputCls + " mt-1"} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
            <label className="block text-sm font-semibold">
              Entreprise (optionnel)
              <input {...FIELDS.register.company} className={inputCls + " mt-1"} value={company} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" />
            </label>
            <label className="block text-sm font-semibold">
              Adresse e-mail
              <input {...FIELDS.register.email} className={inputCls + " mt-1"} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <label className="block text-sm font-semibold">
              Mot de passe (8 caractères minimum)
              <input {...FIELDS.register.password} className={inputCls + " mt-1"} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </label>
            <button type="submit" disabled={register.isPending} className={primaryBtn + " w-full"}>
              {register.isPending ? <span className="spinner" aria-hidden /> : null}
              Créer mon compte
            </button>
            <p className="text-center text-sm text-[var(--dim)]">
              Inscription libre : chacun crée son compte, ses camions sont sauvegardés par compte.
            </p>
          </form>
        )}

        {mode === "login" && (
          <form
            onSubmit={(e) => { e.preventDefault(); setError(""); login.mutate(); }}
            className="space-y-3"
          >
            <label className="block text-sm font-semibold">
              Adresse e-mail
              <input {...FIELDS.login.email} className={inputCls + " mt-1"} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </label>
            <label className="block text-sm font-semibold">
              Mot de passe
              <input {...FIELDS.login.password} className={inputCls + " mt-1"} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            <button type="submit" disabled={login.isPending} className={primaryBtn + " w-full"}>
              {login.isPending ? <span className="spinner" aria-hidden /> : null}
              Se connecter
            </button>
            <p className="text-center">
              <button
                type="button"
                onClick={() => { setMode("forgot"); setError(""); setNotice(""); }}
                className="font-semibold text-[var(--navy)] underline dark:text-[var(--accent)]"
              >
                Mot de passe oublié
              </button>
            </p>
          </form>
        )}

        {mode === "forgot" && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
              Mot de passe oublié
            </h2>
            <form
              onSubmit={(e) => { e.preventDefault(); setError(""); requestReset.mutate(); }}
              className="space-y-3"
            >
              <label className="block text-sm font-semibold">
                Adresse e-mail du compte
                <input {...FIELDS.requestReset.email} className={inputCls + " mt-1"} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              <button type="submit" disabled={requestReset.isPending} className={navyBtn + " w-full"}>
                {requestReset.isPending ? <span className="spinner" aria-hidden /> : null}
                {emailConfigured ? "Envoyer mon code par e-mail" : "Demander un code de réinitialisation"}
              </button>
              <p className="text-sm text-[var(--dim)]">
                {emailConfigured
                  ? "Tu vas recevoir un code à 8 chiffres par e-mail (valable 2 h, 5 essais maximum). Vérifie aussi tes spams. Saisis-le ensuite ci-dessous avec ton nouveau mot de passe."
                  : "En phase de test, l'appli n'envoie pas encore de mail automatique : le propriétaire voit ta demande dans son tableau de bord et te transmet un code. Saisis-le ensuite ci-dessous pour retaper ton mot de passe."}
              </p>
            </form>
            <form
              onSubmit={(e) => { e.preventDefault(); setError(""); resetPassword.mutate(); }}
              className="space-y-3 border-t border-[var(--border)] pt-4"
            >
              <label className="block text-sm font-semibold">
                Code reçu
                <input {...FIELDS.resetPassword.code} className={inputCls + " mt-1"} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" />
              </label>
              <label className="block text-sm font-semibold">
                Nouveau mot de passe (8 caractères minimum)
                <input {...FIELDS.resetPassword.newPassword} className={inputCls + " mt-1"} type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
              </label>
              <button type="submit" disabled={resetPassword.isPending} className={primaryBtn + " w-full"}>
                {resetPassword.isPending ? <span className="spinner" aria-hidden /> : null}
                Changer mon mot de passe
              </button>
            </form>
            <p className="text-center">
              <button
                type="button"
                onClick={() => { setMode("login"); setError(""); }}
                className="font-semibold text-[var(--navy)] underline dark:text-[var(--accent)]"
              >
                Retour à la connexion
              </button>
            </p>
          </div>
        )}
      </div>

      {isSpaceOwner && (
        <button type="button" onClick={goAdmin} className={navyBtn + " mt-4 w-full"}>
          <LayoutDashboard size={18} aria-hidden /> Ouvrir le tableau de bord propriétaire
        </button>
      )}
      <p className="mt-4 text-center text-sm text-[var(--dim)]">
        <button type="button" onClick={() => goPublic("aide")} className="underline">Aide</button>
        {" · "}
        <button type="button" onClick={() => goPublic("legal")} className="underline">Mentions légales</button>
        {" · "}
        <button type="button" onClick={() => goPublic("contact")} className="underline">Contact</button>
      </p>
    </div>
  );
}

// ---------- accueil ----------

function HomeScreen({
  user,
  isAdmin,
  saved,
  go,
  token,
}: {
  user: User;
  isAdmin: boolean;
  saved: ApiResponse<typeof api, "listSavedRoutes">["routes"];
  go: (s: Screen) => void;
  token: string;
}) {
  const queryClient = useQueryClient();
  const deleteSaved = useMutation({
    mutationFn: (id: number) => api.deleteSavedRoute({ token, id }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["saved", token] }),
    onError: () => {},
  });
  const entries = [
    {
      screen: "itineraire" as Screen,
      title: "Itinéraire",
      text: "Un camion, un départ, des étapes, une destination. Verdict d'accès, limitations et interdictions diverses signalées.",
      Icon: RouteIcon,
    },
    {
      screen: "chargement" as Screen,
      title: "Matériel à transporter",
      text: "Une liste de matériel, poids et dimensions : combien de camions il faut, et de quel type.",
      Icon: Package,
    },
    {
      screen: "tournee" as Screen,
      title: "Tournée",
      text: "Exploitant : plusieurs camions, un statut par camion, message prêt à envoyer au chauffeur.",
      Icon: Users,
    },
    {
      screen: "camions" as Screen,
      title: "Mes camions",
      text: "Tes véhicules sauvegardés sur ton compte : gabarit, tonnage, ADR, produit transporté.",
      Icon: TruckIcon,
    },
  ];
  return (
    <div>
      <h1 className="font-display text-4xl font-bold uppercase tracking-wide">
        Bonjour {user.name.split(" ")[0]}
      </h1>
      <p className="mt-1 text-[var(--dim)]">
        Que veux-tu vérifier aujourd'hui ? Les limitations sont cherchées sur tout le trajet,
        partout en France.
      </p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {entries.map(({ screen, title, text, Icon }) => (
          <button
            key={screen}
            type="button"
            onClick={() => go(screen)}
            className="group rounded-3xl bg-[var(--navy)] p-5 text-left text-white shadow-md transition hover:bg-[var(--navy-2)]"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)] text-white">
              <Icon size={30} aria-hidden />
            </span>
            <span className="mt-4 block font-display text-3xl font-bold uppercase tracking-wide">
              {title}
            </span>
            <span className="mt-1 block text-white/80">{text}</span>
          </button>
        ))}
      </div>
      {isAdmin && (
        <button type="button" onClick={() => go("admin")} className={navyBtn + " mt-4"}>
          <LayoutDashboard size={18} aria-hidden /> Tableau de bord propriétaire — inscrits et connexions
        </button>
      )}
      {saved.length > 0 && (
        <section aria-label="Sauvegardes" className="mt-8">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Mes sauvegardes
          </h2>
          <ul className="mt-3 space-y-2">
            {saved.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <div>
                  <p className="font-semibold">{r.title}</p>
                  <p className="text-sm text-[var(--dim)]">
                    {r.kind === "tournee" ? "Tournée" : "Itinéraire"} · {fmtDateTime(r.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => go(r.kind === "tournee" ? "tournee" : "itineraire")}
                    className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold"
                  >
                    Ouvrir
                  </button>
                  <button
                    type="button"
                    aria-label={"Supprimer " + r.title}
                    onClick={() => deleteSaved.mutate(r.id)}
                    className="flex items-center rounded-lg bg-[var(--danger-bg)] px-2.5 py-2 text-[var(--danger)]"
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-[var(--dim)]">
            « Ouvrir » t'amène dans l'écran correspondant ; les sauvegardes s'y rechargent depuis la
            liste en bas de l'écran.
          </p>
        </section>
      )}
    </div>
  );
}

// ---------- itinéraire (simple et multi-destination) ----------

interface SavedItineraire {
  places: Place[];
  profile: Profile;
  presetKey: string;
  avoidTolls: boolean;
  avoidHighways: boolean;
  result: RouteResult | null;
}

function ItineraireScreen({
  token,
  presets,
  trucks,
  saved,
  initialPreset,
  onPrefillUsed,
}: {
  token: string;
  presets: Preset[];
  trucks: Truck[];
  saved: ApiResponse<typeof api, "listSavedRoutes">["routes"];
  /** Camion présélectionné depuis « Matériel à transporter ». */
  initialPreset?: FleetTruck;
  onPrefillUsed?: () => void;
}) {
  const queryClient = useQueryClient();
  const defaultProfile = (presets.find((p) => p.key === "32") || FALLBACK_PRESETS[1] as Preset).profile;
  const [places, setPlaces] = useState<(Place | null)[]>([null, null]);
  const [profile, setProfile] = useState<Profile>(initialPreset?.profile ?? defaultProfile);
  const [presetKey, setPresetKey] = useState(initialPreset?.key ?? "32");
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [avoidHighways, setAvoidHighways] = useState(false);
  const [result, setResult] = useState<RouteResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [calculating, setCalculating] = useState(false);
  const [driving, setDriving] = useState(false);
  // Trajet enregistré réaffiché hors-ligne (null quand le trajet affiché
  // vient d'un calcul en ligne).
  const [offlineRoute, setOfflineRoute] = useState<OfflineRoute | null>(null);
  const online = useOnlineStatus();
  const calcSeq = useRef(0);
  const lastSignature = useRef("");

  // Camion présélectionné depuis « Matériel à transporter » : consommé une fois.
  useEffect(() => {
    if (initialPreset) onPrefillUsed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hors-ligne : si on ouvre l'écran sans réseau, on réaffiche le dernier
  // trajet calculé sur ce téléphone, avec son bandeau.
  useEffect(() => {
    if (navigator.onLine) return;
    const savedRoute = readOfflineRoute();
    if (!savedRoute) return;
    setPlaces(savedRoute.places);
    setProfile(savedRoute.profile);
    setPresetKey(savedRoute.presetKey || "custom");
    setAvoidTolls(!!savedRoute.avoidTolls);
    setAvoidHighways(!!savedRoute.avoidHighways);
    setResult(savedRoute.result);
    setOfflineRoute(savedRoute);
    lastSignature.current = JSON.stringify({
      places: savedRoute.places,
      profile: savedRoute.profile,
      avoidTolls: !!savedRoute.avoidTolls,
      avoidHighways: !!savedRoute.avoidHighways,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Retour du réseau : le trajet affiché n'est plus « enregistré », le
  // bandeau hors-ligne disparaît (le trajet reste affiché).
  useEffect(() => {
    if (online) setOfflineRoute(null);
  }, [online]);

  const ready = places.every((p) => p !== null);
  const signature = useMemo(
    () =>
      ready
        ? JSON.stringify({ places, profile, avoidTolls, avoidHighways })
        : "",
    [ready, places, profile, avoidTolls, avoidHighways],
  );

  const runCalc = async (sig: string) => {
    // Hors-ligne : le calcul est côté serveur, impossible sans réseau.
    // Le trajet enregistré reste consultable (bandeau ci-dessus).
    if (!navigator.onLine) {
      setError(
        "Hors-ligne : recalcul impossible sans réseau. Le trajet enregistré reste consultable.",
      );
      return;
    }
    const seq = ++calcSeq.current;
    setCalculating(true);
    setError("");
    try {
      const res = await api.computeRoute({
        token,
        places: places.filter((p): p is Place => p !== null),
        profile,
        avoidTolls,
        avoidHighways,
      });
      if (calcSeq.current !== seq) return;
      lastSignature.current = sig;
      setResult(res);
      setOfflineRoute(null);
      // Dernier trajet calculé : gardé sur le téléphone pour le
      // consulter hors-ligne (zone blanche).
      saveOfflineRoute({
        places: places.filter((p): p is Place => p !== null),
        profile,
        presetKey,
        avoidTolls,
        avoidHighways,
        result: res,
        title,
        savedAt: new Date().toISOString(),
      });
    } catch (e) {
      if (calcSeq.current !== seq) return;
      setError(e instanceof Error ? e.message : "Calcul impossible pour le moment.");
    } finally {
      if (calcSeq.current === seq) setCalculating(false);
    }
  };

  // Calcul automatique dès que départ, étapes et destination sont choisis
  // (et à chaque changement de véhicule ou d'option).
  useEffect(() => {
    if (!signature || signature === lastSignature.current) return;
    const t = window.setTimeout(() => {
      void runCalc(signature);
    }, 450);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Mode conduite, sortie de route : le départ devient la position
  // actuelle du camion et le calcul repart tout seul (même mécanisme
  // que quand on change une adresse).
  const recalculateFrom = (position: Place) => {
    setPlaces((prev) => [position, ...prev.slice(1)]);
    lastSignature.current = "";
  };

  const setPlaceAt = (index: number, place: Place | null) => {
    setPlaces((prev) => prev.map((p, i) => (i === index ? place : p)));
  };
  const addStop = () => {
    if (places.length >= 10) return;
    setPlaces((prev) => [...prev.slice(0, -1), null, prev[prev.length - 1] ?? null]);
  };
  const removeStop = (index: number) => {
    setPlaces((prev) => prev.filter((_, i) => i !== index));
    lastSignature.current = "";
  };
  const moveStop = (index: number, dir: -1 | 1) => {
    setPlaces((prev) => {
      const next = [...prev];
      const target = index + dir;
      if (target < 1 || target > next.length - 2) return prev;
      const tmp = next[index] ?? null;
      next[index] = next[target] ?? null;
      next[target] = tmp;
      return next;
    });
    lastSignature.current = "";
  };

  const title = ready
    ? (places[0]?.label || "") + " → " + (places[places.length - 1]?.label || "")
    : "Itinéraire";

  const save = useMutation({
    mutationFn: () => {
      const payload: SavedItineraire = {
        places: places.filter((p): p is Place => p !== null),
        profile,
        presetKey,
        avoidTolls,
        avoidHighways,
        result,
      };
      return api.saveRoute({
        token,
        title: title.slice(0, 160),
        kind: "itineraire",
        payloadJson: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      setNotice("Itinéraire sauvegardé sur ton compte.");
      queryClient.invalidateQueries({ queryKey: ["saved", token] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Sauvegarde impossible."),
  });

  const loadSaved = (payloadJson: string) => {
    try {
      const payload = JSON.parse(payloadJson) as SavedItineraire;
      setPlaces(payload.places);
      setProfile(payload.profile);
      setPresetKey(payload.presetKey || "custom");
      setAvoidTolls(!!payload.avoidTolls);
      setAvoidHighways(!!payload.avoidHighways);
      setResult(payload.result);
      lastSignature.current = JSON.stringify({
        places: payload.places,
        profile: payload.profile,
        avoidTolls: !!payload.avoidTolls,
        avoidHighways: !!payload.avoidHighways,
      });
      setNotice("Sauvegarde rechargée. Le calcul se relancera si tu modifies un champ.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("Sauvegarde illisible.");
    }
  };

  const savedItineraires = saved.filter((r) => r.kind === "itineraire");

  // Mode conduite : remplace tout l'écran (formulaire compris) pour
  // rester lisible sur téléphone en roulant. Quitter revient ici,
  // l'itinéraire calculé est toujours affiché normalement.
  if (driving && result && ready) {
    return (
      <DrivingMode
        places={places.filter((p): p is Place => p !== null)}
        result={result}
        calculating={calculating}
        onRecalculate={recalculateFrom}
        onExit={() => setDriving(false)}
      />
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[420px_1fr]">
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Itinéraire</h1>
          <p className="text-[var(--dim)]">
            Tape une adresse (suggestions automatiques), dicte-la au micro, ou saisis des
            coordonnées GPS. Le calcul part tout seul quand tout est choisi.
          </p>
          {initialPreset && (
            <p className="mt-2 rounded-xl bg-[var(--ok-bg)] p-3 text-sm font-semibold text-[var(--ok)]">
              Camion choisi depuis « Matériel à transporter » : {initialPreset.profile.name}.
              Saisis le départ et la destination, le calcul se fera pour ce camion.
            </p>
          )}
        </div>
        <ProfileEditor
          presets={presets}
          profile={profile}
          presetKey={presetKey}
          onChange={(p, key) => { setProfile(p); setPresetKey(key); }}
          savedTrucks={trucks.map((t) => ({ id: t.id, name: t.name, profile: truckToProfile(t) }))}
          onPickSaved={(t) => { setProfile(t.profile); setPresetKey("custom"); }}
        />
        <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          {places.map((place, i) => {
            const isFirst = i === 0;
            const isLast = i === places.length - 1;
            const label = isFirst ? "Départ" : isLast ? "Destination" : "Étape " + i;
            return (
              <div key={i} className="flex items-end gap-2">
                <div className="flex-1">
                  <PlaceInput
                    label={label}
                    placeholder={
                      isFirst
                        ? "Adresse de départ, ville, code postal ou coordonnées GPS"
                        : isLast
                          ? "Adresse de livraison…"
                          : "Adresse de l'étape…"
                    }
                    token={token}
                    place={place}
                    onPick={(p) => setPlaceAt(i, p)}
                  />
                </div>
                {!isFirst && !isLast && (
                  <div className="flex shrink-0 flex-col gap-1 pb-0.5">
                    <button type="button" aria-label={"Monter l'étape " + i} onClick={() => moveStop(i, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-alt)]">
                      <ArrowUp size={15} aria-hidden />
                    </button>
                    <button type="button" aria-label={"Descendre l'étape " + i} onClick={() => moveStop(i, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-alt)]">
                      <ArrowDown size={15} aria-hidden />
                    </button>
                    <button type="button" aria-label={"Retirer l'étape " + i} onClick={() => removeStop(i)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--danger-bg)] text-[var(--danger)]">
                      <X size={15} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={addStop}
            disabled={places.length >= 10}
            className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border)] px-4 py-2.5 font-semibold disabled:opacity-50"
          >
            <Plus size={17} aria-hidden /> Ajouter une étape (multi-destination)
          </button>
          <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={avoidTolls} onChange={(e) => setAvoidTolls(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
              Éviter les péages
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={avoidHighways} onChange={(e) => setAvoidHighways(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
              Éviter les autoroutes
            </label>
          </div>
          <button
            type="button"
            disabled={!ready || calculating}
            onClick={() => { lastSignature.current = ""; void runCalc(signature); }}
            className={primaryBtn + " w-full"}
          >
            {calculating ? <span className="spinner" aria-hidden /> : <RouteIcon size={20} aria-hidden />}
            {calculating ? "Calcul en cours…" : "Calculer l'itinéraire"}
          </button>
          {!ready && (
            <p className="text-sm text-[var(--dim)]">
              Choisis le départ{places.length > 2 ? ", chaque étape" : ""} et la destination dans les
              suggestions : le calcul démarrera tout seul.
            </p>
          )}
          {calculating && (
            <p role="status" className="text-sm text-[var(--dim)]">
              Itinéraire poids lourd, cascade si le camion ne passe pas, puis recherche des
              limitations de tonnage sur tout le trajet (OpenStreetMap + DiaLog + data.gouv.fr)…
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="rounded-xl bg-[var(--ok-bg)] p-3 font-medium text-[var(--ok)]">
              {notice}
            </p>
          )}
          {result && ready && (
            <button type="button" onClick={() => save.mutate()} disabled={save.isPending} className={navyBtn + " w-full"}>
              <Save size={17} aria-hidden /> Sauvegarder cet itinéraire
            </button>
          )}
          {result && ready && (
            <button type="button" onClick={() => setDriving(true)} className={primaryBtn + " w-full"}>
              <Navigation size={20} aria-hidden /> Mode conduite
            </button>
          )}
        </div>
        {savedItineraires.length > 0 && (
          <section aria-label="Itinéraires sauvegardés" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-display text-xl font-semibold uppercase tracking-wide">Sauvegardés</h2>
            <ul className="mt-2 space-y-2">
              {savedItineraires.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="block text-sm text-[var(--dim)]">{fmtDateTime(r.createdAt)}</span>
                  </span>
                  <button type="button" onClick={() => loadSaved(r.payloadJson)} className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold">
                    Recharger
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div>
        {offlineRoute && result && ready && (
          <p
            role="status"
            className="mb-3 rounded-xl bg-[var(--warn-bg)] p-3 text-sm font-semibold text-[var(--warn)]"
          >
            Hors-ligne — trajet enregistré le {fmtDateTime(offlineRoute.savedAt)} : consultable,
            mais le recalcul est impossible sans réseau.
          </p>
        )}
        {result && ready ? (
          <ResultView
            places={places.filter((p): p is Place => p !== null)}
            profile={profile}
            result={result}
            title={title}
          />
        ) : (
          <div className="flex min-h-[320px] flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <TruckIcon size={52} className="text-[var(--accent)]" aria-hidden />
            <p className="mt-3 font-display text-2xl font-semibold uppercase tracking-wide">
              Prêt à vérifier un accès
            </p>
            <p className="mt-1 max-w-md text-[var(--dim)]">
              {!online
                ? "Hors-ligne : aucun trajet enregistré sur ce téléphone. Retrouve du réseau, calcule un itinéraire, et il restera consultable ensuite sans réseau."
                : "Le verdict (Accès possible, Parcours difficile, Accès VL uniquement, Accès impossible), la carte, les limitations et la feuille de route s'afficheront ici."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- tournée exploitant ----------

interface TourneeTruck {
  id: number;
  name: string;
  from: Place;
  to: Place;
  profile: Profile;
  status: "checking" | "ok" | "difficult" | "vl" | "blocked" | "verify" | "error";
  result: RouteResult | null;
  error: string;
}

const STATUS_LABEL: Record<TourneeTruck["status"], string> = {
  checking: "Calcul en cours…",
  ok: "Accès possible",
  difficult: "Parcours difficile",
  vl: "Accès VL uniquement",
  blocked: "Accès impossible",
  verify: "Parcours à vérifier",
  error: "Calcul impossible",
};

function TourneeScreen({
  token,
  presets,
  trucks,
  saved,
  initialFleet,
  onPrefillUsed,
}: {
  token: string;
  presets: Preset[];
  trucks: Truck[];
  saved: ApiResponse<typeof api, "listSavedRoutes">["routes"];
  /** Flotte recommandée par « Matériel à transporter ». */
  initialFleet?: FleetTruck[];
  onPrefillUsed?: () => void;
}) {
  const queryClient = useQueryClient();
  const [entries, setEntries] = useState<TourneeTruck[]>([]);
  const [name, setName] = useState("");
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [presetKey, setPresetKey] = useState("32");
  const [profile, setProfile] = useState<Profile>(
    (presets.find((p) => p.key === "32") || FALLBACK_PRESETS[1] as Preset).profile,
  );
  // Flotte venue de « Matériel à transporter » : consommée une fois à l'ouverture.
  const [fleet, setFleet] = useState<FleetTruck[] | null>(initialFleet ?? null);
  useEffect(() => {
    if (initialFleet) onPrefillUsed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [sendId, setSendId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const nextId = useRef(1);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const computeEntry = (entry: TourneeTruck) => {
    queue.current = queue.current.then(async () => {
      try {
        const result = await api.computeRoute({
          token,
          places: [entry.from, entry.to],
          profile: entry.profile,
          avoidTolls: false,
          avoidHighways: false,
        });
        setEntries((prev) =>
          prev.map((e) =>
            e.id === entry.id
              ? { ...e, result, status: result.verdict === "error" ? "error" : result.verdict, error: "" }
              : e,
          ),
        );
      } catch (err) {
        setEntries((prev) =>
          prev.map((e) =>
            e.id === entry.id
              ? { ...e, status: "error", error: err instanceof Error ? err.message : "Calcul impossible." }
              : e,
          ),
        );
      }
    });
  };

  const addTruck = () => {
    if (!from || !to) {
      setFormError("Choisis le départ et la destination du camion dans les suggestions.");
      return;
    }
    setFormError("");
    const entry: TourneeTruck = {
      id: nextId.current++,
      name: name.trim() || "Camion " + entries.length + 1,
      from,
      to,
      profile,
      status: "checking",
      result: null,
      error: "",
    };
    if (!name.trim()) entry.name = "Camion " + (entries.length + 1) + " — " + profile.name;
    setEntries((prev) => [...prev, entry]);
    computeEntry(entry);
    setName("");
    setTo(null);
  };

  // Ajoute toute la flotte du matériel d'un coup, même trajet pour chaque camion.
  const addFleet = () => {
    if (!fleet || fleet.length === 0) return;
    if (!from || !to) {
      setFormError("Choisis le départ et la destination pour ces camions dans les suggestions.");
      return;
    }
    setFormError("");
    const newEntries: TourneeTruck[] = fleet.map((f, i) => ({
      id: nextId.current++,
      name: "Camion " + (entries.length + i + 1) + " — " + f.profile.name,
      from,
      to,
      profile: f.profile,
      status: "checking",
      result: null,
      error: "",
    }));
    setEntries((prev) => [...prev, ...newEntries]);
    newEntries.forEach((e) => computeEntry(e));
    setFleet(null);
    setTo(null);
  };

  const summary = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of entries) counts[e.status] = (counts[e.status] || 0) + 1;
    return counts;
  }, [entries]);

  const save = useMutation({
    mutationFn: () =>
      api.saveRoute({
        token,
        title: ("Tournée du " + new Date().toLocaleDateString("fr-FR") + " — " + entries.length + " camion(s)").slice(0, 160),
        kind: "tournee",
        payloadJson: JSON.stringify(
          entries.map((e) => ({ name: e.name, from: e.from, to: e.to, profile: e.profile, result: e.result, status: e.status })),
        ),
      }),
    onSuccess: () => {
      setNotice("Tournée sauvegardée sur ton compte.");
      queryClient.invalidateQueries({ queryKey: ["saved", token] });
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Sauvegarde impossible."),
  });

  const loadSaved = (payloadJson: string) => {
    try {
      const rows = JSON.parse(payloadJson) as {
        name: string; from: Place; to: Place; profile: Profile; result: RouteResult | null; status: TourneeTruck["status"];
      }[];
      setEntries(
        rows.map((r) => ({
          id: nextId.current++,
          name: r.name,
          from: r.from,
          to: r.to,
          profile: r.profile,
          result: r.result,
          status: r.result ? r.status : "checking",
          error: "",
        })),
      );
      setNotice("Tournée rechargée.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setFormError("Sauvegarde illisible.");
    }
  };

  const savedTournees = saved.filter((r) => r.kind === "tournee");

  return (
    <div>
      <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Tournée</h1>
      <p className="text-[var(--dim)]">
        Prépare la tournée de plusieurs camions avant d'envoyer les chauffeurs : un statut d'accès
        par camion, puis le bouton Envoyer prépare le message complet du chauffeur.
      </p>

      <div className="mt-5 grid gap-5 lg:grid-cols-[420px_1fr]">
        <div className="space-y-4">
          <section aria-label="Ajouter un camion à la tournée" className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">Ajouter un camion</h2>
            <label className="block text-sm font-semibold">
              Nom du camion / chauffeur
              <input
                className={inputCls + " mt-1"}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex. Camion 3 — Karim"
              />
            </label>
            <ProfileEditor
              presets={presets}
              profile={profile}
              presetKey={presetKey}
              onChange={(p, key) => { setProfile(p); setPresetKey(key); }}
              savedTrucks={trucks.map((t) => ({ id: t.id, name: t.name, profile: truckToProfile(t) }))}
              onPickSaved={(t) => { setProfile(t.profile); setPresetKey("custom"); setName((n) => n || t.name); }}
            />
            <PlaceInput label="Départ du camion" placeholder="Dépôt, adresse de départ…" token={token} place={from} onPick={setFrom} />
            <PlaceInput label="Destination du camion" placeholder="Adresse de livraison…" token={token} place={to} onPick={setTo} />
            {fleet && fleet.length > 0 && (
              <div className="rounded-xl bg-[var(--ok-bg)] p-3">
                <p className="font-semibold text-[var(--ok)]">
                  Flotte du matériel à transporter : {fleetSummary(fleet)}
                </p>
                <p className="mt-1 text-sm">
                  Le départ et la destination ci-dessus seront utilisés pour chaque camion, avec
                  ses propres limitations et son ADR.
                </p>
                <button type="button" onClick={addFleet} className={primaryBtn + " mt-3 w-full"}>
                  <Plus size={20} aria-hidden /> Ajouter les {fleet.length} camions et vérifier
                </button>
              </div>
            )}
            {formError && (
              <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">{formError}</p>
            )}
            {notice && (
              <p role="status" className="rounded-xl bg-[var(--ok-bg)] p-3 font-medium text-[var(--ok)]">{notice}</p>
            )}
            <button type="button" onClick={addTruck} className={primaryBtn + " w-full"}>
              <Plus size={20} aria-hidden /> Ajouter et vérifier l'accès
            </button>
          </section>
          {savedTournees.length > 0 && (
            <section aria-label="Tournées sauvegardées" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h2 className="font-display text-xl font-semibold uppercase tracking-wide">Sauvegardées</h2>
              <ul className="mt-2 space-y-2">
                {savedTournees.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{r.title}</span>
                      <span className="block text-sm text-[var(--dim)]">{fmtDateTime(r.createdAt)}</span>
                    </span>
                    <button type="button" onClick={() => loadSaved(r.payloadJson)} className="shrink-0 rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-sm font-semibold">
                      Recharger
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-4">
          {entries.length > 0 && (
            <section aria-label="Récapitulatif de la tournée" className="rounded-2xl bg-[var(--navy)] p-4 text-white">
              <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
                Récapitulatif — {entries.length} camion{entries.length > 1 ? "s" : ""}
              </h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {(Object.keys(STATUS_LABEL) as TourneeTruck["status"][])
                  .filter((s) => summary[s])
                  .map((s) => (
                    <span key={s} className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">
                      {STATUS_LABEL[s]} : {summary[s]}
                    </span>
                  ))}
              </div>
              <button
                type="button"
                onClick={() => save.mutate()}
                disabled={save.isPending || entries.some((e) => e.status === "checking")}
                className="mt-3 flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-white disabled:opacity-50"
              >
                <Save size={17} aria-hidden /> Sauvegarder la tournée
              </button>
            </section>
          )}

          {entries.length === 0 ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <Users size={48} className="text-[var(--accent)]" aria-hidden />
              <p className="mt-3 font-display text-2xl font-semibold uppercase tracking-wide">
                Aucun camion dans la tournée
              </p>
              <p className="mt-1 max-w-md text-[var(--dim)]">
                Ajoute les camions un par un : chacun est vérifié (accès, tonnage, ADR) et reçoit
                son statut.
              </p>
            </div>
          ) : (
            entries.map((entry) => {
              const style =
                entry.status === "checking" || entry.status === "error"
                  ? { bg: "var(--surface-alt)", fg: "var(--dim)" }
                  : VERDICT_STYLE[entry.status];
              const sheet = entry.result
                ? routeSheetText({
                    title: entry.name + " — " + entry.from.label + " → " + entry.to.label,
                    places: [entry.from, entry.to],
                    profile: entry.profile,
                    result: entry.result,
                  })
                : "";
              return (
                <article key={entry.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl font-bold uppercase tracking-wide">{entry.name}</h3>
                      <p className="text-sm text-[var(--dim)]">
                        {entry.profile.name} ({fmtT(entry.profile.weight)})
                        {entry.profile.hazmat ? " · " + adrLabel(entry.profile) + (entry.profile.product ? " (" + entry.profile.product + ")" : "") : " · pas de matières dangereuses"}
                      </p>
                      <p className="mt-1 font-medium">
                        {entry.from.label} → {entry.to.label}
                      </p>
                      {entry.result?.totalDistanceKm != null && entry.result?.totalDurationSec != null && (
                        <p className="text-sm text-[var(--dim)]">
                          {fmtDist(entry.result.totalDistanceKm)} · environ {fmtTime(entry.result.totalDurationSec)}
                        </p>
                      )}
                      {entry.error && <p className="mt-1 text-sm font-medium text-[var(--danger)]">{entry.error}</p>}
                    </div>
                    <span
                      className="flex shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 font-display text-lg font-semibold uppercase tracking-wide"
                      style={{ background: style.bg, color: style.fg }}
                    >
                      {entry.status === "checking" && <span className="spinner" aria-hidden />}
                      {STATUS_LABEL[entry.status]}
                    </span>
                  </div>
                  {entry.result && entry.result.derogationLines.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {entry.result.derogationLines.map((l, i) => (
                        <p key={i} className="rounded-xl bg-[var(--warn-bg)] p-2.5 text-sm font-medium">⚠️ {l}</p>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {entry.result && (
                      <>
                        <button
                          type="button"
                          aria-expanded={openId === entry.id}
                          onClick={() => setOpenId(openId === entry.id ? null : entry.id)}
                          className="rounded-lg bg-[var(--surface-alt)] px-3.5 py-2 text-sm font-semibold"
                        >
                          {openId === entry.id ? "Masquer le détail" : "Voir le détail et la carte"}
                        </button>
                        <button
                          type="button"
                          aria-expanded={sendId === entry.id}
                          onClick={() => setSendId(sendId === entry.id ? null : entry.id)}
                          className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-white"
                        >
                          Envoyer le trajet
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setEntries((prev) => prev.filter((e) => e.id !== entry.id))}
                      className="flex items-center gap-1.5 rounded-lg bg-[var(--danger-bg)] px-3.5 py-2 text-sm font-semibold text-[var(--danger)]"
                    >
                      <Trash2 size={15} aria-hidden /> Retirer
                    </button>
                  </div>
                  {sendId === entry.id && entry.result && (
                    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                      <p className="text-sm font-semibold">
                        Message prêt (départ, destination, véhicule, verdict,
                        dérogations) — l'appli prépare, tu envoies :
                      </p>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--surface)] p-3 font-sans text-sm">
                        {sheet}
                      </pre>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(sheet);
                              setCopiedId(entry.id);
                              window.setTimeout(() => setCopiedId(null), 2500);
                            } catch {
                              setCopiedId(null);
                            }
                          }}
                          className={navyBtn}
                        >
                          {copiedId === entry.id ? "Copié !" : "Copier le message"}
                        </button>
                        <a href={"sms:?&body=" + encodeURIComponent(sheet)} className="flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-white">
                          Envoyer par SMS
                        </a>
                        <a
                          href={"mailto:?subject=" + encodeURIComponent("Tournée Access Truck — " + entry.name) + "&body=" + encodeURIComponent(sheet)}
                          className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-semibold"
                        >
                          Envoyer par mail
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            if (!entry.result) return;
                            downloadGpx(
                              entry.result,
                              entry.name + " — " + entry.from.label + " → " + entry.to.label,
                            );
                          }}
                          disabled={routePoints(entry.result).length < 2}
                          title={
                            routePoints(entry.result).length >= 2
                              ? "Télécharger le tracé de ce camion en fichier GPX, pour un GPS ou une appli de navigation"
                              : "Pas de tracé à exporter pour ce camion"
                          }
                          className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 font-semibold disabled:opacity-50"
                        >
                          <Download size={17} aria-hidden /> Télécharger le GPX
                        </button>
                      </div>
                    </div>
                  )}
                  {openId === entry.id && entry.result && (
                    <div className="mt-4">
                      <ResultView
                        places={[entry.from, entry.to]}
                        profile={entry.profile}
                        result={entry.result}
                        title={entry.name}
                      />
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- mes camions ----------

function CamionsScreen({
  token,
  presets,
  trucks,
}: {
  token: string;
  presets: Preset[];
  trucks: Truck[];
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Truck | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [presetKey, setPresetKey] = useState("32");
  const [profile, setProfile] = useState<Profile>(
    (presets.find((p) => p.key === "32") || FALLBACK_PRESETS[1] as Preset).profile,
  );
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["trucks", token] });
  const save = useMutation({
    mutationFn: () =>
      api.saveTruck({
        token,
        id: editing?.id,
        name: name.trim() || profile.name,
        presetKey,
        weight: profile.weight,
        height: profile.height,
        width: profile.width,
        length: profile.length,
        axle: profile.axle,
        axles: profile.axles,
        hazmat: profile.hazmat,
        adrClass: profile.adrClass,
        product: profile.product,
      }),
    onSuccess: () => {
      setShowForm(false);
      setEditing(null);
      setName("");
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Sauvegarde impossible."),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTruck({ token, id }),
    onSuccess: () => {
      setConfirmDelete(null);
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Suppression impossible."),
  });

  const startEdit = (t: Truck) => {
    setEditing(t);
    setName(t.name);
    setPresetKey(t.presetKey);
    setProfile(truckToProfile(t));
    setShowForm(true);
    setError("");
  };
  const startNew = () => {
    setEditing(null);
    setName("");
    setPresetKey("32");
    setProfile((presets.find((p) => p.key === "32") || FALLBACK_PRESETS[1] as Preset).profile);
    setShowForm(true);
    setError("");
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Mes camions</h1>
          <p className="text-[var(--dim)]">
            Sauvegardés sur ton compte, réutilisables dans Itinéraire et Tournée.
          </p>
        </div>
        <button type="button" onClick={startNew} className={primaryBtn}>
          <Plus size={20} aria-hidden /> Ajouter un camion
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">{error}</p>
      )}
      {showForm && (
        <form
          className="mt-5 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => { e.preventDefault(); setError(""); save.mutate(); }}
        >
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            {editing ? "Modifier le camion" : "Nouveau camion"}
          </h2>
          <label className="block text-sm font-semibold">
            Nom du camion
            <input
              {...FIELDS.saveTruck.name}
              className={inputCls + " mt-1"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex. Mon 32 t citerne, Semi 44 t n°2…"
            />
          </label>
          <ProfileEditor
            presets={presets}
            profile={profile}
            presetKey={presetKey}
            onChange={(p, key) => { setProfile(p); setPresetKey(key); }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={save.isPending} className={primaryBtn}>
              {save.isPending ? <span className="spinner" aria-hidden /> : <Save size={18} aria-hidden />}
              Sauvegarder
            </button>
            <button
              type="button"
              onClick={() => { setShowForm(false); setEditing(null); }}
              className="rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold"
            >
              Annuler
            </button>
          </div>
        </form>
      )}
      {trucks.length === 0 && !showForm ? (
        <div className="mt-5 flex min-h-[240px] flex-col items-center justify-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <TruckIcon size={48} className="text-[var(--accent)]" aria-hidden />
          <p className="mt-3 font-display text-2xl font-semibold uppercase tracking-wide">
            Aucun camion sauvegardé
          </p>
          <p className="mt-1 max-w-md text-[var(--dim)]">
            Ajoute ton 32 t, ta semi 44 t ou tes porteurs : gabarit et ADR seront prêts à chaque
            calcul.
          </p>
        </div>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {trucks.map((t) => (
            <article key={t.id} className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--navy)] text-white">
                  <TruckIcon size={26} aria-hidden />
                </span>
                {t.hazmat && (
                  <span className="rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-white">
                    ADR classe {adrClassInfo(t.adrClass).key}
                  </span>
                )}
              </div>
              <h2 className="mt-3 font-display text-2xl font-bold uppercase tracking-wide">{t.name}</h2>
              <p className="text-sm text-[var(--dim)]">{profileSpecs(truckToProfile(t))}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => startEdit(t)} className="rounded-lg bg-[var(--surface-alt)] px-3.5 py-2 text-sm font-semibold">
                  Modifier
                </button>
                {confirmDelete === t.id ? (
                  <>
                    <button type="button" onClick={() => remove.mutate(t.id)} className="rounded-lg bg-[var(--danger)] px-3.5 py-2 text-sm font-semibold text-white">
                      Confirmer la suppression
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-lg border border-[var(--border)] px-3.5 py-2 text-sm font-semibold">
                      Garder
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(t.id)}
                    className="flex items-center gap-1.5 rounded-lg bg-[var(--danger-bg)] px-3.5 py-2 text-sm font-semibold text-[var(--danger)]"
                  >
                    <Trash2 size={15} aria-hidden /> Supprimer
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- chargement ----------

function ChargementScreen({ presets, onFaireItineraire }: { presets: Preset[]; onFaireItineraire: (fleet: FleetTruck[]) => void }) {
  const [items, setItems] = useState<ChargementItem[]>([]);
  const [name, setName] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [widthCm, setWidthCm] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [diameterCm, setDiameterCm] = useState("");
  const [qty, setQty] = useState("1");
  const [stackable, setStackable] = useState(true);
  // Matière dangereuse du chargement, cochée ou pas : si oui, la classe
  // choisie (3 GNR par défaut) est transmise à l'itinéraire (et à la
  // tournée) avec le camion.
  const [hazmat, setHazmat] = useState(false);
  const [adrClass, setAdrClass] = useState("3");
  // Portée du levage, en mètres, pour tout le chargement : distance
  // horizontale entre la grue et la marchandise (optionnel).
  const [reachM, setReachM] = useState("");
  // Grue montée sur le camion : son poids se déduit de la charge utile.
  const [craneMounted, setCraneMounted] = useState(false);
  const [formError, setFormError] = useState("");
  const idRef = useRef(0);

  // Poids de la grue montée, estimé à partir du moment de charge de
  // l'article le plus lourd (0 si la case n'est pas cochée ou si la
  // portée n'est pas renseignée) : il est déduit de la charge utile.
  const reachNum = Number(reachM.replace(",", ".").trim());
  const heaviestKg = items.reduce((m, it) => Math.max(m, it.weightKg || 0), 0);
  const craneKg =
    craneMounted && reachNum > 0 && heaviestKg > 0
      ? craneWeightKg(craneMomentTm(heaviestKg, reachNum))
      : 0;

  const result = useMemo(
    () => computeChargement(items, presets, craneKg),
    [items, presets, craneKg],
  );
  const preset32 = result.options.find((o) => o.key === "32");
  // Flotte recommandée, un camion par chargement réel (détail par camion).
  // La case « Matière dangereuse » du client est appliquée au profil de
  // chaque camion : cochée, c'est la classe choisie (3 GNR par défaut),
  // transmise à l'itinéraire et à la tournée, quel que soit le type de
  // camion (même un fourgon). Décochée, l'ADR est enlevée du profil, même
  // pour un 32 t.
  const fleet = useMemo<FleetTruck[]>(() => {
    const best = result.best;
    if (!best) return [];
    const preset =
      presets.find((p) => p.key === best.key) || FALLBACK_PRESETS.find((p) => p.key === best.key);
    if (!preset) return [];
    const count = result.loads.length > 0 ? result.loads.length : best.trucks;
    const profile: Profile = hazmat
      ? {
          ...preset.profile,
          hazmat: true,
          adrClass,
          product: adrClassInfo(adrClass).defaultProduct,
        }
      : { ...preset.profile, hazmat: false, product: "" };
    return Array.from({ length: count }, () => ({ key: best.key, profile }));
  }, [result, presets, hazmat, adrClass]);

  // Nombre réel de camions : le détail par camion (encombrement des non
  // empilables, mètre plancher) peut demander plus de camions que le calcul
  // poids / volume.
  const trucksReels = result.best
    ? result.loads.length > 0
      ? result.loads.length
      : result.best.trucks
    : 0;
  const fillWeightReel =
    result.best && trucksReels > 0
      ? Math.min(100, Math.round((result.totalWeightKg / (trucksReels * result.best.spec.payloadKg)) * 100))
      : 0;
  const fillVolumeReel =
    result.best && trucksReels > 0
      ? Math.min(100, Math.round((result.totalVolumeM3 / (trucksReels * result.best.volumeM3)) * 100))
      : 0;

  const parseNum = (raw: string): number => Number(raw.replace(",", ".").trim());
  // Portée renseignée et positive : sinon, pas de longueur de bras affichée.
  const reach = parseNum(reachM);

  const addItem = () => {
    const w = parseNum(weightKg);
    const l = parseNum(lengthCm);
    const wi = parseNum(widthCm);
    const h = parseNum(heightCm);
    const d = parseNum(diameterCm);
    const q = Math.floor(parseNum(qty));
    // Diamètre renseigné = tube (longueur et diamètre) ; sinon, article
    // rectangulaire (longueur, largeur, hauteur) — poutre comprise.
    const isTube = d > 0;
    const dimsOk = isTube ? l > 0 && d > 0 : l > 0 && wi > 0 && h > 0;
    if (!w || w <= 0 || !dimsOk || !q || q < 1) {
      setFormError(
        isTube
          ? "Vérifie les chiffres : poids, longueur et diamètre supérieurs à 0, quantité 1 ou plus."
          : "Vérifie les chiffres : poids et dimensions supérieurs à 0, quantité 1 ou plus.",
      );
      return;
    }
    idRef.current += 1;
    setItems((prev) => [
      ...prev,
      {
        id: "art-" + idRef.current,
        name: name.trim() || "Article " + (prev.length + 1),
        weightKg: w,
        lengthCm: l,
        widthCm: isTube ? d : wi,
        heightCm: isTube ? d : h,
        diameterCm: isTube ? d : 0,
        qty: q,
        stackable,
      },
    ]);
    setName("");
    setWeightKg("");
    setLengthCm("");
    setWidthCm("");
    setHeightCm("");
    setDiameterCm("");
    setQty("1");
    setStackable(true);
    setFormError("");
  };

  return (
    <div>
      <h1 className="font-display text-4xl font-bold uppercase tracking-wide">Matériel à transporter</h1>
      <p className="mt-1 text-[var(--dim)]">
        Saisis ton matériel avec le poids et les dimensions : l'appli estime combien de camions il
        faut et de quel type, et la grue nécessaire pour le charger et le décharger.
      </p>

      <section aria-label="Ajouter du matériel" className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block text-sm font-semibold">
            Nom de la marchandise
            <input
              className={inputCls + " mt-1"}
              value={name}
              placeholder="Palette, colis, tube, machine…"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Poids d'un article (kg)
            <input
              className={inputCls + " mt-1"}
              value={weightKg}
              inputMode="decimal"
              placeholder="800"
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Longueur (cm)
            <input
              className={inputCls + " mt-1"}
              value={lengthCm}
              inputMode="decimal"
              placeholder="120"
              onChange={(e) => setLengthCm(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Largeur (cm)
            <input
              className={inputCls + " mt-1"}
              value={widthCm}
              inputMode="decimal"
              placeholder="80"
              onChange={(e) => setWidthCm(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Hauteur (cm)
            <input
              className={inputCls + " mt-1"}
              value={heightCm}
              inputMode="decimal"
              placeholder="100"
              onChange={(e) => setHeightCm(e.target.value)}
            />
          </label>
          <label className="block text-sm font-semibold">
            Quantité
            <input
              className={inputCls + " mt-1"}
              value={qty}
              inputMode="numeric"
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
        </div>
        <label className="mt-3 block max-w-xs text-sm font-semibold">
          Diamètre (cm) — optionnel
          <input
            className={inputCls + " mt-1"}
            value={diameterCm}
            inputMode="decimal"
            placeholder="40"
            onChange={(e) => setDiameterCm(e.target.value)}
          />
        </label>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Si tu renseignes un diamètre, l'article est compté comme un tube (longueur × diamètre).
          Sinon, ce sont les dimensions longueur × largeur × hauteur qui comptent (palette, poutre,
          machine…).
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--accent)]"
            checked={stackable}
            onChange={(e) => setStackable(e.target.checked)}
          />
          Empilable (on peut gerber dessus)
        </label>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--accent)]"
            checked={hazmat}
            onChange={(e) => setHazmat(e.target.checked)}
          />
          Matière dangereuse (ADR)
        </label>
        {hazmat && (
          <>
            <label className="mt-2 block max-w-md text-sm font-semibold">
              Classe ADR
              <select
                aria-label="Classe de matières dangereuses ADR"
                className={inputCls + " mt-1"}
                value={adrClass}
                onChange={(e) => setAdrClass(e.target.value)}
              >
                {ADR_CLASSES.map((c) => (
                  <option key={c.key} value={c.key}>
                    Classe {c.key} — {c.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Exemples : {adrClassInfo(adrClass).examples}. L'itinéraire en tiendra compte
              (interdictions matières dangereuses, tunnels).
            </p>
          </>
        )}
        <label className="mt-3 block max-w-xs text-sm font-semibold">
          Portée du levage (m) — optionnel
          <input
            className={inputCls + " mt-1"}
            value={reachM}
            inputMode="decimal"
            placeholder="8"
            onChange={(e) => setReachM(e.target.value)}
          />
        </label>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Distance horizontale entre la grue et la marchandise, pour tout le chargement : elle
          donne la longueur de bras minimum dans la recommandation.
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--accent)]"
            checked={craneMounted}
            disabled={reach <= 0}
            onChange={(e) => setCraneMounted(e.target.checked)}
          />
          Grue montée sur le camion
        </label>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {reach > 0
            ? "Le poids estimé de la grue est déduit de la charge utile du camion — ça peut changer le nombre de camions."
            : "Renseigne la portée du levage ci-dessus pour estimer le poids de la grue."}
        </p>
        {formError && <p className="mt-2 text-sm font-semibold text-[var(--danger)]">{formError}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={addItem} className={primaryBtn}>
            <Plus size={18} aria-hidden /> Ajouter l'article
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => setItems([])}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-4 py-2.5 font-semibold"
            >
              <Trash2 size={16} aria-hidden /> Tout effacer
            </button>
          )}
        </div>
      </section>

      {items.length > 0 && (
        <section aria-label="Matériel saisi" className="mt-5">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Matériel ({result.unitCount} article{result.unitCount > 1 ? "s" : ""})
          </h2>
          <ul className="mt-3 space-y-2">
            {items.map((it) => (
              <li
                key={it.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <div>
                  <p className="font-semibold">
                    {it.qty > 1 ? it.qty + " × " : ""}{it.name}
                    <span className="ml-2 rounded-full bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--dim)]">
                      {it.stackable ? "empilable" : "non empilable"}
                    </span>
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    {fmtKg(it.weightKg)} par article · {fmtItemDims(it)} ·{" "}
                    {fmtM3(itemVolumeM3(it))} par article · {fmtCraneT(it.weightKg)}
                    {reach > 0 ? " — " + craneMomentTm(it.weightKg, reach) + " t·m" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={"Retirer " + it.name}
                  onClick={() => setItems((prev) => prev.filter((p) => p.id !== it.id))}
                  className="flex shrink-0 items-center rounded-lg bg-[var(--danger-bg)] px-2.5 py-2 text-[var(--danger)]"
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <p className="text-sm leading-tight text-[var(--dim)]">Poids total</p>
              <p className="mt-auto pt-1 font-display text-2xl font-bold">{fmtKg(result.totalWeightKg)}</p>
            </div>
            <div className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <p className="text-sm leading-tight text-[var(--dim)]">MPL total</p>
              <p className="mt-auto pt-1 font-display text-2xl font-bold">{fmtFloorM(result.totalFloorM)}</p>
            </div>
            <div className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <p className="text-sm leading-tight text-[var(--dim)]">Volume total</p>
              <p className="mt-auto pt-1 font-display text-2xl font-bold">{fmtM3(result.totalVolumeM3)}</p>
            </div>
          </div>
        </section>
      )}

      {items.length > 0 && result.oversized.length > 0 && (
        <section aria-label="Articles impossibles à transporter" className="mt-5 rounded-2xl border border-[var(--danger)] bg-[var(--danger-bg)] p-4">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide text-[var(--danger)]">
            Ne tient dans aucun camion
          </h2>
          <ul className="mt-2 space-y-1">
            {result.oversized.map((o) => (
              <li key={o.name} className="font-semibold">
                {o.name} — {o.reason}.
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm">
            Même une semi-remorque 44 t ne peut pas le prendre : il faudra un transport
            exceptionnel ou démonter l'article.
          </p>
        </section>
      )}

      {items.length > 0 && result.best && (
        <section aria-label="Recommandation" className="mt-5 rounded-3xl bg-[var(--navy)] p-5 text-white shadow-md">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Il faut : {trucksReels} × {result.best.name}
          </h2>
          <p className="mt-1 text-white/80">
            {trucksReels > 1 ? "La flotte la plus petite possible" : "Un seul camion suffit"} —{" "}
            {fillWeightReel} % de la charge utile et {fillVolumeReel} % du volume
            utilisés{trucksReels > 1 ? " en moyenne par camion" : ""}.
          </p>
          {result.loads.length > 0 && (
            <p className="mt-1 text-white/80">
              Plancher occupé : jusqu'à{" "}
              {fmtFloorM(Math.max(...result.loads.map((l) => l.floorLengthM)))} par camion, pour
              un plateau de {fmtFloorM(result.best.spec.bedLengthM)}.
            </p>
          )}
          {result.extraTrucks > 0 && (
            <p className="mt-2 text-sm font-semibold text-white">
              Attention : le remplissage article par article demande {result.extraTrucks} camion
              {result.extraTrucks > 1 ? "s" : ""} de plus que le calcul poids / volume, à cause de
              l'encombrement des articles (voir le détail ci-dessous).
            </p>
          )}
          {preset32 && result.best.key !== "32" && (
            <p className="mt-2 text-sm text-white/80">
              Avec ton Camion 32 t : {preset32.trucks} camion{preset32.trucks > 1 ? "s" : ""} (
              {preset32.fillWeightPct} % du poids, {preset32.fillVolumePct} % du volume).
            </p>
          )}
          {result.heaviestUnit && (
            <p className="mt-2 text-sm font-semibold text-white">
              {fmtCraneT(result.heaviestUnit.weightKg)} pour l'article le plus lourd (
              {result.heaviestUnit.name}, {fmtKg(result.heaviestUnit.weightKg)}) : la grue lève
              les articles un par un.
            </p>
          )}
          {reach > 0 && (
            <p className="mt-2 text-sm text-white/80">
              Portée du levage : {fmtNum(reach, reach % 1 ? 1 : 0)} m — longueur de bras minimum{" "}
              {fmtNum(reach, reach % 1 ? 1 : 0)} m. La hauteur du levage s'ajoute à la portée, et
              le poids des élingues et des accessoires n'est pas compté dans la capacité minimum.
              {result.heaviestUnit ? (
                <>
                  {" "}
                  Moment de charge :{" "}
                  {craneMomentTm(result.heaviestUnit.weightKg, reach)} t·m — type de grue :{" "}
                  {craneType(craneMomentTm(result.heaviestUnit.weightKg, reach))}, d'au moins{" "}
                  {craneMomentTm(result.heaviestUnit.weightKg, reach)} t·m.
                </>
              ) : null}
            </p>
          )}
          {craneKg > 0 && (
            <p className="mt-2 text-sm font-semibold text-white">
              Grue montée sur le camion : charge utile réduite de {fmtT(craneKg / 1000)} (poids
              estimé de la grue) — le nombre de camions tient compte de cette réduction.
            </p>
          )}
          {hazmat && (
            <p className="mt-2 text-sm font-semibold text-white">
              Matière dangereuse : ADR classe {adrClassInfo(adrClass).key} —{" "}
              {adrClassInfo(adrClass).label} ({adrClassInfo(adrClass).defaultProduct}).
              L'itinéraire en tiendra compte.
            </p>
          )}
          <button
            type="button"
            onClick={() => onFaireItineraire(fleet)}
            className="mt-4 flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3 font-display text-xl font-semibold uppercase tracking-wide text-white"
          >
            <RouteIcon size={20} aria-hidden />
            {fleet.length > 1
              ? "Faire l'itinéraire avec ces " + fleet.length + " camions"
              : "Faire l'itinéraire avec ce camion"}
          </button>
          <p className="mt-2 text-sm text-white/80">
            {fleet.length > 1
              ? "La Tournée s'ouvrira avec un camion par entrée (" + fleetSummary(fleet) + "), même trajet pour tous : tu saisiras le départ et la destination une fois."
              : "L'itinéraire s'ouvrira avec ce camion déjà sélectionné : tu saisiras le départ et la destination."}
          </p>
        </section>
      )}

      {items.length > 0 && result.options.length > 0 && (
        <section aria-label="Par type de camion" className="mt-5">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Par type de camion
          </h2>
          <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--dim)]">
                  <th className="px-3 py-2.5">Véhicule</th>
                  <th className="px-3 py-2.5">Charge utile</th>
                  <th className="px-3 py-2.5">Plateau (L × l × h)</th>
                  <th className="px-3 py-2.5">MPL total</th>
                  <th className="px-3 py-2.5">Camions</th>
                  <th className="px-3 py-2.5">Remplissage</th>
                </tr>
              </thead>
              <tbody>
                {result.options.map((o) => (
                  <tr
                    key={o.key}
                    className={
                      "border-b border-[var(--border)] last:border-0 " +
                      (result.best && o.key === result.best.key ? "bg-[var(--ok-bg)] font-semibold" : "")
                    }
                  >
                    <td className="px-3 py-2.5">
                      {o.name}
                      {result.best && o.key === result.best.key && (
                        <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold uppercase text-white">
                          Recommandé
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">{fmtKg(o.spec.payloadKg)}</td>
                    <td className="px-3 py-2.5">{fmtBed(o.spec)}</td>
                    <td className="px-3 py-2.5">{fmtFloorM(o.floorLengthM)}</td>
                    <td className="px-3 py-2.5 font-display text-xl font-bold">
                      {o.trucks}
                      <span className="ml-1 text-xs font-normal text-[var(--dim)]">
                        ({o.trucksByWeight} par le poids, {o.trucksByVolume} par le volume)
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {o.fillWeightPct} % poids · {o.fillVolumePct} % volume
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-[var(--dim)]">
            Charges utiles et plateaux : valeurs standard françaises.
          </p>
        </section>
      )}

      {items.length > 0 && result.loads.length > 0 && result.best && (
        <section aria-label="Détail par camion" className="mt-5">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Détail, camion par camion
          </h2>
          <div className="mt-3 space-y-3">
            {result.loads.map((load, i) => (
              <div
                key={i}
                className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <p className="font-semibold">
                  Camion {i + 1} — {load.vehicleName} · {fmtKg(load.weightKg)} (
                  {load.fillWeightPct} %) · {fmtM3(load.volumeM3)} ({load.fillVolumePct} %)
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--surface-alt)]" aria-hidden>
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: Math.max(load.fillWeightPct, load.fillVolumePct) + "%" }}
                  />
                </div>
                <p className="mt-1 text-sm text-[var(--dim)]">
                  Plancher occupé : {fmtFloorM(load.floorLengthM)} sur {fmtFloorM(load.bedLengthM)}{" "}
                  de plateau.
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {load.units.map((u) => (
                    <li key={u.name}>
                      {u.qty > 1 ? u.qty + " × " : ""}{u.name} — {fmtKg(u.weightKg)} · {fmtM3(u.volumeM3)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-label="Comment c'est calculé" className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-relaxed">
        <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
          Comment c'est calculé (estimation)
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Un article doit tenir dans le plateau du camion : sa hauteur ne dépasse pas la hauteur utile, et sa longueur et sa largeur tiennent dans le plateau (on peut tourner l'article : longueur et largeur sont interchangeables). Si tu renseignes un diamètre, l'article est compté comme un tube : un rectangle de longueur × diamètre × diamètre (son encombrement).</li>
          <li>Nombre de camions = le nombre réel issu du détail par camion : au minimum le plus contraignant entre le poids (poids total divisé par la charge utile, arrondi au-dessus) et le volume (volume total divisé par le volume utile du plateau, arrondi au-dessus), plus les camions ajoutés par l'encombrement des articles non empilables et le mètre plancher.</li>
          <li>La recommandation est la flotte avec le moins de camions possible ; à nombre égal, le plus petit véhicule.</li>
          <li>Le détail par camion remplit les plus gros articles d'abord. Un article non empilable réserve toute la hauteur utile au-dessus de lui : le remplissage peut alors demander un camion de plus que le calcul poids / volume, et c'est indiqué.</li>
          <li>Mètre plancher (MPL) : la longueur de plateau occupée au sol (surface au sol totale divisée par la largeur du plateau ; 1 mètre plancher = 1 m de plateau sur toute sa largeur). Les articles empilables comptent pour leur surface divisée par le nombre de couches qui tiennent en hauteur. Le détail par camion indique le plancher occupé sur la longueur du plateau : ça dit si ça tient au sol. Le MPL total affiché entre le poids total et le volume total est la somme du plancher occupé dans tous les camions de la recommandation ; le tableau « Par type de camion » indique le même total pour chaque type de camion.</li>
          <li>Matière dangereuse (ADR) : coche la case si ton chargement est une matière dangereuse, puis choisis sa classe (3 GNR par défaut ; les 9 classes sont proposées : gaz, liquides inflammables, corrosifs, radioactifs…). Elle est transmise à l'itinéraire et à la tournée avec le camion, quel que soit son type (même un fourgon) : l'itinéraire évite les interdictions matières dangereuses et adapte les alertes de tunnels à cette classe. Décochée, aucune restriction ADR n'est appliquée.</li>
          <li>Grue : la capacité minimum dépend du poids de l'article le plus lourd (poids unitaire arrondi au-dessus à 0,1 t, jamais moins de 0,1 t — la grue lève les articles un par un, pas tout le chargement d'un coup) ; la longueur de bras minimum dépend de la portée et de la hauteur du levage. Une grue qui lève 10 t à 3 m ne lève plus que 2 t à 15 m environ : plus le bras est long, moins elle lève. La hauteur du levage s'ajoute à la portée, et le poids des élingues et des accessoires n'est pas compté dans la capacité minimum. Si la portée est renseignée, le moment de charge (poids × portée, en tonnes-mètres) est affiché pour chaque article : c'est lui qui dimensionne la grue — une grue de 20 t·m lève 2 t à 10 m. Jusqu'à 80 t·m, un camion bras grue (grue auxiliaire HIAB montée sur le camion) suffit — sur un porteur 32 t, les grosses grues montées vont jusqu'à 80 t·m ; au-delà, il faut une grue mobile télescopique. Prévoir une grue d'au moins le moment affiché, avec de la marge. Si la grue est montée sur le camion, coche la case « Grue montée sur le camion » : son poids estimé (1,5 à 5 t selon le moment de charge) est déduit de la charge utile, et le nombre de camions est recalculé.</li>
          <li>Charges utiles et plateaux : valeurs standard françaises (semi-remorque 44 t : 29 t utiles, plateau 13,6 × 2,48 × 2,7 m ; camion 32 t : 19 t utiles, plateau 7,6 × 2,48 × 2,6 m). Le poids et les dimensions exacts de ton véhicule peuvent différer : vérifie avant de charger.</li>
          <li>Estimation seulement : l'arrimage, le centrage des charges et la signalisation sur place font foi.</li>
        </ul>
      </section>
    </div>
  );
}

// ---------- tableau de bord propriétaire ----------

function AdminScreen({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ["admin", token],
    queryFn: () => api.adminOverview({ token: token || undefined }),
  });
  const [error, setError] = useState("");
  const [generated, setGenerated] = useState<{ code: string; email: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [settingsForm, setSettingsForm] = useState<{ companyName: string; contactEmail: string; legalText: string } | null>(null);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin", token] });
    queryClient.invalidateQueries({ queryKey: ["settings"] });
  };
  const setBlocked = useMutation({
    mutationFn: (args: { userId: number; blocked: boolean }) =>
      api.adminSetBlocked({ token: token || undefined, ...args }),
    onSuccess: invalidate,
    onError: (e) => setError(e instanceof Error ? e.message : "Action impossible."),
  });
  const deleteUser = useMutation({
    mutationFn: (userId: number) => api.adminDeleteUser({ token: token || undefined, userId }),
    onSuccess: () => { setConfirmDelete(null); invalidate(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Suppression impossible."),
  });
  const generateCode = useMutation({
    mutationFn: (resetId: number) => api.adminGenerateResetCode({ token: token || undefined, resetId }),
    onSuccess: (res) => { setGenerated(res); invalidate(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Génération impossible."),
  });
  const markRead = useMutation({
    mutationFn: (id: number) => api.adminMarkContactRead({ token: token || undefined, id }),
    onSuccess: invalidate,
    onError: () => {},
  });
  const saveSettings = useMutation({
    mutationFn: () =>
      api.adminSaveSettings({
        token: token || undefined,
        companyName: settingsForm?.companyName || "",
        contactEmail: settingsForm?.contactEmail || "",
        legalText: settingsForm?.legalText || "",
      }),
    onSuccess: () => { setSettingsSaved(true); invalidate(); },
    onError: (e) => setError(e instanceof Error ? e.message : "Enregistrement impossible."),
  });

  if (overview.isPending) {
    return (
      <p className="py-16 text-center text-[var(--dim)]">
        <span className="spinner mr-2" aria-hidden /> Chargement du tableau de bord…
      </p>
    );
  }
  if (overview.error || !overview.data) {
    return (
      <p role="alert" className="rounded-2xl bg-[var(--danger-bg)] p-4 font-medium text-[var(--danger)]">
        {overview.error instanceof Error ? overview.error.message : "Tableau de bord inaccessible."}
      </p>
    );
  }
  const data = overview.data;
  const form = settingsForm || data.settings;
  const kindLabel: Record<string, string> = {
    register: "Inscription",
    login: "Connexion",
    reset_request: "Mot de passe oublié (demande)",
    reset_done: "Mot de passe réinitialisé",
    blocked_login: "Tentative de connexion (compte bloqué)",
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-4xl font-bold uppercase tracking-wide">
          <ShieldCheck size={32} className="text-[var(--accent)]" aria-hidden />
          Tableau de bord propriétaire
        </h1>
        <p className="text-[var(--dim)]">
          {data.users.length} compte{data.users.length > 1 ? "s" : ""} inscrit
          {data.users.length > 1 ? "s" : ""} · inscription libre, tu peux bloquer ou supprimer un
          compte.
        </p>
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">{error}</p>
      )}
      {generated && (
        <p role="status" className="rounded-xl bg-[var(--ok-bg)] p-4 font-medium text-[var(--ok)]">
          Code de réinitialisation pour <strong>{generated.email}</strong> :{" "}
          <strong className="text-2xl tracking-[0.2em]">{generated.code}</strong> — transmets-le à la
          personne (valable 2 h, 5 essais maximum), elle le saisira dans « Mot de passe oublié ».
        </p>
      )}

      <section aria-label="Comptes inscrits" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">Qui s'est inscrit</h2>
        {data.users.length === 0 ? (
          <p className="mt-2 text-[var(--dim)]">Aucun compte pour l'instant.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.users.map((u) => (
              <li key={u.id} className="rounded-xl border border-[var(--border)] p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {u.name}
                      {u.role === "owner" && (
                        <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold uppercase text-white">
                          Propriétaire
                        </span>
                      )}
                      {u.blocked && (
                        <span className="ml-2 rounded-full bg-[var(--danger)] px-2 py-0.5 text-xs font-bold uppercase text-white">
                          Bloqué
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {u.email}
                      {u.company ? " · " + u.company : ""}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      Inscrit le {fmtDateTime(u.createdAt)} · {u.loginCount} connexion
                      {u.loginCount > 1 ? "s" : ""}
                      {u.lastLoginAt ? " · dernière le " + fmtDateTime(u.lastLoginAt) : ""}
                    </p>
                  </div>
                  {u.role !== "owner" && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setBlocked.mutate({ userId: u.id, blocked: !u.blocked })}
                        className="flex items-center gap-1.5 rounded-lg bg-[var(--warn-bg)] px-3 py-2 text-sm font-semibold text-[var(--warn)]"
                      >
                        <Ban size={15} aria-hidden /> {u.blocked ? "Débloquer" : "Bloquer"}
                      </button>
                      {confirmDelete === u.id ? (
                        <>
                          <button type="button" onClick={() => deleteUser.mutate(u.id)} className="rounded-lg bg-[var(--danger)] px-3 py-2 text-sm font-semibold text-white">
                            Confirmer la suppression
                          </button>
                          <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold">
                            Garder
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(u.id)}
                          className="flex items-center gap-1.5 rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-sm font-semibold text-[var(--danger)]"
                        >
                          <Trash2 size={15} aria-hidden /> Supprimer
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section aria-label="Connexions récentes" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">Qui s'est connecté</h2>
          {data.recentLogins.length === 0 ? (
            <p className="mt-2 text-[var(--dim)]">Aucune connexion enregistrée.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {data.recentLogins.map((e, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 border-b border-[var(--border)] pb-2 last:border-0">
                  <span>
                    <span className="font-semibold">{kindLabel[e.kind] || e.kind}</span> — {e.name || e.email}
                    <span className="block text-[var(--dim)]">{e.email}</span>
                  </span>
                  <span className="text-[var(--dim)]">{fmtDateTime(e.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Demandes de mot de passe oublié" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">
            Mots de passe oubliés
          </h2>
          {data.pendingResets.length === 0 ? (
            <p className="mt-2 text-[var(--dim)]">Aucune demande en attente.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {data.pendingResets.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
                  <span className="text-sm">
                    <span className="font-semibold">{r.name || r.email}</span>
                    <span className="block text-[var(--dim)]">
                      {r.email} · demandé le {fmtDateTime(r.requestedAt)}
                      {r.hasCode ? " · code déjà généré" : ""}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => generateCode.mutate(r.id)}
                    disabled={generateCode.isPending}
                    className={navyBtn}
                  >
                    Générer un code
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-sm text-[var(--dim)]">
            {data.emailConfigured
              ? "Envoi d'e-mail automatique activé : le code part directement par e-mail à la personne (valable 2 h). Si elle ne le reçoit pas, tu peux toujours générer un code ici et le lui transmettre."
              : "Envoi d'e-mail non configuré : tu transmets le code à la personne, elle le saisit dans « Mot de passe oublié » avec son nouveau mot de passe."}
          </p>
        </section>
      </div>

      <section aria-label="Messages de contact" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">Messages de contact</h2>
        {data.contactMessages.length === 0 ? (
          <p className="mt-2 text-[var(--dim)]">Aucun message reçu.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.contactMessages.map((m) => (
              <li key={m.id} className={"rounded-xl border border-[var(--border)] p-3.5 " + (m.isRead ? "opacity-70" : "")}>
                <p className="font-semibold">
                  {m.name} <span className="font-normal text-[var(--dim)]">· {m.email} · {fmtDateTime(m.createdAt)}</span>
                  {!m.isRead && (
                    <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs font-bold uppercase text-white">
                      Nouveau
                    </span>
                  )}
                </p>
                <p className="mt-1 whitespace-pre-wrap">{m.message}</p>
                {!m.isRead && (
                  <button type="button" onClick={() => markRead.mutate(m.id)} className="mt-2 rounded-lg bg-[var(--surface-alt)] px-3 py-1.5 text-sm font-semibold">
                    Marquer comme lu
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Mentions légales et contact" className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold uppercase tracking-wide">
          <Building2 size={22} aria-hidden /> Mentions légales et contact
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-semibold">
            Nom de l'entreprise
            <input
              {...FIELDS.adminSaveSettings.companyName}
              className={inputCls + " mt-1"}
              value={form.companyName}
              onChange={(e) => setSettingsForm({ ...form, companyName: e.target.value })}
            />
          </label>
          <label className="block text-sm font-semibold">
            E-mail de contact affiché
            <input
              {...FIELDS.adminSaveSettings.contactEmail}
              className={inputCls + " mt-1"}
              type="email"
              value={form.contactEmail}
              onChange={(e) => setSettingsForm({ ...form, contactEmail: e.target.value })}
              placeholder="contact@…"
            />
          </label>
        </div>
        <label className="mt-3 block text-sm font-semibold">
          Texte des mentions légales
          <textarea
            {...FIELDS.adminSaveSettings.legalText}
            className={inputCls + " mt-1 min-h-44"}
            value={form.legalText}
            onChange={(e) => setSettingsForm({ ...form, legalText: e.target.value })}
          />
        </label>
        {settingsSaved && (
          <p role="status" className="mt-2 flex items-center gap-1.5 font-medium text-[var(--ok)]">
            <CheckCircle2 size={16} aria-hidden /> Enregistré.
          </p>
        )}
        <button
          type="button"
          onClick={() => { setSettingsSaved(false); saveSettings.mutate(); }}
          disabled={saveSettings.isPending}
          className={primaryBtn + " mt-3"}
        >
          Enregistrer les mentions légales
        </button>
      </section>
    </div>
  );
}

// ---------- pages d'information ----------

function LegalScreen({ legalText }: { legalText: string }) {
  return (
    <div className="mx-auto max-w-3xl rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
      <h1 className="flex items-center gap-2 font-display text-4xl font-bold uppercase tracking-wide">
        <Scale size={30} className="text-[var(--accent)]" aria-hidden /> Mentions légales
      </h1>
      <div className="mt-4 whitespace-pre-wrap leading-relaxed">
        {legalText || "Chargement des mentions légales…"}
      </div>
    </div>
  );
}

function ContactScreen({
  token,
  user,
  contactEmail,
}: {
  token: string;
  user: User | null;
  contactEmail: string;
}) {
  const [name, setName] = useState(user?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const send = useMutation({
    mutationFn: () => api.sendContact({ token: token || undefined, name, email, message }),
    onSuccess: () => { setSent(true); setMessage(""); },
    onError: (e) => setError(e instanceof Error ? e.message : "Envoi impossible."),
  });
  return (
    <div className="mx-auto max-w-2xl rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
      <h1 className="flex items-center gap-2 font-display text-4xl font-bold uppercase tracking-wide">
        <Mail size={30} className="text-[var(--accent)]" aria-hidden /> Contact
      </h1>
      <p className="mt-2 text-[var(--dim)]">
        Une question, un accès qui ne correspond pas à la réalité, une idée d'amélioration ?
        Écris-nous{contactEmail ? <> ou contacte-nous à <a className="font-semibold underline" href={"mailto:" + contactEmail}>{contactEmail}</a></> : ""}.
      </p>
      {sent && (
        <p role="status" className="mt-4 rounded-xl bg-[var(--ok-bg)] p-3 font-medium text-[var(--ok)]">
          Message envoyé, merci. Le propriétaire le verra dans son tableau de bord.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-[var(--danger-bg)] p-3 font-medium text-[var(--danger)]">{error}</p>
      )}
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => { e.preventDefault(); setError(""); setSent(false); send.mutate(); }}
      >
        <label className="block text-sm font-semibold">
          Nom
          <input {...FIELDS.sendContact.name} className={inputCls + " mt-1"} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block text-sm font-semibold">
          Adresse e-mail
          <input {...FIELDS.sendContact.email} className={inputCls + " mt-1"} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-sm font-semibold">
          Message
          <textarea {...FIELDS.sendContact.message} className={inputCls + " mt-1 min-h-36"} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <button type="submit" disabled={send.isPending} className={primaryBtn + " w-full"}>
          {send.isPending ? <span className="spinner" aria-hidden /> : null}
          Envoyer le message
        </button>
      </form>
    </div>
  );
}

function HelpScreen() {
  const sections: [string, string][] = [
    [
      "Itinéraire",
      "Choisis le véhicule (Camion 32 t par défaut, Semi-remorque 44 t, ou un autre porteur) et ce que tu transportes : « Pas de matières dangereuses » (par défaut) ou l'une des 9 classes ADR (classe 3 : GNR, classe 9 : batteries au lithium, classe 8 : corrosifs…). Les interdictions et restrictions de tunnels signalées s'adaptent à la classe choisie, dans l'itinéraire comme par camion en Tournée. Puis tape le départ et la destination : les suggestions apparaissent pendant la frappe, avec la ville et le code postal. Tu peux aussi dicter l'adresse au micro, ou saisir des coordonnées GPS (43,4601 / 5,2476 ou 43°27'36\"N 5°14'51\"E). Le calcul démarre tout seul quand tout est choisi. « Ajouter une étape » donne la multi-destination, dans l'ordre que tu donnes, avec distance, temps et accès vérifiés à chaque arrêt.",
    ],
    [
      "Les verdicts d'accès",
      "Accès possible : ton camion atteint chaque arrêt. Parcours difficile : il ne passe pas, l'appli descend la cascade (32 → 26 → 19 → 12 → 7,5 t → fourgon 3,5 t) et conseille le véhicule à engager. Accès VL uniquement — type voiture : seule une voiture passe, avec la raison probable. Accès impossible en véhicule : même une voiture n'atteint pas le point. Parcours à vérifier : la recherche des limitations n'a pas répondu, l'appli ne conclut pas à ta place.",
    ],
    [
      "Limitations et dérogations",
      "L'appli cherche automatiquement les limitations de tonnage, ponts bas et interdictions sur tout le trajet, partout en France : OpenStreetMap est la source principale, DiaLog (arrêtés officiels de l'État, DGITM) et data.gouv.fr complètent là où un jeu de données existe et est lisible. Quand ton camion doit passer par un tronçon limité, elle indique « Dérogation nécessaire ici » avec le lieu exact et la limite chiffrée ; pour les matières dangereuses, « Autorisation nécessaire ici ». L'appli signale seulement : la demande de dérogation ou d'autorisation reste à faire par les utilisateurs. L'encadré « Sources vérifiées » dit honnêtement quand une source ne répond pas ou ne couvre pas la zone.",
    ],
    [
      "Tournée (exploitant)",
      "Ajoute les camions un par un avec leur départ et leur destination : chacun reçoit son statut (accès possible, parcours difficile, VL uniquement, impossible) et le récapitulatif. Chaque camion a sa propre classe ADR. Le bouton « Envoyer le trajet » prépare le message complet (trajet, descriptif étape par étape, véhicule et classe ADR, verdict, dérogations) à copier ou envoyer par SMS/mail, à qui tu veux. La tournée peut être sauvegardée sur ton compte. Quand la flotte vient de « Matériel à transporter », le départ et la destination sont saisis une fois pour tous les camions.",
    ],
    [
      "Mes camions",
      "Sauvegarde tes véhicules (gabarit, tonnage, essieux, ADR, produit) sur ton compte pour les réutiliser en un geste dans Itinéraire et Tournée.",
    ],
    [
      "Matériel à transporter",
      "Saisis une liste de matériel avec le poids et les dimensions de chaque article (nom, poids, longueur, largeur, hauteur, quantité) : l'appli estime combien de camions il faut et de quel type (semi-remorque 44 t, camion 32 t ou porteur plus petit), avec le détail article par article, camion par camion. Le poids est toujours obligatoire, quelle que soit la marchandise. Si tu renseignes un diamètre, l'article est compté comme un tube : un rectangle de longueur × diamètre × diamètre (son encombrement). Un article doit tenir dans le plateau du camion (longueur et largeur interchangeables). Le nombre de camions affiché est le nombre réel issu du détail par camion : au minimum le plus contraignant entre le poids et le volume, plus les camions ajoutés par l'encombrement des articles non empilables et le mètre plancher. Le détail par camion indique aussi le mètre plancher occupé (la longueur de plateau au sol) : ça dit si ça tient au sol. Les charges utiles et les dimensions de plateau sont des valeurs standard françaises, affichées dans le tableau. C'est une estimation : la signalisation et le bon sens sur place font foi. Le bouton « Faire l'itinéraire avec ces camions » envoie la flotte recommandée vers l'itinéraire (un seul camion : il est déjà sélectionné) ou vers la Tournée (plusieurs camions : un par entrée, même trajet pour tous) ; tu saisis ensuite le départ et la destination.",
    ],
    [
      "Feuille de route",
      "Une fois le départ et l'arrivée trouvés, le descriptif de l'itinéraire s'affiche étape par étape, comme un GPS : routes empruntées et directions à suivre, pour chaque tronçon. Chaque calcul produit aussi une feuille de route : trajet, descriptif étape par étape, verdict, dérogations et autorisations à prévoir et sources. Tu peux la copier, l'envoyer par SMS ou mail, la télécharger, ou l'imprimer depuis le menu de ton navigateur.",
    ],
    [
      "Hors-ligne (zone blanche)",
      "Le dernier itinéraire calculé est gardé sur ton téléphone : sans réseau, l'appli le réaffiche avec sa carte, ses étapes, sa feuille de route et ses limitations — la carte montre les zones déjà visitées. En revanche, le recalcul, la recherche d'adresses et la connexion demandent du réseau : en zone blanche, prépare ton trajet avant de partir. Pour que l'appli s'ouvre hors-ligne, ouvre-la une première fois en ligne ; tu peux aussi l'ajouter à ton écran d'accueil depuis le menu du navigateur.",
    ],
    [
      "Compte et mot de passe oublié",
      "L'inscription est libre : chacun crée son compte. Sur la page de connexion, le lien « Mot de passe oublié » envoie un code de réinitialisation par e-mail (valable 2 h, 5 essais maximum) ; si l'envoi d'e-mail n'est pas configuré, le propriétaire te transmet le code, puis tu saisis ton nouveau mot de passe. Le propriétaire voit les inscrits et les connexions dans son tableau de bord et peut bloquer ou supprimer un compte.",
    ],
    [
      "Limites à connaître",
      "Les données viennent d'OpenStreetMap, de DiaLog (DGITM, arrêtés officiels) et de data.gouv.fr : une limitation peut manquer ou être périmée. La signalisation sur place fait toujours foi, et le conducteur reste responsable de son itinéraire, des dérogations et de la réglementation ADR.",
    ],
  ];
  return (
    <div className="mx-auto max-w-3xl rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
      <h1 className="flex items-center gap-2 font-display text-4xl font-bold uppercase tracking-wide">
        <HelpCircle size={30} className="text-[var(--accent)]" aria-hidden /> Aide
      </h1>
      <div className="mt-4 space-y-5">
        {sections.map(([title, text]) => (
          <section key={title}>
            <h2 className="font-display text-2xl font-semibold uppercase tracking-wide">{title}</h2>
            <p className="mt-1 leading-relaxed text-[var(--text)]">{text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
