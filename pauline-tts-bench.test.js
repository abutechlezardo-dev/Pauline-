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
  assert.ok(swSrc.includes("const CACHE_NAME = 'pauline-pwa-v61';"), 'CACHE_NAME doit rester pauline-pwa-v61');
  assert.ok(swSrc.includes("const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';"));
  assert.ok(swSrc.includes("const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';"));
  assert.ok(swSrc.includes("const VIDEO_CACHE_NAME = 'pauline-emotion-videos-v2';"));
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

  const appCache = makeCache('pauline-pwa-v61');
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

// --- Utilitaires pour tester l'importateur réel de pwa/tts-bench.js (Phase 2B) ---

function loadBenchImportHelpers(overrides = {}) {
  const transformed = BENCH_JS.replace(/\bexport\s+(?=(?:const|async\s+function|function)\b)/g, '');
  const sandbox = {
    URL,
    Blob,
    Response,
    TextDecoder,
    TextEncoder,
    DataView,
    Uint8Array,
    ArrayBuffer,
    Map,
    Set,
    Promise,
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    performance: { now: () => 0 },
    navigator: { storage: null },
    document: {
      getElementById: () => null,
      createElement: () => ({
        style: {},
        classList: { add: () => {}, remove: () => {} },
        appendChild: () => {},
        setAttribute: () => {},
        addEventListener: () => {},
      }),
    },
    window: {},
    crypto: Object.prototype.hasOwnProperty.call(overrides, 'crypto')
      ? overrides.crypto
      : globalThis.crypto,
    DecompressionStream: Object.prototype.hasOwnProperty.call(overrides, 'DecompressionStream')
      ? overrides.DecompressionStream
      : globalThis.DecompressionStream,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(transformed, sandbox, { filename: 'tts-bench.js' });
  return {
    KITTEN_IMPORT_ALLOWED_FILES: sandbox.KITTEN_IMPORT_ALLOWED_FILES,
    computeSha256Hex: sandbox.computeSha256Hex,
    parseNpzDirectory: sandbox.parseNpzDirectory,
    parseNpyHeader: sandbox.parseNpyHeader,
    inspectVoicesNpz: sandbox.inspectVoicesNpz,
    validateKittenImportFile: sandbox.validateKittenImportFile,
    importKittenFilesToOpfs: sandbox.importKittenFilesToOpfs,
    extractAmelieVoiceBuffer: sandbox.extractAmelieVoiceBuffer,
    extractAndSaveAmelieToOpfs: sandbox.extractAndSaveAmelieToOpfs,
  };
}

function buildSyntheticNpy(shape = '(1, 256)', descr = '<f4', floatCount = 256) {
  const dict = `{'descr': '${descr}', 'fortran_order': False, 'shape': ${shape}, }`;
  let paddedLen = dict.length + 1;
  while ((10 + paddedLen) % 64 !== 0) paddedLen += 1;
  const headerStr = dict.padEnd(paddedLen - 1, ' ') + '\n';
  const headerBytes = Buffer.from(headerStr, 'ascii');
  const dataBytes = Buffer.alloc(floatCount * 4);
  dataBytes.writeFloatLE(0.25, 0);
  const magic = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 0x01, 0x00]);
  const lenBuf = Buffer.alloc(2);
  lenBuf.writeUInt16LE(headerBytes.length, 0);
  return Buffer.concat([magic, lenBuf, headerBytes, dataBytes]);
}

function buildSyntheticZip(entries) {
  const zlib = require('node:zlib');
  const localChunks = [];
  const cdChunks = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const rawBuf = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const method = e.method === 8 ? 8 : 0;
    const payload = method === 8 ? zlib.deflateRawSync(rawBuf) : rawBuf;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    localChunks.push(lfh, nameBuf, payload);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(payload.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdChunks.push(cd, nameBuf);

    offset += lfh.length + nameBuf.length + payload.length;
  }

  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localChunks, cdBuf, eocd]);
}

function makeFakeFile(name, bufOrStr) {
  const buf = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(bufOrStr, 'utf8');
  return {
    name,
    size: buf.length,
    async arrayBuffer() {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    },
  };
}

