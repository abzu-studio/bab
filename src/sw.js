/* global __FILES__ */
// Bâb's service worker: the page itself opens even when the server cannot be reached.
// vite.config.ts fills in FILES (every file of this build) and VERSION when it builds, so each release
// installs its own copy and drops the old one. /api/... never goes through here: live data is the
// page's business (src/web/offline.ts keeps what each screen needs).
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `bab-${VERSION}`;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', ...FILES])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  if (r.mode === 'navigate') e.respondWith(page(r));
  else e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => hit || fetch(r)));
});

/** Every path is the same page (/admin, /panel, /t/...). The network first, so a release shows at
 *  once; if the server is down, slow (4 s) or answers 5xx (Cloudflare 52x), this build's copy. */
async function page(r) {
  try {
    const res = await Promise.race([fetch(r), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]);
    if (res.status < 500) return res;
  } catch { /* down */ }
  return (await caches.match('/', { cacheName: CACHE })) || Response.error();
}
