const CACHE_NAME = "athlys-shell-v52-ios-clean";
const SHELL = [
  "/",
  "/index.html",
  "/mobile.html",
  "/mobile.webmanifest",
  "/mobile-app.css",
  "/mobile-app.css?v=52",
  "/auth-branding.css",
  "/athlys-design-system.css",
  "/app-visual-polish.css",
  "/mobile-loader.css",
  "/manifest.webmanifest",
  "/app.css",
  "/desktop.css",
  "/refonte.css",
  "/ios.css",
  "/ios-install.css",
  "/athlys-rpe-semantic-ml.js",
  "/athlys-local-intelligence.js",
  "/athlys-strength-lab.js",
  "/athlys-training-intelligence.js",
  "/athlys-xlsx-reader.js",
  "/athlys-excel-import.js",
  "/athlys-excel-import.css",
  "/supabase-client.bundle.js",
  "/athlys-nutrition.js",
  "/athlys-meal-session.js",
  "/athlys-meal-capture.js",
  "/athlys-physiology.js",
  "/athlys-nutrition-mobile.js",
  "/athlys-cycle-mobile.js",
  "/app.js",
  "/app.js?v=52",
  "/offline-store.js",
  "/app-config.js",
  "/pwa.js",
  "/pwa.js?v=50",
  "/mobile-opening-v10.js?v=52",
  "/mobile-opening-v10.css?v=50",
  "/ios-install.js",
  "/assets/athlys-logo.webp",
  "/assets/athlys-logo.png",
  "/assets/athlys-logo.svg",
  "/assets/athlys-lockup.svg",
  "/athlys-brand.css?v=1.1",
  "/assets/fonts/inter-latin-ext-wght-normal.woff2",
  "/assets/fonts/inter-latin-wght-normal.woff2",
  "/assets/brand/track-editorial.webp",
  "/assets/brand/lockup-horizontal.svg",
  "/assets/brand/lockup-horizontal-inverse.svg",
  "/assets/brand/icons.svg",
  "/assets/brand/symbol-free.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(async cache => {
    await cache.addAll(SHELL);
}));
});
self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("athlys-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then(response => {
      if (response && response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(url.pathname === "/mobile.html" ? "/mobile.html" : "/index.html", copy));
      }
      return response;
    }).catch(() => caches.match(url.pathname === "/mobile.html" ? "/mobile.html" : "/index.html")));
    return;
  }
  if (["style", "script", "image", "font", "worker"].includes(request.destination)) {
    event.respondWith(caches.match(request).then(cached => {
      const fresh = fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || fresh;
    }));
  }
});