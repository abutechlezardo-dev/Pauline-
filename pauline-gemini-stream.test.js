const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const MODULE_PATH = path.join(PWA_DIR, 'pauline-gemini-stream.js');

function loadInBrowserVm() {
  const code = fs.readFileSync(MODULE_PATH, 'utf8');
  const windowObj = {};
  const context = vm.createContext({
    window: windowObj,
    TextDecoder,
    console,
  });
  vm.runInContext(code, context, { filename: 'pwa/pauline-gemini-stream.js' });
  assert.ok(windowObj.PaulineGeminiStream, 'window.PaulineGeminiStream doit être exposé');
  return windowObj.PaulineGeminiStream;
}

const PaulineGeminiStream = loadInBrowserVm();
const {
  ALLOWED_EMOTIONS,
  normalizeEmotion,
  parseGeminiDurationMs,
  parseRetryAfterHeaderMs,
  extractGeminiErrorMetadata,
  createSseEventParser,
  extractGeminiSsePayload,
  createIncrementalJsonReplyParser,
  findFirstCompleteSentence,
  createGeminiStreamSession,
} = PaulineGeminiStream;

function makeSsePayload(text, extra = {}) {
  const parts = text !== null && text !== undefined ? [{ text }] : [];
  const candidate = {
    content: { role: 'model', parts },
    index: 0,
    ...(extra.candidate || {}),
  };
  if (extra.partsOverride) {
    candidate.content.parts = extra.partsOverride;
  }
  const body = {
    candidates: [candidate],
    ...(extra.root || {}),
  };
  return 'data: ' + JSON.stringify(body) + '\n\n';
}

function makeStopSse(extra = {}) {
  return (
    'data: ' +
    JSON.stringify({
      candidates: [
        {
          content: { role: 'model', parts: [{}] },
          finishReason: 'STOP',
          index: 0,
        },
      ],
      usageMetadata: {
        promptTokenCount: 42,
        candidatesTokenCount: 18,
        totalTokenCount: 60,
      },
      ...extra,
    }) +
    '\n\n'
  );
}

test('01. Exposition autonome sans DOM ni localStorage et compatibilité CommonJS', () => {
  const cjsApi = require(MODULE_PATH);
  assert.equal(typeof cjsApi.createGeminiStreamSession, 'function');
  assert.equal(typeof cjsApi.createSseEventParser, 'function');
  assert.equal(typeof cjsApi.createIncrementalJsonReplyParser, 'function');
  assert.equal(typeof cjsApi.findFirstCompleteSentence, 'function');
  assert.equal(ALLOWED_EMOTIONS.length, 10);
});

test('02. JSON complet classique reçu en plusieurs événements SSE', () => {
  const events = [];
  const session = createGeminiStreamSession({
    onFirstPhraseReady: (phrase) => events.push({ type: 'first', phrase }),
    onComplete: (st) => events.push({ type: 'complete', st }),
  });

  session.pushChunk(makeSsePayload('{"emotion":"joie",'));
  session.pushChunk(makeSsePayload('"reply":"Je viens tout juste de rentrer chez moi. '));
  assert.equal(events.filter((e) => e.type === 'first').length, 1);
  assert.equal(events[0].phrase, 'Je viens tout juste de rentrer chez moi.');

  session.pushChunk(makeSsePayload('Tu veux que je prépare un thé ?"}'));
  session.pushChunk(makeStopSse());
  const finalState = session.finish();

  assert.equal(finalState.succeeded, true);
  assert.equal(finalState.jsonValid, true);
  assert.equal(finalState.emotionValid, true);
  assert.equal(finalState.emotionValue, 'joie');
  assert.equal(finalState.finishReason, 'STOP');
  assert.equal(
    finalState.replyText,
    'Je viens tout juste de rentrer chez moi. Tu veux que je prépare un thé ?'
  );
});

test('03. JSON complet reçu en un seul fragment SSE', () => {
  const session = createGeminiStreamSession();
  const oneChunk =
    'data: ' +
    JSON.stringify({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              {
                text: '{"emotion":"tendresse","reply":"J\'ai beaucoup pensé à toi toute la journée. Raconte-moi comment ça s\'est passé."}',
              },
            ],
          },
          finishReason: 'STOP',
          index: 0,
        },
      ],
    }) +
    '\n\n';

  session.pushChunk(oneChunk);
  const st = session.finish();
  assert.equal(st.succeeded, true);
  assert.equal(st.jsonValid, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, "J'ai beaucoup pensé à toi toute la journée.");
  assert.equal(st.emotionValue, 'tendresse');
});

test('04. Fragment SSE et JSON coupés au milieu d’un mot et d’une ligne data:', () => {
  const session = createGeminiStreamSession();
  const fullSse =
    makeSsePayload('{"emotion":"rire","reply":"Tu me fais vraiment rire ') +
    makeSsePayload('avec tes histoires de chaton. ') +
    makeSsePayload('Continue comme ça !"}') +
    makeStopSse();

  // Découpe arbitraire de 7 caractères en 7 caractères (coupe mots, clés, "data:", "\n\n")
  for (let i = 0; i < fullSse.length; i += 7) {
    session.pushChunk(fullSse.slice(i, i + 7));
  }
  const st = session.finish();
  assert.equal(st.succeeded, true);
  assert.equal(st.emotionValue, 'rire');
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, 'Tu me fais vraiment rire avec tes histoires de chaton.');
  assert.equal(
    st.replyText,
    'Tu me fais vraiment rire avec tes histoires de chaton. Continue comme ça !'
  );
});

