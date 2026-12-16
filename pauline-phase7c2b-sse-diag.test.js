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

function sseStopChunk(usageMetadata = { promptTokenCount: 90, candidatesTokenCount: 20, thoughtsTokenCount: 15, totalTokenCount: 125 }) {
  return sseData({
    candidates: [
      {
        content: { role: 'model', parts: [{}] },
        finishReason: 'STOP',
        index: 0,
      },
    ],
    usageMetadata,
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

function createHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let virtualClockMs = 1000;
  const baseEpochMs = Date.UTC(2026, 11, 16, 10, 0, 0);
  let nextTimerId = 1;
  const timers = new Map();

  function vSetTimeout(fn, delayMs = 0, ...args) {
    const id = (nextTimerId += 1);
    const safeDelay = Math.max(0, Number(delayMs) || 0);
    timers.set(id, { id, fn, args, delayMs: safeDelay, fireAt: virtualClockMs + safeDelay, interval: null });
    return id;
  }

  function vClearTimeout(id) {
    timers.delete(id);
  }

  function vSetInterval(fn, intervalMs = 1000, ...args) {
    const id = (nextTimerId += 1);
    const safeMs = Math.max(10, Number(intervalMs) || 1000);
    timers.set(id, { id, fn, args, delayMs: safeMs, fireAt: virtualClockMs + safeMs, interval: safeMs });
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
    ['piper-diag-details', 'details'],
    ['piper-diag-cause-pill', 'span'],
    ['piper-diag-box', 'pre'],
    ['error-banner', 'div', ['hidden']],
    ['error-banner-text', 'span'],
  ].forEach(([id, tag, cls, attrs]) => registerEl(id, tag, cls || [], attrs || {}));

  const getEl = (id) => {
    if (!domMap.has(id)) registerEl(id);
    return domMap.get(id);
  };

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: options.apiKey || 'secret-key-diag-test',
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
      return { fftSize: 256, smoothingTimeConstant: 0.72, frequencyBinCount: 128, context: this, connect() {}, getByteTimeDomainData() {} };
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

  class MockPiperWorker {
    constructor() {
      this.onmessage = null;
      this.onerror = null;
    }
    postMessage(msg) {
      const { id, type, payload = {} } = msg || {};
      if (type === 'phonemizeBatch' || type === 'synthesizeFromPhonemeIds') {
        piperCallEvents.push({ type, atMs: virtualClockMs });
      }
      if (type === 'ping') {
        queueMicrotask(() => {
          this.onmessage &&
            this.onmessage({
              data: { id, ok: true, result: { alive: true, voiceId: 'fr_FR-siwis-low', hasSession: true, hasPhonemizer: true, sampleRate: 16000 } },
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
                result: { stored: true, voiceId: 'fr_FR-siwis-low', storedVoices: { 'fr_FR-siwis-low': true }, sampleRate: 16000 },
              },
            });
        });
        return;
      }
      if (type === 'phonemizeBatch') {
        const chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
        const phonemeIdsPerChunk = chunks.map((chunk) => new Array(Math.max(10, chunk.length)).fill(7));
        queueMicrotask(() => {
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  phonemeIdsPerChunk,
                  sampleRate: 16000,
                  phonemizeStats: chunks.map((_, idx) => ({ idx, phonemizeMs: 8, phonemeCount: phonemeIdsPerChunk[idx].length })),
                  phonemizeBatchTotalMs: 10,
                },
              },
            });
        });
        return;
      }
      if (type === 'synthesizeFromPhonemeIds') {
        vSetTimeout(() => {
          const samples = makeAudioSamples(900, 16000);
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  samplesBuffer: samples.buffer,
                  sampleRate: 16000,
                  metrics: { phonemeCount: 15, onnxInferenceMs: 50, rawPcmMs: 900, workerTotalMs: 55 },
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
      this.onspeechstart = null;
      this.onspeechend = null;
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
      storage: { getDirectory: async () => ({}), persisted: async () => true },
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
        return { ok: true, json: async () => ({ current: { temperature_2m: 20, weather_code: 1, is_day: 1 } }) };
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
      const sysText =
        bodyObj && bodyObj.systemInstruction && bodyObj.systemInstruction.parts && bodyObj.systemInstruction.parts[0]
          ? String(bodyObj.systemInstruction.parts[0].text || '')
          : '';
      const isGreeting = sysText.includes('OUVERTURE SPONTANÉE D’APPEL');

      fetchRequests.push({
        url: urlStr,
        headers: init.headers || {},
        body: bodyObj,
        isGreeting,
        isSse: urlStr.includes(':streamGenerateContent?alt=sse'),
      });

      if (isGreeting) {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Allô ?', emotion: 'joie' }) }] } }],
          }),
        };
      }

      if (typeof options.onChatFetch === 'function') {
        return options.onChatFetch({ url: urlStr, init, body: bodyObj, reqIndex: fetchRequests.length });
      }

      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Coucou mon cœur ! Comment tu te sens aujourd\'hui ?"}'),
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
    'window.__testHooks = { state, APP_BUILD_ID, formatVoiceDelayReport, processConversationTurn };\n  init();\n})();'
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
    fetchRequests,
    piperCallEvents,
    audioScheduleEvents,
    storageMap,
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getState: () => inspect('window.__testHooks.state'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    callProcessTurn: (text, opts) => inspect('window.__testHooks.processConversationTurn')(text, opts),
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    triggerVoiceUserUtterance,
  };
}

