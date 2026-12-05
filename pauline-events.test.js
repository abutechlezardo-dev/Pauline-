const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function loadPaulineContextHarness() {
  const code = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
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
  vm.runInContext(code, ctx, { filename: 'pwa/pauline-context.js' });
  return windowObj.PaulineContext;
}

function makeIdFactory() {
  let seq = 0;
  return () => {
    seq += 1;
    return `ev-${seq}`;
  };
}

test('Annonce multi-étapes crée un seul événement PRÉVU à 3 étapes sans anticiper Auchan ni polluer sur phrases neutres', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const baseMs = Date.UTC(2026, 6, 15, 11, 0, 0); // 13:00 Paris
  const state = { events: [], memories: [], memoryUsage: {} };

  // Phrases conversationnelles ordinaires ne doivent pas créer d'événement
  const noop1 = pc.syncEventsFromUserMessage("Je vais mieux aujourd'hui mon cœur.", state, createId, baseMs);
  assert.equal(noop1.eventsChanged, false);
  const noop2 = pc.syncEventsFromUserMessage('Je vais te dire quelque chose de drôle.', state, createId, baseMs);
  assert.equal(noop2.eventsChanged, false);
  assert.equal(state.events.length, 0);

  // Annonce du trajet composite
  const res = pc.syncEventsFromUserMessage(
    "Je vais chercher ma mère pour l'emmener faire des courses à Auchan.",
    state,
    createId,
    baseMs
  );
  assert.equal(res.eventsChanged, true);
  assert.equal(state.events.length, 1);

  const ev = state.events[0];
  assert.equal(ev.status, 'planned');
  assert.ok(ev.people.includes('maman'));
  assert.equal(ev.steps.length, 3);
  assert.deepEqual(
    [...ev.steps.map((s) => s.status)],
    ['pending', 'pending', 'pending']
  );
  assert.match(ev.steps[0].label, /chercher ma mère/i);
  assert.match(ev.steps[1].label, /Aller à Auchan/i);
  assert.match(ev.steps[2].label, /courses à Auchan/i);

  const formatted = pc.formatEventsForPrompt(state.events, new Date(baseMs + 10 * 60000), []);
  assert.match(formatted, /PRÉVU \(NON COMMENCÉ/);
  assert.match(formatted, /1\. ○ \[À VENIR — NON COMMENCÉ\]/);
  assert.match(formatted, /Étape actuelle attendue : « Aller chercher ma mère »/);
  assert.match(formatted, /NE JAMAIS poser de question sur les étapes suivantes/i);
});

test('Progression séquentielle complète : départ -> récupération -> route -> arrivée -> courses terminées', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 12, 0, 0); // 14:00 Paris
  const state = { events: [], memories: [], memoryUsage: {} };

  pc.syncEventsFromUserMessage(
    "Je vais chercher ma mère pour l'emmener faire des courses à Auchan.",
    state,
    createId,
    t0
  );
  const ev = state.events[0];

  // 1. "Je suis parti." -> étape 1 en cours, étapes 2 et 3 non commencées
  const r1 = pc.syncEventsFromUserMessage('Je suis parti.', state, createId, t0 + 10 * 60000);
  assert.equal(r1.eventsChanged, true);
  assert.equal(ev.status, 'in_progress');
  assert.equal(ev.steps[0].status, 'in_progress');
  assert.equal(ev.steps[1].status, 'pending');
  assert.equal(ev.steps[2].status, 'pending');

  // 2. "Je viens de la récupérer." -> étape 1 done, état global 'partial', Auchan toujours pending
  const r2 = pc.syncEventsFromUserMessage('Je viens de la récupérer.', state, createId, t0 + 25 * 60000);
  assert.equal(r2.eventsChanged, true);
  assert.equal(ev.status, 'partial');
  assert.equal(ev.steps[0].status, 'done');
  assert.equal(ev.steps[1].status, 'pending');
  assert.equal(ev.steps[2].status, 'pending');

  // 3. "On prend la route pour Auchan." -> étape 2 in_progress, courses toujours pending
  const r3 = pc.syncEventsFromUserMessage('On prend la route pour Auchan.', state, createId, t0 + 30 * 60000);
  assert.equal(r3.eventsChanged, true);
  assert.equal(ev.status, 'in_progress');
  assert.equal(ev.steps[0].status, 'done');
  assert.equal(ev.steps[1].status, 'in_progress');
  assert.equal(ev.steps[2].status, 'pending');

  // 4. "On est arrivés." -> étape 2 done, état global 'partial', courses STILL pending
  const r4 = pc.syncEventsFromUserMessage('On est arrivés.', state, createId, t0 + 48 * 60000);
  assert.equal(r4.eventsChanged, true);
  assert.equal(ev.status, 'partial');
  assert.equal(ev.steps[0].status, 'done');
  assert.equal(ev.steps[1].status, 'done');
  assert.equal(ev.steps[2].status, 'pending');

  const promptAtArrival = pc.formatEventsForPrompt(state.events, new Date(t0 + 50 * 60000), []);
  assert.match(promptAtArrival, /ÉTAPE INTERMÉDIAIRE ACCOMPLIE/);
  assert.match(promptAtArrival, /2\. ✓ \[CONFIRMÉ FAIT/);
  assert.match(promptAtArrival, /3\. ○ \[À VENIR — NON COMMENCÉ\]/);
  assert.match(promptAtArrival, /Étape actuelle attendue : « Faire des courses à Auchan »/);

  // 5. "On a terminé les courses." -> étape 3 done, état global 'done'
  const r5 = pc.syncEventsFromUserMessage('On a terminé les courses.', state, createId, t0 + 85 * 60000);
  assert.equal(r5.eventsChanged, true);
  assert.equal(ev.status, 'done');
  assert.deepEqual(
    [...ev.steps.map((s) => s.status)],
    ['done', 'done', 'done']
  );
  assert.equal(state.events.length, 1, 'Aucune duplication pendant tout le cycle');
});

test('Négations, départs futurs et simple écoulement du temps ne font jamais avancer un événement non confirmé', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 11, 30, 0); // 13:30 Paris

  const state = {
    events: [
      {
        id: 'ev-plan',
        title: 'Aller chercher ma mère puis Aller à Auchan · Faire des courses à Auchan',
        status: 'planned',
        scheduledDate: '2026-07-15',
        scheduledTime: '14:00',
        scheduledPeriod: 'après-midi',
        scheduledAtMs: Date.UTC(2026, 6, 15, 12, 0, 0),
        durationMinutes: 60,
        steps: [
          { id: 'step-1', label: 'Aller chercher ma mère', status: 'pending', confirmedAt: null },
          { id: 'step-2', label: 'Aller à Auchan', status: 'pending', confirmedAt: null },
          { id: 'step-3', label: 'Faire des courses à Auchan', status: 'pending', confirmedAt: null },
        ],
        createdAt: t0,
        updatedAt: t0,
      },
    ],
    memories: [],
    memoryUsage: {},
  };

  // Phrases négatives ou futures ne doivent pas marquer "in_progress"
  const neg = pc.syncEventsFromUserMessage('Je ne suis pas encore parti, je pars dans 20 minutes.', state, createId, t0 + 20 * 60000);
  assert.equal(neg.eventsChanged, false);
  assert.equal(state.events[0].status, 'planned');
  assert.equal(state.events[0].steps[0].status, 'pending');

  // +45 min et +3h après l'horaire prévu (et après durationMinutes=60) : JAMAIS promu en cours ni terminé !
  const promptAfter45 = pc.formatEventsForPrompt(state.events, new Date(Date.UTC(2026, 6, 15, 12, 45, 0)), []);
  assert.match(promptAfter45, /HORAIRE DÉPASSÉ DEPUIS .* SANS CONFIRMATION \(TOUJOURS NON COMMENCÉ\)/);
  assert.doesNotMatch(promptAfter45, /EN COURS CONFIRMÉ/);
  assert.doesNotMatch(promptAfter45, /ÉVÉNEMENTS RÉELLEMENT TERMINÉS/);

  const promptAfter3h = pc.formatEventsForPrompt(state.events, new Date(Date.UTC(2026, 6, 15, 15, 30, 0)), []);
  assert.match(promptAfter3h, /TOUJOURS NON COMMENCÉ/);
  assert.equal(state.events[0].status, 'planned');

  // Garde-fou reconcileEventStatusFromSteps : refuse 'done' si des étapes restent 'pending'
  const reconciled = pc.reconcileEventStatusFromSteps(state.events[0], 'done', t0 + 3 * 3600000);
  assert.equal(reconciled, 'planned');
});

test('Conversation longue (40+ messages hors-sujet), anti-répétition et reprise d’appel vocale gardent le contexte intact', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 11, 0, 0);

  // Plusieurs anciens événements "done" ajoutés plus récemment pourraient éclipser un événement actif sans priorisation
  const doneNoise = Array.from({ length: 12 }, (_, idx) => ({
    id: `done-${idx}`,
    title: `Ancien événement terminé ${idx + 1}`,
    status: 'done',
    updatedAt: t0 + (idx + 1) * 1000,
    createdAt: t0 + idx * 1000,
  }));

  const activeTrip = {
    id: 'active-trip',
    title: 'Aller chercher ma mère puis Aller à Auchan · Faire des courses à Auchan',
    status: 'partial',
    people: ['maman'],
    steps: [
      { id: 'step-1', label: 'Aller chercher ma mère', status: 'done', confirmedAt: t0 + 15 * 60000 },
      { id: 'step-2', label: 'Aller à Auchan', status: 'pending', confirmedAt: null },
      { id: 'step-3', label: 'Faire des courses à Auchan', status: 'pending', confirmedAt: null },
    ],
    lastConfirmedAt: t0 + 15 * 60000,
    lastConfirmedNote: 'Je viens de la récupérer.',
    createdAt: t0,
    updatedAt: t0 + 15 * 60000,
  };

  const state = {
    events: [...doneNoise, activeTrip],
    memories: [],
    memoryUsage: {},
  };

  const prioritized = pc.prioritizeEventsForContext(state.events);
  assert.equal(prioritized[0].id, 'active-trip', "L'événement en cours/partiel doit être prioritaire sur l'historique terminé");

  // 42 messages de digression dépassant la fenêtre de 24 messages récents
  const messages = [];
  for (let i = 0; i < 42; i += 1) {
    messages.push({
      sender: i % 2 === 0 ? 'user' : 'pauline',
      text: i === 41
        ? 'Et du coup tu es déjà parti chercher ta mère ou pas encore ?'
        : `Message de digression numéro ${i + 1} sur la météo et la musique.`,
      emotion: 'neutre',
      createdAtMs: t0 + (20 + i) * 60000,
    });
  }

  // Test détection d'une relance récente sur un événement planned
  const plannedEv = {
    id: 'ev-planned',
    title: 'Aller chercher ma mère',
    status: 'planned',
    people: ['maman'],
    lastConfirmedAt: t0,
    createdAt: t0,
    updatedAt: t0,
  };
  const promptWithFollowUp = pc.formatEventsForPrompt([plannedEv], new Date(t0 + 70 * 60000), messages);
  assert.match(promptWithFollowUp, /DÉJÀ DEMANDÉ RÉCEMMENT \(NE PAS RÉPÉTER\)/);

  // Reprise via appel vocal après interruption et 42 messages
  const voicePayload = pc.buildPaulineVoiceGreetingPayload({
    userName: 'Marc',
    messages,
    memories: [],
    events: state.events,
    weather: null,
    memoryUsage: {},
    now: new Date(t0 + 90 * 60000),
  });
  assert.match(voicePayload.systemInstruction, /ÉTAPE INTERMÉDIAIRE ACCOMPLIE/);
  assert.match(voicePayload.systemInstruction, /Je viens de la récupérer\./);
  assert.match(voicePayload.systemInstruction, /Étape actuelle attendue : « Aller à Auchan »/);
  assert.match(voicePayload.systemInstruction, /NE RÉPÈTE JAMAIS|NE PAS RÉPÉTER/i);
});

