const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return Boolean(force);
    },
    contains: (name) => set.has(name),
  };
}

function makeMockElement(id, tagName = 'div', initialClasses = [], attrs = {}) {
  const attributes = { ...attrs };
  const listeners = {};
  const classList = makeClassList(initialClasses);
  let _innerHTML = '';
  const el = {
    id,
    tagName: String(tagName).toUpperCase(),
    value: attrs.value || '',
    textContent: '',
    placeholder: '',
    disabled: false,
    title: '',
    alt: '',
    complete: true,
    type: attrs.type || '',
    dateTime: '',
    scrollHeight: 120,
    scrollTop: 0,
    style: {},
    dataset: { ...(attrs.dataset || {}) },
    classList,
    children: [],
    _className: initialClasses.join(' '),
    get className() {
      return this._className;
    },
    set className(val) {
      this._className = String(val || '');
      const tokens = this._className.split(/\s+/).filter(Boolean);
      const nextSet = new Set(tokens);
      el.classList.contains = (name) => nextSet.has(name);
      el.classList.add = (...names) => names.forEach((n) => nextSet.add(n));
      el.classList.remove = (...names) => names.forEach((n) => nextSet.delete(n));
      el.classList.toggle = (name, force) => {
        if (force === undefined) {
          if (nextSet.has(name)) {
            nextSet.delete(name);
            return false;
          }
          nextSet.add(name);
          return true;
        }
        if (force) nextSet.add(name);
        else nextSet.delete(name);
        return Boolean(force);
      };
    },
    _src: attrs.src || '',
    get src() {
      return this._src;
    },
    set src(val) {
      this._src = val;
      attributes.src = val;
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val);
      if (val === '') {
        this.children = [];
      }
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...items) {
      this.children.push(...items);
    },
    prepend(...items) {
      this.children.unshift(...items);
    },
    remove() {},
    focus() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    insertAdjacentElement() {},
    setAttribute(name, val) {
      attributes[name] = String(val);
    },
    getAttribute(name) {
      if (name === 'src') return this._src || null;
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    dispatchEvent(eventObj) {
      const ev = eventObj || { type: 'click' };
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopImmediatePropagation) ev.stopImmediatePropagation = () => {};
      (listeners[ev.type] || []).forEach((fn) => fn(ev));
    },
    click() {
      this.dispatchEvent({ type: 'click', preventDefault() {}, stopImmediatePropagation() {} });
    },
  };
  return el;
}

function flushTime(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate, timeoutMs = 2500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushTime(8);
  }
  assert.ok(predicate(), 'Condition non satisfaite dans le délai imparti');
}

function makeAudioSamples(durationMs, sampleRate = 16000, leadingSilenceMs = 40, trailingSilenceMs = 40) {
  const totalCount = Math.max(128, Math.round((durationMs / 1000) * sampleRate));
  const lead = Math.round((leadingSilenceMs / 1000) * sampleRate);
  const trail = Math.round((trailingSilenceMs / 1000) * sampleRate);
  const arr = new Float32Array(totalCount);
  const startActive = Math.min(totalCount - 1, lead);
  const endActive = Math.max(startActive + 1, totalCount - trail);
  for (let i = startActive; i < endActive; i += 1) {
    arr[i] = 0.25;
  }
  return arr;
}

function createPiperPrebufferHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const initialNowMs = options.initialNowMs || Date.UTC(2026, 6, 15, 14, 0, 0);
  let currentNowMs = initialNowMs;
  const RealDate = Date;
  function MockDate(...args) {
    if (!(this instanceof MockDate)) {
      return args.length === 0 ? new RealDate(currentNowMs).toString() : RealDate(...args);
    }
    if (args.length === 0) return new RealDate(currentNowMs);
    return new RealDate(...args);
  }
  MockDate.now = () => currentNowMs;
  MockDate.UTC = RealDate.UTC;
  MockDate.parse = RealDate.parse;
  MockDate.prototype = RealDate.prototype;

  const domMap = new Map();
  const registerEl = (id, tag = 'div', classes = [], attrs = {}) => {
    const el = makeMockElement(id, tag, classes, attrs);
    domMap.set(id, el);
    return el;
  };

  const chatMessagesEl = registerEl('chat-messages', 'div');
  let chatDomRebuildCount = 0;
  let _chatHtml = '';
  Object.defineProperty(chatMessagesEl, 'innerHTML', {
    get() {
      return _chatHtml;
    },
    set(val) {
      _chatHtml = String(val);
      if (val === '') {
        chatMessagesEl.children = [];
        chatDomRebuildCount += 1;
      }
    },
  });

  registerEl('voice-mode-btn', 'button');
  registerEl('voice-mode-overlay', 'div', ['voice-mode-overlay', 'hidden'], {
    'aria-hidden': 'true',
    dataset: { phase: 'inactive' },
  });
  registerEl('voice-portrait-a', 'img', ['voice-portrait-img', 'active'], {
    src: 'assets/emotions/neutre.jpg',
    dataset: { emotion: 'neutre' },
  });
  registerEl('voice-portrait-b', 'img', ['voice-portrait-img'], {
    src: 'assets/emotions/neutre.jpg',
    dataset: { emotion: 'neutre' },
  });
  registerEl('voice-state-label', 'p');
  registerEl('voice-mic-toggle-btn', 'button', ['voice-mic-btn'], { 'aria-pressed': 'false' });
  registerEl('voice-mic-icon-on', 'svg');
  registerEl('voice-mic-icon-off', 'svg', ['hidden']);
  registerEl('voice-error-box', 'div', ['hidden']);
  registerEl('voice-error-text', 'p');
  registerEl('voice-error-retry-btn', 'button');
  registerEl('voice-error-settings-btn', 'button', ['hidden']);
  registerEl('voice-error-exit-btn', 'button');
  registerEl('voice-hangup-btn', 'button');

  const getEl = (id) => {
    if (!domMap.has(id)) {
      registerEl(id);
    }
    return domMap.get(id);
  };

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: 'test-key',
      userName: 'Marc',
      voiceEnabled: true,
      voiceEngine: 'piper',
      piperVoiceId: 'fr_FR-siwis-low',
      piperSpeechSpeed: 1.0,
      piperReadyHint: true,
      browserVoiceExplicit: false,
      piperNeedsVerification: false,
    })
  );
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_memories_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify([]));

  const scheduledSources = [];
  let audioCtxTimeSec = 10.0;
  let audioCtxTimeAdvanceTimer = null;
  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.baseLatency = 0.015;
      this.outputLatency = 0.025;
      this.destination = {};
    }
    get currentTime() {
      return audioCtxTimeSec;
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    createBuffer(channels, length, sampleRate) {
      const ch = new Float32Array(length);
      return {
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: () => ch,
      };
    }
    createAnalyser() {
      return {
        fftSize: 256,
        smoothingTimeConstant: 0.72,
        frequencyBinCount: 128,
        context: this,
        connect() {},
        getByteTimeDomainData() {},
      };
    }
    createBiquadFilter() {
      return {
        type: 'highshelf',
        frequency: { value: 2800 },
        gain: { value: 0 },
        connect() {},
        disconnect() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createBufferSource() {
      const src = {
        buffer: null,
        playbackRate: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
        onended: null,
        stopped: false,
        startedAt: null,
        start(when = 0) {
          this.startedAt = when;
          scheduledSources.push(this);
          const delayMs = Number(options.playbackDurationMsPerChunk ?? 8);
          setTimeout(() => {
            if (!this.stopped && typeof this.onended === 'function') {
              audioCtxTimeSec += (this.buffer ? this.buffer.duration : 0.5) + 0.05;
              this.onended();
            }
          }, delayMs);
        },
        stop() {
          this.stopped = true;
        },
      };
      return src;
    }
  }

  let nextReplySpec = options.replySpec || {
    reply: 'Allô ? Coucou mon cœur, je suis contente.',
    emotion: 'joie',
  };
  const replyQueue = Array.isArray(options.replyQueue) ? options.replyQueue.slice() : null;

  let segmentPlans = options.segmentPlans || [];
  let workerQueue = Promise.resolve();
  const workerResolvedEvents = [];
  const workerCancelledRuns = new Set();
  const phonemizeBatchRuns = [];
  const browserSpokenTexts = [];

  class MockPiperWorker {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
    }
    postMessage(msg) {
      const { id, type, payload = {} } = msg || {};
      if (type === 'cancel') {
        if (payload.runId !== undefined && payload.runId !== null) {
          workerCancelledRuns.add(payload.runId);
        }
        return;
      }
      if (type === 'ping') {
        queueMicrotask(() => {
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  alive: true,
                  voiceId: 'fr_FR-siwis-low',
                  hasSession: true,
                  hasPhonemizer: true,
                  sampleRate: 16000,
                },
              },
            });
        });
        return;
      }
      if (type === 'init') {
        queueMicrotask(() => {
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  stored: true,
                  voiceId: 'fr_FR-siwis-low',
                  storedVoices: { 'fr_FR-siwis-low': true, 'fr_FR-siwis-medium': false },
                  sampleRate: 16000,
                },
              },
            });
        });
        return;
      }
      if (type === 'phonemizeBatch') {
        const chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
        const phonemeIdsPerChunk = chunks.map((chunk, idx) => {
          const plan = segmentPlans[idx] || {};
          const count = Number(plan.phonemeCount || Math.max(12, Math.round(String(chunk).length * 1.4)));
          return new Array(count).fill(10);
        });
        const phonemizeStats = chunks.map((_, idx) => ({
          idx,
          phonemizeMs: 12,
          phonemizerCold: false,
          phonemeCount: phonemeIdsPerChunk[idx].length,
        }));
        // Reset per-synth counter for this runId
        workerSeqByRun.set(payload.runId, 0);
        phonemizeBatchRuns.push({
          runId: payload.runId,
          chunks: chunks.slice(),
          phonemeCounts: phonemeIdsPerChunk.map((ids) => ids.length),
        });
        queueMicrotask(() => {
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  phonemeIdsPerChunk,
                  sampleRate: 16000,
                  phonemizeStats,
                  phonemizeBatchTotalMs: 25,
                  sessionColdBeforeBatch: false,
                  ensureSessionBeforePhonemizeMs: 0,
                  mainToWorkerPhonemizeMs: 1,
                  workerSentEpochMs: MockDate.now(),
                  workerUptimeMs: 5000,
                },
              },
            });
        });
        return;
      }
      if (type === 'synthesizeFromPhonemeIds') {
        const runId = payload.runId;
        const segIdx = workerSeqByRun.get(runId) || 0;
        workerSeqByRun.set(runId, segIdx + 1);
        const plan = segmentPlans[segIdx] || {};

        workerQueue = workerQueue.then(async () => {
          if (workerCancelledRuns.has(runId)) {
            this.onmessage && this.onmessage({ data: { id, ok: false, cancelled: true } });
            return;
          }
          const delayMs = Number(plan.wallDelayMs || 5);
          if (delayMs > 0) {
            await flushTime(delayMs);
          }
          if (workerCancelledRuns.has(runId)) {
            this.onmessage && this.onmessage({ data: { id, ok: false, cancelled: true } });
            return;
          }
          if (plan.failWithError) {
            this.onmessage &&
              this.onmessage({
                data: { id, ok: false, error: String(plan.failWithError) },
              });
            return;
          }
          const rawPcmMs = Number(plan.rawPcmMs || 2400);
          const leadSilenceMs = Number(plan.leadingSilenceMs ?? 40);
          const trailSilenceMs = Number(plan.trailingSilenceMs ?? 40);
          const onnxInferenceMs = Number(plan.onnxInferenceMs ?? rawPcmMs * 0.8);
          const samples = makeAudioSamples(rawPcmMs, 16000, leadSilenceMs, trailSilenceMs);
          workerResolvedEvents.push({
            runId,
            segIdx,
            resolvedPerfMs: performance.now(),
            scheduledSourcesAtResolve: scheduledSources.length,
          });
          if (typeof plan.onResolved === 'function') {
            plan.onResolved({ runId, segIdx, scheduledSourcesCount: scheduledSources.length });
          }
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  samplesBuffer: samples.buffer,
                  sampleRate: 16000,
                  metrics: {
                    phonemeCount: (payload.phonemeIds || []).length,
                    mainToWorkerMs: 1,
                    onnxQueueWaitMs: 0,
                    sessionCold: false,
                    ensureSessionMs: 0,
                    tensorPrepMs: 1,
                    onnxInferenceMs,
                    extractPcmMs: 2,
                    workerTotalMs: onnxInferenceMs + 3,
                    rawPcmMs,
                    workerSentEpochMs: MockDate.now(),
                  },
                },
              },
            });
        });
      }
    }
    terminate() {}
  }
  const workerSeqByRun = new Map();

  class MockRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
    }
    start() {}
    abort() {}
    stop() {}
  }

  const documentListeners = {};
  const documentObj = {
    visibilityState: 'visible',
    body: { classList: makeClassList() },
    getElementById: getEl,
    querySelectorAll: () => [],
    createElement: (tag) => makeMockElement('', tag),
    addEventListener(type, fn) {
      documentListeners[type] = documentListeners[type] || [];
      documentListeners[type].push(fn);
    },
  };

  const windowObj = {
    location: { protocol: 'https:', origin: 'https://example.test' },
    SpeechRecognition: MockRecognition,
    AudioContext: MockAudioContext,
    Worker: MockPiperWorker,
    speechSynthesis: {
      cancel() {},
      getVoices: () => [],
      addEventListener() {},
      speak(utt) {
        browserSpokenTexts.push(utt.text);
        setTimeout(() => {
          if (typeof utt.onstart === 'function') utt.onstart();
          if (typeof utt.onend === 'function') utt.onend();
        }, 5);
      },
    },
    SpeechSynthesisUtterance: function MockUtt(text) {
      this.text = text;
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    crypto: {
      randomUUID: (() => {
        let seq = 0;
        return () => `id-${++seq}`;
      })(),
    },
  };

  const navigatorObj = {
    onLine: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Redmi Note 13)',
    storage: {
      getDirectory: async () => ({}),
      persisted: async () => true,
    },
    serviceWorker: { getRegistration: async () => null },
  };
  windowObj.navigator = navigatorObj;

  const consoleInfoLogs = [];
  const mockConsole = {
    ...console,
    info: (...args) => {
      consoleInfoLogs.push(args.map((a) => String(a)).join(' '));
    },
    error: () => {},
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
    Worker: MockPiperWorker,
    AudioContext: MockAudioContext,
    SpeechSynthesisUtterance: windowObj.SpeechSynthesisUtterance,
    Image: function MockImage() {
      return { src: '' };
    },
    requestAnimationFrame: windowObj.requestAnimationFrame,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    fetch: async (url, init) => {
      if (String(url).includes('open-meteo')) {
        return {
          ok: true,
          json: async () => ({
            current: {
              temperature_2m: 21,
              apparent_temperature: 21,
              precipitation: 0,
              rain: 0,
              weather_code: 1,
              wind_speed_10m: 5,
              wind_gusts_10m: 9,
              is_day: 1,
            },
          }),
        };
      }
      const body = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction =
        body.generationConfig &&
        body.generationConfig.responseMimeType === 'application/json' &&
        !body.systemInstruction;
      if (!isExtraction) {
        const userTxt = JSON.stringify(body.contents || []);
        const isGreeting = userTxt.includes('décroches');
        const chosen = isGreeting
          ? { reply: 'Allô ?', emotion: 'neutre' }
          : replyQueue && replyQueue.length > 0
            ? replyQueue.shift()
            : nextReplySpec;
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify(chosen) }],
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ newMemories: [], eventUpdates: [] }) }],
              },
            },
          ],
        }),
      };
    },
    AbortController,
    Date: MockDate,
    Intl,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    Promise,
    Error,
    Float32Array,
    Uint8Array,
    URL,
    performance,
    console: mockConsole,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, evaluatePiperPrebufferDecision, shouldPrebufferMorePiperChunks, resolvePiperAdaptiveRtf, formatVoiceDelayReport, formatPiperDiagReport };\n  init();\n})();'
  );
  assert.ok(
    instrumentedAppCode.includes('window.__testHooks'),
    'Impossible d’instrumenter app.js en mémoire pour les tests'
  );

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  // Expose strictly read-only inspection helpers inside VM test scope
  const inspect = (expr) => vm.runInContext(expr, ctx);

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    getEl,
    chatMessagesEl,
    scheduledSources,
    workerResolvedEvents,
    phonemizeBatchRuns,
    browserSpokenTexts,
    consoleInfoLogs,
    getChatDomRebuildCount: () => chatDomRebuildCount,
    resetChatDomRebuildCount: () => {
      chatDomRebuildCount = 0;
    },
    setSegmentPlans: (plans) => {
      segmentPlans = plans;
    },
    setReplySpec: (spec) => {
      nextReplySpec = spec;
    },
    getStatePiper: () => inspect('window.__testHooks.state.piper'),
    getDiagRuns: () => inspect('window.__testHooks.state.piper.diagRuns'),
    getVoiceDelayTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getStoredMessages: () => JSON.parse(storageMap.get('pauline_pwa_messages_v1') || '[]'),
    evalDecision: (prebuffered, segments, phonemeIdsPerChunk, voiceId, prior) => {
      ctx.__tmpEvalArgs = [prebuffered, segments, phonemeIdsPerChunk, voiceId, prior];
      return vm.runInContext(
        'window.__testHooks.evaluatePiperPrebufferDecision(...__tmpEvalArgs)',
        ctx
      );
    },
    evalShouldPrebuffer: (prebuffered, segments, phonemeIdsPerChunk, voiceId) => {
      ctx.__tmpBoolArgs = [prebuffered, segments, phonemeIdsPerChunk, voiceId];
      return vm.runInContext('window.__testHooks.shouldPrebufferMorePiperChunks(...__tmpBoolArgs)', ctx);
    },
    pushHistoricalDiagRun: (run) => {
      ctx.__tmpHistRun = run;
      vm.runInContext('window.__testHooks.state.piper.diagRuns.push(__tmpHistRun)', ctx);
    },
    getVoiceDelayReportText: () => vm.runInContext('window.__testHooks.formatVoiceDelayReport()', ctx),
    getPiperDiagReportText: () => vm.runInContext('window.__testHooks.formatPiperDiagReport()', ctx),
    destroy: () => {
      if (audioCtxTimeAdvanceTimer) clearInterval(audioCtxTimeAdvanceTimer);
    },
  };
}

