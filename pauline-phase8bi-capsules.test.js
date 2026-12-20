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

  // Sonde strictement en mémoire pour vérifier l'extraction/comparaison interne sans élargir l'API publique
  const probeSrc = contextSrc.replace(
    'window.PaulineContext = {\n    SAINT_PIERRE_DES_CORPS_COORDS,',
    'window.PaulineContext = {\n    __iExtract: extractCircumstantialScopes,\n    __iCompare: compareCircumstantialScopes,\n    __iNorm: normalizePlaceNamePreserveHyphen,\n    __iSplit: splitCapsuleClausesForContradiction,\n    SAINT_PIERRE_DES_CORPS_COORDS,'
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
      const norm = probeCtx.PaulineContext.__iNorm(text);
      return Array.from(probeCtx.PaulineContext.__iExtract(norm), (s) => ({
        raw: s.raw,
        category: s.category,
        complement: s.complement,
        canonicalKey: s.canonicalKey,
        parentKeys: Array.from(s.parentKeys),
      }));
    },
    compareScopes: (a, b) => {
      const sa = probeCtx.PaulineContext.__iExtract(probeCtx.PaulineContext.__iNorm(a));
      const sb = probeCtx.PaulineContext.__iExtract(probeCtx.PaulineContext.__iNorm(b));
      return probeCtx.PaulineContext.__iCompare(sa, sb).relation;
    },
    splitClauses: (text) => Array.from(probeCtx.PaulineContext.__iSplit(text), (c) => ({
      rawText: c.rawText,
      hasNeg: c.hasNeg,
      isUnconditional: c.isUnconditional,
      hasPartialAvoidance: c.hasPartialAvoidance,
      scopes: Array.from(c.circumstantialScopes, (s) => s.canonicalKey),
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

test('Phase 8B-2B-I - A. Portée de « toujours » (T1 à T9, AB et BA)', () => {
  const { PaulineContext, extractScopes, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'aime le café.", "J'évite toujours le café.", true, 'T1 toujours inconditionnel', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café.", "J'évite toujours le café le soir.", false, 'T2 toujours + soir vs general', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le matin.", "J'évite toujours le café le soir.", false, 'T3 matin vs toujours soir', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le soir.", "J'évite toujours le café le soir.", true, 'T4 soir vs toujours soir', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café le matin.", "J'évite toujours le café le matin.", true, 'T5 matin vs toujours matin', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le sucre et j'évite le café le soir.", "J'aime le café.", false, 'T6 sucre puis cafe soir', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'évite le café le soir et j'évite toujours le sucre.", "J'aime le café.", false, 'T7 cafe soir puis sucre', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'évite toujours le sucre et le café le soir.", "J'aime le café.", false, 'T8 elliptique sucre et cafe soir', 'Tu aimes le café ?');
  // Contrôle T8 : le sucre reste inconditionnellement évité, le café le soir reste évité
  assertPair(PaulineContext, "J'évite toujours le sucre et le café le soir.", "J'aime le sucre.", true, 'T8 controle sucre', 'Tu aimes le sucre ?');
  assertPair(PaulineContext, "J'évite toujours le sucre et le café le soir.", "J'aime le café le soir.", true, 'T8 controle cafe soir', 'Tu aimes le café le soir ?');

  // T9 : les deux circonstances restent attachées à la même clause
  const t9Text = "J'évite toujours le café le soir et le matin.";
  const t9Scopes = extractScopes(t9Text).map((s) => s.canonicalKey);
  assert.deepEqual(t9Scopes, ['moment:soir', 'moment:matin']);
  const t9Clauses = splitClauses(t9Text);
  assert.equal(t9Clauses.length, 1);
  assert.deepEqual(t9Clauses[0].scopes, ['moment:soir', 'moment:matin']);
  assertPair(PaulineContext, t9Text, "J'aime le café le soir.", true, 'T9 vs soir', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, t9Text, "J'aime le café le matin.", true, 'T9 vs matin', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, t9Text, "J'aime le café à midi.", false, 'T9 vs midi', 'Tu aimes le café ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-I - B. Expressions figées « après tout » / « avant tout » et vraies circonstances préservées', () => {
  const { PaulineContext, extractScopes, getStorageWrites } = createIsolatedContext();

  assert.equal(extractScopes("J'évite le café après tout.").length, 0);
  assert.equal(extractScopes("J'évite le café avant tout.").length, 0);
  assertPair(PaulineContext, "J'aime le café.", "J'évite le café après tout.", true, 'apres tout non circonstanciel', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café.", "J'évite le café avant tout.", true, 'avant tout non circonstanciel', 'Tu aimes le café ?');

  // Contrôles positifs : les vraies circonstances restent intégralement extraites
  const preserved = [
    ['après le repas', 'rel:apres:repas'],
    ['après le sport', 'rel:apres:sport'],
    ['avant le repas', 'rel:avant:repas'],
    ['avant de dormir', 'rel:avant:dormir'],
    ['avant de conduire', 'rel:avant:conduire'],
  ];
  for (const [phrase, expectedKey] of preserved) {
    const scopes = extractScopes("J'évite le café " + phrase + '.');
    assert.equal(scopes.length, 1, 'Portée attendue pour : ' + phrase);
    assert.equal(scopes[0].canonicalKey, expectedKey);
  }
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-I - C. Comparaisons symétriques « tard » / « tard le soir »', () => {
  const { PaulineContext, compareScopes, getStorageWrites } = createIsolatedContext();

  assert.equal(compareScopes('tard', 'tard le soir'), 'overlap');
  assert.equal(compareScopes('tard le soir', 'tard'), 'overlap');
  assert.equal(compareScopes('tard', 'le soir'), 'disjoint');
  assert.equal(compareScopes('le soir', 'tard'), 'disjoint');
  assert.equal(compareScopes('tard le soir', 'le soir'), 'overlap');
  assert.equal(compareScopes('le soir', 'tard le soir'), 'overlap');
  assert.equal(compareScopes('en soirée', 'tard le soir'), 'overlap');
  assert.equal(compareScopes('tard le soir', 'en soirée'), 'overlap');

  assertPair(PaulineContext, "J'aime le café tard.", "J'évite le café tard le soir.", true, 'tard vs tard le soir', 'Tu aimes le café tard ?');
  assertPair(PaulineContext, "J'aime le café le soir.", "J'évite le café tard le soir.", true, 'le soir vs tard le soir', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café en soirée.", "J'évite le café tard le soir.", true, 'en soiree vs tard le soir', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café tard.", "J'évite le café le soir.", false, 'tard vs le soir disjoint', 'Tu aimes le café ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-I - D. Portée des propositions coordonnées (ADV-3 et variantes)', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, 'Aime le café le matin et le thé le soir.', 'Évite le café le soir.', false, 'ADV-3 sans pronom', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le matin et le thé le soir.", "J'évite le café le soir.", false, 'ADV-3 j aime matin / the soir', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'aime le café le soir et le thé le matin.", "J'évite le café le soir.", true, 'ADV-3 cafe soir / the matin', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé le soir.", "J'évite le café le soir.", true, 'ADV-3 cafe general / the soir', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé le soir.", "J'évite le thé le soir.", true, 'ADV-3 controle the soir', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'aime le café le matin et évite le thé le soir.", "J'évite le café le soir.", false, 'ADV-3 verbe repete', 'Tu aimes le café ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-I - E. Surveillance café noir/décaféiné et non-régression phases C à H + verrous', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Surveillance du comportement préexistant documenté (non modifié dans cette phase)
  const mNoir = makeMemory('mn', 'Café', 'Boit du café noir le soir.', 140);
  const mDecaf = makeMemory('md', 'Café', 'Ne boit pas de café décaféiné en soirée.', 90);
  const cNoir = makeCapsule('c-noir', [mNoir], 'Boit du café noir le soir.');
  const cDecaf = makeCapsule('c-decaf', [mDecaf], 'Ne boit pas de café décaféiné en soirée.');
  const obsAB = PaulineContext.hasContradictionBetweenCapsules(cNoir, cDecaf);
  const obsBA = PaulineContext.hasContradictionBetweenCapsules(cDecaf, cNoir);
  assert.equal(obsAB, obsBA, 'Symétrie attendue sur le cas de surveillance café noir / décaféiné');
  assert.equal(obsAB, false, 'Comportement mis à jour en Phase J/K : qualificatifs distincts cafe noir vs cafe decafeine');

  // Non-régression phases C à H
  assertPair(PaulineContext, 'Boit du café après le repas.', 'Évite le café après le sport.', false, 'H distinct apres repas/sport', 'Tu bois du café ?');
  assertPair(PaulineContext, 'Aime le café noir et évite le café le soir.', 'Aime le café noir.', false, 'G cas initial', 'Tu aimes le café noir ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'Aimerait bien déménager à Bordeaux.', false, 'F intention future', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'A déménagé à Bordeaux.', true, 'E demenagement reel', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Saint-Denis.', 'Habite à Saint-Malo.', true, 'E villes composees', 'Tu habites à Saint-Denis ?');

  // Bornes temporelles et date future (C/D)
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

  // Départage déterministe contradictoire et 6 permutations compatibles (D/F)
  const mL = makeMemory('ml', 'Ville', 'Habite à Lyon.', 120);
  const mB = makeMemory('mb', 'Ville', 'Habite à Bordeaux.', 120);
  const cL = makeCapsule('cap-lyon', [mL], 'Habite à Lyon.');
  const cB = makeCapsule('cap-bdx', [mB], 'Habite à Bordeaux.');
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?', capsules: [cL, cB], memories: [mL, mB], useMemoryCapsules: true, nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?', capsules: [cB, cL], memories: [mL, mB], useMemoryCapsules: true, nowMs: BASE_NOW_MS,
    }).length,
    0
  );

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
