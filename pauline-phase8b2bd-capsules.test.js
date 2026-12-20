const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PWA_DIR = path.join(__dirname, 'pwa');
const PaulineCapsules = require(path.join(PWA_DIR, 'pauline-capsules.js'));
const PaulineBackup = require(path.join(PWA_DIR, 'pauline-backup.js'));

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_NOW_MS = Date.UTC(2026, 11, 18, 14, 0, 0);

function makeMemory(id, title, detail, daysAgo = 120, source = 'auto') {
  return {
    id,
    title,
    detail,
    source,
    createdAt: BASE_NOW_MS - daysAgo * DAY_MS,
  };
}

function makeCapsule(id, memories, summaryText, extra = {}) {
  const res = PaulineCapsules.createMemoryCapsule(memories, {
    id,
    summaryText,
    facts: extra.facts || [],
    people: extra.people || [],
    places: extra.places || [],
    nowMs: extra.nowMs !== undefined ? extra.nowMs : BASE_NOW_MS,
    minAgeMs: 0,
    recentKeepCount: 0,
  });
  assert.equal(res.ok, true, 'Création de capsule de test échouée : ' + (res.error || ''));
  return res.capsule;
}

function createIsolatedContext() {
  let storageWrites = 0;
  const ctx = vm.createContext({
    window: {},
    globalThis: {},
    localStorage: {
      getItem: () => null,
      setItem: () => {
        storageWrites += 1;
      },
      removeItem: () => {
        storageWrites += 1;
      },
    },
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
    Error,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  });
  ctx.window = ctx;
  ctx.globalThis = ctx;

  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-capsules.js'), 'utf8'), ctx, {
    filename: 'pwa/pauline-capsules.js',
  });
  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8'), ctx, {
    filename: 'pwa/pauline-context.js',
  });
  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-backup.js'), 'utf8'), ctx, {
    filename: 'pwa/pauline-backup.js',
  });

  return {
    PaulineCapsules: ctx.window.PaulineCapsules,
    PaulineContext: ctx.window.PaulineContext,
    PaulineBackup: ctx.window.PaulineBackup,
    getStorageWrites: () => storageWrites,
  };
}

function makeBaseBackupKeys(memories, capsules = null) {
  return {
    pauline_pwa_messages_v1: [{ id: 'msg-1', sender: 'user', text: 'Bonjour Pauline', createdAt: BASE_NOW_MS - 60000 }],
    pauline_pwa_memories_v1: memories,
    pauline_pwa_events_v1: [],
    pauline_pwa_weather_v1: null,
    pauline_pwa_memory_usage_v1: {},
    pauline_pwa_last_exchange_v1: BASE_NOW_MS - 60000,
    pauline_pwa_life_v1: null,
    pauline_pwa_settings_v1: { userName: 'Julien', compactionEnabled: false },
    ...(capsules !== null ? { pauline_pwa_memory_capsules_v1: capsules } : {}),
  };
}

