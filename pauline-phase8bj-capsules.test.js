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

  // Sonde interne isolée en mémoire (aucun changement de l'API publique)
  const probeSrc = contextSrc.replace(
    'window.PaulineContext = {\n    SAINT_PIERRE_DES_CORPS_COORDS,',
    'window.PaulineContext = {\n    __jSplit: splitCapsuleClausesForContradiction,\n    SAINT_PIERRE_DES_CORPS_COORDS,'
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
    splitClauses: (text) => Array.from(probeCtx.PaulineContext.__jSplit(text), (c) => ({
      rawText: c.rawText,
      hasNeg: c.hasNeg,
      isHedged: c.isHedged,
      scopes: Array.from(c.circumstantialScopes, (s) => s.canonicalKey),
      excludedScopes: Array.from(c.excludedScopes || [], (s) => s.canonicalKey),
      qualifiers: Array.from(c.qualifierStems || []),
    })),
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

test('Phase 8B-2B-J - A. Coordination elliptique (A1 à A9, AB et BA)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'aime le café le matin et le thé.", "J'évite le thé le matin.", false, 'A1', 'Tu aimes le thé ?');
  assertPair(PaulineContext, "J'évite le café le soir et le sucre.", "J'aime le sucre.", false, 'A2', 'Tu aimes le sucre ?');
  assertPair(PaulineContext, "J'évite le café le soir et le sucre.", "J'aime le café le soir.", true, 'A3', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café le matin et le thé le soir.", "J'évite le café le soir.", false, 'A4', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le soir et le thé le matin.", "J'évite le café le soir.", true, 'A5', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé le soir.", "J'évite le café le soir.", true, 'A6', 'Tu aimes le café le soir ?');

  // A7 : chaque circonstance reste attachée au bon objet
  const a7 = splitClauses("J'aime le café le matin, le thé l'après-midi et le chocolat le soir.");
  assert.equal(a7.length, 3);
  assert.deepEqual(a7[0].scopes, ['moment:matin']);
  assert.deepEqual(a7[1].scopes, ['moment:apres-midi']);
  assert.deepEqual(a7[2].scopes, ['moment:soir']);

  assertPair(PaulineContext, "J'évite le café le matin et le thé le soir.", "J'aime le café le soir.", false, 'A8', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'évite le café le soir et le sucre le matin.", "J'aime le sucre le soir.", false, 'A9', 'Tu aimes le sucre ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-J - B. Exceptions « sauf », extensions « même », « pas toujours » et anaphore « l’ » (B1 à B11)', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'évite toujours le café, sauf le soir.", "J'aime le café le soir.", false, 'B1', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf le matin.", "J'aime le café le matin.", false, 'B2', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf le soir.", "J'aime le café le matin.", true, 'B3', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café le soir, même le matin.", "J'aime le café le matin.", true, 'B4', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café le soir, même le matin.", "J'aime le café le soir.", true, 'B5', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite le café le soir, même le matin.", "J'aime le café le matin.", true, 'B6', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café le soir, sauf le matin.", "J'aime le café le matin.", false, 'B7', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "Je n'évite pas toujours le café le soir.", "J'évite le café le soir.", false, 'B8', 'Tu évites le café le soir ?');
  assertPair(PaulineContext, "Je n'évite jamais le café le soir.", "J'évite le café le soir.", true, 'B9', 'Tu évites le café le soir ?');
  assertPair(PaulineContext, "J'aime le café le matin mais je l'évite toujours le soir.", "J'aime le café le soir.", true, 'B10', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café le matin mais je l'évite toujours le soir.", "J'aime le café le matin.", false, 'B11', 'Tu aimes le café le matin ?');

  // Variantes sans virgule
  assertPair(PaulineContext, "J'évite toujours le café sauf le soir.", "J'aime le café le soir.", false, 'B1 sans virgule', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite le café le soir même le matin.", "J'aime le café le matin.", true, 'B6 sans virgule', 'Tu aimes le café le matin ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-J - C. Qualificatifs d’objets distincts et identiques (C1 à C10)', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, 'Je bois du café noir le soir.', 'Je ne bois pas de café décaféiné le soir.', false, 'C1', 'Tu bois du café ?');
  assertPair(PaulineContext, 'Je bois du café sucré.', 'Je ne bois pas de café sans sucre.', false, 'C2', 'Tu bois du café ?');
  assertPair(PaulineContext, "J'aime le thé vert.", 'Je déteste le thé noir.', false, 'C3', 'Tu aimes le thé ?');
  assertPair(PaulineContext, 'Je bois du lait entier.', "J'évite le lait écrémé.", false, 'C4', 'Tu bois du lait ?');
  assertPair(PaulineContext, 'Je bois du lait entier.', 'Je ne bois pas de lait écrémé.', false, 'C5', 'Tu bois du lait ?');
  assertPair(PaulineContext, 'Je bois du café noir le soir.', 'Je ne bois pas de café noir le soir.', true, 'C6', 'Tu bois du café noir ?');
  assertPair(PaulineContext, "J'aime le thé vert.", 'Je déteste le thé vert.', true, 'C7', 'Tu aimes le thé vert ?');
  assertPair(PaulineContext, 'Je bois du lait entier.', 'Je ne bois pas de lait entier.', true, 'C8', 'Tu bois du lait entier ?');
  assertPair(PaulineContext, 'Je préfère le café décaféiné.', 'Je préfère le café noir.', false, 'C9', 'Tu préfères quel café ?');
  assertPair(PaulineContext, "Je n'aime pas le thé vert.", "J'aime le thé noir.", false, 'C10', 'Tu aimes le thé ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-J - D. Non-régression C à I et verrous de sécurité', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // C/D : dates, bornes et départage déterministe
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

  // E/F/G/H/I
  assertPair(PaulineContext, 'Habite à Lyon.', 'Aimerait bien déménager à Bordeaux.', false, 'F intention', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'A déménagé à Bordeaux.', true, 'E demenagement', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Saint-Denis.', 'Habite à Saint-Malo.', true, 'E villes composees', 'Tu habites à Saint-Denis ?');
  assertPair(PaulineContext, 'Aime le café noir et évite le café le soir.', 'Aime le café noir.', false, 'G initial', 'Tu aimes le café noir ?');
  assertPair(PaulineContext, 'Boit du café après le repas.', 'Évite le café après le sport.', false, 'H distinct', 'Tu bois du café ?');
  assertPair(PaulineContext, "J'aime le café tard.", "J'évite le café tard le soir.", true, 'I tard overlap', 'Tu aimes le café tard ?');
  assertPair(PaulineContext, "J'aime le café.", "J'évite toujours le café.", true, 'I toujours abs', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le matin.", "J'évite toujours le café le soir.", false, 'I toujours soir vs matin', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café.", "J'évite le café après tout.", true, 'I apres tout', 'Tu aimes le café ?');

  // 6 permutations de sélection compatibles
  const g1 = makeMemory('g1', 'G1', 'Joue de la guitare classique.', 120);
  const g2 = makeMemory('g2', 'G2', 'Joue de la guitare folk.', 120);
  const g3 = makeMemory('g3', 'G3', 'Joue de la guitare acoustique.', 120);
  const cg1 = makeCapsule('cap-01', [g1], 'Joue de la guitare classique.');
  const cg2 = makeCapsule('cap-02', [g2], 'Joue de la guitare folk.');
  const cg3 = makeCapsule('cap-03', [g3], 'Joue de la guitare acoustique.');
  const perms = [[cg1, cg2, cg3], [cg1, cg3, cg2], [cg2, cg1, cg3], [cg2, cg3, cg1], [cg3, cg1, cg2], [cg3, cg2, cg1]];
  for (let i = 0; i < perms.length; i += 1) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu joues de la guitare ?',
      capsules: perms[i],
      memories: [g1, g2, g3],
      useMemoryCapsules: true,
      maxCapsules: 2,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(out, (c) => c.id), ['cap-01', 'cap-02'], 'Perm #' + (i + 1));
  }

  // Verrous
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