function assertNoSensitiveLeak(h, forbiddenFragments = []) {
  const report = h.getVoiceDelayReport();
  const tracesJson = JSON.stringify(h.getTraces());
  for (const [k, v] of h.storageMap.entries()) {
    assert.equal(String(v).includes('sseErrorCode'), false, `Aucune trace RAM persistée (${k})`);
    assert.equal(String(v).includes('safetyRatings'), false, `Aucune trace safetyRatings persistée (${k})`);
  }
  assert.equal(tracesJson.includes('secret-key-diag-test'), false, 'Aucune clé API dans les traces');
  assert.equal(report.includes('secret-key-diag-test'), false, 'Aucune clé API dans le rapport');
  for (const frag of forbiddenFragments) {
    assert.equal(tracesJson.includes(frag), false, `Aucun texte/payload brut dans trace RAM: ${frag}`);
    assert.equal(report.includes(frag), false, `Aucun texte/payload brut dans rapport: ${frag}`);
  }
}

test('01. Erreurs inline 429, 503, 400, 401, 403 et champs absents : propagation exacte dans voiceTrace.sse sans texte brut', async () => {
  const inlineCases = [
    { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota limit exceeded internal msg 429', expectRetry: false },
    { code: 503, status: 'UNAVAILABLE', message: 'Backend overloaded internal msg 503', expectRetry: true },
    { code: 400, status: 'INVALID_ARGUMENT', message: 'Bad field internal msg 400', expectRetry: false },
    { code: 401, status: 'UNAUTHENTICATED', message: 'Bad credentials internal msg 401', expectRetry: false },
    { code: 403, status: 'PERMISSION_DENIED', message: 'Forbidden resource internal msg 403', expectRetry: false },
    { code: null, status: null, message: 'Opaque inline error internal msg', expectRetry: false },
  ];

  for (const item of inlineCases) {
    const errorObj = { message: item.message };
    if (item.code !== null) errorObj.code = item.code;
    if (item.status !== null) errorObj.status = item.status;

    const h = createHarness({
      onChatFetch: ({ url }) => {
        if (url.includes(':streamGenerateContent?alt=sse')) {
          return makeControlledSseResponse([
            async () => {
              await new Promise((resolve) => setTimeout(resolve, 1));
              return sseData({ error: errorObj });
            },
          ]);
        }
        return {
          ok: false,
          status: item.code || 503,
          json: async () => ({ error: errorObj }),
        };
      },
    });

    const turnP = h.callProcessTurn('Bonjour Pauline.', { voiceMode: true });
    const rejectP = assert.rejects(
      () => turnP,
      (err) => {
        if (!err) return false;
        return item.expectRetry
          ? /temporairement indisponible \(503\)/i.test(err.message)
          : err.message === item.message;
      }
    );
    if (item.expectRetry) {
      await h.advanceTime(1500);
    }
    await rejectP;

    const tr = h.getTraces()[0];
    assert.equal(tr.status, 'incomplete');
    assert.equal(tr.milestones.t4PerfMs, null);
    assert.equal(tr.replyChars, 0);
    assert.equal(h.piperCallEvents.length, 0);
    assert.equal(h.fetchRequests.length, item.expectRetry ? 2 : 1);

    assert.equal(tr.sse.sseErrorCode, 'GEMINI_INLINE_ERROR');
    assert.equal(tr.sse.httpStatus, item.code);
    assert.equal(tr.sse.apiStatus, item.status);
    assert.equal(tr.sse.apiCode, item.code);
    assert.equal(tr.sse.retryCount, item.expectRetry ? 1 : 0);
    assert.equal(tr.sse.retryExhausted, item.expectRetry);
    assert.equal(tr.sse.streamEndStatus, 'error');
    assert.equal(tr.sse.sseCompleteMs, null);
    assert.equal(typeof tr.sse.sseEndMs, 'number');
    assert.equal(tr.sse.partialReplyChars, 0);

    assertNoSensitiveLeak(h, [item.message, 'Bonjour Pauline']);
  }
});

test('02. SAFETY après fragments textuels avec safetyRatings et usageMetadata (incl. thoughtsTokenCount & thoughtPartsIgnored)', async () => {
  const partialSecret = 'Voici une phrase partielle confidentielle ';
  const h = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseData({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  { thought: true, text: 'Réflexion interne secrète A' },
                  { text: '{"emotion":"tendresse","reply":"' + partialSecret },
                ],
              },
              safetyRatings: [
                { category: 'HARM_CATEGORY_HARASSMENT', probability: 'LOW', blocked: false },
              ],
              index: 0,
            },
          ],
          usageMetadata: { promptTokenCount: 250, thoughtsTokenCount: 95 },
        }),
        sseData({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ thought: true, text: 'Réflexion interne secrète B' }],
              },
              finishReason: 'SAFETY',
              safetyRatings: [
                { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true },
              ],
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 250,
            candidatesTokenCount: 11,
            thoughtsTokenCount: 95,
            totalTokenCount: 356,
          },
        }),
      ]),
  });

  await assert.rejects(
    () => h.callProcessTurn('Dis-moi un secret.', { voiceMode: true }),
    /SAFETY/
  );

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'incomplete');
  assert.equal(tr.milestones.t4PerfMs, null);
  assert.equal(tr.replyChars, 0);
  assert.equal(h.piperCallEvents.length, 0);
  assert.equal(h.getState().messages.filter((m) => m.sender === 'pauline').length, 0);

  assert.equal(tr.sse.sseErrorCode, 'GEMINI_FINISH_REASON');
  assert.equal(tr.sse.sseFinishReason, 'SAFETY');
  assert.equal(tr.sse.streamEndStatus, 'error');
  assert.equal(tr.sse.sseCompleteMs, null);
  assert.equal(typeof tr.sse.sseEndMs, 'number');
  assert.equal(tr.sse.safetyBlocked, true);
  assert.deepEqual(Array.from(tr.sse.safetyCategories), [
    'HARM_CATEGORY_HARASSMENT',
    'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  ]);
  assert.deepEqual(Array.from(tr.sse.safetyBlockedCategories), ['HARM_CATEGORY_SEXUALLY_EXPLICIT']);
  assert.deepEqual(JSON.parse(JSON.stringify(tr.sse.safetyRatings)), [
    { category: 'HARM_CATEGORY_HARASSMENT', probability: 'LOW', blocked: false },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true },
  ]);
  assert.equal(tr.sse.thoughtPartsIgnored, 2);
  assert.equal(tr.sse.promptTokenCount, 250);
  assert.equal(tr.sse.candidatesTokenCount, 11);
  assert.equal(tr.sse.thoughtsTokenCount, 95);
  assert.equal(tr.sse.partialReplyChars, partialSecret.length);

  assertNoSensitiveLeak(h, [partialSecret, 'Réflexion interne secrète', 'Dis-moi un secret']);
});