test('Changement de programme, report et annulation mettent à jour fidèlement étapes et statuts', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 11, 0, 0);

  // 1) Changement de programme avec détour pharmacie
  const state1 = { events: [], memories: [], memoryUsage: {} };
  pc.syncEventsFromUserMessage(
    "Je vais chercher ma mère pour l'emmener faire des courses à Auchan.",
    state1,
    createId,
    t0
  );
  pc.syncEventsFromUserMessage('Je viens de la récupérer.', state1, createId, t0 + 15 * 60000);
  const detourRes = pc.syncEventsFromUserMessage(
    "Changement de programme, on passe d'abord à la pharmacie avant d'aller à Auchan.",
    state1,
    createId,
    t0 + 20 * 60000
  );
  assert.equal(detourRes.eventsChanged, true);
  assert.equal(state1.events[0].steps[0].status, 'done');
  assert.match(state1.events[0].steps[1].label, /pharmacie/i);
  assert.equal(state1.events[0].steps[1].status, 'pending');
  assert.match(state1.events[0].steps[2].label, /Auchan/i);
  assert.equal(state1.events[0].status, 'partial');

  // 2) Report à demain à 15h
  const postponeRes = pc.syncEventsFromUserMessage(
    'Finalement on reporte les courses à demain à 15h.',
    state1,
    createId,
    t0 + 25 * 60000
  );
  assert.equal(postponeRes.eventsChanged, true);
  assert.equal(state1.events[0].status, 'postponed');
  assert.equal(state1.events[0].scheduledDate, '2026-07-16');
  assert.equal(state1.events[0].scheduledTime, '15:00');

  // 3) Annulation complète
  const state2 = { events: [], memories: [], memoryUsage: {} };
  pc.syncEventsFromUserMessage("Je vais chercher ma mère pour l'emmener faire des courses à Auchan.", state2, createId, t0);
  const cancelRes = pc.syncEventsFromUserMessage('Finalement on annule tout.', state2, createId, t0 + 5 * 60000);
  assert.equal(cancelRes.eventsChanged, true);
  assert.equal(state2.events[0].status, 'cancelled');
  assert.deepEqual(
    [...state2.events[0].steps.map((s) => s.status)],
    ['cancelled', 'cancelled', 'cancelled']
  );
});

test('Extraction Gemini : buildExtractionPrompt & applyExtractionResult dédupliquent et réconcilient les étapes', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 12, 0, 0);

  const state = {
    memories: [],
    memoryUsage: {},
    events: [
      {
        id: 'ev-auchan',
        title: 'Aller chercher ma mère puis Aller à Auchan · Faire des courses à Auchan',
        status: 'planned',
        people: ['maman'],
        steps: [
          { id: 'step-1', label: 'Aller chercher ma mère', status: 'pending', confirmedAt: null },
          { id: 'step-2', label: 'Aller à Auchan', status: 'pending', confirmedAt: null },
          { id: 'step-3', label: 'Faire des courses à Auchan', status: 'pending', confirmedAt: null },
        ],
        createdAt: t0,
        updatedAt: t0,
      },
    ],
  };

  const extPrompt = pc.buildExtractionPrompt({
    userMessage: 'Je viens de la récupérer.',
    paulineReply: 'Super mon cœur, embrasse ta maman pour moi !',
    existingMemories: state.memories,
    existingEvents: state.events,
    recentMessages: [
      { sender: 'user', text: 'Je vais chercher maman pour aller à Auchan.' },
      { sender: 'pauline', text: "D'accord mon amour, dis-moi quand tu l'as récupérée !" },
    ],
    now: new Date(t0 + 15 * 60000),
  });
  assert.match(extPrompt, /\[ev-auchan\] \(planned\)/);
  assert.match(extPrompt, /step-1:Aller chercher ma mère\(pending\)/);
  assert.match(extPrompt, /Contexte récent :/);

  // Même si Gemini renvoie action="create" ou un souvenir redondant, applyExtractionResult déduplique et réconcilie
  const applied = pc.applyExtractionResult(
    {
      newMemories: [
        {
          title: 'Courses à Auchan avec maman',
          detail: 'Aller chercher sa mère et faire des courses à Auchan.',
        },
        {
          title: 'Allergie pollen',
          detail: 'Est sensible au pollen au printemps.',
        },
      ],
      eventUpdates: [
        {
          action: 'create',
          title: 'Courses à Auchan avec maman',
          status: 'done', // Tentative erronée de marquer done alors que step-2 et step-3 restent pending
          stepUpdates: [{ id: 'step-1', status: 'done' }],
          lastConfirmedNote: 'Maman récupérée',
        },
      ],
    },
    state,
    createId,
    t0 + 15 * 60000
  );

  assert.equal(state.events.length, 1, 'Aucun doublon créé malgré action="create"');
  assert.equal(state.events[0].status, 'partial', 'Réconcilié à partial car step-2 et step-3 restent pending');
  assert.equal(state.events[0].steps[0].status, 'done');
  assert.equal(state.events[0].steps[1].status, 'pending');
  assert.equal(state.events[0].steps[2].status, 'pending');
  assert.equal(applied.addedMemories.length, 1, 'Le trajet actif ne doit pas être dupliqué dans newMemories');
  assert.equal(state.memories[0].title, 'Allergie pollen');
});

test('Câblage pwa/app.js et préservation stricte des fichiers protégés', () => {
  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSource.includes('pendingExtractionPromise: null'), 'state.pendingExtractionPromise requis');
  assert.ok(appSource.includes('syncEventsFromUserMessage('), 'pre-sync client requise avant génération de réponse');
  assert.ok(appSource.includes('priorMessages.slice(-6)'), 'recentMessages transmis à syncEventsFromUserMessage');
  assert.ok(appSource.includes('sanitizePersistedEvents'), 'assainissement des événements restaurés requis');
  assert.ok(appSource.includes('recentMessages: Array.isArray(priorMessagesSnapshot)'), 'recentMessages requis dans extraction');
  assert.ok(appSource.includes('const PIPER_LOOKAHEAD_CHUNKS = 4;'));
  assert.ok(appSource.includes('function createPiperAudioQueue('));

  const piperWorkerSource = fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8');
  const speechSource = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeStat = fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js'));
  assert.ok(piperWorkerSource.includes('resolveSafeInferenceScales'), 'pwa/piper-worker.js intact');
  assert.ok(speechSource.includes('segmentExpressiveSpeech'), 'pwa/pauline-speech.js intact');
  assert.equal(voiceModeStat.size, 46314, 'pwa/pauline-voice-mode.js doit rester strictement intact');
});

test('Audit 1 : Synchronisation locale puis extraction Gemini même message sans doublon d’événement ni d’étape, et protection contre extraction ancienne', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 11, 0, 0);
  const state = { events: [], memories: [], memoryUsage: {} };

  // 1) Tour 1 : sync locale crée l'événement et ses 3 étapes
  const r1 = pc.syncEventsFromUserMessage(
    "Je vais chercher ma mère pour l'emmener faire des courses à Auchan.",
    state,
    createId,
    t0
  );
  assert.equal(r1.eventsChanged, true);
  assert.equal(state.events.length, 1);

  // Extraction Gemini du même tour avec action="create" et libellés légèrement reformulés ("maman" vs "ma mère")
  pc.applyExtractionResult(
    {
      eventUpdates: [
        {
          action: 'create',
          title: 'Récupérer maman et courses à Auchan',
          status: 'planned',
          people: ['maman'],
          steps: [
            { label: 'Aller chercher maman', status: 'pending' },
            { label: 'Aller à Auchan', status: 'pending' },
            { label: 'Faire les courses à Auchan', status: 'pending' },
          ],
        },
      ],
    },
    state,
    createId,
    t0
  );
  assert.equal(state.events.length, 1, 'Aucun second événement créé');
  assert.equal(state.events[0].steps.length, 3, 'Aucune duplication des 3 étapes');

  // 2) Tour 2 à t1 : l'utilisateur confirme la récupération
  const t1 = t0 + 15 * 60000;
  pc.syncEventsFromUserMessage("Ça y est, je l'ai récupérée.", state, createId, t1);
  assert.equal(state.events[0].status, 'partial');
  assert.equal(state.events[0].steps[0].status, 'done');
  assert.equal(state.events[0].lastConfirmedAt, t1);

  // Une extraction retardée issue de t0 (ou une extraction du même tour t1 sans stepUpdates renvoyant planned) ne doit PAS écraser !
  pc.applyExtractionResult(
    {
      eventUpdates: [
        {
          action: 'update',
          targetId: state.events[0].id,
          title: 'Ancienne vue t0',
          status: 'planned',
          steps: [
            { label: 'Aller chercher maman', status: 'pending' },
            { label: 'Aller à Auchan', status: 'pending' },
            { label: 'Faire les courses à Auchan', status: 'pending' },
          ],
          lastConfirmedNote: 'Annoncé à t0',
        },
      ],
    },
    state,
    createId,
    t0 // timestamp antérieur à t1 !
  );
  assert.equal(state.events[0].status, 'partial', 'Une extraction plus ancienne ne doit pas rétrograder partial -> planned');
  assert.equal(state.events[0].steps[0].status, 'done', 'Une extraction plus ancienne ne doit pas effacer une étape confirmée');
  assert.equal(state.events[0].lastConfirmedAt, t1);

  // Même à t1 (même tour), une extraction générique renvoyant planned ne doit pas rétrograder partial/done
  pc.applyExtractionResult(
    {
      eventUpdates: [
        {
          action: 'create',
          title: 'Aller chercher maman et Auchan',
          status: 'planned',
          steps: [
            { label: 'Chercher maman', status: 'pending' },
            { label: 'Aller à Auchan', status: 'pending' },
            { label: 'Faire les courses à Auchan', status: 'pending' },
          ],
        },
      ],
    },
    state,
    createId,
    t1
  );
  assert.equal(state.events[0].status, 'partial');
  assert.equal(state.events[0].steps[0].status, 'done');
  assert.equal(state.events[0].steps.length, 3);
});

test('Audit 2 : Confirmations courtes sur plusieurs événements actifs (rattachement contextuel et refus en cas d’ambiguïté réelle)', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 11, 0, 0);

  // Cas A : deux événements actifs ("Auchan/maman" et "Rendez-vous garagiste"), départagés par le contexte récent
  const makeTwoEvents = () => [
    {
      id: 'ev-auchan',
      title: 'Aller chercher ma mère puis Aller à Auchan · Faire des courses à Auchan',
      status: 'planned',
      people: ['maman'],
      steps: [
        { id: 'step-1', label: 'Aller chercher ma mère', status: 'pending', confirmedAt: null },
        { id: 'step-2', label: 'Aller à Auchan', status: 'pending', confirmedAt: null },
        { id: 'step-3', label: 'Faire des courses à Auchan', status: 'pending', confirmedAt: null },
      ],
      createdAt: t0,
      updatedAt: t0,
      lastConfirmedAt: t0,
    },
    {
      id: 'ev-garage',
      title: 'Déposer la voiture au garage',
      status: 'planned',
      people: [],
      steps: [],
      createdAt: t0 + 1000,
      updatedAt: t0 + 1000,
      lastConfirmedAt: t0 + 1000,
    },
  ];

  // Test des 6 formulations courtes avec contexte récent pointant vers ev-garage vs ev-auchan
  const recentGarage = [
    { sender: 'user', text: 'Je file déposer ma voiture au garage tout à l’heure.' },
    { sender: 'pauline', text: 'D’accord mon cœur, tiens-moi au courant quand tu pars au garage !' },
  ];
  const recentAuchan = [
    { sender: 'pauline', text: 'Et du coup pour ta mère et Auchan, tu es prêt ?' },
  ];

  // 1) "On est en route." -> rattaché au garage grâce au contexte récent
  const s1 = { events: makeTwoEvents() };
  const rRoute = pc.syncEventsFromUserMessage('On est en route.', s1, createId, t0 + 5000, recentGarage);
  assert.equal(rRoute.eventsChanged, true);
  assert.equal(s1.events[1].status, 'in_progress');
  assert.equal(s1.events[0].status, 'planned', "L'autre événement ne doit pas bouger");

  // 2) "Ça y est, je l'ai récupérée." -> rattaché à Auchan/maman (pronom féminin + maman)
  const s2 = { events: makeTwoEvents() };
  const rPickup = pc.syncEventsFromUserMessage("Ça y est, je l'ai récupérée.", s2, createId, t0 + 10000, []);
  assert.equal(rPickup.eventsChanged, true);
  assert.equal(s2.events[0].status, 'partial');
  assert.equal(s2.events[0].steps[0].status, 'done');
  assert.equal(s2.events[1].status, 'planned');

  // 3) "On est arrivés." -> rattaché à Auchan (en cours sur étape 2) sans terminer les courses
  s2.events[0].steps[1].status = 'in_progress';
  s2.events[0].status = 'in_progress';
  const rArr = pc.syncEventsFromUserMessage('On est arrivés.', s2, createId, t0 + 20000, recentAuchan);
  assert.equal(rArr.eventsChanged, true);
  assert.equal(s2.events[0].steps[1].status, 'done');
  assert.equal(s2.events[0].steps[2].status, 'pending');
  assert.equal(s2.events[0].status, 'partial');

  // 4) "On vient de terminer." -> achève Auchan grâce au contexte récent
  const rDone = pc.syncEventsFromUserMessage('On vient de terminer.', s2, createId, t0 + 30000, recentAuchan);
  assert.equal(rDone.eventsChanged, true);
  assert.equal(s2.events[0].status, 'done');
  assert.equal(s2.events[1].status, 'planned');

  // 5) "Finalement, on ira demain." -> reporte le garage grâce au contexte récent
  const s3 = { events: makeTwoEvents() };
  const rPost = pc.syncEventsFromUserMessage('Finalement, on ira demain.', s3, createId, t0 + 40000, recentGarage);
  assert.equal(rPost.eventsChanged, true);
  assert.equal(s3.events[1].status, 'postponed');
  assert.equal(s3.events[1].scheduledDate, '2026-07-16');
  assert.equal(s3.events[0].status, 'planned');

  // 6) "On a changé d'avis, on n'y va plus." -> annule le garage grâce au contexte récent
  const s4 = { events: makeTwoEvents() };
  const rCancel = pc.syncEventsFromUserMessage("On a changé d'avis, on n'y va plus.", s4, createId, t0 + 50000, recentGarage);
  assert.equal(rCancel.eventsChanged, true);
  assert.equal(s4.events[1].status, 'cancelled');
  assert.equal(s4.events[0].status, 'planned');

  // Cas B : Ambiguïté réelle -> 2 événements 'planned' sans aucun contexte récent discriminant
  const sAmb = { events: makeTwoEvents() };
  const rAmb1 = pc.syncEventsFromUserMessage('On est en route.', sAmb, createId, t0 + 60000, []);
  const rAmb2 = pc.syncEventsFromUserMessage('Finalement, on ira demain.', sAmb, createId, t0 + 61000, []);
  const rAmb3 = pc.syncEventsFromUserMessage("On a changé d'avis, on n'y va plus.", sAmb, createId, t0 + 62000, []);
  const rAmb4 = pc.syncEventsFromUserMessage('On vient de terminer.', sAmb, createId, t0 + 63000, []);
  assert.equal(rAmb1.eventsChanged, false);
  assert.equal(rAmb1.ambiguous, true);
  assert.equal(rAmb2.eventsChanged, false);
  assert.equal(rAmb2.ambiguous, true);
  assert.equal(rAmb3.eventsChanged, false);
  assert.equal(rAmb3.ambiguous, true);
  assert.equal(rAmb4.eventsChanged, false);
  assert.equal(rAmb4.ambiguous, true);
  // Aucun des deux événements ne doit avoir été modifié arbitrairement
  assert.equal(sAmb.events[0].status, 'planned');
  assert.equal(sAmb.events[1].status, 'planned');

  const ambPrompt = pc.buildPaulineSystemInstruction({
    userMessage: 'On est en route.',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: sAmb.events,
    now: new Date(t0 + 60000),
  });
  assert.match(ambPrompt, /AMBIGUÏTÉ RÉELLE SUR CE MESSAGE/i);
  assert.match(ambPrompt, /demande gentiment/i);
});

