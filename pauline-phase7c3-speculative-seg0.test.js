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

function makeAudioSamples(durationMs, sampleRate = 16000, amplitude = 0.08) {
  const totalSamples = Math.max(1, Math.round((durationMs / 1000) * sampleRate));
  const out = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) out[i] = amplitude;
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

function sseStopChunk(finishReason = 'STOP', extraCandidate = {}) {
  return sseData({
    candidates: [
      {
        content: { role: 'model', parts: [{}] },
        finishReason,
        index: 0,
        ...extraCandidate,
      },
    ],
    usageMetadata: { promptTokenCount: 110, candidatesTokenCount: 30, totalTokenCount: 140 },
  });
}

function sseInlineErrorPayload(httpStatus, apiStatus, message = 'Backend overloaded') {
  return sseData({
    error: {
      code: httpStatus,
      status: apiStatus,
      message,
    },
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

function createPhase7c3Harness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let virtualClockMs = 1000;
  const baseEpochMs = options.initialEpochMs || Date.UTC(2026, 11, 16, 10, 0, 0);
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
      apiKey: options.apiKey || 'test-key-7c3',
      model: options.model || 'gemini-3.5-flash-lite',
      userName: 'Marc',
      voiceEnabled: true,
      voiceEngine: options.voiceEngine || 'piper',
      piperVoiceId: options.piperVoiceId || 'fr_FR-siwis-low',
      piperSpeechSpeed: options.piperSpeechSpeed || 1.0,
      piperReadyHint: options.voiceEngine !== 'browser',
      browserVoiceExplicit: options.voiceEngine === 'browser',
      piperNeedsVerification: false,
    })
  );
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_memories_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify([]));

  const piperCallEvents = [];
  const piperCancelEvents = [];
  const audioScheduleEvents = [];
  const browserSpokenTexts = [];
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
      const node = {
        type: 'highshelf',
        frequency: { value: 2800 },
        gain: { value: 0 },
        _next: null,
        _prevFilter: null,
        connect(next) {
          node._next = next || null;
          if (next) next._prevFilter = node;
        },
        disconnect() {},
      };
      return node;
    }
    createGain() {
      const calls = [];
      const node = {
        _next: null,
        _prevFilter: null,
        _gainCalls: calls,
        gain: {
          setValueAtTime(v, t) {
            calls.push({ op: 'set', v, t });
          },
          linearRampToValueAtTime(v, t) {
            calls.push({ op: 'ramp', v, t });
          },
        },
        connect(next) {
          node._next = next || null;
          if (next) next._prevGain = node;
        },
        disconnect() {},
      };
      return node;
    }
    createBufferSource() {
      const rateCalls = [];
      const src = {
        buffer: null,
        _next: null,
        _prevFilter: null,
        _prevGain: null,
        playbackRate: {
          setValueAtTime(v, t) {
            rateCalls.push({ op: 'set', v, t });
          },
          linearRampToValueAtTime(v, t) {
            rateCalls.push({ op: 'ramp', v, t });
          },
        },
        connect(next) {
          src._next = next || null;
        },
        disconnect() {},
        onended: null,
        stopped: false,
        start(when) {
          let filterNode = null;
          let gainNode = null;
          let cur = src._next;
          const seen = new Set();
          while (cur && !seen.has(cur)) {
            seen.add(cur);
            if (!filterNode && cur.type === 'highshelf' && cur.gain) {
              filterNode = cur;
            }
            if (!gainNode && cur._gainCalls) {
              gainNode = cur;
            }
            cur = cur._next || null;
          }
          audioScheduleEvents.push({
            atMs: virtualClockMs,
            whenSec: Number(when || audioCtxTimeSec),
            durationSec: src.buffer ? src.buffer.duration : 0,
            sampleCount: src.buffer ? src.buffer.length : 0,
            playbackRates: rateCalls.slice(),
            gainOps: gainNode ? gainNode._gainCalls.slice() : [],
            highShelfDb: filterNode ? filterNode.gain.value : null,
          });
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
      return src;
    }
  }

  const workerCancelledRuns = new Set();
  const heldOnnxResolvers = [];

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
          piperCancelEvents.push({ id, atMs: virtualClockMs, runId: payload.runId });
        }
        return;
      }
      if (type === 'phonemizeBatch' || type === 'synthesizeFromPhonemeIds') {
        piperCallEvents.push({ id, type, atMs: virtualClockMs, payload });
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
                  voiceId: options.piperVoiceId || 'fr_FR-siwis-low',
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
          const voiceId = payload.voiceId || options.piperVoiceId || 'fr_FR-siwis-low';
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: !options.initFail,
                result: {
                  stored: options.stored !== undefined ? options.stored : true,
                  voiceId,
                  storedVoices: {
                    'fr_FR-siwis-low': true,
                    'fr_FR-siwis-medium': true,
                  },
                  sampleRate: 16000,
                },
              },
            });
        });
        return;
      }
      if (type === 'phonemizeBatch') {
        const chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
        const delayMs =
          typeof options.phonemizeDelayMs === 'number' ? options.phonemizeDelayMs : 12;
        vSetTimeout(() => {
          if (workerCancelledRuns.has(payload.runId)) {
            this.onmessage && this.onmessage({ data: { id, ok: false, cancelled: true } });
            return;
          }
          const phonemeIdsPerChunk = chunks.map((chunk) =>
            new Array(Math.max(12, String(chunk || '').length)).fill(7)
          );
          const phonemizeStats = chunks.map((_, idx) => ({
            idx,
            phonemizeMs: delayMs,
            phonemizerCold: false,
            phonemeCount: phonemeIdsPerChunk[idx].length,
          }));
          this.onmessage &&
            this.onmessage({
              data: {
                id,
                ok: true,
                result: {
                  phonemeIdsPerChunk,
                  sampleRate: 16000,
                  phonemizeStats,
                  phonemizeBatchTotalMs: delayMs * Math.max(1, chunks.length),
                  sessionColdBeforeBatch: false,
                  ensureSessionBeforePhonemizeMs: 0,
                  mainToWorkerPhonemizeMs: 1,
                  workerSentEpochMs: MockDate.now(),
                  workerUptimeMs: 1000,
                },
              },
            });
        }, delayMs);
        return;
      }
      if (type === 'synthesizeFromPhonemeIds') {
        const runId = payload.runId;
        const finishSynth = (forceError = null) => {
          if (forceError) {
            this.onmessage && this.onmessage({ data: { id, ok: false, error: forceError } });
            return;
          }
          if (workerCancelledRuns.has(runId)) {
            this.onmessage && this.onmessage({ data: { id, ok: false, cancelled: true } });
            return;
          }
          const onnxMs = typeof options.onnxDelayMs === 'number' ? options.onnxDelayMs : 90;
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
                    onnxInferenceMs: onnxMs,
                    extractPcmMs: 2,
                    workerTotalMs: onnxMs + 3,
                    rawPcmMs,
                    workerSentEpochMs: MockDate.now(),
                  },
                },
              },
            });
        };

        if (typeof options.shouldHoldOnnx === 'function' && options.shouldHoldOnnx(payload, id)) {
          heldOnnxResolvers.push({
            id,
            runId,
            payload,
            settle: (err = null) => finishSynth(err),
            settleNormalBypassCancel: () => {
              // Simulates a non-preemptive worker finishing ortSession.run before noticing cancel
              const onnxMs = typeof options.onnxDelayMs === 'number' ? options.onnxDelayMs : 90;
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
                        phonemeCount: Array.isArray(payload.phonemeIds)
                          ? payload.phonemeIds.length
                          : 12,
                        mainToWorkerMs: 1,
                        onnxQueueWaitMs: 0,
                        sessionCold: false,
                        ensureSessionMs: 0,
                        tensorPrepMs: 1,
                        onnxInferenceMs: onnxMs,
                        extractPcmMs: 2,
                        workerTotalMs: onnxMs + 3,
                        rawPcmMs,
                        workerSentEpochMs: MockDate.now(),
                      },
                    },
                  },
                });
            },
          });
          return;
        }

        const delayMs = typeof options.onnxDelayMs === 'number' ? options.onnxDelayMs : 90;
        vSetTimeout(() => finishSynth(), delayMs);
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
        browserSpokenTexts.push(u && u.text ? u.text : '');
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
      },
    },
    addEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    Notification: { permission: 'default' },
    requestAnimationFrame: (cb) => vSetTimeout(cb, 0),
    cancelAnimationFrame: (id) => vClearTimeout(id),
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    location: windowObj.location,
    Worker: MockPiperWorker,
    Notification: windowObj.Notification,
    Audio: function MockAudio() {},
    AudioContext: MockAudioContext,
    webkitAudioContext: MockAudioContext,
    speechSynthesis: windowObj.speechSynthesis,
    SpeechSynthesisUtterance: windowObj.SpeechSynthesisUtterance,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    fetch: async (url, init = {}) => {
      const urlStr = String(url || '');
      if (urlStr.includes('open-meteo.com')) {
        return { ok: true, json: async () => ({ current: { temperature_2m: 17, weather_code: 1 } }) };
      }
      const bodyObj = init.body ? JSON.parse(init.body) : {};
      const genCfg = bodyObj && bodyObj.generationConfig ? bodyObj.generationConfig : {};
      if (genCfg.responseSchema) {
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
        reqIndex: fetchRequests.length + 1,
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
        sseTextChunk('{"emotion":"joie",'),
        sseTextChunk('"reply":"Je viens de finir de préparer le café chaud pour nous deux. '),
        sseTextChunk('Tu veux venir me rejoindre ?"}'),
        sseStopChunk(),
      ]);
    },
    AbortController,
    TextDecoder,
    TextEncoder,
    URL,
    Date: MockDate,
    Intl,
    Math: Object.assign(Object.create(Math), {
      random: typeof options.mathRandom === 'function' ? options.mathRandom : Math.random,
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
    requestAnimationFrame: (cb) => vSetTimeout(cb, 0),
    cancelAnimationFrame: (id) => vClearTimeout(id),
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, APP_BUILD_ID, formatVoiceDelayReport, formatSingleVoiceDelayTrace, processConversationTurn, sendMessage, fetchVoiceCallGreeting, speakText, stopSpeaking, evaluateSpeculativeSeg0Eligibility, invalidateSpeculativePiper, claimSpeculativePiperSeg0ForTurn, getActiveVoiceDelayTrace };\n  init();\n})();'
  );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(geminiStreamCode, ctx, { filename: 'pwa/pauline-gemini-stream.js' });
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  const inspect = (expr) => vm.runInContext(expr, ctx);

  async function initPiperAndFlush() {
    for (let i = 0; i < 30 && inspect('window.__testHooks.state.piper.status') !== 'ready'; i += 1) {
      await advanceTime(20);
    }
    assert.equal(inspect('window.__testHooks.state.piper.status'), 'ready');
  }

  async function openCallAndReachListening() {
    await initPiperAndFlush();
    assert.equal(windowObj.PaulineVoiceMode.open(), true);
    for (let i = 0; i < 150 && windowObj.PaulineVoiceMode.getState().phase !== 'listening'; i += 1) {
      await advanceTime(20);
    }
    assert.equal(windowObj.PaulineVoiceMode.getState().phase, 'listening');
    for (let i = 0; i < 20 && rawRecInstances.length < 1; i += 1) {
      await advanceTime(20);
    }
    assert.ok(rawRecInstances.length >= 1, 'SpeechRecognition doit être créée');
    await advanceTime(1300);
    piperCallEvents.length = 0;
    piperCancelEvents.length = 0;
    audioScheduleEvents.length = 0;
  }

  async function triggerVoiceUserUtterance(text, settleMs = 1500) {
    const rec = rawRecInstances[rawRecInstances.length - 1];
    assert.ok(rec, 'SpeechRecognition doit être active');
    rec.onspeechstart && rec.onspeechstart();
    await advanceTime(40);
    rec.onspeechend && rec.onspeechend();
    rec.onresult && rec.onresult(makeSpeechResultEvent([{ transcript: text, isFinal: true }]));
    await advanceTime(settleMs);
  }

  return {
    ctx,
    inspect,
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    PaulineSpeech: windowObj.PaulineSpeech,
    fetchRequests,
    piperCallEvents,
    piperCancelEvents,
    audioScheduleEvents,
    browserSpokenTexts,
    heldOnnxResolvers,
    storageMap,
    getEl,
    initPiperAndFlush,
    getState: () => inspect('window.__testHooks.state'),
    getBuildId: () => inspect('window.__testHooks.APP_BUILD_ID'),
    getTraces: () => inspect('window.__testHooks.state.voiceDelayTraces'),
    getVoiceDelayReport: () => inspect('window.__testHooks.formatVoiceDelayReport()'),
    callProcessTurn: (text, opts) =>
      inspect('window.__testHooks.processConversationTurn')(text, opts),
    callSpeakText: (text, opts) =>
      inspect('window.__testHooks.speakText')(text, opts),
    callStopSpeaking: (opts) =>
      inspect('window.__testHooks.stopSpeaking')(opts),
    advanceTime,
    flushMicrotasks,
    openCallAndReachListening,
    triggerVoiceUserUtterance,
    getNowMs: () => virtualClockMs,
  };
}

