'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const I = require('./pwa/pauline-initiative.js');
const Backup = require('./pwa/pauline-backup.js');

const NOW = Date.UTC(2026, 11, 29, 19, 0, 0); // 20 h Paris
let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}
function thread(over = {}) {
  return {
    id: 'q1',
    type: 'question_en_attente',
    title: 'Son niveau 10 sur Skyrim',
    promptHint: 'Lui demander s’il a enfin rapporté la griffe d’or au marchand.',
    priority: 70,
    createdAtMs: NOW - 3600000,
    updatedAtMs: NOW - 3600000,
    expiresAtMs: NOW + 7 * 24 * 3600000,
    ...over,
  };
}
function ctx(over = {}) {
  return {
    settings: { initiativeEnabled: true, initiativeLevel: 'doux', initiativeSilenceSec: 35 },
    state: { threads: [thread()], journal: [], motifHistory: [], unansweredInitiatives: 0 },
    nowMs: NOW,
    localHour: 20,
    voiceCallActive: true,
    documentHidden: false,
    userIsSpeaking: false,
    hasBufferedTranscript: false,
    isSpeaking: false,
    isSending: false,
    turnInFlight: false,
    ttsInFlight: false,
    micMuted: false,
    online: true,
    hasApiKey: true,
    availability: 'available',
    lastActivityAtMs: NOW - 40000,
    nextAttemptAtMs: NOW - 1000,
    ...over,
  };
}

test('défauts doux, 35 s, plafond 2', () => {
  const s = I.normalizeSettings({});
  assert.strictEqual(s.enabled, true);
  assert.strictEqual(s.level, 'doux');
  assert.strictEqual(s.voiceSilenceMs, 35000);
  assert.strictEqual(s.maxPerDay, 2);
  assert.strictEqual(I.normalizeSettings({ initiativeSilenceSec: 5 }).voiceSilenceMs, 20000);
  assert.strictEqual(I.normalizeSettings({ initiativeSilenceSec: 500 }).voiceSilenceMs, 90000);
});

test('relance après silence avec vrai sujet', () => {
  const d = I.decideInitiative(ctx());
  assert.strictEqual(d.shouldInitiate, true);
  assert.strictEqual(d.thread.type, 'question_en_attente');
  const instruction = I.buildInitiativeInstruction(d, ['cocooning_soir']);
  assert.match(instruction, /question de suivi/);
  assert.match(instruction, /Pas de plaid/);
  assert.doesNotMatch(instruction, /tu es là \? »\s*$/);
});

test('silence trop court et jitter', () => {
  assert.strictEqual(I.decideInitiative(ctx({ lastActivityAtMs: NOW - 20000 })).reason, 'silence_too_short');
  assert.strictEqual(I.decideInitiative(ctx({ nextAttemptAtMs: NOW + 5000 })).reason, 'waiting_jitter');
  const next = I.computeNextAttemptAtMs(NOW, { initiativeSilenceSec: 35 }, 0.5);
  assert.strictEqual(next, NOW + 40000); // 35 s + 5 s de jitter doux
  assert.ok(I.computeNextAttemptAtMs(NOW, { initiativeSilenceSec: 35 }, 0.999) <= NOW + 45000);
});

test('jamais si occupée, cachée, nuit, micro coupé', () => {
  assert.strictEqual(I.decideInitiative(ctx({ userIsSpeaking: true })).reason, 'user_speaking');
  assert.strictEqual(I.decideInitiative(ctx({ hasBufferedTranscript: true })).reason, 'user_speaking');
  assert.strictEqual(I.decideInitiative(ctx({ isSpeaking: true })).reason, 'pauline_speaking');
  assert.strictEqual(I.decideInitiative(ctx({ turnInFlight: true })).reason, 'turn_in_flight');
  assert.strictEqual(I.decideInitiative(ctx({ documentHidden: true })).reason, 'app_hidden');
  assert.strictEqual(I.decideInitiative(ctx({ micMuted: true })).reason, 'mic_muted');
  assert.strictEqual(I.decideInitiative(ctx({ localHour: 2 })).reason, 'quiet_hours');
  assert.strictEqual(I.decideInitiative(ctx({ availability: 'busy' })).reason, 'pauline_busy');
  assert.strictEqual(I.decideInitiative(ctx({ availability: 'sleeping' })).reason, 'pauline_sleeping');
  assert.strictEqual(I.decideInitiative(ctx({ voiceCallActive: false })).reason, 'voice_call_inactive');
});