test('Phase 8B-2B-D - 1. Égalité parfaite (score + toCreatedAt) : rejet prudent et indépendant de l’ordre, capsules compatibles préservées', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  const mLyon = makeMemory('m-tie-lyon', 'Ville Lyon', 'Habite à Lyon près de la place Bellecour.', 120);
  const mBdx = makeMemory('m-tie-bdx', 'Ville Bordeaux', 'Vit à Bordeaux près des Chartrons.', 120);
  const mJazz = makeMemory('m-tie-jazz', 'Musique jazz', 'Écoute du jazz acoustique en soirée.', 120);

  const capLyon = makeCapsule('cap-tie-lyon', [mLyon], 'Habite à Lyon près de la place Bellecour.', { places: ['Lyon'] });
  const capBdx = makeCapsule('cap-tie-bdx', [mBdx], 'Vit à Bordeaux près des Chartrons.', { places: ['Bordeaux'] });
  const capJazz = makeCapsule('cap-tie-jazz', [mJazz], 'Écoute du jazz acoustique en soirée.');

  assert.equal(capLyon.toCreatedAt, capBdx.toCreatedAt);
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capLyon, capBdx), true);

  // Les deux ordres possibles rejettent les deux capsules contradictoires
  const orderAB = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capLyon, capBdx],
    memories: [mLyon, mBdx],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  const orderBA = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capBdx, capLyon],
    memories: [mBdx, mLyon],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(orderAB.length, 0);
  assert.equal(orderBA.length, 0);

  // Avec une troisième capsule compatible, seule la compatible est retenue quel que soit l'ordre
  const orderMixed1 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux, et tu écoutes du jazz ?',
    capsules: [capLyon, capBdx, capJazz],
    memories: [mLyon, mBdx, mJazz],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  const orderMixed2 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux, et tu écoutes du jazz ?',
    capsules: [capJazz, capBdx, capLyon],
    memories: [mJazz, mBdx, mLyon],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.deepEqual(Array.from(orderMixed1, (c) => c.id), ['cap-tie-jazz']);
  assert.deepEqual(Array.from(orderMixed2, (c) => c.id), ['cap-tie-jazz']);
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-D - 2. Négations par proposition, compléments Lyon/travail compatibles et vraies contradictions conservées', () => {
  const { PaulineContext } = createIsolatedContext();

  // Cas compatibles (doivent renvoyer false)
  const capGuiPos = makeCapsule('c-gui-pos', [makeMemory('mg1', 'Guitare', 'Joue de la guitare folk le soir.', 120)], 'Joue de la guitare folk le soir.');
  const capGuiClauseNeg = makeCapsule(
    'c-gui-neg',
    [makeMemory('mg2', 'Guitare choix', 'Joue de la guitare folk mais pas de guitare électrique.', 110)],
    'Joue de la guitare folk mais pas de guitare électrique.'
  );
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capGuiPos, capGuiClauseNeg), false);
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capGuiClauseNeg, capGuiPos), false);

  const capLyonCanal = makeCapsule(
    'c-lyon-canal',
    [makeMemory('mlc', 'Logement canal', 'Habite à Lyon près du canal.', 115)],
    'Habite à Lyon près du canal.',
    { places: ['Lyon'] }
  );
  const capLyonParc = makeCapsule(
    'c-lyon-parc',
    [makeMemory('mlp', 'Logement parc', 'Vit à Lyon près du parc.', 110)],
    'Vit à Lyon près du parc.',
    { places: ['Lyon'] }
  );
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capLyonCanal, capLyonParc), false);

  const capJobBoul = makeCapsule(
    'c-job-boul',
    [makeMemory('mjb', 'Boulangerie', 'Travaille à la boulangerie du coin.', 120)],
    'Travaille à la boulangerie du coin.'
  );
  const capJobTeam = makeCapsule(
    'c-job-team',
    [makeMemory('mjt', 'Équipe', 'Travaille en équipe accueillante.', 115)],
    'Travaille en équipe accueillante.'
  );
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capJobBoul, capJobTeam), false);

  // Cas de négation sur un autre sujet dans une seconde proposition
  const capHabCafeNeg = makeCapsule(
    'c-hab-cafe-neg',
    [makeMemory('mhcn', 'Habitude', 'Habite à Lyon, ne boit pas de café.', 118)],
    'Habite à Lyon, ne boit pas de café.',
    { places: ['Lyon'] }
  );
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capHabCafeNeg, capLyonParc), false);

  // Vraies contradictions (doivent renvoyer true)
  const capLyonOnly = makeCapsule('c-lyon', [makeMemory('mlo', 'Lyon', 'Habite à Lyon.', 120)], 'Habite à Lyon.', { places: ['Lyon'] });
  const capBdxOnly = makeCapsule('c-bdx', [makeMemory('mbo', 'Bordeaux', 'Habite à Bordeaux.', 120)], 'Habite à Bordeaux.', { places: ['Bordeaux'] });
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capLyonOnly, capBdxOnly), true);

  const capTennisClub = makeCapsule('c-tennis-on', [makeMemory('mto', 'Tennis', 'Pratique le tennis en club.', 130)], 'Pratique le tennis en club.');
  const capTennisStop = makeCapsule('c-tennis-off', [makeMemory('mtoff', 'Tennis arrêt', 'A arrêté le tennis.', 100)], 'A arrêté le tennis.');
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capTennisClub, capTennisStop), true);

  const capJobCantine = makeCapsule(
    'c-job-cantine',
    [makeMemory('mjc', 'Cantine', 'Travaille à la cantine scolaire.', 90)],
    'Travaille à la cantine scolaire.'
  );
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capJobBoul, capJobCantine), true);

  const capCafeYes = makeCapsule('c-cafe-yes', [makeMemory('mcy', 'Café', 'Boit du café noir le matin.', 130)], 'Boit du café noir le matin.');
  const capCafeNo = makeCapsule('c-cafe-no', [makeMemory('mcno', 'Café stop', 'Ne boit plus de café noir le matin.', 100)], 'Ne boit plus de café noir le matin.');
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capCafeYes, capCafeNo), true);

  const capSwimLike = makeCapsule('c-swim-like', [makeMemory('msl', 'Natation', 'Aime la natation.', 120)], 'Aime la natation.');
  const capSwimHate = makeCapsule('c-swim-hate', [makeMemory('msh', 'Natation avis', 'Déteste la natation.', 100)], 'Déteste la natation.');
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capSwimLike, capSwimHate), true);

  // Vérifier en sélection que les deux capsules compatibles sur Lyon sont bien retenues ensemble
  const compatSelected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon près du parc et du canal ?',
    capsules: [capLyonCanal, capLyonParc],
    memories: [
      makeMemory('mlc', 'Logement canal', 'Habite à Lyon près du canal.', 115),
      makeMemory('mlp', 'Logement parc', 'Vit à Lyon près du parc.', 110),
    ],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(compatSelected.length, 2);
});

