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

function sseData(obj) {
  return 'data: ' + JSON.stringify(obj) + '\n\n';
}

function sseTextChunk(text, extraCandidate = {}, extraRoot = {}) {
  return sseData({
    candidates: [
      {
        content: { role: 'model', parts: [{ text }] },
        index: 0,
        ...extraCandidate,
      },
    ],
    ...extraRoot,
  });
}

function sseStopChunk() {
  return sseData({
    candidates: [
      {
        content: { role: 'model', parts: [{}] },
        finishReason: 'STOP',
        index: 0,
      },
    ],
    usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 25, totalTokenCount: 125 },
  });
}

function makeControlledSseResponse(chunkSpecs, options = {}) {
  const encoder = new TextEncoder();
  let cancelledByReader = false;

  return {
    ok: options.ok !== undefined ? options.ok : true,
    status: options.status !== undefined ? options.status : 200,
    json: async () => options.jsonBody || {},
    body: options.noBody
      ? null
      : {
          getReader() {
            let idx = 0;
            return {
              async read() {
                if (cancelledByReader) {
                  return { done: true, value: undefined };
                }
                if (idx >= chunkSpecs.length) {
                  if (options.onStreamEnd) options.onStreamEnd();
                  return { done: true, value: undefined };
                }
                const spec = chunkSpecs[idx];
                idx += 1;
                const resolved = typeof spec === 'function' ? await spec() : spec;
                if (resolved === null || resolved === undefined) {
                  return { done: true, value: undefined };
                }
                if (resolved instanceof Error) {
                  throw resolved;
                }
                const bytes =
                  resolved instanceof Uint8Array ? resolved : encoder.encode(String(resolved));
                return { done: false, value: bytes };
              },
              async cancel() {
                cancelledByReader = true;
                if (options.onCancel) options.onCancel();
              },
              releaseLock() {},
            };
          },
        },
  };
}

function createPhase7bHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let virtualClockMs = 1000;
  const baseEpochMs = options.initialEpochMs || Date.UTC(2026, 11, 15, 10, 0, 0);
  let nextTimerId = 1;
  const timers = new Map();

  function vSetTimeout(fn, delayMs = 0, ...args) {
    const id = (nextTimerId += 1);
    const safeDelay = Math.max(0, Number(delayMs) || 0);
    timers.set(id, {
      id,
      fn,
      args,
      delayMs: safeDelay,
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
      apiKey: options.apiKey || 'test-key-7b',
      model: options.model || 'gemini-3.5-flash-lite',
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

  const piperCallEvents = [];
  const audioScheduleEvents = [];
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
          audioScheduleEvents.push({ atMs: virtualClockMs });
          vSetTimeout(() => {
            if (!this.stopped && typeof this.onended === 'function') {
              audioCtxTimeSec += this.buffer ? this.buffer.duration : 0.4;
              this.onended();
            }
          }, 80);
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
      if (type === 'phonemizeBatch' || type === 'synthesizeFromPhonemeIds') {
        piperCallEvents.push({ type, atMs: virtualClockMs, payload });
      }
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
          phonemizeMs: 8,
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
                  phonemizeBatchTotalMs: 12,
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
          const rawPcmMs = 1000;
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
                    onnxInferenceMs: 60,
                    extractPcmMs: 2,
                    workerTotalMs: 63,
                    rawPcmMs,
                    workerSentEpochMs: MockDate.now(),
                  },
                },
              },
            });
        }, 10);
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
      this.onspeechstart = null;
      this.onspeechend = null;
      this.onsoundstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      rawRecInstances.push(this);
    }
    start() {}
    abort() {}
    stop() {}
  }

  const fetchRequests = [];
  const greetingText = options.greetingText || 'Allô ? Je suis là mon cœur !';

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
    TextDecoder,
    TextEncoder,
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
      const urlStr = String(url);
      if (urlStr.includes('open-meteo')) {
        return {
          ok: true,
          json: async () => ({
            current: {
              temperature_2m: 20,
              apparent_temperature: 20,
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
            candidates: [
              { content: { parts: [{ text: JSON.stringify({ newMemories: [], eventUpdates: [] }) }] } },
            ],
          }),
        };
      }

      const sysText =
        bodyObj && bodyObj.systemInstruction && bodyObj.systemInstruction.parts && bodyObj.systemInstruction.parts[0]
          ? String(bodyObj.systemInstruction.parts[0].text || '')
          : '';
      const isGreeting = sysText.includes('OUVERTURE SPONTANÉE D’APPEL');

      fetchRequests.push({
        url: urlStr,
        headers: init.headers || {},
        body: bodyObj,
        signal: init.signal || null,
        isGreeting,
        isSse: urlStr.includes(':streamGenerateContent?alt=sse'),
        atMs: virtualClockMs,
      });

      if (isGreeting) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ reply: greetingText, emotion: 'joie' }) }],
                },
              },
            ],
          }),
        };
      }

      if (typeof options.onChatFetch === 'function') {
        return options.onChatFetch({
          url: urlStr,
          init,
          body: bodyObj,
          reqIndex: fetchRequests.length,
        });
      }

      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"tendresse",'),
        sseTextChunk('"reply":"Je suis ravie de t\'entendre ce matin. '),
        sseTextChunk('Tu as bien dormi ?"}'),
        sseStopChunk(),
      ]);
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
    'window.__testHooks = { state, APP_BUILD_ID, formatVoiceDelayReport, processConversationTurn, sendMessage, fetchVoiceCallGreeting };\n  init();\n})();'
  );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(geminiStreamCode, ctx, { filename: 'pwa/pauline-gemini-stream.js' });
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
    piperCallEvents.length = 0;
    audioScheduleEvents.length = 0;
  }

  async function triggerVoiceUserUtterance(text) {
    const rec = rawRecInstances[rawRecInstances.length - 1];
    rec.onspeechstart && rec.onspeechstart();
    await advanceTime(40);
    rec.onspeechend && rec.onspeechend();
    rec.onresult && rec.onresult(makeSpeechResultEvent([{ transcript: text, isFinal: true }]));
    await advanceTime(1500);
  }

  return {
    windowObj,
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    PaulineGeminiStream: windowObj.PaulineGeminiStream,
    fetchRequests,
    piperCallEvents,
    audioScheduleEvents,
    storageMap,
    getEl,
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getState: () => inspect('window.__testHooks.state'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    callProcessTurn: (text, opts) =>
      inspect('window.__testHooks.processConversationTurn')(text, opts),
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    triggerVoiceUserUtterance,
    getNowMs: () => virtualClockMs,
  };
}

