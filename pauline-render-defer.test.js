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
      // Replace classList backing helpers cleanly
      el.classList.contains = (name) => nextSet.has(name);
      el.classList.add = (...names) => names.forEach((n) => nextSet.add(n));
      el.classList.remove = (...names) => names.forEach((n) => nextSet.delete(n));
      el.classList.toggle = (name, force) => {
        if (force === undefined) {
          if (nextSet.has(name)) { nextSet.delete(name); return false; }
          nextSet.add(name); return true;
        }
        if (force) nextSet.add(name); else nextSet.delete(name);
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

function collectText(node) {
  if (!node) return '';
  let out = node.textContent || '';
  if (Array.isArray(node.children)) {
    for (const ch of node.children) {
      out += ' ' + collectText(ch);
    }
  }
  return out.trim();
}

function flushTime(ms = 30) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(predicate, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await flushTime(10);
  }
  assert.ok(predicate(), 'Condition non satisfaite dans le délai imparti');
}

function createFullVoiceAppHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const initialNowMs =
    options.initialNowMs || Date.UTC(2026, 6, 15, 14, 0, 0); // 16:00 Europe/Paris
  let currentNowMs = initialNowMs;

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

  const domMap = new Map();
  const registerEl = (id, tag = 'div', classes = [], attrs = {}) => {
    const el = makeMockElement(id, tag, classes, attrs);
    domMap.set(id, el);
    return el;
  };

  const chatMessagesEl = registerEl('chat-messages', 'div');
  let chatDomRebuildCount = 0;
  let _chatHtml = '';
  Object.defineProperty(chatMessagesEl, 'innerHTML', {
    get() {
      return _chatHtml;
    },
    set(val) {
      _chatHtml = String(val);
      if (val === '') {
        chatMessagesEl.children = [];
        chatDomRebuildCount += 1;
      }
    },
  });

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
    if (!domMap.has(id)) {
      registerEl(id);
    }
    return domMap.get(id);
  };

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: 'test-key',
      userName: 'Marc',
      voiceEnabled: false,
      voiceEngine: 'browser',
    })
  );
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify(options.initialMessages || []));
  storageMap.set('pauline_pwa_memories_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify([]));

  const recInstances = [];
  class MockRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.aborted = false;
      recInstances.push(this);
    }
    start() {
      this.started = true;
    }
    abort() {
      this.aborted = true;
    }
    stop() {}
  }

  let chatFetchDelayMs = Number(options.chatFetchDelayMs || 0);
  let failNextChatWithStatus = 0;
  let chatReplyCounter = 0;
  const geminiChatCalls = [];

  const documentListeners = {};
  const documentObj = {
    visibilityState: 'visible',
    body: { classList: makeClassList() },
    getElementById: getEl,
    querySelectorAll: () => [],
    createElement: (tag) => makeMockElement('', tag),
    addEventListener(type, fn) {
      documentListeners[type] = documentListeners[type] || [];
      documentListeners[type].push(fn);
    },
    dispatchDocumentKeydown(key) {
      (documentListeners.keydown || []).forEach((fn) =>
        fn({ key, preventDefault() {} })
      );
    },
  };

  const windowObj = {
    location: { protocol: 'https:', origin: 'https://example.test' },
    SpeechRecognition: MockRecognition,
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    crypto: {
      randomUUID: (() => {
        let seq = 0;
        return () => `id-${++seq}`;
      })(),
    },
  };

  const navigatorObj = {
    onLine: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 15)',
    serviceWorker: { getRegistration: async () => null },
  };
  windowObj.navigator = navigatorObj;

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: navigatorObj,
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
      const body = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction =
        body.generationConfig &&
        body.generationConfig.responseMimeType === 'application/json' &&
        !body.systemInstruction;

      if (!isExtraction) {
        geminiChatCalls.push(body);
        if (chatFetchDelayMs > 0) {
          await new Promise((resolve, reject) => {
            const tid = setTimeout(resolve, chatFetchDelayMs);
            if (init && init.signal) {
              if (init.signal.aborted) {
                clearTimeout(tid);
                const ae = new Error('Aborted');
                ae.name = 'AbortError';
                reject(ae);
                return;
              }
              init.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(tid);
                  const ae = new Error('Aborted');
                  ae.name = 'AbortError';
                  reject(ae);
                },
                { once: true }
              );
            }
          });
        }
        if (failNextChatWithStatus > 0) {
          const status = failNextChatWithStatus;
          failNextChatWithStatus = 0;
          return {
            ok: false,
            status,
            json: async () => ({ error: { message: 'Erreur simulée Gemini ' + status } }),
          };
        }
        const userTxt = JSON.stringify(body.contents || []);
        const isGreeting = userTxt.includes('décroches');
        const replyText = isGreeting
          ? 'Allô ? Coucou mon cœur, je suis contente de t’entendre !'
          : `Réponse vocale #${++chatReplyCounter}`;
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ reply: replyText, emotion: 'joie' }) }],
                },
              },
            ],
          }),
        };
      }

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
    URL,
    performance,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(appCode, ctx, { filename: 'pwa/app.js' });

  return {
    PaulineVoiceMode: windowObj.PaulineVoiceMode,
    getEl,
    chatMessagesEl,
    documentObj,
    recInstances,
    geminiChatCalls,
    getChatDomRebuildCount: () => chatDomRebuildCount,
    resetChatDomRebuildCount: () => {
      chatDomRebuildCount = 0;
    },
    setNowMs: (ms) => {
      currentNowMs = ms;
    },
    setChatFetchDelayMs: (ms) => {
      chatFetchDelayMs = ms;
    },
    setFailNextChatWithStatus: (status) => {
      failNextChatWithStatus = status;
    },
    getStoredMessages: () => JSON.parse(storageMap.get('pauline_pwa_messages_v1') || '[]'),
    getRenderedMessageRows: () =>
      chatMessagesEl.children.filter((c) => c.classList && c.classList.contains('msg-row')),
    getRenderedRowTexts: () =>
      chatMessagesEl.children
        .filter((c) => c.classList && c.classList.contains('msg-row'))
        .map((c) => collectText(c)),
  };
}