test('Audit 3 : Persistance après fermeture et réouverture (active/partial/planned/done, corruption null, reprise vocale)', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t0 = Date.UTC(2026, 6, 15, 16, 0, 0); // 18:00 Paris
  const nextMorning = Date.UTC(2026, 6, 16, 7, 30, 0); // 09:30 Paris le lendemain

  // Simulation d'une session active avant fermeture
  const stateBeforeClose = {
    events: [
      {
        id: 'ev-partial',
        title: 'Aller chercher ma mère puis Aller à Auchan · Faire des courses à Auchan',
        status: 'partial',
        people: ['maman'],
        steps: [
          { id: 'step-1', label: 'Aller chercher ma mère', status: 'done', confirmedAt: t0 },
          { id: 'step-2', label: 'Aller à Auchan', status: 'pending', confirmedAt: null },
          { id: 'step-3', label: 'Faire des courses à Auchan', status: 'pending', confirmedAt: null },
        ],
        lastConfirmedAt: t0,
        lastConfirmedNote: 'Maman récupérée.',
        createdAt: t0 - 600000,
        updatedAt: t0,
      },
      {
        id: 'ev-planned',
        title: 'Rendez-vous dentiste',
        status: 'planned',
        scheduledDate: '2026-07-15',
        scheduledTime: '19:00',
        scheduledAtMs: Date.UTC(2026, 6, 15, 17, 0, 0),
        steps: [],
        createdAt: t0 - 1200000,
        updatedAt: t0 - 1200000,
      },
      {
        id: 'ev-done',
        title: 'Passer à la poste',
        status: 'done',
        outcome: 'Colis envoyé',
        createdAt: t0 - 7200000,
        updatedAt: t0 - 3600000,
      },
    ],
  };

  // Sauvegarde JSON localStorage -> fermeture PWA -> réouverture le lendemain matin
  const persistedJson = JSON.stringify(stateBeforeClose.events);
  const parsedBack = JSON.parse(persistedJson);
  const restoredEvents = pc.sanitizePersistedEvents(parsedBack);

  assert.equal(restoredEvents.length, 3);
  const restoredPartial = restoredEvents.find((e) => e.id === 'ev-partial');
  const restoredPlanned = restoredEvents.find((e) => e.id === 'ev-planned');
  const restoredDone = restoredEvents.find((e) => e.id === 'ev-done');

  assert.equal(restoredPartial.status, 'partial');
  assert.equal(restoredPartial.steps[0].status, 'done');
  assert.equal(restoredPartial.steps[0].confirmedAt, t0);
  assert.equal(restoredPartial.steps[1].status, 'pending');
  assert.equal(restoredPlanned.status, 'planned', "L'événement prévu reste planned après réouverture");
  assert.equal(restoredDone.status, 'done', "L'événement terminé ne redevient jamais actif");

  // Reprise de conversation vocale après réouverture le lendemain matin
  const greetingPayload = pc.buildPaulineVoiceGreetingPayload({
    userName: 'Marc',
    messages: [],
    memories: [],
    events: restoredEvents,
    weather: null,
    memoryUsage: {},
    now: new Date(nextMorning),
  });
  assert.match(greetingPayload.systemInstruction, /ÉTAPE INTERMÉDIAIRE ACCOMPLIE/);
  assert.match(greetingPayload.systemInstruction, /1\. ✓ \[CONFIRMÉ FAIT/);
  assert.match(greetingPayload.systemInstruction, /Étape actuelle attendue : « Aller à Auchan »/);
  assert.match(greetingPayload.systemInstruction, /HORAIRE DÉPASSÉ DEPUIS .* SANS CONFIRMATION \(TOUJOURS NON COMMENCÉ\)/);
  assert.match(greetingPayload.systemInstruction, /Événements RÉELLEMENT TERMINÉS[\s\S]*Passer à la poste/);

  // Entrées corrompues ou nulles dans localStorage -> assainies sans crash
  assert.deepEqual([...pc.sanitizePersistedEvents(null)], []);
  assert.deepEqual([...pc.sanitizePersistedEvents({ bad: true })], []);
  assert.equal(pc.sanitizePersistedEvents([null, { id: 'x', title: '' }, restoredPartial]).length, 1);

  // Après réouverture, l'utilisateur peut continuer sur la suite ("On prend la route pour Auchan.")
  const resumedState = { events: restoredEvents };
  const rResume = pc.syncEventsFromUserMessage('On prend la route pour Auchan.', resumedState, createId, nextMorning, []);
  assert.equal(rResume.eventsChanged, true);
  assert.equal(restoredPartial.steps[1].status, 'in_progress');
});

function parisEpochMs(isoDate, hhmm) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const utcGuess = Date.UTC(y, m - 1, d, hh, mm, 0);
  const probe = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(utcGuess));
  const map = {};
  probe.forEach((p) => {
    if (p.type !== 'literal') map[p.type] = p.value;
  });
  const gotUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), Number(map.hour) % 24, Number(map.minute), 0);
  return utcGuess - (gotUtc - utcGuess);
}

function createVoiceAndAppHarness({
  initialNowMs,
  initialMessages = [],
  initialEvents = [],
  initialLastExchangeAt = null,
  delayChatMs = 0,
}) {
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');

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

  function makeClassList() {
    const set = new Set();
    return {
      add: (...names) => names.forEach((n) => set.add(n)),
      remove: (...names) => names.forEach((n) => set.delete(n)),
      toggle: (name, force) => {
        if (force === undefined) {
          if (set.has(name)) { set.delete(name); return false; }
          set.add(name); return true;
        }
        if (force) set.add(name); else set.delete(name);
        return Boolean(force);
      },
      contains: (name) => set.has(name),
    };
  }
  function makeDomEl(id) {
    const attrs = {};
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      placeholder: '',
      disabled: false,
      title: '',
      style: {},
      dataset: {},
      scrollHeight: 40,
      scrollTop: 0,
      classList: makeClassList(),
      children: [],
      appendChild(c) { this.children.push(c); return c; },
      append(...items) { this.children.push(...items); },
      prepend(...items) { this.children.unshift(...items); },
      remove() {},
      focus() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] || null; },
      addEventListener() {},
    };
  }

  const storageMap = new Map();
  storageMap.set('pauline_pwa_settings_v1', JSON.stringify({ apiKey: 'test-key', userName: 'Marc', voiceEnabled: false }));
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify(initialMessages));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify(initialEvents));
  if (initialLastExchangeAt !== null) {
    storageMap.set('pauline_pwa_last_exchange_at_v1', JSON.stringify(initialLastExchangeAt));
  }

  const domMap = new Map();
  const getEl = (id) => {
    if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
    return domMap.get(id);
  };

  let voiceBridge = null;
  const geminiChatCalls = [];
  const geminiExtractionCalls = [];

  const windowObj = {
    location: { origin: 'https://example.test' },
    navigator: {
      onLine: true,
      userAgent: 'Mozilla/5.0',
      serviceWorker: { getRegistration: async () => null },
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    PaulineVoiceMode: {
      init(bridge) {
        voiceBridge = bridge;
      },
    },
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
              temperature_2m: 20,
              apparent_temperature: 20,
              precipitation: 0,
              rain: 0,
              weather_code: 1,
              wind_speed_10m: 6,
              wind_gusts_10m: 10,
              is_day: 1,
            },
          }),
        };
      }
      const body = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction =
        body.generationConfig && body.generationConfig.responseMimeType === 'application/json' && !body.systemInstruction;
      if (!isExtraction) {
        geminiChatCalls.push(body);
        if (delayChatMs > 0) {
          await new Promise((resolve, reject) => {
            const tid = setTimeout(resolve, delayChatMs);
            if (init && init.signal) {
              if (init.signal.aborted) {
                clearTimeout(tid);
                const ae = new Error('Aborted');
                ae.name = 'AbortError';
                reject(ae);
                return;
              }
              init.signal.addEventListener('abort', () => {
                clearTimeout(tid);
                const ae = new Error('Aborted');
                ae.name = 'AbortError';
                reject(ae);
              }, { once: true });
            }
          });
        }
        const userTxt = JSON.stringify(body.contents || []);
        const replyText = userTxt.includes('décroches le téléphone')
          ? 'Allô ? Coucou mon cœur !'
          : 'Coucou mon chéri, je t’écoute.';
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: replyText, emotion: 'tendresse' }) }] } }],
          }),
        };
      }
      geminiExtractionCalls.push(body);
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ newMemories: [], eventUpdates: [] }) }] } }],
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
  vm.runInContext(appCode, ctx, { filename: 'pwa/app.js' });

  return {
    getVoiceBridge: () => voiceBridge,
    geminiChatCalls,
    geminiExtractionCalls,
    setNowMs: (ms) => { currentNowMs = ms; },
    setDelayChatMs: (ms) => { delayChatMs = ms; },
    getMessages: () => JSON.parse(storageMap.get('pauline_pwa_messages_v1') || '[]'),
    getEvents: () => JSON.parse(storageMap.get('pauline_pwa_events_v1') || '[]'),
    getLastExchangeAt: () => {
      const raw = storageMap.get('pauline_pwa_last_exchange_at_v1');
      return raw ? JSON.parse(raw) : null;
    },
  };
}