test('05. Fragment UTF-8 binaire coupé au milieu d’un caractère accentué', () => {
  const encoder = new TextEncoder();
  const rawSse =
    makeSsePayload('{"emotion":"joie","reply":"C\'est déjà l\'été à Saint-Pierre-des-Corps, ') +
    makeSsePayload('il fait très beau aujourd\'hui !"}') +
    makeStopSse();
  const bytes = encoder.encode(rawSse);

  // Vérifier qu'on coupe volontairement au milieu d'octets UTF-8 multi-octets
  const session = createGeminiStreamSession();
  for (let i = 0; i < bytes.length; i += 1) {
    session.pushChunk(bytes.slice(i, i + 1));
  }
  const st = session.finish();
  assert.equal(st.succeeded, true);
  assert.equal(
    st.replyText,
    "C'est déjà l'été à Saint-Pierre-des-Corps, il fait très beau aujourd'hui !"
  );
  assert.equal(st.firstPhraseReady, true);
  assert.equal(
    st.firstPhrase,
    "C'est déjà l'été à Saint-Pierre-des-Corps, il fait très beau aujourd'hui !"
  );
  assert.equal(st.replyText.includes('\uFFFD'), false);
});

test('06. Guillemets échappés dans la phrase sans faux arrêt du parseur', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload(
      '{"emotion":"surprise","reply":"Il m\'a répondu \\"oui tout de suite\\" devant tout le monde. '
    )
  );
  session.pushChunk(makeSsePayload('J\'en revenais pas !"}'));
  session.pushChunk(makeStopSse());
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, 'Il m\'a répondu "oui tout de suite" devant tout le monde.');
  assert.equal(
    st.replyText,
    'Il m\'a répondu "oui tout de suite" devant tout le monde. J\'en revenais pas !'
  );
});

test('07. Antislashs échappés (\\\\) avant guillemet ou lettre', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload(
      '{"emotion":"neutre","reply":"Le dossier est bien rangé dans C:\\\\Users\\\\Pauline\\\\Musique. '
    )
  );
  session.pushChunk(makeSsePayload('Tu le trouveras vite."}') + makeStopSse());
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, 'Le dossier est bien rangé dans C:\\Users\\Pauline\\Musique.');
  assert.equal(st.jsonValid, true);
});

test('08. Séquences \\n et \\uXXXX (y compris \\uXXXX coupé sur deux fragments)', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"tendresse","reply":"Bonne soir\\u00'));
  session.pushChunk(makeSsePayload('e9e mon c\\u0153ur, repose-toi bien.\\n'));
  session.pushChunk(makeSsePayload('À demain matin !"}'));
  session.pushChunk(makeStopSse());
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, 'Bonne soirée mon cœur, repose-toi bien.');
  assert.equal(st.replyText, 'Bonne soirée mon cœur, repose-toi bien.\nÀ demain matin !');
});

test('09. Paires de substituts Unicode (\\uD83D\\uDE0A) et emoji UTF-8 multi-octets coupé', () => {
  const encoder = new TextEncoder();
  const session = createGeminiStreamSession();
  // \uD83D\uDE0A coupé exactement entre les deux moitiés de la paire de substituts
  session.pushChunk(
    encoder.encode(
      makeSsePayload('{"emotion":"amour","reply":"Je suis tellement heureuse de t\'entendre \\uD83D')
    )
  );
  session.pushChunk(
    encoder.encode(makeSsePayload('\\uDE0A ! Tu me manquais beaucoup."}') + makeStopSse())
  );
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, "Je suis tellement heureuse de t'entendre 😊 !");
  assert.equal(st.replyText, "Je suis tellement heureuse de t'entendre 😊 ! Tu me manquais beaucoup.");
});

test('10. Virgules internes dans une phrase longue : aucune coupure prématurée avant la fin de phrase', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload('{"emotion":"neutre","reply":"Ce matin, ')
  );
  session.pushChunk(
    makeSsePayload("après avoir bu mon café sur le balcon, j'ai écouté un peu de jazz, ")
  );
  assert.equal(session.getState().firstPhraseReady, false);

  session.pushChunk(
    makeSsePayload('puis je suis partie travailler. ')
  );
  const mid = session.getState();
  assert.equal(mid.firstPhraseReady, true);
  assert.equal(
    mid.firstPhrase,
    "Ce matin, après avoir bu mon café sur le balcon, j'ai écouté un peu de jazz, puis je suis partie travailler."
  );

  session.pushChunk(makeSsePayload('Et toi ?"}') + makeStopSse());
  const st = session.finish();
  assert.equal(st.succeeded, true);
});

