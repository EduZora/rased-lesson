/* Service Worker — «راصد الحصة» (Rased Lesson Web / PWA)
 * Caches local static shell, CSS, bundled Tajawal fonts, icons, and JS modules.
 * NEVER caches cross-origin requests, Gemini API traffic, or non-GET requests.
 */

const CACHE_VERSION = 'rased-web-v4';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './css/print.css',
  './assets/fonts/Tajawal-Regular.ttf',
  './assets/fonts/Tajawal-Medium.ttf',
  './assets/fonts/Tajawal-Bold.ttf',
  './assets/fonts/OFL.txt',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './src/main.js',
  './src/models/schema.js',
  './src/data/sampleLessons.js',
  './src/utils/dom.js',
  './src/services/exporter.js',
  './src/services/geminiClient.js',
  './src/services/localAnalysis.js',
  './src/services/providerBridge.js',
  './src/services/youtube.js',
  './src/services/mediaInfo.js',
  './src/services/recorder.js',
  './src/services/storage.js',
  './src/ui/shellView.js',
  './src/ui/homeView.js',
  './src/ui/insightsView.js',
  './src/ui/settingsView.js',
  './src/ui/exportModal.js',
  './src/ui/recordView.js',
  './src/ui/importView.js',
  './src/ui/lessonDetailView.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(async (cache) => {
      // Cache individually so missing optional modules during staged deployment don't break install.
      await Promise.allSettled(
        SHELL_ASSETS.map(async (assetUrl) => {
          try {
            const response = await fetch(assetUrl, { cache: 'no-cache' });
            if (response.ok) {
              await cache.put(assetUrl, response);
            }
          } catch (_err) {
            // Ignore offline/unavailable optional entries during pre-cache.
          }
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('rased-web-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept non-GET requests (uploads, writes, deletes).
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch (_err) {
    return;
  }

  // Strictly bypass Gemini API and any cross-origin request.
  if (url.hostname === 'generativelanguage.googleapis.com' || url.origin !== self.location.origin) {
    return;
  }

  // Only handle http(s) same-origin assets.
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // Navigation requests: network-first with cached index.html fallback for offline reliability.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match('./index.html')) || (await caches.match('./'));
          return cached || Response.error();
        })
    );
    return;
  }

  // Fonts & icons: cache-first (versioned static binaries rarely change).
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  // CSS / JS / manifest: stale-while-revalidate for fast loads + fresh updates.
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkPromise = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached || Response.error());

      return cached || networkPromise;
    })
  );
});
