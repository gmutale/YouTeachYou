const CACHE = "yty-shell-v3";
const OFFLINE_FALLBACK = "/offline";
const STATIC_ASSETS = [
  "/book.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/manifest.webmanifest",
];

async function precacheAnonymous(cache) {
  // Always omit credentials when precaching so no session cookie is ever sent
  // and no user identity can ever be baked into cached HTML.
  const urls = [OFFLINE_FALLBACK, ...STATIC_ASSETS];
  await Promise.all(
    urls.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { credentials: "omit" }));
        if (res.ok) {
          await cache.put(url, res);
        }
      } catch {
        // Ignore transient offline install failures
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(precacheAnonymous));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Never cache signed-in HTML page navigations so one user's page is never
  // shown to another user on a shared device. Fall back only to the anonymous
  // precached /offline shell.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        return (await caches.match(OFFLINE_FALLBACK)) || Response.error();
      }),
    );
    return;
  }

  // Only cache static assets (never HTML pages, RSC payloads, or private data).
  if (
    url.pathname.startsWith("/_next/static/") ||
    STATIC_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches
                .open(CACHE)
                .then((cache) => cache.put(req, copy))
                .catch(() => {});
            }
            return res;
          }),
      ),
    );
  }
});
