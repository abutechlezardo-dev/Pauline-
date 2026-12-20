const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PWA_DIR = path.join(__dirname, 'pwa');
const PaulineCapsules = require(path.join(PWA_DIR, 'pauline-capsules.js'));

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
  assert.equal(res.ok, true, 'Création capsule échouée (' + id + ') : ' + (res.error || ''));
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
  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-capsules.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8'), ctx);
  return {
    PaulineContext: ctx.PaulineContext,
    PaulineCapsules: ctx.PaulineCapsules,
    getStorageWrites: () => storageWrites,
  };
}

function assertBothFunctionsConsistent(PaulineContext, textA, textB, expected, label, opts = {}) {
  const mA = makeMemory('ma', 'Sujet A', textA, opts.oldDays !== undefined ? opts.oldDays : 140);
  const mB = makeMemory('mb', 'Sujet B', textB, opts.newDays !== undefined ? opts.newDays : 90);
  const cA = makeCapsule('cap-a', [mA], textA, { places: opts.placesA || [] });
  const cB = makeCapsule('cap-b', [mB], textB, { places: opts.placesB || [] });

  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cA, cB), expected, '[cap A→B] ' + label);
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cB, cA), expected, '[cap B→A] ' + label);

  const selected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: opts.query || textA,
    capsules: [cA],
    memories: [mA, mB],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  if (expected) {
    assert.equal(selected.length, 0, '[cap vs newer mem devrait rejeter] ' + label);
  } else {
    assert.equal(selected.length, 1, '[cap vs newer mem devrait garder] ' + label);
  }
}

test('Phase 8B-2B-F - 1. Intentions prospectives : conjugaisons de « aimer » (+ bien) vs déménagement réel', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  const compatibleMoves = [
    'Aimerait déménager à Bordeaux.',
    'Aimerait bien déménager à Bordeaux.',
    'J’aimerais déménager à Bordeaux.',
    'J’aimerais bien déménager à Bordeaux.',
    'Nous aimerions déménager à Bordeaux.',
    'Vous aimeriez déménager à Bordeaux.',
    'Ils aimeraient déménager à Bordeaux.',
    'Envisage de déménager à Bordeaux.',
    'Souhaite déménager à Bordeaux.',
    'Compte déménager à Bordeaux.',
  ];
  for (const intentText of compatibleMoves) {
    assertBothFunctionsConsistent(
      PaulineContext,
      'Habite à Lyon.',
      intentText,
      false,
      'Lyon vs « ' + intentText + ' »',
      { query: 'Tu habites à Lyon ?' }
    );
  }

  // Changements réellement effectués -> contradiction
  assertBothFunctionsConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'A déménagé à Bordeaux.',
    true,
    'Lyon vs A déménagé à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );
  assertBothFunctionsConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'A déménagé de Lyon à Bordeaux.',
    true,
    'Lyon vs A déménagé de Lyon à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-F - 2. Coexistence de propositions positive et contradictoire dans un même texte', () => {
  const { PaulineContext } = createIsolatedContext();

  const cases = [
    ['Aime courir et déteste courir.', 'Aime courir.', true, 'Tu aimes courir ?'],
    ['Aime courir et déteste courir.', 'Déteste courir.', true, 'Tu détestes courir ?'],
    ['Aime courir et aime nager.', 'Aime courir.', false, 'Tu aimes courir ?'],
    ['Aime courir et déteste nager.', 'Aime courir.', false, 'Tu aimes courir ?'],
    ['Aime le jazz et déteste le rock.', 'Aime le jazz.', false, 'Tu aimes le jazz ?'],
    ['Aime le jazz et déteste le jazz.', 'Aime le jazz.', true, 'Tu aimes le jazz ?'],
  ];

  for (const [textA, textB, expected, query] of cases) {
    assertBothFunctionsConsistent(
      PaulineContext,
      textA,
      textB,
      expected,
      textA + ' || ' + textB,
      { query }
    );
  }
});