test('01. Multi-phrase : phonémisation et ONNX seg0 lancés AVANT STOP/T4, uniquement seg0, zéro audio ni phase speaking avant T4', async () => {
  let releaseFinalChunk = null;
  const gate = new Promise((r) => {
    releaseFinalChunk = r;
  });

  const h = createPhase7c3Harness({
    phonemizeDelayMs: 10,
    onnxDelayMs: 50,
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je viens de finir de préparer un bon café chaud ! '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;
  h.audioScheduleEvents.length = 0;

  await h.triggerVoiceUserUtterance('Quoi de neuf ce matin ?', 1350);
  await h.advanceTime(80); // Laisser phonemizeBatch(10ms) + onnx(50ms) seg0 se terminer avant T4

  assert.equal(h.PaulineVoiceMode.getState().phase, 'thinking');
  assert.equal(h.audioScheduleEvents.length, 0, 'Aucun AudioContext avant T4');
  const traceBeforeT4 = h.getTraces()[0];
  assert.equal(traceBeforeT4.milestones.t4PerfMs, null);
  assert.equal(traceBeforeT4.piper.speculativeStatus, 'ready');
  assert.equal(traceBeforeT4.piper.speculativeConsumed, false);

  const preT4Calls = h.piperCallEvents.slice();
  const preT4Phon = preT4Calls.filter((e) => e.type === 'phonemizeBatch');
  const preT4Onnx = preT4Calls.filter((e) => e.type === 'synthesizeFromPhonemeIds');
  assert.equal(preT4Phon.length, 1);
  assert.deepStrictEqual(Array.from(preT4Phon[0].payload.chunks), ['Je viens de finir de préparer un bon café chaud!']);
  assert.ok(preT4Phon[0].payload.runId < 0, 'specRunId doit être strictement négatif');
  assert.equal(preT4Onnx.length, 1);
  assert.equal(preT4Onnx[0].payload.runId, preT4Phon[0].payload.runId);

  releaseFinalChunk(sseTextChunk('Tu veux une grande tasse maintenant ?"}') + sseStopChunk());
  await h.advanceTime(350);

  const traceAfter = h.getTraces()[0];
  assert.equal(traceAfter.status, 'completed');
  assert.equal(traceAfter.piper.speculativeStatus, 'consumed');
  assert.equal(traceAfter.piper.speculativeConsumed, true);
  assert.ok(h.audioScheduleEvents.length >= 2);
});

test('02. Parité T4 stricte : seg0 réutilisé sans re-phonémiser ni re-synthétiser, audioProfile & pauseAfterMs finaux appliqués, gain T4->T8 mesuré', async () => {
  const firstSentence = 'Je suis tellement heureuse de te retrouver ce soir.';
  const secondSentence = 'Tu me racontes ta journée complète ?';

  const runScenario = async (withSpeculation) => {
    let releaseTail = null;
    const gate = new Promise((r) => {
      releaseTail = r;
    });
    const h = createPhase7c3Harness({
      phonemizeDelayMs: 25,
      onnxDelayMs: 120,
      onChatFetch: () =>
        withSpeculation
          ? makeControlledSseResponse([
              sseTextChunk('{"emotion":"joie","reply":"' + firstSentence + ' '),
              async () => gate,
            ])
          : makeControlledSseResponse([
              sseTextChunk(
                JSON.stringify({ emotion: 'joie', reply: firstSentence + ' ' + secondSentence })
              ),
              sseStopChunk(),
            ]),
    });

    await h.openCallAndReachListening();
    h.piperCallEvents.length = 0;
    h.audioScheduleEvents.length = 0;

    await h.triggerVoiceUserUtterance('Coucou Pauline !', 1350);
    if (withSpeculation) {
      await h.advanceTime(200); // laisser seg0 devenir 'ready' avant T4
      releaseTail(sseTextChunk(secondSentence + '"}') + sseStopChunk());
    }
    await h.advanceTime(500);
    return h;
  };

  const hSpec = await runScenario(true);
  const hBase = await runScenario(false);

  const specPhon = hSpec.piperCallEvents.filter((e) => e.type === 'phonemizeBatch');
  const specOnnx = hSpec.piperCallEvents.filter((e) => e.type === 'synthesizeFromPhonemeIds');
  assert.equal(specPhon.length, 2, '1 phonemizeBatch spéculatif seg0 + 1 phonemizeBatch queue seg1..');
  assert.deepStrictEqual(Array.from(specPhon[0].payload.chunks), [firstSentence]);
  assert.deepStrictEqual(Array.from(specPhon[1].payload.chunks), ['Tu me racontes ta journée complète?']);
  assert.ok(specPhon[1].payload.runId >= 1);
  assert.equal(specOnnx.length, 2, 'Exactement 2 inférences ONNX au total (pas de double seg0)');

  const finalSegments = hSpec.PaulineSpeech.segmentExpressiveSpeech(
    hSpec.PaulineSpeech.normalizeFrenchForSpeech(firstSentence + ' ' + secondSentence, {
      emotion: 'joie',
    }),
    'joie',
    { speechSpeed: 1.0 }
  );
  assert.equal(finalSegments.length, 2);

  const sched0 = hSpec.audioScheduleEvents[0];
  const sched1 = hSpec.audioScheduleEvents[1];
  assert.equal(sched0.playbackRates[0].v, finalSegments[0].audioProfile.baseRate);
  assert.equal(sched0.highShelfDb, finalSegments[0].audioProfile.highShelfDb);
  const gapBetweenSeg0AndSeg1Sec = sched1.whenSec - (sched0.whenSec + sched0.durationSec);
  const expectedPauseSec = finalSegments[0].pauseAfterMs / 1000;
  assert.ok(
    Math.abs(gapBetweenSeg0AndSeg1Sec - expectedPauseSec) < 0.02,
    `Pause seg0->seg1 (${gapBetweenSeg0AndSeg1Sec}s) doit correspondre à finalSegments[0].pauseAfterMs (${expectedPauseSec}s)`
  );

  const trSpec = hSpec.getTraces()[0];
  const trBase = hBase.getTraces()[0];
  const specT8MinusT4 = trSpec.milestones.t8PerfMs - trSpec.milestones.t4PerfMs;
  const baseT8MinusT4 = trBase.milestones.t8PerfMs - trBase.milestones.t4PerfMs;
  assert.ok(
    specT8MinusT4 < baseT8MinusT4,
    `T4->T8 avec spéculation (${specT8MinusT4}ms) doit être strictement inférieur au flux sans spéculation (${baseT8MinusT4}ms)`
  );
  assert.ok(trSpec.piper.speculativeSavedMs > 0);
});

test('03. Consommation à usage unique : le tampon PCM seg0 consommé ne peut jamais être réutilisé une deuxième fois', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Quelle excellente nouvelle pour ce projet génial ! '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Bonne nouvelle !', 1350);
  await h.advanceTime(150);
  releaseTail(sseTextChunk('On fête ça ce week-end ensemble !"}') + sseStopChunk());
  await h.advanceTime(400);

  assert.equal(h.getState().piper.activeSpeculative, null, 'Ticket supprimé dès sa consommation');
  assert.equal(h.getState().piper.activeConsumedSpecRunId, null);

  // Une nouvelle lecture ne doit surtout pas retrouver l'ancien seg0
  const callsBeforeSecondSpeak = h.piperCallEvents.length;
  const secondSpeakP = h.callSpeakText('Quelle excellente nouvelle pour ce projet génial !', { emotion: 'joie' });
  await h.advanceTime(600);
  await secondSpeakP;
  const newPhonCalls = h.piperCallEvents
    .slice(callsBeforeSecondSpeak)
    .filter((e) => e.type === 'phonemizeBatch');
  assert.equal(newPhonCalls.length, 1);
  assert.ok(newPhonCalls[0].payload.runId >= 1);
});