test('01. index.html charge pauline-gemini-stream.js avant app.js et sw.js précache en v43', () => {
  const indexHtml = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');

  const streamPos = indexHtml.indexOf('<script src="pauline-gemini-stream.js" defer></script>');
  const appPos = indexHtml.indexOf('<script src="app.js" defer></script>');
  assert.ok(streamPos > 0, 'pauline-gemini-stream.js doit être chargé dans index.html');
  assert.ok(appPos > streamPos, 'pauline-gemini-stream.js doit être chargé avant app.js');

  assert.ok(swJs.includes("const CACHE_NAME = 'pauline-pwa-v44';"));
  assert.ok(swJs.includes("const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';"));
  assert.ok(swJs.includes("const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';"));
  assert.ok(swJs.includes("'./pauline-gemini-stream.js'"));
  assert.ok(swJs.includes("self.addEventListener('install'"));
  assert.ok(swJs.includes('self.skipWaiting()'));
  assert.ok(swJs.includes("self.addEventListener('activate'"));
  assert.ok(swJs.includes('self.clients.claim()'));
});

test('02. Mode vocal utilise :streamGenerateContent?alt=sse, greeting & SMS restent sur :generateContent', async () => {
  const h = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"C\'est génial de t\'entendre !"}'),
          sseStopChunk(),
        ]);
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ reply: 'Réponse SMS classique.', emotion: 'neutre' }) }] } },
          ],
        }),
      };
    },
  });

  await h.openCallAndReachListening();
  const greetingReq = h.fetchRequests.find((r) => r.isGreeting);
  assert.ok(greetingReq);
  assert.equal(greetingReq.url.endsWith(':generateContent'), true);

  await h.triggerVoiceUserUtterance('Coucou Pauline, comment tu vas ce matin ?');
  const voiceReq = h.fetchRequests.find((r) => !r.isGreeting && r.isSse);
  assert.ok(voiceReq);
  assert.match(voiceReq.url, /:streamGenerateContent\?alt=sse$/);

  h.PaulineVoiceMode.close();
  const smsRes = await h.callProcessTurn('Un petit message écrit.', { voiceMode: false });
  const smsReq = h.fetchRequests[h.fetchRequests.length - 1];
  assert.equal(smsReq.url.endsWith(':generateContent'), true);
  assert.equal(smsRes.reply, 'Réponse SMS classique.');
});

