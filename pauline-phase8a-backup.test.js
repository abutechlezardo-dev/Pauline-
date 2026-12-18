const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = __dirname;
const PWA_DIR = path.join(ROOT_DIR, 'pwa');
const PaulineBackup = require(path.join(PWA_DIR, 'pauline-backup.js'));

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

function createFictionalDataset(baseMs = Date.UTC(2026, 11, 17, 13, 0, 0)) {
  const messages = [
    {
      id: 'msg-sms-1',
      sender: 'user',
      text: 'Coucou Pauline, je rentre du travail.',
      channel: 'sms',
      createdAt: baseMs - 3600 * 1000,
      parisDate: '2026-12-17',
      parisTime: '13:00',
      timeZone: 'Europe/Paris',
      customExtraField: 'preserve-me',
    },
    {
      id: 'msg-sms-2',
      sender: 'pauline',
      text: 'Coucou mon cœur ! Tu passes me voir ce soir ?',
      emotion: 'joie',
      channel: 'sms',
      createdAt: baseMs - 3500 * 1000,
      parisDate: '2026-12-17',
      parisTime: '13:01',
      timeZone: 'Europe/Paris',
    },
    {
      id: 'msg-voice-3',
      sender: 'pauline',
      text: 'Allô ? Content de t’entendre !',
      emotion: 'tendresse',
      channel: 'voice',
      isVoiceGreeting: true,
      createdAt: baseMs - 1800 * 1000,
      parisDate: '2026-12-17',
      parisTime: '13:30',
      timeZone: 'Europe/Paris',
    },
  ];

  const memories = [
    {
      id: 'mem-fictif-1',
      title: 'Café du matin',
      detail: 'Prend un expresso sans sucre chaque matin.',
      source: 'manual',
      createdAt: baseMs - 5 * 86400 * 1000,
      unknownNote: 'keep-intact',
    },
    {
      id: 'mem-fictif-2',
      title: 'Couleur préférée',
      detail: 'Aime particulièrement le bleu nuit.',
      source: 'auto',
      createdAt: baseMs - 2 * 86400 * 1000,
    },
  ];

  const events = [
    {
      id: 'ev-fictif-1',
      title: 'Dîner de vendredi',
      status: 'planned',
      scheduledDate: '2026-12-18',
      scheduledTime: '20:00',
      steps: [{ id: 's1', label: 'Préparer les pâtes', status: 'pending' }],
      createdAt: baseMs - 7200 * 1000,
      updatedAt: baseMs - 7200 * 1000,
    },
  ];

  const weather = {
    city: 'Saint-Pierre-des-Corps',
    temperatureC: 11,
    description: 'Ciel dégagé',
    updatedAt: baseMs - 1000,
  };

  const memoryUsage = {
    'mem-fictif-1': { lastMentionedAt: baseMs - 600000, count: 2 },
  };

  const settings = {
    userName: 'Lucas',
    apiKey: 'AIza-fictional-test-key',
    model: 'gemini-3.5-flash-lite',
    voiceEnabled: true,
    voiceEngine: 'browser',
    piperVoiceId: 'fr_FR-siwis-medium',
    piperSpeechSpeed: 1.0,
    piperReadyHint: false,
    browserVoiceExplicit: false,
    piperNeedsVerification: false,
    compactionEnabled: false,
  };

  return {
    messages,
    memories,
    events,
    weather,
    memoryUsage,
    lastExchangeAt: baseMs - 1800 * 1000,
    settings,
  };
}

