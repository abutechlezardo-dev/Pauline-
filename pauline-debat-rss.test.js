'use strict';
// Débat vivant (position persistante) + actualités RSS gratuites.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const News = require('./pwa/pauline-news.js');

function loadCtx() {
  const src = fs.readFileSync(path.join(__dirname, 'pwa/pauline-context.js'), 'utf8');
  const windowObj = { PaulineNews: News };
  const sandbox = { window: windowObj, console, Intl, Date, Math, Set, Map, RegExp, Object, Array, String, Number, Boolean, Error, JSON, Promise, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'pwa/pauline-context.js' });
  return windowObj.PaulineContext;
}
function msg(pc, sender, text, ms) {
  return { id: sender + ms + text.length, sender, text, channel: 'sms', ...(sender === 'pauline' ? { emotion: 'joie' } : {}), ...(ms ? pc.buildMessageTimestampFields(ms) : {}) };
}
function sys(pc, messages, now, userMessage, extra = {}) {
  return pc.buildPaulineGeminiPayload({ userMessage, userName: 'Daniel', messages, memories: [], events: [], now, ...extra }).systemInstruction;
}

test('débat : opinion détectée, confidence/pratique exclues', () => {
  const pc = loadCtx();
  assert.equal(pc.detectDebateMessage('Je pense que la Ligue 1 est le meilleur championnat'), true);
  assert.equal(pc.detectDebateMessage("T'en penses quoi, toi ?"), true);
  assert.equal(pc.detectDebateMessage('Je suis triste et fatigué ce soir'), false);
  assert.equal(pc.detectDebateMessage('Je rentre de l’école, je suis crevé'), false);
});

test('débat : position tenue 2-3 échanges, pas d’accord automatique', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const messages = [
    msg(pc, 'daniel', 'Je trouve que le jazz moderne est nul', t - 600000),
    msg(pc, 'pauline', 'Je ne suis pas d’accord : le jazz moderne a des idées folles, par contre il faut choisir ses disques.', t - 540000),
  ];
  const state = pc.computeDebateState(messages, 'Non mais je te dis que c’est nul, point.', t);
  assert.equal(state.holdPosition, true);
  const s = sys(pc, messages, t, 'Non mais je te dis que c’est nul, point.');
  assert.match(s, /TA POSITION RÉCENTE À TENIR/);
  assert.match(s, /jamais d’accord automatiquement/);
  assert.match(s, /Concession partielle sans abandon/);
});

