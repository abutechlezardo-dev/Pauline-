const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const PaulineCapsules = require(path.join(PWA_DIR, 'pauline-capsules.js'));
const PaulineBackup = require(path.join(PWA_DIR, 'pauline-backup.js'));

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0);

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

function makeFictionalMemoriesDataset(count = 60) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    list.push({
      id: 'mem-fictif-' + String(i).padStart(3, '0'),
      title: 'Note fictive ' + i,
      detail: 'Contenu fictif neutre numéro ' + i + ' pour test unitaire isolé.',
      source: 'auto',
      createdAt: BASE_NOW_MS - (i + 1) * DAY_MS,
    });
  }
  return list;
}

function createPhase8b1Harness(options = {}) {
  const storageMap = new Map(Object.entries(options.initialStorage || {}));
  let throwOnSetPredicate = options.throwOnSetPredicate || null;
  let throwOnRemovePredicate = options.throwOnRemovePredicate || null;
  let confirmResult = options.confirmResult !== undefined ? options.confirmResult : true;
  const downloads = [];
  const blobTexts = new Map();
  let blobSeq = 0;
  const createdButtons = [];

  const localStorageMock = {
    getItem(k) {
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
      if (typeof throwOnRemovePredicate === 'function') {
        const err = throwOnRemovePredicate(k, storageMap);
        if (err) throw err;
      }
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
      if (String(tag).toLowerCase() === 'button') {
        createdButtons.push(el);
      }
      return el;
    },
  };

  const windowObj = {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 Android', onLine: true },
    location: { origin: 'https://pauline.local' },
    confirm: () => Boolean(confirmResult),
    addEventListener() {},
  };

  function MockBlob(parts) {
    this.textContent = Array.isArray(parts) ? parts.join('') : String(parts || '');
  }

  const ctx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    localStorage: localStorageMock,
    Blob: MockBlob,
    URL: {
      createObjectURL(blob) {
        blobSeq += 1;
        const url = 'blob:pauline-p8b1-' + blobSeq;
        blobTexts.set(url, blob && blob.textContent ? blob.textContent : '');
        return url;
      },
      revokeObjectURL() {},
    },
    fetch: async () => {
      throw new Error('Aucun appel réseau autorisé dans les tests Phase 8B-1');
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
    'window.__testHooks = { state, APP_BUILD_ID, STORAGE_KEYS, RESERVED_CAPSULE_KEYS, saveJson, loadJson, readMemoryCapsulesFromStorage, saveMemoryCapsules, invalidateMemoryCapsulesOnMemoryChange, exportBackupToFile, importBackupFromText, reloadAppStateFromStorage, renderMemories, openMemoryDialog };\n  init();\n})();'
  );
  vm.runInContext(instrumentedAppCode, ctx, { filename: 'pwa/app.js' });

  return {
    ctx,
    storageMap,
    localStorageMock,
    getEl,
    downloads,
    blobTexts,
    createdButtons,
    setConfirmResult(val) {
      confirmResult = val;
    },
    setThrowOnSetPredicate(fn) {
      throwOnSetPredicate = fn;
    },
    hooks: () => vm.runInContext('window.__testHooks', ctx),
    PaulineCapsules: () => vm.runInContext('window.PaulineCapsules', ctx),
    PaulineBackup: () => vm.runInContext('window.PaulineBackup', ctx),
    PaulineContext: () => vm.runInContext('window.PaulineContext', ctx),
  };
}

test('1. Validation complète du schéma des capsules mémoire (frais et invalidés)', () => {
  const memories = makeFictionalMemoriesDataset(55);
  const batch = memories.slice(40, 45);
  const created = PaulineCapsules.createMemoryCapsule(batch, {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-fictif-001',
    people: ['Camille'],
    places: ['Nantes'],
    datedMarkers: [{ memoryId: batch[0].id, date: '2026-11-08', label: 'Note fictive 40' }],
    facts: ['Fait fictif neutre vérifié'],
    summaryText: '',
  });

  assert.equal(created.ok, true);
  const cap = created.capsule;
  assert.equal(cap.id, 'cap-fictif-001');
  assert.equal(cap.schemaVersion, 1);
  assert.equal(cap.kind, 'memory_batch');
  assert.equal(cap.batchSize, 20);
  assert.equal(cap.sourceMemoryIds.length, 5);
  assert.match(cap.sourceSignature, /^sig-v1:[0-9a-f]{16}$/);
  assert.equal(cap.stale, false);
  assert.equal(cap.staleReason, null);
  assert.equal(cap.staleAt, null);
  assert.equal(cap.fromCreatedAt, batch[4].createdAt);
  assert.equal(cap.toCreatedAt, batch[0].createdAt);
  assert.equal(cap.createdAt, BASE_NOW_MS);
  assert.equal(cap.updatedAt, BASE_NOW_MS);
  assert.deepEqual(cap.people, ['Camille']);
  assert.deepEqual(cap.places, ['Nantes']);
  assert.deepEqual(cap.datedMarkers, [
    { memoryId: batch[0].id, date: '2026-11-08', label: 'Note fictive 40' },
  ]);
  assert.deepEqual(cap.facts, ['Fait fictif neutre vérifié']);
  assert.equal(cap.summaryText, '');

  const checkFresh = PaulineCapsules.validateMemoryCapsule(cap);
  assert.equal(checkFresh.ok, true);

  const staleCap = {
    ...cap,
    stale: true,
    staleReason: 'source_modified',
    staleAt: BASE_NOW_MS + 1000,
    updatedAt: BASE_NOW_MS + 1000,
  };
  const checkStale = PaulineCapsules.validateMemoryCapsule(staleCap);
  assert.equal(checkStale.ok, true);

  const listCheck = PaulineCapsules.validateMemoryCapsulesList([cap]);
  assert.equal(listCheck.ok, true);
  assert.equal(listCheck.capsules.length, 1);
});