test('03. SAFETY sans safetyRatings ni usageMetadata (candidat & promptFeedback)', async () => {
  const hCand = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"neutre","reply":"Fragment avant filtre '),
        sseData({
          candidates: [{ content: { role: 'model', parts: [{}] }, finishReason: 'SAFETY', index: 0 }],
        }),
      ]),
  });

  await assert.rejects(() => hCand.callProcessTurn('Test', { voiceMode: true }), /SAFETY/);
  const trCand = hCand.getTraces()[0];
  assert.equal(trCand.sse.sseErrorCode, 'GEMINI_FINISH_REASON');
  assert.equal(trCand.sse.sseFinishReason, 'SAFETY');
  assert.equal(trCand.sse.safetyBlocked, true);
  assert.deepEqual(trCand.sse.safetyCategories, []);
  assert.deepEqual(trCand.sse.safetyBlockedCategories, []);
  assert.deepEqual(trCand.sse.safetyRatings, []);
  assert.equal(trCand.sse.promptTokenCount, null);
  assert.equal(trCand.sse.candidatesTokenCount, null);
  assert.equal(trCand.sse.thoughtsTokenCount, null);
  assert.equal(trCand.sse.partialReplyChars, 'Fragment avant filtre '.length);
  assert.equal(trCand.sse.sseCompleteMs, null);
  assert.equal(trCand.sse.streamEndStatus, 'error');
  assert.equal(trCand.milestones.t4PerfMs, null);
  assert.equal(hCand.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hCand, ['Fragment avant filtre']);

  const hPrompt = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseData({ promptFeedback: { blockReason: 'SAFETY' } }),
      ]),
  });
  await assert.rejects(() => hPrompt.callProcessTurn('Test', { voiceMode: true }), /SAFETY/);
  const trPrompt = hPrompt.getTraces()[0];
  assert.equal(trPrompt.sse.sseErrorCode, 'GEMINI_BLOCKED');
  assert.equal(trPrompt.sse.sseFinishReason, 'SAFETY');
  assert.equal(trPrompt.sse.safetyBlocked, true);
  assert.deepEqual(trPrompt.sse.safetyCategories, []);
  assert.equal(trPrompt.sse.streamEndStatus, 'error');
  assert.equal(trPrompt.sse.sseCompleteMs, null);
  assert.equal(trPrompt.milestones.t4PerfMs, null);
  assert.equal(hPrompt.piperCallEvents.length, 0);
});

