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

function makeAudioSamples(durationMs, sampleRate = 16000) {
  const totalSamples = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const out = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) {
    out[i] = 0.08;
  }
  return out;
}

function makeSpeechResultEvent(items) {
  const results = items.map((item) => {
    const res = {
      isFinal: Boolean(item.isFinal),
      length: 1,
      0: { transcript: String(item.transcript || '') },
      item: (idx) => (idx === 0 ? { transcript: String(item.transcript || '') } : null),
    };
    return res;
  });
  results.item = (idx) => results[idx] || null;
  return { results };
}

function createPhase6aHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  // Virtual deterministic clock for instant execution of timers & >30s staleness tests
  let virtualClockMs = 1000;
  const baseEpochMs = options.initialEpochMs || Date.UTC(2026, 6, 15, 15, 0, 0);
  let nextTimerId = 1;
  const timers = new Map();

  function vSetTimeout(fn, delayMs = 0, ...args) {
    const id = (nextTimerId += 1);
    const safeDelay = Math.max(0, Number(delayMs) || 0);
    timers.set(id, {
      id,
      fn,
      args,
      fireAt: virtualClockMs + safeDelay,
      interval: null,
    });
    return id;
  }

  function vClearTimeout(id) {
    timers.delete(id);
  }

  function vSetInterval(fn, intervalMs = 1000, ...args) {
    const id = (nextTimerId += 1);
    const safeMs = Math.max(10, Number(intervalMs) || 1000);
    timers.set(id, {
      id,
      fn,
      args,
      fireAt: virtualClockMs + safeMs,
      interval: safeMs,
    });
    return id;
  }

  function vClearInterval(id) {
    timers.delete(id);
  }

  const RealDate = Date;
  function MockDate(...args) {
    const nowEpoch = baseEpochMs + virtualClockMs;
    if (!(this instanceof MockDate)) {
      return args.length === 0 ? new RealDate(nowEpoch).toString() : RealDate(...args);
    }
    if (args.length === 0) return new RealDate(nowEpoch);
    return new RealDate(...args);
  }
  MockDate.now = () => baseEpochMs + virtualClockMs;
  MockDate.UTC = RealDate.UTC;
  MockDate.parse = RealDate.parse;
  MockDate.prototype = RealDate.prototype;

  const mockPerf = {
    timeOrigin: baseEpochMs,
    now: () => virtualClockMs,
  };

  async function flushMicrotasks(rounds = 8) {
    for (let i = 0; i < rounds; i += 1) {
      await Promise.resolve();
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  async function advanceTime(ms) {
    const targetMs = virtualClockMs + Math.max(0, Number(ms) || 0);
    await flushMicrotasks(4);
    while (true) {
      let earliest = null;
      for (const entry of timers.values()) {
        if (entry.fireAt <= targetMs) {
          if (!earliest || entry.fireAt < earliest.fireAt || (entry.fireAt === earliest.fireAt && entry.id < earliest.id)) {
            earliest = entry;
          }
        }
      }
      if (!earliest) break;
      virtualClockMs = Math.max(virtualClockMs, earliest.fireAt);
      if (earliest.interval !== null) {
        earliest.fireAt = virtualClockMs + earliest.interval;
      } else {
        timers.delete(earliest.id);
      }
      if (typeof earliest.fn === 'function') {
        earliest.fn(...earliest.args);
      }
      await flushMicrotasks(6);
    }
    virtualClockMs = Math.max(virtualClockMs, targetMs);
    await flushMicrotasks(4);
  }

  const domMap = new Map();
  const registerEl = (id, tagName = 'div', classes = [], attrs = {}) => {
    const el = makeMockElement(id, tagName, classes, attrs);
    domMap.set(id, el);
    return el;
  };
  [
    ['header-avatar-btn', 'button'],
    ['status-line', 'p'],
    ['install-btn', 'button', ['hidden']],
    ['install-profile-btn', 'button', ['hidden']],
    ['voice-toggle-btn', 'button'],
    ['icon-volume-on', 'svg'],
    ['icon-volume-off', 'svg', ['hidden']],
    ['clear-chat-btn', 'button'],
    ['settings-btn', 'button'],
    ['offline-banner', 'div', ['hidden']],
    ['api-key-banner', 'div', ['hidden']],
    ['open-settings-from-banner', 'button'],
    ['memory-notice', 'div', ['hidden']],
    ['memory-notice-text', 'span'],
    ['dismiss-memory-notice', 'button'],
    ['life-availability-banner', 'div', ['hidden']],
    ['life-availability-banner-text', 'span'],
    ['life-unlock-btn', 'button'],
    ['chat-messages', 'div'],
    ['voice-status-banner', 'div', ['hidden']],
    ['error-banner', 'div', ['hidden']],
    ['error-banner-text', 'span'],
    ['dismiss-error-btn', 'button'],
    ['chat-form', 'form'],
    ['chat-input', 'textarea'],
    ['mic-btn', 'button'],
    ['send-btn', 'button'],
    ['memory-badge-btn', 'button'],
    ['memory-badge-count', 'span'],
    ['settings-modal', 'div', ['hidden']],
    ['close-settings-btn', 'button'],
    ['settings-form', 'form'],
    ['api-key-input', 'input'],
    ['model-select', 'select'],
    ['voice-engine-select', 'select'],
    ['piper-voice-select', 'select'],
    ['piper-speed-input', 'input'],
    ['piper-speed-value', 'span'],
    ['piper-status-text', 'span'],
    ['piper-download-btn', 'button'],
    ['piper-test-btn', 'button'],
    ['piper-diag-details', 'details'],
    ['piper-diag-cause-pill', 'span'],
    ['piper-diag-box', 'pre'],
    ['piper-diag-copy-btn', 'button'],
    ['piper-diag-clear-btn', 'button'],
    ['user-name-input', 'input'],
    ['memories-list', 'div'],
    ['clear-memories-btn', 'button'],
    ['events-list', 'div'],
    ['clear-events-btn', 'button'],
    ['pauline-life-summary', 'div'],
    ['voice-mode-btn', 'button'],
    ['voice-mode-overlay', 'div', ['voice-mode-overlay', 'hidden'], { 'aria-hidden': 'true', dataset: { phase: 'inactive' } }],
    ['voice-portrait-a', 'img', ['voice-portrait-img', 'active'], { src: 'assets/emotions/neutre.jpg', dataset: { emotion: 'neutre' } }],
    ['voice-portrait-b', 'img', ['voice-portrait-img'], { src: 'assets/emotions/neutre.jpg', dataset: { emotion: 'neutre' } }],
    ['voice-state-label', 'p'],
    ['voice-mic-toggle-btn', 'button', ['voice-mic-btn'], { 'aria-pressed': 'false' }],
    ['voice-mic-icon-on', 'svg'],
    ['voice-mic-icon-off', 'svg', ['hidden']],
    ['voice-error-box', 'div', ['hidden']],
    ['voice-error-text', 'p'],
    ['voice-error-retry-btn', 'button'],
    ['voice-error-settings-btn', 'button', ['hidden']],
    ['voice-error-exit-btn', 'button'],
    ['voice-hangup-btn', 'button'],
  ].forEach(([id, tag, cls, attrs]) => registerEl(id, tag, cls || [], attrs || {}));

  const getEl = (id) => {
    if (!domMap.has(id)) registerEl(id);
    return domMap.get(id);
  };

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: 'test-key-6a',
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

  let audioCtxTimeSec = 5.0;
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
      return { length, sampleRate, duration: length / sampleRate, getChannelData: () => ch };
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
      return { type: 'highshelf', frequency: { value: 2800 }, gain: { value: 0 }, connect() {}, disconnect() {} };
    }
    createGain() {
      return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    }
    createBufferSource() {
      return {
        buffer: null,
        playbackRate: { setValueAtTime() {}, linearRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
        onended: null,
        stopped: false,
        start() {
          vSetTimeout(() => {
            if (!this.stopped && typeof this.onended === 'function') {
              audioCtxTimeSec += this.buffer ? this.buffer.duration : 0.4;
              this.onended();
            }
          }, Number(options.playbackDurationMsPerChunk || 600));
        },
        stop() {
          this.stopped = true;
        },
      };
    }
  }

  const workerCancelledRuns = new Set();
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
                result: { alive: true, voiceId: 'fr_FR-siwis-low', hasSession: true, hasPhonemizer: true, sampleRate: 16000 },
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
        const phonemeIdsPerChunk = chunks.map((chunk) => new Array(Math.max(10, chunk.length)).fill(7));
        const phonemizeStats = chunks.map((_, idx) => ({
          idx,
          phonemizeMs: 10,
          phonemizerCold: false,
          phonemeCount: phonemeIdsPerChunk[idx].length,
        }));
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
                  phonemizeBatchTotalMs: 18,
                  sessionColdBeforeBatch: false,
                  ensureSessionBeforePhonemizeMs: 0,
                  mainToWorkerPhonemizeMs: 1,
                  workerSentEpochMs: MockDate.now(),
                  workerUptimeMs: 1000,
                },
              },
            });
        });
        return;
      }
      if (type === 'synthesizeFromPhonemeIds') {
        const runId = payload.runId;
        vSetTimeout(() => {
          if (workerCancelledRuns.has(runId)) {
            this.onmessage && this.onmessage({ data: { id, ok: false, cancelled: true } });
            return;
          }
          const rawPcmMs = 1200;
          const samples = makeAudioSamples(rawPcmMs, 16000);
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  samplesBuffer: samples.buffer,
                  sampleRate: 16000,
                  metrics: {
                    phonemeCount: Array.isArray(payload.phonemeIds) ? payload.phonemeIds.length : 12,
                    mainToWorkerMs: 1,
                    onnxQueueWaitMs: 0,
                    sessionCold: false,
                    ensureSessionMs: 0,
                    tensorPrepMs: 1,
                    onnxInferenceMs: 120,
                    extractPcmMs: 2,
                    workerTotalMs: 123,
                    rawPcmMs,
                    workerSentEpochMs: MockDate.now(),
                  },
                },
              },
            });
        }, 15);
      }
    }
    terminate() {}
  }

  const rawRecInstances = [];
  class MockBaseSpeechRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.aborted = false;
      this.stopped = false;
      this.onspeechstart = null;
      this.onspeechend = null;
      this.onsoundstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this.clearedProps = [];
      rawRecInstances.push(this);
    }
    start() {
      this.started = true;
    }
    abort() {
      this.aborted = true;
    }
    stop() {
      this.stopped = true;
    }
  }

  let geminiChatCalls = [];
  let replyText = options.replyText || 'Allô ? Je suis là mon cœur !';
  let turnReplyText = options.turnReplyText || 'Oui je t’entends super bien !';

  const documentObj = {
    visibilityState: 'visible',
    body: { classList: makeClassList() },
    getElementById: (id) => getEl(id),
    createElement: (tag) => makeMockElement('created', tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };

  const windowObj = {
    SpeechRecognition: MockBaseSpeechRecognition,
    webkitSpeechRecognition: MockBaseSpeechRecognition,
    AudioContext: MockAudioContext,
    Worker: MockPiperWorker,
    speechSynthesis: {
      cancel() {},
      addEventListener() {},
      removeEventListener() {},
      getVoices: () => [{ name: 'Google français', lang: 'fr-FR' }],
      speak(u) {
        vSetTimeout(() => {
          u.onstart && u.onstart();
          u.onend && u.onend();
        }, 10);
      },
    },
    SpeechSynthesisUtterance: function MockUtterance(text) {
      this.text = text;
    },
    location: { protocol: 'https:', origin: 'https://example.test', search: '' },
    navigator: {
      onLine: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 15; Redmi Note 13)',
      storage: {
        getDirectory: async () => ({}),
        persisted: async () => true,
      },
      serviceWorker: { getRegistration: async () => null },
    },
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: (cb) => vSetTimeout(cb, 0),
    crypto: {
      randomUUID: (() => {
        let seq = 0;
        return () => `id-${++seq}`;
      })(),
    },
    addEventListener() {},
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    speechSynthesis: windowObj.speechSynthesis,
    AudioContext: MockAudioContext,
    requestAnimationFrame: windowObj.requestAnimationFrame,
    crypto: windowObj.crypto,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    SpeechSynthesisUtterance: windowObj.SpeechSynthesisUtterance,
    Worker: MockPiperWorker,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob,
    Image: function MockImage() {
      return { src: '', complete: true };
    },
    fetch: async (url, init = {}) => {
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
      const bodyObj = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction =
        bodyObj &&
        bodyObj.generationConfig &&
        bodyObj.generationConfig.responseMimeType === 'application/json' &&
        !bodyObj.systemInstruction;
      if (isExtraction) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ newMemories: [], eventUpdates: [] }) }] } }],
          }),
        };
      }
      const contentsTxt = JSON.stringify(bodyObj.contents || []);
      const sysText =
        bodyObj && bodyObj.systemInstruction && bodyObj.systemInstruction.parts && bodyObj.systemInstruction.parts[0]
          ? String(bodyObj.systemInstruction.parts[0].text || '')
          : '';
      if (sysText.includes('OUVERTURE SPONTANÉE D’APPEL') || contentsTxt.includes('décroches')) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: replyText, emotion: 'joie' }) }] } }],
          }),
        };
      }
      geminiChatCalls.push(bodyObj);
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: turnReplyText, emotion: 'tendresse' }) }] } }],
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
    performance: mockPerf,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout: vSetTimeout,
    clearTimeout: vClearTimeout,
    setInterval: vSetInterval,
    clearInterval: vClearInterval,
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, formatVoiceDelayReport, resetVoiceDelayCapture, getInstrumentedSpeechRecognitionCtor };\n  init();\n})();'
  );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  const inspect = (expr) => vm.runInContext(expr, ctx);

  async function openCallAndReachListening() {
    for (let i = 0; i < 20 && inspect('window.__testHooks.state.piper.status') !== 'ready'; i += 1) {
      await advanceTime(20);
    }
    assert.equal(inspect('window.__testHooks.state.piper.status'), 'ready');
    assert.equal(windowObj.PaulineVoiceMode.open(), true);
    for (let i = 0; i < 150 && windowObj.PaulineVoiceMode.getState().phase !== 'listening'; i += 1) {
      await advanceTime(20);
    }
    assert.equal(windowObj.PaulineVoiceMode.getState().phase, 'listening');
    for (let i = 0; i < 15 && rawRecInstances.length < 1; i += 1) {
      await advanceTime(20);
    }
    assert.ok(rawRecInstances.length >= 1);
  }

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    rawRecInstances,
    getCurrentRec: () => rawRecInstances[rawRecInstances.length - 1],
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getCapture: () => inspect('window.__testHooks.state.voiceDelayCapture'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    getGeminiChatCalls: () => geminiChatCalls,
    resetGeminiChatCalls: () => {
      geminiChatCalls = [];
    },
    setSpeakDelayForGreeting: (val) => {
      replyText = val;
    },
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    getNowMs: () => virtualClockMs,
  };
}