test('2. Rejet strict des capsules mal formées (types, champs manquants/inconnus, cohérence, pollution)', () => {
  const memories = makeFictionalMemoriesDataset(55);
  const valid = PaulineCapsules.createMemoryCapsule(memories.slice(40, 44), {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-valid-base',
  }).capsule;

  const invalidCases = [
    null,
    [],
    'not-an-object',
    (() => {
      const c = { ...valid };
      delete c.sourceSignature;
      return c;
    })(),
    { ...valid, unexpectedField: 'forbidden' },
    { ...valid, id: '   ' },
    { ...valid, schemaVersion: 2 },
    { ...valid, kind: 'wrong_kind' },
    { ...valid, batchSize: 2, sourceMemoryIds: valid.sourceMemoryIds },
    { ...valid, sourceMemoryIds: [] },
    { ...valid, sourceMemoryIds: [valid.sourceMemoryIds[0], valid.sourceMemoryIds[0]] },
    { ...valid, sourceSignature: 'bad-sig-format' },
    { ...valid, stale: 'true' },
    { ...valid, stale: false, staleReason: 'should_be_null' },
    { ...valid, stale: false, staleAt: BASE_NOW_MS },
    { ...valid, stale: true, staleReason: null, staleAt: BASE_NOW_MS },
    { ...valid, stale: true, staleReason: 'source_modified', staleAt: null },
    { ...valid, fromCreatedAt: valid.toCreatedAt + 1000 },
    { ...valid, updatedAt: valid.createdAt - 1 },
    { ...valid, people: [123] },
    { ...valid, places: ['   '] },
    { ...valid, facts: [null] },
    { ...valid, datedMarkers: [{ memoryId: 'm1', date: '2026-01-01', label: 'ok', extra: 1 }] },
    { ...valid, datedMarkers: [{ memoryId: '', date: '2026-01-01', label: 'ok' }] },
    { ...valid, summaryText: 42 },
  ];

  for (let i = 0; i < invalidCases.length; i += 1) {
    const res = PaulineCapsules.validateMemoryCapsule(invalidCases[i]);
    assert.equal(res.ok, false, 'Le cas invalide #' + i + ' doit être rejeté');
  }

  // Prototype pollution via JSON.parse
  const polluted = JSON.parse(
    JSON.stringify(valid).replace('"summaryText":""', '"summaryText":"","__proto__":{"evil":true}')
  );
  assert.equal(PaulineCapsules.validateMemoryCapsule(polluted).ok, false);

  // Doublon d'ID dans la liste
  const dupList = PaulineCapsules.validateMemoryCapsulesList([valid, { ...valid }]);
  assert.equal(dupList.ok, false);

  // sanitizeMemoryCapsules rejette les capsules mal formées et garde uniquement les valides
  const sanitized = PaulineCapsules.sanitizeMemoryCapsules([{ id: 'trop-simple' }, valid, null]);
  assert.equal(sanitized.length, 1);
  assert.equal(sanitized[0].id, valid.id);

  // readMemoryCapsules rejette JSON corrompu ou éléments invalides sans planter
  const mockStore = new Map([['pauline_pwa_memory_capsules_v1', '{corrompu']]);
  const storageObj = { getItem: (k) => (mockStore.has(k) ? mockStore.get(k) : null) };
  const corruptRead = PaulineCapsules.readMemoryCapsules(storageObj);
  assert.equal(corruptRead.ok, false);
  assert.equal(corruptRead.capsules.length, 0);

  mockStore.set('pauline_pwa_memory_capsules_v1', JSON.stringify([{ id: 'bad' }, valid]));
  const partialRead = PaulineCapsules.readMemoryCapsules(storageObj);
  assert.equal(partialRead.ok, false);
  assert.equal(partialRead.rejectedCount, 1);
  assert.equal(partialRead.capsules.length, 1);
});

