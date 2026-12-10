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
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v35';"));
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
  initialMemories,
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
  if (initialMemories !== undefined) {
    storageMap.set('pauline_pwa_memories_v1', JSON.stringify(initialMemories));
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

test('23. Phase 1 : Utilitaires calendaires Europe/Paris (DST été/hiver) et PRNG déterministe', () => {
  const { PaulineLife } = loadLifeAndContextHarness();

  // Passage à l'heure d'été (2026-03-29 : journée de 23 h) et heure d'hiver (2026-10-25 : journée de 25 h)
  assert.equal(PaulineLife.addDaysToIsoDate('2026-03-28', 1), '2026-03-29');
  assert.equal(PaulineLife.addDaysToIsoDate('2026-03-29', 1), '2026-03-30');
  assert.equal(PaulineLife.addDaysToIsoDate('2026-10-24', 1), '2026-10-25');
  assert.equal(PaulineLife.addDaysToIsoDate('2026-10-25', 1), '2026-10-26');
  assert.equal(PaulineLife.addDaysToIsoDate('2026-03-01', -1), '2026-02-28');
  assert.equal(PaulineLife.diffDaysIso('2026-03-28', '2026-03-30'), 2);
  assert.equal(PaulineLife.diffDaysIso('2026-10-24', '2026-10-26'), 2);
  assert.equal(PaulineLife.diffDaysIso('2026-99-99', '2026-03-30'), null);

  // PRNG déterministe identique pour une même graine
  const rngA = PaulineLife.createDeterministicRng('2026-07-15|agency');
  const rngB = PaulineLife.createDeterministicRng('2026-07-15|agency');
  const rngC = PaulineLife.createDeterministicRng('2026-07-16|agency');
  const seqA = [rngA(), rngA(), rngA()];
  const seqB = [rngB(), rngB(), rngB()];
  const seqC = [rngC(), rngC(), rngC()];
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  seqA.forEach((v) => {
    assert.ok(v >= 0 && v < 1);
  });
});

test('24. Phase 1 : Rétrocompatibilité legacy, archivage durable avant purge 7j et indicateurs qualitatifs', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const oldDay = '2026-07-01';
  const today = '2026-07-20'; // +19 jours (> 7 jours)

  // Ancien état persisté sans lifeLog ni agency (rétrocompatibilité)
  const legacySaved = {
    version: 1,
    dateIso: oldDay,
    missions: [
      {
        id: 'm-old-cantine',
        dateIso: oldDay,
        slot: 'lunch',
        venue: 'Cantine scolaire',
        status: 'completed',
        startTime: '11:00',
        endTime: '15:00',
        updatedAtMs: parisTime(oldDay, '15:05').getTime(),
      },
      {
        id: 'm-future-legit',
        dateIso: '2026-07-21',
        slot: 'lunch',
        venue: 'Boulangerie',
        status: 'accepted',
        startTime: '07:00',
        endTime: '13:00',
      },
    ],
    manualAvailability: null,
    pendingMessages: [],
    notifications: { enabled: false, permission: 'default', lastObservedState: 'available' },
  };

  const synced = PaulineLife.syncLifeState(legacySaved, { now: parisTime(today, '10:00') }).lifeState;

  // Socle Phase 1 initialisé proprement
  assert.ok(synced.agency && synced.agency.name);
  assert.equal(synced.lastSyncedDateIso, today);
  assert.ok(Array.isArray(synced.lifeLog));

  // La mission vieille de 19 jours est purgée du tableau actif `missions` MAIS conservée durablement dans `lifeLog`
  assert.equal(synced.missions.some((m) => m.id === 'm-old-cantine'), false);
  assert.equal(synced.missions.some((m) => m.id === 'm-future-legit'), true);
  const archivedOld = synced.lifeLog.find((e) => e.missionId === 'm-old-cantine');
  assert.ok(archivedOld);
  assert.equal(archivedOld.kind, 'mission');
  assert.equal(archivedOld.status, 'done');
  assert.equal(archivedOld.dateIso, oldDay);
  assert.equal(archivedOld.location, 'Cantine scolaire');

  // Enregistrement idempotent d'une sortie personnelle dans lifeLog (zéro doublon)
  PaulineLife.recordLifeLogEntry(
    synced,
    {
      dateIso: '2026-07-17',
      period: 'midi',
      kind: 'social',
      title: 'Déjeuner avec Charlène',
      location: 'Tours centre',
      people: ['Charlène'],
      status: 'done',
      outcome: 'Très bon moment à papoter en terrasse',
      highlight: true,
    },
    parisTime('2026-07-17', '14:00')
  );
  PaulineLife.recordLifeLogEntry(
    synced,
    {
      dateIso: '2026-07-17',
      period: 'midi',
      kind: 'social',
      title: 'Déjeuner avec Charlène',
      location: 'Tours centre',
      people: ['Charlène'],
      status: 'done',
      outcome: 'Très bon moment à papoter en terrasse',
      highlight: true,
    },
    parisTime('2026-07-17', '14:05')
  );
  assert.equal(
    synced.lifeLog.filter((e) => e.title === 'Déjeuner avec Charlène').length,
    1
  );

  // Indicateurs qualitatifs sans comptabilité : 19 jours depuis le 01/07 -> serré
  const gap = PaulineLife.computeWorkGapDays(synced, today);
  assert.equal(gap.lastWorkedDateIso, oldDay);
  assert.equal(gap.consecutiveDaysWithoutWork, 19);
  assert.equal(PaulineLife.computeResourceComfort(synced, today), 'serre');

  // Ajout de 2 missions récentes terminées -> repasse en 'confortable' et écart remis à 1 jour
  PaulineLife.proposeOrUpdateMission(
    synced,
    { id: 'm-rec-1', dateIso: '2026-07-18', slot: 'lunch', venue: 'Flunch', status: 'completed' },
    parisTime('2026-07-18', '15:00')
  );
  PaulineLife.proposeOrUpdateMission(
    synced,
    { id: 'm-rec-2', dateIso: '2026-07-19', slot: 'lunch', venue: 'Cantine scolaire', status: 'completed' },
    parisTime('2026-07-19', '15:00')
  );
  assert.equal(PaulineLife.computeWorkGapDays(synced, today).consecutiveDaysWithoutWork, 1);
  assert.equal(PaulineLife.computeResourceComfort(synced, today), 'confortable');
});

test('25. Phase 2 : Point matinal variable autour de 8h, jours sans offre, et missions J / J+1 / J+2 cohérentes', () => {
  const { PaulineLife } = loadLifeAndContextHarness();

  // 1) Fenêtre variable et déterministe entre 07:50 et 08:25 Europe/Paris
  const seenTimes = new Set();
  for (let d = 1; d <= 15; d += 1) {
    const iso = '2026-08-' + String(d).padStart(2, '0');
    const w1 = PaulineLife.getDailyAgencyContactWindow(iso);
    const w2 = PaulineLife.getDailyAgencyContactWindow(iso);
    assert.deepEqual(w1, w2);
    assert.ok(w1.hhmm >= '07:50' && w1.hhmm <= '08:25', 'Window out of range: ' + w1.hhmm);
    seenTimes.add(w1.hhmm);
  }
  assert.ok(seenTimes.size >= 4, 'Morning contact time must vary across days');

  // 2) Avant l'heure matinale de contact (07:35) -> aucun point agence déclenché
  const earlyDay = '2026-08-03';
  let life = PaulineLife.createEmptyLifeState(parisTime(earlyDay, '07:35'));
  life = PaulineLife.syncLifeState(life, {
    now: parisTime(earlyDay, '07:35'),
    autonomousWork: true,
  }).lifeState;
  assert.equal(life.agency.lastCheckDateIso, '');

  // 3) Simulation sur 21 jours (08:30 puis 16:00 puis 23:00 chaque jour)
  let noOfferDays = 0;
  let offerDays = 0;
  let sameDayOffers = 0;
  let tomorrowOffers = 0;
  let dayAfterOffers = 0;

  for (let d = 3; d <= 23; d += 1) {
    const dayIso = '2026-08-' + String(d).padStart(2, '0');
    const morningSync = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '08:30'),
      autonomousWork: true,
    });
    life = morningSync.lifeState;
    assert.equal(life.agency.lastCheckDateIso, dayIso);

    if (life.agency.lastContactType === 'no_offer') {
      noOfferDays += 1;
    } else if (life.agency.lastContactType === 'mission_offer') {
      offerDays += 1;
      const generatedToday = life.missions.filter((m) =>
        m.id.startsWith('mission-auto-' + dayIso + '-')
      );
      assert.equal(generatedToday.length, 1);
      const gm = generatedToday[0];
      const offset = PaulineLife.diffDaysIso(dayIso, gm.dateIso);
      assert.ok(offset >= 0 && offset <= 2, 'Mission target offset must be 0, 1, or 2: ' + offset);
      if (offset === 0) {
        sameDayOffers += 1;
        assert.ok(gm.startTime >= '10:30', 'Same-day offer must start after 08h agency call');
      } else if (offset === 1) {
        tomorrowOffers += 1;
      } else {
        dayAfterOffers += 1;
      }
      // Jamais de cantine scolaire le mercredi(3), samedi(6) ou dimanche(0)
      if (gm.venueType === 'cantine') {
        const [yy, mm, dd] = gm.dateIso.split('-').map(Number);
        const wd = new Date(Date.UTC(yy, mm - 1, dd, 12, 0, 0)).getUTCDay();
        assert.ok([1, 2, 4, 5].includes(wd), 'School canteen only Mon/Tue/Thu/Fri');
      }
    }

    // Idempotence dans la même journée (re-sync à 09:00)
    const countBefore = life.missions.length;
    life = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '09:00'),
      autonomousWork: true,
    }).lifeState;
    assert.equal(life.missions.length, countBefore);

    // Avancement réaliste de la journée
    life = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '16:00'),
      autonomousWork: true,
    }).lifeState;
    life = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '23:00'),
      autonomousWork: true,
    }).lifeState;
  }

  assert.ok(noOfferDays >= 3, 'Must have irregular empty days without offer, got ' + noOfferDays);
  assert.ok(offerDays >= 5, 'Must have regular offer days over 3 weeks, got ' + offerDays);
  assert.ok(
    sameDayOffers >= 1 && (tomorrowOffers >= 1 || dayAfterOffers >= 1),
    'Offers should cover both J and J+1/J+2 horizons'
  );
});