test('1. T0 et T1 provenant de la même instance produisent une mesure valide et complète T0–T8', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  // Expire echoGuardUntilMs (1200ms) cleanly
  await h.advanceTime(1300);

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  await h.advanceTime(300);
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Coucou Pauline.', isFinal: false }]));
  await h.advanceTime(120);
  rec1.onspeechend();
  await h.advanceTime(180);
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Coucou Pauline.', isFinal: true }]));

  // Silence timer for terminal punctuation = 1250ms (+ Piper playback ~615ms)
  await h.advanceTime(2500);

  const traces = h.getTraces();
  assert.equal(traces.length, 1);
  const tr = traces[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.t0T1Valid, true);
  assert.equal(tr.t0T1InvalidReason, null);
  assert.equal(tr.t0Source, 'onspeechend');
  assert.equal(tr.t1Source, 'isFinal');
  assert.equal(tr.t1IsFinal, true);
  assert.equal(tr.t0RecId, tr.t1RecId);
  assert.equal(typeof tr.t0RecId, 'number');
  assert.equal(tr.sttRestartCountSinceT0, 0);
  assert.equal(tr.hadSpeechStartBeforeT1, true);
  assert.equal(tr.durations.t1MinusT0Ms, 180);
  assert.equal(tr.durations.t2aMinusT1Ms, 1250);
  assert.ok(typeof tr.milestones.t2aPerfMs === 'number');
  assert.ok(typeof tr.milestones.t4PerfMs === 'number');
  assert.ok(typeof tr.milestones.t7PerfMs === 'number');
  assert.ok(typeof tr.milestones.t8PerfMs === 'number');

  // Aucune donnée personnelle ni texte reconnu dans le rapport ou la trace
  const report = h.getVoiceDelayReport();
  assert.equal(report.includes('Coucou Pauline'), false);
  assert.equal(JSON.stringify(tr).includes('Coucou Pauline'), false);

  h.PaulineVoiceMode.close();
});