test('03. Conservation exacte du modèle sélectionné (gemini-3.5-flash-lite et gemini-2.5-flash)', async () => {
  const h1 = createPhase7bHarness({ model: 'gemini-3.5-flash-lite' });
  const r1 = await h1.callProcessTurn('Bonjour Pauline.', { voiceMode: true });
  assert.ok(r1.reply);
  assert.ok(h1.fetchRequests[0].url.includes('/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse'));

  const h2 = createPhase7bHarness({ model: 'gemini-2.5-flash' });
  const r2 = await h2.callProcessTurn('Bonjour Pauline.', { voiceMode: true });
  assert.ok(r2.reply);
  assert.ok(h2.fetchRequests[0].url.includes('/models/gemini-2.5-flash:streamGenerateContent?alt=sse'));
});

test('04. Conservation des paramètres Gemini existants et absence de responseSchema / propertyOrdering', async () => {
  const h = createPhase7bHarness({ apiKey: 'my-secret-test-key' });
  await h.callProcessTurn('Tu fais quoi aujourd’hui ?', { voiceMode: true });

  const req = h.fetchRequests[0];
  assert.equal(req.headers['Content-Type'], 'application/json');
  assert.equal(req.headers['x-goog-api-key'], 'my-secret-test-key');
  assert.equal(req.body.generationConfig.responseMimeType, 'application/json');
  assert.equal(req.body.generationConfig.temperature, 0.88);
  assert.equal(req.body.generationConfig.maxOutputTokens, 1500);
  assert.equal(req.body.generationConfig.responseSchema, undefined);
  assert.equal(req.body.generationConfig.propertyOrdering, undefined);
  assert.equal(Array.isArray(req.body.safetySettings), true);
  assert.equal(req.body.safetySettings.length, 4);
  assert.ok(req.body.systemInstruction && req.body.systemInstruction.parts[0].text.length > 50);
});

test('05. Accumulation de plusieurs événements SSE et filtrage des parties thought === true', async () => {
  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseData({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { thought: true, text: 'Réflexion secrète à ne jamais prononcer.' },
                  { text: '{"emotion":"tendresse",' },
                ],
              },
            },
          ],
        }),
        sseTextChunk('"reply":"Je viens de préparer du café '),
        sseTextChunk('et je pensais justement à notre soirée."}'),
        sseStopChunk(),
      ]),
  });

  const res = await h.callProcessTurn('Tu penses à ce soir ?', { voiceMode: true });
  assert.deepEqual({ reply: res.reply, emotion: res.emotion }, {
    reply: 'Je viens de préparer du café et je pensais justement à notre soirée.',
    emotion: 'tendresse',
  });
  assert.deepEqual(Array.from(Object.keys(res)).sort(), ['emotion', 'reply']);
  const trace = h.getTraces()[0];
  assert.equal(trace.sse.geminiStreamMode, 'sse');
  assert.equal(trace.sse.sseEventCount, 4);
  assert.equal(trace.sse.sseFinishReason, 'STOP');
});

test('06. Validation finale du JSON et rejet des finishReason != STOP (MAX_TOKENS, SAFETY)', async () => {
  const hMax = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Début de réponse coupée'),
        sseData({
          candidates: [
            { content: { role: 'model', parts: [{ text: ' net' }] }, finishReason: 'MAX_TOKENS' },
          ],
        }),
      ]),
  });
  await assert.rejects(
    () => hMax.callProcessTurn('Raconte.', { voiceMode: true }),
    /MAX_TOKENS/
  );
  const trMax = hMax.getTraces()[0];
  assert.equal(trMax.sse.sseFinishReason, 'MAX_TOKENS');
  assert.equal(trMax.sse.sseErrorCode, 'GEMINI_FINISH_REASON');
  assert.equal(trMax.sse.streamEndStatus, 'error');
  assert.equal(trMax.sse.sseCompleteMs, null);
  assert.equal(trMax.sse.safetyBlocked, false);
  assert.equal(hMax.fetchRequests.length, 1, 'Aucune seconde requête Gemini ne doit être lancée');

  const hSafety = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"tendresse","reply":"Début sensible'),
        sseData({
          candidates: [
            {
              content: { role: 'model', parts: [{}] },
              finishReason: 'SAFETY',
              safetyRatings: [
                { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true },
              ],
            },
          ],
        }),
      ]),
  });
  await assert.rejects(
    () => hSafety.callProcessTurn('Question.', { voiceMode: true }),
    /SAFETY/
  );
  const trSafety = hSafety.getTraces()[0];
  assert.equal(trSafety.sse.sseFinishReason, 'SAFETY');
  assert.equal(trSafety.sse.sseErrorCode, 'GEMINI_FINISH_REASON');
  assert.equal(trSafety.sse.streamEndStatus, 'error');
  assert.equal(trSafety.sse.sseCompleteMs, null);
  assert.equal(trSafety.sse.safetyBlocked, true);
  assert.deepEqual(Array.from(trSafety.sse.safetyCategories), ['HARM_CATEGORY_SEXUALLY_EXPLICIT']);
  assert.equal(trSafety.milestones.t4PerfMs, null);
  assert.equal(hSafety.piperCallEvents.length, 0);
});