test('26. Phase 2 : Décision autonome cohérente (conflits missions/événements, fatigue et aisance)', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-08-12';
  const now0815 = parisTime(day, '08:15');
  let life = PaulineLife.createEmptyLifeState(now0815);

  // 1) Conflit avec mission déjà acceptée -> refus
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-booked', dateIso: day, slot: 'lunch', venue: 'Cantine scolaire', status: 'accepted', startTime: '11:00', endTime: '14:30' },
    now0815
  );
  const conflictRes = PaulineLife.evaluateMissionOffer(
    life,
    { id: 'm-overlap', dateIso: day, slot: 'lunch', venue: 'Flunch Tours Nord', startTime: '11:30', endTime: '15:00' },
    { now: now0815 }
  );
  assert.equal(conflictRes.decision, 'declined');
  assert.match(conflictRes.reason, /incompatible/i);

  // 2) Conflit avec un événement utilisateur (lecture seule sans mutation) -> refus
  const userEvents = [
    {
      id: 'ev-dinner-marc',
      title: 'Dîner ensemble à Tours',
      status: 'planned',
      scheduledDate: day,
      scheduledTime: '20:00',
      durationMinutes: 120,
    },
  ];
  const eventsSnapshot = JSON.stringify(userEvents);
  const eventConflictRes = PaulineLife.evaluateMissionOffer(
    life,
    { id: 'm-dinner-clash', dateIso: day, slot: 'dinner', venue: 'Bistrot Saint-Pierre', startTime: '18:30', endTime: '22:30' },
    { now: now0815, events: userEvents }
  );
  assert.equal(eventConflictRes.decision, 'declined');
  assert.match(eventConflictRes.reason, /Dîner ensemble/i);
  assert.equal(JSON.stringify(userEvents), eventsSnapshot);

  // 3) Fatigue élevée + déjà 1 service dans la journée -> refus du 2e service
  life.dayBrief.fatigueLevel = 'fatiguee';
  const doubleShiftFatigued = PaulineLife.evaluateMissionOffer(
    life,
    { id: 'm-second', dateIso: day, slot: 'dinner', venue: 'Flunch Tours Nord', startTime: '18:00', endTime: '22:00' },
    { now: now0815 }
  );
  assert.equal(doubleShiftFatigued.decision, 'declined');
  assert.match(doubleShiftFatigued.reason, /deuxième service|récupérer/i);

  // 4) Série de 5 jours travaillés d'affilée en situation confortable -> refus pour souffler
  let streakLife = PaulineLife.createEmptyLifeState(parisTime('2026-08-20', '08:15'));
  for (let offset = 1; offset <= 5; offset += 1) {
    const dIso = PaulineLife.addDaysToIsoDate('2026-08-20', -offset);
    PaulineLife.proposeOrUpdateMission(
      streakLife,
      { id: 'm-prev-' + offset, dateIso: dIso, slot: 'lunch', venue: 'Flunch', status: 'completed' },
      parisTime(dIso, '15:00')
    );
  }
  assert.equal(PaulineLife.computeResourceComfort(streakLife, '2026-08-20'), 'confortable');
  const streakDecision = PaulineLife.evaluateMissionOffer(
    streakLife,
    { id: 'm-day6', dateIso: '2026-08-20', slot: 'lunch', venue: 'Cantine scolaire', startTime: '11:00', endTime: '14:30' },
    { now: parisTime('2026-08-20', '08:15') }
  );
  assert.equal(streakDecision.decision, 'declined');
  assert.match(streakDecision.reason, /pause|d’affilée/i);
});

test('27. Phase 2 : Chronologie stricte à la réouverture — zéro acceptation rétroactive ni faux travail passé', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-09-05';

  // 1) Offre dont le début (11:00) est déjà passé à 14:00 -> MUST expire, JAMAIS accepted/completed
  let lateLife = PaulineLife.createEmptyLifeState(parisTime(day, '14:00'));
  const lateEval = PaulineLife.evaluateMissionOffer(
    lateLife,
    {
      id: 'm-past-start',
      dateIso: day,
      slot: 'lunch',
      venue: 'Flunch Tours Nord',
      startTime: '11:00',
      endTime: '15:00',
      responseDeadlineMs: parisTime(day, '10:15').getTime(),
      source: 'autonomous_agency',
    },
    { now: parisTime(day, '14:00') }
  );
  assert.equal(lateEval.decision, 'expired');

  // 2) Offre dont l'échéance (10:15) est dépassée à 10:30 (même avant 11:00) -> MUST expire
  const expiredDeadlineEval = PaulineLife.evaluateMissionOffer(
    lateLife,
    {
      id: 'm-past-deadline',
      dateIso: day,
      slot: 'lunch',
      venue: 'Flunch Tours Nord',
      startTime: '11:00',
      endTime: '15:00',
      responseDeadlineMs: parisTime(day, '10:15').getTime(),
      source: 'autonomous_agency',
    },
    { now: parisTime(day, '10:30') }
  );
  assert.equal(expiredDeadlineEval.decision, 'expired');

  // 3) Fermeture multi-jours (2026-09-01 -> 2026-09-05 à 23:00) :
  // - Une mission proposée le 01/09 pour le 02/09 passe 'expired' (jamais 'completed' !)
  // - Une mission DÉJÀ acceptée le 01/09 pour le 02/09 passe légitimement 'completed'
  // - Aucune fausse mission 'completed' n'est fabriquée pour les jours manqués (03/09, 04/09, 05/09)
  let closedLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-01', '18:00'));
  PaulineLife.proposeOrUpdateMission(
    closedLife,
    {
      id: 'm-unanswered-prop',
      dateIso: '2026-09-02',
      slot: 'dinner',
      venue: 'Bistrot Saint-Pierre (SPDC)',
      status: 'proposed',
      startTime: '18:30',
      endTime: '22:30',
      responseDeadlineMs: parisTime('2026-09-02', '15:00').getTime(),
      source: 'autonomous_agency',
    },
    parisTime('2026-09-01', '18:00')
  );
  PaulineLife.proposeOrUpdateMission(
    closedLife,
    {
      id: 'm-already-accepted',
      dateIso: '2026-09-02',
      slot: 'lunch',
      venue: 'Cantine scolaire Curie (SPDC)',
      status: 'accepted',
      startTime: '11:00',
      endTime: '14:30',
      source: 'autonomous_agency',
    },
    parisTime('2026-09-01', '18:00')
  );

  const reopened = PaulineLife.syncLifeState(closedLife, {
    now: parisTime('2026-09-05', '23:00'),
    autonomousWork: true,
  }).lifeState;

  const unansweredAfter = reopened.missions.find((m) => m.id === 'm-unanswered-prop');
  const acceptedAfter = reopened.missions.find((m) => m.id === 'm-already-accepted');
  assert.equal(unansweredAfter.status, 'expired');
  assert.equal(acceptedAfter.status, 'completed');

  // Aucune mission pour le 03/09, 04/09 ou 05/09 ne doit être 'completed' rétroactivement à 23:00
  const fabricatedCompleted = reopened.missions.filter(
    (m) => m.status === 'completed' && m.dateIso > '2026-09-02' && m.dateIso <= '2026-09-05'
  );
  assert.equal(fabricatedCompleted.length, 0);
});