test('Test A — Durée annoncée en cours (« parc 20 min » puis rappel 12 min plus tard, et dépassement sans auto-done)', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t1700 = parisEpochMs('2026-07-15', '17:00');
  const state = { events: [], memories: [], memoryUsage: {} };

  // 1) À 17:00 : annonce d'une activité déjà en cours avec durée et étape suivante
  const r0 = pc.syncEventsFromUserMessage(
    'Je suis au parc, je vais encore rester 20 minutes et ensuite je rentrerai chez moi.',
    state,
    createId,
    t1700
  );
  assert.equal(r0.eventsChanged, true);
  assert.equal(state.events.length, 1);

  const ev = state.events[0];
  assert.equal(ev.status, 'in_progress');
  assert.equal(ev.durationMinutes, 20);
  assert.equal(ev.lastConfirmedAt, t1700);
  assert.equal(ev.steps.length, 2);
  assert.equal(ev.steps[0].status, 'in_progress');
  assert.equal(ev.steps[0].confirmedAt, t1700);
  assert.match(ev.steps[0].label, /parc/i);
  assert.equal(ev.steps[1].status, 'pending');
  assert.match(ev.steps[1].label, /rentrer/i);

  // Vérification de la distinction stricte durationMinutes vs offsetMinutes sur les formulations françaises
  const dur1 = pc.extractFrenchTimingFromText('Je reste encore 20 minutes', t1700);
  assert.equal(dur1.durationMinutes, 20);
  assert.equal(dur1.offsetMinutes, null);
  const dur2 = pc.extractFrenchTimingFromText('Je vais marcher pendant une demi-heure', t1700);
  assert.equal(dur2.durationMinutes, 30);
  assert.equal(dur2.offsetMinutes, null);
  const dur3 = pc.extractFrenchTimingFromText('Je reste au parc pour une heure', t1700);
  assert.equal(dur3.durationMinutes, 60);
  assert.equal(dur3.offsetMinutes, null);
  const dur4 = pc.extractFrenchTimingFromText('Je vais encore attendre 10 minutes', t1700);
  assert.equal(dur4.durationMinutes, 10);
  assert.equal(dur4.offsetMinutes, null);

  // 2) À 17:12 (+12 min) : reste environ 8 min, fin estimée ~17 h 20, étape suivante non confirmée
  const t1712 = t1700 + 12 * 60000;
  const prompt1712 = pc.formatEventsForPrompt(state.events, new Date(t1712), []);
  assert.match(prompt1712, /EN COURS CONFIRMÉ/);
  assert.match(prompt1712, /DURÉE ANNONCÉE : 20 minutes/);
  assert.match(prompt1712, /TEMPS ÉCOULÉ : environ 12 minutes/);
  assert.match(prompt1712, /TEMPS RESTANT ESTIMÉ : environ 8 minutes/);
  assert.match(prompt1712, /FIN ESTIMÉE : 17 h 20/);
  assert.match(prompt1712, /2\. ○ \[À VENIR — NON COMMENCÉ\] Rentrer chez moi/);
  assert.equal(ev.status, 'in_progress');
  assert.equal(ev.steps[1].status, 'pending');

  const sys1712 = pc.buildPaulineSystemInstruction({
    userMessage: 'Coucou',
    userName: 'Marc',
    messages: [{ sender: 'user', text: 'Je suis au parc...', createdAtMs: t1700 }],
    events: state.events,
    memories: [],
    now: new Date(t1712),
  });
  assert.match(sys1712, /TEMPS RESTANT ESTIMÉ : environ 8 minutes/);
  assert.match(sys1712, /SUIVI DES DURÉES ANNONCÉES/);

  // 3) À 17:35 (+35 min, soit +15 min au-delà de la durée initiale) : dépassement signalé MAIS jamais auto-complété en done !
  const t1735 = t1700 + 35 * 60000;
  const prompt1735 = pc.formatEventsForPrompt(state.events, new Date(t1735), []);
  assert.match(prompt1735, /FIN ESTIMÉE : 17 h 20 — DÉLAI ANNONCÉ DÉPASSÉ \(depuis 15 minutes sans confirmation\)/);
  assert.equal(ev.status, 'in_progress');
  assert.equal(ev.steps[1].status, 'pending');
  assert.doesNotMatch(prompt1735, /ÉVÉNEMENTS RÉELLEMENT TERMINÉS/);
});

test('Test B — Délai futur (« dans 10 minutes » vs « pendant 30 minutes ») sans passage automatique à in_progress ou done', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t1700 = parisEpochMs('2026-07-15', '17:00');
  const state = { events: [], memories: [], memoryUsage: {} };

  // Délais futurs vs durées
  const off1 = pc.extractFrenchTimingFromText('Je rentre dans 10 minutes.', t1700);
  assert.equal(off1.offsetMinutes, 10);
  assert.equal(off1.durationMinutes, null);
  const off2 = pc.extractFrenchTimingFromText("Je pars dans un quart d'heure.", t1700);
  assert.equal(off2.offsetMinutes, 15);
  assert.equal(off2.durationMinutes, null);
  const off3 = pc.extractFrenchTimingFromText('Je passerai te voir dans deux heures.', t1700);
  assert.equal(off3.offsetMinutes, 120);
  assert.equal(off3.durationMinutes, null);

  // Annonce "Je rentre dans 10 minutes." à 17:00 -> planned à 17:10
  const res = pc.syncEventsFromUserMessage('Je rentre dans 10 minutes.', state, createId, t1700);
  assert.equal(res.eventsChanged, true);
  assert.equal(state.events.length, 1);
  const ev = state.events[0];
  assert.equal(ev.status, 'planned');
  assert.equal(ev.durationMinutes, null);
  assert.equal(ev.scheduledTime, '17:10');
  assert.equal(ev.scheduledAtMs, t1700 + 10 * 60000);

  // À 17:05 : toujours planned, prévu dans 5 minutes
  const p1705 = pc.formatEventsForPrompt(state.events, new Date(t1700 + 5 * 60000), []);
  assert.match(p1705, /PRÉVU DANS 5 MINUTES/);
  assert.equal(ev.status, 'planned');

  // À 17:15 : horaire prévu dépassé de 5 minutes, toujours planned (jamais auto-done !)
  const p1715 = pc.formatEventsForPrompt(state.events, new Date(t1700 + 15 * 60000), []);
  assert.match(p1715, /HORAIRE DÉPASSÉ DEPUIS 5 MINUTES SANS CONFIRMATION \(TOUJOURS NON COMMENCÉ\)/);
  assert.equal(ev.status, 'planned');
});

