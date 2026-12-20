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

function assertCrossConsistent(PaulineContext, textA, textB, expected, label, opts = {}) {
  const oldDays = opts.oldDays !== undefined ? opts.oldDays : 140;
  const newDays = opts.newDays !== undefined ? opts.newDays : 90;
  const mA = makeMemory('ma-' + oldDays, opts.titleA || 'Souvenir A', textA, oldDays);
  const mB = makeMemory('mb-' + newDays, opts.titleB || 'Souvenir B', textB, newDays);
  const capA = makeCapsule('cap-a', [mA], textA, { places: opts.placesA || [] });
  const capB = makeCapsule('cap-b', [mB], textB, { places: opts.placesB || [] });

  // 1) Capsule ancienne vs capsule récente (les deux ordres)
  const capAB = PaulineContext.hasContradictionBetweenCapsules(capA, capB);
  const capBA = PaulineContext.hasContradictionBetweenCapsules(capB, capA);
  assert.equal(capAB, expected, '[cap A→B] ' + label);
  assert.equal(capBA, expected, '[cap B→A] ' + label);

  // 2) Capsule ancienne vs souvenir récent via selectSupportingCapsulesForContext
  //    Si contradiction attendue : capA doit être rejetée même quand la requête cible directement son sujet.
  //    Si compatible attendu : capA doit rester sélectionnable.
  const query = opts.query || textA;
  const selected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: query,
    capsules: [capA],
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

test('Phase 8B-2B-E - 1. Changements de situation, déménagements et intentions prospectives', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Lyon -> Bordeaux (contradiction)
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'A déménagé à Bordeaux.',
    true,
    'Lyon → déménagé à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );

  // Bordeaux -> Lyon (contradiction)
  assertCrossConsistent(
    PaulineContext,
    'Habite à Bordeaux.',
    'A déménagé à Lyon.',
    true,
    'Bordeaux → déménagé à Lyon',
    { query: 'Tu habites à Bordeaux ?' }
  );

  // Projet / intention (compatible, pas un changement réalisé)
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'Envisage de déménager à Bordeaux.',
    false,
    'Habite à Lyon / envisage de déménager à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'Souhaite déménager à Bordeaux un jour.',
    false,
    'Habite à Lyon / souhaite déménager à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'Pense à déménager à Bordeaux peut-être.',
    false,
    'Habite à Lyon / pense à déménager à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );

  // A déménagé de Lyon à Bordeaux (destination uniquement -> contradiction)
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'A déménagé de Lyon à Bordeaux.',
    true,
    'Habite à Lyon / a déménagé de Lyon à Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );

  // A déménagé près de Lyon (même ville -> compatible)
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'A déménagé près de Lyon.',
    false,
    'Habite à Lyon / a déménagé près de Lyon',
    { query: 'Tu habites à Lyon ?' }
  );

  // Travail boulangerie -> désormais cantine (contradiction)
  assertCrossConsistent(
    PaulineContext,
    'Travaille à la boulangerie.',
    'Travaille désormais à la cantine.',
    true,
    'Travaille à la boulangerie / travaille désormais à la cantine',
    { query: 'Tu travailles à la boulangerie ?' }
  );

  assert.equal(getStorageWrites(), 0);
});

