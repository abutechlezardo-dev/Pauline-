'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const VIDEOS_DIR = path.join(PWA_DIR, 'assets', 'emotion-videos');
const MANIFEST_PATH = path.join(VIDEOS_DIR, 'manifest.json');
const MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const EmotionVideos = require('./pwa/pauline-emotion-videos.js');

function createFakeVideo() {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  let playReject = null;
  let playCalls = 0;
  let pauseCalls = 0;
  let loadCalls = 0;
  let removeSrcCalls = 0;
  let srcVal = '';

  const el = {
    tagName: 'VIDEO',
    style: {},
    dataset: {},
    muted: false,
    defaultMuted: false,
    playsInline: false,
    loop: false,
    volume: 1,
    preload: 'none',
    readyState: 0,
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force !== undefined ? Boolean(force) : !classes.has(c);
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
    },
    get src() { return srcVal; },
    set src(v) {
      srcVal = String(v || '');
      if (srcVal) attrs.set('src', srcVal);
      else attrs.delete('src');
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === 'src') srcVal = String(v);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'src') {
        srcVal = '';
        removeSrcCalls += 1;
      }
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(type, list.filter((entry) => entry.fn !== fn));
    },
    dispatch(type) {
      const list = (listeners.get(type) || []).slice();
      for (const entry of list) {
        if (entry.once) el.removeEventListener(type, entry.fn);
        entry.fn({ type });
      }
    },
    play() {
      playCalls += 1;
      if (playReject) return Promise.reject(playReject);
      return Promise.resolve();
    },
    pause() { pauseCalls += 1; },
    load() { loadCalls += 1; },
    __setPlayReject(err) { playReject = err; },
    __stats() {
      return {
        playCalls,
        pauseCalls,
        loadCalls,
        removeSrcCalls,
        hasSrc: Boolean(srcVal),
        listenersCount: Array.from(listeners.values()).reduce((sum, l) => sum + l.length, 0),
      };
    },
  };
  return el;
}

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout(fn, delay) {
      const id = nextId++;
      tasks.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      tasks.delete(id);
    },
    flushByDelay(maxDelay) {
      const list = Array.from(tasks.entries()).filter(([, t]) => t.delay <= maxDelay);
      for (const [id, t] of list) {
        tasks.delete(id);
        t.fn();
      }
    },
    flushAll() {
      const list = Array.from(tasks.entries());
      tasks.clear();
      for (const [, t] of list) t.fn();
    },
    pendingCount: () => tasks.size,
  };
}

async function flushMicrotasks(n = 4) {
  for (let i = 0; i < n; i += 1) {
    await Promise.resolve();
  }
}

