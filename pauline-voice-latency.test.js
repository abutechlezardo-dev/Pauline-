const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, extra = {}) {
  const windowObj = {};
  const ctx = vm.createContext({ window: windowObj, console, TextDecoder, TextEncoder, ...extra });
  vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), ctx, { filename: file });
  return windowObj;
}

test('seg0 borné à 44 caractères même si première phrase longue sans virgule', () => {
  const { PaulineSpeech } = load('pwa/pauline-speech.js');
  const text = "Je crois vraiment que notre petite balade de dimanche dernier au bord du canal était un moment absolument merveilleux. Ensuite nous sommes rentrés tranquillement à la maison.";
  const segs = PaulineSpeech.segmentExpressiveSpeech(text, 'neutre');
  assert.ok(segs[0].text.length >= 24 && segs[0].text.length <= 44, segs[0].text);
  assert.equal(segs.map((s) => s.text).join(' '), text);
});

test('clause stable du streaming déclenche avant fin de phrase', () => {
  const w = load('pwa/pauline-gemini-stream.js');
  const api = w.PaulineGeminiStream;
  assert.ok(api && typeof api.findFirstCompleteSentence === 'function');
  const res = api.findFirstCompleteSentence(
    "Ce matin, après avoir bu mon café sur le balcon, j'ai écouté",
    { isReplyComplete: false, emotionComplete: true, emotionValid: true }
  );
  assert.equal(res.ready, true);
  assert.equal(res.mode, 'early_clause');
  assert.equal(res.firstPhrase, 'Ce matin, après avoir bu mon café sur le balcon,');
});

test('spéculation jugée sur seg0, pas sur première phrase entière', () => {
  const app = fs.readFileSync(path.join(__dirname, 'pwa/app.js'), 'utf8');
  assert.match(app, /SPECULATIVE_SEG0_MAX_CHARS = 44/);
  assert.doesNotMatch(app, /normalizedFirst\.length > SPECULATIVE_SEG0_MAX_CHARS/);
  assert.match(app, /seg0\.text\.length > SPECULATIVE_SEG0_MAX_CHARS/);
});

test('timer final long réduit à 750 ms, hésitation inchangée', () => {
  const src = fs.readFileSync(path.join(__dirname, 'pwa/pauline-voice-mode.js'), 'utf8');
  assert.match(src, /delayMs: 750, isFinal: true, category: 'final long'/);
  assert.match(src, /delayMs: 2250/);
});
