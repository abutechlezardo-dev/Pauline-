const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const PaulineCapsules = require(path.join(PWA_DIR, 'pauline-capsules.js'));

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_NOW_MS = Date.UTC(2026, 11, 18, 14, 0, 0);

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return Boolean(force);
    },
    contains: (name) => set.has(name),
  };
}

function makeMockElement(id, tagName = 'div', initialClasses = [], attrs = {}) {
  const attributes = { ...attrs };
  const listeners = {};
  const classList = makeClassList(initialClasses);
  let _innerHTML = '';
  return {
    id,
    tagName: String(tagName).toUpperCase(),
    value: attrs.value || '',
    textContent: '',
    placeholder: '',
    disabled: false,
    title: '',
    alt: '',
    complete: true,
    type: attrs.type || '',
    dateTime: '',
    scrollHeight: 120,
    scrollTop: 0,
    style: {},
    dataset: { ...(attrs.dataset || {}) },
    classList,
    children: [],
    _className: initialClasses.join(' '),
    get className() {
      return this._className;
    },
    set className(val) {
      this._className = String(val || '');
    },
    _src: attrs.src || '',
    get src() {
      return this._src;
    },
    set src(val) {
      this._src = val;
      attributes.src = val;
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val);
      if (val === '') this.children = [];
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    append(...items) {
      this.children.push(...items);
    },
    prepend(...items) {
      this.children.unshift(...items);
    },
    remove() {},
    focus() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    insertAdjacentElement() {},
    setAttribute(name, val) {
      attributes[name] = String(val);
    },
    getAttribute(name) {
      if (name === 'src') return this._src || null;
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    dispatchEvent(eventObj) {
      const ev = eventObj || { type: 'click' };
      if (!ev.preventDefault) ev.preventDefault = () => {};
      if (!ev.stopImmediatePropagation) ev.stopImmediatePropagation = () => {};
      (listeners[ev.type] || []).forEach((fn) => fn(ev));
    },
    click() {
      this.dispatchEvent({ type: 'click', preventDefault() {}, stopImmediatePropagation() {} });
    },
  };
}

function make143FictionalMemories() {
  const list = [];
  for (let i = 0; i < 143; i += 1) {
    list.push({
      id: 'mem-fictif-' + String(i + 1).padStart(3, '0'),
      title: 'Souvenir fictif ' + (i + 1),
      detail: 'Note fictive neutre numéro ' + (i + 1) + ' sur une promenade tranquille à Tours.',
      source: i < 10 ? 'manual' : 'auto',
      createdAt: BASE_NOW_MS - (i + 1) * DAY_MS,
    });
  }
  return list;
}

function buildValidTestCapsule({
  id,
  theme = 'loisirs',
  sourceMemories,
  summaryText,
  facts = [],
  people = [],
  places = [],
  nowMs = BASE_NOW_MS,
  stale = false,
}) {
  const res = PaulineCapsules.createMemoryCapsule(sourceMemories, {
    id,
    theme,
    summaryText,
    facts,
    people,
    places,
    nowMs,
    minAgeMs: 0,
    recentKeepCount: 0,
  });
  assert.equal(res.ok, true, 'La capsule de test doit être valide : ' + (res.error || ''));
  return stale ? { ...res.capsule, stale: true, staleReason: 'source_modified' } : res.capsule;
}

function createPhase8b2aHarness(options = {}) {
  const storageMap = new Map(Object.entries(options.initialStorage || {}));
  const capsuleStorageReads = [];
  let throwOnGetPredicate = options.throwOnGetPredicate || null;
  let throwOnSetPredicate = options.throwOnSetPredicate || null;

  const localStorageMock = {
    getItem(k) {
      if (k === 'pauline_pwa_memory_capsules_v1') {
        capsuleStorageReads.push({ at: Date.now(), stack: new Error().stack });
      }
      if (typeof throwOnGetPredicate === 'function') {
        const err = throwOnGetPredicate(k, storageMap);
        if (err) throw err;
      }
      return storageMap.has(k) ? storageMap.get(k) : null;
    },
    setItem(k, v) {
      if (typeof throwOnSetPredicate === 'function') {
        const err = throwOnSetPredicate(k, String(v), storageMap);
        if (err) throw err;
      }
      storageMap.set(k, String(v));
    },
    removeItem(k) {
      storageMap.delete(k);
    },
    clear() {
      storageMap.clear();
    },
  };

  const elements = new Map();
  const getEl = (id, tagName = 'div', classes = [], attrs = {}) => {
    if (!elements.has(id)) {
      elements.set(id, makeMockElement(id, tagName, classes, attrs));
    }
    return elements.get(id);
  };

  [
    ['chat-messages', 'div'],
    ['memories-list', 'div'],
    ['memories-badge', 'span', ['badge', 'hidden']],
    ['error-banner', 'div', ['banner', 'hidden']],
    ['error-banner-text', 'span'],
    ['memory-notice', 'div', ['banner', 'hidden']],
    ['memory-notice-text', 'span'],
    ['memories-storage-warning', 'div', ['banner', 'banner-error', 'hidden']],
    ['memories-storage-warning-text', 'span'],
    ['memories-open-backup-btn', 'button'],
    ['backup-export-btn', 'button'],
    ['backup-import-btn', 'button'],
    ['backup-import-file', 'input', ['sr-only-file-input'], { type: 'file' }],
    ['backup-status-hint', 'p', ['field-hint']],
    ['settings-modal', 'div', ['modal', 'hidden']],
    ['settings-form', 'form'],
    ['memory-modal', 'div', ['modal', 'hidden']],
    ['memory-modal-title', 'h2'],
    ['memory-form', 'form'],
    ['memory-title-input', 'input'],
    ['memory-detail-input', 'textarea'],
    ['memory-form-error', 'p', ['field-hint', 'error', 'hidden']],
    ['install-guide-modal', 'div', ['modal', 'hidden']],
    ['offline-banner', 'div', ['banner', 'hidden']],
    ['api-key-banner', 'div', ['banner', 'hidden']],
    ['life-availability-banner', 'div', ['banner', 'hidden']],
    ['life-availability-banner-text', 'span'],
    ['life-unlock-btn', 'button', ['hidden']],
    ['voice-status-banner', 'div', ['banner', 'hidden']],
    ['status-line', 'p'],
    ['send-btn', 'button'],
    ['chat-input', 'textarea'],
    ['install-btn', 'button', ['hidden']],
    ['install-profile-btn', 'button', ['hidden']],
    ['voice-toggle-btn', 'button'],
    ['icon-volume-on', 'svg'],
    ['icon-volume-off', 'svg', ['hidden']],
    ['mic-btn', 'button'],
    ['icon-mic', 'svg'],
    ['icon-stop', 'svg', ['hidden']],
    ['prenom-input', 'input'],
    ['gemini-key-input', 'input'],
    ['model-select', 'select', [], { value: 'gemini-3.5-flash-lite' }],
    ['voice-engine-select', 'select', [], { value: 'browser' }],
    ['piper-voice-select', 'select', [], { value: 'fr_FR-siwis-medium' }],
    ['piper-speed-range', 'input', [], { value: '1.00' }],
    ['piper-speed-value', 'span'],
    ['piper-status-pill', 'span'],
    ['piper-progress-wrap', 'div', ['hidden']],
    ['piper-progress-fill', 'div'],
    ['piper-progress-text', 'p'],
    ['piper-message-hint', 'p'],
    ['piper-download-btn', 'button'],
    ['piper-test-btn', 'button'],
    ['piper-delete-btn', 'button', ['hidden']],
    ['notif-status-pill', 'span'],
    ['notif-enable-btn', 'button'],
    ['notif-test-btn', 'button'],
    ['voices-count', 'span'],
    ['voices-list-box', 'div'],
    ['bottom-nav', 'nav'],
    ['view-chat', 'section', ['view-panel', 'active']],
    ['view-profile', 'section', ['view-panel']],
    ['view-memories', 'section', ['view-panel']],
  ].forEach(([id, tag, cls, attrs]) => getEl(id, tag, cls || [], attrs || {}));

  const documentObj = {
    body: { classList: makeClassList(), appendChild() {}, removeChild() {} },
    visibilityState: 'visible',
    getElementById: (id) => getEl(id),
    querySelectorAll: () => [],
    addEventListener() {},
    createElement(tag) {
      return makeMockElement('dyn-' + tag, tag);
    },
  };

  const windowObj = {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 Android', onLine: true },
    location: { origin: 'https://pauline.local' },
    confirm: () => true,
    addEventListener() {},
  };

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    localStorage: localStorageMock,
    Blob: function MockBlob(parts) {
      this.textContent = Array.isArray(parts) ? parts.join('') : String(parts || '');
    },
    URL: {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL() {},
    },
    fetch: async () => {
      throw new Error('Aucun appel réseau Gemini/Piper autorisé dans les tests Phase 8B-2A');
    },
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
    requestAnimationFrame: (fn) => fn(),
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = localStorageMock;

  const filesToLoad = [
    'pauline-context.js',
    'pauline-life.js',
    'pauline-speech.js',
    'pauline-voice-mode.js',
    'pauline-gemini-stream.js',
    'pauline-capsules.js',
    'pauline-backup.js',
  ];
  for (const fname of filesToLoad) {
    vm.runInContext(fs.readFileSync(path.join(PWA_DIR, fname), 'utf8'), ctx, {
      filename: 'pwa/' + fname,
    });
  }

  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');
  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, APP_BUILD_ID, USE_MEMORY_CAPSULES, STORAGE_KEYS, RESERVED_CAPSULE_KEYS, refreshMemoryCapsulesCacheFromStorage, invalidateMemoryCapsulesOnMemoryChange, buildPaulinePrompt, buildPaulineChatPayload, reloadAppStateFromStorage };\n  init();\n})();'
  );
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  return {
    ctx,
    windowObj,
    PaulineContext: windowObj.PaulineContext,
    hooks: windowObj.__testHooks,
    storageMap,
    capsuleStorageReads,
    setThrowOnGet(fn) {
      throwOnGetPredicate = fn;
    },
  };
}