test('Test C — Appel vocal précédé d’un « Allô ? » automatique conserve l’écart réel (17h00 -> 18h30 = 1 h 30)', async () => {
  const t1700 = parisEpochMs('2026-07-15', '17:00');
  const t1830 = parisEpochMs('2026-07-15', '18:30');

  const harness = createVoiceAndAppHarness({
    initialNowMs: t1830,
    initialLastExchangeAt: t1700,
    initialMessages: [
      { id: 'm1', sender: 'user', text: 'À tout à l’heure mon cœur !', createdAtMs: t1700 - 30000, parisDate: '2026-07-15', parisTime: '16:59', timeZone: 'Europe/Paris' },
      { id: 'm2', sender: 'pauline', text: 'À tout à l’heure mon amour !', emotion: 'tendresse', createdAtMs: t1700, parisDate: '2026-07-15', parisTime: '17:00', timeZone: 'Europe/Paris' },
    ],
  });

  const bridge = harness.getVoiceBridge();
  assert.ok(bridge, 'Bridge PaulineVoiceMode initialisé');

  // 1) Décrochage appel à 18h30 -> greeting automatique "Allô ? ..."
  const greeting = await bridge.fetchVoiceGreeting();
  bridge.commitVoiceGreeting(greeting);

  const msgsAfterGreeting = harness.getMessages();
  const greetingMsg = msgsAfterGreeting[msgsAfterGreeting.length - 1];
  assert.equal(greetingMsg.isVoiceGreeting, true);
  assert.equal(harness.getLastExchangeAt(), t1700, 'Le message automatique Allô ne doit pas écraser lastExchangeAt');

  // 2) 10 secondes plus tard à 18h30, premier vrai message vocal de l'utilisateur
  harness.setNowMs(t1830 + 10000);
  await bridge.sendVoiceTurn("Coucou ma puce, comment s'est passée ta fin d'après-midi ?");

  assert.equal(harness.geminiChatCalls.length, 2);
  const firstTurnPayload = harness.geminiChatCalls[1];
  const sysPrompt = firstTurnPayload.systemInstruction.parts[0].text;
  const lastContentPart = firstTurnPayload.contents[firstTurnPayload.contents.length - 1].parts[0].text;

  assert.match(sysPrompt, /Dernier échange horodaté : aujourd'hui à 17:00 \(temps exact écoulé jusqu’à maintenant : 1 heure et 30 minutes\)/);
  assert.match(sysPrompt, /accueil automatique d'appel/);
  assert.match(lastContentPart, /MAINTENANT · \+1 heure et 30 minutes depuis le dernier véritable échange/);
});

test('Test D — Interruption (AbortError) en mode vocal préserve le message, ses durées/événements et la continuité à la reprise', async () => {
  const t1700 = parisEpochMs('2026-07-15', '17:00');
  const t1705 = parisEpochMs('2026-07-15', '17:05');
  const t1712 = parisEpochMs('2026-07-15', '17:12');

  const harness = createVoiceAndAppHarness({
    initialNowMs: t1705,
    initialLastExchangeAt: t1700,
    initialMessages: [
      { id: 'm1', sender: 'user', text: 'Je pars prendre l’air.', createdAtMs: t1700 - 15000, parisDate: '2026-07-15', parisTime: '16:59', timeZone: 'Europe/Paris' },
      { id: 'm2', sender: 'pauline', text: 'Profite bien mon cœur !', emotion: 'joie', createdAtMs: t1700, parisDate: '2026-07-15', parisTime: '17:00', timeZone: 'Europe/Paris' },
    ],
    delayChatMs: 80,
  });

  const bridge = harness.getVoiceBridge();
  const ac = new AbortController();

  // Tour vocal à 17h05 interrompu pendant la réflexion (AbortError)
  const turnPromise = bridge.sendVoiceTurn(
    'Je suis au parc, je vais encore rester 20 minutes et ensuite je rentrerai chez moi.',
    { signal: ac.signal }
  );
  setTimeout(() => ac.abort(), 15);
  await assert.rejects(turnPromise, (err) => err && err.name === 'AbortError');

  // 1) Le message interrompu doit être conservé et marqué interruptedBeforeReply, et lastExchangeAt restauré à 17h00
  const msgsAfterAbort = harness.getMessages();
  assert.equal(msgsAfterAbort.length, 3);
  assert.equal(msgsAfterAbort[2].sender, 'user');
  assert.match(msgsAfterAbort[2].text, /parc.*20 minutes/i);
  assert.equal(msgsAfterAbort[2].interruptedBeforeReply, true);
  assert.equal(harness.getLastExchangeAt(), t1700, 'lastExchangeAt ne doit pas être écrasé par un tour interrompu');

  // 2) L'événement parc (in_progress, durationMinutes=20, étape 2 pending) doit déjà être synchronisé et persisté
  const eventsAfterAbort = harness.getEvents();
  assert.equal(eventsAfterAbort.length, 1);
  assert.equal(eventsAfterAbort[0].status, 'in_progress');
  assert.equal(eventsAfterAbort[0].durationMinutes, 20);
  assert.equal(eventsAfterAbort[0].steps[0].status, 'in_progress');
  assert.equal(eventsAfterAbort[0].steps[1].status, 'pending');

  // 3) Reprise à 17h12 (+7 min depuis 17h05, +12 min depuis 17h00)
  harness.setDelayChatMs(0);
  harness.setNowMs(t1712);
  await bridge.sendVoiceTurn("Tu m'as entendu ?");

  assert.equal(harness.geminiChatCalls.length, 2);
  const resumePayload = harness.geminiChatCalls[1];
  const resumeSys = resumePayload.systemInstruction.parts[0].text;
  const resumeUserContent = resumePayload.contents[resumePayload.contents.length - 1].parts[0].text;

  // Vérifier que le message interrompu et l'écart réel figurent clairement dans le contexte
  assert.match(resumeSys, /interrompu avant réponse de Pauline/);
  assert.match(resumeSys, /Dernier échange horodaté : aujourd'hui à 17:00 \(temps exact écoulé jusqu’à maintenant : 12 minutes\)/);
  assert.match(resumeSys, /DURÉE ANNONCÉE : 20 minutes/);
  assert.match(resumeSys, /TEMPS ÉCOULÉ : environ 7 minutes/);
  assert.match(resumeSys, /TEMPS RESTANT ESTIMÉ : environ 13 minutes/);
  assert.match(resumeUserContent, /message interrompu avant réponse de Pauline/);
  assert.match(resumeUserContent, /\+12 minutes depuis le dernier véritable échange/);

  // 4) Après réponse de Pauline, le drapeau interruptedBeforeReply est nettoyé et l'extraction couvre bien les deux messages
  const msgsAfterResume = harness.getMessages();
  assert.equal(msgsAfterResume[2].interruptedBeforeReply, undefined);
  assert.equal(msgsAfterResume[msgsAfterResume.length - 1].sender, 'pauline');

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(harness.geminiExtractionCalls.length, 1);
  const extractionText = harness.geminiExtractionCalls[0].contents[0].parts[0].text;
  assert.match(extractionText, /Je suis au parc, je vais encore rester 20 minutes/);
  assert.match(extractionText, /Tu m'as entendu \?/);
});

test('Test E — Délais futurs en toutes lettres (« quart d’heure », « demi-heure », « deux heures », « quinze minutes », « 10 minutes ») créent un événement planned sans faux départ immédiat', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const t1700 = parisEpochMs('2026-07-15', '17:00');

  const cases = [
    { phrase: "Je pars dans un quart d'heure.", expectedTime: '17:15', expectedOffset: 15, expectedTitle: 'Partir' },
    { phrase: 'Je rentre dans une demi-heure.', expectedTime: '17:30', expectedOffset: 30, expectedTitle: 'Rentrer' },
    { phrase: 'Je pars dans deux heures.', expectedTime: '19:00', expectedOffset: 120, expectedTitle: 'Partir' },
    { phrase: 'Je rentre dans quinze minutes.', expectedTime: '17:15', expectedOffset: 15, expectedTitle: 'Rentrer' },
    { phrase: 'Je pars dans 10 minutes.', expectedTime: '17:10', expectedOffset: 10, expectedTitle: 'Partir' },
  ];

  for (const c of cases) {
    const state = { events: [], memories: [], memoryUsage: {} };
    const timing = pc.extractFrenchTimingFromText(c.phrase, t1700);
    assert.equal(timing.offsetMinutes, c.expectedOffset, `offsetMinutes pour "${c.phrase}"`);
    assert.equal(timing.durationMinutes, null, `durationMinutes null pour "${c.phrase}"`);
    assert.equal(timing.scheduledTime, c.expectedTime, `scheduledTime pour "${c.phrase}"`);

    const res = pc.syncEventsFromUserMessage(c.phrase, state, createId, t1700);
    assert.equal(res.eventsChanged, true, `eventsChanged pour "${c.phrase}"`);
    assert.equal(state.events.length, 1, `1 événement créé pour "${c.phrase}"`);
    assert.equal(state.events[0].status, 'planned', `status planned pour "${c.phrase}"`);
    assert.equal(state.events[0].title, c.expectedTitle, `title pour "${c.phrase}"`);
    assert.equal(state.events[0].scheduledTime, c.expectedTime, `heure prévue pour "${c.phrase}"`);
    assert.equal(state.events[0].scheduledAtMs, t1700 + c.expectedOffset * 60000);
    assert.equal(state.events[0].durationMinutes, null);

    const prompt = pc.formatEventsForPrompt(state.events, new Date(t1700), []);
    assert.match(prompt, /Événements PRÉVUS/);
    assert.match(prompt, new RegExp(c.expectedTime));
  }

  // Vérifier qu'un délai futur en toutes lettres ne transforme jamais un événement existant (planned ou in_progress) en départ immédiat
  const stateWithOngoing = {
    events: [
      {
        id: 'ev-ongoing-parc',
        title: 'Au parc',
        status: 'in_progress',
        steps: [{ id: 'step-1', label: 'Au parc', status: 'in_progress', confirmedAt: t1700 - 300000 }],
        durationMinutes: 20,
        lastConfirmedAt: t1700 - 300000,
        createdAt: t1700 - 300000,
        updatedAt: t1700 - 300000,
      },
    ],
  };
  const rFuture = pc.syncEventsFromUserMessage("Je pars dans un quart d'heure.", stateWithOngoing, createId, t1700, []);
  assert.equal(rFuture.eventsChanged, true);
  const parcEv = stateWithOngoing.events.find((e) => e.id === 'ev-ongoing-parc');
  const departEv = stateWithOngoing.events.find((e) => e.id !== 'ev-ongoing-parc');
  assert.equal(parcEv.status, 'in_progress', "L'activité en cours reste intacte");
  assert.equal(parcEv.durationMinutes, 20);
  assert.equal(departEv.status, 'planned', 'Le départ annoncé dans un quart d’heure reste planned');
  assert.equal(departEv.scheduledTime, '17:15');

  const stateWithPlanned = {
    events: [
      {
        id: 'ev-planned-auchan',
        title: 'Aller chercher ma mère',
        status: 'planned',
        steps: [{ id: 'step-1', label: 'Aller chercher ma mère', status: 'pending', confirmedAt: null }],
        lastConfirmedAt: t1700 - 600000,
        createdAt: t1700 - 600000,
        updatedAt: t1700 - 600000,
      },
    ],
  };
  pc.syncEventsFromUserMessage("Je pars dans un quart d'heure.", stateWithPlanned, createId, t1700, []);
  const plannedEv = stateWithPlanned.events.find((e) => e.id === 'ev-planned-auchan');
  assert.equal(plannedEv.status, 'planned', "Un événement prévu ne passe jamais à in_progress sur un délai futur");
  assert.equal(plannedEv.steps[0].status, 'pending');
});

test('Test F — Continuité de canal SMS ↔ Appel vocal : décroché, tours multiples, non-fusion Allô ?, retour SMS et garde-fou pending', async () => {
  const t1400 = parisEpochMs('2026-12-03', '14:00');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');

  let currentNowMs = t1400;
  function MockDate(...args) {
    if (!(this instanceof MockDate)) return new Date(args.length === 0 ? currentNowMs : args[0]).toString();
    if (args.length === 0) return new Date(currentNowMs);
    return new Date(...args);
  }
  MockDate.now = () => currentNowMs;
  MockDate.UTC = Date.UTC;
  MockDate.parse = Date.parse;

  const storageMap = new Map();
  storageMap.set('pauline_pwa_settings_v1', JSON.stringify({ apiKey: 'test-key', userName: 'Marc', voiceEnabled: false }));
  storageMap.set('pauline_pwa_messages_v1', JSON.stringify([]));
  storageMap.set('pauline_pwa_events_v1', JSON.stringify([]));

  const domMap = new Map();
  const makeClassList = () => {
    const s = new Set();
    return {
      add: (...n) => n.forEach((x) => s.add(x)),
      remove: (...n) => n.forEach((x) => s.delete(x)),
      toggle: (n, f) => {
        if (f === undefined) {
          if (s.has(n)) { s.delete(n); return false; }
          s.add(n); return true;
        }
        if (f) s.add(n); else s.delete(n);
        return Boolean(f);
      },
      contains: (n) => s.has(n),
    };
  };
  const makeDomEl = (id) => {
    const listeners = {};
    const attrs = {};
    return {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      placeholder: '',
      disabled: false,
      title: '',
      style: {},
      dataset: {},
      scrollHeight: 40,
      scrollTop: 0,
      classList: makeClassList(),
      children: [],
      appendChild(c) { this.children.push(c); return c; },
      append(...items) { this.children.push(...items); },
      prepend(...items) { this.children.unshift(...items); },
      remove() {},
      focus() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] || null; },
      addEventListener(type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      dispatch(type) {
        (listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, stopImmediatePropagation() {} }));
      },
    };
  };
  const getEl = (id) => {
    if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
    return domMap.get(id);
  };

  let voiceOpen = false;
  let voiceBridge = null;
  const geminiChatCalls = [];
  const intervalCallbacks = [];

  const windowObj = {
    location: { origin: 'https://example.test' },
    navigator: {
      onLine: true,
      userAgent: 'Mozilla/5.0',
      serviceWorker: { getRegistration: async () => null },
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    PaulineVoiceMode: {
      init(bridge) { voiceBridge = bridge; },
      getState() { return { isOpen: voiceOpen }; },
    },
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: {
      visibilityState: 'visible',
      getElementById: getEl,
      querySelectorAll: () => [],
      createElement: (tag) => makeDomEl(tag),
      addEventListener() {},
    },
    navigator: windowObj.navigator,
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
            current: { temperature_2m: 19, apparent_temperature: 19, precipitation: 0, rain: 0, weather_code: 1, wind_speed_10m: 5, gusts: 9, is_day: 1 },
          }),
        };
      }
      const body = init && init.body ? JSON.parse(init.body) : {};
      const isExtraction = body.generationConfig && body.generationConfig.responseMimeType === 'application/json' && !body.systemInstruction;
      if (!isExtraction) {
        geminiChatCalls.push(body);
        const lastUser = JSON.stringify(body.contents || []);
        const reply = lastUser.includes('décroches le téléphone')
          ? 'Allô ? Coucou mon cœur, ça me fait trop plaisir !'
          : 'Oui je comprends tout à fait mon amour.';
        return {
          ok: true,
          json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply, emotion: 'tendresse' }) }] } }] }),
        };
      }
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ newMemories: [], eventUpdates: [] }) }] } }] }),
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
    console,
    setTimeout,
    clearTimeout,
    setInterval: (fn) => { intervalCallbacks.push(fn); return intervalCallbacks.length; },
    clearInterval() {},
  });
  windowObj.window = windowObj;
  windowObj.document = ctx.document;
  windowObj.localStorage = ctx.localStorage;

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(appCode, ctx, { filename: 'pwa/app.js' });

  // 1) Échange SMS initial : la note d'appel naturelle est autorisée en SMS
  getEl('chat-input').value = 'Coucou mon cœur, tu fais quoi ?';
  getEl('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(geminiChatCalls.length, 1);
  const smsSys1 = geminiChatCalls[0].systemInstruction.parts[0].text;
  assert.match(smsSys1, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : MESSAGERIE ÉCRITE \(SMS\)/);
  assert.match(smsSys1, /tu peux m’appeler si tu veux/);

  let savedMsgs = JSON.parse(storageMap.get('pauline_pwa_messages_v1'));
  assert.equal(savedMsgs[0].channel, 'sms');
  assert.equal(savedMsgs[1].channel, 'sms');

  // 2) Ouverture d'un appel vocal alors qu'un message en attente existe (ne doit pas flusher en voiceMode: false)
  const lifeObj = JSON.parse(storageMap.get('pauline_pwa_life_v1'));
  lifeObj.pendingMessages = [{ id: 'pm-test', text: 'Message en attente', createdAtMs: t1400 - 60000, reason: 'test' }];
  storageMap.set('pauline_pwa_life_v1', JSON.stringify(lifeObj));
  // Synchronise state.paulineLife en mémoire via syncLife ou déclenchement d'appel :
  voiceOpen = true;
  currentNowMs += 20000;
  const greeting = await voiceBridge.fetchVoiceGreeting();
  voiceBridge.commitVoiceGreeting(greeting);

  assert.equal(geminiChatCalls.length, 2);
  const greetSys = geminiChatCalls[1].systemInstruction.parts[0].text;
  assert.match(greetSys, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : APPEL VOCAL EN DIRECT/);
  assert.doesNotMatch(greetSys, /tu peux m’appeler si tu veux/);

  // 3) Plusieurs tours vocaux successifs : elle reste consciente d'être en appel, et Allô ? n'est pas fusionné au dernier SMS
  currentNowMs += 15000;
  await voiceBridge.sendVoiceTurn('Je suis en train de ranger le salon.');
  currentNowMs += 15000;
  await voiceBridge.sendVoiceTurn('Et ensuite je vais préparer le dîner.');
  currentNowMs += 15000;
  await voiceBridge.sendVoiceTurn('Tu veux qu’on regarde quoi ce soir ?');

  assert.equal(geminiChatCalls.length, 5);
  for (let idx = 2; idx <= 4; idx += 1) {
    const sys = geminiChatCalls[idx].systemInstruction.parts[0].text;
    assert.match(sys, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : APPEL VOCAL EN DIRECT/);
    assert.match(sys, /INTERDICTION ABSOLUE : Ne propose JAMAIS à ton compagnon de t’appeler/);
    assert.doesNotMatch(sys, /tu peux m’appeler si tu veux/);
  }

  // Vérifie dans contents du tour vocal que le dernier SMS de Pauline et "Allô ?" ne sont PAS fusionnés
  const tour2Contents = geminiChatCalls[2].contents;
  const modelTextsTour2 = tour2Contents
    .filter((t) => t.role === 'model')
    .map((t) => JSON.parse(t.parts[0].text).reply);
  assert.ok(modelTextsTour2.length >= 2, 'Le SMS de Pauline et Allô ? doivent être dans des tours model séparés');
  assert.equal(modelTextsTour2[0].includes('Allô ?'), false, 'Le tour SMS ne doit pas absorber Allô ?');
  assert.ok(modelTextsTour2[1].startsWith('Allô ?'), 'Le tour Allô ? reste distinct');

  // Vérifie que les messages vocaux sont marqués channel: 'voice' et que les ticks interval n'ont pas flushé en voiceMode: false
  intervalCallbacks.forEach((cb) => cb());
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(geminiChatCalls.length, 5, 'Aucun flush SMS en arrière-plan pendant appel ouvert');

  savedMsgs = JSON.parse(storageMap.get('pauline_pwa_messages_v1'));
  assert.equal(savedMsgs[2].channel, 'voice');
  assert.equal(savedMsgs[3].channel, 'voice');
  assert.equal(savedMsgs[4].channel, 'voice');

  // 4) Fin de l'appel -> retour au mode SMS normal
  voiceOpen = false;
  currentNowMs += 20000;
  getEl('chat-input').value = 'Merci pour l’appel mon amour, bonne fin d’après-midi !';
  getEl('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(geminiChatCalls.length, 6);
  const smsAfterCallSys = geminiChatCalls[5].systemInstruction.parts[0].text;
  assert.match(smsAfterCallSys, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : MESSAGERIE ÉCRITE \(SMS\)/);
  assert.match(smsAfterCallSys, /tu peux m’appeler si tu veux/);
  savedMsgs = JSON.parse(storageMap.get('pauline_pwa_messages_v1'));
  assert.equal(savedMsgs[savedMsgs.length - 1].channel, 'sms');
});

