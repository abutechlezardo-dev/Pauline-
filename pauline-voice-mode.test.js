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
    toArray: () => Array.from(set),
  };
}

function makeMockElement(id, initialClasses = [], attrs = {}) {
  const attributes = { ...attrs };
  const listeners = {};
  const classList = makeClassList(initialClasses);
  return {
    id,
    classList,
    dataset: { ...(attrs.dataset || {}) },
    style: {},
    textContent: '',
    title: '',
    alt: '',
    complete: true,
    _src: attrs.src || '',
    get src() {
      return this._src;
    },
    set src(val) {
      this._src = val;
      attributes.src = val;
    },
    getAttribute(name) {
      if (name === 'src') return this._src || null;
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
    setAttribute(name, val) {
      attributes[name] = String(val);
    },
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    click() {
      (listeners.click || []).forEach((fn) => fn({ preventDefault: () => {} }));
    },
    focus() {},
  };
}

function loadVoiceModeHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const voiceCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');

  const elements = {
    'voice-mode-btn': makeMockElement('voice-mode-btn'),
    'voice-mode-overlay': makeMockElement('voice-mode-overlay', ['voice-mode-overlay', 'hidden'], {
      'aria-hidden': 'true',
      dataset: { phase: 'inactive' },
    }),
    'voice-portrait-a': makeMockElement('voice-portrait-a', ['voice-portrait-img', 'active'], {
      src: 'assets/emotions/neutre.jpg',
      dataset: { emotion: 'neutre' },
    }),
    'voice-portrait-b': makeMockElement('voice-portrait-b', ['voice-portrait-img'], {
      src: 'assets/emotions/neutre.jpg',
      dataset: { emotion: 'neutre' },
    }),
    'voice-state-label': makeMockElement('voice-state-label'),
    'voice-mic-toggle-btn': makeMockElement('voice-mic-toggle-btn', ['voice-mic-btn'], {
      'aria-pressed': 'false',
    }),
    'voice-mic-icon-on': makeMockElement('voice-mic-icon-on'),
    'voice-mic-icon-off': makeMockElement('voice-mic-icon-off', ['hidden']),
    'voice-error-box': makeMockElement('voice-error-box', ['hidden']),
    'voice-error-text': makeMockElement('voice-error-text'),
    'voice-error-retry-btn': makeMockElement('voice-error-retry-btn'),
    'voice-error-settings-btn': makeMockElement('voice-error-settings-btn', ['hidden']),
    'voice-error-exit-btn': makeMockElement('voice-error-exit-btn'),
    'voice-hangup-btn': makeMockElement('voice-hangup-btn'),
  };

  const recInstances = [];
  class MockRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.aborted = false;
      this.stopped = false;
      recInstances.push(this);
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

  const documentObj = {
    body: { classList: makeClassList() },
    getElementById: (id) => elements[id] || null,
    addEventListener: () => {},
  };

  const windowObj = {
    SpeechRecognition: MockRecognition,
    location: { protocol: 'https:' },
  };

  const navigatorObj = {
    onLine: true,
    permissions: options.permissionsState
      ? {
          query: async () => ({ state: options.permissionsState }),
        }
      : undefined,
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
    Image: function MockImage() {
      return { src: '' };
    },
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
  });

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(voiceCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });

  return {
    PaulineContext: windowObj.PaulineContext,
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    elements,
    recInstances,
    documentObj,
    MockRecognition,
  };
}

function flushMicrotasks(ms = 40) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('No audio cue ("tulut"), no central orb, and no user transcript UI remain in voice mode', () => {
  const html = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(PWA_DIR, 'styles.css'), 'utf8');
  const voiceJs = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  // Zero JS beep / oscillator / chime anywhere in PWA JS
  assert.equal(appJs.includes('createOscillator'), false, 'app.js must not use createOscillator');
  assert.equal(voiceJs.includes('createOscillator'), false, 'pauline-voice-mode.js must not use createOscillator');
  const appAudioMatches = appJs.match(/new\s+Audio\s*\([^)]*\)/gi) || [];
  assert.deepEqual(appAudioMatches, ['new Audio(objectUrl)'], 'app.js may only construct Audio(objectUrl) for PCM WAV playback');
  assert.equal(/new\s+Audio\s*\(/i.test(voiceJs), false, 'pauline-voice-mode.js must not create Audio() chime effects');

  // Orb & transcript removed cleanly
  assert.equal(html.includes('voice-orb-stage'), false);
  assert.equal(html.includes('voice-orb-btn'), false);
  assert.equal(html.includes('voice-orb-canvas'), false);
  assert.equal(html.includes('voice-transcript-hint'), false);
  assert.equal(html.includes('voice-portrait-vignette'), false);

  assert.equal(voiceJs.includes('createVoiceOrbRenderer'), false);
  assert.equal(voiceJs.includes('getOrbMetrics'), false);
  assert.equal(voiceJs.includes('transcriptHint'), false);

  assert.equal(css.includes('.voice-orb-'), false);
  assert.equal(css.includes('.voice-transcript-hint'), false);

  // Fullscreen edge-to-edge portrait & bottom controls present
  assert.ok(html.includes('id="voice-mic-toggle-btn"'));
  assert.ok(html.includes('id="voice-hangup-btn"'));
  assert.ok(css.includes('.voice-portrait-stage') && css.includes('border-radius: 0;'));
  assert.ok(css.includes('object-fit: cover;') && css.includes('object-position: 50% 22%;'));
});