test('11. Réponse en plusieurs phrases : extraction stricte de la 1re phrase sans fuite de la 2e', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload(
      '{"emotion":"joie","reply":"J\'ai réussi ma recette de tarte aux pommes du premier coup ! '
    )
  );
  const mid = session.getState();
  assert.equal(mid.firstPhraseReady, true);
  assert.equal(mid.firstPhrase, "J'ai réussi ma recette de tarte aux pommes du premier coup !");
  assert.equal(mid.replyComplete, false);

  session.pushChunk(
    makeSsePayload('Tu pourras goûter quand tu passeras ce soir. J\'ai trop hâte !"}')
  );
  session.pushChunk(makeStopSse());
  const st = session.finish();
  assert.equal(st.succeeded, true);
  // firstPhrase doit rester immuable (1re phrase uniquement)
  assert.equal(st.firstPhrase, "J'ai réussi ma recette de tarte aux pommes du premier coup !");
  assert.match(st.replyText, /Tu pourras goûter/);
});

test('12. Emotion reçue avant reply : déclenchement anticipé immédiat à la 1re phrase complète', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"inquietude",'));
  assert.equal(session.getState().emotionComplete, true);
  assert.equal(session.getState().emotionValid, true);
  assert.equal(session.getState().emotionValue, 'inquietude');

  session.pushChunk(
    makeSsePayload('"reply":"Est-ce que tu es bien rentré sans problème sous cette pluie ? ')
  );
  const mid = session.getState();
  assert.equal(mid.firstPhraseReady, true);
  assert.equal(mid.firstPhrase, 'Est-ce que tu es bien rentré sans problème sous cette pluie ?');
  assert.equal(mid.replyComplete, false);

  session.pushChunk(makeSsePayload('Dis-moi dès que tu poses ton manteau."}') + makeStopSse());
  assert.equal(session.finish().succeeded, true);
});

test('13. Reply reçu avant emotion : bloque firstPhraseReady tant que emotion n’est pas validée', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload('{"reply":"J\'ai croisé Noémie dans l\'escalier tout à l\'heure. ')
  );
  let st = session.getState();
  assert.equal(st.emotionComplete, false);
  assert.equal(st.firstPhraseReady, false);

  session.pushChunk(makeSsePayload('Elle m\'a raconté sa semaine !",'));
  st = session.getState();
  assert.equal(st.replyComplete, true);
  assert.equal(st.emotionComplete, false);
  assert.equal(st.firstPhraseReady, false);

  session.pushChunk(makeSsePayload('"emotion":"rire"}'));
  st = session.getState();
  assert.equal(st.emotionComplete, true);
  assert.equal(st.emotionValid, true);
  assert.equal(st.emotionValue, 'rire');
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhrase, "J'ai croisé Noémie dans l'escalier tout à l'heure.");

  session.pushChunk(makeStopSse());
  assert.equal(session.finish().succeeded, true);
});

test('14. Emotion invalide : refuse l’extraction anticipée', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload(
      '{"emotion":"extatique_inconnue","reply":"Je suis ravie de te retrouver maintenant ! Et ensuite ?"}'
    )
  );
  session.pushChunk(makeStopSse());
  const st = session.finish();

  assert.equal(st.jsonValid, true);
  assert.equal(st.emotionComplete, true);
  assert.equal(st.emotionValid, false);
  assert.equal(st.emotionValue, null);
  assert.equal(st.firstPhraseReady, false);
  assert.equal(st.firstPhrase, null);
  assert.equal(normalizeEmotion('extatique_inconnue').valid, false);
});

test('15. Parties thought === true ignorées et jamais prononcées', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload(null, {
      partsOverride: [
        { thought: true, text: 'Analyse interne secrète: je dois répondre avec tendresse.' },
        { text: '{"emotion":"tendresse",' },
      ],
    })
  );
  session.pushChunk(
    makeSsePayload(null, {
      partsOverride: [
        { thought: true, text: 'Encore une pensée interne à ne surtout pas lire.' },
        { text: '"reply":"Je suis contente de prendre un moment avec toi ce soir."}' },
      ],
    })
  );
  session.pushChunk(makeStopSse());
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.thoughtPartsIgnored, 2);
  assert.equal(st.replyText, 'Je suis contente de prendre un moment avec toi ce soir.');
  assert.equal(st.replyText.includes('Analyse interne'), false);
  assert.equal(st.firstPhrase, 'Je suis contente de prendre un moment avec toi ce soir.');
});

test('16. Erreur 503 inline dans un flux SSE HTTP 200', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Bonjour mon cœur ! '));
  session.pushChunk(
    'data: ' +
      JSON.stringify({
        error: {
          code: 503,
          message: 'The model is overloaded. Please try again later.',
          status: 'UNAVAILABLE',
        },
      }) +
      '\n\n'
  );
  const st = session.finish();

  assert.equal(st.succeeded, false);
  assert.equal(st.errorCode, 'GEMINI_INLINE_ERROR');
  assert.match(st.error, /overloaded/i);
  assert.equal(st.jsonValid, false);
});

