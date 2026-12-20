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
      detail: 'Note fictive neutre numéro ' + (i + 1) + ' sur une activité calme à Tours.',
      source: i < 12 ? 'manual' : 'auto',
      createdAt: BASE_NOW_MS - (i + 1) * DAY_MS,
    });
  }
  return list;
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
  return stale
    ? { ...res.capsule, stale: true, staleReason: 'source_modified', staleAt: nowMs }
    : res.capsule;
}

function createPhase8b2bHarness(options = {}) {
  const storageMap = options.sharedStorageMap || new Map(Object.entries(options.initialStorage || {}));
  const capsuleStorageReads = [];
  const networkCalls = [];
  const downloads = [];
  const blobTexts = new Map();
  let blobSeq = 0;
  let throwOnGetPredicate = options.throwOnGetPredicate || null;
  let throwOnSetPredicate = options.throwOnSetPredicate || null;

  const localStorageMock = {
    getItem(k) {
      if (k === 'pauline_pwa_memory_capsules_v1') {
        capsuleStorageReads.push({ at: Date.now() });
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
      const el = makeMockElement('dyn-' + tag, tag);
      if (String(tag).toLowerCase() === 'a') {
        el.click = () => downloads.push({ href: el.href, download: el.download });
      }
      return el;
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
    localStorage: options.omitLocalStorage ? undefined : localStorageMock,
    Blob: function MockBlob(parts) {
      this.textContent = Array.isArray(parts) ? parts.join('') : String(parts || '');
    },
    URL: {
      createObjectURL(blob) {
        blobSeq += 1;
        const url = 'blob:pauline-p8b2b-' + blobSeq;
        blobTexts.set(url, blob && blob.textContent ? blob.textContent : '');
        return url;
      },
      revokeObjectURL() {},
    },
    fetch: async (url) => {
      networkCalls.push(String(url));
      throw new Error('Aucun appel réseau Gemini/Piper autorisé dans les tests Phase 8B-2B : ' + url);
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
  if (!options.omitLocalStorage) {
    windowObj.localStorage = localStorageMock;
  }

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
    'window.__testHooks = { state, APP_BUILD_ID, USE_MEMORY_CAPSULES, STORAGE_KEYS, RESERVED_CAPSULE_KEYS, readMemoryCapsulesFromStorage, saveMemoryCapsules, refreshMemoryCapsulesCacheFromStorage, invalidateMemoryCapsulesOnMemoryChange, buildPaulinePrompt, buildPaulineChatPayload, exportBackupToFile, importBackupFromText, reloadAppStateFromStorage };\n  init();\n})();'
  );
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  return {
    ctx,
    windowObj,
    PaulineContext: windowObj.PaulineContext,
    PaulineCapsulesVm: windowObj.PaulineCapsules,
    hooks: windowObj.__testHooks,
    storageMap,
    capsuleStorageReads,
    networkCalls,
    downloads,
    blobTexts,
    setThrowOnGet(fn) {
      throwOnGetPredicate = fn;
    },
  };
}

test('Phase 8B-2B - 1, 2 & 3. Source supprimée, modifiée ou devenue sensible/protégée -> capsule rejetée', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  const mDel1 = makeOldAutoMemory('m-del-a', 'Stage céramique', 'Stage de céramique à Bourges avec Camille.', 130);
  const mDel2 = makeOldAutoMemory('m-del-b', 'Bol tourné', 'A tourné un bol en faïence blanche.', 120);
  const capDeleted = buildValidTestCapsule({
    id: 'cap-src-deleted',
    sourceMemories: [mDel1, mDel2],
    summaryText: 'Stage de céramique à Bourges avec Camille et bol en faïence.',
    people: ['Camille'],
    places: ['Bourges'],
  });

  const mMod1 = makeOldAutoMemory('m-mod-a', 'Cours photo', 'Apprend la photo argentique noir et blanc.', 125);
  const mMod2 = makeOldAutoMemory('m-mod-b', 'Labo photo', 'Développe des pellicules 35mm.', 118);
  const capModified = buildValidTestCapsule({
    id: 'cap-src-modified',
    sourceMemories: [mMod1, mMod2],
    summaryText: 'Photo argentique noir et blanc et développement 35mm.',
  });
  const mMod1Changed = { ...mMod1, detail: 'A changé pour la photographie numérique couleur.' };

  const mProt1 = makeOldAutoMemory('m-prot-a', 'Sortie centre', 'Promenade tranquille dans le quartier du centre.', 120);
  const mProt2 = makeOldAutoMemory('m-prot-b', 'Carnet papier', 'A rangé ses brochures culturelles récentes.', 110);
  const capMedical = buildValidTestCapsule({
    id: 'cap-src-protected',
    sourceMemories: [mProt1, mProt2],
    summaryText: 'Promenade tranquille dans le quartier du centre.',
  });
  const mProtSensitive = {
    ...mProt1,
    detail: 'Passage aux urgences de l’hôpital Bretonneau suite à un malaise.',
  };

  const mDateOrig = makeOldAutoMemory('m-date-a', 'Fête village', 'Fête d’été sur la place centrale.', 115);
  const capDated = buildValidTestCapsule({
    id: 'cap-src-dated',
    sourceMemories: [mDateOrig, mDel2],
    summaryText: 'Fête d’été sur la place centrale.',
  });
  const mDateAdded = { ...mDateOrig, detail: 'Fête d’été le 14/07/2026 sur la place centrale.' };

  const mManualOrig = makeOldAutoMemory('m-man-a', 'Balade Loire', 'Promenade tranquille en bord de Loire.', 112);
  const capManual = buildValidTestCapsule({
    id: 'cap-src-manual',
    sourceMemories: [mManualOrig, mDel2],
    summaryText: 'Promenade tranquille en bord de Loire.',
  });
  const mManualNow = { ...mManualOrig, source: 'manual' };

  const memories = [mDel2, mMod1Changed, mMod2, mProtSensitive, mProt2, mDateAdded, mManualNow];
  const res = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'céramique Bourges photo argentique hôpital fête Loire',
    capsules: [capDeleted, capModified, capMedical, capDated, capManual],
    memories,
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(res.length, 0);
});

test('Phase 8B-2B - 4, 5 & 6. Signature incorrecte, dates incohérentes et période temporelle falsifiée', () => {
  const { PaulineContext, PaulineCapsulesVm } = createPhase8b2bHarness();

  const m1 = makeOldAutoMemory('m-dt-1', 'Atelier vitrail', 'Découverte de la découpe de verre coloré.', 120);
  const m2 = makeOldAutoMemory('m-dt-2', 'Plomb vitrail', 'Soudure à l’étain sur un petit panneau.', 110);
  const baseCap = buildValidTestCapsule({
    id: 'cap-base-dates',
    sourceMemories: [m1, m2],
    summaryText: 'Atelier vitrail, découpe de verre coloré et soudure à l’étain.',
  });

  // 4. Signature incorrecte
  const wrongSigCap = { ...baseCap, id: 'cap-bad-sig', sourceSignature: 'sig-v1:1234567890abcdef' };

  // 5. Dates incohérentes (toCreatedAt < fromCreatedAt, updatedAt < createdAt, NaN)
  const invertedDatesCap = {
    ...baseCap,
    id: 'cap-inv-dates',
    fromCreatedAt: baseCap.toCreatedAt + 1000,
    toCreatedAt: baseCap.fromCreatedAt,
  };
  const invertedUpdatedCap = {
    ...baseCap,
    id: 'cap-inv-upd',
    updatedAt: baseCap.createdAt - 1000,
  };
  const nanDateCap = {
    ...baseCap,
    id: 'cap-nan-date',
    fromCreatedAt: Number.NaN,
  };

  // 6a. Stale incohérent (stale:false mais staleAt non null)
  const staleIncoherentCap = {
    ...baseCap,
    id: 'cap-stale-bad',
    stale: false,
    staleAt: BASE_NOW_MS,
  };

  const resInvalid = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'vitrail verre soudure',
    capsules: [wrongSigCap, invertedDatesCap, invertedUpdatedCap, nanDateCap, staleIncoherentCap],
    memories: [m1, m2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resInvalid.length, 0);

  // 6b. Période temporelle incorrecte (bornes fromCreatedAt/toCreatedAt falsifiées par rapport aux sources réelles) -> REJETÉE
  const mismatchedPeriodCap = {
    ...baseCap,
    id: 'cap-period-mismatch',
    fromCreatedAt: m1.createdAt - DAY_MS,
    toCreatedAt: m2.createdAt + DAY_MS,
  };
  const sigMismatchCheck = PaulineCapsulesVm.verifyCapsuleSignature(mismatchedPeriodCap, [m1, m2], {
    nowMs: BASE_NOW_MS,
  });
  assert.equal(sigMismatchCheck.valid, false);
  assert.equal(sigMismatchCheck.reason, 'period_mismatch');
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'vitrail verre soudure',
      capsules: [mismatchedPeriodCap],
      memories: [m1, m2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // 6c. Garde défensive dans selectSupportingCapsulesForContext même avec un helper factice permissif
  const permissiveHelper = {
    validateMemoryCapsule: (c) => ({ ok: true, capsule: c }),
    verifyCapsuleSignature: () => ({ valid: true, reason: 'ok' }),
  };
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'vitrail verre soudure',
      capsules: [mismatchedPeriodCap],
      memories: [m1, m2],
      capsulesHelper: permissiveHelper,
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // 6d. Bornes temporelles exactes identiques aux sources -> ACCEPTÉE
  const exactRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'vitrail verre soudure',
    capsules: [baseCap],
    memories: [m1, m2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(exactRes.length, 1);
  assert.equal(exactRes[0].id, 'cap-base-dates');

  // 6e. Bornes futures injustifiées (capsule ou souvenir dans le futur) -> REJETÉES sans modification du stockage
  const futureCap = {
    ...baseCap,
    id: 'cap-future-dates',
    toCreatedAt: BASE_NOW_MS + 2 * DAY_MS,
    createdAt: BASE_NOW_MS + 3 * DAY_MS,
    updatedAt: BASE_NOW_MS + 3 * DAY_MS,
  };
  assert.equal(PaulineCapsulesVm.validateMemoryCapsule(futureCap, { nowMs: BASE_NOW_MS }).ok, false);
  assert.equal(PaulineCapsulesVm.verifyCapsuleSignature(futureCap, [m1, m2], { nowMs: BASE_NOW_MS }).valid, false);
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'vitrail verre soudure',
      capsules: [futureCap],
      memories: [m1, m2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  const futureMem = { ...m2, createdAt: BASE_NOW_MS + DAY_MS };
  const capFromFutureMem = buildValidTestCapsule({
    id: 'cap-future-source',
    sourceMemories: [m1, futureMem],
    summaryText: 'Atelier vitrail et futur invalide.',
    nowMs: BASE_NOW_MS + 2 * DAY_MS,
  });
  const futureSourceVerify = PaulineCapsulesVm.verifyCapsuleSignature(capFromFutureMem, [m1, futureMem], {
    nowMs: BASE_NOW_MS,
  });
  assert.equal(futureSourceVerify.valid, false);
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'vitrail verre soudure',
      capsules: [capFromFutureMem],
      memories: [m1, futureMem],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );
});

test('Phase 8B-2B - 7, 8 & 9. Informations trop vagues, contradiction avec souvenir récent et deux capsules contradictoires', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  // 7. Trop vague
  const mV1 = makeOldAutoMemory('m-vag-1', 'Souvenir 1', 'Des choses diverses du quotidien.', 130);
  const mV2 = makeOldAutoMemory('m-vag-2', 'Souvenir 2', 'Quelques moments généraux.', 120);
  const vagueCap = buildValidTestCapsule({
    id: 'cap-too-vague',
    sourceMemories: [mV1, mV2],
    summaryText: 'Souvenirs anciens généraux sur des choses et moments divers.',
  });
  const emptyCap = buildValidTestCapsule({
    id: 'cap-empty-summary',
    sourceMemories: [mV1, mV2],
    summaryText: '',
  });
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'souvenirs anciens choses moments',
      capsules: [vagueCap, emptyCap],
      memories: [mV1, mV2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // 8. Contradiction avec un souvenir récent
  const mRun1 = makeOldAutoMemory('m-run-1', 'Course à pied', 'Court régulièrement le dimanche matin au parc.', 140);
  const mRun2 = makeOldAutoMemory('m-run-2', 'Baskets trail', 'A acheté des chaussures de course bleues.', 135);
  const capRun = buildValidTestCapsule({
    id: 'cap-run',
    sourceMemories: [mRun1, mRun2],
    summaryText: 'Pratique régulière de la course à pied au parc le dimanche.',
    facts: ['Course à pied le dimanche'],
  });
  const newerStopRun = {
    id: 'm-run-new',
    title: 'Pause course',
    detail: 'A arrêté la course à pied à cause du genou, elle préfère la natation.',
    source: 'auto',
    createdAt: BASE_NOW_MS - 4 * DAY_MS,
  };
  assert.equal(
    PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'Tu vas courir au parc dimanche ?',
      capsules: [capRun],
      memories: [newerStopRun, mRun1, mRun2],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // 9. Deux capsules qui se contredisent (ancienne vs plus récente avec sources plus récentes)
  const mOldJob1 = makeOldAutoMemory('m-job-1', 'Poste boulangerie', 'Travaille comme vendeuse à la boulangerie du coin.', 180);
  const mOldJob2 = makeOldAutoMemory('m-job-2', 'Horaires boulangerie', 'Commence tôt le matin à la boulangerie.', 175);
  const capOldJob = buildValidTestCapsule({
    id: 'cap-old-job',
    sourceMemories: [mOldJob1, mOldJob2],
    summaryText: 'Travaille à la boulangerie du coin le matin.',
    facts: ['Travaille en boulangerie'],
  });

  const mNewJob1 = makeOldAutoMemory('m-job-3', 'Nouveau poste cantine', 'Travaille maintenant en restauration scolaire à Tours.', 95);
  const mNewJob2 = makeOldAutoMemory('m-job-4', 'Service cantine', 'Prépare le service du midi à l’école primaire.', 90);
  const capNewJob = buildValidTestCapsule({
    id: 'cap-new-job',
    sourceMemories: [mNewJob1, mNewJob2],
    summaryText: 'Travaille maintenant en restauration scolaire et cantine à Tours.',
    facts: ['Travaille en restauration scolaire'],
    places: ['Tours'],
  });

  const filler = Array.from({ length: 40 }, (_, i) =>
    makeOldAutoMemory('m-filler-' + i, 'Météo quotidienne ' + i, 'Ciel nuageux calme sans événement particulier numéro ' + i + '.', i + 1)
  );
  const resTwoConflicting = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Comment ça se passe à ton travail en ce moment ?',
    capsules: [capOldJob, capNewJob],
    memories: [...filler, mNewJob2, mNewJob1, mOldJob2, mOldJob1],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(resTwoConflicting.length, 1);
  assert.equal(resTwoConflicting[0].id, 'cap-new-job');
});

test('Phase 8B-2B - 10, 11, 12 & 13. Personnes différentes, couverture déjà sélectionnée, sujet absent des 24 souvenirs et plafond de caractères', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  // 10. Plusieurs capsules sur des personnes différentes (Charlène, Noémie, Lucas)
  const mCh = makeOldAutoMemory('m-ch', 'Sortie Charlène', 'Soirée jazz mémorable avec Charlène dans le Vieux-Tours.', 130);
  const mNo = makeOldAutoMemory('m-no', 'Goûter Noémie', 'A cuisiné un Paris-Brest avec sa sœur Noémie.', 120);
  const mLu = makeOldAutoMemory('m-lu', 'Escalade Lucas', 'Séance d’escalade en bloc avec Lucas.', 110);

  const capCh = buildValidTestCapsule({
    id: 'cap-charlene',
    sourceMemories: [mCh],
    summaryText: 'Soirée jazz conviviale avec Charlène dans le Vieux-Tours.',
    people: ['Charlène'],
    places: ['Vieux-Tours'],
  });
  const capNo = buildValidTestCapsule({
    id: 'cap-noemie',
    sourceMemories: [mNo],
    summaryText: 'Après-midi pâtisserie Paris-Brest avec Noémie.',
    people: ['Noémie'],
  });
  const capLu = buildValidTestCapsule({
    id: 'cap-lucas',
    sourceMemories: [mLu],
    summaryText: 'Séance d’escalade en bloc avec Lucas.',
    people: ['Lucas'],
  });

  const filler24 = Array.from({ length: 24 }, (_, i) =>
    makeOldAutoMemory('m-top-' + i, 'Note récente ' + i, 'Journée tranquille numéro ' + i + ' sans lien particulier.', i + 1)
  );
  const allMemories = [...filler24, mLu, mNo, mCh];

  // Sujet ciblant uniquement Charlène et Noémie -> Lucas ne doit pas être retenu
  const selTwoPeople = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu as des nouvelles de Charlène et Noémie ?',
    capsules: [capLu, capCh, capNo],
    memories: allMemories,
    associative: [],
    recentGeneral: filler24.slice(0, 14),
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(selTwoPeople.length, 2);
  const selectedIds = selTwoPeople.map((c) => c.id);
  assert.ok(selectedIds.includes('cap-charlene'));
  assert.ok(selectedIds.includes('cap-noemie'));
  assert.ok(!selectedIds.includes('cap-lucas'));

  // 11. Pertinente mais déjà couverte par les souvenirs sélectionnés (associative / recentGeneral)
  const coveredRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu as des nouvelles de Charlène ?',
    capsules: [capCh],
    memories: allMemories,
    associative: [mCh],
    recentGeneral: filler24.slice(0, 14),
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(coveredRes.length, 0);

  // 12. Pertinente pour un sujet ancien absent des 24 souvenirs sélectionnés (via buildPaulineSystemInstruction avec useMemoryCapsules: true)
  const mAncientOutside24 = makeOldAutoMemory(
    'm-anc-25',
    'Exposition estivale',
    'Exposition de céramiques japonaises dans une petite galerie tranquille.',
    160
  );
  const capAncient = buildValidTestCapsule({
    id: 'cap-ancient-kyoto',
    sourceMemories: [mAncientOutside24],
    summaryText: 'Exposition raku de céramiques japonaises à Blois avec démonstration de thé matcha.',
    places: ['Blois'],
    facts: ['Céramiques raku japonaises', 'Démonstration de thé matcha'],
  });
  const sysOut = PaulineContext.buildPaulineSystemInstruction({
    userMessage: 'Tu te souviens du thé matcha à Blois ?',
    userName: 'Julien',
    messages: [{ id: 'u1', sender: 'user', text: 'Coucou', createdAt: BASE_NOW_MS - 60000 }],
    memories: [...filler24, mAncientOutside24],
    memoryCapsules: [capAncient],
    useMemoryCapsules: true,
    now: new Date(BASE_NOW_MS),
  });
  assert.ok(sysOut.includes('=== REPÈRES ANCIENS SYNTHÉTISÉS — INDICES SECONDAIRES ==='));
  assert.ok(sysOut.includes('Blois'));
  assert.ok(sysOut.includes('matcha'));

  // 13. Capsule dépassant le plafond de 1 000 caractères
  const mMax1 = makeOldAutoMemory('m-max-1', 'Voyage Bretagne', 'Long séjour itinérant sur les sentiers côtiers en Bretagne.', 150);
  const hugeSummary = ('Sentiers douaniers de Bretagne, criques sauvages, phares bretons et crêpes au sarrasin à Quimper. ').repeat(11);
  const hugeCap = buildValidTestCapsule({
    id: 'cap-huge-1000',
    sourceMemories: [mMax1],
    summaryText: hugeSummary,
    facts: ['Sentier GR34', 'Phares du Finistère', 'Crêpes au sarrasin'],
    places: ['Quimper', 'Camaret'],
  });
  const hugeSel = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Bretagne Quimper phares crêpes',
    capsules: [hugeCap],
    memories: [...filler24, mMax1],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(hugeSel.length, 1);
  const hugeBlock = PaulineContext.formatCapsulesSecondaryBlock(hugeSel);
  assert.ok(hugeBlock.length <= 1000, 'Le bloc formaté doit être <= 1000 car., reçu : ' + hugeBlock.length);
  assert.ok(hugeBlock.endsWith('…'));
});

test('Phase 8B-2B - 14 & 15. Échec partiel d’une capsule parmi plusieurs & exception levée pendant vérification', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  const mA = makeOldAutoMemory('m-ok-a', 'Cours d’italien', 'Suit un cours d’italien le jeudi soir.', 120);
  const mB = makeOldAutoMemory('m-ok-b', 'Roman policier', 'Lit un roman policier suédois captivant.', 115);

  const validCap1 = buildValidTestCapsule({
    id: 'cap-ok-1',
    sourceMemories: [mA],
    summaryText: 'Cours d’italien le jeudi soir avec exercices de conversation.',
  });
  const invalidCapMiddle = { id: 'cap-bad-middle', sourceMemoryIds: [123] };
  const validCap2 = buildValidTestCapsule({
    id: 'cap-ok-2',
    sourceMemories: [mB],
    summaryText: 'Lecture de romans policiers suédois en soirée.',
  });

  // 14. Une capsule échoue au milieu : les 2 valides restent sélectionnées
  const mixedRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu continues le cours d’italien et les romans policiers ?',
    capsules: [validCap1, invalidCapMiddle, validCap2],
    memories: [mA, mB],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(mixedRes.length, 2);

  // 15. Exception jetée pendant validateMemoryCapsule et pendant verifyCapsuleSignature sur une capsule -> isolée, sans crash
  const throwingHelper = {
    validateMemoryCapsule(raw) {
      if (raw && raw.id === 'cap-throw-validate') {
        throw new Error('Boom validateMemoryCapsule simulé');
      }
      return PaulineCapsules.validateMemoryCapsule(raw);
    },
    verifyCapsuleSignature(cap, memories) {
      if (cap && cap.id === 'cap-throw-sig') {
        throw new Error('Boom verifyCapsuleSignature simulé');
      }
      return PaulineCapsules.verifyCapsuleSignature(cap, memories);
    },
  };
  const capThrowVal = buildValidTestCapsule({
    id: 'cap-throw-validate',
    sourceMemories: [mA],
    summaryText: 'Italien à ignorer sur exception.',
  });
  const capThrowSig = buildValidTestCapsule({
    id: 'cap-throw-sig',
    sourceMemories: [mA],
    summaryText: 'Italien à ignorer sur exception de signature.',
  });

  const safeAfterThrow = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'italien romans policiers',
    capsules: [capThrowVal, capThrowSig, validCap2],
    memories: [mA, mB],
    capsulesHelper: throwingHelper,
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(safeAfterThrow.length, 1);
  assert.equal(safeAfterThrow[0].id, 'cap-ok-2');
});

test('Phase 8B-2B - 16, 17 & 18. Stockage absent/corrompu/inaccessible, cache après invalidation et rechargement simulé', () => {
  const m1 = makeOldAutoMemory('m-st-1', 'Peinture huile', 'Peint des paysages de Loire à l’huile.', 130);
  const m2 = makeOldAutoMemory('m-st-2', 'Chevalet bois', 'A installé un chevalet près de la fenêtre.', 120);
  const cap1 = buildValidTestCapsule({
    id: 'cap-st-1',
    sourceMemories: [m1, m2],
    summaryText: 'Peinture à l’huile de paysages de Loire sur chevalet.',
    places: ['Loire'],
  });

  // 16a. Stockage absent
  const emptyHarness = createPhase8b2bHarness({
    initialStorage: { pauline_pwa_memories_v1: JSON.stringify([m1, m2]) },
  });
  assert.equal(emptyHarness.hooks.state.memoryCapsules.length, 0);

  // 16b. Stockage JSON syntaxiquement corrompu -> fallback [], aucune réécriture destructive
  const brokenJson = '{not-valid-json[';
  const corruptJsonHarness = createPhase8b2bHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify([m1, m2]),
      pauline_pwa_memory_capsules_v1: brokenJson,
    },
  });
  assert.equal(corruptJsonHarness.hooks.state.memoryCapsules.length, 0);
  assert.equal(corruptJsonHarness.storageMap.get('pauline_pwa_memory_capsules_v1'), brokenJson);

  // 16c. Stockage inaccessible (localStorage.getItem throw + localStorage absent)
  const throwingHarness = createPhase8b2bHarness({
    throwOnGetPredicate: (key) => (key === 'pauline_pwa_memory_capsules_v1' ? new Error('Storage denied') : null),
  });
  assert.equal(throwingHarness.hooks.state.memoryCapsules.length, 0);
  assert.doesNotThrow(() => throwingHarness.hooks.refreshMemoryCapsulesCacheFromStorage());
  assert.equal(throwingHarness.hooks.state.memoryCapsules.length, 0);

  const noStorageHarness = createPhase8b2bHarness({ omitLocalStorage: true });
  assert.equal(noStorageHarness.hooks.state.memoryCapsules.length, 0);

  // 17 & 18. Invalidation d’un souvenir source -> cache mis à jour avec stale:true, puis rechargement simulé dans une nouvelle instance
  const sharedStorage = new Map([
    ['pauline_pwa_memories_v1', JSON.stringify([m1, m2])],
    ['pauline_pwa_memory_capsules_v1', JSON.stringify([cap1])],
  ]);
  const liveHarness = createPhase8b2bHarness({ sharedStorageMap: sharedStorage });
  assert.equal(liveHarness.hooks.state.memoryCapsules.length, 1);
  assert.equal(liveHarness.hooks.state.memoryCapsules[0].stale, false);

  const invRes = liveHarness.hooks.invalidateMemoryCapsulesOnMemoryChange(m1.id, 'edited');
  assert.equal(invRes.ok, true);
  assert.equal(invRes.changed, true);
  assert.equal(liveHarness.hooks.state.memoryCapsules.length, 1);
  assert.equal(liveHarness.hooks.state.memoryCapsules[0].stale, true);

  // Le sélecteur rejette la capsule invalidée présente en cache
  assert.equal(
    liveHarness.PaulineContext.selectSupportingCapsulesForContext({
      userMessage: 'peinture huile Loire chevalet',
      capsules: liveHarness.hooks.state.memoryCapsules,
      memories: liveHarness.hooks.state.memories,
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    }).length,
    0
  );

  // Rechargement simulé : reloadAppStateFromStorage + recréation complète du runtime
  liveHarness.hooks.reloadAppStateFromStorage();
  assert.equal(liveHarness.hooks.state.memoryCapsules.length, 1);
  assert.equal(liveHarness.hooks.state.memoryCapsules[0].stale, true);

  const reloadedHarness = createPhase8b2bHarness({ sharedStorageMap: sharedStorage });
  assert.equal(reloadedHarness.hooks.state.memoryCapsules.length, 1);
  assert.equal(reloadedHarness.hooks.state.memoryCapsules[0].stale, true);
  assert.equal(reloadedHarness.hooks.USE_MEMORY_CAPSULES, false);
  assert.equal(reloadedHarness.hooks.state.settings.compactionEnabled, false);
  const geminiOrPiperCalls = reloadedHarness.networkCalls.filter((u) => !u.includes('api.open-meteo.com'));
  assert.equal(geminiOrPiperCalls.length, 0);
});