test('04. Rupture réseau avant HTTP (SSE_FETCH_ERROR) vs en cours de lecture (SSE_STREAM_READ_ERROR)', async () => {
  // Cas A : fetch() échoue avant toute réponse HTTP -> 1 relance SSE bornée
  const hPreHttp = createHarness({
    onChatFetch: () => {
      throw new TypeError('Failed to fetch network down');
    },
  });
  const preHttpP = hPreHttp.callProcessTurn('Allô ?', { voiceMode: true });
  const preHttpReject = assert.rejects(
    () => preHttpP,
    /réseau temporaire/i
  );
  await hPreHttp.advanceTime(1500);
  await preHttpReject;
  assert.equal(hPreHttp.fetchRequests.length, 2);
  assert.equal(hPreHttp.fetchRequests.every((r) => r.isSse), true);
  const trPre = hPreHttp.getTraces()[0];
  assert.equal(trPre.sse.sseErrorCode, 'SSE_FETCH_ERROR');
  assert.equal(trPre.sse.retryCount, 1);
  assert.equal(trPre.sse.retryTransport, 'sse');
  assert.equal(trPre.sse.retryExhausted, true);
  assert.equal(trPre.sse.streamEndStatus, 'error');
  assert.equal(trPre.sse.sseCompleteMs, null);
  assert.equal(trPre.sse.httpStatus, null);
  assert.equal(trPre.sse.sseEventCount, 0);
  assert.equal(trPre.milestones.t4PerfMs, null);
  assert.equal(hPreHttp.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hPreHttp, ['Failed to fetch network down']);

  // Cas B : HTTP 200 reçu, rupture pendant reader.read() avant le premier événement -> 1 relance REST bornée
  const hReadZero = createHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          () => Promise.reject(new Error('Connection reset before first event')),
        ]);
      }
      throw new TypeError('REST fallback network down');
    },
  });
  const readZeroP = hReadZero.callProcessTurn('Allô ?', { voiceMode: true });
  const readZeroReject = assert.rejects(
    () => readZeroP,
    /réseau temporaire/i
  );
  await hReadZero.advanceTime(1500);
  await readZeroReject;
  assert.equal(hReadZero.fetchRequests.length, 2);
  assert.equal(hReadZero.fetchRequests[1].url.endsWith(':generateContent'), true);
  const trReadZero = hReadZero.getTraces()[0];
  assert.equal(trReadZero.sse.sseErrorCode, 'SSE_STREAM_READ_ERROR');
  assert.equal(trReadZero.sse.retryCount, 1);
  assert.equal(trReadZero.sse.retryTransport, 'rest');
  assert.equal(trReadZero.sse.retryExhausted, true);
  assert.equal(trReadZero.sse.streamEndStatus, 'error');
  assert.equal(trReadZero.sse.sseCompleteMs, null);
  assert.equal(trReadZero.sse.sseEventCount, 0);
  assert.equal(trReadZero.milestones.t4PerfMs, null);
  assert.equal(hReadZero.piperCallEvents.length, 0);

  // Cas C : HTTP 200 reçu, rupture pendant reader.read() après fragments textuels -> 1 relance REST bornée sans fuite
  const hReadMid = createHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Première partie secrète '),
          () => Promise.reject(new Error('Stream aborted mid-body')),
        ]);
      }
      throw new TypeError('REST aborted too');
    },
  });
  const readMidP = hReadMid.callProcessTurn('Raconte.', { voiceMode: true });
  const readMidReject = assert.rejects(
    () => readMidP,
    /réseau temporaire/i
  );
  await hReadMid.advanceTime(1500);
  await readMidReject;
  assert.equal(hReadMid.fetchRequests.length, 2);
  assert.equal(hReadMid.fetchRequests[1].url.endsWith(':generateContent'), true);
  const trReadMid = hReadMid.getTraces()[0];
  assert.equal(trReadMid.sse.sseErrorCode, 'SSE_STREAM_READ_ERROR');
  assert.equal(trReadMid.sse.retryCount, 1);
  assert.equal(trReadMid.sse.retryTransport, 'rest');
  assert.equal(trReadMid.sse.retryExhausted, true);
  assert.equal(trReadMid.sse.streamEndStatus, 'error');
  assert.equal(trReadMid.sse.sseCompleteMs, null);
  assert.equal(trReadMid.sse.sseEventCount, 1);
  assert.equal(trReadMid.sse.partialReplyChars, 'Première partie secrète '.length);
  assert.equal(trReadMid.milestones.t4PerfMs, null);
  assert.equal(hReadMid.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hReadMid, ['Première partie secrète', 'Stream aborted mid-body']);
});

