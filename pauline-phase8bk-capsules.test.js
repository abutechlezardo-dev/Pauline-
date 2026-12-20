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

  // Sonde interne strictement en mémoire (API publique inchangée)
  const probeSrc = contextSrc.replace(
    'window.PaulineContext = {\n    SAINT_PIERRE_DES_CORPS_COORDS,',
    'window.PaulineContext = {\n    __kSplit: splitCapsuleClausesForContradiction,\n    SAINT_PIERRE_DES_CORPS_COORDS,'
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
    splitClauses: (text) => Array.from(probeCtx.PaulineContext.__kSplit(text), (c) => ({
      rawText: c.rawText,
      hasNeg: c.hasNeg,
      isUnconditional: c.isUnconditional,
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

test('Phase 8B-2B-K - A. Coordinations avec virgules (A1 à A10, AB et BA)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'évite le café, le thé et le sucre le soir.", "J'aime le thé le soir.", true, 'A1', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'évite le café, le thé et le sucre le soir.", "J'aime le sucre le soir.", true, 'A2', 'Tu aimes le sucre le soir ?');
  assertPair(PaulineContext, "J'évite le café, le thé et le sucre le soir.", "J'aime le café.", true, 'A3', 'Tu aimes le café ?');
  assertPair(PaulineContext, "J'évite le café le matin, le thé l'après-midi et le sucre le soir.", "J'aime le thé l'après-midi.", true, 'A4', "Tu aimes le thé l'après-midi ?");
  assertPair(PaulineContext, "J'évite le café le matin, le thé l'après-midi et le sucre le soir.", "J'aime le sucre le soir.", true, 'A5', 'Tu aimes le sucre le soir ?');
  assertPair(PaulineContext, "J'aime le café, le thé et le chocolat le soir.", "J'évite le café le soir.", true, 'A6', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café, et le thé le soir.", "J'évite le café le soir.", true, 'A7', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé le soir.", "J'évite le café le soir.", true, 'A8', 'Tu aimes le café le soir ?');

  // A9 : les trois circonstances restent attachées aux bons objets
  const a9 = splitClauses("J'aime le café le matin, le thé l'après-midi et le chocolat le soir.");
  assert.equal(a9.length, 3);
  assert.deepEqual(a9[0].scopes, ['moment:matin']);
  assert.deepEqual(a9[1].scopes, ['moment:apres-midi']);
  assert.deepEqual(a9[2].scopes, ['moment:soir']);

  // A10 : la négation reste attachée aux trois objets, sans propagation abusive des circonstances
  const a10 = splitClauses("J'évite le café, le thé le matin et le sucre le soir.");
  assert.equal(a10.length, 3);
  assert.equal(a10[0].hasNeg, true);
  assert.deepEqual(a10[0].scopes, []);
  assert.equal(a10[1].hasNeg, true);
  assert.deepEqual(a10[1].scopes, ['moment:matin']);
  assert.equal(a10[2].hasNeg, true);
  assert.deepEqual(a10[2].scopes, ['moment:soir']);
  assertPair(PaulineContext, "J'évite le café, le thé le matin et le sucre le soir.", "J'aime le thé le soir.", false, 'A10 the soir non contamine', 'Tu aimes le thé ?');
  assertPair(PaulineContext, "J'évite le café, le thé le matin et le sucre le soir.", "J'aime le sucre le matin.", false, 'A10 sucre matin non contamine', 'Tu aimes le sucre ?');
  assertPair(PaulineContext, "J'évite le café, le thé le matin et le sucre le soir.", "J'aime le thé le matin.", true, 'A10 the matin', 'Tu aimes le thé le matin ?');
  assertPair(PaulineContext, "J'évite le café, le thé le matin et le sucre le soir.", "J'aime le sucre le soir.", true, 'A10 sucre soir', 'Tu aimes le sucre le soir ?');

  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-K - B. Interactions « sauf » et « même » (B1 à B10, AB et BA)', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'évite toujours le café sauf le soir même le matin.", "J'aime le café le matin.", true, 'B1', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café sauf le soir même le matin.", "J'aime le café le soir.", false, 'B2', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf le soir, même le matin.", "J'aime le café à midi.", true, 'B3', 'Tu aimes le café à midi ?');
  assertPair(PaulineContext, "J'évite toujours le café, même le matin, sauf le soir.", "J'aime le café à midi.", true, 'B4', 'Tu aimes le café à midi ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf le soir, même le matin.", "J'aime le café le matin.", true, 'B5', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café, sauf le soir, même le matin.", "J'aime le café le soir.", false, 'B6', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'évite toujours le café le soir, sauf le matin.", "J'aime le café le matin.", false, 'B7', 'Tu aimes le café le matin ?');
  assertPair(PaulineContext, "J'évite toujours le café le soir, sauf le matin.", "J'aime le café à midi.", true, 'B8', 'Tu aimes le café à midi ?');
  assertPair(PaulineContext, "Je n'évite pas toujours le café le soir.", "J'évite le café le soir.", false, 'B9', 'Tu évites le café le soir ?');
  assertPair(PaulineContext, "Je n'évite jamais le café le soir.", "J'évite le café le soir.", true, 'B10', 'Tu évites le café le soir ?');

  // Contrôle : "sauf le décaféiné" ne doit pas devenir une circonstance temporelle
  const saufObj = splitClauses("J'évite le café, sauf le décaféiné.");
  assert.deepEqual(saufObj[0].excludedScopes, []);
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-K - C. Anaphore « l’ » prudente et qualificatifs d’antécédent (C1 à C6)', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, "J'aime le café, le thé. Je l'évite le soir.", "J'aime le thé le soir.", false, 'C1', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'aime le café noir. Je l'évite le soir.", "J'aime le café noir le soir.", true, 'C2', 'Tu aimes le café noir le soir ?');
  assertPair(PaulineContext, "J'aime le café décaféiné. Je l'évite le soir.", "J'aime le café décaféiné le soir.", true, 'C3', 'Tu aimes le café décaféiné le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé. Je l'évite le soir.", "J'aime le thé le soir.", false, 'C4', 'Tu aimes le thé le soir ?');
  assertPair(PaulineContext, "J'aime le café. Je l'évite le soir.", "J'aime le café le soir.", true, 'C5', 'Tu aimes le café le soir ?');
  assertPair(PaulineContext, "J'aime le café et le thé, mais je l'évite le soir.", "J'aime le thé le soir.", false, 'C6', 'Tu aimes le thé le soir ?');

  // Contrôle de précision : le qualificatif de l'antécédent est préservé
  assertPair(PaulineContext, "J'aime le café noir. Je l'évite le soir.", "J'aime le café décaféiné le soir.", false, 'C2 contraste decaf', 'Tu aimes le café décaféiné ?');
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-K - D. Élimination des fuites lexicales dans qualifierStems (D1 à D6) et verrous', () => {
  const { PaulineContext, splitClauses, getStorageWrites } = createIsolatedContext();

  assertPair(PaulineContext, 'Je prends du café noir à la maison.', 'Je ne bois pas de café noir au parc.', true, 'D1', 'Tu bois du café noir ?');
  assertPair(PaulineContext, 'Je bois du café noir à la maison.', 'Je ne bois pas de café noir au parc.', true, 'D2', 'Tu bois du café noir ?');
  assertPair(PaulineContext, "J'adore le café avec des amis.", 'Je déteste le café seul.', true, 'D3', 'Tu aimes le café ?');
  assertPair(PaulineContext, 'Je prends du café décaféiné.', 'Je ne prends pas de café décaféiné.', true, 'D4', 'Tu prends du café décaféiné ?');
  assertPair(PaulineContext, 'Je consomme du thé vert.', 'Je ne consomme pas de thé vert.', true, 'D5', 'Tu consommes du thé vert ?');
  assertPair(PaulineContext, 'Je bois du café avec des amis.', 'Je ne bois pas de café avec des amis.', true, 'D6', 'Tu bois du café ?');

  // Vérification directe qu'aucun verbe/lieu/accompagnement ne fuit dans qualifierStems
  const q1 = splitClauses('Je prends du café noir à la maison.')[0].qualifiers;
  assert.deepEqual(q1.sort(), ['cafe', 'noir']);
  const q2 = splitClauses('Je consomme du thé vert au parc avec des amis.')[0].qualifiers;
  assert.deepEqual(q2.sort(), ['the', 'vert']);

  // Non-régression qualificatifs distincts
  assertPair(PaulineContext, 'Je bois du café noir le soir.', 'Je ne bois pas de café décaféiné le soir.', false, 'NR cafe noir vs decaf', 'Tu bois du café ?');
  assertPair(PaulineContext, "J'aime le thé vert.", 'Je déteste le thé noir.', false, 'NR the vert vs noir', 'Tu aimes le thé ?');

  // Verrous inchangés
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