test('17. finishReason MAX_TOKENS et SAFETY refusent la réussite du flux', () => {
  const sessionMax = createGeminiStreamSession();
  sessionMax.pushChunk(
    makeSsePayload('{"emotion":"joie","reply":"J\'ai commencé une longue histoire passionnante.')
  );
  sessionMax.pushChunk(
    'data: ' +
      JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: ' Et soudain' }] },
            finishReason: 'MAX_TOKENS',
            index: 0,
          },
        ],
      }) +
      '\n\n'
  );
  const stMax = sessionMax.finish();
  assert.equal(stMax.succeeded, false);
  assert.equal(stMax.finishReason, 'MAX_TOKENS');
  assert.equal(stMax.errorCode, 'GEMINI_FINISH_REASON');
  assert.equal(stMax.jsonValid, false);

  const sessionSafety = createGeminiStreamSession();
  sessionSafety.pushChunk(
    'data: ' +
      JSON.stringify({
        promptFeedback: { blockReason: 'SAFETY' },
      }) +
      '\n\n'
  );
  const stSafety = sessionSafety.finish();
  assert.equal(stSafety.succeeded, false);
  assert.equal(stSafety.errorCode, 'GEMINI_BLOCKED');
});

test('18. JSON tronqué (fermeture prématurée sans } final) refusé', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"neutre","reply":"Je voulais juste te dire'));
  const st = session.finish();

  assert.equal(st.succeeded, false);
  assert.equal(st.jsonValid, false);
  assert.equal(st.replyComplete, false);
  assert.equal(st.firstPhraseReady, false);
  assert.equal(st.errorCode, 'TRUNCATED_JSON');
});

test('19. JSON invalide (texte brut, virgule traînante, syntaxe cassée) refusé sans fallback brut', () => {
  // Cas A : texte brut non JSON
  const sessionText = createGeminiStreamSession();
  sessionText.pushChunk(makeSsePayload('Coucou ! Comment vas-tu aujourd\'hui ?'));
  sessionText.pushChunk(makeStopSse());
  const stText = sessionText.finish();
  assert.equal(stText.succeeded, false);
  assert.equal(stText.jsonValid, false);
  assert.equal(stText.jsonInvalid, true);
  assert.equal(stText.firstPhraseReady, false);
  assert.equal(stText.errorCode, 'INVALID_JSON');

  // Cas B : virgule traînante JSON invalide
  const sessionTrailing = createGeminiStreamSession();
  sessionTrailing.pushChunk(
    makeSsePayload('{"emotion":"joie","reply":"Bonjour tout le monde !",}')
  );
  sessionTrailing.pushChunk(makeStopSse());
  const stTrailing = sessionTrailing.finish();
  assert.equal(stTrailing.succeeded, false);
  assert.equal(stTrailing.jsonValid, false);
  assert.equal(stTrailing.errorCode, 'INVALID_JSON');

  // Cas C : caractère de contrôle non échappé dans chaîne JSON
  const sessionCtrl = createGeminiStreamSession();
  sessionCtrl.pushChunk(
    'data: ' +
      JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: '{"emotion":"joie","reply":"Ligne 1\nLigne 2"}' }],
            },
            finishReason: 'STOP',
          },
        ],
      }) +
      '\n\n'
  );
  const stCtrl = sessionCtrl.finish();
  assert.equal(stCtrl.succeeded, false);
  assert.equal(stCtrl.jsonValid, false);
});

test('20. Réponse courte d’une seule phrase (< 30 car.) : retournée normalement à la complétion', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"amour","reply":"Coucou mon cœur !"}'));
  // Tant que finish() / validation finale n'est pas confirmé, une phrase <= 26 car. attend
  assert.equal(session.getState().firstPhraseReady, false);

  session.pushChunk(makeStopSse());
  const st = session.finish();
  assert.equal(st.succeeded, true);
  assert.equal(st.jsonValid, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhraseMode, 'complete_reply');
  assert.equal(st.firstPhrase, 'Coucou mon cœur !');
});

test('21. Début de réponse <= 26 caractères : respecte la fusion courte de la Phase 4', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Coucou ! '));
  assert.equal(session.getState().firstPhraseReady, false);

  // Encore <= 26 chars avec une petite phrase -> attend la suite pour fusion courte
  session.pushChunk(makeSsePayload('Ça va ? '));
  assert.equal(session.getState().firstPhraseReady, false);

  session.pushChunk(makeSsePayload('Je viens de finir ma journée à la cantine. '));
  const mid = session.getState();
  assert.equal(mid.firstPhraseReady, true);
  assert.equal(mid.firstPhraseMode, 'early_merged_sentences');
  assert.equal(mid.firstPhrase, 'Coucou ! Ça va ? Je viens de finir ma journée à la cantine.');

  session.pushChunk(makeSsePayload('Et toi ?"}') + makeStopSse());
  assert.equal(session.finish().succeeded, true);
});

test('22. Absence de ponctuation terminale : attend la fin complète puis retourne la réponse normale', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload('{"emotion":"tendresse","reply":"Oui mon cœur je suis tout à fait d\'accord avec toi"')
  );
  // Pas de ponctuation terminale pendant le stream
  assert.equal(session.getState().firstPhraseReady, false);

  session.pushChunk(makeSsePayload('}') + makeStopSse());
  const st = session.finish();
  assert.equal(st.succeeded, true);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(st.firstPhraseMode, 'complete_reply');
  assert.equal(st.firstPhrase, "Oui mon cœur je suis tout à fait d'accord avec toi");
});