function createPhase8aHarness(options = {}) {
  const storageMap = new Map(Object.entries(options.initialStorage || {}));
  let throwOnSetPredicate = options.throwOnSetPredicate || null;
  let throwOnRemovePredicate = options.throwOnRemovePredicate || null;
  let confirmResult = options.confirmResult !== undefined ? options.confirmResult : true;
  const confirmCalls = [];
  const downloads = [];
  const fetchCalls = [];
  const setItemOps = [];
  const removeItemOps = [];
  const timeoutDelays = [];

  const localStorageMock = {
    getItem(k) {
      return storageMap.has(k) ? storageMap.get(k) : null;
    },
    setItem(k, v) {
      setItemOps.push({ key: k, val: String(v) });
      if (typeof throwOnSetPredicate === 'function') {
        const maybeErr = throwOnSetPredicate(k, String(v), storageMap);
        if (maybeErr) throw maybeErr;
      }
      storageMap.set(k, String(v));
    },
    removeItem(k) {
      removeItemOps.push(k);
      if (typeof throwOnRemovePredicate === 'function') {
        const maybeErr = throwOnRemovePredicate(k, storageMap);
        if (maybeErr) throw maybeErr;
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

  // Pre-seed essential elements including Phase 8A / 8A-1 UI
  getEl('chat-messages', 'div');
  getEl('memories-list', 'div');
  getEl('memories-badge', 'span', ['badge', 'hidden']);
  getEl('error-banner', 'div', ['banner', 'hidden']);
  getEl('error-banner-text', 'span');
  getEl('memory-notice', 'div', ['banner', 'hidden']);
  getEl('memory-notice-text', 'span');
  getEl('memories-storage-warning', 'div', ['banner', 'banner-error', 'hidden']);
  getEl('memories-storage-warning-text', 'span');
  getEl('memories-open-backup-btn', 'button');
  getEl('backup-export-btn', 'button');
  getEl('backup-import-btn', 'button');
  getEl('backup-import-file', 'input', ['sr-only-file-input'], { type: 'file' });
  getEl('backup-status-hint', 'p', ['field-hint']);
  getEl('settings-modal', 'div', ['modal', 'hidden']);
  getEl('settings-form', 'form');
  getEl('memory-modal', 'div', ['modal', 'hidden']);
  getEl('memory-modal-title', 'h2');
  getEl('memory-form', 'form');
  getEl('memory-title-input', 'input');
  getEl('memory-detail-input', 'textarea');
  getEl('memory-form-error', 'p', ['field-hint', 'error', 'hidden']);
  getEl('install-guide-modal', 'div', ['modal', 'hidden']);
  getEl('offline-banner', 'div', ['banner', 'hidden']);
  getEl('api-key-banner', 'div', ['banner', 'hidden']);
  getEl('life-availability-banner', 'div', ['banner', 'hidden']);
  getEl('life-availability-banner-text', 'span');
  getEl('life-unlock-btn', 'button', ['hidden']);
  getEl('voice-status-banner', 'div', ['banner', 'hidden']);
  getEl('status-line', 'p');
  getEl('send-btn', 'button');
  getEl('chat-input', 'textarea');
  getEl('install-btn', 'button', ['hidden']);
  getEl('install-profile-btn', 'button', ['hidden']);
  getEl('voice-toggle-btn', 'button');
  getEl('icon-volume-on', 'svg');
  getEl('icon-volume-off', 'svg', ['hidden']);
  getEl('mic-btn', 'button');
  getEl('icon-mic', 'svg');
  getEl('icon-stop', 'svg', ['hidden']);
  getEl('prenom-input', 'input');
  getEl('gemini-key-input', 'input');
  getEl('model-select', 'select', [], { value: 'gemini-3.5-flash-lite' });
  getEl('voice-engine-select', 'select', [], { value: 'browser' });
  getEl('piper-voice-select', 'select', [], { value: 'fr_FR-siwis-medium' });
  getEl('piper-speed-range', 'input', [], { value: '1.00' });
  getEl('piper-speed-value', 'span');
  getEl('piper-status-pill', 'span');
  getEl('piper-progress-wrap', 'div', ['hidden']);
  getEl('piper-progress-fill', 'div');
  getEl('piper-progress-text', 'p');
  getEl('piper-message-hint', 'p');
  getEl('piper-download-btn', 'button');
  getEl('piper-test-btn', 'button');
  getEl('piper-delete-btn', 'button', ['hidden']);
  getEl('notif-status-pill', 'span');
  getEl('notif-enable-btn', 'button');
  getEl('notif-test-btn', 'button');
  getEl('voices-count', 'span');
  getEl('voices-list-box', 'div');
  getEl('bottom-nav', 'nav');
  getEl('view-chat', 'section', ['view-panel', 'active']);
  getEl('view-profile', 'section', ['view-panel']);
  getEl('view-memories', 'section', ['view-panel']);

  const createdAnchors = [];
  const documentObj = {
    body: {
      classList: makeClassList(),
      appendChild(node) {
        if (node && node.tagName === 'A') createdAnchors.push(node);
      },
      removeChild() {},
    },
    visibilityState: 'visible',
    getElementById: (id) => getEl(id),
    querySelectorAll: () => [],
    addEventListener() {},
    createElement(tag) {
      const el = makeMockElement('dyn-' + tag, tag);
      if (String(tag).toLowerCase() === 'a') {
        el.click = () => {
          downloads.push({ href: el.href, download: el.download });
        };
      }
      return el;
    },
  };

  const windowObj = {
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'Mozilla/5.0 Android', onLine: true },
    location: { origin: 'https://pauline.local' },
    confirm: (msg) => {
      confirmCalls.push(msg);
      return Boolean(confirmResult);
    },
    addEventListener() {},
  };

  const blobTexts = new Map();
  let blobSeq = 0;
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
        const url = 'blob:pauline-test-' + blobSeq;
        blobTexts.set(url, blob && blob.textContent ? blob.textContent : '');
        return url;
      },
      revokeObjectURL() {},
    },
    fetch: async (url) => {
      fetchCalls.push(String(url));
      throw new Error('Aucun appel réseau autorisé pendant les tests unitaires Phase 8A');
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
    setTimeout: (fn, delay) => {
      timeoutDelays.push(delay);
      return setTimeout(fn, delay);
    },
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  });

  windowObj.window = windowObj;
  windowObj.document = documentObj;
  windowObj.localStorage = localStorageMock;

  const contextCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-context.js'), 'utf8');
  const lifeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-life.js'), 'utf8');
  const speechCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-speech.js'), 'utf8');
  const voiceModeCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-voice-mode.js'), 'utf8');
  const geminiStreamCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-gemini-stream.js'), 'utf8');
  const backupCode = fs.readFileSync(path.join(PWA_DIR, 'pauline-backup.js'), 'utf8');
  const appCode = fs.readFileSync(path.join(PWA_DIR, 'app.js'), 'utf8');

  const instrumentedAppCode = appCode.replace(
    /init\(\);\s*\}\)\(\);\s*$/,
    'window.__testHooks = { state, APP_BUILD_ID, STORAGE_KEYS, RESERVED_CAPSULE_KEYS, saveJson, loadJson, exportBackupToFile, importBackupFromText, reloadAppStateFromStorage, maybeExtractMemory, renderMemories, openMemoryDialog, openSettingsDialog, setReloadAppHook: (fn) => { reloadOverrideFn = fn; } };\n  init();\n})();'
  );
  // Note: allow test 12 to inject reload failure via replacing reloadAppStateFromStorage inside app context if requested
  const appCodeWithReloadOverride = instrumentedAppCode.replace(
    'reloadAppStateFromStorage({ fromRestore: true });',
    'if (typeof window.__overrideReloadAppState === "function") { window.__overrideReloadAppState(); } else { reloadAppStateFromStorage({ fromRestore: true }); }'
  );
  assert.ok(appCodeWithReloadOverride.includes('window.__testHooks'), 'app.js doit exposer __testHooks proprement');

  vm.runInContext(contextCode, ctx, { filename: 'pwa/pauline-context.js' });
  vm.runInContext(lifeCode, ctx, { filename: 'pwa/pauline-life.js' });
  vm.runInContext(speechCode, ctx, { filename: 'pwa/pauline-speech.js' });
  vm.runInContext(voiceModeCode, ctx, { filename: 'pwa/pauline-voice-mode.js' });
  vm.runInContext(geminiStreamCode, ctx, { filename: 'pwa/pauline-gemini-stream.js' });
  vm.runInContext(backupCode, ctx, { filename: 'pwa/pauline-backup.js' });
  vm.runInContext(appCodeWithReloadOverride, ctx, { filename: 'pwa/app.js' });

  const inspect = (expr) => vm.runInContext(expr, ctx);

  return {
    windowObj,
    storageMap,
    localStorageMock,
    getEl,
    downloads,
    blobTexts,
    confirmCalls,
    fetchCalls,
    setItemOps,
    removeItemOps,
    timeoutDelays,
    ctx,
    setConfirmResult(val) {
      confirmResult = val;
    },
    setThrowOnSetPredicate(fn) {
      throwOnSetPredicate = fn;
    },
    setThrowOnRemovePredicate(fn) {
      throwOnRemovePredicate = fn;
    },
    hooks: () => inspect('window.__testHooks'),
    PaulineContext: () => inspect('window.PaulineContext'),
    PaulineBackup: () => inspect('window.PaulineBackup'),
  };
}