test('04. Réponse courte à une seule phrase ou < 29 caractères : aucune préparation spéculative', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 2) {
        return makeControlledSseResponse([
          sseTextChunk(JSON.stringify({ emotion: 'neutre', reply: 'Bien sûr, je suis totalement prête pour tout à l’heure !' })),
          sseStopChunk(),
        ]);
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Oui ! '),
        async () => gate,
      ]);
    },
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  // Tour 1 : réponse complète en 1 chunk (1 phrase) -> replyComplete === true -> aucune spéculation
  await h.triggerVoiceUserUtterance('Tu es prête ?', 1500);
  await h.advanceTime(300);
  const preT4Turn1 = h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0);
  assert.equal(preT4Turn1.length, 0);
  assert.equal(h.getTraces()[0].piper.speculativeStatus, 'skipped');

  // Tour 2 : phrase trop courte ("Oui !") -> skipped/too short avant fin du flux
  h.piperCallEvents.length = 0;
  await h.triggerVoiceUserUtterance('Vraiment ?', 1350);
  await h.advanceTime(80);
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
  releaseTail(sseTextChunk('C’est parti !"}') + sseStopChunk());
  await h.advanceTime(300);
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
});

test('05. JSON avec "reply" reçu avant "emotion" : aucune spéculation prématurée avant validation de emotion', async () => {
  let releaseRest = null;
  const gate = new Promise((r) => {
    releaseRest = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"reply":"Je viens de terminer notre playlist pour la route ! '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('On met de la musique ?', 1350);
  await h.advanceTime(120);

  assert.equal(
    h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length,
    0,
    'Interdiction de spéculer tant que emotion est absente'
  );

  releaseRest(sseTextChunk('Tu préfères du jazz ou du rock ?","emotion":"joie"}') + sseStopChunk());
  await h.advanceTime(350);

  assert.equal(h.getTraces()[0].status, 'completed');
  assert.ok(h.audioScheduleEvents.length >= 2);
});

test('06. Émotion invalide reçue avant la première phrase : aucune spéculation', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"nostalgie_inconnue","reply":"Je repensais à notre balade de dimanche dernier ! '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('À quoi tu penses ?', 1350);
  await h.advanceTime(120);

  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);

  releaseTail(sseTextChunk('C’était vraiment doux."} ') + sseStopChunk());
  await h.advanceTime(350);
  assert.equal(h.getTraces()[0].status, 'completed');
  assert.equal(h.getTraces()[0].piper.speculativeConsumed, false);
});