function makeOldAutoMemory(id, title, detail, daysAgo = 90) {
  return {
    id,
    title,
    detail,
    source: 'auto',
    createdAt: BASE_NOW_MS - daysAgo * DAY_MS,
  };
}

test('Phase 8B-2A - 1 & 2. Sélecteur désactivé par défaut et absence de capsules', () => {
  const { PaulineContext } = createPhase8b2aHarness();
  assert.equal(PaulineContext.USE_MEMORY_CAPSULES_DEFAULT, false);

  const mem1 = makeOldAutoMemory('m-poterie-1', 'Cours de poterie', 'A commencé un atelier de poterie avec Céline à Amboise.', 120);
  const mem2 = makeOldAutoMemory('m-poterie-2', 'Bol en grès', 'A façonné un grand bol bleu en grès émaillé.', 115);
  const cap = buildValidTestCapsule({
    id: 'cap-poterie',
    theme: 'loisirs',
    sourceMemories: [mem1, mem2],
    summaryText: 'Ateliers de poterie et modelage de bols en grès émaillé avec Céline.',
    facts: ['Atelier de poterie', 'Bol bleu en grès émaillé'],
    people: ['Céline'],
    places: ['Amboise'],
  });

  // Désactivé par défaut (paramètre omis)
  const resDefault = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu te souviens de la poterie à Amboise ?',
    capsules: [cap],
    memories: [mem1, mem2],
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resDefault.length, 0);

  // Désactivé explicitement
  const resFalse = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu te souviens de la poterie à Amboise ?',
    capsules: [cap],
    memories: [mem1, mem2],
    useMemoryCapsules: false,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resFalse.length, 0);

  // Absence de capsules même si activé
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'poterie',
      capsules: [],
      memories: [mem1, mem2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'poterie',
      capsules: null,
      memories: [mem1, mem2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );
  assert.equal(PaulineContext.formatCapsulesSecondaryBlock([]), '');
});