test('manifest.json correspond au manifeste embarqué et les 21 MP4 de diffusion sont propres (faststart, sans audio, H.264)', () => {
  const validated = EmotionVideos.validateManifest(MANIFEST);
  assert.deepEqual(validated.emotionToCategory, EmotionVideos.DEFAULT_MANIFEST.emotionToCategory);
  assert.deepEqual(validated.categories.attente, EmotionVideos.DEFAULT_MANIFEST.categories.attente);
  assert.deepEqual(validated.categories.amour, EmotionVideos.DEFAULT_MANIFEST.categories.amour);
  assert.deepEqual(validated.categories.rire, EmotionVideos.DEFAULT_MANIFEST.categories.rire);
  assert.deepEqual(validated.categories.tristesse, EmotionVideos.DEFAULT_MANIFEST.categories.tristesse);
  assert.deepEqual(validated.categories.surprise, EmotionVideos.DEFAULT_MANIFEST.categories.surprise);
  assert.deepEqual(validated.categories.colere, EmotionVideos.DEFAULT_MANIFEST.categories.colere);
  assert.deepEqual(validated.categories.peur, EmotionVideos.DEFAULT_MANIFEST.categories.peur);
  assert.equal(validated.categories.attente.length, 3);
  assert.equal(validated.categories.amour.length, 4);
  assert.equal(validated.categories.rire.length, 3);
  assert.equal(validated.categories.tristesse.length, 4);
  assert.equal(validated.categories.surprise.length, 3);
  assert.equal(validated.categories.colere.length, 2);
  assert.equal(validated.categories.peur.length, 2);

  const allFiles = [
    ...validated.categories.attente,
    ...validated.categories.amour,
    ...validated.categories.rire,
    ...validated.categories.tristesse,
    ...validated.categories.surprise,
    ...validated.categories.colere,
    ...validated.categories.peur,
  ];
  assert.equal(allFiles.length, 21);

  for (const rel of allFiles) {
    const full = path.join(VIDEOS_DIR, rel);
    assert.ok(fs.existsSync(full), `Fichier MP4 manquant : ${rel}`);
    const probeRaw = execFileSync('ffprobe', [
      '-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', full,
    ]).toString();
    const probe = JSON.parse(probeRaw);
    const v = probe.streams.find((s) => s.codec_type === 'video');
    const a = probe.streams.find((s) => s.codec_type === 'audio');
    assert.ok(v, `Flux vidéo manquant pour ${rel}`);
    assert.equal(v.codec_name, 'h264');
    assert.equal(v.pix_fmt, 'yuv420p');
    assert.equal(a, undefined, `Piste audio inattendue dans ${rel}`);

    // Vérification rapide faststart : l'atome moov doit précéder mdat
    const buf = fs.readFileSync(full);
    let pos = 0;
    let moovPos = -1;
    let mdatPos = -1;
    while (pos + 8 <= buf.length) {
      let boxSize = buf.readUInt32BE(pos);
      const boxType = buf.toString('ascii', pos + 4, pos + 8);
      if (boxSize === 1) boxSize = Number(buf.readBigUInt64BE(pos + 8));
      else if (boxSize === 0) boxSize = buf.length - pos;
      if (boxType === 'moov' && moovPos < 0) moovPos = pos;
      if (boxType === 'mdat' && mdatPos < 0) mdatPos = pos;
      if (boxSize < 8) break;
      pos += boxSize;
    }
    assert.ok(moovPos >= 0 && mdatPos >= 0 && moovPos < mdatPos, `faststart manquant sur ${rel}`);
  }
});

test('mapping des 10 émotions x 5 phases vers les 7 catégories + extensibilité manifeste', () => {
  const nonSpeakingPhases = ['connecting', 'listening', 'thinking', 'error', 'inactive'];
  for (const ph of nonSpeakingPhases) {
    assert.equal(EmotionVideos.resolveCategory(ph, 'amour', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'tendresse', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'rire', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'tristesse', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'surprise', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'colere', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'contrariete', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'inquietude', MANIFEST), 'attente');
    assert.equal(EmotionVideos.resolveCategory(ph, 'neutre', MANIFEST), 'attente');
  }

  assert.equal(EmotionVideos.resolveCategory('speaking', 'amour', MANIFEST), 'amour');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'tendresse', MANIFEST), 'amour');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'rire', MANIFEST), 'rire');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'tristesse', MANIFEST), 'tristesse');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'surprise', MANIFEST), 'surprise');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'colere', MANIFEST), 'colere');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'contrariete', MANIFEST), 'colere');
  assert.equal(EmotionVideos.resolveCategory('speaking', 'inquietude', MANIFEST), 'peur');

  for (const fallbackEmo of ['neutre', 'joie']) {
    assert.equal(EmotionVideos.resolveCategory('speaking', fallbackEmo, MANIFEST), 'attente');
  }

  // Ajout futur d'une émotion et d'un nouveau clip sans modifier le moteur
  const extended = EmotionVideos.validateManifest({
    version: 2,
    defaultCategory: 'attente',
    emotionToCategory: { ...MANIFEST.emotionToCategory, joie: 'joie' },
    categories: {
      ...MANIFEST.categories,
      joie: ['joie/joie-01.mp4'],
    },
  });
  assert.equal(EmotionVideos.resolveCategory('speaking', 'joie', extended), 'joie');
  const sel = EmotionVideos.createShuffleBagSelector(extended.categories);
  assert.equal(sel.pickNext('joie'), 'joie/joie-01.mp4');
  assert.equal(sel.pickNext('joie'), 'joie/joie-01.mp4');
});

