// Kajian Transcriber app-shell service worker.
// Caches the app shell and static assets so the installed PWA launches offline, while leaving
// `kajian-models` (managed by src/models/models.ts with SHA-256 keys) and external APIs untouched.

const APP_CACHE = "kajian-app-__BUILD_ID__";
const PRECACHE = ["/", "/index.html", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith("kajian-app-") && key !== APP_CACHE).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isDevPath(pathname, search) {
  return (
    pathname.startsWith("/@") ||
    pathname.startsWith("/src/") ||
    pathname.startsWith("/node_modules/") ||
    search.includes("t=")
  );
}

/**
 * Whether this is a page in place of another file. Servers may send one for a file that they don't have, or don't have
 * yet while a new version is being published. Kept, it would break the app.
 */
const isPage = (response) => (response.headers.get("content-type") ?? "").includes("text/html");
const isUsable = (response) => response.ok && !isPage(response);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Let src/models/models.ts manage the 109 MB model cache directly.
  if (["/models/", "/quran/", "/arabic/"].some((folder) => url.pathname.startsWith(folder))) return;
  if (isDevPath(url.pathname, url.search)) return;

  // HTML navigations: network-first so updates arrive immediately, with offline cache fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(APP_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(APP_CACHE);
          return (await cache.match(request)) ?? (await cache.match("/index.html")) ?? Response.error();
        }),
    );
    return;
  }

  // Content-hashed Vite bundles: cache-first.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit && isUsable(hit)) return hit;
        let response = await fetch(request);
        // The browser may have kept a wrong answer: this asks the server itself.
        if (!isUsable(response)) response = await fetch(new Request(request, { cache: "reload" }));
        if (isUsable(response)) void cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // Static app files (WASM engine, manifest, icons): stale-while-revalidate.
  if (
    url.pathname.startsWith("/engine/") ||
    url.pathname.startsWith("/icon") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/apple-touch-icon.png"
  ) {
    event.respondWith(
      caches.open(APP_CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        const fresh = fetch(request)
          .then((response) => {
            if (isUsable(response)) void cache.put(request, response.clone());
            return response;
          })
          .catch(() => undefined);
        return (hit && isUsable(hit) ? hit : await fresh) ?? Response.error();
      }),
    );
  }
});
