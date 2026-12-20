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
  const contextSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  vm.runInContext(contextSrc, ctx);

  // Exposer temporairement les fonctions internes d'extraction/comparaison uniquement dans ce contexte de test isolé
  const probeSrc = contextSrc.replace(
    'window.PaulineContext = {\n    SAINT_PIERRE_DES_CORPS_COORDS,',
    'window.PaulineContext = {\n    __hExtractScopes: extractCircumstantialScopes,\n    __hCompareScopes: compareCircumstantialScopes,\n    __hNorm: normalizePlaceNamePreserveHyphen,\n    SAINT_PIERRE_DES_CORPS_COORDS,'
  );
  const probeCtx = vm.createContext({
    window: {},
    globalThis: {},
    localStorage: { getItem: () => null, setItem() { storageWrites += 1; }, removeItem() { storageWrites += 1; } },
    Intl, Date, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, Error,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  });
  probeCtx.window = probeCtx;
  probeCtx.globalThis = probeCtx;
  vm.runInContext(fs.readFileSync(path.join(PWA_DIR, 'pauline-capsules.js'), 'utf8'), probeCtx);
  vm.runInContext(probeSrc, probeCtx);

  return {
    PaulineContext: ctx.PaulineContext,
    extractScopes: (text) => {
      const norm = probeCtx.PaulineContext.__hNorm(text);
      return Array.from(probeCtx.PaulineContext.__hExtractScopes(norm), (s) => ({
        raw: s.raw,
        category: s.category,
        complement: s.complement,
        canonicalKey: s.canonicalKey,
        parentKeys: Array.from(s.parentKeys),
      }));
    },
    compareScopes: (textA, textB) => {
      const a = probeCtx.PaulineContext.__hExtractScopes(probeCtx.PaulineContext.__hNorm(textA));
      const b = probeCtx.PaulineContext.__hExtractScopes(probeCtx.PaulineContext.__hNorm(textB));
      return probeCtx.PaulineContext.__hCompareScopes(a, b).relation;
    },
    getStorageWrites: () => storageWrites,
  };
}

function assertPair(PaulineContext, textA, textB, expected, label, query) {
  const mA = makeMemory('ma', 'Sujet A', textA, 140);
  const mB = makeMemory('mb', 'Sujet B', textB, 90);
  const cA = makeCapsule('cap-a', [mA], textA);
  const cB = makeCapsule('cap-b', [mB], textB);

  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cA, cB), expected, '[cap A→B] ' + label);
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(cB, cA), expected, '[cap B→A] ' + label);

  const selected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: query || textB,
    capsules: [cA],
    memories: [mA, mB],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(selected.length, expected ? 0 : 1, '[cap vs newer mem] ' + label);
}