test('1. Export JSON complet : toutes les clés connues, clés futures réservées, objets/dates intacts et localStorage inchangé', () => {
  const ds = createFictionalDataset();
  const initialStorage = {
    pauline_pwa_messages_v1: JSON.stringify(ds.messages),
    pauline_pwa_memories_v1: JSON.stringify(ds.memories),
    pauline_pwa_events_v1: JSON.stringify(ds.events),
    pauline_pwa_weather_v1: JSON.stringify(ds.weather),
    pauline_pwa_memory_usage_v1: JSON.stringify(ds.memoryUsage),
    pauline_pwa_last_exchange_v1: JSON.stringify(ds.lastExchangeAt),
    pauline_pwa_settings_v1: JSON.stringify(ds.settings),
    custom_unrelated_key: 'do-not-touch',
  };
  const h = createPhase8aHarness({ initialStorage });

  const snapshotBefore = JSON.stringify(Array.from(h.storageMap.entries()));
  const fetchCountBeforeExport = h.fetchCalls.length;
  h.getEl('backup-export-btn').click();

  assert.equal(h.downloads.length, 1);
  assert.match(h.downloads[0].download, /^pauline-backup-\d{4}-\d{2}-\d{2}\.json$/);

  const exportedText = h.blobTexts.get(h.downloads[0].href);
  assert.ok(exportedText && exportedText.length > 50);

  // Vérifier JSON valide et exhaustif
  const parsed = JSON.parse(exportedText);
  assert.equal(parsed.format, 'pauline-pwa-backup');
  assert.equal(parsed.schemaVersion, 1);
  assert.ok(typeof parsed.exportedAt === 'string' && parsed.exportedAt.length > 10);

  // Toutes les clés STORAGE_KEYS + futures clés réservées présentes
  for (const key of Object.values(h.hooks().STORAGE_KEYS)) {
    assert.equal(Object.prototype.hasOwnProperty.call(parsed.keys, key), true, `${key} doit être présent`);
  }
  assert.equal(
    Object.prototype.hasOwnProperty.call(parsed.keys, 'pauline_pwa_memory_capsules_v1'),
    true
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(parsed.keys, 'pauline_pwa_message_capsules_v1'),
    true
  );

  // Absence explicite représentée sans invention
  assert.equal(parsed.keys.pauline_pwa_memory_capsules_v1, null);
  assert.equal(parsed.keyPresence.pauline_pwa_memory_capsules_v1, false);
  assert.equal(parsed.keys.pauline_pwa_message_capsules_v1, null);
  assert.equal(parsed.keyPresence.pauline_pwa_message_capsules_v1, false);

  // Conservation intégrale des tableaux, objets, ids, dates, canaux et champs inconnus
  assert.equal(parsed.keys.pauline_pwa_messages_v1.length, 3);
  assert.equal(parsed.keys.pauline_pwa_messages_v1[0].id, 'msg-sms-1');
  assert.equal(parsed.keys.pauline_pwa_messages_v1[0].customExtraField, 'preserve-me');
  assert.equal(parsed.keys.pauline_pwa_messages_v1[2].channel, 'voice');
  assert.equal(parsed.keys.pauline_pwa_memories_v1.length, 2);
  assert.equal(parsed.keys.pauline_pwa_memories_v1[0].unknownNote, 'keep-intact');
  assert.equal(parsed.keys.pauline_pwa_memories_v1[0].createdAt, ds.memories[0].createdAt);

  // Aucune clé arbitraire externe exportée dans keys
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.keys, 'custom_unrelated_key'), false);

  // Aucune modification de localStorage après export et zéro appel réseau déclenché par l'export
  assert.equal(JSON.stringify(Array.from(h.storageMap.entries())), snapshotBefore);
  assert.equal(h.fetchCalls.length, fetchCountBeforeExport);
});

