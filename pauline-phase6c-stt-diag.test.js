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
  return {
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
      if (val === '') this.children = [];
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
}

function makeAudioSamples(durationMs, sampleRate = 16000) {
  const totalSamples = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const out = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) out[i] = 0.08;
  return out;
}

function makeSpeechResultEvent(items) {
  const results = items.map((item) => {
    const res = {
      length: 1,
      0: { transcript: String(item.transcript || '') },
      item: (idx) => (idx === 0 ? { transcript: String(item.transcript || '') } : null),
    };
    if (Object.prototype.hasOwnProperty.call(item, 'isFinal')) {
      res.isFinal = item.isFinal;
    }
    return res;
  });
  results.item = (idx) => results[idx] || null;
  return { results };
}

function createPhase6cHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let virtualClockMs = 1000;
  const baseEpochMs = options.initialEpochMs || Date.UTC(2026, 11, 14, 15, 0, 0);
  let nextTimerId = 1;
  const timers = new Map();
  const recordedTimeouts = [];

  function vSetTimeout(fn, delayMs = 0, ...args) {
    const id = (nextTimerId += 1);
    const safeDelay = Math.max(0, Number(delayMs) || 0);
    const entry = {
      id,
      fn,
      args,
      delayMs: safeDelay,
      createdAt: virtualClockMs,
      fireAt: virtualClockMs + safeDelay,
      interval: null,
      cancelled: false,
      fired: false,
    };
    timers.set(id, entry);
    recordedTimeouts.push(entry);
    return id;
  }

  function vClearTimeout(id) {
    const entry = timers.get(id);
    if (entry) entry.cancelled = true;
    timers.delete(id);
  }

  function vSetInterval(fn, intervalMs = 1000, ...args) {
    const id = (nextTimerId += 1);
    const safeMs = Math.max(10, Number(intervalMs) || 1000);
    timers.set(id, {
      id,
      fn,
      args,
      delayMs: safeMs,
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
          if (
            !earliest ||
            entry.fireAt < earliest.fireAt ||
            (entry.fireAt === earliest.fireAt && entry.id < earliest.id)
          ) {
            earliest = entry;
          }
        }
      }
      if (!earliest) break;
      virtualClockMs = Math.max(virtualClockMs, earliest.fireAt);
      if (earliest.interval !== null) {
        earliest.fireAt = virtualClockMs + earliest.interval;
      } else {
        earliest.fired = true;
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
      apiKey: 'test-key-6c',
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
  const replyText = options.replyText || 'Allô ? Je suis là mon cœur !';
  const turnReplyText = options.turnReplyText || 'Oui je t’entends super bien !';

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
    'window.__testHooks = { state, APP_BUILD_ID, formatVoiceDelayReport, resetVoiceDelayCapture };\n  init();\n})();'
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
    await advanceTime(1300);
    recordedTimeouts.length = 0;
  }

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    rawRecInstances,
    recordedTimeouts,
    getCurrentRec: () => rawRecInstances[rawRecInstances.length - 1],
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getCapture: () => inspect('window.__testHooks.state.voiceDelayCapture'),
    getAppBuildId: () => inspect('window.__testHooks.APP_BUILD_ID'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    getGeminiChatCalls: () => geminiChatCalls,
    resetGeminiChatCalls: () => {
      geminiChatCalls = [];
    },
    advanceTime,
    openCallAndReachListening,
    getNowMs: () => virtualClockMs,
  };
}

test('1. Build IDs constants anonymes exposés en RAM et dans le rapport T0-T8 sans texte ni cache SW inventé', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();

  const appBuildId = h.getAppBuildId();
  const voiceBuildId = h.PaulineVoiceMode.getState().buildId;
  assert.ok(typeof appBuildId === 'string' && appBuildId.length >= 6);
  assert.ok(typeof voiceBuildId === 'string' && voiceBuildId.length >= 6);

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onspeechend();
  await h.advanceTime(120);
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Coucou Pauline.', isFinal: true }]));
  await h.advanceTime(1500);

  const tr = h.getTraces()[0];
  assert.equal(tr.appBuildId, appBuildId);
  assert.equal(tr.voiceBuildId, voiceBuildId);

  const report = h.getVoiceDelayReport();
  assert.ok(report.includes(appBuildId));
  assert.ok(report.includes(voiceBuildId));
  assert.equal(report.includes('Coucou Pauline'), false);
  assert.equal(JSON.stringify(tr).includes('Coucou Pauline'), false);
  assert.equal(/pauline-pwa-v\d+/i.test(report), false, 'Ne doit pas prétendre connaître le nom du cache SW');

  h.PaulineVoiceMode.close();
});