test('05. Échec du fallback REST (SSE_FALLBACK_ERROR) sans écraser l’erreur réelle ni perdre les codes HTTP', async () => {
  // Cas A : SSE 404 -> fallback REST HTTP 500 INTERNAL
  const hHttpFail = createHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      return {
        ok: false,
        status: 500,
        json: async () => ({
          error: { code: 500, status: 'INTERNAL', message: 'Secret REST fallback crash' },
        }),
      };
    },
  });

  await assert.rejects(
    () => hHttpFail.callProcessTurn('Coucou', { voiceMode: true }),
    /Secret REST fallback crash/
  );
  assert.equal(hHttpFail.fetchRequests.length, 2);
  const trHttp = hHttpFail.getTraces()[0];
  assert.equal(trHttp.sse.geminiStreamMode, 'fallback');
  assert.equal(trHttp.sse.sseErrorCode, 'SSE_FALLBACK_ERROR');
  assert.equal(trHttp.sse.fallbackTriggerCode, 'HTTP_404');
  assert.equal(trHttp.sse.fallbackTriggerHttpStatus, 404);
  assert.equal(trHttp.sse.httpStatus, 500);
  assert.equal(trHttp.sse.apiStatus, 'INTERNAL');
  assert.equal(trHttp.sse.apiCode, 500);
  assert.equal(trHttp.sse.streamEndStatus, 'error');
  assert.equal(trHttp.sse.sseCompleteMs, null);
  assert.equal(trHttp.milestones.t4PerfMs, null);
  assert.equal(hHttpFail.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hHttpFail, ['Secret REST fallback crash']);

  // Cas B : STREAM_UNSUPPORTED (body null) -> fallback REST erreur réseau
  const hNetFail = createHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return { ok: true, status: 200, body: null };
      }
      throw new TypeError('REST socket hangup');
    },
  });
  await assert.rejects(
    () => hNetFail.callProcessTurn('Coucou', { voiceMode: true }),
    /REST socket hangup/
  );
  const trNet = hNetFail.getTraces()[0];
  assert.equal(trNet.sse.geminiStreamMode, 'fallback');
  assert.equal(trNet.sse.sseErrorCode, 'SSE_FALLBACK_ERROR');
  assert.equal(trNet.sse.fallbackTriggerCode, 'STREAM_UNSUPPORTED');
  assert.equal(trNet.sse.fallbackTriggerHttpStatus, 200);
  assert.equal(trNet.sse.httpStatus, null);
  assert.equal(trNet.sse.apiStatus, null);
  assert.equal(trNet.sse.apiCode, null);
  assert.equal(trNet.sse.streamEndStatus, 'error');
  assert.equal(trNet.sse.sseCompleteMs, null);
  assert.equal(trNet.milestones.t4PerfMs, null);
  assert.equal(hNetFail.piperCallEvents.length, 0);
});