test('1. Réponse courte à un seul segment : démarrage immédiat (prebuf=1, seg1OnnxMs=null) et T0–T8 complet', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 1400, onnxInferenceMs: 950, wallDelayMs: 5 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');

  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  h.setReplySpec({ reply: 'Oui, bien sûr !', emotion: 'joie' });
  h.setSegmentPlans([{ rawPcmMs: 1500, onnxInferenceMs: 1100, wallDelayMs: 5 }]);
  const sourcesBefore = h.scheduledSources.length;

  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Tu viens ce soir ?');
  await waitUntil(() => !h.PaulineVoiceMode.getState().isOpen || h.getDiagRuns().length >= 2);

  const runs = h.getDiagRuns();
  const lastRun = runs[runs.length - 1];
  assert.equal(lastRun.segments.length, 1);
  assert.equal(lastRun.prebufferedChunks, 1);
  assert.equal(lastRun.prebufferWaitMs, 0);
  assert.ok(lastRun.seg0EffectiveAudioMs > 1200);
  assert.equal(lastRun.seg1OnnxMs, null);
  assert.equal(lastRun.prebufferDecisionReason, 'immediate_single_segment');
  assert.equal(h.scheduledSources.length - sourcesBefore, 1);

  const traces = h.getVoiceDelayTraces();
  const lastTrace = traces[traces.length - 1];
  assert.equal(lastTrace.status, 'completed');
  assert.equal(lastTrace.piper.prebufferedChunks, 1);
  assert.equal(lastTrace.piper.prebufferDecisionReason, 'immediate_single_segment');
  assert.ok(typeof lastTrace.durations.t7MinusT6bMs === 'number');
  assert.ok(typeof lastTrace.durations.t8MinusT7Ms === 'number');
  h.PaulineVoiceMode.close();
});