test('Phase 8B-2B-E - 2. Cohérence stricte négation par proposition (capsules vs souvenirs récents)', () => {
  const { PaulineContext } = createIsolatedContext();

  assertCrossConsistent(
    PaulineContext,
    'Joue de la guitare folk le soir.',
    'Joue de la guitare folk mais pas de guitare électrique.',
    false,
    'Guitare folk vs guitare folk mais pas électrique',
    { query: 'Tu joues de la guitare folk ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon, ne boit pas de café.',
    'Vit à Lyon près du parc.',
    false,
    'Habite à Lyon, ne boit pas de café vs Vit à Lyon près du parc',
    { placesA: ['Lyon'], placesB: ['Lyon'], query: 'Tu habites à Lyon ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Boit du café.',
    'Ne boit plus de café.',
    true,
    'Boit du café vs Ne boit plus de café',
    { query: 'Tu bois du café ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Aime le jazz.',
    'Déteste le jazz.',
    true,
    'Aime le jazz vs Déteste le jazz',
    { query: 'Tu aimes le jazz ?' }
  );
});

test('Phase 8B-2B-E - 3. Découpage intelligent sur « et », double négation et connecteurs', () => {
  const { PaulineContext } = createIsolatedContext();

  assertCrossConsistent(
    PaulineContext,
    'Pratique le tennis.',
    'Joue au tennis et a arrêté le ski.',
    false,
    'Tennis compatible avec arrêt du ski',
    { query: 'Tu pratiques le tennis ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Pratique le tennis.',
    'Joue au tennis et a arrêté le tennis.',
    true,
    'Tennis contredit par arrêt du tennis',
    { query: 'Tu pratiques le tennis ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Aime le jazz.',
    'Ne déteste pas le jazz.',
    false,
    'Double négation : ne déteste pas le jazz compatible avec aime le jazz',
    { query: 'Tu aimes le jazz ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Aime le jazz.',
    "N'aime pas le jazz.",
    true,
    'N’aime pas le jazz contredit aime le jazz',
    { query: 'Tu aimes le jazz ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Joue de la guitare folk.',
    'Ne joue pas de guitare électrique mais joue de la guitare folk.',
    false,
    'Négation guitare électrique mais positive folk compatible avec folk',
    { query: 'Tu joues de la guitare folk ?' }
  );

  // Double négation contre affirmation négative dure -> contradiction
  assertCrossConsistent(
    PaulineContext,
    'Déteste le jazz.',
    'Ne déteste pas le jazz.',
    true,
    'Déteste le jazz contredit ne déteste pas le jazz',
    { query: 'Tu détestes le jazz ?' }
  );
});

test('Phase 8B-2B-E - 4. Préférences compatibles et préférences exclusives explicites', () => {
  const { PaulineContext } = createIsolatedContext();

  assertCrossConsistent(
    PaulineContext,
    'Préfère le thé au citron.',
    'Préfère le thé chaud.',
    false,
    'Préfère le thé au citron / Préfère le thé chaud (compatible)',
    { query: 'Tu préfères le thé au citron ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Préfère le thé.',
    'Préfère le café plutôt que le thé.',
    true,
    'Préfère le thé / Préfère le café plutôt que le thé (exclusion explicite)',
    { query: 'Tu préfères le thé ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Préfère le thé vert.',
    'Préfère le café au lieu du thé.',
    true,
    'Préfère le thé vert / Préfère le café au lieu du thé (exclusion explicite)',
    { query: 'Tu préfères le thé vert ?' }
  );
});

test('Phase 8B-2B-E - 5. Noms géographiques composés (traits d’union, accents et non-collision)', () => {
  const { PaulineContext } = createIsolatedContext();

  assertCrossConsistent(
    PaulineContext,
    'Habite à Saint-Denis.',
    'Habite à Saint-Malo.',
    true,
    'Saint-Denis vs Saint-Malo (jamais confondus)',
    { query: 'Tu habites à Saint-Denis ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Habite à Saint-Pierre-des-Corps.',
    'Vit à Saint-Pierre-des-Corps près de la gare.',
    false,
    'Saint-Pierre-des-Corps compatible',
    { query: 'Tu habites à Saint-Pierre-des-Corps ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Habite à Saint-Pierre-des-Corps.',
    'A déménagé à Aix-en-Provence.',
    true,
    'Saint-Pierre-des-Corps vs déménagé à Aix-en-Provence',
    { query: 'Tu habites à Saint-Pierre-des-Corps ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Habite à Aix-en-Provence.',
    'Vit à Aix-en-Provence en centre-ville.',
    false,
    'Aix-en-Provence compatible',
    { query: 'Tu habites à Aix-en-Provence ?' }
  );

  assertCrossConsistent(
    PaulineContext,
    'Habite à Saint-Denis.',
    'A déménagé de Saint-Denis à Saint-Malo.',
    true,
    'Déménagement composé de Saint-Denis à Saint-Malo',
    { query: 'Tu habites à Saint-Denis ?' }
  );
});

test('Phase 8B-2B-E - 6. Absence de confusion entre le verbe « marche » et le lieu « marché »', () => {
  const { PaulineContext } = createIsolatedContext();

  // « Travaille et marche vers la boulangerie » vs « Travaille dans une boulangerie » -> compatible
  assertCrossConsistent(
    PaulineContext,
    'Travaille et marche vers la boulangerie.',
    'Travaille dans une boulangerie.',
    false,
    'Verbe marche + boulangerie compatible avec boulangerie',
    { query: 'Tu travailles à la boulangerie ?' }
  );

  // « Travaille et marche vers la boulangerie » vs « Travaille au marché » -> contradiction (boulangerie vs marché)
  assertCrossConsistent(
    PaulineContext,
    'Travaille et marche vers la boulangerie.',
    'Travaille au marché.',
    true,
    'Boulangerie vs marché (lieux de travail distincts)',
    { query: 'Tu travailles à la boulangerie ?' }
  );

  // « Marche tous les matins » ne doit jamais entrer en conflit avec « Travaille au marché »
  assertCrossConsistent(
    PaulineContext,
    'Marche tous les matins.',
    'Travaille au marché.',
    false,
    'Marche tous les matins vs travaille au marché',
    { query: 'Tu marches tous les matins ?' }
  );

  // « Fait ses courses au marché couvert » compatible avec « Travaille dans une boulangerie »
  assertCrossConsistent(
    PaulineContext,
    'Fait ses courses au marché couvert.',
    'Travaille dans une boulangerie.',
    false,
    'Courses au marché couvert vs travail boulangerie',
    { query: 'Tu vas au marché couvert ?' }
  );
});

test('Phase 8B-2B-E - 7. Matrice croisée : périodes identiques/successives, ambiguïtés, non-régression et verrous', () => {
  const { PaulineContext, getStorageWrites } = createIsolatedContext();

  // Périodes identiques contradictoires -> rejet prudent des deux dans les deux ordres
  const mL = makeMemory('mx-l', 'Ville', 'Habite à Saint-Denis.', 120);
  const mM = makeMemory('mx-m', 'Ville', 'Habite à Saint-Malo.', 120);
  const cL = makeCapsule('cx-sd', [mL], 'Habite à Saint-Denis.');
  const cM = makeCapsule('cx-sm', [mM], 'Habite à Saint-Malo.');
  const ab = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où ?',
    capsules: [cL, cM],
    memories: [mL, mM],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  const ba = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où ?',
    capsules: [cM, cL],
    memories: [mL, mM],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(ab.length, 0);
  assert.equal(ba.length, 0);

  // Périodes successives : capsule récente gagne, ancienne rejetée
  const mOld = makeMemory('mx-old', 'Logement', 'Habite à Lyon.', 150);
  const mNew = makeMemory('mx-new', 'Déménagement', 'A déménagé à Bordeaux.', 95);
  const cOld = makeCapsule('cx-old', [mOld], 'Habite à Lyon.');
  const cNew = makeCapsule('cx-new', [mNew], 'A déménagé à Bordeaux.');
  const succ = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où ?',
    capsules: [cOld, cNew],
    memories: [mOld, mNew],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.deepEqual(Array.from(succ, (c) => c.id), ['cx-new']);

  // Cas ambigu (pas de remplacement explicite) -> ne pas inventer de contradiction
  assertCrossConsistent(
    PaulineContext,
    'Habite à Lyon.',
    'Aime visiter Bordeaux pendant les vacances.',
    false,
    'Ambigu : habite Lyon / aime visiter Bordeaux',
    { query: 'Tu habites à Lyon ?' }
  );

  // Non-régression prompt hors capsules (octet pour octet)
  const sampleMems = [makeMemory('mnr1', 'Loisir', 'Joue de la guitare folk le soir.', 120)];
  const capN = makeCapsule('cnr1', sampleMems, 'Joue de la guitare folk le soir.');
  const baseParams = {
    userMessage: 'Tu joues de la guitare ?',
    userName: 'Alex',
    messages: [{ sender: 'user', text: 'Salut' }],
    previousExchangeAt: BASE_NOW_MS - 3600000,
    memories: sampleMems,
    events: [],
    weather: null,
    memoryUsage: {},
    now: new Date(BASE_NOW_MS),
  };
  assert.equal(
    PaulineContext.buildPaulinePrompt(baseParams),
    PaulineContext.buildPaulinePrompt({ ...baseParams, memoryCapsules: [capN], useMemoryCapsules: false })
  );

  // Verrous globaux intacts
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
