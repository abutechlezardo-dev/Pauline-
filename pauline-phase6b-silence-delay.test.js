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
    focus() {},
  };
}

function makeSpeechResultEvent(items) {
  const results = items.map((item) => {
    const slot = [{ transcript: item.transcript }];
    if (Object.prototype.hasOwnProperty.call(item, 'isFinal')) {
      slot.isFinal = item.isFinal;
    }
    return slot;
  });
  return {
    resultIndex: 0,
    results,
  };
}

function createPhase6bHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const voiceCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');

  let virtualNowMs = 1_765_000_000_000;
  let timerSeq = 1;
  const timers = new Map();
  const scheduledSilenceDelays = [];

  class MockDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(virtualNowMs);
      else super(...args);
    }
    static now() {
      return virtualNowMs;
    }
  }

  function vSetTimeout(fn, delay = 0, ...args) {
    const id = timerSeq++;
    const cleanDelay = Math.max(0, Number(delay) || 0);
    timers.set(id, {
      id,
      type: 'timeout',
      fn,
      args,
      runAt: virtualNowMs + cleanDelay,
      delayMs: cleanDelay,
    });
    return id;
  }

  function vClearTimeout(id) {
    timers.delete(id);
  }

  function vSetInterval(fn, delay = 0, ...args) {
    const id = timerSeq++;
    const interval = Math.max(1, Number(delay) || 1);
    timers.set(id, {
      id,
      type: 'interval',
      fn,
      args,
      interval,
      runAt: virtualNowMs + interval,
    });
    return id;
  }

  function vClearInterval(id) {
    timers.delete(id);
  }

  async function flushMicrotasks(rounds = 6) {
    for (let i = 0; i < rounds; i += 1) {
      await Promise.resolve();
    }
  }

  async function advanceTime(ms) {
    const targetMs = virtualNowMs + Math.max(0, Number(ms) || 0);
    await flushMicrotasks(4);
    while (true) {
      let earliest = null;
      for (const t of timers.values()) {
        if (t.runAt <= targetMs) {
          if (!earliest || t.runAt < earliest.runAt || (t.runAt === earliest.runAt && t.id < earliest.id)) {
            earliest = t;
          }
        }
      }
      if (!earliest) break;
      virtualNowMs = Math.max(virtualNowMs, earliest.runAt);
      if (earliest.type === 'interval') {
        earliest.runAt = virtualNowMs + earliest.interval;
      } else {
        timers.delete(earliest.id);
      }
      if (typeof earliest.fn === 'function') {
        earliest.fn(...earliest.args);
      }
      await flushMicrotasks(6);
    }
    virtualNowMs = Math.max(virtualNowMs, targetMs);
    await flushMicrotasks(4);
  }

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
      this.onspeechstart = null;
      this.onspeechend = null;
      this.onsoundstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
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

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: { onLine: true },
    Image: function MockImage() {
      return { src: '' };
    },
    AbortController,
    Date: MockDate,
    setTimeout: vSetTimeout,
    clearTimeout: vClearTimeout,
    setInterval: vSetInterval,
    clearInterval: vClearInterval,
    console,
  });

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(voiceCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });

  const sentTurns = [];
  let isSpeakingActive = false;

  windowObj.PaulineVoiceMode.init({
    isOnline: () => true,
    hasApiKey: () => true,
    isTurnBusy: () => false,
    unlockAudio: () => {},
    getCurrentEmotion: () => 'neutre',
    getEmotionPhoto: (emotion) => `assets/emotions/${emotion}.jpg`,
    ensureVoiceReady: async () => ({ ready: true }),
    fetchVoiceGreeting: async () => ({
      reply: options.greetingText || 'Allô ? Je t’écoute.',
      emotion: 'joie',
    }),
    speakReply: async (text) => {
      isSpeakingActive = true;
      await advanceTime(Number(options.speakDurationMs ?? 300));
      isSpeakingActive = false;
    },
    stopSpeaking: () => {
      isSpeakingActive = false;
    },
    isSpeaking: () => isSpeakingActive,
    sendVoiceTurn: async (text) => {
      sentTurns.push({
        text,
        sentAtMs: virtualNowMs,
      });
      return {
        reply: options.turnReplyText || 'Oui, bien reçu !',
        emotion: 'tendresse',
      };
    },
    getSpeechRecognitionCtor: () => MockRecognition,
  });

  async function openAndReachListening() {
    assert.equal(windowObj.PaulineVoiceMode.open(), true);
    for (let i = 0; i < 40 && windowObj.PaulineVoiceMode.getState().phase !== 'listening'; i += 1) {
      await advanceTime(20);
    }
    assert.equal(windowObj.PaulineVoiceMode.getState().phase, 'listening');
    for (let i = 0; i < 20 && recInstances.length < 1; i += 1) {
      await advanceTime(20);
    }
    assert.ok(recInstances.length >= 1);
    // Laisser expirer echoGuardUntilMs (1200ms) pour des tours utilisateur propres
    await advanceTime(1300);
    scheduledSilenceDelays.length = 0;
  }

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    recInstances,
    getCurrentRec: () => recInstances[recInstances.length - 1],
    sentTurns,
    advanceTime,
    openAndReachListening,
    getNowMs: () => virtualNowMs,
    getPendingTimerCount: () => timers.size,
  };
}