test('07. Compatibilité totale des 10 émotions Pauline et normalisation d’alias', async () => {
  const all10 = ['neutre', 'tristesse', 'rire', 'surprise', 'tendresse', 'joie', 'contrariete', 'colere', 'inquietude', 'amour'];
  for (const emo of all10) {
    const h = createPhase7bHarness({
      onChatFetch: () =>
        makeControlledSseResponse([
          sseTextChunk(JSON.stringify({ emotion: emo, reply: `Réponse ${emo}.` })),
          sseStopChunk(),
        ]),
    });
    assert.equal(h.PaulineGeminiStream.ALLOWED_EMOTIONS.includes(emo), true);
    assert.equal(h.windowObj.PaulineContext.normalizePaulineEmotion(emo), emo);
    const res = await h.callProcessTurn('Test émotion', { voiceMode: true });
    assert.equal(res.emotion, emo);
  }

  const hAlias = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joyeuse","reply":"Je suis ravie !"}'),
        sseStopChunk(),
      ]),
  });
  const resAlias = await hAlias.callProcessTurn('Test alias', { voiceMode: true });
  assert.equal(resAlias.emotion, 'joie');
});

test('08. Réponse reply reçue avant emotion gérée correctement au format {reply, emotion}', async () => {
  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"reply":"J\'ai croisé Noémie sur le palier ce matin. '),
        sseTextChunk('Elle partait travailler.",'),
        sseTextChunk('"emotion":"surprise"}'),
        sseStopChunk(),
      ]),
  });
  const res = await h.callProcessTurn('Des nouvelles de Noémie ?', { voiceMode: true });
  assert.deepEqual({ reply: res.reply, emotion: res.emotion }, {
    reply: "J'ai croisé Noémie sur le palier ce matin. Elle partait travailler.",
    emotion: 'surprise',
  });
  assert.deepEqual(Array.from(Object.keys(res)).sort(), ['emotion', 'reply']);
});

test('09. Réponse emotion reçue avant reply gérée correctement au format {reply, emotion}', async () => {
  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"amour",'),
        sseTextChunk('"reply":"J\'ai vraiment hâte de te serrer dans mes bras ce soir."}'),
        sseStopChunk(),
      ]),
  });
  const res = await h.callProcessTurn('À ce soir !', { voiceMode: true });
  assert.deepEqual({ reply: res.reply, emotion: res.emotion }, {
    reply: "J'ai vraiment hâte de te serrer dans mes bras ce soir.",
    emotion: 'amour',
  });
  assert.deepEqual(Array.from(Object.keys(res)).sort(), ['emotion', 'reply']);
});

