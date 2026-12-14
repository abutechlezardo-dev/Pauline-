const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function loadContextOnly() {
  const code = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const win = {};
  const ctx = vm.createContext({
    window: win,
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
    Date,
    performance,
    console,
  });
  win.window = win;
  vm.runInContext(code, ctx, { filename: 'pwa/pauline-context.js' });
  return win.PaulineContext;
}

function loadLifeStandalone() {
  const code = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const win = {};
  const ctx = vm.createContext({
    window: win,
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
    Date,
    performance,
    console,
  });
  win.window = win;
  vm.runInContext(code, ctx, { filename: 'pwa/pauline-life.js' });
  return win.PaulineLife;
}

function makeDomEl(id) {
  const listeners = {};
  const cls = new Set();
  return {
    id,
    value: '',
    textContent: '',
    placeholder: '',
    disabled: false,
    title: '',
    alt: '',
    src: '',
    scrollHeight: 100,
    scrollTop: 0,
    style: {},
    dataset: {},
    children: [],
    classList: {
      add: (...names) => names.forEach((n) => cls.add(n)),
      remove: (...names) => names.forEach((n) => cls.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (cls.has(name)) { cls.delete(name); return false; }
          cls.add(name); return true;
        }
        if (force) cls.add(name); else cls.delete(name);
        return Boolean(force);
      },
      contains: (name) => cls.has(name),
    },
    innerHTML: '',
    appendChild(ch) { this.children.push(ch); return ch; },
    append(...items) { this.children.push(...items); },
    prepend(...items) { this.children.unshift(...items); },
    querySelector: () => null,
    querySelectorAll: () => [],
    setAttribute() {},
    getAttribute: () => null,
    insertAdjacentElement() {},
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    dispatch(type, ev = {}) {
      (listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, ...ev }));
    },
  };
}