test('2. Résultat final simple : catégories exactes et correspondance stricte timer setTimeout vs diagnostic', async () => {
  const cases = [
    { transcript: 'Ça marche !', expectedDelay: 950, expectedCategory: 'final ponctué' },
    {
      transcript: 'Je suis vraiment content de rentrer plus tôt aujourd’hui',
      expectedDelay: 1150,
      expectedCategory: 'final long',
    },
    { transcript: 'Je rentre ce soir', expectedDelay: 1300, expectedCategory: 'final standard' },
  ];

  for (const c of cases) {
    const h = createPhase6cHarness();
    await h.openCallAndReachListening();
    h.recordedTimeouts.length = 0;

    const rec = h.getCurrentRec();
    rec.onspeechstart();
    rec.onspeechend();
    await h.advanceTime(100);
    rec.onresult(makeSpeechResultEvent([{ transcript: c.transcript, isFinal: true }]));

    const silenceTimer = h.recordedTimeouts.find((t) => t.delayMs === c.expectedDelay && !t.cancelled);
    assert.ok(silenceTimer, `setTimeout(${c.expectedDelay}) attendu`);
    assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, c.expectedDelay);
    assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceCategory, c.expectedCategory);
    assert.equal(h.PaulineVoiceMode.getState().lastScheduledResolvedIsFinal, true);

    await h.advanceTime(2200);
    const tr = h.getTraces()[0];
    assert.equal(tr.status, 'completed');
    assert.equal(tr.t1AllAcceptedFinal, true);
    assert.equal(tr.t1HasFinalSegment, true);
    assert.equal(tr.t1HasInterimSegment, false);
    assert.equal(tr.t1ResolvedFinalStatus, true);
    assert.equal(tr.t1IsFinal, true);
    assert.equal(tr.scheduledSilenceDelayMs, silenceTimer.delayMs);
    assert.equal(tr.scheduledSilenceCategory, c.expectedCategory);
    assert.equal(tr.scheduledResolvedIsFinal, true);
    assert.equal(tr.durations.t2aMinusT1Ms, silenceTimer.delayMs);

    const report = h.getVoiceDelayReport();
    assert.ok(report.includes('[isFinal]'));
    assert.ok(report.includes(`timer=${c.expectedDelay} ms (${c.expectedCategory}, resolvedFinal=true)`));
    h.PaulineVoiceMode.close();
  }
});

test('3. Provisoire suivi de final : annulation du timer provisoire, T1 sur final complet, zéro double envoi', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();
  h.recordedTimeouts.length = 0;

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que', isFinal: false }]));
  const interimTimer = h.recordedTimeouts.find((t) => t.delayMs === 1650);
  assert.ok(interimTimer);
  assert.equal(h.getCapture().lastAllAcceptedFinal, false);
  assert.equal(h.getCapture().lastHasInterimSegment, true);
  assert.equal(h.getCapture().scheduledSilenceCategory, 'provisoire');

  await h.advanceTime(400);
  rec.onspeechend();
  await h.advanceTime(150);
  const tFinalPerf = h.getNowMs();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que oui.', isFinal: true }]));

  assert.equal(interimTimer.cancelled, true, 'Le timer provisoire précédent doit être annulé');
  const finalTimer = h.recordedTimeouts.find((t) => t.delayMs === 950 && !t.cancelled);
  assert.ok(finalTimer);

  await h.advanceTime(2000);
  assert.equal(h.getGeminiChatCalls().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.t1Source, 'isFinal');
  assert.equal(tr.t1AllAcceptedFinal, true);
  assert.equal(tr.milestones.t1PerfMs, tFinalPerf);
  assert.equal(tr.scheduledSilenceDelayMs, 950);
  assert.equal(tr.scheduledSilenceCategory, 'final ponctué');
  assert.equal(tr.durations.t2aMinusT1Ms, 950);

  h.PaulineVoiceMode.close();
});