test('2. T0 d’une ancienne instance et T1 d’une nouvelle : T0 est rejeté, t0T1Valid=false, T2a–T8 préservés', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  // Instance 1 émet onspeechend sans résultat puis se termine
  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  await h.advanceTime(100);
  rec1.onspeechend();
  await h.advanceTime(100);
  rec1.onend();

  // Attente du redémarrage automatique (computeIdleRestartDelayMs -> 180ms)
  await h.advanceTime(250);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);

  // Instance 2 reçoit onresult(isFinal) SANS avoir émis onspeechstart ni onspeechend (cas type Android Chrome tour #34)
  await h.advanceTime(2000);
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Tu es toujours là ?', isFinal: true }]));
  await h.advanceTime(2500);

  const traces = h.getTraces();
  assert.equal(traces.length, 1);
  const tr = traces[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.t0T1Valid, false);
  assert.equal(tr.t0T1InvalidReason, 'instance_mismatch');
  assert.notEqual(tr.t0RecId, tr.t1RecId);
  assert.equal(tr.sttRestartCountSinceT0, 1);
  assert.equal(tr.hadSpeechStartBeforeT1, false);
  assert.equal(tr.milestones.t0PerfMs, null);
  assert.equal(tr.durations.t1MinusT0Ms, null);
  assert.equal(tr.durations.t8MinusT0Ms, null);
  // T2a à T8 doivent rester intacts !
  assert.ok(typeof tr.milestones.t1PerfMs === 'number');
  assert.ok(typeof tr.milestones.t2aPerfMs === 'number');
  assert.ok(typeof tr.milestones.t2bPerfMs === 'number');
  assert.ok(typeof tr.milestones.t4PerfMs === 'number');
  assert.ok(typeof tr.milestones.t5aPerfMs === 'number');
  assert.ok(typeof tr.milestones.t6bPerfMs === 'number');
  assert.ok(typeof tr.milestones.t7PerfMs === 'number');
  assert.ok(typeof tr.milestones.t8PerfMs === 'number');
  assert.ok(typeof tr.durations.t8MinusT2aMs === 'number');

  h.PaulineVoiceMode.close();
});

