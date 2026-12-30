// Remplacement local minimal du SDK Muse (@hatch/space-sdk).
//
// Ce paquet n'est pas publié sur npm (404 sur le registre public) : le code
// qui en dépendait est réécrit ici. Ce module fournit exactement ce que
// server/src/actions.ts utilise : defineAction, z, les types ActionsModule
// et Ctx. Le comportement est identique à celui du SDK : defineAction ne
// fait qu'attacher les schémas zod à la fonction handler ; la validation
// des requêtes/réponses est faite par le dispatcher de server/src/index.ts.

import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

/** E-mail du propriétaire (variable d'environnement OWNER_EMAIL). */
function ownerEmailEnv(): string | undefined {
  const v = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return v ? v : undefined;
}

export interface Ctx {
  /** Accès base de données (Drizzle). Le générique ne sert qu'au typage. */
  db: <T extends Record<string, unknown>>() => BunSQLiteDatabase<T>;
  /** Toujours absent hors Muse (pas de visiteur Muse). Conservé pour compatibilité. */
  viewer?: { isOwner: boolean };
  /** E-mail du propriétaire, ou undefined si non configuré. */
  ownerEmail: string | undefined;
  /** Sans effet hors Muse : le client invalide ses propres requêtes. */
  invalidateQueries: () => void;
}

/** Vrai quand l'e-mail donné est celui du propriétaire (OWNER_EMAIL). */
export function isOwnerEmail(ctx: Ctx, email: string): boolean {
  return !!ctx.ownerEmail && email.trim().toLowerCase() === ctx.ownerEmail;
}

export type ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> = {
  readonly __brand: "@hatch/space-sdk/action/v1";
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
};

export function defineAction<
  Req extends z.ZodType,
  Res extends z.ZodType,
>(spec: {
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return {
    __brand: "@hatch/space-sdk/action/v1",
    request: spec.request,
    response: spec.response,
    ...(spec.description !== undefined ? { description: spec.description } : {}),
    handler: spec.handler,
  };
}

export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: any) => Promise<any>;
  }
>;

export { ownerEmailEnv };