test('10. Erreur HTTP 500 retentée 1 fois en SSE (plafond 2 requêtes), et fallback propre sur HTTP 404 avant tout SSE', async () => {
  const h500 = createPhase7bHarness({
    onChatFetch: () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: { code: 500, status: 'INTERNAL', message: 'Erreur interne Gemini.' } }),
    }),
  });
  const turn500P = h500.callProcessTurn('Coucou', { voiceMode: true });
  const reject500P = assert.rejects(
    () => turn500P,
    /problème temporaire \(500\)/i
  );
  await h500.advanceTime(1500);
  await reject500P;
  assert.equal(h500.fetchRequests.length, 2, 'HTTP 500 est retenté 1 fois en SSE (plafond strict 2 requêtes)');
  assert.equal(h500.fetchRequests.every((r) => r.isSse), true);
  assert.equal(h500.getTraces()[0].sse.sseErrorCode, 'HTTP_500');
  assert.equal(h500.getTraces()[0].sse.retryCount, 1);
  assert.equal(h500.getTraces()[0].sse.retryTransport, 'sse');
  assert.equal(h500.getTraces()[0].sse.retryExhausted, true);

  const h404 = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ emotion: 'neutre', reply: 'Réponse via fallback non-SSE.' }) }],
              },
            },
          ],
        }),
      };
    },
  });
  const resFallback = await h404.callProcessTurn('Coucou', { voiceMode: true });
  assert.deepEqual({ reply: resFallback.reply, emotion: resFallback.emotion }, {
    reply: 'Réponse via fallback non-SSE.',
    emotion: 'neutre',
  });
  assert.equal(h404.fetchRequests.length, 2);
  assert.equal(h404.fetchRequests[1].url.endsWith(':generateContent'), true);
  assert.equal(h404.getTraces()[0].sse.geminiStreamMode, 'fallback');
  assert.equal(h404.getTraces()[0].sse.sseErrorCode, 'HTTP_404');
});

test('11. Erreur inline SSE (503) après début du flux : 1 relance REST bornée sans double relance et 0 Piper si épuisé', async () => {
  const h = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Bonjour mon cœur, '),
          sseData({ error: { code: 503, status: 'UNAVAILABLE', message: 'Service overloaded' } }),
        ]);
      }
      return {
        ok: false,
        status: 503,
        json: async () => ({ error: { code: 503, status: 'UNAVAILABLE', message: 'Still overloaded' } }),
      };
    },
  });

  const turnP = h.callProcessTurn('Salut', { voiceMode: true });
  const rejectP = assert.rejects(
    () => turnP,
    /temporairement indisponible \(503\)/i
  );
  await h.advanceTime(1500);
  await rejectP;
  assert.equal(h.fetchRequests.length, 2, 'Plafond strict à 2 requêtes (1 SSE + 1 REST)');
  assert.equal(h.fetchRequests[0].isSse, true);
  assert.equal(h.fetchRequests[1].url.endsWith(':generateContent'), true);
  assert.equal(h.piperCallEvents.length, 0, 'Aucun son Piper ne doit être lancé');
  const tr = h.getTraces()[0];
  assert.equal(tr.sse.sseErrorCode, 'GEMINI_INLINE_ERROR');
  assert.equal(tr.sse.httpStatus, 503);
  assert.equal(tr.sse.apiStatus, 'UNAVAILABLE');
  assert.equal(tr.sse.apiCode, 503);
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryTransport, 'rest');
  assert.equal(tr.sse.retryFinalStatus, 'error');
  assert.equal(tr.sse.retryFinalHttpStatus, 503);
  assert.equal(tr.sse.retryExhausted, true);
  assert.equal(tr.sse.partialReplyChars, 'Bonjour mon cœur, '.length);
  assert.equal(tr.sse.streamEndStatus, 'error');
  assert.equal(tr.sse.sseCompleteMs, null);
});

test('12. JSON tronqué : 1 relance REST bornée et aucun JSON brut prononcé ni enregistré en cas d’échec', async () => {
  const h = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Coucou mon cœur, je voulais te dire'),
        ]);
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: { parts: [{ text: '{"emotion":"joie","reply":"Toujours tronqué' }] },
              finishReason: 'STOP',
            },
          ],
        }),
      };
    },
  });

  const turnP = h.callProcessTurn('Salut', { voiceMode: true });
  const rejectP = assert.rejects(
    () => turnP,
    /invalide|incomplet|tronqué/i
  );
  await h.advanceTime(1500);
  await rejectP;
  assert.equal(h.fetchRequests.length, 2);
  assert.equal(h.fetchRequests[1].url.endsWith(':generateContent'), true);
  assert.equal(h.piperCallEvents.length, 0);
  const botMsgs = h.getState().messages.filter((m) => m.sender === 'pauline');
  assert.equal(botMsgs.length, 0, 'Aucun message JSON tronqué ne doit être persisté');
  assert.equal(h.getTraces()[0].sse.sseErrorCode, 'TRUNCATED_JSON');
  assert.equal(h.getTraces()[0].sse.retryCount, 1);
  assert.equal(h.getTraces()[0].sse.retryTransport, 'rest');
  assert.equal(h.getTraces()[0].sse.retryExhausted, true);
});