test('Phase 8B-2B - 19. Non-régression stricte : prompt historique, 143 souvenirs/ordre, extraction, sauvegarde, fichiers protégés, 0 réseau', () => {
  const memories143 = make143FictionalMemories();
  const memoriesSnapshot = JSON.stringify(memories143);
  const originalIdsInOrder = memories143.map((m) => m.id);

  const mOldPair = memories143.slice(-3, -1);
  const validCap = buildValidTestCapsule({
    id: 'cap-nonreg-143',
    sourceMemories: mOldPair,
    summaryText: 'Activités calmes à Tours issues de vieux souvenirs fictifs.',
    places: ['Tours'],
  });

  const harnessNoCap = createPhase8b2bHarness({
    initialStorage: {
      pauline_pwa_memories_v1: memoriesSnapshot,
      pauline_pwa_settings_v1: JSON.stringify({ userName: 'Julien', model: 'gemini-3.5-flash-lite' }),
    },
  });
  const harnessWithCap = createPhase8b2bHarness({
    initialStorage: {
      pauline_pwa_memories_v1: memoriesSnapshot,
      pauline_pwa_memory_capsules_v1: JSON.stringify([validCap]),
      pauline_pwa_settings_v1: JSON.stringify({ userName: 'Julien', model: 'gemini-3.5-flash-lite' }),
    },
  });

  // Drapeaux obligatoires désactivés
  assert.equal(harnessWithCap.hooks.USE_MEMORY_CAPSULES, false);
  assert.equal(harnessWithCap.PaulineContext.USE_MEMORY_CAPSULES_DEFAULT, false);
  assert.equal(harnessWithCap.hooks.state.settings.compactionEnabled, false);

  // Prompts et payloads strictement identiques octet par octet
  const promptA = harnessNoCap.hooks.buildPaulinePrompt('Coucou Pauline, on parle de Tours ?', { nowMs: BASE_NOW_MS });
  const promptB = harnessWithCap.hooks.buildPaulinePrompt('Coucou Pauline, on parle de Tours ?', { nowMs: BASE_NOW_MS });
  assert.equal(promptB, promptA);

  const payloadA = JSON.stringify(
    harnessNoCap.hooks.buildPaulineChatPayload('Raconte-moi ta journée à Tours', { nowMs: BASE_NOW_MS, voiceMode: false })
  );
  const payloadB = JSON.stringify(
    harnessWithCap.hooks.buildPaulineChatPayload('Raconte-moi ta journée à Tours', { nowMs: BASE_NOW_MS, voiceMode: false })
  );
  assert.equal(payloadB, payloadA);

  // Extraction inchangée
  const extParams = {
    userMessage: 'J’ai acheté du pain complet ce matin',
    paulineReply: 'Super, on aura du bon pain !',
    existingMemories: harnessWithCap.hooks.state.memories,
    existingEvents: harnessWithCap.hooks.state.events,
    now: new Date(BASE_NOW_MS),
  };
  assert.equal(
    harnessWithCap.PaulineContext.buildExtractionPrompt(extParams),
    harnessNoCap.PaulineContext.buildExtractionPrompt(extParams)
  );

  // 143 souvenirs inchangés et dans l’ordre exact
  assert.equal(harnessWithCap.hooks.state.memories.length, 143);
  assert.equal(JSON.stringify(harnessWithCap.hooks.state.memories), memoriesSnapshot);
  assert.deepEqual(
    harnessWithCap.hooks.state.memories.map((m) => m.id),
    originalIdsInOrder
  );

  // Sauvegarde (export) inclut fidèlement les 143 souvenirs et l’état des capsules sans altération
  harnessWithCap.hooks.exportBackupToFile();
  assert.equal(harnessWithCap.downloads.length, 1);
  const exportedJson = Array.from(harnessWithCap.blobTexts.values())[0];
  const exportedParsed = JSON.parse(exportedJson);
  const exportedMemories = exportedParsed.keys[harnessWithCap.hooks.STORAGE_KEYS.memories];
  const exportedCapsules = exportedParsed.keys[harnessWithCap.hooks.RESERVED_CAPSULE_KEYS.memoryCapsules];
  assert.equal(exportedMemories.length, 143);
  assert.equal(JSON.stringify(exportedMemories), memoriesSnapshot);
  assert.equal(Array.isArray(exportedCapsules), true);
  assert.equal(exportedCapsules.length, 1);

  // Zéro appel réseau Gemini ou Piper (hors éventuelle requête météo Open-Meteo lancée à l'init)
  assert.equal(harnessNoCap.networkCalls.filter((u) => !u.includes('api.open-meteo.com')).length, 0);
  assert.equal(harnessWithCap.networkCalls.filter((u) => !u.includes('api.open-meteo.com')).length, 0);

  // Fichiers vocaux et socle protégés : présence et absence de altération de constantes clés
  const swSrc = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  assert.ok(swSrc.includes("const CACHE_NAME = 'pauline-pwa-v47'"));
  assert.equal(harnessWithCap.hooks.APP_BUILD_ID, 'p8b1-app-20261218');
});