test('shuffle-bag indépendant : aucune répétition consécutive, cycle complet et support 1 clip', () => {
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const sel = EmotionVideos.createShuffleBagSelector(MANIFEST.categories, rng);

  for (const [cat, expectedPool] of Object.entries(MANIFEST.categories)) {
    let prev = null;
    for (let cycle = 0; cycle < 8; cycle += 1) {
      const seenInCycle = new Set();
      for (let i = 0; i < expectedPool.length; i += 1) {
        const next = sel.pickNext(cat);
        assert.ok(expectedPool.includes(next));
        assert.notEqual(next, prev, `Répétition consécutive dans ${cat} : ${next}`);
        assert.equal(seenInCycle.has(next), false, `Doublon dans le cycle ${cycle} de ${cat} : ${next}`);
        seenInCycle.add(next);
        prev = next;
      }
      assert.equal(seenInCycle.size, expectedPool.length);
    }
  }

  // Catégorie à 1 seul clip
  const single = EmotionVideos.createShuffleBagSelector({ seul: ['seul/only.mp4'] }, rng);
  assert.equal(single.pickNext('seul'), 'seul/only.mp4');
  assert.equal(single.pickNext('seul'), 'seul/only.mp4');
});

test('double tampon A/B : transitions immédiates, enchaînement automatique, interruptions rapides, hidden, close et repli JPEG', async () => {
  const videoA = createFakeVideo();
  const videoB = createFakeVideo();
  const timers = createFakeTimers();
  let fallbackReason = null;

  const player = EmotionVideos.createEmotionVideoPlayer({
    videoA,
    videoB,
    manifest: MANIFEST,
    transitionMs: 380,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    random: () => 0.123,
    onFallback: (reason) => { fallbackReason = reason; },
  });

  // Vérifie attributs muets/Android
  assert.equal(videoA.muted, true);
  assert.equal(videoB.muted, true);
  assert.equal(videoA.playsInline, true);
  assert.equal(videoB.playsInline, true);
  assert.equal(videoA.loop, false);
  assert.equal(videoB.loop, false);

  // 1) Démarrage initial sur ATTENTE (slot A)
  player.show('listening', 'neutre');
  assert.equal(videoA.dataset.category, 'attente');
  assert.equal(videoA.style.opacity, '0');
  const firstAttenteClip = videoA.dataset.clip;
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoA.classList.contains('active'), true);
  assert.equal(videoA.style.opacity, '1');
  assert.equal(player.getState().activeSlot, 'a');

  // 2) Enchaînement automatique sur `ended` vers un AUTRE clip ATTENTE
  videoA.dispatch('ended');
  assert.equal(videoB.dataset.category, 'attente');
  assert.notEqual(videoB.dataset.clip, firstAttenteClip);
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoA.style.opacity, '1'); // reste opaque dessous pendant le fondu (zéro écran noir)
  assert.equal(videoB.style.opacity, '1');
  assert.equal(videoB.style.zIndex, '2');
  timers.flushByDelay(380);
  assert.equal(videoA.__stats().hasSrc, false); // ancien lecteur libéré
  assert.equal(player.getState().activeSlot, 'b');

  // 3) Changement immédiat vers AMOUR en pleine lecture + interruption rapide vers RIRE pendant le fondu
  player.show('speaking', 'amour');
  assert.equal(videoA.dataset.category, 'amour');
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(timers.pendingCount(), 1); // fondu B -> A en cours

  // Interruption vers RIRE avant la fin du fondu de 380 ms !
  player.show('speaking', 'rire');
  assert.equal(videoB.dataset.category, 'rire');
  assert.equal(videoA.style.opacity, '1'); // A reste visible dessous pendant chargement de B
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');
  assert.equal(player.getState().activeCategory, 'rire');
  assert.equal(videoA.__stats().hasSrc, false);

  // 3b) Transition vers TRISTESSE (fondu 380 ms) et enchaînement automatique sur `ended`
  player.show('speaking', 'tristesse');
  assert.equal(videoA.dataset.category, 'tristesse');
  const firstTristesseClip = videoA.dataset.clip;
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoB.style.opacity, '1'); // B reste opaque dessous pendant le fondu 380 ms
  assert.equal(videoA.style.opacity, '1');
  assert.equal(videoA.style.zIndex, '2');
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(player.getState().activeCategory, 'tristesse');
  assert.equal(videoB.__stats().hasSrc, false);

  videoA.dispatch('ended');
  assert.equal(videoB.dataset.category, 'tristesse');
  assert.notEqual(videoB.dataset.clip, firstTristesseClip);
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');
  assert.equal(player.getState().activeCategory, 'tristesse');
  assert.equal(videoA.__stats().hasSrc, false);

  // 3c) Transition vers SURPRISE (fondu 380 ms) et enchaînement automatique sur `ended`
  player.show('speaking', 'surprise');
  assert.equal(videoA.dataset.category, 'surprise');
  const firstSurpriseClip = videoA.dataset.clip;
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoB.style.opacity, '1'); // B reste opaque dessous pendant le fondu 380 ms
  assert.equal(videoA.style.opacity, '1');
  assert.equal(videoA.style.zIndex, '2');
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(player.getState().activeCategory, 'surprise');
  assert.equal(videoB.__stats().hasSrc, false);

  videoA.dispatch('ended');
  assert.equal(videoB.dataset.category, 'surprise');
  assert.notEqual(videoB.dataset.clip, firstSurpriseClip);
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');
  assert.equal(player.getState().activeCategory, 'surprise');
  assert.equal(videoA.__stats().hasSrc, false);

  // 3d) Transition vers COLERE / CONTRARIETE (fondu 380 ms) et alternance stricte sur `ended`
  player.show('speaking', 'colere');
  assert.equal(videoA.dataset.category, 'colere');
  const firstColereClip = videoA.dataset.clip;
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoB.style.opacity, '1'); // B reste opaque dessous pendant le fondu 380 ms
  assert.equal(videoA.style.opacity, '1');
  assert.equal(videoA.style.zIndex, '2');
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(player.getState().activeCategory, 'colere');
  assert.equal(videoB.__stats().hasSrc, false);

  videoA.dispatch('ended');
  assert.equal(videoB.dataset.category, 'colere');
  assert.notEqual(videoB.dataset.clip, firstColereClip);
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');
  assert.equal(player.getState().activeCategory, 'colere');
  assert.equal(videoA.__stats().hasSrc, false);

  // `contrariete` reste sur la même catégorie `colere` sans interrompre le clip en cours
  const activeColereClipBeforeContrariete = player.getState().activeClip;
  assert.equal(player.show('speaking', 'contrariete'), 'colere');
  assert.equal(player.getState().activeCategory, 'colere');
  assert.equal(player.getState().activeClip, activeColereClipBeforeContrariete);

  // 3e) Transition vers PEUR / INQUIETUDE (fondu 380 ms) et alternance stricte sur `ended`
  player.show('speaking', 'inquietude');
  assert.equal(videoA.dataset.category, 'peur');
  const firstPeurClip = videoA.dataset.clip;
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  assert.equal(videoB.style.opacity, '1'); // B reste opaque dessous pendant le fondu 380 ms
  assert.equal(videoA.style.opacity, '1');
  assert.equal(videoA.style.zIndex, '2');
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(player.getState().activeCategory, 'peur');
  assert.equal(videoB.__stats().hasSrc, false);

  videoA.dispatch('ended');
  assert.equal(videoB.dataset.category, 'peur');
  assert.notEqual(videoB.dataset.clip, firstPeurClip);
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');
  assert.equal(player.getState().activeCategory, 'peur');
  assert.equal(videoA.__stats().hasSrc, false);

  videoB.dispatch('ended');
  assert.equal(videoA.dataset.category, 'peur');
  assert.equal(videoA.dataset.clip, firstPeurClip); // alternance stricte 01 <-> 02
  videoA.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'a');
  assert.equal(player.getState().activeCategory, 'peur');
  assert.equal(videoB.__stats().hasSrc, false);

  // Reprise de `videoB` pour les assertions de cycle de vie suivantes (hidden / destroy)
  player.show('speaking', 'surprise');
  videoB.dispatch('loadeddata');
  await flushMicrotasks();
  timers.flushByDelay(380);
  assert.equal(player.getState().activeSlot, 'b');

  // 4) Passage en arrière-plan (document.hidden) puis reprise
  const pausesBefore = videoB.__stats().pauseCalls;
  player.setHidden(true);
  assert.equal(videoB.__stats().pauseCalls, pausesBefore + 1);
  const playsBefore = videoB.__stats().playCalls;
  player.setHidden(false);
  assert.equal(videoB.__stats().playCalls, playsBefore + 1);

  // 5) Fermeture complète -> libère les 2 décodeurs vidéo
  player.destroy();
  assert.equal(videoA.__stats().hasSrc, false);
  assert.equal(videoB.__stats().hasSrc, false);
  assert.equal(videoA.__stats().listenersCount, 0);
  assert.equal(videoB.__stats().listenersCount, 0);

  // 6) Repli JPEG automatique si play() échoue
  const errA = createFakeVideo();
  const errB = createFakeVideo();
  errA.__setPlayReject(new Error('NotAllowedError'));
  errB.__setPlayReject(new Error('NotAllowedError'));
  const errTimers = createFakeTimers();
  const errPlayer = EmotionVideos.createEmotionVideoPlayer({
    videoA: errA,
    videoB: errB,
    manifest: MANIFEST,
    setTimeout: errTimers.setTimeout,
    clearTimeout: errTimers.clearTimeout,
    onFallback: (reason) => { fallbackReason = reason; },
  });
  errPlayer.show('listening', 'neutre');
  for (let i = 0; i < 4; i += 1) {
    if (errA.__stats().hasSrc) errA.dispatch('loadeddata');
    if (errB.__stats().hasSrc) errB.dispatch('loadeddata');
    await flushMicrotasks();
  }
  assert.equal(errPlayer.isFailed(), true);
  assert.ok(fallbackReason);
  errPlayer.destroy();
});

