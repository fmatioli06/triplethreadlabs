// Network first, with a saved copy for when there's no signal. API calls are never cached.
const CACHE = 'plank_shell_v1';
const SHELL = ['/app.js', '/logic.js', '/styles.css', '/fonts/condensed.woff2', '/fonts/sans.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // The page that installed us loaded before we could save it, so save it now.
    const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const cache = await caches.open(CACHE);
    await cache.addAll([...SHELL, ...new Set(pages.map((page) => new URL(page.url).pathname))]);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Don't make someone on one bar of signal wait: fall back after 3 seconds.
    const saved = await cache.match(e.request);
    const signal = saved ? AbortSignal.timeout(3000) : undefined;
    try {
      const fresh = await fetch(e.request, { signal });
      if (fresh.ok) e.waitUntil(cache.put(e.request, fresh.clone()));
      return fresh;
    } catch (error) {
      if (saved) return saved;
      throw error;
    }
  })());
});
