const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function loadLifeAndContextHarness() {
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
  assert.ok(windowObj.PaulineContext, 'PaulineContext must be exposed');
  assert.ok(windowObj.PaulineLife, 'PaulineLife must be exposed');
  return {
    PaulineContext: windowObj.PaulineContext,
    PaulineLife: windowObj.PaulineLife,
  };
}

function parisTime(isoDate, hhmm) {
  const { PaulineContext } = loadLifeAndContextHarness();
  return new Date(PaulineContext.parisDateTimeToEpochMs(isoDate, hhmm));
}

test('1. Journée sans mission : phases réalistes 05h->00h sans fausse mission inventée', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '05:15'));

  // 05:15 : réveil / salle de bain / douche -> busy (SMS court ok, appel non)
  let sync = PaulineLife.syncLifeState(life, { now: parisTime(day, '05:15') });
  life = sync.lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.phaseId, 'waking_up');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);
  assert.equal(sync.shouldNotifyAvailable, false);

  // 06:30 : café & petit-déjeuner -> available (appel possible)
  sync = PaulineLife.syncLifeState(life, { now: parisTime(day, '06:30') });
  life = sync.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.phaseId, 'breakfast');
  assert.equal(life.availability.canCall, true);

  // 08:00 : fin de préparation
  sync = PaulineLife.syncLifeState(life, { now: parisTime(day, '08:00') });
  life = sync.lifeState;
  assert.equal(life.availability.phaseId, 'getting_ready');
  assert.equal(life.availability.state, 'available');

  // 14:00 : journée libre sans mission acceptée
  sync = PaulineLife.syncLifeState(life, { now: parisTime(day, '14:00') });
  life = sync.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.phaseId, 'free_day');

  // Prompt garantit aucune mission inventée
  const sysPrompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu travailles aujourd’hui ?',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    weather: null,
    paulineLife: life,
    now: parisTime(day, '14:00'),
  });
  assert.match(sysPrompt, /AUCUNE mission acceptée aujourd’hui/i);
  assert.match(sysPrompt, /Pas de sons d’ambiance/i);
  assert.match(sysPrompt, /Noémie/i);

  // 22:45 : détente canapé/plaid/tisane/jazz
  sync = PaulineLife.syncLifeState(life, { now: parisTime(day, '22:45') });
  life = sync.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.phaseId, 'evening_relax');
  assert.equal(life.availability.canCall, true);
});

test('2 & 6 & 7. Mission acceptée le midi : busy sans appel -> fin de service -> available + notification unique sans boucle', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '09:00'));

  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-lunch',
      dateIso: day,
      slot: 'lunch',
      venue: 'Cantine scolaire',
      status: 'accepted',
      startTime: '11:00',
      endTime: '15:00',
    },
    parisTime(day, '09:00')
  );

  // 09:30 avant le service -> encore available
  let s1 = PaulineLife.syncLifeState(life, { now: parisTime(day, '09:30') });
  life = s1.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(s1.shouldNotifyAvailable, false);

  // 12:15 en service -> busy, SMS possible mais appel bloqué, PAS de notification
  let s2 = PaulineLife.syncLifeState(life, { now: parisTime(day, '12:15') });
  life = s2.lifeState;
  assert.equal(life.missions[0].status, 'in_service');
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);
  assert.equal(s2.shouldNotifyAvailable, false);

  // 15:02 fin de service -> passage en available + notification exacte UNE SEULE FOIS
  let s3 = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:02') });
  life = s3.lifeState;
  assert.equal(life.missions[0].status, 'completed');
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(s3.shouldNotifyAvailable, true);
  assert.equal(
    s3.notificationPayload.body,
    "Pauline est de nouveau disponible ❤️ Tu peux l'appeler si tu le souhaites."
  );

  PaulineLife.markNotificationDelivered(life, s3.notificationPayload.key, parisTime(day, '15:02'));

  // 15:05 & 15:30 tant qu'elle reste available -> AUCUNE répétition en boucle
  let s4 = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:05') });
  life = s4.lifeState;
  assert.equal(s4.shouldNotifyAvailable, false);
  let s5 = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:30') });
  assert.equal(s5.shouldNotifyAvailable, false);
});

test('3. Mission acceptée le soir : service 18h-22h -> retour maison, dîner fait, tenue confortable à 22h25', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '17:00'));

  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-dinner',
      dateIso: day,
      slot: 'dinner',
      venue: 'Restaurant traditionnel',
      status: 'accepted',
      startTime: '18:00',
      endTime: '22:00',
    },
    parisTime(day, '17:00')
  );

  let s1 = PaulineLife.syncLifeState(life, { now: parisTime(day, '19:45') });
  life = s1.lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canCall, false);
  assert.equal(life.missions[0].status, 'in_service');

  let s2 = PaulineLife.syncLifeState(life, { now: parisTime(day, '22:25') });
  life = s2.lifeState;
  assert.equal(life.missions[0].status, 'completed');
  assert.equal(life.dayBrief.eveningMealDone, true);
  assert.equal(life.dayBrief.comfortableAtHome, true);
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(s2.shouldNotifyAvailable, true);
});

test('4. Double mission midi et soir : transition cohérente midi -> pause -> soir -> détente', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '10:00'));

  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm1', dateIso: day, slot: 'lunch', venue: 'Flunch', status: 'accepted', startTime: '11:00', endTime: '15:00' },
    parisTime(day, '10:00')
  );
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm2', dateIso: day, slot: 'dinner', venue: 'Café / Bar', status: 'accepted', startTime: '18:00', endTime: '22:00' },
    parisTime(day, '10:00')
  );

  // 12:30 -> en service midi
  life = PaulineLife.syncLifeState(life, { now: parisTime(day, '12:30') }).lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canCall, false);

  // 16:00 -> pause entre deux services (available + 1re notif)
  const afterLunch = PaulineLife.syncLifeState(life, { now: parisTime(day, '16:00') });
  life = afterLunch.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(afterLunch.shouldNotifyAvailable, true);
  PaulineLife.markNotificationDelivered(life, afterLunch.notificationPayload.key, parisTime(day, '16:00'));

  // 20:00 -> en service soir
  life = PaulineLife.syncLifeState(life, { now: parisTime(day, '20:00') }).lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canCall, false);

  // 22:15 -> fin de soirée (available + 2e notif distincte)
  const afterDinner = PaulineLife.syncLifeState(life, { now: parisTime(day, '22:15') });
  life = afterDinner.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(afterDinner.shouldNotifyAvailable, true);
  assert.notEqual(afterDinner.notificationPayload.key, afterLunch.notificationPayload.key);
});