test('2. Import et validation : refus JSON corrompu, schéma incompatible, structure invalide et clés arbitraires', () => {
  const ds = createFictionalDataset();
  const initialStorage = {
    pauline_pwa_memories_v1: JSON.stringify(ds.memories),
    pauline_pwa_messages_v1: JSON.stringify(ds.messages),
    custom_unrelated_key: 'keep-me-123',
  };
  const h = createPhase8aHarness({ initialStorage });
  const snapshotBefore = JSON.stringify(Array.from(h.storageMap.entries()));

  // a) JSON corrompu
  const rBadJson = h.hooks().importBackupFromText('{corrompu');
  assert.equal(rBadJson.ok, false);
  assert.equal(h.confirmCalls.length, 0);

  // b) Version de schéma incompatible
  const exportRes = h.hooks().exportBackupToFile();
  const badVer = JSON.parse(exportRes.jsonText);
  badVer.schemaVersion = 99;
  const rBadVer = h.hooks().importBackupFromText(JSON.stringify(badVer));
  assert.equal(rBadVer.ok, false);
  assert.match(rBadVer.error, /incompatible/i);

  // c) Structure invalide (messages au mauvais format)
  const badTypes = JSON.parse(exportRes.jsonText);
  badTypes.keys.pauline_pwa_messages_v1 = { invalid: true };
  const rBadType = h.hooks().importBackupFromText(JSON.stringify(badTypes));
  assert.equal(rBadType.ok, false);

  // d) Clé arbitraire injectée
  const badKey = JSON.parse(exportRes.jsonText);
  badKey.keys.arbitrary_injected_key = 'evil';
  const rBadKey = h.hooks().importBackupFromText(JSON.stringify(badKey));
  assert.equal(rBadKey.ok, false);
  assert.match(rBadKey.error, /non autorisée/i);

  // e) Prototype pollution / payload non exécuté
  const evilJson =
    '{"format":"pauline-pwa-backup","schemaVersion":1,"exportedAt":"2026-12-17T10:00:00.000Z","__proto__":{"polluted":true},"keys":{}}';
  const rProto = h.hooks().importBackupFromText(evilJson);
  assert.equal(rProto.ok, false);
  assert.equal(({}).polluted, undefined);

  // Rien n’a été modifié
  assert.equal(JSON.stringify(Array.from(h.storageMap.entries())), snapshotBefore);
});

test('3. Import avec annulation puis restauration complète après confirmation + protection des clés inconnues', () => {
  const dsOld = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_messages_v1: JSON.stringify(dsOld.messages),
      pauline_pwa_memories_v1: JSON.stringify(dsOld.memories),
      pauline_pwa_settings_v1: JSON.stringify(dsOld.settings),
      unknown_browser_key: 'stay-untouched',
    },
  });

  // Génère une sauvegarde depuis l'état dsOld
  const backupJson = h.hooks().exportBackupToFile().jsonText;

  // On modifie localStorage pour simuler un état plus récent différent
  h.localStorageMock.setItem(
    'pauline_pwa_memories_v1',
    JSON.stringify([{ id: 'mem-new', title: 'Nouveau temporaire', detail: 'Doit être remplacé si confirmé', source: 'manual', createdAt: 1 }])
  );
  h.localStorageMock.setItem('pauline_pwa_messages_v1', JSON.stringify([]));
  h.hooks().reloadAppStateFromStorage();
  assert.equal(h.hooks().state.memories.length, 1);

  // a) Annulation -> aucune modification
  h.setConfirmResult(false);
  const cancelledRes = h.hooks().importBackupFromText(backupJson);
  assert.equal(cancelledRes.ok, false);
  assert.equal(cancelledRes.cancelled, true);
  assert.equal(h.hooks().state.memories.length, 1);
  assert.equal(h.hooks().state.memories[0].id, 'mem-new');
  assert.equal(h.storageMap.get('unknown_browser_key'), 'stay-untouched');

  // b) Confirmation -> restauration complète et mise à jour de state + UI
  h.setConfirmResult(true);
  const restoredRes = h.hooks().importBackupFromText(backupJson);
  assert.equal(restoredRes.ok, true);
  assert.equal(restoredRes.cancelled, false);
  assert.equal(h.hooks().state.memories.length, 2);
  assert.equal(h.hooks().state.memories[0].id, 'mem-fictif-1');
  assert.equal(h.hooks().state.messages.length, 3);
  assert.equal(h.hooks().state.settings.userName, 'Lucas');
  assert.equal(h.storageMap.get('unknown_browser_key'), 'stay-untouched');
});

test('4. Restauration transactionnelle : rollback intégral si une écriture échoue en cours de restauration', () => {
  const dsInitial = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_messages_v1: JSON.stringify(dsInitial.messages),
      pauline_pwa_memories_v1: JSON.stringify(dsInitial.memories),
      pauline_pwa_settings_v1: JSON.stringify(dsInitial.settings),
      unknown_preserved: 'safe-value',
    },
  });

  // Fabriquer une sauvegarde valide avec d'autres données
  const backupObj = JSON.parse(h.hooks().exportBackupToFile().jsonText);
  backupObj.keys.pauline_pwa_memories_v1 = [
    { id: 'mem-backup-x', title: 'Sauvegarde X', detail: 'Ne doit pas rester en cas d’échec', source: 'manual', createdAt: 12345 },
  ];
  backupObj.keys.pauline_pwa_messages_v1 = [
    { id: 'msg-backup-x', sender: 'user', text: 'Message backup', channel: 'sms', createdAt: 12345 },
  ];
  backupObj.keys.pauline_pwa_events_v1 = dsInitial.events;
  backupObj.keyPresence.pauline_pwa_memories_v1 = true;
  backupObj.keyPresence.pauline_pwa_messages_v1 = true;
  backupObj.keyPresence.pauline_pwa_events_v1 = true;

  const beforeEntries = new Map(h.storageMap);

  // Simuler un QuotaExceededError au moment d'écrire pauline_pwa_events_v1 (après avoir déjà écrit messages & memories!)
  let failOnEvents = true;
  h.setThrowOnSetPredicate((k) => {
    if (failOnEvents && k === 'pauline_pwa_events_v1') {
      const err = new Error('Quota exceeded while restoring events');
      err.name = 'QuotaExceededError';
      failOnEvents = false; // Le rollback doit pouvoir restaurer les autres clés
      return err;
    }
    return null;
  });

  h.setConfirmResult(true);
  const res = h.hooks().importBackupFromText(JSON.stringify(backupObj));
  assert.equal(res.ok, false);
  assert.equal(res.rolledBack, true);
  assert.equal(res.isQuotaError, true);

  // État exact du stockage restauré à l'identique (aucun état partiellement restauré)
  assert.deepEqual(
    JSON.parse(h.storageMap.get('pauline_pwa_memories_v1')),
    JSON.parse(beforeEntries.get('pauline_pwa_memories_v1'))
  );
  assert.deepEqual(
    JSON.parse(h.storageMap.get('pauline_pwa_messages_v1')),
    JSON.parse(beforeEntries.get('pauline_pwa_messages_v1'))
  );
  assert.equal(h.storageMap.get('unknown_preserved'), 'safe-value');
  assert.equal(h.getEl('memories-storage-warning').classList.contains('hidden'), false);
});

