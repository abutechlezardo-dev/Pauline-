'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = __dirname;
const app = fs.readFileSync(path.join(root, 'pwa/app.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'pwa/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'pwa/sw.js'), 'utf8');

// Troisième moteur explicite, sans devenir le défaut.
assert.match(index, /<option value="kitten">Kitten locale \(Amélie/);
assert.match(app, /voiceEngine: 'browser'/);
assert.doesNotMatch(app, /voiceEngine: 'kitten'/);

// Persistance acceptée et choix Kitten non écrasé par la restauration Piper.
assert.match(app, /state\.settings\.voiceEngine !== 'kitten'/);
assert.match(app, /\['browser', 'piper', 'kitten'\]\.includes\(state\.settings\.voiceEngine\)/);
assert.match(app, /if \(state\.settings\.voiceEngine === 'kitten'\) return false;/);

// Worker séparé et initialisation paresseuse.
assert.match(app, /const KITTEN_WORKER_URL = '\.\/tts-bench-worker\.js';/);
assert.match(app, /async function ensureKittenWorkerReady\(\)/);
assert.match(app, /callKittenWorker\('init', \{\}, \{ timeoutMs: 30000 \}\)/);
assert.match(app, /callKittenWorker\(\s*'synthesizeText'/);
assert.match(app, /const KITTEN_LOOKAHEAD_SEGMENTS = 2;/);

// Repli seulement avant le premier chunk planifié.
assert.match(app, /let playedAnyChunk = false;/);
assert.match(app, /playedAnyChunk = true;/);
assert.match(app, /if \(!playedAnyChunk\) \{\s*await fallbackBeforeFirstSound\(err\);/);
assert.match(app, /state\.piper\.status === 'ready'[\s\S]*await speakWithPiper\(cleanText, runId, options\)/);
assert.match(app, /await speakWithBrowserSynthesis\(cleanText, runId, options\)/);
assert.match(app, /kitten_error_mid_playback/);

// Interruption et visèmes dégradés proprement.
assert.match(app, /cancelKittenWorkerRun\(cancelledRunId\);/);
assert.match(app, /scheduleVoiceVisemeChunk\(/);
assert.match(app, /Les visèmes ne doivent jamais bloquer l’audio Kitten\./);

// Le worker Kitten est précaché avec le shell, sans changer le nom du cache.
assert.match(sw, /'\.\/tts-bench-worker\.js',/);
assert.match(sw, /const CACHE_NAME = 'pauline-pwa-v70';/);

// Aucun fichier Piper, avatar ou Gemini n’est modifié par ce diff.
// (pauline-context.js peut évoluer pour l’initiative conversationnelle.)
const changed = execFileSync('git', ['diff', '--name-only'], {
  cwd: root,
  encoding: 'utf8',
})
  .split(/\r?\n/)
  .filter(Boolean);
const forbidden = new Set([
  'pwa/piper-worker.js',
  'pwa/pauline-avatar.js',
  'pwa/pauline-avatar-view.js',
  'pwa/pauline-avatar-visemes.js',
  'pwa/pauline-gemini-stream.js',
]);
for (const file of changed) {
  assert.ok(!forbidden.has(file), `Fichier protégé modifié : ${file}`);
}

console.log('pauline-kitten-integration.test.js: OK');