test('Nominal appel vocal : zéro reconstruction pendant greeting et tours vocaux, puis 1 seule reconstruction à la fermeture sans perte de message', async () => {
  const h = createFullVoiceAppHarness();
  assert.equal(h.getChatDomRebuildCount(), 1, 'init() doit effectuer le rendu initial');
  h.resetChatDomRebuildCount();

  // Ouverture appel + décroché ("Allô ?")
  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, true);
  assert.equal(
    h.getChatDomRebuildCount(),
    0,
    'commitVoiceCallGreeting ne doit pas reconstruire le DOM pendant un appel vocal actif'
  );
  assert.equal(h.getStoredMessages().length, 1);
  assert.equal(h.getStoredMessages()[0].isVoiceGreeting, true);

  // Tour vocal 1
  h.setNowMs(Date.UTC(2026, 6, 15, 14, 1, 0));
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Coucou Pauline comment vas-tu ?');
  await flushTime(40);
  assert.equal(
    h.getChatDomRebuildCount(),
    0,
    'Tour vocal 1 (user + Pauline) ne doit déclencher aucun renderMessages()'
  );
  assert.equal(h.getStoredMessages().length, 3);

  // Tour vocal 2
  h.setNowMs(Date.UTC(2026, 6, 15, 14, 2, 0));
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('On se voit ce soir ?');
  await flushTime(40);
  assert.equal(
    h.getChatDomRebuildCount(),
    0,
    'Tour vocal 2 ne doit déclencher aucun renderMessages()'
  );
  assert.equal(h.getStoredMessages().length, 5, 'Tous les messages doivent être sauvés dans localStorage');

  // Fermeture via bouton raccrocher (#voice-hangup-btn)
  h.getEl('voice-hangup-btn').click();
  await flushTime(30);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(
    h.getChatDomRebuildCount(),
    1,
    'Le fil de discussion doit être reconstruit exactement UNE seule fois à la fermeture'
  );
  assert.equal(h.getRenderedMessageRows().length, 5, 'Les 5 messages doivent être affichés dans le fil');
  const rendered = h.getRenderedRowTexts().join(' | ');
  assert.ok(rendered.includes('Allô ? Coucou mon cœur'));
  assert.ok(rendered.includes('Coucou Pauline comment vas-tu ?'));
  assert.ok(rendered.includes('On se voit ce soir ?'));
  assert.ok(!rendered.includes('Pauline écrit…'), 'Aucune bulle temporaire ne doit subsister');
});

test('Fermeture avant tout message échangé : aucun rendu inutile déclenché à la fermeture', async () => {
  const h = createFullVoiceAppHarness({ chatFetchDelayMs: 200 });
  h.resetChatDomRebuildCount();

  assert.equal(h.PaulineVoiceMode.open(), true);
  await flushTime(10);
  // Raccrocher pendant le connecting avant commitVoiceCallGreeting
  h.PaulineVoiceMode.close();
  await flushTime(240);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(h.getStoredMessages().length, 0);
  assert.equal(
    h.getChatDomRebuildCount(),
    0,
    'Aucun rendu différé ne doit être déclenché si aucun message n’a invalidé le fil'
  );
});

