'use strict';
// Repère temporel par message : chaque tour de `contents` (compagnon ET
// Pauline) porte date/heure Europe/Paris, sans polluer le texte affiché.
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
  return { id: sender + ms, sender, text, channel: 'sms', ...(sender === 'pauline' ? { emotion: 'joie' } : {}), ...(ms ? pc.buildMessageTimestampFields(ms) : {}), ...extra };
}
function payload(pc, messages, now, userMessage = 'Et maintenant ?') {
  return pc.buildPaulineGeminiPayload({ userMessage, userName: 'Daniel', messages, memories: [], events: [], now });
}

test('même jour : date une fois, heure sur chaque message des deux côtés', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const p = payload(pc, [
    msg(pc, 'user', 'Salut', t('09:00')),
    msg(pc, 'pauline', 'Coucou', t('09:01')),
    msg(pc, 'user', 'Ça va ?', t('09:02')),
    msg(pc, 'pauline', 'Très bien', t('09:03')),
  ], t('09:04'));
  const texts = p.contents.map((c) => c.parts[0].text);
  assert.match(texts[0], /^\[2026-12-30 \(mercredi\) · 09:00 · SMS\] Salut$/);
  assert.deepEqual(JSON.parse(texts[1]).envoye_le, '09:01');
  assert.equal(JSON.parse(texts[1]).reply, 'Coucou'); // texte non pollué
  assert.match(texts[2], /^\[09:02 · SMS\] Ça va \?$/);
  assert.deepEqual(JSON.parse(texts[3]).envoye_le, '09:03');
  assert.match(texts[4], /^\[09:04 — MAINTENANT/);
  assert.match(p.systemInstruction, /envoye_le.*métadonnée interne/);
});

test('changement de jour + absence longue : nouvelle date complète des deux côtés', () => {
  const pc = loadCtx();
  const t = (d, h) => pc.parisDateTimeToEpochMs(d, h);
  const p = payload(pc, [
    msg(pc, 'user', 'Bonne nuit', t('2026-12-28', '23:50')),
    msg(pc, 'pauline', 'Dors bien', t('2026-12-28', '23:51')),
    msg(pc, 'user', 'Me revoilà', t('2026-12-30', '11:00')),
    msg(pc, 'pauline', 'Enfin !', t('2026-12-30', '11:01')),
  ], t('2026-12-30', '11:02'));
  const texts = p.contents.map((c) => c.parts[0].text);
  assert.match(texts[0], /2026-12-28 \(lundi\) · 23:50/);
  assert.equal(JSON.parse(texts[1]).envoye_le, '23:51');
  assert.match(texts[2], /2026-12-30 \(mercredi\) · 11:00/);
  assert.equal(JSON.parse(texts[3]).envoye_le, '11:01');
  assert.match(texts[4], /depuis le dernier message/);
});

test('ancien message sans horodatage : inconnu explicite, aucune date inventée', () => {
  const pc = loadCtx();
  const t = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const p = payload(pc, [
    msg(pc, 'user', 'Vieux message', null),
    msg(pc, 'pauline', 'Vieille réponse', null),
  ], t);
  const texts = p.contents.map((c) => c.parts[0].text);
  assert.match(texts[0], /^\[Ancien message sans horodatage/);
  assert.match(JSON.parse(texts[1]).envoye_le, /^inconnu/);
});

test('deux messages Pauline consécutifs fusionnés : plage horaire conservée', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const p = payload(pc, [
    msg(pc, 'user', 'Salut', t('09:00')),
    msg(pc, 'pauline', 'Un', t('09:01')),
    msg(pc, 'pauline', 'Deux', t('09:05')),
  ], t('09:06'));
  const model = JSON.parse(p.contents[1].parts[0].text);
  assert.equal(model.envoye_le, '09:01→09:05');
  assert.equal(model.reply, 'Un\nDeux');
});

test('vocal : canal et repères présents', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const p = pc.buildPaulineGeminiPayload({
    userMessage: 'Allô', userName: 'Daniel', memories: [], events: [], now: t('11:02'), voiceMode: true,
    messages: [msg(pc, 'user', 'Salut', t('11:00'), { channel: 'voice' }), msg(pc, 'pauline', 'Coucou', t('11:01'), { channel: 'voice' })],
  });
  assert.match(p.contents[0].parts[0].text, /11:00 · appel vocal/);
  assert.equal(JSON.parse(p.contents[1].parts[0].text).envoye_le, '11:01');
  assert.match(p.contents[2].parts[0].text, /APPEL VOCAL EN DIRECT/);
});

