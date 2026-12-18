const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const GeminiStream = require(path.join(PWA_DIR, 'pauline-gemini-stream.js'));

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

function sseStopChunk(
  usageMetadata = { promptTokenCount: 100, candidatesTokenCount: 24, thoughtsTokenCount: 0, totalTokenCount: 124 }
) {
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

function createPhase7c4Harness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let virtualClockMs = 1000;
  const baseEpochMs = Date.UTC(2026, 11, 17, 14, 0, 0);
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
      apiKey: options.apiKey || 'secret-key-7c4-test',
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
  const piperCancelEvents = [];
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
      if (type === 'cancel') {
        piperCancelEvents.push({ atMs: virtualClockMs, runId: payload.runId });
        return;
      }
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
        vSetTimeout(() => {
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
        }, 12);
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
        }, 12);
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
  const extractionRequests = [];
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
        extractionRequests.push({ url: urlStr, body: bodyObj, atMs: virtualClockMs });
        if (typeof options.onExtractionFetch === 'function') {
          return options.onExtractionFetch({ url: urlStr, init, body: bodyObj, reqIndex: extractionRequests.length });
        }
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
            atMs: virtualClockMs,
          });
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Allô ? Salut mon cœur !', emotion: 'joie' }) }] } }],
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
      random: typeof options.mathRandom === 'function' ? options.mathRandom : () => 0,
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
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {}, group() {}, groupEnd() {}, table() {} },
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
    'window.__testHooks = { state, APP_BUILD_ID, formatVoiceDelayReport, processConversationTurn, fetchVoiceCallGreeting, callGemini };\n  init();\n})();'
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
    for (let i = 0; i < 25 && inspect('window.__testHooks.state.piper.status') !== 'ready'; i += 1) {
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
    piperCancelEvents.length = 0;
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
    extractionRequests,
    piperCallEvents,
    piperCancelEvents,
    audioScheduleEvents,
    storageMap,
    getEl,
    getBuildId: () => inspect('window.__testHooks.APP_BUILD_ID'),
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getState: () => inspect('window.__testHooks.state'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    callProcessTurn: (text, opts) => inspect('window.__testHooks.processConversationTurn')(text, opts),
    callFetchGreeting: (opts) => inspect('window.__testHooks.fetchVoiceCallGreeting')(opts),
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    triggerVoiceUserUtterance,
  };
}

function runSseFragments(fragments, extraOptions = {}) {
  const session = GeminiStream.createGeminiStreamSession(extraOptions);
  for (const frag of fragments) {
    session.pushChunk(sseTextChunk(frag));
  }
  if (!extraOptions.skipStop) {
    session.pushChunk(sseStopChunk());
  }
  return session.finish();
}

test('01. Parseur SSE : JSON brut normal et préfixes espaces ASCII, BOM \\uFEFF et espaces Unicode (NBSP)', () => {
  const stRaw = runSseFragments(['{"emotion":"joie","reply":"Bonjour mon cœur !"}']);
  assert.equal(stRaw.succeeded, true);
  assert.equal(stRaw.emotionValue, 'joie');
  assert.equal(stRaw.replyText, 'Bonjour mon cœur !');

  const stAscii = runSseFragments(['  \r\n\t  {"emotion":"tendresse","reply":"Coucou tout doux."}  \n']);
  assert.equal(stAscii.succeeded, true);
  assert.equal(stAscii.emotionValue, 'tendresse');
  assert.equal(stAscii.replyText, 'Coucou tout doux.');

  const stBom = runSseFragments(['\uFEFF', '{"emotion":"amour","reply":"Je pense à toi."}']);
  assert.equal(stBom.succeeded, true);
  assert.equal(stBom.emotionValue, 'amour');
  assert.equal(stBom.replyText, 'Je pense à toi.');

  const stUnicodeWs = runSseFragments(['\uFEFF\u00A0\u202F\u2009', '{"emotion":"rire","reply":"Haha trop drôle !"}', '\u00A0']);
  assert.equal(stUnicodeWs.succeeded, true);
  assert.equal(stUnicodeWs.emotionValue, 'rire');
  assert.equal(stUnicodeWs.replyText, 'Haha trop drôle !');
});

