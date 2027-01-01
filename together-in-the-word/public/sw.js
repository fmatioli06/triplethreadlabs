// Keeps the app shell and Scripture available on a weak connection.
// Private data never goes in here: every /api/ request is left alone.
const CACHE = 'titw-v1';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/data/plan.json', '/data/videos.json']))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate';
  const key = page ? '/' : e.request;
  const fresh = () => fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); } return r; });
  // Files that never change come from the phone first; pages and data come from the network first.
  e.respondWith(/^\/(assets|fonts|bible)\//.test(u.pathname) ? caches.match(key).then(r => r || fresh()) : fresh().catch(() => caches.match(key).then(r => r || Response.error())));
});