test('07. Point-virgule refusé en pré-filtre ET divergence de parité à T4 invalidée proprement avec repli complet', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"On peut sortir marcher un peu ; '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Tu veux sortir ?', 1350);
  await h.advanceTime(100);
  assert.equal(
    h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length,
    0,
    'Présence de point-virgule -> aucune spéculation'
  );
  releaseTail(sseTextChunk('il fait tellement doux dehors !"}') + sseStopChunk());
  await h.advanceTime(350);

  // Test direct d'invalidation sur divergence de parité T4 (ex: vitesse ou scales ou texte seg0 modifiés)
  h.piperCallEvents.length = 0;
  h.inspect('window.__testHooks.state.activeTurnId = 99');
  const trace99 = {
    id: 99,
    turnId: 99,
    speechRunId: null,
    status: 'in_progress',
    voiceEngine: 'piper',
    milestones: { t2bPerfMs: 2000, t4PerfMs: 2500, t5aPerfMs: null, t5bPerfMs: null, t6aPerfMs: null, t6bPerfMs: null, t7PerfMs: null, t8PerfMs: null },
    piper: {
      speculativeStatus: 'none',
      speculativeStartMs: null,
      speculativePhonemizeMs: null,
      speculativeOnnxMs: null,
      speculativeReadyMs: null,
      speculativeConsumed: false,
      speculativeInvalidatedReason: null,
      speculativeOnnxInFlightAtInvalidation: false,
      speculativeSavedMs: null,
      speculativeTurnId: null,
      speculativeAttemptSeq: null,
    },
    durations: {},
  };
  h.inspect('window.__testHooks.state.voiceDelayTraces.push(...' + JSON.stringify([trace99]) + ')');
  const injectedTrace = h.inspect('window.__testHooks.getActiveVoiceDelayTrace(99)');
  h.inspect(`
    (() => {
      const ticket = {
        specRunId: -77,
        turnId: 99,
        attemptSeq: 1,
        voiceId: 'fr_FR-siwis-low',
        speechSpeed: 1.0,
        emotion: 'joie',
        seg0Text: 'Je suis prête pour notre sortie du jour.',
        scales: { noiseScale: 0.7, lengthScale: 0.95, noiseW: 0.86 },
        status: 'ready',
        invalidated: false,
        invalidatedReason: null,
        consumed: false,
        onnxSubmitted: true,
        onnxMsgId: null,
        onnxInFlightAtInvalidation: false,
        startPerfMs: 2050,
        phonemizeMs: 12,
        onnxMs: 80,
        readyPerfMs: 2150,
        audioData: { samples: new Float32Array(200), sampleRate: 16000, diag: {} },
        voiceTrace: window.__testHooks.getActiveVoiceDelayTrace(99),
      };
      window.__testHooks.state.piper.activeSpeculative = ticket;
    })()
  `);
  const claimed = h.inspect(`
    window.__testHooks.claimSpeculativePiperSeg0ForTurn(
      [{ text: 'Texte différent après normalisation T4.', scales: { noiseScale: 0.7, lengthScale: 0.95, noiseW: 0.86 } }],
      { emotion: 'joie', voiceTrace: window.__testHooks.getActiveVoiceDelayTrace(99) }
    )
  `);
  assert.equal(claimed, null);
  assert.equal(h.getState().piper.activeSpeculative, null);
  assert.equal(injectedTrace.piper.speculativeStatus, 'invalidated');
  assert.equal(injectedTrace.piper.speculativeInvalidatedReason, 't4_parity_mismatch');
  assert.equal(injectedTrace.piper.speculativeConsumed, false);
});