test('5. Mission proposée (ou refusée) ne devient JAMAIS un travail réel ni ne bloque Pauline', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '09:00'));

  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-prop',
      dateIso: day,
      slot: 'lunch',
      venue: 'Casino',
      status: 'proposed',
      startTime: '11:00',
      endTime: '15:00',
    },
    parisTime(day, '09:00')
  );

  // À 12:30 pendant le créneau proposé -> reste proposed, jamais in_service !
  const mid = PaulineLife.syncLifeState(life, { now: parisTime(day, '12:30') });
  life = mid.lifeState;
  assert.equal(life.missions[0].status, 'proposed');
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(mid.shouldNotifyAvailable, false);

  // À 15:10 après le créneau proposé -> reste proposed, aucune notification !
  const end = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:10') });
  life = end.lifeState;
  assert.equal(life.missions[0].status, 'proposed');
  assert.equal(end.shouldNotifyAvailable, false);

  // Refus explicite -> declined
  PaulineLife.proposeOrUpdateMission(life, { id: 'm-prop', status: 'declined' }, parisTime(day, '15:15'));
  const dec = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:20') });
  assert.equal(dec.lifeState.missions[0].status, 'declined');
  assert.equal(dec.lifeState.availability.state, 'available');

  const prompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu as bossé finalement ?',
    messages: [],
    memories: [],
    events: [],
    paulineLife: dec.lifeState,
    now: parisTime(day, '15:20'),
  });
  assert.match(prompt, /REFUSÉE.*Casino/i);
  assert.doesNotMatch(prompt, /EN SERVICE EN COURS/i);
});

test('8. État unavailable : message mis en attente sans fausse réponse, puis repris naturellement au retour available', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '13:50'));
  life = PaulineLife.syncLifeState(life, { now: parisTime(day, '13:50') }).lifeState;

  PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Rendez-vous sans téléphone jusqu’à 14 h 30',
        durationMinutes: 40,
      },
    },
    life,
    parisTime(day, '14:00')
  );

  let s1 = PaulineLife.syncLifeState(life, { now: parisTime(day, '14:05') });
  life = s1.lifeState;
  assert.equal(life.availability.state, 'unavailable');
  assert.equal(life.availability.canSms, false);
  assert.equal(life.availability.canCall, false);
  assert.equal(s1.shouldNotifyAvailable, false);

  // Envoi utilisateur pendant indisponibilité -> stocké en attente
  PaulineLife.queuePendingUserMessage(life, 'Coucou mon cœur, appelle-moi quand tu sors.', parisTime(day, '14:10'));
  assert.equal(life.pendingMessages.length, 1);

  // À 14:42 expiration -> available + notification + reprise naturelle possible
  let s2 = PaulineLife.syncLifeState(life, { now: parisTime(day, '14:42') });
  life = s2.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(s2.shouldNotifyAvailable, true);
  assert.equal(life.pendingMessages.length, 1);

  const promptWithPending = PaulineLife.formatLifeStateForPrompt(life, null, parisTime(day, '14:42'));
  assert.match(promptWithPending, /Messages reçus pendant son indisponibilité/i);
  assert.match(promptWithPending, /appelle-moi quand tu sors/i);

  const drained = PaulineLife.consumePendingUserMessages(life);
  assert.equal(drained.length, 1);
  assert.equal(life.pendingMessages.length, 0);
});

test('9 & 10 & 11 & 12. Plage sommeil stricte : 23:30 éveillée, 00:00 sommeil, 04:30 sommeil, 05:00 réveil', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  const nextDay = '2026-07-16';

  // 23:30 -> encore disponible et éveillée
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '23:30'));
  let s2330 = PaulineLife.syncLifeState(life, { now: parisTime(day, '23:30') });
  life = s2330.lifeState;
  assert.equal(PaulineLife.isSleepWindow(parisTime(day, '23:30')), false);
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, true);

  // 00:00 -> sommeil strict (même avec une fausse mission ou override)
  let s0000 = PaulineLife.syncLifeState(life, { now: parisTime(nextDay, '00:00') });
  life = s0000.lifeState;
  assert.equal(PaulineLife.isSleepWindow(parisTime(nextDay, '00:00')), true);
  assert.equal(life.availability.state, 'sleeping');
  assert.equal(life.availability.canSms, false);
  assert.equal(life.availability.canCall, false);
  assert.equal(s0000.shouldNotifyAvailable, false);

  // 04:30 -> toujours sommeil strict
  let s0430 = PaulineLife.syncLifeState(life, { now: parisTime(nextDay, '04:30') });
  life = s0430.lifeState;
  assert.equal(PaulineLife.isSleepWindow(parisTime(nextDay, '04:30')), true);
  assert.equal(life.availability.state, 'sleeping');
  assert.equal(life.availability.canSms, false);
  assert.equal(life.availability.canCall, false);
  assert.equal(s0430.shouldNotifyAvailable, false);

  // 05:00 -> sortie du mode sommeil -> phase réveil/douche (plus en sommeil, pas de notif avant pleine dispo)
  let s0500 = PaulineLife.syncLifeState(life, { now: parisTime(nextDay, '05:00') });
  life = s0500.lifeState;
  assert.equal(PaulineLife.isSleepWindow(parisTime(nextDay, '05:00')), false);
  assert.notEqual(life.availability.state, 'sleeping');
  assert.equal(life.availability.phaseId, 'waking_up');
  assert.equal(s0500.shouldNotifyAvailable, false);
});