test('Phase 8B-2B-F - 3. Mots vides grammaticaux (« les » etc.) sans fausse contradiction entre sujets indépendants', () => {
  const { PaulineContext } = createIsolatedContext();

  const cases = [
    ["N'aime pas les animaux.", 'Aime les chats.', false, 'Tu aimes les animaux ?'],
    ["N'aime pas les épinards.", 'Aime les fraises.', false, 'Tu aimes les épinards ?'],
    ["N'aime pas les chats.", 'Aime les chats.', true, 'Tu aimes les chats ?'],
    ["N'aime pas le jazz.", 'Aime le jazz.', true, 'Tu aimes le jazz ?'],
    ["N'aime pas les animaux.", 'Aime les animaux.', true, 'Tu aimes les animaux ?'],
    ["N'aime pas les animaux.", "N'aime pas les chats.", false, 'Tu aimes les animaux ?'],
  ];

  for (const [textA, textB, expected, query] of cases) {
    assertBothFunctionsConsistent(
      PaulineContext,
      textA,
      textB,
      expected,
      textA + ' || ' + textB,
      { query }
    );
  }
});

test('Phase 8B-2B-F - 4. Tri déterministe (6 permutations), paires contradictoires et identifiants', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  const m1 = makeMemory('m-id-1', 'Guitare 1', 'Joue de la guitare classique.', 120);
  const m2 = makeMemory('m-id-2', 'Guitare 2', 'Joue de la guitare folk.', 120);
  const m3 = makeMemory('m-id-3', 'Guitare 3', 'Joue de la guitare acoustique.', 120);
  const cAlpha = makeCapsule('cap-alpha_01', [m1], 'Joue de la guitare classique.');
  const cBeta = makeCapsule('cap-beta-02', [m2], 'Joue de la guitare folk.');
  const cGamma = makeCapsule('cap-gamma_03', [m3], 'Joue de la guitare acoustique.');

  const allPerms = [
    [cAlpha, cBeta, cGamma],
    [cAlpha, cGamma, cBeta],
    [cBeta, cAlpha, cGamma],
    [cBeta, cGamma, cAlpha],
    [cGamma, cAlpha, cBeta],
    [cGamma, cBeta, cAlpha],
  ];
  for (let i = 0; i < allPerms.length; i += 1) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu joues de la guitare ?',
      capsules: allPerms[i],
      memories: [m1, m2, m3],
      useMemoryCapsules: true,
      maxCapsules: 2,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(
      Array.from(out, (c) => c.id),
      ['cap-alpha_01', 'cap-beta-02'],
      'Permutation #' + (i + 1) + ' doit produire le même résultat déterministe'
    );
  }

  // Deux capsules contradictoires à égalité -> rejet prudent des deux dans les deux ordres
  const mL = makeMemory('m-l', 'Ville', 'Habite à Lyon.', 120);
  const mB = makeMemory('m-b', 'Ville', 'Habite à Bordeaux.', 120);
  const cL = makeCapsule('cap-lyon', [mL], 'Habite à Lyon.');
  const cB = makeCapsule('cap-bdx', [mB], 'Habite à Bordeaux.');
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?',
      capsules: [cL, cB],
      memories: [mL, mB],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?',
      capsules: [cB, cL],
      memories: [mL, mB],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // Une paire contradictoire + une capsule compatible -> seule la compatible est gardée
  for (const order of [
    [cL, cB, cAlpha],
    [cAlpha, cB, cL],
    [cB, cAlpha, cL],
  ]) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où et tu joues de la guitare ?',
      capsules: order,
      memories: [mL, mB, m1],
      useMemoryCapsules: true,
      maxCapsules: 2,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(out, (c) => c.id), ['cap-alpha_01']);
  }

  // Identifiants invalides (espaces périphériques) restent rejetés
  const invalidCap = { ...cAlpha, id: ' cap-invalide ' };
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu joues de la guitare ?',
      capsules: [invalidCap],
      memories: [m1],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-F - 5. Tests croisés, non-régression des prompts/mémoire classique et verrous', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Scénario croisé : intention de déménagement + sujets pluriels indépendants + tri déterministe
  const mHab = makeMemory('mx-hab', 'Logement', 'Habite à Saint-Pierre-des-Corps.', 120);
  const mIntent = makeMemory('mx-int', 'Projet', 'Aimerait bien déménager à Aix-en-Provence.', 120);
  const mAnim = makeMemory('mx-ani', 'Goûts', "N'aime pas les araignées.", 120);
  const mCats = makeMemory('mx-cat', 'Animaux', 'Aime les chats.', 120);
  const cHab = makeCapsule('c-01-hab', [mHab], 'Habite à Saint-Pierre-des-Corps.');
  const cIntent = makeCapsule('c-02-int', [mIntent], 'Aimerait bien déménager à Aix-en-Provence.');
  const cAnim = makeCapsule('c-03-ani', [mAnim], "N'aime pas les araignées.");
  const cCats = makeCapsule('c-04-cat', [mCats], 'Aime les chats.');

  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cHab, cIntent), false);
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cAnim, cCats), false);

  const crossSel1 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où et tu aimes les chats et les araignées ?',
    capsules: [cCats, cHab, cAnim, cIntent],
    memories: [mHab, mIntent, mAnim, mCats],
    useMemoryCapsules: true,
    maxCapsules: 2,
    nowMs: BASE_NOW_MS,
  });
  const crossSel2 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où et tu aimes les chats et les araignées ?',
    capsules: [cIntent, cAnim, cHab, cCats],
    memories: [mHab, mIntent, mAnim, mCats],
    useMemoryCapsules: true,
    maxCapsules: 2,
    nowMs: BASE_NOW_MS,
  });
  assert.deepEqual(
    Array.from(crossSel1, (c) => c.id),
    Array.from(crossSel2, (c) => c.id)
  );

  // Non-régression des prompts hors capsules (absent === false + capsules présentes)
  const baseParams = {
    userMessage: 'Tu joues de la guitare ?',
    userName: 'Alex',
    messages: [{ sender: 'user', text: 'Salut' }],
    previousExchangeAt: BASE_NOW_MS - 3600000,
    memories: [mHab, mCats],
    events: [],
    weather: null,
    memoryUsage: {},
    now: new Date(BASE_NOW_MS),
  };
  assert.equal(
    PaulineContext.buildPaulinePrompt(baseParams),
    PaulineContext.buildPaulinePrompt({ ...baseParams, memoryCapsules: [cHab, cCats], useMemoryCapsules: false })
  );
  if (typeof PaulineContext.buildPaulineSystemInstruction === 'function') {
    assert.equal(
      PaulineContext.buildPaulineSystemInstruction(baseParams),
      PaulineContext.buildPaulineSystemInstruction({ ...baseParams, memoryCapsules: [cHab, cCats], useMemoryCapsules: false })
    );
  }
  assert.equal(typeof PaulineContext.buildExtractionPrompt, 'function');

  // Sélection classique inchangée : « les » reste traité comme avant dans extractKeywords classique
  const classicSel = PaulineContext.selectRelevantMemories(
    'Tu aimes les chats ?',
    [],
    [mCats, mHab],
    {},
    BASE_NOW_MS
  );
  assert.ok(Array.isArray(classicSel.associative) && classicSel.associative.some((m) => m.id === 'mx-cat'));

  // Verrous et constantes de référence
  const appSrc = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.match(appSrc, /const USE_MEMORY_CAPSULES = false;/);
  assert.match(appSrc, /compactionEnabled:\s*false/);
  assert.match(appSrc, /const APP_BUILD_ID = 'p8b1-app-20261218';/);
  assert.match(ctxSrc, /const USE_MEMORY_CAPSULES_DEFAULT = false;/);
  assert.match(swSrc, /const CACHE_NAME = 'pauline-pwa-v47';/);
  assert.equal(getStorageWrites(), 0);
});
