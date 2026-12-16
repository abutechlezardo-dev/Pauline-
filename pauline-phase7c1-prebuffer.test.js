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
  return el;
}

function flushTime(ms = 20) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushTime(8);
  }
  assert.ok(predicate(), 'Condition non satisfaite dans le délai imparti');
}

function makeAudioSamples(durationMs, sampleRate = 16000, leadSilenceMs = 40, trailSilenceMs = 40) {
  const totalSamples = Math.max(128, Math.round((durationMs / 1000) * sampleRate));
  const leadSamples = Math.round((leadSilenceMs / 1000) * sampleRate);
  const trailSamples = Math.round((trailSilenceMs / 1000) * sampleRate);
  const out = new Float32Array(totalSamples);
  const activeEnd = Math.max(leadSamples + 100, totalSamples - trailSamples);
  for (let i = leadSamples; i < activeEnd; i += 1) {
    out[i] = 0.22 * Math.sin(i * 0.08);
  }
  return out;
}

function sseData(obj) {
  return 'data: ' + JSON.stringify(obj) + '\n\n';
}

function sseTextChunk(text) {
  return sseData({
    candidates: [
      {
        content: { role: 'model', parts: [{ text }] },
        index: 0,
      },
    ],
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

function makeControlledSseResponse(chunkSpecs) {
  const encoder = new TextEncoder();
  let cancelled = false;
  return {
    ok: true,
    status: 200,
    body: {
      getReader() {
        let idx = 0;
        return {
          async read() {
            if (cancelled || idx >= chunkSpecs.length) {
              return { done: true, value: undefined };
            }
            const spec = chunkSpecs[idx];
            idx += 1;
            const text = typeof spec === 'function' ? await spec() : spec;
            if (text === null || text === undefined) {
              return { done: true, value: undefined };
            }
            return { done: false, value: encoder.encode(String(text)) };
          },
          async cancel() {
            cancelled = true;
          },
          releaseLock() {},
        };
      },
    },
  };
}

function createPhase7c1Harness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const initialNowMs = options.initialNowMs || Date.UTC(2026, 11, 15, 10, 0, 0);
  let currentNowMs = initialNowMs;
  let perfOffsetMs = 0;

  const mockPerformance = {
    now: () => performance.now() + perfOffsetMs,
  };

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

  const activeTimeoutEntries = new Map();
  const allTimeoutEntries = [];
  let timerSeq = 0;

  const trackedSetTimeout = (fn, delay = 0, ...args) => {
    const token = ++timerSeq;
    const stack = String(new Error().stack || '');
    const entry = {
      token,
      delay: Number(delay || 0),
      createdAtPerfMs: mockPerformance.now(),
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

  registerEl('chat-messages', 'div');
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
    if (!domMap.has(id)) registerEl(id);
    return domMap.get(id);
  };

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: 'test-key-7c1',
      model: 'gemini-3.5-flash-lite',
      userName: 'Marc',
      voiceEnabled: true,
      voiceEngine: 'piper',
      piperVoiceId: 'fr_FR-siwis-low',
      piperReadyHint: true,
      piperSpeechSpeed: 1.0,
      browserVoiceExplicit: false,
      piperNeedsVerification: false,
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
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {} },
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
        playbackRate: { setValueAtTime() {}, linearRampToValueAtTime() {} },
        onended: null,
        stopped: false,
        startedAt: null,
        scheduledPerfMs: null,
        connect() {},
        disconnect() {},
        start(when = 0) {
          this.startedAt = when;
          this.scheduledPerfMs = mockPerformance.now();
          scheduledSources.push(this);
          const delayMs = Math.max(
            8,
            Math.min(35, Math.round((this.buffer ? this.buffer.duration : 0.4) * 15))
          );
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
    reply: 'Allô ? Coucou mon cœur.',
    emotion: 'neutre',
  };
  let segmentPlans = options.segmentPlans || [];
  let workerQueue = Promise.resolve();
  const workerResolvedEvents = [];
  const workerCancelledRuns = new Set();
  const workerSeqByRun = new Map();
  const phonemizeBatchRuns = [];
  const browserSpokenTexts = [];

  // Permet d'injecter un décalage exact entre seg0ResolvedPerfMs et beforeAwaitPerfMs
  let armedSeg0ElapsedShiftMs = 0;
  let seg0ResolvedForCurrentRun = false;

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
          const count = Number(
            plan.phonemeCount || Math.max(12, Math.round(String(chunk).length * 1.4))
          );
          return new Array(count).fill(10);
        });
        const phonemizeStats = chunks.map((_, idx) => ({
          idx,
          phonemizeMs: 12,
          phonemizerCold: false,
          phonemeCount: phonemeIdsPerChunk[idx].length,
        }));
        workerSeqByRun.set(payload.runId, 0);
        seg0ResolvedForCurrentRun = false;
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
          if (segIdx === 0) {
            seg0ResolvedForCurrentRun = true;
          }
          workerResolvedEvents.push({
            runId,
            segIdx,
            resolvedPerfMs: mockPerformance.now(),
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

  const documentObj = {
    body: { classList: makeClassList() },
    hidden: false,
    getElementById: (id) => getEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => makeMockElement('', tag),
    addEventListener() {},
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
    warn: () => {},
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
      const urlStr = String(url);
      if (urlStr.includes('open-meteo')) {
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
      if (isExtraction) {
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
      }
      const sysText =
        body && body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0]
          ? String(body.systemInstruction.parts[0].text || '')
          : '';
      const isGreeting = sysText.includes('OUVERTURE SPONTANÉE D’APPEL');
      const chosen = isGreeting ? { reply: 'Allô ?', emotion: 'neutre' } : nextReplySpec;
      const jsonText = JSON.stringify(chosen);
      if (urlStr.includes(':streamGenerateContent?alt=sse')) {
        return makeControlledSseResponse([sseTextChunk(jsonText), sseStopChunk()]);
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: jsonText }],
              },
            },
          ],
        }),
      };
    },
    AbortController,
    TextDecoder,
    TextEncoder,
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
    performance: mockPerformance,
    console: mockConsole,
    setTimeout: trackedSetTimeout,
    clearTimeout: trackedClearTimeout,
    setInterval: () => 1,
    clearInterval() {},
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { APP_BUILD_ID, state, PIPER_PREBUFFER_MAX_WAIT_MS, PIPER_PREBUFFER_MAX_CHUNKS, evaluatePiperPrebufferDecision, shouldPrebufferMorePiperChunks, resolvePiperAdaptiveRtf, stopSpeaking, formatVoiceDelayReport, formatPiperDiagReport };\n  init();\n})();'
  );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(geminiStreamCode, ctx, { filename: 'pwa/pauline-gemini-stream.js' });
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  // Intercepte la lecture de state.piper.diagRuns dans evaluatePiperPrebufferDecision
  // (juste après seg0ResolvedPerfMs et avant beforeAwaitPerfMs de idx === 1)
  const piperState = vm.runInContext('window.__testHooks.state.piper', ctx);
  let realDiagRuns = piperState.diagRuns;
  Object.defineProperty(piperState, 'diagRuns', {
    get() {
      if (armedSeg0ElapsedShiftMs > 0 && seg0ResolvedForCurrentRun) {
        perfOffsetMs += armedSeg0ElapsedShiftMs;
        armedSeg0ElapsedShiftMs = 0;
      }
      return realDiagRuns;
    },
    set(v) {
      realDiagRuns = v;
    },
    configurable: true,
  });

  const inspect = (expr) => vm.runInContext(expr, ctx);

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    getEl,
    scheduledSources,
    workerResolvedEvents,
    phonemizeBatchRuns,
    browserSpokenTexts,
    getAllTimeouts: () => allTimeoutEntries.slice(),
    getPrebufferTimersAfter: (minPerfMs) =>
      allTimeoutEntries.filter(
        (e) =>
          e.createdAtPerfMs >= minPerfMs &&
          e.delay >= 50 &&
          e.delay <= 805
      ),
    getActiveTimerDelays: () => Array.from(activeTimeoutEntries.values()).map((e) => e.delay),
    setSegmentPlans: (plans) => {
      segmentPlans = plans;
    },
    setReplySpec: (spec) => {
      nextReplySpec = spec;
    },
    armSeg0ElapsedShiftMs: (ms) => {
      armedSeg0ElapsedShiftMs = Number(ms) || 0;
    },
    getBuildId: () => inspect('window.__testHooks.APP_BUILD_ID'),
    getConstants: () => ({
      maxWaitMs: inspect('window.__testHooks.PIPER_PREBUFFER_MAX_WAIT_MS'),
      maxChunks: inspect('window.__testHooks.PIPER_PREBUFFER_MAX_CHUNKS'),
    }),
    getStatePiper: () => inspect('window.__testHooks.state.piper'),
    getDiagRuns: () => realDiagRuns,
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
    destroy: () => {
      if (audioCtxTimeAdvanceTimer) clearInterval(audioCtxTimeAdvanceTimer);
    },
  };
}