test('13. Cohérence météo Saint-Pierre-des-Corps uniquement (jamais confondue avec Bron près de Lyon)', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const day = '2026-07-15';

  const rainySpdc = {
    city: 'Saint-Pierre-des-Corps',
    fetchedAt: parisTime(day, '10:00').getTime(),
    current: {
      condition: 'pluie modérée',
      temperature: 13,
      feelsLike: 11,
      precipitationMm: 4.2,
      rainMm: 4.2,
      windKmh: 18,
      gustsKmh: 26,
      isDay: 1,
    },
  };
  const sunnySpdc = {
    city: 'Saint-Pierre-des-Corps',
    fetchedAt: parisTime(day, '10:00').getTime(),
    current: {
      condition: 'ciel dégagé',
      temperature: 23,
      feelsLike: 23,
      precipitationMm: 0,
      rainMm: 0,
      windKmh: 9,
      gustsKmh: 14,
      isDay: 1,
    },
  };

  let lifeRain = PaulineLife.createEmptyLifeState(parisTime(day, '11:00'));
  const actRain = PaulineLife.selectCoherentDailyActivity(rainySpdc, lifeRain, parisTime(day, '11:00'));
  assert.equal(actRain.category, 'indoor');
  assert.match(actRain.basedOnWeather, /Saint-Pierre-des-Corps/);

  let lifeSun = PaulineLife.createEmptyLifeState(parisTime(day, '11:00'));
  const actSun = PaulineLife.selectCoherentDailyActivity(sunnySpdc, lifeSun, parisTime(day, '11:00'));
  assert.equal(actSun.category, 'outdoor');
  assert.match(actSun.basedOnWeather, /Saint-Pierre-des-Corps/);

  const prompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Ici à Bron près de Lyon il pleut des cordes aujourd’hui !',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    weather: sunnySpdc,
    paulineLife: PaulineLife.syncLifeState(lifeSun, { now: parisTime(day, '11:00'), weather: sunnySpdc }).lifeState,
    now: parisTime(day, '11:00'),
  });
  assert.match(prompt, /Saint-Pierre-des-Corps/);
  assert.match(prompt, /Bron \(près de Lyon\).*ne confonds jamais/i);
});

test('14. Persistance au redémarrage, extraction PaulineContext et protection stricte des fichiers vocaux', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const day = '2026-07-15';
  const state = {
    memories: [],
    events: [],
    memoryUsage: {},
    paulineLife: PaulineLife.createEmptyLifeState(parisTime(day, '09:30')),
  };
  state.paulineLife = PaulineLife.syncLifeState(state.paulineLife, { now: parisTime(day, '09:30') }).lifeState;
  state.paulineLife.notifications.enabled = true;

  const extractPrompt = PaulineContext.buildExtractionPrompt({
    userMessage: 'Ton agence t’a proposé quoi ce midi ?',
    paulineReply: "Ils m'ont proposé une mission à Flunch de 11h à 15h et j'ai accepté !",
    existingMemories: [],
    existingEvents: [],
    paulineLife: state.paulineLife,
    recentMessages: [],
    now: parisTime(day, '09:30'),
  });
  assert.match(extractPrompt, /paulineLifeUpdates/);

  const ext = PaulineContext.applyExtractionResult(
    {
      newMemories: [],
      eventUpdates: [],
      paulineLifeUpdates: {
        missions: [
          { action: 'accept', slot: 'lunch', venue: 'Flunch', startTime: '11:00', endTime: '15:00' },
        ],
      },
    },
    state,
    () => 'id-1',
    parisTime(day, '09:30').getTime()
  );
  assert.equal(ext.lifeChanged, true);
  assert.equal(state.paulineLife.missions.length, 1);
  assert.equal(state.paulineLife.missions[0].status, 'accepted');

  // Redémarrage simulé à 12:30 puis 15:10 via JSON parse/stringify
  let rebooted = PaulineLife.sanitizePersistedLifeState(
    JSON.parse(JSON.stringify(state.paulineLife)),
    parisTime(day, '12:30')
  );
  const at1230 = PaulineLife.syncLifeState(rebooted, { now: parisTime(day, '12:30') });
  rebooted = at1230.lifeState;
  assert.equal(rebooted.availability.state, 'busy');
  assert.equal(rebooted.availability.canCall, false);

  // Fermeture pendant le service, réouverture après 15:00 -> notification persistée unique
  let rebootedAfter = PaulineLife.sanitizePersistedLifeState(
    JSON.parse(JSON.stringify(rebooted)),
    parisTime(day, '15:10')
  );
  const at1510 = PaulineLife.syncLifeState(rebootedAfter, { now: parisTime(day, '15:10') });
  assert.equal(at1510.lifeState.availability.state, 'available');
  assert.equal(at1510.shouldNotifyAvailable, true);

  // Fichiers vocaux / SW / app.js cohérents
  assert.ok(fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8').includes('resolveSafeInferenceScales'));
  assert.ok(fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8').includes('segmentExpressiveSpeech'));
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js')).size, 46314);

  const swSource = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v34';"));
  assert.ok(swSource.includes('./pauline-life.js'));
  assert.ok(swSource.includes("addEventListener('notificationclick'"));

  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSource.includes('pauline_pwa_life_v1'));
  assert.ok(appSource.includes('syncPaulineLifeAndNotify'));
  assert.ok(appSource.includes('flushPendingMessagesIfPossible'));
});

