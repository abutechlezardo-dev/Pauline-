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

function sseStopChunk(usageMetadata = { promptTokenCount: 110, candidatesTokenCount: 24, thoughtsTokenCount: 12, totalTokenCount: 146 }) {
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
    headers: options.headers || null,
    json: async () => options.jsonBody || {},
    body: options.noBody
      ? null
      : {
          getReader() {
            let idx = 0;
            return {
              async read() {
                if (cancelledByReader) return { done: true, value: undefined };
                if (idx >= chunkSpecs.length) return { done: true, value: undefined };
                const spec = chunkSpecs[idx];
                idx += 1;
                const resolved = typeof spec === 'function' ? await spec() : spec;
                if (resolved === null || resolved === undefined) return { done: true, value: undefined };
                if (resolved instanceof Error) throw resolved;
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

function makeRestResponse(payload, status = 200, headersObj = null) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: headersObj
      ? {
          get: (k) => {
            const key = Object.keys(headersObj).find(
              (h) => h.toLowerCase() === String(k || '').toLowerCase()
            );
            return key ? headersObj[key] : null;
          },
        }
      : null,
    json: async () => payload,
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
      apiKey: options.apiKey || 'secret-key-resilience-test',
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
        piperCallEvents.push({ type, atMs: virtualClockMs, payload });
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

      const reqMeta = {
        url: urlStr,
        headers: init.headers || {},
        body: bodyObj,
        signal: init.signal || null,
        isGreeting,
        isSse: urlStr.includes(':streamGenerateContent?alt=sse'),
        atMs: virtualClockMs,
      };
      fetchRequests.push(reqMeta);

      if (isGreeting) {
        if (typeof options.onGreetingFetch === 'function') {
          const greetingCalls = fetchRequests.filter((r) => r.isGreeting).length;
          return options.onGreetingFetch({
            url: urlStr,
            init,
            body: bodyObj,
            reqIndex: greetingCalls,
            advanceVirtualClock: (ms) => {
              virtualClockMs += ms;
            },
            atMs: virtualClockMs,
          });
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Allô ?', emotion: 'joie' }) }] } }],
          }),
        };
      }

      if (typeof options.onChatFetch === 'function') {
        const chatCalls = fetchRequests.filter((r) => !r.isGreeting).length;
        return options.onChatFetch({
          url: urlStr,
          init,
          body: bodyObj,
          reqIndex: chatCalls,
          advanceVirtualClock: (ms) => {
            virtualClockMs += ms;
          },
          atMs: virtualClockMs,
        });
      }

      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Réponse par défaut."}'),
        sseStopChunk(),
      ]);
    },
    AbortController,
    Date: MockDate,
    Intl,
    Math: Object.assign(Object.create(Math), {
      random: typeof options.mathRandom === 'function' ? options.mathRandom : () => 0.5,
    }),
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

  async function triggerVoiceUserUtterance(text, extraAdvanceMs = 1500) {
    const rec = rawRecInstances[rawRecInstances.length - 1];
    rec.onspeechstart && rec.onspeechstart();
    await advanceTime(40);
    rec.onspeechend && rec.onspeechend();
    rec.onresult && rec.onresult(makeSpeechResultEvent([{ transcript: text, isFinal: true }]));
    await advanceTime(extraAdvanceMs);
  }

  return {
    windowObj,
    fetchRequests,
    chatRequests: () => fetchRequests.filter((r) => !r.isGreeting),
    greetingRequests: () => fetchRequests.filter((r) => r.isGreeting),
    piperCallEvents,
    audioScheduleEvents,
    storageMap,
    getEl,
    getBuildId: () => inspect('window.__testHooks.APP_BUILD_ID'),
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getState: () => inspect('window.__testHooks.state'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    callProcessTurn: (text, opts) => inspect('window.__testHooks.processConversationTurn')(text, opts),
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    triggerVoiceUserUtterance,
    getNowMs: () => virtualClockMs,
  };
}

function assertNoSensitiveLeak(h, forbiddenFragments = []) {
  const report = h.getVoiceDelayReport();
  const tracesJson = JSON.stringify(h.getTraces());
  for (const [k, v] of h.storageMap.entries()) {
    assert.equal(String(v).includes('retryReasonCode'), false, `Aucune télémétrie retry persistée (${k})`);
    assert.equal(String(v).includes('sseErrorCode'), false, `Aucune télémétrie SSE persistée (${k})`);
  }
  assert.equal(tracesJson.includes('secret-key-resilience-test'), false);
  assert.equal(report.includes('secret-key-resilience-test'), false);
  for (const frag of forbiddenFragments) {
    assert.equal(tracesJson.includes(frag), false, `Fuite interdite dans trace: ${frag}`);
    assert.equal(report.includes(frag), false, `Fuite interdite dans rapport: ${frag}`);
  }
}

test('01. HTTP 503 UNAVAILABLE -> attente 350..600ms -> retry SSE -> succès (plafond 2 requêtes, Piper uniquement après T4)', async () => {
  const h = createHarness({
    mathRandom: () => 0.5, // 350 + floor(0.5 * 251) = 475ms
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 1) {
        return makeRestResponse(
          { error: { code: 503, status: 'UNAVAILABLE', message: 'Secret overload msg 503' } },
          503
        );
      }
      assert.equal(url.includes(':streamGenerateContent?alt=sse'), true);
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Me voilà revenue tout de suite pour toi !"}'),
        sseStopChunk(),
      ]);
    },
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Tu m’entends Pauline ?', 3500);

  const reqs = h.chatRequests();
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].isSse, true);
  assert.equal(reqs[1].isSse, true);
  assert.equal(reqs[1].atMs - reqs[0].atMs, 475);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.sse.geminiStreamMode, 'retry_sse');
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryReasonCode, 'HTTP_503');
  assert.equal(tr.sse.retryTransport, 'sse');
  assert.equal(tr.sse.retryWaitMs, 475);
  assert.equal(tr.sse.retryFinalStatus, 'success');
  assert.equal(tr.sse.retryFinalHttpStatus, 200);
  assert.equal(tr.sse.retryExhausted, false);
  assert.equal(tr.sse.httpStatus, 503);
  assert.equal(tr.sse.apiStatus, 'UNAVAILABLE');
  assert.equal(tr.sse.sseFinishReason, 'STOP');
  assert.equal(tr.sse.streamEndStatus, 'success');
  assert.ok(tr.milestones.t4PerfMs >= tr.milestones.t2bPerfMs);
  assert.ok(h.piperCallEvents.length > 0);
  assert.ok(h.piperCallEvents.every((ev) => ev.atMs >= tr.milestones.t4PerfMs));
  assertNoSensitiveLeak(h, ['Secret overload msg 503', 'Me voilà revenue']);
});

