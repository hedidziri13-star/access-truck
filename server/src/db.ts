// Connexion SQLite (Drizzle) + migrations appliquées au démarrage.
//
// Base neuve : aucune donnée n'est copiée depuis l'artefact Muse. Les
// migrations 0001-0006 de drizzle/ créent les tables au premier démarrage
// (comptes, sessions, camions, itinéraires, codes de réinitialisation…).
// Chemin de la base : DATABASE_PATH (Railway : /data/app.db sur le volume
// persistant), sinon ./data/app.db en local.

import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema";

export function databasePath(): string {
  return process.env.DATABASE_PATH || join(process.cwd(), "data", "app.db");
}

let _db: BunSQLiteDatabase<typeof schema> | null = null;

export function getDb(): BunSQLiteDatabase<typeof schema> {
  if (_db) return _db;
  const path = databasePath();
  mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  _db = drizzle(sqlite, { schema });
  const migrationsFolder = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "drizzle",
  );
  migrate(_db, { migrationsFolder });
  return _db;
}
