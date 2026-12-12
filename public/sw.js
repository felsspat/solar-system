// Keeps the page's own files on the device, so that it starts quickly and also without a connection. Nothing from other servers.
const KEEP = 'files-1', ASSETS = 40, MAPS = 120;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== KEEP) await caches.delete(k);
  await self.clients.claim();
})()));

/** Stores a file; the oldest of its kind go when there are too many. */
async function keep(key, answer, kind, most) {
  const c = await caches.open(KEEP);
  await c.put(key, answer);
  const old = (await c.keys()).filter(r => new URL(r.url).pathname.includes(kind));
  for (const r of old.slice(0, Math.max(0, old.length - most))) await c.delete(r);
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || e.request.headers.has('range')) return;
  // The 24 pictures of moving clouds: 8 MB that are old in three hours.
  if (url.pathname.includes('/data/clouds/')) return;
  const key = url.origin + url.pathname; // ?body=… and the time behind clouds.jpg do not make another file
  // Names in assets/ change with their content: what is there is right.
  const fixed = url.pathname.includes('/assets/');
  // Maps and models practically never change: what is there is used at once, and looked up again behind the scenes.
  const kind = fixed ? '/assets/' : ['/textures/', '/models/', '/draco/'].find(k => url.pathname.includes(k));
  if (kind) {
    const there = caches.open(KEEP).then(c => c.match(key));
    const fresh = async () => {
      const r = await fetch(e.request);
      if (r.status === 200) await keep(key, r.clone(), kind, fixed ? ASSETS : MAPS);
      return r;
    };
    e.respondWith(there.then(r => r ?? fresh()));
    if (!fixed) e.waitUntil(there.then(r => (r ? fresh().catch(() => {}) : undefined)));
    return;
  }
  // Pages and data: the newest; without a connection the last ones.
  e.respondWith((async () => {
    const c = await caches.open(KEEP);
    try {
      const r = await fetch(e.request);
      if (r.status === 200) e.waitUntil(c.put(key, r.clone()));
      return r;
    } catch (err) {
      const there = await c.match(key);
      if (there) return there;
      throw err;
    }
  })());
});