test('3. Signature déterministe et détection des sources modifiées, supprimées ou protégées', () => {
  const memories = makeFictionalMemoriesDataset(55);
  const batch = memories.slice(40, 45);
  const cap = PaulineCapsules.createMemoryCapsule(batch, {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-sig-test',
  }).capsule;

  // Signature stable même si l'ordre du tableau source change
  const sigA = PaulineCapsules.computeCapsuleSourceSignature(batch);
  const sigB = PaulineCapsules.computeCapsuleSourceSignature(batch.slice().reverse());
  assert.equal(sigA, cap.sourceSignature);
  assert.equal(sigB, cap.sourceSignature);

  // Vérification positive intacte
  assert.equal(PaulineCapsules.verifyCapsuleSignature(cap, memories).valid, true);

  // 1) Modification d'un détail
  const editedDetail = memories.map((m) =>
    m.id === batch[1].id ? { ...m, detail: m.detail + '!' } : m
  );
  const checkDetail = PaulineCapsules.verifyCapsuleSignature(cap, editedDetail);
  assert.equal(checkDetail.valid, false);
  assert.equal(checkDetail.reason, 'source_modified');

  // 2) Modification d'un titre
  const editedTitle = memories.map((m) =>
    m.id === batch[0].id ? { ...m, title: 'Titre modifié' } : m
  );
  const checkTitle = PaulineCapsules.verifyCapsuleSignature(cap, editedTitle);
  assert.equal(checkTitle.valid, false);
  assert.equal(checkTitle.reason, 'source_modified');

  // 3) Suppression d'un souvenir source
  const deletedMem = memories.filter((m) => m.id !== batch[2].id);
  const checkDeleted = PaulineCapsules.verifyCapsuleSignature(cap, deletedMem);
  assert.equal(checkDeleted.valid, false);
  assert.equal(checkDeleted.reason, 'source_deleted');
  assert.deepEqual(checkDeleted.missingIds, [batch[2].id]);

  // 4) Souvenir passé en manuel ou protégé
  const protectedMem = memories.map((m) =>
    m.id === batch[3].id ? { ...m, source: 'manual' } : m
  );
  const checkProtected = PaulineCapsules.verifyCapsuleSignature(cap, protectedMem);
  assert.equal(checkProtected.valid, false);
  assert.equal(checkProtected.reason, 'source_protected');
});

test('4. Invalidation unitaire et intégration app.js lors de l’édition et de la suppression manuelle', () => {
  const memories = makeFictionalMemoriesDataset(55);
  const batch1 = memories.slice(36, 40);
  const batch2 = memories.slice(45, 49);
  const cap1 = PaulineCapsules.createMemoryCapsule(batch1, {
    allMemories: memories,
    nowMs: BASE_NOW_MS - 10000,
    id: 'cap-one',
  }).capsule;
  const cap2 = PaulineCapsules.createMemoryCapsule(batch2, {
    allMemories: memories,
    nowMs: BASE_NOW_MS - 10000,
    id: 'cap-two',
  }).capsule;

  const h = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(memories),
      pauline_pwa_memory_capsules_v1: JSON.stringify([cap1, cap2]),
    },
  });

  // a) Édition manuelle d'un souvenir appartenant à cap1
  const editedTarget = batch1[0];
  h.hooks().openMemoryDialog(editedTarget);
  h.getEl('memory-title-input').value = editedTarget.title + ' (précisé)';
  h.getEl('memory-detail-input').value = editedTarget.detail;
  h.getEl('memory-form').dispatchEvent({ type: 'submit', preventDefault() {} });

  const afterEditRead = h.hooks().readMemoryCapsulesFromStorage();
  assert.equal(afterEditRead.ok, true);
  assert.equal(afterEditRead.capsules.length, 2);
  const cap1AfterEdit = afterEditRead.capsules.find((c) => c.id === 'cap-one');
  const cap2AfterEdit = afterEditRead.capsules.find((c) => c.id === 'cap-two');
  assert.equal(cap1AfterEdit.stale, true);
  assert.equal(cap1AfterEdit.staleReason, 'source_modified');
  assert.ok(Number.isInteger(cap1AfterEdit.staleAt) && cap1AfterEdit.staleAt > 0);
  // cap2 non concernée reste fraîche
  assert.equal(cap2AfterEdit.stale, false);
  assert.equal(cap2AfterEdit.staleReason, null);

  // b) Suppression manuelle d'un souvenir appartenant à cap2 via bouton Supprimer
  h.createdButtons.length = 0;
  h.hooks().renderMemories();
  const deleteButtons = h.createdButtons.filter((b) => b.textContent === 'Supprimer');
  assert.equal(deleteButtons.length, 55);
  const targetIndex = h.hooks().state.memories.findIndex((m) => m.id === batch2[1].id);
  assert.ok(targetIndex >= 0);
  deleteButtons[targetIndex].click();

  const afterDeleteRead = h.hooks().readMemoryCapsulesFromStorage();
  const cap2AfterDel = afterDeleteRead.capsules.find((c) => c.id === 'cap-two');
  assert.equal(cap2AfterDel.stale, true);
  assert.equal(cap2AfterDel.staleReason, 'source_deleted');
  assert.equal(h.hooks().state.memories.length, 54);

  // c) Si aucune capsule n'existe en stockage, édition/suppression n'écrit aucune clé capsule
  const hNoCapsules = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(memories),
    },
  });
  hNoCapsules.hooks().openMemoryDialog(memories[40]);
  hNoCapsules.getEl('memory-title-input').value = 'Titre édité sans capsule';
  hNoCapsules.getEl('memory-detail-input').value = memories[40].detail;
  hNoCapsules.getEl('memory-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  assert.equal(hNoCapsules.storageMap.has('pauline_pwa_memory_capsules_v1'), false);
});