test('PaulineContext builds contextual spontaneous Allô greeting payload without altering history', () => {
  const { PaulineContext } = loadVoiceModeHarness();
  const sampleMessages = [
    {
      sender: 'user',
      text: 'Coucou mon cœur, je rentre du travail.',
      createdAtMs: Date.now() - 2 * 3600 * 1000,
    },
    {
      sender: 'pauline',
      text: 'Repose-toi bien ce soir !',
      emotion: 'tendresse',
      createdAtMs: Date.now() - 1.9 * 3600 * 1000,
    },
  ];
  const snapshotBefore = JSON.stringify(sampleMessages);

  const payload = PaulineContext.buildPaulineVoiceGreetingPayload({
    userName: 'Marc',
    messages: sampleMessages,
    memories: [{ id: 'm1', title: 'Balade Loire', detail: 'Aime marcher le long de la Loire' }],
    events: [],
    weather: null,
    memoryUsage: {},
    now: new Date(),
  });

  assert.equal(JSON.stringify(sampleMessages), snapshotBefore, 'messages array must never be mutated');
  assert.ok(payload.systemInstruction.includes('OUVERTURE SPONTANÉE D’APPEL TÉLÉPHONIQUE'));
  assert.ok(payload.systemInstruction.includes('Allô ?'));
  assert.ok(payload.systemInstruction.includes('Expression affichée sur ton dernier message : tendresse'));
  assert.ok(Array.isArray(payload.contents) && payload.contents.length >= 2);
  const lastTurnText = payload.contents[payload.contents.length - 1].parts[0].text;
  assert.ok(lastTurnText.includes('Allô ?'));

  // ensureAlloGreetingPrefix preserves natural Allô variations and repairs omissions
  assert.equal(PaulineContext.ensureAlloGreetingPrefix('Allô ? Coucou mon cœur !'), 'Allô ? Coucou mon cœur !');
  assert.equal(PaulineContext.ensureAlloGreetingPrefix('Allo mon amour ?'), 'Allo mon amour ?');
  assert.equal(PaulineContext.ensureAlloGreetingPrefix('Coucou mon cœur !'), 'Allô ? Coucou mon cœur !');
});