function createPhase5aAppHarness(options = {}) {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  let currentNowMs = options.initialNowMs || Date.UTC(2026, 6, 15, 14, 0, 0);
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

  const storageMap = new Map();
  storageMap.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({
      apiKey: 'test-key-5a',
      userName: options.userName || 'Marc',
      voiceEnabled: false,
      voiceEngine: 'browser',
    })
  );
  if (options.initialWeather !== undefined) {
    storageMap.set('pauline_pwa_weather_v1', JSON.stringify(options.initialWeather));
  }
  if (options.initialMemories) {
    storageMap.set('pauline_pwa_memories_v1', JSON.stringify(options.initialMemories));
  }
  if (options.initialMessages) {
    storageMap.set('pauline_pwa_messages_v1', JSON.stringify(options.initialMessages));
  }

  const domMap = new Map();
  const getEl = (id) => {
    if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
    return domMap.get(id);
  };

  let voiceBridge = null;
  let timelineEvents = [];
  let chatCalls = [];
  let extractionCalls = [];
  let weatherFetchCount = 0;

  let weatherHandler =
    options.weatherHandler ||
    (async () => ({
      ok: true,
      json: async () => ({
        current: {
          temperature_2m: 22,
          apparent_temperature: 22,
          precipitation: 0,
          rain: 0,
          weather_code: 1,
          wind_speed_10m: 8,
          wind_gusts_10m: 12,
          is_day: 1,
        },
      }),
    }));

  let chatHandler =
    options.chatHandler ||
    (async () => ({ reply: 'Coucou mon cœur !', emotion: 'joie' }));

  let extractionHandler =
    options.extractionHandler ||
    (async () => ({ newMemories: [], eventUpdates: [] }));

  const windowObj = {
    location: { protocol: 'https:' },
    matchMedia: () => ({ matches: false }),
    navigator: {
      onLine: options.onLine !== undefined ? options.onLine : true,
      serviceWorker: { register: async () => ({}) },
    },
    speechSynthesis: {
      getVoices: () => [],
      cancel() {},
      speak(utt) {
        setTimeout(() => {
          if (utt && typeof utt.onend === 'function') utt.onend();
        }, 5);
      },
      addEventListener() {},
    },
    SpeechSynthesisUtterance: function Utterance(text) {
      this.text = text;
    },
    AudioContext: function MockAudioCtx() {
      this.state = 'running';
      this.currentTime = 0;
      this.resume = async () => {};
    },
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    PaulineVoiceMode: {
      init(bridge) { voiceBridge = bridge; },
      isActive: () => Boolean(options.voiceCallActive),
      onNewTurnStarted() {},
      onSpeechEnded() {},
    },
    addEventListener() {},
  };

  const documentObj = {
    visibilityState: 'visible',
    getElementById: getEl,
    querySelectorAll: () => [],
    createElement: (tag) => makeDomEl(tag),
    addEventListener() {},
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    SpeechSynthesisUtterance: windowObj.SpeechSynthesisUtterance,
    requestAnimationFrame: windowObj.requestAnimationFrame,
    performance,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    fetch: async (url, init) => {
      if (String(url).includes('open-meteo')) {
        weatherFetchCount += 1;
        return weatherHandler(url, init, weatherFetchCount);
      }
      const body = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction =
        body.generationConfig &&
        body.generationConfig.responseMimeType === 'application/json' &&
        !body.systemInstruction;
      if (!isExtraction) {
        chatCalls.push(body);
        timelineEvents.push({ type: 'chat_fetch', at: performance.now(), body });
        const spec = await chatHandler(body, init);
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify(spec) }] } }],
          }),
        };
      }
      extractionCalls.push(body);
      timelineEvents.push({ type: 'extraction_fetch', at: performance.now(), body });
      const extSpec = await extractionHandler(body, init);
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(extSpec) }] } }],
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
    console: { ...console, info: () => {}, warn: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
  });
  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = ctx.localStorage;

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });

  // Spy on buildExtractionPrompt to verify timing vs processConversationTurn return
  const origBuildExt = windowObj.PaulineContext.buildExtractionPrompt;
  windowObj.PaulineContext.buildExtractionPrompt = function wrappedBuildExtractionPrompt(...args) {
    timelineEvents.push({ type: 'buildExtractionPrompt', at: performance.now() });
    return origBuildExt.apply(this, args);
  };

  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, formatVoiceDelayReport };\n  init();\n})();'
  );
  assert.ok(instrumentedAppCode.includes('window.__testHooks'));
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  const getHooks = () => windowObj.__testHooks;

  return {
    ctx,
    windowObj,
    getEl,
    getVoiceBridge: () => voiceBridge,
    getTimeline: () => timelineEvents,
    getChatCalls: () => chatCalls,
    getExtractionCalls: () => extractionCalls,
    getWeatherFetchCount: () => weatherFetchCount,
    setWeatherHandler: (fn) => { weatherHandler = fn; },
    setChatHandler: (fn) => { chatHandler = fn; },
    setExtractionHandler: (fn) => { extractionHandler = fn; },
    setNowMs: (ms) => { currentNowMs = ms; },
    setOnline: (val) => { windowObj.navigator.onLine = val; },
    getStoredMessages: () => JSON.parse(storageMap.get('pauline_pwa_messages_v1') || '[]'),
    getStoredMemories: () => JSON.parse(storageMap.get('pauline_pwa_memories_v1') || '[]'),
    getStoredEvents: () => JSON.parse(storageMap.get('pauline_pwa_events_v1') || '[]'),
    getStoredWeather: () => JSON.parse(storageMap.get('pauline_pwa_weather_v1') || 'null'),
    getStoredLastExchangeAt: () => JSON.parse(storageMap.get('pauline_pwa_last_exchange_at_v1') || 'null'),
    getStateWeather: () => getHooks().state.weather,
    getTraces: () => getHooks().state.voiceDelayTraces,
    getVoiceDelayReport: () => getHooks().formatVoiceDelayReport(),
  };
}