test('4. Résultat mixte slot0 final + slot1 interim : jamais étiqueté isFinal tant que le slot1 reste provisoire', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();
  h.recordedTimeouts.length = 0;

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  // D'abord un slot0 final seul à t0+50ms, puis un slot1 interim arrive 200ms plus tard et expire avant finalisation
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Oui', isFinal: true }]));
  await h.advanceTime(200);
  rec.onspeechend();
  await h.advanceTime(100);
  const mixedEventPerf = h.getNowMs();
  rec.onresult(
    makeSpeechResultEvent([
      { transcript: 'Oui', isFinal: true },
      { transcript: 'je rentre tout de suite à la maison.', isFinal: false },
    ])
  );

  // Vérifier immédiatement l'état en capture RAM
  const cap = h.getCapture();
  assert.equal(cap.lastHasFinalSegment, true);
  assert.equal(cap.lastHasInterimSegment, true);
  assert.equal(cap.lastAllAcceptedFinal, false);
  assert.equal(cap.lastResolvedFinalStatus, false);
  assert.equal(cap.lastFinalResultPerfMs, null, 'Le timestamp partiel antérieur ne doit pas survivre comme T1 final');
  assert.equal(cap.scheduledSilenceDelayMs, 1650);
  assert.equal(cap.scheduledSilenceCategory, 'provisoire');
  assert.equal(cap.scheduledResolvedIsFinal, false);

  await h.advanceTime(2500);
  assert.equal(h.getGeminiChatCalls().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.t1HasFinalSegment, true);
  assert.equal(tr.t1HasInterimSegment, true);
  assert.equal(tr.t1AllAcceptedFinal, false);
  assert.equal(tr.t1ResolvedFinalStatus, false);
  assert.equal(tr.t1IsFinal, false);
  assert.equal(tr.milestones.t1PerfMs, mixedEventPerf);
  assert.equal(tr.scheduledSilenceDelayMs, 1650);
  assert.equal(tr.scheduledSilenceCategory, 'provisoire');
  assert.equal(tr.durations.t2aMinusT1Ms, 1650);

  const report = h.getVoiceDelayReport();
  assert.equal(report.includes('[isFinal]'), false, 'Un résultat mixte ne doit jamais afficher [isFinal]');
  assert.ok(report.includes('[partiel_final+interim]'));
  assert.ok(report.includes('segFinal=oui | interim=oui | allFinal=non | resolvedFinal=false'));

  h.PaulineVoiceMode.close();
});

test('5. Mixte final + interim puis finalisation tardive du slot interim : bascule vers T1 final et délai court exact', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();
  h.recordedTimeouts.length = 0;

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(
    makeSpeechResultEvent([
      { transcript: 'Oui.', isFinal: true },
      { transcript: 'je suis presque arrivé chez toi', isFinal: false },
    ])
  );
  const mixedTimer = h.recordedTimeouts.find((t) => t.delayMs === 1650 && !t.cancelled);
  assert.ok(mixedTimer);
  assert.equal(h.getCapture().lastAllAcceptedFinal, false);

  await h.advanceTime(350);
  rec.onspeechend();
  await h.advanceTime(180);
  const finalSlotPerf = h.getNowMs();
  rec.onresult(
    makeSpeechResultEvent([
      { transcript: 'Oui.', isFinal: true },
      { transcript: 'je suis presque arrivé chez toi.', isFinal: true },
    ])
  );

  assert.equal(mixedTimer.cancelled, true, 'Le timer mixte de 1650ms doit être annulé');
  const finalTimer = h.recordedTimeouts.find((t) => t.delayMs === 950 && !t.cancelled);
  assert.ok(finalTimer);

  await h.advanceTime(1800);
  assert.equal(h.getGeminiChatCalls().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.t1HasFinalSegment, true);
  assert.equal(tr.t1HasInterimSegment, false);
  assert.equal(tr.t1AllAcceptedFinal, true);
  assert.equal(tr.t1ResolvedFinalStatus, true);
  assert.equal(tr.t1IsFinal, true);
  assert.equal(tr.t1Source, 'isFinal');
  assert.equal(tr.milestones.t1PerfMs, finalSlotPerf);
  assert.equal(tr.durations.t1MinusT0Ms, 180);
  assert.equal(tr.scheduledSilenceDelayMs, 950);
  assert.equal(tr.scheduledSilenceCategory, 'final ponctué');
  assert.equal(tr.durations.t2aMinusT1Ms, 950);
  assert.ok(h.getVoiceDelayReport().includes('[isFinal]'));

  h.PaulineVoiceMode.close();
});