test('28. Phase 2 : Gestion réaliste préparation -> trajet -> service -> retour -> repos', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-08-18';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '09:30'));

  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-cycle',
      dateIso: day,
      slot: 'lunch',
      venue: 'Cantine scolaire Curie (SPDC)',
      status: 'accepted',
      startTime: '11:00',
      endTime: '15:00',
    },
    parisTime(day, '09:30')
  );

  // 10:05 : encore libre avant la préparation
  let s = PaulineLife.syncLifeState(life, { now: parisTime(day, '10:05') });
  life = s.lifeState;
  assert.equal(life.availability.phaseId, 'free_day');
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);

  // 10:25 (35 min avant 11:00) : préparation avant service (appel encore possible)
  s = PaulineLife.syncLifeState(life, { now: parisTime(day, '10:25') });
  life = s.lifeState;
  assert.equal(life.availability.phaseId, 'mission_prep');
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);

  // 10:45 (15 min avant 11:00) : trajet vers la mission -> busy (SMS ok, appel bloqué)
  s = PaulineLife.syncLifeState(life, { now: parisTime(day, '10:45') });
  life = s.lifeState;
  assert.equal(life.availability.phaseId, 'mission_commute');
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canSms, true);
  assert.equal(life.availability.canCall, false);
  assert.equal(s.shouldNotifyAvailable, false);

  // 12:15 : en service -> busy, appel bloqué, aucune notif prématurée
  s = PaulineLife.syncLifeState(life, { now: parisTime(day, '12:15') });
  life = s.lifeState;
  assert.equal(life.availability.phaseId, 'in_service');
  assert.equal(life.availability.state, 'busy');
  assert.equal(life.availability.canCall, false);
  assert.equal(s.shouldNotifyAvailable, false);

  // 15:05 : retour de service -> available + notification unique
  s = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:05') });
  life = s.lifeState;
  assert.equal(life.missions[0].status, 'completed');
  assert.equal(life.availability.phaseId, 'mission_return');
  assert.equal(life.availability.state, 'available');
  assert.equal(life.availability.canCall, true);
  assert.equal(s.shouldNotifyAvailable, true);
  PaulineLife.markNotificationDelivered(life, s.notificationPayload.key, parisTime(day, '15:05'));

  // 15:35 : retour terminé -> journée disponible, aucune notif en double
  s = PaulineLife.syncLifeState(life, { now: parisTime(day, '15:35') });
  assert.equal(s.lifeState.availability.phaseId, 'free_day');
  assert.equal(s.lifeState.availability.state, 'available');
  assert.equal(s.shouldNotifyAvailable, false);

  // Règle stricte 05:00-05:29 toujours prioritaire même si une mission démarre à 06:00
  let earlyLife = PaulineLife.createEmptyLifeState(parisTime(day, '05:15'));
  PaulineLife.proposeOrUpdateMission(
    earlyLife,
    { id: 'm-6am', dateIso: day, slot: 'custom', venue: 'Boulangerie', status: 'accepted', startTime: '06:00', endTime: '12:30' },
    parisTime(day, '05:00')
  );
  const at0515 = PaulineLife.syncLifeState(earlyLife, { now: parisTime(day, '05:15') }).lifeState;
  assert.equal(at0515.availability.state, 'busy');
  assert.equal(at0515.availability.canCall, false);
});

test('29. Phase 2 : Relances progressives après plusieurs jours sans travail', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  let life = PaulineLife.createEmptyLifeState(parisTime('2026-10-01', '15:00'));

  // Dernier service terminé le 01/10
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-last-work', dateIso: '2026-10-01', slot: 'lunch', venue: 'Flunch Tours Nord', status: 'completed' },
    parisTime('2026-10-01', '15:00')
  );

  // J+1 (02/10, 11:30) : seulement 1 jour -> pas encore de relance proactive
  life.agency.lastCheckDateIso = '2026-10-02';
  const day1 = PaulineLife.runAutonomousWorkCycle(life, { now: parisTime('2026-10-02', '11:30') });
  life = day1.lifeState;
  assert.equal(day1.followUp, null);

  // J+2 (03/10, 11:30) : 2 jours sans travail -> relance agence ('followup_call')
  life.agency.lastCheckDateIso = '2026-10-03';
  const day2 = PaulineLife.runAutonomousWorkCycle(life, { now: parisTime('2026-10-03', '11:30') });
  life = day2.lifeState;
  assert.ok(day2.followUp);
  assert.equal(day2.followUp.type, 'followup_call');
  assert.equal(life.agency.lastContactType, 'followup_call');
  assert.ok(life.lifeLog.some((e) => e.kind === 'agency' && e.dateIso === '2026-10-03'));

  // J+5 (06/10, 14:00) : 5 jours sans travail -> recherche élargie + dépôts de CV
  life.agency.lastCheckDateIso = '2026-10-06';
  const day5 = PaulineLife.runAutonomousWorkCycle(life, { now: parisTime('2026-10-06', '14:00') });
  life = day5.lifeState;
  assert.ok(day5.followUp);
  assert.equal(day5.followUp.type, 'broadened_search');
  assert.equal(life.agency.activeSearchBroadened, true);
  assert.ok(life.agency.backupAgenciesContacted.length >= 2);
  assert.ok(life.lifeLog.some((e) => e.kind === 'agency' && e.dateIso === '2026-10-06' && /CV/i.test(e.title)));

  // Pas de doublon de relance le même jour à 15:30
  const day5Repeat = PaulineLife.runAutonomousWorkCycle(life, { now: parisTime('2026-10-06', '15:30') });
  assert.equal(day5Repeat.followUp, null);
});

test('30. Phase 3 : Variété personnelle & sociale (amies, Noémie, Tours), journées calmes, météo SPDC et aisance', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  let life = PaulineLife.createEmptyLifeState(parisTime('2026-09-01', '09:00'));

  // Ajouter 3 missions récentes pour démarrer avec une aisance équilibrée/confortable
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-p3-1', dateIso: '2026-08-29', slot: 'lunch', venue: 'Flunch Tours Nord', status: 'completed' },
    parisTime('2026-08-29', '15:00')
  );
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-p3-2', dateIso: '2026-08-30', slot: 'lunch', venue: 'Restaurant Le Tourangeau (Tours)', status: 'completed' },
    parisTime('2026-08-30', '15:00')
  );
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-p3-3', dateIso: '2026-08-31', slot: 'lunch', venue: 'Cantine scolaire Curie (SPDC)', status: 'completed' },
    parisTime('2026-08-31', '15:00')
  );

  const sunnyWeatherSpdc = {
    city: 'Saint-Pierre-des-Corps',
    current: { temperature: 22, condition: 'Ensoleillé', precipitationMm: 0, windKmh: 10 },
  };
  const rainyWeatherSpdc = {
    city: 'Saint-Pierre-des-Corps',
    current: { temperature: 14, condition: 'Pluie modérée', precipitationMm: 4.2, windKmh: 22 },
  };
  const bronStormIgnored = {
    city: 'Bron',
    current: { temperature: 5, condition: 'Orage et neige', precipitationMm: 20, windKmh: 65 },
  };

  const peopleSeen = new Set();
  const titlesSeen = new Set();
  const moodReasonsEvening = new Set();
  let calmDaysCount = 0;
  let twoActivitiesDaysCount = 0;

  // Simuler 21 jours (alternance beau temps et pluie à SPDC)
  for (let d = 1; d <= 21; d += 1) {
    const dayIso = '2026-09-' + String(d).padStart(2, '0');
    const isRainDay = d % 4 === 0;
    const weather = isRainDay ? rainyWeatherSpdc : sunnyWeatherSpdc;

    // Maintenir une situation non serrée grâce à des missions ponctuelles passées hors jours fériés
    if (d % 6 === 0) {
      PaulineLife.proposeOrUpdateMission(
        life,
        { id: 'm-p3-keep-' + d, dateIso: PaulineLife.addDaysToIsoDate(dayIso, -1), slot: 'lunch', venue: 'Flunch', status: 'completed' },
        parisTime(PaulineLife.addDaysToIsoDate(dayIso, -1), '15:00')
      );
    }

    const morningSync = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '09:00'),
      autonomousPersonal: true,
      weather,
    });
    life = morningSync.lifeState;

    const plan = life.dayBrief.personalPlan || [];
    assert.ok(plan.length <= 2, 'Jamais plus de 2 activités personnelles planifiées par jour');
    if (plan.length === 0 || (plan.length === 1 && plan[0].kind === 'home')) {
      calmDaysCount += 1;
    }
    if (plan.length === 2) {
      twoActivitiesDaysCount += 1;
    }

    for (const item of plan) {
      titlesSeen.add(item.title);
      (item.people || []).forEach((p) => peopleSeen.add(p));
      if (isRainDay) {
        assert.notEqual(item.category, 'outdoor', 'Aucune sortie outdoor planifiée les jours de pluie à SPDC');
      }
      assert.doesNotMatch(item.title, /plaid.*livre.*jazz/i);
    }

    // Vérifier aussi la variété des humeurs du soir sans plaid/livre/jazz systématique
    const eveningSync = PaulineLife.syncLifeState(life, {
      now: parisTime(dayIso, '22:45'),
      autonomousPersonal: true,
      weather,
    });
    life = eveningSync.lifeState;
    moodReasonsEvening.add(life.availability.reason);
  }

  assert.ok(titlesSeen.size >= 8, 'Grande variété de titres d’activités attendue, obtenu: ' + titlesSeen.size);
  assert.ok(peopleSeen.has('Noémie'), 'Doit inclure sa sœur Noémie sur la période');
  assert.ok(
    ['Charlène', 'Éléonore', 'Estelle', 'Manon'].filter((f) => peopleSeen.has(f)).length >= 2,
    'Doit inclure plusieurs amies différentes : ' + Array.from(peopleSeen).join(', ')
  );
  assert.ok(calmDaysCount >= 2, 'Doit conserver des journées calmes sans sur-remplissage, obtenu: ' + calmDaysCount);
  assert.ok(twoActivitiesDaysCount >= 1, 'Doit parfois avoir 2 activités sur une journée libre');
  assert.ok(moodReasonsEvening.size >= 3, 'Les humeurs du soir doivent varier');

  // Vérifier que la météo de Bron (Lyon) est strictement ignorée au profit de la météo SPDC/inconnue
  let bronLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-25', '09:00'));
  const actBron = PaulineLife.selectCoherentDailyActivity(bronStormIgnored, bronLife, parisTime('2026-09-25', '11:00'));
  assert.equal(actBron.basedOnWeather, 'météo inconnue');

  // Vérifier le filtre aisance financière 'serre' : aucune sortie modérément coûteuse (ex: resto/shopping)
  let tightLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-26', '09:00'));
  assert.equal(PaulineLife.computeResourceComfort(tightLife, '2026-09-26'), 'serre');
  for (let d = 1; d <= 10; d += 1) {
    const dayIso = '2026-10-' + String(d).padStart(2, '0');
    const res = PaulineLife.planPersonalDay(tightLife, {
      now: parisTime(dayIso, '09:00'),
      weather: sunnyWeatherSpdc,
    });
    for (const item of res.planned) {
      const tpl = PaulineLife.PERSONAL_ACTIVITY_CATALOG.find((c) => c.key === item.catalogKey);
      if (tpl) {
        assert.notEqual(tpl.costTier, 'moderate', 'En période serrée, éviter les sorties coûteuses : ' + item.title);
      }
    }
    tightLife.dayBrief.personalPlannedDateIso = '';
  }
});

