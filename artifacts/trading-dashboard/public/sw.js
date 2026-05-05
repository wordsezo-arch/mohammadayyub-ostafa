// NovaTrade Service Worker v2
// Strategy: Cache-first for static assets, stale-while-revalidate for HTML,
//           network-first for API calls

const CACHE_VERSION = "novatrade-v2";
const STATIC_CACHE  = `${CACHE_VERSION}-static`;
const API_CACHE     = `${CACHE_VERSION}-api`;

// Assets to pre-cache on install — these load instantly on next open
const PRECACHE_URLS = [
  "/",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/apple-touch-icon.png",
];

// ── Install: pre-cache shell ──────────────────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())   // activate immediately, don't wait
  );
});

// ── Activate: purge stale caches ─────────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("novatrade-") && k !== STATIC_CACHE && k !== API_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())  // take control of all open tabs
  );
});

// ── Fetch: routing strategy ───────────────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET, WebSocket, and cross-origin requests
  if (request.method !== "GET") return;
  if (url.protocol === "ws:" || url.protocol === "wss:") return;
  if (url.origin !== self.location.origin) return;

  // ── API calls → network-first, short-lived cache fallback ─────────────────
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(API_CACHE).then((cache) => {
              cache.put(request, clone);
              setTimeout(() => cache.delete(request), 30_000);
            });
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // ── Static assets (JS/CSS/fonts/images) → cache-first ─────────────────────
  // These are content-hashed by Vite, so cache forever safely
  if (url.pathname.match(/\.(js|css|woff2?|ttf|otf|png|svg|jpg|jpeg|webp|ico)$/)) {
    event.respondWith(
      caches.match(request).then(
        (cached) => cached || fetch(request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
      )
    );
    return;
  }

  // ── HTML navigation → stale-while-revalidate ───────────────────────────────
  // Serve cached shell INSTANTLY (no blank screen), update cache in background.
  // This is what makes "Add to Home Screen" feel as fast as a native app.
  event.respondWith(
    caches.open(STATIC_CACHE).then(async (cache) => {
      const cached = await cache.match(request);

      // Always kick off a background refresh
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);

      // If we have a cached copy serve it immediately; otherwise wait for network
      return cached ?? networkFetch ?? caches.match("/");
    })
  );
});