test('5. Exclusion stricte des souvenirs manuels, récents, protégés, critiques ou sans date valide', () => {
  const baseMemories = makeFictionalMemoriesDataset(50);
  const oldEnoughMs = BASE_NOW_MS - 45 * DAY_MS;

  const specialMemories = [
    // Rang 0..34 récents -> exclus même avec vieille date si dans les 35 premiers
    ...baseMemories.slice(0, 35),
    // Éligible témoin (hors 35 récents, auto, > 7 jours, non critique)
    {
      id: 'mem-eligible-ok',
      title: 'Tasse préférée',
      detail: 'Utilise une grande tasse bleue pour son thé vert.',
      source: 'auto',
      createdAt: oldEnoughMs,
    },
    // Manuel -> exclu
    {
      id: 'mem-excl-manual',
      title: 'Habitude lecture',
      detail: 'Lit trente minutes avant de dormir.',
      source: 'manual',
      createdAt: oldEnoughMs - DAY_MS,
    },
    // Trop récent (< 7 jours) même si rang > 35 -> exclu
    {
      id: 'mem-excl-too-recent',
      title: 'Recette tarte pommes',
      detail: 'A aimé la tarte aux pommes légère.',
      source: 'auto',
      createdAt: BASE_NOW_MS - 2 * DAY_MS,
    },
    // Drapeau protégé -> exclu
    {
      id: 'mem-excl-protected',
      title: 'Note épinglée',
      detail: 'Information marquée protégée par drapeau.',
      source: 'auto',
      protected: true,
      createdAt: oldEnoughMs - 2 * DAY_MS,
    },
    {
      id: 'mem-excl-pinned',
      title: 'Note pinned',
      detail: 'Information épinglée.',
      source: 'auto',
      pinned: true,
      createdAt: oldEnoughMs - 3 * DAY_MS,
    },
    // Critique / allergie / date anniversaire -> exclus
    {
      id: 'mem-excl-allergy',
      title: 'Allergie arachides',
      detail: 'Allergie alimentaire sévère aux cacahuètes.',
      source: 'auto',
      createdAt: oldEnoughMs - 4 * DAY_MS,
    },
    {
      id: 'mem-excl-anniv',
      title: 'Anniversaire famille',
      detail: 'Fête familiale annuelle en juillet.',
      source: 'auto',
      createdAt: oldEnoughMs - 5 * DAY_MS,
    },
    // Dates invalides -> exclus
    {
      id: 'mem-excl-nodate',
      title: 'Sans date',
      detail: 'Souvenir dépourvu de timestamp valide.',
      source: 'auto',
    },
    {
      id: 'mem-excl-nandate',
      title: 'Date NaN',
      detail: 'Souvenir avec date NaN.',
      source: 'auto',
      createdAt: Number.NaN,
    },
    {
      id: 'mem-excl-strdate',
      title: 'Date chaîne',
      detail: 'Souvenir avec date string invalide.',
      source: 'auto',
      createdAt: '2026-01-01',
    },
    {
      id: 'mem-excl-negdate',
      title: 'Date négative',
      detail: 'Souvenir avec timestamp négatif.',
      source: 'auto',
      createdAt: -100,
    },
  ];

  const { eligible, excluded } = PaulineCapsules.filterEligibleMemoriesForCapsules(specialMemories, {
    nowMs: BASE_NOW_MS,
  });

  const eligibleIds = eligible.map((m) => m.id);
  assert.deepEqual(eligibleIds, ['mem-eligible-ok']);

  const reasonById = new Map(excluded.map((e) => [e.id, e.reason]));
  assert.equal(reasonById.get('mem-fictif-000'), 'recent_window');
  assert.equal(reasonById.get('mem-excl-manual'), 'manual_source');
  assert.equal(reasonById.get('mem-excl-too-recent'), 'recent_window');
  assert.equal(reasonById.get('mem-excl-protected'), 'protected_flag');
  assert.equal(reasonById.get('mem-excl-pinned'), 'protected_flag');
  assert.equal(reasonById.get('mem-excl-allergy'), 'critical_content');
  assert.equal(reasonById.get('mem-excl-anniv'), 'critical_content');
  assert.equal(reasonById.get('mem-excl-nodate'), 'invalid_date');
  assert.equal(reasonById.get('mem-excl-nandate'), 'invalid_date');
  assert.equal(reasonById.get('mem-excl-strdate'), 'invalid_date');
  assert.equal(reasonById.get('mem-excl-negdate'), 'invalid_date');

  // Vérifier aussi l'exclusion spécifique par âge (< 7 jours) même hors fenêtre de rang
  const ageOnlyCheck = PaulineCapsules.classifyMemoryForCompaction(
    specialMemories.find((m) => m.id === 'mem-excl-too-recent'),
    specialMemories,
    { recentKeepCount: 0, nowMs: BASE_NOW_MS }
  );
  assert.equal(ageOnlyCheck.eligible, false);
  assert.equal(ageOnlyCheck.reason, 'too_recent');

  // createMemoryCapsule refuse tout lot contenant un souvenir exclu
  for (const forbiddenId of [
    'mem-excl-manual',
    'mem-excl-too-recent',
    'mem-excl-protected',
    'mem-excl-allergy',
    'mem-excl-nodate',
  ]) {
    const target = specialMemories.find((m) => m.id === forbiddenId);
    const attempt = PaulineCapsules.createMemoryCapsule([target], {
      allMemories: specialMemories,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(attempt.ok, false, forbiddenId + ' ne doit jamais être capsulé');
  }
});

test('6. Simulation de quota saturé : stockage secondaire isolé, zéro perte ni altération des souvenirs originaux', () => {
  const memories = makeFictionalMemoriesDataset(50);
  const cap = PaulineCapsules.createMemoryCapsule(memories.slice(40, 44), {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-quota-test',
  }).capsule;

  const memoriesJsonInitial = JSON.stringify(memories);
  const h = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: memoriesJsonInitial,
      pauline_pwa_memory_capsules_v1: JSON.stringify([cap]),
    },
  });

  // Simuler QuotaExceededError uniquement sur pauline_pwa_memory_capsules_v1
  h.setThrowOnSetPredicate((k) => {
    if (k === 'pauline_pwa_memory_capsules_v1') {
      const err = new Error('DOM Quota Reached on capsules');
      err.name = 'QuotaExceededError';
      return err;
    }
    return null;
  });

  // 6a. writeMemoryCapsules direct échoue proprement sans modifier memories
  const directWrite = h.PaulineCapsules().writeMemoryCapsules(h.localStorageMock, [cap]);
  assert.equal(directWrite.ok, false);
  assert.equal(directWrite.isQuotaError, true);
  assert.equal(h.storageMap.get('pauline_pwa_memories_v1'), memoriesJsonInitial);

  // 6b. saveMemoryCapsules en mode secondaire signale sans bloquer ni afficher #error-banner
  h.getEl('error-banner').classList.add('hidden');
  const secOk = h.hooks().saveMemoryCapsules([cap]);
  assert.equal(secOk, false);
  assert.equal(h.getEl('error-banner').classList.contains('hidden'), true);
  assert.equal(h.getEl('memories-storage-warning').classList.contains('hidden'), false);
  assert.equal(h.storageMap.get('pauline_pwa_memories_v1'), memoriesJsonInitial);

  // 6c. Édition manuelle d'un souvenir source quand l'écriture des capsules est bloquée par quota :
  // le souvenir édité est bien sauvegardé et les autres souvenirs ne sont ni perdus ni corrompus
  const editedMem = memories[41];
  h.hooks().openMemoryDialog(editedMem);
  h.getEl('memory-title-input').value = 'Titre sauvegardé malgré quota capsules';
  h.getEl('memory-detail-input').value = editedMem.detail;
  h.getEl('memory-form').dispatchEvent({ type: 'submit', preventDefault() {} });

  const storedAfterEdit = JSON.parse(h.storageMap.get('pauline_pwa_memories_v1'));
  assert.equal(storedAfterEdit.length, 50);
  assert.equal(storedAfterEdit[41].title, 'Titre sauvegardé malgré quota capsules');
  assert.equal(h.hooks().state.memories.length, 50);
});

