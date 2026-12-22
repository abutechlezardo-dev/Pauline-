const CACHE_NAME = 'pauline-pwa-v52';
const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';
const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';
const NAVIGATION_TIMEOUT_MS = 2500;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './pauline-context.js',
  './pauline-life.js',
  './pauline-speech.js',
  './pauline-avatar.js',
  './pauline-avatar-visemes.js',
  './pauline-avatar-view.js',
  './pauline-voice-mode.js',
  './pauline-gemini-stream.js',
  './pauline-capsules.js',
  './pauline-backup.js',
  './app.js',
  './piper-worker.js',
  './manifest.json',
  './assets/pauline.jpg',
  './assets/avatar/base-pauline.webp',
  './assets/avatar/eyes-half.png',
  './assets/avatar/eyes-closed.png',
  './assets/avatar/mouth-closed.png',
  './assets/avatar/mouth-half.png',
  './assets/avatar/mouth-open.png',
  './assets/avatar/mouth-mbp.png',
  './assets/avatar/mouth-fv.png',
  './assets/avatar/mouth-ee.png',
  './assets/avatar/mouth-oo.png',
  './assets/avatar/mouth-ldtn.png',
  './assets/avatar/layers.json',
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

const VENDOR_ASSETS = [
  './vendor/ort/ort.wasm.min.mjs',
  './vendor/ort/ort-wasm-simd-threaded.mjs',
  './vendor/ort/ort-wasm-simd-threaded.wasm',
  './vendor/piper-wasm/piper_phonemize.mjs',
  './vendor/piper-wasm/piper_phonemize.wasm',
  './vendor/piper-wasm/piper_phonemize.data',
];

const POCKET_SHELL_ASSETS = [
  './pocket-test.html',
  './pocket-test.js',
  './pocket-worker.js',
  './pocket-assets/bundle.json',
  './pocket-assets/tokenizer.json',
];

function isPocketDocumentPath(pathname) {
  return pathname.endsWith('/pocket-test.html') || pathname === '/pocket-test.html';
}

function isPocketAssetPath(pathname) {
  return (
    isPocketDocumentPath(pathname) ||
    pathname.endsWith('/pocket-test.js') ||
    pathname.endsWith('/pocket-worker.js') ||
    pathname.includes('/pocket-assets/')
  );
}

async function cacheAssetSafely(cache, assetUrl, options = {}) {
  const skipIfCached = Boolean(options.skipIfCached);
  try {
    if (skipIfCached) {
      const existing = await cache.match(assetUrl, { ignoreSearch: true });
      if (existing) return true;
    }
    const response = await fetch(assetUrl, {
      credentials: 'same-origin',
      cache: skipIfCached ? 'default' : 'no-cache',
    });
    if (!response || !response.ok) {
      return false;
    }
    await cache.put(assetUrl, response);
    return true;
  } catch {
    return false;
  }
}

async function precacheAppAndVendor() {
  const [appCache, vendorCache, pocketCache] = await Promise.all([
    caches.open(CACHE_NAME),
    caches.open(VENDOR_CACHE_NAME),
    caches.open(POCKET_CACHE_NAME),
  ]);

  await Promise.allSettled([
    ...APP_SHELL_ASSETS.map((asset) => cacheAssetSafely(appCache, asset, { skipIfCached: false })),
    ...VENDOR_ASSETS.map((asset) => cacheAssetSafely(vendorCache, asset, { skipIfCached: true })),
    ...POCKET_SHELL_ASSETS.map((asset) => cacheAssetSafely(pocketCache, asset, { skipIfCached: false })),
  ]);
}

async function fetchNavigationWithTimeout(url, timeoutMs) {
  const hasAbort = typeof AbortController === 'function';
  const controller = hasAbort ? new AbortController() : null;
  let timerId = null;

  try {
    const fetchPromise = fetch(url, {
      credentials: 'same-origin',
      redirect: 'follow',
      signal: controller ? controller.signal : undefined,
    });

    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => {
        if (controller) {
          try {
            controller.abort();
          } catch {
            // Ignore abort error
          }
        }
        reject(new Error('Navigation timeout'));
      }, timeoutMs);
    });

    return await Promise.race([fetchPromise, timeoutPromise]);
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