test('5. saveJson() retourne true/false et gère QuotaExceededError sans rien effacer ni mentir à l’utilisateur', () => {
  const ds = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(ds.memories),
      pauline_pwa_messages_v1: JSON.stringify(ds.messages),
    },
  });

  // Réussite -> true
  assert.equal(h.hooks().saveJson('pauline_pwa_settings_v1', ds.settings), true);

  // QuotaExceededError -> false + état RAM conservé + avertissement clair + 0 suppression
  h.setThrowOnSetPredicate((k) => {
    if (k === 'pauline_pwa_memories_v1') {
      const err = new Error('DOM Quota Reached');
      err.name = 'QuotaExceededError';
      return err;
    }
    return null;
  });

  const beforeMemoriesRaw = h.storageMap.get('pauline_pwa_memories_v1');
  const beforeMessagesRaw = h.storageMap.get('pauline_pwa_messages_v1');

  h.hooks().state.memories.unshift({
    id: 'mem-ram-only',
    title: 'Souvenir en mémoire',
    detail: 'Doit rester en RAM malgré QuotaExceededError',
    source: 'manual',
    createdAt: Date.now(),
  });

  const ok = h.hooks().saveJson('pauline_pwa_memories_v1', h.hooks().state.memories);
  assert.equal(ok, false);

  // RAM intacte (rien effacé)
  assert.equal(h.hooks().state.memories.length, 3);
  assert.equal(h.hooks().state.memories[0].id, 'mem-ram-only');

  // Stockage précédent intact (aucun effacement automatique)
  assert.equal(h.storageMap.get('pauline_pwa_memories_v1'), beforeMemoriesRaw);
  assert.equal(h.storageMap.get('pauline_pwa_messages_v1'), beforeMessagesRaw);

  // Avertissements visibles invitant à exporter
  assert.equal(h.getEl('error-banner').classList.contains('hidden'), false);
  assert.match(h.getEl('error-banner-text').textContent, /Sauvegarder mes données/i);
  assert.equal(h.getEl('memories-storage-warning').classList.contains('hidden'), false);
  assert.equal(h.getEl('memory-notice').classList.contains('hidden'), true);
});

test('6. Déduplication des souvenirs au-delà du rang 35 sans modifier les souvenirs historiques', () => {
  const h = createPhase8aHarness();
  const pc = h.PaulineContext();
  const baseMs = Date.UTC(2026, 11, 17, 14, 0, 0);

  // 80 souvenirs fictifs isolés : rangs 0..34 récents, rangs 35..79 anciens
  const memories = Array.from({ length: 80 }, (_, idx) => ({
    id: 'mem-fictif-' + idx,
    title:
      idx === 62
        ? 'Passion jazz vinyle'
        : 'Souvenir fictif numéro ' + idx,
    detail:
      idx === 62
        ? 'Collectionne les disques vinyles de jazz des années soixante.'
        : 'Détail fictif généré uniquement pour test unitaire numéro ' + idx + '.',
    source: 'auto',
    createdAt: baseMs - idx * 86400 * 1000,
  }));
  const snapshotBefore = JSON.stringify(memories);

  const prompt = pc.buildExtractionPrompt({
    userMessage: 'J’ai écouté un vieux disque de jazz ce matin.',
    paulineReply: 'Ça te va tellement bien mon cœur.',
    existingMemories: memories,
    existingEvents: [],
    recentMessages: [],
    now: new Date(baseMs),
  });

  // Les 35 premiers restent dans "Souvenirs existants :", les suivants dans l'index compact sans leurs détails longs
  assert.ok(prompt.includes('[mem-fictif-0] Souvenir fictif numéro 0'));
  assert.ok(prompt.includes('[mem-fictif-34] Souvenir fictif numéro 34'));
  assert.ok(prompt.includes('Index compact des souvenirs plus anciens'));
  assert.ok(prompt.includes('[mem-fictif-62] Passion jazz vinyle'));
  assert.equal(
    prompt.includes('Collectionne les disques vinyles de jazz des années soixante.'),
    false,
    'Les détails des souvenirs > 35 ne doivent pas alourdir le prompt d’extraction'
  );

  // applyExtractionResult rejette les doublons visant le rang 62 (> 35), y compris avec variation d'article ou détail identique
  const state = { memories, events: [], memoryUsage: {} };
  let idSeq = 0;
  const applied = pc.applyExtractionResult(
    {
      newMemories: [
        {
          title: 'La passion jazz vinyle',
          detail: 'Aime écouter du jazz sur vinyle.',
        },
        {
          title: 'Autre intitulé vinyle',
          detail: 'Collectionne les disques vinyles de jazz des années soixante.',
        },
        {
          title: 'Allergie kiwi',
          detail: 'N’aime pas le goût du kiwi vert.',
        },
      ],
    },
    state,
    () => {
      idSeq += 1;
      return 'mem-added-' + idSeq;
    },
    baseMs
  );

  assert.equal(applied.addedMemories.length, 1);
  assert.equal(applied.addedMemories[0].title, 'Allergie kiwi');

  // Tous les 80 souvenirs historiques restent 100% intacts après retrait du seul nouveau
  assert.equal(JSON.stringify(state.memories.slice(1)), snapshotBefore);
});