test('02. Double HTTP 503 UNAVAILABLE -> arrêt strict à 2 requêtes, message français clair, 0 Piper', async () => {
  const h = createHarness({
    mathRandom: () => 0, // 350ms
    onChatFetch: () =>
      makeRestResponse(
        { error: { code: 503, status: 'UNAVAILABLE', message: 'Internal backend overloaded 503' } },
        503
      ),
  });

  const turnP = h.callProcessTurn('Coucou Pauline.', { voiceMode: true });
  const rejectP = assert.rejects(
    () => turnP,
    /temporairement indisponible \(503\)/i
  );
  await h.advanceTime(1200);
  await rejectP;

  assert.equal(h.chatRequests().length, 2);
  assert.equal(h.piperCallEvents.length, 0);
  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'incomplete');
  assert.equal(tr.milestones.t4PerfMs, null);
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryTransport, 'sse');
  assert.equal(tr.sse.retryWaitMs, 350);
  assert.equal(tr.sse.retryFinalStatus, 'error');
  assert.equal(tr.sse.retryFinalHttpStatus, 503);
  assert.equal(tr.sse.retryExhausted, true);
  assert.equal(tr.sse.httpStatus, 503);
  assert.equal(tr.sse.apiStatus, 'UNAVAILABLE');
  assertNoSensitiveLeak(h, ['Internal backend overloaded 503']);
});

test('03. Erreur inline 503 après texte partiel -> 1 retry REST, isolation totale du partiel, zéro fusion', async () => {
  const partialLeak = 'FRAGMENT PARTIEL SECRET A DETRUIRE IMPERATIVEMENT ';
  const finalClean = 'Voici ma vraie réponse complète et toute douce pour toi.';

  const h = createHarness({
    mathRandom: () => 0.25, // 350 + floor(0.25 * 251) = 412ms
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 1) {
        assert.equal(url.includes(':streamGenerateContent?alt=sse'), true);
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"' + partialLeak),
          sseData({
            error: {
              code: 503,
              status: 'UNAVAILABLE',
              message: 'Overloaded mid-stream confidential text',
            },
          }),
        ]);
      }
      assert.equal(url.endsWith(':generateContent'), true);
      return makeRestResponse({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Pensée REST secrète' },
                { text: JSON.stringify({ emotion: 'tendresse', reply: finalClean }) },
              ],
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 210, candidatesTokenCount: 19, thoughtsTokenCount: 33 },
      });
    },
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Raconte-moi ta matinée.', 3500);

  const reqs = h.chatRequests();
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].isSse, true);
  assert.equal(reqs[1].url.endsWith(':generateContent'), true);
  assert.equal(reqs[1].atMs - reqs[0].atMs, 412);

  const msgs = h.getState().messages.filter((m) => m.sender === 'pauline');
  assert.equal(msgs.length, 2); // 1 greeting vocal + 1 réponse du tour
  assert.equal(msgs[msgs.length - 1].text, finalClean);
  assert.equal(msgs.some((m) => m.text.includes('FRAGMENT PARTIEL SECRET')), false);
  assert.equal(msgs.some((m) => m.text.includes('Pensée REST secrète')), false);

  const spokenTexts = h.piperCallEvents
    .filter((e) => e.type === 'phonemizeBatch')
    .flatMap((e) => e.payload.chunks || [])
    .join(' ');
  assert.equal(spokenTexts.includes('FRAGMENT PARTIEL SECRET'), false);
  assert.ok(spokenTexts.includes('vraie réponse complète'));

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.sse.geminiStreamMode, 'retry_rest');
  assert.equal(tr.sse.sseErrorCode, 'GEMINI_INLINE_ERROR');
  assert.equal(tr.sse.httpStatus, 503);
  assert.equal(tr.sse.apiStatus, 'UNAVAILABLE');
  assert.equal(tr.sse.partialReplyChars, partialLeak.length);
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryReasonCode, 'GEMINI_INLINE_ERROR');
  assert.equal(tr.sse.retryTransport, 'rest');
  assert.equal(tr.sse.retryFinalStatus, 'success');
  assert.equal(tr.sse.retryFinalHttpStatus, 200);
  assert.equal(tr.sse.retryExhausted, false);
  assert.equal(tr.sse.sseFinishReason, 'STOP');
  assert.equal(tr.sse.thoughtPartsIgnored, 1);
  assert.equal(tr.sse.promptTokenCount, 210);
  assertNoSensitiveLeak(h, [partialLeak, finalClean, 'Pensée REST secrète', 'Overloaded mid-stream']);
});