test('02. Parseur SSE : clôtures Markdown ```json et ``` entières ou fragmentées sur plusieurs événements SSE', () => {
  const stFullFence = runSseFragments(['```json\n{"emotion":"joie","reply":"Tout est prêt !"}\n```']);
  assert.equal(stFullFence.succeeded, true);
  assert.equal(stFullFence.emotionValue, 'joie');
  assert.equal(stFullFence.replyText, 'Tout est prêt !');

  const stBareFence = runSseFragments(['```\r\n{"emotion":"neutre","reply":"D\'accord avec toi."}\r\n```']);
  assert.equal(stBareFence.succeeded, true);
  assert.equal(stBareFence.emotionValue, 'neutre');
  assert.equal(stBareFence.replyText, "D'accord avec toi.");

  // Fragmentation caractère par caractère de BOM + NBSP + ```json + JSON + ```
  const stSplit = runSseFragments([
    '\uFEFF',
    '\u00A0`',
    '`',
    '`j',
    'so',
    'n',
    '\n ',
    '{"emotion":"surp',
    'rise","reply":"Incroyable ',
    'nouvelle !"}',
    '\r\n`',
    '`',
    '` ',
  ]);
  assert.equal(stSplit.succeeded, true);
  assert.equal(stSplit.emotionValue, 'surprise');
  assert.equal(stSplit.replyText, 'Incroyable nouvelle !');
});

test('03. Parseur SSE : préambule court toléré (<= 32 car.) et préambule trop long rejeté (> 32 car.)', () => {
  assert.equal(GeminiStream.SHORT_PREAMBLE_MAX_CHARS, 32);

  const stShort = runSseFragments(['Voici : ', '{"emotion":"joie","reply":"Salut mon cœur !"}']);
  assert.equal(stShort.succeeded, true);
  assert.equal(stShort.replyText, 'Salut mon cœur !');

  const longPreamble = 'A'.repeat(33); // 33 > 32
  const stLong = runSseFragments([longPreamble, '{"emotion":"joie","reply":"Jamais lu"}']);
  assert.equal(stLong.succeeded, false);
  assert.equal(stLong.errorCode, 'INVALID_JSON');
  assert.equal(stLong.jsonValid, false);

  const stInvalidFenceTag = runSseFragments(['```xml\n{"emotion":"joie","reply":"Non"}\n```']);
  assert.equal(stInvalidFenceTag.succeeded, false);
  assert.equal(stInvalidFenceTag.errorCode, 'INVALID_JSON');
});

test('04. Parseur SSE : rejet strict des suffixes inattendus, tableaux JSON, JSON doublement encodés et JSON tronqués', () => {
  const stSuffix = runSseFragments(['{"emotion":"joie","reply":"Salut !"} texte en trop']);
  assert.equal(stSuffix.succeeded, false);
  assert.equal(stSuffix.errorCode, 'INVALID_JSON');

  const stFenceSuffix = runSseFragments(['```json\n{"emotion":"joie","reply":"Salut !"}\n``` blabla']);
  assert.equal(stFenceSuffix.succeeded, false);
  assert.equal(stFenceSuffix.errorCode, 'INVALID_JSON');

  const stUnclosedCloseFence = runSseFragments(['```json\n{"emotion":"joie","reply":"Salut !"}\n``']);
  assert.equal(stUnclosedCloseFence.succeeded, false);
  assert.equal(stUnclosedCloseFence.errorCode, 'INVALID_JSON');

  const stTrailingBackticksWithoutOpen = runSseFragments(['{"emotion":"joie","reply":"Salut !"}\n```']);
  assert.equal(stTrailingBackticksWithoutOpen.succeeded, false);
  assert.equal(stTrailingBackticksWithoutOpen.errorCode, 'INVALID_JSON');

  const stArray = runSseFragments(['[{"emotion":"joie","reply":"Tableau interdit"}]']);
  assert.equal(stArray.succeeded, false);
  assert.equal(stArray.errorCode, 'INVALID_JSON');

  const stFencedArray = runSseFragments(['```json\n[{"emotion":"joie","reply":"Tableau"}]\n```']);
  assert.equal(stFencedArray.succeeded, false);
  assert.equal(stFencedArray.errorCode, 'INVALID_JSON');

  const stDoubleEncoded = runSseFragments([JSON.stringify(JSON.stringify({ emotion: 'joie', reply: 'Double' }))]);
  assert.equal(stDoubleEncoded.succeeded, false);
  assert.equal(stDoubleEncoded.errorCode, 'INVALID_JSON');

  const stFencedDouble = runSseFragments([
    '```json\n' + JSON.stringify(JSON.stringify({ emotion: 'joie', reply: 'Double' })) + '\n```',
  ]);
  assert.equal(stFencedDouble.succeeded, false);
  assert.equal(stFencedDouble.errorCode, 'INVALID_JSON');

  const stTruncated = runSseFragments(['```json\n{"emotion":"joie","reply":"Coupé en cours'], { skipStop: true });
  assert.equal(stTruncated.succeeded, false);
  assert.equal(stTruncated.errorCode, 'TRUNCATED_JSON');
});