test('Test G — Index chronologique compact (timelineBlock) : zéro duplication des messages déjà dans contents, préservation des métadonnées et du 1er message de Pauline exclu de contents', () => {
  const pc = loadPaulineContextHarness();
  const t0 = parisEpochMs('2026-12-03', '16:00');
  const now = new Date(t0);

  // 24 messages commençant par un message de Pauline (qui sera ignoré de contents par turns.length === 0)
  // avec un accueil d'appel Allô ? et un message utilisateur interrompu juste avant la reprise.
  const msgs = [];
  for (let i = 0; i < 24; i += 1) {
    const isPauline = i === 0 || (i > 1 && i % 2 === 0);
    const msgMs = t0 - (24 - i) * 5 * 60000;
    if (i === 0) {
      msgs.push({
        id: 'm0',
        sender: 'pauline',
        channel: 'sms',
        text: 'PREMIER_PAULINE_EXCLU_DE_CONTENTS_UNIQUE',
        createdAtMs: msgMs,
      });
    } else if (i === 22) {
      msgs.push({
        id: 'm22',
        sender: 'pauline',
        channel: 'voice',
        isVoiceGreeting: true,
        text: 'Allô ? Coucou mon cœur !',
        createdAtMs: msgMs,
      });
    } else if (i === 23) {
      msgs.push({
        id: 'm23',
        sender: 'user',
        channel: 'voice',
        interruptedBeforeReply: true,
        text: 'TEXTE_INTERROMPU_PRESENT_DANS_CONTENTS',
        createdAtMs: msgMs,
      });
    } else {
      msgs.push({
        id: 'm' + i,
        sender: isPauline ? 'pauline' : 'user',
        channel: i >= 20 ? 'voice' : 'sms',
        text: 'CORPS_MESSAGE_ORDINAIRE_' + i + '_NE_DOIT_PAS_ETRE_DUPLIQUE',
        createdAtMs: msgMs,
      });
    }
  }

  const currentMsg = 'MESSAGE_COURANT_COMPAGNON_UNIQUE_CONTENTS';
  const payload = pc.buildPaulineGeminiPayload({
    userMessage: currentMsg,
    userName: 'Marc',
    messages: msgs,
    memories: [],
    events: [],
    now,
    voiceMode: true,
  });

  const sys = payload.systemInstruction;
  const contentsStr = JSON.stringify(payload.contents);
  const timelineSection = sys
    .split('=== FIL CHRONOLOGIQUE DES MESSAGES RÉCENTS (EUROPE/PARIS) ===\n')[1]
    .split('\n\n=== CHRONOLOGIE FINE')[0];
  const timelineLines = timelineSection.split('\n');

  // 1) 24 repères historiques + 1 repère MAINTENANT = 25 lignes dans l'ordre exact
  assert.equal(timelineLines.length, 25);

  // 2) Le 1er message de Pauline (exclu de contents) conserve son texte dans timelineBlock
  assert.equal(contentsStr.includes('PREMIER_PAULINE_EXCLU_DE_CONTENTS_UNIQUE'), false);
  assert.ok(timelineLines[0].includes('PREMIER_PAULINE_EXCLU_DE_CONTENTS_UNIQUE'));
  assert.match(timelineLines[0], /Pauline/);

  // 3) Les autres messages ordinaires et le message courant sont dans contents mais PAS dupliqués dans timelineBlock
  for (let i = 1; i < 22; i += 1) {
    assert.ok(contentsStr.includes('CORPS_MESSAGE_ORDINAIRE_' + i + '_NE_DOIT_PAS_ETRE_DUPLIQUE'));
    assert.equal(sys.includes('CORPS_MESSAGE_ORDINAIRE_' + i + '_NE_DOIT_PAS_ETRE_DUPLIQUE'), false);
  }
  assert.ok(contentsStr.includes('TEXTE_INTERROMPU_PRESENT_DANS_CONTENTS'));
  assert.equal(sys.includes('TEXTE_INTERROMPU_PRESENT_DANS_CONTENTS'), false);
  assert.ok(contentsStr.includes(currentMsg));
  assert.equal(sys.includes(currentMsg), false);

  // 4) Toutes les métadonnées uniques sont préservées dans timelineBlock
  assert.match(timelineLines[1], /\(\+5 minutes\)/);
  assert.match(timelineLines[1], /· SMS\] Compagnon$/);
  assert.match(timelineLines[21], /· appel vocal\] Compagnon$/);
  assert.match(timelineLines[22], /accueil automatique d'appel\] Pauline$/);
  assert.match(timelineLines[23], /appel vocal · interrompu avant réponse de Pauline\] Compagnon$/);
  assert.match(
    timelineLines[24],
    /\[MAINTENANT · 2026-12-03 · 16:00 Europe\/Paris \(\+15 minutes depuis le dernier véritable échange ; appel ouvert à 15:50\)\] Compagnon \(nouveau message\)$/
  );

  // 5) Cas "appel ouvert à HH:MM" quand Allô ? est suivi d'un vrai tour
  const openCallTimeline = pc.formatChronologicalTimelineForPrompt(
    [
      { id: 's1', sender: 'user', text: 'Salut', channel: 'sms', createdAtMs: t0 - 30 * 60000 },
      { id: 's2', sender: 'pauline', text: 'Coucou', channel: 'sms', createdAtMs: t0 - 29 * 60000 },
      { id: 'g1', sender: 'pauline', text: 'Allô ?', channel: 'voice', isVoiceGreeting: true, createdAtMs: t0 - 60000 },
    ],
    'Tu m’entends bien ?',
    pc.getRealtimeClockContext(t0 - 29 * 60000, now)
  );
  assert.match(openCallTimeline, /appel ouvert à 15:59/);
  assert.match(openCallTimeline, /\+29 minutes depuis le dernier véritable échange/);
  assert.equal(openCallTimeline.includes('Tu m’entends bien ?'), false);

  // 6) Résilience aux dates invalides conservée
  assert.doesNotThrow(() => {
    const badTl = pc.formatChronologicalTimelineForPrompt(
      [
        { sender: 'pauline', text: 'PREMIER_SANS_DATE', createdAt: 'invalid-date' },
        { sender: 'user', text: 'SECOND_SANS_DATE', createdAt: NaN, channel: 'sms' },
      ],
      'Coucou',
      'bad-clock'
    );
    assert.match(badTl, /Horodatage inconnu — ancien message\] Pauline : "PREMIER_SANS_DATE"$/m);
    assert.match(badTl, /Horodatage inconnu — ancien message · SMS\] Compagnon$/m);
    assert.equal(badTl.includes('SECOND_SANS_DATE'), false);
    assert.equal(badTl.includes('Coucou'), false);
  });
});

