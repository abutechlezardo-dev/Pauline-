const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const windowObj = {};
vm.runInContext(
  fs.readFileSync(path.join(__dirname, 'pwa', 'pauline-speech.js'), 'utf8'),
  vm.createContext({ window: windowObj, console }),
  { filename: 'pwa/pauline-speech.js' }
);
const S = windowObj.PaulineSpeech;
const n = S.normalizeFrenchForSpeech;

test('dictionnaire: nasales renforcées, texte source intact', () => {
  assert.equal(n('Beau bouquin.'), 'Beau bouquaine.');
  assert.equal(n('Des bouquins.'), 'Des bouquaines.');
  assert.equal(n('Je te plains.'), 'Je te plaine.');
  assert.equal(n('Il se plaint.'), 'Il se plaine.');
});

test('dictionnaire: ne touche ni bouquet/plais/plaid/plainte/coquin', () => {
  assert.equal(n('Beau bouquet, tu me plais, sous mon plaid.'), 'Beau bouquet, tu me plais, sous mon plaid.');
  assert.equal(n('Une plainte, ce coquin.'), 'Une plainte, ce coquin.');
});

test('dictionnaire: interrupteur off = avant exact', () => {
  assert.equal(n('Je te plains, beau bouquin.', { pronunciationFixes: false }), 'Je te plains, beau bouquin.');
});

test('dictionnaire: majuscule, noms propres et nombres préservés', () => {
  assert.equal(n('Bouquin de Daniel, 30 km/h.'), 'Bouquaine de Daniel, trente kilomètres par heure.');
});

test('diagnostic: règles appliquées sans contenu', () => {
  n('Je te plains, beau bouquin.');
  assert.equal(S.getLastPronunciationFixes().join(','), 'pron_bouquin,pron_plains');
  n('Rien à corriger ici.');
  assert.equal(S.getLastPronunciationFixes().length, 0);
});

test('structure extensible et phrases de test', () => {
  assert.ok(Array.isArray(S.PRONUNCIATION_DICTIONARY));
  for (const e of S.PRONUNCIATION_DICTIONARY) {
    assert.ok(e.id && e.word && e.spoken && e.ipaBefore && e.ipaAfter);
  }
  assert.ok(S.PRONUNCIATION_TEST_PHRASES.length >= 5);
});

test('branchement combiné initiative + prononciation, cache v66 unique', () => {
  const app = fs.readFileSync(path.join(__dirname, 'pwa', 'app.js'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, 'pwa', 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, 'pwa', 'sw.js'), 'utf8');
  assert.match(app, /pronunciationFixes: true/);
  assert.match(app, /pronunciationFixesToggle/);
  assert.match(index, /id="pronunciation-fixes-toggle"/);
  assert.match(index, /id="initiative-toggle"/);
  assert.match(sw, /const CACHE_NAME = 'pauline-pwa-v71';/);
  assert.doesNotMatch(sw, /pauline-pwa-v65/);
});