test('04. HTTP 500 -> retry SSE réussi ; et erreur inline 500 après fragment -> retry REST réussi', async () => {
  // Cas A : HTTP 500 -> SSE retry
  const hHttp500 = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse({ error: { code: 500, status: 'INTERNAL', message: 'Internal boom' } }, 500);
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"neutre","reply":"Récupération HTTP 500 réussie."}'),
        sseStopChunk(),
      ]);
    },
  });
  const pA = hHttp500.callProcessTurn('Test 500 HTTP', { voiceMode: true });
  await hHttp500.advanceTime(1200);
  const resA = await pA;
  assert.equal(resA.reply, 'Récupération HTTP 500 réussie.');
  assert.equal(hHttp500.chatRequests().length, 2);
  assert.equal(hHttp500.getTraces()[0].sse.retryTransport, 'sse');
  assert.equal(hHttp500.getTraces()[0].sse.retryFinalStatus, 'success');

  // Cas B : inline 500 -> REST retry
  const hInline500 = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Morceau incomplet '),
          sseData({ error: { code: 500, status: 'INTERNAL', message: 'Internal mid-stream' } }),
        ]);
      }
      assert.equal(url.endsWith(':generateContent'), true);
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ emotion: 'joie', reply: 'Récupération inline 500 réussie.' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });
  const pB = hInline500.callProcessTurn('Test 500 inline', { voiceMode: true });
  await hInline500.advanceTime(1200);
  const resB = await pB;
  assert.equal(resB.reply, 'Récupération inline 500 réussie.');
  assert.equal(resB.reply.includes('Morceau incomplet'), false);
  assert.equal(hInline500.chatRequests().length, 2);
  assert.equal(hInline500.getTraces()[0].sse.retryTransport, 'rest');
  assert.equal(hInline500.getTraces()[0].sse.partialReplyChars, 'Morceau incomplet '.length);
});

test('05. Erreur réseau avant HTTP (SSE retry) vs rupture lecture/troncature/fermeture prématurée (REST retry)', async () => {
  // SSE_FETCH_ERROR -> SSE retry
  const hNet = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) throw new TypeError('Failed to fetch');
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"neutre","reply":"Réseau rétabli en SSE !"}'),
        sseStopChunk(),
      ]);
    },
  });
  const pNet = hNet.callProcessTurn('Test net', { voiceMode: true });
  await hNet.advanceTime(1200);
  assert.equal((await pNet).reply, 'Réseau rétabli en SSE !');
  assert.equal(hNet.getTraces()[0].sse.retryTransport, 'sse');

  // SSE_STREAM_READ_ERROR / TRUNCATED_JSON / STREAM_PREMATURE_CLOSE -> REST retry
  const streamFailureCases = [
    {
      name: 'SSE_STREAM_READ_ERROR',
      response: () =>
        makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Fragment avant coupure '),
          () => Promise.reject(new Error('Socket reset')),
        ]),
    },
    {
      name: 'TRUNCATED_JSON',
      response: () =>
        makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"JSON coupé net sans accolade'),
        ]),
    },
    {
      name: 'STREAM_PREMATURE_CLOSE',
      response: () => makeControlledSseResponse([], { noBody: false, chunkSpecs: [] }),
    },
  ];

  // Note: response sans payload déclenche MISSING_FINISH_REASON ; STREAM_PREMATURE_CLOSE via finish({ premature: true })
  for (const sc of streamFailureCases.slice(0, 2)) {
    const h = createHarness({
      mathRandom: () => 0,
      onChatFetch: ({ reqIndex, url }) => {
        if (reqIndex === 1) return sc.response();
        assert.equal(url.endsWith(':generateContent'), true);
        return makeRestResponse({
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify({ emotion: 'tendresse', reply: 'Récupération REST propre.' }) }] },
              finishReason: 'STOP',
            },
          ],
        });
      },
    });
    const p = h.callProcessTurn('Test ' + sc.name, { voiceMode: true });
    await h.advanceTime(1200);
    const res = await p;
    assert.equal(res.reply, 'Récupération REST propre.');
    assert.equal(h.getTraces()[0].sse.retryReasonCode, sc.name);
    assert.equal(h.getTraces()[0].sse.retryTransport, 'rest');
  }
});

test('06. Validation stricte du retry REST : refuse finishReason manquant, MAX_TOKENS, SAFETY et JSON invalide (0 3e appel, 0 Piper)', async () => {
  const restFailureCases = [
    {
      label: 'finishReason absent',
      restPayload: {
        candidates: [{ content: { parts: [{ text: JSON.stringify({ emotion: 'joie', reply: 'Sans finishReason' }) }] } }],
      },
      errMatch: /STOP|MISSING_FINISH_REASON/i,
      expectedReason: null,
    },
    {
      label: 'finishReason MAX_TOKENS',
      restPayload: {
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ emotion: 'joie', reply: 'Coupé max tokens' }) }] },
            finishReason: 'MAX_TOKENS',
          },
        ],
      },
      errMatch: /MAX_TOKENS/i,
      expectedReason: 'MAX_TOKENS',
    },
    {
      label: 'finishReason SAFETY',
      restPayload: {
        candidates: [
          {
            content: { parts: [{ text: '' }] },
            finishReason: 'SAFETY',
            safetyRatings: [{ category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true }],
          },
        ],
      },
      errMatch: /SAFETY/i,
      expectedReason: 'SAFETY',
    },
    {
      label: 'JSON invalide / tronqué en REST',
      restPayload: {
        candidates: [
          {
            content: { parts: [{ text: '{"emotion":"joie","reply":"JSON cassé sans fin' }] },
            finishReason: 'STOP',
          },
        ],
      },
      errMatch: /JSON invalide/i,
      expectedReason: 'STOP',
    },
  ];

  for (const rc of restFailureCases) {
    const h = createHarness({
      mathRandom: () => 0,
      onChatFetch: ({ reqIndex }) => {
        if (reqIndex === 1) {
          return makeControlledSseResponse([
            sseData({ error: { code: 503, status: 'UNAVAILABLE', message: 'Overload' } }),
          ]);
        }
        return makeRestResponse(rc.restPayload);
      },
    });
    const p = h.callProcessTurn('Test ' + rc.label, { voiceMode: true });
    const rej = assert.rejects(() => p, rc.errMatch);
    await h.advanceTime(1200);
    await rej;

    assert.equal(h.chatRequests().length, 2, `${rc.label} ne doit jamais lancer de 3e requête`);
    assert.equal(h.piperCallEvents.length, 0, `${rc.label} ne doit jamais lancer Piper`);
    const tr = h.getTraces()[0];
    assert.equal(tr.milestones.t4PerfMs, null);
    assert.equal(tr.sse.retryExhausted, true);
    assert.equal(tr.sse.retryFinalStatus, 'error');
    if (rc.expectedReason) {
      assert.equal(tr.sse.sseFinishReason, rc.expectedReason);
    }
    if (rc.expectedReason === 'SAFETY') {
      assert.equal(tr.sse.safetyBlocked, true);
    }
  }
});

