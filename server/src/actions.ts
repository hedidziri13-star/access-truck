// Actions Access Truck : comptes (inscription libre), tableau de bord
// propriétaire, camions sauvegardés par compte, itinéraires/tournées
// sauvegardés, contact, et calcul d'itinéraire poids lourd avec
// récupération automatique des limitations (voir routing.ts).

import { defineAction, isOwnerEmail, z, type ActionsModule, type Ctx } from "./sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { isEmailConfigured, sendResetCodeEmail } from "./email";
import {
  computeRoute as computeRouteEngine,
  searchPlaces as searchPlacesEngine,
  VEHICLE_PRESETS,
  type VehicleProfile,
} from "./routing";

// ---------- authentification ----------

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 },
    key,
    256,
  );
  return toHex(bits);
}

/** Code de réinitialisation à 8 chiffres, valable 2 h, 5 essais maximum. */
function generateResetCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(10000000 + ((arr[0] ?? 0) % 90000000));
}

const RESET_CODE_TTL_MS = 2 * 3600 * 1000;
/** Délai minimum entre deux envois de code pour le même compte (anti-spam). */
const RESET_REQUEST_THROTTLE_MS = 5 * 60 * 1000;

type UserRow = typeof schema.users.$inferSelect;

function publicUser(u: UserRow) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    company: u.company,
    role: u.role,
    blocked: u.blocked === 1,
    loginCount: u.loginCount,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}

const userSchema = z.object({
  id: z.number(),
  email: z.string(),
  name: z.string(),
  company: z.string(),
  role: z.enum(["owner", "user"]),
  blocked: z.boolean(),
  loginCount: z.number(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});

async function createSession(ctx: Ctx, userId: number): Promise<string> {
  const token = randomHex(32);
  const db = ctx.db<typeof schema>();
  await db.insert(schema.sessions).values({
    userId,
    tokenHash: await sha256(token),
    expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
  });
  return token;
}

async function userFromToken(ctx: Ctx, token: string | undefined): Promise<UserRow | null> {
  if (!token) return null;
  const db = ctx.db<typeof schema>();
  const tokenHash = await sha256(token);
  const sessions = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash))
    .limit(1);
  const session = sessions[0];
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
  const user = users[0];
  if (!user || user.blocked === 1) return null;
  return user;
}

async function requireUser(ctx: Ctx, token: string): Promise<UserRow> {
  const user = await userFromToken(ctx, token);
  if (!user) throw new Error("Session expirée ou compte bloqué. Reconnecte-toi.");
  return user;
}

/** Propriétaire : compte owner, ou e-mail propriétaire (OWNER_EMAIL). */
async function requireAdmin(ctx: Ctx, token: string | undefined): Promise<void> {
  if (ctx.viewer?.isOwner) return;
  const user = await userFromToken(ctx, token);
  if (user && (user.role === "owner" || isOwnerEmail(ctx, user.email))) return;
  throw new Error("Accès réservé au propriétaire.");
}

const emailField = z.string().trim().toLowerCase().email("Adresse e-mail invalide.").max(160);
const passwordField = z.string().min(8, "Mot de passe : 8 caractères minimum.").max(120);