test('débat : concession et changement d’avis motivé reconnus, retour après pause', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const messages = [
    msg(pc, 'daniel', 'Je pense que l’OL doit recruter un numéro 9', t - 3 * 3600000),
    msg(pc, 'pauline', 'Là tu marques un point sur le réalisme, mais je maintiens qu’un milieu créatif changerait plus de choses.', t - 3 * 3600000 + 60000),
  ];
  const state = pc.computeDebateState(messages, 'Je pense toujours au numéro 9, tu en penses quoi ?', t);
  assert.equal(state.conceded, true);
  assert.equal(state.returning, true);
  const changed = pc.computeDebateState(
    [...messages, msg(pc, 'pauline', 'Là, tu m’as convaincue, je change d’avis.', t - 60000)],
    'Je pense que tu vois, j’avais raison', t
  );
  assert.equal(changed.changedMind, true);
  assert.equal(changed.holdPosition, false);
});

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>OL : victoire &amp; soulagement</title><link>https://exemple.fr/ol</link>
<description>&lt;p&gt;Un succès &lt;b&gt;important&lt;/b&gt; à domicile.&lt;/p&gt;</description>
<pubDate>Wed, 30 Dec 2026 09:00:00 +0100</pubDate></item>
<item><title>OL : victoire &amp; soulagement</title><link>https://exemple.fr/ol2</link>
<description>Doublon</description><pubDate>Wed, 30 Dec 2026 09:05:00 +0100</pubDate></item>
</channel></rss>`;

test('RSS : parsing, entités, HTML retiré, dédup', () => {
  const feed = News.FEEDS[0];
  const items = News.parseFeedXml(RSS, feed);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'OL : victoire & soulagement');
  assert.equal(items[0].summary, 'Un succès important à domicile.');
  assert.ok(items[0].publishedMs > 0);
  assert.equal(News.dedupeItems(items).length, 1);
});

test('RSS : expiration 72 h et cache assaini', () => {
  const now = Date.parse('2026-12-30T11:00:00+01:00');
  const old = { feedId: 'ol', category: 'ol', source: 'X', title: 'Vieux titre', summary: '', link: '', publishedMs: now - 80 * 3600000 };
  const fresh = { ...old, title: 'Titre frais', publishedMs: now - 3600000 };
  const cache = News.sanitizeCache({ fetchedAtMs: now, items: [old, fresh] }, now);
  assert.deepEqual(cache.items.map((i) => i.title), ['Titre frais']);
  assert.equal(News.needsRefresh(cache, now), false);
  assert.equal(News.needsRefresh(cache, now + 7 * 3600000), true);
});

test('RSS : sélection diverse, anti-catastrophe spontanée, pertinence', () => {
  const now = Date.parse('2026-12-30T11:00:00+01:00');
  const mk = (cat, title, ageH = 1) => ({ id: cat + title, feedId: cat, category: cat, source: 'Src', title, summary: 'Résumé court.', link: '', publishedMs: now - ageH * 3600000 });
  const cache = { fetchedAtMs: now, items: [
    mk('ol', 'OL : un jeune du centre signe pro'),
    mk('politique', 'Attentat déjoué, plusieurs morts évités'),
    mk('science', 'Une exoplanète étonnante découverte'),
    mk('jazz', 'Un album de jazz réédité'),
    mk('metal', 'Sepultura annonce une tournée'),
  ] };
  const picked = News.selectNewsForContext(cache, { userMessage: 'Coucou', nowMs: now });
  assert.ok(picked.some((i) => i.category === 'ol'));
  assert.ok(!picked.some((i) => /Attentat/.test(i.title)), 'pas de catastrophe spontanée');
  const relevant = News.selectNewsForContext(cache, { userMessage: 'Tu as vu Sepultura ?', nowMs: now });
  assert.equal(relevant[0].category, 'metal');
  const block = News.formatNewsForPrompt(cache, { userMessage: 'Coucou', nowMs: now });
  assert.match(block, /DONNÉES EXTERNES/);
  assert.match(block, /Ne récite jamais la liste/);
  assert.ok(block.length < 2400);
});

test('RSS : refresh direct puis relais, échec silencieux garde le cache', async () => {
  const now = Date.parse('2026-12-30T11:00:00+01:00');
  let calls = 0;
  const fetchFn = async (url) => {
    calls += 1;
    if (String(url).includes('rss2json')) {
      return { ok: true, json: async () => ({ status: 'ok', items: [{ title: 'Titre relais', description: 'Résumé', link: 'https://exemple.fr', pubDate: '2026-12-30 10:00:00' }] }) };
    }
    throw new Error('CORS');
  };
  const res = await News.refreshNews(null, { nowMs: now, fetchFn, categories: ['ol'], staggerMs: 0 });
  assert.equal(res.refreshed, true);
  assert.equal(res.cache.items[0].title, 'Titre relais');
  assert.ok(calls >= 2);
  const fail = await News.refreshNews(res.cache, { nowMs: now + 7 * 3600000, fetchFn: async () => { throw new Error('offline'); }, categories: ['ol'], staggerMs: 0 });
  assert.equal(fail.refreshed, false);
  assert.equal(fail.cache.items.length, 1);
});

test('contexte : bloc actualités injecté, désactivable, cache v70', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const cache = { fetchedAtMs: t, items: [{ id: 'ol:x', feedId: 'ol', category: 'ol', source: 'Olympique & Lyonnais', title: 'OL : reprise de l’entraînement', summary: 'Devant les supporters.', link: '', publishedMs: t - 3600000 }] };
  assert.match(sys(pc, [], t, 'Coucou', { newsCache: cache }), /ACTUALITÉS DU JOUR/);
  assert.doesNotMatch(sys(pc, [], t, 'Coucou', { newsCache: cache, newsEnabled: false }), /ACTUALITÉS DU JOUR/);
  const sw = fs.readFileSync(path.join(__dirname, 'pwa/sw.js'), 'utf8');
  assert.match(sw, /const CACHE_NAME = 'pauline-pwa-v70';/);
  assert.match(sw, /pauline-news\.js/);
});