test('05. Parseur SSE : échappements (\", \\\\, \\n, \\uXXXX), réponse vide EMPTY_REPLY et filtrage thought', () => {
  const stEscaped = runSseFragments([
    '```json\n{"emotion":"affectueuse","reply":"Il a dit \\"coucou\\" \\\\ et \\u00e9crit',
    '\\nsur deux lignes."}\n```',
  ]);
  assert.equal(stEscaped.succeeded, true);
  assert.equal(stEscaped.emotionValue, 'tendresse');
  assert.equal(stEscaped.replyText, 'Il a dit "coucou" \\ et écrit\nsur deux lignes.');

  const stEmpty = runSseFragments(['```json\n{"emotion":"joie","reply":"   "}\n```']);
  assert.equal(stEmpty.succeeded, false);
  assert.equal(stEmpty.jsonValid, true);
  assert.equal(stEmpty.errorCode, 'EMPTY_REPLY');

  const sessionThought = GeminiStream.createGeminiStreamSession();
  sessionThought.pushChunk(
    sseData({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              { thought: true, text: 'Réflexion secrète avec ``` et texte libre.' },
              { text: '```json\n{"emotion":"joie","reply":"Réponse propre après thought."}\n```' },
            ],
          },
          index: 0,
        },
      ],
    })
  );
  sessionThought.pushChunk(sseStopChunk());
  const stThought = sessionThought.finish();
  assert.equal(stThought.succeeded, true);
  assert.equal(stThought.thoughtPartsIgnored, 1);
  assert.equal(stThought.replyText, 'Réponse propre après thought.');
});

test('06. Mode vocal SSE : streaming normal sans clôture Markdown + spéculation seg0 préservée', async () => {
  let releaseTail = null;
  const tailGate = new Promise((r) => {
    releaseTail = r;
  });
  const h = createPhase7c4Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je viens de rentrer du marché avec des fraises fraîches ! '),
        async () => tailGate,
      ]),
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Tu es rentrée ?', 1100);
  await h.advanceTime(80);
  releaseTail(sseTextChunk('Tu veux qu\'on les prépare ensemble ce soir ?"}') + sseStopChunk());
  await h.advanceTime(600);

  const reqs = h.chatRequests();
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].isSse, true);
  assert.equal(reqs[0].body.generationConfig.responseSchema, undefined);
  assert.equal(reqs[0].body.generationConfig.temperature, 0.88);
  assert.equal(h.getTraces()[0].status, 'completed');
  assert.equal(h.getTraces()[0].piper.speculativeStatus, 'consumed');
  assert.equal(h.getTraces()[0].piper.speculativeConsumed, true);
  assert.ok(h.audioScheduleEvents.length > 0);
});