test('1. getParisParts() : fidélité exacte autour de minuit, changements de jour et transitions heure d’été/hiver (Context + Life standalone)', () => {
  const pc = loadContextOnly();
  const pl = loadLifeStandalone();

  // Référence indépendante non mise en cache pour vérifier 100 % d'égalité
  function refParisParts(ms) {
    const d = new Date(ms);
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      hourCycle: 'h23',
    }).formatToParts(d);
    const getN = (t) => Number(parts.find((p) => p.type === t).value);
    const year = getN('year');
    const month = getN('month');
    const day = getN('day');
    const hour = getN('hour') % 24;
    const minute = getN('minute');
    const second = getN('second');
    const pad2 = (n) => String(n).padStart(2, '0');
    return {
      year,
      month,
      day,
      hour,
      minute,
      second,
      isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
      timeStr: `${pad2(hour)}:${pad2(minute)}`,
      weekday: new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' }).format(d),
      weekdayShort: new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'Europe/Paris' }).format(d),
      monthLong: new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'Europe/Paris' }).format(d),
      fullDate: new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Europe/Paris',
      }).format(d),
    };
  }

  const timestamps = [
    // Passage minuit Paris en été (UTC+2 -> 21:59:59Z = 23:59:59, 22:00:00Z = 00:00:00)
    Date.UTC(2026, 6, 15, 21, 59, 59),
    Date.UTC(2026, 6, 15, 22, 0, 0),
    Date.UTC(2026, 6, 15, 22, 0, 1),
    // Passage minuit Paris en hiver (UTC+1 -> 22:59:59Z = 23:59:59, 23:00:00Z = 00:00:00)
    Date.UTC(2026, 0, 31, 22, 59, 59),
    Date.UTC(2026, 0, 31, 23, 0, 0),
    // Passage à l'heure d'été (dernier dimanche de mars 2026 : 29 mars 00:59Z -> 01:59 CET, 01:00Z -> 03:00 CEST)
    Date.UTC(2026, 2, 29, 0, 59, 59),
    Date.UTC(2026, 2, 29, 1, 0, 0),
    // Passage à l'heure d'hiver (25 octobre 2026 : 00:59Z -> 02:59 CEST, 01:00Z -> 02:00 CET)
    Date.UTC(2026, 9, 25, 0, 59, 59),
    Date.UTC(2026, 9, 25, 1, 0, 0),
    // Fin d'année 31 déc 23:59 Paris -> 1er janv 00:00 Paris
    Date.UTC(2026, 11, 31, 22, 59, 59),
    Date.UTC(2026, 11, 31, 23, 0, 0),
  ];

  for (const ts of timestamps) {
    assert.deepEqual(
      JSON.parse(JSON.stringify(pc.getParisParts(ts))),
      refParisParts(ts),
      `getParisParts mismatch for ${new Date(ts).toISOString()}`
    );
    // Vérifie aussi que PaulineLife standalone (syncLifeState) applique correctement minuit Paris
    const life = pl.syncLifeState(pl.createEmptyLifeState(ts), { now: ts }).lifeState;
    assert.equal(life.dateIso, refParisParts(ts).isoDate);
  }
});

