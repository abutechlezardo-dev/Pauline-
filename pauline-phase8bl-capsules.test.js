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

  // Sonde interne isolée strictement en mémoire (API publique inchangée)
  const probeSrc = contextSrc.replace(
    'window.PaulineContext = {\n    SAINT_PIERRE_DES_CORPS_COORDS,',
    'window.PaulineContext = {\n    __lSplit: splitCapsuleClausesForContradiction,\n    __lExtract: extractCircumstantialScopes,\n    __lNorm: normalizePlaceNamePreserveHyphen,\n    __lCovered: isScopeCoveredByException,\n    SAINT_PIERRE_DES_CORPS_COORDS,'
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
    splitClauses: (text) => Array.from(probeCtx.PaulineContext.__lSplit(text), (c) => ({
      rawText: c.rawText,
      hasNeg: c.hasNeg,
      isDoubleNegation: c.isDoubleNegation,
      isUnconditional: c.isUnconditional,
      isHedged: c.isHedged,
      stems: Array.from(c.stems || []),
      coreStems: Array.from(c.coreStems || []),
      qualifiers: Array.from(c.qualifierStems || []),
      scopes: Array.from(c.circumstantialScopes, (s) => s.canonicalKey),
      excludedScopes: Array.from(c.excludedScopes || [], (s) => s.canonicalKey),
    })),
    isCovered: (exclPhrase, targetPhrase) => {
      const ex = probeCtx.PaulineContext.__lExtract(probeCtx.PaulineContext.__lNorm(exclPhrase));
      const tg = probeCtx.PaulineContext.__lExtract(probeCtx.PaulineContext.__lNorm(targetPhrase));
      return probeCtx.PaulineContext.__lCovered(ex, tg);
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

test('Phase 8B-2B-L - A. Partitif négatif « de… et » (A1 à A6, AB et BA)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, 'Je ne bois pas de café, de thé et de lait le soir.', 'Je bois du thé le soir.', true, 'A1', 'Tu bois du thé le soir ?');
  assertPair(PaulineContext, 'Je ne bois pas de café, de thé et de lait le soir.', 'Je bois du lait le soir.', true, 'A2', 'Tu bois du lait le soir ?');
  assertPair(PaulineContext, 'Je ne bois pas de café, de thé et de lait le soir.', 'Je bois du café le soir.', true, 'A3', 'Tu bois du café le soir ?');
  assertPair(PaulineContext, 'Je ne mange pas de viande, de poisson et de fromage.', 'Je mange du poisson.', true, 'A4', 'Tu manges du poisson ?');
  assertPair(PaulineContext, 'Je bois du café, du thé et du lait le soir.', 'Je bois du thé le soir.', false, 'A5', 'Tu bois du thé le soir ?');

  // A6 : circonstances distinctes préservées
  const a6 = splitClauses("Je ne bois pas de café le matin, de thé l'après-midi et de lait le soir.");
  assert.equal(a6.length, 3);
  assert.equal(a6[0].hasNeg, true);
  assert.deepEqual(a6[0].scopes, ['moment:matin']);
  assert.equal(a6[1].hasNeg, true);
  assert.deepEqual(a6[1].scopes, ['moment:apres-midi']);
  assert.equal(a6[2].hasNeg, true);
  assert.deepEqual(a6[2].scopes, ['moment:soir']);
  assertPair(PaulineContext, "Je ne bois pas de café le matin, de thé l'après-midi et de lait le soir.", 'Je bois du thé le soir.', false, 'A6 distinct the soir', 'Tu bois du thé ?');
  assertPair(PaulineContext, "Je ne bois pas de café le matin, de thé l'après-midi et de lait le soir.", "Je bois du thé l'après-midi.", true, 'A6 exact the aprem', "Tu bois du thé l'après-midi ?");
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-L - B. Coordination négative « ni… ni… » (B1 à B6, AB et BA)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, 'Je ne bois ni café, ni thé, ni lait le soir.', 'Je bois du thé le soir.', true, 'B1', 'Tu bois du thé le soir ?');
  assertPair(PaulineContext, 'Je ne bois ni café, ni thé, ni lait le soir.', 'Je bois du lait le soir.', true, 'B2', 'Tu bois du lait le soir ?');
  assertPair(PaulineContext, 'Je ne mange ni viande ni poisson.', 'Je mange du poisson.', true, 'B3', 'Tu manges du poisson ?');
  assertPair(PaulineContext, "Je n'aime ni le café ni le thé.", "J'aime le thé.", true, 'B4', 'Tu aimes le thé ?');
  assertPair(PaulineContext, 'Je bois du café et du thé.', 'Je bois du thé.', false, 'B5', 'Tu bois du thé ?');

  // B6 : circonstances distinctes dans ni… ni…
  const b6 = splitClauses('Je ne bois ni café le matin ni thé le soir.');
  assert.equal(b6.length, 2);
  assert.equal(b6[0].hasNeg, true);
  assert.deepEqual(b6[0].scopes, ['moment:matin']);
  assert.equal(b6[1].hasNeg, true);
  assert.deepEqual(b6[1].scopes, ['moment:soir']);
  assertPair(PaulineContext, 'Je ne bois ni café le matin ni thé le soir.', 'Je bois du café le soir.', false, 'B6 cafe soir compat', 'Tu bois du café ?');
  assertPair(PaulineContext, 'Je ne bois ni café le matin ni thé le soir.', 'Je bois du thé le soir.', true, 'B6 the soir contra', 'Tu bois du thé le soir ?');

  // Non-contamination d'une phrase indépendante qui suit
  const seq = splitClauses('Je ne bois ni café ni thé. Je mange des pommes.');
  assert.equal(seq[0].hasNeg, true);
  assert.equal(seq[1].hasNeg, false);
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-L - C. Anaphore « l’ » et séparation stricte __sans_* (C1 à C7)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'aime le café noir sans sucre. Je l'évite le soir.", "J'aime le café noir sans sucre le soir.", true, 'C1', 'Tu aimes le café noir sans sucre ?');
  assertPair(PaulineContext, "J'aime le café noir sans sucre. Je l'évite le soir.", "J'aime le café noir sucré le soir.", false, 'C1 contraste sucre', 'Tu aimes le café noir sucré ?');
  assertPair(PaulineContext, "J'aime le café décaféiné. Je l'évite le soir.", "J'aime le café décaféiné le soir.", true, 'C2', 'Tu aimes le café décaféiné ?');
  assertPair(PaulineContext, "J'aime le café noir. Je l'évite le soir.", "J'aime le café noir le soir.", true, 'C3', 'Tu aimes le café noir ?');
  const c4Clauses = splitClauses("J'aime le café et le thé. Je l'aime.");
  assert.deepEqual(c4Clauses[1].coreStems, [], 'C4 : antecedent ambigu, aucun objet resolu dans Je l aime');
  assert.deepEqual(c4Clauses[1].qualifiers, [], 'C4 : aucun qualificatif resolu dans Je l aime');
  assertPair(PaulineContext, "J'aime le café et le thé. Je l'évite le soir.", "J'aime le thé le soir.", false, 'C4', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "Je ne bois ni café ni thé. Je l'aime.", "Je n'aime pas le café.", false, 'C5', 'Tu aimes le café ?');

  // C6 : ponctuations variées et phrase intermédiaire
  assertPair(PaulineContext, "J'aime le café ; je l'évite le soir.", "J'aime le café le soir.", true, 'C6 point-virgule', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café. J'aime le thé ! Je l'évite le soir.", "J'aime le thé le soir.", true, 'C6 phrase intermediaire the', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'aime le café. J'aime le thé ! Je l'évite le soir.", "J'aime le café le soir.", false, 'C6 phrase intermediaire cafe', 'Tu aimes le café ?');

  // C7 : aucun stem synthétique __sans_* dans stems / coreStems
  const c1Clauses = splitClauses("J'aime le café noir sans sucre. Je l'évite le soir.");
  for (const cl of c1Clauses) {
    assert.equal(cl.stems.some((s) => s.startsWith('__sans_')), false, 'stems ne doit pas contenir __sans_*');
    assert.equal(cl.coreStems.some((s) => s.startsWith('__sans_')), false, 'coreStems ne doit pas contenir __sans_*');
  }
  assert.ok(c1Clauses[1].qualifiers.includes('__sans_sucre'), 'qualifierStems doit conserver __sans_sucre');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-L - D. Portée directionnelle exacte des exceptions temporelles (D1 à D6)', () => {
  const { PaulineContext, isCovered, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'évite toujours le café, sauf tard le soir.", "J'aime le café le soir.", true, 'D1', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf tard le soir.", "J'aime le café tard le soir.", false, 'D2', 'Tu aimes le café tard le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café sauf le soir.", "J'aime le café le soir.", false, 'D3', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café sauf le soir.", "J'aime le café à midi.", true, 'D4', 'Tu aimes le café à midi ?');
  assertPair(PaulineContext, "J'évite le café sauf tard le soir.", "J'aime le café le soir.", true, 'D5', 'Tu aimes le café le soir ?');

  // D6 : relations parent/enfant directionnelles
  assert.equal(isCovered('le soir', 'tard le soir'), true);
  assert.equal(isCovered('tard le soir', 'le soir'), false);
  assert.equal(isCovered('le soir', 'en soirée'), true);
  assert.equal(isCovered('tard le soir', 'tard le soir'), true);
  assert.equal(isCovered('tard le soir', 'le matin'), false);
  assert.equal(isCovered('le soir', 'à midi'), false);
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-L - E. Double négation et « sauf » (E1 à E6) + non-régression et verrous', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "Je n'évite jamais le café, sauf le soir.", "J'évite le café le matin.", false, 'E1', 'Tu évites le café le matin ?');
  assertPair(PaulineContext, "Je n'évite jamais le café, sauf le soir.", "J'aime le café le matin.", false, 'E2', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "Je n'évite jamais le café, sauf le soir.", "J'aime le café le soir.", false, 'E3', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "Je n'évite jamais le café.", "J'évite le café le matin.", true, 'E4', 'Tu évites le café le matin ?');
  assertPair(PaulineContext, "Je n'évite pas toujours le café.", "J'évite le café.", false, 'E5', 'Tu évites le café ?');
  assertPair(PaulineContext, "Je n'évite plus le café.", "J'évite le café.", true, 'E6', 'Tu évites le café ?');

  // Non-régression phases C à K
  assertPair(PaulineContext, 'Habite à Lyon.', 'A déménagé à Bordeaux.', true, 'NR E demenagement', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'Aimerait bien déménager à Bordeaux.', false, 'NR F intention', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Aime le café noir et évite le café le soir.', 'Aime le café noir.', false, 'NR G restriction partielle', 'Tu aimes le café noir ?');
  assertPair(PaulineContext, 'Boit du café après le repas.', 'Évite le café après le sport.', false, 'NR H scopes distincts', 'Tu bois du café ?');
  assertPair(PaulineContext, "J'aime le café le matin.", "J'évite toujours le café le soir.", false, 'NR I toujours scope', 'Tu aimes le café ?');
  assertPair(PaulineContext, 'Je bois du café noir le soir.', 'Je ne bois pas de café décaféiné le soir.', false, 'NR J qualif distincts', 'Tu bois du café ?');
  assertPair(PaulineContext, 'Je prends du café noir à la maison.', 'Je ne bois pas de café noir au parc.', true, 'NR K fuites qualif', 'Tu bois du café noir ?');
  assertPair(PaulineContext, "J'évite le café, le thé et le sucre le soir.", "J'aime le thé le soir.", true, 'NR K coord virgule', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café sauf le soir même le matin.", "J'aime le café le matin.", true, 'NR K sauf meme inline', 'Tu aimes le café le matin ?');

  // Verrous stricts inchangés et parité prompt classique
  const appSrc = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const ctxSrc = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.match(appSrc, /const USE_MEMORY_CAPSULES = false;/);
  assert.match(appSrc, /compactionEnabled:\s*false/);
  assert.match(appSrc, /const APP_BUILD_ID = 'p8b1-app-20261218';/);
  assert.match(ctxSrc, /const USE_MEMORY_CAPSULES_DEFAULT = false;/);
  assert.match(swSrc, /const CACHE_NAME = 'pauline-pwa-v47';/);

  const m1 = makeMemory('m1', 'Café', 'Aime le café noir.', 120);
  const c1 = makeCapsule('c1', [m1], 'Aime le café noir.');
  const pOff = PaulineContext.buildPaulineSystemInstruction({ userMessage: 'Salut', memories: [m1], memoryCapsules: [c1], useMemoryCapsules: false });
  const pDef = PaulineContext.buildPaulineSystemInstruction({ userMessage: 'Salut', memories: [m1], memoryCapsules: [c1] });
  assert.equal(pOff, pDef);
  assert.equal(getStorageWrites(), 0);
});