// Helper unitaire produisant un déficit projeté exact à 0.1 ms près :
// seg0 = 1000 ms effectifs, 25 IDs effectifs (28 bruts), onnx=850 ms (RTF=0.85),
// trimmedNominalMsPerScaledId = 1000 / 25 = 40 ms.
// Pour seg1 avec effectiveIds1 = N :
// estSeg1PlaybackMs = 40 * N
// estSeg1OnnxMs = 0.85 * 40 * N + 20 = 34 * N + 20
// safetyMarginMs = 90 + 0.05 * (34 * N + 20) = 91 + 1.7 * N
// projectedDeficitMs = (35.7 * N + 111) - seg0BudgetMs.
function makeExactUnitPrebufferCase(targetDeficitMs) {
  const seg0EffMs = 1000;
  const seg0Ids = new Array(28).fill(10); // 25 effectifs
  const seg1EffIds = 50;
  const seg1Ids = new Array(seg1EffIds + 3).fill(10); // 53 bruts => 50 effectifs
  // estSeg1OnnxMs = 34 * 50 + 20 = 1720; safety = 90 + 86 = 176 => total = 1896
  const totalRequiredSeg1Ms = 1896;
  const pause0Ms = Math.max(0, totalRequiredSeg1Ms - targetDeficitMs - seg0EffMs);
  return {
    prebuffered: [
      {
        idx: 0,
        onnxInferenceMs: 850,
        effectivePlaybackMs: seg0EffMs,
        trimmedNominalMs: seg0EffMs,
      },
    ],
    segments: [
      { idx: 0, pauseAfterMs: pause0Ms, scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 } },
      { idx: 1, pauseAfterMs: 0, scales: { lengthScale: 1.0 }, audioProfile: { baseRate: 1.0 } },
    ],
    phonemeIdsPerChunk: [seg0Ids, seg1Ids],
  };
}