test('08. Emojis, markdown et divergence de normalisation : refus pré-filtre strict', async () => {
  let release1 = null;
  const gate1 = new Promise((r) => {
    release1 = r;
  });
  let release2 = null;
  const gate2 = new Promise((r) => {
    release2 = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 2) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"J’adore **vraiment** cette idée de balade ! '),
          async () => gate1,
        ]);
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"C’est une merveilleuse surprise pour toi 😍 ! '),
        async () => gate2,
      ]);
    },
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Premier essai complet !', 1000);
  await h.advanceTime(80);
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
  assert.equal(h.getTraces()[0].piper.speculativeStatus, 'skipped');
  assert.equal(h.getTraces()[0].piper.speculativeInvalidatedReason, 'formatting_or_emoji_risk');
  release1(sseTextChunk('On part vite."} ') + sseStopChunk());
  await h.advanceTime(300);

  h.piperCallEvents.length = 0;
  await h.triggerVoiceUserUtterance('Deuxième essai complet !', 1000);
  await h.advanceTime(80);
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
  assert.equal(h.getTraces()[1].piper.speculativeStatus, 'skipped');
  assert.equal(h.getTraces()[1].piper.speculativeInvalidatedReason, 'formatting_or_emoji_risk');
  release2(sseTextChunk('Allons-y !"}') + sseStopChunk());
  await h.advanceTime(300);
});

test('09. Onomatopée contextuelle (Hmm...) dépendant de la suite : aucune spéculation risquée', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"neutre","reply":"Hmm... Laisse-moi juste vérifier la recette du soir ! '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Tu sais faire ce plat ?', 1350);
  await h.advanceTime(100);

  assert.equal(
    h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length,
    0,
    'Onomatopée contextuelle sans 105 caractères après -> refusée'
  );
  assert.equal(h.getTraces()[0].piper.speculativeStatus, 'skipped');
  assert.equal(h.getTraces()[0].piper.speculativeInvalidatedReason, 'contextual_onomatopoeia_risk');

  releaseTail(sseTextChunk('Oui c’est très bon avec du citron !"}') + sseStopChunk());
  await h.advanceTime(350);
  assert.equal(h.getTraces()[0].status, 'completed');
});

test('10. Erreur inline 503 après onFirstPhraseReady puis retry REST : seg0 annulé, jamais réutilisé par le retry REST', async () => {
  const h = createPhase7c3Harness({
    mathRandom: () => 0.5, // ~1050 ms retry wait
    onChatFetch: ({ reqIndex, url }) => {
      if (reqIndex === 2) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Première phrase spéculative qui va être annulée. '),
          sseInlineErrorPayload(503, 'UNAVAILABLE', 'Temporary overload'),
        ]);
      }
      assert.equal(url.includes(':generateContent'), true);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      emotion: 'tendresse',
                      reply: 'Première phrase spéculative qui va être annulée. Mais me revoilà bien présente !',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    },
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;
  h.piperCancelEvents.length = 0;
  h.audioScheduleEvents.length = 0;

  await h.triggerVoiceUserUtterance('Allô tu m’entends ?', 1350);
  await h.advanceTime(1700);

  const specCalls = h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0);
  assert.ok(specCalls.length >= 1);
  const specRunId = specCalls[0].payload.runId;
  assert.ok(h.piperCancelEvents.some((c) => c.runId === specRunId));

  const normalPhon = h.piperCallEvents.filter(
    (e) => e.type === 'phonemizeBatch' && e.payload.runId >= 1
  );
  assert.equal(normalPhon.length, 1);
  assert.equal(
    normalPhon[0].payload.chunks.length,
    2,
    'Le retry REST doit phonémiser tous les segments sans réutiliser seg0 annulé'
  );
  const trace = h.getTraces()[0];
  assert.equal(trace.piper.speculativeStatus, 'invalidated');
  assert.equal(trace.piper.speculativeConsumed, false);
});