test('Call waits for Piper readiness, greets once with Allô ?, ignores self-audio, and resumes listening cleanly', async () => {
  const h = loadVoiceModeHarness();
  let resolveReady;
  let greetingFetchCount = 0;
  let commitCount = 0;
  let spokenTexts = [];
  let recCountDuringGreetingSpeak = -1;

  h.PaulineVoiceMode.init({
    isOnline: () => true,
    hasApiKey: () => true,
    isTurnBusy: () => false,
    unlockAudio: () => {},
    getCurrentEmotion: () => 'neutre',
    getEmotionPhoto: (emotion) => `assets/emotions/${emotion}.jpg`,
    ensureVoiceReady: () =>
      new Promise((resolve) => {
        resolveReady = () => resolve({ ready: true, engine: 'piper' });
      }),
    fetchVoiceGreeting: async () => {
      greetingFetchCount += 1;
      return {
        reply: 'Allô ? Coucou mon cœur, je pensais à toi !',
        emotion: 'joie',
      };
    },
    commitVoiceGreeting: () => {
      commitCount += 1;
    },
    sendVoiceTurn: async () => ({
      reply: 'Bien reçu !',
      emotion: 'amour',
    }),
    speakReply: async (text) => {
      spokenTexts.push(text);
      if (spokenTexts.length === 1) {
        recCountDuringGreetingSpeak = h.recInstances.length;
      }
    },
    stopSpeaking: () => {},
    isSpeaking: () => false,
    getSpeechRecognitionCtor: () => h.MockRecognition,
  });

  assert.equal(h.PaulineVoiceMode.open(), true);
  await flushMicrotasks(10);

  // While Piper is not ready yet: greeting must NOT play yet, SpeechRecognition must NOT start yet
  assert.equal(h.PaulineVoiceMode.getState().phase, 'connecting');
  assert.equal(spokenTexts.length, 0, 'Must wait for Piper readiness before speaking Allô ?');
  assert.equal(h.recInstances.length, 0, 'SpeechRecognition must not run before greeting completes');

  // Now Piper signals ready
  resolveReady();
  await flushMicrotasks(120);

  assert.equal(greetingFetchCount, 1);
  assert.equal(commitCount, 1);
  assert.equal(spokenTexts.length, 1);
  assert.ok(spokenTexts[0].startsWith('Allô ?'));
  assert.equal(recCountDuringGreetingSpeak, 0, 'SpeechRecognition must not listen to Pauline own Allô ?');
  assert.equal(h.PaulineVoiceMode.getState().hasGreetedThisCall, true);
  assert.equal(h.PaulineVoiceMode.getState().phase, 'listening');
  assert.equal(h.PaulineVoiceMode.getState().currentEmotion, 'joie');
  assert.equal(h.elements['voice-portrait-b'].dataset.emotion, 'joie');
  assert.ok(h.elements['voice-portrait-b'].classList.contains('active'));
  assert.equal(h.recInstances.length, 1, 'Continuous listening resumes automatically after Allô ?');

  // Calling startInitialCallGreeting again or running a normal user turn MUST NOT replay greeting
  await h.PaulineVoiceMode.__testHooks.startInitialCallGreeting(h.PaulineVoiceMode.getState().sessionId);
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Coucou ma chérie');
  await flushMicrotasks(30);

  assert.equal(greetingFetchCount, 1, 'Greeting must trigger strictly once per call');
  assert.equal(spokenTexts.length, 2);
  assert.equal(spokenTexts[1], 'Bien reçu !');
  assert.equal(h.PaulineVoiceMode.getState().currentEmotion, 'amour');

  h.PaulineVoiceMode.close();
  assert.equal(h.PaulineVoiceMode.getState().phase, 'inactive');
  assert.equal(h.PaulineVoiceMode.getState().hasGreetedThisCall, false);
});

test('Mic mute/unmute pauses and resumes SpeechRecognition without replaying greeting', async () => {
  const h = loadVoiceModeHarness();
  let greetingCount = 0;

  h.PaulineVoiceMode.init({
    isOnline: () => true,
    hasApiKey: () => true,
    isTurnBusy: () => false,
    unlockAudio: () => {},
    getCurrentEmotion: () => 'neutre',
    getEmotionPhoto: (emotion) => `assets/emotions/${emotion}.jpg`,
    ensureVoiceReady: async () => ({ ready: true }),
    fetchVoiceGreeting: async () => {
      greetingCount += 1;
      return { reply: 'Allô ?', emotion: 'neutre' };
    },
    speakReply: async () => {},
    stopSpeaking: () => {},
    getSpeechRecognitionCtor: () => h.MockRecognition,
  });

  h.PaulineVoiceMode.open();
  await flushMicrotasks(120);
  assert.equal(h.recInstances.length, 1);
  assert.equal(h.PaulineVoiceMode.getState().isMicMuted, false);

  // Mute mic
  const muted = h.PaulineVoiceMode.toggleMicMute();
  assert.equal(muted, true);
  assert.equal(h.recInstances[0].aborted, true);
  assert.equal(h.elements['voice-mic-toggle-btn'].getAttribute('aria-pressed'), 'true');
  assert.equal(h.elements['voice-state-label'].textContent, 'Micro coupé');

  // Unmute mic
  const unmuted = h.PaulineVoiceMode.toggleMicMute();
  assert.equal(unmuted, false);
  assert.equal(h.recInstances.length, 2);
  assert.equal(greetingCount, 1, 'Unmuting must never replay Allô ?');
  assert.equal(h.elements['voice-state-label'].textContent, 'À ton écoute');

  h.PaulineVoiceMode.close();
});

