// Service worker for Hayyanarsum. Network first for app files so updates arrive
// on the next launch; the cached copy is used only when the network fails.
const VERSION = 'hayyanarsum-v75';
const PRECACHE = [
  './', 'index.html', 'styles.css', 'app.js', 'engine.js', 'saudi-rules.js', 'boq.js', 'ifc.js', 'wall-volume.js',
  'thermal.js', 'coordination.js', 'bcf.js', 'zip.js', 'dxf-import.js', 'project-brief.js',
  'viewport.js', 'cad.js', 'viewer3d.js', 'install.js', 'account.js', 'arabic.js', 'i18n.js', 'i18n/dict.json', 'hayyanarsum-logo.png', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];

if (typeof self !== 'undefined' && 'clients' in self) {
  self.addEventListener('install', event => {
    event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(PRECACHE)));
    self.skipWaiting();
  });

  self.addEventListener('activate', event => {
    event.waitUntil((async () => {
      for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
      await self.clients.claim();
    })());
  });

  self.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;
    event.respondWith((async () => {
      const cache = await caches.open(VERSION);
      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch {
        return (await cache.match(request, { ignoreSearch: true })) ||
          (request.mode === 'navigate' ? cache.match('index.html') : Response.error());
      }
    })());
  });
}