test('cooldown, plafond quotidien, sans réponse', () => {
  const journal = [
    { atMs: NOW - 3600000, threadId: 'a', type: 'curiosite', topicKey: 'x', angle: 'curiosite', motifs: [], outcome: 'sent' },
    { atMs: NOW - 5 * 3600000, threadId: 'b', type: 'opinion', topicKey: 'y', angle: 'opinion', motifs: [], outcome: 'sent' },
  ];
  assert.strictEqual(
    I.decideInitiative(ctx({ state: { threads: [thread()], journal, lastInitiativeAtMs: NOW - 3600000 } })).reason,
    'cooldown'
  );
  assert.strictEqual(
    I.decideInitiative(ctx({ state: { threads: [thread()], journal, lastInitiativeAtMs: NOW - 5 * 3600000 } })).reason,
    'daily_cap'
  );
  assert.strictEqual(
    I.decideInitiative(ctx({ state: { threads: [thread()], journal: [], unansweredInitiatives: 2 } })).reason,
    'too_many_unanswered'
  );
  assert.strictEqual(
    I.decideInitiative(ctx({ state: { threads: [thread()], journal: [], unansweredInitiatives: 1 } })).reason,
    'unanswered_backoff'
  );
  // Après recul suffisant (35 s × 3), une deuxième relance reste possible.
  assert.strictEqual(
    I.decideInitiative(ctx({
      state: { threads: [thread()], journal: [], unansweredInitiatives: 1 },
      lastActivityAtMs: NOW - 120000,
    })).shouldInitiate,
    true
  );
});

test('anti plaid infusion jazz : détection et validation', () => {
  assert.deepStrictEqual(I.detectMotifs('Sous mon plaid avec une infusion et du jazz'), ['cocooning_soir']);
  assert.deepStrictEqual(I.detectMotifs('Canapé, roman et thé vert'), ['cocooning_soir']);
  assert.strictEqual(I.validateInitiativeReply('Je suis sous mon plaid, infusion et jazz.', []).ok, false);
  assert.strictEqual(I.validateInitiativeReply('Je suis sous mon plaid.', []).ok, false);
  assert.strictEqual(I.validateInitiativeReply('Tu es là ?', []).ok, false);
  assert.strictEqual(I.validateInitiativeReply('Alors, ce niveau 10, tu l’as eu ou pas ?', []).ok, true);
  const history = [{ motif: 'cocooning_soir', atMs: NOW - 24 * 3600000 }];
  assert.deepStrictEqual(I.repeatedMotifsForText('Petite tisane tranquille', history, NOW), ['cocooning_soir']);
  assert.deepStrictEqual(
    I.repeatedMotifsForText('Petite tisane tranquille', [{ motif: 'cocooning_soir', atMs: NOW - 8 * 24 * 3600000 }], NOW),
    []
  );
});

test('fil décor répété bloqué, conversation prioritaire', () => {
  const decor = thread({
    id: 'life1',
    type: 'vie_de_pauline',
    title: 'Soirée plaid infusion jazz',
    promptHint: 'Raconter son plaid, son infusion et son jazz.',
    priority: 95,
    novel: true,
  });
  const onlyDecor = I.decideInitiative(ctx({
    state: {
      threads: [decor],
      journal: [],
      motifHistory: [{ motif: 'cocooning_soir', atMs: NOW - 3600000 }],
    },
  }));
  assert.strictEqual(onlyDecor.shouldInitiate, false);
  assert.strictEqual(onlyDecor.reason, 'only_repeated_motifs');

  const mixed = I.decideInitiative(ctx({
    state: { threads: [decor, thread({ priority: 45 })], journal: [], motifHistory: [] },
  }));
  assert.strictEqual(mixed.shouldInitiate, true);
  assert.strictEqual(mixed.thread.type, 'question_en_attente');

  const notNovel = I.decideInitiative(ctx({
    state: { threads: [thread({ id: 'life2', type: 'vie_de_pauline', title: 'Sa journée', promptHint: 'Raconter sa journée en détail.', novel: false })], journal: [] },
  }));
  assert.strictEqual(notNovel.shouldInitiate, false);
});

test('diversité sujets et angles', () => {
  const journal = [{
    atMs: NOW - 3600000,
    threadId: 'old',
    type: 'question_en_attente',
    topicKey: I.sanitizeThread(thread(), NOW).topicKey,
    angle: 'question_en_attente',
    motifs: [],
    outcome: 'sent',
  }];
  const other = thread({
    id: 'jeu1',
    type: 'jeu_defi',
    title: 'Petit défi musique métal',
    promptHint: 'Lui proposer un mini jeu sur ses groupes préférés.',
    priority: 55,
    angle: 'jeu_musique',
  });
  const d = I.decideInitiative(ctx({
    settings: { initiativeEnabled: true, initiativeLevel: 'vif', initiativeSilenceSec: 35 },
    state: { threads: [thread({ priority: 80 }), other], journal, lastInitiativeAtMs: NOW - 2 * 3600000 },
  }));
  assert.strictEqual(d.shouldInitiate, true);
  assert.strictEqual(d.thread.id, 'jeu1');
});