test('07. Spéculation seg0 : aucun déclenchement sur structure invalide et aucune fuite partielle vers Piper si INVALID_JSON', async () => {
  const hBad = createPhase7c4Harness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('Voici une très longue explication qui dépasse la limite autorisée avant toute accolade : '),
          sseTextChunk('{"emotion":"joie","reply":"Cette phrase longue ne doit jamais être spéculée ni prononcée."}'),
          sseStopChunk(),
        ]);
      }
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: 'Réponse invalide non JSON en REST' }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  await hBad.openCallAndReachListening();
  await hBad.triggerVoiceUserUtterance('Test invalide.', 2600);

  assert.equal(hBad.chatRequests().length, 2);
  assert.equal(hBad.piperCallEvents.length, 0);
  assert.equal(hBad.audioScheduleEvents.length, 0);
  assert.equal(hBad.getTraces()[0].piper.speculativeStatus, 'none');
  assert.equal(hBad.getTraces()[0].piper.speculativeConsumed, false);
});

test('08. Retry SSE -> REST après INVALID_JSON : succès (y compris REST enveloppé ```json + thought filtré) et 0 fuite partielle', async () => {
  const h = createPhase7c4Harness({
    mathRandom: () => 0, // 900ms
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 1) {
        assert.equal(url.includes(':streamGenerateContent?alt=sse'), true);
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Début partiel interdit qui ne doit jamais sortir ! '),
          sseTextChunk('et syntaxe invalide'),
          // suffixe invalide après fermeture -> INVALID_JSON (car JSON complet suivi de texte ou clé invalide)
          sseTextChunk('"} suffixe invalide'),
          sseStopChunk(),
        ]);
      }
      assert.equal(url.endsWith(':generateContent'), true);
      return makeRestResponse({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'Pensée ignorée en REST.' },
                { text: '\uFEFF  ```json\n{"emotion":"tendresse","reply":"Réponse finale REST propre et complète."}\n```' },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Dis-moi tout.', 2600);

  const reqs = h.chatRequests();
  assert.equal(reqs.length, 2);
  assert.equal(reqs[0].isSse, true);
  assert.equal(reqs[1].isSse, false);
  const tr = h.getTraces()[0];
  assert.equal(tr.status, 'completed');
  assert.equal(tr.sse.sseErrorCode, 'INVALID_JSON');
  assert.equal(tr.sse.retryCount, 1);
  assert.equal(tr.sse.retryReasonCode, 'INVALID_JSON');
  assert.equal(tr.sse.retryTransport, 'rest');
  assert.equal(tr.sse.retryFinalStatus, 'success');
  assert.equal(tr.sse.thoughtPartsIgnored, 1);
  assert.equal(tr.piper.speculativeConsumed, false);

  const spokenTexts = h.piperCallEvents
    .filter((ev) => ev.type === 'phonemizeBatch' && ev.payload.runId >= 0)
    .flatMap((ev) => ev.payload.chunks || [])
    .join(' ');
  assert.equal(spokenTexts.includes('Début partiel interdit'), false);
  assert.equal(spokenTexts.includes('Réponse finale REST propre et complète'), true);
});