test('No fake call or greeting if call initialization fails or user hangs up during connecting', async () => {
  // 1) Microphone permission denied -> error, no greeting spoken
  const deniedHarness = loadVoiceModeHarness({ permissionsState: 'denied' });
  let spokenCount = 0;
  deniedHarness.PaulineVoiceMode.init({
    isOnline: () => true,
    hasApiKey: () => true,
    isTurnBusy: () => false,
    unlockAudio: () => {},
    ensureVoiceReady: async () => ({ ready: true }),
    fetchVoiceGreeting: async () => ({ reply: 'Allô ?', emotion: 'neutre' }),
    speakReply: async () => {
      spokenCount += 1;
    },
    stopSpeaking: () => {},
    getSpeechRecognitionCtor: () => deniedHarness.MockRecognition,
  });

  deniedHarness.PaulineVoiceMode.open();
  await flushMicrotasks(40);
  assert.equal(deniedHarness.PaulineVoiceMode.getState().phase, 'error');
  assert.equal(spokenCount, 0);
  assert.equal(deniedHarness.recInstances.length, 0);

  // 2) Hangup during pending Piper/Gemini init -> aborted cleanly, never commits or speaks
  const abortHarness = loadVoiceModeHarness();
  let spokenAfterAbort = 0;
  let commitAfterAbort = 0;
  let resolveSlowReady;

  abortHarness.PaulineVoiceMode.init({
    isOnline: () => true,
    hasApiKey: () => true,
    isTurnBusy: () => false,
    unlockAudio: () => {},
    ensureVoiceReady: () =>
      new Promise((resolve) => {
        resolveSlowReady = () => resolve({ ready: true });
      }),
    fetchVoiceGreeting: async () => ({ reply: 'Allô ?', emotion: 'neutre' }),
    commitVoiceGreeting: () => {
      commitAfterAbort += 1;
    },
    speakReply: async () => {
      spokenAfterAbort += 1;
    },
    stopSpeaking: () => {},
    getSpeechRecognitionCtor: () => abortHarness.MockRecognition,
  });

  abortHarness.PaulineVoiceMode.open();
  await flushMicrotasks(10);
  abortHarness.PaulineVoiceMode.close();
  resolveSlowReady();
  await flushMicrotasks(40);

  assert.equal(abortHarness.PaulineVoiceMode.getState().phase, 'inactive');
  assert.equal(commitAfterAbort, 0, 'Must not commit greeting after user hung up');
  assert.equal(spokenAfterAbort, 0, 'Must not speak greeting after user hung up');
});

test('SMS mode and Piper streaming architecture remain intact in app.js', () => {
  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSource.includes('const PIPER_LOOKAHEAD_CHUNKS = 4;'));
  assert.ok(appSource.includes('function createPiperAudioQueue('));
  assert.ok(appSource.includes('async function sendMessage(rawText)'));
  assert.ok(appSource.includes('voiceMode: false'));
});

test('Voice call turns keep active call channel priority and never suggest calling later (with PaulineLife loaded)', () => {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const windowObj = {};
  const ctx = vm.createContext({
    window: windowObj,
    Intl,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    console,
  });
  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });

  const pc = windowObj.PaulineContext;
  const pl = windowObj.PaulineLife;
  const t0 = new Date(pc.parisDateTimeToEpochMs('2026-12-03', '16:00'));
  const life = pl.syncLifeState(pl.createEmptyLifeState(t0), { now: t0 }).lifeState;

  const history = [
    { id: 'u1', sender: 'user', text: 'Coucou mon cœur', channel: 'sms', createdAtMs: t0.getTime() - 120000 },
    { id: 'p1', sender: 'pauline', text: 'Coucou mon amour !', emotion: 'joie', channel: 'sms', createdAtMs: t0.getTime() - 110000 },
    { id: 'g1', sender: 'pauline', text: 'Allô ? Coucou mon cœur !', emotion: 'joie', channel: 'voice', isVoiceGreeting: true, createdAtMs: t0.getTime() - 60000 },
    { id: 'u2', sender: 'user', text: 'Je te raconte ma journée.', channel: 'voice', createdAtMs: t0.getTime() - 40000 },
    { id: 'p2', sender: 'pauline', text: 'Vas-y je t’écoute !', emotion: 'tendresse', channel: 'voice', createdAtMs: t0.getTime() - 30000 },
  ];

  const voicePayload = pc.buildPaulineGeminiPayload({
    userMessage: 'Il s’est passé un truc fou au boulot.',
    userName: 'Marc',
    messages: history,
    memories: [],
    events: [],
    paulineLife: life,
    now: t0,
    voiceMode: true,
  });

  assert.match(voicePayload.systemInstruction, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : APPEL VOCAL EN DIRECT/);
  assert.match(voicePayload.systemInstruction, /INTERDICTION ABSOLUE : Ne propose JAMAIS/);
  assert.doesNotMatch(voicePayload.systemInstruction, /tu peux m’appeler si tu veux/);
  assert.match(voicePayload.contents[voicePayload.contents.length - 1].parts[0].text, /APPEL VOCAL EN DIRECT/);

  const smsPayload = pc.buildPaulineGeminiPayload({
    userMessage: 'Merci mon cœur, à tout à l’heure !',
    userName: 'Marc',
    messages: history,
    memories: [],
    events: [],
    paulineLife: life,
    now: new Date(t0.getTime() + 60000),
    voiceMode: false,
  });

  assert.match(smsPayload.systemInstruction, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : MESSAGERIE ÉCRITE \(SMS\)/);
  assert.match(smsPayload.systemInstruction, /tu peux m’appeler si tu veux/);
  assert.match(smsPayload.contents[smsPayload.contents.length - 1].parts[0].text, /· SMS\]/);
});