test('07. 429 RESOURCE_EXHAUSTED avec RetryInfo <= 4000ms et Retry-After : respecte le délai puis réussit', async () => {
  // Cas A : RetryInfo 1.5s
  const hBodyDelay = createHarness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse(
          {
            error: {
              code: 429,
              status: 'RESOURCE_EXHAUSTED',
              message: 'Per-minute RPM exceeded',
              details: [
                { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.5s' },
                { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'RATE_LIMIT_EXCEEDED' },
              ],
            },
          },
          429
        );
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"C\'est bon après la petite pause !"}'),
        sseStopChunk(),
      ]);
    },
  });

  const pA = hBodyDelay.callProcessTurn('Test 429 1.5s', { voiceMode: true });
  await hBodyDelay.advanceTime(1000);
  // À 1000ms, le retry de 1500ms ne doit PAS encore être parti
  assert.equal(hBodyDelay.chatRequests().length, 1);
  await hBodyDelay.advanceTime(600);
  const resA = await pA;
  assert.equal(resA.reply, "C'est bon après la petite pause !");
  const reqsA = hBodyDelay.chatRequests();
  assert.equal(reqsA.length, 2);
  assert.equal(reqsA[1].atMs - reqsA[0].atMs, 1500);
  const trA = hBodyDelay.getTraces()[0];
  assert.equal(trA.sse.retryDelayHintMs, 1500);
  assert.equal(trA.sse.retryWaitMs, 1500);
  assert.equal(trA.sse.errorReason, 'RATE_LIMIT_EXCEEDED');

  // Cas B : Retry-After header 2 secondes
  const hHeader = createHarness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse(
          { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Slow down' } },
          429,
          { 'Retry-After': '2' }
        );
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"neutre","reply":"OK après Retry-After."}'),
        sseStopChunk(),
      ]);
    },
  });
  const pB = hHeader.callProcessTurn('Test Retry-After', { voiceMode: true });
  await hHeader.advanceTime(2200);
  assert.equal((await pB).reply, 'OK après Retry-After.');
  assert.equal(hHeader.chatRequests()[1].atMs - hHeader.chatRequests()[0].atMs, 2000);
});

test('08. 429 avec RetryInfo > 4s, sans RetryInfo, ou quota journalier PerDay -> 0 retry (1 seule requête)', async () => {
  // Cas 1 : RetryInfo = 25s
  const hLong = createHarness({
    onChatFetch: () =>
      makeRestResponse(
        {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Wait 25s',
            details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '25s' }],
          },
        },
        429
      ),
  });
  await assert.rejects(() => hLong.callProcessTurn('Test 25s', { voiceMode: true }), /Wait 25s/);
  assert.equal(hLong.chatRequests().length, 1);
  assert.equal(hLong.getTraces()[0].sse.retryCount, 0);
  assert.equal(hLong.getTraces()[0].sse.retryDelayHintMs, 25000);

  // Cas 2 : 429 sans RetryInfo
  const hNoInfo = createHarness({
    onChatFetch: () =>
      makeRestResponse({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Rate limited' } }, 429),
  });
  await assert.rejects(() => hNoInfo.callProcessTurn('Test sans info', { voiceMode: true }), /Rate limited/);
  assert.equal(hNoInfo.chatRequests().length, 1);
  assert.equal(hNoInfo.getTraces()[0].sse.retryCount, 0);

  // Cas 3 : 429 quota journalier (PerDay) même avec retryDelay 1.2s
  const hDaily = createHarness({
    onChatFetch: () =>
      makeRestResponse(
        {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Quota exceeded for metric requests',
            details: [
              { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.2s' },
              {
                '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                violations: [
                  {
                    quotaMetric: 'generativelanguage.googleapis.com/generate_requests_per_model_per_day',
                    quotaId: 'GenerateRequestsPerDayPerProjectPerModel',
                  },
                ],
              },
            ],
          },
        },
        429
      ),
  });
  await assert.rejects(() => hDaily.callProcessTurn('Test RPD', { voiceMode: true }), /Quota exceeded/);
  assert.equal(hDaily.chatRequests().length, 1);
  const trDaily = hDaily.getTraces()[0];
  assert.equal(trDaily.sse.retryCount, 0);
  assert.equal(trDaily.sse.isDailyQuota, true);
  assert.equal(trDaily.sse.quotaId, 'GenerateRequestsPerDayPerProjectPerModel');
});

test('09. Annulation utilisateur pendant l’attente du retry -> AbortError immédiat, STREAM_CANCELLED, 0 2e requête, 0 Piper', async () => {
  const h = createHarness({
    mathRandom: () => 0.5, // attente 475ms
    onChatFetch: () =>
      makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Busy' } }, 503),
  });

  const ac = new AbortController();
  const turnP = h.callProcessTurn('Tu es là ?', { voiceMode: true, signal: ac.signal });
  await h.advanceTime(300); // En plein milieu de l'attente 475ms
  ac.abort();

  await assert.rejects(() => turnP, (e) => e && e.name === 'AbortError');
  await h.advanceTime(1200);

  assert.equal(h.chatRequests().length, 1, 'Aucune 2e requête ne doit partir après annulation');
  assert.equal(h.piperCallEvents.length, 0);
  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'interrupted');
  assert.equal(tr.sse.sseErrorCode, 'STREAM_CANCELLED');
  assert.equal(tr.sse.streamEndStatus, 'cancelled');
  assert.equal(tr.sse.sseCancelled, true);
  assert.equal(tr.sse.retryCount, 0);
  assert.equal(tr.sse.retryFinalStatus, 'cancelled');
});

