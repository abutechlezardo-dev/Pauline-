(() => {
  'use strict';

  const VIEW_BUILD_ID = 'p5b-avatar-view-20261221';
  const STYLE_ELEMENT_ID = 'pauline-avatar-view-styles';
  const DEFAULT_BASE_PATH = './assets/avatar/';

  const REQUIRED_LAYER_IDS = Object.freeze([
    'base',
    'eyes-half',
    'eyes-closed',
    'mouth-closed',
    'mouth-half',
    'mouth-open',
  ]);

  const OPTIONAL_VISEME_LAYER_IDS = Object.freeze([
    'mouth-mbp',
    'mouth-fv',
    'mouth-ee',
    'mouth-oo',
    'mouth-ldtn',
  ]);

  const ALL_MOUTH_LAYER_IDS = Object.freeze([
    'mouth-closed',
    'mouth-half',
    'mouth-open',
    ...OPTIONAL_VISEME_LAYER_IDS,
  ]);

  const VISEME_TO_LAYER_ID = Object.freeze({
    rest: 'mouth-closed',
    closed: 'mouth-mbp',
    fv: 'mouth-fv',
    open: 'mouth-open',
    ee: 'mouth-ee',
    oo: 'mouth-oo',
    mid: 'mouth-half',
    ldtn: 'mouth-ldtn',
  });

  const VISEME_CORE_FALLBACK = Object.freeze({
    rest: 'mouth-closed',
    closed: 'mouth-closed',
    fv: 'mouth-half',
    open: 'mouth-open',
    ee: 'mouth-half',
    oo: 'mouth-open',
    mid: 'mouth-half',
    ldtn: 'mouth-half',
  });

  const MANUAL_EYE_MODES = Object.freeze(['auto', 'open', 'half', 'closed']);
  const MANUAL_MOUTH_MODES = Object.freeze(['auto', 'closed', 'half', 'open']);

  /**
   * Copie embarquée exacte de pwa/assets/avatar/layers.json (Phase 5A-3).
   * Garantit le fonctionnement hors-ligne et sous file:// sans requête réseau.
   */
  const DEFAULT_MANIFEST = Object.freeze({
    version: 2,
    buildId: 'p5a-avatar-20261221',
    canvas: Object.freeze({ width: 1024, height: 1024 }),
    pivots: Object.freeze({
      rootBreath: Object.freeze({ x: 512, y: 1024, cssOrigin: '50% 100%' }),
      headGroup: Object.freeze({ x: 512, y: 650, cssOrigin: '50% 63.5%' }),
      eyeCenterLeft: Object.freeze({ x: 461, y: 358 }),
      eyeCenterRight: Object.freeze({ x: 601, y: 365 }),
      mouthCenter: Object.freeze({ x: 520, y: 520 }),
    }),
    layers: Object.freeze([
      Object.freeze({
        id: 'base',
        file: 'base-pauline.webp',
        format: 'webp',
        hasAlpha: true,
        width: 1024,
        height: 1024,
        x: 0,
        y: 0,
        percentRect: Object.freeze({ left: 0, top: 0, width: 100, height: 100 }),
        anchor: Object.freeze({ x: 512, y: 512 }),
        bytes: 139334,
      }),
      Object.freeze({
        id: 'eyes-half',
        file: 'eyes-half.png',
        format: 'png',
        hasAlpha: true,
        width: 266,
        height: 88,
        x: 390,
        y: 318,
        percentRect: Object.freeze({
          left: 38.0859,
          top: 31.0547,
          width: 25.9766,
          height: 8.5938,
        }),
        anchor: Object.freeze({ x: 133, y: 44 }),
        bytes: 47507,
      }),
      Object.freeze({
        id: 'eyes-closed',
        file: 'eyes-closed.png',
        format: 'png',
        hasAlpha: true,
        width: 266,
        height: 88,
        x: 390,
        y: 318,
        percentRect: Object.freeze({
          left: 38.0859,
          top: 31.0547,
          width: 25.9766,
          height: 8.5938,
        }),
        anchor: Object.freeze({ x: 133, y: 44 }),
        bytes: 44369,
      }),
      Object.freeze({
        id: 'mouth-closed',
        file: 'mouth-closed.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 29115,
      }),
      Object.freeze({
        id: 'mouth-half',
        file: 'mouth-half.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 36431,
      }),
      Object.freeze({
        id: 'mouth-open',
        file: 'mouth-open.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 37332,
      }),
      Object.freeze({
        id: 'mouth-mbp',
        file: 'mouth-mbp.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 31126,
      }),
      Object.freeze({
        id: 'mouth-fv',
        file: 'mouth-fv.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 31882,
      }),
      Object.freeze({
        id: 'mouth-ee',
        file: 'mouth-ee.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 31698,
      }),
      Object.freeze({
        id: 'mouth-oo',
        file: 'mouth-oo.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 32198,
      }),
      Object.freeze({
        id: 'mouth-ldtn',
        file: 'mouth-ldtn.png',
        format: 'png',
        hasAlpha: true,
        width: 188,
        height: 114,
        x: 426,
        y: 468,
        percentRect: Object.freeze({
          left: 41.6016,
          top: 45.7031,
          width: 18.3594,
          height: 11.1328,
        }),
        anchor: Object.freeze({ x: 94, y: 57 }),
        bytes: 34855,
      }),
    ]),
    runtimeTotalBytes: 495847,
  });

  const DEFAULT_VIEW_OPTIONS = Object.freeze({
    basePath: DEFAULT_BASE_PATH,
    motionScale: 1.0,
    tiltScale: 0.65,
    maxTiltDeg: 2.2,
    mouthTransitionMs: 130,
    pauseWhenHidden: true,
  });

  const MOUTH_FADE_Z_FROM = '12';
  const MOUTH_FADE_Z_TO = '13';

  const BASE_CSS = `
.pav-root {
  position: relative;
  width: 100%;
  max-width: 100%;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  contain: layout style paint;
}
.pav-stage {
  position: relative;
  width: 100%;
  height: 100%;
  transform-origin: 50% 100%;
  transform: translate3d(0px, 0px, 0px) scale(1);
}
.pav-head-group {
  position: absolute;
  inset: 0;
  transform-origin: 50% 63.5%;
  transform: translate3d(0px, 0px, 0px) rotate(0deg);
}
.pav-root[data-running="true"][data-reduced-motion="false"] .pav-stage,
.pav-root[data-running="true"][data-reduced-motion="false"] .pav-head-group {
  will-change: transform;
}
.pav-layer {
  position: absolute;
  display: block;
  margin: 0;
  padding: 0;
  border: 0;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  image-rendering: auto;
}
.pav-base {
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  opacity: 1;
  z-index: 1;
}
.pav-eyes-half {
  opacity: 0;
  z-index: 2;
}
.pav-eyes-closed {
  opacity: 0;
  z-index: 3;
}
.pav-mouth-closed {
  opacity: 1;
  z-index: 4;
}
.pav-mouth-half {
  opacity: 0;
  z-index: 5;
}
.pav-mouth-open {
  opacity: 0;
  z-index: 6;
}
.pav-mouth-mbp {
  opacity: 0;
  z-index: 7;
}
.pav-mouth-fv {
  opacity: 0;
  z-index: 8;
}
.pav-mouth-ee {
  opacity: 0;
  z-index: 9;
}
.pav-mouth-oo {
  opacity: 0;
  z-index: 10;
}
.pav-mouth-ldtn {
  opacity: 0;
  z-index: 11;
}
.pav-root[data-reduced-motion="false"] .pav-mouth-layer {
  /* Fondu croisé piloté par JS à ordre Z dynamique (aucune double transition CSS ni empilement) */
  transition: none;
}
.pav-root[data-reduced-motion="true"] .pav-mouth-layer {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .pav-stage,
  .pav-head-group {
    transform: none !important;
    will-change: auto !important;
  }
  .pav-mouth-layer {
    transition: none !important;
  }
}
`;

  function isFiniteNumber(val) {
    return typeof val === 'number' && Number.isFinite(val);
  }

  function clamp(val, min, max) {
    if (!isFiniteNumber(val)) return min;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function round4(val) {
    return Math.round(val * 10000) / 10000;
  }

  function round3(val) {
    return Math.round(val * 1000) / 1000;
  }

  function normalizeBasePath(path) {
    if (typeof path !== 'string' || !path.trim()) return DEFAULT_BASE_PATH;
    const trimmed = path.trim();
    return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  }

  function computeLayerPercentRect(layer, canvas) {
    const cw = canvas && isFiniteNumber(canvas.width) && canvas.width > 0 ? canvas.width : 1024;
    const ch = canvas && isFiniteNumber(canvas.height) && canvas.height > 0 ? canvas.height : 1024;
    if (
      layer.percentRect &&
      isFiniteNumber(layer.percentRect.left) &&
      isFiniteNumber(layer.percentRect.top) &&
      isFiniteNumber(layer.percentRect.width) &&
      isFiniteNumber(layer.percentRect.height)
    ) {
      return {
        left: layer.percentRect.left,
        top: layer.percentRect.top,
        width: layer.percentRect.width,
        height: layer.percentRect.height,
      };
    }
    return {
      left: round4((layer.x / cw) * 100),
      top: round4((layer.y / ch) * 100),
      width: round4((layer.width / cw) * 100),
      height: round4((layer.height / ch) * 100),
    };
  }

  function validateManifest(manifest) {
    if (!manifest || typeof manifest !== 'object') {
      throw new Error('Manifeste avatar invalide : objet attendu.');
    }
    if (
      !manifest.canvas ||
      !isFiniteNumber(manifest.canvas.width) ||
      !isFiniteNumber(manifest.canvas.height) ||
      manifest.canvas.width <= 0 ||
      manifest.canvas.height <= 0
    ) {
      throw new Error('Manifeste avatar invalide : dimensions du canevas manquantes.');
    }
    if (!Array.isArray(manifest.layers) || manifest.layers.length === 0) {
      throw new Error('Manifeste avatar invalide : liste des calques vide.');
    }

    const byId = {};
    for (let i = 0; i < manifest.layers.length; i += 1) {
      const layer = manifest.layers[i];
      if (!layer || typeof layer.id !== 'string' || typeof layer.file !== 'string') {
        throw new Error(`Manifeste avatar invalide : entrée de calque #${i}.`);
      }
      if (
        !isFiniteNumber(layer.width) ||
        !isFiniteNumber(layer.height) ||
        layer.width <= 0 ||
        layer.height <= 0 ||
        !isFiniteNumber(layer.x) ||
        !isFiniteNumber(layer.y)
      ) {
        throw new Error(`Manifeste avatar invalide : géométrie du calque "${layer.id}".`);
      }
      byId[layer.id] = layer;
    }

    for (let i = 0; i < REQUIRED_LAYER_IDS.length; i += 1) {
      const reqId = REQUIRED_LAYER_IDS[i];
      if (!byId[reqId]) {
        throw new Error(`Manifeste avatar invalide : calque requis "${reqId}" manquant.`);
      }
    }

    return {
      canvas: {
        width: manifest.canvas.width,
        height: manifest.canvas.height,
      },
      pivots: manifest.pivots || DEFAULT_MANIFEST.pivots,
      byId,
    };
  }

  /**
   * Calcule les opacités des deux calques de paupières sans transparence
   * parasite de l'iris ouvert pendant la transition mi-clos -> fermé.
   */
  function computeEyeOpacities(closureRaw) {
    const closure = clamp(closureRaw, 0, 1);
    if (closure <= 0.001) {
      return { half: 0, closed: 0, label: 'open' };
    }
    if (closure < 0.5) {
      return { half: round4(closure * 2), closed: 0, label: 'half' };
    }
    if (closure < 0.999) {
      return { half: 1, closed: round4((closure - 0.5) * 2), label: 'closing' };
    }
    return { half: 0, closed: 1, label: 'closed' };
  }

  function computeMouthOpacities(mouthState) {
    if (mouthState === 'open') {
      return { closed: 0, half: 0, open: 1 };
    }
    if (mouthState === 'half') {
      return { closed: 0, half: 1, open: 0 };
    }
    return { closed: 1, half: 0, open: 0 };
  }

  /**
   * Courbe smoothstep douce pour un fondu croisé organique entre deux formes de bouche.
   */
  function computeCrossfadeEase(rawProgress) {
    const t = clamp(rawProgress, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function resolveVisemeLayerId(visemeId, availableMap) {
    const key = typeof visemeId === 'string' ? visemeId.trim().toLowerCase() : 'rest';
    const preferred = VISEME_TO_LAYER_ID[key] || 'mouth-closed';
    if (availableMap && availableMap[preferred]) {
      return preferred;
    }
    return VISEME_CORE_FALLBACK[key] || 'mouth-closed';
  }

  function computeStageTransforms(snapshot, canvas, viewOpts) {
    const cw = canvas && canvas.width > 0 ? canvas.width : 1024;
    const ch = canvas && canvas.height > 0 ? canvas.height : 1024;
    const reduced = Boolean(snapshot && snapshot.reducedMotion);
    const inactive = !snapshot || snapshot.phase === 'inactive' || !snapshot.running;

    if (reduced || inactive) {
      return {
        stageTransform: 'translate3d(0px, 0px, 0px) scale(1)',
        headTransform: 'translate3d(0px, 0px, 0px) rotate(0deg)',
        breathScale: 1,
        breathOffsetYPct: 0,
        headOffsetXPct: 0,
        headOffsetYPct: 0,
        headTiltDeg: 0,
      };
    }

    const motion = snapshot.motion || {};
    const mScale = clamp(viewOpts.motionScale, 0, 2);
    const tScale = clamp(viewOpts.tiltScale, 0, 2);
    const maxTilt = clamp(viewOpts.maxTiltDeg, 0, 5);

    const rawBreathY = isFiniteNumber(motion.breathOffsetY) ? motion.breathOffsetY : 0;
    const rawBreathScale = isFiniteNumber(motion.breathScale) ? motion.breathScale : 1;
    const rawHeadX = isFiniteNumber(motion.headOffsetX) ? motion.headOffsetX : 0;
    const rawHeadY = isFiniteNumber(motion.headOffsetY) ? motion.headOffsetY : 0;
    const rawTilt = isFiniteNumber(motion.headTiltDeg) ? motion.headTiltDeg : 0;

    // Échelles uniformes strictes : scale(s) applique identiquement X et Y (zéro écrasement).
    const breathScale = round4(clamp(1 + (rawBreathScale - 1) * mScale, 0.99, 1.02));
    const breathOffsetYPct = round4(clamp(((rawBreathY * mScale) / ch) * 100, -1.2, 1.2));
    const headOffsetXPct = round4(clamp(((rawHeadX * mScale) / cw) * 100, -1.2, 1.2));
    const headOffsetYPct = round4(clamp(((rawHeadY * mScale) / ch) * 100, -1.0, 1.0));
    const headTiltDeg = round3(clamp(rawTilt * tScale, -maxTilt, maxTilt));

    return {
      stageTransform: `translate3d(0%, ${breathOffsetYPct}%, 0px) scale(${breathScale})`,
      headTransform: `translate3d(${headOffsetXPct}%, ${headOffsetYPct}%, 0px) rotate(${headTiltDeg}deg)`,
      breathScale,
      breathOffsetYPct,
      headOffsetXPct,
      headOffsetYPct,
      headTiltDeg,
    };
  }

  function ensureStylesInjected(doc) {
    if (!doc || !doc.head || typeof doc.getElementById !== 'function') return;
    if (doc.getElementById(STYLE_ELEMENT_ID)) return;
    const styleEl = doc.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = BASE_CSS;
    doc.head.appendChild(styleEl);
  }

  function setStyleProp(el, prop, value) {
    if (!el || !el.style) return;
    if (el.style[prop] !== value) {
      el.style[prop] = value;
    }
  }

  function resolveAvatarApi(providedApi) {
    if (providedApi && typeof providedApi.createAvatarController === 'function') {
      return providedApi;
    }
    if (
      typeof window !== 'undefined' &&
      window.PaulineAvatar &&
      typeof window.PaulineAvatar.createAvatarController === 'function'
    ) {
      return window.PaulineAvatar;
    }
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.PaulineAvatar &&
      typeof globalThis.PaulineAvatar.createAvatarController === 'function'
    ) {
      return globalThis.PaulineAvatar;
    }
    throw new Error('PaulineAvatar (pwa/pauline-avatar.js) est requis avant pauline-avatar-view.js.');
  }

  function createAvatarView(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const container = opts.container;
    if (!container || typeof container.appendChild !== 'function') {
      throw new Error('createAvatarView requiert un élément DOM `container`.');
    }

    const doc =
      opts.document || container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.createElement !== 'function') {
      throw new Error('createAvatarView requiert un objet `document` valide.');
    }

    const avatarApi = resolveAvatarApi(opts.avatarApi);
    const validated = validateManifest(opts.manifest || DEFAULT_MANIFEST);
    const basePath = normalizeBasePath(opts.basePath);

    const viewOpts = {
      basePath,
      motionScale: isFiniteNumber(opts.motionScale)
        ? opts.motionScale
        : DEFAULT_VIEW_OPTIONS.motionScale,
      tiltScale: isFiniteNumber(opts.tiltScale) ? opts.tiltScale : DEFAULT_VIEW_OPTIONS.tiltScale,
      maxTiltDeg: isFiniteNumber(opts.maxTiltDeg)
        ? opts.maxTiltDeg
        : DEFAULT_VIEW_OPTIONS.maxTiltDeg,
      mouthTransitionMs: isFiniteNumber(opts.mouthTransitionMs)
        ? clamp(opts.mouthTransitionMs, 0, 250)
        : DEFAULT_VIEW_OPTIONS.mouthTransitionMs,
      pauseWhenHidden:
        typeof opts.pauseWhenHidden === 'boolean'
          ? opts.pauseWhenHidden
          : DEFAULT_VIEW_OPTIONS.pauseWhenHidden,
    };

    const controller =
      opts.controller && typeof opts.controller.onFrame === 'function'
        ? opts.controller
        : avatarApi.createAvatarController(opts.controllerOptions || {});
    const ownsController = !opts.controller;

    const onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;
    const onLoadProgress = typeof opts.onLoadProgress === 'function' ? opts.onLoadProgress : null;

    let destroyed = false;
    let manualEyes = 'auto';
    let manualMouth = 'auto';
    let activeViseme = 'auto';
    let pausedByVisibility = false;
    let lastRenderKey = '';
    let unsubscribeFrame = null;
    let visibilityListener = null;
    const optionalFailed = Object.create(null);
    const mouthFade = {
      active: false,
      fromId: null,
      toId: 'mouth-closed',
      toStartOp: 1,
      currentToOp: 1,
      startTimeMs: 0,
      durationMs: viewOpts.mouthTransitionMs,
      displayedId: 'mouth-closed',
      lastWrittenKey: '',
    };

    const loadState = {
      total: REQUIRED_LAYER_IDS.length,
      loaded: 0,
      failed: 0,
      ready: false,
      errors: [],
    };
    const imgCleanup = [];

    ensureStylesInjected(doc);

    const rootEl = doc.createElement('div');
    rootEl.className = 'pav-root';
    rootEl.setAttribute('data-view-build', VIEW_BUILD_ID);
    rootEl.setAttribute('data-running', 'false');
    rootEl.setAttribute('data-reduced-motion', 'false');
    rootEl.setAttribute('data-phase', 'inactive');
    rootEl.setAttribute('data-emotion', 'neutre');
    rootEl.setAttribute('data-mouth-state', 'closed');
    rootEl.setAttribute('data-viseme', 'none');
    rootEl.setAttribute('data-mouth-fading', 'false');
    rootEl.setAttribute('data-mouth-fade-mode', viewOpts.mouthTransitionMs > 0 ? 'crossfade' : 'instant');
    rootEl.setAttribute('data-eye-state', 'open');
    rootEl.setAttribute('role', 'img');
    rootEl.setAttribute('aria-label', 'Avatar 2D de Pauline');
    if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
      rootEl.style.setProperty('--pav-mouth-ms', `${Math.round(viewOpts.mouthTransitionMs)}ms`);
    }

    const stageEl = doc.createElement('div');
    stageEl.className = 'pav-stage';
    const rootPivot = validated.pivots.rootBreath || DEFAULT_MANIFEST.pivots.rootBreath;
    if (rootPivot && typeof rootPivot.cssOrigin === 'string') {
      setStyleProp(stageEl, 'transformOrigin', rootPivot.cssOrigin);
    }

    const headGroupEl = doc.createElement('div');
    headGroupEl.className = 'pav-head-group';
    const headPivot = validated.pivots.headGroup || DEFAULT_MANIFEST.pivots.headGroup;
    if (headPivot && typeof headPivot.cssOrigin === 'string') {
      setStyleProp(headGroupEl, 'transformOrigin', headPivot.cssOrigin);
    }

    const layerEls = {};

    function emitLoadProgress() {
      loadState.ready = loadState.loaded === loadState.total && loadState.failed === 0;
      if (onLoadProgress) {
        try {
          onLoadProgress({
            total: loadState.total,
            loaded: loadState.loaded,
            failed: loadState.failed,
            ready: loadState.ready,
            errors: loadState.errors.slice(),
          });
        } catch {
          // Ne jamais interrompre le rendu sur une erreur d'écouteur externe.
        }
      }
    }

    function createLayerImg(layerId, isOptional = false) {
      const meta = validated.byId[layerId];
      const rect = computeLayerPercentRect(meta, validated.canvas);
      const img = doc.createElement('img');

      const classes = ['pav-layer', `pav-${layerId}`];
      if (layerId.startsWith('mouth-')) {
        classes.push('pav-mouth-layer');
      } else if (layerId.startsWith('eyes-')) {
        classes.push('pav-eye-layer');
      }
      img.className = classes.join(' ');
      img.setAttribute('data-layer-id', layerId);
      img.setAttribute('width', String(meta.width));
      img.setAttribute('height', String(meta.height));
      img.setAttribute('decoding', 'async');
      img.setAttribute('draggable', 'false');
      img.alt = layerId === 'base' ? 'Portrait de Pauline' : '';
      if (layerId !== 'base') {
        img.setAttribute('aria-hidden', 'true');
      }

      if (layerId !== 'base') {
        setStyleProp(img, 'left', `${rect.left}%`);
        setStyleProp(img, 'top', `${rect.top}%`);
        setStyleProp(img, 'width', `${rect.width}%`);
        setStyleProp(img, 'height', `${rect.height}%`);
      }

      setStyleProp(img, 'opacity', layerId === 'base' || layerId === 'mouth-closed' ? '1' : '0');

      const handleLoad = () => {
        if (destroyed) return;
        if (isOptional) {
          delete optionalFailed[layerId];
          return;
        }
        loadState.loaded += 1;
        emitLoadProgress();
      };
      const handleError = () => {
        if (destroyed) return;
        if (isOptional) {
          // Un visème optionnel manquant se replie sur les 3 bouches de base sans bloquer l'avatar.
          optionalFailed[layerId] = true;
          return;
        }
        loadState.failed += 1;
        loadState.errors.push(`${layerId}:${meta.file}`);
        emitLoadProgress();
      };

      if (typeof img.addEventListener === 'function') {
        img.addEventListener('load', handleLoad, { once: true });
        img.addEventListener('error', handleError, { once: true });
        imgCleanup.push(() => {
          img.removeEventListener('load', handleLoad);
          img.removeEventListener('error', handleError);
        });
      }

      img.src = `${basePath}${meta.file}`;
      layerEls[layerId] = img;
      return img;
    }

    for (let i = 0; i < REQUIRED_LAYER_IDS.length; i += 1) {
      headGroupEl.appendChild(createLayerImg(REQUIRED_LAYER_IDS[i], false));
    }
    for (let i = 0; i < OPTIONAL_VISEME_LAYER_IDS.length; i += 1) {
      const optId = OPTIONAL_VISEME_LAYER_IDS[i];
      if (validated.byId[optId]) {
        headGroupEl.appendChild(createLayerImg(optId, true));
      }
    }
    stageEl.appendChild(headGroupEl);
    rootEl.appendChild(stageEl);
    container.appendChild(rootEl);

    function resolveEffectiveEyeOpacities(snapshot) {
      if (manualEyes === 'open') return { half: 0, closed: 0, label: 'open' };
      if (manualEyes === 'half') return { half: 1, closed: 0, label: 'half' };
      if (manualEyes === 'closed') return { half: 0, closed: 1, label: 'closed' };
      const closure =
        snapshot && snapshot.eyes && isFiniteNumber(snapshot.eyes.eyelidClosure)
          ? snapshot.eyes.eyelidClosure
          : 0;
      return computeEyeOpacities(closure);
    }

    function resolveEffectiveMouthState(snapshot) {
      if (manualMouth !== 'auto') return manualMouth;
      if (snapshot && snapshot.mouth && typeof snapshot.mouth.state === 'string') {
        return snapshot.mouth.state;
      }
      return 'closed';
    }

    function resolveActiveMouthLayerId(mouthState) {
      if (manualMouth !== 'auto') {
        if (manualMouth === 'open') return 'mouth-open';
        if (manualMouth === 'half') return 'mouth-half';
        return 'mouth-closed';
      }
      if (activeViseme !== 'auto') {
        const available = {};
        for (let i = 0; i < ALL_MOUTH_LAYER_IDS.length; i += 1) {
          const id = ALL_MOUTH_LAYER_IDS[i];
          if (layerEls[id] && !optionalFailed[id]) {
            available[id] = true;
          }
        }
        return resolveVisemeLayerId(activeViseme, available);
      }
      if (mouthState === 'open') return 'mouth-open';
      if (mouthState === 'half') return 'mouth-half';
      return 'mouth-closed';
    }

    function getFadeNowMs(snapshot) {
      if (snapshot && isFiniteNumber(snapshot.nowMs)) {
        return snapshot.nowMs;
      }
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        const t = performance.now();
        if (isFiniteNumber(t)) return t;
      }
      return Date.now();
    }

    function writeMouthLayerStyles(fromId, toId, toOp) {
      const safeToOp = fromId ? round4(clamp(toOp, 0, 1)) : 1;
      const writeKey = `${fromId || ''}|${toId}|${safeToOp}`;
      if (writeKey === mouthFade.lastWrittenKey) return;
      mouthFade.lastWrittenKey = writeKey;

      for (let i = 0; i < ALL_MOUTH_LAYER_IDS.length; i += 1) {
        const mouthId = ALL_MOUTH_LAYER_IDS[i];
        const el = layerEls[mouthId];
        if (!el) continue;
        if (fromId && mouthId === fromId) {
          // L'ancien calque reste pleinement opaque juste dessous pour éviter tout fantôme de base-pauline.webp
          setStyleProp(el, 'opacity', '1');
          setStyleProp(el, 'zIndex', MOUTH_FADE_Z_FROM);
          setStyleProp(el, 'willChange', 'opacity');
        } else if (mouthId === toId) {
          setStyleProp(el, 'opacity', String(safeToOp));
          setStyleProp(el, 'zIndex', fromId ? MOUTH_FADE_Z_TO : '');
          setStyleProp(el, 'willChange', fromId ? 'opacity' : '');
        } else {
          setStyleProp(el, 'opacity', '0');
          setStyleProp(el, 'zIndex', '');
          setStyleProp(el, 'willChange', '');
        }
      }
    }

    function updateMouthCrossfade(targetId, nowMs, allowFade) {
      const safeTargetId = layerEls[targetId] && !optionalFailed[targetId] ? targetId : 'mouth-closed';

      if (!allowFade || viewOpts.mouthTransitionMs <= 0) {
        mouthFade.active = false;
        mouthFade.fromId = null;
        mouthFade.toId = safeTargetId;
        mouthFade.toStartOp = 1;
        mouthFade.currentToOp = 1;
        mouthFade.displayedId = safeTargetId;
        writeMouthLayerStyles(null, safeTargetId, 1);
        return false;
      }

      if (safeTargetId !== mouthFade.toId) {
        const canInterruptActive =
          mouthFade.active &&
          mouthFade.fromId &&
          layerEls[mouthFade.fromId] &&
          !optionalFailed[mouthFade.fromId] &&
          layerEls[mouthFade.toId] &&
          !optionalFailed[mouthFade.toId];

        if (canInterruptActive) {
          if (safeTargetId === mouthFade.fromId) {
            // Inversion propre (ex. A -> B -> A en plein fondu) : zéro saut visuel
            const resumeOp = clamp(1 - mouthFade.currentToOp, 0, 1);
            mouthFade.fromId = mouthFade.toId;
            mouthFade.toId = safeTargetId;
            mouthFade.toStartOp = resumeOp;
            mouthFade.currentToOp = resumeOp;
            mouthFade.startTimeMs = nowMs;
            mouthFade.durationMs = Math.max(32, Math.round(viewOpts.mouthTransitionMs * (1 - resumeOp)));
          } else {
            // Changement vers une 3e forme : repart du calque visuellement dominant (max 2 calques actifs)
            const dominantId = mouthFade.currentToOp >= 0.5 ? mouthFade.toId : mouthFade.fromId;
            mouthFade.fromId = dominantId;
            mouthFade.toId = safeTargetId;
            mouthFade.toStartOp = 0;
            mouthFade.currentToOp = 0;
            mouthFade.startTimeMs = nowMs;
            mouthFade.durationMs = viewOpts.mouthTransitionMs;
          }
          mouthFade.active = true;
          mouthFade.displayedId = safeTargetId;
        } else if (
          mouthFade.displayedId &&
          mouthFade.displayedId !== safeTargetId &&
          layerEls[mouthFade.displayedId] &&
          !optionalFailed[mouthFade.displayedId]
        ) {
          mouthFade.fromId = mouthFade.displayedId;
          mouthFade.toId = safeTargetId;
          mouthFade.toStartOp = 0;
          mouthFade.currentToOp = 0;
          mouthFade.startTimeMs = nowMs;
          mouthFade.durationMs = viewOpts.mouthTransitionMs;
          mouthFade.active = true;
          mouthFade.displayedId = safeTargetId;
        } else {
          mouthFade.active = false;
          mouthFade.fromId = null;
          mouthFade.toId = safeTargetId;
          mouthFade.toStartOp = 1;
          mouthFade.currentToOp = 1;
          mouthFade.displayedId = safeTargetId;
          writeMouthLayerStyles(null, safeTargetId, 1);
          return false;
        }
      }

      if (mouthFade.active) {
        if (!mouthFade.fromId || !layerEls[mouthFade.fromId] || optionalFailed[mouthFade.fromId]) {
          mouthFade.active = false;
          mouthFade.fromId = null;
          mouthFade.toStartOp = 1;
          mouthFade.currentToOp = 1;
          mouthFade.displayedId = mouthFade.toId;
          writeMouthLayerStyles(null, mouthFade.toId, 1);
          return false;
        }

        const elapsed = nowMs > mouthFade.startTimeMs ? nowMs - mouthFade.startTimeMs : 0;
        const rawProgress = mouthFade.durationMs > 0 ? clamp(elapsed / mouthFade.durationMs, 0, 1) : 1;
        if (rawProgress >= 1) {
          // Fin de transition : calque unique parfaitement net, z-index et will-change restaurés
          mouthFade.active = false;
          mouthFade.fromId = null;
          mouthFade.toStartOp = 1;
          mouthFade.currentToOp = 1;
          mouthFade.displayedId = mouthFade.toId;
          writeMouthLayerStyles(null, mouthFade.toId, 1);
          return false;
        }

        const eased = computeCrossfadeEase(rawProgress);
        const op = clamp(mouthFade.toStartOp + (1 - mouthFade.toStartOp) * eased, 0, 1);
        mouthFade.currentToOp = op;
        writeMouthLayerStyles(mouthFade.fromId, mouthFade.toId, op);
        return true;
      }

      writeMouthLayerStyles(null, mouthFade.toId, 1);
      return false;
    }

    function applySnapshot(rawSnapshot) {
      if (destroyed) return null;
      const snapshot = rawSnapshot || controller.getState();

      const eyeOp = resolveEffectiveEyeOpacities(snapshot);
      const mouthState = resolveEffectiveMouthState(snapshot);
      const activeMouthLayerId = resolveActiveMouthLayerId(mouthState);
      const visemeAttr = manualMouth === 'auto' && activeViseme !== 'auto' ? activeViseme : 'none';
      const displayedMouthState =
        visemeAttr !== 'none' ? visemeAttr : mouthState;
      const transforms = computeStageTransforms(snapshot, validated.canvas, viewOpts);

      const runningStr = snapshot.running ? 'true' : 'false';
      const reducedStr = snapshot.reducedMotion ? 'true' : 'false';
      const allowMouthFade =
        Boolean(snapshot.running) &&
        !snapshot.reducedMotion &&
        manualMouth === 'auto' &&
        viewOpts.mouthTransitionMs > 0;
      const isFading = updateMouthCrossfade(activeMouthLayerId, getFadeNowMs(snapshot), allowMouthFade);
      const fadingStr = isFading ? 'true' : 'false';
      const fadeModeStr = allowMouthFade ? 'crossfade' : 'instant';

      setStyleProp(layerEls['eyes-half'], 'opacity', String(eyeOp.half));
      setStyleProp(layerEls['eyes-closed'], 'opacity', String(eyeOp.closed));
      setStyleProp(stageEl, 'transform', transforms.stageTransform);
      setStyleProp(headGroupEl, 'transform', transforms.headTransform);

      const driver = visemeAttr !== 'none' ? 'viseme' : 'rms';
      const key = `${runningStr}|${reducedStr}|${snapshot.phase}|${snapshot.emotion}|${displayedMouthState}|${visemeAttr}|${driver}|${fadingStr}|${fadeModeStr}|${eyeOp.label}`;
      if (key !== lastRenderKey) {
        lastRenderKey = key;
        rootEl.setAttribute('data-running', runningStr);
        rootEl.setAttribute('data-reduced-motion', reducedStr);
        rootEl.setAttribute('data-phase', snapshot.phase);
        rootEl.setAttribute('data-emotion', snapshot.emotion);
        rootEl.setAttribute('data-mouth-state', displayedMouthState);
        rootEl.setAttribute('data-viseme', visemeAttr);
        rootEl.setAttribute('data-mouth-driver', driver);
        rootEl.setAttribute('data-mouth-fading', fadingStr);
        rootEl.setAttribute('data-mouth-fade-mode', fadeModeStr);
        rootEl.setAttribute('data-eye-state', eyeOp.label);
      }

      if (onStateChange) {
        try {
          onStateChange({
            snapshot,
            effectiveMouth: displayedMouthState,
            effectiveViseme: visemeAttr,
            effectiveEye: eyeOp.label,
            manualEyes,
            manualMouth,
            transforms,
          });
        } catch {
          // Ne jamais casser la boucle d'animation si le callback utilisateur échoue.
        }
      }

      return snapshot;
    }

    unsubscribeFrame = controller.onFrame((snapshot) => {
      applySnapshot(snapshot);
    });

    function handleVisibilityChange() {
      if (destroyed || !viewOpts.pauseWhenHidden) return;
      if (doc.hidden) {
        if (controller.isRunning()) {
          pausedByVisibility = true;
          controller.stop();
          applySnapshot(controller.getState());
        }
      } else if (pausedByVisibility) {
        pausedByVisibility = false;
        controller.start();
        applySnapshot(controller.getState());
      }
    }

    if (viewOpts.pauseWhenHidden && typeof doc.addEventListener === 'function') {
      visibilityListener = handleVisibilityChange;
      doc.addEventListener('visibilitychange', visibilityListener);
    }

    function start() {
      if (destroyed) return false;
      pausedByVisibility = false;
      const started = controller.start();
      applySnapshot(controller.getState());
      return started;
    }

    function stop() {
      if (destroyed) return false;
      pausedByVisibility = false;
      const wasRunning = controller.stop();
      applySnapshot(controller.getState());
      return wasRunning;
    }

    function setPhase(phase) {
      if (destroyed) return 'inactive';
      const result = controller.setPhase(phase);
      applySnapshot(controller.getState());
      return result;
    }

    function setEmotion(emotion) {
      if (destroyed) return 'neutre';
      const result = controller.setEmotion(emotion);
      applySnapshot(controller.getState());
      return result;
    }

    function setAudioState(input, maybeActive) {
      if (destroyed) return { active: false, rms: 0 };
      const result = controller.setAudioState(input, maybeActive);
      return result;
    }

    function setReducedMotion(flagOrNull) {
      if (destroyed) return false;
      const result = controller.setReducedMotion(flagOrNull);
      applySnapshot(controller.getState());
      return result;
    }

    function setManualEyes(mode) {
      if (destroyed) return manualEyes;
      const normalized = typeof mode === 'string' ? mode.trim().toLowerCase() : 'auto';
      manualEyes = MANUAL_EYE_MODES.includes(normalized) ? normalized : 'auto';
      applySnapshot(controller.getState());
      return manualEyes;
    }

    function setManualMouth(mode) {
      if (destroyed) return manualMouth;
      const normalized = typeof mode === 'string' ? mode.trim().toLowerCase() : 'auto';
      manualMouth = MANUAL_MOUTH_MODES.includes(normalized) ? normalized : 'auto';
      applySnapshot(controller.getState());
      return manualMouth;
    }

    function setViseme(visemeId) {
      if (destroyed) return activeViseme;
      const normalized =
        typeof visemeId === 'string' && visemeId.trim()
          ? visemeId.trim().toLowerCase()
          : 'auto';
      const next =
        normalized === 'auto' || Object.prototype.hasOwnProperty.call(VISEME_TO_LAYER_ID, normalized)
          ? normalized
          : 'auto';
      if (next === activeViseme) return activeViseme;
      activeViseme = next;
      applySnapshot(controller.getState());
      return activeViseme;
    }

    function step(nowMs) {
      if (destroyed) return null;
      return controller.step(nowMs);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      pausedByVisibility = false;
      if (visibilityListener && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', visibilityListener);
        visibilityListener = null;
      }
      if (unsubscribeFrame) {
        unsubscribeFrame();
        unsubscribeFrame = null;
      }
      for (let i = 0; i < imgCleanup.length; i += 1) {
        try {
          imgCleanup[i]();
        } catch {
          // Ignorer les erreurs de nettoyage d'écouteurs d'images.
        }
      }
      imgCleanup.length = 0;
      if (ownsController) {
        controller.destroy();
      } else {
        controller.stop();
      }
      if (rootEl.parentNode) {
        rootEl.parentNode.removeChild(rootEl);
      }
    }

    // Rendu initial statique (aucune boucle démarrée automatiquement).
    applySnapshot(controller.getState());

    return {
      buildId: VIEW_BUILD_ID,
      controller,
      rootElement: rootEl,
      stageElement: stageEl,
      headGroupElement: headGroupEl,
      layers: layerEls,
      manifest: validated,
      start,
      stop,
      destroy,
      isRunning: () => !destroyed && controller.isRunning(),
      isDestroyed: () => destroyed,
      setPhase,
      setEmotion,
      setAudioState,
      setReducedMotion,
      setManualEyes,
      setManualMouth,
      setViseme,
      getManualEyes: () => manualEyes,
      getManualMouth: () => manualMouth,
      getActiveViseme: () => activeViseme,
      getMouthTransitionState: () => ({
        active: mouthFade.active,
        fromId: mouthFade.fromId,
        toId: mouthFade.toId,
        toOpacity: round4(mouthFade.currentToOp),
        durationMs: mouthFade.durationMs,
        defaultDurationMs: viewOpts.mouthTransitionMs,
      }),
      step,
      render: () => applySnapshot(controller.getState()),
      getState: () => controller.getState(),
      getLoadState: () => ({
        total: loadState.total,
        loaded: loadState.loaded,
        failed: loadState.failed,
        ready: loadState.ready,
        errors: loadState.errors.slice(),
      }),
    };
  }

  const exported = {
    VIEW_BUILD_ID,
    REQUIRED_LAYER_IDS,
    OPTIONAL_VISEME_LAYER_IDS,
    VISEME_TO_LAYER_ID,
    MANUAL_EYE_MODES,
    MANUAL_MOUTH_MODES,
    DEFAULT_MANIFEST,
    DEFAULT_VIEW_OPTIONS,
    validateManifest,
    computeLayerPercentRect,
    computeEyeOpacities,
    computeMouthOpacities,
    computeCrossfadeEase,
    resolveVisemeLayerId,
    computeStageTransforms,
    createAvatarView,
  };

  if (typeof window !== 'undefined') {
    window.PaulineAvatarView = exported;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.PaulineAvatarView = exported;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})();