test('2. Pré-normalisation ASSOCIATION_GROUPS : sélection des souvenirs identique sans perte ni changement de score', () => {
  const pc = loadContextOnly();
  const nowMs = Date.UTC(2026, 6, 15, 18, 0, 0);

  const memories = [
    { id: 'm1', title: 'Randonnée dans les Alpes', detail: 'Adore marcher en montagne sur les sentiers', createdAt: nowMs - 2 * 86400000 },
    { id: 'm2', title: 'Cuisine italienne', detail: 'Prépare des lasagnes maison et un flan pâtissier', createdAt: nowMs - 10 * 86400000 },
    { id: 'm3', title: 'Concerts Metal & Électro', detail: 'Écoute Tool, Dream Theater et de la psytrance', createdAt: nowMs - 20 * 86400000 },
    { id: 'm4', title: 'Sœur Noémie à Tours', detail: 'Sa sœur habite sur le même palier', createdAt: nowMs - 40 * 86400000 },
    { id: 'm5', title: 'Missions en cantine', detail: 'Travaille parfois en école maternelle et boulangerie', createdAt: nowMs - 3 * 86400000 },
    { id: 'm6', title: 'Lecture sous le plaid', detail: 'Lit des mangas japonais et des romans sur le canapé', createdAt: nowMs - 12 * 86400000 },
  ];
  const usage = {
    m1: { count: 1, lastMentionedAt: nowMs - 60 * 60000 }, // cooldown -2 (6 + 3 - 2 = 7 >= 6)
    m4: { count: 2, lastMentionedAt: nowMs - 5 * 60000 },  // cooldown -5 appliqué mais non associé ici -> reste dans recentGeneral
  };

  // Requête avec accents, ligatures et associations indirectes (balade -> randonnée, dîner -> cuisine, électro -> psytrance)
  const r1 = pc.selectRelevantMemories(
    'On se ferait pas une balade en forêt puis un bon dîner et écouter de l’électro ?',
    [{ sender: 'pauline', text: 'Oui, ou lire un manga sous le plaid !' }],
    memories,
    usage,
    nowMs
  );
  const assocIds = r1.associative.map((m) => m.id);
  assert.ok(assocIds.includes('m1'), 'Randonnée associé via balade/forêt (avec accents normalisés)');
  assert.ok(assocIds.includes('m2'), 'Cuisine associé via dîner');
  assert.ok(assocIds.includes('m3'), 'Musique associé via électro');
  assert.ok(assocIds.includes('m6'), 'Lecture/Manga associé via message récent');
  assert.equal(r1.associative.length + r1.recentGeneral.length, memories.length, 'Aucun souvenir perdu');

  // Vérifie aussi qu'un cooldown fort (-5) rétrograde correctement m1 sans perte de souvenir
  const rCooldown = pc.selectRelevantMemories(
    'On se ferait pas une balade en forêt ?',
    [],
    memories,
    { m1: { count: 3, lastMentionedAt: nowMs - 5 * 60000 } },
    nowMs
  );
  assert.equal(rCooldown.associative.some((m) => m.id === 'm1'), false);
  assert.equal(rCooldown.recentGeneral.some((m) => m.id === 'm1'), true);
});

test('3. Éviter le double syncLifeState : sortie strictement identique quand déjà synchronisé, et jamais de réutilisation périmée', () => {
  const pl = loadLifeStandalone();
  const t1400 = Date.UTC(2026, 6, 15, 12, 0, 0); // 14:00 Paris
  const t1930 = Date.UTC(2026, 6, 15, 17, 30, 0); // 19:30 Paris
  const weather = {
    fetchedAt: t1400 - 60000,
    current: { condition: 'ciel dégagé', temperature: 24, feelsLike: 24, windKmh: 8, gustsKmh: 12, precipitationMm: 0, rainMm: 0 },
  };

  let life = pl.createEmptyLifeState(t1400);
  life = pl.syncLifeState(life, { now: t1400, weather, autonomousLife: true }).lifeState;

  const blockWithSync = pl.formatLifeStateForPrompt(life, weather, t1400, { voiceMode: true });
  const blockWithSkipSync = pl.formatLifeStateForPrompt(life, weather, t1400, { voiceMode: true, skipSync: true });
  assert.equal(blockWithSkipSync, blockWithSync, 'Le bloc de vie avec skipSync=true doit être strictement identique');

  // Vérifie qu'à un autre horaire (19:30), skipSync=true NE réutilise PAS l'état périmé de 14:00
  const staleCheckSkip = pl.formatLifeStateForPrompt(life, weather, t1930, { voiceMode: true, skipSync: true });
  const freshSync = pl.formatLifeStateForPrompt(life, weather, t1930, { voiceMode: true });
  assert.equal(staleCheckSkip, freshSync, 'Un timestamp différent force automatiquement la resynchronisation');

  // Vérifie via spy dans app.js qu'un tour vocal n'appelle syncLifeState qu'une seule fois
  const h = createPhase5aAppHarness({ initialNowMs: t1400, initialWeather: weather, voiceCallActive: true });
  let syncCount = 0;
  const origSync = h.windowObj.PaulineLife.syncLifeState;
  h.windowObj.PaulineLife.syncLifeState = function spySync(...args) {
    syncCount += 1;
    return origSync.apply(this, args);
  };
  return h.getVoiceBridge().sendVoiceTurn('Coucou Pauline !').then(() => {
    assert.equal(syncCount, 1, 'syncLifeState ne doit être exécuté qu’une seule fois par tour (pas de double sync dans formatLifeStateForPrompt)');
  });
});