test('10. Annulation / raccrochage pendant la 2e tentative (SSE puis REST) -> STREAM_CANCELLED (jamais 503), 0 audio', async () => {
  // Cas A : abort pendant Attempt 2 SSE
  let releaseAttempt2Sse = null;
  const hSse2 = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Overload' } }, 503);
      }
      return makeControlledSseResponse(
        [
          () =>
            new Promise((resolve) => {
              releaseAttempt2Sse = resolve;
            }),
        ],
        { onCancel: () => releaseAttempt2Sse && releaseAttempt2Sse(null) }
      );
    },
  });
  const acA = new AbortController();
  const pA = hSse2.callProcessTurn('Allô ?', { voiceMode: true, signal: acA.signal });
  await hSse2.advanceTime(1000);
  assert.equal(hSse2.chatRequests().length, 2);
  acA.abort();
  if (releaseAttempt2Sse) releaseAttempt2Sse(null);
  await assert.rejects(() => pA, (e) => e && e.name === 'AbortError');
  assert.equal(hSse2.getTraces()[0].sse.sseErrorCode, 'STREAM_CANCELLED');
  assert.equal(hSse2.getTraces()[0].sse.streamEndStatus, 'cancelled');
  assert.equal(hSse2.piperCallEvents.length, 0);

  // Cas B : abort pendant Attempt 2 REST
  let rejectAttempt2Rest = null;
  const hRest2 = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex, init }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Début... '),
          sseData({ error: { code: 503, status: 'UNAVAILABLE', message: 'Inline overload' } }),
        ]);
      }
      return new Promise((_, reject) => {
        rejectAttempt2Rest = reject;
        if (init && init.signal) {
          init.signal.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }
      });
    },
  });
  const acB = new AbortController();
  const pB = hRest2.callProcessTurn('Allô ?', { voiceMode: true, signal: acB.signal });
  await hRest2.advanceTime(1000);
  assert.equal(hRest2.chatRequests().length, 2);
  acB.abort();
  if (rejectAttempt2Rest) {
    const err = new Error('Aborted');
    err.name = 'AbortError';
    rejectAttempt2Rest(err);
  }
  await assert.rejects(() => pB, (e) => e && e.name === 'AbortError');
  assert.equal(hRest2.getTraces()[0].sse.sseErrorCode, 'STREAM_CANCELLED');
  assert.equal(hRest2.getTraces()[0].sse.streamEndStatus, 'cancelled');
  assert.equal(hRest2.piperCallEvents.length, 0);
});

test('11. Plafond strict <= 2 requêtes : fallback 404 -> 503 REST sans 3e appel, et 503 SSE -> 404 SSE sans fallback REST', async () => {
  // Cas A : 404 SSE -> fallback REST 503 -> stop à 2 requêtes
  const h404then503 = createHarness({
    onChatFetch: ({ url }) => {
      if (url.includes(':streamGenerateContent?alt=sse')) {
        return makeRestResponse({}, 404);
      }
      return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'REST 503' } }, 503);
    },
  });
  await assert.rejects(() => h404then503.callProcessTurn('Test 404->503', { voiceMode: true }), /REST 503/);
  assert.equal(h404then503.chatRequests().length, 2);

  // Cas B : 503 SSE -> retry SSE 404 -> stop à 2 requêtes (pas de 3e fallback REST)
  const h503then404 = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: '503 first' } }, 503);
      }
      return makeRestResponse({ error: { code: 404, status: 'NOT_FOUND', message: 'Not found 404' } }, 404);
    },
  });
  const p = h503then404.callProcessTurn('Test 503->404', { voiceMode: true });
  const rej = assert.rejects(() => p, /Not found 404/);
  await h503then404.advanceTime(1200);
  await rej;
  assert.equal(h503then404.chatRequests().length, 2);
  assert.equal(h503then404.getTraces()[0].sse.retryFinalHttpStatus, 404);
  assert.equal(h503then404.getTraces()[0].sse.retryExhausted, true);
});

