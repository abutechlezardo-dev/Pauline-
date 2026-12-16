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

function flushTime(ms = 25) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushTime(10);
  }
  assert.ok(predicate(), 'Condition non satisfaite dans le délai imparti');
}

function makeAudioSamples(durationMs, sampleRate = 16000, leadSilenceMs = 40, trailSilenceMs = 40) {
  const totalSamples = Math.max(800, Math.round((durationMs / 1000) * sampleRate));
  const leadSamples = Math.round((leadSilenceMs / 1000) * sampleRate);
  const trailSamples = Math.round((trailSilenceMs / 1000) * sampleRate);
  const out = new Float32Array(totalSamples);
  const activeEnd = Math.max(leadSamples + 100, totalSamples - trailSamples);
  for (let i = leadSamples; i < activeEnd; i += 1) {
    out[i] = 0.22 * Math.sin(i * 0.08);
  }
  return out;
}

function createTimeoutPrebufferHarness(options = {}) {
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

  // Timer tracker to verify zero residual timers on early resolution, cancel, or error
  const activeTimeoutEntries = new Map();
  const allTimeoutEntries = [];
  let timerSeq = 0;
  const trackedSetTimeout = (fn, delay = 0, ...args) => {
    const token = ++timerSeq;
    const stack = String(new Error().stack || '');
    const entry = {
      token,
      delay: Number(delay || 0),
      createdAtPerfMs: performance.now(),
      isPrebufferTimer: stack.includes('awaitPiperPrebufferWithTimeout'),
      cleared: false,
      fired: false,
    };
    allTimeoutEntries.push(entry);
    const nativeId = setTimeout(() => {
      entry.fired = true;
      activeTimeoutEntries.delete(nativeId);
      fn(...args);
    }, delay);
    activeTimeoutEntries.set(nativeId, entry);
    return nativeId;
  };
  const trackedClearTimeout = (nativeId) => {
    const entry = activeTimeoutEntries.get(nativeId);
    if (entry) {
      entry.cleared = true;
      activeTimeoutEntries.delete(nativeId);
    }
    clearTimeout(nativeId);
  };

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
      piperReadyHint: true,
      piperSpeechSpeed: 1.0,
    })
  );
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify(options.initialMessages || []));
  storageMap.set('pauline_pwa_memories_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify([]));

  const scheduledSources = [];
  let audioCtxTimeSec = 10.0;
  let audioCtxTimeAdvanceTimer = null;

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.baseLatency = 0.01;
      this.outputLatency = 0.02;
      this.destination = {};
      if (!audioCtxTimeAdvanceTimer) {
        audioCtxTimeAdvanceTimer = setInterval(() => {
          audioCtxTimeSec += 0.008;
        }, 8);
      }
    }
    get currentTime() {
      return audioCtxTimeSec;
    }
    async resume() {
      this.state = 'running';
    }
    createBuffer(_ch, len, rate) {
      const data = new Float32Array(len);
      return {
        duration: len / rate,
        sampleRate: rate,
        length: len,
        getChannelData: () => data,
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
    createBiquadFilter() {
      return {
        type: 'highshelf',
        frequency: { value: 2800 },
        gain: { value: 0 },
        connect() {},
        disconnect() {},
      };
    }
    createAnalyser() {
      return {
        fftSize: 256,
        getByteTimeDomainData(buf) {
          buf.fill(128);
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
        onended: null,
        stopped: false,
        startedAt: null,
        scheduledPerfMs: null,
        connect() {},
        disconnect() {},
        start(when = 0) {
          this.startedAt = when;
          this.scheduledPerfMs = performance.now();
          scheduledSources.push(this);
          const delayMs = Math.max(8, Math.min(40, Math.round((this.buffer ? this.buffer.duration : 0.4) * 18)));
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
  let segmentPlans = options.segmentPlans || [];
  let workerQueue = Promise.resolve();
  const workerResolvedEvents = [];
  const workerCancelledRuns = new Set();
  const workerSeqByRun = new Map();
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
          if (typeof plan.waitBeforeResolve === 'function') {
            await plan.waitBeforeResolve({ runId, segIdx });
          } else {
            const delayMs = Number(plan.wallDelayMs || 5);
            if (delayMs > 0) {
              await flushTime(delayMs);
            }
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
            plan.onResolved({
              runId,
              segIdx,
              scheduledSourcesCount: scheduledSources.length,
            });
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

  class MockRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
    }
    start() {}
    stop() {
      if (typeof this.onend === 'function') this.onend();
    }
    abort() {
      if (typeof this.onend === 'function') this.onend();
    }
  }

  const documentListeners = {};
  const documentObj = {
    body: { classList: makeClassList() },
    hidden: false,
    getElementById: (id) => getEl(id),
    querySelector: () => null,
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
    requestAnimationFrame: (cb) => trackedSetTimeout(cb, 0),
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

  const mockConsole = {
    ...console,
    info: () => {},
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
        const chosen = isGreeting ? { reply: 'Allô ?', emotion: 'neutre' } : nextReplySpec;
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
    setTimeout: trackedSetTimeout,
    clearTimeout: trackedClearTimeout,
    setInterval: () => 1,
    clearInterval() {},
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  const prebufferDecisionCallPattern =
    /finalPrebufferDecision = evaluatePiperPrebufferDecision\(\s*prebuffered,\s*segments,\s*phonemeIdsPerChunk,\s*activeSpec\.id,\s*priorPrebufferReason\s*\);/;
  assert.ok(
    prebufferDecisionCallPattern.test(appCode),
    'Appel evaluatePiperPrebufferDecision introuvable dans app.js pour instrumentation test'
  );
  const instrumentedAppCode = appCode
    .replace(
      prebufferDecisionCallPattern,
      'finalPrebufferDecision = __recordPrebufferDecision(evaluatePiperPrebufferDecision(\n            prebuffered,\n            segments,\n            phonemeIdsPerChunk,\n            activeSpec.id,\n            priorPrebufferReason\n          ));'
    )
    .replace(
      /init\(\);\s*\}\)\(\);\s*$/,
      'const __recordedPrebufferDecisions = [];\n  function __recordPrebufferDecision(d) { if (d) __recordedPrebufferDecisions.push(d); return d; }\n  window.__testHooks = { state, PIPER_PREBUFFER_MAX_WAIT_MS, PIPER_PREBUFFER_MAX_CHUNKS, evaluatePiperPrebufferDecision, shouldPrebufferMorePiperChunks, resolvePiperAdaptiveRtf, stopSpeaking, formatVoiceDelayReport, formatPiperDiagReport, prebufferDecisions: __recordedPrebufferDecisions };\n  init();\n})();'
    );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));
  assert.ok(instrumentedAppCode.includes('__recordPrebufferDecision('));

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  const inspect = (expr) => vm.runInContext(expr, ctx);

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    getEl,
    scheduledSources,
    workerResolvedEvents,
    phonemizeBatchRuns,
    browserSpokenTexts,
    getActiveTimersCount: () => activeTimeoutEntries.size,
    getActiveTimerDelays: () => Array.from(activeTimeoutEntries.values()).map((e) => e.delay),
    getActivePrebufferTimersCount: () =>
      Array.from(activeTimeoutEntries.values()).filter((e) => e.isPrebufferTimer).length,
    getPrebufferTimersHistory: () => allTimeoutEntries.filter((e) => e.isPrebufferTimer),
    getPrebufferDecisions: () => inspect('window.__testHooks.prebufferDecisions'),
    getLastWaitDecision: () => {
      const decisions = inspect('window.__testHooks.prebufferDecisions');
      for (let i = decisions.length - 1; i >= 0; i -= 1) {
        if (decisions[i] && decisions[i].reason === 'wait_seg1') return decisions[i];
      }
      return null;
    },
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
    getConstants: () => ({
      maxWaitMs: inspect('window.__testHooks.PIPER_PREBUFFER_MAX_WAIT_MS'),
      maxChunks: inspect('window.__testHooks.PIPER_PREBUFFER_MAX_CHUNKS'),
    }),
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
    stopSpeakingDirect: () => inspect('window.__testHooks.stopSpeaking()'),
    getVoiceDelayReportText: () => vm.runInContext('window.__testHooks.formatVoiceDelayReport()', ctx),
    getPiperDiagReportText: () => vm.runInContext('window.__testHooks.formatPiperDiagReport()', ctx),
    destroy: () => {
      if (audioCtxTimeAdvanceTimer) clearInterval(audioCtxTimeAdvanceTimer);
    },
  };
}

test('1. Tour 11 simulé (seg0=3,8s, seg1=6,1s ONNX) : démarrage immédiat (immediate_deficit_exceeds_cap), 0 perte et 0 doublon', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    assert.equal(h.getConstants().maxWaitMs, 800);
    assert.equal(h.getConstants().maxChunks, 2);
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    let seg0ScheduledBeforeSeg1Resolved = false;

    h.setReplySpec({
      reply:
        'Je repense encore à toute cette belle journée passée ensemble au bord de l’eau. Maintenant il faut que je te raconte en détail tout ce que j’ai préparé pour notre grand voyage de cet été.',
      emotion: 'tendresse',
    });
    h.setSegmentPlans([
      { rawPcmMs: 3863.5, onnxInferenceMs: 3020, phonemeCount: 89, wallDelayMs: 8 },
      {
        rawPcmMs: 7200,
        onnxInferenceMs: 6067.2,
        phonemeCount: 165,
        wallDelayMs: 45,
        onResolved: ({ scheduledSourcesCount }) => {
          seg0ScheduledBeforeSeg1Resolved = scheduledSourcesCount - sourcesBefore >= 1;
        },
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Raconte-moi le Tour 11');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    assert.equal(lastRun.segments.length, 2);
    assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1');
    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferWaitMs, 0);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'immediate_deficit_exceeds_cap');
    assert.ok(lastRun.seg0EffectiveAudioMs >= 3700 && lastRun.seg0EffectiveAudioMs <= 3900);
    assert.equal(lastRun.seg1OnnxMs, 6067.2);
    assert.ok(lastRun.seg1RemainingAfterPrebufferMs > 0);
    assert.equal(seg0ScheduledBeforeSeg1Resolved, true, 'seg0 doit démarrer AVANT la fin ONNX de seg1');
    assert.equal(h.scheduledSources.length - sourcesBefore, 2, 'Exactement 2 segments planifiés (0 doublon, 0 perte)');

    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    assert.equal(lastTrace.status, 'completed');
    assert.equal(lastTrace.piper.prebufferDecisionReason, 'immediate_deficit_exceeds_cap');
    assert.equal(lastTrace.piper.prebufferTimedOut, false);
    assert.equal(lastTrace.piper.prebufferWaitMs, 0);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('2. seg0 court et seg1 > plafond adaptatif (déficit estimé compatible < 800 ms) : expiration propre du timer (wait_seg1_timeout) selon min(800, ceil(deficit)) - écoulé', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const prebufTimersBefore = h.getPrebufferTimersHistory().length;
    const resolvedBefore = h.workerResolvedEvents.length;
    let seg0ScheduledBeforeSeg1Resolved = false;

    h.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    // seg0 = 880 ms (effective ~800 ms, 21 ids), seg1 estimé ~1410 ms (39 ids => deficit ~680-700 ms dans [300..800]),
    // mais en temps réel wallDelayMs = 980 ms (> plafond adaptatif) pour déclencher wait_seg1_timeout !
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      {
        rawPcmMs: 1650,
        onnxInferenceMs: 1380,
        phonemeCount: 39,
        wallDelayMs: 980,
        onResolved: ({ scheduledSourcesCount }) => {
          seg0ScheduledBeforeSeg1Resolved = scheduledSourcesCount - sourcesBefore === 1;
        },
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Tu viens ?');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const waitDecision = h.getLastWaitDecision();
    assert.ok(waitDecision, 'Une décision wait_seg1 doit être enregistrée');
    const expectedCapMs = Math.max(0, Math.min(800, Math.ceil(waitDecision.projectedDeficitMs)));
    assert.ok(expectedCapMs > 300 && expectedCapMs < 800, `expectedCapMs=${expectedCapMs}`);
    assert.equal(waitDecision.maxWaitMs, expectedCapMs);

    const prebufTimers = h.getPrebufferTimersHistory().slice(prebufTimersBefore);
    assert.equal(prebufTimers.length, 1);
    const seg0ResolvedEv = h.workerResolvedEvents.slice(resolvedBefore).find((e) => e.segIdx === 0);
    assert.ok(seg0ResolvedEv);
    const elapsedSinceSeg0Ms = Math.max(0, prebufTimers[0].createdAtPerfMs - seg0ResolvedEv.resolvedPerfMs);
    const expectedTimerMs = Math.max(0, expectedCapMs - elapsedSinceSeg0Ms);
    assert.ok(
      prebufTimers[0].delay <= expectedCapMs && Math.abs(prebufTimers[0].delay - expectedTimerMs) <= 20,
      `timerDelay=${prebufTimers[0].delay}, expectedTimerMs=${expectedTimerMs}, expectedCapMs=${expectedCapMs}`
    );
    assert.equal(prebufTimers[0].fired, true);

    assert.equal(lastRun.segments.length, 2);
    assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1');
    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferTimedOut, true);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(
      lastRun.prebufferWaitMs >= expectedCapMs - 20 && lastRun.prebufferWaitMs <= expectedCapMs + 160 && lastRun.prebufferWaitMs < 800,
      `prebufferWaitMs=${lastRun.prebufferWaitMs}, expectedCapMs=${expectedCapMs}`
    );
    assert.ok(lastRun.seg1RemainingAfterPrebufferMs >= 100);
    assert.equal(seg0ScheduledBeforeSeg1Resolved, true, 'seg0 doit être planifié dès expiration du plafond adaptatif avant fin seg1');
    assert.equal(h.scheduledSources.length - sourcesBefore, 2, 'seg1 ne doit pas être perdu ni lu deux fois');

    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    assert.equal(lastTrace.status, 'completed');
    assert.equal(lastTrace.piper.prebufferTimedOut, true);
    assert.equal(lastTrace.piper.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(
      lastTrace.durations.t7MinusT6bMs >= expectedCapMs - 20 && lastTrace.durations.t7MinusT6bMs <= expectedCapMs + 160 && lastTrace.durations.t7MinusT6bMs < 800,
      `t7MinusT6bMs=${lastTrace.durations.t7MinusT6bMs}, expectedCapMs=${expectedCapMs}`
    );
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('3. seg0 court et seg1 terminé avant plafond adaptatif : wait_seg1_complete, 2 segments préchargés, 0 timer résiduel', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const prebufTimersBefore = h.getPrebufferTimersHistory().length;
    const resolvedBefore = h.workerResolvedEvents.length;
    h.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      { rawPcmMs: 1650, onnxInferenceMs: 1280, phonemeCount: 39, wallDelayMs: 60 },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Alors ?');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const waitDecision = h.getLastWaitDecision();
    assert.ok(waitDecision);
    const expectedCapMs = Math.max(0, Math.min(800, Math.ceil(waitDecision.projectedDeficitMs)));
    assert.equal(waitDecision.maxWaitMs, expectedCapMs);

    assert.equal(lastRun.prebufferedChunks, 2);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_complete');
    assert.ok(lastRun.prebufferWaitMs >= 45 && lastRun.prebufferWaitMs < expectedCapMs);
    assert.equal(lastRun.seg1RemainingAfterPrebufferMs, 0);
    assert.equal(h.scheduledSources.length - sourcesBefore, 2);
    const prebufTimers = h.getPrebufferTimersHistory().slice(prebufTimersBefore);
    assert.ok(prebufTimers.length >= 1, 'Un timer de préchargement doit avoir été créé');
    const seg0ResolvedEv = h.workerResolvedEvents.slice(resolvedBefore).find((e) => e.segIdx === 0);
    assert.ok(seg0ResolvedEv);
    const elapsedSinceSeg0Ms = Math.max(0, prebufTimers[0].createdAtPerfMs - seg0ResolvedEv.resolvedPerfMs);
    const expectedTimerMs = Math.max(0, expectedCapMs - elapsedSinceSeg0Ms);
    assert.ok(
      prebufTimers.every((t) => t.delay > 0 && t.delay <= expectedCapMs && Math.abs(t.delay - expectedTimerMs) <= 20),
      `Timer adaptatif attendu ~${expectedTimerMs} ms (cap=${expectedCapMs})`
    );
    assert.ok(
      prebufTimers.every((t) => t.cleared && !t.fired),
      'Le timer de préchargement doit être annulé sans expirer après résolution rapide'
    );
    assert.equal(
      h.getActivePrebufferTimersCount(),
      0,
      'Aucun timer de préchargement ne doit rester actif après résolution rapide'
    );
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('4. Quasi-simultanéité : résolution de synthPromises[1] juste à la frontière des 800 ms => propriétaire unique (0 doublon, 0 perte)', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    // Tester plusieurs tours proches de 800 ms (796 ms, 800 ms, 806 ms) pour couvrir les deux côtés de la course
    for (const seg1DelayMs of [796, 800, 806]) {
      const sourcesBefore = h.scheduledSources.length;
      const runsBefore = h.getDiagRuns().length;
      h.setReplySpec({
        reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
        emotion: 'joie',
      });
      h.setSegmentPlans([
        { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
        { rawPcmMs: 1650, onnxInferenceMs: 1300, phonemeCount: 39, wallDelayMs: seg1DelayMs },
      ]);

      await h.PaulineVoiceMode.__testHooks.dispatchUserTurn(`Test frontière ${seg1DelayMs}`);
      await waitUntil(() => h.getDiagRuns().length >= runsBefore + 1);

      const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
      assert.equal(lastRun.segments.length, 2);
      assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1');
      assert.equal(
        h.scheduledSources.length - sourcesBefore,
        2,
        `Exactement 2 sources planifiées (0 doublon / 0 perte) pour delay=${seg1DelayMs}ms`
      );
      if (lastRun.prebufferTimedOut) {
        assert.equal(lastRun.prebufferedChunks, 1);
        assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
      } else {
        assert.equal(lastRun.prebufferedChunks, 2);
        assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_complete');
      }
    }
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('5. Annulation pendant le timer par stopSpeaking() : timer annulé, 0 audio planifié après annulation, trace interrupted', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const resolvedBefore = h.workerResolvedEvents.length;
    const prebufTimersBefore = h.getPrebufferTimersHistory().length;
    let releaseSeg1 = null;

    h.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      {
        rawPcmMs: 1650,
        onnxInferenceMs: 1300,
        phonemeCount: 39,
        waitBeforeResolve: () =>
          new Promise((resolve) => {
            releaseSeg1 = resolve;
          }),
      },
    ]);

    const turnPromise = h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Stop pendant timer');
    await waitUntil(() => h.workerResolvedEvents.slice(resolvedBefore).some((e) => e.segIdx === 0));
    await waitUntil(() => h.getActivePrebufferTimersCount() >= 1);
    assert.equal(h.scheduledSources.length - sourcesBefore, 0);

    // Annulation directe via stopSpeaking / raccrochage pendant la fenêtre adaptative
    h.PaulineVoiceMode.close();
    if (releaseSeg1) releaseSeg1();
    await turnPromise;
    await flushTime(50);

    const waitDecision = h.getLastWaitDecision();
    assert.ok(waitDecision);
    const expectedCapMs = Math.max(0, Math.min(800, Math.ceil(waitDecision.projectedDeficitMs)));
    assert.equal(waitDecision.maxWaitMs, expectedCapMs);

    const prebufTimers = h.getPrebufferTimersHistory().slice(prebufTimersBefore);
    assert.ok(prebufTimers.length >= 1);
    assert.ok(
      prebufTimers.every((t) => t.delay > 0 && t.delay <= expectedCapMs),
      'Le timer annulé doit respecter min(800, ceil(projectedDeficitMs))'
    );
    assert.ok(
      prebufTimers.every((t) => t.cleared && !t.fired),
      'Le timer de préchargement doit être immédiatement nettoyé par clearTimeout sans jamais expirer'
    );
    assert.equal(
      h.getActivePrebufferTimersCount(),
      0,
      'Aucun timer de préchargement résiduel après annulation'
    );
    assert.equal(h.scheduledSources.length - sourcesBefore, 0, 'Aucun audio planifié après annulation');
    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    assert.equal(lastTrace.status, 'interrupted');
    assert.equal(lastTrace.interruptedStage, 'piper_onnx');
  } finally {
    h.destroy();
  }
});

test('6. Erreur ONNX du segment 1 avant expiration du timer : nettoyage du timer et repli navigateur propre', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const prebufTimersBefore = h.getPrebufferTimersHistory().length;
    h.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      {
        rawPcmMs: 1650,
        onnxInferenceMs: 1300,
        phonemeCount: 39,
        wallDelayMs: 45,
        failWithError: '[Inférence Tensor] Erreur simulée avant timeout adaptatif',
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test erreur avant timeout');
    await waitUntil(() => h.browserSpokenTexts.length > 0 && h.PaulineVoiceMode.getState().phase === 'listening');

    const waitDecision = h.getLastWaitDecision();
    assert.ok(waitDecision);
    const expectedCapMs = Math.max(0, Math.min(800, Math.ceil(waitDecision.projectedDeficitMs)));
    assert.equal(waitDecision.maxWaitMs, expectedCapMs);

    const prebufTimers = h.getPrebufferTimersHistory().slice(prebufTimersBefore);
    assert.ok(prebufTimers.length >= 1);
    assert.ok(
      prebufTimers.every((t) => t.delay > 0 && t.delay <= expectedCapMs),
      'Le timer nettoyé sur erreur doit respecter min(800, ceil(projectedDeficitMs))'
    );
    assert.ok(
      prebufTimers.every((t) => t.cleared && !t.fired),
      'Le timer de préchargement doit être annulé dès l’erreur seg1'
    );
    assert.equal(
      h.getActivePrebufferTimersCount(),
      0,
      'Aucun timer résiduel après erreur seg1'
    );
    assert.ok(h.browserSpokenTexts.some((t) => t.includes('soleil couchant')));
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('7. Erreur ou annulation APRÈS expiration du timer : sortie propre sans crash ni audio résiduel', async () => {
  // 7a : erreur ONNX sur seg1 après expiration du timer (seg0 déjà lancé)
  const hErr = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => hErr.getStatePiper().status === 'ready');
    assert.equal(hErr.PaulineVoiceMode.open(), true);
    await waitUntil(() => hErr.getStoredMessages().length === 1 && hErr.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = hErr.scheduledSources.length;
    hErr.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    hErr.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      {
        rawPcmMs: 1650,
        onnxInferenceMs: 1300,
        phonemeCount: 39,
        wallDelayMs: 920,
        failWithError: '[Inférence Tensor] Erreur simulée après 800 ms',
      },
    ]);

    await hErr.PaulineVoiceMode.__testHooks.dispatchUserTurn('Erreur après timeout');
    await waitUntil(() => hErr.PaulineVoiceMode.getState().phase === 'listening');

    assert.equal(hErr.scheduledSources.length - sourcesBefore, 1, 'Seul seg0 a été planifié avant erreur seg1');
    const traceErr = hErr.getVoiceDelayTraces()[hErr.getVoiceDelayTraces().length - 1];
    assert.equal(traceErr.status, 'incomplete');
    assert.equal(traceErr.incompleteReason, 'piper_error_mid_playback');
    assert.equal(traceErr.piper.prebufferTimedOut, true);
    hErr.PaulineVoiceMode.close();
  } finally {
    hErr.destroy();
  }

  // 7b : annulation pendant le calcul de seg1 APRÈS expiration du timer (seg0 déjà lancé)
  const hCancel = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => hCancel.getStatePiper().status === 'ready');
    assert.equal(hCancel.PaulineVoiceMode.open(), true);
    await waitUntil(() => hCancel.getStoredMessages().length === 1 && hCancel.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = hCancel.scheduledSources.length;
    let releaseSeg1AfterCancel = null;
    hCancel.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    hCancel.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      {
        rawPcmMs: 1650,
        onnxInferenceMs: 1300,
        phonemeCount: 39,
        waitBeforeResolve: () =>
          new Promise((resolve) => {
            releaseSeg1AfterCancel = resolve;
          }),
      },
    ]);

    const turnPromise = hCancel.PaulineVoiceMode.__testHooks.dispatchUserTurn('Annulation après timeout');
    // Attendre que seg0 soit planifié après le timeout de 800 ms alors que seg1 attend encore
    await waitUntil(() => hCancel.scheduledSources.length - sourcesBefore === 1);
    assert.equal(hCancel.getVoiceDelayTraces()[hCancel.getVoiceDelayTraces().length - 1].piper.prebufferTimedOut, true);

    hCancel.stopSpeakingDirect();
    if (releaseSeg1AfterCancel) releaseSeg1AfterCancel();
    await turnPromise;
    await flushTime(50);

    assert.equal(hCancel.scheduledSources.length - sourcesBefore, 1, 'seg1 ne doit jamais être planifié après stopSpeaking');
    const traceCancel = hCancel.getVoiceDelayTraces()[hCancel.getVoiceDelayTraces().length - 1];
    assert.equal(traceCancel.status, 'interrupted');
    assert.equal(traceCancel.interruptedStage, 'audio_playback');
    hCancel.PaulineVoiceMode.close();
  } finally {
    hCancel.destroy();
  }
});