test('4. Météo : immédiate si fraîche, non bloquante en arrière-plan si périmée, et résistante aux erreurs/réponses périmées', async () => {
  const nowMs = Date.UTC(2026, 6, 15, 14, 0, 0);

  // 4a) Météo disponible immédiatement (cache frais)
  const freshWeather = {
    fetchedAt: nowMs - 5 * 60000,
    current: { condition: 'ciel dégagé', temperature: 25, feelsLike: 25, windKmh: 7, gustsKmh: 10, precipitationMm: 0, rainMm: 0 },
  };
  const hFresh = createPhase5aAppHarness({ initialNowMs: nowMs, initialWeather: freshWeather, voiceCallActive: true });
  await hFresh.getVoiceBridge().sendVoiceTurn('Il fait beau ?');
  assert.equal(hFresh.getWeatherFetchCount(), 0, 'Météo fraîche : aucun appel réseau Open-Meteo');
  const traceFresh = hFresh.getTraces()[0];
  assert.equal(traceFresh.preGemini.weatherMode, 'cached');
  assert.ok(traceFresh.preGemini.weatherWaitMs <= 5);
  assert.match(hFresh.getChatCalls()[0].systemInstruction.parts[0].text, /25 °C/);

  // 4b) Météo périmée (> 1h) avec Open-Meteo lent (350 ms) : Gemini démarre SANS attendre Open-Meteo
  const staleButUsableWeather = {
    fetchedAt: nowMs - 2 * 3600000, // 2h -> déclenche refresh mais encore affichable (< 12h)
    current: { condition: 'ciel couvert', temperature: 19, feelsLike: 19, windKmh: 10, gustsKmh: 15, precipitationMm: 0, rainMm: 0 },
  };
  const hSlow = createPhase5aAppHarness({
    initialNowMs: nowMs,
    initialWeather: staleButUsableWeather,
    voiceCallActive: true,
    weatherHandler: async () => {
      await new Promise((r) => setTimeout(r, 350));
      return {
        ok: true,
        json: async () => ({
          current: { temperature_2m: 27, apparent_temperature: 27, precipitation: 0, rain: 0, weather_code: 0, wind_speed_10m: 5, wind_gusts_10m: 8, is_day: 1 },
        }),
      };
    },
  });
  const tStart = performance.now();
  await hSlow.getVoiceBridge().sendVoiceTurn('Et maintenant ?');
  const elapsedMs = performance.now() - tStart;
  assert.ok(elapsedMs < 200, `Le tour vocal ne doit pas attendre les 350 ms d’Open-Meteo (durée=${elapsedMs.toFixed(1)} ms)`);
  assert.equal(hSlow.getTraces()[0].preGemini.weatherMode, 'background_refresh');
  assert.match(hSlow.getChatCalls()[0].systemInstruction.parts[0].text, /19 °C/, 'Utilise immédiatement la dernière météo connue');

  // Après la fin de la requête météo en arrière-plan, le prochain tour dispose de la météo actualisée (27 °C)
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(hSlow.getStateWeather().current.temperature, 27);
  await hSlow.getVoiceBridge().sendVoiceTurn('Et pour ce soir ?');
  assert.match(hSlow.getChatCalls()[1].systemInstruction.parts[0].text, /27 °C/);

  // 4c) Météo en erreur réseau : conserve la dernière météo valide sans planter ni bloquer
  const hErr = createPhase5aAppHarness({
    initialNowMs: nowMs,
    initialWeather: staleButUsableWeather,
    voiceCallActive: true,
    weatherHandler: async () => { throw new Error('Network down'); },
  });
  await hErr.getVoiceBridge().sendVoiceTurn('Quel temps fait-il ?');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(hErr.getStateWeather().current.temperature, 19, 'La météo en cache ne doit pas être écrasée par une erreur réseau');
});