test('3. Redémarrage après no-speech : T0 pré-redémarrage ne contamine pas le tour suivant', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  await h.advanceTime(80);
  rec1.onspeechend();
  rec1.onerror({ error: 'no-speech' });
  rec1.onend();

  await h.advanceTime(300);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);

  // Cas A : rec2 redémarre proprement avec onspeechstart -> isFinal -> onspeechend
  rec2.onspeechstart();
  await h.advanceTime(150);
  rec2.onspeechend();
  await h.advanceTime(140);
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Ça marche bien.', isFinal: true }]));
  await h.advanceTime(2500);

  const tr = h.getTraces()[0];
  assert.equal(tr.t0T1Valid, true);
  assert.equal(tr.t0RecId, tr.t1RecId);
  assert.equal(tr.sttRestartCountSinceT0, 0);
  assert.equal(tr.hadSpeechStartBeforeT1, true);
  assert.equal(tr.durations.t1MinusT0Ms, 140);

  h.PaulineVoiceMode.close();
});

test('4. Redémarrage après aborted : rec1 fermé ne peut plus polluer et rec2 mesure proprement', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  await h.advanceTime(120);
  rec1.onspeechend();
  rec1.onerror({ error: 'aborted' });

  await h.advanceTime(250);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);

  // Un événement tardif sur rec1 après onerror/aborted ne doit pas écraser rec2
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'fantome', isFinal: true }]));

  rec2.onspeechstart();
  await h.advanceTime(100);
  rec2.onspeechend();
  await h.advanceTime(220);
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Tout va bien !', isFinal: true }]));
  await h.advanceTime(2500);

  const tr = h.getTraces()[0];
  assert.equal(tr.t0T1Valid, true);
  assert.equal(tr.t0RecId, tr.t1RecId);
  assert.equal(tr.durations.t1MinusT0Ms, 220);
  assert.equal(h.getGeminiChatCalls().length, 1);

  h.PaulineVoiceMode.close();
});