test('8. Réponse à un seul segment : démarrage immédiat sans timer ni attente', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    h.setReplySpec({ reply: 'Oui, avec plaisir !', emotion: 'joie' });
    h.setSegmentPlans([{ rawPcmMs: 1400, onnxInferenceMs: 950, phonemeCount: 30, wallDelayMs: 5 }]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('D’accord ?');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    assert.equal(lastRun.segments.length, 1);
    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferWaitMs, 0);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'immediate_single_segment');
    assert.equal(lastRun.seg1OnnxMs, null);
    assert.equal(lastRun.seg1RemainingAfterPrebufferMs, null);
    assert.equal(h.scheduledSources.length - sourcesBefore, 1);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('9. Réponse multi-segments (5 segments après Phase 4) avec timeout sur seg1 : tous les segments sont lus dans l’ordre (0,1,2,3,4)', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const prebufTimersBefore = h.getPrebufferTimersHistory().length;
    const resolvedBefore = h.workerResolvedEvents.length;
    h.setReplySpec({
      reply:
        'Oui ! Je suis vraiment super contente de te retrouver enfin à la maison ce soir. Au bureau toute mon équipe a couru partout pour terminer ce grand dossier urgent. Ensuite je suis passée prendre de superbes fraises bien sucrées chez le primeur du quartier. Tu veux qu’on prépare un délicieux dessert tous les deux devant notre série ?',
      emotion: 'joie',
    });
    // Après Phase 4 (FIRST_SEG_MERGE_MAX_CHARS = 75), "Oui !" (4 car.) ne fusionne plus avec
    // "Je suis vraiment super contente..." (74 car., total 79 > 75) -> 5 segments (0..4).
    // seg0 ("Oui!") est court ; seg1 estimé modéré (39 ids) mais réel > plafond adaptatif => timeout -> lecture seg0 puis seg1..seg4 dans l'ordre.
    const expectedPhonemeCounts = [21, 39, 70, 80, 65];
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: expectedPhonemeCounts[0], wallDelayMs: 5 },
      { rawPcmMs: 1650, onnxInferenceMs: 1350, phonemeCount: expectedPhonemeCounts[1], wallDelayMs: 920 },
      { rawPcmMs: 2400, onnxInferenceMs: 1850, phonemeCount: expectedPhonemeCounts[2], wallDelayMs: 10 },
      { rawPcmMs: 2600, onnxInferenceMs: 2000, phonemeCount: expectedPhonemeCounts[3], wallDelayMs: 10 },
      { rawPcmMs: 2100, onnxInferenceMs: 1600, phonemeCount: expectedPhonemeCounts[4], wallDelayMs: 10 },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Raconte tout !');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const lastBatch = h.phonemizeBatchRuns[h.phonemizeBatchRuns.length - 1];
    assert.ok(lastBatch && lastBatch.chunks);
    const batchChunks = Array.from(lastBatch.chunks);
    assert.equal(batchChunks.length, 5, 'La segmentation Phase 4 produit 5 segments distincts');
    assert.deepEqual(batchChunks, [
      'Oui!',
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
      batchChunks.map((c) => c.length)
    );
    assert.deepEqual(
      Array.from(lastRun.segments.map((s) => s.phonemeCount)),
      expectedPhonemeCounts
    );
    assert.deepEqual(
      Array.from(lastRun.segments.map((s) => s.kind)),
      ['exclamation', 'statement', 'statement', 'statement', 'question']
    );

    const waitDecision = h.getLastWaitDecision();
    assert.ok(waitDecision);
    const expectedCapMs = Math.max(0, Math.min(800, Math.ceil(waitDecision.projectedDeficitMs)));
    assert.ok(expectedCapMs > 300 && expectedCapMs < 800, `expectedCapMs=${expectedCapMs}`);
    assert.equal(waitDecision.maxWaitMs, expectedCapMs);

    const prebufTimers = h.getPrebufferTimersHistory().slice(prebufTimersBefore);
    assert.equal(prebufTimers.length, 1);
    const seg0ResolvedEv = h.workerResolvedEvents.slice(resolvedBefore).find((e) => e.segIdx === 0);
    assert.ok(seg0ResolvedEv);
    const elapsedSinceSeg0Ms = Math.max(0, prebufTimers[0].createdAtPerfMs - seg0ResolvedEv.resolvedPerfMs);
    const expectedTimerMs = Math.max(0, expectedCapMs - elapsedSinceSeg0Ms);
    assert.ok(
      prebufTimers[0].delay <= expectedCapMs && Math.abs(prebufTimers[0].delay - expectedTimerMs) <= 20,
      `timerDelay=${prebufTimers[0].delay}, expectedTimerMs=${expectedTimerMs}`
    );

    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferTimedOut, true);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(
      lastRun.prebufferWaitMs >= expectedCapMs - 20 && lastRun.prebufferWaitMs <= expectedCapMs + 160 && lastRun.prebufferWaitMs < 800,
      `prebufferWaitMs=${lastRun.prebufferWaitMs}, expectedCapMs=${expectedCapMs}`
    );
    assert.ok(lastRun.seg1RemainingAfterPrebufferMs >= 100);
    assert.equal(h.scheduledSources.length - sourcesBefore, 5);

    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    assert.equal(lastTrace.status, 'completed');
    assert.equal(lastTrace.piper.prebufferTimedOut, true);
    assert.equal(lastTrace.piper.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(
      lastTrace.durations.t7MinusT6bMs >= expectedCapMs - 20 && lastTrace.durations.t7MinusT6bMs <= expectedCapMs + 160,
      `t7MinusT6bMs=${lastTrace.durations.t7MinusT6bMs}, expectedCapMs=${expectedCapMs}`
    );
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('10. Non-régression rendu SMS différé, traces T0–T8 en RAM sans texte et métriques timeout', async () => {
  const h = createTimeoutPrebufferHarness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    h.resetChatDomRebuildCount();

    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');
    assert.equal(h.getChatDomRebuildCount(), 0);

    h.setReplySpec({
      reply: 'Coucou ! Je repensais justement à notre dernière grande promenade au bord de la mer sous le soleil couchant.',
      emotion: 'joie',
    });
    h.setSegmentPlans([
      { rawPcmMs: 880, onnxInferenceMs: 680, phonemeCount: 21, wallDelayMs: 5 },
      { rawPcmMs: 1650, onnxInferenceMs: 1320, phonemeCount: 39, wallDelayMs: 910 },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Message secret vocal');
    await waitUntil(() => h.getDiagRuns().length >= 2);
    assert.equal(h.getChatDomRebuildCount(), 0, 'Aucun rendu DOM pendant l’appel vocal');

    h.getEl('voice-hangup-btn').click();
    await flushTime(30);
    assert.equal(h.getChatDomRebuildCount(), 1, 'Flush différé exécuté exactement une fois à la fermeture');

    // SMS normal après fermeture -> 2 rendus immédiats
    h.resetChatDomRebuildCount();
    h.setReplySpec({ reply: 'C’est noté !', emotion: 'joie' });
    h.setSegmentPlans([{ rawPcmMs: 1200, onnxInferenceMs: 850, wallDelayMs: 5 }]);
    const chatInput = h.getEl('chat-input');
    const chatForm = h.getEl('chat-form');
    chatInput.value = 'Texte privé SMS';
    chatForm.dispatchEvent({ type: 'submit', preventDefault() {} });

    await waitUntil(() => h.getStoredMessages().length === 5 && h.getDiagRuns().length >= 3);
    assert.equal(h.getChatDomRebuildCount(), 2);

    const delayReport = h.getVoiceDelayReportText();
    const diagReport = h.getPiperDiagReportText();
    assert.ok(delayReport.includes('wait_seg1_timeout, timeout'));
    assert.ok(delayReport.includes('seg1Restant='));
    assert.ok(diagReport.includes('wait_seg1_timeout, timeout'));
    assert.ok(diagReport.includes('seg1Restant='));
    assert.ok(!delayReport.includes('Message secret vocal'));
    assert.ok(!delayReport.includes('Texte privé SMS'));
    assert.ok(!diagReport.includes('soleil couchant'));
  } finally {
    h.destroy();
  }
});
