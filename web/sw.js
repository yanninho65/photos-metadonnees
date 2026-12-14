// Service worker of the online version: makes the page installable and usable offline.
// Network first (so a new version is picked up as soon as it is published), cache as fallback.
// Only same-origin GET requests are handled; map tiles go straight to the network.
// Share target: photos shared from another app (Android Share menu) arrive as a POST to ./partage;
// they are kept in SHARED (one entry per file) and the page, opened at ./?partage, takes them.
const CACHE = 'photos-meta-v1';
const SHARED = 'photos-meta-shared';
const SHELL = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== SHARED) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function receiveShare(req) {
  try {
    const form = await req.formData();
    const cache = await caches.open(SHARED);
    for (const k of await cache.keys()) await cache.delete(k); // an earlier share never opened
    const stamp = Date.now();
    let i = 0;
    for (const f of form.getAll('photos')) {
      if (!(f instanceof File)) continue;
      await cache.put(`./partage/${stamp}-${i++}`, new Response(f, { headers: {
        'content-type': f.type || 'application/octet-stream',
        'x-name': encodeURIComponent(f.name || ''), 'x-modified': String(f.lastModified || '') } }));
    }
  } catch (err) { /* the page reports that nothing arrived */ }
  return Response.redirect(new URL('./?partage', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/partage')) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy)));
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req.mode === 'navigate' ? './' : req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