test('Interruption vocale (barge-in) : aucun rendu DOM pendant l’appel, rendu unique à la fermeture sans perte', async () => {
  const h = createFullVoiceAppHarness({ chatFetchDelayMs: 80 });
  h.resetChatDomRebuildCount();

  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');
  assert.equal(h.getChatDomRebuildCount(), 0);

  // Lancer un tour puis interrompre (barge-in) pendant que Gemini répond
  const turnPromise = h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Première phrase interrompue');
  await flushTime(20);
  h.PaulineVoiceMode.interruptPauline('Nouvelle phrase');
  await turnPromise;
  await flushTime(30);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, true);
  assert.equal(
    h.getChatDomRebuildCount(),
    0,
    'Le barge-in qui appelle bridge.stopSpeaking() appel ouvert ne doit jamais reconstruire le DOM'
  );
  const storedBeforeClose = h.getStoredMessages();
  assert.ok(
    storedBeforeClose.some((m) => m.text === 'Première phrase interrompue' && m.interruptedBeforeReply === true),
    'Le message interrompu doit être conservé avec interruptedBeforeReply: true'
  );

  // Fermeture via Escape
  h.documentObj.dispatchDocumentKeydown('Escape');
  await flushTime(30);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(h.getChatDomRebuildCount(), 1, 'Rendu unique effectué à la fermeture');
  assert.equal(h.getRenderedMessageRows().length, storedBeforeClose.length);
  const rendered = h.getRenderedRowTexts().join(' | ');
  assert.ok(rendered.includes('Première phrase interrompue'));
  assert.ok(!rendered.includes('Pauline écrit…'));
});

test('Erreur Gemini en appel vocal puis sortie via #voice-error-exit-btn : message utilisateur conservé et rendu proprement', async () => {
  const h = createFullVoiceAppHarness();
  h.resetChatDomRebuildCount();

  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1);

  // Simuler une erreur HTTP 500 sur le tour vocal suivant
  h.setFailNextChatWithStatus(500);
  await h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Message avant erreur serveur');
  await flushTime(40);

  // L'overlay reste ouvert en phase 'error' -> toujours 0 rendu DOM
  assert.equal(h.PaulineVoiceMode.getState().isOpen, true);
  assert.equal(h.PaulineVoiceMode.getState().phase, 'error');
  assert.equal(h.getChatDomRebuildCount(), 0, 'Overlay erreur encore ouvert : pas de rendu DOM');
  assert.equal(h.getStoredMessages().length, 2, 'Greeting + message utilisateur bien conservés');

  // Sortie via "Revenir aux messages"
  h.getEl('voice-error-exit-btn').click();
  await flushTime(30);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(h.getChatDomRebuildCount(), 1, 'Rendu unique à la fermeture après erreur Gemini');
  const rendered = h.getRenderedRowTexts().join(' | ');
  assert.ok(rendered.includes('Message avant erreur serveur'));
  assert.ok(!rendered.includes('Pauline écrit…'));
});

test('Raccrochage pendant réflexion Gemini (AbortError en vol) : message conservé et aucune bulle "Pauline écrit…" résiduelle', async () => {
  const h = createFullVoiceAppHarness({ chatFetchDelayMs: 120 });
  h.resetChatDomRebuildCount();

  assert.equal(h.PaulineVoiceMode.open(), true);
  await waitUntil(() => h.getStoredMessages().length === 1 && h.PaulineVoiceMode.getState().phase === 'listening');

  const inFlightPromise = h.PaulineVoiceMode.__testHooks.dispatchUserTurn('Tour avorté au raccrochage');
  await flushTime(20);

  // L'utilisateur raccroche pendant que Gemini réfléchit
  h.getEl('voice-hangup-btn').click();
  await inFlightPromise;
  await flushTime(40);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  const stored = h.getStoredMessages();
  assert.equal(stored.length, 2);
  assert.equal(stored[1].text, 'Tour avorté au raccrochage');
  assert.equal(stored[1].interruptedBeforeReply, true);

  const renderedRows = h.getRenderedRowTexts();
  assert.equal(renderedRows.length, 2, 'Uniquement le greeting et le message utilisateur, sans bulle temporaire');
  assert.ok(!renderedRows.join(' | ').includes('Pauline écrit…'));
});

test('Non-régression SMS : rendu immédiat (utilisateur + Pauline écrit… puis réponse) sans report', async () => {
  const h = createFullVoiceAppHarness();
  h.resetChatDomRebuildCount();

  const chatInput = h.getEl('chat-input');
  const chatForm = h.getEl('chat-form');
  chatInput.value = 'Petit SMS en direct';

  chatForm.dispatchEvent({ type: 'submit', preventDefault() {} });
  await waitUntil(() => h.getStoredMessages().length === 2);
  await flushTime(20);

  assert.equal(h.PaulineVoiceMode.getState().isOpen, false);
  assert.equal(
    h.getChatDomRebuildCount(),
    2,
    'En mode SMS, les deux rendus (envoi + réponse) doivent rester immédiats'
  );
  const stored = h.getStoredMessages();
  assert.equal(stored.length, 2);
  assert.equal(stored[0].channel, 'sms');
  assert.equal(stored[1].channel, 'sms');
  assert.equal(h.getRenderedMessageRows().length, 2);
  const rendered = h.getRenderedRowTexts().join(' | ');
  assert.ok(rendered.includes('Petit SMS en direct'));
  assert.ok(!rendered.includes('Pauline écrit…'));
});