test('31. Phase 3 : Articulation missions/événements, blocage appel cinéma, et passage minuit vers lifeLog', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-09-12'; // samedi

  // 1) Mission déjeuner + dîner utilisateur en soirée -> les activités personnelles respectent les deux créneaux
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '09:00'));
  PaulineLife.proposeOrUpdateMission(
    life,
    { id: 'm-work-noon', dateIso: day, slot: 'lunch', venue: 'Flunch Tours Nord', status: 'accepted', startTime: '11:00', endTime: '15:00' },
    parisTime(day, '08:30')
  );
  const events = [
    {
      id: 'ev-user-eve',
      title: 'Appel anniversaire Marc',
      status: 'planned',
      scheduledDate: day,
      scheduledTime: '20:00',
      durationMinutes: 90,
    },
  ];
  const eventsSnap = JSON.stringify(events);

  const plannedWithWork = PaulineLife.planPersonalDay(life, {
    now: parisTime(day, '09:00'),
    events,
    weather: { city: 'Saint-Pierre-des-Corps', current: { temperature: 20, condition: 'Clair', precipitationMm: 0 } },
  });
  assert.equal(JSON.stringify(events), eventsSnap, 'events doit rester en lecture seule');
  for (const item of plannedWithWork.planned) {
    // Doit éviter 10:05–15:30 (travail + marges) et 19:30–22:00 (événement utilisateur + marges)
    assert.ok(
      !(item.startMs < parisTime(day, '15:30').getTime() && parisTime(day, '10:05').getTime() < item.endMs),
      'Activité perso ne doit pas chevaucher la mission'
    );
    assert.ok(
      !(item.startMs < parisTime(day, '22:00').getTime() && parisTime(day, '19:30').getTime() < item.endMs),
      'Activité perso ne doit pas chevaucher l’événement utilisateur'
    );
  }

  // 2) Séance cinéma en cours : occupe Pauline (busy, SMS ok, appel bloqué) puis redevient disponible avec notif unique
  let cineLife = PaulineLife.createEmptyLifeState(parisTime(day, '14:00'));
  cineLife = PaulineLife.syncLifeState(cineLife, { now: parisTime(day, '14:00') }).lifeState;
  PaulineLife.applyImpromptuChange(
    cineLife,
    {
      type: 'add',
      replacement: {
        title: 'Séance de cinéma aux Studios avec Manon',
        kind: 'social',
        category: 'outing',
        location: 'Cinéma Tours centre',
        people: ['Manon'],
        period: 'apres_midi',
        startTime: '15:00',
        endTime: '17:10',
        blocksCall: true,
      },
    },
    parisTime(day, '14:00')
  );

  // À 15:45 (en séance) -> busy, appel bloqué
  let cineSync = PaulineLife.syncLifeState(cineLife, { now: parisTime(day, '15:45') });
  cineLife = cineSync.lifeState;
  assert.equal(cineLife.availability.state, 'busy');
  assert.equal(cineLife.availability.canSms, true);
  assert.equal(cineLife.availability.canCall, false);
  assert.equal(cineLife.availability.phaseId, 'personal_cinema');
  assert.equal(cineSync.shouldNotifyAvailable, false);

  // À 17:15 (séance finie) -> done dans lifeLog, redevient available + notif unique
  cineSync = PaulineLife.syncLifeState(cineLife, { now: parisTime(day, '17:15') });
  cineLife = cineSync.lifeState;
  assert.equal(cineLife.availability.state, 'available');
  assert.equal(cineLife.availability.canCall, true);
  assert.equal(cineSync.shouldNotifyAvailable, true);
  const cineLog = cineLife.lifeLog.find((e) => /cinéma/i.test(e.title));
  assert.ok(cineLog);
  assert.equal(cineLog.status, 'done');

  // 3) Passage à minuit (lendemain matin 09:00) : une activité planifiée de la veille passe bien 'done' dans lifeLog avant reset du dayBrief
  let rollLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-14', '14:00'));
  PaulineLife.applyImpromptuChange(
    rollLife,
    {
      type: 'add',
      replacement: {
        title: 'Pâtisserie maison (gâteau au yaourt)',
        kind: 'home',
        category: 'indoor',
        location: 'Appartement SPDC',
        period: 'apres_midi',
        startTime: '16:00',
        endTime: '17:30',
      },
    },
    parisTime('2026-09-14', '14:00')
  );
  rollLife = PaulineLife.syncLifeState(rollLife, { now: parisTime('2026-09-15', '09:00') }).lifeState;
  const finalizedEntry = rollLife.lifeLog.find((e) => e.dateIso === '2026-09-14' && /Pâtisserie/i.test(e.title));
  assert.ok(finalizedEntry);
  assert.equal(finalizedEntry.status, 'done');
  assert.equal(rollLife.dayBrief.personalPlan.length, 0);
});

test('32. Phase 3 : Imprévus sans contradiction dans lifeLog, protection du passé et conflit nouvelle mission', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const day = '2026-09-16';
  let life = PaulineLife.createEmptyLifeState(parisTime(day, '09:00'));

  // 1) Activité extérieure prévue à 14:30 -> averse soudaine à 13:15 -> weather_pivot autonome sans contradiction
  PaulineLife.applyImpromptuChange(
    life,
    {
      type: 'add',
      replacement: {
        id: 'pers-walk-planned',
        title: 'Grande marche le long des bords de Loire avec Manon',
        kind: 'social',
        category: 'outdoor',
        location: 'Bords de Loire',
        people: ['Manon'],
        period: 'apres_midi',
        startTime: '14:30',
        endTime: '16:15',
      },
    },
    parisTime(day, '09:00')
  );
  life.dayBrief.personalPlannedDateIso = day;

  const rainyCycle = PaulineLife.runAutonomousPersonalCycle(life, {
    now: parisTime(day, '13:15'),
    weather: {
      city: 'Saint-Pierre-des-Corps',
      current: { temperature: 13, condition: 'Averse et pluie', precipitationMm: 5.1, windKmh: 28 },
    },
  });
  assert.ok(rainyCycle.impromptu);
  assert.equal(rainyCycle.impromptu.trigger, 'weather_pivot');

  const oldWalkPlan = life.dayBrief.personalPlan.find((x) => x.id === 'pers-walk-planned');
  const pivotItem = life.dayBrief.personalPlan.find((x) => x.replacedFromId === 'pers-walk-planned');
  assert.equal(oldWalkPlan.status, 'changed');
  assert.ok(pivotItem, 'Une activité de repli à l’abri doit être créée');
  assert.notEqual(pivotItem.category, 'outdoor');

  const oldWalkLog = life.lifeLog.find((e) => e.title.includes('Grande marche le long des bords de Loire'));
  const pivotLog = life.lifeLog.find((e) => e.id === pivotItem.logId);
  assert.equal(oldWalkLog.status, 'changed', 'L’ancien plan doit être marqué changed dans lifeLog (jamais done)');
  assert.ok(pivotLog);

  // 2) Ne jamais modifier rétroactivement une activité déjà 'done'
  pivotItem.status = 'done';
  const attemptMutateDone = PaulineLife.applyImpromptuChange(
    life,
    { type: 'cancel', targetId: pivotItem.id, reason: 'Trop tard' },
    parisTime(day, '18:00')
  );
  assert.equal(attemptMutateDone.changed, false);
  assert.equal(pivotItem.status, 'done');

  // 3) Ouverture tardive à 20:00 : aucune activité du matin ou de l’après-midi passée ne doit être planifiée rétroactivement
  let lateDayLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-17', '20:00'));
  const latePlan = PaulineLife.planPersonalDay(lateDayLife, {
    now: parisTime('2026-09-17', '20:00'),
    weather: { city: 'Saint-Pierre-des-Corps', current: { temperature: 19, condition: 'Clair', precipitationMm: 0 } },
  });
  for (const item of latePlan.planned) {
    assert.ok(item.endMs > parisTime('2026-09-17', '20:00').getTime(), 'Aucune activité déjà passée fabriquée à 20h');
  }

  // 4) Acceptation d’une mission d’intérim en cours de journée -> annule proprement l’activité perso sur ce créneau
  let conflictLife = PaulineLife.createEmptyLifeState(parisTime('2026-09-18', '10:00'));
  PaulineLife.applyImpromptuChange(
    conflictLife,
    {
      type: 'add',
      replacement: {
        id: 'pers-pm-shopping',
        title: 'Session shopping rue Nationale avec Éléonore',
        kind: 'social',
        category: 'shopping',
        people: ['Éléonore'],
        period: 'apres_midi',
        startTime: '14:30',
        endTime: '16:45',
      },
    },
    parisTime('2026-09-18', '10:00')
  );
  conflictLife.dayBrief.personalPlannedDateIso = '2026-09-18';
  PaulineLife.proposeOrUpdateMission(
    conflictLife,
    {
      id: 'm-new-lunch',
      dateIso: '2026-09-18',
      slot: 'lunch',
      venue: 'Restaurant Le Tourangeau (Tours)',
      status: 'accepted',
      startTime: '11:30',
      endTime: '15:00',
    },
    parisTime('2026-09-18', '10:15')
  );
  PaulineLife.runAutonomousPersonalCycle(conflictLife, { now: parisTime('2026-09-18', '10:20') });
  const cancelledShop = conflictLife.dayBrief.personalPlan.find((x) => x.id === 'pers-pm-shopping');
  assert.equal(cancelledShop.status, 'cancelled');
  const cancelledShopLog = conflictLife.lifeLog.find((e) => e.id === cancelledShop.logId);
  assert.equal(cancelledShopLog.status, 'cancelled');
});