test('Phase 8B-2A - 3. Capsule valide et pertinente sélectionnée + formateur avec mentions obligatoires et dates', () => {
  const { PaulineContext } = createPhase8b2aHarness();
  const m1 = makeOldAutoMemory('m-kyoto-1', 'Guides sur Kyoto', 'A emprunté deux guides sur les jardins zen de Kyoto.', 120);
  const m2 = makeOldAutoMemory('m-kyoto-2', 'Calligraphie japonaise', 'S’est exercée à la calligraphie au pinceau sur papier washi.', 105);
  const cap = buildValidTestCapsule({
    id: 'cap-kyoto',
    theme: 'voyage',
    sourceMemories: [m1, m2],
    summaryText: 'Intérêt ancien pour Kyoto, les jardins zen et la calligraphie sur papier washi.',
    facts: ['Guides sur les jardins zen de Kyoto', 'Calligraphie sur papier washi'],
    places: ['Kyoto'],
  });

  const selected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'J’ai très envie de regarder des photos de Kyoto et de calligraphie ce soir.',
    capsules: [cap],
    memories: [m1, m2],
    associative: [],
    recentGeneral: [],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });

  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, 'cap-kyoto');

  const block = PaulineContext.formatCapsulesSecondaryBlock(selected);
  assert.ok(block.includes('=== REPÈRES ANCIENS SYNTHÉTISÉS — INDICES SECONDAIRES ==='));
  assert.match(block, /indicatives/i);
  assert.match(block, /prévalent toujours/i);
  assert.match(block, /contradiction|contredite/i);
  assert.match(block, /extrapoler|inventer/i);
  assert.ok(block.includes('Période du '));
  assert.ok(block.includes('Kyoto'));
  assert.ok(block.length <= 1000);
});