test('15. V32 Règle horaire stricte : 00h00, 04h59, 05h00, 05h15, 05h29, 05h30, 05h44, 06h00 (Europe/Paris)', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const dec3 = '2026-12-03';
  const cases = [
    { hhmm: '00:00', state: 'sleeping', canSms: false, canCall: false },
    { hhmm: '04:59', state: 'sleeping', canSms: false, canCall: false },
    { hhmm: '05:00', state: 'busy', canSms: true, canCall: false },
    { hhmm: '05:15', state: 'busy', canSms: true, canCall: false },
    { hhmm: '05:29', state: 'busy', canSms: true, canCall: false },
    { hhmm: '05:30', state: 'available', canSms: true, canCall: true },
    { hhmm: '05:44', state: 'available', canSms: true, canCall: true },
    { hhmm: '06:00', state: 'available', canSms: true, canCall: true },
  ];

  for (const c of cases) {
    const empty = PaulineLife.createEmptyLifeState(parisTime(dec3, c.hhmm));
    assert.equal(empty.availability.state, c.state, `createEmptyLifeState ${c.hhmm} state`);
    assert.equal(empty.availability.canSms, c.canSms, `createEmptyLifeState ${c.hhmm} canSms`);
    assert.equal(empty.availability.canCall, c.canCall, `createEmptyLifeState ${c.hhmm} canCall`);

    const synced = PaulineLife.syncLifeState(empty, { now: parisTime(dec3, c.hhmm) }).lifeState;
    assert.equal(synced.availability.state, c.state, `syncLifeState ${c.hhmm} state`);
    assert.equal(synced.availability.canSms, c.canSms, `syncLifeState ${c.hhmm} canSms`);
    assert.equal(synced.availability.canCall, c.canCall, `syncLifeState ${c.hhmm} canCall`);
  }

  // Vérifie la transition continue 04:59 -> 05:15 -> 05:30 (notification unique au passage canCall: true)
  let life = PaulineLife.createEmptyLifeState(parisTime(dec3, '04:59'));
  let s0459 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '04:59') });
  life = s0459.lifeState;
  assert.equal(s0459.shouldNotifyAvailable, false);

  let s0515 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:15') });
  life = s0515.lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);
  assert.equal(s0515.shouldNotifyAvailable, false);

  let s0530 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:30') });
  life = s0530.lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, true);
  assert.equal(s0530.shouldNotifyAvailable, true);
  PaulineLife.markNotificationDelivered(life, s0530.notificationPayload.key, parisTime(dec3, '05:30'));

  let s0544 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:44') });
  assert.equal(s0544.lifeState.availability.state, 'available');
  assert.equal(s0544.lifeState.availability.canSms, true);
  assert.equal(s0544.lifeState.availability.canCall, true);
  assert.equal(s0544.shouldNotifyAvailable, false);
});

test('16. V32 Indisponibilité sans échéance / coucher de la veille ne bloque jamais le lendemain à 05h44', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const dec2 = '2026-12-02';
  const dec3 = '2026-12-03';

  // Cas A : état V31 persisté dans localStorage avec untilMs: null créé la veille à 22:15
  const legacyV31 = {
    version: 1,
    dateIso: dec2,
    missions: [],
    manualAvailability: {
      state: 'unavailable',
      canSms: false,
      canCall: false,
      reason: 'Pas de téléphone ce soir',
      untilMs: null,
      setAtMs: parisTime(dec2, '22:15').getTime(),
    },
    pendingMessages: [
      { id: 'pm-1', text: 'Coucou tu dors ?', createdAtMs: parisTime(dec2, '22:30').getTime(), reason: 'unavailable' },
    ],
    notifications: { enabled: true, permission: 'granted', lastObservedState: 'sleeping', lastNotifiedTransitionKey: '' },
  };

  const restoredAt0544 = PaulineLife.sanitizePersistedLifeState(legacyV31, parisTime(dec3, '05:44'));
  assert.equal(restoredAt0544.manualAvailability, null);
  const synced0544 = PaulineLife.syncLifeState(restoredAt0544, { now: parisTime(dec3, '05:44') });
  assert.equal(synced0544.lifeState.availability.state, 'available');
  assert.equal(synced0544.lifeState.availability.canSms, true);
  assert.equal(synced0544.lifeState.availability.canCall, true);
  assert.equal(synced0544.lifeState.pendingMessages.length, 1);

  // Cas B : extraction Gemini avec durationMinutes: null en journée -> bornée, jamais permanente
  let dayLife = PaulineLife.createEmptyLifeState(parisTime(dec2, '14:00'));
  dayLife = PaulineLife.syncLifeState(dayLife, { now: parisTime(dec2, '14:00') }).lifeState;
  PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Sous la douche sans téléphone',
        durationMinutes: null,
      },
    },
    dayLife,
    parisTime(dec2, '14:00')
  );
  assert.ok(dayLife.manualAvailability && Number.isFinite(dayLife.manualAvailability.untilMs));
  assert.equal(dayLife.manualAvailability.explicitUntil, false);
  // Active 10 min plus tard, mais expirée 2 h plus tard
  assert.equal(PaulineLife.syncLifeState(dayLife, { now: parisTime(dec2, '14:10') }).lifeState.availability.state, 'unavailable');
  assert.equal(PaulineLife.syncLifeState(dayLife, { now: parisTime(dec2, '16:00') }).lifeState.availability.state, 'available');

  // Cas C : extraction Gemini à 23:20 avec durationMinutes: null ne dépasse pas minuit ni 05:00
  let lateLife = PaulineLife.createEmptyLifeState(parisTime(dec2, '23:20'));
  lateLife = PaulineLife.syncLifeState(lateLife, { now: parisTime(dec2, '23:20') }).lifeState;
  PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Pose son téléphone pour la fin de soirée',
        durationMinutes: null,
      },
    },
    lateLife,
    parisTime(dec2, '23:20')
  );
  const nextMorning0500 = PaulineLife.syncLifeState(lateLife, { now: parisTime(dec3, '05:00') }).lifeState;
  assert.equal(nextMorning0500.manualAvailability, null);
  assert.equal(nextMorning0500.availability.state, 'busy');
  assert.equal(nextMorning0500.availability.canSms, true);
  assert.equal(nextMorning0500.availability.canCall, false);

  // Cas D : simple annonce de coucher ("Je vais me coucher, bonne nuit") ne crée aucun verrouillage manuel
  let bedtimeLife = PaulineLife.createEmptyLifeState(parisTime(dec2, '23:10'));
  const changed = PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Je vais me coucher, bonne nuit',
        durationMinutes: null,
      },
    },
    bedtimeLife,
    parisTime(dec2, '23:10')
  );
  assert.equal(changed, false);
  assert.equal(bedtimeLife.manualAvailability, null);
  assert.equal(PaulineLife.syncLifeState(bedtimeLife, { now: parisTime(dec2, '23:15') }).lifeState.availability.state, 'available');
  assert.equal(PaulineLife.syncLifeState(bedtimeLife, { now: parisTime(dec3, '00:15') }).lifeState.availability.state, 'sleeping');
  assert.equal(PaulineLife.syncLifeState(bedtimeLife, { now: parisTime(dec3, '05:44') }).lifeState.availability.state, 'available');
});