test('7. Compatibilité complète Export / Import / Rollback Phase 8A-1 avec capsules valides et rejet capsules invalides', () => {
  const memories = makeFictionalMemoriesDataset(50);
  const cap = PaulineCapsules.createMemoryCapsule(memories.slice(38, 43), {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-backup-ok',
  }).capsule;

  const h = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(memories),
      pauline_pwa_memory_capsules_v1: JSON.stringify([cap]),
      pauline_pwa_settings_v1: JSON.stringify({ userName: 'Camille', compactionEnabled: false }),
    },
  });

  // a) Export complet inclut la capsule avec tous ses champs
  const exportRes = h.hooks().exportBackupToFile();
  assert.equal(exportRes.ok, true);
  const parsedExport = JSON.parse(exportRes.jsonText);
  assert.equal(parsedExport.keyPresence.pauline_pwa_memory_capsules_v1, true);
  assert.equal(parsedExport.keys.pauline_pwa_memory_capsules_v1.length, 1);
  assert.equal(parsedExport.keys.pauline_pwa_memory_capsules_v1[0].id, 'cap-backup-ok');
  assert.equal(
    parsedExport.keys.pauline_pwa_memory_capsules_v1[0].sourceSignature,
    cap.sourceSignature
  );

  // b) Rejet à la validation si une capsule dans la sauvegarde est mal formée
  const corruptedBackup = JSON.parse(exportRes.jsonText);
  corruptedBackup.keys.pauline_pwa_memory_capsules_v1[0].sourceSignature = 'invalid';
  const badRes = h.hooks().importBackupFromText(JSON.stringify(corruptedBackup));
  assert.equal(badRes.ok, false);

  // c) Import sur stockage vide -> restauration intégrale des souvenirs ET capsules
  h.storageMap.clear();
  h.setConfirmResult(true);
  const restoreOk = h.hooks().importBackupFromText(exportRes.jsonText);
  assert.equal(restoreOk.ok, true);
  assert.equal(JSON.parse(h.storageMap.get('pauline_pwa_memories_v1')).length, 50);
  assert.equal(JSON.parse(h.storageMap.get('pauline_pwa_memory_capsules_v1')).length, 1);

  // d) Rollback sous quota saturé lors d'un import avec nouvelles capsules -> état initial rétabli
  const modifiedBackup = JSON.parse(exportRes.jsonText);
  const cap2 = PaulineCapsules.createMemoryCapsule(memories.slice(43, 47), {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-backup-new',
  }).capsule;
  modifiedBackup.keys.pauline_pwa_memory_capsules_v1 = [cap, cap2];
  modifiedBackup.keys.pauline_pwa_settings_v1 = { userName: 'Modifié', compactionEnabled: false };

  let failOnceSettings = true;
  h.setThrowOnSetPredicate((k) => {
    if (failOnceSettings && k === 'pauline_pwa_settings_v1') {
      failOnceSettings = false;
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      return err;
    }
    return null;
  });

  const beforeCapsRaw = h.storageMap.get('pauline_pwa_memory_capsules_v1');
  const rollbackRes = h.hooks().importBackupFromText(JSON.stringify(modifiedBackup));
  assert.equal(rollbackRes.ok, false);
  assert.equal(rollbackRes.rolledBack, true);
  assert.equal(h.storageMap.get('pauline_pwa_memory_capsules_v1'), beforeCapsRaw);
});