test('5. Interruption de Pauline pendant une reconnaissance (barge-in) nettoie rec.onspeechend et isole le tour', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  // Tour 1 normal pour amener Pauline en phase speaking
  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  rec1.onspeechend();
  await h.advanceTime(80);
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Raconte-moi.', isFinal: true }]));
  // Avancer jusqu'au passage en phase speaking + >400ms (fenêtre echo barge-in), tout en restant pendant les 600ms audio
  await h.advanceTime(1250);
  for (let i = 0; i < 50 && h.PaulineVoiceMode.getState().phase !== 'speaking'; i += 1) {
    await h.advanceTime(20);
  }
  assert.equal(h.PaulineVoiceMode.getState().phase, 'speaking');

  // Dépasser la fenêtre initiale de 400ms pendant speaking puis interrompre par la voix
  await h.advanceTime(420);
  assert.equal(h.PaulineVoiceMode.getState().phase, 'speaking');
  const recDuringSpeak = h.getCurrentRec();
  recDuringSpeak.onresult(makeSpeechResultEvent([{ transcript: 'Attends Pauline stop', isFinal: false }]));

  // Vérifier que stopRecognitionInstance() a nettoyé rec.onspeechend = null sur l'instance interrompue
  assert.equal(recDuringSpeak.aborted, true);
  assert.equal(recDuringSpeak.onspeechend, null);
  assert.equal(recDuringSpeak.onspeechstart, null);
  assert.equal(recDuringSpeak.onresult, null);

  // Nouvelle instance après barge-in (restart 80ms)
  await h.advanceTime(120);
  const recAfterBarge = h.getCurrentRec();
  assert.notEqual(recAfterBarge, recDuringSpeak);
  recAfterBarge.onspeechstart();
  recAfterBarge.onspeechend();
  await h.advanceTime(160);
  recAfterBarge.onresult(makeSpeechResultEvent([{ transcript: 'Attends Pauline, changeons de sujet.', isFinal: true }]));
  await h.advanceTime(2500);

  const traces = h.getTraces();
  assert.equal(traces.length, 2);
  const tr2 = traces[1];
  assert.equal(tr2.status, 'completed');
  assert.equal(tr2.t0T1Valid, true);
  assert.equal(tr2.t0RecId, tr2.t1RecId);
  assert.equal(tr2.durations.t1MinusT0Ms, 160);

  h.PaulineVoiceMode.close();
});

