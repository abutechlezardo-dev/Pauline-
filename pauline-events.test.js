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