test('23. Annulation du flux : bloque les fragments ultérieurs et refuse toute réussite', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Bonjour mon cœur, '));
  const cancelledState = session.cancel('barge_in');
  assert.equal(cancelledState.cancelled, true);
  assert.equal(cancelledState.errorCode, 'STREAM_CANCELLED');
  assert.equal(cancelledState.firstPhraseReady, false);

  // Un chunk qui arriverait tardivement après annulation ne doit rien déclencher
  session.pushChunk(makeSsePayload('comment s\'est passée ta journée entière ?"}'));
  session.pushChunk(makeStopSse());
  const finalState = session.finish();
  assert.equal(finalState.cancelled, true);
  assert.equal(finalState.succeeded, false);
  assert.equal(finalState.firstPhraseReady, false);
});

test('24. Séparateurs CRLF (\\r\\n\\r\\n) y compris \\r et \\n séparés entre deux fragments', () => {
  const session = createGeminiStreamSession();
  const payload1 = JSON.stringify({
    candidates: [
      { content: { role: 'model', parts: [{ text: '{"emotion":"joie","reply":"Bonjour ! ' }] } },
    ],
  });
  const payload2 = JSON.stringify({
    candidates: [
      {
        content: {
          role: 'model',
          parts: [{ text: 'Il fait un grand soleil sur Saint-Pierre-des-Corps aujourd\'hui."}' }],
        },
        finishReason: 'STOP',
      },
    ],
  });

  session.pushChunk('data: ' + payload1 + '\r\n\r');
  session.pushChunk('\ndata: ' + payload2 + '\r\n\r\n');
  const st = session.finish();

  assert.equal(st.succeeded, true);
  assert.equal(st.sseEventCount, 2);
  assert.equal(st.firstPhraseReady, true);
  assert.equal(
    st.firstPhrase,
    "Bonjour ! Il fait un grand soleil sur Saint-Pierre-des-Corps aujourd'hui."
  );
});

test('25. Absence totale de fuite de syntaxe JSON dans firstPhrase', () => {
  const parser = createIncrementalJsonReplyParser();
  const fragments = [
    '  {\n  "emotion" : "contrariete" ,\n',
    '  "reply" : "Franchement, j\'ai trouvé ça un peu \\"limite\\" comme remarque. ',
    'On en reparle ce soir tranquillement." \n }  ',
  ];
  fragments.forEach((f) => parser.push(f));
  const jState = parser.finish();
  assert.equal(jState.jsonValid, true);

  const res = findFirstCompleteSentence(jState.replyDecodedBuffer, {
    isReplyComplete: false,
    emotionComplete: jState.emotionComplete,
    emotionValid: jState.emotionValid,
  });
  assert.equal(res.ready, true);
  assert.equal(res.firstPhrase, 'Franchement, j\'ai trouvé ça un peu "limite" comme remarque.');
  assert.equal(/[{}\\]|"emotion"|"reply"/.test(res.firstPhrase), false);
});

test('26. Ponctuation décimale et abréviations françaises : aucune fausse coupure', () => {
  // Décimal coupé juste après le point entre deux fragments
  const sessionDec = createGeminiStreamSession();
  sessionDec.pushChunk(
    makeSsePayload('{"emotion":"neutre","reply":"Il fait déjà 14.')
  );
  assert.equal(sessionDec.getState().firstPhraseReady, false);

  sessionDec.pushChunk(
    makeSsePayload('5 degrés ce matin dans le jardin. On sort marcher ?"}') + makeStopSse()
  );
  const stDec = sessionDec.finish();
  assert.equal(stDec.firstPhrase, 'Il fait déjà 14.5 degrés ce matin dans le jardin.');

  // Abréviations courantes (M., Dr., etc.) ne doivent pas déclencher de fausse coupure
  const abbrRes = findFirstCompleteSentence(
    "J'ai croisé M. Dupont devant le cabinet du Dr. Martin, etc. dans le quartier. Ensuite je suis rentrée.",
    { isReplyComplete: false, emotionComplete: true, emotionValid: true }
  );
  assert.equal(abbrRes.ready, true);
  assert.equal(
    abbrRes.firstPhrase,
    "J'ai croisé M. Dupont devant le cabinet du Dr. Martin, etc. dans le quartier."
  );
});

test('27. Flux sans finishReason STOP (ex. HTTP 200 fermé prématurément) refusé', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    makeSsePayload('{"emotion":"neutre","reply":"Tout semble complet en apparence ici."}')
  );
  // Pas de chunk avec finishReason: "STOP"
  const st = session.finish();
  assert.equal(st.succeeded, false);
  assert.equal(st.errorCode, 'MISSING_FINISH_REASON');
});