test('17. V32 Exception explicite valide dépassant minuit et vraie mission matinale respectées', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const dec2 = '2026-12-02';
  const dec3 = '2026-12-03';

  // Exception explicitement planifiée à 22:00 pour 10h (600 min -> jusqu'à 08:00 le lendemain)
  let life = PaulineLife.createEmptyLifeState(parisTime(dec2, '22:00'));
  PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Déplacement en train de nuit sans réseau jusqu’à 08 h',
        durationMinutes: 600,
      },
    },
    life,
    parisTime(dec2, '22:00')
  );
  assert.equal(life.manualAvailability.explicitUntil, true);

  // 02:30 -> sleeping prime sur tout
  assert.equal(PaulineLife.syncLifeState(life, { now: parisTime(dec3, '02:30') }).lifeState.availability.state, 'sleeping');
  // 05:44 -> exception explicite encore valide -> reste unavailable
  const at0544 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:44') });
  life = at0544.lifeState;
  assert.equal(life.availability.state, 'unavailable');
  assert.equal(life.availability.canSms, false);
  assert.equal(life.availability.canCall, false);

  // 08:05 -> échéance dépassée -> redevient available + notif unique
  const at0805 = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '08:05') });
  assert.equal(at0805.lifeState.manualAvailability, null);
  assert.equal(at0805.lifeState.availability.state, 'available');
  assert.equal(at0805.lifeState.availability.canCall, true);
  assert.equal(at0805.shouldNotifyAvailable, true);

  // Vraie mission acceptée tôt le matin (05:30–08:30 boulangerie) -> bloque les appels pendant le service
  let workLife = PaulineLife.createEmptyLifeState(parisTime(dec3, '05:00'));
  PaulineLife.proposeOrUpdateMission(
    workLife,
    {
      id: 'm-bakery',
      dateIso: dec3,
      slot: 'custom',
      venue: 'Boulangerie',
      status: 'accepted',
      startTime: '05:30',
      endTime: '08:30',
      canBriefSmsDuringService: false,
    },
    parisTime(dec3, '05:00')
  );
  const duringBakery = PaulineLife.syncLifeState(workLife, { now: parisTime(dec3, '05:44') });
  assert.equal(duringBakery.lifeState.missions[0].status, 'in_service');
  assert.equal(duringBakery.lifeState.availability.state, 'unavailable');
  assert.equal(duringBakery.lifeState.availability.canSms, false);
  assert.equal(duringBakery.lifeState.availability.canCall, false);
});

function createAppTestHarness({
  nowIso,
  nowHHMM,
  initialLife,
  initialMessages,
  initialEvents,
  failGemini = false,
}) {
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');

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

  function makeDomEl(id) {
    const listeners = {};
    const attrs = {};
    const el = {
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
      setAttribute(k, v) {
        attrs[k] = String(v);
      },
      getAttribute(k) {
        return attrs[k] || null;
      },
      addEventListener(type, fn) {
        listeners[type] = listeners[type] || [];
        listeners[type].push(fn);
      },
      dispatch(type, extra = {}) {
        const evt = {
          preventDefault() {},
          stopImmediatePropagation() {},
          target: el,
          ...extra,
        };
        (listeners[type] || []).forEach((fn) => fn(evt));
        return evt;
      },
    };
    return el;
  }

  let currentNowMs = parisTime(nowIso, nowHHMM).getTime();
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
    JSON.stringify({ apiKey: 'test-key', userName: 'Marc', voiceEnabled: false })
  );
  if (initialLife !== undefined) {
    storageMap.set('pauline_pwa_life_v1', JSON.stringify(initialLife));
  }
  if (initialMessages !== undefined) {
    storageMap.set('pauline_pwa_messages_v1', JSON.stringify(initialMessages));
  }
  if (initialEvents !== undefined) {
    storageMap.set('pauline_pwa_events_v1', JSON.stringify(initialEvents));
  }

  const domMap = new Map();
  const getEl = (id) => {
    if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
    return domMap.get(id);
  };

    const geminiCalls = [];
    const notificationsSent = [];
    const intervalCbs = [];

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
      Notification: class MockNotification {
        static permission = 'granted';
        constructor(title, opts) {
          notificationsSent.push({ title, opts });
        }
      },
      PaulineVoiceMode: { init() {} },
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
                temperature_2m: 9,
                apparent_temperature: 7,
                precipitation: 0,
                rain: 0,
                weather_code: 1,
                wind_speed_10m: 8,
                wind_gusts_10m: 12,
                is_day: 1,
              },
            }),
          };
        }
        const body = init && init.body ? JSON.parse(init.body) : {};
        const isExtraction =
          body.generationConfig && body.generationConfig.responseMimeType === 'application/json' && !body.systemInstruction;
        if (!isExtraction) {
          geminiCalls.push(body);
          if (failGemini) {
            return { ok: false, status: 503, json: async () => ({ error: { message: 'Temporary error' } }) };
          }
          return {
            ok: true,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ reponse: 'Coucou mon cœur !', emotion: 'tendresse' }) }] } }],
            }),
          };
        }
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
      setInterval: (fn) => {
        intervalCbs.push(fn);
        return intervalCbs.length;
      },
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
    dom: getEl,
    storageMap,
    geminiCalls,
    notificationsSent,
    intervalCbs,
    setNow: (iso, hhmm) => {
      currentNowMs = parisTime(iso, hhmm).getTime();
    },
    setFailGemini: (v) => {
      failGemini = v;
    },
    getLife: () => JSON.parse(storageMap.get('pauline_pwa_life_v1') || 'null'),
    getMessages: () => JSON.parse(storageMap.get('pauline_pwa_messages_v1') || '[]'),
  };
}

