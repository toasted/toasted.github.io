// Bump on every shell change. No opaque requests, directory data, segments or arbitrary URLs.
const PREFIX = 'toasted.iptv.v2.shell-';
const CACHE = PREFIX + 'rc7.1';
const files = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'assets/mark.svg',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable.png',
  'assets/peaks.webp',
  'assets/metadata.json',
  'vendor/hls.min.js',
  'vendor/inter.woff2',
  'vendor/sax.js',
  'src/app.js',
  'src/backup.js',
  'src/catalogue.js',
  'src/config.js',
  'src/guide-worker.js',
  'src/guide-reader.js',
  'src/guide.js',
  'src/guide-sources.js',
  'src/health.js',
  'src/health-ui.js',
  'src/scanner.js',
  'src/icons.js',
  'src/library-ui.js',
  'src/media.js',
  'src/player.js',
  'src/sheets.js',
  'src/sources.js',
  'src/collections.js',
  'src/source-browser.js',
  'src/storage.js',
  'src/ui.js',
  'src/watch.js',
  'src/xmltv.js',
  'src/offline.js',
  'src/remote.js',
];
const allow = new Set(files.map((path) => new URL(path, self.registration.scope).href));
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        await cache.addAll(
          [...allow].map((url) => new Request(url, { cache: 'reload', redirect: 'error' })),
        );
      } catch (error) {
        await caches.delete(CACHE);
        throw error;
      }
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('message', (event) => {
  if (event.data === 'activate-v2') event.waitUntil(self.skipWaiting());
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range') || !allow.has(request.url)) return;
  event.respondWith(caches.match(request, { cacheName: CACHE }).then((res) => res || fetch(request)));
});
