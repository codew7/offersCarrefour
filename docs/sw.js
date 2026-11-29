// Red primero, caché si no hay señal: siempre ves lo último que subiste y,
// sin señal en el súper, abre con lo anterior. No toca otros dominios
// (fotos y carrito de Carrefour).
const CACHE = "radar-v1";
const BASE = ["./", "./index.html", "./app.css", "./js/app.js", "./js/calc.js",
              "./data/radar.json", "./manifest.webmanifest", "./iconos/icono-192.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(BASE.map(u => c.add(u).catch(() => {}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  const clave = url.origin + url.pathname;
  e.respondWith(fetch(req).then(r => {
    if (r && r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(clave, copia)); }
    return r;
  }).catch(() => caches.match(clave).then(r =>
    r || (req.mode === "navigate" ? caches.match(new URL("./", self.registration.scope).href) : null) || Response.error())));
});