test('28. Marqueur [DONE], événements sans texte et commentaires SSE ignorés proprement', () => {
  const seen = [];
  let doneCount = 0;
  const sse = createSseEventParser({
    onEvent: (e) => seen.push(e),
    onDone: () => {
      doneCount += 1;
    },
  });

  sse.push(': keepalive comment\n\n');
  sse.push('event: ping\ndata:   \n\n');
  sse.push(makeSsePayload('{"emotion":"neutre","reply":"Salut !"}'));
  sse.push('data: [DONE]\n\n');
  sse.finish();

  assert.equal(seen.length, 1);
  assert.equal(doneCount, 1);

  const emptyParts = extractGeminiSsePayload({
    candidates: [{ content: { role: 'model', parts: [{}] }, index: 0 }],
  });
  assert.equal(emptyParts.ok, true);
  assert.equal(emptyParts.text, '');
});

test('29. Propriétés JSON supplémentaires et consumeStream avec ReadableStream simulé', async () => {
  const encoder = new TextEncoder();
  const sseChunks = [
    encoder.encode(
      makeSsePayload('{"meta":{"trace":1,"tags":["a","b"]},"emotion":"joyeuse",')
    ),
    encoder.encode(
      makeSsePayload('"reply":"C\'est une magnifique journée pour aller se promener au parc ! ')
    ),
    encoder.encode(makeSsePayload('Tu prends une veste ?"}') + makeStopSse()),
  ];

  let idx = 0;
  const fakeReadable = {
    getReader() {
      return {
        async read() {
          if (idx >= sseChunks.length) return { done: true, value: undefined };
          const value = sseChunks[idx];
          idx += 1;
          return { done: false, value };
        },
        releaseLock() {},
      };
    },
  };

  const session = createGeminiStreamSession();
  const finalState = await session.consumeStream(fakeReadable);

  assert.equal(finalState.succeeded, true);
  assert.equal(finalState.emotionValue, 'joie'); // alias normalisé "joyeuse" -> "joie"
  assert.equal(
    finalState.firstPhrase,
    "C'est une magnifique journée pour aller se promener au parc !"
  );
  const diag = session.getDiagnostics();
  assert.equal(diag.replyChars, finalState.replyText.length);
  assert.equal(JSON.stringify(diag).includes('magnifique'), false);
});

test('30. Fermeture prématurée explicite (premature: true) et erreur SSE malformée', () => {
  const s1 = createGeminiStreamSession();
  s1.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Début normal...'));
  const st1 = s1.finish({ premature: true });
  assert.equal(st1.succeeded, false);
  assert.equal(st1.errorCode, 'STREAM_PREMATURE_CLOSE');

  const s2 = createGeminiStreamSession();
  s2.pushChunk('data: {not-valid-sse-json\n\n');
  const st2 = s2.finish();
  assert.equal(st2.succeeded, false);
  assert.equal(st2.errorCode, 'SSE_JSON_PARSE_ERROR');
  assert.equal(st2.streamEndStatus, 'error');
});