test('Phase 8B-2B-D - 3. Lexical : infinitif « vivre », formes « vis »/« habiter » et distinction stricte « marcher » / « marché »', () => {
  const { PaulineContext } = createIsolatedContext();

  const mHab = makeMemory('m-lex-hab', 'Logement', 'Habite à Lyon dans un appartement lumineux.', 120);
  const mVit = makeMemory('m-lex-vit', 'Vie locale', 'Vit à Nantes près de la Loire.', 118);
  const capHab = makeCapsule('cap-lex-hab', [mHab], 'Habite à Lyon dans un appartement lumineux.', { places: ['Lyon'] });
  const capVit = makeCapsule('cap-lex-vit', [mVit], 'Vit à Nantes près de la Loire.', { places: ['Nantes'] });

  for (const query of [
    'Tu veux vivre où ?',
    'Tu aimes vivre en ville ?',
    'Tu vis où ?',
    'Où habites-tu ?',
  ]) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: query,
      capsules: [capHab],
      memories: [mHab],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(out, (c) => c.id), ['cap-lex-hab'], 'Attendu match pour : ' + query);

    const outVit = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: query,
      capsules: [capVit],
      memories: [mVit],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(outVit, (c) => c.id), ['cap-lex-vit'], 'Attendu match Vit pour : ' + query);
  }

  // Anti-faux-positifs verbaux préservés
  for (const falseQ of ['Tu visites le musée ?', 'Quelle habitude !', 'Tu pars vite ?']) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: falseQ,
      capsules: [capHab, capVit],
      memories: [mHab, mVit],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(out.length, 0, 'Ne doit pas matcher : ' + falseQ);
  }

  // Distinction stricte « marcher » (verbe) / « marché » (nom de lieu)
  const mWalk = makeMemory('m-walk', 'Balade forêt', 'Aime marcher en forêt le dimanche.', 120);
  const mMarket = makeMemory('m-market', 'Courses', 'Fait ses courses au marché du centre.', 119);
  const capWalk = makeCapsule('cap-walk', [mWalk], 'Aime marcher en forêt le dimanche.');
  const capMarket = makeCapsule('cap-market', [mMarket], 'Fait ses courses au marché du centre.');

  for (const walkQ of ['Tu aimes marcher ?', 'Tu marches souvent ?']) {
    const res = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: walkQ,
      capsules: [capWalk, capMarket],
      memories: [mWalk, mMarket],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(res, (c) => c.id), ['cap-walk'], 'Verbe marcher attendu pour : ' + walkQ);
  }

  for (const marketQ of ['Tu as fait les courses au marché ?', 'Tu travailles au marché ?']) {
    const res = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: marketQ,
      capsules: [capWalk, capMarket],
      memories: [mWalk, mMarket],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(res, (c) => c.id), ['cap-market'], 'Nom marché attendu pour : ' + marketQ);
  }

  // Vérifier que les prompts sans capsules restent insensibles à vivre (FRENCH_STOPWORDS non modifié)
  const sysOff = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu veux vivre où ?',
    userName: 'Julien',
    messages: [{ id: 'u1', sender: 'user', text: 'Salut', createdAt: BASE_NOW_MS - 60000 }],
    memories: [mHab],
    memoryCapsules: [capHab],
    useMemoryCapsules: false,
    now: new Date(BASE_NOW_MS),
  });
  assert.equal(sysOff.includes('REPÈRES ANCIENS SYNTHÉTISÉS'), false);
});

