// Build client autonome : Bun.build sur client/index.html → client/dist/.
// (Remplace buildClient du SDK Muse.)
//
// Bundle React en mode production, avec le plugin Tailwind. Le nommage des
// assets reprend celui du SDK pour que les URLs servies par le serveur
// (server/src/index.ts) correspondent.

import { readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import tailwindPlugin from "bun-plugin-tailwind";

const ENTRY = "./client/index.html";
const OUTDIR = "./client/dist";

await rm(OUTDIR, { force: true, recursive: true });

const result = await Bun.build({
  entrypoints: [ENTRY],
  outdir: OUTDIR,
  minify: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  naming: {
    asset: "assets/[name]-[hash].[ext]",
    chunk: "assets/[name]-[hash].[ext]",
    entry: "[name].[ext]",
  },
  plugins: [tailwindPlugin],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("build client échoué ; voir les diagnostics ci-dessus.");
}

// Bun écrit les assets importés sous `assets/<nom>-<hash>.<ext>` mais émet
// leur URL dans le JS/CSS sous la forme nue `./<nom>-<hash>.<ext>` — sans le
// préfixe `assets/`. Le navigateur les demanderait alors à la racine, où ils
// n'existent pas. On re-préfixe uniquement ces URLs nues en `./assets/...`.
const assetFiles = result.outputs
  .filter((output) => output.kind === "asset")
  .map((output) => basename(output.path));

for (const output of result.outputs) {
  if (!/\.(js|css|html)$/.test(output.path)) continue;
  let text = await output.text();
  let changed = false;
  for (const name of assetFiles) {
    const bare = `./${name}`;
    if (text.includes(bare)) {
      text = text.split(bare).join(`./assets/${name}`);
      changed = true;
    }
  }
  if (changed) await Bun.write(output.path, text);
}

// Le HTML d'entrée est copié tel quel par Bun.build : vérifier qu'il est bien là.
await readFile(join(OUTDIR, "index.html"), "utf8");
console.log(`Client construit dans ${OUTDIR}`);