test('Phase 8B-2A - 4, 5, 6, 7 & 8. Rejet des capsules stale, corrompues, supprimées, modifiées et protégées', () => {
  const { PaulineContext } = createPhase8b2aHarness();
  const mBase1 = makeOldAutoMemory('m-arc-1', 'Randonnée Vercors', 'Belle randonnée automnale dans le Vercors avec Lucas.', 120);
  const mBase2 = makeOldAutoMemory('m-arc-2', 'Refuge Vercors', 'Soirée tranquille au refuge du Vercors devant un poêle à bois.', 110);

  // 4. Stale
  const staleCap = buildValidTestCapsule({
    id: 'cap-stale',
    sourceMemories: [mBase1, mBase2],
    summaryText: 'Randonnée et refuge dans le Vercors avec Lucas.',
    facts: ['Randonnée dans le Vercors'],
    people: ['Lucas'],
    places: ['Vercors'],
    stale: true,
  });

  // 5. Corrompues / malformées / signature altérée / prototype pollution
  const validForTamper = buildValidTestCapsule({
    id: 'cap-tamper',
    sourceMemories: [mBase1, mBase2],
    summaryText: 'Randonnée et refuge dans le Vercors.',
    facts: ['Randonnée Vercors'],
    places: ['Vercors'],
  });
  const tamperedCap = { ...validForTamper, sourceSignature: 'sig-v1:00000000deadbeef' };
  const malformedCap = { id: 'bad', sourceMemoryIds: 'not-array' };
  const protoCap = JSON.parse('{"__proto__":{"polluted":true},"id":"cap-proto","sourceMemoryIds":[]}');

  // 6. Souvenir source supprimé
  const mDel = makeOldAutoMemory('m-del-1', 'Vélo Loire', 'Balade à vélo le long de la Loire à Saumur.', 130);
  const deletedSourceCap = buildValidTestCapsule({
    id: 'cap-deleted-src',
    sourceMemories: [mDel, mBase2],
    summaryText: 'Balade à vélo le long de la Loire à Saumur.',
    places: ['Saumur'],
  });

  // 7. Souvenir source modifié
  const mModOrig = makeOldAutoMemory('m-mod-1', 'Cours d’aquarelle', 'Premier cours d’aquarelle botanique au studio.', 125);
  const modifiedSourceCap = buildValidTestCapsule({
    id: 'cap-modified-src',
    sourceMemories: [mModOrig, mBase2],
    summaryText: 'Premier cours d’aquarelle botanique au studio.',
  });
  const mModChanged = { ...mModOrig, detail: 'A finalement changé pour un cours de sculpture sur bois.' };

  // 8. Souvenir source devenu manuel / protégé / critique
  const mProtOrig = makeOldAutoMemory('m-prot-1', 'Sortie botanique', 'Visite au jardin botanique en automne.', 122);
  const protectedSourceCap = buildValidTestCapsule({
    id: 'cap-protected-src',
    sourceMemories: [mProtOrig, mBase2],
    summaryText: 'Visite au jardin botanique en automne.',
  });
  const mProtManual = { ...mProtOrig, source: 'manual' };

  const currentMemories = [mBase1, mBase2, mModChanged, mProtManual];

  const selected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Vercors vélo Saumur aquarelle jardin botanique',
    capsules: [staleCap, tamperedCap, malformedCap, protoCap, null, undefined, deletedSourceCap, modifiedSourceCap, protectedSourceCap],
    memories: currentMemories,
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });

  assert.equal(selected.length, 0);
  assert.equal(({}).polluted, undefined);
});

