(() => {
  'use strict';

  const VIDEO_ENGINE_BUILD_ID = 'p3-emotion-videos-20261227';
  const DEFAULT_BASE_PATH = './assets/emotion-videos/';
  const DEFAULT_TRANSITION_MS = 380;
  const DEFAULT_LOAD_TIMEOUT_MS = 6000;

  /**
   * Copie embarquée exacte de pwa/assets/emotion-videos/manifest.json.
   * Garantit un démarrage instantané et hors-ligne avant/sans réponse fetch.
   */
  const DEFAULT_MANIFEST = Object.freeze({
    version: 1,
    buildId: VIDEO_ENGINE_BUILD_ID,
    defaultCategory: 'attente',
    emotionToCategory: Object.freeze({
      amour: 'amour',
      tendresse: 'amour',
      rire: 'rire',
      tristesse: 'tristesse',
      surprise: 'surprise',
      colere: 'colere',
      contrariete: 'colere',
      inquietude: 'peur',
    }),
    categories: Object.freeze({
      attente: Object.freeze([
        'attente/attente-01.mp4',
        'attente/attente-02.mp4',
        'attente/attente-03.mp4',
      ]),
      amour: Object.freeze([
        'amour/amour-01.mp4',
        'amour/amour-02.mp4',
        'amour/amour-03.mp4',
        'amour/amour-04.mp4',
      ]),
      rire: Object.freeze([
        'rire/rire-01.mp4',
        'rire/rire-02.mp4',
        'rire/rire-03.mp4',
      ]),
      tristesse: Object.freeze([
        'tristesse/tristesse-01.mp4',
        'tristesse/tristesse-02.mp4',
        'tristesse/tristesse-03.mp4',
        'tristesse/tristesse-04.mp4',
      ]),
      surprise: Object.freeze([
        'surprise/surprise-01.mp4',
        'surprise/surprise-02.mp4',
        'surprise/surprise-03.mp4',
      ]),
      colere: Object.freeze([
        'colere/colere-01.mp4',
        'colere/colere-02.mp4',
      ]),
      peur: Object.freeze([
        'peur/peur-01.mp4',
        'peur/peur-02.mp4',
      ]),
    }),
  });

  function normalizeBasePath(raw) {
    const clean = typeof raw === 'string' && raw.trim() ? raw.trim() : DEFAULT_BASE_PATH;
    return clean.endsWith('/') ? clean : `${clean}/`;
  }

  function normalizeToken(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_-]/g, '')
      .trim();
  }

  function validateManifest(raw) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Manifeste vidéo invalide.');
    }
    const rawCats = raw.categories && typeof raw.categories === 'object' ? raw.categories : null;
    if (!rawCats) {
      throw new Error('Manifeste vidéo sans section `categories`.');
    }

    const categories = {};
    const catKeys = Object.keys(rawCats);
    for (let i = 0; i < catKeys.length; i += 1) {
      const catId = normalizeToken(catKeys[i]);
      if (!catId) continue;
      const list = Array.isArray(rawCats[catKeys[i]]) ? rawCats[catKeys[i]] : [];
      const validFiles = [];
      for (let j = 0; j < list.length; j += 1) {
        const entry = typeof list[j] === 'string' ? list[j].trim() : '';
        if (!entry || entry.includes('..') || /^https?:/i.test(entry)) continue;
        validFiles.push(entry.replace(/^\/+/, ''));
      }
      if (validFiles.length > 0) {
        categories[catId] = validFiles;
      }
    }

    const availableCategories = Object.keys(categories);
    if (availableCategories.length === 0) {
      throw new Error('Manifeste vidéo sans aucun clip exploitable.');
    }

    const requestedDefault = normalizeToken(raw.defaultCategory || 'attente');
    const defaultCategory = Object.prototype.hasOwnProperty.call(categories, requestedDefault)
      ? requestedDefault
      : availableCategories[0];

    const emotionToCategory = {};
    if (raw.emotionToCategory && typeof raw.emotionToCategory === 'object') {
      const emoKeys = Object.keys(raw.emotionToCategory);
      for (let i = 0; i < emoKeys.length; i += 1) {
        const emoKey = normalizeToken(emoKeys[i]);
        const targetCat = normalizeToken(raw.emotionToCategory[emoKeys[i]]);
        if (emoKey && targetCat && Object.prototype.hasOwnProperty.call(categories, targetCat)) {
          emotionToCategory[emoKey] = targetCat;
        }
      }
    }

    return {
      version: Number(raw.version) || 1,
      buildId: typeof raw.buildId === 'string' ? raw.buildId : VIDEO_ENGINE_BUILD_ID,
      defaultCategory,
      emotionToCategory,
      categories,
    };
  }

  /**
   * Résout la catégorie vidéo active selon la phase d'appel et l'émotion de Pauline.
   * - connecting / listening / thinking / error / inactive -> defaultCategory ('attente')
   * - speaking -> emotionToCategory[emotion] || defaultCategory
   */
  function resolveCategory(phase, rawEmotion, manifest = DEFAULT_MANIFEST) {
    const valid = manifest && manifest.categories ? manifest : DEFAULT_MANIFEST;
    const defaultCat = valid.defaultCategory || 'attente';
    const normPhase = normalizeToken(phase || 'listening');

    if (normPhase !== 'speaking') {
      return defaultCat;
    }

    const ctx =
      typeof window !== 'undefined' && window.PaulineContext ? window.PaulineContext : null;
    const normalizedEmotion =
      ctx && typeof ctx.normalizePaulineEmotion === 'function'
        ? normalizeToken(ctx.normalizePaulineEmotion(rawEmotion, 'neutre'))
        : normalizeToken(rawEmotion || 'neutre');

    if (
      normalizedEmotion &&
      valid.emotionToCategory &&
      Object.prototype.hasOwnProperty.call(valid.emotionToCategory, normalizedEmotion)
    ) {
      const mapped = valid.emotionToCategory[normalizedEmotion];
      if (valid.categories && Object.prototype.hasOwnProperty.call(valid.categories, mapped)) {
        return mapped;
      }
    }

    return defaultCat;
  }

  /**
   * Mélange de Fisher-Yates.
   */
  function shuffleArray(items, rngFn) {
    const out = items.slice();
    const rand = typeof rngFn === 'function' ? rngFn : Math.random;
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  /**
   * Sélecteur aléatoire sans répétition (shuffle-bag) indépendant par catégorie :
   * - Parcourt toute la catégorie avant de recommencer un cycle.
   * - Garantit de ne jamais rejouer deux fois de suite le même clip (si >= 2 clips),
   *   y compris à la frontière entre deux cycles.
   * - Supporte une catégorie à 1 seul clip.
   */
  function createShuffleBagSelector(categoriesMap, rngFn = Math.random) {
    const categories = {};
    const bags = {};
    const lastPlayed = {};
    const recentHistory = {};
    const rand = typeof rngFn === 'function' ? rngFn : Math.random;

    function loadCategories(src) {
      if (!src || typeof src !== 'object') return;
      const keys = Object.keys(src);
      for (let i = 0; i < keys.length; i += 1) {
        const key = keys[i];
        const list = Array.isArray(src[key]) ? src[key].filter(Boolean) : [];
        if (list.length > 0) {
          categories[key] = list.slice();
          bags[key] = [];
          if (!(key in lastPlayed)) lastPlayed[key] = null;
          if (!recentHistory[key]) recentHistory[key] = [];
        }
      }
    }

    loadCategories(categoriesMap);

    function refillBag(category) {
      const pool = categories[category];
      if (!pool || pool.length === 0) return [];
      const fresh = shuffleArray(pool, rand);
      const last = lastPlayed[category];

      if (fresh.length >= 2 && last && fresh[0] === last) {
        // Évite toute répétition immédiate à la frontière d'un nouveau cycle
        const swapIdx = 1 + Math.floor(rand() * (fresh.length - 1));
        const tmp = fresh[0];
        fresh[0] = fresh[swapIdx];
        fresh[swapIdx] = tmp;
      }

      bags[category] = fresh;
      return fresh;
    }

    function pickNext(category, excludeClip = null) {
      const pool = categories[category];
      if (!pool || pool.length === 0) return null;
      if (pool.length === 1) {
        lastPlayed[category] = pool[0];
        recentHistory[category] = [pool[0]];
        return pool[0];
      }

      if (!bags[category] || bags[category].length === 0) {
        refillBag(category);
      }

      let bag = bags[category];
      const forbidden = excludeClip || lastPlayed[category];
      let chosenIdx = 0;

      if (forbidden && bag[0] === forbidden) {
        const altIdx = bag.findIndex((item) => item !== forbidden);
        if (altIdx > 0) {
          chosenIdx = altIdx;
        } else {
          bag = refillBag(category);
          const altAfterRefill = bag.findIndex((item) => item !== forbidden);
          chosenIdx = altAfterRefill >= 0 ? altAfterRefill : 0;
        }
      }

      const [chosen] = bag.splice(chosenIdx, 1);
      lastPlayed[category] = chosen;
      const hist = recentHistory[category] || [];
      hist.push(chosen);
      const maxHist = Math.max(2, pool.length - 1);
      while (hist.length > maxHist) hist.shift();
      recentHistory[category] = hist;
      return chosen;
    }

    function reset(onlyCategory = null) {
      if (onlyCategory) {
        if (bags[onlyCategory]) bags[onlyCategory] = [];
        lastPlayed[onlyCategory] = null;
        recentHistory[onlyCategory] = [];
        return;
      }
      const keys = Object.keys(categories);
      for (let i = 0; i < keys.length; i += 1) {
        bags[keys[i]] = [];
        lastPlayed[keys[i]] = null;
        recentHistory[keys[i]] = [];
      }
    }

    function updateCategories(nextCategories) {
      const keys = Object.keys(categories);
      for (let i = 0; i < keys.length; i += 1) {
        delete categories[keys[i]];
        delete bags[keys[i]];
      }
      loadCategories(nextCategories);
    }

    return {
      pickNext,
      reset,
      updateCategories,
      getCategories: () => Object.keys(categories),
      getClipCount: (cat) => (categories[cat] ? categories[cat].length : 0),
      getLastPlayed: (cat) => lastPlayed[cat] || null,
      getRemainingInCycle: (cat) => (bags[cat] ? bags[cat].length : 0),
    };
  }

  function applySafeVideoAttributes(videoEl) {
    if (!videoEl) return;
    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.playsInline = true;
    videoEl.loop = false; // `ended` enchaîne automatiquement un autre clip aléatoire de la même catégorie
    videoEl.volume = 0;
    if (typeof videoEl.setAttribute === 'function') {
      videoEl.setAttribute('muted', '');
      videoEl.setAttribute('playsinline', '');
      videoEl.setAttribute('webkit-playsinline', '');
      videoEl.setAttribute('disableRemotePlayback', '');
      videoEl.setAttribute('aria-hidden', 'true');
    }
  }

  function releaseVideoElement(videoEl) {
    if (!videoEl) return;
    try {
      if (typeof videoEl.pause === 'function') {
        videoEl.pause();
      }
    } catch {
      // Ignore pause errors during cleanup
    }
    try {
      if (typeof videoEl.removeAttribute === 'function') {
        videoEl.removeAttribute('src');
      } else {
        videoEl.src = '';
      }
    } catch {
      // Ignore attribute cleanup errors
    }
    try {
      if (typeof videoEl.load === 'function') {
        videoEl.load();
      }
    } catch {
      // Ignore load errors during cleanup
    }
    if (videoEl.classList && typeof videoEl.classList.remove === 'function') {
      videoEl.classList.remove('active');
    }
    if (videoEl.style) {
      videoEl.style.zIndex = '';
      videoEl.style.opacity = '';
    }
    if (videoEl.dataset) {
      delete videoEl.dataset.category;
      delete videoEl.dataset.clip;
    }
  }

  async function loadVideoManifest(manifestUrl = `${DEFAULT_BASE_PATH}manifest.json`, fetchFn = null) {
    const f = typeof fetchFn === 'function' ? fetchFn : typeof fetch === 'function' ? fetch : null;
    if (!f) return validateManifest(DEFAULT_MANIFEST);
    try {
      const res = await f(manifestUrl, { credentials: 'same-origin' });
      if (!res || !res.ok) return validateManifest(DEFAULT_MANIFEST);
      const data = await res.json();
      return validateManifest(data);
    } catch {
      return validateManifest(DEFAULT_MANIFEST);
    }
  }

  /**
   * Moteur vidéo émotionnel à double tampon <video> réutilisables (A/B) :
   * - Maximum 2 décodeurs vidéo H.264 actifs.
   * - Fondu enchaîné immédiat (350–400 ms) sans écran noir ni attente de fin du clip précédent.
   * - Enchaînement automatique sur `ended` vers un autre clip aléatoire de la même catégorie.
   * - Libération stricte de l'ancien décodeur après transition, pause sur document.hidden,
   *   et nettoyage intégral à la fermeture de l'appel.
   */
  function createEmotionVideoPlayer(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const videoA = opts.videoA;
    const videoB = opts.videoB;
    if (!videoA || !videoB) {
      throw new Error('createEmotionVideoPlayer requiert deux éléments vidéo (`videoA`, `videoB`).');
    }

    const basePath = normalizeBasePath(opts.basePath);
    const transitionMs =
      typeof opts.transitionMs === 'number' && Number.isFinite(opts.transitionMs)
        ? Math.max(0, Math.min(800, Math.round(opts.transitionMs)))
        : DEFAULT_TRANSITION_MS;
    const loadTimeoutMs =
      typeof opts.loadTimeoutMs === 'number' && Number.isFinite(opts.loadTimeoutMs)
        ? Math.max(500, opts.loadTimeoutMs)
        : DEFAULT_LOAD_TIMEOUT_MS;
    const onFallback = typeof opts.onFallback === 'function' ? opts.onFallback : null;
    const onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    const setTimer = typeof opts.setTimeout === 'function' ? opts.setTimeout : setTimeout;
    const clearTimer = typeof opts.clearTimeout === 'function' ? opts.clearTimeout : clearTimeout;

    let manifest = validateManifest(opts.manifest || DEFAULT_MANIFEST);
    const selector = createShuffleBagSelector(manifest.categories, opts.random || Math.random);

    applySafeVideoAttributes(videoA);
    applySafeVideoAttributes(videoB);

    let activeSlot = null; // 'a' | 'b' | null (slot actuellement affiché)
    let loadingSlot = null; // 'a' | 'b' | null (slot en cours de préparation)
    let activeCategory = null;
    let activeClip = null;
    let currentPhase = 'inactive';
    let currentEmotion = 'neutre';
    let hidden = false;
    let running = false;
    let failed = false;
    let destroyed = false;
    let swapSeq = 0;
    let fadeTimerId = null;
    let loadTimerId = null;
    let pendingCleanup = null;
    let consecutiveErrors = 0;

    function getEl(slot) {
      return slot === 'a' ? videoA : slot === 'b' ? videoB : null;
    }

    function otherSlot(slot) {
      return slot === 'a' ? 'b' : 'a';
    }

    function clearPendingTimers() {
      if (fadeTimerId !== null) {
        clearTimer(fadeTimerId);
        fadeTimerId = null;
      }
      if (loadTimerId !== null) {
        clearTimer(loadTimerId);
        loadTimerId = null;
      }
    }

    function cancelPendingLoadListeners() {
      if (typeof pendingCleanup === 'function') {
        const fn = pendingCleanup;
        pendingCleanup = null;
        fn();
      }
    }

    function emitState() {
      if (!onStateChange) return;
      try {
        onStateChange(getState());
      } catch {
        // Ne jamais casser la lecture vidéo sur une erreur d'écouteur externe
      }
    }

    function triggerFallback(reason) {
      if (failed || destroyed) return;
      failed = true;
      stop();
      if (onFallback) {
        try {
          onFallback(String(reason || 'video_error'));
        } catch {
          // Ignore callback error
        }
      }
    }

    function finalizeSlotSwap(newSlot, oldSlot, category, clip) {
      const nextEl = getEl(newSlot);
      const prevEl = getEl(oldSlot);

      activeSlot = newSlot;
      loadingSlot = null;
      activeCategory = category;
      activeClip = clip;
      consecutiveErrors = 0;

      if (nextEl && nextEl.style) {
        nextEl.style.zIndex = '1';
      }
      if (prevEl && prevEl !== nextEl) {
        releaseVideoElement(prevEl);
      }
      emitState();
    }

    function startCrossfade(mySeq, nextSlot, prevSlot, category, clip) {
      if (destroyed || failed || swapSeq !== mySeq) return;

      const nextEl = getEl(nextSlot);
      const prevEl = getEl(prevSlot);
      if (!nextEl) return;

      // Garantit zéro écran noir : l'ancien clip reste pleinement opaque dessous pendant que le nouveau apparaît
      if (prevEl && prevEl !== nextEl) {
        if (prevEl.style) {
          prevEl.style.zIndex = '1';
          prevEl.style.opacity = '1';
        }
      }
      if (nextEl.style) {
        nextEl.style.zIndex = '2';
      }
      if (nextEl.classList && typeof nextEl.classList.add === 'function') {
        nextEl.classList.add('active');
      }

      if (transitionMs <= 0 || !prevEl || prevEl === nextEl) {
        if (nextEl.style) nextEl.style.opacity = '1';
        finalizeSlotSwap(nextSlot, prevEl !== nextEl ? prevSlot : null, category, clip);
        return;
      }

      if (nextEl.style) nextEl.style.opacity = '1';
      activeSlot = nextSlot;
      loadingSlot = null;
      activeCategory = category;
      activeClip = clip;
      emitState();

      if (fadeTimerId !== null) {
        clearTimer(fadeTimerId);
      }
      fadeTimerId = setTimer(() => {
        fadeTimerId = null;
        if (destroyed || swapSeq !== mySeq) return;
        finalizeSlotSwap(nextSlot, prevSlot, category, clip);
      }, transitionMs);
    }

    function playClipInInactiveSlot(category, optionsInner = {}) {
      if (destroyed || failed || hidden || !running) return false;
      const forceNew = Boolean(optionsInner.forceNew);
      const excludeClip = optionsInner.excludeClip || null;
      const retryCount = Number(optionsInner.retryCount) || 0;

      if (!forceNew && activeCategory === category && (activeSlot || loadingSlot)) {
        return false;
      }

      const clip = selector.pickNext(category, excludeClip);
      if (!clip) {
        triggerFallback(`empty_category:${category}`);
        return false;
      }

      const mySeq = (swapSeq += 1);
      cancelPendingLoadListeners();
      if (loadTimerId !== null) {
        clearTimer(loadTimerId);
        loadTimerId = null;
      }

      // En cas d'interruption rapide pendant un fondu, le slot actuellement visible reste intact dessous
      // et tout chargement précédent abandonné est proprement libéré.
      if (fadeTimerId !== null) {
        clearTimer(fadeTimerId);
        fadeTimerId = null;
      }

      const prevSlot = activeSlot;
      const nextSlot = prevSlot ? otherSlot(prevSlot) : 'a';
      const nextEl = getEl(nextSlot);
      const prevEl = getEl(prevSlot);

      // Si le slot de chargement était le même que nextSlot, il est proprement réinitialisé
      releaseVideoElement(nextEl);
      applySafeVideoAttributes(nextEl);

      if (prevEl && prevEl.style) {
        prevEl.style.zIndex = '1';
        prevEl.style.opacity = '1';
      }

      loadingSlot = nextSlot;
      const targetSrc = `${basePath}${clip}`;
      if (nextEl.dataset) {
        nextEl.dataset.category = category;
        nextEl.dataset.clip = clip;
      }
      if (nextEl.style) {
        nextEl.style.zIndex = '2';
        nextEl.style.opacity = '0';
      }

      let loadReady = false;
      let failureHandled = false;

      const handleLoadFailure = (reason) => {
        if (failureHandled || destroyed || swapSeq !== mySeq) return;
        failureHandled = true;
        loadReady = true;
        cancelPendingLoadListeners();
        if (loadTimerId !== null) {
          clearTimer(loadTimerId);
          loadTimerId = null;
        }
        loadingSlot = null;
        releaseVideoElement(nextEl);
        consecutiveErrors += 1;

        const maxRetries = Math.min(2, selector.getClipCount(category) - 1);
        if (retryCount < maxRetries && consecutiveErrors <= 2) {
          playClipInInactiveSlot(category, {
            forceNew: true,
            excludeClip: clip,
            retryCount: retryCount + 1,
          });
          return;
        }
        triggerFallback(reason || 'video_load_error');
      };

      const startPlaybackAndCrossfade = () => {
        if (loadReady || failureHandled || destroyed || swapSeq !== mySeq) return;
        loadReady = true;
        cancelPendingLoadListeners();
        if (loadTimerId !== null) {
          clearTimer(loadTimerId);
          loadTimerId = null;
        }

        const reveal = () => {
          if (failureHandled || destroyed || failed || hidden || swapSeq !== mySeq) return;
          if (typeof nextEl.requestVideoFrameCallback === 'function') {
            let framed = false;
            const guardTimer = setTimer(() => {
              if (!framed) {
                framed = true;
                startCrossfade(mySeq, nextSlot, prevSlot, category, clip);
              }
            }, 90);
            nextEl.requestVideoFrameCallback(() => {
              if (framed) return;
              framed = true;
              clearTimer(guardTimer);
              startCrossfade(mySeq, nextSlot, prevSlot, category, clip);
            });
          } else {
            startCrossfade(mySeq, nextSlot, prevSlot, category, clip);
          }
        };

        try {
          nextEl.muted = true;
          const playPromise =
            typeof nextEl.play === 'function' ? nextEl.play() : Promise.resolve();
          if (playPromise && typeof playPromise.then === 'function') {
            playPromise
              .then(() => {
                if (failureHandled || destroyed || hidden || swapSeq !== mySeq) return;
                reveal();
              })
              .catch((err) => {
                handleLoadFailure((err && err.name) || 'video_play_rejected');
              });
          } else {
            reveal();
          }
        } catch (err) {
          handleLoadFailure((err && err.message) || 'video_play_error');
        }
      };

      const onReady = () => startPlaybackAndCrossfade();
      const onError = () => handleLoadFailure(`video_decode_error:${clip}`);

      if (typeof nextEl.addEventListener === 'function') {
        nextEl.addEventListener('loadeddata', onReady, { once: true });
        nextEl.addEventListener('canplay', onReady, { once: true });
        nextEl.addEventListener('error', onError, { once: true });
        pendingCleanup = () => {
          nextEl.removeEventListener('loadeddata', onReady);
          nextEl.removeEventListener('canplay', onReady);
          nextEl.removeEventListener('error', onError);
        };
      }

      loadTimerId = setTimer(() => {
        loadTimerId = null;
        handleLoadFailure(`video_timeout:${clip}`);
      }, loadTimeoutMs);

      nextEl.preload = 'auto';
      nextEl.src = targetSrc;
      try {
        if (typeof nextEl.load === 'function') {
          nextEl.load();
        }
      } catch (err) {
        handleLoadFailure((err && err.message) || 'video_load_throw');
        return false;
      }

      if (nextEl.readyState >= 2) {
        startPlaybackAndCrossfade();
      }
      return true;
    }

    function makeEndedHandler(slot) {
      return () => {
        if (destroyed || failed || hidden || !running) return;
        if (activeSlot !== slot) return;
        const cat = activeCategory || manifest.defaultCategory;
        playClipInInactiveSlot(cat, { forceNew: true, excludeClip: activeClip });
      };
    }

    const onEndedA = makeEndedHandler('a');
    const onEndedB = makeEndedHandler('b');
    if (typeof videoA.addEventListener === 'function') {
      videoA.addEventListener('ended', onEndedA);
    }
    if (typeof videoB.addEventListener === 'function') {
      videoB.addEventListener('ended', onEndedB);
    }

    function show(phase, rawEmotion) {
      if (destroyed || failed) return null;
      currentPhase = typeof phase === 'string' && phase ? phase : 'listening';
      if (rawEmotion !== undefined) {
        currentEmotion = String(rawEmotion || 'neutre');
      }
      running = true;

      const targetCategory = resolveCategory(currentPhase, currentEmotion, manifest);
      if (hidden) {
        activeCategory = targetCategory;
        return targetCategory;
      }

      if (targetCategory !== activeCategory || (!activeSlot && !loadingSlot)) {
        playClipInInactiveSlot(targetCategory, { forceNew: targetCategory !== activeCategory });
      }
      return targetCategory;
    }

    function setHidden(isHidden) {
      const nextHidden = Boolean(isHidden);
      if (nextHidden === hidden || destroyed) return;
      hidden = nextHidden;

      if (hidden) {
        swapSeq += 1;
        cancelPendingLoadListeners();
        clearPendingTimers();
        loadingSlot = null;
        try {
          if (typeof videoA.pause === 'function') videoA.pause();
          if (typeof videoB.pause === 'function') videoB.pause();
        } catch {
          // Ignore pause errors
        }
        emitState();
      } else if (running && !failed) {
        const targetCategory = resolveCategory(currentPhase, currentEmotion, manifest);
        const curEl = getEl(activeSlot);
        if (curEl && activeCategory === targetCategory && curEl.getAttribute && curEl.getAttribute('src')) {
          try {
            const p = typeof curEl.play === 'function' ? curEl.play() : null;
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                playClipInInactiveSlot(targetCategory, { forceNew: true });
              });
            }
          } catch {
            playClipInInactiveSlot(targetCategory, { forceNew: true });
          }
        } else {
          playClipInInactiveSlot(targetCategory, { forceNew: true });
        }
      }
    }

    function setManifest(nextManifest) {
      if (destroyed) return manifest;
      const validated = validateManifest(nextManifest);
      manifest = validated;
      selector.updateCategories(manifest.categories);
      return manifest;
    }

    function resetFailure() {
      failed = false;
      consecutiveErrors = 0;
    }

    function stop() {
      running = false;
      swapSeq += 1;
      cancelPendingLoadListeners();
      clearPendingTimers();
      loadingSlot = null;
      activeSlot = null;
      activeCategory = null;
      activeClip = null;
      releaseVideoElement(videoA);
      releaseVideoElement(videoB);
      emitState();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      if (typeof videoA.removeEventListener === 'function') {
        videoA.removeEventListener('ended', onEndedA);
      }
      if (typeof videoB.removeEventListener === 'function') {
        videoB.removeEventListener('ended', onEndedB);
      }
    }

    function getState() {
      return {
        buildId: VIDEO_ENGINE_BUILD_ID,
        running,
        hidden,
        failed,
        destroyed,
        activeSlot,
        loadingSlot,
        activeCategory,
        activeClip,
        phase: currentPhase,
        emotion: currentEmotion,
        transitionMs,
        categories: selector.getCategories(),
      };
    }

    return {
      buildId: VIDEO_ENGINE_BUILD_ID,
      show,
      setHidden,
      setManifest,
      resetFailure,
      stop,
      destroy,
      getState,
      getManifest: () => manifest,
      isFailed: () => failed,
      isDestroyed: () => destroyed,
    };
  }

  const exported = {
    VIDEO_ENGINE_BUILD_ID,
    DEFAULT_BASE_PATH,
    DEFAULT_TRANSITION_MS,
    DEFAULT_MANIFEST,
    validateManifest,
    resolveCategory,
    createShuffleBagSelector,
    loadVideoManifest,
    createEmotionVideoPlayer,
  };

  if (typeof window !== 'undefined') {
    window.PaulineEmotionVideos = exported;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.PaulineEmotionVideos = exported;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})();
