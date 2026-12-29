const CACHE_NAME = 'edits-offline-v1';

const PRECACHE_URLS = [
  './',
  './edits.html',
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap'
];

const FFMPEG_URLS = [
  'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js',
  'https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Pre-cache core app shell
    await Promise.allSettled(
      PRECACHE_URLS.map(url => cache.add(url).catch(() => {}))
    );
    // Warm-cache FFmpeg WASM in background so Real MP4 export works offline too
    Promise.allSettled(
      FFMPEG_URLS.map(url => cache.add(url).catch(() => {}))
    );
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isNavigation = req.mode === 'navigate' || (isSameOrigin && url.pathname.endsWith('.html'));

  // Network-first for HTML so local edits stay fresh, falling back to cache offline
  if (isNavigation) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) cache.put(req, fresh.clone());
        return fresh;
      } catch (_) {
        const cached = await cache.match(req) || await cache.match('./edits.html');
        if (cached) return cached;
        throw new Error('Offline and no cached page available');
      }
    })());
    return;
  }

  // Cache-first for CDN assets (Tailwind, Google Fonts, FFmpeg WASM, etc.)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req);
    if (cached) return cached;

    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) {
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      if (cached) return cached;
      throw err;
    }
  })());
});