test('7. Préparation capsules (sans activation) et non-régression voix / streaming / personnalité / sw.js', () => {
  const h = createPhase8aHarness();

  // Capsules absentes normalement, compactionEnabled = false, aucune capsule créée
  const fetchCountBeforeCapsules = h.fetchCalls.length;
  assert.equal(h.hooks().settings?.compactionEnabled ?? h.hooks().state.settings.compactionEnabled, false);
  assert.equal(h.storageMap.has('pauline_pwa_memory_capsules_v1'), false);
  assert.equal(h.storageMap.has('pauline_pwa_message_capsules_v1'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(h.PaulineBackup().sanitizeMemoryCapsules(null))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(h.PaulineBackup().sanitizeMessageCapsules(undefined))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(h.PaulineBackup().createEmptyCompactionConfig())), {
    compactionEnabled: false,
    memoryBatchSize: 20,
    messageBatchSize: 40,
    recentMessagesKeepCount: 30,
  });

  // Vérification sw.js v46, délais URL.revokeObjectURL 15s, sélecteur Android sr-only et fichiers protégés
  const swJs = fs.readFileSync(path.join(PWA_DIR, 'sw.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(PWA_DIR, 'index.html'), 'utf8');
  assert.ok(swJs.includes("const CACHE_NAME = 'pauline-pwa-v47';"));
  assert.ok(swJs.includes("const VENDOR_CACHE_NAME = 'pauline-pwa-vendor-v1';"));
  assert.ok(swJs.includes("const POCKET_CACHE_NAME = 'pauline-pocket-proto-v1';"));
  assert.ok(swJs.includes("'./pauline-capsules.js'"));
  assert.ok(swJs.includes("'./pauline-backup.js'"));
  assert.ok(indexHtml.includes('id="backup-import-file"'));
  assert.ok(indexHtml.includes('class="sr-only-file-input"'));
  assert.ok(indexHtml.includes('accept=".json,application/json,text/plain"'));
  assert.equal(h.fetchCalls.length, fetchCountBeforeCapsules);
});

test('8. Phase 8A-1 Déduplication : possessifs préservés (Mon/Son travail, Ma/Sa voiture) et phrases génériques non bloquantes', () => {
  const h = createPhase8aHarness();
  const pc = h.PaulineContext();
  const baseMs = Date.UTC(2026, 11, 18, 10, 0, 0);

  const state = {
    memories: [
      {
        id: 'mem-1',
        title: 'Son travail',
        detail: 'Travaille en intérim dans la restauration près de Tours.',
        source: 'auto',
        createdAt: baseMs - 100000,
      },
      {
        id: 'mem-2',
        title: 'Sa voiture',
        detail: 'Conduit une petite citadine grise bien entretenue.',
        source: 'auto',
        createdAt: baseMs - 90000,
      },
      {
        id: 'mem-3',
        title: 'Anniversaire maman',
        detail: 'Ne jamais oublier cette date importante pour la famille.',
        source: 'manual',
        createdAt: baseMs - 80000,
      },
      {
        id: 'mem-4',
        title: 'Rendez-vous dentiste',
        detail: 'Il faudra en reparler tranquillement ensemble ce week-end.',
        source: 'auto',
        createdAt: baseMs - 70000,
      },
      {
        id: 'mem-5',
        title: 'Café du matin',
        detail: 'Prend un expresso sans sucre au réveil.',
        source: 'manual',
        createdAt: baseMs - 60000,
      },
    ],
    events: [],
    memoryUsage: {},
  };

  const res = pc.applyExtractionResult(
    {
      newMemories: [
        // Doit être conservé : Mon travail != Son travail (même si détail similaire)
        { title: 'Mon travail', detail: 'Travaille en intérim dans la restauration près de Tours.' },
        // Doit être conservé : Ma voiture != Sa voiture
        { title: 'Ma voiture', detail: 'Conduit une berline bleue pour les longs trajets.' },
        // Doit être conservé : Anniversaire Noémie != Anniversaire maman malgré détail générique identique
        { title: 'Anniversaire Noémie', detail: 'Ne jamais oublier cette date importante pour la famille.' },
        // Doit être conservé : titre sans rapport malgré détail générique identique
        { title: 'Concert ce soir', detail: 'Il faudra en reparler tranquillement ensemble ce week-end.' },
        // Doit être REJETÉ : article neutre ("Le café du matin" == "Café du matin")
        { title: 'Le café du matin', detail: 'Prend son café noir tôt le matin.' },
        // Doit être REJETÉ : titre exactement identique à un existant
        { title: 'Son travail', detail: 'Autre formulation.' },
      ],
    },
    state,
    (() => {
      let n = 0;
      return () => 'mem-new-' + ++n;
    })(),
    baseMs
  );

  const titles = Array.from(res.addedMemories.map((m) => m.title));
  assert.deepEqual(titles, ['Mon travail', 'Ma voiture', 'Anniversaire Noémie', 'Concert ce soir']);
});

test('9. Phase 8A-1 Export : résistance aux clés corrompues (conservation brute), distinction null vs absent, délai URL 15s', () => {
  const ds = createFictionalDataset();
  const rawCorruptedWeather = '{corrompu_sans_accolade_fermante';
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(ds.memories),
      pauline_pwa_messages_v1: JSON.stringify(ds.messages),
      pauline_pwa_last_exchange_v1: 'null', // clé présente contenant explicitement null
      pauline_pwa_weather_v1: rawCorruptedWeather, // clé JSON corrompue
      // pauline_pwa_events_v1 volontairement absente
    },
  });

  const beforeEntries = JSON.stringify(Array.from(h.storageMap.entries()));
  const fetchBefore = h.fetchCalls.length;

  const exportRes = h.hooks().exportBackupToFile();
  assert.equal(exportRes.ok, true);
  assert.equal(exportRes.corruptedKeyNames.length, 1);
  assert.equal(exportRes.corruptedKeyNames[0], 'pauline_pwa_weather_v1');

  const parsed = JSON.parse(exportRes.jsonText);
  // Clé absente vs clé présente avec null
  assert.equal(parsed.keyPresence.pauline_pwa_events_v1, false);
  assert.equal(parsed.keys.pauline_pwa_events_v1, null);
  assert.equal(parsed.keyPresence.pauline_pwa_last_exchange_v1, true);
  assert.equal(parsed.keys.pauline_pwa_last_exchange_v1, null);

  // Clé corrompue conservée exactement en valeur brute et signalée
  assert.equal(parsed.keyPresence.pauline_pwa_weather_v1, true);
  assert.equal(parsed.keys.pauline_pwa_weather_v1, null);
  assert.equal(parsed.corruptedKeys.pauline_pwa_weather_v1, rawCorruptedWeather);
  assert.match(h.getEl('backup-status-hint').textContent, /pauline_pwa_weather_v1/);

  // localStorage intact, 0 requête réseau, délai revokeObjectURL >= 15000 ms
  assert.equal(JSON.stringify(Array.from(h.storageMap.entries())), beforeEntries);
  assert.equal(h.fetchCalls.length, fetchBefore);
  assert.ok(h.timeoutDelays.some((d) => d >= 15000));

  // Restauration exacte de la clé corrompue sur un stockage vide
  h.storageMap.clear();
  h.setConfirmResult(true);
  const restoreRes = h.hooks().importBackupFromText(exportRes.jsonText);
  assert.equal(restoreRes.ok, true);
  assert.equal(h.storageMap.get('pauline_pwa_weather_v1'), rawCorruptedWeather);
  assert.equal(h.storageMap.has('pauline_pwa_events_v1'), false);
  assert.equal(h.storageMap.get('pauline_pwa_last_exchange_v1'), 'null');
});

