'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function loadPaulineContext() {
  const ctxSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const windowObj = {};
  const sandbox = {
    window: windowObj,
    console,
    Intl,
    Date,
    Math,
    Set,
    Map,
    RegExp,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    JSON,
    Promise,
    setTimeout,
    clearTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(ctxSrc, sandbox, { filename: 'pwa/pauline-context.js' });
  return windowObj.PaulineContext;
}

function makeTimedMessage(ctx, sender, text, epochMs, extra = {}) {
  return {
    id: 'msg-' + epochMs + '-' + sender,
    sender,
    text,
    channel: extra.channel || 'sms',
    ...(sender === 'pauline' ? { emotion: extra.emotion || 'tendresse' } : {}),
    ...ctx.buildMessageTimestampFields(epochMs),
    ...extra,
  };
}

test('1. Délais courts (5 s vs 55 s) : précision à la seconde dans timelineBlock, contents et voiceGreeting', () => {
  const pc = loadPaulineContext();
  const base = pc.parisDateTimeToEpochMs('2026-12-28', '14:00');
  const msgs5 = [
    makeTimedMessage(pc, 'user', 'Salut', base - 10000),
    makeTimedMessage(pc, 'pauline', 'Coucou !', base - 5000),
  ];
  const p5 = pc.buildPaulineGeminiPayload({
    userMessage: 'Tu fais quoi ?',
    userName: 'Alex',
    messages: msgs5,
    memories: [],
    events: [],
    now: base,
  });
  const last5 = p5.contents[p5.contents.length - 1].parts[0].text;
  assert.match(p5.systemInstruction, /Attitude temporelle \(échange immédiat\)/);
  assert.match(p5.systemInstruction, /\(\+moins de 10 secondes\)/);
  assert.match(p5.systemInstruction, /\+moins de 10 secondes depuis le dernier véritable échange/);
  assert.match(last5, /\+moins de 10 secondes depuis le dernier message/);
  assert.equal(p5.systemInstruction.includes('moins d’1 min'), false);
  assert.equal(last5.includes('moins d’1 min'), false);

  const msgs55 = [
    makeTimedMessage(pc, 'user', 'Salut', base - 80000),
    makeTimedMessage(pc, 'pauline', 'Coucou !', base - 55000),
  ];
  const p55 = pc.buildPaulineGeminiPayload({
    userMessage: 'Tu es toujours là ?',
    userName: 'Alex',
    messages: msgs55,
    memories: [],
    events: [],
    now: base,
  });
  const last55 = p55.contents[p55.contents.length - 1].parts[0].text;
  assert.match(p55.systemInstruction, /\(\+25 secondes\)/);
  assert.match(p55.systemInstruction, /\+55 secondes depuis le dernier véritable échange/);
  assert.match(last55, /\+55 secondes depuis le dernier message/);
  assert.equal(last55.includes('moins d’1 min'), false);

  const vg = pc.buildPaulineVoiceGreetingPayload({
    userName: 'Alex',
    messages: msgs55,
    memories: [],
    events: [],
    now: base,
  });
  const vgLast = vg.contents[vg.contents.length - 1].parts[0].text;
  const vgTriggerLine = vgLast.split('\n').pop();
  const vgHeaders = vgTriggerLine.match(/\[[^\]]+\]/g) || [];
  assert.equal(vgHeaders.length, 1, 'Le déclencheur d’accueil vocal doit comporter un seul en-tête temporel');
  assert.match(vgTriggerLine, /\[14:00 — MAINTENANT · \+55 secondes depuis le dernier échange · APPEL VOCAL\]/);
  assert.match(vgTriggerLine, /Ton compagnon vient d’appuyer pour t’appeler de vive voix/);
  assert.match(vgTriggerLine, /Allô \?/);
  assert.match(vg.systemInstruction, /2026-12-28/);
  assert.equal(vgLast.includes('moins d’1 min'), false);
  // Premier message du jour sans historique daté : la date est bien incluse dans l'unique en-tête
  const vgCold = pc.buildPaulineVoiceGreetingPayload({
    userName: 'Alex',
    messages: [],
    previousExchangeAt: base - 10 * 3600000,
    memories: [],
    events: [],
    now: base,
  });
  const vgColdLine = vgCold.contents[vgCold.contents.length - 1].parts[0].text;
  assert.equal((vgColdLine.match(/\[[^\]]+\]/g) || []).length, 1);
  assert.match(vgColdLine, /^\[2026-12-28 \(lundi\) · 14:00 — MAINTENANT · \+10 heures depuis le dernier échange · APPEL VOCAL\] \(Ton compagnon/);
});