test('8. Zéro modification des souvenirs originaux, compactionEnabled=false et aucune injection prompt', () => {
  const memories = makeFictionalMemoriesDataset(60);
  const snapshotBefore = JSON.stringify(memories);

  const h = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: snapshotBefore,
    },
  });

  // compactionEnabled strictement false partout
  assert.equal(h.hooks().state.settings.compactionEnabled, false);
  assert.equal(h.PaulineBackup().createEmptyCompactionConfig().compactionEnabled, false);
  assert.equal(h.storageMap.has('pauline_pwa_memory_capsules_v1'), false);

  // Filtrage + création de capsule + vérification + invalidation ne mutent JAMAIS les souvenirs originaux
  const { eligible } = PaulineCapsules.filterEligibleMemoriesForCapsules(memories, {
    nowMs: BASE_NOW_MS,
  });
  const created = PaulineCapsules.createMemoryCapsule(eligible.slice(0, 20), {
    allMemories: memories,
    nowMs: BASE_NOW_MS,
    id: 'cap-immutability-check',
  });
  assert.equal(created.ok, true);
  assert.equal(PaulineCapsules.verifyCapsuleSignature(created.capsule, memories).valid, true);
  const inv = PaulineCapsules.invalidateCapsulesForMemoryChange(
    [created.capsule],
    eligible[0].id,
    'edited',
    BASE_NOW_MS + 5000
  );
  assert.equal(inv.changed, true);

  // Tableau memories original inchangé octet pour octet
  assert.equal(JSON.stringify(memories), snapshotBefore);
  assert.equal(h.storageMap.get('pauline_pwa_memories_v1'), snapshotBefore);

  // Aucune mention de capsule ni de compaction dans le prompt conversationnel
  const sysPrompt = h.PaulineContext().buildPaulineSystemInstruction({
    userName: 'Camille',
    memories,
    events: [],
    recentMessages: [],
    now: new Date(BASE_NOW_MS),
  });
  assert.equal(/capsule|compaction/i.test(sysPrompt), false);
});

test('9. Intégrité des fichiers protégés, build/cache p8b1 / v47 et chargement scripts', () => {
  const indexHtml = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  const swJs = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const capsulesPos = indexHtml.indexOf('<script src="pauline-capsules.js" defer></script>');
  const backupPos = indexHtml.indexOf('<script src="pauline-backup.js" defer></script>');
  const appPos = indexHtml.indexOf('<script src="app.js" defer></script>');
  assert.ok(capsulesPos > 0);
  assert.ok(backupPos > capsulesPos);
  assert.ok(appPos > backupPos);

  assert.ok(swJs.includes("const CACHE_NAME = 'pauline-pwa-v47';"));
  assert.ok(swJs.includes("'./pauline-capsules.js'"));
  assert.ok(appJs.includes("const APP_BUILD_ID = 'p8b1-app-20261218';"));

  // Fichiers vocaux protégés rigoureusement intacts en taille
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-speech.js')).size, 53640);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-voice-mode.js')).size, 55135);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'piper-worker.js')).size, 41138);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-gemini-stream.js')).size, 62635);
  assert.equal(fs.statSync(path.join(PWA_DIR, 'pauline-life.js')).size, 173339);
});

