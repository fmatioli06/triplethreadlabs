// Keeps the app, the plan and any Scripture you have opened available without a connection, and shows notifications.
// Private data never goes in the cache: every /api/ request is left alone.
const CACHE = 'titw-v2';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/data/plan.json', '/art/header.webp', '/art/sprig.webp']))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  const fresh = () => fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); } return r; });
  // Files that never change come from the phone first; pages and data come from the network first.
  e.respondWith(/^\/(assets|fonts|bible)\//.test(u.pathname) ? caches.match(key).then(r => r || fresh()) : fresh().catch(() => caches.match(key).then(r => r || Response.error())));
});
self.addEventListener('push', e => {
  let m = {}; try { m = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m.title || 'Together in the Word', { body: m.body || '', tag: m.tag, icon: '/icons/icon-192.png', data: { url: m.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ws => { const w = ws[0]; if (!w) return self.clients.openWindow(url); await w.focus(); return w.navigate(url).catch(() => self.clients.openWindow(url)); }));
});
