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
  assert.ok(swSource.includes("const CACHE_NAME = 'pauline-pwa-v35';"), 'sw.js must be bumped to pauline-pwa-v35');

  const voiceModeStat = fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js'));
  assert.equal(voiceModeStat.size, 46314, 'pwa/pauline-voice-mode.js must remain strictly untouched');
});

test('Piper speech speed (0.85 to 1.10, default 1.00) updates lengthScale only without touching noiseScale, noiseW, or audioProfile', () => {
  assert.equal(PaulineSpeech.DEFAULT_SPEECH_SPEED, 1.0);
  assert.equal(PaulineSpeech.MIN_SPEECH_SPEED, 0.85);
  assert.equal(PaulineSpeech.MAX_SPEECH_SPEED, 1.10);

  assert.equal(PaulineSpeech.normalizeSpeechSpeed(undefined), 1.0);
  assert.equal(PaulineSpeech.normalizeSpeechSpeed('invalid'), 1.0);
  assert.equal(PaulineSpeech.normalizeSpeechSpeed('0,90'), 0.9);
  assert.equal(PaulineSpeech.normalizeSpeechSpeed(0.5), 0.85);
  assert.equal(PaulineSpeech.normalizeSpeechSpeed(1.5), 1.10);
  assert.equal(PaulineSpeech.normalizeSpeechSpeed(1.034), 1.03);

  const sample = "Coucou ! Tu vas bien ce matin ? Moi, j'avais hâte de te parler.";

  for (const emotion of ['neutre', 'joie', 'tristesse', 'tendresse', 'colere']) {
    const baseSegs = segmentExpressiveSpeech(sample, emotion);
    const defaultSegs = segmentExpressiveSpeech(sample, emotion, { speechSpeed: 1.0 });
    const slowerSegs = segmentExpressiveSpeech(sample, emotion, { speechSpeed: 0.85 });
    const fasterSegs = segmentExpressiveSpeech(sample, emotion, { speechSpeed: 1.10 });

    assert.equal(defaultSegs.length, baseSegs.length);
    assert.equal(slowerSegs.length, baseSegs.length);
    assert.equal(fasterSegs.length, baseSegs.length);

    for (let i = 0; i < baseSegs.length; i += 1) {
      // 1.00 strictly matches legacy prosody
      assert.deepEqual(defaultSegs[i], baseSegs[i]);

      // noiseScale, noiseW, audioProfile, pauseAfterMs remain strictly identical
      assert.equal(slowerSegs[i].scales.noiseScale, baseSegs[i].scales.noiseScale);
      assert.equal(fasterSegs[i].scales.noiseScale, baseSegs[i].scales.noiseScale);
      assert.equal(slowerSegs[i].scales.noiseW, baseSegs[i].scales.noiseW);
      assert.equal(fasterSegs[i].scales.noiseW, baseSegs[i].scales.noiseW);
      assert.deepEqual(slowerSegs[i].audioProfile, baseSegs[i].audioProfile);
      assert.deepEqual(fasterSegs[i].audioProfile, baseSegs[i].audioProfile);
      assert.equal(slowerSegs[i].pauseAfterMs, baseSegs[i].pauseAfterMs);
      assert.equal(fasterSegs[i].pauseAfterMs, baseSegs[i].pauseAfterMs);

      // Slower speed (0.85) increases length_scale; faster speed (1.10) decreases length_scale
      assert.ok(
        slowerSegs[i].scales.lengthScale > baseSegs[i].scales.lengthScale,
        `${emotion} seg ${i}: expected slower lengthScale (${slowerSegs[i].scales.lengthScale}) > default (${baseSegs[i].scales.lengthScale})`
      );
      assert.ok(
        fasterSegs[i].scales.lengthScale < baseSegs[i].scales.lengthScale,
        `${emotion} seg ${i}: expected faster lengthScale (${fasterSegs[i].scales.lengthScale}) < default (${baseSegs[i].scales.lengthScale})`
      );
    }
  }
});