test('11. Retry REST avec une réponse différente : zéro contamination entre tentative 1 et tentative 2', async () => {
  const h = createPhase7c3Harness({
    mathRandom: () => 0.0, // 900ms wait
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 2) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Texte fantôme de la première tentative ! '),
          sseInlineErrorPayload(503, 'UNAVAILABLE', 'Overloaded'),
        ]);
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      emotion: 'tendresse',
                      reply: 'Nouvelle réponse propre et totalement indépendante.',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    },
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Dis-moi la vraie réponse', 1350);
  await h.advanceTime(1500);

  const normalPhon = h.piperCallEvents.filter(
    (e) => e.type === 'phonemizeBatch' && e.payload.runId >= 1
  );
  assert.equal(normalPhon.length, 1);
  assert.deepStrictEqual(Array.from(normalPhon[0].payload.chunks), [
    'Nouvelle réponse propre et totalement indépendante.',
  ]);
  const joinedAllNormal = normalPhon[0].payload.chunks.join(' ');
  assert.equal(joinedAllNormal.includes('fantôme'), false);
});

test('12. SAFETY, MAX_TOKENS et INVALID_JSON/TRUNCATED_JSON après préparation : invalidation stricte, zéro son émis', async () => {
  for (const mode of ['SAFETY', 'MAX_TOKENS', 'INVALID_JSON']) {
    const h = createPhase7c3Harness({
      onChatFetch: () => {
        if (mode === 'SAFETY') {
          return makeControlledSseResponse([
            sseTextChunk('{"emotion":"joie","reply":"Une belle phrase de début pour tester ! '),
            sseStopChunk('SAFETY'),
          ]);
        }
        if (mode === 'MAX_TOKENS') {
          return makeControlledSseResponse([
            sseTextChunk('{"emotion":"joie","reply":"Une belle phrase de début pour tester ! '),
            sseStopChunk('MAX_TOKENS'),
          ]);
        }
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Une belle phrase de début pour tester ! '),
          sseTextChunk('sans fermeture valide'),
          sseStopChunk('STOP'),
        ]);
      },
    });

    await h.openCallAndReachListening();
    h.audioScheduleEvents.length = 0;
    h.piperCancelEvents.length = 0;

    await h.triggerVoiceUserUtterance('Test erreur ' + mode, 1350);
    await h.advanceTime(1500);

    assert.equal(h.audioScheduleEvents.length, 0, `${mode} ne doit émettre aucun son`);
    assert.ok(h.piperCancelEvents.some((c) => c.runId < 0));
    assert.equal(h.getState().piper.activeSpeculative, null);
    const trace = h.getTraces()[0];
    assert.equal(trace.piper.speculativeStatus, 'invalidated');
    assert.equal(trace.piper.speculativeConsumed, false);
  }
});

test('13. Raccrochage (close) ou barge-in pendant ONNX spéculatif : cancel(specRunId) immédiat, résultat tardif jeté, zéro audio', async () => {
  let releaseHungStream = null;
  const hungGate = new Promise((r) => {
    releaseHungStream = r;
  });
  const h = createPhase7c3Harness({
    shouldHoldOnnx: (payload) => payload.runId < 0,
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Je commence à te raconter toute mon histoire ! '),
        async () => hungGate, // flux encore ouvert pendant hangup
      ]),
  });

  await h.openCallAndReachListening();
  h.piperCallEvents.length = 0;
  h.piperCancelEvents.length = 0;
  h.audioScheduleEvents.length = 0;

  await h.triggerVoiceUserUtterance('Raconte-moi ton histoire !', 950);
  await h.advanceTime(40); // phonemizeBatch(12ms) résout à 962ms et soumet l'ONNX spéculatif retenu

  assert.equal(h.heldOnnxResolvers.length, 1);
  assert.equal(h.getTraces()[0].piper.speculativeStatus, 'synthesizing');

  // Raccrochage pendant l'ONNX spéculatif
  h.PaulineVoiceMode.close();
  await h.flushMicrotasks(8);

  const specRunId = h.heldOnnxResolvers[0].runId;
  assert.ok(h.piperCancelEvents.some((c) => c.runId === specRunId));
  assert.equal(h.getState().piper.activeSpeculative, null);
  assert.equal(h.getTraces()[0].piper.speculativeOnnxInFlightAtInvalidation, true);

  // Le Worker termine tardivement sans avoir vu cancel
  h.heldOnnxResolvers[0].settleNormalBypassCancel();
  await h.advanceTime(200);

  assert.equal(h.audioScheduleEvents.length, 0, 'Zéro audio après résolution tardive');
  assert.equal(h.getState().piper.activeSpeculative, null);
  releaseHungStream('');
  await h.flushMicrotasks(4);
});