test('6. Annulation du timer précédent sur onspeechstart et hésitation à 2250 ms', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();
  h.recordedTimeouts.length = 0;

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'J’arrive.', isFinal: true }]));
  const firstTimer = h.recordedTimeouts.find((t) => t.delayMs === 950 && !t.cancelled);
  assert.ok(firstTimer);
  assert.equal(h.getCapture().scheduledSilenceDelayMs, 950);

  await h.advanceTime(500);
  rec.onspeechstart();
  assert.equal(firstTimer.cancelled, true);
  assert.equal(h.getCapture().scheduledSilenceDelayMs, null);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);

  await h.advanceTime(600);
  assert.equal(h.getGeminiChatCalls().length, 0);

  rec.onspeechend();
  await h.advanceTime(90);
  rec.onresult(makeSpeechResultEvent([{ transcript: 'J’arrive mais euh', isFinal: true }]));
  const hesitTimer = h.recordedTimeouts.find((t) => t.delayMs === 2250 && !t.cancelled);
  assert.ok(hesitTimer);

  await h.advanceTime(3000);
  assert.equal(h.getGeminiChatCalls().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.scheduledSilenceDelayMs, 2250);
  assert.equal(tr.scheduledSilenceCategory, 'hésitation');
  assert.equal(tr.durations.t2aMinusT1Ms, 2250);

  h.PaulineVoiceMode.close();
});

test('7. Zéro double envoi malgré rafales onresult identiques/successives et onend', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre ce soir', isFinal: false }]));
  await h.advanceTime(120);
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre ce soir', isFinal: true }]));
  await h.advanceTime(200);
  rec.onspeechend();
  await h.advanceTime(100);
  // Second onresult final identique sur la même instance -> T1 doit suivre le dernier événement qui a armé le timer
  const lastFinalPerf = h.getNowMs();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre ce soir', isFinal: true }]));
  rec.onend();

  await h.advanceTime(2500);
  assert.equal(h.getGeminiChatCalls().length, 1);
  assert.equal(h.getTraces().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.milestones.t1PerfMs, lastFinalPerf);
  assert.equal(tr.scheduledSilenceDelayMs, 1300);
  assert.equal(tr.durations.t2aMinusT1Ms, 1300);

  h.PaulineVoiceMode.close();
});

test('8. Statut isFinal incertain (simple et mixte) : conserve délai prudent et libellé statut_incertain', async () => {
  // 8a : simple slot sans booléen isFinal
  const h1 = createPhase6cHarness();
  await h1.openCallAndReachListening();
  h1.recordedTimeouts.length = 0;

  const rec1 = h1.getCurrentRec();
  rec1.onspeechstart();
  rec1.onspeechend();
  await h1.advanceTime(100);
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'D’accord.' }])); // isFinal absent

  const uncertainTimer = h1.recordedTimeouts.find((t) => t.delayMs === 1250 && !t.cancelled);
  assert.ok(uncertainTimer);
  await h1.advanceTime(2000);

  const tr1 = h1.getTraces()[0];
  assert.equal(tr1.t1IsFinal, false);
  assert.equal(tr1.t1AllAcceptedFinal, false);
  assert.equal(tr1.t1ResolvedFinalStatus, null);
  assert.equal(tr1.scheduledSilenceDelayMs, 1250);
  assert.equal(tr1.scheduledSilenceCategory, 'statut incertain');
  assert.equal(tr1.scheduledResolvedIsFinal, null);
  assert.equal(tr1.durations.t2aMinusT1Ms, 1250);
  assert.ok(h1.getVoiceDelayReport().includes('[statut_incertain]'));
  h1.PaulineVoiceMode.close();

  // 8b : mixte slot0 final + slot1 sans isFinal
  const h2 = createPhase6cHarness();
  await h2.openCallAndReachListening();
  const rec2 = h2.getCurrentRec();
  rec2.onspeechstart();
  rec2.onspeechend();
  await h2.advanceTime(100);
  rec2.onresult(
    makeSpeechResultEvent([
      { transcript: 'Oui.', isFinal: true },
      { transcript: 'on se voit tout à l’heure' },
    ])
  );
  await h2.advanceTime(2200);

  const tr2 = h2.getTraces()[0];
  assert.equal(tr2.t1HasFinalSegment, true);
  assert.equal(tr2.t1AllAcceptedFinal, false);
  assert.equal(tr2.t1ResolvedFinalStatus, null);
  assert.equal(tr2.scheduledSilenceDelayMs, 1650);
  assert.equal(tr2.scheduledSilenceCategory, 'statut incertain');
  assert.ok(h2.getVoiceDelayReport().includes('[partiel_final+statut_incertain]'));
  h2.PaulineVoiceMode.close();
});

