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

const { normalizeFrenchForSpeech, segmentExpressiveSpeech } = loadPaulineSpeech();

function assertExactTextPreserved(inputText, segments, label = '') {
  assert.ok(Array.isArray(segments) && segments.length > 0, `${label}: segments must be non-empty`);
  segments.forEach((seg, idx) => {
    assert.ok(seg && typeof seg.text === 'string' && seg.text.trim().length > 0, `${label}: seg ${idx} must be non-empty`);
    assert.ok(/[\p{L}\p{N}]/u.test(seg.text), `${label}: seg ${idx} must contain alphanumeric characters`);
  });
  const reconstructed = segments.map((s) => s.text.trim()).join(' ').replace(/\s+/g, ' ').trim();
  const expected = inputText.replace(/\s+/g, ' ').trim();
  assert.equal(reconstructed, expected, `${label}: exact words and punctuation order must be preserved`);
  assert.equal(segments[segments.length - 1].pauseAfterMs, 0, `${label}: last segment must have pauseAfterMs=0`);
}

test('Première phrase courte « Coucou mon cœur ! » seule', () => {
  const normalized = normalizeFrenchForSpeech('Coucou mon cœur !', { emotion: 'joie' });
  const segs = segmentExpressiveSpeech(normalized, 'joie');
  assert.equal(segs.length, 1);
  assert.equal(segs[0].text, 'Coucou mon cœur!');
  assert.equal(segs[0].kind, 'exclamation');
  assert.equal(segs[0].pauseAfterMs, 0);
});

test('Ouverture courte suivie d\'une phrase longue : segment 0 et segment 1 équilibrés sans dépassement excessif', () => {
  const rawWithEarlyComma =
    "Coucou mon cœur ! Je viens de rentrer à la maison, j'ai préparé un bon thé chaud pour nous, et je t'attends tranquillement sur le canapé.";
  const norm1 = normalizeFrenchForSpeech(rawWithEarlyComma, { emotion: 'tendresse' });
  const segs1 = segmentExpressiveSpeech(norm1, 'tendresse');
  assertExactTextPreserved(norm1, segs1, 'short opener + multi-clause');
  assert.ok(segs1.length >= 2);
  assert.ok(segs1[0].text.length >= 35 && segs1[0].text.length <= 54, `seg0 length=${segs1[0].text.length}`);
  assert.ok(segs1[1].text.length <= 110, `seg1 length=${segs1[1].text.length}`);

  const rawWithMidComma =
    "Coucou mon cœur ! Comment s'est passée ta journée au travail aujourd'hui, parce que moi j'avais vraiment hâte de te retrouver ce soir ?";
  const norm2 = normalizeFrenchForSpeech(rawWithMidComma, { emotion: 'joie' });
  const segs2 = segmentExpressiveSpeech(norm2, 'joie');
  assertExactTextPreserved(norm2, segs2, 'short opener + long question');
  assert.ok(segs2.length >= 2);
  assert.ok(segs2[0].text.length <= 54, `seg0 length=${segs2[0].text.length}`);
  assert.ok(segs2[1].text.length <= 110, `seg1 length=${segs2[1].text.length}`);
  assert.equal(segs2[segs2.length - 1].kind, 'question');
});

test('Première phrase naturelle de 30 à 45 caractères : reste autonome comme segment 0 sans fusion automatique', () => {
  const raw = "Je viens tout juste de rentrer chez moi. Tu veux qu'on se prépare un bon petit dîner tous les deux ce soir ?";
  const norm = normalizeFrenchForSpeech(raw, { emotion: 'neutre' });
  const segs = segmentExpressiveSpeech(norm, 'neutre');
  assertExactTextPreserved(norm, segs, '30-45 char first sentence');
  assert.equal(segs.length, 2);
  assert.equal(segs[0].text, 'Je viens tout juste de rentrer chez moi.');
  assert.equal(segs[0].kind, 'statement');
  assert.equal(segs[1].text, "Tu veux qu'on se prépare un bon petit dîner tous les deux ce soir?");
  assert.equal(segs[1].kind, 'question');

  const raw2 = "Tu as passé une bonne journée aujourd'hui ? Moi j'ai pensé à toi pendant toute la réunion.";
  const norm2 = normalizeFrenchForSpeech(raw2, { emotion: 'joie' });
  const segs2 = segmentExpressiveSpeech(norm2, 'joie');
  assertExactTextPreserved(norm2, segs2, '43 char question + statement');
  assert.equal(segs2.length, 2);
  assert.equal(segs2[0].text, "Tu as passé une bonne journée aujourd'hui?");
  assert.equal(segs2[0].kind, 'question');
});

