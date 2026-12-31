const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = read('pwa/index.html');
const css = read('pwa/styles.css');
const app = read('pwa/app.js');
const sw = read('pwa/sw.js');
let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('ok -', name); };

t('cache v71', () => assert.match(sw, /const CACHE_NAME = 'pauline-pwa-v71';/));
t('hero rond présent, masqué par défaut', () => {
  assert.match(html, /id="rond-hero"/);
  assert.match(html, /id="rond-avatar-img"/);
  assert.match(html, /id="rond-emotion-chip"/);
  assert.match(css, /\.rond-hero \{ display: none; \}/);
  assert.match(css, /\.app-shell\.chat-ui-rond \.rond-hero \{/);
});
t('réglage récupérable, défaut activé', () => {
  assert.match(html, /id="round-chat-ui-toggle" type="checkbox" checked/);
  assert.match(app, /roundChatUi: true/);
  assert.match(app, /state\.settings\.roundChatUi !== false/);
  assert.match(app, /nextSettings\.roundChatUi =/);
  assert.match(app, /applyRoundChatUi\(\);\s*\n\s*renderMessages\(\);/);
});
t('fond photo et photos bulles masqués seulement en mode rond', () => {
  assert.match(css, /\.app-shell\.chat-ui-rond \.chat-wallpaper/);
  assert.match(css, /\.app-shell\.chat-ui-rond \.msg-bubble-bg/);
  assert.match(css, /\.chat-wallpaper \{\n  position: absolute;/); // ancien affichage intact
  assert.match(app, /msg-bubble msg-bubble-emotion/); // rendu ancien conservé
});
t('saumon remplacé par bordeaux en mode rond', () => {
  assert.match(css, /\.app-shell\.chat-ui-rond \.msg-row\.user \.msg-bubble \{\n  background: #6d2438;/);
});
t('émotion du rond suit dernier message Pauline', () => {
  assert.match(app, /function updateRondHero\(emotionOverride\)/);
  assert.match(app, /getPaulineEmotionPhoto\(emotionKey\)/);
  assert.match(app, /updateRondHero\(\);\n    els\.chatMessages\.innerHTML/);
});
t('vocal non touché par le CSS rond', () => {
  assert.doesNotMatch(css, /chat-ui-rond[^{]*voice-mode-overlay/);
  assert.match(html, /id="voice-mode-overlay"/);
});
t('pas de statut doublon header/rond', () => {
  assert.match(css, /\.rond-status \{ display: none; \}/);
  assert.doesNotMatch(app, /els\.rondStatus\.textContent = 'Pauline/);
});
t('placeholder court, une seule ligne', () => {
  assert.match(html, /placeholder="Écris à Pauline…"/);
  assert.match(app, /placeholder = 'Écris à Pauline…'/);
  assert.doesNotMatch(html + app, /Écris un message à Pauline/);
});
console.log(n + '/' + n + ' interface rond OK');