test('2. Réponse de deux segments : démarrage immédiat si seg0 couvre seg1, ou attente seg1 si seg0 très court', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 1000, onnxInferenceMs: 600, wallDelayMs: 4 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');
  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  // Cas 2a : seg0 long (3200 ms) couvre seg1 (2400 ms) -> prebuf = 1
  h.setReplySpec({
    reply:
      'Je suis vraiment ravie de passer la soirée avec toi ce soir ! On va préparer quelque chose de bon ensemble.',
    emotion: 'joie',
  });
  h.setSegmentPlans([
    { rawPcmMs: 3200, onnxInferenceMs: 2400, wallDelayMs: 5 },
    { rawPcmMs: 2600, onnxInferenceMs: 1950, wallDelayMs: 5 },
  ]);
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Quoi de prévu ce soir ?');
  await waitUntil(() => h.getDiagRuns().length >= 2);

  let lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
  assert.equal(lastRun.segments.length, 2);
  assert.equal(lastRun.prebufferedChunks, 1);
  assert.equal(lastRun.prebufferDecisionReason, 'immediate_seg0_sufficient');
  assert.equal(lastRun.seg1OnnxMs, 1950);

  // Cas 2b : seg0 court (800 ms) suivi d'un seg1 compatible avec le plafond de 800 ms -> prebuf = 2 (wait_seg1_complete)
  h.setReplySpec({
    reply:
      'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
    emotion: 'tendresse',
  });
  h.setSegmentPlans([
    { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
    { rawPcmMs: 1650, onnxInferenceMs: 1280, phonemeCount: 39, wallDelayMs: 15 },
  ]);
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Tu penses à quoi ?');
  await waitUntil(() => h.getDiagRuns().length >= 3);

  lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
  assert.equal(lastRun.segments.length, 2);
  assert.equal(lastRun.prebufferedChunks, 2);
  assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_complete');
  assert.equal(lastRun.seg1OnnxMs, 1280);
  assert.ok(lastRun.prebufferWaitMs >= 10);

  // Cas 2c : seg0 court (700 ms) suivi d'un seg1 très long (déficit > 800 ms) -> démarrage immédiat (immediate_deficit_exceeds_cap)
  h.setReplySpec({
    reply:
      'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
    emotion: 'tendresse',
  });
  h.setSegmentPlans([
    { rawPcmMs: 750, onnxInferenceMs: 580, phonemeCount: 18, wallDelayMs: 5 },
    { rawPcmMs: 4200, onnxInferenceMs: 3250, phonemeCount: 140, wallDelayMs: 12 },
  ]);
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Et ensuite ?');
  await waitUntil(() => h.getDiagRuns().length >= 4);

  lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
  assert.equal(lastRun.segments.length, 2);
  assert.equal(lastRun.prebufferedChunks, 1);
  assert.equal(lastRun.prebufferDecisionReason, 'immediate_deficit_exceeds_cap');
  assert.equal(lastRun.prebufferWaitMs, 0);
  assert.equal(lastRun.seg1OnnxMs, 3250);
  h.PaulineVoiceMode.close();
});