test('18. V32 App.js intégration : reprise des messages en attente dès canSms=true (y compris busy 05h00-05h29), blocage sommeil et appels', async () => {
  const dec2 = '2026-12-02';
  const dec3 = '2026-12-03';

  // 1) À 04:59 (sleeping) : envoi SMS bloqué, appel bloqué, 0 requête Gemini
  const sleepHarness = createAppTestHarness({ nowIso: dec3, nowHHMM: '04:59' });
  await new Promise((r) => setTimeout(r, 25));
  sleepHarness.dom('chat-input').value = 'Tu dors ?';
  sleepHarness.dom('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(sleepHarness.geminiCalls.length, 0);
  assert.equal(sleepHarness.getMessages().length, 0);
  assert.match(sleepHarness.dom('error-banner-text').textContent, /Mode sommeil/i);
  sleepHarness.dom('voice-mode-btn').dispatch('click');
  assert.equal(sleepHarness.dom('voice-mode-btn').classList.contains('call-blocked'), true);

  // 2) Message en attente de la veille + échec réseau temporaire puis reprise dès 05:15 (busy, canSms: true)
  const queuedSeed = {
    version: 1,
    dateIso: dec2,
    missions: [],
    manualAvailability: {
      state: 'unavailable',
      canSms: false,
      canCall: false,
      reason: 'Indisponible sans téléphone',
      untilMs: null,
      setAtMs: parisTime(dec2, '21:30').getTime(),
    },
    pendingMessages: [
      { id: 'pm-queued-1', text: 'Bonne soirée mon cœur', createdAtMs: parisTime(dec2, '21:45').getTime(), reason: 'unavailable' },
    ],
    notifications: { enabled: true, permission: 'granted', lastObservedState: 'sleeping', lastNotifiedTransitionKey: '' },
  };

  const retryHarness = createAppTestHarness({
    nowIso: dec3,
    nowHHMM: '05:15',
    initialLife: queuedSeed,
    failGemini: true,
  });
  // Sauvegarder le message utilisateur correspondant dans messages avant flush
  retryHarness.storageMap.set(
    'pauline_pwa_messages_v1',
    JSON.stringify([{ id: 'u1', sender: 'user', text: 'Bonne soirée mon cœur', createdAtMs: parisTime(dec2, '21:45').getTime() }])
  );
  await new Promise((r) => setTimeout(r, 35));
  // Échec Gemini -> le message en attente NE DOIT PAS être perdu !
  assert.equal(retryHarness.getLife().pendingMessages.length, 1);

  // Reprise réseau au tick suivant à 05:15 (busy, canSms=true, canCall=false) -> message repris et répondu !
  retryHarness.setFailGemini(false);
  retryHarness.intervalCbs[1](); // syncPaulineLifeAndNotify (30s interval)
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(retryHarness.getLife().availability.state, 'busy');
  assert.equal(retryHarness.getLife().availability.canSms, true);
  assert.equal(retryHarness.getLife().availability.canCall, false);
  assert.equal(retryHarness.getLife().pendingMessages.length, 0);
  assert.ok(retryHarness.geminiCalls.length >= 2);
  assert.equal(retryHarness.dom('voice-mode-btn').classList.contains('call-blocked'), true);

  // Passage à 05:30 -> appel autorisé !
  retryHarness.setNow(dec3, '05:30');
  retryHarness.intervalCbs[1]();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(retryHarness.getLife().availability.state, 'available');
  assert.equal(retryHarness.getLife().availability.canCall, true);
  assert.equal(retryHarness.dom('voice-mode-btn').classList.contains('call-blocked'), false);
});

test('19. V33 Transitions minuit/05h/05h30, migration V31 avec untilMs nocturne, garde-fou Gemini et préservation des missions', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const dec2 = '2026-12-02';
  const dec3 = '2026-12-03';

  // Transition continue 23:59 -> 00:00 -> 04:59 -> 05:00 -> 05:29 -> 05:30
  let life = PaulineLife.createEmptyLifeState(parisTime(dec2, '23:59'));
  life = PaulineLife.syncLifeState(life, { now: parisTime(dec2, '23:59') }).lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, true);

  life = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '00:00') }).lifeState;
  assert.equal(life.availability.state, 'sleeping');
  assert.equal(life.availability.canSms, false);
  assert.equal(life.availability.canCall, false);

  life = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '04:59') }).lifeState;
  assert.equal(life.availability.state, 'sleeping');
  assert.equal(life.availability.canSms, false);

  life = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:00') }).lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);

  life = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:29') }).lifeState;
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);

  life = PaulineLife.syncLifeState(life, { now: parisTime(dec3, '05:30') }).lifeState;
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, true);

  // Migration V31 : ancienne entrée avec untilMs renseigné (sans explicitUntil boolean) + mission acceptée aujourd'hui
  const legacyV31WithUntil = {
    version: 1,
    dateIso: dec2,
    missions: [
      {
        id: 'm-legit',
        dateIso: dec3,
        slot: 'lunch',
        venue: 'Flunch',
        status: 'accepted',
        startTime: '11:00',
        endTime: '15:00',
      },
    ],
    manualAvailability: {
      state: 'unavailable',
      canSms: false,
      canCall: false,
      reason: 'Pas de téléphone ce soir',
      untilMs: parisTime(dec3, '12:00').getTime(),
      setAtMs: parisTime(dec2, '22:00').getTime(),
    },
    pendingMessages: [
      { id: 'pm-v31', text: 'Bonne nuit', createdAtMs: parisTime(dec2, '22:10').getTime(), reason: 'unavailable' },
    ],
  };

  const migratedAt0544 = PaulineLife.syncLifeState(legacyV31WithUntil, {
    now: parisTime(dec3, '05:44'),
  }).lifeState;
  assert.equal(migratedAt0544.manualAvailability, null);
  assert.equal(migratedAt0544.availability.state, 'available');
  assert.equal(migratedAt0544.availability.canSms, true);
  assert.equal(migratedAt0544.availability.canCall, true);
  assert.equal(migratedAt0544.missions.length, 1);
  assert.equal(migratedAt0544.missions[0].status, 'accepted');

  // Garde-fou Gemini : une durée démesurée (999999 min) ne doit jamais créer un blocage multi-jours
  let guardedLife = PaulineLife.createEmptyLifeState(parisTime(dec3, '10:00'));
  PaulineLife.applyLifeExtractionUpdates(
    {
      availabilityOverride: {
        action: 'set_unavailable',
        reason: 'Rendez-vous',
        durationMinutes: 999999,
      },
    },
    guardedLife,
    parisTime(dec3, '10:00')
  );
  assert.equal(guardedLife.manualAvailability.explicitUntil, false);
  const nextDay0500 = PaulineLife.syncLifeState(guardedLife, {
    now: parisTime('2026-12-04', '05:00'),
  }).lifeState;
  assert.equal(nextDay0500.manualAvailability, null);
  assert.equal(nextDay0500.availability.state, 'busy');

  // clearManualAvailability retire le verrouillage manuel sans toucher aux missions acceptées
  const cleared = PaulineLife.clearManualAvailability(
    {
      ...migratedAt0544,
      manualAvailability: {
        state: 'unavailable',
        canSms: false,
        canCall: false,
        reason: 'Batterie vide',
        untilMs: parisTime(dec3, '09:00').getTime(),
        explicitUntil: true,
        setAtMs: parisTime(dec3, '07:00').getTime(),
      },
    },
    parisTime(dec3, '07:30')
  );
  assert.equal(cleared.clearedManual, true);
  assert.equal(cleared.lifeState.manualAvailability, null);
  assert.equal(cleared.lifeState.availability.state, 'available');
  assert.equal(cleared.lifeState.missions.length, 1);
  assert.equal(cleared.lifeState.missions[0].id, 'm-legit');
});

