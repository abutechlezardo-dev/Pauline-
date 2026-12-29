const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadContext() {
  const windowObj = {};
  const ctx = vm.createContext({ window: windowObj, Intl, Date, Math, Number, String, Array, Object, Set, Map, JSON, RegExp, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'pwa/pauline-context.js'), 'utf8'), ctx);
  return windowObj.PaulineContext;
}
function loadSpeech() {
  const windowObj = {};
  const ctx = vm.createContext({ window: windowObj, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'pwa/pauline-speech.js'), 'utf8'), ctx);
  return windowObj.PaulineSpeech;
}
function syntheticEvents(now) {
  const statuses = ['in_progress', 'partial', 'planned', 'intention', 'cancelled', 'postponed', 'done'];
  return Array.from({ length: 80 }, (_, i) => ({
    id: i,
    title: 'Projet synthétique numéro ' + i + ' avec un titre volontairement long',
    status: statuses[i % statuses.length],
    details: 'détail '.repeat(30),
    lastConfirmedNote: 'note '.repeat(20),
    outcome: 'bilan '.repeat(20),
    people: ['Personne A', 'Personne B'],
    createdAt: now - i * 86400000,
    updatedAt: now - i * 3600000,
    lastConfirmedAt: now - i * 3600000,
    scheduledDate: '2026-12-30',
    scheduledTime: '10:00',
    steps: Array.from({ length: 8 }, (_, j) => ({
      label: 'Étape ' + j + ' du projet ' + i,
      status: j < 2 ? 'done' : j === 2 ? 'in_progress' : 'pending',
    })),
  }));
}

test('events vocal compact plafonne le bloc et garde un événement pertinent ancien', () => {
  const pc = loadContext();
  const now = Date.parse('2026-12-28T22:45:00+01:00');
  const events = syntheticEvents(now);
  const full = pc.formatEventsForPrompt(events, new Date(now), []);
  const compact = pc.formatEventsForPrompt(
    events,
    new Date(now),
    [{ sender: 'user', text: 'On parle du projet synthétique numéro 79 ?' }],
    { compactVoice: true, userMessage: 'On parle du projet synthétique numéro 79 ?' }
  );
  assert.ok(full.length > 15000, full.length);
  assert.ok(compact.length <= 6700, compact.length);
  assert.match(compact, /numéro 79/);
  assert.match(compact, /conservé\(s\) en mémoire locale/);
});

test('payload vocal compact réduit le system sans toucher au mode écrit', () => {
  const pc = loadContext();
  const now = Date.parse('2026-12-28T22:45:00+01:00');
  const base = { userMessage: 'Bonjour', messages: [], memories: [], events: syntheticEvents(now), weather: null, paulineLife: null, now: new Date(now) };
  const compact = pc.buildPaulineGeminiPayload({ ...base, voiceMode: true, compactVoiceContext: true });
  const fullVoice = pc.buildPaulineGeminiPayload({ ...base, voiceMode: true, compactVoiceContext: false });
  const written = pc.buildPaulineGeminiPayload({ ...base, voiceMode: false, compactVoiceContext: true });
  const writtenFull = pc.buildPaulineGeminiPayload({ ...base, voiceMode: false, compactVoiceContext: false });
  assert.ok(fullVoice.systemInstruction.length - compact.systemInstruction.length > 8000);
  assert.equal(written.systemInstruction.length, writtenFull.systemInstruction.length);
});

test('opener ellipsis court rempli et seg1 borné à 64', () => {
  const speech = loadSpeech();
  const segs = speech.segmentExpressiveSpeech(
    'Oh... je ne sais pas trop comment te dire ça, mais je pensais à toi toute la journée entière et ça me faisait sourire.',
    'tendresse'
  );
  assert.ok(segs[0].text.length >= 20, segs.map((s) => s.text).join(' | '));
  assert.ok(segs[1].text.length <= 64, segs.map((s) => s.text).join(' | '));
});

test('spéculation réponse complète autorisée et raisons seg0 détaillées', () => {
  const app = fs.readFileSync(path.join(__dirname, 'pwa/app.js'), 'utf8');
  assert.doesNotMatch(app, /reason: 'reply_already_complete'/);
  assert.match(app, /reason: 'seg0_too_short'/);
  assert.match(app, /reason: 'seg0_missing_scales'/);
  assert.match(app, /compactVoiceContext: state\.settings\.compactVoiceContext !== false/);
  assert.match(fs.readFileSync(path.join(__dirname, 'pwa/sw.js'), 'utf8'), /pauline-pwa-v65/);
});