test('3. Réponse multi-segments (5 segments après Phase 4) : aucun 3e segment (seg2) ne retarde le démarrage et tous les segments sont lus', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');
  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  // Après Phase 4 (FIRST_SEG_MERGE_MAX_CHARS = 75), l'ouverture "Coucou mon cœur !" (16 car.) ne fusionne plus
  // avec la phrase suivante (74 car., total 91 > 75), produisant 5 segments cohérents au lieu de 4.
  // seg0 court (800 ms), seg1 compatible plafond 800 ms (39 ids), seg2 très long (3800 ms, lent dans worker)
  let seg2StartedSchedulingCheck = null;
  const replyText =
    'Coucou mon cœur ! Je suis vraiment super contente de te retrouver enfin à la maison ce soir. Au bureau toute mon équipe a couru partout pour terminer ce grand dossier urgent. Ensuite je suis passée prendre de superbes fraises bien sucrées chez le primeur du quartier. Tu veux qu’on prépare un délicieux dessert tous les deux devant notre série ?';
  h.setReplySpec({
    reply: replyText,
    emotion: 'joie',
  });
  const expectedPhonemeCounts = [21, 39, 130, 80, 68];
  h.setSegmentPlans([
    { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: expectedPhonemeCounts[0], wallDelayMs: 5 },
    { rawPcmMs: 1650, onnxInferenceMs: 1300, phonemeCount: expectedPhonemeCounts[1], wallDelayMs: 15 },
    {
      rawPcmMs: 3800,
      onnxInferenceMs: 2950,
      phonemeCount: expectedPhonemeCounts[2],
      wallDelayMs: 65,
      onResolved: ({ scheduledSourcesCount }) => {
        seg2StartedSchedulingCheck = scheduledSourcesCount;
      },
    },
    { rawPcmMs: 2400, onnxInferenceMs: 1850, phonemeCount: expectedPhonemeCounts[3], wallDelayMs: 10 },
    { rawPcmMs: 2100, onnxInferenceMs: 1600, phonemeCount: expectedPhonemeCounts[4], wallDelayMs: 10 },
  ]);

  const sourcesBefore = h.scheduledSources.length;
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Raconte-moi ta journée !');
  await waitUntil(() => h.getDiagRuns().length >= 2);

  const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
  const lastBatch = h.phonemizeBatchRuns[h.phonemizeBatchRuns.length - 1];
  assert.ok(lastBatch && lastBatch.chunks);
  const batchChunks = Array.from(lastBatch.chunks);
  assert.equal(batchChunks.length, 5, 'La segmentation Phase 4 produit 5 segments distincts');
  assert.deepEqual(batchChunks, [
    'Coucou mon cœur!',
    'Je suis vraiment super contente de te retrouver enfin à la maison ce soir.',
    'Au bureau toute mon équipe a couru partout pour terminer ce grand dossier urgent.',
    'Ensuite je suis passée prendre de superbes fraises bien sucrées chez le primeur du quartier.',
    'Tu veux qu’on prépare un délicieux dessert tous les deux devant notre série?',
  ]);
  assert.ok(
    batchChunks.every((c) => typeof c === 'string' && c.trim().length > 0 && /[\p{L}\p{N}]/u.test(c)),
    'Aucun segment vide ne doit être transmis au worker Piper'
  );
  assert.deepEqual(Array.from(lastBatch.phonemeCounts), expectedPhonemeCounts);

  assert.equal(lastRun.segments.length, 5);
  assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1,2,3,4');
  assert.deepEqual(
    Array.from(lastRun.segments.map((s) => s.chars)),
    batchChunks.map((c) => c.length),
    'Les longueurs enregistrées pour le préchargement doivent correspondre exactement aux chunks segmentés'
  );
  assert.deepEqual(
    Array.from(lastRun.segments.map((s) => s.phonemeCount)),
    expectedPhonemeCounts,
    'Les comptages de phonèmes doivent correspondre à chaque segment dans l’ordre'
  );
  assert.deepEqual(
    Array.from(lastRun.segments.map((s) => s.kind)),
    ['exclamation', 'statement', 'statement', 'statement', 'question']
  );
  assert.equal(h.scheduledSources.length - sourcesBefore, 5, 'Les 5 segments doivent être planifiés sur Web Audio');

  assert.equal(lastRun.prebufferedChunks, 2, 'Le préchargement est strictement plafonné à 2 segments');
  assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_limit_reached');
  assert.ok(
    seg2StartedSchedulingCheck >= 2,
    'Les segments 0 et 1 doivent déjà être planifiés sur Web Audio AVANT la fin de seg2'
  );
  assert.equal(lastRun.seg1OnnxMs, 1300);

  const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
  assert.equal(lastTrace.status, 'completed');
  assert.equal(lastTrace.piper.prebufferedChunks, 2);
  assert.equal(lastTrace.piper.seg1OnnxMs, 1300);
  h.PaulineVoiceMode.close();
});