test('2. Régimes comportementaux et frontières : 1m59, 2m, 1h59, 2h, 2h30 minuit, 20m minuit, 10h, 24h, 47h et 3 jours', () => {
  const pc = loadPaulineContext();
  const makeCaseFromMs = (prevMs, nowMs) => {
    const msgs = [
      makeTimedMessage(pc, 'user', 'Premier message', prevMs - 60000),
      makeTimedMessage(pc, 'pauline', 'Réponse', prevMs),
    ];
    const clock = pc.getRealtimeClockContext(prevMs, nowMs);
    const regime = pc.classifyElapsedTimeRegime(clock);
    const payload = pc.buildPaulineGeminiPayload({
      userMessage: 'Re coucou',
      userName: 'Alex',
      messages: msgs,
      memories: [],
      events: [],
      now: nowMs,
    });
    return { clock, regime, payload };
  };
  const makeCase = (prevDate, prevTime, nowDate, nowTime) =>
    makeCaseFromMs(
      pc.parisDateTimeToEpochMs(prevDate, prevTime),
      pc.parisDateTimeToEpochMs(nowDate, nowTime)
    );

  const base = pc.parisDateTimeToEpochMs('2026-12-28', '14:00');
  const expected = [
    { label: '1 min 59 s', c: makeCaseFromMs(base - 119000, base), regime: 'immediate', re: /Attitude temporelle \(échange immédiat\)/ },
    { label: '2 min', c: makeCaseFromMs(base - 120000, base), regime: 'intermediate_pause', re: /Attitude temporelle \(pause intermédiaire\)/ },
    { label: '1 h 59', c: makeCaseFromMs(base - (119 * 60000), base), regime: 'intermediate_pause', re: /Attitude temporelle \(pause intermédiaire\)/, forbid: /quelques minutes/ },
    { label: '2 h même jour', c: makeCase('2026-12-28', '12:00', '2026-12-28', '14:00'), regime: 'several_hours', re: /Attitude temporelle \(pause de plusieurs heures\)/ },
    { label: '2 h 30 minuit', c: makeCase('2026-12-28', '23:00', '2026-12-29', '01:30'), regime: 'next_day', re: /Attitude temporelle \(retour le lendemain après une pause de plusieurs heures\)/, forbid: /quelques minutes/ },
    { label: '20 min minuit', c: makeCase('2026-12-28', '23:55', '2026-12-29', '00:15'), regime: 'intermediate_pause', re: /Attitude temporelle \(pause intermédiaire\)/ },
    { label: '10 h minuit', c: makeCase('2026-12-28', '22:00', '2026-12-29', '08:00'), regime: 'next_day', re: /Attitude temporelle \(retour le lendemain après une pause de plusieurs heures\)/ },
    { label: '24 h réelles', c: makeCaseFromMs(base - 24 * 3600000, base), regime: 'one_day_plus', re: /Attitude temporelle \(retour après au moins une journée\)/ },
    { label: '47 h réelles', c: makeCaseFromMs(base - 47 * 3600000, base), regime: 'one_day_plus', re: /Attitude temporelle \(retour après au moins une journée\)/ },
    { label: '3 jours', c: makeCase('2026-12-25', '10:30', '2026-12-28', '10:30'), regime: 'multi_day', re: /Attitude temporelle \(retour après plusieurs jours\)/ },
  ];

  for (const item of expected) {
    assert.equal(item.c.regime.regime, item.regime, item.label + ' : régime inattendu');
    assert.match(item.c.payload.systemInstruction, item.re, item.label + ' : libellé manquant dans systemInstruction');
    assert.equal(
      item.c.payload.systemInstruction.includes(item.c.regime.guidance),
      true,
      item.label + ' : guidance exacte absente de systemInstruction'
    );
    if (item.forbid) {
      assert.doesNotMatch(item.c.regime.guidance, item.forbid, item.label + ' : libellé interdit');
    }
    assert.match(item.c.payload.systemInstruction, /RÈGLE DE DISCRÉTION TEMPORELLE/);
  }
  // Vérifie également la conservation de la mention "hier à" et "sans reproche"
  assert.match(expected[6].c.payload.systemInstruction, /hier à 22:00/);
  assert.match(expected[9].c.payload.systemInstruction, /sans reproche/);
});

