(() => {
  'use strict';

  const AVATAR_BUILD_ID = 'p1-avatar-20261220';

  const VALID_PHASES = Object.freeze([
    'inactive',
    'connecting',
    'listening',
    'thinking',
    'speaking',
    'error',
  ]);

  const VALID_EMOTIONS = Object.freeze([
    'neutre',
    'tristesse',
    'rire',
    'surprise',
    'tendresse',
    'joie',
    'contrariete',
    'colere',
    'inquietude',
    'amour',
  ]);

  const MOUTH_STATES = Object.freeze(['closed', 'half', 'open']);

  const VALID_PHASE_SET = new Set(VALID_PHASES);
  const VALID_EMOTION_SET = new Set(VALID_EMOTIONS);

  const FALLBACK_EMOTION_ALIASES = Object.freeze({
    neutre: 'neutre',
    calme: 'neutre',
    naturelle: 'neutre',
    tristesse: 'tristesse',
    triste: 'tristesse',
    emue: 'tristesse',
    melancolique: 'tristesse',
    peinee: 'tristesse',
    rire: 'rire',
    amusee: 'rire',
    taquine: 'rire',
    moqueuse: 'rire',
    hilarite: 'rire',
    drole: 'rire',
    surprise: 'surprise',
    etonnee: 'surprise',
    ebahie: 'surprise',
    stupefaite: 'surprise',
    stupetaite: 'surprise',
    tendresse: 'tendresse',
    tendre: 'tendresse',
    rassurante: 'tendresse',
    affectueuse: 'tendresse',
    douce: 'tendresse',
    bienveillante: 'tendresse',
    recomfortante: 'tendresse',
    reconfortante: 'tendresse',
    joie: 'joie',
    heureuse: 'joie',
    joyeuse: 'joie',
    contente: 'joie',
    enthousiaste: 'joie',
    ravie: 'joie',
    contrariete: 'contrariete',
    contraree: 'contrariete',
    contrariee: 'contrariete',
    boudeuse: 'contrariete',
    vexee: 'contrariete',
    decue: 'contrariete',
    colere: 'colere',
    enervee: 'colere',
    fachee: 'colere',
    agacee: 'colere',
    furieuse: 'colere',
    irritee: 'colere',
    inquietude: 'inquietude',
    inquiete: 'inquietude',
    soucieuse: 'inquietude',
    preoccupee: 'inquietude',
    stressee: 'inquietude',
    amour: 'amour',
    amoureuse: 'amour',
    passionnee: 'amour',
    complice: 'amour',
  });

  const DEFAULT_CONFIG = Object.freeze({
    attackMs: 55,
    releaseMs: 140,
    maxDeltaMs: 100,
    energyNoiseFloor: 0.015,
    halfCloseThreshold: 0.08,
    halfOpenThreshold: 0.14,
    openToHalfThreshold: 0.30,
    openThreshold: 0.42,
    minMouthHoldMs: 55,
    emotionBlendMs: 360,
    blinkMinIntervalMs: 2600,
    blinkMaxIntervalMs: 5400,
    blinkCloseMs: 65,
    blinkHoldMs: 35,
    blinkOpenMs: 90,
    breathCycleMs: 4200,
    breathAmpPx: 2.2,
    breathScaleAmp: 0.008,
    headSwayCycleMs: 7600,
    headSwayXMaxPx: 3.0,
    headSwayYMaxPx: 1.6,
    headTiltMaxDeg: 1.4,
    speakingHeadPulseDeg: 0.9,
  });

  const EMOTION_PROFILES = Object.freeze({
    neutre: Object.freeze({
      browLift: 0,
      browTilt: 0,
      smileWeight: 0.08,
      eyeOpenScale: 1.0,
      headTiltBiasDeg: 0,
      breathRateScale: 1.0,
      blinkRateScale: 1.0,
    }),
    joie: Object.freeze({
      browLift: 0.28,
      browTilt: 0.05,
      smileWeight: 0.85,
      eyeOpenScale: 1.05,
      headTiltBiasDeg: 1.1,
      breathRateScale: 1.15,
      blinkRateScale: 1.05,
    }),
    rire: Object.freeze({
      browLift: 0.35,
      browTilt: 0.08,
      smileWeight: 1.0,
      eyeOpenScale: 0.86,
      headTiltBiasDeg: 1.6,
      breathRateScale: 1.28,
      blinkRateScale: 1.25,
    }),
    tendresse: Object.freeze({
      browLift: 0.12,
      browTilt: -0.1,
      smileWeight: 0.55,
      eyeOpenScale: 0.94,
      headTiltBiasDeg: 1.8,
      breathRateScale: 0.88,
      blinkRateScale: 0.9,
    }),
    amour: Object.freeze({
      browLift: 0.15,
      browTilt: -0.08,
      smileWeight: 0.72,
      eyeOpenScale: 0.93,
      headTiltBiasDeg: 2.0,
      breathRateScale: 0.92,
      blinkRateScale: 0.92,
    }),
    surprise: Object.freeze({
      browLift: 0.85,
      browTilt: 0.0,
      smileWeight: 0.0,
      eyeOpenScale: 1.15,
      headTiltBiasDeg: -0.6,
      breathRateScale: 1.2,
      blinkRateScale: 0.72,
    }),
    tristesse: Object.freeze({
      browLift: -0.12,
      browTilt: -0.55,
      smileWeight: -0.65,
      eyeOpenScale: 0.84,
      headTiltBiasDeg: -1.5,
      breathRateScale: 0.8,
      blinkRateScale: 0.82,
    }),
    inquietude: Object.freeze({
      browLift: 0.2,
      browTilt: -0.45,
      smileWeight: -0.35,
      eyeOpenScale: 1.04,
      headTiltBiasDeg: -1.1,
      breathRateScale: 1.18,
      blinkRateScale: 1.22,
    }),
    contrariete: Object.freeze({
      browLift: -0.32,
      browTilt: 0.35,
      smileWeight: -0.48,
      eyeOpenScale: 0.9,
      headTiltBiasDeg: -1.2,
      breathRateScale: 1.04,
      blinkRateScale: 1.08,
    }),
    colere: Object.freeze({
      browLift: -0.65,
      browTilt: 0.78,
      smileWeight: -0.78,
      eyeOpenScale: 0.88,
      headTiltBiasDeg: -0.4,
      breathRateScale: 1.26,
      blinkRateScale: 1.12,
    }),
  });

  const PHASE_MODIFIERS = Object.freeze({
    inactive: Object.freeze({
      breathAmpScale: 0,
      headAmpScale: 0,
      headTiltOffsetDeg: 0,
      blinkEnabled: false,
      blinkScale: 0,
    }),
    connecting: Object.freeze({
      breathAmpScale: 0.85,
      headAmpScale: 0.45,
      headTiltOffsetDeg: 0,
      blinkEnabled: true,
      blinkScale: 0.95,
    }),
    listening: Object.freeze({
      breathAmpScale: 1.0,
      headAmpScale: 0.75,
      headTiltOffsetDeg: 0.8,
      blinkEnabled: true,
      blinkScale: 1.0,
    }),
    thinking: Object.freeze({
      breathAmpScale: 0.85,
      headAmpScale: 0.6,
      headTiltOffsetDeg: -1.8,
      blinkEnabled: true,
      blinkScale: 0.8,
    }),
    speaking: Object.freeze({
      breathAmpScale: 1.1,
      headAmpScale: 1.0,
      headTiltOffsetDeg: 0.3,
      blinkEnabled: true,
      blinkScale: 1.05,
    }),
    error: Object.freeze({
      breathAmpScale: 0.65,
      headAmpScale: 0.3,
      headTiltOffsetDeg: -0.8,
      blinkEnabled: true,
      blinkScale: 0.9,
    }),
  });

  function isFiniteNumber(val) {
    return typeof val === 'number' && Number.isFinite(val);
  }

  function clamp(val, min, max) {
    if (!isFiniteNumber(val)) return min;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function round4(val) {
    return Math.round(val * 10000) / 10000;
  }

  function sanitizePhase(rawPhase, fallback = 'inactive') {
    const safeFallback = VALID_PHASE_SET.has(fallback) ? fallback : 'inactive';
    if (typeof rawPhase !== 'string') return safeFallback;
    const cleaned = rawPhase.trim().toLowerCase();
    return VALID_PHASE_SET.has(cleaned) ? cleaned : safeFallback;
  }

  function sanitizeEmotion(rawEmotion, fallback = 'neutre', normalizer = null) {
    const safeFallback = VALID_EMOTION_SET.has(fallback) ? fallback : 'neutre';
    if (rawEmotion === null || rawEmotion === undefined) return safeFallback;

    if (typeof normalizer === 'function') {
      try {
        const res = normalizer(rawEmotion, safeFallback);
        if (typeof res === 'string' && VALID_EMOTION_SET.has(res)) {
          return res;
        }
      } catch {
        // Ignore broken custom normalizer and fall back safely
      }
    }

    if (typeof rawEmotion !== 'string') return safeFallback;
    const cleaned = rawEmotion
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z]/g, '')
      .trim();

    if (!cleaned) return safeFallback;
    if (VALID_EMOTION_SET.has(cleaned)) return cleaned;
    if (Object.prototype.hasOwnProperty.call(FALLBACK_EMOTION_ALIASES, cleaned)) {
      return FALLBACK_EMOTION_ALIASES[cleaned];
    }
    return safeFallback;
  }

  function sanitizeRms(rawRms) {
    if (!isFiniteNumber(rawRms)) return 0;
    return clamp(rawRms, 0, 1);
  }

  function sanitizePositive(val, fallback, min, max) {
    if (!isFiniteNumber(val)) return fallback;
    return clamp(val, min, max);
  }

  function sanitizeConfig(overrides = {}, base = DEFAULT_CONFIG) {
    const src = overrides && typeof overrides === 'object' ? overrides : {};
    const cfg = {
      attackMs: sanitizePositive(src.attackMs, base.attackMs, 0, 1000),
      releaseMs: sanitizePositive(src.releaseMs, base.releaseMs, 0, 2000),
      maxDeltaMs: sanitizePositive(src.maxDeltaMs, base.maxDeltaMs, 1, 500),
      energyNoiseFloor: sanitizePositive(src.energyNoiseFloor, base.energyNoiseFloor, 0, 0.5),
      halfCloseThreshold: sanitizePositive(src.halfCloseThreshold, base.halfCloseThreshold, 0, 1),
      halfOpenThreshold: sanitizePositive(src.halfOpenThreshold, base.halfOpenThreshold, 0, 1),
      openToHalfThreshold: sanitizePositive(src.openToHalfThreshold, base.openToHalfThreshold, 0, 1),
      openThreshold: sanitizePositive(src.openThreshold, base.openThreshold, 0, 1),
      minMouthHoldMs: sanitizePositive(src.minMouthHoldMs, base.minMouthHoldMs, 0, 500),
      emotionBlendMs: sanitizePositive(src.emotionBlendMs, base.emotionBlendMs, 0, 3000),
      blinkMinIntervalMs: sanitizePositive(
        src.blinkMinIntervalMs,
        base.blinkMinIntervalMs,
        300,
        30000
      ),
      blinkMaxIntervalMs: sanitizePositive(
        src.blinkMaxIntervalMs,
        base.blinkMaxIntervalMs,
        300,
        60000
      ),
      blinkCloseMs: sanitizePositive(src.blinkCloseMs, base.blinkCloseMs, 10, 400),
      blinkHoldMs: sanitizePositive(src.blinkHoldMs, base.blinkHoldMs, 0, 400),
      blinkOpenMs: sanitizePositive(src.blinkOpenMs, base.blinkOpenMs, 10, 500),
      breathCycleMs: sanitizePositive(src.breathCycleMs, base.breathCycleMs, 800, 20000),
      breathAmpPx: sanitizePositive(src.breathAmpPx, base.breathAmpPx, 0, 20),
      breathScaleAmp: sanitizePositive(src.breathScaleAmp, base.breathScaleAmp, 0, 0.08),
      headSwayCycleMs: sanitizePositive(src.headSwayCycleMs, base.headSwayCycleMs, 1000, 30000),
      headSwayXMaxPx: sanitizePositive(src.headSwayXMaxPx, base.headSwayXMaxPx, 0, 24),
      headSwayYMaxPx: sanitizePositive(src.headSwayYMaxPx, base.headSwayYMaxPx, 0, 20),
      headTiltMaxDeg: sanitizePositive(src.headTiltMaxDeg, base.headTiltMaxDeg, 0, 10),
      speakingHeadPulseDeg: sanitizePositive(
        src.speakingHeadPulseDeg,
        base.speakingHeadPulseDeg,
        0,
        6
      ),
    };

    // Enforce monotonic hysteresis ordering:
    // energyNoiseFloor <= halfCloseThreshold <= halfOpenThreshold <= openToHalfThreshold <= openThreshold
    if (cfg.halfCloseThreshold < cfg.energyNoiseFloor) {
      cfg.halfCloseThreshold = cfg.energyNoiseFloor;
    }
    if (cfg.halfOpenThreshold < cfg.halfCloseThreshold) {
      cfg.halfOpenThreshold = cfg.halfCloseThreshold;
    }
    if (cfg.openToHalfThreshold < cfg.halfOpenThreshold) {
      cfg.openToHalfThreshold = cfg.halfOpenThreshold;
    }
    if (cfg.openThreshold < cfg.openToHalfThreshold) {
      cfg.openThreshold = cfg.openToHalfThreshold;
    }
    if (cfg.blinkMaxIntervalMs < cfg.blinkMinIntervalMs) {
      cfg.blinkMaxIntervalMs = cfg.blinkMinIntervalMs;
    }

    return cfg;
  }

  function computeMouthStateWithHysteresis(
    smoothedEnergy,
    currentState,
    config = DEFAULT_CONFIG,
    elapsedSinceChangeMs = Infinity
  ) {
    const energy = sanitizeRms(smoothedEnergy);
    const state = MOUTH_STATES.includes(currentState) ? currentState : 'closed';
    const holdMs = isFiniteNumber(config.minMouthHoldMs) ? config.minMouthHoldMs : 0;
    const elapsed = isFiniteNumber(elapsedSinceChangeMs) ? elapsedSinceChangeMs : Infinity;

    if (elapsed < holdMs) {
      return state;
    }

    if (state === 'closed') {
      if (energy >= config.openThreshold) return 'open';
      if (energy >= config.halfOpenThreshold) return 'half';
      return 'closed';
    }

    if (state === 'half') {
      if (energy >= config.openThreshold) return 'open';
      if (energy < config.halfCloseThreshold) return 'closed';
      return 'half';
    }

    // state === 'open'
    if (energy < config.halfCloseThreshold) return 'closed';
    if (energy < config.openToHalfThreshold) return 'half';
    return 'open';
  }

  function computeMouthOpenness(smoothedEnergy, mouthState, config) {
    if (mouthState === 'closed') return 0;
    const floor = config.halfCloseThreshold;
    const ceil = Math.max(floor + 0.05, config.openThreshold * 1.35);
    const norm = clamp((smoothedEnergy - floor) / (ceil - floor), 0, 1);
    if (mouthState === 'half') {
      return round4(clamp(0.28 + norm * 0.34, 0.25, 0.62));
    }
    return round4(clamp(0.68 + norm * 0.32, 0.65, 1.0));
  }

  function resolveDefaultNow() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function resolveDefaultRequestFrame(cb) {
    if (typeof requestAnimationFrame === 'function') {
      return { kind: 'raf', id: requestAnimationFrame(cb) };
    }
    return { kind: 'timeout', id: setTimeout(() => cb(resolveDefaultNow()), 16) };
  }

  function resolveDefaultCancelFrame(handle) {
    if (handle === null || handle === undefined) return;
    if (typeof handle === 'object' && handle.kind === 'raf') {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(handle.id);
      }
      return;
    }
    if (typeof handle === 'object' && handle.kind === 'timeout') {
      clearTimeout(handle.id);
      return;
    }
    if (typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(handle);
    } else {
      clearTimeout(handle);
    }
  }

  function resolveDefaultNormalizer() {
    if (
      typeof window !== 'undefined' &&
      window.PaulineContext &&
      typeof window.PaulineContext.normalizePaulineEmotion === 'function'
    ) {
      return (raw, fallback) => window.PaulineContext.normalizePaulineEmotion(raw, fallback);
    }
    return null;
  }

  function getMediaQueryReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return null;
    }
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      return null;
    }
  }

  function createAvatarController(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};

    const nowFn = typeof opts.now === 'function' ? opts.now : resolveDefaultNow;
    const requestFrameFn =
      typeof opts.requestFrame === 'function' ? opts.requestFrame : resolveDefaultRequestFrame;
    const cancelFrameFn =
      typeof opts.cancelFrame === 'function' ? opts.cancelFrame : resolveDefaultCancelFrame;
    const randomFn = typeof opts.random === 'function' ? opts.random : Math.random;
    const customGetReducedMotion =
      typeof opts.getReducedMotion === 'function' ? opts.getReducedMotion : null;
    const getAudioSampleFn =
      typeof opts.getAudioSample === 'function' ? opts.getAudioSample : null;
    const emotionNormalizer =
      typeof opts.emotionNormalizer === 'function'
        ? opts.emotionNormalizer
        : resolveDefaultNormalizer();

    let config = sanitizeConfig(opts.config, DEFAULT_CONFIG);
    let reducedMotionOverride =
      typeof opts.reducedMotion === 'boolean' ? opts.reducedMotion : null;

    let reducedMotionMediaQuery = null;
    let reducedMotionMediaListener = null;

    const frameListeners = new Set();
    if (typeof opts.onFrame === 'function') {
      frameListeners.add(opts.onFrame);
    }

    function safeRandom01() {
      let r = 0.5;
      try {
        r = randomFn();
      } catch {
        r = 0.5;
      }
      if (!isFiniteNumber(r)) return 0.5;
      if (r < 0) return 0;
      if (r >= 1) return 0.999999;
      return r;
    }

    function safeNow(overrideNowMs) {
      if (isFiniteNumber(overrideNowMs)) return overrideNowMs;
      let t = 0;
      try {
        t = nowFn();
      } catch {
        t = Date.now();
      }
      return isFiniteNumber(t) ? t : 0;
    }

    function computeReducedMotion() {
      if (typeof reducedMotionOverride === 'boolean') {
        return reducedMotionOverride;
      }
      if (customGetReducedMotion) {
        try {
          return Boolean(customGetReducedMotion());
        } catch {
          return false;
        }
      }
      const mq = reducedMotionMediaQuery || getMediaQueryReducedMotion();
      return Boolean(mq && mq.matches);
    }

    function scheduleNextBlinkMs(emotionKey, phaseKey) {
      const emoProfile = EMOTION_PROFILES[emotionKey] || EMOTION_PROFILES.neutre;
      const phaseMod = PHASE_MODIFIERS[phaseKey] || PHASE_MODIFIERS.inactive;
      const rateScale = Math.max(0.25, emoProfile.blinkRateScale * (phaseMod.blinkScale || 1));
      const span = config.blinkMaxIntervalMs - config.blinkMinIntervalMs;
      const baseMs = config.blinkMinIntervalMs + span * safeRandom01();
      return Math.max(300, baseMs / rateScale);
    }

    const initialNow = safeNow();
    const initialPhase = sanitizePhase(opts.initialPhase, 'inactive');
    const initialEmotion = sanitizeEmotion(opts.initialEmotion, 'neutre', emotionNormalizer);

    const state = {
      running: false,
      loopToken: 0,
      frameHandle: null,
      lastFrameMs: initialNow,
      elapsedMotionMs: 0,

      phase: initialPhase,
      emotion: initialEmotion,
      previousEmotion: initialEmotion,
      emotionBlend: 1,

      reducedMotion: computeReducedMotion(),

      audioActive: false,
      rawRms: 0,
      smoothedRms: 0,

      mouthState: 'closed',
      mouthOpenness: 0,
      mouthStateElapsedMs: config.minMouthHoldMs,

      blinkElapsedMs: -1,
      eyelidClosure: 0,
      nextBlinkInMs: scheduleNextBlinkMs(initialEmotion, initialPhase),

      breathPhase: 0,
      breathOffsetY: 0,
      breathScale: 1,
      headOffsetX: 0,
      headOffsetY: 0,
      headTiltDeg: 0,

      expression: { ...EMOTION_PROFILES[initialEmotion] },
    };

    function resetAudioAndMouth() {
      state.rawRms = 0;
      state.smoothedRms = 0;
      state.mouthState = 'closed';
      state.mouthOpenness = 0;
      state.mouthStateElapsedMs = config.minMouthHoldMs;
    }

    function resetBlinkState() {
      state.blinkElapsedMs = -1;
      state.eyelidClosure = 0;
      state.nextBlinkInMs = scheduleNextBlinkMs(state.emotion, state.phase);
    }

    function resetMotionOffsets() {
      state.breathOffsetY = 0;
      state.breathScale = 1;
      state.headOffsetX = 0;
      state.headOffsetY = 0;
      state.headTiltDeg = 0;
    }

    function computeExpressionSnapshot() {
      const from = EMOTION_PROFILES[state.previousEmotion] || EMOTION_PROFILES.neutre;
      const to = EMOTION_PROFILES[state.emotion] || EMOTION_PROFILES.neutre;
      const t = clamp(state.emotionBlend, 0, 1);
      // Smoothstep easing for natural facial expression shift
      const eased = t * t * (3 - 2 * t);
      return {
        browLift: round4(lerp(from.browLift, to.browLift, eased)),
        browTilt: round4(lerp(from.browTilt, to.browTilt, eased)),
        smileWeight: round4(lerp(from.smileWeight, to.smileWeight, eased)),
        eyeOpenScale: round4(lerp(from.eyeOpenScale, to.eyeOpenScale, eased)),
        headTiltBiasDeg: round4(lerp(from.headTiltBiasDeg, to.headTiltBiasDeg, eased)),
      };
    }

    function getState() {
      return {
        buildId: AVATAR_BUILD_ID,
        running: state.running,
        nowMs: state.lastFrameMs,
        phase: state.phase,
        emotion: state.emotion,
        previousEmotion: state.previousEmotion,
        emotionBlend: round4(state.emotionBlend),
        reducedMotion: state.reducedMotion,
        audio: {
          active: state.audioActive,
          rawRms: round4(state.rawRms),
          smoothedRms: round4(state.smoothedRms),
        },
        mouth: {
          state: state.mouthState,
          openness: round4(state.mouthOpenness),
        },
        eyes: {
          isBlinking: state.blinkElapsedMs >= 0,
          eyelidClosure: round4(state.eyelidClosure),
          nextBlinkInMs:
            state.reducedMotion || !(PHASE_MODIFIERS[state.phase] || PHASE_MODIFIERS.inactive).blinkEnabled
              ? null
              : Math.max(0, Math.round(state.nextBlinkInMs)),
        },
        motion: {
          breathPhase: round4(state.breathPhase),
          breathOffsetY: round4(state.breathOffsetY),
          breathScale: round4(state.breathScale),
          headOffsetX: round4(state.headOffsetX),
          headOffsetY: round4(state.headOffsetY),
          headTiltDeg: round4(state.headTiltDeg),
        },
        expression: {
          browLift: state.expression.browLift,
          browTilt: state.expression.browTilt,
          smileWeight: state.expression.smileWeight,
          eyeOpenScale: state.expression.eyeOpenScale,
          headTiltBiasDeg: state.expression.headTiltBiasDeg,
        },
      };
    }

    function notifyListeners(snapshot) {
      if (frameListeners.size === 0) return;
      frameListeners.forEach((listener) => {
        try {
          listener(snapshot);
        } catch {
          // Listener failure must never crash the controller
        }
      });
    }

    function subscribeReducedMotion() {
      if (reducedMotionMediaQuery || customGetReducedMotion) return;
      const mq = getMediaQueryReducedMotion();
      if (!mq || typeof mq.addEventListener !== 'function') return;
      reducedMotionMediaQuery = mq;
      reducedMotionMediaListener = () => {
        state.reducedMotion = computeReducedMotion();
        if (state.reducedMotion) {
          resetBlinkState();
          resetMotionOffsets();
          state.emotionBlend = 1;
          state.previousEmotion = state.emotion;
          state.expression = computeExpressionSnapshot();
        }
      };
      try {
        mq.addEventListener('change', reducedMotionMediaListener);
      } catch {
        reducedMotionMediaQuery = null;
        reducedMotionMediaListener = null;
      }
    }

    function unsubscribeReducedMotion() {
      if (!reducedMotionMediaQuery || !reducedMotionMediaListener) return;
      try {
        if (typeof reducedMotionMediaQuery.removeEventListener === 'function') {
          reducedMotionMediaQuery.removeEventListener('change', reducedMotionMediaListener);
        }
      } catch {
        // Ignore teardown failures
      }
      reducedMotionMediaQuery = null;
      reducedMotionMediaListener = null;
    }

    function setPhase(rawPhase) {
      const nextPhase = sanitizePhase(rawPhase, 'inactive');
      const changed = nextPhase !== state.phase;
      state.phase = nextPhase;

      if (nextPhase !== 'speaking') {
        resetAudioAndMouth();
      }
      if (!PHASE_MODIFIERS[nextPhase].blinkEnabled || nextPhase === 'inactive') {
        resetBlinkState();
        if (nextPhase === 'inactive') {
          resetMotionOffsets();
        }
      } else if (changed && !state.reducedMotion) {
        state.nextBlinkInMs = Math.min(
          state.nextBlinkInMs,
          scheduleNextBlinkMs(state.emotion, nextPhase)
        );
      }
      return state.phase;
    }

    function setEmotion(rawEmotion) {
      const nextEmotion = sanitizeEmotion(rawEmotion, 'neutre', emotionNormalizer);
      if (nextEmotion === state.emotion) {
        return state.emotion;
      }
      state.previousEmotion = state.emotion;
      state.emotion = nextEmotion;

      if (state.reducedMotion || config.emotionBlendMs <= 0) {
        state.previousEmotion = nextEmotion;
        state.emotionBlend = 1;
      } else {
        state.emotionBlend = 0;
      }
      state.expression = computeExpressionSnapshot();
      return state.emotion;
    }

    function setAudioState(input, maybeActive) {
      let active = state.audioActive;
      let rms = 0;

      if (input && typeof input === 'object') {
        active = Boolean(input.active);
        rms = sanitizeRms(input.rms);
      } else {
        rms = sanitizeRms(input);
        if (typeof maybeActive === 'boolean') {
          active = maybeActive;
        }
      }

      if (!active) {
        state.audioActive = false;
        resetAudioAndMouth();
        return { active: false, rms: 0 };
      }

      state.audioActive = true;
      state.rawRms = rms < config.energyNoiseFloor ? 0 : rms;
      if (state.phase !== 'speaking') {
        state.smoothedRms = 0;
        state.mouthState = 'closed';
        state.mouthOpenness = 0;
      }
      return { active: state.audioActive, rms: state.rawRms };
    }

    function setReducedMotion(flagOrNull) {
      if (flagOrNull === null || flagOrNull === undefined) {
        reducedMotionOverride = null;
      } else {
        reducedMotionOverride = Boolean(flagOrNull);
      }
      state.reducedMotion = computeReducedMotion();
      if (state.reducedMotion) {
        resetBlinkState();
        resetMotionOffsets();
        state.previousEmotion = state.emotion;
        state.emotionBlend = 1;
        state.expression = computeExpressionSnapshot();
      }
      return state.reducedMotion;
    }

    function setConfig(partial) {
      config = sanitizeConfig(partial, config);
      return { ...config };
    }

    function getConfig() {
      return { ...config };
    }

    function updateAudioAndMouth(dtMs) {
      if (state.phase !== 'speaking' || !state.audioActive) {
        resetAudioAndMouth();
        return;
      }

      const target = state.rawRms < config.energyNoiseFloor ? 0 : state.rawRms;
      const tau = target > state.smoothedRms ? config.attackMs : config.releaseMs;
      if (tau <= 0) {
        state.smoothedRms = target;
      } else if (dtMs > 0) {
        const alpha = 1 - Math.exp(-dtMs / tau);
        state.smoothedRms = state.smoothedRms + (target - state.smoothedRms) * alpha;
      }
      if (target === 0 && state.smoothedRms < 0.001) {
        state.smoothedRms = 0;
      }

      state.mouthStateElapsedMs += dtMs;
      const nextMouth = computeMouthStateWithHysteresis(
        state.smoothedRms,
        state.mouthState,
        config,
        state.mouthStateElapsedMs
      );

      if (nextMouth !== state.mouthState) {
        state.mouthState = nextMouth;
        state.mouthStateElapsedMs = 0;
      }

      state.mouthOpenness = computeMouthOpenness(state.smoothedRms, state.mouthState, config);
    }

    function updateEmotionBlend(dtMs) {
      if (state.reducedMotion || config.emotionBlendMs <= 0) {
        state.previousEmotion = state.emotion;
        state.emotionBlend = 1;
      } else if (state.emotionBlend < 1 && dtMs > 0) {
        state.emotionBlend = Math.min(1, state.emotionBlend + dtMs / config.emotionBlendMs);
        if (state.emotionBlend >= 1) {
          state.previousEmotion = state.emotion;
        }
      }
      state.expression = computeExpressionSnapshot();
    }

    function updateBlink(dtMs) {
      const phaseMod = PHASE_MODIFIERS[state.phase] || PHASE_MODIFIERS.inactive;
      if (state.reducedMotion || !phaseMod.blinkEnabled) {
        state.blinkElapsedMs = -1;
        state.eyelidClosure = 0;
        return;
      }

      const totalBlinkMs = config.blinkCloseMs + config.blinkHoldMs + config.blinkOpenMs;

      if (state.blinkElapsedMs >= 0) {
        state.blinkElapsedMs += dtMs;
        if (state.blinkElapsedMs < config.blinkCloseMs) {
          const p = state.blinkElapsedMs / config.blinkCloseMs;
          state.eyelidClosure = clamp(p, 0, 1);
        } else if (state.blinkElapsedMs < config.blinkCloseMs + config.blinkHoldMs) {
          state.eyelidClosure = 1;
        } else if (state.blinkElapsedMs < totalBlinkMs) {
          const p =
            (state.blinkElapsedMs - config.blinkCloseMs - config.blinkHoldMs) /
            config.blinkOpenMs;
          state.eyelidClosure = clamp(1 - p, 0, 1);
        } else {
          state.blinkElapsedMs = -1;
          state.eyelidClosure = 0;
          state.nextBlinkInMs = scheduleNextBlinkMs(state.emotion, state.phase);
        }
        return;
      }

      state.nextBlinkInMs -= dtMs;
      if (state.nextBlinkInMs <= 0) {
        state.blinkElapsedMs = 0;
        state.eyelidClosure = 0;
      } else {
        state.eyelidClosure = 0;
      }
    }

    function updateMotion(dtMs) {
      const phaseMod = PHASE_MODIFIERS[state.phase] || PHASE_MODIFIERS.inactive;
      if (state.reducedMotion || state.phase === 'inactive') {
        resetMotionOffsets();
        return;
      }

      const emoProfile = EMOTION_PROFILES[state.emotion] || EMOTION_PROFILES.neutre;
      state.elapsedMotionMs += dtMs;

      const breathRate = emoProfile.breathRateScale || 1;
      const breathCycles = (state.elapsedMotionMs * breathRate) / config.breathCycleMs;
      state.breathPhase = breathCycles - Math.floor(breathCycles);
      const breathWave = Math.sin(state.breathPhase * Math.PI * 2);

      state.breathOffsetY = -breathWave * config.breathAmpPx * phaseMod.breathAmpScale;
      state.breathScale = 1 + (breathWave * 0.5 + 0.5) * config.breathScaleAmp * phaseMod.breathAmpScale;

      const swayAngle = (state.elapsedMotionMs / config.headSwayCycleMs) * Math.PI * 2;
      const swayX = Math.sin(swayAngle) * config.headSwayXMaxPx * phaseMod.headAmpScale;
      const swayY = Math.sin(swayAngle * 1.5 + 0.7) * config.headSwayYMaxPx * phaseMod.headAmpScale;
      const speakingPulse =
        state.phase === 'speaking' ? state.smoothedRms * config.speakingHeadPulseDeg : 0;

      state.headOffsetX = swayX;
      state.headOffsetY = swayY + state.breathOffsetY * 0.45;
      state.headTiltDeg =
        Math.sin(swayAngle * 0.8 + 0.3) * config.headTiltMaxDeg * phaseMod.headAmpScale +
        phaseMod.headTiltOffsetDeg +
        state.expression.headTiltBiasDeg * 0.65 +
        speakingPulse * Math.sin(swayAngle * 2.7);
    }

    function pullAudioIfConfigured() {
      if (!getAudioSampleFn) return;
      try {
        const sample = getAudioSampleFn();
        if (sample && typeof sample === 'object') {
          setAudioState(sample);
        } else if (typeof sample === 'number') {
          setAudioState({ active: true, rms: sample });
        }
      } catch {
        setAudioState({ active: false, rms: 0 });
      }
    }

    function step(overrideNowMs) {
      const currentNow = safeNow(overrideNowMs);
      const rawDt = currentNow - state.lastFrameMs;
      const dtMs = isFiniteNumber(rawDt) ? clamp(rawDt, 0, config.maxDeltaMs) : 0;
      state.lastFrameMs = currentNow;

      state.reducedMotion = computeReducedMotion();
      pullAudioIfConfigured();

      updateEmotionBlend(dtMs);
      updateAudioAndMouth(dtMs);
      updateBlink(dtMs);
      updateMotion(dtMs);

      const snapshot = getState();
      notifyListeners(snapshot);
      return snapshot;
    }

    function scheduleLoop(token) {
      if (!state.running || state.loopToken !== token) return;
      state.frameHandle = requestFrameFn((frameNowMs) => {
        if (!state.running || state.loopToken !== token) return;
        state.frameHandle = null;
        step(frameNowMs);
        if (state.running && state.loopToken === token) {
          scheduleLoop(token);
        }
      });
    }

    function start() {
      if (state.running) return false;
      state.running = true;
      state.loopToken += 1;
      state.lastFrameMs = safeNow();
      state.reducedMotion = computeReducedMotion();
      subscribeReducedMotion();
      scheduleLoop(state.loopToken);
      return true;
    }

    function stop() {
      const wasRunning = state.running;
      state.running = false;
      state.loopToken += 1;
      if (state.frameHandle !== null) {
        try {
          cancelFrameFn(state.frameHandle);
        } catch {
          // Ignore cancel failures
        }
        state.frameHandle = null;
      }
      unsubscribeReducedMotion();
      resetAudioAndMouth();
      resetBlinkState();
      resetMotionOffsets();
      return wasRunning;
    }

    function destroy() {
      stop();
      frameListeners.clear();
    }

    function onFrame(callback) {
      if (typeof callback !== 'function') {
        return () => undefined;
      }
      frameListeners.add(callback);
      return () => {
        frameListeners.delete(callback);
      };
    }

    return {
      start,
      stop,
      destroy,
      isRunning: () => state.running,
      setPhase,
      setEmotion,
      setAudioState,
      setReducedMotion,
      setConfig,
      getConfig,
      onFrame,
      step,
      getState,
    };
  }

  const exported = {
    AVATAR_BUILD_ID,
    VALID_PHASES,
    VALID_EMOTIONS,
    MOUTH_STATES,
    DEFAULT_CONFIG,
    EMOTION_PROFILES,
    PHASE_MODIFIERS,
    sanitizePhase,
    sanitizeEmotion,
    sanitizeRms,
    sanitizeConfig,
    computeMouthStateWithHysteresis,
    createAvatarController,
  };

  if (typeof window !== 'undefined') {
    window.PaulineAvatar = exported;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.PaulineAvatar = exported;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})();