test('9. Barge-in : conserve délai prudent sur seed et enregistre la télémétrie propre du tour suivant', async () => {
  const h = createPhase6cHarness({ playbackDurationMsPerChunk: 800 });
  await h.openCallAndReachListening();

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  rec1.onspeechend();
  await h.advanceTime(80);
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Raconte.', isFinal: true }]));
  await h.advanceTime(1000);
  for (let i = 0; i < 40 && h.PaulineVoiceMode.getState().phase !== 'speaking'; i += 1) {
    await h.advanceTime(20);
  }
  assert.equal(h.PaulineVoiceMode.getState().phase, 'speaking');

  await h.advanceTime(420);
  const recSpeak = h.getCurrentRec();
  recSpeak.onresult(makeSpeechResultEvent([{ transcript: 'Attends Pauline stop.', isFinal: true }]));

  assert.equal(h.PaulineVoiceMode.getState().phase, 'listening');
  assert.ok(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs >= 1650);
  assert.equal(h.getCapture().scheduledSilenceReason, 'barge_in_seed');
  assert.ok(h.getCapture().scheduledSilenceDelayMs >= 1650);

  await h.advanceTime(120);
  const recAfter = h.getCurrentRec();
  assert.notEqual(recAfter, recSpeak);
  recAfter.onspeechstart();
  recAfter.onspeechend();
  await h.advanceTime(100);
  recAfter.onresult(makeSpeechResultEvent([{ transcript: 'Attends Pauline, parlons d’autre chose.', isFinal: true }]));
  await h.advanceTime(2500);

  const tr2 = h.getTraces()[1];
  assert.equal(tr2.status, 'completed');
  assert.equal(tr2.t0T1Valid, true);
  assert.equal(tr2.scheduledSilenceDelayMs, 950);
  assert.equal(tr2.scheduledSilenceCategory, 'final ponctué');
  assert.equal(tr2.durations.t2aMinusT1Ms, 950);

  h.PaulineVoiceMode.close();
});

test('10. Changement d’instance STT : rec1 ne contamine pas rec2 et scheduledSilenceDelayMs reste fidèle', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  await h.advanceTime(100);
  rec1.onspeechend();
  await h.advanceTime(100);
  rec1.onend();

  await h.advanceTime(250);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);

  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Tu m’entends bien ?', isFinal: true }]));
  await h.advanceTime(2000);

  const tr = h.getTraces()[0];
  assert.equal(tr.t0T1Valid, false);
  assert.equal(tr.t0T1InvalidReason, 'instance_mismatch');
  assert.equal(tr.t1RecId, 2);
  assert.equal(tr.scheduledSilenceRecId, 2);
  assert.equal(tr.scheduledSilenceDelayMs, 950);
  assert.equal(tr.scheduledSilenceCategory, 'final ponctué');
  assert.equal(tr.durations.t2aMinusT1Ms, 950);

  h.PaulineVoiceMode.close();
});

test('11. Micro coupé pendant le timer : annule le setTimeout, réinitialise le diagnostic timer et ignore les événements tardifs', async () => {
  const h = createPhase6cHarness();
  await h.openCallAndReachListening();
  h.recordedTimeouts.length = 0;

  const rec1 = h.getCurrentRec();
  const staleOnResult = rec1.onresult;
  rec1.onspeechstart();
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'À tout à l’heure.', isFinal: true }]));

  const activeTimer = h.recordedTimeouts.find((t) => t.delayMs === 950 && !t.cancelled);
  assert.ok(activeTimer);
  assert.equal(h.getCapture().scheduledSilenceDelayMs, 950);

  await h.advanceTime(250);
  assert.equal(h.PaulineVoiceMode.toggleMicMute(), true);
  assert.equal(activeTimer.cancelled, true);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);
  assert.equal(h.getCapture().scheduledSilenceDelayMs, null);
  assert.equal(h.getCapture().scheduledSilenceCategory, null);

  if (typeof staleOnResult === 'function') {
    staleOnResult(makeSpeechResultEvent([{ transcript: 'Ignoré pendant sourdine.', isFinal: true }]));
  }
  await h.advanceTime(2000);
  assert.equal(h.getGeminiChatCalls().length, 0);

  assert.equal(h.PaulineVoiceMode.toggleMicMute(), false);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);
  rec2.onspeechstart();
  rec2.onspeechend();
  await h.advanceTime(120);
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'C’est bon maintenant.', isFinal: true }]));
  await h.advanceTime(2000);

  assert.equal(h.getGeminiChatCalls().length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.scheduledSilenceDelayMs, 950);
  assert.equal(tr.durations.t2aMinusT1Ms, 950);

  h.PaulineVoiceMode.close();
});
