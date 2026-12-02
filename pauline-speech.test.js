const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');

function loadPaulineSpeech() {
  const code = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const windowObj = {};
  const context = vm.createContext({
    window: windowObj,
    console,
  });
  vm.runInContext(code, context, { filename: 'pwa/pauline-speech.js' });
  assert.ok(windowObj.PaulineSpeech, 'window.PaulineSpeech must be exposed');
  return windowObj.PaulineSpeech;
}

const PaulineSpeech = loadPaulineSpeech();
const { normalizeFrenchForSpeech, segmentExpressiveSpeech, SPEECH_LEXICON } = PaulineSpeech;

test('SPEECH_LEXICON structure and extensibility', () => {
  assert.equal(typeof SPEECH_LEXICON, 'object');
  assert.equal(SPEECH_LEXICON.version, 1);
  assert.ok(Array.isArray(SPEECH_LEXICON.preUnitRules));
  assert.ok(Array.isArray(SPEECH_LEXICON.postUnitRules));
  assert.ok(Array.isArray(SPEECH_LEXICON.onomatopoeiaRules));
  assert.ok(Array.isArray(SPEECH_LEXICON.lexicalRules));

  const coquinRule = SPEECH_LEXICON.lexicalRules.find((r) => r.id === 'lex_coquin_audit_ref');
  assert.ok(coquinRule, 'lex_coquin_audit_ref must exist in SPEECH_LEXICON.lexicalRules');
  assert.equal(coquinRule.enabled, false, 'coquin must stay disabled pending validated fr_FR-siwis-low test');
});

test('Preservation of existing numbers, dates, units, scores and phone numbers', () => {
  assert.equal(normalizeFrenchForSpeech('Tu roules à 30 km/h.'), 'Tu roules à trente kilomètres par heure.');
  assert.equal(normalizeFrenchForSpeech('Vitesse : 100 km/h !'), 'Vitesse: cent kilomètres par heure!');
  assert.equal(normalizeFrenchForSpeech('Vent à 15 m/s'), 'Vent à quinze mètres par seconde');
  assert.equal(normalizeFrenchForSpeech('Il fait -5 °C dehors.'), 'Il fait moins cinq degrés Celsius dehors.');
  assert.equal(normalizeFrenchForSpeech('Bois 1,5 L et attends 1,5 h.'), 'Bois un litre et demi et attends une heure et demie.');
  assert.equal(normalizeFrenchForSpeech('Rendez-vous à 18 h 30 ou 00:15.'), 'Rendez-vous à dix-huit heures trente ou minuit quinze.');
  assert.equal(normalizeFrenchForSpeech('Ça coûte 150 € ou 2,50 €.'), 'Ça coûte cent cinquante euros ou deux euros cinquante.');
  assert.equal(normalizeFrenchForSpeech('Le 1er et la 1re, puis le 3e.'), 'Le premier et la première, puis le troisième.');
  assert.equal(
    normalizeFrenchForSpeech('Appelle le 06 12 34 56 78'),
    'Appelle le zéro six, douze, trente-quatre, cinquante-six, soixante-dix-huit'
  );
  assert.equal(normalizeFrenchForSpeech('Le 14/07/2026'), 'Le quatorze juillet deux mille vingt-six');
  assert.equal(normalizeFrenchForSpeech('Je donne 8/10'), 'Je donne huit sur dix');
});

test('Slash expressions: complete uncovered patterns without breaking 30 km/h', () => {
  assert.equal(normalizeFrenchForSpeech('La limite est en km/h.'), 'La limite est en kilomètres par heure.');
  assert.equal(normalizeFrenchForSpeech('On roule à 30 km/heure.'), 'On roule à trente kilomètres par heure.');
  assert.equal(normalizeFrenchForSpeech('À peine 1 km/heure.'), 'À peine un kilomètre par heure.');
  assert.equal(normalizeFrenchForSpeech('Calculé en m/s.'), 'Calculé en mètres par seconde.');
  assert.equal(normalizeFrenchForSpeech('Ouvert 24h/24 et 7j/7.'), 'Ouvert vingt-quatre heures sur vingt-quatre et sept jours sur sept.');
  assert.equal(normalizeFrenchForSpeech('Elle consomme 8 L/100 km.'), 'Elle consomme huit litres aux cent kilomètres.');
  assert.equal(normalizeFrenchForSpeech('Consommation de 6,5 L/100.'), 'Consommation de six virgule cinq litres aux cent.');
  assert.equal(normalizeFrenchForSpeech('Débit de 120 Mo/s.'), 'Débit de cent vingt mégaoctets par seconde.');
  assert.equal(normalizeFrenchForSpeech('Moteur à 2000 tr/min.'), 'Moteur à deux mille tours par minute.');
  assert.equal(normalizeFrenchForSpeech('Débit de 5 L/min.'), 'Débit de cinq litres par minute.');
  assert.equal(normalizeFrenchForSpeech('Abonnement à 50 €/mois.'), 'Abonnement à cinquante euros par mois.');
  assert.equal(normalizeFrenchForSpeech('Offre à 1 €/mois.'), 'Offre à un euro par mois.');
  assert.equal(normalizeFrenchForSpeech('Tarif de 15 €/h.'), 'Tarif de quinze euros par heure.');
  assert.equal(normalizeFrenchForSpeech('Tarif horaire : 2,50 €/h.'), 'Tarif horaire: deux euros cinquante par heure.');
  assert.equal(normalizeFrenchForSpeech('Abonnement à 2,50 €/mois.'), 'Abonnement à deux euros cinquante par mois.');
  assert.equal(normalizeFrenchForSpeech('Carburant à 1,85 €/L.'), 'Carburant à un euro quatre-vingt-cinq par litre.');
  assert.equal(normalizeFrenchForSpeech('Offre à 12,99 $/mois et 4,50 £/jour.'), 'Offre à douze virgule quatre-vingt-dix-neuf dollars par mois et quatre virgule cinquante livres par jour.');
  assert.equal(normalizeFrenchForSpeech('Menu à 15 €/pers. ce soir.'), 'Menu à quinze euros par personne ce soir.');
  assert.equal(normalizeFrenchForSpeech('Tu veux du thé et/ou du café ?'), 'Tu veux du thé et ou du café?');
  assert.equal(normalizeFrenchForSpeech('Réponds par oui/non.'), 'Réponds par oui ou non.');
  assert.equal(normalizeFrenchForSpeech('Question vrai/faux.'), 'Question vrai ou faux.');
  assert.equal(normalizeFrenchForSpeech('Disponible matin/soir.'), 'Disponible matin soir.');
});