async function matchOfflineShellFallback() {
  const appCache = await caches.open(CACHE_NAME);
  const indexMatch = await appCache.match('./index.html', { ignoreSearch: true });
  if (indexMatch) return indexMatch;
  const rootMatch = await appCache.match('./', { ignoreSearch: true });
  if (rootMatch) return rootMatch;
  return Response.error();
}

async function matchOfflinePocketFallback() {
  const pocketCache = await caches.open(POCKET_CACHE_NAME);
  const pocketMatch = await pocketCache.match('./pocket-test.html', { ignoreSearch: true });
  if (pocketMatch) return pocketMatch;
  return Response.error();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheAppAndVendor().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([CACHE_NAME, VENDOR_CACHE_NAME, POCKET_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !activeCaches.has(key))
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
  if (url.origin !== self.location.origin) {
    return;
  }

  if (request.mode === 'navigate' || request.destination === 'document') {
    if (isPocketDocumentPath(url.pathname)) {
      event.respondWith(
        fetchNavigationWithTimeout(request.url, NAVIGATION_TIMEOUT_MS)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              const copy = networkResponse.clone();
              caches.open(POCKET_CACHE_NAME).then((cache) => cache.put('./pocket-test.html', copy));
              return networkResponse;
            }
            return matchOfflinePocketFallback();
          })
          .catch(() => matchOfflinePocketFallback())
      );
      return;
    }

    event.respondWith(
      fetchNavigationWithTimeout(request.url, NAVIGATION_TIMEOUT_MS)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
            return networkResponse;
          }
          return matchOfflineShellFallback();
        })
        .catch(() => matchOfflineShellFallback())
    );
    return;
  }

  const isVendorAsset = url.pathname.includes('/vendor/');
  if (isVendorAsset) {
    event.respondWith(
      caches.open(VENDOR_CACHE_NAME).then((vendorCache) =>
        vendorCache.match(request, { ignoreSearch: true }).then((cachedVendor) => {
          if (cachedVendor) return cachedVendor;
          return fetch(request, { credentials: 'same-origin' })
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok) {
                vendorCache.put(request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch(() => Response.error());
        })
      )
    );
    return;
  }

  if (isPocketAssetPath(url.pathname)) {
    const isVoiceBinary = url.pathname.endsWith('.voice.bin') || url.pathname.endsWith('.voice.json');
    event.respondWith(
      caches.open(POCKET_CACHE_NAME).then((pocketCache) =>
        pocketCache.match(request, { ignoreSearch: true }).then((cachedPocket) => {
          if (cachedPocket) {
            if (!isVoiceBinary) {
              event.waitUntil(
                fetch(request, { credentials: 'same-origin' })
                  .then((networkResponse) => {
                    if (networkResponse && networkResponse.ok) {
                      return pocketCache.put(request, networkResponse.clone());
                    }
                    return undefined;
                  })
                  .catch(() => undefined)
              );
            }
            return cachedPocket;
          }

          return fetch(request, { credentials: 'same-origin' })
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok) {
                pocketCache.put(request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch(() => Response.error());
        })
      )
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((appCache) =>
      appCache.match(request, { ignoreSearch: true }).then((cachedResponse) => {
        if (cachedResponse) {
          event.waitUntil(
            fetch(request, { credentials: 'same-origin' })
              .then((networkResponse) => {
                if (networkResponse && networkResponse.ok) {
                  return appCache.put(request, networkResponse.clone());
                }
                return undefined;
              })
              .catch(() => undefined)
          );
          return cachedResponse;
        }

        return fetch(request, { credentials: 'same-origin' })
          .then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              appCache.put(request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => Response.error());
      })
    )
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (let i = 0; i < clientsList.length; i += 1) {
        const client = clientsList[i];
        if (client && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('./');
      }
      return undefined;
    })
  );
});