test('Première phrase longue de 120 à 160 caractères avec plusieurs propositions : coupe naturelle pour seg 0 et seg 1', () => {
  const raw =
    "J'ai pris mon café tranquillement sur le balcon ce matin, mais il faisait encore un peu frais, alors je suis vite rentrée me mettre au chaud sous le plaid.";
  const norm = normalizeFrenchForSpeech(raw, { emotion: 'tendresse' });
  const segs = segmentExpressiveSpeech(norm, 'tendresse');
  assertExactTextPreserved(norm, segs, '153 char multi-clause');
  assert.equal(segs.length, 3);
  assert.equal(segs[0].text, "J'ai pris mon café tranquillement");
  assert.equal(segs[0].kind, 'clause');
  assert.equal(segs[1].text, 'sur le balcon ce matin, mais il faisait encore un peu frais,');
  assert.equal(segs[1].kind, 'clause');
  assert.equal(segs[2].text, 'alors je suis vite rentrée me mettre au chaud sous le plaid.');
  assert.equal(segs[2].kind, 'statement');
});

test('Connecteurs naturels reconnus : mais, alors, parce que, donc, puis, et', () => {
  const connectorSamples = [
    "Je voulais sortir faire un grand tour au marché ce matin, mais la pluie s'est mise à tomber juste avant que je parte de l'appartement.",
    "J'avais oublié mon parapluie dans l'entrée de l'immeuble, alors je suis remontée en courant avant de reprendre mon bus vers le centre.",
    "Je suis vraiment ravie de pouvoir te parler tranquillement ce soir, parce que ma journée était assez chargée et un peu stressante au bureau.",
    "Le dossier important a enfin été validé par le client ce matin, donc je vais pouvoir souffler un peu et profiter de notre soirée ensemble.",
    "Je suis passée prendre des croissants tout chauds à la boulangerie, puis j'ai acheté du jus d'orange frais pour notre petit déjeuner demain.",
    "Nous avons préparé une grande salade avec des tomates du jardin, et nous avons même gardé une petite part de tarte aux pommes pour plus tard.",
  ];

  for (const sample of connectorSamples) {
    const norm = normalizeFrenchForSpeech(sample, { emotion: 'neutre' });
    const segs = segmentExpressiveSpeech(norm, 'neutre');
    assertExactTextPreserved(norm, segs, sample.slice(0, 35));
    assert.ok(segs.length >= 2, `Expected natural split for: ${sample}`);
    assert.ok(segs[0].text.length >= 24 && segs[0].text.length <= 54, `seg0=${segs[0].text}`);
    assert.ok(segs[1].text.length <= 110, `seg1=${segs[1].text}`);
  }
});

test('Question longue et exclamation longue : découpées naturellement tout en préservant le kind final', () => {
  const longQuestion =
    "Est-ce que tu penses qu'on aura assez de temps demain soir, parce que j'aimerais bien qu'on passe voir mes parents puis qu'on dîne tranquillement ensemble ?";
  const normQ = normalizeFrenchForSpeech(longQuestion, { emotion: 'neutre' });
  const segsQ = segmentExpressiveSpeech(normQ, 'neutre');
  assertExactTextPreserved(normQ, segsQ, 'long question');
  assert.ok(segsQ.length >= 2);
  assert.ok(segsQ[0].text.length <= 54);
  assert.equal(segsQ[0].kind, 'clause');
  assert.equal(segsQ[segsQ.length - 1].kind, 'question');
  assert.ok(segsQ[segsQ.length - 1].audioProfile.terminalRateDelta > 0);

  const longExclamation =
    "Je suis tellement contente de t'entendre enfin ce soir, parce que ma journée au travail était vraiment longue, mais savoir qu'on se parle me redonne le sourire !";
  const normE = normalizeFrenchForSpeech(longExclamation, { emotion: 'joie' });
  const segsE = segmentExpressiveSpeech(normE, 'joie');
  assertExactTextPreserved(normE, segsE, 'long exclamation');
  assert.ok(segsE.length >= 2);
  assert.ok(segsE[0].text.length <= 54);
  assert.equal(segsE[0].kind, 'clause');
  assert.equal(segsE[segsE.length - 1].kind, 'exclamation');
});

test('Texte sans virgule exploitable : premier segment court à frontière de mot, jamais « Oui, » isolé', () => {
  const noBoundary =
    "Je crois vraiment que notre petite balade de dimanche dernier au bord du canal était un moment absolument merveilleux.";
  const normNo = normalizeFrenchForSpeech(noBoundary, { emotion: 'tendresse' });
  const segsNo = segmentExpressiveSpeech(normNo, 'tendresse');
  assertExactTextPreserved(normNo, segsNo, 'no natural boundary');
  assert.ok(segsNo.length >= 2 && segsNo[0].text.length <= 54, 'RTF>1: seg0 court même sans virgule');

  const earlyOui =
    "Oui, je voulais vraiment te dire que j'ai pensé à toi toute la matinée pendant ma longue réunion de service au bureau.";
  const normOui = normalizeFrenchForSpeech(earlyOui, { emotion: 'neutre' });
  const segsOui = segmentExpressiveSpeech(normOui, 'neutre');
  assertExactTextPreserved(normOui, segsOui, 'early comma Oui,');
  assert.ok(segsOui[0].text.length > 20 && segsOui[0].text.length <= 54, 'Must never isolate "Oui," as segment 0');

  const earlyTuSais =
    "Tu sais, je pense sincèrement que notre prochain week-end à la campagne va nous faire un bien fou à tous les deux.";
  const normTuSais = normalizeFrenchForSpeech(earlyTuSais, { emotion: 'amour' });
  const segsTuSais = segmentExpressiveSpeech(normTuSais, 'amour');
  assertExactTextPreserved(normTuSais, segsTuSais, 'early comma Tu sais,');
  assert.ok(segsTuSais[0].text.length > 20 && segsTuSais[0].text.length <= 54, 'Must never isolate "Tu sais," as segment 0');
});