test('1. Règles computeSilenceDelayMs() : final vs provisoire vs incertain', () => {
  const h = createPhase6bHarness();
  const calc = h.PaulineVoiceMode.__testHooks.computeSilenceDelayMs;

  // Résultat final avec ponctuation terminale (. ! ?) : 950 ms
  assert.equal(calc('D’accord.', { isFinal: true }), 950);
  assert.equal(calc('Super !', { isFinal: true }), 950);
  assert.equal(calc('Tu viens ?', { isFinal: true }), 950);
  assert.equal(calc('Je suis rentré tôt ce soir.', { isFinal: true }), 950);

  // Résultat final >= 8 mots sans ponctuation ni hésitation : 1150 ms
  assert.equal(calc('Je suis vraiment content de rentrer tôt ce soir', { isFinal: true }), 1150);
  assert.equal(calc('Il fait très beau aujourd’hui sur les bords de Loire', { isFinal: true }), 1150);

  // Résultat final de 3 à 7 mots sans ponctuation ni hésitation : 1300 ms
  assert.equal(calc('Je rentre ce soir', { isFinal: true }), 1300);
  assert.equal(calc('Je suis arrivé à la maison maintenant', { isFinal: true }), 1300); // 7 mots

  // Résultat final 1 ou 2 mots sans ponctuation : 2050 ms
  assert.equal(calc('Oui', { isFinal: true }), 2050);
  assert.equal(calc('Merci beaucoup', { isFinal: true }), 2050);

  // Résultat provisoire uniquement : >= 1650 ms (jamais 950 / 1150 / 1300)
  assert.equal(calc('D’accord.', { isFinal: false }), 1650);
  assert.equal(calc('Je suis vraiment content de rentrer tôt ce soir', { isFinal: false }), 1650);
  assert.equal(calc('Je rentre ce soir', { isFinal: false }), 1650);
  assert.equal(calc('Oui', { isFinal: false }), 2050);
  assert.equal(calc('Je pensais euh', { isFinal: false }), 2250);

  // Hésitations, virgule, points de suspension, marqueurs de continuité : 2250 ms
  assert.equal(calc('Je voulais te dire euh', { isFinal: true }), 2250);
  assert.equal(calc('Euh je sais pas encore', { isFinal: true }), 2250);
  assert.equal(calc('Euh.', { isFinal: true }), 2250);
  assert.equal(calc('Je voulais te dire,', { isFinal: true }), 2250);
  assert.equal(calc('Peut-être...', { isFinal: true }), 2250);
  assert.equal(calc('Oui…', { isFinal: true }), 2250);
  assert.equal(calc('Je rentre parce que', { isFinal: true }), 2250);
  assert.equal(calc('Et du coup', { isFinal: true }), 2250);
  assert.equal(calc('Bonjour et', { isFinal: true }), 2250);

  // Statut isFinal incertain (null/undefined/omis) : conserve le délai prudent actuel
  assert.equal(calc('D’accord.'), 1250);
  assert.equal(calc('Je suis vraiment content de rentrer tôt ce soir'), 1650);
  assert.equal(calc('Je rentre ce soir'), 1650);
  assert.equal(calc('Oui'), 2050);
  assert.equal(calc('Bonjour et'), 2250);
  assert.equal(calc(''), 1800);
});

test('2. Phrase courte avec ponctuation terminale (isFinal=true) envoie exactement à 950 ms', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  const tResult = h.getNowMs();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'D’accord !', isFinal: true }]));

  assert.equal(h.PaulineVoiceMode.getState().lastAcceptedResultIsFinal, true);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);

  await h.advanceTime(949);
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].text, 'D’accord !');
  assert.equal(h.sentTurns[0].sentAtMs - tResult, 950);

  h.PaulineVoiceMode.close();
});

test('3. Phrase longue >= 8 mots avec résultat final sans ponctuation ni hésitation envoie à 1150 ms', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  const tResult = h.getNowMs();
  rec.onspeechstart();
  rec.onresult(
    makeSpeechResultEvent([{ transcript: 'Je suis rentré du travail plus tôt aujourd’hui', isFinal: true }])
  );

  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1150);

  await h.advanceTime(1149);
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].sentAtMs - tResult, 1150);

  h.PaulineVoiceMode.close();
});