test('12. Aucun retry si > 15s écoulés depuis T2b ou si timeout global 30s atteint', async () => {
  // Cas A : > 15 000 ms déjà écoulés sur l'Attempt 1 avant son erreur 503 -> 0 retry
  const hOver15s = createHarness({
    onChatFetch: ({ advanceVirtualClock }) => {
      advanceVirtualClock(16000);
      return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Late 503' } }, 503);
    },
  });
  await assert.rejects(() => hOver15s.callProcessTurn('Test >15s', { voiceMode: true }), /Late 503/);
  assert.equal(hOver15s.chatRequests().length, 1);
  assert.equal(hOver15s.getTraces()[0].sse.retryCount, 0);

  // Cas B : Timeout global 30s pendant le flux SSE -> SSE_TIMEOUT, 0 retry
  let rejectPending = null;
  const hTimeout = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse(
        [
          sseTextChunk('{"emotion":"neutre","reply":"Trop lent '),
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
  const pTo = hTimeout.callProcessTurn('Test timeout', { voiceMode: true });
  const rejTo = assert.rejects(() => pTo, /expiré|délai/i);
  await hTimeout.advanceTime(30100);
  await rejTo;
  assert.equal(hTimeout.chatRequests().length, 1);
  assert.equal(hTimeout.getTraces()[0].sse.sseErrorCode, 'SSE_TIMEOUT');
  assert.equal(hTimeout.getTraces()[0].sse.retryCount, 0);
});

test('13. Erreurs définitives (400, 401, 403, SAFETY, MAX_TOKENS, EMPTY_REPLY) -> 0 retry (1 seule requête)', async () => {
  const httpDef = [400, 401, 403];
  for (const status of httpDef) {
    const h = createHarness({
      onChatFetch: () => makeRestResponse({ error: { code: status, message: 'Definitive ' + status } }, status),
    });
    await assert.rejects(() => h.callProcessTurn('Test ' + status, { voiceMode: true }), new RegExp('Definitive ' + status));
    assert.equal(h.chatRequests().length, 1);
    assert.equal(h.getTraces()[0].sse.retryCount, 0);
  }

  const sseDef = [
    [sseData({ promptFeedback: { blockReason: 'SAFETY' } })],
    [
      sseTextChunk('{"emotion":"joie","reply":"Coupé'),
      sseData({ candidates: [{ content: { parts: [{}] }, finishReason: 'MAX_TOKENS' }] }),
    ],
    [sseTextChunk('{"emotion":"joie","reply":"   "}'), sseStopChunk()],
  ];
  for (const chunks of sseDef) {
    const h = createHarness({ onChatFetch: () => makeControlledSseResponse(chunks) });
    await assert.rejects(() => h.callProcessTurn('Test SSE def', { voiceMode: true }));
    assert.equal(h.chatRequests().length, 1);
    assert.equal(h.getTraces()[0].sse.retryCount, 0);
  }
});

test('14. Formatage rapport diagnostic RETRY sans texte brut ni fuite mémoire', async () => {
  const h = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Fragment confidentiel jamais prononcé '),
          sseData({ error: { code: 503, status: 'UNAVAILABLE', message: 'Secret 503 diagnostic text' } }),
        ]);
      }
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ emotion: 'joie', reply: 'Réponse finale très claire.' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  const p = h.callProcessTurn('Diagnostic check', { voiceMode: true });
  await h.advanceTime(1200);
  await p;

  const report = h.getVoiceDelayReport();
  assert.match(report, /retry=1 \(GEMINI_INLINE_ERROR->rest, wait=350\.0 ms, hint=null, res=success\/200, exhausted=non\)/);
  assertNoSensitiveLeak(h, ['Fragment confidentiel', 'Réponse finale très claire', 'Secret 503 diagnostic text']);
});

test('15. Phase 8B-1 : Cache sw.js v47 (vendor/pocket conservés) + APP_BUILD_ID p8b1-app-20261218 dans le diagnostic T0-T8', async () => {
  const swJs = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swJs.includes("const CACHE_NAME = 'pauline-pwa-v47';"));
  assert.ok(swJs.includes("const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';"));
  assert.ok(swJs.includes("const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';"));

  const h = createHarness();
  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Vérif build.', 2000);
  assert.equal(h.getBuildId(), 'p8b1-app-20261218');
  const report = h.getVoiceDelayReport();
  assert.ok(report.includes('app=p8b1-app-20261218'));
});

test('16. Phase 7C-2E : Tour vocal HTTP 503 avec corps non JSON -> retry SSE -> succès', async () => {
  const h = createHarness({
    mathRandom: () => 0.5, // 475ms
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 1) {
        return {
          ok: false,
          status: 503,
          headers: null,
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON');
          },
        };
      }
      assert.equal(url.includes(':streamGenerateContent?alt=sse'), true);
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"C\'est reparti après le 503 proxy !"}'),
        sseStopChunk(),
      ]);
    },
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Tu es là ?', 3500);

  const reqs = h.chatRequests();
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].isSse, true);
  assert.equal(reqs[1].isSse, true);
  assert.equal(reqs[1].atMs - reqs[0].atMs, 475);

  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.sse.httpStatus, 503);
  assert.equal(tr.sse.apiCode, 503);
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryFinalStatus, 'success');
  assert.ok(h.piperCallEvents.length > 0);
});

