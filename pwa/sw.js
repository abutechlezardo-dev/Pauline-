const CACHE_NAME = 'pauline-pwa-v14';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './pauline-context.js',
  './pauline-speech.js',
  './app.js',
  './piper-worker.js',
  './manifest.json',
  './assets/pauline.jpg',
  './assets/emotions/neutre.jpg',
  './assets/emotions/tristesse.jpg',
  './assets/emotions/rire.jpg',
  './assets/emotions/surprise.jpg',
  './assets/emotions/tendresse.jpg',
  './assets/emotions/joie.jpg',
  './assets/emotions/contrariete.jpg',
  './assets/emotions/colere.jpg',
  './assets/emotions/inquietude.jpg',
  './assets/emotions/amour.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

const CACHEABLE_CDN_ORIGINS = new Set([
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (CACHEABLE_CDN_ORIGINS.has(url.origin)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return networkResponse;
          })
          .catch(() => Response.error());
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      fetch(request.url, { credentials: 'same-origin', redirect: 'follow' })
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return networkResponse;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        event.waitUntil(
          fetch(request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok) {
                return caches
                  .open(CACHE_NAME)
                  .then((cache) => cache.put(request, networkResponse.clone()));
              }
              return undefined;
            })
            .catch(() => undefined)
        );
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() => Response.error());
    })
  );
});
