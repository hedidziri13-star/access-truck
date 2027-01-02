// Service worker Access Truck — hors-ligne minimal et robuste.
//
// Ce qu'il fait :
// - Met en cache l'enveloppe de l'appli (index.html + JS/CSS) pour que
//   l'appli s'ouvre sans réseau.
// - Met en cache les tuiles OpenStreetMap déjà visitées (cache à l'usage,
//   300 tuiles maximum, les plus anciennes sont supprimées) pour que la
//   carte du trajet reste visible hors-ligne.
// - Ne met JAMAIS en cache les appels /actions : le calcul d'itinéraire,
//   la recherche d'adresses et la connexion demandent toujours du réseau.
//
// Mise à jour propre : `__APP_VERSION__` est remplacé par le build
// (client/build.mjs) par une empreinte du contenu construit. À chaque
// nouvelle version, l'ancien cache de l'appli est supprimé à l'activation
// et la nouvelle version prend le relais (skipWaiting + clients.claim).
// Les fichiers JS/CSS ont des noms avec empreinte, donc un vieux fichier
// en cache ne peut pas être servi à la place d'un nouveau.

const APP_VERSION = "__APP_VERSION__";
const APP_CACHE = "access-truck-app-" + APP_VERSION;
const TILE_CACHE = "access-truck-tiles-v1";
const TILE_PREFIX = "https://tile.openstreetmap.org/";
const MAX_TILES = 300;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(["/", "/index.html"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== APP_CACHE && key !== TILE_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Tuiles de carte : cache-first, à l'usage.
  if (url.href.startsWith(TILE_PREFIX)) {
    event.respondWith(tileResponse(req));
    return;
  }

  // Hors origine (autres domaines) : on ne touche à rien.
  if (url.origin !== self.location.origin) return;

  // Navigation : réseau d'abord (pour récupérer la dernière version),
  // repli sur l'index.html en cache quand on est hors-ligne.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(APP_CACHE).then((cache) => cache.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  // Fichiers de l'appli (JS/CSS/assets/manifest) : servis depuis le cache
  // s'ils y sont, rafraîchis en arrière-plan sinon. Les noms de fichiers
  // contiennent une empreinte de contenu, donc un fichier en cache est
  // toujours la bonne version pour l'index.html qui le référence.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});

async function tileResponse(req) {
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok) {
      const keys = await cache.keys();
      if (keys.length >= MAX_TILES) {
        // Les plus anciennes tuiles partent en premier.
        await cache.delete(keys[0]);
      }
      await cache.put(req, res.clone());
    }
    return res;
  } catch {
    // Hors-ligne et tuile jamais visitée : la carte reste lisible,
    // la tuile manquante reste simplement vide.
    return new Response("", { status: 504, statusText: "Tuile hors-ligne indisponible" });
  }
}