test('Test H — Optimisation 2A : consignes fixes compactées sans perte sur les 4 catégories, le schéma JSON ni les données dynamiques', () => {
  const pcCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const plCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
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
  vm.runInContext(plCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(pcCode, ctx, { filename: 'pwa/pauline-context.js' });
  const pc = windowObj.PaulineContext;
  const pl = windowObj.PaulineLife;
  const createId = makeIdFactory();
  const now = new Date(parisEpochMs('2026-12-03', '16:00'));

  // 1) Volume fixe compacté nettement inférieur au socle initial (6 484 car.)
  const emptyPrompt = pc.buildExtractionPrompt({
    userMessage: '',
    paulineReply: '',
    existingMemories: [],
    existingEvents: [],
    paulineLife: pl.createEmptyLifeState(now),
    recentMessages: [],
    now,
  });
  assert.ok(
    emptyPrompt.length < 4000,
    'Le socle fixe compacté doit être inférieur à 4 000 caractères (obtenu : ' + emptyPrompt.length + ')'
  );

  // 2) Toutes les règles impératives et clés/types JSON restent explicitement présents
  const requiredTokens = [
    '2026-12-03',
    '16:00',
    'Europe/Paris',
    'phrase courte',
    'newMemories',
    'eventUpdates',
    'action',
    'create|update',
    'targetId',
    'durationMinutes',
    'offsetMinutes',
    'intention|planned|in_progress|partial|done|cancelled|postponed',
    'stepUpdates',
    'pending|in_progress|done|skipped|cancelled|postponed',
    'lastConfirmedNote',
    'scheduledDate',
    'scheduledTime',
    'scheduledPeriod',
    'paulineLifeUpdates',
    'propose|accept|decline|start|complete|cancel',
    'availabilityOverride',
    'set_busy|set_unavailable|set_available|clear',
    '00 h–05 h',
    'dailyActivity',
    'fatigueLevel',
    'fraiche|normale|fatiguee',
    'referencedMemoryIds',
  ];
  for (const token of requiredTokens) {
    assert.ok(emptyPrompt.includes(token), 'Consigne ou champ JSON manquant : ' + token);
  }

  // 3) Aucune donnée dynamique supprimée ou tronquée (35 souvenirs, 28 événements, missions, 6 messages récents)
  const memories = Array.from({ length: 38 }, (_, i) => ({
    id: 'mem-' + i,
    title: 'Souvenir_' + i,
    detail: 'DETAIL_INTEGRAL_SOUVENIR_' + i + '_' + 'z'.repeat(180),
  }));
  const events = Array.from({ length: 30 }, (_, i) => ({
    id: 'ev-' + i,
    title: 'Evenement_' + i,
    status: i === 0 ? 'in_progress' : 'planned',
    scheduledDate: '2026-12-03',
    scheduledTime: '18:00',
    durationMinutes: 25,
    scheduledPeriod: 'soirée',
    people: ['Julie'],
    lastConfirmedNote: 'NOTE_EVT_' + i,
    steps: [{ id: 'st-' + i, label: 'ETAPE_EVT_' + i, status: 'pending' }],
    details: 'DETAIL_EVT_' + i,
  }));
  const recentMessages = Array.from({ length: 8 }, (_, i) => ({
    sender: i % 2 === 0 ? 'user' : 'pauline',
    text: 'RECENT_MSG_' + i,
  }));
  const life = pl.createEmptyLifeState(now);
  pl.proposeOrUpdateMission(
    life,
    { id: 'mis-soir', slot: 'dinner', venue: 'Bistrot Saint-Pierre', status: 'accepted', startTime: '19:00', endTime: '22:30' },
    now
  );

  const fullPrompt = pc.buildExtractionPrompt({
    userMessage: 'Oui, ok pour demain !',
    paulineReply: 'Parfait mon cœur, je note aussi pour ta sœur Clara et mon service au Bistrot.',
    existingMemories: memories,
    existingEvents: events,
    paulineLife: life,
    recentMessages,
    now,
  });

  for (let i = 0; i < 35; i += 1) {
    assert.ok(fullPrompt.includes(memories[i].detail), 'Souvenir #' + i + ' non tronqué attendu');
  }
  for (let i = 0; i < 28; i += 1) {
    assert.ok(fullPrompt.includes('[ev-' + i + ']'), 'Événement #' + i + ' attendu');
    assert.ok(fullPrompt.includes('DETAIL_EVT_' + i), 'Détail événement #' + i + ' attendu');
    assert.ok(fullPrompt.includes('ETAPE_EVT_' + i), 'Étape événement #' + i + ' attendue');
  }
  assert.ok(fullPrompt.includes('[mis-soir] (accepted) Bistrot Saint-Pierre [dinner 19:00–22:30]'));
  for (let i = 2; i < 8; i += 1) {
    assert.ok(fullPrompt.includes('RECENT_MSG_' + i), 'Message récent #' + i + ' attendu');
  }
  assert.ok(fullPrompt.includes('Oui, ok pour demain !'));
  assert.ok(fullPrompt.includes('Parfait mon cœur, je note aussi pour ta sœur Clara'));

  // 4) Compatibilité stricte de applyExtractionResult sur les 4 catégories
  const state = {
    memories: [memories[0]],
    events: [events[0]],
    memoryUsage: {},
    paulineLife: life,
  };
  const applied = pc.applyExtractionResult(
    {
      newMemories: [
        { title: 'Sœur Clara', detail: 'Sa sœur s’appelle Clara.' },
      ],
      eventUpdates: [
        {
          action: 'update',
          targetId: 'ev-0',
          title: 'Evenement_0',
          status: 'postponed',
          scheduledDate: '2026-12-04',
          scheduledTime: '15:00',
          durationMinutes: 30,
          offsetMinutes: null,
          lastConfirmedNote: 'Reporté à demain 15h',
        },
      ],
      paulineLifeUpdates: {
        missions: [
          {
            action: 'start',
            id: 'mis-soir',
            slot: 'dinner',
            venue: 'Bistrot Saint-Pierre',
            startTime: '19:00',
            endTime: '22:30',
          },
        ],
        dailyActivity: { label: 'Lecture tranquille', category: 'indoor', status: 'in_progress' },
        fatigueLevel: 'normale',
      },
      referencedMemoryIds: ['mem-0'],
    },
    state,
    createId,
    now.getTime()
  );

  assert.equal(applied.addedMemories.length, 1);
  assert.equal(state.memories[0].title, 'Sœur Clara');
  assert.equal(applied.eventsChanged, true);
  assert.equal(state.events[0].status, 'postponed');
  assert.equal(state.events[0].scheduledDate, '2026-12-04');
  assert.equal(state.events[0].durationMinutes, 30);
  assert.equal(applied.lifeChanged, true);
  assert.equal(state.paulineLife.missions[0].status, 'in_service');
  assert.equal(applied.usageChanged, true);
  assert.equal(state.memoryUsage['mem-0'].count, 1);
});

test('Test I — Optimisation 2B-1 : compactage des anciens événements done/cancelled sans altérer state.events ni les événements actifs, récents (<24h) ou à date invalide', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const nowMs = parisEpochMs('2026-12-03', '16:00');
  const now = new Date(nowMs);
  const H = 3600 * 1000;

  const makeRichEvent = (id, status, ageHours, extra = {}) => ({
    id,
    title: 'TITRE_' + id,
    status,
    scheduledDate: '2026-12-01',
    scheduledTime: '14:30',
    durationMinutes: 45,
    scheduledPeriod: 'après-midi',
    people: ['PERS_' + id],
    lastConfirmedNote: 'NOTE_' + id,
    steps: [
      { id: id + '-s1', label: 'ETAPE1_' + id, status: status === 'done' ? 'done' : 'pending' },
      { id: id + '-s2', label: 'ETAPE2_' + id, status: status === 'partial' ? 'pending' : 'pending' },
    ],
    details: 'DETAILS_' + id,
    lastConfirmedAt: ageHours === null ? undefined : nowMs - ageHours * H,
    updatedAt: ageHours === null ? undefined : nowMs - ageHours * H,
    createdAt: ageHours === null ? undefined : nowMs - ageHours * H,
    ...extra,
  });

  const events = [
    // 5 statuts actifs/prévus/reportés/intention -> tous conservés intégralement
    makeRichEvent('ev-inprog', 'in_progress', 2),
    makeRichEvent('ev-partial', 'partial', 4),
    makeRichEvent('ev-planned', 'planned', 6),
    makeRichEvent('ev-postponed', 'postponed', 10),
    makeRichEvent('ev-intention', 'intention', 12),

    // done / cancelled < 24h -> conservés intégralement
    makeRichEvent('ev-done-6h', 'done', 6),
    makeRichEvent('ev-cancel-23h', 'cancelled', 23),

    // done / cancelled entre 24h et 48h -> conservés mais compactés
    makeRichEvent('ev-done-30h', 'done', 30),
    makeRichEvent('ev-cancel-40h', 'cancelled', 40),

    // done / cancelled > 48h (8 événements, mix done/cancelled) -> seuls les 5 plus récents (50h, 60h, 70h, 80h, 90h) conservés en format compact
    makeRichEvent('ev-old-50h-done', 'done', 50),
    makeRichEvent('ev-old-60h-cancel', 'cancelled', 60),
    makeRichEvent('ev-old-70h-done', 'done', 70),
    makeRichEvent('ev-old-80h-done', 'done', 80),
    makeRichEvent('ev-old-90h-cancel', 'cancelled', 90),
    makeRichEvent('ev-too-old-110h-done', 'done', 110),
    makeRichEvent('ev-too-old-120h-cancel', 'cancelled', 120),
    makeRichEvent('ev-too-old-150h-done', 'done', 150),

    // Dates invalides / manquantes / future -> JAMAIS classés comme anciens => conservés intégralement
    makeRichEvent('ev-invalid-date', 'done', null, {
      lastConfirmedAt: 'date-corrompue',
      updatedAt: NaN,
      createdAt: null,
      scheduledDate: 'pas-une-date',
      scheduledTime: '',
    }),
    makeRichEvent('ev-no-date', 'cancelled', null, {
      scheduledDate: '',
      scheduledTime: '',
    }),
    makeRichEvent('ev-future-ts', 'done', -5),
  ];

  const snapshotBefore = JSON.stringify(events);
  const state = { memories: [], events, memoryUsage: {} };

  const prompt = pc.buildExtractionPrompt({
    userMessage: 'Finalement le rendez-vous ev-old-60h-cancel on le remet à demain.',
    paulineReply: 'D’accord, on note ça !',
    existingMemories: [],
    existingEvents: state.events,
    recentMessages: [],
    now,
  });

  // 1) state.events et sa sérialisation persistante n'ont subi AUCUNE mutation
  assert.equal(JSON.stringify(state.events), snapshotBefore);
  assert.equal(state.events.length, events.length);

  const eventSection = prompt
    .split('Projets / événements existants :\n')[1]
    .split('\n\nMissions d’intérim de Pauline aujourd’hui :')[0];

  // 2) Les 5 statuts actifs/prévus/reportés/intention sont conservés intégralement
  for (const id of ['ev-inprog', 'ev-partial', 'ev-planned', 'ev-postponed', 'ev-intention']) {
    assert.ok(eventSection.includes('[' + id + ']'), id + ' présent');
    assert.ok(eventSection.includes('PERS_' + id), id + ' garde people');
    assert.ok(eventSection.includes('NOTE_' + id), id + ' garde lastConfirmedNote');
    assert.ok(eventSection.includes('ETAPE1_' + id), id + ' garde steps');
    assert.ok(eventSection.includes('DETAILS_' + id), id + ' garde details');
    assert.ok(eventSection.includes('durée=45min'), id + ' garde durationMinutes');
  }

  // 3) done / cancelled < 24h sont conservés intégralement
  for (const id of ['ev-done-6h', 'ev-cancel-23h']) {
    assert.ok(eventSection.includes('[' + id + ']'), id + ' présent');
    assert.ok(eventSection.includes('PERS_' + id), id + ' (<24h) garde people');
    assert.ok(eventSection.includes('NOTE_' + id), id + ' (<24h) garde lastConfirmedNote');
    assert.ok(eventSection.includes('ETAPE1_' + id), id + ' (<24h) garde steps');
    assert.ok(eventSection.includes('DETAILS_' + id), id + ' (<24h) garde details');
  }

  // 4) Dates invalides / manquantes / futures sont conservées intégralement (jamais classées comme anciennes)
  for (const id of ['ev-invalid-date', 'ev-no-date', 'ev-future-ts']) {
    assert.ok(eventSection.includes('[' + id + ']'), id + ' présent');
    assert.ok(eventSection.includes('PERS_' + id), id + ' (doute date) garde people');
    assert.ok(eventSection.includes('NOTE_' + id), id + ' (doute date) garde lastConfirmedNote');
    assert.ok(eventSection.includes('ETAPE1_' + id), id + ' (doute date) garde steps');
    assert.ok(eventSection.includes('DETAILS_' + id), id + ' (doute date) garde details');
  }

  // 5) done / cancelled entre 24h et 48h sont compactés tout en gardant id, statut, titre, date, heure
  for (const [id, st] of [['ev-done-30h', 'done'], ['ev-cancel-40h', 'cancelled']]) {
    assert.ok(eventSection.includes('- [' + id + '] (' + st + ') TITRE_' + id + ' | date=2026-12-01 | heure=14:30'));
    assert.equal(eventSection.includes('PERS_' + id), false);
    assert.equal(eventSection.includes('NOTE_' + id), false);
    assert.equal(eventSection.includes('ETAPE1_' + id), false);
    assert.equal(eventSection.includes('DETAILS_' + id), false);
  }

  // 6) Parmi les >48h, EXACTEMENT les 5 plus récents (50h..90h, mix done+cancelled) sont présents en format compact,
  //    et les 3 plus anciens (110h, 120h, 150h) sont exclus du prompt uniquement
  for (const [id, st] of [
    ['ev-old-50h-done', 'done'],
    ['ev-old-60h-cancel', 'cancelled'],
    ['ev-old-70h-done', 'done'],
    ['ev-old-80h-done', 'done'],
    ['ev-old-90h-cancel', 'cancelled'],
  ]) {
    assert.ok(
      eventSection.includes('- [' + id + '] (' + st + ') TITRE_' + id + ' | date=2026-12-01 | heure=14:30'),
      id + ' doit figurer dans les 5 anciens les plus récents en format compact'
    );
    assert.equal(eventSection.includes('ETAPE1_' + id), false);
    assert.equal(eventSection.includes('DETAILS_' + id), false);
  }
  for (const id of ['ev-too-old-110h-done', 'ev-too-old-120h-cancel', 'ev-too-old-150h-done']) {
    assert.equal(eventSection.includes('[' + id + ']'), false, id + ' doit être exclu du prompt (>48h au-delà des 5 plus récents)');
    assert.ok(state.events.some((e) => e.id === id), id + ' doit rester intact dans state.events');
  }

  // 7) Mise à jour réelle par targetId sur un événement compacté (>24h / >48h) + multi-étapes intact
  const updRes = pc.applyExtractionResult(
    {
      eventUpdates: [
        {
          action: 'update',
          targetId: 'ev-old-60h-cancel',
          title: 'TITRE_ev-old-60h-cancel',
          status: 'planned',
          scheduledDate: '2026-12-04',
          scheduledTime: '19:00',
          lastConfirmedNote: 'Replanifié finalement',
        },
        {
          action: 'update',
          targetId: 'ev-partial',
          status: 'partial',
          stepUpdates: [{ id: 'ev-partial-s2', status: 'in_progress' }],
        },
      ],
    },
    state,
    createId,
    nowMs
  );
  assert.equal(updRes.eventsChanged, true);
  const reopened = state.events.find((e) => e.id === 'ev-old-60h-cancel');
  assert.equal(reopened.status, 'planned');
  assert.equal(reopened.scheduledDate, '2026-12-04');
  assert.equal(reopened.scheduledTime, '19:00');
  const partialEv = state.events.find((e) => e.id === 'ev-partial');
  assert.equal(partialEv.steps[1].status, 'in_progress');
});