test('5. Extraction mémoire en cours + deux échanges vocaux rapprochés + report post-réponse de buildExtractionPrompt()', async () => {
  const nowMs = Date.UTC(2026, 6, 15, 14, 0, 0);
  const weather = {
    fetchedAt: nowMs - 1000,
    current: { condition: 'ciel dégagé', temperature: 21, feelsLike: 21, windKmh: 6, gustsKmh: 10, precipitationMm: 0, rainMm: 0 },
  };

  let extOrder = [];
  let activeExtractions = 0;
  let maxConcurrentExtractions = 0;
  let extCallIndex = 0;

  const h = createPhase5aAppHarness({
    initialNowMs: nowMs,
    initialWeather: weather,
    voiceCallActive: true,
    extractionHandler: async (body) => {
      activeExtractions += 1;
      maxConcurrentExtractions = Math.max(maxConcurrentExtractions, activeExtractions);
      const myIdx = ++extCallIndex;
      const promptTxt = body.contents[0].parts[0].text;
      extOrder.push({ myIdx, hasMem1: promptTxt.includes('Souvenir Tour 1') });
      if (myIdx === 1) {
        await new Promise((r) => setTimeout(r, 250)); // extraction 1 lente (250 ms)
        activeExtractions -= 1;
        return {
          newMemories: [{ title: 'Souvenir Tour 1', detail: 'Aime le café serré le matin' }],
          eventUpdates: [],
        };
      }
      await new Promise((r) => setTimeout(r, 30));
      activeExtractions -= 1;
      return {
        newMemories: [{ title: 'Souvenir Tour 2', detail: 'Prévient toujours quand il rentre' }],
        eventUpdates: [],
      };
    },
  });

  // Tour 1 : vérifier que buildExtractionPrompt s'exécute APRÈS le retour de sendVoiceTurn
  const res1 = await h.getVoiceBridge().sendVoiceTurn('J’adore le café serré le matin.');
  h.getTimeline().push({ type: 'sendVoiceTurn_resolved', at: performance.now() });
  assert.equal(res1.reply, 'Coucou mon cœur !');

  // Tour 2 immédiat pendant que l'extraction du Tour 1 est toujours en cours (250 ms) :
  // le Tour 2 NE DOIT PAS attendre 250 ms / 1500 ms avant d'appeler Gemini !
  h.setNowMs(nowMs + 5000);
  const t2Start = performance.now();
  await h.getVoiceBridge().sendVoiceTurn('Et je rentre vers 18h !');
  const t2Elapsed = performance.now() - t2Start;
  assert.ok(t2Elapsed < 150, `Le Tour 2 ne doit pas attendre la fin de l'extraction du Tour 1 (durée=${t2Elapsed.toFixed(1)} ms)`);

  // Attendre la fin de la file FIFO des deux extractions
  await new Promise((r) => setTimeout(r, 360));

  assert.equal(maxConcurrentExtractions, 1, 'Deux extractions ne doivent JAMAIS s’exécuter en parallèle');
  assert.equal(extOrder.length, 2);
  assert.equal(extOrder[0].myIdx, 1);
  assert.equal(extOrder[1].myIdx, 2);
  assert.equal(extOrder[1].hasMem1, true, 'L’extraction 2 doit voir le souvenir persisté par l’extraction 1 (ordre FIFO strict)');

  const savedMemories = h.getStoredMemories();
  assert.equal(savedMemories.length, 2);
  assert.ok(savedMemories.some((m) => m.title === 'Souvenir Tour 1'));
  assert.ok(savedMemories.some((m) => m.title === 'Souvenir Tour 2'));

  const savedMsgs = h.getStoredMessages();
  assert.equal(savedMsgs.length, 4, 'Les 4 messages (2 user + 2 pauline) doivent être persistés');

  // Vérifie que buildExtractionPrompt du Tour 1 a bien été différé après sendVoiceTurn_resolved
  const tl = h.getTimeline();
  const idxResolved1 = tl.findIndex((e) => e.type === 'sendVoiceTurn_resolved');
  const idxBuildExt1 = tl.findIndex((e) => e.type === 'buildExtractionPrompt');
  assert.ok(idxResolved1 >= 0 && idxBuildExt1 > idxResolved1, 'buildExtractionPrompt doit être exécuté après le retour de la réponse vers la voix');

  // Vérifie la trace du Tour 2 : hadPendingExtraction=true mais pendingExtractionWaitMs=0
  const trace2 = h.getTraces()[1];
  assert.equal(trace2.preGemini.hadPendingExtraction, true);
  assert.equal(trace2.preGemini.pendingExtractionWaitMs, 0);
});

