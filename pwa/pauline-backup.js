(function (root) {
  'use strict';

  const BACKUP_FORMAT = 'pauline-pwa-backup';
  const BACKUP_SCHEMA_VERSION = 1;
  const CAPSULE_SCHEMA_VERSION = 1;
  const MAX_BACKUP_BYTES = 20 * 1024 * 1024; // 20 Mo

  const KNOWN_STORAGE_KEYS = Object.freeze({
    messages: 'pauline_pwa_messages_v1',
    memories: 'pauline_pwa_memories_v1',
    events: 'pauline_pwa_events_v1',
    weather: 'pauline_pwa_weather_v1',
    memoryUsage: 'pauline_pwa_memory_usage_v1',
    lastExchangeAt: 'pauline_pwa_last_exchange_v1',
    life: 'pauline_pwa_life_v1',
    settings: 'pauline_pwa_settings_v1',
    initiative: 'pauline_pwa_initiative_v1',
    news: 'pauline_pwa_news_v1',
  });

  // Clés ajoutées après les premières sauvegardes : absentes = anciennes
  // sauvegardes toujours valides, restauration sans toucher l'existant.
  const OPTIONAL_STORAGE_KEYS = Object.freeze({
    initiative: 'pauline_pwa_initiative_v1',
    news: 'pauline_pwa_news_v1',
  });

  const RESERVED_CAPSULE_KEYS = Object.freeze({
    memoryCapsules: 'pauline_pwa_memory_capsules_v1',
    messageCapsules: 'pauline_pwa_message_capsules_v1',
  });

  const DEFAULT_COMPACTION_CONFIG = Object.freeze({
    compactionEnabled: true,
    memoryBatchSize: 20,
    messageBatchSize: 40,
    recentMessagesKeepCount: 30,
  });

  const UNSAFE_PROP_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

  function isPlainObject(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
  }

  function hasOwn(obj, prop) {
    return Object.prototype.hasOwnProperty.call(obj, prop);
  }

  function hasUnsafeOwnPropertyDeep(rootValue) {
    if (!rootValue || typeof rootValue !== 'object') return false;
    const stack = [rootValue];
    const visited = new Set();

    while (stack.length > 0) {
      const current = stack.pop();
      if (!current || typeof current !== 'object') continue;
      if (visited.has(current)) continue;
      visited.add(current);

      if (Array.isArray(current)) {
        for (let i = 0; i < current.length; i += 1) {
          const item = current[i];
          if (item && typeof item === 'object') {
            stack.push(item);
          }
        }
        continue;
      }

      const names = Object.getOwnPropertyNames(current);
      for (let i = 0; i < names.length; i += 1) {
        const prop = names[i];
        if (UNSAFE_PROP_NAMES.has(prop)) {
          return true;
        }
        const child = current[prop];
        if (child && typeof child === 'object') {
          stack.push(child);
        }
      }
    }
    return false;
  }

  function getUtf8ByteLength(str) {
    const text = String(str || '');
    if (text.length > MAX_BACKUP_BYTES) {
      return text.length;
    }
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(text).length;
    }
    if (typeof Blob === 'function') {
      try {
        return new Blob([text]).size;
      } catch {
        // Fallback below
      }
    }
    return unescape(encodeURIComponent(text)).length;
  }

  function isValidDateString(str) {
    if (typeof str !== 'string') return false;
    const trimmed = str.trim();
    if (!trimmed) return false;
    const parsedMs = Date.parse(trimmed);
    return Number.isFinite(parsedMs);
  }

  function isQuotaExceededError(err) {
    if (!err || typeof err !== 'object') return false;
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      return true;
    }
    if (err.code === 22 || err.code === 1014) {
      return true;
    }
    return /quota/i.test(String(err.message || ''));
  }

  function resolveKeySets(storageKeys) {
    const knownObj = isPlainObject(storageKeys) ? storageKeys : KNOWN_STORAGE_KEYS;
    const knownMap = {
      messages: knownObj.messages || KNOWN_STORAGE_KEYS.messages,
      memories: knownObj.memories || KNOWN_STORAGE_KEYS.memories,
      events: knownObj.events || KNOWN_STORAGE_KEYS.events,
      weather: knownObj.weather || KNOWN_STORAGE_KEYS.weather,
      memoryUsage: knownObj.memoryUsage || KNOWN_STORAGE_KEYS.memoryUsage,
      lastExchangeAt: knownObj.lastExchangeAt || KNOWN_STORAGE_KEYS.lastExchangeAt,
      life: knownObj.life || KNOWN_STORAGE_KEYS.life,
      settings: knownObj.settings || KNOWN_STORAGE_KEYS.settings,
      initiative: knownObj.initiative || KNOWN_STORAGE_KEYS.initiative,
    };
    const knownValues = Object.values(knownMap);
    const reservedValues = Object.values(RESERVED_CAPSULE_KEYS);
    const allAllowed = Array.from(new Set([...knownValues, ...reservedValues]));
    return {
      knownMap,
      knownValues,
      reservedValues,
      allAllowed,
      allowedSet: new Set(allAllowed),
    };
  }

  function formatBackupFilename(nowInput) {
    const date =
      nowInput instanceof Date
        ? nowInput
        : typeof nowInput === 'number' && Number.isFinite(nowInput)
          ? new Date(nowInput)
          : new Date();
    const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
    try {
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const formatted = formatter.format(safeDate);
      if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
        return 'pauline-backup-' + formatted + '.json';
      }
    } catch {
      // Fallback to UTC ISO slice below
    }
    return 'pauline-backup-' + safeDate.toISOString().slice(0, 10) + '.json';
  }

  function createEmptyCompactionConfig() {
    return { ...DEFAULT_COMPACTION_CONFIG };
  }

  function getCapsulesHelper() {
    if (root && root.PaulineCapsules) return root.PaulineCapsules;
    if (typeof require === 'function') {
      try {
        return require('./pauline-capsules.js');
      } catch {
        return null;
      }
    }
    return null;
  }

  function sanitizeMemoryCapsules(raw, options = {}) {
    const capsulesHelper = getCapsulesHelper();
    if (capsulesHelper && typeof capsulesHelper.sanitizeMemoryCapsules === 'function') {
      const sanitizeOpts =
        options && Number.isInteger(options.nowMs) && options.nowMs > 0
          ? { nowMs: options.nowMs }
          : undefined;
      return sanitizeOpts
        ? capsulesHelper.sanitizeMemoryCapsules(raw, sanitizeOpts)
        : capsulesHelper.sanitizeMemoryCapsules(raw);
    }
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i += 1) {
      const cap = raw[i];
      if (!isPlainObject(cap)) continue;
      if (typeof cap.id !== 'string' || !cap.id.trim()) continue;
      out.push(JSON.parse(JSON.stringify(cap)));
    }
    return out;
  }

  function sanitizeMessageCapsules(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (let i = 0; i < raw.length; i += 1) {
      const cap = raw[i];
      if (!isPlainObject(cap)) continue;
      if (typeof cap.id !== 'string' || !cap.id.trim()) continue;
      out.push(JSON.parse(JSON.stringify(cap)));
    }
    return out;
  }

  function buildBackupPayload(options = {}) {
    const storage =
      options && options.storage
        ? options.storage
        : typeof localStorage !== 'undefined'
          ? localStorage
          : null;
    if (!storage || typeof storage.getItem !== 'function') {
      throw new Error('Stockage local indisponible pour exporter la sauvegarde.');
    }

    const { allAllowed } = resolveKeySets(options.storageKeys);
    const nowMs =
      typeof options.now === 'number' && Number.isFinite(options.now)
        ? options.now
        : options.now instanceof Date && !Number.isNaN(options.now.getTime())
          ? options.now.getTime()
          : Date.now();
    const exportedAt = new Date(nowMs).toISOString();

    const keys = {};
    const keyPresence = {};
    const corruptedKeys = {};
    const corruptedKeyNames = [];

    for (let i = 0; i < allAllowed.length; i += 1) {
      const storageKey = allAllowed[i];
      let raw;
      try {
        raw = storage.getItem(storageKey);
      } catch (readErr) {
        throw new Error(
          'Impossible de lire la clé « ' +
            storageKey +
            ' » dans le stockage local (' +
            (readErr && readErr.message ? readErr.message : 'erreur de lecture') +
            ').'
        );
      }

      if (raw === null || raw === undefined) {
        keys[storageKey] = null;
        keyPresence[storageKey] = false;
      } else {
        keyPresence[storageKey] = true;
        try {
          keys[storageKey] = JSON.parse(raw);
        } catch {
          // Préserver la valeur brute exacte sans la perdre ni bloquer les autres clés
          keys[storageKey] = null;
          corruptedKeys[storageKey] = String(raw);
          corruptedKeyNames.push(storageKey);
        }
      }
    }

    const payload = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt,
      exportedAtMs: nowMs,
      appBuildId: options.appBuildId ? String(options.appBuildId) : null,
      reservedCapsuleKeys: Object.values(RESERVED_CAPSULE_KEYS),
      keys,
      keyPresence,
    };

    if (corruptedKeyNames.length > 0) {
      payload.corruptedKeys = corruptedKeys;
    }

    return payload;
  }

  function serializeBackupPayload(payload) {
    const text = JSON.stringify(payload, null, 2);
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('Impossible de sérialiser la sauvegarde en JSON.');
    }
    if (text.charCodeAt(0) !== 0x7b) {
      throw new Error('La sauvegarde sérialisée ne produit pas un objet JSON valide.');
    }
    return text;
  }

  function validateKeyValueType(storageKey, value, knownMap, options = {}) {
    if (value === null) return null;

    if (storageKey === knownMap.messages) {
      if (!Array.isArray(value)) {
        return 'La clé des messages doit être un tableau JSON ou null.';
      }
      for (let i = 0; i < value.length; i += 1) {
        const msg = value[i];
        if (!isPlainObject(msg) || typeof msg.sender !== 'string' || typeof msg.text !== 'string') {
          return 'Message invalide détecté à l’index ' + i + '.';
        }
      }
      return null;
    }

    if (storageKey === knownMap.memories) {
      if (!Array.isArray(value)) {
        return 'La clé des souvenirs doit être un tableau JSON ou null.';
      }
      for (let i = 0; i < value.length; i += 1) {
        const mem = value[i];
        if (!isPlainObject(mem) || typeof mem.title !== 'string' || typeof mem.detail !== 'string') {
          return 'Souvenir invalide détecté à l’index ' + i + '.';
        }
      }
      return null;
    }

    if (storageKey === knownMap.events) {
      if (!Array.isArray(value)) {
        return 'La clé des événements doit être un tableau JSON ou null.';
      }
      for (let i = 0; i < value.length; i += 1) {
        if (!isPlainObject(value[i])) {
          return 'Événement invalide détecté à l’index ' + i + '.';
        }
      }
      return null;
    }

    if (
      storageKey === knownMap.weather ||
      storageKey === knownMap.memoryUsage ||
      storageKey === knownMap.life ||
      storageKey === knownMap.settings ||
      storageKey === knownMap.initiative
    ) {
      if (!isPlainObject(value)) {
        return 'La clé « ' + storageKey + ' » doit être un objet JSON ou null.';
      }
      return null;
    }

    if (storageKey === knownMap.lastExchangeAt) {
      const isValidNum = typeof value === 'number' && Number.isFinite(value) && value >= 0;
      const isValidStr = typeof value === 'string' && value.trim().length > 0;
      if (!isValidNum && !isValidStr) {
        return 'La clé « ' + storageKey + ' » doit être un horodatage valide ou null.';
      }
      return null;
    }

    if (storageKey === RESERVED_CAPSULE_KEYS.memoryCapsules) {
      if (!Array.isArray(value)) {
        return 'La clé de capsules « ' + storageKey + ' » doit être un tableau JSON ou null.';
      }
      const capsulesHelper = getCapsulesHelper();
      if (capsulesHelper && typeof capsulesHelper.validateMemoryCapsulesList === 'function') {
        const validateOpts =
          options && Number.isInteger(options.nowMs) && options.nowMs > 0
            ? { nowMs: options.nowMs }
            : undefined;
        const listCheck = validateOpts
          ? capsulesHelper.validateMemoryCapsulesList(value, validateOpts)
          : capsulesHelper.validateMemoryCapsulesList(value);
        if (!listCheck.ok) {
          return listCheck.error;
        }
        return null;
      }
      for (let i = 0; i < value.length; i += 1) {
        if (!isPlainObject(value[i]) || typeof value[i].id !== 'string' || !value[i].id.trim()) {
          return 'Capsule invalide détectée dans « ' + storageKey + ' » à l’index ' + i + '.';
        }
      }
      return null;
    }

    if (storageKey === RESERVED_CAPSULE_KEYS.messageCapsules) {
      if (!Array.isArray(value)) {
        return 'La clé de capsules « ' + storageKey + ' » doit être un tableau JSON ou null.';
      }
      for (let i = 0; i < value.length; i += 1) {
        if (!isPlainObject(value[i]) || typeof value[i].id !== 'string' || !value[i].id.trim()) {
          return 'Capsule invalide détectée dans « ' + storageKey + ' » à l’index ' + i + '.';
        }
      }
      return null;
    }

    return 'Clé non autorisée : ' + storageKey;
  }

  function validateBackupPayload(rawInput, options = {}) {
    let parsed = rawInput;
    const fromString = typeof rawInput === 'string';

    if (fromString) {
      const maxBytes =
        typeof options.maxBytes === 'number' && options.maxBytes > 0
          ? options.maxBytes
          : MAX_BACKUP_BYTES;
      if (rawInput.length > maxBytes || getUtf8ByteLength(rawInput) > maxBytes) {
        return {
          ok: false,
          error:
            'Le fichier de sauvegarde dépasse la limite autorisée de 20 Mo et ne peut pas être importé.',
        };
      }
      const trimmed = rawInput.replace(/^\uFEFF/, '').trim();
      if (!trimmed) {
        return { ok: false, error: 'Le fichier sélectionné est vide.' };
      }
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return { ok: false, error: 'Le fichier sélectionné n’est pas un JSON valide.' };
      }
    }

    if (!isPlainObject(parsed)) {
      return { ok: false, error: 'Structure de sauvegarde invalide : un objet JSON est requis.' };
    }
    if (hasUnsafeOwnPropertyDeep(parsed)) {
      return {
        ok: false,
        error: 'Structure de sauvegarde rejetée : propriété dangereuse ou non autorisée détectée.',
      };
    }
    if (parsed.format !== BACKUP_FORMAT) {
      return {
        ok: false,
        error: 'Format de sauvegarde non reconnu (attendu : ' + BACKUP_FORMAT + ').',
      };
    }
    if (
      typeof parsed.schemaVersion !== 'number' ||
      !Number.isInteger(parsed.schemaVersion) ||
      parsed.schemaVersion !== BACKUP_SCHEMA_VERSION
    ) {
      return {
        ok: false,
        error:
          'Version de schéma incompatible (reçue : ' +
          String(parsed.schemaVersion) +
          ', attendue : ' +
          BACKUP_SCHEMA_VERSION +
          ').',
      };
    }

    let resolvedExportedAt = null;
    let resolvedExportedAtMs = null;
    if (parsed.exportedAt !== undefined && parsed.exportedAt !== null) {
      if (!isValidDateString(parsed.exportedAt)) {
        return { ok: false, error: 'Date d’export « exportedAt » invalide dans la sauvegarde.' };
      }
      resolvedExportedAt = parsed.exportedAt.trim();
      resolvedExportedAtMs = Date.parse(resolvedExportedAt);
    } else if (
      typeof parsed.exportedAtMs === 'number' &&
      Number.isFinite(parsed.exportedAtMs) &&
      parsed.exportedAtMs >= 0
    ) {
      resolvedExportedAtMs = parsed.exportedAtMs;
      resolvedExportedAt = new Date(resolvedExportedAtMs).toISOString();
    } else {
      return { ok: false, error: 'Date d’export manquante ou invalide dans la sauvegarde.' };
    }

    if (
      parsed.exportedAtMs !== undefined &&
      parsed.exportedAtMs !== null &&
      (typeof parsed.exportedAtMs !== 'number' || !Number.isFinite(parsed.exportedAtMs))
    ) {
      return { ok: false, error: 'Horodatage « exportedAtMs » invalide dans la sauvegarde.' };
    }

    if (!isPlainObject(parsed.keys)) {
      return { ok: false, error: 'Section « keys » absente ou invalide dans la sauvegarde.' };
    }

    const { knownMap, knownValues, allowedSet } = resolveKeySets(options.storageKeys);
    const providedKeys = Object.keys(parsed.keys);

    for (let i = 0; i < providedKeys.length; i += 1) {
      const k = providedKeys[i];
      if (!allowedSet.has(k)) {
        return {
          ok: false,
          error: 'Clé non autorisée dans le fichier de sauvegarde : « ' + k + ' ».',
        };
      }
    }

    const optionalValues = new Set(Object.values(OPTIONAL_STORAGE_KEYS));
    for (let i = 0; i < knownValues.length; i += 1) {
      const requiredKey = knownValues[i];
      if (optionalValues.has(requiredKey)) continue;
      if (!hasOwn(parsed.keys, requiredKey)) {
        return {
          ok: false,
          error: 'Sauvegarde incomplète : la clé « ' + requiredKey + ' » est manquante.',
        };
      }
    }

    let normalizedPresence = null;
    if (parsed.keyPresence !== undefined) {
      if (!isPlainObject(parsed.keyPresence)) {
        return { ok: false, error: 'Champ « keyPresence » invalide dans la sauvegarde.' };
      }
      const presenceKeys = Object.keys(parsed.keyPresence);
      for (let i = 0; i < presenceKeys.length; i += 1) {
        const pk = presenceKeys[i];
        if (!allowedSet.has(pk) || typeof parsed.keyPresence[pk] !== 'boolean') {
          return {
            ok: false,
            error: 'Entrée « keyPresence » invalide pour la clé « ' + pk + ' ».',
          };
        }
        if (parsed.keyPresence[pk] === false && parsed.keys[pk] !== null) {
          return {
            ok: false,
            error: 'Incohérence de sauvegarde pour la clé absente « ' + pk + ' ».',
          };
        }
      }
      normalizedPresence = fromString ? parsed.keyPresence : { ...parsed.keyPresence };
    }

    let normalizedCorrupted = null;
    const corruptedKeyNames = [];
    if (parsed.corruptedKeys !== undefined && parsed.corruptedKeys !== null) {
      if (!isPlainObject(parsed.corruptedKeys)) {
        return { ok: false, error: 'Champ « corruptedKeys » invalide dans la sauvegarde.' };
      }
      const corruptedEntries = Object.keys(parsed.corruptedKeys);
      for (let i = 0; i < corruptedEntries.length; i += 1) {
        const ck = corruptedEntries[i];
        if (!allowedSet.has(ck)) {
          return {
            ok: false,
            error: 'Clé corrompue non autorisée dans la sauvegarde : « ' + ck + ' ».',
          };
        }
        if (typeof parsed.corruptedKeys[ck] !== 'string') {
          return {
            ok: false,
            error: 'Valeur brute invalide pour la clé corrompue « ' + ck + ' ».',
          };
        }
        if (hasOwn(parsed.keys, ck) && parsed.keys[ck] !== null) {
          return {
            ok: false,
            error: 'Incohérence : la clé « ' + ck + ' » est à la fois décodée et marquée corrompue.',
          };
        }
        if (normalizedPresence && normalizedPresence[ck] === false) {
          return {
            ok: false,
            error: 'Incohérence : la clé corrompue « ' + ck + ' » est marquée absente.',
          };
        }
        corruptedKeyNames.push(ck);
      }
      if (corruptedKeyNames.length > 0) {
        normalizedCorrupted = fromString ? parsed.corruptedKeys : { ...parsed.corruptedKeys };
      }
    }

    for (let i = 0; i < providedKeys.length; i += 1) {
      const k = providedKeys[i];
      if (normalizedCorrupted && hasOwn(normalizedCorrupted, k)) {
        continue;
      }
      const errMsg = validateKeyValueType(k, parsed.keys[k], knownMap, options);
      if (errMsg) {
        return { ok: false, error: errMsg };
      }
    }

    // Éviter le double clonage JSON.parse(JSON.stringify(...)) :
    // lorsque rawInput vient d'un JSON.parse récent, les objets sont déjà isolés en mémoire.
    const safeKeys = fromString ? parsed.keys : { ...parsed.keys };

    const messagesVal = safeKeys[knownMap.messages];
    const memoriesVal = safeKeys[knownMap.memories];
    const eventsVal = safeKeys[knownMap.events];

    const normalized = {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: resolvedExportedAt,
      exportedAtMs:
        typeof parsed.exportedAtMs === 'number' && Number.isFinite(parsed.exportedAtMs)
          ? parsed.exportedAtMs
          : resolvedExportedAtMs,
      appBuildId: typeof parsed.appBuildId === 'string' ? parsed.appBuildId : null,
      keys: safeKeys,
      keyPresence: normalizedPresence,
    };
    if (normalizedCorrupted) {
      normalized.corruptedKeys = normalizedCorrupted;
    }

    const summary = {
      exportedAt: normalized.exportedAt,
      messageCount: Array.isArray(messagesVal) ? messagesVal.length : 0,
      memoryCount: Array.isArray(memoriesVal) ? memoriesVal.length : 0,
      eventCount: Array.isArray(eventsVal) ? eventsVal.length : 0,
      hasLife: isPlainObject(safeKeys[knownMap.life]),
      hasSettings: isPlainObject(safeKeys[knownMap.settings]),
      memoryCapsuleCount: Array.isArray(safeKeys[RESERVED_CAPSULE_KEYS.memoryCapsules])
        ? safeKeys[RESERVED_CAPSULE_KEYS.memoryCapsules].length
        : 0,
      messageCapsuleCount: Array.isArray(safeKeys[RESERVED_CAPSULE_KEYS.messageCapsules])
        ? safeKeys[RESERVED_CAPSULE_KEYS.messageCapsules].length
        : 0,
      corruptedKeyCount: corruptedKeyNames.length,
      corruptedKeyNames,
    };

    return { ok: true, data: normalized, summary };
  }

  function restoreBackupToStorage(storage, rawOrValidated, options = {}) {
    if (
      !storage ||
      typeof storage.getItem !== 'function' ||
      typeof storage.setItem !== 'function' ||
      typeof storage.removeItem !== 'function'
    ) {
      return {
        ok: false,
        error: 'Stockage local indisponible pour la restauration.',
        rolledBack: false,
        failedRollbackKeys: [],
        isQuotaError: false,
      };
    }

    const validation =
      rawOrValidated &&
      typeof rawOrValidated === 'object' &&
      rawOrValidated.ok === true &&
      rawOrValidated.data
        ? validateBackupPayload(rawOrValidated.data, options)
        : validateBackupPayload(rawOrValidated, options);

    if (!validation.ok) {
      return {
        ok: false,
        error: validation.error,
        rolledBack: false,
        failedRollbackKeys: [],
        isQuotaError: false,
      };
    }

    const payload = validation.data;
    const { allAllowed } = resolveKeySets(options.storageKeys);

    // 1. Capture préalable de l'existence et de la valeur brute de chaque clé couverte
    const snapshot = {};
    try {
      for (let i = 0; i < allAllowed.length; i += 1) {
        const k = allAllowed[i];
        const raw = storage.getItem(k);
        const exists = raw !== null && raw !== undefined;
        snapshot[k] = { exists, raw: exists ? raw : null };
      }
    } catch (snapErr) {
      return {
        ok: false,
        error:
          'Impossible de capturer l’état actuel du stockage avant restauration (' +
          (snapErr && snapErr.message ? snapErr.message : 'erreur de lecture') +
          '). Aucune modification effectuée.',
        rolledBack: false,
        failedRollbackKeys: [],
        isQuotaError: isQuotaExceededError(snapErr),
      };
    }

    // 2. Planification des opérations différentielles (sans réécrire les clés déjà identiques)
    const ops = [];
    for (let i = 0; i < allAllowed.length; i += 1) {
      const k = allAllowed[i];
      const snap = snapshot[k];

      if (payload.corruptedKeys && hasOwn(payload.corruptedKeys, k)) {
        const rawCorrupted = payload.corruptedKeys[k];
        if (snap.exists && snap.raw === rawCorrupted) {
          continue;
        }
        ops.push({ key: k, op: 'set', raw: rawCorrupted });
        continue;
      }

      const hasKeyInBackup = hasOwn(payload.keys, k);
      let targetExists = false;
      let targetRaw = null;

      if (!hasKeyInBackup) {
        if (
          k === RESERVED_CAPSULE_KEYS.memoryCapsules ||
          k === RESERVED_CAPSULE_KEYS.messageCapsules
        ) {
          targetExists = false;
        } else {
          continue;
        }
      } else {
        const val = payload.keys[k];
        const hasExplicitPresence =
          payload.keyPresence !== null && hasOwn(payload.keyPresence, k);

        if ((hasExplicitPresence && payload.keyPresence[k] === false) || (!hasExplicitPresence && val === null)) {
          targetExists = false;
        } else {
          targetExists = true;
          targetRaw = JSON.stringify(val);
        }
      }

      if (snap.exists === targetExists && (!targetExists || snap.raw === targetRaw)) {
        continue;
      }

      ops.push(
        targetExists
          ? { key: k, op: 'set', raw: targetRaw }
          : { key: k, op: 'remove', raw: null }
      );
    }

    // 3. Exécution séquentielle avec vérification après chaque opération
    const restoredKeys = [];
    const removedKeys = [];
    const touchedSet = new Set();

    try {
      for (let i = 0; i < ops.length; i += 1) {
        const step = ops[i];
        touchedSet.add(step.key);
        if (step.op === 'remove') {
          storage.removeItem(step.key);
          const verifyRemoved = storage.getItem(step.key);
          if (verifyRemoved !== null && verifyRemoved !== undefined) {
            throw new Error('Vérification échouée après suppression de « ' + step.key + ' ».');
          }
          removedKeys.push(step.key);
        } else {
          storage.setItem(step.key, step.raw);
          const verifyWritten = storage.getItem(step.key);
          if (verifyWritten !== step.raw) {
            throw new Error('Vérification échouée après écriture de « ' + step.key + ' ».');
          }
          restoredKeys.push(step.key);
        }
      }

      return {
        ok: true,
        rolledBack: false,
        failedRollbackKeys: [],
        isQuotaError: false,
        restoredKeys,
        removedKeys,
        summary: validation.summary,
      };
    } catch (err) {
      // 4. Rollback best-effort en deux passes (libérer l'espace puis rétablir les valeurs d'origine)
      const touchedKeys = Array.from(touchedSet);
      const failedRollbackSet = new Set();

      // Passe A : supprimer d'abord les clés absentes à l'origine OU modifiées qui divergent de l'état initial
      for (let i = touchedKeys.length - 1; i >= 0; i -= 1) {
        const k = touchedKeys[i];
        const snap = snapshot[k];
        try {
          const current = storage.getItem(k);
          const currentExists = current !== null && current !== undefined;
          if (!snap.exists) {
            if (currentExists) {
              storage.removeItem(k);
              const checkRemoved = storage.getItem(k);
              if (checkRemoved !== null && checkRemoved !== undefined) {
                failedRollbackSet.add(k);
              }
            }
          } else if (currentExists && current !== snap.raw) {
            // Libérer la nouvelle valeur qui pourrait bloquer le quota avant de rétablir l'ancienne
            storage.removeItem(k);
          }
        } catch {
          failedRollbackSet.add(k);
        }
      }

      // Passe B : rétablir uniquement les valeurs brutes d'origine qui ont été modifiées/supprimées
      for (let i = 0; i < touchedKeys.length; i += 1) {
        const k = touchedKeys[i];
        const snap = snapshot[k];
        if (!snap.exists) continue;
        try {
          const current = storage.getItem(k);
          if (current !== snap.raw) {
            storage.setItem(k, snap.raw);
          }
          const verified = storage.getItem(k);
          if (verified !== snap.raw) {
            failedRollbackSet.add(k);
          }
        } catch {
          failedRollbackSet.add(k);
        }
      }

      // Contrôle final sur toutes les clés touchées
      for (let i = 0; i < touchedKeys.length; i += 1) {
        const k = touchedKeys[i];
        const snap = snapshot[k];
        try {
          const finalRaw = storage.getItem(k);
          if (snap.exists) {
            if (finalRaw !== snap.raw) failedRollbackSet.add(k);
          } else if (finalRaw !== null && finalRaw !== undefined) {
            failedRollbackSet.add(k);
          }
        } catch {
          failedRollbackSet.add(k);
        }
      }

      const failedRollbackKeys = Array.from(failedRollbackSet);
      const rollbackClean = failedRollbackKeys.length === 0;
      const isQuota = isQuotaExceededError(err);

      let msg;
      if (rollbackClean) {
        msg = isQuota
          ? 'Espace de stockage local insuffisant pour restaurer cette sauvegarde. Les clés modifiées ont été rétablies à leur état précédent (note : localStorage ne garantit pas de transaction atomique).'
          : 'Erreur lors de la restauration (' +
            (err && err.message ? err.message : 'écriture impossible') +
            '). Les données précédentes ont été rétablies.';
      } else {
        msg =
          'Erreur lors de la restauration (' +
          (err && err.message ? err.message : 'écriture impossible') +
          ') ET le rétablissement complet a échoué pour : ' +
          failedRollbackKeys.join(', ') +
          '. Exporte immédiatement tes données.';
      }

      return {
        ok: false,
        error: msg,
        rolledBack: rollbackClean,
        failedRollbackKeys,
        isQuotaError: isQuota,
      };
    }
  }

  const exported = {
    BACKUP_FORMAT,
    BACKUP_SCHEMA_VERSION,
    CAPSULE_SCHEMA_VERSION,
    MAX_BACKUP_BYTES,
    KNOWN_STORAGE_KEYS,
    OPTIONAL_STORAGE_KEYS,
    RESERVED_CAPSULE_KEYS,
    DEFAULT_COMPACTION_CONFIG,
    isQuotaExceededError,
    hasUnsafeOwnPropertyDeep,
    formatBackupFilename,
    createEmptyCompactionConfig,
    sanitizeMemoryCapsules,
    sanitizeMessageCapsules,
    buildBackupPayload,
    serializeBackupPayload,
    validateBackupPayload,
    restoreBackupToStorage,
  };

  if (root && typeof root === 'object') {
    root.PaulineBackup = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