test('Test J — Optimisation 2B-2 : compactage intelligent des souvenirs (pertinents, manuels, récents et fin de détail long conservés, auto non pertinents limités à 180 car.)', () => {
  const pc = loadPaulineContextHarness();
  const createId = makeIdFactory();
  const nowMs = parisEpochMs('2026-12-03', '16:00');
  const now = new Date(nowMs);
  const DAY = 24 * 3600 * 1000;

  // 1) Construction de 35+ souvenirs variés :
  // - mem-recent-auto : auto très récent (<24h) non cité directement -> conservé intégralement
  // - mem-manual : source !== 'auto' avec long détail -> conservé intégralement
  // - mem-long-end-hit : auto ancien (>5j) dont le mot-clé pertinent ("xylophone") figure tout à la FIN du détail (>300 car.)
  // - mem-auto-indirect : auto ancien (>5j) lié indirectement par thème (ex. cuisine/allergie)
  // - 32 souvenirs auto anciens (>3j) non pertinents avec long détail (>250 car.)
  const longRecentDetail = 'DETAIL_RECENT_AUTO_COMPLET_' + 'r'.repeat(220);
  const longManualDetail = 'DETAIL_MANUEL_COMPLET_INTACT_' + 'm'.repeat(260);
  const longEndHitDetail =
    'Préambule ancien sans rapport direct sur ses études et son organisation quotidienne ' +
    'p'.repeat(220) +
    ' DETAIL_FIN_SOUVENIR_LONG_XYLOPHONE_IMPORTANT.';
  const indirectCuisineDetail =
    'Préambule ancien sur ses habitudes générales ' +
    'c'.repeat(200) +
    ' adore cuisiner des pâtes maison au restaurant italien.';

  const memories = [
    {
      id: 'mem-recent-auto',
      title: 'Habitude très récente complète',
      detail: longRecentDetail,
      source: 'auto',
      createdAt: nowMs - 2 * 3600 * 1000,
    },
    {
      id: 'mem-manual',
      title: 'Souvenir saisi manuellement complet',
      detail: longManualDetail,
      source: 'manual',
      createdAt: nowMs - 15 * DAY,
    },
    {
      id: 'mem-long-end-hit',
      title: 'Instrument discret en fin de fiche',
      detail: longEndHitDetail,
      source: 'auto',
      createdAt: nowMs - 10 * DAY,
    },
    {
      id: 'mem-auto-indirect',
      title: 'Goût culinaire en fin de fiche',
      detail: indirectCuisineDetail,
      source: 'auto',
      createdAt: nowMs - 8 * DAY,
    },
  ];
  for (let i = 0; i < 33; i += 1) {
    memories.push({
      id: 'mem-auto-old-' + i,
      title: 'TITRE_COMPLET_MEM_' + i + '_SANS_TRONCATURE',
      detail: 'DEBUT_AUTO_' + i + '_' + 'a'.repeat(240) + '_FIN_TRONQUEE_' + i,
      source: 'auto',
      createdAt: nowMs - (4 + i) * DAY,
    });
  }

  const events = [
    {
      id: 'ev-active',
      title: 'Balade prévue ce soir',
      status: 'planned',
      scheduledDate: '2026-12-03',
      scheduledTime: '20:00',
      steps: [{ id: 's1', label: 'Sortir marcher', status: 'pending' }],
      details: 'Balade du soir',
      createdAt: nowMs - 3600 * 1000,
    },
    {
      id: 'ev-old-done',
      title: 'Courses passées',
      status: 'done',
      scheduledDate: '2026-11-28',
      scheduledTime: '11:00',
      steps: [{ id: 's1', label: 'Payer', status: 'done' }],
      details: 'DETAILS_ANCIENS_SUPPRIMES_PAR_2B1',
      lastConfirmedAt: nowMs - 5 * DAY,
    },
  ];

  const storageSnapshotBefore = JSON.stringify(memories);
  const state = {
    memories,
    events,
    memoryUsage: {},
  };

  // userMessage + paulineReply évoquent "xylophone" (fin du souvenir long) et "restaurant/cuisine" (association)
  const prompt = pc.buildExtractionPrompt({
    userMessage: 'Je vais passer au restaurant tout à l’heure.',
    paulineReply: 'Trop bien ! Tu me feras écouter un peu de xylophone ce soir ?',
    existingMemories: state.memories,
    existingEvents: state.events,
    recentMessages: [],
    now,
  });

  // 1) state.memories et stockage persistant intacts sans aucune mutation
  assert.equal(JSON.stringify(state.memories), storageSnapshotBefore);
  assert.equal(state.memories.length, 37);

  const memSection = prompt
    .split('Souvenirs existants :\n')[1]
    .split('\nProjets / événements existants :')[0];
  const memLines = memSection.split('\n');

  // 2) Nombre total de souvenirs injectés conservé intact (plafond 35)
  assert.equal(memLines.length, 35);

  // 3) Souvenirs pertinents (y compris info située à la FIN d'un souvenir long + association indirecte),
  //    manuels et récents conservent leur détail intégral sans troncature
  assert.ok(memSection.includes(longRecentDetail), 'Souvenir auto récent (<24h) gardé intégralement');
  assert.ok(memSection.includes(longManualDetail), 'Souvenir manuel gardé intégralement');
  assert.ok(memSection.includes(longEndHitDetail), 'Souvenir pertinent en fin de détail gardé intégralement');
  assert.ok(memSection.includes('DETAIL_FIN_SOUVENIR_LONG_XYLOPHONE_IMPORTANT.'));
  assert.ok(memSection.includes(indirectCuisineDetail), 'Souvenir associé indirectement gardé intégralement');

  // 4) Souvenirs automatiques non pertinents (>24h) : titre complet + ID exact + detail limité à 180 car. avec « … »
  for (let i = 0; i < 31; i += 1) {
    const id = 'mem-auto-old-' + i;
    const expectedPrefix = '- [' + id + '] TITRE_COMPLET_MEM_' + i + '_SANS_TRONCATURE: ';
    const line = memLines.find((l) => l.startsWith(expectedPrefix));
    assert.ok(line, id + ' doit conserver ID exact et titre complet');
    const detailShown = line.slice(expectedPrefix.length);
    assert.ok(detailShown.length <= 180, id + ' detail transmis <= 180 car. (obtenu ' + detailShown.length + ')');
    assert.ok(detailShown.endsWith('…'), id + ' doit se terminer par …');
    assert.equal(detailShown.includes('_FIN_TRONQUEE_' + i), false);
    // Le détail d'origine enregistré n'est jamais modifié
    assert.ok(state.memories.find((m) => m.id === id).detail.endsWith('_FIN_TRONQUEE_' + i));
  }

  // 5) Compatibilité 2A (consignes compactées) + 2B-1 (évènement ancien compacté, actif intact)
  assert.ok(prompt.includes('RÈGLES STRICTES :'));
  assert.ok(prompt.includes('[ev-active]') && prompt.includes('Balade du soir'));
  assert.ok(prompt.includes('- [ev-old-done] (done) Courses passées | date=2026-11-28 | heure=11:00'));
  assert.equal(prompt.includes('DETAILS_ANCIENS_SUPPRIMES_PAR_2B1'), false);

  // 6) referencedMemoryIds + déduplication de newMemories fonctionnent pleinement
  const res = pc.applyExtractionResult(
    {
      newMemories: [
        { title: 'Instrument discret en fin de fiche', detail: 'Joue du xylophone.' },
        { title: 'Allergie amandes', detail: 'N’aime pas les amandes.' },
      ],
      referencedMemoryIds: ['mem-long-end-hit', 'mem-auto-indirect'],
    },
    state,
    createId,
    nowMs
  );
  assert.equal(res.addedMemories.length, 1, 'Le doublon sur titre existant ne doit pas être ajouté');
  assert.equal(res.addedMemories[0].title, 'Allergie amandes');
  assert.equal(res.usageChanged, true);
  assert.equal(state.memoryUsage['mem-long-end-hit'].count, 1);
  assert.equal(state.memoryUsage['mem-auto-indirect'].count, 1);
});

test('Priorité 1 : prise d’initiative narrative, indépendance à la brièveté, équilibre horaire et non-régression', () => {
  const plCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const pcCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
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
  vm.runInContext(plCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(pcCode, ctx, { filename: 'pwa/pauline-context.js' });
  const pc = windowObj.PaulineContext;
  const pl = windowObj.PaulineLife;

  const sampleMemories = [
    {
      id: 'mem-1',
      title: 'Plat préféré du compagnon',
      detail: 'Il adore les lasagnes maison bien gratinées.',
      source: 'manual',
      createdAt: parisEpochMs('2026-11-20', '18:00'),
    },
  ];
  const sampleEvents = [
    {
      id: 'ev-1',
      title: 'Réparer le vélo',
      status: 'planned',
      scheduledDate: '2026-12-05',
      scheduledTime: '17:00',
      steps: [{ id: 's1', label: 'Changer la chambre à air', status: 'pending' }],
      details: 'Prévu samedi après-midi',
      createdAt: parisEpochMs('2026-12-04', '10:00'),
    },
  ];
  const sampleWeather = {
    current: { temperatureC: 7, description: 'Ciel couvert et frais', windKmh: 18 },
    locationLabel: 'Saint-Pierre-des-Corps',
    fetchedAt: parisEpochMs('2026-12-04', '19:00'),
  };
  const lifeEmpty = pl.createEmptyLifeState(new Date(parisEpochMs('2026-12-04', '19:15')));

  // 1) Génération des payloads pour les 4 cas courts / ouverts + vocal
  const promptsToCheck = ['Coucou Pauline', 'Ça va ?', 'Je sais pas quoi faire ce soir', 'Oui'];
  for (const userMsg of promptsToCheck) {
    const payload = pc.buildPaulineGeminiPayload({
      userMessage: userMsg,
      userName: 'Marc',
      messages: [
        {
          id: 'm1',
          sender: 'user',
          channel: 'sms',
          text: 'À tout à l’heure !',
          createdAtMs: parisEpochMs('2026-12-04', '13:00'),
        },
        {
          id: 'm2',
          sender: 'pauline',
          channel: 'sms',
          text: 'À plus tard mon cœur.',
          createdAtMs: parisEpochMs('2026-12-04', '13:05'),
        },
      ],
      memories: sampleMemories,
      events: sampleEvents,
      weather: sampleWeather,
      paulineLife: lifeEmpty,
      now: new Date(parisEpochMs('2026-12-04', '19:15')),
    });
    const sys = payload.systemInstruction;

    // Priorité 1 : richesse indépendante de la brièveté + prise d'initiative + alternance sans '?' systématique
    assert.ok(sys.includes('=== 5. PARTENAIRE DE CONVERSATION VIVANTE (PRIORITÉ ABSOLUE) ==='));
    assert.ok(sys.includes('1. RICHESSE INDÉPENDANTE DE LA LONGUEUR DE SON MESSAGE'));
    assert.ok(sys.includes('3 à 7 phrases fluides'));
    assert.ok(sys.includes('4. ALTERNANCE CONVERSATIONNELLE & FIN SANS QUESTION'));
    assert.ok(sys.includes('SANS point d’interrogation'));
    assert.ok(sys.includes('5. INITIATIVE NARRATIVE SPONTANÉE'));

    // Distinction stricte en 3 volets : vrais souvenirs / vrai planning pro / anecdotes personnelles fictives
    assert.ok(sys.includes('6. VÉRITÉ DES FAITS RÉELS & LIBERTÉ NARRATIVE (DISTINCTION STRICTE)'));
    assert.ok(sys.includes('NE JAMAIS INVENTER — Vrais souvenirs communs & historique'));
    assert.ok(sys.includes('NE JAMAIS INVENTER — Planning professionnel réel'));
    assert.ok(sys.includes('AUTORISÉ & ENCOURAGÉ — Anecdotes fictives personnelles de Pauline'));
    assert.ok(sys.includes('n’invente jamais une sortie commune avec ton compagnon absente de ta mémoire'));

    // Non-régression : vraies missions (PaulineLife), météo SPDC vs Bron, souvenirs, chronologie, JSON
    assert.ok(sys.includes('AUCUNE mission acceptée aujourd’hui'));
    assert.ok(sys.includes('Ne t’invente JAMAIS un service ou un restaurant fictif'));
    assert.ok(sys.includes('=== MÉTÉO RÉELLE À SAINT-PIERRE-DES-CORPS ==='));
    assert.ok(sys.includes('Bron'));
    assert.ok(sys.includes('Plat préféré du compagnon'));
    assert.ok(sys.includes('Réparer le vélo'));
    assert.ok(sys.includes('=== CHRONOLOGIE FINE, SUIVI PAR ÉTAPES, DURÉES & ANTI-ANTICIPATION'));
    assert.ok(sys.includes('MAINTENANT · 2026-12-04 · 19:15'));
    assert.ok(sys.includes('{ "emotion": "<valeur_parmi_les_10>", "reply":'));
    assert.ok(payload.contents[payload.contents.length - 1].parts[0].text.endsWith('] ' + userMsg));
  }

  // Vérification de non-régression de l'extraction mémoire/événements
  const extPrompt = pc.buildExtractionPrompt({
    userMessage: 'Je sais pas quoi faire ce soir',
    paulineReply: 'Moi j’ai sorti le plaid et je me refais du Dream Theater au calme.',
    existingMemories: sampleMemories,
    existingEvents: sampleEvents,
    paulineLife: lifeEmpty,
    recentMessages: [],
    now: new Date(parisEpochMs('2026-12-04', '19:15')),
  });
  assert.ok(extPrompt.includes('RÈGLES STRICTES :'));
  assert.ok(extPrompt.includes('Plat préféré du compagnon'));
  assert.ok(extPrompt.includes('Réparer le vélo'));

  // 2) Rééquilibrage des 4 tranches horaires dans buildTimeOfDayMoodGuidance()
  const timeCases = [
    { time: '09:00', expected: 'Ambiance du matin', personalCue: 'ton café' },
    { time: '14:30', expected: 'Ambiance de la journée', personalCue: 'une petite anecdote du moment' },
    { time: '19:30', expected: 'Ambiance de fin de journée / début de soirée', personalCue: 'une envie de dîner' },
    { time: '22:45', expected: 'Registre intime et sensuel adulte', personalCue: 'Écoute avant tout' },
  ];
  for (const tc of timeCases) {
    const sys = pc.buildPaulineSystemInstruction({
      userMessage: 'Coucou',
      userName: 'Marc',
      messages: [],
      memories: [],
      events: [],
      now: new Date(parisEpochMs('2026-12-04', tc.time)),
    });
    assert.ok(sys.includes(tc.expected), 'Tranche ' + tc.time + ' doit inclure ' + tc.expected);
    assert.ok(sys.includes(tc.personalCue), 'Tranche ' + tc.time + ' doit inclure ' + tc.personalCue);
    assert.equal(
      sys.includes('intéresse-toi à comment s’est passée sa journée'),
      false,
      'Tranche ' + tc.time + ' ne doit plus contenir la vieille consigne centrée question'
    );
  }

  // 3) Mode vocal et accueil d'appel : spontanéité orale sans casser "Allô ?" ni l'interdiction d'appeler
  const voicePayload = pc.buildPaulineGeminiPayload({
    userMessage: 'Salut ma chérie',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    now: new Date(parisEpochMs('2026-12-04', '20:10')),
    voiceMode: true,
  });
  assert.ok(voicePayload.systemInstruction.includes('8. CONVERSATION VOCALE EN DIRECT'));
  assert.ok(voicePayload.systemInstruction.includes('sans question obligatoire en fin de phrase'));
  assert.ok(voicePayload.systemInstruction.includes('sans jamais proposer de « s’appeler »'));

  const greetingPayload = pc.buildPaulineVoiceGreetingPayload({
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    now: new Date(parisEpochMs('2026-12-04', '20:10')),
  });
  assert.ok(greetingPayload.systemInstruction.includes('9. OUVERTURE SPONTANÉE D’APPEL TÉLÉPHONIQUE'));
  assert.ok(greetingPayload.systemInstruction.includes('Allô ?'));
  assert.ok(greetingPayload.systemInstruction.includes('sans forcément poser de question tout de suite'));
});