test('06. Annulation utilisateur (STREAM_CANCELLED) et Timeout (SSE_TIMEOUT) : streamEndStatus exact, sseCompleteMs=null, 0 Piper', async () => {
  // Annulation
  let releaseSecond = null;
  const secondGate = new Promise((r) => {
    releaseSecond = r;
  });
  const hCancel = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse(
        [sseTextChunk('{"emotion":"joie","reply":"Texte interrompu '), () => secondGate],
        { onCancel: () => releaseSecond(null) }
      ),
  });
  const ac = new AbortController();
  const turnP = hCancel.callProcessTurn('Allô ?', { voiceMode: true, signal: ac.signal });
  await hCancel.flushMicrotasks(10);
  ac.abort();
  releaseSecond(null);
  await assert.rejects(() => turnP, (e) => e && e.name === 'AbortError');
  const trCancel = hCancel.getTraces()[0];
  assert.equal(trCancel.sse.sseErrorCode, 'STREAM_CANCELLED');
  assert.equal(trCancel.sse.streamEndStatus, 'cancelled');
  assert.equal(trCancel.sse.sseCancelled, true);
  assert.equal(trCancel.sse.sseCompleteMs, null);
  assert.equal(trCancel.sse.partialReplyChars, 'Texte interrompu '.length);
  assert.equal(trCancel.milestones.t4PerfMs, null);
  assert.equal(hCancel.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hCancel, ['Texte interrompu']);

  // Timeout 30s
  let rejectPending = null;
  const hTimeout = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse(
        [
          sseTextChunk('{"emotion":"neutre","reply":"Attente longue '),
          () =>
            new Promise((_, reject) => {
              rejectPending = reject;
            }),
        ],
        {
          onCancel: () => {
            if (rejectPending) {
              const e = new Error('Aborted');
              e.name = 'AbortError';
              rejectPending(e);
            }
          },
        }
      ),
  });
  const timeoutTurn = hTimeout.callProcessTurn('Tu es là ?', { voiceMode: true });
  const timeoutAssert = assert.rejects(
    () => timeoutTurn,
    (e) => e && e.name !== 'AbortError' && /expiré|délai/i.test(e.message)
  );
  await hTimeout.advanceTime(30100);
  await timeoutAssert;
  const trTo = hTimeout.getTraces()[0];
  assert.equal(trTo.sse.sseErrorCode, 'SSE_TIMEOUT');
  assert.equal(trTo.sse.streamEndStatus, 'timeout');
  assert.equal(trTo.sse.sseCancelled, false);
  assert.equal(trTo.sse.sseCompleteMs, null);
  assert.equal(trTo.sse.partialReplyChars, 'Attente longue '.length);
  assert.equal(trTo.milestones.t4PerfMs, null);
  assert.equal(hTimeout.piperCallEvents.length, 0);
  assertNoSensitiveLeak(hTimeout, ['Attente longue']);
});

