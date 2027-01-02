// Point d'entrée HTTP de la variante autonome (Bun.serve).
//
// - Sert le client construit (client/dist) en statique.
// - Expose POST /actions : dispatche les 24 actions de server/src/actions.ts
//   (même protocole que le client SDK : corps { action, args }, réponse
//   { data } en cas de succès, { error } sinon).
// - GET /api/health : sonde de santé (Railway).
// - Écoute process.env.PORT (injecté par Railway), 3000 par défaut.
// - Les migrations sont appliquées au démarrage (voir db.ts).

import { join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { Actions } from "./actions";
import { getDb } from "./db";
import { warmDialogCache } from "./routing";
import { ownerEmailEnv, type Ctx } from "./sdk";

const PORT = Number(process.env.PORT || 3000);
const CLIENT_DIST = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "client",
  "dist",
);

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function makeCtx(): Ctx {
  const db = getDb();
  return {
    db: (() => db) as Ctx["db"],
    viewer: undefined,
    ownerEmail: ownerEmailEnv(),
    invalidateQueries: () => {},
  };
}

async function handleAction(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Corps JSON invalide." }, 400);
  }
  const actionName = (body as { action?: unknown })?.action;
  const args = (body as { args?: unknown })?.args ?? {};
  const def = (Actions as Record<string, { request: any; response: any; handler: any }>)[
    typeof actionName === "string" ? actionName : ""
  ];
  if (!def || typeof def.handler !== "function") {
    return json({ error: `Action inconnue : ${String(actionName)}` }, 404);
  }
  const parsed = def.request.safeParse(args);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return json({ error: first?.message || "Arguments invalides." }, 400);
  }
  try {
    const result = await def.handler(makeCtx(), parsed.data);
    const checked = def.response.safeParse(result);
    if (!checked.success) {
      console.error(`[actions] réponse invalide pour ${actionName}:`, checked.error.issues);
      return json({ error: "Réponse invalide du serveur." }, 500);
    }
    return json({ data: checked.data });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erreur serveur.";
    return json({ error: message }, 400);
  }
}

function contentType(path: string): string {
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  if (path.endsWith(".webmanifest")) return "application/manifest+json; charset=utf-8";
  if (path.endsWith(".json")) return "application/json; charset=utf-8";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".webp")) return "image/webp";
  if (path.endsWith(".svg")) return "image/svg+xml";
  if (path.endsWith(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

async function serveStatic(pathname: string): Promise<Response | null> {
  const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = resolve(join(CLIENT_DIST, normalize(rel)));
  if (!resolved.startsWith(CLIENT_DIST + sep) && resolved !== CLIENT_DIST) return null;
  const file = Bun.file(resolved);
  if (!(await file.exists())) return null;
  return new Response(file, { headers: { "content-type": contentType(resolved) } });
}

// Migrations au démarrage : la base est prête avant la première requête.
getDb();

// DiaLog (arrêtés officiels) : pré-chargement en arrière-plan, non bloquant.
warmDialogCache();

Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/actions" && req.method === "POST") {
      return handleAction(req);
    }
    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }
    const file = await serveStatic(url.pathname);
    if (file) return file;
    // Repli SPA : les chemins sans extension renvoient index.html.
    if (!url.pathname.includes(".")) {
      const index = Bun.file(join(CLIENT_DIST, "index.html"));
      if (await index.exists()) {
        return new Response(index, { headers: { "content-type": "text/html; charset=utf-8" } });
      }
    }
    return new Response("Introuvable", { status: 404 });
  },
});

console.log(`Access Truck autonome : http://localhost:${PORT} (base ${process.env.DATABASE_PATH || "./data/app.db"})`);