test('3. Fermeture / réouverture PWA et compatibilité des anciens messages sans horodatage', () => {
  const pc = loadPaulineContext();
  const prevMs = pc.parisDateTimeToEpochMs('2026-12-27', '21:15');
  const nowMs = pc.parisDateTimeToEpochMs('2026-12-28', '09:00');

  const storedBeforeClose = [
    { id: 'old-1', sender: 'user', text: 'Ancien message sans date', channel: 'sms' },
    { id: 'old-2', sender: 'pauline', text: 'Ancienne réponse sans date', emotion: 'neutre', channel: 'sms' },
    makeTimedMessage(pc, 'user', 'Bonne nuit Pauline', prevMs),
    makeTimedMessage(pc, 'pauline', 'Bonne nuit mon cœur', prevMs + 12000),
  ];

  // Simule une fermeture complète puis réouverture depuis localStorage (sérialisation JSON)
  const rawStorage = JSON.stringify(storedBeforeClose);
  const reloaded = JSON.parse(rawStorage);
  assert.equal(reloaded[0].createdAt, undefined);
  assert.equal(reloaded[1].createdAt, undefined);
  assert.equal(reloaded[2].createdAt, prevMs);
  assert.equal(reloaded[3].createdAt, prevMs + 12000);

  const payload = pc.buildPaulineGeminiPayload({
    userMessage: 'Bonjour !',
    userName: 'Alex',
    messages: reloaded,
    memories: [],
    events: [],
    now: nowMs,
  });
  assert.match(payload.systemInstruction, /Horodatage inconnu — ancien message/);
  assert.match(payload.contents[0].parts[0].text, /\[Ancien message sans horodatage · SMS\]/);
  assert.match(payload.systemInstruction, /Attitude temporelle \(retour le lendemain après une pause de plusieurs heures\)/);
  assert.match(payload.systemInstruction, /11 heures et 44 minutes/);
});