test('31. Erreurs inline (429, 503, 400, 401/403 et champs absents) propagées sans message brut dans getDiagnostics()', () => {
  const cases = [
    { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exhausted for secret project xyz' },
    { code: 503, status: 'UNAVAILABLE', message: 'Model overloaded right now' },
    { code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid field in request' },
    { code: 401, status: 'UNAUTHENTICATED', message: 'Invalid API key sk-secret-123' },
    { code: 403, status: 'PERMISSION_DENIED', message: 'Permission denied on resource' },
  ];

  for (const c of cases) {
    const session = createGeminiStreamSession();
    session.pushChunk(
      'data: ' +
        JSON.stringify({
          error: { code: c.code, status: c.status, message: c.message },
        }) +
        '\n\n'
    );
    const st = session.finish();
    const diag = session.getDiagnostics();

    assert.equal(st.succeeded, false);
    assert.equal(diag.errorCode, 'GEMINI_INLINE_ERROR');
    assert.equal(diag.httpStatus, c.code);
    assert.equal(diag.apiStatus, c.status);
    assert.equal(diag.apiCode, c.code);
    assert.equal(diag.streamEndStatus, 'error');
    assert.equal(diag.error, undefined);
    assert.equal(JSON.stringify(diag).includes(c.message), false);
    assert.equal(JSON.stringify(diag).includes('sk-secret-123'), false);
  }

  // Champs techniques absents -> valeurs nulles sans sous-code inventé
  const sessionMissing = createGeminiStreamSession();
  sessionMissing.pushChunk(
    'data: ' + JSON.stringify({ error: { message: 'Opaque backend failure text' } }) + '\n\n'
  );
  sessionMissing.finish();
  const diagMissing = sessionMissing.getDiagnostics();
  assert.equal(diagMissing.errorCode, 'GEMINI_INLINE_ERROR');
  assert.equal(diagMissing.httpStatus, null);
  assert.equal(diagMissing.apiStatus, null);
  assert.equal(diagMissing.apiCode, null);
  assert.equal(diagMissing.streamEndStatus, 'error');
  assert.equal(JSON.stringify(diagMissing).includes('Opaque backend failure text'), false);
});

test('32. SAFETY après fragments textuels avec safetyRatings et usageMetadata : métadonnées non textuelles exactes', () => {
  const session = createGeminiStreamSession();
  const partialJson = '{"emotion":"tendresse","reply":"Texte sensible partiel secret ';
  session.pushChunk(
    'data: ' +
      JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Pensée interne confidentielle 1' },
                { text: partialJson },
              ],
            },
            safetyRatings: [
              { category: 'HARM_CATEGORY_HARASSMENT', probability: 'NEGLIGIBLE', blocked: false },
            ],
            index: 0,
          },
        ],
        usageMetadata: { promptTokenCount: 112, thoughtsTokenCount: 84 },
      }) +
      '\n\n'
  );
  session.pushChunk(
    'data: ' +
      JSON.stringify({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ thought: true, text: 'Pensée interne confidentielle 2' }],
            },
            finishReason: 'SAFETY',
            safetyRatings: [
              { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true },
            ],
            index: 0,
          },
        ],
        usageMetadata: {
          promptTokenCount: 112,
          candidatesTokenCount: 9,
          totalTokenCount: 205,
          thoughtsTokenCount: 84,
        },
      }) +
      '\n\n'
  );

  const st = session.finish();
  const diag = session.getDiagnostics();

  assert.equal(st.succeeded, false);
  assert.equal(st.errorCode, 'GEMINI_FINISH_REASON');
  assert.equal(diag.errorCode, 'GEMINI_FINISH_REASON');
  assert.equal(diag.finishReason, 'SAFETY');
  assert.equal(diag.streamEndStatus, 'error');
  assert.equal(diag.safetyBlocked, true);
  assert.deepEqual(Array.from(diag.safetyCategories), [
    'HARM_CATEGORY_HARASSMENT',
    'HARM_CATEGORY_SEXUALLY_EXPLICIT',
  ]);
  assert.deepEqual(Array.from(diag.safetyBlockedCategories), ['HARM_CATEGORY_SEXUALLY_EXPLICIT']);
  assert.deepEqual(JSON.parse(JSON.stringify(diag.safetyRatings)), [
    { category: 'HARM_CATEGORY_HARASSMENT', probability: 'NEGLIGIBLE', blocked: false },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', probability: 'HIGH', blocked: true },
  ]);
  assert.equal(diag.thoughtPartsIgnored, 2);
  assert.equal(diag.promptTokenCount, 112);
  assert.equal(diag.candidatesTokenCount, 9);
  assert.equal(diag.thoughtsTokenCount, 84);
  assert.equal(diag.partialReplyChars, 'Texte sensible partiel secret '.length);
  assert.equal(JSON.stringify(diag).includes('Texte sensible'), false);
  assert.equal(JSON.stringify(diag).includes('Pensée interne'), false);
});

test('33. SAFETY sans safetyRatings ni usageMetadata : valeurs nulles/vides propres et safetyBlocked=true', () => {
  const sessionCand = createGeminiStreamSession();
  sessionCand.pushChunk(makeSsePayload('{"emotion":"neutre","reply":"Début tronqué'));
  sessionCand.pushChunk(
    'data: ' +
      JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{}] }, finishReason: 'SAFETY', index: 0 }],
      }) +
      '\n\n'
  );
  sessionCand.finish();
  const diagCand = sessionCand.getDiagnostics();

  assert.equal(diagCand.errorCode, 'GEMINI_FINISH_REASON');
  assert.equal(diagCand.finishReason, 'SAFETY');
  assert.equal(diagCand.safetyBlocked, true);
  assert.deepEqual(Array.from(diagCand.safetyCategories), []);
  assert.deepEqual(Array.from(diagCand.safetyBlockedCategories), []);
  assert.deepEqual(JSON.parse(JSON.stringify(diagCand.safetyRatings)), []);
  assert.equal(diagCand.usageMetadata, null);
  assert.equal(diagCand.promptTokenCount, null);
  assert.equal(diagCand.candidatesTokenCount, null);
  assert.equal(diagCand.thoughtsTokenCount, null);
  assert.equal(diagCand.partialReplyChars, 'Début tronqué'.length);

  const sessionPrompt = createGeminiStreamSession();
  sessionPrompt.pushChunk(
    'data: ' +
      JSON.stringify({
        promptFeedback: {
          blockReason: 'SAFETY',
          safetyRatings: [
            { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', probability: 'HIGH', blocked: true },
          ],
        },
      }) +
      '\n\n'
  );
  sessionPrompt.finish();
  const diagPrompt = sessionPrompt.getDiagnostics();
  assert.equal(diagPrompt.errorCode, 'GEMINI_BLOCKED');
  assert.equal(diagPrompt.finishReason, 'SAFETY');
  assert.equal(diagPrompt.safetyBlocked, true);
  assert.deepEqual(Array.from(diagPrompt.safetyCategories), ['HARM_CATEGORY_DANGEROUS_CONTENT']);
  assert.deepEqual(Array.from(diagPrompt.safetyBlockedCategories), ['HARM_CATEGORY_DANGEROUS_CONTENT']);
});