test('10. Phase 8A-1 Import sécurité : date invalide, pollution profonde imbriquée, >20 Mo et compatibilité Phase 8A', async () => {
  const ds = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(ds.memories),
      pauline_pwa_messages_v1: JSON.stringify(ds.messages),
      pauline_pwa_settings_v1: JSON.stringify(ds.settings),
    },
  });

  const validJson = h.hooks().exportBackupToFile().jsonText;

  // a) Date exportedAt invalide rejetée
  const badDateObj = JSON.parse(validJson);
  badDateObj.exportedAt = 'pas-une-date-valide';
  const rBadDate = h.hooks().importBackupFromText(JSON.stringify(badDateObj));
  assert.equal(rBadDate.ok, false);
  assert.match(rBadDate.error, /Date d’export/i);

  // b) Propriété dangereuse profondément imbriquée rejetée (__proto__, constructor, prototype)
  const deepProtoStr = validJson.replace(
    '"preserve-me"',
    '"preserve-me","nested":{"__proto__":{"pwned":true}}'
  );
  const rDeepProto = h.hooks().importBackupFromText(deepProtoStr);
  assert.equal(rDeepProto.ok, false);
  assert.match(rDeepProto.error, /dangereuse/i);

  const deepCtorStr = validJson.replace(
    '"keep-intact"',
    '"keep-intact","constructor":{"prototype":{"evil":1}}'
  );
  const rDeepCtor = h.hooks().importBackupFromText(deepCtorStr);
  assert.equal(rDeepCtor.ok, false);
  assert.match(rDeepCtor.error, /dangereuse/i);

  // c) Limite 20 Mo en texte direct et via file picker (#backup-import-file)
  const tooBigText = '{"format":"pauline-pwa-backup","pad":"' + 'a'.repeat(20 * 1024 * 1024 + 32) + '"}';
  const rTooBig = h.hooks().importBackupFromText(tooBigText);
  assert.equal(rTooBig.ok, false);
  assert.match(rTooBig.error, /20 Mo/i);

  let fileReadCalled = false;
  h.getEl('backup-import-file').dispatchEvent({
    type: 'change',
    target: {
      files: [
        {
          size: 21 * 1024 * 1024,
          text: async () => {
            fileReadCalled = true;
            return validJson;
          },
        },
      ],
    },
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fileReadCalled, false, 'Un fichier > 20 Mo ne doit même pas être lu en RAM');
  assert.match(h.getEl('backup-status-hint').textContent, /20 Mo/i);

  // d) Compatibilité explicite avec une sauvegarde Phase 8A (sans corruptedKeys)
  const legacyPhase8aObj = JSON.parse(validJson);
  delete legacyPhase8aObj.corruptedKeys;
  h.setConfirmResult(true);
  const rLegacy = h.hooks().importBackupFromText(JSON.stringify(legacyPhase8aObj));
  assert.equal(rLegacy.ok, true);
});