test('Phase 8B-2A - 9. Rejet en cas de contradiction avec un souvenir plus récent et absence de faux positif additif', () => {
  const { PaulineContext } = createPhase8b2aHarness();

  // Cas 9a : contradiction négation / changement
  const mCafe1 = makeOldAutoMemory('m-cafe-1', 'Habitude café', 'Prend toujours un grand café noir sans sucre le matin.', 130);
  const mCafe2 = makeOldAutoMemory('m-cafe-2', 'Pause café bureau', 'Apprécie le café moulu torréfié à Tours.', 120);
  const capCafe = buildValidTestCapsule({
    id: 'cap-cafe',
    sourceMemories: [mCafe1, mCafe2],
    summaryText: 'Habitude de prendre un café noir sans sucre le matin.',
    facts: ['Prend du café noir le matin'],
  });
  const newerCafeStop = {
    id: 'm-cafe-new',
    title: 'Arrêt du café',
    detail: 'Ne boit plus de café depuis le mois dernier, elle préfère la verveine.',
    source: 'auto',
    createdAt: BASE_NOW_MS - 3 * DAY_MS,
  };

  const resCafe = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu veux un café ?',
    capsules: [capCafe],
    memories: [newerCafeStop, mCafe1, mCafe2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resCafe.length, 0);

  // Cas 9b : contradiction attribut exclusif (ville / habitation)
  const mLoc1 = makeOldAutoMemory('m-loc-1', 'Quartier Lyon', 'Habite à Lyon dans le quartier Monplaisir.', 150);
  const mLoc2 = makeOldAutoMemory('m-loc-2', 'Métro Lyon', 'Prend la ligne D à Lyon pour aller travailler.', 140);
  const capLoc = buildValidTestCapsule({
    id: 'cap-loc',
    sourceMemories: [mLoc1, mLoc2],
    summaryText: 'Habite à Lyon dans le quartier Monplaisir.',
    places: ['Lyon'],
  });
  const newerLoc = {
    id: 'm-loc-new',
    title: 'Déménagement récent',
    detail: 'Habite à Bordeaux depuis novembre dans un appartement lumineux.',
    source: 'manual',
    createdAt: BASE_NOW_MS - 5 * DAY_MS,
  };

  const resLoc = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites toujours là-bas ?',
    capsules: [capLoc],
    memories: [newerLoc, mLoc1, mLoc2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resLoc.length, 0);

  // Cas 9c : détail additif non contradictoire ne doit PAS être faussement rejeté
  const mGui1 = makeOldAutoMemory('m-gui-1', 'Guitare folk', 'Aime jouer de la guitare folk en fin de journée.', 120);
  const mGui2 = makeOldAutoMemory('m-gui-2', 'Accords guitare', 'Répète des arpèges doux sur sa guitare acoustique.', 110);
  const capGui = buildValidTestCapsule({
    id: 'cap-guitare',
    sourceMemories: [mGui1, mGui2],
    summaryText: 'Aime jouer de la guitare folk et des arpèges acoustiques.',
    facts: ['Guitare folk', 'Arpèges acoustiques'],
  });
  const newerAdditiveGui = {
    id: 'm-gui-new',
    title: 'Partition folk',
    detail: 'Aime jouer de la guitare sur son balcon avec un cahier de tablatures.',
    source: 'auto',
    createdAt: BASE_NOW_MS - 2 * DAY_MS,
  };

  const resGui = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu joues un peu de guitare folk ?',
    capsules: [capGui],
    memories: [newerAdditiveGui, mGui1, mGui2],
    associative: [],
    recentGeneral: [],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resGui.length, 1);
  assert.equal(resGui[0].id, 'cap-guitare');
});

test('Phase 8B-2A - 10 & 11. Rejet des capsules redondantes ou trop vagues/générales', () => {
  const { PaulineContext } = createPhase8b2aHarness();

  const m1 = makeOldAutoMemory('m-red-1', 'Tarte aux poires', 'Prépare souvent une tarte aux poires amandine le dimanche.', 120);
  const m2 = makeOldAutoMemory('m-red-2', 'Recette poires', 'Ajoute une pointe de vanille dans sa tarte aux poires.', 110);
  const redundantCap = buildValidTestCapsule({
    id: 'cap-redundant',
    sourceMemories: [m1, m2],
    summaryText: 'Prépare souvent une tarte aux poires amandine à la vanille le dimanche.',
  });

  // Redondante parce que les souvenirs sources sont déjà dans associative/recentGeneral
  const resRed1 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'On fait une tarte aux poires ?',
    capsules: [redundantCap],
    memories: [m1, m2],
    associative: [m1, m2],
    recentGeneral: [],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resRed1.length, 0);

  // Redondante par chevauchement sémantique avec un souvenir déjà retenu
  const otherSelectedMem = makeOldAutoMemory('m-other-sel', 'Tarte aux poires amandine', 'Adore préparer une tarte aux poires amandine avec de la vanille le dimanche.', 10);
  const resRed2 = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'On fait une tarte aux poires ?',
    capsules: [redundantCap],
    memories: [otherSelectedMem, m1, m2],
    associative: [otherSelectedMem],
    recentGeneral: [],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resRed2.length, 0);

  // Trop vague / générale (mots génériques uniquement)
  const mVague1 = makeOldAutoMemory('m-vague-1', 'Note diverse 1', 'Quelques petites choses du quotidien sans précision.', 130);
  const mVague2 = makeOldAutoMemory('m-vague-2', 'Note diverse 2', 'Autres moments et informations diverses.', 120);
  const vagueCap = buildValidTestCapsule({
    id: 'cap-vague',
    sourceMemories: [mVague1, mVague2],
    summaryText: 'Souvenirs anciens divers et informations générales sur des moments.',
  });

  const resVague = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Souvenirs anciens divers et moments généraux',
    capsules: [vagueCap],
    memories: [mVague1, mVague2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resVague.length, 0);
});