test('6. Annulation de conversation (AbortError) et reprise : intégrité des messages, souvenirs et aucune extraction orpheline', async () => {
  const nowMs = Date.UTC(2026, 6, 15, 14, 0, 0);
  const weather = {
    fetchedAt: nowMs - 1000,
    current: { condition: 'ciel dégagé', temperature: 20, feelsLike: 20, windKmh: 5, gustsKmh: 8, precipitationMm: 0, rainMm: 0 },
  };

  const h = createPhase5aAppHarness({
    initialNowMs: nowMs,
    initialWeather: weather,
    voiceCallActive: true,
    chatHandler: async (_body, init) => {
      await new Promise((resolve, reject) => {
        const tid = setTimeout(resolve, 200);
        if (init && init.signal) {
          init.signal.addEventListener('abort', () => {
            clearTimeout(tid);
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          }, { once: true });
        }
      });
      return { reply: 'Réponse normale', emotion: 'neutre' };
    },
  });

  const ac = new AbortController();
  setTimeout(() => ac.abort(), 30);
  await assert.rejects(
    () => h.getVoiceBridge().sendVoiceTurn('Phrase interrompue importante', { signal: ac.signal }),
    (err) => err && err.name === 'AbortError'
  );

  // Le message utilisateur interrompu est bien sauvegardé et aucune extraction n'a tourné sur une réponse absente
  assert.equal(h.getStoredMessages().length, 1);
  assert.equal(h.getStoredMessages()[0].interruptedBeforeReply, true);
  assert.equal(h.getExtractionCalls().length, 0);

  // Reprise : la réponse aboutit et l'extraction reçoit bien les deux phrases
  h.setChatHandler(async () => ({ reply: 'Oui je t’ai entendu !', emotion: 'tendresse' }));
  h.setNowMs(nowMs + 10000);
  await h.getVoiceBridge().sendVoiceTurn('Tu es là ?');
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(h.getStoredMessages().length, 3);
  assert.equal(h.getStoredMessages()[0].interruptedBeforeReply, undefined);
  assert.equal(h.getExtractionCalls().length, 1);
  const extBody = h.getExtractionCalls()[0].contents[0].parts[0].text;
  assert.match(extBody, /Phrase interrompue importante/);
  assert.match(extBody, /Tu es là \?/);
});

