const CACHE_NAME = 'pauline-pwa-v70';
const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';
const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';
const VIDEO_CACHE_NAME = 'pauline-emotion-videos-v2';
const NAVIGATION_TIMEOUT_MS = 2500;
const inFlightVideoCaches = new Set();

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
  './pauline-emotion-videos.js',
  './assets/emotion-videos/manifest.json',
  './pauline-voice-mode.js',
  './pauline-gemini-stream.js',
  './pauline-capsules.js',
  './pauline-capsule-compiler.js',
  './pauline-initiative.js',
  './pauline-news.js',
  './pauline-backup.js',
  './app.js',
  './piper-worker.js',
  './tts-bench-worker.js',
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

function isTtsBenchDocumentPath(pathname) {
  return pathname.endsWith('/tts-bench.html') || pathname === '/tts-bench.html';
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

function isEmotionVideoAssetPath(pathname) {
  const lower = String(pathname || '').toLowerCase();
  return lower.includes('/assets/emotion-videos/') && lower.endsWith('.mp4');
}

function parseByteRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader || !Number.isFinite(totalSize) || totalSize <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
  if (!match) return null;
  const rawStart = match[1];
  const rawEnd = match[2];
  if (rawStart === '' && rawEnd === '') return null;

  let start;
  let end;
  if (rawStart === '') {
    const suffixLength = parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else {
    start = parseInt(rawStart, 10);
    if (!Number.isFinite(start) || start < 0 || start >= totalSize) return null;
    if (rawEnd === '') {
      end = totalSize - 1;
    } else {
      end = parseInt(rawEnd, 10);
      if (!Number.isFinite(end) || end < start) return null;
      end = Math.min(end, totalSize - 1);
    }
  }
  return { start, end };
}

async function buildRangeVideoResponse(fullResponse, rangeHeader) {
  const contentType = fullResponse.headers.get('content-type') || 'video/mp4';
  const blob = await fullResponse.blob();
  const totalSize = blob.size;

  if (!rangeHeader) {
    return new Response(blob, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(totalSize),
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const parsed = parseByteRangeHeader(rangeHeader, totalSize);
  if (!parsed) {
    return new Response(null, {
      status: 416,
      statusText: 'Range Not Satisfiable',
      headers: {
        'Content-Range': `bytes */${totalSize}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const slice = blob.slice(parsed.start, parsed.end + 1, contentType);
  return new Response(slice, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': contentType,
      'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalSize}`,
      'Content-Length': String(parsed.end - parsed.start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function cacheFullVideoLazily(videoCache, cleanUrl) {
  if (inFlightVideoCaches.has(cleanUrl)) return;
  inFlightVideoCaches.add(cleanUrl);
  try {
    const existing = await videoCache.match(cleanUrl, { ignoreSearch: true });
    if (existing) return;
    const netRes = await fetch(cleanUrl, { credentials: 'same-origin' });
    if (netRes && netRes.status === 200) {
      await videoCache.put(cleanUrl, netRes);
    }
  } catch {
    // Mise en cache opportuniste : ignorer silencieusement en mode dégradé/hors-ligne
  } finally {
    inFlightVideoCaches.delete(cleanUrl);
  }
}

async function handleEmotionVideoRequest(event, request) {
  const cleanUrl = request.url.split('?')[0];
  const rangeHeader = request.headers.get('range');
  const videoCache = await caches.open(VIDEO_CACHE_NAME);
  const cached = await videoCache.match(cleanUrl, { ignoreSearch: true });

  if (cached) {
    return buildRangeVideoResponse(cached.clone(), rangeHeader);
  }

  // Première lecture : laisser passer la requête Range en direct pour démarrer la 1re image aussitôt,
  // puis mettre en cache la copie complète 200 OK en arrière-plan pour les lectures suivantes / hors-ligne.
  if (rangeHeader) {
    event.waitUntil(cacheFullVideoLazily(videoCache, cleanUrl));
    try {
      return await fetch(request, { credentials: 'same-origin' });
    } catch {
      return Response.error();
    }
  }

  try {
    const netRes = await fetch(request, { credentials: 'same-origin' });
    if (netRes && netRes.status === 200) {
      event.waitUntil(videoCache.put(cleanUrl, netRes.clone()).catch(() => undefined));
    }
    return netRes;
  } catch {
    return Response.error();
  }
}

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([CACHE_NAME, VENDOR_CACHE_NAME, POCKET_CACHE_NAME, VIDEO_CACHE_NAME]);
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

    if (isTtsBenchDocumentPath(url.pathname)) {
      event.respondWith(
        fetch(request, { credentials: 'same-origin', redirect: 'follow' }).catch(() =>
          Response.error()
        )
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

  if (isEmotionVideoAssetPath(url.pathname)) {
    event.respondWith(handleEmotionVideoRequest(event, request));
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
