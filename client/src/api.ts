// Client RPC typé, sans le SDK Muse.
//
// Même protocole que le client SDK d'origine : POST { action, args } vers
// /actions, réponse { data } ou { error }. Les types viennent directement
// de server/src/actions.ts — aucun codegen. `import type { Actions }` est
// type-only par design : le bundle client ne tire jamais le runtime
// serveur (bun:sqlite, etc.).

import type { z } from "zod";
import type { Actions } from "../../server/src/actions";

type ActionResponse<A extends { response: z.ZodType }> = z.infer<A["response"]>;

type ActionClient<A extends Record<string, { request: z.ZodType; response: z.ZodType }>> = {
  [K in keyof A]: (args: z.input<A[K]["request"]>) => Promise<ActionResponse<A[K]>>;
};

export type ApiRequest<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Parameters<C[K]>[0];

export type ApiResponse<
  C extends Record<string, (args: never) => Promise<unknown>>,
  K extends keyof C,
> = Awaited<ReturnType<C[K]>>;

function createActionClient<
  A extends Record<string, { request: z.ZodType; response: z.ZodType }>,
>(): ActionClient<A> {
  return new Proxy({} as ActionClient<A>, {
    get(_target, name) {
      // Symboles et méthodes de promesse ne doivent pas devenir des actions.
      if (typeof name !== "string") return undefined;
      if (name === "then" || name === "catch" || name === "finally") return undefined;
      return async (args: unknown) => {
        let res: Response;
        try {
          res = await fetch("/actions", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: name, args: args ?? {} }),
          });
        } catch {
          throw new Error("Impossible de joindre le serveur. Vérifie ta connexion puis réessaie.");
        }
        const body = await res.json().catch(() => null);
        if (body && typeof body === "object" && "error" in body && body.error) {
          throw new Error(String(body.error));
        }
        if (!res.ok) {
          throw new Error("La requête a échoué. Réessaie dans un instant.");
        }
        return (body as { data: unknown }).data;
      };
    },
  });
}

export const api = createActionClient<typeof Actions>();
