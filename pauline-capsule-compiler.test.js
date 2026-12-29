'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Capsules = require('./pwa/pauline-capsules.js');
const Compiler = require('./pwa/pauline-capsule-compiler.js');
global.window = global;
require('./pwa/pauline-context.js');
const Context = global.PaulineContext;

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);
function memories(count, offsetDays = 40) {
  return Array.from({ length: count }, (_, i) => ({
    id: 'mem-' + String(i).padStart(3, '0'),
    title: 'Balade vélo numéro ' + i,
    detail: 'Daniel a fait une balade à vélo près du parc avec Léonard et a aimé le calme du matin.',
    source: 'auto',
    createdAt: NOW - (offsetDays + count - i) * 86400000,
  }));
}
function validOutput() {
  return JSON.stringify({
    summaryText: 'Daniel a fait plusieurs balades à vélo près du parc avec Léonard et a apprécié le calme du matin lors de ces sorties répétées.',
    facts: ['Balades à vélo près du parc avec Léonard.', 'Calme du matin apprécié.'],
    people: ['Léonard'],
    places: [],
    datedMarkers: [],
  });
}
function makeCompiler(overrides = {}) {
  const state = {
    memories: [...memories(20), ...memories(35, 1).map((m, i) => ({ ...m, id: 'recent-' + i }))],
    capsules: [],
    hasApiKey: true,
    online: true,
  };
  // Recent window protects first 35 in array order; put recent first like app.
  state.memories = [...state.memories.slice(20), ...state.memories.slice(0, 20)];
  const timers = [];
  const compiler = Compiler.createCapsuleCompiler({
    capsulesHelper: Capsules,
    isEnabled: () => true,
    isBusy: () => false,
    getState: () => state,
    callGemini: async () => validOutput(),
    saveCapsules: (next) => { state.capsules = next; return true; },
    now: () => NOW,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    ...overrides,
  });
  return { compiler, state, timers };
}

test('seuil Daniel : aucun lot sous 20 souvenirs éligibles, lot exact de 20 ensuite', () => {
  const recent = memories(35, 1).map((m, i) => ({ ...m, id: 'recent-' + i }));
  const under = [...recent, ...memories(19)];
  assert.equal(Compiler.selectNextBatch(under, [], { capsulesHelper: Capsules, nowMs: NOW }).ok, false);
  const exact = [...recent, ...memories(20)];
  const selected = Compiler.selectNextBatch(exact, [], { capsulesHelper: Capsules, nowMs: NOW });
  assert.equal(selected.ok, true);
  assert.equal(selected.batch.length, 20);
});

test('compilation crée et sauvegarde une capsule sans supprimer les originaux', async () => {
  const { compiler, state } = makeCompiler();
  const before = state.memories.length;
  const result = await compiler.runOnce();
  assert.equal(result.ok, true);
  assert.equal(state.capsules.length, 1);
  assert.equal(state.capsules[0].sourceMemoryIds.length, 20);
  assert.equal(state.memories.length, before);
});

test('pas de compilation pendant la voix / occupation', async () => {
  let calls = 0;
  const { compiler, timers } = makeCompiler({
    isBusy: () => true,
    callGemini: async () => { calls += 1; return validOutput(); },
  });
  const result = await compiler.runOnce();
  assert.equal(result.reason, 'busy');
  assert.equal(calls, 0);
  assert.equal(timers.at(-1).ms, Compiler.BUSY_RETRY_MS);
});

test('verrou anti-concurrence', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { compiler } = makeCompiler({ callGemini: async () => { await gate; return validOutput(); } });
  const first = compiler.runOnce();
  const second = await compiler.runOnce();
  assert.equal(second.reason, 'already_running');
  release();
  assert.equal((await first).ok, true);
});

test('rejet si nombre ou personne non sourcé, avec backoff', async () => {
  const bad = JSON.stringify({
    summaryText: 'Daniel a fait 99 balades à vélo près du parc avec Sophie et a apprécié le calme du matin lors de ces sorties répétées.',
    facts: ['Balades à vélo près du parc.'],
    people: ['Sophie'],
    places: [],
    datedMarkers: [],
  });
  const { compiler, state } = makeCompiler({ callGemini: async () => bad });
  const result = await compiler.runOnce();
  assert.equal(result.ok, false);
  assert.equal(state.capsules.length, 0);
  assert.ok(compiler.getNextAllowedAt() > NOW);
});

test('quota Gemini : backoff long, aucune capsule', async () => {
  const err = new Error('quota'); err.httpStatus = 429;
  const { compiler, state } = makeCompiler({ callGemini: async () => { throw err; } });
  const result = await compiler.runOnce();
  assert.equal(result.reason, 'quota');
  assert.equal(state.capsules.length, 0);
  assert.equal(compiler.getNextAllowedAt(), NOW + Compiler.QUOTA_BACKOFF_MS);
});

test('sélection contexte : les souvenirs capsulés sortent du scan individuel', () => {
  const old = memories(20);
  const recent = memories(5, 1).map((m, i) => ({ ...m, id: 'recent-' + i, title: 'Cuisine récente ' + i, detail: 'Daniel cuisine des pâtes.' }));
  const all = [...recent, ...old];
  const selected = Context.selectRelevantMemories(
    'balade vélo parc Léonard', [], all, {}, NOW,
    { excludeMemoryIds: new Set(old.map((m) => m.id)) }
  );
  assert.equal(selected.associative.some((m) => old.some((o) => o.id === m.id)), false);
  assert.equal(selected.recentGeneral.some((m) => old.some((o) => o.id === m.id)), false);
});

test('branchement app : activation, interrupteur, script et cache', () => {
  const app = fs.readFileSync('pwa/app.js', 'utf8');
  const html = fs.readFileSync('pwa/index.html', 'utf8');
  const sw = fs.readFileSync('pwa/sw.js', 'utf8');
  assert.match(app, /const USE_MEMORY_CAPSULES = true;/);
  assert.match(app, /compactionEnabled: true,/);
  assert.match(app, /scheduleCapsuleCompiler\(\)/);
  assert.match(html, /capsule-compiler-toggle/);
  assert.match(html, /pauline-capsule-compiler\.js/);
  assert.match(sw, /pauline-pwa-v66/);
  assert.match(sw, /pauline-capsule-compiler\.js/);
});