test('34. Succès SSE : partialReplyChars vaut 0, streamEndStatus vaut success et usageMetadata propagé', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Coucou mon cœur, ça va ?"}'));
  session.pushChunk(makeStopSse({ usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 12, thoughtsTokenCount: 7, totalTokenCount: 59 } }));
  const st = session.finish();
  const diag = session.getDiagnostics();

  assert.equal(st.succeeded, true);
  assert.equal(diag.streamEndStatus, 'success');
  assert.equal(diag.partialReplyChars, 0);
  assert.equal(diag.replyChars, 'Coucou mon cœur, ça va ?'.length);
  assert.equal(diag.promptTokenCount, 40);
  assert.equal(diag.candidatesTokenCount, 12);
  assert.equal(diag.thoughtsTokenCount, 7);
  assert.equal(diag.safetyBlocked, false);
});

test('35. Annulation SSE : streamEndStatus=cancelled et partialReplyChars conservé sans texte brut', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(makeSsePayload('{"emotion":"joie","reply":"Fragment avant coupure'));
  session.cancel('user_hangup');
  const diag = session.getDiagnostics();

  assert.equal(diag.cancelled, true);
  assert.equal(diag.errorCode, 'STREAM_CANCELLED');
  assert.equal(diag.streamEndStatus, 'cancelled');
  assert.equal(diag.partialReplyChars, 'Fragment avant coupure'.length);
  assert.equal(JSON.stringify(diag).includes('Fragment avant coupure'), false);
});

test('36. Parsing RetryInfo, ErrorInfo, QuotaFailure, Retry-After et quota journalier sans fuite de message', () => {
  assert.equal(parseGeminiDurationMs('1.5s'), 1500);
  assert.equal(parseGeminiDurationMs('350ms'), 350);
  assert.equal(parseGeminiDurationMs('25s'), 25000);
  assert.equal(parseGeminiDurationMs('invalid'), null);

  assert.equal(parseRetryAfterHeaderMs('2'), 2000);
  const fixedNow = Date.UTC(2026, 11, 16, 12, 0, 0);
  assert.equal(parseRetryAfterHeaderMs('Wed, 16 Dec 2026 12:00:03 GMT', fixedNow), 3000);

  const metaPerMinute = extractGeminiErrorMetadata(
    {
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: 'Rate limit exceeded for secret-project-id',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.8s' },
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'RATE_LIMIT_EXCEEDED',
            metadata: { quota_metric: 'generativelanguage.googleapis.com/generate_content_requests' },
          },
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [
              {
                quotaMetric: 'generativelanguage.googleapis.com/generate_content_requests',
                quotaId: 'GenerateRequestsPerMinutePerProjectPerModel',
              },
            ],
          },
        ],
      },
    },
    { httpStatus: 429 }
  );
  assert.equal(metaPerMinute.httpStatus, 429);
  assert.equal(metaPerMinute.apiStatus, 'RESOURCE_EXHAUSTED');
  assert.equal(metaPerMinute.retryDelayMs, 1800);
  assert.equal(metaPerMinute.errorReason, 'RATE_LIMIT_EXCEEDED');
  assert.equal(metaPerMinute.quotaId, 'GenerateRequestsPerMinutePerProjectPerModel');
  assert.equal(metaPerMinute.isDailyQuota, false);
  assert.equal(JSON.stringify(metaPerMinute).includes('secret-project-id'), false);

  const metaDaily = extractGeminiErrorMetadata(
    {
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: 'Quota exceeded',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '1.2s' },
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [
              {
                quotaMetric: 'generativelanguage.googleapis.com/requests_per_day',
                quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
              },
            ],
          },
        ],
      },
    },
    { httpStatus: 429 }
  );
  assert.equal(metaDaily.retryDelayMs, 1200);
  assert.equal(metaDaily.isDailyQuota, true);
  assert.equal(metaDaily.quotaId, 'GenerateRequestsPerDayPerProjectPerModel-FreeTier');

  const metaHeader = extractGeminiErrorMetadata(
    { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Too many requests' } },
    { httpStatus: 429, retryAfterHeader: '3' }
  );
  assert.equal(metaHeader.retryDelayMs, 3000);
});

test('37. Erreur inline SSE 429 avec RetryInfo et ErrorInfo propagée sans texte brut dans getDiagnostics()', () => {
  const session = createGeminiStreamSession();
  session.pushChunk(
    'data: ' +
      JSON.stringify({
        error: {
          code: 429,
          status: 'RESOURCE_EXHAUSTED',
          message: 'Private internal error message must never leak',
          details: [
            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '2.2s' },
            { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'RATE_LIMIT' },
          ],
        },
      }) +
      '\n\n'
  );
  session.finish();
  const diag = session.getDiagnostics();
  assert.equal(diag.errorCode, 'GEMINI_INLINE_ERROR');
  assert.equal(diag.httpStatus, 429);
  assert.equal(diag.apiStatus, 'RESOURCE_EXHAUSTED');
  assert.equal(diag.retryDelayMs, 2200);
  assert.equal(diag.errorReason, 'RATE_LIMIT');
  assert.equal(diag.isDailyQuota, false);
  assert.equal(JSON.stringify(diag).includes('Private internal error message'), false);
});