test('fils depuis événements et vie nouvelle seulement', () => {
  const events = I.deriveThreadsFromEvents([
    { id: 'e1', title: 'Rapport de la griffe d’or', status: 'in_progress', steps: [{ label: 'Atteindre niveau 10', status: 'pending' }, { label: 'Aller à Rivebois', status: 'pending' }], createdAt: NOW - 86400000 },
    { id: 'e2', title: 'Vieux truc fini', status: 'done', steps: [] },
  ], NOW);
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].type, 'projet_commun');

  const life = I.deriveThreadsFromLife({
    lifeLog: [
      { id: 'l1', label: 'Soirée plaid et infusion', atMs: NOW - 3600000, highlight: true },
      { id: 'l2', label: 'Rencontre imprévue au marché', atMs: NOW - 3600000, highlight: true },
      { id: 'l3', label: 'Journée ordinaire', atMs: NOW - 3600000, highlight: false },
    ],
  }, NOW, []);
  assert.strictEqual(life.length, 1);
  assert.strictEqual(life[0].novel, true);
});

test('sujets de secours conversationnels sans décor', () => {
  const evergreen = I.deriveEvergreenThreads(NOW);
  assert.strictEqual(evergreen.length, 6);
  assert.ok(evergreen.every((t) => t.type !== 'vie_de_pauline'));
  assert.ok(evergreen.every((t) => I.detectMotifs(t.title + ' ' + t.promptHint).length === 0));
  const d = I.decideInitiative(ctx({ state: { threads: [], journal: [] }, derivedThreads: evergreen }));
  assert.strictEqual(d.shouldInitiate, true);
});

test('extraction openThreads validée, décor rejeté', () => {
  const out = I.sanitizeExtractedOpenThreads([
    { type: 'curiosite', title: 'Son avis sur les univers imbriqués', promptHint: 'Lui demander ce qui le convainc le plus dans cette idée.' },
    { type: 'curiosite', title: 'Soirée plaid infusion', promptHint: 'Raconter son plaid et son infusion du soir tranquillement.' },
    { type: 'vie_de_pauline', title: 'Sa soirée', promptHint: 'Raconter sa soirée en détail sans sujet de conversation.' },
  ], NOW);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].type, 'curiosite');
});

test('journal, sans réponse puis réponse utilisateur', () => {
  const decision = I.decideInitiative(ctx());
  let state = I.recordInitiativeSent(ctx().state, decision, 'Alors, ce niveau 10 ?', NOW);
  assert.strictEqual(state.journal.length, 1);
  assert.strictEqual(state.unansweredInitiatives, 1);
  assert.strictEqual(state.threads[0].useCount, 1);
  state = I.recordUserReply(state, NOW + 60000);
  assert.strictEqual(state.unansweredInitiatives, 0);
  assert.strictEqual(state.journal[0].answered, true);
});

test('sauvegarde initiative + ancienne sauvegarde compatible', () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  for (const key of Object.values(Backup.KNOWN_STORAGE_KEYS)) storage.setItem(key, JSON.stringify(key.includes('messages') || key.includes('memories') || key.includes('events') ? [] : key.includes('last_exchange') ? NOW : {}));
  storage.setItem(Backup.KNOWN_STORAGE_KEYS.initiative, JSON.stringify({ version: 1, threads: [], journal: [] }));
  const payload = Backup.buildBackupPayload({ storage, now: NOW });
  assert.ok(payload.keys[Backup.KNOWN_STORAGE_KEYS.initiative]);
  assert.strictEqual(Backup.validateBackupPayload(payload).ok, true);

  const oldPayload = JSON.parse(JSON.stringify(payload));
  delete oldPayload.keys[Backup.KNOWN_STORAGE_KEYS.initiative];
  delete oldPayload.keyPresence[Backup.KNOWN_STORAGE_KEYS.initiative];
  assert.strictEqual(Backup.validateBackupPayload(oldPayload).ok, true);
  const before = storage.getItem(Backup.KNOWN_STORAGE_KEYS.initiative);
  assert.strictEqual(Backup.restoreBackupToStorage(storage, oldPayload).ok, true);
  assert.strictEqual(storage.getItem(Backup.KNOWN_STORAGE_KEYS.initiative), before);
});

test('branchements app, réglages, cache v66', () => {
  const app = fs.readFileSync(path.join(__dirname, 'pwa/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, 'pwa/index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, 'pwa/sw.js'), 'utf8');
  const voice = fs.readFileSync(path.join(__dirname, 'pwa/pauline-voice-mode.js'), 'utf8');
  const context = fs.readFileSync(path.join(__dirname, 'pwa/pauline-context.js'), 'utf8');
  assert.match(app, /initiativeSilenceSec: 35/);
  assert.match(app, /checkVoiceInitiative/);
  assert.match(app, /validateInitiativeReply/);
  assert.match(index, /id="initiative-toggle"/);
  assert.match(index, /id="initiative-silence-range"[\s\S]*?min="20"[\s\S]*?max="90"[\s\S]*?value="35"/);
  assert.match(index, /pauline-initiative\.js/);
  assert.match(sw, /pauline-pwa-v69/);
  assert.match(sw, /pauline-initiative\.js/);
  assert.match(voice, /dispatchInitiativeTurn/);
  assert.match(context, /"openThreads"/);
  assert.match(context, /motifs usés/);
});

console.log(`\n${passed} tests initiative OK`);