test('33. Phase 3 : Cycle combiné autonome travail + vie personnelle (autonomousLife: true) sur plusieurs jours', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  let life = PaulineLife.createEmptyLifeState(parisTime('2026-10-05', '07:40'));
  const weatherSpdc = {
    city: 'Saint-Pierre-des-Corps',
    current: { temperature: 17, condition: 'Partiellement nuageux', precipitationMm: 0, windKmh: 12 },
  };

  for (let d = 5; d <= 11; d += 1) {
    const dayIso = '2026-10-' + String(d).padStart(2, '0');
    for (const hhmm of ['08:30', '13:00', '17:30', '21:30']) {
      const res = PaulineLife.syncLifeState(life, {
        now: parisTime(dayIso, hhmm),
        autonomousLife: true,
        weather: weatherSpdc,
      });
      life = res.lifeState;

      // Invariant : jamais de conflit simultané entre une mission acceptée/en service et un item perso actif
      const committedWork = life.missions.filter(
        (m) => m.dateIso === dayIso && (m.status === 'accepted' || m.status === 'in_service')
      );
      const activePersonal = (life.dayBrief.personalPlan || []).filter(
        (x) => x.dateIso === dayIso && (x.status === 'planned' || x.status === 'in_progress')
      );
      for (const pItem of activePersonal) {
        for (const w of committedWork) {
          assert.equal(
            pItem.startMs < w.endMs && w.startMs < pItem.endMs,
            false,
            'Pas de chevauchement simultané travail/perso le ' + dayIso
          );
        }
      }
    }
  }

  assert.ok(life.lifeLog.length >= 4, 'lifeLog doit mémoriser les événements pro et perso de la semaine');
});

test('34. Phase 4 : Synthèse quotidienne, J+1/J+2, consignes anti-récitation et préservation mode vocal', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const today = '2026-10-15';
  const tomorrow = '2026-10-16';
  const dayAfter = '2026-10-17';
  const now1130 = parisTime(today, '11:30');

  let life = PaulineLife.createEmptyLifeState(parisTime(today, '08:30'));
  life = PaulineLife.syncLifeState(life, {
    now: now1130,
    autonomousPersonal: true,
    weather: { city: 'Saint-Pierre-des-Corps', current: { temperature: 19, condition: 'Ensoleillé', precipitationMm: 0 } },
  }).lifeState;

  // Assurer au moins une sortie sociale dans personalPlan pour aujourd'hui
  PaulineLife.applyImpromptuChange(
    life,
    {
      type: 'add',
      replacement: {
        id: 'pers-p4-charlene',
        title: 'Café en terrasse Place Plumereau avec Charlène',
        kind: 'social',
        category: 'social',
        location: 'Place Plumereau (Tours)',
        people: ['Charlène'],
        period: 'apres_midi',
        startTime: '15:00',
        endTime: '16:45',
      },
    },
    now1130
  );

  // Ajouter une mission acceptée J+1 et une proposition J+2
  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-j1-cantine',
      dateIso: tomorrow,
      slot: 'lunch',
      venue: 'Cantine scolaire Curie (SPDC)',
      status: 'accepted',
      startTime: '11:00',
      endTime: '14:30',
    },
    now1130
  );
  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-j2-flunch',
      dateIso: dayAfter,
      slot: 'dinner',
      venue: 'Flunch Tours Nord',
      status: 'proposed',
      startTime: '18:00',
      endTime: '22:00',
    },
    now1130
  );

  const smsPrompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Coucou, tu fais quoi aujourd’hui et demain ?',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    weather: { city: 'Saint-Pierre-des-Corps', current: { temperature: 19, condition: 'Ensoleillé', precipitationMm: 0 } },
    paulineLife: life,
    now: now1130,
    voiceMode: false,
  });

  assert.match(smsPrompt, /Vie personnelle & sorties du jour/i);
  assert.match(smsPrompt, /Place Plumereau avec Charlène/i);
  assert.match(smsPrompt, /Travail & agence/i);
  assert.match(smsPrompt, /Prochains jours \(J\+1 \/ J\+2/i);
  assert.match(smsPrompt, /Demain \(2026-10-16\) · \[ACCEPTÉE À VENIR\] Cantine scolaire Curie \(SPDC\) \(11:00–14:30\)/);
  assert.match(smsPrompt, /Après-demain \(2026-10-17\) · \[PROPOSÉE PAR L’AGENCE.*Flunch Tours Nord/);
  assert.match(smsPrompt, /sans JAMAIS réciter ton journal ni transformer chaque réponse en compte rendu/i);
  assert.doesNotMatch(smsPrompt, /\d+\s*€|euros/i);

  // Vérifier aussi la compatibilité stricte en appel vocal en direct
  const voicePrompt = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu as prévu quoi demain ?',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    paulineLife: life,
    now: now1130,
    voiceMode: true,
  });
  assert.match(voicePrompt, /APPEL VOCAL EN DIRECT/i);
  assert.doesNotMatch(voicePrompt, /tu peux m’appeler si tu veux/);
  assert.match(voicePrompt, /Demain \(2026-10-16\).*Cantine scolaire Curie/);
});

test('35. Phase 4 : Rappel contextuel dans lifeLog (événements récents ET souvenirs plus anciens selon le sujet)', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const today = '2026-10-20';
  const now1400 = parisTime(today, '14:00');
  let life = PaulineLife.createEmptyLifeState(now1400);

  // Bruit de point matin sans offre (ne doit PAS polluer les souvenirs récents)
  PaulineLife.recordLifeLogEntry(
    life,
    {
      id: 'log-agency-noise-1',
      dateIso: '2026-10-19',
      period: 'matin',
      kind: 'agency',
      title: 'Point matin · Aucune mission proposée',
      location: 'Tours Intérim Restauration',
      status: 'done',
      outcome: 'Aucun appel ni mission proposée ce matin par l’agence.',
    },
    parisTime('2026-10-19', '08:10')
  );

  // Événement récent (il y a 2 jours)
  PaulineLife.recordLifeLogEntry(
    life,
    {
      id: 'log-recent-shop',
      dateIso: '2026-10-18',
      period: 'apres_midi',
      kind: 'social',
      title: 'Session shopping rue Nationale avec Éléonore',
      location: 'Rue Nationale (Tours)',
      people: ['Éléonore'],
      status: 'done',
      outcome: 'Trouvé une jolie blouse bordeaux ensemble',
      highlight: true,
    },
    parisTime('2026-10-18', '17:00')
  );

  // Souvenirs plus anciens (> 4 jours) sur des sujets distincts : Noémie, cantine, Manon cinéma
  PaulineLife.recordLifeLogEntry(
    life,
    {
      id: 'log-old-noemie',
      dateIso: '2026-10-05',
      period: 'apres_midi',
      kind: 'social',
      title: 'Balade en ville et lèche-vitrines à Tours avec Noémie',
      location: 'Tours centre',
      people: ['Noémie'],
      status: 'done',
      outcome: 'Noémie m’a encore piqué mon écharpe en rigolant',
      highlight: true,
    },
    parisTime('2026-10-05', '17:00')
  );
  PaulineLife.recordLifeLogEntry(
    life,
    {
      id: 'log-old-cantine',
      dateIso: '2026-10-08',
      period: 'midi',
      kind: 'mission',
      missionId: 'm-old-cantine-p4',
      title: 'Mission intérim · Cantine scolaire Jean-Jaurès (Tours)',
      location: 'Cantine scolaire Jean-Jaurès (Tours)',
      status: 'done',
      outcome: 'Mission effectuée (11:15–14:30) · Bonne équipe en cuisine',
      highlight: true,
    },
    parisTime('2026-10-08', '14:40')
  );
  PaulineLife.recordLifeLogEntry(
    life,
    {
      id: 'log-old-cine',
      dateIso: '2026-10-03',
      period: 'soiree',
      kind: 'social',
      title: 'Séance ciné aux Studios avec Manon',
      location: 'Cinéma Les Studios (Tours)',
      people: ['Manon'],
      status: 'done',
      outcome: 'Super film français puis chocolat chaud',
      highlight: true,
    },
    parisTime('2026-10-03', '22:00')
  );

  // 1) Discussion sur sa sœur Noémie -> remonte le souvenir plus ancien sur Noémie + récent avec Éléonore, sans bruit no_offer
  const selNoemie = PaulineLife.selectRelevantLifeLogEntries(life, now1400, {
    userMessage: 'Tu as eu des nouvelles de ta sœur Noémie récemment ?',
    recentMessages: [],
  });
  assert.ok(selNoemie.recent.some((e) => e.id === 'log-recent-shop'));
  assert.equal(selNoemie.recent.some((e) => e.id === 'log-agency-noise-1'), false);
  assert.ok(selNoemie.topicMatches.some((e) => e.id === 'log-old-noemie'));

  const promptNoemie = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu as eu des nouvelles de ta sœur Noémie récemment ?',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    paulineLife: life,
    now: now1400,
  });
  assert.match(promptNoemie, /Session shopping rue Nationale avec Éléonore/);
  assert.match(promptNoemie, /Noémie m’a encore piqué mon écharpe/);
  assert.doesNotMatch(promptNoemie, /Point matin · Aucune mission proposée/);

  // 2) Discussion sur son travail en cantine -> remonte la mission cantine du 08/10
  const promptWork = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Comment s’était passé ton dernier service à la cantine ?',
    userName: 'Marc',
    messages: [],
    memories: [],
    events: [],
    paulineLife: life,
    now: now1400,
  });
  assert.match(promptWork, /Cantine scolaire Jean-Jaurès/);

  // 3) Thème tiré de l'historique récent (Manon / cinéma) même si le dernier message est court
  const selFromHistory = PaulineLife.selectRelevantLifeLogEntries(life, now1400, {
    userMessage: 'Et ça t’avait plu ?',
    recentMessages: [{ sender: 'user', text: 'Je pensais à Manon et votre sortie au cinéma.' }],
  });
  assert.ok(selFromHistory.topicMatches.some((e) => e.id === 'log-old-cine'));
});