test('10. Phase 8B-1-C : Corrections audit (stale refusé, critiques FR/accents, dates explicites, IDs stricts, préservation clé corrompue)', () => {
  const oldEnoughMs = BASE_NOW_MS - 45 * DAY_MS;
  const memA = {
    id: 'mem-audit-a',
    title: 'Café serré',
    detail: 'Préfère le café noir sans sucre le matin.',
    source: 'auto',
    createdAt: oldEnoughMs,
  };
  const memB = {
    id: 'mem-audit-b',
    title: 'Balade calme',
    detail: 'Marche souvent près du lac le dimanche matin.',
    source: 'auto',
    createdAt: oldEnoughMs - DAY_MS,
  };

  // 10a. verifyCapsuleSignature() refuse systématiquement toute capsule stale (même avec sources intactes)
  const freshCap = PaulineCapsules.createMemoryCapsule([memA, memB], {
    allMemories: [memA, memB],
    recentKeepCount: 0,
    nowMs: BASE_NOW_MS,
    id: 'cap-audit-stale',
  }).capsule;
  assert.equal(PaulineCapsules.verifyCapsuleSignature(freshCap, [memA, memB]).valid, true);

  for (const staleReason of [
    'manual_invalidation',
    'source_modified',
    'source_deleted',
    'source_protected',
  ]) {
    const staleCap = {
      ...freshCap,
      stale: true,
      staleReason,
      staleAt: BASE_NOW_MS + 1000,
      updatedAt: BASE_NOW_MS + 1000,
    };
    const res = PaulineCapsules.verifyCapsuleSignature(staleCap, [memA, memB]);
    assert.equal(res.valid, false, 'Une capsule stale (' + staleReason + ') doit être refusée');
    assert.equal(res.reason, staleReason);
  }

  const invManual = PaulineCapsules.invalidateCapsulesForMemoryChange(
    [freshCap],
    memA.id,
    'edited',
    BASE_NOW_MS + 2000
  );
  assert.equal(invManual.ok, true);
  assert.equal(
    PaulineCapsules.verifyCapsuleSignature(invManual.capsules[0], [memA, memB]).valid,
    false
  );
  const recAfterStale = PaulineCapsules.reconcileCapsulesWithMemories(
    [invManual.capsules[0]],
    [memA, memB],
    BASE_NOW_MS + 3000
  );
  assert.equal(recAfterStale.ok, true);
  assert.equal(recAfterStale.changed, false);
  assert.equal(recAfterStale.capsules[0].stale, true);

  // 10b. Contenus critiques français avec accents / formulations réelles
  const criticalTexts = [
    ['Séjour santé', 'Visite à l’hôpital hier après-midi.'],
    ['Hôpitaux', 'Transfert entre deux hôpitaux de la ville.'],
    ['Hospitalisation', 'Hospitalisation prévue pour un contrôle.'],
    ['Suivi', 'Rendez-vous chez le médecin traitant.'],
    ['Urgences', 'Passage aux urgences tard le soir.'],
    ['Secours', 'Appel au SAMU rapidement.'],
    ['Adresse', 'Son adresse personnelle est 12 rue des Lilas.'],
    ['Domicile', 'Code d’accès de son domicile modifié.'],
    ['Coordonnées', 'Numéro de téléphone personnel : 06 12 34 56 78.'],
    ['Banque', 'RIB et IBAN enregistrés pour le virement.'],
  ];
  for (let i = 0; i < criticalTexts.length; i += 1) {
    const [title, detail] = criticalTexts[i];
    const m = {
      id: 'mem-crit-' + i,
      title,
      detail,
      source: 'auto',
      createdAt: oldEnoughMs - i * 1000,
    };
    const res = PaulineCapsules.classifyMemoryForCompaction(m, [m], {
      recentKeepCount: 0,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(res.eligible, false, 'Contenu critique non exclu : ' + title + ' / ' + detail);
    assert.equal(res.reason, 'critical_content');
  }

  // 10c. Dates calendaires explicites exclues sans faux positifs sur nombres ordinaires
  const datedTexts = [
    ['Voyage Nice', 'Départ le 14 juillet 2025 pour Nice.'],
    ['Fête du travail', 'Repas prévu le 1er mai.'],
    ['Rendez-vous', 'Prévu le 12/05/2026 dans la matinée.'],
    ['Archive ISO', 'Échange marquant du 2025-08-15.'],
    ['Points', 'Noté 03.11.2024 dans son carnet.'],
    ['Rentrée', 'Reprise le 3/9 au bureau.'],
    ['Mois année', 'Souvenir d’été de juillet 2025.'],
    ['Mois préposition', 'Voyage calme en mars dans le sud.'],
    ['Année contexte', 'Changement d’activité en 2024.'],
    ['Note puis date', 'Note 10/10 mais retour le 14/07.'],
  ];
  for (let i = 0; i < datedTexts.length; i += 1) {
    const [title, detail] = datedTexts[i];
    const m = {
      id: 'mem-date-' + i,
      title,
      detail,
      source: 'auto',
      createdAt: oldEnoughMs - i * 1000,
    };
    const res = PaulineCapsules.classifyMemoryForCompaction(m, [m], {
      recentKeepCount: 0,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(res.eligible, false, 'Souvenir daté non exclu : ' + detail);
    assert.equal(res.reason, 'dated_content');
  }

  const nonDateTexts = [
    ['Animaux', 'Il a 2 chats très joueurs à la maison.'],
    ['Évaluation', 'Il met une note 10/10 au restaurant italien.'],
    ['Durée', 'Marche pendant 3/4 d’heure le soir.'],
    ['Budget', 'A payé 1990 euros pour réparer le vélo électrique.'],
    ['Horaire', 'Prend souvent son thé à 14h30.'],
    ['Vitesse', 'Roule tranquillement à 30 km/h en ville.'],
    ['Astronomie', 'Aime lire sur la planète Mars et Jupiter.'],
  ];
  for (let i = 0; i < nonDateTexts.length; i += 1) {
    const [title, detail] = nonDateTexts[i];
    const m = {
      id: 'mem-nodate-fp-' + i,
      title,
      detail,
      source: 'auto',
      createdAt: oldEnoughMs - i * 1000,
    };
    const res = PaulineCapsules.classifyMemoryForCompaction(m, [m], {
      recentKeepCount: 0,
      nowMs: BASE_NOW_MS,
    });
    assert.equal(res.eligible, true, 'Faux positif détecté sur : ' + detail);
    assert.equal(res.reason, null);
  }

  // 10d. Rejet strict des identifiants et sourceMemoryIds avec espaces périphériques
  assert.equal(
    PaulineCapsules.validateMemoryCapsule({ ...freshCap, id: ' cap-audit-stale' }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.validateMemoryCapsule({ ...freshCap, id: 'cap-audit-stale ' }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.validateMemoryCapsule({
      ...freshCap,
      sourceMemoryIds: [' ' + memA.id, memB.id],
    }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.validateMemoryCapsule({
      ...freshCap,
      sourceMemoryIds: [memA.id + ' ', memB.id],
    }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.validateMemoryCapsule({
      ...freshCap,
      datedMarkers: [{ memoryId: ' ' + memA.id, date: '2026-11-01', label: 'ok' }],
    }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.createMemoryCapsule([memA], {
      allMemories: [memA],
      recentKeepCount: 0,
      nowMs: BASE_NOW_MS,
      id: ' cap-espaces ',
    }).ok,
    false
  );
  assert.equal(
    PaulineCapsules.classifyMemoryForCompaction(
      { ...memA, id: ' mem-espaces ' },
      [memA],
      { recentKeepCount: 0, nowMs: BASE_NOW_MS }
    ).reason,
    'invalid_memory'
  );

  // 10e. Préservation intégrale de pauline_pwa_memory_capsules_v1 et signalement si capsules rejetées ou JSON corrompu
  const partialCorruptRaw = JSON.stringify([freshCap, { id: 'cap-malformee', broken: true }]);
  const hPartial = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify([memA, memB]),
      pauline_pwa_memory_capsules_v1: partialCorruptRaw,
    },
  });

  // Édition manuelle de memA -> le souvenir est bien mis à jour, la clé capsules reste INTACTE et l'erreur est signalée
  hPartial.hooks().openMemoryDialog(memA);
  hPartial.getEl('memory-title-input').value = 'Café très serré';
  hPartial.getEl('memory-detail-input').value = memA.detail;
  hPartial.getEl('memory-form').dispatchEvent({ type: 'submit', preventDefault() {} });

  assert.equal(hPartial.storageMap.get('pauline_pwa_memory_capsules_v1'), partialCorruptRaw);
  const editedMemories = JSON.parse(hPartial.storageMap.get('pauline_pwa_memories_v1'));
  assert.equal(editedMemories.length, 2);
  assert.equal(editedMemories[0].title, 'Café très serré');
  assert.equal(hPartial.getEl('memories-storage-warning').classList.contains('hidden'), false);
  assert.equal(hPartial.hooks().state.lastStorageError.failedKey, 'pauline_pwa_memory_capsules_v1');

  // Suppression manuelle de memB -> memB supprimé proprement, clé capsules toujours intacte
  hPartial.createdButtons.length = 0;
  hPartial.hooks().renderMemories();
  const delBtns = hPartial.createdButtons.filter((b) => b.textContent === 'Supprimer');
  delBtns[1].click();
  assert.equal(hPartial.storageMap.get('pauline_pwa_memory_capsules_v1'), partialCorruptRaw);
  assert.equal(JSON.parse(hPartial.storageMap.get('pauline_pwa_memories_v1')).length, 1);

  // Cas JSON complètement corrompu -> également préservé et signalé
  const badJsonRaw = '{capsules_corrompues';
  const hBadJson = createPhase8b1Harness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify([memA]),
      pauline_pwa_memory_capsules_v1: badJsonRaw,
    },
  });
  const invResBadJson = hBadJson.hooks().invalidateMemoryCapsulesOnMemoryChange(memA.id, 'edited');
  assert.equal(invResBadJson.ok, false);
  assert.equal(invResBadJson.preservedExisting, true);
  assert.equal(hBadJson.storageMap.get('pauline_pwa_memory_capsules_v1'), badJsonRaw);
  assert.equal(hBadJson.getEl('memories-storage-warning').classList.contains('hidden'), false);
});