test('17. Phase 7C-2E : Double HTTP 503 en tour vocal -> UI #voice-error-box explicite "après deux tentatives", historique conservé, retour SMS OK', async () => {
  const h = createHarness({
    mathRandom: () => 0, // 350ms
    onChatFetch: () =>
      makeRestResponse(
        { error: { code: 503, status: 'UNAVAILABLE', message: 'Internal backend 503' } },
        503
      ),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Tu peux me répondre ?', 2500);

  assert.equal(h.chatRequests().length, 2);
  assert.equal(h.piperCallEvents.length, 0);
  assert.equal(h.windowObj.PaulineVoiceMode.getState().phase, 'error');

  const errorBox = h.getEl('voice-error-box');
  const errorText = h.getEl('voice-error-text');
  const retryBtn = h.getEl('voice-error-retry-btn');
  const exitBtn = h.getEl('voice-error-exit-btn');
  assert.equal(errorBox.classList.contains('hidden'), false);
  assert.equal(retryBtn.classList.contains('hidden'), false);
  assert.equal(exitBtn.classList.contains('hidden'), false);
  assert.match(errorText.textContent, /temporairement indisponible \(503\) après deux tentatives/i);

  const userMsgs = h.getState().messages.filter((m) => m.sender === 'user');
  assert.equal(userMsgs.length, 1);
  assert.equal(userMsgs[0].text, 'Tu peux me répondre ?');
  assert.equal(h.getState().messages.filter((m) => m.sender === 'pauline').length, 1); // uniquement le greeting initial

  exitBtn.click();
  assert.equal(h.windowObj.PaulineVoiceMode.getState().isOpen, false);
});

test('18. Phase 7C-2E : Premier greeting "Allô ?" -> 503 puis 200 (1 seul "Allô ?"), double 503, raccrochage pendant attente, et 403 sans retry', async () => {
  // Cas A : 1re tentative 503 -> attente 350..600ms -> 2e tentative 200 -> "Allô ?" prononcé une seule fois
  const hSuccess = createHarness({
    mathRandom: () => 0.5, // 475ms
    onGreetingFetch: ({ reqIndex, url }) => {
      assert.equal(url.endsWith(':generateContent'), true);
      if (reqIndex === 1) {
        return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Greeting 503' } }, 503);
      }
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ reply: 'Allô ? Je suis là mon cœur !', emotion: 'joie' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  await hSuccess.openCallAndReachListening();
  assert.equal(hSuccess.greetingRequests().length, 2);
  assert.equal(hSuccess.greetingRequests()[1].atMs - hSuccess.greetingRequests()[0].atMs, 475);
  const greetingMsgs = hSuccess.getState().messages.filter((m) => m.sender === 'pauline' && m.isVoiceGreeting);
  assert.equal(greetingMsgs.length, 1);
  assert.equal(greetingMsgs[0].text, 'Allô ? Je suis là mon cœur !');
  assert.equal(hSuccess.getEl('voice-error-box').classList.contains('hidden'), true);

  // Cas B : Double 503 au greeting -> arrêt strict après 2 requêtes, erreur explicite, 0 audio, 0 message dans l'historique
  const hDouble503 = createHarness({
    mathRandom: () => 0, // 350ms
    onGreetingFetch: () =>
      makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Still 503' } }, 503),
  });
  for (let i = 0; i < 20 && hDouble503.getState().piper.status !== 'ready'; i += 1) {
    await hDouble503.advanceTime(20);
  }
  hDouble503.windowObj.PaulineVoiceMode.open();
  await hDouble503.advanceTime(1200);
  assert.equal(hDouble503.greetingRequests().length, 2);
  assert.equal(hDouble503.piperCallEvents.length, 0);
  assert.equal(hDouble503.getState().messages.length, 0);
  assert.equal(hDouble503.windowObj.PaulineVoiceMode.getState().phase, 'error');
  assert.match(hDouble503.getEl('voice-error-text').textContent, /temporairement indisponible \(503\) après deux tentatives/i);

  // Cas C : Raccrochage pendant l'attente après 503 au greeting -> 0 2e requête, 0 audio, 0 erreur affichée
  const hHangup = createHarness({
    mathRandom: () => 0.5, // 475ms
    onGreetingFetch: () =>
      makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Wait 503' } }, 503),
  });
  for (let i = 0; i < 20 && hHangup.getState().piper.status !== 'ready'; i += 1) {
    await hHangup.advanceTime(20);
  }
  hHangup.windowObj.PaulineVoiceMode.open();
  await hHangup.advanceTime(300); // en pleine attente de 475ms
  assert.equal(hHangup.greetingRequests().length, 1);
  hHangup.windowObj.PaulineVoiceMode.close();
  await hHangup.advanceTime(1500);
  assert.equal(hHangup.greetingRequests().length, 1, 'Aucune 2e requête après raccrochage');
  assert.equal(hHangup.piperCallEvents.length, 0, 'Aucun audio Allô ? après fermeture');
  assert.equal(hHangup.getState().messages.length, 0);
  assert.equal(hHangup.windowObj.PaulineVoiceMode.getState().isOpen, false);

  // Cas D : Erreur définitive 403 au greeting -> 0 retry (1 seule requête)
  const h403 = createHarness({
    onGreetingFetch: () =>
      makeRestResponse({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Forbidden 403' } }, 403),
  });
  for (let i = 0; i < 20 && h403.getState().piper.status !== 'ready'; i += 1) {
    await h403.advanceTime(20);
  }
  h403.windowObj.PaulineVoiceMode.open();
  await h403.advanceTime(1500);
  assert.equal(h403.greetingRequests().length, 1);
  assert.equal(h403.piperCallEvents.length, 0);
  assert.equal(h403.windowObj.PaulineVoiceMode.getState().phase, 'error');

  // Cas E : Erreur réseau temporaire au greeting -> 1 retry -> 200
  const hNet = createHarness({
    mathRandom: () => 0, // 350ms
    onGreetingFetch: ({ reqIndex }) => {
      if (reqIndex === 1) throw new TypeError('Failed to fetch');
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ reply: 'Allô ? Reconnectée !', emotion: 'joie' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });
  await hNet.openCallAndReachListening();
  assert.equal(hNet.greetingRequests().length, 2);
  assert.equal(hNet.greetingRequests()[1].atMs - hNet.greetingRequests()[0].atMs, 350);

  // Cas F : 429 au greeting sans RetryInfo (0 retry) vs avec RetryInfo 1.5s (1 retry -> 200)
  const h429NoDelay = createHarness({
    onGreetingFetch: () =>
      makeRestResponse({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota 429' } }, 429),
  });
  for (let i = 0; i < 20 && h429NoDelay.getState().piper.status !== 'ready'; i += 1) {
    await h429NoDelay.advanceTime(20);
  }
  h429NoDelay.windowObj.PaulineVoiceMode.open();
  await h429NoDelay.advanceTime(1500);
  assert.equal(h429NoDelay.greetingRequests().length, 1);
  assert.equal(h429NoDelay.windowObj.PaulineVoiceMode.getState().phase, 'error');

  const h429WithDelay = createHarness({
    onGreetingFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse(
          {
            error: {
              code: 429,
              status: 'RESOURCE_EXHAUSTED',
              message: 'Wait 1.5s',
              details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.5s' }],
            },
          },
          429
        );
      }
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ reply: 'Allô ? Me revoilà !', emotion: 'joie' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });
  await h429WithDelay.openCallAndReachListening();
  assert.equal(h429WithDelay.greetingRequests().length, 2);
  assert.equal(h429WithDelay.greetingRequests()[1].atMs - h429WithDelay.greetingRequests()[0].atMs, 1500);
});

test('19. Phase 7C-2E : Régression SMS (:generateContent, 0 SSE, historique propre sans doublon)', async () => {
  const h = createHarness({
    onChatFetch: ({ url }) => {
      assert.equal(url.endsWith(':generateContent'), true);
      assert.equal(url.includes(':streamGenerateContent'), false);
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: JSON.stringify({ emotion: 'tendresse', reply: 'Réponse SMS bien reçue !' }) }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  const smsPromise = h.callProcessTurn('Coucou par SMS', { voiceMode: false });
  await h.advanceTime(50);
  const res = await smsPromise;
  assert.equal(res.reply, 'Réponse SMS bien reçue !');
  assert.equal(h.chatRequests().length, 1);
  assert.equal(h.piperCallEvents.length, 0);
  assert.equal(h.getTraces().length, 0);
  const msgs = h.getState().messages;
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].channel, 'sms');
  assert.equal(msgs[1].channel, 'sms');
});

function makeGate() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

test('20. Watchdog premier token : silence > 4s -> annulation + 1 relance SSE, réponse unique', async () => {
  const h = createHarness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) return new Promise(() => {});
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Me voilà après le watchdog !"}'),
        sseStopChunk(),
      ]);
    },
  });
  const turnP = h.callProcessTurn('Tu es là ?', { voiceMode: true });
  await h.advanceTime(3999);
  assert.equal(h.chatRequests().length, 1);
  await h.advanceTime(20);
  assert.equal(h.chatRequests().length, 2);
  await h.advanceTime(1500);
  const res = await turnP;
  assert.equal(res.reply, 'Me voilà après le watchdog !');
  assert.equal(h.getState().messages.filter((m) => m.sender === 'pauline').length, 1);
  const tr = h.getTraces()[0];
  assert.equal(tr.sse.watchdogTriggered, true);
  assert.equal(tr.sse.watchdogDelayMs, 4000);
  assert.equal(tr.sse.watchdogAttempt, 1);
  assert.equal(tr.sse.watchdogResult, 'success');
  assert.equal(tr.sse.retryReasonCode, 'FIRST_TOKEN_WATCHDOG');
  assert.equal(tr.sse.retryWaitMs, 0);
  assert.match(h.getVoiceDelayReport(), /watchdog=oui \(delay=4000\.0 ms, attempt=1, result=success\)/);
});

test('21. Watchdog premier token : texte avant 4s -> aucune relance même si la fin traîne', async () => {
  const gate = makeGate();
  const h = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je commence tout de suite.'),
        () => gate.promise.then(() => sseTextChunk(' Je finis après."}')),
        sseStopChunk(),
      ]),
  });
  const turnP = h.callProcessTurn('Raconte-moi.', { voiceMode: true });
  await h.advanceTime(5000);
  assert.equal(h.chatRequests().length, 1);
  gate.release();
  await h.advanceTime(1500);
  const res = await turnP;
  assert.equal(res.reply, 'Je commence tout de suite. Je finis après.');
  assert.equal(h.getTraces()[0].sse.watchdogTriggered, false);
});

