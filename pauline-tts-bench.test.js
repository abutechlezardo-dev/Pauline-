'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const PWA_DIR = path.join(__dirname, 'pwa');
const BENCH_HTML = fs.readFileSync(path.join(PWA_DIR, 'tts-bench.html'), 'utf8');
const BENCH_JS = fs.readFileSync(path.join(PWA_DIR, 'tts-bench.js'), 'utf8');
const BENCH_WORKER = fs.readFileSync(path.join(PWA_DIR, 'tts-bench-worker.js'), 'utf8');
const PIPER_WORKER = fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8');

function sha256(relPath) {
  const buf = fs.readFileSync(path.join(__dirname, relPath));
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractCorpusFromBenchJs() {
  const match = BENCH_JS.match(/export const TEST_CORPUS_30 = (\[[\s\S]*?\n\]);/);
  assert.ok(match, 'TEST_CORPUS_30 introuvable dans pwa/tts-bench.js');
  return vm.runInNewContext(match[1]);
}

test('1. Indépendance totale du laboratoire vis-à-vis de Pauline et du Service Worker', () => {
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const combinedCode = BENCH_HTML + '\n' + stripComments(BENCH_JS) + '\n' + stripComments(BENCH_WORKER);
  const forbiddenDeps = [
    'app.js',
    'sw.js',
    'pauline-speech.js',
    'pauline-context.js',
    'pauline-voice-mode.js',
    'pauline-emotion-videos.js',
    'pauline-life.js',
    'pauline-capsules.js',
    'pauline-backup.js',
    'manifest.json',
    'styles.css',
    'index.html',
    'serviceWorker',
  ];
  for (const dep of forbiddenDeps) {
    assert.equal(
      combinedCode.includes(dep),
      false,
      'Le laboratoire ne doit pas dépendre de ' + dep
    );
  }
  assert.match(BENCH_HTML, /noindex, nofollow/);
  // Aucune référence vers tts-bench dans le shell normal de Pauline
  for (const f of ['index.html', 'app.js', 'manifest.json']) {
    const content = fs.readFileSync(path.join(PWA_DIR, f), 'utf8');
    assert.equal(
      content.includes('tts-bench'),
      false,
      f + ' ne doit contenir aucune référence à tts-bench'
    );
  }
  // Dans sw.js : seule une reconnaissance dédiée isTtsBenchDocumentPath() est autorisée
  const swContent = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.match(swContent, /function\s+isTtsBenchDocumentPath\s*\(\s*pathname\s*\)/);
  assert.equal(
    swContent.includes("isPocketDocumentPath(url.pathname)"),
    true,
    'La branche pocket-test.html doit rester en place dans sw.js'
  );
  const swSandbox = {
    URL,
    Set,
    Promise,
    AbortController,
    setTimeout,
    clearTimeout,
    self: { location: { origin: 'https://example.test' }, addEventListener: () => {} },
    caches: {},
    fetch: () => Promise.resolve(),
    Response: { error: () => ({ status: 0 }) },
  };
  vm.runInNewContext(swContent, swSandbox, { filename: 'sw.js' });
  assert.equal(swSandbox.isTtsBenchDocumentPath('/Pauline-/tts-bench.html'), true);
  assert.equal(swSandbox.isTtsBenchDocumentPath('/tts-bench.html'), true);
  assert.equal(swSandbox.isTtsBenchDocumentPath('/Pauline-/index.html'), false);
  assert.equal(swSandbox.isTtsBenchDocumentPath('/Pauline-/pocket-test.html'), false);
  assert.equal(swSandbox.isPocketDocumentPath('/Pauline-/pocket-test.html'), true);
  assert.equal(swSandbox.isPocketDocumentPath('/Pauline-/tts-bench.html'), false);
});

test('2. Aucun accès microphone, aucun appel réseau distant et aucun chargement automatique', () => {
  const combined = BENCH_HTML + '\n' + BENCH_JS + '\n' + BENCH_WORKER;
  const forbiddenApis = [
    'getUserMedia',
    'SpeechRecognition',
    'webkitSpeechRecognition',
    'mediaDevices',
    'huggingface.co',
    'googleapis.com',
    'https://',
    'http://',
  ];
  for (const api of forbiddenApis) {
    assert.equal(
      combined.includes(api),
      false,
      'API/URL interdite détectée dans le laboratoire : ' + api
    );
  }
  // En fin de tts-bench.js (hors commentaire), uniquement wireEvents / updateButtons / updateMemoryCards (pas d'auto-load)
  const tailCode = BENCH_JS.slice(BENCH_JS.lastIndexOf('// Initialisation passive'))
    .replace(/\/\/[^\n]*/g, '')
    .trim();
  assert.match(tailCode, /wireEvents\(\)/);
  assert.equal(tailCode.includes('handleLoadPiper'), false);
  assert.equal(tailCode.includes('handleLoadKitten'), false);
  assert.equal(tailCode.includes('new Worker'), false);
  assert.equal(tailCode.includes('AudioContext'), false);
  assert.equal(tailCode.includes('inspectOpfsDir'), false);
});

test('3. Interface complète : tous les boutons requis et distinction explicite des 4 mémoires', () => {
  const requiredLabels = [
    'Mesurer la mémoire initiale',
    'Charger Piper Siwis Low',
    'Charger Kitten Pico Amelie',
    'Lire une phrase de test',
    'Lancer 10 phrases',
    'Lancer 30 phrases',
    'Réinitialiser la session',
    'Terminer le Worker',
    'Exporter JSON',
  ];
  for (const label of requiredLabels) {
    assert.equal(BENCH_HTML.includes(label), true, 'Bouton manquant : ' + label);
  }
  assert.match(BENCH_HTML, /JS heap uniquement, exclut WASM et audio natif/);
  assert.match(BENCH_HTML, /Mémoire WASM connue \/ estimée/);
  assert.match(BENCH_HTML, /Taille des buffers audio/);
  assert.match(BENCH_HTML, /Mémoire totale réelle de l’onglet/);
  assert.match(BENCH_HTML, /chrome:\/\/inspect/);
  assert.match(BENCH_HTML, /dumpsys meminfo/);
  assert.match(BENCH_HTML, /min-height:\s*48px/);
});

test('4. Corpus exact de 30 phrases françaises variées (identique pour les deux moteurs)', () => {
  const corpus = extractCorpusFromBenchJs();
  assert.equal(corpus.length, 30);
  assert.equal(new Set(corpus).size, 30, 'Toutes les phrases doivent être uniques');
  const joined = corpus.join(' ');
  assert.match(joined, /\d+/); // nombres
  assert.match(joined, /\d+\s*h\s*\d+/); // heures
  assert.match(joined, /14 septembre 2026|29 mars/); // dates
  assert.match(joined, /[éèêàçœÉ]/); // accents
  assert.match(joined, /[lqjdc]’/i); // élisions
  assert.match(joined, /Les enfants|deux heures|petit effort|Nous avons/i); // liaisons
  assert.match(joined, /\?/); // questions
  assert.match(joined, /mon cœur/i); // affectueuse
  assert.ok(corpus.some((s) => s.length < 20), 'Doit contenir des phrases courtes');
  assert.ok(corpus.some((s) => s.length > 150), 'Doit contenir des phrases longues');
});

test('5. Mode exclusif, destruction Worker et compatibilité exacte avec le protocole piper-worker.js', () => {
  // Les deux loaders terminent explicitement un éventuel Worker précédent
  const loadPiperBlock = BENCH_JS.match(/async function handleLoadPiper\(\) \{[\s\S]*?\n\}/)[0];
  const loadKittenBlock = BENCH_JS.match(/async function handleLoadKitten\(\) \{[\s\S]*?\n\}/)[0];
  assert.match(loadPiperBlock, /terminateActiveWorker/);
  assert.match(loadKittenBlock, /terminateActiveWorker/);
  assert.match(BENCH_JS, /state\.worker\.terminate\(\)/);

  // Commandes envoyées à piper-worker.js effectivement gérées par piper-worker.js
  for (const cmd of ['init', 'ping', 'resetSession', 'phonemizeBatch', 'synthesizeFromPhonemeIds']) {
    assert.match(
      PIPER_WORKER,
      new RegExp("type === '" + cmd + "'"),
      'Commande non supportée par piper-worker.js : ' + cmd
    );
  }
  assert.match(BENCH_JS, /voiceId:\s*PIPER_VOICE_ID/);
  assert.match(BENCH_JS, /const PIPER_VOICE_ID = 'fr_FR-siwis-low'/);
});

test('6. Comportement réel du Worker Kitten Pico Amelie sans modèles OPFS (erreur FR propre, zéro fausse audio)', async () => {
  const posted = [];
  let messageHandler = null;
  const sandbox = {
    self: {
      performance: {
        now: () => 10,
        memory: { usedJSHeapSize: 1024 * 1024, totalJSHeapSize: 2 * 1024 * 1024, jsHeapSizeLimit: 64 * 1024 * 1024 },
      },
      navigator: {
        storage: {
          getDirectory: async () => ({
            getDirectoryHandle: async () => {
              throw new Error('NotFoundError');
            },
          }),
        },
      },
      addEventListener: (ev, fn) => {
        if (ev === 'message') messageHandler = fn;
      },
      postMessage: (msg) => posted.push(msg),
    },
    performance: { now: () => 10 },
    URL,
    Date,
    Promise,
    Error,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Math,
    Uint8Array,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    BENCH_WORKER.replace(/import\.meta\.url/g, "'https://example.invalid/pwa/tts-bench-worker.js'"),
    sandbox
  );
  assert.equal(typeof messageHandler, 'function');

  await messageHandler({ data: { id: 1, type: 'ping' } });
  assert.equal(posted[0].ok, true);
  assert.equal(posted[0].result.engine, 'kitten-pico-amelie');
  assert.equal(posted[0].result.hasSession, false);
  assert.equal(posted[0].result.phonemizerReady, false);

  await messageHandler({ data: { id: 2, type: 'inspectStorage' } });
  assert.equal(posted[1].ok, true);
  assert.equal(posted[1].result.storage.dirExists, false);
  assert.ok(posted[1].result.storage.missing.includes('kitten_tts_2_pico_fr_int4.onnx'));

  await messageHandler({ data: { id: 3, type: 'init' } });
  assert.equal(posted[2].ok, false);
  assert.match(posted[2].error, /Aucun téléchargement automatique/);
  assert.match(posted[2].error, /kitten-tts-pico-fr/);

  await messageHandler({ data: { id: 4, type: 'synthesizeText', payload: { text: 'Bonjour' } } });
  assert.equal(posted[3].ok, false);
  assert.match(posted[3].error, /Session ONNX non initialisée/);
  assert.equal(BENCH_WORKER.includes('piper_phonemize'), false, 'Ne doit pas réutiliser silencieusement le phonémiseur Piper');
});

test('7. Préservation stricte (SHA-256) des fichiers protégés et invariants de sécurité de pwa/sw.js', () => {
  const expectedHashes = {
    'pwa/app.js': '0e736ff19a5bba7b6b6565a10eca9d51a4b455dcb70006ded82d71841bfa7f0a',
    'pwa/piper-worker.js': 'ff7f3a635c309025609e90b43bbeddee84149e430ef695c41a457e1d222fed1c',
    'pwa/pauline-speech.js': 'b27193f120b47f1e4122bfdeebda97ad2f78696aaa02337979e6cf30b8278d0a',
    'pwa/pauline-context.js': '0c06d18c56d86a1856a52cd69dedeefb810051fbe33280de8311a7d55a580f5f',
    'pwa/manifest.json': '6ad50ba05e6f93ab1df601a717999f566dd02730720baef72cf5dfe3e5003c8c',
    'pwa/index.html': '0e0dc92b5b95f291defef32ed14f71c80560b2c7760eb30bb94b66407b789869',
    'pwa/pocket-test.html': '2652bd1753704e7f46905d6d009d26f02537aaddddbe92548c1c65e3ce5b1643',
    'pwa/pocket-worker.js': '3b1671e61a89deafb836fd1e8aa70a2edb7c349737c522a0c902da266aee8e08',
    'pwa/pauline-voice-mode.js': 'eb8cdd892c2cb7b0849e7bf5cb61768e0ae8f83e3f334cbd2a1fd36d9487c334',
    'pwa/pauline-emotion-videos.js': 'a8cc7bae4acdc74068cf341bbc33a1e0e465c38947d8da430fe251f8736046c6',
    'pwa/assets/emotion-videos/manifest.json': '857444b4dfed56457e3bebd53c2cf907610f68e5e4280fa7b78ec052224dca46',
  };
  for (const [rel, hash] of Object.entries(expectedHashes)) {
    assert.equal(sha256(rel), hash, 'Fichier existant modifié : ' + rel);
  }

  // Invariants de sécurité de pwa/sw.js (sans imposer l'ancienne empreinte pré-isolation)
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_NAME = 'pauline-pwa-v59';"), 'CACHE_NAME doit rester pauline-pwa-v59');
  assert.ok(swSrc.includes("const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';"));
  assert.ok(swSrc.includes("const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';"));
  assert.ok(swSrc.includes("const VIDEO_CACHE_NAME = 'pauline-emotion-videos-v1';"));
  const appShellBlock = (swSrc.match(/const APP_SHELL_ASSETS = \[[\s\S]*?\];/) || [''])[0];
  const vendorBlock = (swSrc.match(/const VENDOR_ASSETS = \[[\s\S]*?\];/) || [''])[0];
  const pocketBlock = (swSrc.match(/const POCKET_SHELL_ASSETS = \[[\s\S]*?\];/) || [''])[0];
  assert.ok(appShellBlock.length > 0 && !appShellBlock.includes('tts-bench'), 'APP_SHELL_ASSETS ne doit pas pré-cacher tts-bench');
  assert.ok(vendorBlock.length > 0 && !vendorBlock.includes('tts-bench'), 'VENDOR_ASSETS ne doit pas pré-cacher tts-bench');
  assert.ok(pocketBlock.length > 0 && !pocketBlock.includes('tts-bench'), 'POCKET_SHELL_ASSETS ne doit pas pré-cacher tts-bench');
  assert.ok(swSrc.includes('if (isTtsBenchDocumentPath(url.pathname))'), 'La branche dédiée isTtsBenchDocumentPath doit exister');
  assert.ok(swSrc.includes('if (isPocketDocumentPath(url.pathname))'), 'La branche dédiée isPocketDocumentPath doit rester intacte');
  const pocketAssetFn = (swSrc.match(/function isPocketAssetPath\([\s\S]*?\n\}/) || [''])[0];
  assert.ok(pocketAssetFn.length > 0 && !pocketAssetFn.includes('tts-bench'), 'isPocketAssetPath ne doit pas inclure tts-bench');
});

test('8. Isolation Service Worker : tts-bench.html ne met en cache ni ./index.html ni ./pocket-test.html', async () => {
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  const origin = 'https://abutechlezardo-dev.github.io';
  const listeners = {};
  const store = new Map();
  const puts = [];

  function makeCache(name) {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name);
    return {
      async match(key) {
        const k = typeof key === 'string' ? key : new URL(key.url).pathname;
        return map.get(k) || map.get(typeof key === 'string' ? key : key.url) || undefined;
      },
      async put(key, res) {
        const k = typeof key === 'string' ? key : new URL(key.url).pathname;
        puts.push({ cache: name, key: k, body: res.bodyText });
        map.set(k, res);
      },
      async keys() {
        return Array.from(map.keys());
      },
    };
  }

  function makeRes(bodyText, status = 200, headers = {}) {
    return {
      ok: status >= 200 && status < 300,
      status,
      bodyText,
      headers: { get: (k) => headers[String(k).toLowerCase()] || null },
      clone() {
        return makeRes(bodyText, status, headers);
      },
      async text() {
        return bodyText;
      },
    };
  }

  let fetchImpl = async () => makeRes('DEFAULT', 200);
  const sandbox = {
    URL,
    Set,
    Map,
    Promise,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
    location: { origin },
    caches: {
      open: async (name) => makeCache(name),
      keys: async () => Array.from(store.keys()),
      delete: async (k) => store.delete(k),
    },
    Response: { error: () => makeRes('NETWORK_ERROR', 0) },
    fetch: (...args) => fetchImpl(...args),
    self: {
      location: { origin },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve(), matchAll: async () => [] },
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
    },
  };
  vm.runInNewContext(swSrc, sandbox, { filename: 'sw.js' });

  async function dispatch(urlStr, opts = {}) {
    let responded = null;
    const waitPromises = [];
    const req = {
      url: urlStr,
      method: 'GET',
      mode: opts.mode || 'cors',
      destination: opts.destination || '',
      headers: { get: () => null },
    };
    listeners.fetch({
      request: req,
      respondWith: (p) => {
        responded = p;
      },
      waitUntil: (p) => {
        waitPromises.push(p);
      },
    });
    const res = responded ? await responded : null;
    await Promise.allSettled(waitPromises);
    return res;
  }

  const appCache = makeCache('pauline-pwa-v59');
  await appCache.put('./index.html', makeRes('PAULINE_INDEX_V59', 200));
  const pocketCache = makeCache('pauline-pocket-proto-v1');
  await pocketCache.put('./pocket-test.html', makeRes('POCKET_HTML', 200));
  puts.length = 0;

  // Navigation en ligne vers tts-bench.html (normale, query string, racine) : zéro mise en cache
  fetchImpl = async () => makeRes('TTS_BENCH_HTML', 200);
  const r1 = await dispatch(origin + '/Pauline-/tts-bench.html', { mode: 'navigate', destination: 'document' });
  const r1q = await dispatch(origin + '/Pauline-/tts-bench.html?v=2', { mode: 'navigate', destination: 'document' });
  const r1r = await dispatch(origin + '/tts-bench.html', { mode: 'navigate', destination: 'document' });
  assert.equal(r1.bodyText, 'TTS_BENCH_HTML');
  assert.equal(r1q.bodyText, 'TTS_BENCH_HTML');
  assert.equal(r1r.bodyText, 'TTS_BENCH_HTML');
  assert.equal(puts.length, 0, 'tts-bench.html ne doit écrire dans aucun cache');
  assert.equal((await appCache.match('./index.html')).bodyText, 'PAULINE_INDEX_V59');
  assert.equal((await pocketCache.match('./pocket-test.html')).bodyText, 'POCKET_HTML');

  // Navigation hors ligne vers tts-bench.html : erreur réseau directe, jamais index.html ni pocket-test.html
  fetchImpl = async () => {
    throw new Error('Offline');
  };
  const rOff = await dispatch(origin + '/Pauline-/tts-bench.html', { mode: 'navigate', destination: 'document' });
  assert.equal(rOff.status, 0);
  assert.equal(rOff.bodyText, 'NETWORK_ERROR');
  assert.equal(puts.length, 0);

  // Navigation pocket-test.html inchangée (online + offline)
  fetchImpl = async () => makeRes('POCKET_NEW', 200);
  const rPocket = await dispatch(origin + '/Pauline-/pocket-test.html', { mode: 'navigate', destination: 'document' });
  assert.equal(rPocket.bodyText, 'POCKET_NEW');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await pocketCache.match('./pocket-test.html')).bodyText, 'POCKET_NEW');
  assert.equal((await appCache.match('./index.html')).bodyText, 'PAULINE_INDEX_V59');
  fetchImpl = async () => {
    throw new Error('Offline');
  };
  const rPocketOff = await dispatch(origin + '/Pauline-/pocket-test.html', { mode: 'navigate', destination: 'document' });
  assert.equal(rPocketOff.bodyText, 'POCKET_NEW');

  // Navigation normale index.html inchangée (online + offline)
  fetchImpl = async () => makeRes('PAULINE_FRESH', 200);
  const rIndex = await dispatch(origin + '/Pauline-/', { mode: 'navigate', destination: 'document' });
  assert.equal(rIndex.bodyText, 'PAULINE_FRESH');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal((await appCache.match('./index.html')).bodyText, 'PAULINE_FRESH');
  fetchImpl = async () => {
    throw new Error('Offline');
  };
  const rIndexOff = await dispatch(origin + '/Pauline-/index.html', { mode: 'navigate', destination: 'document' });
  assert.equal(rIndexOff.bodyText, 'PAULINE_FRESH');

  // Sous-ressources du laboratoire, piper-worker et vendor accessibles sans écraser index.html ni pocket-test.html
  puts.length = 0;
  fetchImpl = async (req) => makeRes('ASSET:' + (typeof req === 'string' ? req : req.url), 200);
  for (const p of [
    '/Pauline-/tts-bench.js',
    '/Pauline-/tts-bench-worker.js',
    '/Pauline-/piper-worker.js',
    '/Pauline-/vendor/ort/ort.wasm.min.mjs',
  ]) {
    const ra = await dispatch(origin + p);
    assert.ok(ra && ra.status === 200, 'Échec accès ressource ' + p);
  }
  assert.equal(
    puts.some((x) => x.key === './index.html' || x.key === './pocket-test.html'),
    false,
    'Aucune sous-ressource ne doit écraser ./index.html ou ./pocket-test.html'
  );
  assert.equal((await appCache.match('./index.html')).bodyText, 'PAULINE_FRESH');
  assert.equal((await pocketCache.match('./pocket-test.html')).bodyText, 'POCKET_NEW');
});