test('Contextual onomatopoeias: distinguish hesitation, question and satisfaction', () => {
  // Hesitations
  const hesitVoir = normalizeFrenchForSpeech('Hmm… je vois', { emotion: 'neutre' });
  const hesitReflechir = normalizeFrenchForSpeech('Hummm, laisse-moi réfléchir...', { emotion: 'neutre' });
  const hesitSaisPas = normalizeFrenchForSpeech('Hmm, je ne sais pas', { emotion: 'neutre' });
  const hesitPasSur = normalizeFrenchForSpeech('Mmmm, pas sûr de ça', { emotion: 'neutre' });
  const hesitContrariete = normalizeFrenchForSpeech('Hmm, vraiment.', { emotion: 'contrariete' });

  assert.equal(hesitVoir, 'Euh… je vois');
  assert.equal(hesitReflechir, 'Voyons, laisse-moi réfléchir…');
  assert.equal(hesitSaisPas, 'Euh, je ne sais pas');
  assert.equal(hesitPasSur, 'Mouais, pas sûr de ça');
  assert.equal(hesitContrariete, 'Mouais, vraiment.');

  // Questions
  const qNeutre = normalizeFrenchForSpeech('Hmm ?', { emotion: 'neutre' });
  const qTendresse = normalizeFrenchForSpeech('Hmm ?', { emotion: 'tendresse' });
  const qSurprise = normalizeFrenchForSpeech('Hummm ?', { emotion: 'surprise' });
  const qMhm = normalizeFrenchForSpeech('Mhm ?', { emotion: 'neutre' });

  assert.equal(qNeutre, 'Hein?');
  assert.equal(qTendresse, 'Oui?');
  assert.equal(qSurprise, 'Vraiment?');
  assert.equal(qMhm, 'Oui?');

  // Satisfactions
  const satBon = normalizeFrenchForSpeech("Hummm, ça a l'air bon !", { emotion: 'joie' });
  const satJadore = normalizeFrenchForSpeech("Mmmm, j'adore ça !", { emotion: 'joie' });
  const satSolo = normalizeFrenchForSpeech('Mmmm !', { emotion: 'tendresse' });
  const satMhm = normalizeFrenchForSpeech('Mhm !', { emotion: 'neutre' });

  assert.equal(satBon, "Ah, ça a l'air bon!");
  assert.equal(satJadore, "Oh, j'adore ça!");
  assert.equal(satSolo, 'Oh oui!');
  assert.equal(satMhm, 'Oh oui!');
  assert.equal(normalizeFrenchForSpeech('Hummm, je suis ravie !', { emotion: 'neutre' }), 'Ah, je suis ravie!');
  assert.equal(normalizeFrenchForSpeech('Hummm, te voilà enfin !', { emotion: 'neutre' }), 'Ah, te voilà enfin!');
  assert.equal(normalizeFrenchForSpeech('Mmmm, ça fait du bien !', { emotion: 'neutre' }), 'Oh, ça fait du bien!');

  // True hesitations stay hesitations even with trailing exclamation or neutral emotion
  assert.equal(normalizeFrenchForSpeech('Hmm, je ne sais pas !', { emotion: 'neutre' }), 'Euh, je ne sais pas!');
  assert.equal(normalizeFrenchForSpeech('Hummm, laisse-moi réfléchir !', { emotion: 'neutre' }), 'Voyons, laisse-moi réfléchir!');
  assert.equal(normalizeFrenchForSpeech('Mmmm, pas sûr de ça !', { emotion: 'neutre' }), 'Mouais, pas sûr de ça!');

  // Never collapse all contexts to the same interjection
  const distinctOutputs = new Set([hesitVoir, hesitReflechir, qNeutre, qTendresse, satBon, satJadore, satSolo]);
  assert.ok(distinctOutputs.size >= 6, 'Contextual rules must produce distinct French interjections');

  // Mid-sentence gentle lowercase preservation
  assert.equal(normalizeFrenchForSpeech("Tu vois, hmm, c'est spécial"), "Tu vois, euh, c'est spécial");

  // No false positives on normal French words or metric units (including hm)
  assert.equal(
    normalizeFrenchForSpeech("Un être humain d'humeur humide mesure 5 mm et parcourt 2 hm, 1 hm et 1,5 hm."),
    "Un être humain d'humeur humide mesure cinq millimètres et parcourt deux hectomètres, un hectomètre et un hectomètre et demi."
  );
  assert.equal(normalizeFrenchForSpeech('Hm, je ne sais pas'), 'Euh, je ne sais pas');
  assert.equal(normalizeFrenchForSpeech('Hmm…'), 'Euh…');
  assert.equal(normalizeFrenchForSpeech('Hummm !'), 'Ah oui!');
});