test('4. Phrase de 3 à 7 mots sans ponctuation ni hésitation (isFinal=true) envoie à 1300 ms', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  const tResult = h.getNowMs();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je rentre à la maison', isFinal: true }]));

  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1300);

  await h.advanceTime(1299);
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].sentAtMs - tResult, 1300);

  h.PaulineVoiceMode.close();
});

test('5. Résultat provisoire uniquement (y compris mixte final+interim) conserve au minimum 1650 ms', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  const t1 = h.getNowMs();
  rec.onspeechstart();
  // Même si le texte provisoire contient 9 mots et un point, isFinal=false interdit 950/1150 ms
  rec.onresult(
    makeSpeechResultEvent([
      { transcript: 'Je suis vraiment content de rentrer très tôt ce soir.', isFinal: false },
    ])
  );

  assert.equal(h.PaulineVoiceMode.getState().lastAcceptedResultIsFinal, false);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1650);

  await h.advanceTime(1150);
  assert.equal(h.sentTurns.length, 0, 'Ne doit pas partir à 950 ou 1150 ms sur du provisoire');

  await h.advanceTime(499);
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].sentAtMs - t1, 1650);

  // Attendre retour en écoute pour tester un tableau mixte [slot0 isFinal:true, slot1 isFinal:false]
  await h.advanceTime(2000);
  const rec2 = h.getCurrentRec();
  rec2.onspeechstart();
  rec2.onresult(
    makeSpeechResultEvent([
      { transcript: 'Oui.', isFinal: true },
      { transcript: 'je suis en train de finir', isFinal: false },
    ])
  );
  assert.equal(h.PaulineVoiceMode.getState().lastAcceptedResultIsFinal, false);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1650);

  h.PaulineVoiceMode.close();
});

test('6. Hésitation avec « euh » et virgule suivie d’une pause conservent 2250 ms', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec1 = h.getCurrentRec();
  const tEuh = h.getNowMs();
  rec1.onspeechstart();
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Euh je sais pas trop', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 2250);

  await h.advanceTime(2249);
  assert.equal(h.sentTurns.length, 0);
  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].sentAtMs - tEuh, 2250);

  await h.advanceTime(2000);
  const rec2 = h.getCurrentRec();
  const tComma = h.getNowMs();
  rec2.onspeechstart();
  rec2.onresult(makeSpeechResultEvent([{ transcript: 'Je voulais te dire,', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 2250);

  await h.advanceTime(2249);
  assert.equal(h.sentTurns.length, 1);
  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 2);
  assert.equal(h.sentTurns[1].sentAtMs - tComma, 2250);

  h.PaulineVoiceMode.close();
});

test('7. Reprise de parole (onspeechstart) pendant le délai annule le déclenchement imminent', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'J’arrive.', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);

  // À 700 ms, l'utilisateur reprend la parole -> onspeechstart doit annuler le timer de 950 ms
  await h.advanceTime(700);
  rec.onspeechstart();
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);

  // Dépasser largement 950 ms -> aucun envoi ne doit se déclencher
  await h.advanceTime(600);
  assert.equal(h.sentTurns.length, 0);

  // L'utilisateur termine sa phrase -> nouveau calcul propre
  const tSecond = h.getNowMs();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'J’arrive dans dix minutes.', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);
  await h.advanceTime(950);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].text, 'J’arrive dans dix minutes.');
  assert.equal(h.sentTurns[0].sentAtMs - tSecond, 950);

  h.PaulineVoiceMode.close();
});

test('8. Nouveau résultat final remplaçant un résultat provisoire annule et recalcule le délai', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que', isFinal: false }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1650);

  // À 600 ms (bien avant 1650 ms), le résultat final avec ponctuation arrive
  await h.advanceTime(600);
  const tFinal = h.getNowMs();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Je pense que oui.', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastAcceptedResultIsFinal, true);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);

  await h.advanceTime(949);
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(1);
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].text, 'Je pense que oui.');
  assert.equal(h.sentTurns[0].sentAtMs - tFinal, 950);

  // Vérifier qu'aucun second envoi retardé (à 1650ms du 1er event) n'arrive
  await h.advanceTime(2000);
  assert.equal(h.sentTurns.length, 1);

  h.PaulineVoiceMode.close();
});