test('14. Nouveau tour concurrent pendant une préparation précédente : isolation stricte par turnId', async () => {
  let releaseStream1 = null;
  const gate1 = new Promise((r) => {
    releaseStream1 = r;
  });

  const h = createPhase7c3Harness({
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 1) {
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"neutre","reply":"Premier tour qui va être supplanté très vite ! '),
          async () => gate1,
        ]);
      }
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Deuxième tour prioritaire pour te répondre ! '),
        sseTextChunk('Voilà la suite propre."}'),
        sseStopChunk(),
      ]);
    },
  });

  await h.initPiperAndFlush();
  h.piperCancelEvents.length = 0;

  const p1 = h
    .callProcessTurn('Tour un', { voiceMode: true })
    .catch((err) => ({ aborted: err }));
  await h.advanceTime(40);
  const specCalls1 = h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0);
  assert.ok(specCalls1.length >= 1);
  const firstSpecRunId = specCalls1[0].payload.runId;

  // Laisser finir le premier ONNX pour ne pas être bloqué par le garde non préemptif au tour 2
  await h.advanceTime(120);

  const p2 = h.callProcessTurn('Tour deux', { voiceMode: true });
  await h.advanceTime(300);

  assert.ok(h.piperCancelEvents.some((c) => c.runId === firstSpecRunId));
  releaseStream1(sseTextChunk('Fin obsolète."} ') + sseStopChunk());
  await h.advanceTime(50);
  await Promise.allSettled([p1, p2]);

  const t1 = h.getTraces().find((t) => t.turnId === 1);
  const t2 = h.getTraces().find((t) => t.turnId === 2);
  assert.equal(t1.piper.speculativeStatus, 'invalidated');
  assert.equal(t1.piper.speculativeInvalidatedReason, 'new_turn');
  assert.equal(t2.piper.speculativeTurnId, 2);
  assert.equal(t2.piper.speculativeConsumed, false);
  const claimedT2 = h.inspect(
    'window.__testHooks.claimSpeculativePiperSeg0ForTurn([{ text: "Deuxième tour prioritaire pour te répondre!", scales: window.__testHooks.state.piper.activeSpeculative.scales }], { emotion: "joie", voiceTrace: window.__testHooks.getActiveVoiceDelayTrace(2) })'
  );
  assert.ok(claimedT2 && claimedT2.turnId === 2);
});

test('15. Garde Worker ONNX non préemptif : aucune 2e inférence spéculative empilée tant que l’ancienne tourne sur le Worker', async () => {
  let holdOldSpecOnnx = true;
  let releaseT1Error = null;
  const t1ErrorGate = new Promise((r) => {
    releaseT1Error = r;
  });
  let releaseT3 = null;
  const t3Gate = new Promise((r) => {
    releaseT3 = r;
  });
  const h = createPhase7c3Harness({
    shouldHoldOnnx: (payload) => holdOldSpecOnnx && payload.runId < 0,
    onChatFetch: ({ reqIndex }) => {
      if (reqIndex === 2) {
        // Tour 1 : lance seg0 spéculatif (phonemize+ONNX) puis échoue (400 définitif) une fois ONNX engagé
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Première phrase dont l’ONNX reste bloqué dans le Worker ! '),
          async () => t1ErrorGate,
        ]);
      }
      if (reqIndex === 3) {
        // Tour 2 alors que l'ancien ONNX tourne toujours
        return makeControlledSseResponse([
          sseTextChunk('{"emotion":"joie","reply":"Deuxième tour pendant que l’ancien ONNX occupe encore le Worker ! '),
          sseTextChunk('Suite du deuxième tour."}'),
          sseStopChunk(),
        ]);
      }
      // Tour 3 après libération du Worker (multi-chunk contrôlé)
      return makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Troisième tour après libération complète du Worker ! '),
        async () => t3Gate,
      ]);
    },
  });

  await h.openCallAndReachListening();
  await h.triggerVoiceUserUtterance('Tour un maintenant !', 950);
  await h.advanceTime(40); // laisse phonemizeBatch(12ms) soumettre synthesizeFromPhonemeIds

  assert.equal(h.heldOnnxResolvers.length, 1);
  releaseT1Error(sseInlineErrorPayload(400, 'INVALID_ARGUMENT', 'Bad request'));
  await h.advanceTime(40);

  const trace1 = h.getTraces()[0];
  assert.equal(trace1.piper.speculativeStatus, 'invalidated');
  assert.equal(trace1.piper.speculativeOnnxInFlightAtInvalidation, true);
  assert.equal(h.getState().piper.speculativeOnnxPendingMsgIds.size, 1);

  // Fermer le panneau d'erreur et revenir en écoute pour lancer Tour 2 tant que le Worker bloque
  h.getEl('voice-error-retry-btn').click();
  await h.advanceTime(500);
  h.piperCallEvents.length = 0;

  await h.triggerVoiceUserUtterance('Tour deux maintenant !', 1000);
  await h.advanceTime(350);

  const specDuringBlocked = h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0);
  assert.equal(
    specDuringBlocked.length,
    0,
    'Interdiction de lancer un 2e seg0 spéculatif tant que speculativeOnnxPendingMsgIds > 0'
  );
  const trace2 = h.getTraces().find((t) => t.turnId === trace1.turnId + 1);
  assert.equal(trace2.piper.speculativeStatus, 'skipped');
  assert.equal(trace2.piper.speculativeInvalidatedReason, 'onnx_in_flight_guard');

  // Libérer l'ancien ONNX -> Worker répond -> Tour 3 sur le même harness/Worker peut de nouveau spéculer !
  holdOldSpecOnnx = false;
  h.heldOnnxResolvers[0].settle();
  await h.advanceTime(50);
  assert.equal(h.getState().piper.speculativeOnnxPendingMsgIds.size, 0);

  h.piperCallEvents.length = 0;
  await h.triggerVoiceUserUtterance('Tour trois maintenant !', 1000);
  await h.advanceTime(80);
  assert.equal(
    h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length >= 1,
    true,
    'Une fois le Worker libéré, le même Worker doit reprendre la spéculation seg0'
  );
  releaseT3(sseTextChunk('Tout va bien maintenant."} ') + sseStopChunk());
  await h.advanceTime(350);
  const trace3 = h.getTraces().find((t) => t.turnId === trace2.turnId + 1);
  assert.equal(trace3.piper.speculativeConsumed, true);
});