test('09. Plafond strict <= 2 tentatives sur double INVALID_JSON, et aucune tentative supplémentaire après échec REST', async () => {
  // Double INVALID_JSON -> arrêt strict à 2 requêtes
  const hDouble = createPhase7c4Harness({
    mathRandom: () => 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('pas du json'),
          sseStopChunk(),
        ]);
      }
      return makeRestResponse({
        candidates: [
          {
            content: { parts: [{ text: '["tableau interdit en REST"]' }] },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  const pDouble = hDouble.callProcessTurn('Double invalide', { voiceMode: true });
  let capturedErr = null;
  const caughtP = pDouble.catch((e) => {
    capturedErr = e;
  });
  await hDouble.advanceTime(1500);
  await caughtP;
  assert.ok(capturedErr, 'Double INVALID_JSON doit rejeter');
  assert.equal(capturedErr.errorCode, 'INVALID_JSON');
  assert.equal(hDouble.chatRequests().length, 2);
  assert.equal(hDouble.getTraces()[0].sse.retryCount, 1);
  assert.equal(hDouble.getTraces()[0].sse.retryExhausted, true);
  assert.equal(hDouble.piperCallEvents.length, 0);
});

test('10. REST strictFinishReason : distingue EMPTY_REPLY, TRUNCATED_JSON, SAFETY, MAX_TOKENS et rejette tableaux / double JSON', async () => {
  const cases = [
    {
      label: 'EMPTY_REPLY',
      payload: { candidates: [{ content: { parts: [{ text: '```json\n{"emotion":"joie","reply":"   "}\n```' }] }, finishReason: 'STOP' }] },
      expectedCode: 'EMPTY_REPLY',
    },
    {
      label: 'TRUNCATED_JSON',
      payload: { candidates: [{ content: { parts: [{ text: '{"emotion":"joie","reply":"coupé' }] }, finishReason: 'STOP' }] },
      expectedCode: 'TRUNCATED_JSON',
    },
    {
      label: 'SAFETY',
      payload: { promptFeedback: { blockReason: 'SAFETY' }, candidates: [] },
      expectedCode: 'GEMINI_BLOCKED',
    },
    {
      label: 'MAX_TOKENS',
      payload: { candidates: [{ content: { parts: [{ text: '{"emotion":"joie","reply":"coupé' }] }, finishReason: 'MAX_TOKENS' }] },
      expectedCode: 'GEMINI_FINISH_REASON',
    },
    {
      label: 'ARRAY',
      payload: { candidates: [{ content: { parts: [{ text: '[{"emotion":"joie","reply":"ok"}]' }] }, finishReason: 'STOP' }] },
      expectedCode: 'INVALID_JSON',
    },
    {
      label: 'DOUBLE_JSON',
      payload: { candidates: [{ content: { parts: [{ text: JSON.stringify(JSON.stringify({ emotion: 'joie', reply: 'double' })) }] }, finishReason: 'STOP' }] },
      expectedCode: 'INVALID_JSON',
    },
  ];

  for (const c of cases) {
    const h = createPhase7c4Harness({
      onChatFetch: ({ reqIndex }) => {
        if (reqIndex === 1) {
          return makeControlledSseResponse([
            sseTextChunk('{"emotion":"joie","reply":"tronqué'),
          ]);
        }
        return makeRestResponse(c.payload, 200);
      },
    });
    const p = h.callProcessTurn('Test ' + c.label, { voiceMode: true });
    let capturedErr = null;
    const caughtP = p.catch((e) => {
      capturedErr = e;
    });
    await h.advanceTime(1500);
    await caughtP;
    assert.ok(capturedErr, `${c.label} doit échouer`);
    assert.equal(h.chatRequests().length, 2);
    if (c.expectedCode === 'EMPTY_REPLY') {
      assert.equal(capturedErr.errorCode, 'EMPTY_REPLY');
    } else if (c.expectedCode === 'GEMINI_BLOCKED' || c.expectedCode === 'GEMINI_FINISH_REASON') {
      assert.equal(capturedErr.errorCode, c.expectedCode);
    } else {
      assert.equal(capturedErr.errorCode, c.expectedCode);
    }
  }
});

test('11. Aucun retry sur SAFETY, annulation utilisateur, quota journalier épuisé ou EMPTY_REPLY', async () => {
  // a) SAFETY après texte -> 0 retry
  const hSafety = createPhase7c4Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('texte non json'),
        sseData({ candidates: [{ content: { parts: [{}] }, finishReason: 'SAFETY' }] }),
      ]),
  });
  await assert.rejects(() => hSafety.callProcessTurn('Test safety', { voiceMode: true }));
  assert.equal(hSafety.chatRequests().length, 1);
  assert.equal(hSafety.getTraces()[0].sse.retryCount, 0);

  // b) Annulation utilisateur pendant l'attente du retry INVALID_JSON -> 0 2e requête
  const hCancel = createPhase7c4Harness({
    mathRandom: () => 0,
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('pas du json'),
        sseStopChunk(),
      ]),
  });
  const ac = new AbortController();
  const pCancel = hCancel.callProcessTurn('Test cancel', { voiceMode: true, signal: ac.signal });
  await hCancel.flushMicrotasks(12);
  ac.abort();
  await assert.rejects(() => pCancel, (err) => err && err.name === 'AbortError');
  assert.equal(hCancel.chatRequests().length, 1);
  assert.equal(hCancel.getTraces()[0].sse.sseErrorCode, 'STREAM_CANCELLED');

  // c) Quota journalier épuisé -> 0 retry
  const hDailyQuota = createPhase7c4Harness({
    onChatFetch: () =>
      makeRestResponse(
        {
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: 'Daily limit exceeded',
            details: [
              { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1s' },
              {
                '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                reason: 'RATE_LIMIT_EXCEEDED',
                metadata: { quota_id: 'GenerateRequestsPerDayPerProjectPerModel' },
              },
            ],
          },
        },
        429
      ),
  });
  await assert.rejects(() => hDailyQuota.callProcessTurn('Test quota', { voiceMode: true }));
  assert.equal(hDailyQuota.chatRequests().length, 1);
  assert.equal(hDailyQuota.getTraces()[0].sse.isDailyQuota, true);
  assert.equal(hDailyQuota.getTraces()[0].sse.retryCount, 0);

  // d) EMPTY_REPLY en SSE -> 0 retry
  const hEmptySse = createPhase7c4Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"   "}'),
        sseStopChunk(),
      ]),
  });
  await assert.rejects(() => hEmptySse.callProcessTurn('Test empty sse', { voiceMode: true }));
  assert.equal(hEmptySse.chatRequests().length, 1);
  assert.equal(hEmptySse.getTraces()[0].sse.sseErrorCode, 'EMPTY_REPLY');
  assert.equal(hEmptySse.getTraces()[0].sse.retryCount, 0);
});

