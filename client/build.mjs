// Build client autonome : Bun.build sur client/index.html → client/dist/.
// (Remplace buildClient du SDK Muse.)
//
// Bundle React en mode production, avec le plugin Tailwind. Le nommage des
// assets reprend celui du SDK pour que les URLs servies par le serveur
// (server/src/index.ts) correspondent.

import { createHash } from "node:crypto";
import { copyFile, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import tailwindPlugin from "bun-plugin-tailwind";

const ENTRY = "./client/index.html";
const OUTDIR = "./client/dist";
const PUBLIC = "./client/public";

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

// Fichiers publics (hors-ligne / PWA) : manifeste, icône et service worker.
// La version du service worker est une empreinte du contenu construit :
// chaque nouveau build invalide l'ancien cache de l'appli, qui est
// supprimé à l'activation du nouveau service worker.
const appVersion = createHash("sha256")
  .update(result.outputs.map((o) => basename(o.path)).join("\n"))
  .digest("hex")
  .slice(0, 12);
const sw = await readFile(join(PUBLIC, "sw.js"), "utf8");
if (!sw.includes("__APP_VERSION__")) {
  throw new Error("service worker : le marqueur __APP_VERSION__ est absent.");
}
await Bun.write(join(OUTDIR, "sw.js"), sw.split("__APP_VERSION__").join(appVersion));
await copyFile(join(PUBLIC, "manifest.webmanifest"), join(OUTDIR, "manifest.webmanifest"));
await copyFile(join(PUBLIC, "icon.svg"), join(OUTDIR, "icon.svg"));
console.log(`Service worker version ${appVersion} copié dans ${OUTDIR}`);

// Les liens vers le manifeste et l'icône sont injectés ici, pas dans
// client/index.html : Bun.build essaierait de les résoudre comme des
// assets à empaqueter et échouerait (ils vivent dans client/public).
const distIndexPath = join(OUTDIR, "index.html");
const distIndex = await readFile(distIndexPath, "utf8");
if (!distIndex.includes("manifest.webmanifest")) {
  await Bun.write(
    distIndexPath,
    distIndex.replace(
      "</head>",
      '    <link rel="manifest" href="/manifest.webmanifest" />\n    <link rel="apple-touch-icon" href="/icon.svg" />\n  </head>',
    ),
  );
}

console.log(`Client construit dans ${OUTDIR}`);