test('36. Phase 4 : Visibilité J+1 dans buildExtractionPrompt, mise à jour J+1 et lecture seule stricte de state.events', () => {
  const { PaulineLife, PaulineContext } = loadLifeAndContextHarness();
  const today = '2026-10-22';
  const tomorrow = '2026-10-23';
  const now1030 = parisTime(today, '10:30');

  let life = PaulineLife.createEmptyLifeState(now1030);
  PaulineLife.proposeOrUpdateMission(
    life,
    {
      id: 'm-j1-boulangerie',
      dateIso: tomorrow,
      slot: 'custom',
      venue: 'Boulangerie La Mie Dorée (SPDC)',
      status: 'proposed',
      startTime: '06:45',
      endTime: '13:00',
      source: 'agency_chat',
    },
    now1030
  );

  // Événements utilisateur strictement figés (read-only)
  const frozenEvents = [
    Object.freeze({
      id: 'ev-user-1',
      title: 'Dîner ensemble chez toi',
      status: 'planned',
      actor: 'user',
      people: Object.freeze(['Marc']),
      steps: Object.freeze([]),
      scheduledDate: tomorrow,
      scheduledTime: '20:00',
      durationMinutes: 120,
    }),
  ];
  Object.freeze(frozenEvents);
  const eventsSnapshot = JSON.stringify(frozenEvents);

  // Passage dans syncLifeState + formatLifeStateForPrompt : aucune mutation de frozenEvents ni fuite dans lifeLog
  const synced = PaulineLife.syncLifeState(life, {
    now: now1030,
    autonomousLife: true,
    events: frozenEvents,
    weather: { city: 'Saint-Pierre-des-Corps', current: { temperature: 16, condition: 'Nuageux', precipitationMm: 0 } },
  });
  life = synced.lifeState;
  assert.equal(JSON.stringify(frozenEvents), eventsSnapshot);
  assert.equal(
    life.lifeLog.some((e) => /Dîner ensemble chez toi/i.test(e.title)),
    false,
    'Les événements de l’utilisateur ne doivent jamais être recopiés dans lifeLog'
  );

  // buildExtractionPrompt rend visible J+1 + schéma dateIso
  const extPrompt = PaulineContext.buildExtractionPrompt({
    userMessage: 'Tu vas prendre la boulangerie demain matin ?',
    paulineReply: 'Oui, je viens de confirmer avec l’agence, j’y serai demain de 06 h 45 à 13 h !',
    existingMemories: [],
    existingEvents: frozenEvents,
    paulineLife: life,
    recentMessages: [],
    now: now1030,
  });
  assert.match(extPrompt, /Missions d’intérim de Pauline aujourd’hui :/);
  assert.match(extPrompt, /Demain J\+1 \(2026-10-23\) :/);
  assert.match(extPrompt, /\[m-j1-boulangerie\] \(proposed\) Boulangerie La Mie Dorée \(SPDC\) \[custom 06:45–13:00\]/);
  assert.match(extPrompt, /"dateIso":"YYYY-MM-DD\?"/);

  // applyExtractionResult sur J+1 met bien à jour J+1 sans créer de doublon sur aujourd'hui ni toucher à events
  const state = {
    memories: [],
    events: frozenEvents,
    memoryUsage: {},
    paulineLife: life,
  };
  const extRes = PaulineContext.applyExtractionResult(
    {
      newMemories: [],
      eventUpdates: [],
      paulineLifeUpdates: {
        missions: [
          {
            action: 'accept',
            id: 'm-j1-boulangerie',
            dateIso: tomorrow,
            slot: 'custom',
            venue: 'Boulangerie La Mie Dorée (SPDC)',
            startTime: '06:45',
            endTime: '13:00',
          },
        ],
      },
    },
    state,
    () => 'id-p4',
    now1030.getTime()
  );
  assert.equal(extRes.lifeChanged, true);
  assert.equal(JSON.stringify(state.events), eventsSnapshot);
  const j1Mission = state.paulineLife.missions.find((m) => m.id === 'm-j1-boulangerie');
  assert.ok(j1Mission);
  assert.equal(j1Mission.dateIso, tomorrow);
  assert.equal(j1Mission.status, 'accepted');
  assert.equal(
    state.paulineLife.missions.filter((m) => m.id === 'm-j1-boulangerie').length,
    1
  );
});