test('1. Build ID p7c2e-app-20261216, CACHE_NAME v42, constantes prébuffer et décisions unitaires (420, 650, 950, <= 0)', async () => {
  const swCode = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swCode.includes("const CACHE_NAME = 'pauline-pwa-v42';"), 'sw.js doit utiliser pauline-pwa-v42');

  const h = createPhase7c1Harness();
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.getBuildId(), 'p7c2e-app-20261216');
    assert.equal(h.getConstants().maxWaitMs, 800);
    assert.equal(h.getConstants().maxChunks, 2);

    // a) projectedDeficitMs = 420 -> maxWaitMs = 420 (jamais 800)
    const c420 = makeExactUnitPrebufferCase(420);
    const d420 = h.evalDecision(c420.prebuffered, c420.segments, c420.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(d420.shouldWait, true);
    assert.equal(d420.reason, 'wait_seg1');
    assert.equal(d420.projectedDeficitMs, 420);
    assert.equal(d420.maxWaitMs, 420);

    // b) fractional projectedDeficitMs = 419.2 -> Math.ceil = 420
    const cFrac = makeExactUnitPrebufferCase(419.2);
    const dFrac = h.evalDecision(cFrac.prebuffered, cFrac.segments, cFrac.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(dFrac.shouldWait, true);
    assert.equal(dFrac.maxWaitMs, 420);

    // c) projectedDeficitMs = 650 -> maxWaitMs = 650
    const c650 = makeExactUnitPrebufferCase(650);
    const d650 = h.evalDecision(c650.prebuffered, c650.segments, c650.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(d650.shouldWait, true);
    assert.equal(d650.reason, 'wait_seg1');
    assert.equal(d650.projectedDeficitMs, 650);
    assert.equal(d650.maxWaitMs, 650);

    // d) projectedDeficitMs = 950 (> 800) -> immediate_deficit_exceeds_cap, maxWaitMs = 800
    const c950 = makeExactUnitPrebufferCase(950);
    // Remettre seg0EffMs + pause0Ms = 1896 - 950 = 946
    c950.prebuffered[0].effectivePlaybackMs = 946;
    c950.prebuffered[0].trimmedNominalMs = 946;
    c950.prebuffered[0].onnxInferenceMs = 804.1;
    const d950 = h.evalDecision(c950.prebuffered, c950.segments, c950.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(d950.shouldWait, false);
    assert.equal(d950.reason, 'immediate_deficit_exceeds_cap');
    assert.ok(d950.projectedDeficitMs > 800);
    assert.equal(d950.maxWaitMs, 800);

    // e) projectedDeficitMs <= 0 -> immediate_seg0_sufficient, maxWaitMs = 0
    const cZero = makeExactUnitPrebufferCase(0);
    const dZero = h.evalDecision(cZero.prebuffered, cZero.segments, cZero.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(dZero.shouldWait, false);
    assert.equal(dZero.reason, 'immediate_seg0_sufficient');
    assert.equal(dZero.projectedDeficitMs, 0);
    assert.equal(dZero.maxWaitMs, 0);

    const cNeg = makeExactUnitPrebufferCase(-120);
    const dNeg = h.evalDecision(cNeg.prebuffered, cNeg.segments, cNeg.phonemeIdsPerChunk, 'fr_FR-siwis-low');
    assert.equal(dNeg.shouldWait, false);
    assert.equal(dNeg.reason, 'immediate_seg0_sufficient');
    assert.ok(dNeg.projectedDeficitMs < 0);
    assert.equal(dNeg.maxWaitMs, 0);
  } finally {
    h.destroy();
  }
});

test('2. Bout-en-bout déficit ≈ 420 ms + seg1 lent : timeout programmé à ~420 ms (jamais 800 ms), T7-T6b borné, 0 doublon/perte', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const timeoutsBeforeCount = h.getAllTimeouts().length;
    let seg0ScheduledBeforeSeg1Resolved = false;

    // 2 phrases distinctes (neutre, pauseAfterMs = 200 ms sur seg0)
    // seg0: 1000 ms trimmed (lead=12, trail=28), 28 bruts (25 eff), onnx=850 ms
    // seg1: 43 bruts (40 eff) => estSeg1Onnx=1380, safety=159, seg0Budget=1200 => deficit ≈ 339..420 ms
    // En ajustant seg0 rawPcmMs=920, pause0=200 => seg0Budget=1120 => deficit ≈ 419..420 ms !
    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1350,
        phonemeCount: 44,
        wallDelayMs: 680,
        onResolved: ({ scheduledSourcesCount }) => {
          seg0ScheduledBeforeSeg1Resolved = scheduledSourcesCount - sourcesBefore === 1;
        },
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test déficit 420 ms');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    const prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(prebufTimers.length, 1, 'Un seul timer adaptatif de prébuffer doit être programmé');
    assert.ok(
      prebufTimers[0].delay >= 390 && prebufTimers[0].delay <= 450,
      `Délai programmé attendu ~420 ms, reçu ${prebufTimers[0].delay} ms`
    );
    assert.notEqual(prebufTimers[0].delay, 800, 'Ne doit jamais programmer 800 ms pour un déficit de ~420 ms');
    assert.equal(prebufTimers[0].fired, true);

    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferTimedOut, true);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(lastRun.prebufferWaitMs >= 380 && lastRun.prebufferWaitMs < 550, `prebufferWaitMs=${lastRun.prebufferWaitMs}`);
    assert.ok(lastTrace.durations.t7MinusT6bMs >= 380 && lastTrace.durations.t7MinusT6bMs < 550, `t7MinusT6bMs=${lastTrace.durations.t7MinusT6bMs}`);
    assert.equal(seg0ScheduledBeforeSeg1Resolved, true);
    assert.equal(h.scheduledSources.length - sourcesBefore, 2, '0 perte, 0 doublon');
    assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1');
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('3. Bout-en-bout déficit ≈ 650 ms + seg1 lent : timeout programmé à ~650 ms (jamais 800 ms), T7-T6b borné', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const timeoutsBeforeCount = h.getAllTimeouts().length;

    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    // seg0: 920 ms, pause0=200 => budget ~1120; seg1 phonemeCount=50 (47 eff) -> deficit ~650-670 ms
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1850,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1580,
        phonemeCount: 51,
        wallDelayMs: 880,
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test déficit 650 ms');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    const prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(prebufTimers.length, 1);
    assert.ok(
      prebufTimers[0].delay >= 600 && prebufTimers[0].delay <= 700,
      `Délai programmé attendu ~650 ms, reçu ${prebufTimers[0].delay} ms`
    );
    assert.ok(prebufTimers[0].delay < 750, 'Ne doit pas atteindre 800 ms');
    assert.equal(lastRun.prebufferTimedOut, true);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.ok(lastRun.prebufferWaitMs >= 590 && lastRun.prebufferWaitMs < 760, `prebufferWaitMs=${lastRun.prebufferWaitMs}`);
    assert.ok(lastTrace.durations.t7MinusT6bMs >= 590 && lastTrace.durations.t7MinusT6bMs < 760, `t7MinusT6bMs=${lastTrace.durations.t7MinusT6bMs}`);
    assert.equal(h.scheduledSources.length - sourcesBefore, 2);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('4. Bout-en-bout déficit ≈ 950 ms (> 800 ms) et déficit <= 0 ms : démarrage immédiat (0 timer, 0 attente)', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    // Cas A : déficit > 800 ms (~950 ms)
    let sourcesBefore = h.scheduledSources.length;
    let timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 2200,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1870,
        phonemeCount: 58, // deficit > 950 ms
        wallDelayMs: 50,
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test déficit 950 ms');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    let lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    let prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);
    assert.equal(prebufTimers.length, 0, 'Aucun timer ne doit être créé pour immediate_deficit_exceeds_cap');
    assert.equal(lastRun.prebufferDecisionReason, 'immediate_deficit_exceeds_cap');
    assert.equal(lastRun.prebufferWaitMs, 0);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(h.scheduledSources.length - sourcesBefore, 2);

    // Cas B : déficit <= 0 ms (seg0 suffisant, aucun repli falsy 0 || 800)
    sourcesBefore = h.scheduledSources.length;
    timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setSegmentPlans([
      {
        rawPcmMs: 1400,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1190,
        phonemeCount: 35,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1100,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 935,
        phonemeCount: 25,
        wallDelayMs: 50,
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test déficit <= 0');
    await waitUntil(() => h.getDiagRuns().length >= 3);

    lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);
    assert.equal(prebufTimers.length, 0, 'Aucun timer ne doit être créé quand maxWaitMs === 0');
    assert.equal(lastRun.prebufferDecisionReason, 'immediate_seg0_sufficient');
    assert.equal(lastRun.prebufferWaitMs, 0);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(h.scheduledSources.length - sourcesBefore, 2);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('5. Temps déjà écoulé depuis résolution seg0 pris en compte & remainingBudgetMs jamais négatif', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    // Cas 5a : 150 ms écoulés après seg0ResolvedPerfMs sur un budget de ~420 ms => timer ~270 ms
    let timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1350,
        phonemeCount: 43,
        wallDelayMs: 500,
      },
    ]);
    h.armSeg0ElapsedShiftMs(150);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test elapsed 150 ms');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    let lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    let lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    let prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(prebufTimers.length, 1);
    assert.ok(
      prebufTimers[0].delay >= 230 && prebufTimers[0].delay <= 310,
      `remainingBudgetMs attendu ~270 ms après 150 ms écoulés, reçu ${prebufTimers[0].delay} ms`
    );
    assert.ok(
      lastRun.prebufferWaitMs >= 380 && lastRun.prebufferWaitMs <= 500,
      `prebufferWaitMs total (incl. 150 ms écoulés) attendu ~420 ms, reçu ${lastRun.prebufferWaitMs}`
    );
    assert.ok(
      lastTrace.durations.t7MinusT6bMs >= 380 && lastTrace.durations.t7MinusT6bMs <= 500,
      `t7MinusT6bMs borné au budget total ~420 ms, reçu ${lastTrace.durations.t7MinusT6bMs}`
    );

    // Cas 5b : 650 ms déjà écoulés (> capMs ~420 ms) => remainingBudgetMs clampé à 0, aucun setTimeout, timeout immédiat
    timeoutsBeforeCount = h.getAllTimeouts().length;
    const sourcesBefore = h.scheduledSources.length;
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1350,
        phonemeCount: 43,
        wallDelayMs: 100,
      },
    ]);
    h.armSeg0ElapsedShiftMs(650);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test elapsed > budget');
    await waitUntil(() => h.getDiagRuns().length >= 3);

    lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const negativeTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.delay < 0);
    prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(negativeTimers.length, 0, 'Aucun délai négatif ne doit être passé à setTimeout');
    assert.equal(prebufTimers.length, 0, 'Budget épuisé => awaitPiperPrebufferWithTimeout résout immédiatement sans setTimeout');
    assert.equal(lastRun.prebufferTimedOut, true);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_timeout');
    assert.equal(h.scheduledSources.length - sourcesBefore, 2);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('6. Segment 1 terminé avant timeout (~420 ms) : wait_seg1_complete (2 seg) & wait_seg1_limit_reached (3 seg), 0 timer résiduel, consommation unique', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    // Cas 6a : 2 segments -> wait_seg1_complete
    let sourcesBefore = h.scheduledSources.length;
    let timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1300,
        phonemeCount: 44,
        wallDelayMs: 65,
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test résolution anticipée 2 seg');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    let lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    let prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(prebufTimers.length, 1);
    assert.ok(prebufTimers[0].delay >= 380 && prebufTimers[0].delay <= 450);
    assert.equal(prebufTimers[0].cleared, true, 'Le timer adaptatif doit être annulé dès que seg1 termine');
    assert.equal(prebufTimers[0].fired, false);
    assert.equal(
      h.getAllTimeouts().slice(timeoutsBeforeCount).filter((t) => t.isPrebufferTimer && !t.cleared && !t.fired).length,
      0,
      'Aucun timer résiduel'
    );
    assert.equal(lastRun.prebufferedChunks, 2);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_complete');
    assert.equal(lastRun.seg1RemainingAfterPrebufferMs, 0);
    assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1');
    assert.equal(h.scheduledSources.length - sourcesBefore, 2, 'Chaque segment consommé une seule fois');

    // Cas 6b : 3 segments -> wait_seg1_limit_reached (plafond 2 segments préchargés)
    sourcesBefore = h.scheduledSources.length;
    timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setReplySpec({
      reply:
        'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai beaucoup repensé à notre prochaine grande promenade matinale au bord de la rivière sous les grands arbres. On pourrait aussi préparer un bon panier de fruits frais pour le déjeuner ensemble.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1300,
        phonemeCount: 44,
        wallDelayMs: 65,
      },
      {
        rawPcmMs: 1500,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1200,
        phonemeCount: 40,
        wallDelayMs: 10,
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test résolution anticipée 3 seg');
    await waitUntil(() => h.getDiagRuns().length >= 3);

    lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);
    assert.equal(prebufTimers.length, 1);
    assert.equal(prebufTimers[0].cleared, true);
    assert.equal(prebufTimers[0].fired, false);
    assert.equal(lastRun.prebufferedChunks, 2);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'wait_seg1_limit_reached');
    assert.equal(lastRun.segments.map((s) => s.idx).join(','), '0,1,2');
    assert.equal(h.scheduledSources.length - sourcesBefore, 3, 'Chaque segment consommé une seule fois');
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('7. Annulation (stopSpeaking / close) pendant l’attente du timeout adaptatif : 0 audio fantôme, timer annulé, trace interrupted', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const resolvedBefore = h.workerResolvedEvents.length;
    const timeoutsBeforeCount = h.getAllTimeouts().length;
    let releaseSeg1 = null;

    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1300,
        phonemeCount: 43,
        waitBeforeResolve: () =>
          new Promise((resolve) => {
            releaseSeg1 = resolve;
          }),
      },
    ]);

    const turnPromise = h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test annulation');
    await waitUntil(() => h.workerResolvedEvents.slice(resolvedBefore).some((e) => e.segIdx === 0));
    await waitUntil(() => h.getActiveTimerDelays().some((d) => d >= 300 && d <= 500));
    assert.equal(h.scheduledSources.length - sourcesBefore, 0);

    h.PaulineVoiceMode.close();
    if (releaseSeg1) releaseSeg1();
    await turnPromise;
    await flushTime(40);

    const prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);
    assert.equal(prebufTimers.length, 1);
    assert.equal(prebufTimers[0].cleared, true);
    assert.equal(prebufTimers[0].fired, false);
    assert.equal(h.scheduledSources.length - sourcesBefore, 0, 'Zéro audio fantôme après annulation');

    const lastTrace = h.getVoiceDelayTraces()[h.getVoiceDelayTraces().length - 1];
    assert.equal(lastTrace.status, 'interrupted');
    assert.equal(lastTrace.interruptedStage, 'piper_onnx');
  } finally {
    h.destroy();
  }
});