test('6. Mise en sourdine puis réactivation réinitialise capture et nettoie rec.onspeechend', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  const rec1 = h.getCurrentRec();
  const capturedEndBeforeMute = rec1.onspeechend;
  const capturedResultBeforeMute = rec1.onresult;
  rec1.onspeechstart();
  await h.advanceTime(100);
  rec1.onspeechend();

  // Mise en sourdine -> purge capture + abort + onspeechend=null
  assert.equal(h.PaulineVoiceMode.toggleMicMute(), true);
  assert.equal(rec1.aborted, true);
  assert.equal(rec1.onspeechend, null);
  assert.equal(h.getCapture().lastSpeechEndPerfMs, null);

  // Simulation d'un événement tardif sur d'anciennes références conservées après sourdine
  if (typeof capturedEndBeforeMute === 'function') capturedEndBeforeMute();
  if (typeof capturedResultBeforeMute === 'function') {
    capturedResultBeforeMute(makeSpeechResultEvent([{ transcript: 'ignoré', isFinal: true }]));
  }
  assert.equal(h.getCapture().lastSpeechEndPerfMs, null);
  assert.equal(h.getCapture().lastFinalResultPerfMs, null);

  // Réactivation 5s plus tard
  await h.advanceTime(5000);
  assert.equal(h.PaulineVoiceMode.toggleMicMute(), false);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);

  rec2.onspeechstart();
  rec2.onspeechend();
  await h.advanceTime(110);
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Me revoilà.', isFinal: true }]));
  await h.advanceTime(2500);

  const tr = h.getTraces()[0];
  assert.equal(tr.t0T1Valid, true);
  assert.equal(tr.durations.t1MinusT0Ms, 110);
  assert.equal(tr.sttRestartCountSinceT0, 0);

  h.PaulineVoiceMode.close();
});