test('Phase 8B-2B-C - 20. Contradictions entre capsules (dates identiques, dates différentes, ordre inversé) & sujets compatibles', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  // 20a. Deux capsules contradictoires à score et DATES IDENTIQUES -> rejet prudent des deux dans les deux ordres
  const mLyonSame = makeOldAutoMemory('m-lyon-eq', 'Ville Lyon', 'Habite à Lyon près de la place Bellecour.', 120);
  const mBdxSame = makeOldAutoMemory('m-bdx-eq', 'Ville Bordeaux', 'Vit à Bordeaux dans le quartier des Chartrons.', 120);
  const capLyonSame = buildValidTestCapsule({
    id: 'cap-lyon-same-date',
    sourceMemories: [mLyonSame],
    summaryText: 'Habite à Lyon près de la place Bellecour.',
    facts: ['Habite à Lyon'],
    places: ['Lyon'],
  });
  const capBdxSame = buildValidTestCapsule({
    id: 'cap-bdx-same-date',
    sourceMemories: [mBdxSame],
    summaryText: 'Vit à Bordeaux dans le quartier des Chartrons.',
    facts: ['Vit à Bordeaux'],
    places: ['Bordeaux'],
  });

  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capLyonSame, capBdxSame), true);

  const forwardRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capLyonSame, capBdxSame],
    memories: [mLyonSame, mBdxSame],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(forwardRes.length, 0);

  const reversedRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capBdxSame, capLyonSame],
    memories: [mBdxSame, mLyonSame],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(reversedRes.length, 0);

  // 20b. Plusieurs capsules dont une paire contradictoire à égalité parfaite : les 2 incompatibles sont rejetées, la compatible (guitare) reste sélectionnée
  const mGuiSame = makeOldAutoMemory('m-gui-ok', 'Guitare folk', 'Joue de la guitare folk acoustique le soir.', 120);
  const capGui = buildValidTestCapsule({
    id: 'cap-guitare-ok',
    sourceMemories: [mGuiSame],
    summaryText: 'Joue de la guitare folk acoustique en soirée.',
    facts: ['Joue de la guitare folk'],
  });
  const mixedWithOneConflict = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites où et tu joues encore de la guitare folk ?',
    capsules: [capLyonSame, capBdxSame, capGui],
    memories: [mLyonSame, mBdxSame, mGuiSame],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.deepEqual(
    Array.from(mixedWithOneConflict, (c) => c.id),
    ['cap-guitare-ok']
  );

  // 20c. Deux capsules contradictoires à DATES DIFFÉRENTES avec périodes chevauchantes (ne pas supposer que toCreatedAt suffit sans check)
  const mOverlapLyon = makeOldAutoMemory('m-ov-lyon', 'Logement Lyon', 'Habite à Lyon dans un studio tranquille.', 180);
  const mOverlapExtra = makeOldAutoMemory('m-ov-extra', 'Marché Croix-Rousse', 'Acheté des légumes au marché bio.', 80);
  const mMiddleBdx = makeOldAutoMemory('m-mid-bdx', 'Installation Bordeaux', 'Habite à Bordeaux près des Chartrons.', 90);
  const capOverlapLyon = buildValidTestCapsule({
    id: 'cap-ov-lyon',
    sourceMemories: [mOverlapLyon, mOverlapExtra],
    summaryText: 'Habite à Lyon dans un studio tranquille et va au marché.',
    places: ['Lyon'],
  });
  const capMiddleBdx = buildValidTestCapsule({
    id: 'cap-mid-bdx',
    sourceMemories: [mMiddleBdx],
    summaryText: 'Habite à Bordeaux près des Chartrons.',
    places: ['Bordeaux'],
  });
  const diffDatesForward = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capOverlapLyon, capMiddleBdx],
    memories: [mOverlapExtra, mMiddleBdx, mOverlapLyon],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  const diffDatesReversed = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu habites à Lyon ou à Bordeaux ?',
    capsules: [capMiddleBdx, capOverlapLyon],
    memories: [mOverlapExtra, mMiddleBdx, mOverlapLyon],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(diffDatesForward.length, 1);
  assert.equal(diffDatesReversed.length, 1);

  // 20d. Deux capsules COMPATIBLES sur un même sujet -> toutes deux retenues
  const mGui2 = makeOldAutoMemory('m-gui-2', 'Solfège guitare', 'Suit un atelier de solfège et d’accords de guitare.', 115);
  const capGui2 = buildValidTestCapsule({
    id: 'cap-guitare-solfege',
    sourceMemories: [mGui2],
    summaryText: 'Suit des cours de solfège et d’accords pour progresser à la guitare.',
    facts: ['Atelier de solfège et accords'],
  });
  assert.equal(PaulineContext.hasContradictionBetweenCapsules(capGui, capGui2), false);
  const compatGuiRes = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu continues la guitare et le solfège ?',
    capsules: [capGui, capGui2],
    memories: [mGuiSame, mGui2],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(compatGuiRes.length, 2);
});