const DEFAULT_SETTINGS: Record<string, string> = {
  companyName: "Dziri Corporate",
  contactEmail: "",
  legalText:
    "Access Truck by Dziri Corporate — application en phase de test, non publiée.\n\n" +
    "Éditeur : Dziri Corporate.\n" +
    "Hébergement : Railway (application hébergée par le propriétaire).\n\n" +
    "Objet : aide à la préparation d'itinéraires poids lourds en France. " +
    "L'application signale les limitations de tonnage, de gabarit et les interdictions " +
    "répertoriées le long d'un trajet.\n\n" +
    "Propriété intellectuelle : Access Truck, son nom, son logo, son code source, son design " +
    "et ses contenus sont la propriété exclusive de M. Hedi Dziri et sont protégés par le " +
    "droit d'auteur. Toute copie, reproduction, imitation ou réutilisation, même partielle, " +
    "de l'application, sans autorisation écrite préalable de M. Hedi Dziri, est interdite et " +
    "pourra faire l'objet de poursuites.\n\n" +
    "Carte : © OpenStreetMap et ses contributeurs.\n\n" +
    "Dérogations et autorisations : les demandes de dérogation de tonnage et les demandes " +
    "d'autorisation de livraison sont à la charge des utilisateurs. " +
    "L'application sert uniquement à signaler et alerter sur les limitations et les cas où une " +
    "dérogation ou une autorisation serait nécessaire ; elle ne fait pas les demandes à la " +
    "place des utilisateurs.\n\n" +
    "Les informations affichées dépendent des données cartographiques disponibles et peuvent " +
    "être incomplètes ou périmées. La signalisation sur place fait foi. Le conducteur reste " +
    "seul responsable de son itinéraire et du respect du code de la route et de la réglementation ADR.\n\n" +
    "Données personnelles : le compte (nom, e-mail, entreprise), les camions et les itinéraires " +
    "sauvegardés sont stockés dans la base de l'application pour le fonctionnement du service. " +
    "Le propriétaire peut bloquer ou supprimer un compte. Pour exercer vos droits, utilisez la page Contact.",
};

async function loadSettings(ctx: Ctx): Promise<Record<string, string>> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.settings);
  const out = { ...DEFAULT_SETTINGS };
  for (const row of rows) out[row.key] = row.value;
  return out;
}

// ---------- schémas partagés ----------