test('7. Écho rejeté pendant echoGuardUntilMs n’enregistre ni T0 ni T1', async () => {
  const h = createPhase6aHarness({ replyText: 'Allô ? Coucou mon cœur je suis là !' });
  await h.openCallAndReachListening();

  // Nous sommes juste après Allô ? : echoGuardUntilMs (1200ms) est encore actif !
  const rec = h.getCurrentRec();
  rec.onspeechstart();
  await h.advanceTime(80);
  // Écho du haut-parleur correspondant au texte prononcé par Pauline
  rec.onresult(makeSpeechResultEvent([{ transcript: 'coucou mon coeur je suis la', isFinal: true }]));
  await h.advanceTime(80);
  rec.onspeechend();

  // L'écho rejeté ne doit rien avoir enregistré dans voiceDelayCapture
  const capAfterEcho = h.getCapture();
  assert.equal(capAfterEcho.lastSpeechEndPerfMs, null);
  assert.equal(capAfterEcho.lastAnyResultPerfMs, null);
  assert.equal(capAfterEcho.lastChangedResultPerfMs, null);
  assert.equal(capAfterEcho.lastFinalResultPerfMs, null);

  // Laisser expirer echoGuardUntilMs puis vraie parole utilisateur (results cumulés continuous=true sur même rec)
  await h.advanceTime(1300);
  rec.onspeechstart();
  rec.onspeechend();
  await h.advanceTime(150);
  rec.onresult(
    makeSpeechResultEvent([
      { transcript: 'coucou mon coeur je suis la', isFinal: true },
      { transcript: 'Comment s’est passée ta journée ?', isFinal: true },
    ])
  );
  await h.advanceTime(2500);

  const traces = h.getTraces();
  assert.equal(traces.length, 1);
  const tr = traces[0];
  assert.equal(tr.t0T1Valid, true);
  assert.equal(tr.durations.t1MinusT0Ms, 150);

  h.PaulineVoiceMode.close();
});

test('8. Résultat interim puis résultat final : distingue clairement T1 provisoire vs T1 final', async () => {
  // Cas 8a : interim puis final
  const h1 = createPhase6aHarness();
  await h1.openCallAndReachListening();
  await h1.advanceTime(1300);

  const recA = h1.getCurrentRec();
  recA.onspeechstart();
  recA.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que', isFinal: false }]));
  await h1.advanceTime(250);
  recA.onspeechend();
  await h1.advanceTime(210);
  recA.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que oui.', isFinal: true }]));
  await h1.advanceTime(1800);

  const trFinal = h1.getTraces()[0];
  assert.equal(trFinal.t1Source, 'isFinal');
  assert.equal(trFinal.t1IsFinal, true);
  assert.equal(trFinal.t0T1Valid, true);
  assert.equal(trFinal.durations.t1MinusT0Ms, 210);
  assert.ok(h1.getVoiceDelayReport().includes('[isFinal]'));
  h1.PaulineVoiceMode.close();

  // Cas 8b : interim uniquement (aucun isFinal avant expiration du timer de silence)
  const h2 = createPhase6aHarness();
  await h2.openCallAndReachListening();
  await h2.advanceTime(1300);

  const recB = h2.getCurrentRec();
  recB.onspeechstart();
  recB.onspeechend();
  await h2.advanceTime(90);
  recB.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre maintenant à la maison', isFinal: false }]));
  // Timer par défaut (1650ms) envoie l'interim sans isFinal
  await h2.advanceTime(2200);

  const trInterim = h2.getTraces()[0];
  assert.equal(trInterim.t1Source, 'last_result_interim');
  assert.equal(trInterim.t1IsFinal, false);
  assert.equal(trInterim.t0T1Valid, true);
  assert.equal(trInterim.durations.t1MinusT0Ms, 90);
  assert.ok(h2.getVoiceDelayReport().includes('[interim_provisoire]'));
  h2.PaulineVoiceMode.close();
});