test('8. Erreur de synthèse ONNX du segment 1 pendant l’attente adaptative : nettoyage du timer et repli navigateur propre', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const timeoutsBeforeCount = h.getAllTimeouts().length;
    h.setReplySpec({
      reply: 'Bonjour Marc, comment va ta journée aujourd’hui ? J’ai pensé à notre prochaine balade en forêt.',
      emotion: 'neutre',
    });
    h.setSegmentPlans([
      {
        rawPcmMs: 920,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 782,
        phonemeCount: 28,
        wallDelayMs: 5,
      },
      {
        rawPcmMs: 1600,
        leadingSilenceMs: 12,
        trailingSilenceMs: 28,
        onnxInferenceMs: 1300,
        phonemeCount: 43,
        wallDelayMs: 45,
        failWithError: '[Inférence Tensor] Erreur simulée pendant prébuffer adaptatif',
      },
    ]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Test erreur seg1');
    await waitUntil(() => h.browserSpokenTexts.length > 0 && h.PaulineVoiceMode.getState().phase === 'listening');

    const prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);
    assert.equal(prebufTimers.length, 1);
    assert.equal(prebufTimers[0].cleared, true);
    assert.equal(prebufTimers[0].fired, false);
    assert.equal(
      h.getAllTimeouts().slice(timeoutsBeforeCount).filter((t) => t.isPrebufferTimer && !t.cleared && !t.fired).length,
      0
    );
    assert.ok(h.browserSpokenTexts.some((t) => t.includes('balade en forêt')));
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});