test('Textes très courts et entrées vides : aucun segment vide', () => {
  assert.equal(segmentExpressiveSpeech('', 'neutre').length, 0);
  assert.equal(segmentExpressiveSpeech('   ...  ', 'neutre').length, 0);

  for (const tiny of ['Oui.', 'Allô ?', 'D’accord !', 'Oh…']) {
    const norm = normalizeFrenchForSpeech(tiny, { emotion: 'neutre' });
    const segs = segmentExpressiveSpeech(norm, 'neutre');
    assertExactTextPreserved(norm, segs, tiny);
    assert.equal(segs.length, 1);
  }
});

test('Texte de plusieurs phrases : segments 2 et suivants conservent le comportement historique', () => {
  const text =
    "J'ai passé une matinée plutôt calme au bureau avec mes collègues. Ensuite j'ai déjeuné vite fait au soleil sur le banc du square. Puis j'ai pris le temps de lire mon roman dans le salon, mais le facteur a sonné juste au meilleur passage de l'histoire. Tu devines ce qu'il y avait dedans ?";
  const norm = normalizeFrenchForSpeech(text, { emotion: 'joie' });
  const segs = segmentExpressiveSpeech(norm, 'joie');
  assertExactTextPreserved(norm, segs, 'multi-sentence with long tail sentence');

  // Seg 0 and Seg 1 stay separate and compact
  assert.equal(segs[0].text, "J'ai passé une matinée plutôt calme au bureau");
  assert.equal(segs[1].text, "avec mes collègues. Ensuite j'ai déjeuné vite fait au soleil sur le banc du square.");
  // Seg 2 (index 2) stays intact between 90 and 160 chars, proving segment 2+ thresholds remain 160/185
  assert.ok(segs[2].text.length > 90 && segs[2].text.length <= 160, `seg2 len=${segs[2].text.length}`);
  assert.equal(segs[3].text, "Tu devines ce qu'il y avait dedans?");

  // Short sentences in positions 2 and 3 still merge up to SHORT_MERGE_MAX_CHARS (95)
  const mergeTailText =
    "J'ai terminé ma journée de travail plus tôt. Tu sais quoi ? J'ai croisé ton meilleur ami devant la boulangerie. Il passait justement devant la gare. Il m'a dit bonjour !";
  const normMerge = normalizeFrenchForSpeech(mergeTailText, { emotion: 'joie' });
  const segsMerge = segmentExpressiveSpeech(normMerge, 'joie');
  assertExactTextPreserved(normMerge, segsMerge, 'tail short merge preserved');
  assert.equal(segsMerge[0].text, "J'ai terminé ma journée de travail plus tôt.");
  assert.equal(segsMerge[1].text, "Tu sais quoi? J'ai croisé ton meilleur ami devant la boulangerie. Il passait justement devant la gare.");
  assert.equal(segsMerge[2].text, "Il m'a dit bonjour!");
});

test('Émotions et vitesse de parole conservées sans altération après optimisation', () => {
  const sample =
    "J'ai pris mon café tranquillement sur le balcon ce matin, mais il faisait encore un peu frais, alors je suis vite rentrée.";
  const norm = normalizeFrenchForSpeech(sample, { emotion: 'tristesse' });
  const segsDefault = segmentExpressiveSpeech(norm, 'tristesse', { speechSpeed: 1.0 });
  const segsFast = segmentExpressiveSpeech(norm, 'tristesse', { speechSpeed: 1.08 });

  assert.equal(segsDefault.length, segsFast.length);
  for (let i = 0; i < segsDefault.length; i += 1) {
    assert.equal(segsFast[i].text, segsDefault[i].text);
    assert.equal(segsFast[i].kind, segsDefault[i].kind);
    assert.equal(segsFast[i].scales.noiseScale, segsDefault[i].scales.noiseScale);
    assert.equal(segsFast[i].scales.noiseW, segsDefault[i].scales.noiseW);
    assert.deepEqual(segsFast[i].audioProfile, segsDefault[i].audioProfile);
    assert.ok(segsFast[i].scales.lengthScale < segsDefault[i].scales.lengthScale);
  }
});