test('9. T1 antérieur à T0 : la mesure T0–T1 est marquée invalide (jamais négative), T2a–T8 conservés', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  await h.advanceTime(200);
  // isFinal arrive AVANT onspeechend
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Parfait !', isFinal: true }]));
  await h.advanceTime(120);
  rec.onspeechend();
  await h.advanceTime(1800);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.t0RecId, tr.t1RecId);
  assert.equal(tr.t0T1Valid, false);
  assert.equal(tr.t0T1InvalidReason, 't1_before_t0');
  assert.equal(tr.durations.t1MinusT0Ms, null);
  assert.ok(typeof tr.milestones.t2aPerfMs === 'number');
  assert.ok(typeof tr.milestones.t8PerfMs === 'number');
  assert.ok(typeof tr.durations.t8MinusT2aMs === 'number');

  h.PaulineVoiceMode.close();
});

test('10. T0 ancien de plus de 30 secondes : T0 ignoré, t0T1Valid=false (t0_too_old), T2a–T8 intacts', async () => {
  const h = createPhase6aHarness();
  await h.openCallAndReachListening();
  await h.advanceTime(1300);

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  await h.advanceTime(100);
  rec.onspeechend();

  // Silence de 31 secondes sur la même instance avant un résultat tardif
  await h.advanceTime(31000);
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Allô ?', isFinal: true }]));
  await h.advanceTime(2500);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.t0RecId, tr.t1RecId);
  assert.equal(tr.t0T1Valid, false);
  assert.equal(tr.t0T1InvalidReason, 't0_too_old');
  assert.equal(tr.milestones.t0PerfMs, null);
  assert.equal(tr.durations.t1MinusT0Ms, null);
  assert.equal(tr.durations.t8MinusT0Ms, null);
  assert.ok(typeof tr.milestones.t2aPerfMs === 'number');
  assert.ok(typeof tr.milestones.t4PerfMs === 'number');
  assert.ok(typeof tr.milestones.t7PerfMs === 'number');
  assert.ok(typeof tr.milestones.t8PerfMs === 'number');
  assert.ok(typeof tr.durations.t8MinusT2aMs === 'number');

  h.PaulineVoiceMode.close();
});

test('11. Absence de double envoi et préservation exacte des temporisateurs computeSilenceDelayMs()', async () => {
  const h = createPhase6aHarness();
  assert.equal(h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs(''), 1800);
  assert.equal(h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs('Bonjour et'), 2250);
  assert.equal(h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs('Oui'), 2050);
  assert.equal(h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs('D’accord.'), 1250);
  assert.equal(h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs('Je rentre ce soir'), 1650);

  await h.openCallAndReachListening();
  await h.advanceTime(1300);
  h.resetGeminiChatCalls();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onspeechend();
  // Deux événements onresult consécutifs + fin STT (onend) ne doivent déclencher qu'un seul envoi
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre ce soir', isFinal: false }]));
  await h.advanceTime(300);
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre ce soir', isFinal: true }]));
  rec.onend();

  await h.advanceTime(2500);
  assert.equal(h.getGeminiChatCalls().length, 1);
  assert.equal(h.getTraces().length, 1);
  assert.equal(h.getTraces()[0].durations.t2aMinusT1Ms, 1650);

  h.PaulineVoiceMode.close();
});