test('4 & 5. Décision directe : seg0 suffisant => démarrage immédiat ; seg0 court => attente seg1 puis stop à 2', () => {
  const h = createPiperPrebufferHarness();

  const segs = [
    { kind: 'statement', scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 }, pauseAfterMs: 150 },
    { kind: 'statement', scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 }, pauseAfterMs: 150 },
    { kind: 'statement', scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 }, pauseAfterMs: 0 },
  ];
  const ids = [new Array(60).fill(1), new Array(130).fill(1), new Array(150).fill(1)];

  // Cas seg0 suffisamment long (3400 ms effectif, 2600 ms ONNX => RTF ~0.76) couvrant seg1 long mais dans budget
  const decisionLong = h.evalDecision(
    [{ onnxInferenceMs: 2600, rawPcmMs: 3600, trimmedNominalMs: 3400, effectivePlaybackMs: 3400 }],
    segs,
    [new Array(80).fill(1), new Array(80).fill(1), new Array(150).fill(1)],
    'fr_FR-siwis-low'
  );
  assert.equal(decisionLong.shouldWait, false);
  assert.equal(decisionLong.reason, 'immediate_seg0_sufficient');

  // Cas seg0 court (800 ms effectif, 25 ids) suivi de seg1 modéré dans le plafond (46 ids => déficit ~440 ms <= 800 ms)
  const idsWithinCap = [new Array(25).fill(1), new Array(46).fill(1), new Array(150).fill(1)];
  const decisionShort = h.evalDecision(
    [{ onnxInferenceMs: 620, rawPcmMs: 920, trimmedNominalMs: 800, effectivePlaybackMs: 800 }],
    segs,
    idsWithinCap,
    'fr_FR-siwis-low'
  );
  assert.equal(decisionShort.shouldWait, true);
  assert.equal(decisionShort.reason, 'wait_seg1');

  // Cas seg0 court suivi d'un seg1 dont le déficit dépasse le plafond de 800 ms => démarrage immédiat
  const decisionExceedsCap = h.evalDecision(
    [{ onnxInferenceMs: 620, rawPcmMs: 920, trimmedNominalMs: 800, effectivePlaybackMs: 800 }],
    segs,
    ids,
    'fr_FR-siwis-low'
  );
  assert.equal(decisionExceedsCap.shouldWait, false);
  assert.equal(decisionExceedsCap.reason, 'immediate_deficit_exceeds_cap');

  // Même si seg2 est énorme, à k=2 on ne doit JAMAIS attendre seg2
  const decisionAtLimit = h.evalDecision(
    [
      { onnxInferenceMs: 620, rawPcmMs: 920, trimmedNominalMs: 800, effectivePlaybackMs: 800 },
      { onnxInferenceMs: 1280, rawPcmMs: 1650, trimmedNominalMs: 1550, effectivePlaybackMs: 1550 },
    ],
    segs,
    idsWithinCap,
    'fr_FR-siwis-low',
    'wait_seg1'
  );
  assert.equal(decisionAtLimit.shouldWait, false);
  assert.equal(decisionAtLimit.reason, 'wait_seg1_limit_reached');
});