test('20. V33 Sécurisation complète des dates et timestamps contre Invalid time value', () => {
  const { PaulineContext, PaulineLife } = loadLifeAndContextHarness();
  const dec3Ms = parisTime('2026-12-03', '09:15').getTime();

  const badInputs = [
    new Date('invalid-date'),
    NaN,
    Infinity,
    -Infinity,
    1e20,
    -1e20,
    'not-a-date',
    { nowMs: dec3Ms },
    null,
    undefined,
  ];

  for (const bad of badInputs) {
    assert.doesNotThrow(() => {
      const p = PaulineContext.getParisParts(bad);
      assert.match(p.isoDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(p.timeStr, /^\d{2}:\d{2}$/);
      PaulineContext.getParisUtcOffsetMinutes(bad);
      PaulineContext.formatMessageClockParis(bad);
      PaulineContext.formatMessageTimestampParis(bad, bad);
      PaulineContext.formatFrenchDateSeparatorParis(bad, bad);
      const clockFromBad = PaulineContext.getRealtimeClockContext(bad, bad);
      PaulineContext.formatChronologicalTimelineForPrompt(
        [{ sender: 'user', text: 'Test', createdAt: bad }],
        'Coucou',
        clockFromBad
      );
      PaulineContext.formatChronologicalTimelineForPrompt(
        [{ sender: 'user', text: 'Test', createdAt: bad }],
        'Coucou'
      );
      PaulineContext.syncEventsFromUserMessage('Demain à 10h je vais au sport', [], () => 'ev-bad', bad);
    });
  }

  assert.equal(PaulineContext.resolveMessageEpochMs(1e20), null);
  assert.equal(PaulineContext.resolveMessageEpochMs(Infinity), null);
  assert.equal(PaulineContext.resolveMessageEpochMs('Invalid Date'), null);
  assert.equal(PaulineContext.parisDateTimeToEpochMs('2026-99-99', '10:00'), null);

  const sanitizedEvents = PaulineContext.sanitizePersistedEvents(
    [
      {
        id: 'evt-bad',
        title: 'Course',
        targetDateIso: 'not-a-date',
        remindAtMs: 1e20,
        createdAt: 'bad-date',
        updatedAt: NaN,
      },
    ],
    dec3Ms
  );
  assert.equal(sanitizedEvents.length, 1);

  const corruptedLife = {
    version: 1,
    dateIso: 'invalid',
    dayBrief: {
      dateIso: 'bad',
      chosenActivity: { label: 'Lecture', startedAtMs: 1e20, completedAtMs: 'bad' },
    },
    missions: [
      {
        id: 'm-corrupt',
        dateIso: '2026-12-02',
        slot: 'lunch',
        venue: 'Cantine',
        status: 'in_service',
        startMs: NaN,
        endMs: 'bad',
        updatedAtMs: 1e20,
      },
    ],
    manualAvailability: {
      state: 'unavailable',
      canSms: false,
      canCall: false,
      reason: 'Mode avion',
      untilMs: 1e20,
      setAtMs: 'invalid',
      explicitUntil: true,
    },
    pendingMessages: [
      { id: 'pm-corrupt', text: 'Coucou', createdAtMs: 1e20, reason: 'unavailable' },
    ],
    notifications: {
      enabled: true,
      permission: 'granted',
      lastNotifiedAtMs: Infinity,
      lastObservedState: 'unavailable',
    },
    availability: {
      state: 'unavailable',
      updatedAtMs: 'oops',
    },
  };

  assert.doesNotThrow(() => {
    const res = PaulineLife.syncLifeState(corruptedLife, { now: dec3Ms });
    assert.equal(res.lifeState.manualAvailability, null);
    assert.equal(res.lifeState.availability.state, 'available');
    assert.equal(res.lifeState.missions[0].status, 'completed');
    const promptBlock = PaulineLife.formatLifeStateForPrompt(res.lifeState, null, dec3Ms);
    assert.ok(promptBlock.includes('DISPONIBLE'));
  });
});

test('21. V33 App.js résilience localStorage corrompu + déblocage manuel + conservation des missions', async () => {
  const dec3 = '2026-12-03';
  const harness = createAppTestHarness({
    nowIso: dec3,
    nowHHMM: '10:00',
    initialMessages: [
      { id: 'm1', sender: 'user', text: 'Coucou', createdAt: 1e20 },
      { id: 'm2', sender: 'pauline', text: 'Bonjour mon cœur', createdAt: 'not-a-date', emotion: 'joie' },
      { id: 'm3', sender: 'user', text: 'Tu es réveillée ?', createdAt: parisTime(dec3, '09:50').getTime() },
    ],
    initialEvents: [
      { id: 'ev1', title: 'Courses', remindAtMs: 1e20, createdAt: 'bad' },
    ],
    initialLife: {
      version: 1,
      dateIso: dec3,
      missions: [
        {
          id: 'm-dinner-legit',
          dateIso: dec3,
          slot: 'dinner',
          venue: 'Restaurant Le Tourangeau',
          status: 'accepted',
          startTime: '18:00',
          endTime: '22:00',
        },
      ],
      manualAvailability: {
        state: 'unavailable',
        canSms: false,
        canCall: false,
        reason: 'Téléphone oublié dans le sac',
        untilMs: parisTime(dec3, '12:00').getTime(),
        explicitUntil: true,
        setAtMs: parisTime(dec3, '09:30').getTime(),
      },
      pendingMessages: [
        {
          id: 'pm-stuck-1',
          text: 'Tu es dispo maintenant ?',
          createdAtMs: parisTime(dec3, '09:50').getTime(),
          reason: 'unavailable',
        },
      ],
      notifications: { enabled: false, permission: 'default', lastObservedState: 'unavailable' },
    },
  });

  await new Promise((r) => setTimeout(r, 35));

  // L'app démarre sans Invalid time value, affiche la bannière + le bouton Débloquer, et garde les timers actifs
  assert.ok(harness.intervalCbs.length >= 2);
  assert.equal(harness.getLife().availability.state, 'unavailable');
  assert.equal(harness.dom('life-unlock-btn').classList.contains('hidden'), false);
  assert.equal(harness.geminiCalls.length, 0);

  // Déblocage manuel via le bouton de secours
  harness.dom('life-unlock-btn').dispatch('click');
  await new Promise((r) => setTimeout(r, 40));

  const afterUnlock = harness.getLife();
  assert.equal(afterUnlock.manualAvailability, null);
  assert.equal(afterUnlock.availability.state, 'available');
  assert.equal(afterUnlock.availability.canSms, true);
  assert.equal(afterUnlock.availability.canCall, true);
  // La vraie mission acceptée est intégralement préservée !
  assert.equal(afterUnlock.missions.length, 1);
  assert.equal(afterUnlock.missions[0].id, 'm-dinner-legit');
  assert.equal(afterUnlock.missions[0].status, 'accepted');
  // Le message en attente a repris et reçu une réponse Gemini
  assert.equal(afterUnlock.pendingMessages.length, 0);
  assert.ok(harness.geminiCalls.length >= 1);
  assert.equal(harness.dom('life-unlock-btn').classList.contains('hidden'), true);

  // Bouton de secours dans Paramètres (#life-reset-availability-btn) fonctionne également sans toucher aux missions
  harness.dom('life-reset-availability-btn').dispatch('click');
  const afterSettingsReset = harness.getLife();
  assert.equal(afterSettingsReset.missions.length, 1);
  assert.equal(afterSettingsReset.missions[0].id, 'm-dinner-legit');
  assert.equal(afterSettingsReset.missions[0].status, 'accepted');
  assert.equal(harness.dom('settings-modal').classList.contains('hidden'), true);
});

test('22. formatLifeStateForPrompt : compatibilité 3 arguments (SMS) vs options.voiceMode=true (appel en cours)', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const dec3 = '2026-12-03';
  const t1400 = parisTime(dec3, '14:00');
  let life = PaulineLife.createEmptyLifeState(t1400);
  life = PaulineLife.syncLifeState(life, { now: t1400 }).lifeState;

  // Appel historique à 3 arguments (SMS) : préserve la proposition d'appel naturelle
  const smsBlock = PaulineLife.formatLifeStateForPrompt(life, null, t1400);
  assert.match(smsBlock, /Note appel naturelle/);
  assert.match(smsBlock, /tu peux m’appeler si tu veux/);
  assert.match(smsBlock, /Appel possible maintenant : OUI/);

  // En appel vocal actif : ne propose jamais de s'appeler et indique déjà en communication
  const voiceBlock = PaulineLife.formatLifeStateForPrompt(life, null, t1400, { voiceMode: true });
  assert.doesNotMatch(voiceBlock, /tu peux m’appeler si tu veux/);
  assert.doesNotMatch(voiceBlock, /Appel possible maintenant : OUI/);
  assert.match(voiceBlock, /APPEL VOCAL EN DIRECT/i);
  assert.match(voiceBlock, /ne propose JAMAIS de t’appeler/i);

  // Même en état busy (05:15) avec voiceMode: true, pas de consigne SMS
  const t0515 = parisTime(dec3, '05:15');
  const busyLife = PaulineLife.syncLifeState(PaulineLife.createEmptyLifeState(t0515), { now: t0515 }).lifeState;
  const busyVoiceBlock = PaulineLife.formatLifeStateForPrompt(busyLife, null, t0515, { voiceMode: true });
  assert.doesNotMatch(busyVoiceBlock, /répondre brièvement par SMS/i);
  assert.match(busyVoiceBlock, /déjà en communication vocale/i);

  // Vérifie la propagation depuis PaulineContext.buildPaulineSystemInstruction
  const voiceSysPrompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Je t’explique ma journée.',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    paulineLife: life,
    now: t1400,
    voiceMode: true,
  });
  assert.doesNotMatch(voiceSysPrompt, /tu peux m’appeler si tu veux/);
  assert.match(voiceSysPrompt, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : APPEL VOCAL EN DIRECT/);

  const smsSysPrompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Coucou !',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    paulineLife: life,
    now: t1400,
    voiceMode: false,
  });
  assert.match(smsSysPrompt, /CANAL DE COMMUNICATION ACTUEL \(PRIORITAIRE\) : MESSAGERIE ÉCRITE \(SMS\)/);
  assert.match(smsSysPrompt, /tu peux m’appeler si tu veux/);
});