test('Phase 8B-2A - 12, 13 & 14. Sélection de 2 capsules, max 2 parmi >2, et plafond strict <= 1 000 caractères', () => {
  const { PaulineContext } = createPhase8b2aHarness();

  const memories = [];
  const capsules = [];
  for (let i = 1; i <= 4; i += 1) {
    const a = makeOldAutoMemory(
      'm-botan-' + i + 'a',
      'Herbier botanique ' + i,
      'Collecte des feuilles de fougère et orchidée dans le jardin numéro ' + i + '.',
      100 + i
    );
    const b = makeOldAutoMemory(
      'm-botan-' + i + 'b',
      'Carnet herbier ' + i,
      'Dessine les pétales de fougère et orchidée à la plume numéro ' + i + '.',
      95 + i
    );
    memories.push(a, b);
    capsules.push(
      buildValidTestCapsule({
        id: 'cap-botan-' + i,
        sourceMemories: [a, b],
        summaryText:
          'Collection de feuilles de fougère et orchidée avec carnet de dessins botaniques à la plume (série ' +
          i +
          ').',
        facts: ['Fougères séchées', 'Dessins à la plume'],
        places: ['Jardin ' + i],
      })
    );
  }

  // Cas 12 : exactement 2 capsules pertinentes
  const twoSelected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Parlons de fougère et orchidée dans ton herbier.',
    capsules: capsules.slice(0, 2),
    memories,
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(twoSelected.length, 2);
  const blockTwo = PaulineContext.formatCapsulesSecondaryBlock(twoSelected);
  assert.ok(blockTwo.length > 0 && blockTwo.length <= 1000, 'Longueur bloc 2 capsules = ' + blockTwo.length);

  // Cas 13 : > 2 capsules candidates -> plafonné strictement à 2
  const cappedAtTwo = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Parlons de fougère et orchidée dans ton herbier.',
    capsules,
    memories,
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(cappedAtTwo.length, 2);
  const blockCapped = PaulineContext.formatCapsulesSecondaryBlock(cappedAtTwo);
  assert.ok(blockCapped.length <= 1000);

  // Cas 14 : capsules très longues -> plafond cumulé <= 1 000 caractères strictement respecté
  const longA = makeOldAutoMemory('m-long-1', 'Astronomie amateur', 'Observe Saturne et Jupiter avec une lunette astronomique depuis la colline.', 130);
  const longB = makeOldAutoMemory('m-long-2', 'Carte du ciel', 'Note chaque constellation visible en été avec précision et patience.', 120);
  const longText =
    'Observations nocturnes régulières de Saturne, Jupiter, Perséides et constellations estivales depuis les hauteurs boisées, avec prise de notes détaillées sur la clarté du ciel, les jumelles astronomiques, les cartes célestes pliantes et la thermos de thé chaud partagée au calme.';
  const longCap1 = buildValidTestCapsule({
    id: 'cap-long-1',
    sourceMemories: [longA, longB],
    summaryText: longText + ' Complément détaillé sur les nébuleuses et galaxies.',
    facts: [
      'Observation de Saturne et de ses anneaux au télescope',
      'Repérage des Pléiades et de la nébuleuse d’Orion en hiver',
      'Carnet relié de croquis nocturnes à l’encre noire',
    ],
    places: ['Observatoire de Touraine', 'Colline de Montlouis'],
  });
  const longCap2 = buildValidTestCapsule({
    id: 'cap-long-2',
    sourceMemories: [longA, longB],
    summaryText: longText + ' Deuxième série sur les phases lunaires et les éclipses.',
    facts: [
      'Suivi des éclipses partielles et pleines lunes rousses',
      'Réglage du trépied stabilisé sur la terrasse',
    ],
    places: ['Saint-Avertin'],
  });

  const longSelected = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Saturne Jupiter constellations télescope lunette',
    capsules: [longCap1, longCap2],
    memories: [longA, longB],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.ok(longSelected.length >= 1 && longSelected.length <= 2);
  const longFormatted = PaulineContext.formatCapsulesSecondaryBlock(longSelected);
  assert.ok(longFormatted.length <= 1000, 'Bloc long ne doit pas dépasser 1000 car., obtenu : ' + longFormatted.length);
  const sumLines = longSelected.reduce((acc, c) => acc + c._promptSummaryLine.length, 0);
  assert.ok(sumLines <= 1000);
});