test('37. Phase 4 : Activation réelle dans app.js, zéro doublon aux réouvertures et préservation memories/messages/events', async () => {
  const day = '2026-10-12';
  const existingMemories = [
    { id: 'mem-1', title: 'Musique préférée', detail: 'Aime Tool et Dream Theater', source: 'manual' },
  ];
  const existingMessages = [
    { id: 'msg-1', sender: 'user', text: 'Coucou ma chérie', createdAt: parisTime(day, '08:10').getTime() },
  ];
  const existingEvents = [
    {
      id: 'ev-marc-soir',
      title: 'Dîner ensemble chez Marc',
      status: 'planned',
      scheduledDate: day,
      scheduledTime: '20:00',
      durationMinutes: 120,
    },
  ];
  const initialLogSeed = {
    version: 1,
    dateIso: day,
    missions: [],
    lifeLog: [
      {
        id: 'log-seed-noemie',
        dateIso: '2026-10-04',
        period: 'apres_midi',
        kind: 'social',
        title: 'Thé et papotage chez Noémie',
        location: 'Chez Noémie (Tours)',
        people: ['Noémie'],
        status: 'done',
        outcome: 'On a cuisiné des crêpes toutes les deux',
        highlight: true,
        updatedAtMs: parisTime('2026-10-04', '17:00').getTime(),
      },
    ],
    manualAvailability: null,
    pendingMessages: [],
    notifications: { enabled: true, permission: 'granted', lastObservedState: 'available' },
  };

  // 1) Démarrage normal de l'app à 08:45 (après la fenêtre matinale d'agence)
  const hLive = createAppTestHarness({
    nowIso: day,
    nowHHMM: '08:45',
    initialLife: initialLogSeed,
    initialMemories: existingMemories,
    initialMessages: existingMessages,
    initialEvents: existingEvents,
  });
  await new Promise((r) => setTimeout(r, 40));

  const lifeAfterInit = hLive.getLife();
  assert.equal(lifeAfterInit.agency.lastCheckDateIso, day, 'Le moteur pro autonome doit s’exécuter au démarrage normal');
  assert.equal(lifeAfterInit.dayBrief.personalPlannedDateIso, day, 'Le moteur perso autonome doit s’exécuter au démarrage normal');
  assert.equal(hLive.getMessages().length, 1, 'Les messages existants doivent être intacts');
  assert.deepEqual(
    JSON.parse(hLive.storageMap.get('pauline_pwa_memories_v1')),
    existingMemories,
    'Les souvenirs existants doivent être intacts'
  );
  assert.deepEqual(
    JSON.parse(hLive.storageMap.get('pauline_pwa_events_v1')),
    existingEvents,
    'Les événements utilisateur ne doivent jamais être altérés par le moteur autonome'
  );

  // Invariant : aucune activité perso générée à 20h en conflit avec Dîner ensemble chez Marc
  for (const item of lifeAfterInit.dayBrief.personalPlan || []) {
    assert.equal(
      item.startMs < parisTime(day, '22:30').getTime() && parisTime(day, '19:30').getTime() < item.endMs,
      false,
      'Le moteur perso activé dans app.js doit respecter state.events en lecture seule'
    );
  }

  // 2) Ticks périodiques répétés (30s) : zéro doublon
  const missionCountBefore = lifeAfterInit.missions.length;
  const planCountBefore = (lifeAfterInit.dayBrief.personalPlan || []).length;
  const logCountBefore = lifeAfterInit.lifeLog.length;

  hLive.intervalCbs[1]();
  hLive.intervalCbs[1]();
  await new Promise((r) => setTimeout(r, 30));

  const lifeAfterTicks = hLive.getLife();
  assert.equal(lifeAfterTicks.missions.length, missionCountBefore);
  assert.equal((lifeAfterTicks.dayBrief.personalPlan || []).length, planCountBefore);
  assert.equal(lifeAfterTicks.lifeLog.length, logCountBefore);

  // 3) Réouverture simulée de la PWA à 13:15 -> zéro doublon et persistance conservée
  const hReopen = createAppTestHarness({
    nowIso: day,
    nowHHMM: '13:15',
    initialLife: lifeAfterTicks,
    initialMessages: hLive.getMessages(),
    initialEvents: JSON.parse(hLive.storageMap.get('pauline_pwa_events_v1')),
  });
  await new Promise((r) => setTimeout(r, 40));
  const lifeReopened = hReopen.getLife();
  assert.equal(lifeReopened.missions.length, missionCountBefore, 'Zéro doublon de mission à la réouverture');
  assert.equal(lifeReopened.dayBrief.personalPlan.length, planCountBefore, 'Zéro doublon de programme perso à la réouverture');

  // 4) Envoi d'un message réel à propos de Noémie -> le systemInstruction envoyé à Gemini reçoit vie du jour + J+1 + souvenir Noémie
  hReopen.dom('chat-input').value = 'Tu as pensé aux crêpes avec Noémie ?';
  hReopen.dom('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(hReopen.geminiCalls.length, 1);
  const sentSys = hReopen.geminiCalls[0].systemInstruction.parts[0].text;
  assert.match(sentSys, /Travail & agence/);
  assert.match(sentSys, /Prochains jours \(J\+1 \/ J\+2/);
  assert.match(sentSys, /On a cuisiné des crêpes toutes les deux/);
  assert.match(sentSys, /Dîner ensemble chez Marc/);
});

test('38. Phase 5 : Interactions complètes vie pro, vie perso, journal, extraction Gemini, prompts et conversations', async () => {
  const day1 = '2026-10-14';
  const day2 = '2026-10-15';

  // Custom app.js VM harness allowing controlled extraction payload verification
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');

  const sharedStorage = new Map();
  sharedStorage.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({ apiKey: 'test-key', userName: 'Marc', voiceEnabled: false })
  );
  sharedStorage.set(
    'pauline_pwa_memories_v1',
    JSON.stringify([{ id: 'mem-init', title: 'Café', detail: 'Boit son café noir sans sucre', source: 'manual' }])
  );
  sharedStorage.set(
    'pauline_pwa_events_v1',
    JSON.stringify([
      {
        id: 'ev-marc-diner',
        title: 'Cinéma avec Marc à Lyon',
        status: 'planned',
        actor: 'user',
        scheduledDate: day2,
        scheduledTime: '20:30',
        durationMinutes: 120,
      },
    ])
  );

  let nextExtractionPayload = {
    newMemories: [{ title: 'Plat préféré', detail: 'Adore les lasagnes maison' }],
    eventUpdates: [],
    paulineLifeUpdates: {
      missions: [
        {
          action: 'accept',
          id: 'm-chat-j1',
          dateIso: day2,
          slot: 'lunch',
          venue: 'Cantine scolaire Curie (SPDC)',
          startTime: '11:00',
          endTime: '14:30',
        },
      ],
    },
    referencedMemoryIds: ['mem-init'],
  };

  function bootSession(isoDate, hhmm) {
    let currentNowMs = parisTime(isoDate, hhmm).getTime();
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
    const makeClassList = () => {
      const s = new Set();
      return {
        add: (...n) => n.forEach((x) => s.add(x)),
        remove: (...n) => n.forEach((x) => s.delete(x)),
        toggle: (n, f) => (f === undefined ? (s.has(n) ? (s.delete(n), false) : (s.add(n), true)) : (f ? s.add(n) : s.delete(n), Boolean(f))),
        contains: (n) => s.has(n),
      };
    };
    const makeDomEl = (id) => {
      const listeners = {};
      return {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        disabled: false,
        style: {},
        dataset: {},
        scrollHeight: 40,
        scrollTop: 0,
        classList: makeClassList(),
        children: [],
        appendChild(c) { this.children.push(c); return c; },
        append(...c) { this.children.push(...c); },
        prepend(...c) { this.children.unshift(...c); },
        remove() {},
        focus() {},
        setAttribute() {},
        getAttribute: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener(type, fn) {
          listeners[type] = listeners[type] || [];
          listeners[type].push(fn);
        },
        dispatch(type) {
          (listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, stopImmediatePropagation() {}, target: this }));
        },
      };
    };
    const getEl = (id) => {
      if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
      return domMap.get(id);
    };

    const geminiChatCalls = [];
    const extractionPrompts = [];
    const windowObj = {
      location: { origin: 'https://example.test' },
      navigator: { onLine: true, userAgent: 'Mozilla/5.0', serviceWorker: { getRegistration: async () => null } },
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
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
        getItem: (k) => (sharedStorage.has(k) ? sharedStorage.get(k) : null),
        setItem: (k, v) => sharedStorage.set(k, String(v)),
        removeItem: (k) => sharedStorage.delete(k),
      },
      fetch: async (url, init) => {
        if (String(url).includes('open-meteo')) {
          return {
            ok: true,
            json: async () => ({
              current: { temperature_2m: 18, apparent_temperature: 17, precipitation: 0, rain: 0, weather_code: 1, wind_speed_10m: 9, wind_gusts_10m: 15, is_day: 1 },
            }),
          };
        }
        const body = init && init.body ? JSON.parse(init.body) : {};
        const isExtraction = body.generationConfig && body.generationConfig.responseMimeType === 'application/json' && !body.systemInstruction;
        if (!isExtraction) {
          geminiChatCalls.push(body);
          return {
            ok: true,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ reponse: 'Oui mon cœur, j’ai confirmé la cantine pour demain midi !', emotion: 'joie' }) }] } }],
            }),
          };
        }
        extractionPrompts.push(body.contents[0].parts[0].text);
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify(nextExtractionPayload) }] } }],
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
      dom: getEl,
      geminiChatCalls,
      extractionPrompts,
      setNow: (d, t) => { currentNowMs = parisTime(d, t).getTime(); },
    };
  }

  // Jour 1 (10:30) : conversation + extraction mémoire + mission J+1 acceptée
  const s1 = bootSession(day1, '10:30');
  await new Promise((r) => setTimeout(r, 40));
  s1.dom('chat-input').value = 'Tu fais quoi demain midi ? Au fait j’adore les lasagnes maison avec mon café noir.';
  s1.dom('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(s1.geminiChatCalls.length, 1);
  assert.equal(s1.extractionPrompts.length, 1);
  assert.match(s1.extractionPrompts[0], /Missions d’intérim de Pauline aujourd’hui :/);
  assert.match(s1.extractionPrompts[0], new RegExp('Demain J\\+1 \\(' + day2 + '\\)'));

  const memoriesAfter1 = JSON.parse(sharedStorage.get('pauline_pwa_memories_v1'));
  assert.ok(memoriesAfter1.some((m) => m.title === 'Plat préféré'));
  const usageAfter1 = JSON.parse(sharedStorage.get('pauline_pwa_memory_usage_v1') || '{}');
  assert.ok(usageAfter1['mem-init'] && usageAfter1['mem-init'].count >= 1);
  const lifeAfter1 = JSON.parse(sharedStorage.get('pauline_pwa_life_v1'));
  const j1Accepted = lifeAfter1.missions.find((m) => m.id === 'm-chat-j1');
  assert.ok(j1Accepted && j1Accepted.dateIso === day2 && j1Accepted.status === 'accepted');

  // Jour 2 à 12:30 (réouverture en plein service à la cantine !) -> in_service, appel bloqué, zéro conflit perso
  nextExtractionPayload = { newMemories: [], eventUpdates: [] };
  const s2 = bootSession(day2, '12:30');
  await new Promise((r) => setTimeout(r, 45));
  const lifeDay2Service = JSON.parse(sharedStorage.get('pauline_pwa_life_v1'));
  const mDay2 = lifeDay2Service.missions.find((m) => m.id === 'm-chat-j1');
  assert.equal(mDay2.status, 'in_service');
  assert.equal(lifeDay2Service.availability.state, 'busy');
  assert.equal(lifeDay2Service.availability.canCall, false);
  for (const pItem of lifeDay2Service.dayBrief.personalPlan || []) {
    if (pItem.status === 'planned' || pItem.status === 'in_progress') {
      assert.equal(
        pItem.startMs < mDay2.endMs && mDay2.startMs < pItem.endMs,
        false,
        'Aucune activité perso active ne doit chevaucher le service en cours'
      );
    }
  }

  // Jour 2 à 16:00 (réouverture après service) -> mission completed, archivée dans lifeLog, souvenirs injectés au prompt
  const s3 = bootSession(day2, '16:00');
  await new Promise((r) => setTimeout(r, 45));
  s3.dom('chat-input').value = 'Alors ce service à la cantine aujourd’hui ?';
  s3.dom('chat-form').dispatch('submit');
  await new Promise((r) => setTimeout(r, 50));

  const lifeDay2After = JSON.parse(sharedStorage.get('pauline_pwa_life_v1'));
  assert.equal(lifeDay2After.missions.find((m) => m.id === 'm-chat-j1').status, 'completed');
  assert.ok(
    lifeDay2After.lifeLog.some((e) => e.missionId === 'm-chat-j1' && e.status === 'done'),
    'La mission terminée doit être archivée dans lifeLog'
  );
  const sysDay2 = s3.geminiChatCalls[0].systemInstruction.parts[0].text;
  assert.match(sysDay2, /Cantine scolaire Curie \(SPDC\)/);
  assert.match(sysDay2, /Plat préféré : Adore les lasagnes maison/);
  // Vérifie que state.events utilisateur n'a jamais été corrompu ni dupliqué dans lifeLog
  const eventsAfter = JSON.parse(sharedStorage.get('pauline_pwa_events_v1'));
  assert.equal(eventsAfter.length, 1);
  assert.equal(eventsAfter[0].id, 'ev-marc-diner');
  assert.equal(lifeDay2After.lifeLog.some((e) => /Cinéma avec Marc à Lyon/i.test(e.title)), false);
});