test('12. Non-régression : SMS REST, Greeting vocal, Extraction mémoire et Retry 503 existant intacts', async () => {
  let memorySavedCalled = false;
  const h = createPhase7c4Harness({
    mathRandom: () => 0.5, // 1050ms
    onGreetingFetch: () =>
      makeRestResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '```json\n{"emotion":"amour","reply":"Allô ? Je suis trop contente !"}\n```' }],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    onExtractionFetch: () => {
      memorySavedCalled = true;
      return makeRestResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: '```json\n{"newMemories":[{"title":"Préférence café","detail":"Aime le café serré."}],"eventUpdates":[]}\n```',
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      });
    },
    onChatFetch: ({ url, reqIndex }) => {
      // 1 & 2 : appel vocal 503 puis SSE 200
      if (url.includes(':streamGenerateContent?alt=sse')) {
        if (reqIndex === 1) {
          return makeRestResponse({ error: { code: 503, status: 'UNAVAILABLE', message: 'Busy' } }, 503);
        }
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Coucou, me voilà enfin au téléphone !"}'),
          sseStopChunk(),
        ]);
      }
      // 3 : SMS REST
      return makeRestResponse({
        candidates: [
          {
            content: {
              parts: [{ text: '```json\n{"emotion":"tendresse","reply":"Bien reçu ton petit SMS !"}\n```' }],
            },
            finishReason: 'STOP',
          },
        ],
      });
    },
  });

  // 1) Greeting + retry 503 vocal
  await h.openCallAndReachListening();
  assert.equal(h.greetingRequests().length, 1);
  await h.triggerVoiceUserUtterance('Tu es là ?', 2600);
  assert.equal(h.chatRequests().length, 2);
  assert.equal(h.getTraces()[0].sse.retryReasonCode, 'HTTP_503');
  assert.equal(h.getTraces()[0].sse.retryFinalStatus, 'success');

  // 2) SMS REST + extraction mémoire
  h.windowObj.PaulineVoiceMode.close();
  const smsRes = await h.callProcessTurn('Un café serré stp', { voiceMode: false });
  assert.equal(smsRes.reply, 'Bien reçu ton petit SMS !');
  assert.equal(smsRes.emotion, 'tendresse');

  await h.advanceTime(50);
  assert.equal(memorySavedCalled, true);
  assert.ok(h.extractionRequests.length >= 1);
  assert.ok(h.getState().memories.some((m) => m.title === 'Préférence café'));
});