test('piper-worker resolveSafeInferenceScales preserves full 0.85..1.10 lengthScale range and leaves noise_scale/noise_w intact', () => {
  const workerSource = fs.readFileSync(path.join(PWA_DIR, 'piper-worker.js'), 'utf8');
  const fnMatch = workerSource.match(/function resolveSafeInferenceScales\([\s\S]*?\n\}/);
  assert.ok(fnMatch, 'resolveSafeInferenceScales must exist in piper-worker.js');

  const ctx = vm.createContext({});
  vm.runInContext(`${fnMatch[0]}; this.resolveSafeInferenceScales = resolveSafeInferenceScales;`, ctx);

  const modelConfig = { inference: { noise_scale: 0.667, length_scale: 1.0, noise_w: 0.8 } };

  // Tristesse at 0.85 speed produces ~1.282..1.334 lengthScale -> must not be clipped below actual target
  const slowSad = ctx.resolveSafeInferenceScales(modelConfig, {
    noiseScale: 0.60,
    lengthScale: 1.282,
    noiseW: 0.76,
  });
  assert.equal(slowSad.lengthScale, 1.282);
  assert.equal(slowSad.noiseScale, 0.60);
  assert.equal(slowSad.noiseW, 0.76);

  // Colere exclamation at 1.10 speed produces ~0.812 lengthScale -> must not be clipped at 0.82
  const fastAngry = ctx.resolveSafeInferenceScales(modelConfig, {
    noiseScale: 0.70,
    lengthScale: 0.812,
    noiseW: 0.85,
  });
  assert.equal(fastAngry.lengthScale, 0.812);
  assert.equal(fastAngry.noiseScale, 0.70);
  assert.equal(fastAngry.noiseW, 0.85);
});

test('HTML and app.js implement Vitesse de parole slider, immediate persistence, and Écouter un essai button', () => {
  const html = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  const appSource = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  assert.ok(html.includes('for="piper-speed-range">Vitesse de parole</label>'));
  assert.ok(html.includes('id="piper-speed-range"'));
  assert.ok(html.includes('min="0.85"'));
  assert.ok(html.includes('max="1.10"'));
  assert.ok(html.includes('step="0.01"'));
  assert.ok(html.includes('value="1.00"'));
  assert.ok(html.includes('id="piper-speed-value"'));
  assert.ok(html.includes('id="piper-speed-test-btn"'));
  assert.ok(html.includes('Écouter un essai'));

  assert.ok(appSource.includes('piperSpeechSpeed: 1.0'));
  assert.ok(appSource.includes('segmentExpressiveSpeech(cleanText, options.emotion, { speechSpeed })'));
  assert.ok(appSource.includes("addEventListener('input', handlePiperSpeedInput)"));
  assert.ok(appSource.includes("addEventListener('change', handlePiperSpeedInput)"));
});