test('budget : surcoût borné (~25 car. par tour Pauline)', () => {
  const pc = loadCtx();
  const t = (h) => pc.parisDateTimeToEpochMs('2026-12-30', h);
  const msgs = [];
  for (let i = 0; i < 12; i += 1) {
    msgs.push(msg(pc, 'user', 'Message ' + i, t('09:0' + (i % 10))));
    msgs.push(msg(pc, 'pauline', 'Réponse ' + i, t('09:0' + (i % 10))));
  }
  const p = payload(pc, msgs, t('10:00'));
  const stamps = p.contents.filter((c) => c.role === 'model')
    .map((c) => JSON.parse(c.parts[0].text).envoye_le);
  assert.equal(stamps.length, 12);
  assert.ok(stamps.every((s) => s.length <= 30), stamps.join(','));
});

test('échéance annoncée : « à une demi-heure de chez moi », +30 s et +5 min = pas encore rentré', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const msgs = [
    msg(pc, 'user', 'Je suis à une demi-heure de chez moi', t0),
    msg(pc, 'pauline', 'D’accord, bonne route', t0 + 10000),
  ];
  const p30s = payload(pc, msgs, t0 + 30000, 'Tu m’entends ?');
  assert.match(p30s.systemInstruction, /DURÉES ANNONCÉES = ÉCHÉANCES FUTURES/);
  assert.match(p30s.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS \(trajet\/retour/);
  assert.match(p30s.systemInstruction, /reste environ 30 minutes/);
  assert.match(p30s.systemInstruction, /ne suppose JAMAIS qu’il est arrivé, rentré/);
  assert.doesNotMatch(p30s.systemInstruction, /ÉCHÉANCE ANNONCÉE DÉPASSÉE/);

  const p5 = payload(pc, msgs, t0 + 5 * 60000, 'Toujours là ?');
  assert.match(p5.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS/);
  assert.match(p5.systemInstruction, /reste environ 25 minutes/);
});

test('échéance annoncée : +35 min = peut demander, sans affirmer', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');
  const p = payload(pc, [
    msg(pc, 'user', 'Je suis à 30 minutes de chez moi', t0),
    msg(pc, 'pauline', 'Bonne route', t0 + 10000),
  ], t0 + 35 * 60000, 'Coucou');
  assert.match(p.systemInstruction, /ÉCHÉANCE ANNONCÉE DÉPASSÉE \(trajet\/retour/);
  assert.match(p.systemInstruction, /Tu peux lui demander si c’est arrivé\/fini\/commencé, mais sans jamais l’affirmer/);
  assert.doesNotMatch(p.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS/);
});