test('7. Instrumentation Phase 5A complète et strictement anonymisée (aucun texte, nom ou souvenir exposé)', async () => {
  const nowMs = Date.UTC(2026, 6, 15, 14, 0, 0);
  const weather = {
    fetchedAt: nowMs - 1000,
    current: { condition: 'ciel dégagé', temperature: 22, feelsLike: 22, windKmh: 7, gustsKmh: 10, precipitationMm: 0, rainMm: 0 },
  };
  const h = createPhase5aAppHarness({
    initialNowMs: nowMs,
    initialWeather: weather,
    userName: 'JeanChristopheSecret',
    initialMemories: [
      { id: 'm1', title: 'SecretSouvenirTitre', detail: 'Détail ultra confidentiel privé', createdAt: nowMs - 86400000 },
    ],
    voiceCallActive: true,
    chatHandler: async () => ({ reply: 'Voici ma réponse confidentielle secrète !', emotion: 'tendresse' }),
  });

  const res = await h.getVoiceBridge().sendVoiceTurn('Voici ma question personnelle secrète');
  await h.getVoiceBridge().speakReply(res.reply, { emotion: res.emotion, ignoreVoiceToggle: true });
  await new Promise((r) => setTimeout(r, 40));

  const traces = h.getTraces();
  assert.equal(traces.length, 1);
  const t = traces[0];

  // Toutes les métriques demandées sont présentes et numériques
  assert.equal(typeof t.preGemini.buildPayloadMs, 'number');
  assert.equal(typeof t.preGemini.dateFormattingMs, 'number');
  assert.equal(typeof t.preGemini.memorySelectionMs, 'number');
  assert.equal(typeof t.preGemini.lifeSyncMs, 'number');
  assert.equal(typeof t.preGemini.weatherWaitMs, 'number');
  assert.equal(typeof t.preGemini.pendingExtractionWaitMs, 'number');
  assert.equal(typeof t.postGemini.postT4PreparationMs, 'number');
  assert.equal(typeof t.postGemini.extractionPromptBuildMs, 'number');

  // Jalons T0–T8 existants conservés
  assert.equal(typeof t.milestones.t2aPerfMs, 'number');
  assert.equal(typeof t.milestones.t2bPerfMs, 'number');
  assert.equal(typeof t.milestones.t4PerfMs, 'number');

  // Rapport lisible sans fuite de données personnelles
  const report = h.getVoiceDelayReport();
  assert.match(report, /buildPayload=/);
  assert.match(report, /lifeSync=/);
  assert.match(report, /memSelect=/);
  assert.match(report, /dateFmt=/);
  assert.match(report, /postT4Prep=/);
  assert.match(report, /extPromptBuild=/);

  const serializedTrace = JSON.stringify(t);
  for (const forbidden of [
    'JeanChristopheSecret',
    'SecretSouvenirTitre',
    'confidentiel',
    'question personnelle',
    'réponse confidentielle',
  ]) {
    assert.equal(report.includes(forbidden), false, `Le rapport ne doit jamais contenir "${forbidden}"`);
    assert.equal(serializedTrace.includes(forbidden), false, `La trace ne doit jamais contenir "${forbidden}"`);
  }
});

test('8. Intégrité stricte des fichiers vocaux / Piper protégés (aucune modification)', () => {
  const voiceModeStat = fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js'));
  assert.equal(voiceModeStat.size, 46314, 'pwa/pauline-voice-mode.js intact');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  assert.ok(speechCode.includes('FIRST_SEG_MERGE_MAX_CHARS'), 'pwa/pauline-speech.js intact');
  const workerCode = fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8');
  assert.ok(workerCode.includes('resolveSafeInferenceScales'), 'pwa/piper-worker.js intact');
});