test('4. Changement heure d’été / heure d’hiver Europe/Paris et protection contre les écarts négatifs', () => {
  const pc = loadPaulineContext();

  // Passage été : 2026-03-29 01:50 CET -> 03:10 CEST = 20 minutes réelles
  const springBefore = Date.UTC(2026, 2, 29, 0, 50, 0);
  const springAfter = Date.UTC(2026, 2, 29, 1, 10, 0);
  assert.equal(pc.getParisParts(new Date(springBefore)).timeStr, '01:50');
  assert.equal(pc.getParisParts(new Date(springAfter)).timeStr, '03:10');
  const springClock = pc.getRealtimeClockContext(springBefore, springAfter);
  assert.equal(springClock.elapsedExactLabel, '20 minutes');
  assert.equal(pc.classifyElapsedTimeRegime(springClock).regime, 'intermediate_pause');

  // Passage été à cheval sur minuit : 2026-03-28 23:30 CET -> 2026-03-29 03:15 CEST = 2 h 45 réelles
  const springCrossPrev = pc.parisDateTimeToEpochMs('2026-03-28', '23:30');
  const springCrossNow = pc.parisDateTimeToEpochMs('2026-03-29', '03:15');
  const springCrossClock = pc.getRealtimeClockContext(springCrossPrev, springCrossNow);
  assert.equal(springCrossClock.elapsedExactLabel, '2 heures et 45 minutes');
  assert.equal(pc.classifyElapsedTimeRegime(springCrossClock).regime, 'next_day');

  // Passage hiver : 2026-10-25 02:50 CEST -> 02:10 CET = 20 minutes réelles
  const fallBefore = Date.UTC(2026, 9, 25, 0, 50, 0);
  const fallAfter = Date.UTC(2026, 9, 25, 1, 10, 0);
  assert.equal(pc.getParisParts(new Date(fallBefore)).timeStr, '02:50');
  assert.equal(pc.getParisParts(new Date(fallAfter)).timeStr, '02:10');
  const fallClock = pc.getRealtimeClockContext(fallBefore, fallAfter);
  assert.equal(fallClock.elapsedExactLabel, '20 minutes');
  assert.equal(pc.classifyElapsedTimeRegime(fallClock).regime, 'intermediate_pause');

  // Passage hiver sur 25 h réelles (2026-10-24 12:00 -> 2026-10-25 12:00) : >= 24 h
  const fallDayPrev = pc.parisDateTimeToEpochMs('2026-10-24', '12:00');
  const fallDayNow = pc.parisDateTimeToEpochMs('2026-10-25', '12:00');
  const fallDayClock = pc.getRealtimeClockContext(fallDayPrev, fallDayNow);
  assert.equal(fallDayClock.elapsedExactLabel, '1 jour et 1 heure');
  assert.equal(pc.classifyElapsedTimeRegime(fallDayClock).regime, 'one_day_plus');

  // Horloge téléphone reculée (écart négatif) : jamais de durée négative
  const backClock = pc.getRealtimeClockContext(springAfter, springBefore);
  assert.equal(backClock.elapsedMs, null);
  assert.equal(pc.classifyElapsedTimeRegime(backClock), null);
});

test('5. Repli state.lastExchangeAt avec historique non horodaté sans jamais écraser un horodatage valide', () => {
  const pc = loadPaulineContext();
  const appSrc = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const fnMatch = appSrc.match(/function resolvePreviousSubstantialExchangeMs\(priorMessages\) \{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, 'resolvePreviousSubstantialExchangeMs introuvable dans app.js');

  const lastExMs = pc.parisDateTimeToEpochMs('2026-12-27', '18:00');
  const historyMs = pc.parisDateTimeToEpochMs('2026-12-28', '10:00');
  const nowMs = pc.parisDateTimeToEpochMs('2026-12-28', '12:00');

  // Cas A : avec PaulineContext disponible
  const sandboxA = {
    window: { PaulineContext: pc },
    state: { lastExchangeAt: lastExMs },
    resolveMsgEpochMs: (v) => pc.resolveMessageEpochMs(v),
  };
  vm.createContext(sandboxA);
  vm.runInContext(fnMatch[0], sandboxA);

  const untimestampedHistory = [
    { id: 'u1', sender: 'user', text: 'Ancien message sans date', channel: 'sms' },
    { id: 'p1', sender: 'pauline', text: 'Ancienne réponse sans date', emotion: 'neutre', channel: 'sms' },
  ];
  assert.equal(sandboxA.resolvePreviousSubstantialExchangeMs([]), lastExMs);
  assert.equal(sandboxA.resolvePreviousSubstantialExchangeMs(untimestampedHistory), lastExMs);

  const timestampedHistory = [
    makeTimedMessage(pc, 'user', 'Salut', historyMs),
  ];
  assert.equal(
    sandboxA.resolvePreviousSubstantialExchangeMs(timestampedHistory),
    historyMs,
    'Un horodatage valide dans l’historique ne doit jamais être remplacé par lastExchangeAt'
  );

  // Vérifie que timelineBlock et contents reflètent aussi le repli lastExchangeAt
  const fallbackPayload = pc.buildPaulineGeminiPayload({
    userMessage: 'Bonjour !',
    userName: 'Alex',
    messages: untimestampedHistory,
    previousExchangeAt: lastExMs,
    memories: [],
    events: [],
    now: nowMs,
  });
  assert.match(fallbackPayload.systemInstruction, /\+18 heures depuis le dernier échange connu/);
  assert.match(fallbackPayload.contents[fallbackPayload.contents.length - 1].parts[0].text, /\+18 heures depuis le dernier message/);

  // Cas B : sans PaulineContext (chemin de secours interne dans app.js)
  const sandboxB = {
    window: {},
    state: { lastExchangeAt: lastExMs },
    resolveMsgEpochMs: (v) => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (v && typeof v === 'object' && typeof v.createdAt === 'number' && Number.isFinite(v.createdAt)) {
        return v.createdAt;
      }
      return null;
    },
  };
  vm.createContext(sandboxB);
  vm.runInContext(fnMatch[0], sandboxB);
  assert.equal(sandboxB.resolvePreviousSubstantialExchangeMs(untimestampedHistory), lastExMs);
  assert.equal(sandboxB.resolvePreviousSubstantialExchangeMs([{ sender: 'user', text: 'Récent', createdAt: historyMs }]), historyMs);
});