test('Service Worker sw.js : aucune vidéo MP4 préchargée en install, cache dédié et réponses Range 206/416', async () => {
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_NAME = 'pauline-pwa-v68';"));
  assert.ok(swSrc.includes("const VIDEO_CACHE_NAME = 'pauline-emotion-videos-v2';"));
  assert.ok(swSrc.includes("'./pauline-emotion-videos.js'"));
  assert.ok(swSrc.includes("'./assets/emotion-videos/manifest.json'"));
  const appShellMatch = swSrc.match(/const APP_SHELL_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(appShellMatch, 'APP_SHELL_ASSETS introuvable');
  assert.ok(!appShellMatch[1].includes('.mp4'), 'Aucun fichier .mp4 ne doit être préchargé dans APP_SHELL_ASSETS');

  const swSandbox = {
    self: {
      location: { origin: 'https://pauline.local' },
      addEventListener() {},
      skipWaiting() {},
      clients: { claim() {}, matchAll: async () => [] },
    },
    caches: { open: async () => ({ match: async () => null, put: async () => {} }), keys: async () => [], delete: async () => true },
    fetch: async () => new Response('ok'),
    Response,
    Headers,
    URL,
    Blob,
    Set,
    AbortController,
    setTimeout,
    clearTimeout,
    console,
  };
  vm.createContext(swSandbox);
  vm.runInContext(swSrc, swSandbox, { filename: 'sw.js' });

  const sampleBytes = new Blob(['0123456789abcdefghijklmnopqrstuvwxyz'], { type: 'video/mp4' });
  const fullResp = new Response(sampleBytes, { status: 200, headers: { 'Content-Type': 'video/mp4' } });

  const r206 = await swSandbox.buildRangeVideoResponse(fullResp.clone(), 'bytes=0-9');
  assert.equal(r206.status, 206);
  assert.equal(r206.headers.get('Content-Range'), 'bytes 0-9/36');
  assert.equal(r206.headers.get('Content-Length'), '10');
  assert.equal(r206.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(await r206.text(), '0123456789');

  const rSuffix = await swSandbox.buildRangeVideoResponse(fullResp.clone(), 'bytes=-6');
  assert.equal(rSuffix.status, 206);
  assert.equal(rSuffix.headers.get('Content-Range'), 'bytes 30-35/36');
  assert.equal(await rSuffix.text(), 'uvwxyz');

  const r416 = await swSandbox.buildRangeVideoResponse(fullResp.clone(), 'bytes=999-1005');
  assert.equal(r416.status, 416);
  assert.equal(r416.headers.get('Content-Range'), 'bytes */36');

  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotion-videos/rire/rire-01.mp4'), true);
  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotion-videos/tristesse/tristesse-01.mp4'), true);
  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotion-videos/surprise/surprise-01.mp4'), true);
  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotion-videos/colere/colere-01.mp4'), true);
  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotion-videos/peur/peur-01.mp4'), true);
  assert.equal(swSandbox.isEmotionVideoAssetPath('/pwa/assets/emotions/rire.jpg'), false);
});

test('pauline-voice-mode.js avec ?video=1 désactive totalement avatar 2D, pilote ATTENTE/AMOUR/RIRE et libère à close()', () => {
  const voiceSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  assert.ok(htmlSrc.includes('id="voice-video-layer"'));
  assert.ok(htmlSrc.includes('id="voice-video-a"'));
  assert.ok(htmlSrc.includes('id="voice-video-b"'));
  assert.ok(htmlSrc.includes('<script src="pauline-emotion-videos.js" defer></script>'));

  const makeEl = (id) => {
    const attrs = new Map();
    const classes = new Set();
    return {
      id,
      style: {},
      dataset: {},
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force !== undefined ? Boolean(force) : !classes.has(c);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() {},
      removeEventListener() {},
      focus() {},
    };
  };

  const elements = {
    'voice-mode-btn': makeEl('voice-mode-btn'),
    'voice-mode-overlay': makeEl('voice-mode-overlay'),
    'voice-portrait-a': makeEl('voice-portrait-a'),
    'voice-portrait-b': makeEl('voice-portrait-b'),
    'voice-video-layer': makeEl('voice-video-layer'),
    'voice-video-a': createFakeVideo(),
    'voice-video-b': createFakeVideo(),
    'voice-avatar-mount': makeEl('voice-avatar-mount'),
    'voice-state-label': makeEl('voice-state-label'),
  };

  let avatarCreateCalls = 0;
  const docListeners = new Map();
  const sandbox = {
    window: {
      location: { search: '?video=1&avatar=1' },
      matchMedia: () => ({ matches: false }),
      PaulineEmotionVideos: EmotionVideos,
      PaulineAvatar: { createAvatarController() { avatarCreateCalls += 1; return {}; } },
      PaulineAvatarView: { createAvatarView() { avatarCreateCalls += 1; return {}; } },
    },
    document: {
      hidden: false,
      body: { classList: { add() {}, remove() {} } },
      getElementById: (id) => elements[id] || null,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = docListeners.get(type) || [];
        docListeners.set(type, list.filter((f) => f !== fn));
      },
    },
    URLSearchParams,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
  };
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(voiceSrc, sandbox, { filename: 'pauline-voice-mode.js' });

  const vmCtrl = sandbox.window.PaulineVoiceMode;
  vmCtrl.init({
    isOnline: () => false,
    hasApiKey: () => false,
    getCurrentEmotion: () => 'amour',
    getEmotionPhoto: () => 'assets/emotions/amour.jpg',
    getSpeechRecognitionCtor: () => null,
  });

  assert.equal(vmCtrl.__testHooks.isVideoFeatureEnabled('?video=1'), true);
  assert.equal(vmCtrl.__testHooks.isVideoFeatureEnabled(''), true);
  assert.equal(vmCtrl.__testHooks.isVideoFeatureEnabled('?video=0'), false);
  assert.equal(vmCtrl.__testHooks.isVideoFeatureEnabled('?avatar=1'), false);
  assert.equal(vmCtrl.__testHooks.isVideoFeatureEnabled('?video=1&avatar=1'), true);

  vmCtrl.open();
  const st = vmCtrl.getState();
  assert.equal(st.videoEnabled, true);
  assert.equal(st.videoMode, 'active');
  assert.equal(st.avatarEnabled, false);
  assert.equal(st.avatarMode, 'disabled');
  assert.equal(avatarCreateCalls, 0, 'L’avatar 2D ne doit jamais être créé en mode ?video=1');
  assert.equal(elements['voice-video-layer'].classList.contains('hidden'), false);
  assert.equal(vmCtrl.__testHooks.getEmotionVideoState().activeCategory || elements['voice-video-a'].dataset.category, 'attente');

  vmCtrl.close();
  assert.equal(vmCtrl.getState().videoMode, 'disabled');
  assert.equal(elements['voice-video-layer'].classList.contains('hidden'), true);
  assert.equal(elements['voice-video-a'].__stats().hasSrc, false);
  assert.equal(elements['voice-video-b'].__stats().hasSrc, false);
  assert.equal((docListeners.get('visibilitychange') || []).length, 0);
});