test('6 & 7. Téléphone ralenti (anciennes bonnes mesures ne masquent pas le ralentissement) et téléphone rapide (pas d’attente inutile)', () => {
  const h = createPiperPrebufferHarness();

  // Injecter 3 anciens runs rapides (RTF 0.72) pour fr_FR-siwis-low
  for (let i = 0; i < 3; i += 1) {
    h.pushHistoricalDiagRun({
      voiceId: 'fr_FR-siwis-low',
      totalAudioMs: 4000,
      rawTotalAudioMs: 4300,
      globalOnnxRtf: 0.72,
      rawOnnxRtf: 0.67,
      sessionColdBeforeBatch: false,
    });
  }

  const segs = [
    { kind: 'statement', scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 }, pauseAfterMs: 120 },
    { kind: 'statement', scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 }, pauseAfterMs: 0 },
  ];
  const ids = [new Array(35).fill(1), new Array(160).fill(1)];

  // Cas 6 : le téléphone vient de ralentir sur seg0 (1200 ms effectif en 1260 ms ONNX => RTF observé 1.05 >= 0.95)
  // L'ancien historique à 0.72 ne doit PAS masquer le ralentissement actuel !
  const slowedDecision = h.evalDecision(
    [{ onnxInferenceMs: 1260, rawPcmMs: 1450, trimmedNominalMs: 1200, effectivePlaybackMs: 1200 }],
    segs,
    ids,
    'fr_FR-siwis-low'
  );
  assert.equal(slowedDecision.shouldWait, false);
  assert.equal(slowedDecision.reason, 'immediate_perf_insufficient');
  assert.ok(slowedDecision.effectivePlaybackRtf >= 0.95);

  // Cas 7 : téléphone rapide (RTF ~0.55) avec seg0 modéré (1800 ms) et seg1 équivalent/un peu plus long (2500 ms)
  const fastHarness = createPiperPrebufferHarness();
  const fastDecision = fastHarness.evalDecision(
    [{ onnxInferenceMs: 990, rawPcmMs: 1950, trimmedNominalMs: 1800, effectivePlaybackMs: 1800 }],
    segs,
    [new Array(60).fill(1), new Array(80).fill(1)],
    'fr_FR-siwis-low'
  );
  assert.equal(fastDecision.shouldWait, false);
  assert.equal(fastDecision.reason, 'immediate_seg0_sufficient');
});