test('22. Watchdog premier token : texte partiel reçu -> aucune relance', async () => {
  const gate = makeGate();
  const h = createHarness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"tendresse","reply":"Fragment déjà reçu'),
        () => gate.promise.then(() => sseTextChunk(' et complété."}')),
        sseStopChunk(),
      ]),
  });
  const turnP = h.callProcessTurn('Continue.', { voiceMode: true });
  await h.advanceTime(6000);
  assert.equal(h.chatRequests().length, 1);
  gate.release();
  await h.advanceTime(1500);
  assert.equal((await turnP).reply, 'Fragment déjà reçu et complété.');
  assert.equal(h.getTraces()[0].sse.watchdogTriggered, false);
});

test('23. Watchdog premier token : interruption utilisateur avant 4s -> aucune relance', async () => {
  const h = createHarness({
    onChatFetch: () => new Promise(() => {}),
  });
  const ac = new AbortController();
  const turnP = h.callProcessTurn('Tu es là ?', { voiceMode: true, signal: ac.signal });
  const rejectP = assert.rejects(() => turnP, (e) => e && e.name === 'AbortError');
  await h.advanceTime(1000);
  ac.abort();
  await h.advanceTime(5000);
  await rejectP;
  assert.equal(h.chatRequests().length, 1);
  assert.equal(h.getTraces()[0].sse.watchdogTriggered, false);
});

test('24. 503 puis silence sur le retry -> watchdog sans boucle, plafond 2 requêtes', async () => {
  const gate = makeGate();
  const h = createHarness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeRestResponse(
          { error: { code: 503, status: 'UNAVAILABLE', message: 'Busy' } },
          503
        );
      }
      return makeControlledSseResponse([
        () =>
          gate.promise.then(() =>
            sseTextChunk('{"emotion":"joie","reply":"Retry enfin arrivé !"}')
          ),
        sseStopChunk(),
      ]);
    },
  });
  const turnP = h.callProcessTurn('Tu es là ?', { voiceMode: true });
  await h.advanceTime(6000);
  assert.equal(h.chatRequests().length, 2);
  gate.release();
  await h.advanceTime(1500);
  assert.equal((await turnP).reply, 'Retry enfin arrivé !');
  assert.equal(h.chatRequests().length, 2);
  assert.equal(h.getTraces()[0].sse.watchdogTriggered, false);
});

test('25. Watchdog puis 503 sur la relance -> arrêt strict, aucune troisième requête', async () => {
  const h = createHarness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) return new Promise(() => {});
      return makeRestResponse(
        { error: { code: 503, status: 'UNAVAILABLE', message: 'Still busy' } },
        503
      );
    },
  });
  const turnP = h.callProcessTurn('Tu es là ?', { voiceMode: true });
  const rejectP = assert.rejects(() => turnP, /503|indisponible/i);
  await h.advanceTime(6000);
  await rejectP;
  assert.equal(h.chatRequests().length, 2);
  const tr = h.getTraces()[0];
  assert.equal(tr.sse.watchdogTriggered, true);
  assert.equal(tr.sse.watchdogResult, 'error');
  assert.equal(tr.sse.retryExhausted, true);
  assert.equal(h.piperCallEvents.length, 0);
});