test('13. Annulation (AbortController / barge-in / raccrochage) pendant le flux SSE', async () => {
  let releaseSecondChunk = null;
  let readerCancelled = false;
  const secondChunkPromise = new Promise((resolve) => {
    releaseSecondChunk = resolve;
  });

  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse(
        [
          sseTextChunk('{"emotion":"tendresse","reply":"Première phrase en cours. '),
          async () => secondChunkPromise,
        ],
        {
          onCancel: () => {
            readerCancelled = true;
            releaseSecondChunk(null);
          },
        }
      ),
  });

  const ac = new AbortController();
  const turnPromise = h.callProcessTurn('Tu es là ?', { voiceMode: true, signal: ac.signal });
  await h.flushMicrotasks(12);

  ac.abort();
  releaseSecondChunk(null);
  await assert.rejects(() => turnPromise, (err) => err && err.name === 'AbortError');

  assert.equal(readerCancelled, true);
  assert.equal(h.fetchRequests.length, 1);
  assert.equal(h.piperCallEvents.length, 0);
  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'interrupted');
  assert.equal(tr.sse.sseCancelled, true);
  assert.equal(tr.sse.sseErrorCode, 'STREAM_CANCELLED');
});

test('14. Aucun audio ni changement phase speaking avant T4 (seule la préparation spéculative isolée seg0 runId < 0 est autorisée)', async () => {
  let releaseFinalChunk = null;
  const finalChunkGate = new Promise((resolve) => {
    releaseFinalChunk = resolve;
  });

  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je viens de réussir mon gâteau au chocolat ! '),
        sseTextChunk('Tu veux une belle part ce soir ? '),
        async () => finalChunkGate,
      ]),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Qu’est-ce que tu as préparé ?');
  await h.flushMicrotasks(15);

  // Flux SSE en cours (T4 non atteint) : Pauline réfléchit encore, zéro lecture audio et zéro run normal Piper (>= 0) !
  assert.equal(h.PaulineVoiceMode.getState().phase, 'thinking');
  assert.equal(
    h.piperCallEvents.filter((ev) => ev.payload && ev.payload.runId >= 0).length,
    0,
    'Aucun run normal Piper (>= 0) avant T4'
  );
  const preT4SpecCalls = h.piperCallEvents.filter((ev) => ev.payload && ev.payload.runId < 0);
  assert.ok(preT4SpecCalls.length >= 1, 'La spéculation seg0 isolée (runId < 0) prépare uniquement seg0');
  const preT4Phon = preT4SpecCalls.filter((ev) => ev.type === 'phonemizeBatch');
  assert.equal(preT4Phon.length, 1);
  assert.equal(preT4Phon[0].payload.chunks.length, 1);
  assert.equal(h.audioScheduleEvents.length, 0, 'Aucun AudioContext avant T4');
  assert.equal(h.getTraces()[0].milestones.t4PerfMs, null);

  // Libérer la fin du flux SSE -> T4 puis Piper
  releaseFinalChunk(sseTextChunk('Il sent trop bon !"}') + sseStopChunk());
  await h.advanceTime(250);

  const trace = h.getTraces()[0];
  assert.equal(typeof trace.milestones.t4PerfMs, 'number');
  assert.equal(typeof trace.milestones.t5aPerfMs, 'number');
  assert.ok(
    trace.milestones.t5aPerfMs >= trace.milestones.t4PerfMs,
    `T5a (${trace.milestones.t5aPerfMs}) doit impérativement être >= T4 (${trace.milestones.t4PerfMs})`
  );
  assert.ok(h.piperCallEvents.length > 0);
  assert.ok(
    h.piperCallEvents
      .filter((ev) => ev.payload && ev.payload.runId >= 0)
      .every((ev) => ev.atMs >= trace.milestones.t4PerfMs)
  );
  assert.ok(h.audioScheduleEvents.length > 0);
});

