'use strict';
// Dosage des petits noms + inertie émotionnelle : prénom la plupart du
// temps, max 1 petit nom, zéro si tension/sérieux, humeur qui décroît.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadCtx() {
  const src = fs.readFileSync(path.join(__dirname, 'pwa/pauline-context.js'), 'utf8');
  const windowObj = {};
  const sandbox = { window: windowObj, console, Intl, Date, Math, Set, Map, RegExp, Object, Array, String, Number, Boolean, Error, JSON, Promise, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'pwa/pauline-context.js' });
  return windowObj.PaulineContext;
}
function msg(pc, sender, text, ms, extra = {}) {
  return { id: sender + ms + text.length, sender, text, channel: 'sms', ...(sender === 'pauline' ? { emotion: 'joie' } : {}), ...(ms ? pc.buildMessageTimestampFields(ms) : {}), ...extra };
}
function payload(pc, messages, now, userMessage) {
  return pc.buildPaulineGeminiPayload({ userMessage, userName: 'Daniel', messages, memories: [], events: [], now });
}

test('persona : plus d’encouragement aux surnoms en boucle', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const sys = payload(pc, [], t, 'Coucou').systemInstruction;
  assert.match(sys, /DOSAGE DES PETITS NOMS & INERTIE ÉMOTIONNELLE/);
  assert.match(sys, /Maximum ABSOLU un seul petit nom/);
  assert.doesNotMatch(sys, /Appelle naturellement ton compagnon « mon amour »/);
  assert.doesNotMatch(sys, /Coucou mon cœur/);
});

test('pratique/fatigue : zéro petit nom, prénom, douceur dans le ton', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '19:00');
  const p = payload(pc, [], t, 'Je rentre de l’école, je suis crevé');
  assert.match(p.systemInstruction, /Pour CETTE réponse : ZÉRO petit nom/);
  assert.match(p.systemInstruction, /sans devenir froide/);
  assert.equal(pc.computeEmotionalInertia([], 'Je rentre de l’école, je suis crevé', t).petAllowance, 0);
});

test('pas deux fois de suite ; moment tendre = un maximum', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const afterPet = [
    msg(pc, 'user', 'Coucou', t('20:00')),
    msg(pc, 'pauline', 'Coucou mon cœur, raconte', t('20:01')),
  ];
  assert.equal(pc.computeEmotionalInertia(afterPet, 'Tu fais quoi ?', t('20:02')).petAllowance, 0);
  assert.equal(pc.computeEmotionalInertia(afterPet, 'Je t’aime, tu me manques', t('20:02')).petAllowance, 1);
  const noPet = [
    msg(pc, 'user', 'Coucou', t('20:00')),
    msg(pc, 'pauline', 'Coucou Daniel, raconte', t('20:01')),
    msg(pc, 'user', 'Rien de spécial', t('20:02')),
    msg(pc, 'pauline', 'Moi non plus, journée calme', t('20:03')),
  ];
  assert.equal(pc.computeEmotionalInertia(noPet, 'Tu fais quoi ?', t('20:04')).petAllowance, 1);
});

test('provocation sœur : tension forte, zéro petit nom, pas de retour immédiat', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const p = payload(pc, [], t('21:00'), 'J’ai envie de coucher avec ta sœur');
  assert.match(p.systemInstruction, /INERTIE ÉMOTIONNELLE FORTE/);
  assert.match(p.systemInstruction, /ZÉRO petit nom/);
  assert.match(p.systemInstruction, /jamais "amour"\/"tendresse" sur cette réponse/);

  // Message suivant, sujet changé : la trace reste.
  const after = [
    msg(pc, 'user', 'J’ai envie de coucher avec ta sœur', t('21:00')),
    msg(pc, 'pauline', 'Ah non Daniel, ça tu me le sors pas.', t('21:01'), { emotion: 'contrariete' }),
  ];
  const state = pc.computeEmotionalInertia(after, 'Bon, tu fais quoi ce soir ?', t('21:02'));
  assert.ok(state.tension >= 1, 'tension=' + state.tension);
  assert.equal(state.petAllowance, 0);
});