test('Phase 8B-2A - 15. Cache mémoire app.js : chargement au démarrage, erreur stockage tolérée, 0 lecture par tour', () => {
  const m1 = makeOldAutoMemory('m-cache-1', 'Cours de piano', 'A pratiqué les gammes de piano classique le soir.', 130);
  const m2 = makeOldAutoMemory('m-cache-2', 'Partition Chopin', 'Travaille un prélude de Chopin lentement.', 120);
  const validCap = buildValidTestCapsule({
    id: 'cap-cache-1',
    sourceMemories: [m1, m2],
    summaryText: 'Pratique régulière du piano classique et d’un prélude de Chopin.',
  });

  // 15a. Chargement normal au démarrage sans lecture par tour
  const harness = createPhase8b2aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify([m1, m2]),
      pauline_pwa_memory_capsules_v1: JSON.stringify([validCap]),
    },
  });

  assert.equal(harness.hooks.USE_MEMORY_CAPSULES, false);
  assert.equal(harness.hooks.state.settings.compactionEnabled, false);
  assert.equal(harness.hooks.state.memoryCapsules.length, 1);
  assert.equal(harness.hooks.state.memoryCapsules[0].id, 'cap-cache-1');

  const readsAfterInit = harness.capsuleStorageReads.length;
  // Construire plusieurs tours conversationnels / payload Gemini : 0 lecture supplémentaire de localStorage !
  harness.hooks.buildPaulinePrompt('Tu joues toujours du piano ?');
  harness.hooks.buildPaulineChatPayload('Raconte-moi ton morceau préféré.');
  harness.hooks.buildPaulineChatPayload('Et ce prélude de Chopin ?', { voiceMode: true });
  assert.equal(
    harness.capsuleStorageReads.length,
    readsAfterInit,
    'Aucune lecture localStorage des capsules ne doit avoir lieu par tour de discussion'
  );

  // 15b. Erreur de lecture localStorage -> fallback propre [] sans crash
  harness.setThrowOnGet((key) => {
    if (key === 'pauline_pwa_memory_capsules_v1') {
      return new Error('Simulated SecurityError / storage read failure');
    }
    return null;
  });
  harness.hooks.reloadAppStateFromStorage();
  assert.equal(harness.hooks.state.memoryCapsules.length, 0);

  // 15c. Clé capsules partiellement corrompue -> cache vide [] ET clé localStorage préservée intacte
  const corruptedRaw = JSON.stringify([validCap, { bad: true, id: 'corrupt' }]);
  const corruptHarness = createPhase8b2aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify([m1, m2]),
      pauline_pwa_memory_capsules_v1: corruptedRaw,
    },
  });
  assert.equal(corruptHarness.hooks.state.memoryCapsules.length, 0);
  assert.equal(corruptHarness.storageMap.get('pauline_pwa_memory_capsules_v1'), corruptedRaw);
});