test('15. Format final {reply, emotion} inchangé et mesures SSE complètes en RAM uniquement', async () => {
  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"rire",'),
        sseTextChunk('"reply":"Haha tu m\'as bien fait rire avec ça !"}'),
        sseStopChunk(),
      ]),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Écoute cette blague.');
  await h.advanceTime(250);

  const traces = h.getTraces();
  assert.equal(traces.length, 1);
  const tr = traces[0];
  assert.equal(tr.sse.geminiStreamMode, 'sse');
  assert.equal(tr.sse.sseEventCount, 3);
  assert.equal(typeof tr.sse.sseFirstEventMs, 'number');
  assert.equal(typeof tr.sse.sseFirstTextMs, 'number');
  assert.equal(typeof tr.sse.sseCompleteMs, 'number');
  assert.equal(typeof tr.sse.sseParseMs, 'number');
  assert.equal(tr.sse.sseErrorCode, null);
  assert.equal(tr.sse.sseFinishReason, 'STOP');
  assert.equal(tr.sse.sseCancelled, false);
  assert.equal(typeof tr.milestones.t3PerfMs, 'number');

  // Vérifier que les mesures SSE restent strictement en RAM et sans texte personnel
  for (const [k, v] of h.storageMap.entries()) {
    assert.equal(String(v).includes('sseFirstEventMs'), false, `Aucune fuite dans localStorage (${k})`);
    assert.equal(String(v).includes('geminiStreamMode'), false, `Aucune fuite dans localStorage (${k})`);
  }
  const report = h.getVoiceDelayReport();
  assert.match(report, /SSE: mode=sse \| events=3/);
  assert.equal(report.includes('Haha tu'), false, 'Aucun texte personnel dans le rapport');
  assert.equal(/pauline-pwa-v\d+/i.test(report), false, 'Aucun nom de cache SW inventé dans le rapport');
});

test('16. JSON invalide reçu dans SSE : 1 retry REST max puis erreur contrôlée sans retour de JSON brut', async () => {
  const h = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Bonjour",}'),
          sseStopChunk(),
        ]);
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: { parts: [{ text: '{"emotion":"joie","reply":"Bonjour",}' }] },
              finishReason: 'STOP',
            },
          ],
        }),
      };
    },
  });

  const turnP = h.callProcessTurn('Test invalide', { voiceMode: true });
  const rejectP = assert.rejects(
    () => turnP,
    /JSON|Clé JSON|invalide/i
  );
  await h.advanceTime(1500);
  await rejectP;
  assert.equal(h.fetchRequests.length, 2);
  assert.equal(h.getTraces()[0].sse.sseErrorCode, 'INVALID_JSON');
  assert.equal(h.getTraces()[0].sse.retryCount, 1);
  assert.equal(h.getTraces()[0].sse.retryTransport, 'rest');
  assert.equal(h.piperCallEvents.length, 0);
});

test('17. Réponse SSE sans body.getReader() : fallback contrôlé vers :generateContent', async () => {
  const h = createPhase7bHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return { ok: true, status: 200, body: null };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ emotion: 'tendresse', reply: 'Fallback sans stream.' }) }],
              },
            },
          ],
        }),
      };
    },
  });

  const res = await h.callProcessTurn('Tu m’entends ?', { voiceMode: true });
  assert.deepEqual({ reply: res.reply, emotion: res.emotion }, {
    reply: 'Fallback sans stream.',
    emotion: 'tendresse',
  });
  assert.equal(h.getTraces()[0].sse.geminiStreamMode, 'fallback');
  assert.equal(h.getTraces()[0].sse.sseErrorCode, 'STREAM_UNSUPPORTED');
});

test('18. Délai d’attente SSE dépassé (timeout 30s) : erreur contrôlée non-AbortError', async () => {
  let rejectPendingRead = null;
  const h = createPhase7bHarness({
    onChatFetch: () =>
      makeControlledSseResponse(
        [
          sseTextChunk('{"emotion":"neutre","reply":"Patience... '),
          () =>
            new Promise((_, reject) => {
              rejectPendingRead = reject;
            }),
        ],
        {
          onCancel: () => {
            if (rejectPendingRead) {
              const e = new Error('Aborted');
              e.name = 'AbortError';
              rejectPendingRead(e);
            }
          },
        }
      ),
  });

  const turnPromise = h.callProcessTurn('Allô ?', { voiceMode: true });
  const rejectPromise = assert.rejects(
    () => turnPromise,
    (err) => err && err.name !== 'AbortError' && /expiré|délai/i.test(err.message)
  );
  await h.advanceTime(30100);
  await rejectPromise;
  const tr = h.getTraces()[0];
  assert.equal(tr.sse.sseErrorCode, 'SSE_TIMEOUT');
  assert.equal(tr.sse.sseCancelled, false);
});