test('39. Phase 5 : Compatibilité complète avec anciennes données localStorage (V30/V31) et JSON corrompu', async () => {
  const today = '2026-10-28';
  const oldCompletedDay = '2026-10-05'; // > 7 jours -> doit migrer dans lifeLog avant purge
  const legacyMemories = [
    { id: 'legacy-m1', title: 'Rencontre', detail: 'Plage de la Sylvabelle à La Croix-Valmer' },
  ];
  const legacyMessages = [
    { id: 'legacy-msg1', sender: 'user', text: 'Coucou mon cœur', createdAt: parisTime('2026-10-27', '18:00').getTime() },
    { id: 'legacy-msg2', sender: 'pauline', text: 'Coucou toi !', createdAt: parisTime('2026-10-27', '18:02').getTime(), emotion: 'amour' },
  ];
  const legacyEvents = [
    { id: 'legacy-ev1', title: 'Week-end ensemble', status: 'planned', scheduledDate: '2026-10-31', scheduledTime: '10:00' },
  ];
  // Ancien format V30/V31 sans lifeLog, sans agency, sans personalPlan, avec stale manualAvailability
  const legacyLifeV30 = {
    version: 1,
    dateIso: '2026-10-27',
    dayBrief: {
      dateIso: '2026-10-27',
      chosenActivity: { id: 'old-act', label: 'Lecture au calme', category: 'indoor', status: 'done' },
      eveningMealDone: false,
    },
    missions: [
      {
        id: 'm-legacy-old',
        dateIso: oldCompletedDay,
        slot: 'lunch',
        venue: 'Flunch Tours Nord',
        status: 'completed',
        startTime: '11:00',
        endTime: '15:00',
      },
      {
        id: 'm-legacy-today',
        dateIso: today,
        slot: 'dinner',
        venue: 'Restaurant Le Tourangeau (Tours)',
        status: 'accepted',
        startTime: '18:30',
        endTime: '22:00',
      },
    ],
    manualAvailability: {
      state: 'unavailable',
      canSms: false,
      canCall: false,
      reason: 'Pas de réseau ce soir',
      untilMs: null,
      setAtMs: parisTime('2026-10-27', '21:00').getTime(),
    },
    pendingMessages: [],
    notifications: { enabled: true, permission: 'granted', lastObservedState: 'available' },
  };

  const hLegacy = createAppTestHarness({
    nowIso: today,
    nowHHMM: '09:30',
    initialLife: legacyLifeV30,
    initialMemories: legacyMemories,
    initialMessages: legacyMessages,
    initialEvents: legacyEvents,
  });
  await new Promise((r) => setTimeout(r, 45));

  const migratedLife = hLegacy.getLife();
  assert.equal(migratedLife.manualAvailability, null, 'Ancien verrouillage sans échéance de la veille purgé');
  assert.equal(migratedLife.availability.state, 'available');
  assert.ok(migratedLife.agency && migratedLife.agency.name, 'Agence initialisée');
  assert.equal(migratedLife.missions.some((m) => m.id === 'm-legacy-old'), false, 'Vieille mission >7j purgée du tableau actif');
  assert.equal(migratedLife.missions.some((m) => m.id === 'm-legacy-today' && m.status === 'accepted'), true, 'Mission du jour conservée');
  assert.ok(
    migratedLife.lifeLog.some((e) => e.missionId === 'm-legacy-old' && e.status === 'done'),
    'Vieille mission migrée dans lifeLog avant purge'
  );
  assert.deepEqual(JSON.parse(hLegacy.storageMap.get('pauline_pwa_memories_v1')), legacyMemories);
  const migratedMsgs = hLegacy.getMessages();
  assert.equal(migratedMsgs.length, legacyMessages.length);
  assert.equal(migratedMsgs[0].id, 'legacy-msg1');
  assert.equal(migratedMsgs[0].text, 'Coucou mon cœur');
  assert.equal(migratedMsgs[0].parisDate, '2026-10-27');
  assert.equal(migratedMsgs[0].parisTime, '18:00');
  assert.equal(migratedMsgs[1].id, 'legacy-msg2');
  assert.equal(migratedMsgs[1].emotion, 'amour');
  assert.deepEqual(JSON.parse(hLegacy.storageMap.get('pauline_pwa_events_v1')), legacyEvents);

  // Cas extrême : JSON corrompu dans pauline_pwa_life_v1 -> redémarrage sans crash ni perte de souvenirs
  const hCorrupt = createAppTestHarness({
    nowIso: today,
    nowHHMM: '09:30',
    initialMemories: legacyMemories,
    initialMessages: legacyMessages,
    initialEvents: legacyEvents,
  });
  hCorrupt.storageMap.set('pauline_pwa_life_v1', '{broken-json');
  hCorrupt.intervalCbs[1]();
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(hCorrupt.getLife() && Array.isArray(hCorrupt.getLife().lifeLog));
  assert.deepEqual(JSON.parse(hCorrupt.storageMap.get('pauline_pwa_memories_v1')), legacyMemories);
});

test('40. Phase 5 : Zéro doublon, zéro contradiction sur 10 jours + météo pluie + transitions DST été/hiver', () => {
  const { PaulineLife } = loadLifeAndContextHarness();
  const clearWeather = {
    city: 'Saint-Pierre-des-Corps',
    current: { temperature: 19, condition: 'Ensoleillé', precipitationMm: 0, windKmh: 8 },
  };
  const rainyWeather = {
    city: 'Saint-Pierre-des-Corps',
    current: { temperature: 12, condition: 'Pluie forte et averses', precipitationMm: 6.4, windKmh: 34 },
  };

  // 1) Simulation avec bascule DST printemps (2026-03-28 -> 2026-04-02) et automne (2026-10-23 -> 2026-10-28)
  for (const startIso of ['2026-03-27', '2026-10-23']) {
    let life = PaulineLife.createEmptyLifeState(parisTime(startIso, '07:45'));
    for (let offset = 0; offset < 7; offset += 1) {
      const dayIso = PaulineLife.addDaysToIsoDate(startIso, offset);
      assert.ok(PaulineLife.isValidIsoDate(dayIso));
      const weather = offset === 2 ? rainyWeather : clearWeather;

      // Multiples réouvertures dans la journée (y compris 08:15, 08:40, 12:30, 15:15, 19:30, 23:10)
      for (const hhmm of ['08:15', '08:40', '12:30', '15:15', '19:30', '23:10']) {
        const res = PaulineLife.syncLifeState(JSON.parse(JSON.stringify(life)), {
          now: parisTime(dayIso, hhmm),
          autonomousLife: true,
          weather,
        });
        life = res.lifeState;

        // Zéro doublon d'ID dans missions, personalPlan et lifeLog
        const missionIds = life.missions.map((m) => m.id);
        assert.equal(new Set(missionIds).size, missionIds.length, 'Doublon ID mission détecté le ' + dayIso);
        const planIds = (life.dayBrief.personalPlan || []).map((p) => p.id);
        assert.equal(new Set(planIds).size, planIds.length, 'Doublon ID personalPlan détecté le ' + dayIso);
        const logIds = life.lifeLog.map((e) => e.id);
        assert.equal(new Set(logIds).size, logIds.length, 'Doublon ID lifeLog détecté le ' + dayIso);

        // Zéro contradiction : un item 'changed' ou 'cancelled' dans personalPlan ne doit jamais être 'done' dans lifeLog
        for (const pItem of life.dayBrief.personalPlan || []) {
          const logEntry = life.lifeLog.find((e) => e.id === pItem.logId);
          if (logEntry && (pItem.status === 'changed' || pItem.status === 'cancelled')) {
            assert.equal(logEntry.status, pItem.status, 'Contradiction statut entre personalPlan et lifeLog');
          }
        }
      }
    }
    assert.ok(life.lifeLog.length >= 3, 'Journal peuplé sur la fenêtre DST démarrant le ' + startIso);
  }
});

test('41. Phase 5 : Intégrité Service Worker (pauline-pwa-v35), assets APP_SHELL présents et fichiers vocaux protégés inchangés', () => {
  const swSource = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v35';"));
  assert.ok(swSource.includes('./pauline-context.js'));
  assert.ok(swSource.includes('./pauline-life.js'));
  assert.ok(swSource.includes('./app.js'));
  assert.ok(swSource.includes('!activeCaches.has(key)'));

  const appShellMatch = swSource.match(/const APP_SHELL_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(appShellMatch, 'APP_SHELL_ASSETS introuvable dans sw.js');
  const assetPaths = Array.from(appShellMatch[1].matchAll(/'(\.\/[^']*)'/g)).map((m) => m[1]);
  assert.ok(assetPaths.length >= 20);
  for (const rel of assetPaths) {
    if (rel === './') continue;
    const abs = path.join(PWA_DIR, rel.slice(2));
    assert.equal(fs.existsSync(abs), true, 'Asset manquant pour APP_SHELL_ASSETS : ' + rel);
  }

  // Fichiers vocaux protégés strictement intacts
  assert.equal(fs.statSync(path.join(PWA_DIR, 'piper-worker.js')).size, 41138);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-speech.js')).size, 47251);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js')).size, 46314);
});