const placeSchema = z.object({
  label: z.string().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const profileSchema = z.object({
  name: z.string().min(1).max(80),
  weight: z.number().min(0.5).max(60),
  height: z.number().min(1).max(5),
  width: z.number().min(1).max(3.5),
  length: z.number().min(2).max(25),
  axle: z.number().min(0.5).max(20),
  axles: z.number().int().min(2).max(8),
  hazmat: z.boolean(),
  adrClass: z.string().max(10),
  product: z.string().max(60),
  auto: z.boolean().optional(),
});

const alertSchema = z.object({
  sev: z.enum(["red", "orange", "green"]),
  kind: z.string(),
  title: z.string(),
  where: z.string(),
  road: z.string(),
  limit: z.number().nullable(),
  derogation: z.boolean(),
  travelled: z.boolean(),
  distM: z.number(),
  cumKm: z.number(),
  lat: z.number(),
  lng: z.number(),
  source: z.string(),
  link: z.string().nullable(),
  lines: z.array(z.tuple([z.string(), z.string()])),
});

const stopSchema = z.object({
  type: z.enum(["rest_area", "fuel"]),
  label: z.string(),
  name: z.string().nullable(),
  cumKm: z.number(),
  distM: z.number(),
  lat: z.number(),
  lng: z.number(),
});

const routeResultSchema = z.object({
  verdict: z.enum(["ok", "difficult", "vl", "blocked", "verify", "error"]),
  verdictTitle: z.string(),
  verdictLines: z.array(z.string()),
  recommendedVehicle: z
    .object({ name: z.string(), specs: z.string(), use: z.string() })
    .nullable(),
  totalDistanceKm: z.number().nullable(),
  totalDurationSec: z.number().nullable(),
  legs: z.array(
    z.object({
      fromLabel: z.string(),
      toLabel: z.string(),
      status: z.enum(["ok", "difficult", "vl", "blocked", "error"]),
      vehicleName: z.string(),
      distanceKm: z.number().nullable(),
      durationSec: z.number().nullable(),
      gapM: z.number().nullable(),
      reason: z.string(),
      points: z.array(z.tuple([z.number(), z.number()])),
      maneuvers: z.array(
        z.object({ instruction: z.string(), lengthKm: z.number(), timeSec: z.number() }),
      ),
    }),
  ),
  alerts: z.array(alertSchema),
  stops: z.array(stopSchema),
  derogationLines: z.array(z.string()),
  adrReminder: z
    .object({ title: z.string(), lines: z.array(z.tuple([z.string(), z.string()])) })
    .nullable(),
  sources: z.object({
    osm: z.object({
      chunks: z.number(),
      failedChunks: z.number(),
      error: z.boolean(),
      anchors: z.number(),
      radiusM: z.number(),
      routeKm: z.number(),
    }),
    dataGouv: z.object({
      departments: z.array(z.string()),
      catalogError: z.boolean(),
      datasets: z.array(
        z.object({
          title: z.string(),
          org: z.string(),
          page: z.string().nullable(),
          status: z.string(),
          features: z.number(),
          near: z.number(),
        }),
      ),
    }),
    dialog: z.object({
      status: z.enum(["ok", "loading", "error"]),
      regulations: z.number(),
      near: z.number(),
      updatedAt: z.string().nullable(),
    }),
    checkedAt: z.string(),
  }),
  errorMessage: z.string().nullable(),
});

const truckSchema = z.object({
  id: z.number(),
  name: z.string(),
  presetKey: z.string(),
  weight: z.number(),
  height: z.number(),
  width: z.number(),
  length: z.number(),
  axle: z.number(),
  axles: z.number(),
  hazmat: z.boolean(),
  adrClass: z.string(),
  product: z.string(),
});

function publicTruck(t: typeof schema.trucks.$inferSelect) {
  return {
    id: t.id,
    name: t.name,
    presetKey: t.presetKey,
    weight: t.weight,
    height: t.height,
    width: t.width,
    length: t.length,
    axle: t.axle,
    axles: t.axles,
    hazmat: t.hazmat === 1,
    adrClass: t.adrClass,
    product: t.product,
  };
}

export const Actions = {
  // ----- comptes -----
  register: defineAction({
    description: "Crée un compte Access Truck (inscription libre) et ouvre une session ; le premier compte inscrit reçoit le rôle propriétaire.",
    request: z.object({
      name: z.string().trim().min(1, "Indique ton nom.").max(80),
      company: z.string().trim().max(100).default(""),
      email: emailField,
      password: passwordField,
    }),
    response: z.object({ token: z.string(), user: userSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.users).where(eq(schema.users.email, args.email)).limit(1);
      if (existing.length) throw new Error("Un compte existe déjà avec cette adresse e-mail. Connecte-toi.");
      const owners = await db
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.role, "owner"))
        .limit(1);
      // Le rôle propriétaire est accordé au premier compte inscrit, ou au
      // compte dont l'e-mail est celui du propriétaire (OWNER_EMAIL).
      const grantOwner = owners.length === 0 || isOwnerEmail(ctx, args.email);
      const salt = randomHex(16);
      const inserted = await db
        .insert(schema.users)
        .values({
          email: args.email,
          name: args.name,
          company: args.company,
          passwordHash: await hashPassword(args.password, salt),
          salt,
          role: grantOwner ? "owner" : "user",
          loginCount: 1,
          lastLoginAt: new Date(),
        })
        .returning();
      const user = inserted[0];
      if (!user) throw new Error("Inscription impossible, réessaie.");
      await db.insert(schema.loginEvents).values({ userId: user.id, kind: "register" });
      const token = await createSession(ctx, user.id);
      ctx.invalidateQueries();
      return { token, user: publicUser(user) };
    },
  }),

  login: defineAction({
    description: "Connecte un compte Access Truck avec e-mail et mot de passe.",
    request: z.object({ email: emailField, password: z.string().min(1).max(120) }),
    response: z.object({ token: z.string(), user: userSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, args.email)).limit(1);
      const user = rows[0];
      if (!user) throw new Error("E-mail ou mot de passe incorrect.");
      const hash = await hashPassword(args.password, user.salt);
      if (hash !== user.passwordHash) throw new Error("E-mail ou mot de passe incorrect.");
      if (user.blocked === 1) {
        await db.insert(schema.loginEvents).values({ userId: user.id, kind: "blocked_login" });
        throw new Error("Ce compte est bloqué par le propriétaire. Contacte-le via la page Contact.");
      }
      const updated = await db
        .update(schema.users)
        .set({ loginCount: user.loginCount + 1, lastLoginAt: new Date() })
        .where(eq(schema.users.id, user.id))
        .returning();
      await db.insert(schema.loginEvents).values({ userId: user.id, kind: "login" });
      const token = await createSession(ctx, user.id);
      ctx.invalidateQueries();
      return { token, user: publicUser(updated[0] || user) };
    },
  }),

  logout: defineAction({
    description: "Ferme la session Access Truck en cours.",
    request: z.object({ token: z.string().max(200) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, await sha256(args.token)));
      return { ok: true };
    },
  }),

  me: defineAction({
    description: "Renvoie le compte connecté (ou null) et si le compte connecté est celui du propriétaire.",
    request: z.object({ token: z.string().max(200).optional() }),
    response: z.object({
      user: userSchema.nullable(),
      isSpaceOwner: z.boolean(),
      hasAnyAccount: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await userFromToken(ctx, args.token);
      const any = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
      return {
        user: user ? publicUser(user) : null,
        isSpaceOwner: user ? user.role === "owner" || isOwnerEmail(ctx, user.email) : false,
        hasAnyAccount: any.length > 0,
      };
    },
  }),

  requestReset: defineAction({
    description:
      "Demande « Mot de passe oublié » : si l'envoi d'e-mail est configuré, un code à 8 chiffres (valable 2 h, 5 essais) part directement par e-mail ; sinon le propriétaire transmet le code (secours conservé). La réponse ne révèle jamais si le compte existe.",
    request: z.object({ email: emailField }),
    response: z.object({ ok: z.boolean(), message: z.string(), emailConfigured: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const emailConfigured = isEmailConfigured();
      const message = emailConfigured
        ? "Si un compte existe avec cette adresse, tu vas recevoir un code de réinitialisation par e-mail (valable 2 h). Vérifie aussi tes spams, puis saisis le code ci-dessous avec ton nouveau mot de passe. Si tu ne reçois rien, contacte le propriétaire."
        : "Si un compte existe avec cette adresse, ta demande est enregistrée. Le propriétaire te transmettra un code de réinitialisation ; saisis-le ci-dessous avec ton nouveau mot de passe.";
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, args.email)).limit(1);
      const user = rows[0];
      if (!user) return { ok: true, message, emailConfigured };
      // Anti-spam : une seule demande (et un seul e-mail) toutes les 5 minutes par compte.
      const latest = await db
        .select()
        .from(schema.resetCodes)
        .where(eq(schema.resetCodes.userId, user.id))
        .orderBy(desc(schema.resetCodes.id))
        .limit(1);
      if (latest[0] && latest[0].requestedAt.getTime() > Date.now() - RESET_REQUEST_THROTTLE_MS) {
        return { ok: true, message, emailConfigured };
      }
      const inserted = await db
        .insert(schema.resetCodes)
        .values({ userId: user.id })
        .returning({ id: schema.resetCodes.id });
      const resetId = inserted[0]?.id;
      await db.insert(schema.loginEvents).values({ userId: user.id, kind: "reset_request" });
      ctx.invalidateQueries();
      if (emailConfigured && resetId !== undefined) {
        const code = generateResetCode();
        await db
          .update(schema.resetCodes)
          .set({ codeHash: await sha256(code), attempts: 0, expiresAt: new Date(Date.now() + RESET_CODE_TTL_MS) })
          .where(eq(schema.resetCodes.id, resetId));
        // Échec d'envoi (clé invalide, quota dépassé, réseau) : la demande
        // reste enregistrée et le propriétaire peut toujours générer et
        // transmettre un code depuis son tableau de bord.
        const sent = await sendResetCodeEmail(user.email, code);
        if (!sent.ok) console.error(`[requestReset] e-mail non envoyé à ${user.email} : ${sent.error || "?"}`);
      }
      return { ok: true, message, emailConfigured };
    },
  }),

  resetPassword: defineAction({
    description: "Réinitialise le mot de passe avec le code transmis par le propriétaire.",
    request: z.object({
      email: emailField,
      code: z.string().trim().min(4).max(12),
      newPassword: passwordField,
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.email, args.email)).limit(1);
      const user = rows[0];
      if (!user) throw new Error("Code invalide ou expiré. Refais une demande « Mot de passe oublié ».");
      const codes = await db
        .select()
        .from(schema.resetCodes)
        .where(eq(schema.resetCodes.userId, user.id))
        .orderBy(desc(schema.resetCodes.id))
        .limit(5);
      const codeHash = await sha256(args.code.toUpperCase());
      const valid = codes.find(
        (c) =>
          c.codeHash === codeHash &&
          !c.usedAt &&
          c.attempts < 5 &&
          c.expiresAt &&
          c.expiresAt.getTime() > Date.now(),
      );
      if (!valid) {
        // Anti-force-brute : 5 essais maximum, ensuite le code est mort.
        const pending = codes.find((c) => !c.usedAt && c.codeHash);
        if (pending) {
          await db
            .update(schema.resetCodes)
            .set({ attempts: pending.attempts + 1 })
            .where(eq(schema.resetCodes.id, pending.id));
        }
        throw new Error("Code invalide ou expiré. Refais une demande « Mot de passe oublié ».");
      }
      const salt = randomHex(16);
      await db
        .update(schema.users)
        .set({ passwordHash: await hashPassword(args.newPassword, salt), salt })
        .where(eq(schema.users.id, user.id));
      await db.update(schema.resetCodes).set({ usedAt: new Date() }).where(eq(schema.resetCodes.id, valid.id));
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
      await db.insert(schema.loginEvents).values({ userId: user.id, kind: "reset_done" });
      ctx.invalidateQueries();
      return { ok: true, message: "Mot de passe changé. Tu peux te connecter avec ton nouveau mot de passe." };
    },
  }),

  // ----- tableau de bord propriétaire -----
  adminOverview: defineAction({
    description: "Tableau de bord propriétaire : inscrits, connexions, demandes de réinitialisation, messages de contact.",
    request: z.object({ token: z.string().max(200).optional() }),
    response: z.object({
      users: z.array(userSchema),
      recentLogins: z.array(
        z.object({ email: z.string(), name: z.string(), kind: z.string(), at: z.string() }),
      ),
      pendingResets: z.array(
        z.object({ id: z.number(), email: z.string(), name: z.string(), requestedAt: z.string(), hasCode: z.boolean() }),
      ),
      contactMessages: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          email: z.string(),
          message: z.string(),
          isRead: z.boolean(),
          createdAt: z.string(),
        }),
      ),
      settings: z.object({ companyName: z.string(), contactEmail: z.string(), legalText: z.string() }),
      emailConfigured: z.boolean(),
    }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const users = await db.select().from(schema.users).orderBy(asc(schema.users.id));
      const events = await db
        .select()
        .from(schema.loginEvents)
        .orderBy(desc(schema.loginEvents.id))
        .limit(40);
      const byId = new Map(users.map((u) => [u.id, u]));
      const resets = await db
        .select()
        .from(schema.resetCodes)
        .orderBy(desc(schema.resetCodes.id))
        .limit(30);
      const messages = await db
        .select()
        .from(schema.contactMessages)
        .orderBy(desc(schema.contactMessages.id))
        .limit(50);
      const settings = await loadSettings(ctx);
      return {
        users: users.map(publicUser),
        recentLogins: events.map((e) => ({
          email: byId.get(e.userId)?.email || "(compte supprimé)",
          name: byId.get(e.userId)?.name || "",
          kind: e.kind,
          at: e.at.toISOString(),
        })),
        pendingResets: resets
          .filter((r) => !r.usedAt)
          .map((r) => ({
            id: r.id,
            email: byId.get(r.userId)?.email || "(compte supprimé)",
            name: byId.get(r.userId)?.name || "",
            requestedAt: r.requestedAt.toISOString(),
            hasCode: !!r.codeHash,
          })),
        contactMessages: messages.map((m) => ({
          id: m.id,
          name: m.name,
          email: m.email,
          message: m.message,
          isRead: m.isRead === 1,
          createdAt: m.createdAt.toISOString(),
        })),
        settings: {
          companyName: settings.companyName || "",
          contactEmail: settings.contactEmail || "",
          legalText: settings.legalText || "",
        },
        emailConfigured: isEmailConfigured(),
      };
    },
  }),

  adminSetBlocked: defineAction({
    description: "Bloque ou débloque un compte (propriétaire uniquement).",
    request: z.object({ token: z.string().max(200).optional(), userId: z.number().int(), blocked: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.id, args.userId)).limit(1);
      const target = rows[0];
      if (!target) throw new Error("Compte introuvable.");
      if (target.role === "owner") throw new Error("Le compte propriétaire ne peut pas être bloqué.");
      await db.update(schema.users).set({ blocked: args.blocked ? 1 : 0 }).where(eq(schema.users.id, args.userId));
      if (args.blocked) await db.delete(schema.sessions).where(eq(schema.sessions.userId, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminDeleteUser: defineAction({
    description: "Supprime un compte et ses camions/itinéraires sauvegardés (propriétaire uniquement).",
    request: z.object({ token: z.string().max(200).optional(), userId: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.users).where(eq(schema.users.id, args.userId)).limit(1);
      const target = rows[0];
      if (!target) throw new Error("Compte introuvable.");
      if (target.role === "owner") throw new Error("Le compte propriétaire ne peut pas être supprimé.");
      // Suppressions séquentielles (le driver bun:sqlite n'expose pas batch()).
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, args.userId));
      await db.delete(schema.trucks).where(eq(schema.trucks.userId, args.userId));
      await db.delete(schema.savedRoutes).where(eq(schema.savedRoutes.userId, args.userId));
      await db.delete(schema.resetCodes).where(eq(schema.resetCodes.userId, args.userId));
      await db.delete(schema.loginEvents).where(eq(schema.loginEvents.userId, args.userId));
      await db.delete(schema.users).where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminGenerateResetCode: defineAction({
    description: "Génère le code de réinitialisation à transmettre à l'utilisateur (propriétaire uniquement, valable 2 h, 5 essais maximum).",
    request: z.object({ token: z.string().max(200).optional(), resetId: z.number().int() }),
    response: z.object({ code: z.string(), email: z.string() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.resetCodes).where(eq(schema.resetCodes.id, args.resetId)).limit(1);
      const reset = rows[0];
      if (!reset || reset.usedAt) throw new Error("Demande introuvable ou déjà utilisée.");
      const users = await db.select().from(schema.users).where(eq(schema.users.id, reset.userId)).limit(1);
      const user = users[0];
      if (!user) throw new Error("Compte introuvable.");
      const code = generateResetCode();
      await db
        .update(schema.resetCodes)
        .set({ codeHash: await sha256(code), attempts: 0, expiresAt: new Date(Date.now() + RESET_CODE_TTL_MS) })
        .where(eq(schema.resetCodes.id, reset.id));
      ctx.invalidateQueries();
      return { code, email: user.email };
    },
  }),

  adminMarkContactRead: defineAction({
    description: "Marque un message de contact comme lu (propriétaire uniquement).",
    request: z.object({ token: z.string().max(200).optional(), id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await db.update(schema.contactMessages).set({ isRead: 1 }).where(eq(schema.contactMessages.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adminSaveSettings: defineAction({
    description: "Enregistre les mentions légales et le contact affichés dans l'appli (propriétaire uniquement).",
    request: z.object({
      token: z.string().max(200).optional(),
      companyName: z.string().trim().min(1).max(100),
      contactEmail: z.string().trim().max(160),
      legalText: z.string().trim().min(1).max(8000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireAdmin(ctx, args.token);
      const db = ctx.db<typeof schema>();
      for (const [key, value] of [
        ["companyName", args.companyName],
        ["contactEmail", args.contactEmail],
        ["legalText", args.legalText],
      ] as const) {
        await db
          .insert(schema.settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: schema.settings.key, set: { value } });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getSettings: defineAction({
    description: "Mentions légales, nom d'entreprise et e-mail de contact affichés dans l'appli.",
    request: z.object({}),
    response: z.object({ companyName: z.string(), contactEmail: z.string(), legalText: z.string(), emailConfigured: z.boolean() }),
    async handler(ctx) {
      const settings = await loadSettings(ctx);
      return {
        companyName: settings.companyName || "",
        contactEmail: settings.contactEmail || "",
        legalText: settings.legalText || "",
        emailConfigured: isEmailConfigured(),
      };
    },
  }),

  sendContact: defineAction({
    description: "Envoie un message au propriétaire via la page Contact (sauvegardé dans le tableau de bord).",
    request: z.object({
      token: z.string().max(200).optional(),
      name: z.string().trim().min(1, "Indique ton nom.").max(80),
      email: emailField,
      message: z.string().trim().min(1, "Écris ton message.").max(3000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await userFromToken(ctx, args.token);
      await db.insert(schema.contactMessages).values({
        userId: user ? user.id : null,
        name: args.name,
        email: args.email,
        message: args.message,
      });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ----- camions sauvegardés par compte -----
  listTrucks: defineAction({
    description: "Liste les camions sauvegardés du compte connecté.",
    request: z.object({ token: z.string().max(200) }),
    response: z.object({ trucks: z.array(truckSchema) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.trucks)
        .where(eq(schema.trucks.userId, user.id))
        .orderBy(asc(schema.trucks.id));
      return { trucks: rows.map(publicTruck) };
    },
  }),

  saveTruck: defineAction({
    description: "Crée ou modifie un camion sauvegardé du compte connecté.",
    request: z.object({
      token: z.string().max(200),
      id: z.number().int().optional(),
      name: z.string().trim().min(1, "Donne un nom au camion.").max(80),
      presetKey: z.string().max(10),
      weight: z.number().min(0.5).max(60),
      height: z.number().min(1).max(5),
      width: z.number().min(1).max(3.5),
      length: z.number().min(2).max(25),
      axle: z.number().min(0.5).max(20),
      axles: z.number().int().min(2).max(8),
      hazmat: z.boolean(),
      adrClass: z.string().max(10),
      product: z.string().max(60),
    }),
    response: z.object({ truck: truckSchema }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const values = {
        name: args.name,
        presetKey: args.presetKey,
        weight: args.weight,
        height: args.height,
        width: args.width,
        length: args.length,
        axle: args.axle,
        axles: args.axles,
        hazmat: args.hazmat ? 1 : 0,
        adrClass: args.adrClass,
        product: args.product,
      };
      if (args.id) {
        const rows = await db.select().from(schema.trucks).where(eq(schema.trucks.id, args.id)).limit(1);
        const existing = rows[0];
        if (!existing || existing.userId !== user.id) throw new Error("Camion introuvable.");
        const updated = await db
          .update(schema.trucks)
          .set(values)
          .where(eq(schema.trucks.id, args.id))
          .returning();
        ctx.invalidateQueries();
        return { truck: publicTruck(updated[0] as typeof schema.trucks.$inferSelect) };
      }
      const inserted = await db
        .insert(schema.trucks)
        .values({ ...values, userId: user.id })
        .returning();
      ctx.invalidateQueries();
      return { truck: publicTruck(inserted[0] as typeof schema.trucks.$inferSelect) };
    },
  }),

  deleteTruck: defineAction({
    description: "Supprime un camion sauvegardé du compte connecté.",
    request: z.object({ token: z.string().max(200), id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.trucks).where(eq(schema.trucks.id, args.id)).limit(1);
      const existing = rows[0];
      if (!existing || existing.userId !== user.id) throw new Error("Camion introuvable.");
      await db.delete(schema.trucks).where(eq(schema.trucks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ----- itinéraires / tournées sauvegardés -----
  listSavedRoutes: defineAction({
    description: "Liste les itinéraires et tournées sauvegardés du compte connecté.",
    request: z.object({ token: z.string().max(200) }),
    response: z.object({
      routes: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          kind: z.enum(["itineraire", "tournee"]),
          payloadJson: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.savedRoutes)
        .where(eq(schema.savedRoutes.userId, user.id))
        .orderBy(desc(schema.savedRoutes.id))
        .limit(100);
      return {
        routes: rows.map((r) => ({
          id: r.id,
          title: r.title,
          kind: r.kind,
          payloadJson: r.payloadJson,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  saveRoute: defineAction({
    description: "Sauvegarde un itinéraire ou une tournée dans le compte connecté.",
    request: z.object({
      token: z.string().max(200),
      title: z.string().trim().min(1).max(160),
      kind: z.enum(["itineraire", "tournee"]),
      payloadJson: z.string().max(200000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.savedRoutes)
        .values({ userId: user.id, title: args.title, kind: args.kind, payloadJson: args.payloadJson })
        .returning();
      ctx.invalidateQueries();
      return { id: (inserted[0] as typeof schema.savedRoutes.$inferSelect).id };
    },
  }),

  deleteSavedRoute: defineAction({
    description: "Supprime un itinéraire ou une tournée sauvegardé.",
    request: z.object({ token: z.string().max(200), id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.savedRoutes).where(eq(schema.savedRoutes.id, args.id)).limit(1);
      const existing = rows[0];
      if (!existing || existing.userId !== user.id) throw new Error("Élément introuvable.");
      await db.delete(schema.savedRoutes).where(eq(schema.savedRoutes.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ----- recherche et calcul -----
  getPresets: defineAction({
    description: "Profils véhicules de référence (44 t, 32 t, porteurs, fourgon, VL).",
    request: z.object({}),
    response: z.object({
      presets: z.array(z.object({ key: z.string(), profile: profileSchema })),
    }),
    async handler() {
      return {
        presets: Object.entries(VEHICLE_PRESETS).map(([key, profile]) => ({
          key,
          profile: profile as VehicleProfile,
        })),
      };
    },
  }),

  searchPlaces: defineAction({
    description: "Suggestions d'adresses en France (API Adresse data.gouv.fr, secours OpenStreetMap).",
    request: z.object({ token: z.string().max(200), q: z.string().trim().min(2).max(160) }),
    response: z.object({
      places: z.array(
        z.object({
          label: z.string(),
          context: z.string(),
          postcode: z.string(),
          lat: z.number(),
          lng: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const places = await searchPlacesEngine(args.q, 8);
      return { places };
    },
  }),

  computeRoute: defineAction({
    description:
      "Calcule un itinéraire poids lourd (multi-destination possible), descend la cascade si le camion ne passe pas, et récupère les limitations de tonnage/gabarit/ADR le long du trajet partout en France (OpenStreetMap, complément data.gouv.fr).",
    request: z.object({
      token: z.string().max(200),
      places: z.array(placeSchema).min(2).max(12),
      profile: profileSchema,
      avoidTolls: z.boolean().default(false),
      avoidHighways: z.boolean().default(false),
    }),
    response: routeResultSchema,
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      try {
        return await computeRouteEngine({
          places: args.places,
          profile: args.profile as VehicleProfile,
          avoidTolls: args.avoidTolls,
          avoidHighways: args.avoidHighways,
        });
      } catch (e) {
        throw new Error(
          e instanceof Error
            ? e.message + " Réessaie dans un instant, ou vérifie les adresses choisies."
            : "Calcul impossible pour le moment. Réessaie dans un instant.",
        );
      }
    },
  }),
} satisfies ActionsModule;