test('07. Succès SSE et flux vocal bout-en-bout : streamEndStatus=success, sseCompleteMs valide, paramètres inchangés', async () => {
  const h = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je suis trop contente de te parler ce matin !"}'),
        sseStopChunk({ promptTokenCount: 180, candidatesTokenCount: 22, thoughtsTokenCount: 14, totalTokenCount: 216 }),
      ]),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Bonjour Pauline, tu vas bien ?');
  await h.advanceTime(250);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.sse.geminiStreamMode, 'sse');
  assert.equal(tr.sse.streamEndStatus, 'success');
  assert.equal(typeof tr.sse.sseCompleteMs, 'number');
  assert.equal(typeof tr.sse.sseEndMs, 'number');
  assert.equal(tr.sse.sseErrorCode, null);
  assert.equal(tr.sse.sseFinishReason, 'STOP');
  assert.equal(tr.sse.safetyBlocked, false);
  assert.equal(tr.sse.promptTokenCount, 180);
  assert.equal(tr.sse.candidatesTokenCount, 22);
  assert.equal(tr.sse.thoughtsTokenCount, 14);
  assert.equal(tr.sse.partialReplyChars, 0);
  assert.ok(tr.milestones.t4PerfMs >= tr.milestones.t2bPerfMs);
  assert.ok(h.piperCallEvents.length > 0);
  assert.ok(h.piperCallEvents.every((ev) => ev.atMs >= tr.milestones.t4PerfMs));

  const voiceReq = h.fetchRequests.find((r) => !r.isGreeting && r.isSse);
  assert.ok(voiceReq);
  assert.equal(voiceReq.body.generationConfig.temperature, 0.88);
  assert.equal(voiceReq.body.generationConfig.maxOutputTokens, 1500);
  assert.equal(voiceReq.body.safetySettings.length, 4);
  assertNoSensitiveLeak(h, ['Je suis trop contente', 'Bonjour Pauline']);
});

test('08. Erreur inline pendant un appel vocal complet : bascule UI erreur, 0 Piper, T4 null, 0 retry', async () => {
  const h = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseData({
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Rate limit exceeded during voice call',
          },
        }),
      ]),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Dis-moi comment va ta journée.');
  await h.advanceTime(250);

  assert.equal(h.windowObj.PaulineVoiceMode.getState().phase, 'error');
  assert.equal(h.piperCallEvents.length, 0);
  assert.equal(h.audioScheduleEvents.length, 0);
  assert.equal(h.fetchRequests.filter((r) => !r.isGreeting).length, 1);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'incomplete');
  assert.equal(tr.milestones.t4PerfMs, null);
  assert.equal(tr.sse.sseErrorCode, 'GEMINI_INLINE_ERROR');
  assert.equal(tr.sse.httpStatus, 429);
  assert.equal(tr.sse.apiStatus, 'RESOURCE_EXHAUSTED');
  assert.equal(tr.sse.apiCode, 429);
  assert.equal(tr.sse.streamEndStatus, 'error');
  assert.equal(tr.sse.sseCompleteMs, null);
  assertNoSensitiveLeak(h, ['Rate limit exceeded during voice call']);
});