test('9. Double événement onresult : recalcul propre et zéro double envoi', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'C’est parfait.', isFinal: true }]));
  await h.advanceTime(400);
  const tSecond = h.getNowMs();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'C’est parfait !', isFinal: true }]));

  await h.advanceTime(600); // tSecond + 600 (tFirst + 1000) : le 1er timer à 950ms doit avoir été annulé !
  assert.equal(h.sentTurns.length, 0);

  await h.advanceTime(350); // tSecond + 950
  assert.equal(h.sentTurns.length, 1);
  assert.equal(h.sentTurns[0].text, 'C’est parfait !');
  assert.equal(h.sentTurns[0].sentAtMs - tSecond, 950);

  await h.advanceTime(2000);
  assert.equal(h.sentTurns.length, 1);

  h.PaulineVoiceMode.close();
});

test('10. Barge-in : conserve un délai prudent sur cleanSeed et isole la nouvelle reconnaissance', async () => {
  const h = createPhase6bHarness({ speakDurationMs: 800 });
  await h.openAndReachListening();

  const rec1 = h.getCurrentRec();
  rec1.onspeechstart();
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'Raconte.', isFinal: true }]));
  await h.advanceTime(950);
  assert.equal(h.PaulineVoiceMode.getState().phase, 'speaking');

  // Dépasser la fenêtre de 400 ms pendant que Pauline parle puis interrompre avec une phrase ponctuée
  await h.advanceTime(450);
  const recDuringSpeak = h.getCurrentRec();
  recDuringSpeak.onresult(makeSpeechResultEvent([{ transcript: 'Attends stop.', isFinal: true }]));

  // Barge-in doit repasser en listening et utiliser un délai prudent >= 1650 ms sur cleanSeed
  assert.equal(h.PaulineVoiceMode.getState().phase, 'listening');
  assert.ok(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs >= 1650);
  assert.equal(recDuringSpeak.aborted, true);

  await h.advanceTime(1200);
  assert.equal(h.sentTurns.length, 1, 'Le barge-in ne doit pas couper après 950 ms');

  await h.advanceTime(600);
  assert.equal(h.sentTurns.length, 2);
  assert.equal(h.sentTurns[1].text, 'Attends stop.');

  h.PaulineVoiceMode.close();
});

test('11. Sourdine pendant le délai annule le timer et empêche tout envoi ou fuite d’ancienne instance', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  const staleOnResult = rec.onresult;
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'À tout à l’heure.', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);

  await h.advanceTime(300);
  assert.equal(h.PaulineVoiceMode.toggleMicMute(), true);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);

  // Un appel sur une référence conservée ne doit pas re-programmer de timer pendant la sourdine
  if (typeof staleOnResult === 'function') {
    staleOnResult(makeSpeechResultEvent([{ transcript: 'Fantôme.', isFinal: true }]));
  }

  await h.advanceTime(3000);
  assert.equal(h.sentTurns.length, 0);

  h.PaulineVoiceMode.close();
});

test('12. Fermeture de l’appel pendant le délai annule le timer et empêche tout envoi', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec = h.getCurrentRec();
  rec.onspeechstart();
  rec.onresult(makeSpeechResultEvent([{ transcript: 'Bonne nuit !', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 950);

  await h.advanceTime(300);
  h.PaulineVoiceMode.close();
  assert.equal(h.PaulineVoiceMode.getState().phase, 'inactive');
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);

  await h.advanceTime(3000);
  assert.equal(h.sentTurns.length, 0);
});

test('13. Statut final incertain ou ancienne instance ne réduit pas le délai (conserve prudent)', async () => {
  const h = createPhase6bHarness();
  await h.openAndReachListening();

  const rec1 = h.getCurrentRec();
  const staleRec1OnResult = rec1.onresult;
  rec1.onspeechstart();
  // Résultat avec isFinal manquant/non-booléen => statut incertain => délai prudent 1250 ms
  rec1.onresult(makeSpeechResultEvent([{ transcript: 'D’accord.' }]));
  assert.equal(h.PaulineVoiceMode.getState().lastAcceptedResultIsFinal, null);
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, 1250);

  await h.advanceTime(950);
  assert.equal(h.sentTurns.length, 0, 'Ne doit pas déclencher à 950 ms si isFinal est incertain');

  await h.advanceTime(300);
  assert.equal(h.sentTurns.length, 1);

  // Vérifier qu'une ancienne instance (même via référence conservée) ne contamine pas rec2
  await h.advanceTime(2000);
  const rec2 = h.getCurrentRec();
  assert.notEqual(rec2, rec1);
  assert.equal(rec1.onresult, null);
  staleRec1OnResult(makeSpeechResultEvent([{ transcript: 'Vieille instance.', isFinal: true }]));
  assert.equal(h.PaulineVoiceMode.getState().lastScheduledSilenceDelayMs, null);

  h.PaulineVoiceMode.close();
});