test('Phase 8B-2B-C - 21. Formulations verbales conjuguées et protection contre les faux positifs', () => {
  const { PaulineContext } = createPhase8b2bHarness();

  const mHab = makeOldAutoMemory('m-verb-hab', 'Logement', 'Habite à Lyon dans un appartement lumineux.', 120);
  const mVit = makeOldAutoMemory('m-verb-vit', 'Vie locale', 'Vit à Nantes près de l’Erdre.', 118);

  const capHab = buildValidTestCapsule({
    id: 'cap-verb-habite',
    sourceMemories: [mHab],
    summaryText: 'Habite à Lyon dans un appartement lumineux.',
    places: ['Lyon'],
  });
  const capVit = buildValidTestCapsule({
    id: 'cap-verb-vit',
    sourceMemories: [mVit],
    summaryText: 'Vit à Nantes près de l’Erdre.',
    places: ['Nantes'],
  });

  // Formulations conjuguées attendues sur "Habite à Lyon"
  for (const query of [
    'Tu habites où ?',
    'Où est-ce que tu habites ?',
    'Tu habitais où ?',
    'Tu vis où ?',
  ]) {
    const matched = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: query,
      capsules: [capHab],
      memories: [mHab],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(matched.length, 1, 'Devrait matcher pour : ' + query);
    assert.equal(matched[0].id, 'cap-verb-habite');
  }

  // "Tu vis où ?" doit aussi matcher "Vit à Nantes"
  const vitMatched = PaulineContext.selectSupportingCapsulesForContext({
    userMessage: 'Tu vis où ?',
    capsules: [capVit],
    memories: [mVit],
    useMemoryCapsules: true,
    nowMs: BASE_NOW_MS,
  });
  assert.equal(vitMatched.length, 1);
  assert.equal(vitMatched[0].id, 'cap-verb-vit');

  // Anti-faux-positifs : "visite", "habitude", "vite" ne doivent pas déclencher "Habite à Lyon" ou "Vit à Nantes"
  for (const falseQuery of [
    'Tu visites le musée ?',
    'Quelle habitude !',
    'Tu as des habitudes simples ?',
    'Tu pars vite ?',
  ]) {
    const noMatch = PaulineContext.selectSupportingCapsulesForContext({
      userMessage: falseQuery,
      capsules: [capHab, capVit],
      memories: [mHab, mVit],
      useMemoryCapsules: true,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(noMatch.length, 0, 'Ne doit pas faux-positiver sur : ' + falseQuery);
  }
});