function createMemoryOpfs() {
  const dirs = new Map();
  function getOrCreateDir(name, create) {
    if (!dirs.has(name)) {
      if (!create) throw new Error('Directory not found: ' + name);
      dirs.set(name, new Map());
    }
    const files = dirs.get(name);
    return {
      async getFileHandle(fname, opts = {}) {
        if (!files.has(fname)) {
          if (!opts.create) throw new Error('File not found: ' + fname);
          files.set(fname, Buffer.alloc(0));
        }
        return {
          async getFile() {
            const b = files.get(fname);
            return {
              size: b.length,
              async arrayBuffer() {
                return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
              },
              async text() {
                return b.toString('utf8');
              },
            };
          },
          async createWritable() {
            const chunks = [];
            return {
              async write(data) {
                chunks.push(Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
              },
              async close() {
                files.set(fname, Buffer.concat(chunks));
              },
            };
          },
        };
      },
      async *values() {
        for (const [fname, b] of files.entries()) {
          yield {
            kind: 'file',
            name: fname,
            async getFile() {
              return { size: b.length };
            },
          };
        }
      },
    };
  }
  return {
    dirs,
    storage: {
      async getDirectory() {
        return {
          async getDirectoryHandle(name, opts = {}) {
            return getOrCreateDir(name, Boolean(opts.create));
          },
        };
      },
    },
  };
}

test('9. Sélecteur de fichiers Android : pas de filtre accept bloquant, confirmation d’écrasement et zéro téléchargement', () => {
  assert.match(BENCH_HTML, /id="btn-import-kitten"/);
  const inputMatch = BENCH_HTML.match(/<input[^>]*id="input-kitten-files"[^>]*>/);
  assert.ok(inputMatch, 'input #input-kitten-files manquant');
  assert.match(inputMatch[0], /type="file"/);
  assert.match(inputMatch[0], /\bmultiple\b/);
  assert.equal(/\baccept\s*=/.test(inputMatch[0]), false, 'Aucun attribut accept bloquant ne doit être présent pour Android 15');
  assert.match(BENCH_HTML, /id="kitten-overwrite-box"/);
  assert.match(BENCH_HTML, /id="btn-confirm-overwrite"/);
  assert.match(BENCH_HTML, /id="btn-cancel-overwrite"/);
  assert.match(BENCH_HTML, /NON VÉRIFIÉ/);
  assert.equal(/https?:\/\/huggingface\.co/i.test(BENCH_JS), false, 'Aucune URL de téléchargement Hugging Face ne doit être codée en dur');
});

test('10. Calcul SHA-256 réel et repli honnête NON VÉRIFIÉ si Web Crypto est absent', async () => {
  const api = loadBenchImportHelpers();
  const payload = Buffer.from('kitten-tts-2-pico-test-payload', 'utf8');
  const expected = crypto.createHash('sha256').update(payload).digest('hex');
  const actual = await api.computeSha256Hex(
    payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
  );
  assert.equal(actual.verified, true);
  assert.equal(actual.sha256, expected);

  const apiNoCrypto = loadBenchImportHelpers({ crypto: null });
  const fallback = await apiNoCrypto.computeSha256Hex(
    payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
  );
  assert.equal(fallback.verified, false);
  assert.equal(fallback.sha256, null);
  assert.match(fallback.status, /NON VÉRIFIÉ/);
});

test('11. Validation stricte des noms et contenus (refus des fichiers incorrects)', async () => {
  const api = loadBenchImportHelpers();

  const badName = await api.validateKittenImportFile(makeFakeFile('evil.exe', Buffer.alloc(500)));
  assert.equal(badName.ok, false);

  const traversal = await api.validateKittenImportFile(makeFakeFile('../config.json', '{"sample_rate":24000}'));
  assert.equal(traversal.ok, false);

  const tooSmallOnnx = await api.validateKittenImportFile(makeFakeFile('kitten_tts_2_pico_fr_int4.onnx', Buffer.alloc(1024, 1)));
  assert.equal(tooSmallOnnx.ok, false);

  const htmlOnnx = await api.validateKittenImportFile(
    makeFakeFile('kitten_tts_2_pico_fr_int4.onnx', Buffer.from('<!doctype html>'.padEnd(110 * 1024, ' ')))
  );
  assert.equal(htmlOnnx.ok, false);
  assert.match(htmlOnnx.errors.join(' '), /HTML/);

  const jsonOnnx = await api.validateKittenImportFile(
    makeFakeFile('kitten_tts_2_pico_fr_int4.onnx', Buffer.from('{"error":"not found"}'.padEnd(110 * 1024, ' ')))
  );
  assert.equal(jsonOnnx.ok, false);

  const brokenJson = await api.validateKittenImportFile(makeFakeFile('config.json', '{sample_rate: bad json}'));
  assert.equal(brokenJson.ok, false);

  const emptyVocab = await api.validateKittenImportFile(makeFakeFile('vocab.json', '{}                      '));
  assert.equal(emptyVocab.ok, false);

  const fakeZip = await api.validateKittenImportFile(makeFakeFile('voices_fr.npz', Buffer.alloc(300, 0x41)));
  assert.equal(fakeZip.ok, false);

  const zipWithoutAmelie = buildSyntheticZip([
    { name: 'Lea.npy', data: buildSyntheticNpy(), method: 0 },
    { name: 'Theo.npy', data: buildSyntheticNpy(), method: 0 },
  ]);
  const noAmelie = await api.validateKittenImportFile(makeFakeFile('voices_fr.npz', zipWithoutAmelie));
  assert.equal(noAmelie.ok, false);
  assert.match(noAmelie.errors.join(' '), /Amelie introuvable/);
});

test('12. Détection de la voix Amelie dans voices_fr.npz (stored et deflate-raw) sans synthèse', async () => {
  const api = loadBenchImportHelpers();
  const npy = buildSyntheticNpy('(1, 256)', '<f4', 256);

  // Méthode 0 (stored)
  const storedZip = buildSyntheticZip([
    { name: 'Lea.npy', data: npy, method: 0 },
    { name: 'Amelie.npy', data: npy, method: 0 },
  ]);
  const resStored = await api.inspectVoicesNpz(storedZip);
  assert.equal(resStored.ok, true);
  assert.equal(resStored.amelieFound, true);
  assert.equal(resStored.npyHeaderVerified, true);
  assert.equal(resStored.dtype, '<f4');
  assert.equal(resStored.shape, '(1, 256)');

  // Méthode 8 (deflate-raw)
  const deflateZip = buildSyntheticZip([
    { name: 'voices/amelie.npy', data: npy, method: 8 },
    { name: 'voices/Baptiste.npy', data: npy, method: 8 },
  ]);
  const resDeflate = await api.inspectVoicesNpz(deflateZip);
  assert.equal(resDeflate.ok, true);
  assert.equal(resDeflate.amelieFound, true);
  assert.equal(resDeflate.npyHeaderVerified, true);
  assert.equal(resDeflate.dtype, '<f4');

  // Repli honnête si DecompressionStream indisponible
  const apiNoDeflate = loadBenchImportHelpers({ DecompressionStream: undefined });
  const resFallback = await apiNoDeflate.inspectVoicesNpz(deflateZip);
  assert.equal(resFallback.ok, true);
  assert.equal(resFallback.amelieFound, true);
  assert.equal(resFallback.npyHeaderVerified, false);
  assert.match(resFallback.npyStatus, /NON VÉRIFIÉ/);
});

test('13. Import OPFS (groupé/successif), fichiers manquants, protection écrasement et métadonnées Worker', async () => {
  const api = loadBenchImportHelpers();
  const opfs = createMemoryOpfs();
  const progressEvents = [];

  const onnxBuf = Buffer.alloc(120 * 1024, 0x08);
  const configStr = JSON.stringify({
    type: 'KITTEN2_TINY',
    sample_rate: 24000,
    language: 'fr',
    phonemizer: 'espeak-ng',
  });
  const vocabStr = JSON.stringify({ a: 1, b: 2, e: 3, ' ': 4 });
  const npzBuf = buildSyntheticZip([{ name: 'Amelie.npy', data: buildSyntheticNpy(), method: 0 }]);

  // Import partiel (2/4) -> signale les 2 fichiers manquants
  const r1 = await api.importKittenFilesToOpfs(
    [makeFakeFile('config.json', configStr), makeFakeFile('vocab.json', vocabStr)],
    {
      storage: opfs.storage,
      onProgress: (d, t, l) => progressEvents.push({ d, t, l }),
      confirmOverwrite: async () => false,
    }
  );
  assert.deepEqual(Array.from(r1.written).sort(), ['config.json', 'vocab.json']);
  assert.deepEqual(Array.from(r1.missingAfterImport).sort(), ['kitten_tts_2_pico_fr_int4.onnx', 'voices_fr.npz']);
  assert.ok(progressEvents.length >= 3);

  // Import successif des 2 restants -> 4/4 complets
  const r2 = await api.importKittenFilesToOpfs(
    [makeFakeFile('kitten_tts_2_pico_fr_int4.onnx', onnxBuf), makeFakeFile('voices_fr.npz', npzBuf)],
    {
      storage: opfs.storage,
      confirmOverwrite: async () => false,
    }
  );
  assert.deepEqual(Array.from(r2.written).sort(), ['kitten_tts_2_pico_fr_int4.onnx', 'voices_fr.npz']);
  assert.deepEqual(Array.from(r2.missingAfterImport), []);

  // Tentative de remplacement REFUSÉE -> ancien config.json conservé intact
  const newConfigStr = JSON.stringify({ type: 'REPLACED', sample_rate: 16000 });
  const rRefused = await api.importKittenFilesToOpfs(
    [makeFakeFile('config.json', newConfigStr)],
    {
      storage: opfs.storage,
      confirmOverwrite: async (names) => {
        assert.deepEqual(Array.from(names), ['config.json']);
        return false;
      },
    }
  );
  assert.deepEqual(Array.from(rRefused.written), []);
  assert.deepEqual(Array.from(rRefused.skippedOverwrite), ['config.json']);
  assert.equal(opfs.dirs.get('kitten-tts-pico-fr').get('config.json').toString('utf8'), configStr);

  // Tentative de remplacement ACCEPTÉE -> mis à jour
  const rAccepted = await api.importKittenFilesToOpfs(
    [makeFakeFile('config.json', newConfigStr)],
    {
      storage: opfs.storage,
      confirmOverwrite: async () => true,
    }
  );
  assert.deepEqual(Array.from(rAccepted.written), ['config.json']);
  assert.equal(opfs.dirs.get('kitten-tts-pico-fr').get('config.json').toString('utf8'), newConfigStr);

  // Restauration du config.json initial pour vérifier l'inspection métadonnées du Worker
  opfs.dirs.get('kitten-tts-pico-fr').set('config.json', Buffer.from(configStr, 'utf8'));
  const posted = [];
  let messageHandler = null;
  const workerSandbox = {
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    Promise,
    Error,
    RegExp,
    performance: { now: () => 0 },
    self: {
      navigator: { storage: opfs.storage },
      postMessage: (m) => posted.push(m),
      addEventListener: (t, fn) => {
        if (t === 'message') messageHandler = fn;
      },
    },
  };
  const workerCode = BENCH_WORKER.replace(
    /import\.meta\.url/g,
    "'https://abutechlezardo-dev.github.io/Pauline-/tts-bench-worker.js'"
  );
  vm.runInNewContext(workerCode, workerSandbox, { filename: 'tts-bench-worker.js' });
  await messageHandler({ data: { id: 1, type: 'inspectStorage' } });
  assert.equal(posted[0].ok, true);
  assert.equal(posted[0].result.storage.dirExists, true);
  assert.deepEqual(Array.from(posted[0].result.storage.missing), []);
  assert.equal(posted[0].result.storage.metadata.sampleRate, 24000);
  assert.equal(posted[0].result.storage.metadata.modelType, 'KITTEN2_TINY');
  assert.equal(posted[0].result.storage.metadata.tokenCount, 4);
  assert.equal(posted[0].result.storage.metadata.phonemizerHints.phonemizer, 'espeak-ng');
});

test('14. Alias Firefox Android config.json.txt / vocab.json.txt : noms canoniques OPFS, octets intacts, SHA-256, collisions et écrasement', async () => {
  const api = loadBenchImportHelpers();
  const opfs = createMemoryOpfs();

  const configStr = JSON.stringify({
    type: 'KITTEN2_TINY',
    sample_rate: 24000,
    language: 'fr',
  });
  const vocabStr = JSON.stringify({ a: 1, b: 2, e: 3, ' ': 4, o: 5 });
  const configBuf = Buffer.from(configStr, 'utf8');
  const vocabBuf = Buffer.from(vocabStr, 'utf8');
  const expectedConfigSha = crypto.createHash('sha256').update(configBuf).digest('hex');
  const expectedVocabSha = crypto.createHash('sha256').update(vocabBuf).digest('hex');

  // 1. config.json.txt et vocab.json.txt valides -> enregistrés comme config.json et vocab.json (octets identiques + SHA-256 réel)
  const resValid = await api.importKittenFilesToOpfs(
    [makeFakeFile('config.json.txt', configBuf), makeFakeFile('vocab.json.txt', vocabBuf)],
    {
      storage: opfs.storage,
      confirmOverwrite: async () => false,
    }
  );
  assert.deepEqual(Array.from(resValid.written).sort(), ['config.json', 'vocab.json']);
  assert.deepEqual(Array.from(resValid.rejected), []);
  assert.equal(resValid.accepted.length, 2);

  const accConfig = resValid.accepted.find((a) => a.canonicalName === 'config.json');
  const accVocab = resValid.accepted.find((a) => a.canonicalName === 'vocab.json');
  assert.equal(accConfig.originalName, 'config.json.txt');
  assert.equal(accConfig.usedAlias, true);
  assert.equal(accConfig.sha256, expectedConfigSha);
  assert.equal(accVocab.originalName, 'vocab.json.txt');
  assert.equal(accVocab.usedAlias, true);
  assert.equal(accVocab.sha256, expectedVocabSha);
  assert.equal(accVocab.details.tokenCount, 5);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('config.json'), configBuf);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('vocab.json'), vocabBuf);
  assert.equal(opfs.dirs.get('kitten-tts-pico-fr').has('config.json.txt'), false);
  assert.equal(opfs.dirs.get('kitten-tts-pico-fr').has('vocab.json.txt'), false);

  // 2. Contenus invalides sur .json.txt refusés (JSON cassé, vide, tableau [], texte brut)
  for (const [fname, content] of [
    ['config.json.txt', '{sample_rate: invalide}   '],
    ['vocab.json.txt', '                         '],
    ['config.json.txt', '["pas", "un", "objet", 123]'],
    ['vocab.json.txt', 'ceci est du texte brut non json'],
  ]) {
    const rBad = await api.validateKittenImportFile(makeFakeFile(fname, content));
    assert.equal(rBad.ok, false, fname + ' invalide aurait dû être refusé');
  }

  // 3. Extensions / variantes / chemins inattendus refusés
  for (const badName of [
    'kitten_tts_2_pico_fr_int4.onnx.txt',
    'voices_fr.npz.txt',
    'config.txt',
    'vocab.txt',
    'config.json.bak',
    '../config.json.txt',
    'CONFIG.JSON.TXT',
    'VOCAB.JSON.TXT',
  ]) {
    const rExt = await api.validateKittenImportFile(makeFakeFile(badName, configBuf));
    assert.equal(rExt.ok, false, 'Nom interdit aurait dû être refusé : ' + badName);
  }

  // 4. Collision dans la même sélection (config.json + config.json.txt) -> refus des deux sans écriture ambiguë
  const collisionRes = await api.importKittenFilesToOpfs(
    [
      makeFakeFile('config.json', JSON.stringify({ type: 'A', sample_rate: 24000 })),
      makeFakeFile('config.json.txt', JSON.stringify({ type: 'B', sample_rate: 24000 })),
    ],
    {
      storage: opfs.storage,
      confirmOverwrite: async () => true,
    }
  );
  assert.deepEqual(Array.from(collisionRes.written), []);
  assert.equal(collisionRes.rejected.length, 2);
  assert.match(collisionRes.rejected[0].errors.join(' '), /Collision/);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('config.json'), configBuf);

  // 5. Protection contre l'écrasement conservée pour config.json.txt face à un config.json existant
  const updatedConfigBuf = Buffer.from(JSON.stringify({ type: 'UPDATED', sample_rate: 24000 }), 'utf8');
  let capturedLabels = [];
  const rRefused = await api.importKittenFilesToOpfs([makeFakeFile('config.json.txt', updatedConfigBuf)], {
    storage: opfs.storage,
    confirmOverwrite: async (names, labels) => {
      assert.deepEqual(Array.from(names), ['config.json']);
      capturedLabels = Array.from(labels || []);
      return false;
    },
  });
  assert.deepEqual(Array.from(rRefused.written), []);
  assert.deepEqual(Array.from(rRefused.skippedOverwrite), ['config.json']);
  assert.match(capturedLabels[0] || '', /config\.json\.txt/);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('config.json'), configBuf);

  const rAccepted = await api.importKittenFilesToOpfs([makeFakeFile('config.json.txt', updatedConfigBuf)], {
    storage: opfs.storage,
    confirmOverwrite: async () => true,
  });
  assert.deepEqual(Array.from(rAccepted.written), ['config.json']);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('config.json'), updatedConfigBuf);

  // 6. Vérification d'aide UI dans pwa/tts-bench.html
  assert.match(BENCH_HTML, /config\.json\.txt/);
  assert.match(BENCH_HTML, /vocab\.json\.txt/);
});