test('8. Annulation de l’appel pendant le préchargement (attente seg1) : arrêt propre et aucun audio planifié après fermeture', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');
  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  const sourcesBefore = h.scheduledSources.length;
  h.setReplySpec({
    reply:
      'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
    emotion: 'joie',
  });
  h.setSegmentPlans([
    { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 8 },
    { rawPcmMs: 1650, onnxInferenceMs: 1300, phonemeCount: 39, wallDelayMs: 220 },
  ]);

  const resolvedBefore = h.workerResolvedEvents.length;
  const turnPromise = h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Dis-moi tout');
  // Attendre que seg0 du NOUVEAU tour soit résolu et que le worker soit en plein calcul de seg1 (dans l'attente bornée)
  await waitUntil(() =>
    h.workerResolvedEvents.slice(resolvedBefore).some((e) => e.segIdx === 0)
  );
  assert.equal(
    h.scheduledSources.length - sourcesBefore,
    0,
    'seg0 ne doit pas encore être planifié pendant l’attente de seg1'
  );

  // Raccrocher pendant l'attente de seg1
  h.getEl('voice-hangup-btn').click();
  await turnPromise;
  await flushTime(240);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(
    h.scheduledSources.length - sourcesBefore,
    0,
    'Aucun segment ne doit être démarré sur Web Audio après annulation'
  );
  const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
  assert.equal(lastTrace.status, 'interrupted');
  assert.equal(lastTrace.interruptedStage, 'piper_onnx');
});

test('9. Erreur de synthèse d’un segment pendant le préchargement : repli propre sans crash ni blocage', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');
  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  h.setReplySpec({
    reply:
      'Coucou ! Voici la deuxième phrase longue qui va déclencher l’attente du segment un et simuler une erreur ONNX.',
    emotion: 'joie',
  });
  h.setSegmentPlans([
    { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
    { rawPcmMs: 1650, phonemeCount: 39, wallDelayMs: 15, failWithError: '[Inférence Tensor] Erreur simulée seg1' },
  ]);

  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test erreur seg1');
  await waitUntil(() => h.browserSpokenTexts.length > 0 && h.PaulineVoiceMode.getState().phase === 'listening');

  assert.ok(
    h.browserSpokenTexts.some((t) => t.includes('deuxième phrase')),
    'Le repli voix navigateur doit prendre le relais proprement quand aucun chunk n’a encore été lu'
  );
  assert.equal(h.PaulineVoiceMode.getState().isOpen, true);
  h.PaulineVoiceMode.close();
});

test('10. Non-régression rendu SMS différé + flush à la fermeture avec préchargement Piper actif', async () => {
  const h = createPiperPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 1000, onnxInferenceMs: 650, wallDelayMs: 4 }],
  });
  await waitUntil(() => h.getStatePiper().status === 'ready');
  h.resetChatDomRebuildCount();

  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');
  assert.equal(h.getChatDomRebuildCount(), 0, 'Pas de rendu DOM au greeting');

  h.setReplySpec({
    reply:
      'Coucou ! On se retrouve tout à l’heure pour dîner ensemble. Prends ton temps sur la route mon cœur.',
    emotion: 'joie',
  });
  h.setSegmentPlans([
    { rawPcmMs: 850, onnxInferenceMs: 650, phonemeCount: 20, wallDelayMs: 5 },
    { rawPcmMs: 3100, onnxInferenceMs: 2400, phonemeCount: 110, wallDelayMs: 8 },
    { rawPcmMs: 2500, onnxInferenceMs: 1900, phonemeCount: 90, wallDelayMs: 8 },
  ]);

  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('À tout à l’heure !');
  await waitUntil(() => h.getDiagRuns().length >= 2);
  assert.equal(h.getChatDomRebuildCount(), 0, 'Zéro reconstruction DOM pendant l’appel vocal Piper');

  h.getEl('voice-hangup-btn').click();
  await flushTime(30);
  assert.equal(h.getChatDomRebuildCount(), 1, 'Exactement une reconstruction DOM au flush après raccrochage');
  assert.equal(h.getStoredMessages().length, 3);

  // Vérifier ensuite un SMS normal -> rendu immédiat (envoi + réponse = 2 rendus)
  h.resetChatDomRebuildCount();
  h.setReplySpec({ reply: 'Oui je t’attends !', emotion: 'joie' });
  h.setSegmentPlans([{ rawPcmMs: 1300, onnxInferenceMs: 900, wallDelayMs: 5 }]);
  const chatInput = h.getEl('chat-input');
  const chatForm = h.getEl('chat-form');
  chatInput.value = 'J’arrive dans dix minutes';
  chatForm.dispatchEvent({ type: 'submit', preventDefault() {} });

  await waitUntil(() => h.getStoredMessages().length === 5 && h.getDiagRuns().length >= 3);
  assert.equal(h.getChatDomRebuildCount(), 2, 'Le mode SMS conserve ses 2 rendus immédiats');

  // Vérifier que les rapports en mémoire contiennent bien les nouvelles métriques sans texte
  const delayReport = h.getVoiceDelayReportText();
  const diagReport = h.getPiperDiagReportText();
  assert.ok(delayReport.includes('seg0AudioEff='));
  assert.ok(delayReport.includes('seg1Onnx='));
  assert.ok(diagReport.includes('prebufWait='));
  assert.ok(!delayReport.includes('J’arrive dans dix minutes'));
  assert.ok(!diagReport.includes('J’arrive dans dix minutes'));
});
