// Service worker : l'app s'ouvre hors ligne (dernière version vue). Météo et tuiles satellite restent en ligne.
const V = 'ka-v1';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/wind.js', 'js/spots.js', 'img/icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API et tuiles : réseau direct
  const img = u.pathname.includes('/img/');
  if (img) { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); return; }
  // code et page : réseau d'abord pour recevoir les mises à jour, cache si hors ligne
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