test('App.js VM integration: Vitesse de parole persists across reload and sends adjusted lengthScale immediately to Piper Worker', async () => {
  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const sharedStorage = new Map();
  sharedStorage.set(
    'pauline_pwa_settings_v1',
    JSON.stringify({ apiKey: 'test-key', userName: 'Marc', voiceEnabled: true, voiceEngine: 'piper', piperReadyHint: true })
  );

  function bootAppInstance() {
    const domMap = new Map();
    const makeClassList = () => {
      const s = new Set();
      return {
        add: (...n) => n.forEach((x) => s.add(x)),
        remove: (...n) => n.forEach((x) => s.delete(x)),
        toggle: (n, f) => (f === undefined ? (s.has(n) ? (s.delete(n), false) : (s.add(n), true)) : (f ? s.add(n) : s.delete(n), Boolean(f))),
        contains: (n) => s.has(n),
      };
    };
    const makeDomEl = (id) => {
      const listeners = {};
      const attrs = {};
      const el = {
        id,
        value: '',
        textContent: '',
        innerHTML: '',
        disabled: false,
        style: {},
        dataset: {},
        classList: makeClassList(),
        children: [],
        appendChild(c) { this.children.push(c); return c; },
        append(...c) { this.children.push(...c); },
        prepend(...c) { this.children.unshift(...c); },
        remove() {},
        focus() {},
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] || null; },
        addEventListener(type, fn) {
          listeners[type] = listeners[type] || [];
          listeners[type].push(fn);
        },
        dispatch(type) {
          (listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, target: el }));
        },
        querySelector(sel) {
          if (id === 'voice-engine-select' && sel === 'option[value="piper"]') {
            return makeDomEl('opt-piper');
          }
          if (id === 'piper-voice-select' && sel.startsWith('option[value=')) {
            return makeDomEl('opt-voice');
          }
          return null;
        },
        querySelectorAll: () => [],
      };
      return el;
    };
    const getEl = (id) => {
      if (!domMap.has(id)) domMap.set(id, makeDomEl(id));
      return domMap.get(id);
    };

    const synthCalls = [];
    class MockWorker {
      constructor() {
        this.onmessage = null;
      }
      postMessage(msg) {
        setTimeout(() => {
          if (!this.onmessage) return;
          if (msg.type === 'init') {
            this.onmessage({
              data: {
                id: msg.id,
                ok: true,
                result: { stored: true, sampleRate: 22050, storedVoices: { 'fr_FR-siwis-medium': true } },
              },
            });
          } else if (msg.type === 'ping') {
            this.onmessage({ data: { id: msg.id, ok: true, result: { alive: true, hasSession: true, hasPhonemizer: true } } });
          } else if (msg.type === 'phonemizeBatch') {
            const chunks = (msg.payload && msg.payload.chunks) || [];
            this.onmessage({
              data: {
                id: msg.id,
                ok: true,
                result: {
                  sampleRate: 22050,
                  phonemeIdsPerChunk: chunks.map(() => [1, 4, 8, 2]),
                  phonemizeStats: chunks.map(() => ({ phonemeCount: 4, phonemizeMs: 2 })),
                  phonemizeBatchTotalMs: 2,
                },
              },
            });
          } else if (msg.type === 'synthesizeFromPhonemeIds') {
            synthCalls.push(msg.payload);
            const samples = new Float32Array(1200);
            this.onmessage({
              data: {
                id: msg.id,
                ok: true,
                result: {
                  samplesBuffer: samples.buffer,
                  sampleRate: 22050,
                  metrics: { onnxInferenceMs: 5, extractPcmMs: 1, workerTotalMs: 6, rawPcmMs: 54 },
                },
              },
            });
          } else {
            this.onmessage({ data: { id: msg.id, ok: true, result: {} } });
          }
        }, 0);
      }
      terminate() {}
    }

    class MockAudioContext {
      constructor() {
        this.state = 'running';
        this.currentTime = 0;
        this.destination = {};
      }
      resume() { return Promise.resolve(); }
      createGain() {
        return {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect() {},
        };
      }
      createBiquadFilter() {
        return { type: 'highshelf', frequency: { value: 3200 }, gain: { value: 0 }, connect() {} };
      }
      createAnalyser() {
        return { fftSize: 256, smoothingTimeConstant: 0.72, connect() {}, getByteTimeDomainData() {} };
      }
      createBuffer(ch, len, sr) {
        return { length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) };
      }
      createBufferSource() {
        const src = {
          buffer: null,
          playbackRate: { setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect() {},
          start() {
            setTimeout(() => { if (src.onended) src.onended(); }, 5);
          },
          stop() {},
          onended: null,
        };
        return src;
      }
    }

    const windowObj = {
      location: { origin: 'https://example.test' },
      navigator: {
        onLine: true,
        userAgent: 'Mozilla/5.0',
        serviceWorker: { getRegistration: async () => null },
        storage: { getDirectory: async () => ({}) },
      },
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      requestAnimationFrame: (cb) => setTimeout(cb, 0),
      AudioContext: MockAudioContext,
      Worker: MockWorker,
      WebAssembly: {},
      PaulineVoiceMode: { init() {} },
    };

    const documentObj = {
      visibilityState: 'visible',
      getElementById: getEl,
      querySelectorAll: () => [],
      createElement: (tag) => makeDomEl(tag),
      addEventListener() {},
    };

    const ctx = vm.createContext({
      window: windowObj,
      document: documentObj,
      navigator: windowObj.navigator,
      AudioContext: MockAudioContext,
      Worker: MockWorker,
      WebAssembly,
      Float32Array,
      Uint8Array,
      Int16Array,
      BigInt64Array,
      DataView,
      ArrayBuffer,
      Blob,
      URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
      requestAnimationFrame: windowObj.requestAnimationFrame,
      localStorage: {
        getItem: (k) => (sharedStorage.has(k) ? sharedStorage.get(k) : null),
        setItem: (k, v) => sharedStorage.set(k, String(v)),
        removeItem: (k) => sharedStorage.delete(k),
      },
      fetch: async () => ({ ok: false, json: async () => ({}) }),
      Intl,
      Date,
      Math,
      Number,
      String,
      Array,
      Object,
      Set,
      Map,
      JSON,
      RegExp,
      Promise,
      Error,
      performance,
      console,
      setTimeout,
      clearTimeout,
      setInterval: () => 1,
      clearInterval() {},
    });
    windowObj.window = windowObj;
    windowObj.document = documentObj;
    windowObj.localStorage = ctx.localStorage;

    vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
    vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
    vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
    vm.runInContext(appCode, ctx, { filename: 'pwa/app.js' });

    return { dom: getEl, synthCalls };
  }

  // Boot 1: default speed = 1.00 ("1,00")
  const app1 = bootAppInstance();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(app1.dom('piper-speed-range').value, '1.00');
  assert.equal(app1.dom('piper-speed-value').textContent, '1,00');

  // Slide to 0.88 -> immediate UI update + immediate localStorage persistence without submit
  app1.dom('piper-speed-range').value = '0.88';
  app1.dom('piper-speed-range').dispatch('input');
  assert.equal(app1.dom('piper-speed-value').textContent, '0,88');
  const savedAfterInput = JSON.parse(sharedStorage.get('pauline_pwa_settings_v1'));
  assert.equal(savedAfterInput.piperSpeechSpeed, 0.88);

  // Boot 2 (simulated PWA close & reopen): restores 0.88 cleanly
  const app2 = bootAppInstance();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(app2.dom('piper-speed-range').value, '0.88');
  assert.equal(app2.dom('piper-speed-value').textContent, '0,88');

  // Click "Écouter un essai" -> Piper Worker receives lengthScale > 1.0 (1 / 0.88 = 1.136), noise untouched
  app2.dom('piper-speed-test-btn').dispatch('click');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(app2.synthCalls.length >= 1);
  const baselineNeutreScales = segmentExpressiveSpeech(
    "Bonjour ! Avec ce réglage, tu peux écouter facilement ma vitesse de parole.",
    'neutre'
  )[0].scales;
  const slowScales = app2.synthCalls[0].scales;
  assert.equal(slowScales.lengthScale, Number((baselineNeutreScales.lengthScale / 0.88).toFixed(3)));
  assert.equal(slowScales.noiseScale, baselineNeutreScales.noiseScale);
  assert.equal(slowScales.noiseW, baselineNeutreScales.noiseW);

  // Change slider immediately to 1.08 (faster) & click "Écouter un essai" again without reload
  app2.dom('piper-speed-range').value = '1.08';
  app2.dom('piper-speed-range').dispatch('input');
  assert.equal(app2.dom('piper-speed-value').textContent, '1,08');
  const prevCalls = app2.synthCalls.length;
  app2.dom('piper-speed-test-btn').dispatch('click');
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(app2.synthCalls.length > prevCalls);
  const fastScales = app2.synthCalls[prevCalls].scales;
  assert.equal(fastScales.lengthScale, Number((baselineNeutreScales.lengthScale / 1.08).toFixed(3)));
  assert.equal(fastScales.noiseScale, baselineNeutreScales.noiseScale);
  assert.equal(fastScales.noiseW, baselineNeutreScales.noiseW);
});