test('15. Contournement ciblé GatherSliceToSplitFusion dans le Worker Kitten et intégrité Piper / ORT / SW', async () => {
  // 1. Options WASM inchangées et absence de désactivation globale des optimisations
  assert.match(BENCH_WORKER, /ort\.env\.wasm\.numThreads\s*=\s*1;/);
  assert.match(BENCH_WORKER, /ort\.env\.wasm\.simd\s*=\s*true;/);
  assert.match(BENCH_WORKER, /ort\.env\.wasm\.proxy\s*=\s*false;/);
  assert.match(BENCH_WORKER, /ort\.env\.wasm\.wasmPaths\s*=\s*ORT_DIST_BASE;/);
  assert.equal(
    BENCH_WORKER.includes('graphOptimizationLevel'),
    false,
    'Aucune désactivation globale (disabled/basic) de graphOptimizationLevel ne doit être présente'
  );

  // 2. Exécution réelle de handleInit() dans un sandbox VM avec un mock ORT minimal
  const opfs = createMemoryOpfs();
  const dir = await opfs.storage.getDirectory().then((r) => r.getDirectoryHandle('kitten-tts-pico-fr', { create: true }));
  const writeSynthetic = async (name, data) => {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  };
  await writeSynthetic('kitten_tts_2_pico_fr_int4.onnx', Buffer.alloc(128, 1));
  await writeSynthetic('config.json', Buffer.from(JSON.stringify({ type: 'KITTEN2_TINY', sample_rate: 24000 }), 'utf8'));
  await writeSynthetic('vocab.json', Buffer.from(JSON.stringify({ a: 1, b: 2 }), 'utf8'));
  await writeSynthetic('voices_fr.npz', buildSyntheticZip([{ name: 'Amelie.npy', data: buildSyntheticNpy(), method: 0 }]));

  let capturedOptions = null;
  let createImpl = async (_bytes, opts) => {
    capturedOptions = opts;
    return {
      inputNames: ['input_ids'],
      outputNames: ['audio'],
      release: async () => {},
    };
  };

  const posted = [];
  let messageHandler = null;
  const workerSandbox = {
    URL,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
    Error,
    RegExp,
    Uint8Array,
    performance: { now: () => 5 },
    self: {
      navigator: { storage: opfs.storage },
      postMessage: (m) => posted.push(m),
      addEventListener: (t, fn) => {
        if (t === 'message') messageHandler = fn;
      },
    },
    __mockOrt: {
      InferenceSession: {
        create: (bytes, opts) => createImpl(bytes, opts),
      },
    },
  };
  const workerCode = BENCH_WORKER.replace(
    /import\.meta\.url/g,
    "'https://abutechlezardo-dev.github.io/Pauline-/tts-bench-worker.js'"
  );
  vm.runInNewContext(workerCode, workerSandbox, { filename: 'tts-bench-worker.js' });
  vm.runInContext('workerState.ortModule = __mockOrt;', workerSandbox);

  await messageHandler({ data: { id: 1, type: 'init' } });
  assert.equal(posted[0].ok, true);
  assert.equal(posted[0].result.loaded, true);
  assert.equal(posted[0].result.inferenceReady, false, 'La synthèse doit rester bloquée sans parité G2P');
  assert.deepEqual(Array.from(capturedOptions.executionProviders), ['wasm']);
  assert.equal(capturedOptions.graphOptimizationLevel, undefined);
  assert.equal(
    capturedOptions.extra &&
      capturedOptions.extra.optimization &&
      capturedOptions.extra.optimization.disable_specified_optimizers,
    'GatherSliceToSplitFusion'
  );

  // 3. Restitution fidèle de l'erreur ONNX réelle sans attribution abusive à Opset 21 / int4
  const rawOrtError = "Can't create a session. ERROR_CODE: 1 ERROR_MESSAGE: Erreur ONNX simulée de test.";
  createImpl = async () => {
    throw new Error(rawOrtError);
  };
  await messageHandler({ data: { id: 2, type: 'init' } });
  assert.equal(posted[1].ok, false);
  assert.equal(posted[1].error.includes(rawOrtError), true);
  assert.match(posted[1].error, /ONNX Runtime 1\.20\.1/);
  assert.equal(/Opset 21|DequantizeLinear|incompatibilité probable/i.test(posted[1].error), false);

  // 4. Intégrité stricte de piper-worker.js, pwa/vendor/ort/ et pwa/sw.js
  assert.equal(PIPER_WORKER.includes('GatherSliceToSplitFusion'), false);
  assert.equal(PIPER_WORKER.includes('disable_specified_optimizers'), false);
  assert.equal(sha256('pwa/piper-worker.js'), 'ff7f3a635c309025609e90b43bbeddee84149e430ef695c41a457e1d222fed1c');
  assert.equal(sha256('pwa/sw.js'), '7d9491a9fd785feb0f1134809fd317496abf7ab9bc140fc746b5b3a05891ddc2');
  assert.equal(sha256('pwa/vendor/ort/ort.wasm.min.mjs'), 'f53ed4792e758e7232f779d479eb8931b97ff3ab2e3b9a33ee00d1251ffdaad6');
  assert.equal(sha256('pwa/vendor/ort/ort-wasm-simd-threaded.mjs'), '745eb7c0ce6f18a6aa521971b2877babc7ffb27eecb58ab3bc6e5ef4692672e8');
  assert.equal(sha256('pwa/vendor/ort/ort-wasm-simd-threaded.wasm'), '207d02be4591c156b0a98f024f3d58005b5b04c92274d759fb390338c63559ea');
});