test('Phase 8B-2B-H - A. Extraction complète sans troncature des circonstances', () => {
  const { extractScopes, getStorageWrites } = createIsolatedContext();

  const expectedExtractions = [
    ['après le repas', 'relative_time', 'repas', 'rel:apres:repas'],
    ['après le sport', 'relative_time', 'sport', 'rel:apres:sport'],
    ['avant le repas', 'relative_time', 'repas', 'rel:avant:repas'],
    ['avant le sport', 'relative_time', 'sport', 'rel:avant:sport'],
    ['pendant le travail', 'duration', 'travail', 'dur:pendant:travail'],
    ['pendant le sport', 'duration', 'sport', 'dur:pendant:sport'],
    ['après une course', 'relative_time', 'course', 'rel:apres:course'],
    ['après une blessure', 'relative_time', 'blessure', 'rel:apres:blessure'],
    ['avant de manger', 'relative_time', 'manger', 'rel:avant:manger'],
    ['avant de conduire', 'relative_time', 'conduire', 'rel:avant:conduire'],
    ["en cas d'insomnie", 'condition', 'insomnie', 'cond:en_cas:insomnie'],
    ["en cas d'orage", 'condition', 'orage', 'cond:en_cas:orage'],
    ['en cas de stress', 'condition', 'stress', 'cond:en_cas:stress'],
    ['en cas de fatigue', 'condition', 'fatigue', 'cond:en_cas:fatigue'],
    ['à midi', 'moment', 'midi', 'moment:midi'],
    ['quand je suis fatigué', 'subordinate', 'fatigue', 'sub:etat:fatigue'],
    ['lorsque je conduis', 'subordinate', 'conduis', 'sub:action:conduis'],
    ['avant de dormir', 'relative_time', 'dormir', 'rel:avant:dormir'],
    ['le soir', 'moment', 'soir', 'moment:soir'],
    ['tard le soir', 'moment', 'tard le soir', 'moment:soir:tard'],
    ['en soirée', 'moment', 'soir', 'moment:soir'],
    ['le matin', 'moment', 'matin', 'moment:matin'],
    ['la nuit', 'moment', 'nuit', 'moment:nuit'],
    ['en semaine', 'moment', 'semaine', 'moment:semaine'],
    ['le week-end', 'moment', 'week-end', 'moment:week-end'],
    ['en voiture', 'location', 'voiture', 'location:voiture'],
    ['au bureau', 'location', 'bureau', 'location:bureau'],
    ["l'après-midi", 'moment', 'apres-midi', 'moment:apres-midi'],
    ['à jeun', 'state', 'jeun', 'state:a_jeun'],
  ];

  for (const [phrase, cat, comp, key] of expectedExtractions) {
    const scopes = extractScopes('Évite le café ' + phrase + '.');
    assert.equal(scopes.length, 1, 'Exactement 1 portée attendue pour: ' + phrase + ' (reçu: ' + JSON.stringify(scopes) + ')');
    assert.equal(scopes[0].category, cat, 'Catégorie pour: ' + phrase);
    assert.equal(scopes[0].complement, comp, 'Complément complet (non tronqué) pour: ' + phrase);
    assert.equal(scopes[0].canonicalKey, key, 'Clé canonique pour: ' + phrase);
  }

  // Vérification que l'extraction n'absorbe pas la fin de la phrase
  const bounded = extractScopes('Évite le café après le repas pour bien dormir.');
  assert.equal(bounded.length, 1);
  assert.equal(bounded[0].raw, 'apres le repas');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-H - B. Circonstances distinctes sans fausse contradiction (AB et BA)', () => {
  const { PaulineContext, compareScopes, getStorageWrites } = createIsolatedContext();

  const distinctPairs = [
    ['Boit du café après le repas.', 'Évite le café après le sport.', 'Tu bois du café ?'],
    ['Boit du café avant le repas.', 'Évite le café avant le sport.', 'Tu bois du café ?'],
    ['Boit du café pendant le travail.', 'Évite le café pendant le sport.', 'Tu bois du café ?'],
    ['Boit du café après une course.', 'Évite le café après une blessure.', 'Tu bois du café ?'],
    ['Boit du café avant de manger.', 'Évite le café avant de conduire.', 'Tu bois du café ?'],
    ["Boit du café en cas d'insomnie.", "Évite le café en cas d'orage.", 'Tu bois du café ?'],
    ['Boit du café en cas de stress.', 'Évite le café en cas de fatigue.', 'Tu bois du café ?'],
    // Également avec négation "ne ... pas"
    ['Boit du café après le repas.', 'Ne boit pas de café après le sport.', 'Tu bois du café ?'],
    ['Boit du café le matin.', 'Ne boit pas de café le soir.', 'Tu bois du café ?'],
  ];

  for (const [a, b, q] of distinctPairs) {
    assert.equal(compareScopes(a, b), 'disjoint', 'Doit être disjoint : ' + a + ' || ' + b);
    assert.equal(compareScopes(b, a), 'disjoint', 'Doit être disjoint (BA) : ' + b + ' || ' + a);
    assertPair(PaulineContext, a, b, false, a + ' || ' + b, q);
  }
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-H - C. Circonstances équivalentes et chevauchements (AB et BA)', () => {
  const { PaulineContext, compareScopes, getStorageWrites } = createIsolatedContext();

  assert.equal(compareScopes('tard le soir', 'le soir'), 'overlap');
  assert.equal(compareScopes('le soir', 'tard le soir'), 'overlap');
  assert.equal(compareScopes('en soirée', 'le soir'), 'exact');
  assert.equal(compareScopes('le soir', 'en soirée'), 'exact');
  assert.equal(compareScopes('tard le soir', 'en soirée'), 'overlap');
  assert.equal(compareScopes('après le repas', 'après le sport'), 'disjoint');

  const conflictPairs = [
    ['Aime le café tard le soir.', 'Évite le café le soir.', 'Tu aimes le café le soir ?'],
    ['Aime le café le soir.', 'Évite le café tard le soir.', 'Tu aimes le café le soir ?'],
    ['Aime le café en soirée.', 'Évite le café le soir.', 'Tu aimes le café le soir ?'],
    ['Aime le café le soir.', 'Évite le café en soirée.', 'Tu aimes le café le soir ?'],
    ['Boit du café le soir.', 'Ne boit pas de café en soirée.', 'Tu bois du café le soir ?'],
    ['Boit du café après le repas.', 'Évite le café après le repas.', 'Tu bois du café après le repas ?'],
    ['Boit du café en cas de stress.', 'Évite le café en cas de stress.', 'Tu bois du café ?'],
    ['Aime le café quand je suis fatigué.', 'Évite le café quand je suis fatigué.', 'Tu aimes le café ?'],
  ];

  for (const [a, b, q] of conflictPairs) {
    assertPair(PaulineContext, a, b, true, a + ' || ' + b, q);
  }
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-H - D. Circonstances courantes/ambiguës vs préférence générale', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  const compatibleAgainstGeneral = [
    ['Aime le café.', 'Évite le café à midi.', 'Tu aimes le café ?'],
    ['Aime le café.', 'Évite le café quand je suis fatigué.', 'Tu aimes le café ?'],
    ['Aime le café.', 'Évite le café lorsque je conduis.', 'Tu aimes le café ?'],
    ['Aime le café.', 'Évite le café en cas de stress.', 'Tu aimes le café ?'],
    ['Aime conduire.', 'Évite de conduire quand je suis fatigué.', 'Tu aimes conduire ?'],
    ['Aime le café noir et évite le café le soir.', 'Aime le café noir.', 'Tu aimes le café noir ?'],
  ];

  for (const [a, b, q] of compatibleAgainstGeneral) {
    assertPair(PaulineContext, a, b, false, a + ' || ' + b, q);
  }
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-H - E. Restrictions absolues, portée de « toujours », et non-régression phases C à G', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Restrictions absolues et portée non fusionnée de "toujours"
  assertPair(PaulineContext, "J'aime l'alcool.", "Je ne bois jamais d'alcool.", true, 'jamais alcool', "Tu aimes l'alcool ?");
  assertPair(PaulineContext, "J'aime le café.", "J'évite toujours le café.", true, 'toujours cafe', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café.", "J'évite le café le soir.", false, 'evite cafe soir', 'Tu aimes le café ?');
  assertPair(
    PaulineContext,
    "J'aime le café.",
    "J'évite toujours le sucre et j'évite le café le soir.",
    false,
    'toujours sucre vs cafe soir',
    'Tu aimes le café ?'
  );

  // Négations simples et doubles
  assertPair(PaulineContext, 'Aime le café.', "Je n'aime pas le café.", true, 'ne aime pas', 'Tu aimes le café ?');
  assertPair(PaulineContext, 'Aime le café.', 'Je ne déteste pas le café.', false, 'double neg deteste', 'Tu aimes le café ?');
  assertPair(PaulineContext, 'Évite le café le soir.', "N'évite pas le café le soir.", true, 'evite vs n evite pas', 'Tu évites le café ?');
  assertPair(PaulineContext, 'Aime le café le soir.', "Je n'évite plus le café le soir.", false, 'aime vs n evite plus', 'Tu aimes le café ?');

  // Préférences non exclusives, intentions futures, déménagements réels, villes composées
  assertPair(PaulineContext, 'Aime courir et aime nager.', 'Aime courir.', false, 'pref non exclusive', 'Tu aimes courir ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'Aimerait bien déménager à Bordeaux.', false, 'intention future', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'A déménagé à Bordeaux.', true, 'demenagement reel', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Saint-Denis.', 'Habite à Saint-Malo.', true, 'villes composees', 'Tu habites à Saint-Denis ?');

  // Dates et bornes temporelles (Phase C/D)
  const mSrc = makeMemory('ms', 'Ville', 'Habite à Lyon.', 120);
  const cGood = makeCapsule('c-good', [mSrc], 'Habite à Lyon.');
  const cBadBounds = { ...cGood, fromCreatedAt: cGood.fromCreatedAt - DAY_MS };
  const cFuture = { ...cGood, fromCreatedAt: BASE_NOW_MS + DAY_MS, toCreatedAt: BASE_NOW_MS + 2 * DAY_MS };
  assert.equal(PaulineCapsules.validateMemoryCapsule(cFuture, { nowMs: BASE_NOW_MS }).ok, false);
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites à Lyon ?', capsules: [cBadBounds], memories: [mSrc], useMemoryCapsules: true, nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // Départage déterministe contradictoire à égalité (deux ordres)
  const mLyon = makeMemory('ml', 'Ville', 'Habite à Lyon.', 120);
  const mBdx = makeMemory('mb', 'Ville', 'Habite à Bordeaux.', 120);
  const cLyon = makeCapsule('cap-lyon', [mLyon], 'Habite à Lyon.');
  const cBdx = makeCapsule('cap-bdx', [mBdx], 'Habite à Bordeaux.');
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?', capsules: [cLyon, cBdx], memories: [mLyon, mBdx], useMemoryCapsules: true, nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?', capsules: [cBdx, cLyon], memories: [mLyon, mBdx], useMemoryCapsules: true, nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // 6 permutations de 3 capsules compatibles à égalité
  const mg1 = makeMemory('mg1', 'Guitare 1', 'Joue de la guitare classique.', 120);
  const mg2 = makeMemory('mg2', 'Guitare 2', 'Joue de la guitare folk.', 120);
  const mg3 = makeMemory('mg3', 'Guitare 3', 'Joue de la guitare acoustique.', 120);
  const cg1 = makeCapsule('cap-01', [mg1], 'Joue de la guitare classique.');
  const cg2 = makeCapsule('cap-02', [mg2], 'Joue de la guitare folk.');
  const cg3 = makeCapsule('cap-03', [mg3], 'Joue de la guitare acoustique.');
  const perms = [
    [cg1, cg2, cg3],
    [cg1, cg3, cg2],
    [cg2, cg1, cg3],
    [cg2, cg3, cg1],
    [cg3, cg1, cg2],
    [cg3, cg2, cg1],
  ];
  for (let i = 0; i < perms.length; i += 1) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu joues de la guitare ?',
      capsules: perms[i],
      memories: [mg1, mg2, mg3],
      useMemoryCapsules: true,
      maxCapsules: 2,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(out, (c) => c.id), ['cap-01', 'cap-02'], 'Perm #' + (i + 1));
  }

  // Verrous de sécurité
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