test('6. Allègement des métadonnées dans contents, conservation SMS/appel vocal et format JSON {emotion, reply}', () => {
  const pc = loadPaulineContext();
  const day1 = pc.parisDateTimeToEpochMs('2026-12-27', '22:00');
  const day2 = pc.parisDateTimeToEpochMs('2026-12-28', '09:00');

  const msgs = [
    makeTimedMessage(pc, 'user', 'Msg 1 jour 1', day1, { channel: 'sms' }),
    makeTimedMessage(pc, 'pauline', 'Rep 1 jour 1', day1 + 10000, { channel: 'sms' }),
    makeTimedMessage(pc, 'user', 'Msg 2 jour 1', day1 + 60000, { channel: 'sms' }),
    makeTimedMessage(pc, 'pauline', 'Rep 2 jour 1', day1 + 70000, { channel: 'sms' }),
    makeTimedMessage(pc, 'user', 'Msg 1 jour 2', day2, { channel: 'voice' }),
    makeTimedMessage(pc, 'pauline', 'Rep 1 jour 2', day2 + 10000, { channel: 'voice' }),
    makeTimedMessage(pc, 'user', 'Msg 2 jour 2', day2 + 45000, { channel: 'voice' }),
  ];

  const payload = pc.buildPaulineGeminiPayload({
    userMessage: 'Tu m’entends ?',
    userName: 'Alex',
    messages: msgs,
    memories: [],
    events: [],
    now: day2 + 75000,
    voiceMode: true,
  });

  // Fuseau présent dans systemInstruction (déclaré une fois), absent des en-têtes individuels de contents
  assert.match(payload.systemInstruction, /HORLOGE EUROPE\/PARIS/);
  const contentsJson = JSON.stringify(payload.contents);
  assert.equal(contentsJson.includes('Europe/Paris'), false, 'Europe/Paris ne doit plus être répété sur chaque message de contents');

  // Date affichée au premier message de chaque jour, pas répétée le même jour
  const user0 = payload.contents[0].parts[0].text;
  const user1 = payload.contents[2].parts[0].text;
  const user2 = payload.contents[4].parts[0].text;
  const userLast = payload.contents[6].parts[0].text;
  assert.match(user0, /^\[2026-12-27 \(dimanche\) · 22:00 · SMS\]/);
  assert.match(user1, /^\[22:01 · SMS\]/);
  assert.match(user2, /^\[2026-12-28 \(lundi\) · 09:00 · appel vocal\]/);
  assert.match(userLast, /^\[09:00 · appel vocal\]/);
  assert.match(userLast, /\[09:01 — MAINTENANT · \+30 secondes depuis le dernier message · APPEL VOCAL EN DIRECT\]/);

  // Format JSON { emotion, reply } conservé
  assert.match(payload.systemInstruction, /\{ "emotion": "<valeur_parmi_les_10>", "reply": "/);
  const parsed = pc.parsePaulineChatResponse('{"emotion":"tendresse","reply":"Oui je t’entends bien !"}');
  assert.deepEqual(
    { emotion: parsed.emotion, reply: parsed.reply },
    { emotion: 'tendresse', reply: 'Oui je t’entends bien !' }
  );
});
