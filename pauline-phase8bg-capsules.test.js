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
  assert.equal(
    selected.length,
    expected ? 0 : 1,
    '[cap vs newer mem] ' + label
  );
}

test('Phase 8B-2B-G - A & B. Cas initial et restrictions temporelles/circonstancielles compatibles', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  const compatibleCases = [
    ['Aime le café noir et évite le café le soir.', 'Aime le café noir.', 'Tu aimes le café noir ?'],
    ['Aime le café noir.', 'Aime le café noir et évite le café le soir.', 'Tu aimes le café noir ?'],
    ['Aime le café et évite le café le soir.', 'Aime le café.', 'Tu aimes le café ?'],
    ['Aime le thé et évite le thé avant de dormir.', 'Aime le thé.', 'Tu aimes le thé ?'],
    ['Aime courir et évite de courir après une blessure.', 'Aime courir.', 'Tu aimes courir ?'],
    ['Aime le chocolat et évite le chocolat le soir.', 'Aime le chocolat.', 'Tu aimes le chocolat ?'],
  ];
  for (const [a, b, q] of compatibleCases) {
    assertPair(PaulineContext, a, b, false, a + ' || ' + b, q);
  }
  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-G - C. Contradictions absolues et même contexte temporel préservés', () => {
  const { PaulineContext } = createIsolatedContext();

  const contradictionCases = [
    ['Aime le café.', "N'aime pas le café.", 'Tu aimes le café ?'],
    ['Aime le café.', 'Déteste le café.', 'Tu aimes le café ?'],
    ['Aime courir.', 'Évite toujours de courir.', 'Tu aimes courir ?'],
    ['Aime le café noir et déteste le café noir.', 'Aime le café noir.', 'Tu aimes le café noir ?'],
    // Contrôle négatif : même contexte temporel ("le soir" des deux côtés) -> contradiction réelle
    ['Boit du café le soir.', 'Évite le café le soir.', 'Tu bois du café le soir ?'],
  ];
  for (const [a, b, q] of contradictionCases) {
    assertPair(PaulineContext, a, b, true, a + ' || ' + b, q);
  }
});

test('Phase 8B-2B-G - D. Non-régression des propositions multiples', () => {
  const { PaulineContext } = createIsolatedContext();

  assertPair(PaulineContext, 'Aime courir et déteste courir.', 'Aime courir.', true, 'courir/deteste courir', 'Tu aimes courir ?');
  assertPair(PaulineContext, 'Aime le jazz et déteste le jazz.', 'Aime le jazz.', true, 'jazz/deteste jazz', 'Tu aimes le jazz ?');
  assertPair(PaulineContext, 'Aime courir et aime nager.', 'Aime courir.', false, 'courir/aime nager', 'Tu aimes courir ?');
  assertPair(PaulineContext, 'Aime la course et évite la foule.', 'Aime la course.', false, 'course/evite foule', 'Tu aimes la course ?');
});

test('Phase 8B-2B-G - E & F. Non-régression déménagements, villes composées, tri 6 permutations et verrous', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Intentions prospectives vs déménagement réel vs villes composées
  assertPair(PaulineContext, 'Habite à Lyon.', 'Aimerait bien déménager à Bordeaux.', false, 'intention aimerait bien', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Lyon.', 'A déménagé à Bordeaux.', true, 'demenagement reel', 'Tu habites à Lyon ?');
  assertPair(PaulineContext, 'Habite à Saint-Denis.', 'Habite à Saint-Malo.', true, 'Saint-Denis vs Saint-Malo', 'Tu habites à Saint-Denis ?');

  // 6 permutations de 3 capsules compatibles à égalité
  const m1 = makeMemory('m1', 'Guitare 1', 'Joue de la guitare classique.', 120);
  const m2 = makeMemory('m2', 'Guitare 2', 'Joue de la guitare folk.', 120);
  const m3 = makeMemory('m3', 'Guitare 3', 'Joue de la guitare acoustique.', 120);
  const c1 = makeCapsule('cap-01', [m1], 'Joue de la guitare classique.');
  const c2 = makeCapsule('cap-02', [m2], 'Joue de la guitare folk.');
  const c3 = makeCapsule('cap-03', [m3], 'Joue de la guitare acoustique.');
  const perms = [
    [c1, c2, c3],
    [c1, c3, c2],
    [c2, c1, c3],
    [c2, c3, c1],
    [c3, c1, c2],
    [c3, c2, c1],
  ];
  for (let i = 0; i < perms.length; i += 1) {
    const out = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu joues de la guitare ?',
      capsules: perms[i],
      memories: [m1, m2, m3],
      useMemoryCapsules: true,
      maxCapsules: 2,
      nowMs: BASE_NOW_MS,
    });
    assert.deepEqual(Array.from(out, (c) => c.id), ['cap-01', 'cap-02'], 'Perm #' + (i + 1));
  }

  // Paire contradictoire à égalité jamais conservée ensemble
  const ml = makeMemory('ml', 'Ville', 'Habite à Lyon.', 120);
  const mb = makeMemory('mb', 'Ville', 'Habite à Bordeaux.', 120);
  const cl = makeCapsule('cap-lyon', [ml], 'Habite à Lyon.');
  const cb = makeCapsule('cap-bdx', [mb], 'Habite à Bordeaux.');
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu habites où ?',
      capsules: [cl, cb],
      memories: [ml, mb],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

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