test('Phase 8B-2B-D - 4. Propagation de nowMs dans read/validate/sanitize/write/import et compatibilité anciens formats de sauvegarde', () => {
  const { PaulineCapsules: PC, PaulineBackup: PB } = createIsolatedContext();

  const futureNow = BASE_NOW_MS + 400 * DAY_MS;
  const memOld = makeMemory('m-clk-1', 'Atelier bois', 'Travaille le chêne au calme.', 120);
  const capFutureRelWall = makeCapsule('cap-future-sim', [memOld], 'Atelier bois futur simulé.', {
    nowMs: futureNow,
  });

  // Par défaut (Date.now()) -> rejetée comme date future
  assert.equal(PC.validateMemoryCapsulesList([capFutureRelWall]).ok, false);
  assert.equal(PC.sanitizeMemoryCapsules([capFutureRelWall]).length, 0);

  // Avec nowMs simulé antérieur -> rejetée
  assert.equal(PC.validateMemoryCapsulesList([capFutureRelWall], { nowMs: BASE_NOW_MS }).ok, false);
  assert.equal(PC.sanitizeMemoryCapsules([capFutureRelWall], { nowMs: BASE_NOW_MS }).length, 0);

  // Avec nowMs simulé >= futureNow -> acceptée sans altérer la capsule
  const origJson = JSON.stringify(capFutureRelWall);
  const listOk = PC.validateMemoryCapsulesList([capFutureRelWall], { nowMs: futureNow + 1000 });
  assert.equal(listOk.ok, true);
  assert.equal(JSON.stringify(listOk.capsules[0]), origJson);
  assert.equal(PC.sanitizeMemoryCapsules([capFutureRelWall], { nowMs: futureNow + 1000 }).length, 1);

  // readMemoryCapsules & writeMemoryCapsules avec nowMs simulé
  const map = new Map();
  const mockStore = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  assert.equal(PC.writeMemoryCapsules(mockStore, [capFutureRelWall], { storageKey: 'k_cap', nowMs: BASE_NOW_MS }).ok, false);
  assert.equal(map.has('k_cap'), false);
  assert.equal(PC.writeMemoryCapsules(mockStore, [capFutureRelWall], { storageKey: 'k_cap', nowMs: futureNow }).ok, true);

  const readDefault = PC.readMemoryCapsules(mockStore, { storageKey: 'k_cap' });
  assert.equal(readDefault.ok, false);
  assert.equal(readDefault.rejectedCount, 1);
  const readSimulated = PC.readMemoryCapsules(mockStore, { storageKey: 'k_cap', nowMs: futureNow });
  assert.equal(readSimulated.ok, true);
  assert.equal(readSimulated.capsules.length, 1);

  // Backup validateBackupPayload & restoreBackupToStorage avec horloge simulée
  const futureBackupPayload = {
    format: 'pauline-pwa-backup',
    schemaVersion: 1,
    exportedAt: new Date(futureNow).toISOString(),
    exportedAtMs: futureNow,
    appBuildId: 'p8b1-app-20261218',
    keys: makeBaseBackupKeys([memOld], [capFutureRelWall]),
  };
  const valDefault = PB.validateBackupPayload(futureBackupPayload);
  assert.equal(valDefault.ok, false);
  const valFutureEarly = PB.validateBackupPayload(futureBackupPayload, { nowMs: BASE_NOW_MS });
  assert.equal(valFutureEarly.ok, false);
  const valFutureOk = PB.validateBackupPayload(futureBackupPayload, { nowMs: futureNow + 1000 });
  assert.equal(valFutureOk.ok, true);
  assert.equal(valFutureOk.summary.memoryCapsuleCount, 1);

  assert.equal(PB.sanitizeMemoryCapsules([capFutureRelWall]).length, 0);
  assert.equal(PB.sanitizeMemoryCapsules([capFutureRelWall], { nowMs: futureNow + 1000 }).length, 1);

  const restoreStoreMap = new Map();
  const restoreStore = {
    getItem: (k) => (restoreStoreMap.has(k) ? restoreStoreMap.get(k) : null),
    setItem: (k, v) => restoreStoreMap.set(k, String(v)),
    removeItem: (k) => restoreStoreMap.delete(k),
  };
  const restoreFail = PB.restoreBackupToStorage(restoreStore, futureBackupPayload, { nowMs: BASE_NOW_MS });
  assert.equal(restoreFail.ok, false);
  assert.equal(restoreStoreMap.size, 0);
  const restoreOk = PB.restoreBackupToStorage(restoreStore, futureBackupPayload, { nowMs: futureNow + 1000 });
  assert.equal(restoreOk.ok, true);
  assert.equal(JSON.parse(restoreStoreMap.get('pauline_pwa_memory_capsules_v1')).length, 1);

  // Compatibilité avec ancien format de sauvegarde (sans clés réservées de capsules ni keyPresence)
  const legacyBackup = {
    format: 'pauline-pwa-backup',
    schemaVersion: 1,
    exportedAt: new Date(BASE_NOW_MS).toISOString(),
    exportedAtMs: BASE_NOW_MS,
    keys: makeBaseBackupKeys([memOld], null),
  };
  const legacyCheck = PB.validateBackupPayload(legacyBackup);
  assert.equal(legacyCheck.ok, true);
  assert.equal(legacyCheck.summary.memoryCount, 1);
  assert.equal(legacyCheck.summary.memoryCapsuleCount, 0);
});

test('Phase 8B-2B-D - 5. Verrous globaux et constantes de build/cache inchangés', () => {
  const { PaulineContext } = createIsolatedContext();
  const appSrc = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');

  assert.equal(PaulineContext.USE_MEMORY_CAPSULES_DEFAULT, false);
  assert.ok(appSrc.includes('const USE_MEMORY_CAPSULES = false;'));
  assert.ok(appSrc.includes('compactionEnabled: false,'));
  assert.ok(appSrc.includes("const APP_BUILD_ID = 'p8b1-app-20261218';"));
  assert.ok(swSrc.includes("const CACHE_NAME = 'pauline-pwa-v47';"));
});
