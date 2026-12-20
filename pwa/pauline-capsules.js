(function (root) {
  'use strict';

  const CAPSULE_SCHEMA_VERSION = 1;
  const MEMORY_CAPSULE_KEY = 'pauline_pwa_memory_capsules_v1';
  const MEMORY_CAPSULE_KIND = 'memory_batch';
  const DEFAULT_CAPSULE_BATCH_SIZE = 20;
  const MAX_CAPSULE_BATCH_SIZE = 200;
  const DEFAULT_RECENT_MEMORIES_KEEP_COUNT = 35;
  const DEFAULT_MIN_MEMORY_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_CAPSULES_COUNT = 500;
  const MAX_DATE_MS = 8640000000000000;
  const SOURCE_SIGNATURE_RE = /^sig-v1:[0-9a-f]{16}$/;

  const STALE_REASONS = Object.freeze({
    sourceModified: 'source_modified',
    sourceDeleted: 'source_deleted',
    sourceProtected: 'source_protected',
    periodMismatch: 'period_mismatch',
    futureDate: 'future_date',
    signatureMismatch: 'signature_mismatch',
    manualInvalidation: 'manual_invalidation',
  });

  const ALLOWED_CAPSULE_FIELDS = Object.freeze([
    'id',
    'schemaVersion',
    'kind',
    'batchSize',
    'sourceMemoryIds',
    'sourceSignature',
    'stale',
    'staleReason',
    'staleAt',
    'fromCreatedAt',
    'toCreatedAt',
    'createdAt',
    'updatedAt',
    'people',
    'places',
    'datedMarkers',
    'facts',
    'summaryText',
  ]);
  const ALLOWED_CAPSULE_FIELD_SET = new Set(ALLOWED_CAPSULE_FIELDS);
  const ALLOWED_MARKER_FIELDS = new Set(['memoryId', 'date', 'label']);
  const UNSAFE_PROP_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

  const CRITICAL_TEXT_PATTERNS = [
    /\ballergi/,
    /\bintoleran/,
    /\bmedicament/,
    /\btraitement\b/,
    /\bchirurgi/,
    /\bhopit(?:al|aux)\b/,
    /\bhospital/,
    /\bmedecin[s]?\b/,
    /\bdocteur[s]?\b/,
    /\bclinique[s]?\b/,
    /\burgence[s]?\b/,
    /\bsamu\b/,
    /\bpompier[s]?\b/,
    /\binfirmi(?:er|ere|ers|eres)\b/,
    /\bdiagnostic\b/,
    /\bsymptome[s]?\b/,
    /\banesthes/,
    /\bvaccin/,
    /\bcarte vitale\b/,
    /\bmutuelle\b/,
    /\bdiabet/,
    /\basthm/,
    /\bcardiaqu/,
    /\bgroupe sanguin\b/,
    /\bordonnance\b/,
    /\bmaladie\b/,
    /\bdeces\b/,
    /\bdeced/,
    /\benterrement\b/,
    /\banniversaire\b/,
    /\bnaissance\b/,
    /\bmariage\b/,
    /\bfiancaille/,
    /\bgrossesse\b/,
    /\bsylvabelle\b/,
    /\bla croix valmer\b/,
    /\bne jamais oublier\b/,
    /\btres important\b/,
    /\bmot de passe\b/,
    /\bcode pin\b/,
    /\biban\b/,
    /\bcarte bancaire\b/,
    /\bnumero de secu/,
    /\badresse\b/,
    /\bdomicile\b/,
    /\bcode postal\b/,
    /\b(?:numero de telephone|num telephone|tel(?:ephone)? personnel)\b/,
    /\b0[1-9](?:\s+\d{2}){4}\b/,
  ];

  const FRENCH_MONTHS_PATTERN =
    '(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)';

  const EXPLICIT_DATE_PATTERNS = [
    /(?:^|[^\d])(?:19|20)\d{2}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])(?!\.\d)(?:$|[^\d])/,
    /(?:^|[^\dv.])(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])[/.-](?:(?:19|20)\d{2}|\d{2})(?!\.\d)(?:$|[^\d])/,
    /\b(?:le|du|au|ce|depuis le|avant le|apres le|pour le|jusqu au)\s+(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])(?:$|[^\d/])/,
    /(?:^|[^\d/])(?!(?:10\/10|12\/12)(?:$|[^\d/]))(?:0[1-9]|[12]\d|3[01])\/(?:0[1-9]|1[0-2])(?!\/\d)(?:$|[^\d/])/,
    new RegExp('\\b(?:1er|0?[1-9]|[12]\\d|3[01])\\s+' + FRENCH_MONTHS_PATTERN + '(?:\\s+(?:19|20)\\d{2})?\\b'),
    new RegExp('\\b' + FRENCH_MONTHS_PATTERN + '\\s+(?:19|20)\\d{2}\\b'),
    new RegExp('\\b(?:en|mois de|mois d|debut|mi|fin)\\s+' + FRENCH_MONTHS_PATTERN + '\\b'),
    /\b(?:en|depuis|avant|apres|jusqu en|annee|ete|hiver|printemps|automne|noel|paques)\s+(?:19\d{2}|20\d{2})\b/,
  ];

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
          if (current[i] && typeof current[i] === 'object') {
            stack.push(current[i]);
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
        if (current[prop] && typeof current[prop] === 'object') {
          stack.push(current[prop]);
        }
      }
    }
    return false;
  }

  function isValidEpochMs(ms) {
    return (
      typeof ms === 'number' &&
      Number.isFinite(ms) &&
      Number.isInteger(ms) &&
      ms > 0 &&
      ms <= MAX_DATE_MS
    );
  }

  function isNonEmptyString(val, maxLen) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    return trimmed.length >= 1 && trimmed.length <= maxLen;
  }

  function isStrictTrimmedId(val, maxLen = 120) {
    if (typeof val !== 'string') return false;
    if (val.length < 1 || val.length > maxLen) return false;
    if (val !== val.trim()) return false;
    if (/[\r\n\0]/.test(val)) return false;
    return true;
  }

  function normalizeForCriticalCheck(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeForDateCheck(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function hasExplicitCalendarDateInText(mem) {
    if (!isPlainObject(mem)) return false;
    const combined = normalizeForDateCheck((mem.title || '') + ' ' + (mem.detail || ''));
    if (!combined) return false;
    for (let i = 0; i < EXPLICIT_DATE_PATTERNS.length; i += 1) {
      if (EXPLICIT_DATE_PATTERNS[i].test(combined)) {
        return true;
      }
    }
    return false;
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

  function validateStringListField(list, fieldName, maxItems, maxItemLen, errors) {
    if (!Array.isArray(list)) {
      errors.push('Le champ « ' + fieldName + ' » doit être un tableau.');
      return;
    }
    if (list.length > maxItems) {
      errors.push('Le champ « ' + fieldName + ' » dépasse la limite de ' + maxItems + ' éléments.');
      return;
    }
    for (let i = 0; i < list.length; i += 1) {
      if (!isNonEmptyString(list[i], maxItemLen)) {
        errors.push('Élément invalide dans « ' + fieldName + ' » à l’index ' + i + '.');
        return;
      }
    }
  }

  function validateMemoryCapsule(raw, options = {}) {
    const errors = [];
    if (!isPlainObject(raw)) {
      return {
        ok: false,
        error: 'La capsule doit être un objet JSON valide.',
        errors: ['La capsule doit être un objet JSON valide.'],
      };
    }
    if (hasUnsafeOwnPropertyDeep(raw)) {
      return {
        ok: false,
        error: 'Capsule rejetée : propriété dangereuse détectée.',
        errors: ['Capsule rejetée : propriété dangereuse détectée.'],
      };
    }

    const keys = Object.keys(raw);
    for (let i = 0; i < keys.length; i += 1) {
      if (!ALLOWED_CAPSULE_FIELD_SET.has(keys[i])) {
        errors.push('Champ non autorisé dans la capsule : « ' + keys[i] + ' ».');
      }
    }
    for (let i = 0; i < ALLOWED_CAPSULE_FIELDS.length; i += 1) {
      const req = ALLOWED_CAPSULE_FIELDS[i];
      if (!hasOwn(raw, req)) {
        errors.push('Champ obligatoire manquant dans la capsule : « ' + req + ' ».');
      }
    }
    if (errors.length > 0) {
      return { ok: false, error: errors[0], errors };
    }

    if (!isStrictTrimmedId(raw.id, 120)) {
      errors.push('Champ « id » invalide.');
    }
    if (!Number.isInteger(raw.schemaVersion) || raw.schemaVersion !== CAPSULE_SCHEMA_VERSION) {
      errors.push('Champ « schemaVersion » invalide (attendu : ' + CAPSULE_SCHEMA_VERSION + ').');
    }
    if (raw.kind !== MEMORY_CAPSULE_KIND) {
      errors.push('Champ « kind » invalide (attendu : ' + MEMORY_CAPSULE_KIND + ').');
    }
    if (!Number.isInteger(raw.batchSize) || raw.batchSize < 1 || raw.batchSize > MAX_CAPSULE_BATCH_SIZE) {
      errors.push('Champ « batchSize » invalide.');
    }

    if (!Array.isArray(raw.sourceMemoryIds) || raw.sourceMemoryIds.length === 0) {
      errors.push('Champ « sourceMemoryIds » doit être un tableau non vide.');
    } else if (
      Number.isInteger(raw.batchSize) &&
      raw.sourceMemoryIds.length > raw.batchSize
    ) {
      errors.push('Nombre de « sourceMemoryIds » supérieur à « batchSize ».');
    } else {
      const seenIds = new Set();
      for (let i = 0; i < raw.sourceMemoryIds.length; i += 1) {
        const sid = raw.sourceMemoryIds[i];
        if (!isStrictTrimmedId(sid, 120)) {
          errors.push('ID source invalide dans « sourceMemoryIds » à l’index ' + i + '.');
          break;
        }
        if (seenIds.has(sid)) {
          errors.push('Doublon détecté dans « sourceMemoryIds » : « ' + sid + ' ».');
          break;
        }
        seenIds.add(sid);
      }
    }

    if (typeof raw.sourceSignature !== 'string' || !SOURCE_SIGNATURE_RE.test(raw.sourceSignature)) {
      errors.push('Champ « sourceSignature » invalide.');
    }

    if (typeof raw.stale !== 'boolean') {
      errors.push('Champ « stale » doit être un booléen.');
    } else if (raw.stale) {
      if (!isNonEmptyString(raw.staleReason, 120)) {
        errors.push('Champ « staleReason » requis lorsque « stale » vaut true.');
      }
      if (!isValidEpochMs(raw.staleAt)) {
        errors.push('Champ « staleAt » invalide lorsque « stale » vaut true.');
      }
    } else {
      if (raw.staleReason !== null) {
        errors.push('Champ « staleReason » doit être null lorsque « stale » vaut false.');
      }
      if (raw.staleAt !== null) {
        errors.push('Champ « staleAt » doit être null lorsque « stale » vaut false.');
      }
    }

    if (!isValidEpochMs(raw.fromCreatedAt)) {
      errors.push('Champ « fromCreatedAt » invalide.');
    }
    if (!isValidEpochMs(raw.toCreatedAt)) {
      errors.push('Champ « toCreatedAt » invalide.');
    }
    if (
      isValidEpochMs(raw.fromCreatedAt) &&
      isValidEpochMs(raw.toCreatedAt) &&
      raw.toCreatedAt < raw.fromCreatedAt
    ) {
      errors.push('Incohérence chronologique : « toCreatedAt » < « fromCreatedAt ».');
    }

    if (!isValidEpochMs(raw.createdAt)) {
      errors.push('Champ « createdAt » invalide.');
    }
    if (!isValidEpochMs(raw.updatedAt)) {
      errors.push('Champ « updatedAt » invalide.');
    }
    if (
      isValidEpochMs(raw.createdAt) &&
      isValidEpochMs(raw.updatedAt) &&
      raw.updatedAt < raw.createdAt
    ) {
      errors.push('Incohérence chronologique : « updatedAt » < « createdAt ».');
    }
    if (
      isValidEpochMs(raw.toCreatedAt) &&
      isValidEpochMs(raw.createdAt) &&
      raw.toCreatedAt > raw.createdAt
    ) {
      errors.push('Incohérence chronologique : « toCreatedAt » > « createdAt ».');
    }

    const refNowMs = options && isValidEpochMs(options.nowMs) ? options.nowMs : Date.now();
    if (
      (isValidEpochMs(raw.fromCreatedAt) && raw.fromCreatedAt > refNowMs) ||
      (isValidEpochMs(raw.toCreatedAt) && raw.toCreatedAt > refNowMs) ||
      (isValidEpochMs(raw.createdAt) && raw.createdAt > refNowMs) ||
      (isValidEpochMs(raw.updatedAt) && raw.updatedAt > refNowMs) ||
      (raw.stale === true && isValidEpochMs(raw.staleAt) && raw.staleAt > refNowMs)
    ) {
      errors.push('Date future injustifiée détectée dans la capsule.');
    }

    validateStringListField(raw.people, 'people', 50, 120, errors);
    validateStringListField(raw.places, 'places', 50, 120, errors);
    validateStringListField(raw.facts, 'facts', 100, 400, errors);

    if (!Array.isArray(raw.datedMarkers)) {
      errors.push('Le champ « datedMarkers » doit être un tableau.');
    } else if (raw.datedMarkers.length > 50) {
      errors.push('Le champ « datedMarkers » dépasse 50 éléments.');
    } else {
      for (let i = 0; i < raw.datedMarkers.length; i += 1) {
        const mk = raw.datedMarkers[i];
        if (!isPlainObject(mk)) {
          errors.push('Marqueur daté invalide à l’index ' + i + '.');
          break;
        }
        const mkKeys = Object.keys(mk);
        if (mkKeys.length !== 3 || mkKeys.some((k) => !ALLOWED_MARKER_FIELDS.has(k))) {
          errors.push('Structure « datedMarkers » invalide à l’index ' + i + '.');
          break;
        }
        if (
          !isStrictTrimmedId(mk.memoryId, 120) ||
          !isNonEmptyString(mk.date, 40) ||
          !isNonEmptyString(mk.label, 200)
        ) {
          errors.push('Champs « datedMarkers » invalides à l’index ' + i + '.');
          break;
        }
      }
    }

    if (typeof raw.summaryText !== 'string' || raw.summaryText.length > 4000) {
      errors.push('Champ « summaryText » invalide.');
    }

    if (errors.length > 0) {
      return { ok: false, error: errors[0], errors };
    }

    return {
      ok: true,
      capsule: JSON.parse(JSON.stringify(raw)),
    };
  }

  function validateMemoryCapsulesList(list, options = {}) {
    if (!Array.isArray(list)) {
      return {
        ok: false,
        error: 'La liste des capsules mémoire doit être un tableau JSON.',
        index: -1,
      };
    }
    if (list.length > MAX_CAPSULES_COUNT) {
      return {
        ok: false,
        error: 'Le nombre de capsules dépasse la limite autorisée (' + MAX_CAPSULES_COUNT + ').',
        index: MAX_CAPSULES_COUNT,
      };
    }
    const validateOpts =
      options && isValidEpochMs(options.nowMs) ? { nowMs: options.nowMs } : undefined;
    const capsules = [];
    const seenIds = new Set();
    for (let i = 0; i < list.length; i += 1) {
      const res = validateMemoryCapsule(list[i], validateOpts);
      if (!res.ok) {
        return {
          ok: false,
          error: 'Capsule invalide à l’index ' + i + ' : ' + res.error,
          index: i,
        };
      }
      if (seenIds.has(res.capsule.id)) {
        return {
          ok: false,
          error: 'ID de capsule en double à l’index ' + i + ' : « ' + res.capsule.id + ' ».',
          index: i,
        };
      }
      seenIds.add(res.capsule.id);
      capsules.push(res.capsule);
    }
    return { ok: true, capsules };
  }

  function sanitizeMemoryCapsules(raw, options = {}) {
    if (!Array.isArray(raw)) return [];
    const validateOpts =
      options && isValidEpochMs(options.nowMs) ? { nowMs: options.nowMs } : undefined;
    const out = [];
    const seenIds = new Set();
    for (let i = 0; i < raw.length && out.length < MAX_CAPSULES_COUNT; i += 1) {
      const res = validateMemoryCapsule(raw[i], validateOpts);
      if (!res.ok) continue;
      if (seenIds.has(res.capsule.id)) continue;
      seenIds.add(res.capsule.id);
      out.push(res.capsule);
    }
    return out;
  }

  function computeCapsuleSourceSignature(sourceMemories) {
    if (!Array.isArray(sourceMemories) || sourceMemories.length === 0) {
      throw new Error('Impossible de calculer une signature sans souvenir source.');
    }
    const canonicalEntries = sourceMemories
      .map((m) => ({
        id: String(m && m.id !== undefined ? m.id : '').trim(),
        title: String(m && m.title !== undefined ? m.title : ''),
        detail: String(m && m.detail !== undefined ? m.detail : ''),
        source: String(m && m.source !== undefined ? m.source : ''),
        createdAt: Number(m && m.createdAt),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const payload = 'pauline-capsule-sig-v1:' + JSON.stringify(canonicalEntries);
    let h1 = 0x811c9dc5;
    let h2 = 0x050c5d1f;
    for (let i = 0; i < payload.length; i += 1) {
      const code = payload.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (code + Math.imul(i + 1, 0x9e3779b1)) >>> 0;
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return (
      'sig-v1:' +
      (h1 >>> 0).toString(16).padStart(8, '0') +
      (h2 >>> 0).toString(16).padStart(8, '0')
    );
  }

  function hasProtectedOrCriticalMarker(mem) {
    if (!isPlainObject(mem)) return 'invalid_memory';
    if (
      mem.protected === true ||
      mem.pinned === true ||
      mem.locked === true ||
      mem.compactionProtected === true ||
      mem.neverCompact === true ||
      mem.critical === true ||
      mem.importance === 'critical' ||
      mem.priority === 'critical' ||
      mem.category === 'critical' ||
      mem.category === 'protected'
    ) {
      return 'protected_flag';
    }
    const normalized = normalizeForCriticalCheck((mem.title || '') + ' ' + (mem.detail || ''));
    for (let i = 0; i < CRITICAL_TEXT_PATTERNS.length; i += 1) {
      if (CRITICAL_TEXT_PATTERNS[i].test(normalized)) {
        return 'critical_content';
      }
    }
    return null;
  }

  function buildRecentProtectedIdSet(allMemories, recentKeepCount) {
    const protectedIds = new Set();
    if (!Array.isArray(allMemories) || allMemories.length === 0 || recentKeepCount <= 0) {
      return protectedIds;
    }
    for (let i = 0; i < Math.min(recentKeepCount, allMemories.length); i += 1) {
      const m = allMemories[i];
      if (m && isStrictTrimmedId(m.id, 120)) {
        protectedIds.add(m.id);
      }
    }
    const dated = allMemories
      .filter((m) => m && isStrictTrimmedId(m.id, 120) && isValidEpochMs(m.createdAt))
      .slice()
      .sort((a, b) => b.createdAt - a.createdAt);
    for (let i = 0; i < Math.min(recentKeepCount, dated.length); i += 1) {
      protectedIds.add(dated[i].id);
    }
    return protectedIds;
  }

  function classifyMemoryForCompaction(mem, allMemories, options = {}) {
    if (
      !isPlainObject(mem) ||
      !isStrictTrimmedId(mem.id, 120) ||
      !isNonEmptyString(mem.title, 120) ||
      !isNonEmptyString(mem.detail, 1000)
    ) {
      return { eligible: false, reason: 'invalid_memory' };
    }
    if (!isValidEpochMs(mem.createdAt)) {
      return { eligible: false, reason: 'invalid_date' };
    }
    if (mem.source !== 'auto') {
      return { eligible: false, reason: 'manual_source' };
    }
    const protectionReason = hasProtectedOrCriticalMarker(mem);
    if (protectionReason) {
      return { eligible: false, reason: protectionReason };
    }
    if (hasExplicitCalendarDateInText(mem)) {
      return { eligible: false, reason: 'dated_content' };
    }

    const recentKeepCount =
      Number.isInteger(options.recentKeepCount) && options.recentKeepCount >= 0
        ? options.recentKeepCount
        : DEFAULT_RECENT_MEMORIES_KEEP_COUNT;
    const recentIds =
      options._recentProtectedIds instanceof Set
        ? options._recentProtectedIds
        : buildRecentProtectedIdSet(allMemories, recentKeepCount);
    if (recentIds.has(mem.id)) {
      return { eligible: false, reason: 'recent_window' };
    }

    const minAgeMs =
      typeof options.minAgeMs === 'number' && Number.isFinite(options.minAgeMs) && options.minAgeMs >= 0
        ? options.minAgeMs
        : DEFAULT_MIN_MEMORY_AGE_MS;
    const nowMs = isValidEpochMs(options.nowMs) ? options.nowMs : Date.now();
    if (mem.createdAt > nowMs || (minAgeMs > 0 && nowMs - mem.createdAt < minAgeMs)) {
      return { eligible: false, reason: 'too_recent' };
    }

    if (options.excludeAlreadyCapsuled !== false && options._capsuledIds instanceof Set) {
      if (options._capsuledIds.has(mem.id)) {
        return { eligible: false, reason: 'already_capsuled' };
      }
    }

    return { eligible: true, reason: null };
  }

  function filterEligibleMemoriesForCapsules(memories, options = {}) {
    if (!Array.isArray(memories)) {
      return { eligible: [], excluded: [] };
    }
    const recentKeepCount =
      Number.isInteger(options.recentKeepCount) && options.recentKeepCount >= 0
        ? options.recentKeepCount
        : DEFAULT_RECENT_MEMORIES_KEEP_COUNT;
    const recentProtectedIds = buildRecentProtectedIdSet(memories, recentKeepCount);
    const capsuledIds = new Set();
    if (Array.isArray(options.existingCapsules)) {
      for (let i = 0; i < options.existingCapsules.length; i += 1) {
        const cap = options.existingCapsules[i];
        if (!cap || cap.stale === true || !Array.isArray(cap.sourceMemoryIds)) continue;
        for (let j = 0; j < cap.sourceMemoryIds.length; j += 1) {
          if (typeof cap.sourceMemoryIds[j] === 'string') {
            capsuledIds.add(cap.sourceMemoryIds[j].trim());
          }
        }
      }
    }

    const evalOpts = {
      ...options,
      recentKeepCount,
      _recentProtectedIds: recentProtectedIds,
      _capsuledIds: capsuledIds,
    };

    const eligible = [];
    const excluded = [];
    for (let i = 0; i < memories.length; i += 1) {
      const mem = memories[i];
      const check = classifyMemoryForCompaction(mem, memories, evalOpts);
      if (check.eligible) {
        eligible.push(mem);
      } else {
        excluded.push({
          index: i,
          id: mem && typeof mem.id === 'string' ? mem.id : null,
          reason: check.reason,
        });
      }
    }
    return { eligible, excluded };
  }

  function createMemoryCapsule(sourceMemories, options = {}) {
    if (!Array.isArray(sourceMemories) || sourceMemories.length === 0) {
      return {
        ok: false,
        error: 'Au moins un souvenir source valide est requis pour créer une capsule.',
        reason: 'empty_sources',
      };
    }

    const batchSize =
      Number.isInteger(options.batchSize) && options.batchSize >= 1 && options.batchSize <= MAX_CAPSULE_BATCH_SIZE
        ? options.batchSize
        : DEFAULT_CAPSULE_BATCH_SIZE;
    if (sourceMemories.length > batchSize) {
      return {
        ok: false,
        error: 'Le lot dépasse batchSize (' + batchSize + ').',
        reason: 'batch_too_large',
      };
    }

    const allMemories = Array.isArray(options.allMemories) ? options.allMemories : sourceMemories;
    const recentKeepCount =
      Number.isInteger(options.recentKeepCount) && options.recentKeepCount >= 0
        ? options.recentKeepCount
        : Array.isArray(options.allMemories)
          ? DEFAULT_RECENT_MEMORIES_KEEP_COUNT
          : 0;
    const recentProtectedIds = buildRecentProtectedIdSet(allMemories, recentKeepCount);
    const evalOpts = {
      ...options,
      recentKeepCount,
      _recentProtectedIds: recentProtectedIds,
    };

    const seenIds = new Set();
    let fromCreatedAt = Infinity;
    let toCreatedAt = 0;
    const sourceMemoryIds = [];

    for (let i = 0; i < sourceMemories.length; i += 1) {
      const mem = sourceMemories[i];
      const check = classifyMemoryForCompaction(mem, allMemories, evalOpts);
      if (!check.eligible) {
        return {
          ok: false,
          error:
            'Souvenir exclu de la compaction (' +
            check.reason +
            ') : ' +
            (mem && mem.id ? mem.id : '#' + i),
          reason: check.reason,
          rejectedMemoryId: mem && typeof mem.id === 'string' ? mem.id : null,
        };
      }
      const id = mem.id;
      if (seenIds.has(id)) {
        return {
          ok: false,
          error: 'ID de souvenir en double dans le lot : ' + id,
          reason: 'duplicate_source_id',
          rejectedMemoryId: id,
        };
      }
      seenIds.add(id);
      sourceMemoryIds.push(id);
      if (mem.createdAt < fromCreatedAt) fromCreatedAt = mem.createdAt;
      if (mem.createdAt > toCreatedAt) toCreatedAt = mem.createdAt;
    }

    const nowMs = isValidEpochMs(options.nowMs) ? options.nowMs : Date.now();
    const signature = computeCapsuleSourceSignature(sourceMemories);
    if (options.id !== undefined && !isStrictTrimmedId(options.id, 120)) {
      return {
        ok: false,
        error: 'Champ « id » de capsule invalide (espaces périphériques ou format interdit).',
        reason: 'invalid_schema',
      };
    }
    const id =
      options.id !== undefined
        ? options.id
        : 'cap-' + signature.slice(7, 15) + '-' + nowMs;

    const candidate = {
      id,
      schemaVersion: CAPSULE_SCHEMA_VERSION,
      kind: MEMORY_CAPSULE_KIND,
      batchSize,
      sourceMemoryIds,
      sourceSignature: signature,
      stale: false,
      staleReason: null,
      staleAt: null,
      fromCreatedAt,
      toCreatedAt,
      createdAt: nowMs,
      updatedAt: nowMs,
      people: Array.isArray(options.people) ? options.people.slice() : [],
      places: Array.isArray(options.places) ? options.places.slice() : [],
      datedMarkers: Array.isArray(options.datedMarkers) ? options.datedMarkers.slice() : [],
      facts: Array.isArray(options.facts) ? options.facts.slice() : [],
      summaryText: typeof options.summaryText === 'string' ? options.summaryText : '',
    };

    const validated = validateMemoryCapsule(candidate, { nowMs });
    if (!validated.ok) {
      return {
        ok: false,
        error: validated.error,
        reason: 'invalid_schema',
        errors: validated.errors,
      };
    }
    return { ok: true, capsule: validated.capsule };
  }

  function verifyCapsuleSignature(capsule, memories, options = {}) {
    const refNowMs = options && isValidEpochMs(options.nowMs) ? options.nowMs : Date.now();
    const schemaCheck = validateMemoryCapsule(capsule, { nowMs: refNowMs });
    if (!schemaCheck.ok) {
      return {
        valid: false,
        reason: 'invalid_schema',
        error: schemaCheck.error,
        missingIds: [],
        expectedSignature: null,
        actualSignature: null,
      };
    }
    if (schemaCheck.capsule.stale === true) {
      return {
        valid: false,
        reason: schemaCheck.capsule.staleReason || STALE_REASONS.manualInvalidation,
        missingIds: [],
        expectedSignature: null,
        actualSignature: schemaCheck.capsule.sourceSignature,
      };
    }
    if (!Array.isArray(memories)) {
      return {
        valid: false,
        reason: STALE_REASONS.sourceDeleted,
        missingIds: schemaCheck.capsule.sourceMemoryIds.slice(),
        expectedSignature: null,
        actualSignature: schemaCheck.capsule.sourceSignature,
      };
    }

    const byId = new Map();
    for (let i = 0; i < memories.length; i += 1) {
      const m = memories[i];
      if (m && isStrictTrimmedId(m.id, 120)) {
        byId.set(m.id, m);
      }
    }

    const missingIds = [];
    const foundMemories = [];
    for (let i = 0; i < schemaCheck.capsule.sourceMemoryIds.length; i += 1) {
      const id = schemaCheck.capsule.sourceMemoryIds[i];
      const found = byId.get(id);
      if (!found) {
        missingIds.push(id);
      } else {
        foundMemories.push(found);
      }
    }

    if (missingIds.length > 0) {
      return {
        valid: false,
        reason: STALE_REASONS.sourceDeleted,
        missingIds,
        expectedSignature: null,
        actualSignature: schemaCheck.capsule.sourceSignature,
      };
    }

    let expectedFromCreatedAt = Infinity;
    let expectedToCreatedAt = 0;

    for (let i = 0; i < foundMemories.length; i += 1) {
      const fm = foundMemories[i];
      if (
        !isPlainObject(fm) ||
        !isValidEpochMs(fm.createdAt) ||
        fm.source !== 'auto' ||
        hasProtectedOrCriticalMarker(fm) !== null ||
        hasExplicitCalendarDateInText(fm)
      ) {
        return {
          valid: false,
          reason: STALE_REASONS.sourceProtected,
          missingIds: [],
          protectedId: fm && fm.id ? fm.id : null,
          expectedSignature: null,
          actualSignature: schemaCheck.capsule.sourceSignature,
        };
      }
      if (fm.createdAt > refNowMs) {
        return {
          valid: false,
          reason: STALE_REASONS.futureDate,
          error: 'Souvenir source daté dans le futur par rapport à l’horloge de référence.',
          missingIds: [],
          expectedSignature: null,
          actualSignature: schemaCheck.capsule.sourceSignature,
        };
      }
      if (fm.createdAt < expectedFromCreatedAt) expectedFromCreatedAt = fm.createdAt;
      if (fm.createdAt > expectedToCreatedAt) expectedToCreatedAt = fm.createdAt;
    }

    if (
      schemaCheck.capsule.fromCreatedAt !== expectedFromCreatedAt ||
      schemaCheck.capsule.toCreatedAt !== expectedToCreatedAt
    ) {
      return {
        valid: false,
        reason: STALE_REASONS.periodMismatch,
        error: 'La période de la capsule ne correspond pas aux bornes réelles des souvenirs sources.',
        missingIds: [],
        expectedFromCreatedAt,
        expectedToCreatedAt,
        actualFromCreatedAt: schemaCheck.capsule.fromCreatedAt,
        actualToCreatedAt: schemaCheck.capsule.toCreatedAt,
        expectedSignature: null,
        actualSignature: schemaCheck.capsule.sourceSignature,
      };
    }

    const expectedSignature = computeCapsuleSourceSignature(foundMemories);
    if (expectedSignature !== schemaCheck.capsule.sourceSignature) {
      return {
        valid: false,
        reason: STALE_REASONS.sourceModified,
        missingIds: [],
        expectedSignature,
        actualSignature: schemaCheck.capsule.sourceSignature,
      };
    }

    return {
      valid: true,
      reason: 'ok',
      missingIds: [],
      expectedFromCreatedAt,
      expectedToCreatedAt,
      expectedSignature,
      actualSignature: schemaCheck.capsule.sourceSignature,
    };
  }

  function invalidateCapsulesForMemoryChange(capsules, memoryId, changeType = 'edited', nowMsInput) {
    if (!Array.isArray(capsules) || !isStrictTrimmedId(memoryId, 120)) {
      return {
        ok: Array.isArray(capsules),
        capsules: Array.isArray(capsules) ? capsules.slice() : [],
        invalidatedIds: [],
        changed: false,
      };
    }
    const targetId = memoryId;
    const safeNowMs = isValidEpochMs(nowMsInput) ? nowMsInput : Date.now();
    const resolvedReason =
      changeType === 'deleted' || changeType === STALE_REASONS.sourceDeleted
        ? STALE_REASONS.sourceDeleted
        : changeType === 'protected' || changeType === STALE_REASONS.sourceProtected
          ? STALE_REASONS.sourceProtected
          : changeType === 'manual_invalidation' || changeType === STALE_REASONS.manualInvalidation
            ? STALE_REASONS.manualInvalidation
            : STALE_REASONS.sourceModified;

    const validatedList = [];
    for (let i = 0; i < capsules.length; i += 1) {
      const check = validateMemoryCapsule(capsules[i], { nowMs: safeNowMs });
      if (!check.ok) {
        return {
          ok: false,
          capsules: capsules.slice(),
          invalidatedIds: [],
          changed: false,
          error: 'Capsule invalide à l’index ' + i + ' : ' + check.error,
        };
      }
      validatedList.push(check.capsule);
    }

    const invalidatedIds = [];
    let changed = false;
    const nextCapsules = [];

    for (let i = 0; i < validatedList.length; i += 1) {
      const cap = validatedList[i];
      if (cap.sourceMemoryIds.includes(targetId)) {
        if (!cap.stale || cap.staleReason !== resolvedReason) {
          changed = true;
        }
        invalidatedIds.push(cap.id);
        nextCapsules.push({
          ...cap,
          stale: true,
          staleReason: cap.stale && cap.staleReason === STALE_REASONS.sourceDeleted ? cap.staleReason : resolvedReason,
          staleAt: cap.stale && isValidEpochMs(cap.staleAt) ? cap.staleAt : safeNowMs,
          updatedAt: Math.max(cap.updatedAt, safeNowMs),
        });
      } else {
        nextCapsules.push(cap);
      }
    }

    return { ok: true, capsules: nextCapsules, invalidatedIds, changed };
  }

  function reconcileCapsulesWithMemories(capsules, memories, nowMsInput) {
    if (!Array.isArray(capsules)) {
      return { ok: false, capsules: [], invalidatedIds: [], changed: false, error: 'Liste de capsules invalide.' };
    }
    const safeNowMs = isValidEpochMs(nowMsInput) ? nowMsInput : Date.now();
    const validatedList = [];
    for (let i = 0; i < capsules.length; i += 1) {
      const check = validateMemoryCapsule(capsules[i], { nowMs: safeNowMs });
      if (!check.ok) {
        return {
          ok: false,
          capsules: capsules.slice(),
          invalidatedIds: [],
          changed: false,
          error: 'Capsule invalide à l’index ' + i + ' : ' + check.error,
        };
      }
      validatedList.push(check.capsule);
    }

    const nextCapsules = [];
    const invalidatedIds = [];
    let changed = false;

    for (let i = 0; i < validatedList.length; i += 1) {
      const cap = validatedList[i];
      const sigCheck = verifyCapsuleSignature(cap, memories, { nowMs: safeNowMs });
      if (!sigCheck.valid && !cap.stale) {
        changed = true;
        invalidatedIds.push(cap.id);
        nextCapsules.push({
          ...cap,
          stale: true,
          staleReason: sigCheck.reason,
          staleAt: safeNowMs,
          updatedAt: Math.max(cap.updatedAt, safeNowMs),
        });
      } else {
        nextCapsules.push(cap);
      }
    }

    return { ok: true, capsules: nextCapsules, invalidatedIds, changed };
  }

  function readMemoryCapsules(storage, options = {}) {
    const key = isNonEmptyString(options.storageKey, 120)
      ? options.storageKey.trim()
      : MEMORY_CAPSULE_KEY;
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store || typeof store.getItem !== 'function') {
      return {
        ok: false,
        exists: false,
        capsules: [],
        rejectedCount: 0,
        errors: ['Stockage local indisponible pour lire les capsules.'],
        error: 'Stockage local indisponible pour lire les capsules.',
      };
    }

    let raw;
    try {
      raw = store.getItem(key);
    } catch (err) {
      const msg = err && err.message ? err.message : 'Erreur de lecture des capsules.';
      return {
        ok: false,
        exists: false,
        capsules: [],
        rejectedCount: 0,
        errors: [msg],
        error: msg,
      };
    }

    if (raw === null || raw === undefined) {
      return { ok: true, exists: false, capsules: [], rejectedCount: 0, errors: [] };
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const msg = 'Données de capsules corrompues (JSON invalide).';
      return {
        ok: false,
        exists: true,
        capsules: [],
        rejectedCount: 0,
        errors: [msg],
        error: msg,
      };
    }

    if (!Array.isArray(parsed)) {
      const msg = 'La clé des capsules mémoire doit contenir un tableau JSON.';
      return {
        ok: false,
        exists: true,
        capsules: [],
        rejectedCount: 0,
        errors: [msg],
        error: msg,
      };
    }

    const validateOpts =
      options && isValidEpochMs(options.nowMs) ? { nowMs: options.nowMs } : undefined;
    const capsules = [];
    const errors = [];
    const seenIds = new Set();
    for (let i = 0; i < parsed.length; i += 1) {
      const check = validateMemoryCapsule(parsed[i], validateOpts);
      if (!check.ok) {
        errors.push('Capsule #' + i + ' rejetée : ' + check.error);
        continue;
      }
      if (seenIds.has(check.capsule.id)) {
        errors.push('Capsule #' + i + ' rejetée : ID en double (' + check.capsule.id + ').');
        continue;
      }
      seenIds.add(check.capsule.id);
      capsules.push(check.capsule);
    }

    return {
      ok: errors.length === 0,
      exists: true,
      capsules,
      rejectedCount: errors.length,
      errors,
      error: errors.length > 0 ? errors[0] : undefined,
    };
  }

  function writeMemoryCapsules(storage, capsules, options = {}) {
    const key = isNonEmptyString(options.storageKey, 120)
      ? options.storageKey.trim()
      : MEMORY_CAPSULE_KEY;
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store || typeof store.setItem !== 'function' || typeof store.getItem !== 'function') {
      return {
        ok: false,
        isQuotaError: false,
        writtenCount: 0,
        error: 'Stockage local indisponible pour enregistrer les capsules.',
      };
    }

    const validateOpts =
      options && isValidEpochMs(options.nowMs) ? { nowMs: options.nowMs } : undefined;
    const check = validateMemoryCapsulesList(capsules, validateOpts);
    if (!check.ok) {
      return {
        ok: false,
        isQuotaError: false,
        writtenCount: 0,
        error: check.error,
      };
    }

    try {
      const serialized = JSON.stringify(check.capsules);
      store.setItem(key, serialized);
      const verifyRaw = store.getItem(key);
      if (verifyRaw !== serialized) {
        return {
          ok: false,
          isQuotaError: false,
          writtenCount: 0,
          error: 'Vérification échouée après écriture des capsules.',
        };
      }
      return {
        ok: true,
        isQuotaError: false,
        writtenCount: check.capsules.length,
      };
    } catch (err) {
      return {
        ok: false,
        isQuotaError: isQuotaExceededError(err),
        writtenCount: 0,
        error: err && err.message ? err.message : 'Échec d’écriture des capsules.',
      };
    }
  }

  const exported = {
    CAPSULE_SCHEMA_VERSION,
    MEMORY_CAPSULE_KEY,
    MEMORY_CAPSULE_KIND,
    DEFAULT_CAPSULE_BATCH_SIZE,
    MAX_CAPSULE_BATCH_SIZE,
    DEFAULT_RECENT_MEMORIES_KEEP_COUNT,
    DEFAULT_MIN_MEMORY_AGE_MS,
    MAX_CAPSULES_COUNT,
    STALE_REASONS,
    ALLOWED_CAPSULE_FIELDS,
    validateMemoryCapsule,
    validateMemoryCapsulesList,
    sanitizeMemoryCapsules,
    computeCapsuleSourceSignature,
    classifyMemoryForCompaction,
    filterEligibleMemoriesForCapsules,
    createMemoryCapsule,
    verifyCapsuleSignature,
    invalidateCapsulesForMemoryChange,
    reconcileCapsulesWithMemories,
    readMemoryCapsules,
    writeMemoryCapsules,
  };

  if (root && typeof root === 'object') {
    root.PaulineCapsules = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