test('9. Cas à un seul segment : démarrage immédiat sans timer ni attente', async () => {
  const h = createPhase7c1Harness({
    segmentPlans: [{ rawPcmMs: 900, onnxInferenceMs: 600, wallDelayMs: 3 }],
  });
  try {
    await waitUntil(() => h.getStatePiper().status === 'ready');
    assert.equal(h.PaulineVoiceMode.open(), true);
    await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

    const sourcesBefore = h.scheduledSources.length;
    const timeoutsBeforeCount = h.getAllTimeouts().length;

    h.setReplySpec({ reply: 'Oui, bien sûr !', emotion: 'joie' });
    h.setSegmentPlans([{ rawPcmMs: 1200, onnxInferenceMs: 900, phonemeCount: 30, wallDelayMs: 5 }]);

    await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Un seul segment ?');
    await waitUntil(() => h.getDiagRuns().length >= 2);

    const lastRun = h.getDiagRuns()[h.getDiagRuns().length - 1];
    const prebufTimers = h
      .getAllTimeouts()
      .slice(timeoutsBeforeCount)
      .filter((t) => t.isPrebufferTimer);

    assert.equal(prebufTimers.length, 0);
    assert.equal(lastRun.segments.length, 1);
    assert.equal(lastRun.prebufferedChunks, 1);
    assert.equal(lastRun.prebufferWaitMs, 0);
    assert.equal(lastRun.prebufferTimedOut, false);
    assert.equal(lastRun.prebufferDecisionReason, 'immediate_single_segment');
    assert.equal(h.scheduledSources.length - sourcesBefore, 1);
    h.PaulineVoiceMode.close();
  } finally {
    h.destroy();
  }
});