test('Phase 8B-2A - 16. Identité stricte octet par octet des prompts/payloads quand useMemoryCapsules === false & intégrité des 143 souvenirs', () => {
  const { PaulineContext } = createPhase8b2aHarness();
  const memories143 = make143FictionalMemories();
  const memoriesSnapshotBefore = JSON.stringify(memories143);

  const oldAuto = memories143.slice(-4, -2);
  const validCap = buildValidTestCapsule({
    id: 'cap-identity',
    sourceMemories: oldAuto,
    summaryText: 'Promenades tranquilles à Tours et souvenirs fictifs neutres.',
    places: ['Tours'],
  });

  const baseParams = {
    userMessage: 'Tu te rappelles nos promenades à Tours ?',
    userName: 'Julien',
    messages: [
      { id: 'u1', sender: 'user', text: 'Coucou Pauline', createdAt: BASE_NOW_MS - 120000 },
      { id: 'p1', sender: 'pauline', text: 'Coucou mon cœur !', emotion: 'joie', createdAt: BASE_NOW_MS - 60000 },
    ],
    previousExchangeAt: BASE_NOW_MS - 60000,
    memories: memories143,
    events: [],
    weather: null,
    memoryUsage: {},
    paulineLife: null,
    now: new Date(BASE_NOW_MS),
  };

  // Comparaison : sans capsules vs avec capsules mais useMemoryCapsules = false (et défaut omis)
  const sysWithout = PaulineContext.buildPaulineSystemInstruction({ ...baseParams });
  const sysWithDisabled = PaulineContext.buildPaulineSystemInstruction({
    ...baseParams,
    memoryCapsules: [validCap],
    useMemoryCapsules: false,
  });
  const sysWithOmittedFlag = PaulineContext.buildPaulineSystemInstruction({
    ...baseParams,
    memoryCapsules: [validCap],
  });
  assert.equal(sysWithDisabled, sysWithout);
  assert.equal(sysWithOmittedFlag, sysWithout);
  assert.equal(sysWithout.includes('REPÈRES ANCIENS SYNTHÉTISÉS'), false);

  const payloadWithout = JSON.stringify(PaulineContext.buildPaulineGeminiPayload({ ...baseParams }));
  const payloadWithDisabled = JSON.stringify(
    PaulineContext.buildPaulineGeminiPayload({
      ...baseParams,
      memoryCapsules: [validCap],
      useMemoryCapsules: false,
    })
  );
  assert.equal(payloadWithDisabled, payloadWithout);

  const voiceGreetingWithout = JSON.stringify(
    PaulineContext.buildPaulineVoiceGreetingPayload({ ...baseParams })
  );
  const voiceGreetingWithDisabled = JSON.stringify(
    PaulineContext.buildPaulineVoiceGreetingPayload({
      ...baseParams,
      memoryCapsules: [validCap],
      useMemoryCapsules: false,
    })
  );
  assert.equal(voiceGreetingWithDisabled, voiceGreetingWithout);

  const promptTextWithout = PaulineContext.buildPaulinePrompt({ ...baseParams });
  const promptTextWithDisabled = PaulineContext.buildPaulinePrompt({
    ...baseParams,
    memoryCapsules: [validCap],
    useMemoryCapsules: false,
  });
  assert.equal(promptTextWithDisabled, promptTextWithout);

  // Vérifier que lorsque activé explicitement dans un test isolé avec un souvenir ancien hors fenêtre récente, le bloc secondaire est bien injecté
  const oldChateauMem = makeOldAutoMemory(
    'm-chateau-old',
    'Visite culturelle',
    'Belle visite d’architecture renaissance en Touraine.',
    140
  );
  const fillerRecent = memories143.slice(0, 30);
  const chateauCap = buildValidTestCapsule({
    id: 'cap-chateau-enabled',
    sourceMemories: [oldChateauMem],
    summaryText: 'Visite guidée au château de Chenonceau et jardins Renaissance.',
    places: ['Chenonceau'],
  });
  const sysWithEnabled = PaulineContext.buildPaulineSystemInstruction({
    ...baseParams,
    userMessage: 'Tu te souviens de Chenonceau ?',
    memories: [...fillerRecent, oldChateauMem],
    memoryCapsules: [chateauCap],
    useMemoryCapsules: true,
  });
  assert.ok(sysWithEnabled.includes('=== REPÈRES ANCIENS SYNTHÉTISÉS — INDICES SECONDAIRES ==='));

  // Vérifier l'intégrité intégrale des 143 souvenirs fictifs (aucune altération, fusion ou suppression)
  assert.equal(JSON.stringify(memories143), memoriesSnapshotBefore);
  assert.equal(memories143.length, 143);
});

test('Phase 8B-2A - 17. Garde-fous architecture : compactionEnabled=false, APP_BUILD_ID et CACHE_NAME préservés', () => {
  const harness = createPhase8b2aHarness();
  assert.equal(harness.hooks.APP_BUILD_ID, 'p8b1-app-20261218');
  assert.equal(harness.hooks.USE_MEMORY_CAPSULES, false);
  assert.equal(harness.hooks.state.settings.compactionEnabled, false);

  const swContent = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swContent.includes("const CACHE_NAME = 'pauline-pwa-v47'"));
});