test('autres durées : rendez-vous dans 2 h, cuisson, retour, attente', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');

  const rdv = payload(pc, [msg(pc, 'user', 'J’ai rendez-vous dans deux heures', t0)], t0 + 30 * 60000);
  assert.match(rdv.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS \(rendez-vous/);
  assert.match(rdv.systemInstruction, /reste environ 1 heure et 30 minutes/);

  const cuisson = payload(pc, [msg(pc, 'user', 'Le gratin, encore 12 minutes de cuisson', t0)], t0 + 3 * 60000);
  assert.match(cuisson.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS \(cuisson/);
  assert.match(cuisson.systemInstruction, /ne suppose JAMAIS/);

  const retour = payload(pc, [msg(pc, 'user', 'Je reviens dans 10 minutes', t0)], t0 + 2 * 60000);
  assert.match(retour.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS \(trajet\/retour/);
  assert.match(retour.systemInstruction, /reste environ 8 minutes/);

  const attente = payload(pc, [msg(pc, 'user', 'Il reste encore 20 minutes d’attente', t0)], t0 + 60000);
  assert.match(attente.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS \(attente/);

  // Annonce dans le message courant lui-même : échéance à partir de maintenant.
  const current = payload(pc, [], t0, 'Je suis à une demi-heure de chez moi');
  assert.match(current.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS/);
  assert.match(current.systemInstruction, /reste environ 30 minutes/);
});

test('prudence : durée ambiguë, ancien message sans heure, confirmation, hors contexte', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');

  const ambiguous = payload(pc, [msg(pc, 'user', 'Je suis à quelques minutes de chez moi', t0)], t0 + 60000);
  assert.match(ambiguous.systemInstruction, /DURÉE ANNONCÉE AMBIGUË/);
  assert.match(ambiguous.systemInstruction, /Ne suppose ni arrivée, ni fin, ni commencement/);
  assert.doesNotMatch(ambiguous.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS/);

  const untimestamped = payload(pc, [msg(pc, 'user', 'Je suis à 30 minutes de chez moi', null)], t0);
  assert.match(untimestamped.systemInstruction, /DURÉE ANNONCÉE SANS HORODATAGE FIABLE/);
  assert.doesNotMatch(untimestamped.systemInstruction, /reste environ/);

  const confirmed = payload(pc, [
    msg(pc, 'user', 'Je suis à une demi-heure de chez moi', t0),
    msg(pc, 'user', 'Ça y est, je suis rentré', t0 + 10 * 60000),
  ], t0 + 11 * 60000, 'Tu es là ?');
  assert.doesNotMatch(confirmed.systemInstruction, /ÉCHÉANCE ANNONCÉE EN COURS/);
  assert.doesNotMatch(confirmed.systemInstruction, /ÉCHÉANCE ANNONCÉE DÉPASSÉE/);

  const offContext = payload(pc, [msg(pc, 'user', 'Le film dure 30 minutes', t0)], t0 + 60000);
  assert.doesNotMatch(offContext.systemInstruction, /ÉCHÉANCE ANNONCÉE/);
  assert.equal(pc.detectAnnouncedDurationDeadline('Je suis à une demi-heure de chez moi').durationMinutes, 30);
});

test('trajet sans durée : +30 s et +2 messages = toujours en route, jamais arrivé supposé', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');

  const p30s = payload(pc, [
    msg(pc, 'user', 'Je rentre de l’école', t0),
    msg(pc, 'pauline', 'D’accord', t0 + 10000),
  ], t0 + 30000, 'Tu m’entends ?');
  assert.match(p30s.systemInstruction, /TRAJET EN COURS SANS DURÉE ANNONCÉE/);
  assert.match(p30s.systemInstruction, /Ne suppose JAMAIS qu’il est arrivé ou rentré/);
  assert.match(p30s.systemInstruction, /un ou deux messages de plus ne changent rien/);

  const p2msgs = payload(pc, [
    msg(pc, 'user', 'Je pars vers Part-Dieu', t0),
    msg(pc, 'pauline', 'Bonne route', t0 + 60000),
    msg(pc, 'user', 'Il fait froid', t0 + 2 * 60000),
    msg(pc, 'pauline', 'Couvre-toi bien', t0 + 3 * 60000),
    msg(pc, 'user', 'Tu fais quoi ?', t0 + 4 * 60000),
  ], t0 + 5 * 60000, 'Allô ?');
  assert.match(p2msgs.systemInstruction, /TRAJET EN COURS SANS DURÉE ANNONCÉE/);
  assert.match(p2msgs.systemInstruction, /demande où il en est plutôt que d’affirmer une arrivée/);
});

test('trajet sans durée : longue absence = peut demander, sans affirmer ; arrivée explicite clôt', () => {
  const pc = loadCtx();
  const t0 = pc.parisDateTimeToEpochMs('2026-12-30', '11:00');

  const long = payload(pc, [
    msg(pc, 'user', 'Je pars vers Part-Dieu', t0),
    msg(pc, 'pauline', 'Bonne route', t0 + 60000),
  ], t0 + 3 * 3600000, 'Coucou');
  assert.match(long.systemInstruction, /TRAJET ANNONCÉ, LONGUE ABSENCE SANS ARRIVÉE EXPLICITE/);
  assert.match(long.systemInstruction, /peut plausiblement suffire/);
  assert.match(long.systemInstruction, /Tu peux lui demander s’il est arrivé\/rentré, sans jamais l’affirmer/);
  assert.doesNotMatch(long.systemInstruction, /TRAJET EN COURS SANS DURÉE/);

  const arrived = payload(pc, [
    msg(pc, 'user', 'Je rentre de l’école', t0),
    msg(pc, 'user', 'Ça y est, je suis rentré', t0 + 20 * 60000),
  ], t0 + 21 * 60000, 'Tu es là ?');
  assert.doesNotMatch(arrived.systemInstruction, /TRAJET EN COURS SANS DURÉE/);
  assert.doesNotMatch(arrived.systemInstruction, /LONGUE ABSENCE SANS ARRIVÉE/);

  const untimestamped = payload(pc, [msg(pc, 'user', 'Je pars vers Part-Dieu', null)], t0);
  assert.match(untimestamped.systemInstruction, /TRAJET ANNONCÉ SANS HORODATAGE FIABLE/);

  assert.ok(pc.detectTravelInProgress('Je suis en route pour chez moi'));
  assert.equal(pc.detectTravelInProgress('Je pars demain vers Part-Dieu'), null);
});