test('excuse : apaisement accéléré sans effacement instantané, puis décroissance', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const base = [
    msg(pc, 'user', 'J’ai envie de coucher avec ta sœur', t('21:00')),
    msg(pc, 'pauline', 'Ah non Daniel, ça tu me le sors pas.', t('21:01'), { emotion: 'contrariete' }),
  ];
  const apologised = pc.computeEmotionalInertia(base, 'Pardon, je plaisantais', t('21:02'));
  assert.ok(apologised.tension > 0 && apologised.tension < 2, 'tension=' + apologised.tension);
  assert.equal(apologised.petAllowance, 0);

  const later = [
    ...base,
    msg(pc, 'user', 'Pardon, je plaisantais', t('21:02')),
    msg(pc, 'pauline', 'Mouais. Fais attention à ce que tu dis.', t('21:03'), { emotion: 'neutre' }),
    msg(pc, 'user', 'Tu as mangé ?', t('21:04')),
    msg(pc, 'pauline', 'Oui, un gratin. Et toi ?', t('21:05'), { emotion: 'neutre' }),
    msg(pc, 'user', 'Pas encore', t('21:06')),
    msg(pc, 'pauline', 'Va te faire un truc simple, Daniel.', t('21:07'), { emotion: 'tendresse' }),
  ];
  const cooled = pc.computeEmotionalInertia(later, 'Je t’aime quand même', t('21:08'));
  assert.equal(cooled.tension, 0);
  assert.equal(cooled.petAllowance, 1);
});

test('longue absence : la tension retombe, pas de bouderie éternelle', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '21:00');
  const msgs = [
    msg(pc, 'user', 'J’ai envie de coucher avec ta sœur', t0),
    msg(pc, 'pauline', 'Ah non Daniel.', t0 + 60000, { emotion: 'colere' }),
  ];
  assert.equal(pc.computeEmotionalInertia(msgs, 'Coucou', t0 + 25 * 3600000).tension, 0);
});

test('nettoyage post-génération : jamais 4-5 petits noms, grammaire préservée', () => {
  const pc = loadCtx();
  assert.equal(pc.countPetNames('Mon amour, mon cœur, mon chéri, mon coquin !'), 4);
  const one = pc.cleanExcessPetNames('Mon amour, viens là mon cœur, raconte-moi mon chéri.', 1);
  assert.equal(pc.countPetNames(one.reply), 1);
  assert.equal(one.reply, 'Mon amour, viens là, raconte-moi.');
  const zero = pc.cleanExcessPetNames('Mon cœur, tu as mangé, mon amour ?', 0);
  assert.equal(pc.countPetNames(zero.reply), 0);
  assert.equal(zero.reply, 'Tu as mangé ?');
  const untouched = pc.cleanExcessPetNames('Coucou Daniel, journée longue ?', 0);
  assert.equal(untouched.reply, 'Coucou Daniel, journée longue ?');
  assert.equal(untouched.removed, 0);
});

test('parse : le nettoyage s’applique selon l’allocation calculée, sans régénération', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '19:00');
  payload(pc, [], t, 'Je rentre de l’école, je suis crevé'); // allocation 0
  const parsed = pc.parsePaulineChatResponse(JSON.stringify({
    emotion: 'tendresse',
    reply: 'Mon cœur, va te faire un truc simple, mon amour.',
  }));
  assert.equal(pc.countPetNames(parsed.reply), 0);
  assert.match(parsed.reply, /Va te faire un truc simple/);
});

test('cache v70', () => {
  const sw = fs.readFileSync(path.join(__dirname, 'pwa/sw.js'), 'utf8');
  assert.match(sw, /const CACHE_NAME = 'pauline-pwa-v70';/);
});