test('16. Extraction stricte amelie.npy (510×256 Float32) → amelie.voice.bin, garde écrasement et blocage G2P conservé', async () => {
  const api = loadBenchImportHelpers();

  function buildAmelieNpy(opts = {}) {
    const rows = opts.rows ?? 510;
    const cols = opts.cols ?? 256;
    const descr = opts.descr ?? '<f4';
    const fortran = opts.fortran === true ? 'True' : 'False';
    const dict = `{'descr': '${descr}', 'fortran_order': ${fortran}, 'shape': (${rows}, ${cols}), }`;
    let paddedLen = dict.length + 1;
    while ((10 + paddedLen) % 64 !== 0) paddedLen += 1;
    const headerBuf = Buffer.from(dict.padEnd(paddedLen - 1, ' ') + '\n', 'ascii');
    const elemBytes = descr === '<f2' ? 2 : 4;
    const dataLen = opts.truncateBytes != null ? opts.truncateBytes : rows * cols * elemBytes;
    const dataBuf = Buffer.alloc(dataLen);
    if (descr === '<f4' && !opts.allZero && dataLen >= 16) {
      dataBuf.writeFloatLE(0.5, 0);
      dataBuf.writeFloatLE(-0.25, 4);
      if (dataLen >= (509 * 256 + 1) * 4) {
        dataBuf.writeFloatLE(0.75, 509 * 256 * 4);
      }
      if (opts.injectNaN) dataBuf.writeFloatLE(NaN, 12);
    }
    const magic = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 0x01, 0x00]);
    const lenBuf = Buffer.alloc(2);
    lenBuf.writeUInt16LE(headerBuf.length, 0);
    return { npy: Buffer.concat([magic, lenBuf, headerBuf, dataBuf]), rawData: dataBuf };
  }

  // 1. Extraction valide (ZIP stored et deflate-raw) -> 522 240 o exacts + SHA-256 vérifié
  const valid = buildAmelieNpy();
  const expectedSha = crypto.createHash('sha256').update(valid.rawData).digest('hex');
  for (const method of [0, 8]) {
    const zip = buildSyntheticZip([{ name: 'amelie.npy', data: valid.npy, method }]);
    const res = await api.extractAmelieVoiceBuffer(zip);
    assert.equal(res.ok, true);
    assert.equal(res.rows, 510);
    assert.equal(res.cols, 256);
    assert.equal(res.floatCount, 510 * 256);
    assert.equal(res.byteLength, 522240);
    assert.equal(res.nonFiniteCount, 0);
    assert.equal(res.sha256, expectedSha);
    assert.deepEqual(Buffer.from(res.buffer), valid.rawData);
  }

  // 2. Refus stricts (aucune conversion implicite, aucun embedding invalide)
  const badCases = [
    ['wrong_dtype', buildAmelieNpy({ descr: '<f2' }).npy],
    ['fortran_order', buildAmelieNpy({ fortran: true }).npy],
    ['wrong_shape', buildAmelieNpy({ rows: 400, cols: 256 }).npy],
    ['truncated', buildAmelieNpy({ truncateBytes: 1000 }).npy],
    ['nan_value', buildAmelieNpy({ injectNaN: true }).npy],
    ['all_zero', buildAmelieNpy({ allZero: true }).npy],
  ];
  for (const [label, npyBuf] of badCases) {
    const zip = buildSyntheticZip([{ name: 'amelie.npy', data: npyBuf, method: 0 }]);
    const rBad = await api.extractAmelieVoiceBuffer(zip);
    assert.equal(rBad.ok, false, 'Cas invalide aurait dû être refusé : ' + label);
    assert.equal(rBad.buffer, null);
  }

  // 3. Sauvegarde OPFS + protection écrasement
  const opfs = createMemoryOpfs();
  const dir = await opfs.storage.getDirectory().then((r) => r.getDirectoryHandle('kitten-tts-pico-fr', { create: true }));
  const writeFile = async (name, buf) => {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(buf);
    await w.close();
  };
  await writeFile('voices_fr.npz', buildSyntheticZip([{ name: 'amelie.npy', data: valid.npy, method: 8 }]));
  await writeFile('kitten_tts_2_pico_fr_int4.onnx', Buffer.alloc(128, 1));
  await writeFile('config.json', Buffer.from(JSON.stringify({ type: 'KITTEN2_TINY', sample_rate: 24000, g2p_dir: 'g2p' }), 'utf8'));
  await writeFile('vocab.json', Buffer.from(JSON.stringify({ '$': 0, a: 1, b: 2 }), 'utf8'));

  const save1 = await api.extractAndSaveAmelieToOpfs({ storage: opfs.storage, confirmOverwrite: async () => false });
  assert.equal(save1.ok, true);
  assert.equal(save1.written, true);
  assert.equal(save1.byteLength, 522240);
  assert.equal(opfs.dirs.get('kitten-tts-pico-fr').get('amelie.voice.bin').length, 522240);

  // Refus d'écrasement -> conserve l'existant
  const sentinel = Buffer.alloc(522240, 0x01);
  opfs.dirs.get('kitten-tts-pico-fr').set('amelie.voice.bin', sentinel);
  const saveRefused = await api.extractAndSaveAmelieToOpfs({ storage: opfs.storage, confirmOverwrite: async () => false });
  assert.equal(saveRefused.ok, true);
  assert.equal(saveRefused.written, false);
  assert.equal(saveRefused.skippedOverwrite, true);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('amelie.voice.bin'), sentinel);

  // Acceptation d'écrasement -> restaure le vrai buffer
  const saveOver = await api.extractAndSaveAmelieToOpfs({ storage: opfs.storage, confirmOverwrite: async () => true });
  assert.equal(saveOver.ok, true);
  assert.equal(saveOver.written, true);
  assert.deepEqual(opfs.dirs.get('kitten-tts-pico-fr').get('amelie.voice.bin'), valid.rawData);

  // 4. Vérification dans le Worker isolé (validation amelie.voice.bin, selectStyleRow, contrat ONNX et blocage G2P)
  const posted = [];
  let messageHandler = null;
  const workerSandbox = {
    URL,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
    Error,
    RegExp,
    Uint8Array,
    ArrayBuffer,
    Float32Array,
    Infinity,
    performance: { now: () => 1 },
    self: {
      navigator: { storage: opfs.storage },
      postMessage: (m) => posted.push(m),
      addEventListener: (t, fn) => {
        if (t === 'message') messageHandler = fn;
      },
    },
    __mockOrt: {
      InferenceSession: {
        create: async () => ({
          inputNames: ['input_ids', 'style', 'speed'],
          outputNames: ['waveform'],
          release: async () => {},
        }),
      },
    },
  };
  vm.runInNewContext(
    BENCH_WORKER.replace(/import\.meta\.url/g, "'https://abutechlezardo-dev.github.io/Pauline-/tts-bench-worker.js'"),
    workerSandbox,
    { filename: 'tts-bench-worker.js' }
  );
  vm.runInContext('workerState.ortModule = __mockOrt;', workerSandbox);

  await messageHandler({ data: { id: 1, type: 'inspectAmelieBin' } });
  assert.equal(posted[0].ok, true);
  assert.equal(posted[0].result.validation.ok, true);
  assert.equal(posted[0].result.validation.byteLength, 522240);

  await messageHandler({ data: { id: 2, type: 'init' } });
  assert.equal(posted[1].ok, true);
  assert.equal(posted[1].result.loaded, true);
  assert.equal(posted[1].result.inferenceReady, false, 'Synthèse doit rester strictement bloquée sans parité G2P');
  assert.equal(posted[1].result.onnxContract.contractMatchesCandidates, true);
  assert.equal(posted[1].result.metadata.g2pDir, 'g2p');
  assert.equal(posted[1].result.metadata.zeroTokenKey, '$');
  assert.equal(
    posted[1].result.blockers.some((b) => /Extraire Amelie/i.test(b)),
    false,
    'Le blocker extracteur Amelie ne doit plus apparaître une fois amelie.voice.bin valide'
  );
  assert.equal(
    posted[1].result.blockers.some((b) => /Phonémiseur|G2P|parité/i.test(b)),
    true,
    'Le blocker G2P doit rester actif'
  );

  // Vérifier selectStyleRow (clamping sûr [0, 509])
  workerSandbox.__binBuf = valid.rawData.buffer.slice(valid.rawData.byteOffset, valid.rawData.byteOffset + valid.rawData.byteLength);
  const clampedRow = vm.runInContext('selectStyleRow(__binBuf, 999)', workerSandbox);
  assert.equal(clampedRow.rowIndex, 509);
  assert.equal(clampedRow.style.length, 256);
  assert.equal(clampedRow.style[0], 0.75);

  // 5. UI HTML présente
  assert.match(BENCH_HTML, /id="btn-extract-amelie"/);
  assert.match(BENCH_HTML, /id="kitten-amelie-status"/);
});