test('11. Phase 8A-1 Rollback avancé : différentiel sans réécriture inutile, échec rollback signalé et échec rechargement capturé', () => {
  const ds = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(ds.memories),
      pauline_pwa_messages_v1: JSON.stringify(ds.messages),
      pauline_pwa_settings_v1: JSON.stringify(ds.settings),
    },
  });

  // a) Sauvegarde identique : aucun setItem inutile si déjà identique
  const sameJson = h.hooks().exportBackupToFile().jsonText;
  h.setItemOps.length = 0;
  h.removeItemOps.length = 0;
  h.setConfirmResult(true);
  const noopRes = h.hooks().importBackupFromText(sameJson);
  assert.equal(noopRes.ok, true);
  // settings peut avoir été réécrit une fois à l'init, mais restore différentiel n'a rien réécrit si identique
  assert.equal(noopRes.restoreRes.restoredKeys.length, 0);

  // b) Échec d'écriture sur settings après écriture de memories et création de events (absent avant) -> events supprimé d'abord puis memories rétabli
  const modifiedBackup = JSON.parse(sameJson);
  modifiedBackup.keys.pauline_pwa_memories_v1 = [
    { id: 'mem-new-x', title: 'Nouveau X', detail: 'Ne doit pas subsister', source: 'manual', createdAt: 99 },
  ];
  modifiedBackup.keys.pauline_pwa_events_v1 = ds.events;
  modifiedBackup.keyPresence.pauline_pwa_events_v1 = true;
  modifiedBackup.keys.pauline_pwa_settings_v1 = { ...ds.settings, userName: 'NouveauPrenom' };

  const origMemRaw = h.storageMap.get('pauline_pwa_memories_v1');
  let failOnceOnSettings = true;
  h.setThrowOnSetPredicate((k) => {
    if (failOnceOnSettings && k === 'pauline_pwa_settings_v1') {
      failOnceOnSettings = false;
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      return err;
    }
    return null;
  });

  h.removeItemOps.length = 0;
  const rbOk = h.hooks().importBackupFromText(JSON.stringify(modifiedBackup));
  assert.equal(rbOk.ok, false);
  assert.equal(rbOk.rolledBack, true);
  assert.equal(h.storageMap.has('pauline_pwa_events_v1'), false);
  assert.equal(h.storageMap.get('pauline_pwa_memories_v1'), origMemRaw);

  // c) Rollback lui-même en échec -> failedRollbackKeys explicitement listé, jamais de faux succès
  let failEventsForever = false;
  h.setThrowOnSetPredicate((k) => {
    if (k === 'pauline_pwa_settings_v1') {
      failEventsForever = true;
      return new Error('Disk write error');
    }
    if (failEventsForever && k === 'pauline_pwa_memories_v1') {
      return new Error('Rollback write blocked');
    }
    return null;
  });
  const rbFail = h.hooks().importBackupFromText(JSON.stringify(modifiedBackup));
  assert.equal(rbFail.ok, false);
  assert.equal(rbFail.rolledBack, false);
  assert.ok(rbFail.failedRollbackKeys.includes('pauline_pwa_memories_v1'));
  assert.match(rbFail.error, /pauline_pwa_memories_v1/);

  // d) Rechargement applicatif en échec -> reloadFailed: true et message explicite
  h.setThrowOnSetPredicate(null);
  vm.runInContext('window.__overrideReloadAppState = () => { throw new Error("Crash UI simulé"); };', h.ctx);
  const reloadFailRes = h.hooks().importBackupFromText(sameJson);
  assert.equal(reloadFailRes.ok, false);
  assert.equal(reloadFailRes.reloadFailed, true);
  assert.match(reloadFailRes.error, /rechargement de l’interface a échoué/i);
});

test('12. Phase 8A-1 Cohérence saveJson() : souvenir, paramètres, suppression et météo secondaire non intrusive', () => {
  const ds = createFictionalDataset();
  const h = createPhase8aHarness({
    initialStorage: {
      pauline_pwa_memories_v1: JSON.stringify(ds.memories),
      pauline_pwa_settings_v1: JSON.stringify(ds.settings),
    },
  });

  // Forcer l'échec de sauvegarde sur memories et settings
  h.setThrowOnSetPredicate((k) => {
    if (k === 'pauline_pwa_memories_v1' || k === 'pauline_pwa_settings_v1' || k === 'pauline_pwa_weather_v1') {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      return err;
    }
    return null;
  });

  // a) Échec formulaire souvenir : modale reste ouverte, saisies conservées, RAM intacte, erreur visible
  h.hooks().openMemoryDialog(null);
  h.getEl('memory-title-input').value = 'Souvenir saisi non sauvegardé';
  h.getEl('memory-detail-input').value = 'Détail à préserver pour réessayer.';
  h.getEl('memory-form').dispatchEvent({ type: 'submit', preventDefault() {} });

  assert.equal(h.getEl('memory-modal').classList.contains('hidden'), false, 'Modale souvenir doit rester ouverte');
  assert.equal(h.getEl('memory-title-input').value, 'Souvenir saisi non sauvegardé');
  assert.equal(h.getEl('memory-detail-input').value, 'Détail à préserver pour réessayer.');
  assert.equal(h.getEl('memory-form-error').classList.contains('hidden'), false);
  assert.equal(h.getEl('memory-notice').classList.contains('hidden'), true);
  assert.equal(h.hooks().state.memories.length, 2, 'RAM souvenir ne doit pas diverger');

  // b) Échec suppression d'un souvenir : ne doit PAS supprimer le souvenir en RAM
  h.getEl('memories-list').innerHTML = '';
  // Simuler un bouton Supprimer via DOM réel du harness en inspectant renderMemories :
  // On ajoute un document.createElement tracker temporaire
  const createdButtons = [];
  const origCreate = h.ctx.document.createElement;
  h.ctx.document.createElement = function (tag) {
    const el = origCreate.call(this, tag);
    if (String(tag).toLowerCase() === 'button') createdButtons.push(el);
    return el;
  };
  h.hooks().renderMemories();
  const delBtn = createdButtons.find((b) => b.textContent === 'Supprimer');
  assert.ok(delBtn, 'Le bouton Supprimer doit être créé');
  delBtn.click();
  assert.equal(h.hooks().state.memories.length, 2, 'Souvenir conservé en RAM si suppression non persistée');

  // c) Échec sauvegarde des paramètres : modale reste ouverte, RAM inchangée, avertissement visible
  h.hooks().openSettingsDialog();
  h.getEl('prenom-input').value = 'AutrePrenom';
  h.getEl('settings-form').dispatchEvent({ type: 'submit', preventDefault() {} });
  assert.equal(h.getEl('settings-modal').classList.contains('hidden'), false, 'Modale Paramètres doit rester ouverte');
  assert.equal(h.hooks().state.settings.userName, 'Lucas', 'Paramètres RAM doivent rester inchangés');
  assert.match(h.getEl('backup-status-hint').textContent, /Impossible d’enregistrer les paramètres/i);

  // d) Échec secondaire météo : retourne false, avertit discrètement, N'affiche PAS #error-banner
  h.getEl('error-banner').classList.add('hidden');
  h.getEl('error-banner-text').textContent = '';
  const weatherOk = h.hooks().saveJson('pauline_pwa_weather_v1', ds.weather, { secondary: true });
  assert.equal(weatherOk, false);
  assert.equal(h.getEl('error-banner').classList.contains('hidden'), true, 'Météo secondaire ne doit pas ouvrir #error-banner');
  assert.equal(h.getEl('memories-storage-warning').classList.contains('hidden'), false);
});