test('16. Préservation de state.speechRunId, cohérence stricte T0–T8, 11 champs speculative* et zéro fuite texte/PCM en RAM', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const h = createPhase7c3Harness({
    phonemizeDelayMs: 15,
    onnxDelayMs: 60,
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"tendresse","reply":"Ce message confidentiel secret reste en dehors du rapport. '),
        async () => gate,
      ]),
  });

  await h.openCallAndReachListening();
  const speechRunIdBefore = h.getState().speechRunId;

  await h.triggerVoiceUserUtterance('Parle-moi doucement', 1350);
  await h.advanceTime(120);

  // L'invalidation d'un runId spéculatif ne doit JAMAIS incrémenter ni corrompre state.speechRunId
  h.inspect('window.__testHooks.invalidateSpeculativePiper("test_preserve_speech_run_id")');
  assert.equal(h.getState().speechRunId, speechRunIdBefore);

  releaseTail(sseTextChunk('Et voici la deuxième phrase secrète."} ') + sseStopChunk());
  await h.advanceTime(350);

  // Maintenant tester un tour complet consommé et vérifier T4<=T5a<=T5b<=T6a<=T6b<=T7<=T8
  let release2 = null;
  const gate2 = new Promise((r) => {
    release2 = r;
  });
  const h2 = createPhase7c3Harness({
    phonemizeDelayMs: 15,
    onnxDelayMs: 60,
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Phrase secrète confidentielle pour le tour complet ! '),
        async () => gate2,
      ]),
  });
  await h2.openCallAndReachListening();
  await h2.triggerVoiceUserUtterance('Tour deux cohérent', 1350);
  await h2.advanceTime(120);
  release2(sseTextChunk('Deuxième phrase toute aussi secrète."} ') + sseStopChunk());
  await h2.advanceTime(350);

  const trace = h2.getTraces()[0];
  const m = trace.milestones;
  const d = trace.durations;
  assert.ok(m.t4PerfMs <= m.t5aPerfMs);
  assert.ok(m.t5aPerfMs <= m.t5bPerfMs);
  assert.ok(m.t5bPerfMs <= m.t6aPerfMs);
  assert.ok(m.t6aPerfMs <= m.t6bPerfMs);
  assert.ok(m.t6bPerfMs <= m.t7PerfMs);
  assert.ok(m.t7PerfMs <= m.t8PerfMs);
  for (const key of ['t5aMinusT4Ms', 't5bMinusT5aMs', 't6aMinusT5bMs', 't6bMinusT6aMs', 't7MinusT6bMs', 't8MinusT7Ms']) {
    assert.ok(typeof d[key] === 'number' && d[key] >= 0, `${key} doit être >= 0`);
  }

  const requiredFields = [
    'speculativeStatus',
    'speculativeStartMs',
    'speculativePhonemizeMs',
    'speculativeOnnxMs',
    'speculativeReadyMs',
    'speculativeConsumed',
    'speculativeInvalidatedReason',
    'speculativeOnnxInFlightAtInvalidation',
    'speculativeSavedMs',
    'speculativeTurnId',
    'speculativeAttemptSeq',
  ];
  for (const f of requiredFields) {
    assert.equal(Object.prototype.hasOwnProperty.call(trace.piper, f), true, `Champ manquant: ${f}`);
  }
  const serializedTrace = JSON.stringify(trace);
  assert.equal(serializedTrace.includes('confidentielle'), false);
  assert.equal(serializedTrace.includes('secrète'), false);
  const report = h2.getVoiceDelayReport();
  assert.ok(report.includes('spéculation seg0: status=consumed'));
  assert.equal(report.includes('confidentielle'), false);
});

test('17. Moteur navigateur ou Worker non prêt : aucune spéculation, fonctionnement normal intact', async () => {
  let releaseTail = null;
  const gate = new Promise((r) => {
    releaseTail = r;
  });

  const hBrowser = createPhase7c3Harness({
    voiceEngine: 'browser',
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Avec le moteur navigateur je fonctionne aussi sans Piper ! '),
        async () => gate,
      ]),
  });

  await hBrowser.openCallAndReachListening();
  hBrowser.piperCallEvents.length = 0;

  await hBrowser.triggerVoiceUserUtterance('Parle via navigateur', 1350);
  await hBrowser.advanceTime(80);
  assert.equal(hBrowser.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
  releaseTail(sseTextChunk('Et tout reste parfaitement fluide."} ') + sseStopChunk());
  await hBrowser.advanceTime(300);
  assert.ok(hBrowser.browserSpokenTexts.length >= 1);
  assert.equal(hBrowser.getTraces()[0].piper.speculativeStatus, 'skipped');
  assert.equal(hBrowser.getTraces()[0].piper.speculativeInvalidatedReason, 'browser_engine');

  // Worker non prêt (loadedVoiceId !== activeVoiceId ou workerReady=false)
  let release2 = null;
  const gate2 = new Promise((r) => {
    release2 = r;
  });
  const hNotReady = createPhase7c3Harness({
    onChatFetch: () =>
      makeControlledSseResponse([
        sseTextChunk('{"emotion":"joie","reply":"Quand le Worker change de voix aucune spéculation ne démarre ! '),
        async () => gate2,
      ]),
  });
  await hNotReady.openCallAndReachListening();
  hNotReady.inspect('window.__testHooks.state.piper.workerReady = false');
  hNotReady.piperCallEvents.length = 0;

  await hNotReady.triggerVoiceUserUtterance('Worker pas prêt', 1350);
  await hNotReady.advanceTime(80);
  assert.equal(hNotReady.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
  release2(sseTextChunk('Mais la suite normale récupère."} ') + sseStopChunk());
  await hNotReady.advanceTime(300);
  assert.equal(hNotReady.getTraces()[0].piper.speculativeInvalidatedReason, 'worker_not_ready');
});

test('18. Appelant non vocal (SMS et greeting initial REST) : aucune spéculation déclenchée', async () => {
  const h = createPhase7c3Harness({
    greetingText: 'Allô ? Je suis tellement heureuse de t’entendre ce matin ! Comment vas-tu ?',
    onChatFetch: ({ url }) => {
      assert.equal(url.includes(':generateContent'), true);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      emotion: 'joie',
                      reply: 'Coucou par SMS ! Je voulais te souhaiter une très belle journée !',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    },
  });

  await h.initPiperAndFlush();
  h.piperCallEvents.length = 0;

  // Envoi SMS classique
  const smsP = h.callProcessTurn('Coucou par SMS !', { voiceMode: false });
  await h.advanceTime(250);
  await smsP;
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);

  // Ouverture d'appel + greeting initial "Allô ?"
  await h.openCallAndReachListening();
  assert.equal(h.piperCallEvents.filter((e) => e.payload && e.payload.runId < 0).length, 0);
});