test('"coquin" remains untouched in speech output pending fr_FR-siwis-low validation', () => {
  assert.equal(normalizeFrenchForSpeech('Tu es un peu coquin !'), 'Tu es un peu coquin!');
  assert.equal(normalizeFrenchForSpeech('Ces petits coquins rient.'), 'Ces petits coquins rient.');
});

test('Displayed UI message text in app.js is never altered by speech normalization', () => {
  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  // processConversationTurn pushes raw parsedReply.reply to state.messages
  const turnStart = appSource.indexOf('async function processConversationTurn(');
  const turnEnd = appSource.indexOf('async function sendMessage(');
  assert.ok(turnStart > 0 && turnEnd > turnStart);
  const turnBody = appSource.slice(turnStart, turnEnd);
  assert.ok(turnBody.includes('text: parsedReply.reply'), 'state.messages must store raw parsedReply.reply');
  assert.equal(turnBody.includes('sanitizeTextForSpeech'), false, 'conversation turn must not sanitize displayed text');

  // renderMessages renders msg.text directly without sanitizeTextForSpeech
  const renderStart = appSource.indexOf('function renderMessages(');
  const renderEnd = appSource.indexOf('function createMessageRow(') > renderStart
    ? appSource.indexOf('function createMessageRow(')
    : renderStart + 4000;
  const renderBody = appSource.slice(renderStart, renderEnd);
  assert.equal(renderBody.includes('sanitizeTextForSpeech'), false, 'renderMessages must never use speech normalization');

  // speakText forwards { emotion: options.emotion } only to sanitizeTextForSpeech
  const speakStart = appSource.indexOf('async function speakText(');
  const speakEnd = appSource.indexOf('// ---- Speech Recognition');
  assert.ok(speakStart > 0 && speakEnd > speakStart);
  const speakBody = appSource.slice(speakStart, speakEnd);
  assert.ok(
    speakBody.includes('sanitizeTextForSpeech(rawText, { emotion: options.emotion })'),
    'speakText must pass { emotion: options.emotion } to sanitizeTextForSpeech'
  );

  // Simulating displayed text vs spoken text separation
  const rawReply = "Hummm, ça a l'air bon ! Tu roules à 30 km/h, petit coquin ?";
  const displayedMsg = { sender: 'pauline', text: rawReply, emotion: 'joie' };
  const spokenText = normalizeFrenchForSpeech(displayedMsg.text, { emotion: displayedMsg.emotion });
  assert.equal(displayedMsg.text, rawReply);
  assert.equal(spokenText, "Ah, ça a l'air bon! Tu roules à trente kilomètres par heure, petit coquin?");
});

test('Segmentation, Piper lookahead, Service Worker version, and protected files remain intact', () => {
  const normalized = normalizeFrenchForSpeech("Hummm, ça a l'air bon ! Et à 30 km/h en plus.", {
    emotion: 'joie',
  });
  const segments = segmentExpressiveSpeech(normalized, 'joie');
  assert.ok(Array.isArray(segments) && segments.length >= 1);
  assert.deepEqual(Object.keys(segments[0]).sort(), ['audioProfile', 'kind', 'pauseAfterMs', 'scales', 'text']);
  assert.equal(segments[segments.length - 1].pauseAfterMs, 0);

  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  assert.ok(appSource.includes('const PIPER_LOOKAHEAD_CHUNKS = 4;'), 'Lookahead constant must remain 4');
  assert.ok(appSource.includes('function createPiperAudioQueue('), 'Web Audio queue must remain intact');

  const swSource = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v28';"), 'sw.js must be bumped to pauline-pwa-v28');

  const piperWorkerStat = fs.statSync(path.join(PWA_DIR, 'piper-worker.js'));
  const voiceModeStat = fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js'));
  assert.equal(piperWorkerStat.size, 41138, 'pwa/piper-worker.js must remain strictly untouched');
  assert.equal(voiceModeStat.size, 47202, 'pwa/pauline-voice-mode.js must remain strictly untouched');
});
