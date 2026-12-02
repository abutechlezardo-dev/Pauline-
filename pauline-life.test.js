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

  // Fichiers vocaux strictement intacts + SW / app.js / index.html cohérents
  assert.equal(fs.statSync(path.join(PWA_DIR, 'piper-worker.js')).size, 41138);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-speech.js')).size, 45949);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js')).size, 46314);

  const swSource = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v31';"));
  assert.ok(swSource.includes('./pauline-life.js'));
  assert.ok(swSource.includes("addEventListener('notificationclick'"));

  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSource.includes('pauline_pwa_life_v1'));
  assert.ok(appSource.includes('syncPaulineLifeAndNotify'));
  assert.ok(appSource.includes('flushPendingMessagesIfPossible'));
});
