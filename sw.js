// Service worker de huburl/one.
// Rôle volontairement limité : mettre en cache la coquille statique de l'application pour
// qu'elle s'installe (PWA) et s'ouvre hors ligne. Ne touche JAMAIS aux requêtes vers Firebase
// (Auth, Firestore) ni vers un autre domaine : seules les requêtes de même origine sont
// interceptées, tout le reste passe directement au réseau.
const CACHE = "huburl-one-v2";
const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/style.css",
  "./js/app.js",
  "./js/auth.js",
  "./js/crypto.js",
  "./js/firebase.js",
  "./js/firebase-config.js",
  "./js/login-dialog.js",
  "./js/pending.js",
  "./js/shortlinks.js",
  "./js/secrets.js",
  "./js/utils.js",
  "./icons/favicon.svg",
  "./icons/logo.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  // Page HTML : réseau d'abord (pour avoir la dernière version et ne jamais servir un lien
  // de secret périmé depuis le cache), repli sur le cache hors ligne.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("./index.html")),
    );
    return;
  }

  // Autres fichiers statiques (css, js, icônes) : cache d'abord, réseau en secours.
  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    })),
  );
});
