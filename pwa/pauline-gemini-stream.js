(() => {
  'use strict';

  const ALLOWED_EMOTIONS = Object.freeze([
    'neutre',
    'tristesse',
    'rire',
    'surprise',
    'tendresse',
    'joie',
    'contrariete',
    'colere',
    'inquietude',
    'amour',
  ]);

  const ALLOWED_EMOTION_SET = new Set(ALLOWED_EMOTIONS);

  const EMOTION_ALIAS_MAP = Object.freeze({
    neutre: 'neutre',
    calme: 'neutre',
    naturelle: 'neutre',
    tristesse: 'tristesse',
    triste: 'tristesse',
    emue: 'tristesse',
    melancolique: 'tristesse',
    peinee: 'tristesse',
    rire: 'rire',
    amusee: 'rire',
    taquine: 'rire',
    moqueuse: 'rire',
    hilarite: 'rire',
    drole: 'rire',
    surprise: 'surprise',
    etonnee: 'surprise',
    ebahie: 'surprise',
    stupetaite: 'surprise',
    stupefaite: 'surprise',
    tendresse: 'tendresse',
    tendre: 'tendresse',
    rassurante: 'tendresse',
    affectueuse: 'tendresse',
    douce: 'tendresse',
    bienveillante: 'tendresse',
    recomfortante: 'tendresse',
    reconfortante: 'tendresse',
    joie: 'joie',
    heureuse: 'joie',
    joyeuse: 'joie',
    contente: 'joie',
    enthousiaste: 'joie',
    ravie: 'joie',
    contrariete: 'contrariete',
    contraree: 'contrariete',
    contrariee: 'contrariete',
    boudeuse: 'contrariete',
    vexee: 'contrariete',
    decue: 'contrariete',
    colere: 'colere',
    enervee: 'colere',
    fachee: 'colere',
    agacee: 'colere',
    furieuse: 'colere',
    irritee: 'colere',
    inquietude: 'inquietude',
    inquiete: 'inquietude',
    soucieuse: 'inquietude',
    preoccupee: 'inquietude',
    stressee: 'inquietude',
    amour: 'amour',
    amoureuse: 'amour',
    passionnee: 'amour',
    complice: 'amour',
  });

  // Seuils alignés avec la Phase 4 (fusion courte <= 26 car.) et le démarrage anticipé prudent
  const PHASE4_SHORT_OPENER_MAX_CHARS = 26;
  const EARLY_FIRST_PHRASE_MIN_CHARS = 30;
  const EARLY_FIRST_PHRASE_MIN_WORDS = 4;
  const EARLY_CLAUSE_MIN_CHARS = 30;
  const EARLY_CLAUSE_MAX_CHARS = 54;
  const EARLY_CLAUSE_MIN_WORDS = 6;
  const SHORT_PREAMBLE_MAX_CHARS = 32;

  const NON_BREAKING_ABBREVIATIONS = new Set([
    'm',
    'mr',
    'mme',
    'mlle',
    'dr',
    'pr',
    'st',
    'ste',
    'mgr',
    'me',
    'etc',
    'ex',
    'cf',
    'env',
    'av',
    'ap',
    'max',
    'min',
    'approx',
    'hab',
    'tel',
    'art',
    'vol',
    'ch',
    'chap',
    'p',
    'pp',
    'fig',
    'no',
    'janv',
    'fevr',
    'avr',
    'juil',
    'sept',
    'oct',
    'nov',
    'dec',
  ]);

  const DOMAIN_SUFFIXES = new Set([
    'fr',
    'com',
    'net',
    'org',
    'io',
    'eu',
    'be',
    'ch',
    'ca',
    'uk',
    'de',
    'es',
    'it',
    'app',
    'dev',
  ]);

  function normalizeEmotionKey(rawEmotion) {
    return String(rawEmotion || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z]/g, '')
      .trim();
  }

  function normalizeEmotion(rawEmotion) {
    const raw = rawEmotion === null || rawEmotion === undefined ? '' : String(rawEmotion);
    const cleaned = normalizeEmotionKey(raw);
    if (cleaned && ALLOWED_EMOTION_SET.has(cleaned)) {
      return { valid: true, emotion: cleaned, raw };
    }
    if (cleaned && Object.prototype.hasOwnProperty.call(EMOTION_ALIAS_MAP, cleaned)) {
      return { valid: true, emotion: EMOTION_ALIAS_MAP[cleaned], raw };
    }
    return { valid: false, emotion: null, raw };
  }

  function createStreamError(code, message, extra = {}) {
    const err = new Error(message);
    err.name = 'GeminiStreamError';
    err.code = code;
    Object.keys(extra).forEach((k) => {
      err[k] = extra[k];
    });
    return err;
  }

  function toUint8ArrayIfBinary(chunk) {
    if (chunk instanceof Uint8Array) return chunk;
    if (chunk instanceof ArrayBuffer) return new Uint8Array(chunk);
    if (ArrayBuffer.isView(chunk)) {
      return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    }
    return null;
  }

  // ---- Couche 1 : Lecteur SSE (LF / CRLF / UTF-8 en mode streaming) ----
  function createSseEventParser(callbacks = {}) {
    const onEvent = typeof callbacks.onEvent === 'function' ? callbacks.onEvent : () => {};
    const onDone = typeof callbacks.onDone === 'function' ? callbacks.onDone : () => {};
    const onError = typeof callbacks.onError === 'function' ? callbacks.onError : () => {};

    const decoder = new TextDecoder('utf-8');
    let textBuffer = '';
    let trailingCr = false;
    let currentEventType = '';
    let currentEventId = null;
    let currentDataLines = [];
    let closed = false;
    let doneSignaled = false;
    let eventCount = 0;

    function dispatchBufferedEvent() {
      if (currentDataLines.length === 0 && !currentEventType && currentEventId === null) {
        return;
      }
      const dataStr = currentDataLines.join('\n');
      const evtType = currentEventType || 'message';
      const evtId = currentEventId;
      currentEventType = '';
      currentEventId = null;
      currentDataLines = [];

      const trimmedData = dataStr.trim();
      if (!trimmedData) {
        return;
      }
      if (trimmedData === '[DONE]') {
        doneSignaled = true;
        onDone();
        return;
      }
      eventCount += 1;
      onEvent({
        event: evtType,
        id: evtId,
        data: dataStr,
      });
    }

    function processLine(line) {
      if (line === '') {
        dispatchBufferedEvent();
        return;
      }
      if (line.charCodeAt(0) === 58 /* ':' */) {
        // Commentaire SSE ignoré
        return;
      }
      const colonIdx = line.indexOf(':');
      let field = line;
      let value = '';
      if (colonIdx !== -1) {
        field = line.slice(0, colonIdx);
        value = line.slice(colonIdx + 1);
        if (value.charCodeAt(0) === 32 /* ' ' */) {
          value = value.slice(1);
        }
      }
      if (field === 'data') {
        currentDataLines.push(value);
      } else if (field === 'event') {
        currentEventType = value;
      } else if (field === 'id' && value.indexOf('\u0000') === -1) {
        currentEventId = value;
      }
    }

    function appendDecodedText(decodedChunk) {
      if (!decodedChunk) return;
      let chunk = decodedChunk;
      if (trailingCr) {
        trailingCr = false;
        if (chunk.charCodeAt(0) === 10 /* '\n' */) {
          chunk = chunk.slice(1);
        }
        // Fin de ligne précédente déjà prête après le '\r'
        textBuffer += '\n';
      }

      if (chunk.length > 0 && chunk.charCodeAt(chunk.length - 1) === 13 /* '\r' */) {
        trailingCr = true;
        chunk = chunk.slice(0, -1);
      }

      const normalized = chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      textBuffer += normalized;

      let nlIdx = textBuffer.indexOf('\n');
      while (nlIdx !== -1) {
        const line = textBuffer.slice(0, nlIdx);
        textBuffer = textBuffer.slice(nlIdx + 1);
        processLine(line);
        if (closed) break;
        nlIdx = textBuffer.indexOf('\n');
      }
    }

    function push(chunk) {
      if (closed || chunk === null || chunk === undefined) return;
      try {
        const binary = toUint8ArrayIfBinary(chunk);
        const text = binary !== null ? decoder.decode(binary, { stream: true }) : String(chunk);
        appendDecodedText(text);
      } catch (err) {
        closed = true;
        onError(
          createStreamError('SSE_DECODE_ERROR', 'Erreur de décodage SSE/UTF-8.', {
            cause: err,
          })
        );
      }
    }

    function finish() {
      if (closed) {
        return { eventCount, doneSignaled };
      }
      closed = true;
      try {
        const flushed = decoder.decode();
        if (flushed) {
          appendDecodedText(flushed);
        }
        if (trailingCr) {
          trailingCr = false;
          textBuffer += '\n';
        }
        if (textBuffer.length > 0) {
          const remaining = textBuffer.split('\n');
          textBuffer = '';
          for (let i = 0; i < remaining.length; i += 1) {
            if (i === remaining.length - 1 && remaining[i] === '') {
              // Déjà traité par fin de ligne
              continue;
            }
            processLine(remaining[i]);
          }
        }
        dispatchBufferedEvent();
      } catch (err) {
        onError(
          createStreamError('SSE_FLUSH_ERROR', 'Erreur lors de la fermeture du flux SSE.', {
            cause: err,
          })
        );
      }
      return { eventCount, doneSignaled };
    }

    return {
      push,
      finish,
      isClosed: () => closed,
      getEventCount: () => eventCount,
    };
  }

  // ---- Couche 2 : Filtrage GenerateContentResponse Gemini ----
  function sanitizeDiagToken(rawValue, maxLen = 64) {
    if (typeof rawValue !== 'string') return null;
    const trimmed = rawValue.trim();
    if (!trimmed || trimmed.length > maxLen) return null;
    if (!/^[A-Za-z0-9_.:/-]+$/.test(trimmed)) return null;
    return trimmed;
  }

  function parseGeminiDurationMs(rawDuration) {
    if (typeof rawDuration === 'number') {
      return Number.isFinite(rawDuration) && rawDuration >= 0 ? Math.round(rawDuration) : null;
    }
    if (typeof rawDuration !== 'string') return null;
    const trimmed = rawDuration.trim();
    if (!trimmed) return null;
    const msMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
    if (msMatch) {
      const val = Number(msMatch[1]);
      return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
    }
    const secMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*s$/i);
    if (secMatch) {
      const val = Number(secMatch[1]);
      return Number.isFinite(val) && val >= 0 ? Math.round(val * 1000) : null;
    }
    return null;
  }

  function parseRetryAfterHeaderMs(rawHeader, nowMs = Date.now()) {
    if (typeof rawHeader !== 'string') return null;
    const trimmed = rawHeader.trim();
    if (!trimmed) return null;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const sec = Number(trimmed);
      return Number.isFinite(sec) && sec >= 0 ? Math.round(sec * 1000) : null;
    }
    const targetMs = Date.parse(trimmed);
    if (!Number.isFinite(targetMs)) return null;
    const delta = Math.round(targetMs - nowMs);
    return delta > 0 ? delta : null;
  }

  function isDailyQuotaText(rawText) {
    if (typeof rawText !== 'string' || !rawText) return false;
    return /per[_\s-]?day|perday|requestsperday|tokensperday|daily[_\s-]?limit|\bdaily\b|\brpd\b|quota\s*journalier/i.test(
      rawText
    );
  }

  function extractGeminiErrorMetadata(rawErrorOrPayload, options = {}) {
    const errObj =
      rawErrorOrPayload &&
      typeof rawErrorOrPayload === 'object' &&
      rawErrorOrPayload.error &&
      typeof rawErrorOrPayload.error === 'object'
        ? rawErrorOrPayload.error
        : rawErrorOrPayload && typeof rawErrorOrPayload === 'object'
          ? rawErrorOrPayload
          : null;

    const optionHttpStatus =
      typeof options.httpStatus === 'number' && Number.isFinite(options.httpStatus)
        ? options.httpStatus
        : null;
    const errCodeNum =
      errObj && typeof errObj.code === 'number' && Number.isFinite(errObj.code)
        ? errObj.code
        : null;
    const httpStatus = errCodeNum !== null ? errCodeNum : optionHttpStatus;

    const apiStatus =
      errObj && typeof errObj.status === 'string' && errObj.status.trim()
        ? sanitizeDiagToken(errObj.status.trim(), 64) || errObj.status.trim()
        : null;

    const hasRawCode =
      errObj && errObj.code !== undefined && errObj.code !== null && errObj.code !== '';
    const apiCode = hasRawCode
      ? errObj.code
      : apiStatus || (options.fallbackApiCodeToHttpStatus ? httpStatus : null);

    let retryDelayMs = null;
    let errorReason = null;
    let quotaMetric = null;
    let quotaId = null;
    let isDailyQuota = false;

    if (errObj && typeof errObj.message === 'string' && isDailyQuotaText(errObj.message)) {
      isDailyQuota = true;
    }

    const details = errObj && Array.isArray(errObj.details) ? errObj.details : [];
    for (let i = 0; i < details.length; i += 1) {
      const detail = details[i];
      if (!detail || typeof detail !== 'object') continue;
      const typeStr = typeof detail['@type'] === 'string' ? detail['@type'] : '';

      if (typeStr.includes('RetryInfo') || detail.retryDelay !== undefined) {
        const parsedDelay = parseGeminiDurationMs(detail.retryDelay);
        if (parsedDelay !== null && retryDelayMs === null) {
          retryDelayMs = parsedDelay;
        }
      }

      if (typeStr.includes('ErrorInfo')) {
        if (!errorReason && typeof detail.reason === 'string') {
          errorReason = sanitizeDiagToken(detail.reason, 64);
          if (isDailyQuotaText(detail.reason)) isDailyQuota = true;
        }
        if (detail.metadata && typeof detail.metadata === 'object') {
          const meta = detail.metadata;
          if (!quotaMetric) {
            quotaMetric = sanitizeDiagToken(meta.quota_metric || meta.quotaMetric, 128);
          }
          if (!quotaId) {
            quotaId = sanitizeDiagToken(meta.quota_id || meta.quotaId, 128);
          }
          const metaKeys = Object.keys(meta);
          for (let k = 0; k < metaKeys.length; k += 1) {
            const val = meta[metaKeys[k]];
            if (typeof val === 'string' && isDailyQuotaText(val)) {
              isDailyQuota = true;
            }
          }
        }
      }

      if (typeStr.includes('QuotaFailure') && Array.isArray(detail.violations)) {
        for (let v = 0; v < detail.violations.length; v += 1) {
          const viol = detail.violations[v];
          if (!viol || typeof viol !== 'object') continue;
          if (!quotaId) {
            quotaId = sanitizeDiagToken(viol.quotaId || viol.quota_id, 128);
          }
          if (!quotaMetric) {
            quotaMetric = sanitizeDiagToken(viol.quotaMetric || viol.quota_metric, 128);
          }
          if (
            isDailyQuotaText(viol.subject) ||
            isDailyQuotaText(viol.description) ||
            isDailyQuotaText(viol.quotaId) ||
            isDailyQuotaText(viol.quota_id) ||
            isDailyQuotaText(viol.quotaMetric) ||
            isDailyQuotaText(viol.quota_metric)
          ) {
            isDailyQuota = true;
          }
          if (viol.quotaDimensions && typeof viol.quotaDimensions === 'object') {
            const dimVals = Object.values(viol.quotaDimensions);
            for (let dIdx = 0; dIdx < dimVals.length; dIdx += 1) {
              if (typeof dimVals[dIdx] === 'string' && isDailyQuotaText(dimVals[dIdx])) {
                isDailyQuota = true;
              }
            }
          }
        }
      }
    }

    if (retryDelayMs === null && options.retryAfterHeader) {
      retryDelayMs = parseRetryAfterHeaderMs(options.retryAfterHeader, options.nowMs);
    }

    return {
      httpStatus,
      apiStatus,
      apiCode,
      retryDelayMs,
      errorReason,
      quotaMetric,
      quotaId,
      isDailyQuota,
    };
  }

  function normalizeUsageMetadata(rawUsage) {
    if (!rawUsage || typeof rawUsage !== 'object') return null;
    return {
      promptTokenCount: Number.isFinite(rawUsage.promptTokenCount)
        ? rawUsage.promptTokenCount
        : null,
      candidatesTokenCount: Number.isFinite(rawUsage.candidatesTokenCount)
        ? rawUsage.candidatesTokenCount
        : null,
      totalTokenCount: Number.isFinite(rawUsage.totalTokenCount) ? rawUsage.totalTokenCount : null,
      thoughtsTokenCount: Number.isFinite(rawUsage.thoughtsTokenCount)
        ? rawUsage.thoughtsTokenCount
        : null,
    };
  }

  function collectSafetyMetadata(payload, candidate, blockReason, finishReason) {
    const ratingsMap = new Map();
    const ingestList = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item || typeof item !== 'object') continue;
        const category = sanitizeDiagToken(item.category, 64);
        if (!category) continue;
        const probability = sanitizeDiagToken(item.probability, 32);
        const blocked = typeof item.blocked === 'boolean' ? item.blocked : null;
        ratingsMap.set(category, { category, probability, blocked });
      }
    };
    if (payload && payload.promptFeedback && typeof payload.promptFeedback === 'object') {
      ingestList(payload.promptFeedback.safetyRatings);
    }
    if (candidate && typeof candidate === 'object') {
      ingestList(candidate.safetyRatings);
    }
    const safetyRatings = Array.from(ratingsMap.values());
    const safetyCategories = safetyRatings.map((r) => r.category);
    const safetyBlockedCategories = safetyRatings
      .filter((r) => r.blocked === true)
      .map((r) => r.category);
    const safetyBlocked = Boolean(
      blockReason || finishReason === 'SAFETY' || safetyBlockedCategories.length > 0
    );
    return {
      safetyRatings,
      safetyCategories,
      safetyBlockedCategories,
      safetyBlocked,
    };
  }

  function extractGeminiSsePayload(rawJsonOrObj) {
    let payload = rawJsonOrObj;
    if (typeof rawJsonOrObj === 'string') {
      try {
        payload = JSON.parse(rawJsonOrObj);
      } catch (err) {
        return {
          ok: false,
          error: createStreamError('SSE_JSON_PARSE_ERROR', 'Événement SSE JSON invalide.', {
            cause: err,
          }),
          text: '',
          thoughtPartsIgnored: 0,
          finishReason: null,
          usageMetadata: null,
          safetyRatings: [],
          safetyCategories: [],
          safetyBlockedCategories: [],
          safetyBlocked: false,
        };
      }
    }

    if (!payload || typeof payload !== 'object') {
      return {
        ok: false,
        error: createStreamError('SSE_INVALID_PAYLOAD', 'Payload SSE Gemini vide ou non objet.'),
        text: '',
        thoughtPartsIgnored: 0,
        finishReason: null,
        usageMetadata: null,
        safetyRatings: [],
        safetyCategories: [],
        safetyBlockedCategories: [],
        safetyBlocked: false,
      };
    }

    const usageMetadata = normalizeUsageMetadata(payload.usageMetadata);

    if (payload.error && typeof payload.error === 'object') {
      const errMeta = extractGeminiErrorMetadata(payload.error);
      const msg = payload.error.message || 'Erreur inline reçue dans le flux Gemini.';
      const safetyMeta = collectSafetyMetadata(payload, null, null, null);
      return {
        ok: false,
        error: createStreamError('GEMINI_INLINE_ERROR', String(msg), {
          httpStatus: errMeta.httpStatus,
          apiStatus: errMeta.apiStatus,
          apiCode: errMeta.apiCode,
          retryDelayMs: errMeta.retryDelayMs,
          errorReason: errMeta.errorReason,
          quotaMetric: errMeta.quotaMetric,
          quotaId: errMeta.quotaId,
          isDailyQuota: errMeta.isDailyQuota,
        }),
        text: '',
        thoughtPartsIgnored: 0,
        finishReason: null,
        usageMetadata,
        ...safetyMeta,
      };
    }

    const blockReason =
      payload.promptFeedback && payload.promptFeedback.blockReason
        ? String(payload.promptFeedback.blockReason)
        : null;
    if (blockReason) {
      const safetyMeta = collectSafetyMetadata(payload, null, blockReason, null);
      return {
        ok: false,
        error: createStreamError(
          'GEMINI_BLOCKED',
          'Réponse bloquée par le filtre Gemini (' + blockReason + ').',
          {
            finishReason: blockReason,
            ...safetyMeta,
          }
        ),
        text: '',
        thoughtPartsIgnored: 0,
        finishReason: blockReason,
        usageMetadata,
        ...safetyMeta,
      };
    }

    const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
    const candidate = candidates[0] || null;
    const finishReason =
      candidate && typeof candidate.finishReason === 'string' && candidate.finishReason
        ? candidate.finishReason
        : null;
    const safetyMeta = collectSafetyMetadata(payload, candidate, null, finishReason);

    let text = '';
    let thoughtPartsIgnored = 0;
    const parts =
      candidate && candidate.content && Array.isArray(candidate.content.parts)
        ? candidate.content.parts
        : [];

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (!part || typeof part !== 'object') continue;
      if (part.thought === true) {
        thoughtPartsIgnored += 1;
        continue;
      }
      if (typeof part.text === 'string' && part.text.length > 0) {
        text += part.text;
      }
    }

    if (finishReason && finishReason !== 'STOP') {
      return {
        ok: false,
        error: createStreamError(
          'GEMINI_FINISH_REASON',
          'Génération Gemini interrompue (' + finishReason + ').',
          {
            finishReason,
            ...safetyMeta,
          }
        ),
        text,
        thoughtPartsIgnored,
        finishReason,
        usageMetadata,
        ...safetyMeta,
      };
    }

    return {
      ok: true,
      error: null,
      text,
      thoughtPartsIgnored,
      finishReason,
      usageMetadata,
      ...safetyMeta,
    };
  }

  // ---- Couche 3 : Automate d'états JSON incrémental ----
  function isJsonWhitespace(ch) {
    return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
  }

  function isToleratedOuterWhitespace(ch) {
    if (isJsonWhitespace(ch)) return true;
    const code = ch.charCodeAt(0);
    return (
      code === 0xfeff ||
      code === 0x00a0 ||
      code === 0x1680 ||
      (code >= 0x2000 && code <= 0x200a) ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0x202f ||
      code === 0x205f ||
      code === 0x3000
    );
  }

  function isHexDigit(ch) {
    const code = ch.charCodeAt(0);
    return (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 70) ||
      (code >= 97 && code <= 102)
    );
  }

  function createIncrementalJsonReplyParser() {
    let rawBuffer = '';
    let jsonBuffer = '';
    let state = 'ROOT_WAIT_OPEN';
    let invalidReason = null;
    let finished = false;
    let jsonValid = false;
    let parsedObject = null;
    let rootOpened = false;
    let rootClosed = false;
    let hasOpenMarkdownFence = false;
    let openFenceTicks = 0;
    let openFenceLang = '';
    let closeFenceTicks = 0;
    let preambleBuffer = '';

    // Contexte clé / valeur au niveau racine
    let currentKey = '';
    let emotionRaw = null;
    let emotionComplete = false;
    let emotionValid = false;
    let emotionValue = null;
    let replyDecodedBuffer = '';
    let replySeen = false;
    let replyComplete = false;

    // Contexte lecture de chaîne JSON (partagé entre clé, valeur cible, valeur ignorée)
    let strTarget = 'KEY'; // 'KEY' | 'EMOTION' | 'REPLY' | 'SKIP_VALUE' | 'SKIP_COMPOUND'
    let strReturnState = 'OBJ_AFTER_KEY';
    let strBuffer = '';
    let strEscape = false;
    let strUnicodeHex = null;
    let pendingHighSurrogate = null;

    // Contexte saut d'objet/tableau/primitive sur clé inconnue
    let skipStack = [];

    function fail(reason) {
      if (state === 'INVALID') return;
      state = 'INVALID';
      invalidReason = reason;
      jsonValid = false;
    }

    function emitDecodedCharToTarget(ch) {
      if (strTarget === 'KEY') {
        strBuffer += ch;
      } else if (strTarget === 'EMOTION') {
        if (emotionRaw === null) emotionRaw = '';
        emotionRaw += ch;
      } else if (strTarget === 'REPLY') {
        replyDecodedBuffer += ch;
      }
      // SKIP_VALUE / SKIP_COMPOUND : aucune accumulation requise
    }

    function flushPendingSurrogate() {
      if (pendingHighSurrogate !== null) {
        emitDecodedCharToTarget(String.fromCharCode(pendingHighSurrogate));
        pendingHighSurrogate = null;
      }
    }

    function appendCodeUnitToTarget(codeUnit) {
      if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
        flushPendingSurrogate();
        pendingHighSurrogate = codeUnit;
        return;
      }
      if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
        if (pendingHighSurrogate !== null) {
          const cp = ((pendingHighSurrogate - 0xd800) << 10) + (codeUnit - 0xdc00) + 0x10000;
          pendingHighSurrogate = null;
          emitDecodedCharToTarget(String.fromCodePoint(cp));
          return;
        }
        emitDecodedCharToTarget(String.fromCharCode(codeUnit));
        return;
      }
      flushPendingSurrogate();
      emitDecodedCharToTarget(String.fromCharCode(codeUnit));
    }

    function beginString(target, returnState) {
      strTarget = target;
      strReturnState = returnState;
      strBuffer = '';
      strEscape = false;
      strUnicodeHex = null;
      pendingHighSurrogate = null;
      if (target === 'EMOTION' && emotionRaw === null) {
        emotionRaw = '';
      }
      if (target === 'REPLY') {
        replySeen = true;
      }
      state = 'IN_STRING';
    }

    function finishString() {
      flushPendingSurrogate();
      if (strTarget === 'KEY') {
        currentKey = strBuffer;
        strBuffer = '';
      } else if (strTarget === 'EMOTION') {
        emotionComplete = true;
        const norm = normalizeEmotion(emotionRaw);
        emotionValid = norm.valid;
        emotionValue = norm.valid ? norm.emotion : null;
      } else if (strTarget === 'REPLY') {
        replyComplete = true;
      }
      state = strReturnState;
    }

    function stepStringChar(ch) {
      if (strUnicodeHex !== null) {
        if (!isHexDigit(ch)) {
          fail('Séquence Unicode \\uXXXX invalide.');
          return;
        }
        strUnicodeHex += ch;
        if (strUnicodeHex.length === 4) {
          const cu = parseInt(strUnicodeHex, 16);
          strUnicodeHex = null;
          appendCodeUnitToTarget(cu);
        }
        return;
      }

      if (strEscape) {
        strEscape = false;
        switch (ch) {
          case '"':
            flushPendingSurrogate();
            emitDecodedCharToTarget('"');
            return;
          case '\\':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\\');
            return;
          case '/':
            flushPendingSurrogate();
            emitDecodedCharToTarget('/');
            return;
          case 'b':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\b');
            return;
          case 'f':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\f');
            return;
          case 'n':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\n');
            return;
          case 'r':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\r');
            return;
          case 't':
            flushPendingSurrogate();
            emitDecodedCharToTarget('\t');
            return;
          case 'u':
            strUnicodeHex = '';
            return;
          default:
            fail('Séquence d’échappement JSON invalide: \\' + ch);
            return;
        }
      }

      if (ch === '\\') {
        strEscape = true;
        return;
      }
      if (ch === '"') {
        finishString();
        return;
      }
      if (ch.charCodeAt(0) < 0x20) {
        fail('Caractère de contrôle non échappé dans une chaîne JSON.');
        return;
      }

      const cu = ch.charCodeAt(0);
      if (cu >= 0xd800 && cu <= 0xdfff) {
        appendCodeUnitToTarget(cu);
      } else {
        flushPendingSurrogate();
        emitDecodedCharToTarget(ch);
      }
    }

    function stepSkipCompound(ch) {
      if (isJsonWhitespace(ch)) return;
      if (ch === '"') {
        beginString('SKIP_COMPOUND', 'SKIP_COMPOUND');
        return;
      }
      if (ch === '{' || ch === '[') {
        skipStack.push(ch === '{' ? '}' : ']');
        return;
      }
      if (ch === '}' || ch === ']') {
        const expected = skipStack.pop();
        if (ch !== expected) {
          fail('Délimiteur de fermeture JSON inattendu: ' + ch);
          return;
        }
        if (skipStack.length === 0) {
          state = 'OBJ_AFTER_VALUE';
        }
      }
    }

    function enterRootObjectOpen() {
      rootOpened = true;
      state = 'OBJ_EXPECT_KEY_OR_END';
    }

    function stepChar(ch) {
      if (state === 'INVALID') return;

      if (state === 'IN_STRING') {
        stepStringChar(ch);
        return;
      }

      if (state === 'SKIP_COMPOUND') {
        stepSkipCompound(ch);
        return;
      }

      if (state === 'SKIP_PRIMITIVE') {
        if (isJsonWhitespace(ch) || ch === ',' || ch === '}') {
          state = 'OBJ_AFTER_VALUE';
          // Réévaluer le délimiteur dans OBJ_AFTER_VALUE
          stepChar(ch);
          return;
        }
        return;
      }

      if (state === 'ROOT_WAIT_OPEN') {
        if (isToleratedOuterWhitespace(ch)) {
          return;
        }
        if (ch === '{') {
          enterRootObjectOpen();
        } else if (ch === '[') {
          fail('Un tableau JSON n\'est pas accepté : un objet JSON commençant par "{" est attendu.');
        } else if (ch === '"') {
          fail('Une chaîne JSON doublement encodée n\'est pas acceptée : un objet JSON commençant par "{" est attendu.');
        } else if (ch === '`') {
          openFenceTicks = 1;
          openFenceLang = '';
          state = 'OPEN_FENCE_TICKS';
        } else {
          preambleBuffer = ch;
          if (preambleBuffer.length > SHORT_PREAMBLE_MAX_CHARS) {
            fail('Le flux JSON doit commencer par "{".');
            return;
          }
          state = 'SHORT_PREAMBLE';
        }
        return;
      }

      if (state === 'OPEN_FENCE_TICKS') {
        if (ch === '`') {
          openFenceTicks += 1;
          if (openFenceTicks === 3) {
            hasOpenMarkdownFence = true;
            state = 'OPEN_FENCE_LANG';
          }
        } else {
          fail('Clôture Markdown initiale invalide avant "{".');
        }
        return;
      }

      if (state === 'OPEN_FENCE_LANG') {
        if (ch === '{') {
          const langLower = openFenceLang.toLowerCase();
          if (langLower === '' || langLower === 'json') {
            enterRootObjectOpen();
          } else {
            fail('Clôture Markdown initiale invalide avant "{".');
          }
          return;
        }
        if (isToleratedOuterWhitespace(ch)) {
          const langLower = openFenceLang.toLowerCase();
          if (langLower === '' || langLower === 'json') {
            state = 'AFTER_OPEN_FENCE_WS';
          } else {
            fail('Clôture Markdown initiale invalide avant "{".');
          }
          return;
        }
        openFenceLang += ch;
        if (openFenceLang.length > 4 || !'json'.startsWith(openFenceLang.toLowerCase())) {
          fail('Clôture Markdown initiale invalide avant "{".');
        }
        return;
      }

      if (state === 'AFTER_OPEN_FENCE_WS') {
        if (isToleratedOuterWhitespace(ch)) {
          return;
        }
        if (ch === '{') {
          enterRootObjectOpen();
        } else if (ch === '[') {
          fail('Un tableau JSON n\'est pas accepté : un objet JSON commençant par "{" est attendu.');
        } else if (ch === '"') {
          fail('Une chaîne JSON doublement encodée n\'est pas acceptée : un objet JSON commençant par "{" est attendu.');
        } else {
          fail('Le flux JSON doit commencer par "{".');
        }
        return;
      }

      if (state === 'SHORT_PREAMBLE') {
        if (ch === '{') {
          enterRootObjectOpen();
          return;
        }
        if (ch === '[' || ch === '"' || ch === '`') {
          fail('Le flux JSON doit commencer par "{".');
          return;
        }
        preambleBuffer += ch;
        if (preambleBuffer.length > SHORT_PREAMBLE_MAX_CHARS) {
          fail('Le flux JSON doit commencer par "{".');
        }
        return;
      }

      if (state === 'ROOT_DONE') {
        if (isToleratedOuterWhitespace(ch)) {
          return;
        }
        if (ch === '`' && hasOpenMarkdownFence) {
          closeFenceTicks = 1;
          state = 'CLOSE_FENCE_TICKS';
          return;
        }
        fail('Contenu inattendu après la fermeture du JSON racine.');
        return;
      }

      if (state === 'CLOSE_FENCE_TICKS') {
        if (ch === '`') {
          closeFenceTicks += 1;
          if (closeFenceTicks === 3) {
            state = 'AFTER_CLOSE_FENCE';
          } else if (closeFenceTicks > 3) {
            fail('Contenu inattendu après la fermeture du JSON racine.');
          }
          return;
        }
        fail('Contenu inattendu après la fermeture du JSON racine.');
        return;
      }

      if (state === 'AFTER_CLOSE_FENCE') {
        if (isToleratedOuterWhitespace(ch)) {
          return;
        }
        fail('Contenu inattendu après la fermeture du JSON racine.');
        return;
      }

      if (isJsonWhitespace(ch)) {
        return;
      }

      switch (state) {
        case 'OBJ_EXPECT_KEY_OR_END':
          if (ch === '}') {
            rootClosed = true;
            state = 'ROOT_DONE';
          } else if (ch === '"') {
            beginString('KEY', 'OBJ_AFTER_KEY');
          } else {
            fail('Clé JSON attendue.');
          }
          return;

        case 'OBJ_EXPECT_KEY':
          if (ch === '"') {
            beginString('KEY', 'OBJ_AFTER_KEY');
          } else {
            fail('Clé JSON attendue après virgule.');
          }
          return;

        case 'OBJ_AFTER_KEY':
          if (ch === ':') {
            state = 'OBJ_EXPECT_VALUE';
          } else {
            fail('":" attendu après la clé JSON.');
          }
          return;

        case 'OBJ_EXPECT_VALUE':
          if (ch === '"') {
            if (currentKey === 'emotion') {
              beginString('EMOTION', 'OBJ_AFTER_VALUE');
            } else if (currentKey === 'reply') {
              beginString('REPLY', 'OBJ_AFTER_VALUE');
            } else {
              beginString('SKIP_VALUE', 'OBJ_AFTER_VALUE');
            }
          } else if (ch === '{' || ch === '[') {
            skipStack = [ch === '{' ? '}' : ']'];
            state = 'SKIP_COMPOUND';
          } else if (
            ch === 't' ||
            ch === 'f' ||
            ch === 'n' ||
            ch === '-' ||
            (ch >= '0' && ch <= '9')
          ) {
            state = 'SKIP_PRIMITIVE';
          } else {
            fail('Valeur JSON invalide pour la clé "' + currentKey + '".');
          }
          return;

        case 'OBJ_AFTER_VALUE':
          if (ch === ',') {
            state = 'OBJ_EXPECT_KEY';
          } else if (ch === '}') {
            rootClosed = true;
            state = 'ROOT_DONE';
          } else {
            fail('"," ou "}" attendu après une valeur JSON.');
          }
          return;

        default:
          fail('État interne JSON inconnu.');
      }
    }

    function push(fragment) {
      if (fragment === null || fragment === undefined || finished) {
        return getState();
      }
      const str = String(fragment);
      if (!str) return getState();
      rawBuffer += str;
      for (let i = 0; i < str.length; i += 1) {
        if (state === 'INVALID') break;
        const ch = str[i];
        const wasInRootJson = rootOpened && !rootClosed;
        stepChar(ch);
        if (state !== 'INVALID') {
          if (!wasInRootJson && rootOpened && !rootClosed) {
            jsonBuffer += ch;
          } else if (wasInRootJson) {
            jsonBuffer += ch;
          }
        }
      }
      return getState();
    }

    function finish() {
      if (finished) return getState();
      finished = true;

      if (state === 'INVALID') {
        jsonValid = false;
        return getState();
      }

      if (!rootOpened) {
        fail('Le flux JSON doit commencer par "{".');
        return getState();
      }

      if (!rootClosed) {
        fail('JSON tronqué ou incomplet en fin de flux.');
        return getState();
      }

      if (state === 'CLOSE_FENCE_TICKS') {
        fail('Clôture Markdown finale invalide après le JSON.');
        return getState();
      }

      if (state !== 'ROOT_DONE' && state !== 'AFTER_CLOSE_FENCE') {
        fail('Contenu inattendu après la fermeture du JSON racine.');
        return getState();
      }

      try {
        const parsed = JSON.parse(jsonBuffer);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          fail('Le JSON final doit être un objet.');
          return getState();
        }
        parsedObject = parsed;

        if (typeof parsed.emotion === 'string') {
          emotionRaw = parsed.emotion;
          emotionComplete = true;
          const norm = normalizeEmotion(parsed.emotion);
          emotionValid = norm.valid;
          emotionValue = norm.valid ? norm.emotion : null;
        } else {
          emotionComplete = Object.prototype.hasOwnProperty.call(parsed, 'emotion');
          emotionValid = false;
          emotionValue = null;
        }

        if (typeof parsed.reply === 'string') {
          replyDecodedBuffer = parsed.reply;
          replySeen = true;
          replyComplete = true;
          jsonValid = true;
        } else {
          fail('Le champ obligatoire "reply" est absent ou non textuel.');
        }
      } catch (err) {
        fail('Validation JSON.parse() échouée: ' + (err && err.message ? err.message : 'invalide'));
      }

      return getState();
    }

    function getState() {
      const jsonComplete = rootClosed && state !== 'INVALID' && state !== 'CLOSE_FENCE_TICKS';
      const jsonInvalid = state === 'INVALID';
      return {
        rawLength: rawBuffer.length,
        state,
        emotionRaw,
        emotionValue,
        emotionComplete,
        emotionValid,
        replyDecodedBuffer,
        replySeen,
        replyComplete,
        jsonComplete,
        jsonValid,
        jsonInvalid,
        error: invalidReason,
        jsonText: jsonValid ? jsonBuffer : null,
        parsedObject,
      };
    }

    return {
      push,
      finish,
      getState,
    };
  }

  function parseStrictGeminiJsonReply(rawText) {
    const raw = rawText === null || rawText === undefined ? '' : String(rawText);
    if (!raw.trim()) {
      return {
        ok: false,
        errorCode: 'EMPTY_REPLY',
        error: "Pauline n'a pas pu formuler de réponse pour le moment.",
        reply: '',
        emotion: 'neutre',
        emotionRaw: null,
        emotionValid: false,
        jsonText: null,
        parsedObject: null,
      };
    }
    const parser = createIncrementalJsonReplyParser();
    parser.push(raw);
    const st = parser.finish();
    if (st.jsonInvalid || !st.jsonValid) {
      const isTrunc = Boolean(st.error && /tronqué|incomplet/i.test(st.error));
      return {
        ok: false,
        errorCode: isTrunc ? 'TRUNCATED_JSON' : 'INVALID_JSON',
        error: st.error || 'Réponse Gemini REST JSON invalide ou incomplète.',
        reply: '',
        emotion: 'neutre',
        emotionRaw: st.emotionRaw,
        emotionValid: false,
        jsonText: null,
        parsedObject: null,
      };
    }
    const cleanReply = String(st.replyDecodedBuffer || '').trim();
    if (!cleanReply) {
      return {
        ok: false,
        errorCode: 'EMPTY_REPLY',
        error: "Pauline n'a pas pu formuler de réponse pour le moment.",
        reply: '',
        emotion: st.emotionValue || 'neutre',
        emotionRaw: st.emotionRaw,
        emotionValid: st.emotionValid,
        jsonText: st.jsonText,
        parsedObject: st.parsedObject,
      };
    }
    return {
      ok: true,
      errorCode: null,
      error: null,
      reply: cleanReply,
      emotion: st.emotionValue || 'neutre',
      emotionRaw: st.emotionRaw,
      emotionValid: st.emotionValid,
      jsonText: st.jsonText,
      parsedObject: st.parsedObject,
    };
  }

  // ---- Couche 4 : Détection sûre de la première phrase pour Piper ----
  function countWords(text) {
    const clean = String(text || '').trim();
    if (!clean) return 0;
    const matches = clean.match(/[\p{L}\p{N}]+/gu);
    return matches ? matches.length : 0;
  }

  function isNonBreakingDotAt(text, dotIndex) {
    // 1. Nombre décimal ou point suivi immédiatement d'un chiffre (ex: 14.5 ou 14. encore suivi de 5)
    const prevChar = dotIndex > 0 ? text[dotIndex - 1] : '';
    const nextChar = dotIndex + 1 < text.length ? text[dotIndex + 1] : '';
    if (/\d/.test(prevChar) && /\d/.test(nextChar)) {
      return true;
    }

    // 2. Points de suspension "..." non terminés ou en cours
    if (nextChar === '.' || prevChar === '.') {
      // Vérifie s'il s'agit du dernier point de "..."
      if (nextChar === '.') {
        return true;
      }
    }

    // 3. Nom de domaine / URL (ex: pauline.fr, www.example.com)
    if (/[a-zA-Z]/.test(prevChar) && /[a-zA-Z]/.test(nextChar)) {
      return true;
    }

    // Extraire le mot immédiatement avant le point
    const before = text.slice(0, dotIndex);
    const wordMatch = before.match(/([\p{L}\p{N}-]+)$/u);
    if (wordMatch) {
      const token = wordMatch[1];
      const normToken = token
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      // Abréviation connue (M., Mme., Dr., etc., fig., ...)
      if (NON_BREAKING_ABBREVIATIONS.has(normToken)) {
        return true;
      }

      // Domaine suivi d'un espace (ex: "... sur pauline.fr demain")
      const domainMatch = before.match(/[a-z0-9-]+\.([a-z]{2,5})$/i);
      if (domainMatch && DOMAIN_SUFFIXES.has(domainMatch[1].toLowerCase())) {
        return true;
      }

      // Initiale simple en majuscule (ex: "J. Dupont" ou "A. B.")
      if (token.length === 1 && /^\p{Lu}$/u.test(token)) {
        return true;
      }
    }

    return false;
  }

  function findSentenceEndIndices(text, isFinalText) {
    const indices = [];
    const len = text.length;
    let i = 0;

    while (i < len) {
      const ch = text[i];
      if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
        // Consommer ponctuations groupées (ex: "...", "?!", "!!")
        let endPunct = i;
        while (
          endPunct + 1 < len &&
          (text[endPunct + 1] === '.' ||
            text[endPunct + 1] === '!' ||
            text[endPunct + 1] === '?' ||
            text[endPunct + 1] === '…')
        ) {
          endPunct += 1;
        }

        const isEllipsis =
          ch === '…' || (endPunct - i >= 2 && text.slice(i, endPunct + 1) === '...');
        const isSingleDot = ch === '.' && endPunct === i;

        if (isSingleDot && isNonBreakingDotAt(text, i)) {
          i = endPunct + 1;
          continue;
        }

        // Accepter fermants typographiques optionnels après ponctuation (guillemets, parenthèses)
        let afterPunct = endPunct + 1;
        while (
          afterPunct < len &&
          (text[afterPunct] === '»' ||
            text[afterPunct] === '"' ||
            text[afterPunct] === '”' ||
            text[afterPunct] === ')' ||
            text[afterPunct] === ']')
        ) {
          afterPunct += 1;
        }

        const atExactEnd = afterPunct === len;
        const followedBySpace = !atExactEnd && /\s/.test(text[afterPunct]);

        if (followedBySpace || (isFinalText && atExactEnd)) {
          if (isEllipsis && followedBySpace && !isFinalText) {
            // Pour "..." en cours de flux, ne couper que si suivi d'une majuscule (nouvelle phrase),
            // pour éviter de couper une hésitation ("Je pensais... euh...")
            let nextNonSpace = afterPunct;
            while (nextNonSpace < len && /\s/.test(text[nextNonSpace])) {
              nextNonSpace += 1;
            }
            if (nextNonSpace < len && /^[\p{Lu}«"(]/u.test(text[nextNonSpace])) {
              indices.push(afterPunct);
            }
          } else {
            indices.push(afterPunct);
          }
        }

        i = afterPunct;
        continue;
      }
      i += 1;
    }

    return indices;
  }

  function findFirstCompleteSentence(rawReplyText, options = {}) {
    const isReplyComplete = Boolean(options.isReplyComplete);
    const emotionComplete = options.emotionComplete !== undefined ? Boolean(options.emotionComplete) : true;
    const emotionValid = options.emotionValid !== undefined ? Boolean(options.emotionValid) : true;

    const text = String(rawReplyText || '').trimStart();
    if (!text) {
      return {
        ready: false,
        firstPhrase: null,
        mode: null,
        reason: 'empty_reply',
      };
    }

    if (!emotionComplete || !emotionValid) {
      return {
        ready: false,
        firstPhrase: null,
        mode: null,
        reason: !emotionComplete ? 'waiting_emotion' : 'invalid_emotion',
      };
    }

    // Clause stable en cours de flux : une virgule suivie d'espace fige le
    // préfixe déjà reçu. Démarrer la spéculation Piper dessus évite d'attendre
    // la fin de la première phrase puis la réponse complète.
    if (!isReplyComplete) {
      const clauseWindow = text.slice(0, EARLY_CLAUSE_MAX_CHARS + 1);
      let clauseCut = -1;
      for (let i = EARLY_CLAUSE_MIN_CHARS - 1; i < clauseWindow.length - 1; i += 1) {
        const ch = clauseWindow[i];
        if ((ch === ',' || ch === ':') && /\s/.test(clauseWindow[i + 1])) {
          clauseCut = i + 1;
        }
      }
      if (clauseCut >= EARLY_CLAUSE_MIN_CHARS) {
        const candidate = text.slice(0, clauseCut).trim();
        if (countWords(candidate) >= EARLY_CLAUSE_MIN_WORDS) {
          return {
            ready: true,
            firstPhrase: candidate,
            mode: 'early_clause',
            reason: 'clause_boundary_ready',
          };
        }
      }
    }

    const endIndices = findSentenceEndIndices(text, isReplyComplete);

    for (let k = 0; k < endIndices.length; k += 1) {
      const cutIdx = endIndices[k];
      const candidate = text.slice(0, cutIdx).trim();
      if (!candidate || !/[\p{L}\p{N}]/u.test(candidate)) {
        continue;
      }

      // Respect strict de la fusion courte Phase 4 (<= 26 caractères)
      if (candidate.length <= PHASE4_SHORT_OPENER_MAX_CHARS) {
        if (isReplyComplete && cutIdx === text.length) {
          return {
            ready: true,
            firstPhrase: candidate,
            mode: 'complete_reply',
            reason: 'complete_short_reply',
          };
        }
        // Attendre au moins la phrase suivante pour préserver la fusion courte Phase 4
        continue;
      }

      if (
        candidate.length >= EARLY_FIRST_PHRASE_MIN_CHARS &&
        countWords(candidate) >= EARLY_FIRST_PHRASE_MIN_WORDS
      ) {
        return {
          ready: true,
          firstPhrase: candidate,
          mode: k === 0 ? 'early_sentence' : 'early_merged_sentences',
          reason: 'sentence_boundary_ready',
        };
      }
    }

    if (isReplyComplete) {
      const completeTrimmed = text.trim();
      if (completeTrimmed && /[\p{L}\p{N}]/u.test(completeTrimmed)) {
        return {
          ready: true,
          firstPhrase: completeTrimmed,
          mode: 'complete_reply',
          reason: 'complete_reply_fallback',
        };
      }
    }

    return {
      ready: false,
      firstPhrase: null,
      mode: null,
      reason: 'waiting_sentence_boundary',
    };
  }

  // ---- Couche 5 : Orchestrateur autonome de session SSE Gemini ----
  function createGeminiStreamSession(options = {}) {
    const onFirstPhraseReady =
      typeof options.onFirstPhraseReady === 'function' ? options.onFirstPhraseReady : null;
    const onEmotionReady =
      typeof options.onEmotionReady === 'function' ? options.onEmotionReady : null;
    const onComplete = typeof options.onComplete === 'function' ? options.onComplete : null;
    const onError = typeof options.onError === 'function' ? options.onError : null;

    const jsonParser = createIncrementalJsonReplyParser();
    let finishReason = null;
    let usageMetadata = null;
    const safetyRatingsMap = new Map();
    let safetyBlocked = false;
    let sseEventCount = 0;
    let usefulChunkCount = 0;
    let thoughtPartsIgnored = 0;
    let doneMarkerSeen = false;
    let cancelled = false;
    let closed = false;
    let succeeded = false;
    let streamError = null;
    let firstPhraseReady = false;
    let firstPhrase = null;
    let firstPhraseMode = null;
    let emotionCallbackFired = false;

    function mergeUsageMetadata(nextUsage) {
      if (!nextUsage || typeof nextUsage !== 'object') return;
      if (!usageMetadata) {
        usageMetadata = {
          promptTokenCount: Number.isFinite(nextUsage.promptTokenCount)
            ? nextUsage.promptTokenCount
            : null,
          candidatesTokenCount: Number.isFinite(nextUsage.candidatesTokenCount)
            ? nextUsage.candidatesTokenCount
            : null,
          totalTokenCount: Number.isFinite(nextUsage.totalTokenCount)
            ? nextUsage.totalTokenCount
            : null,
          thoughtsTokenCount: Number.isFinite(nextUsage.thoughtsTokenCount)
            ? nextUsage.thoughtsTokenCount
            : null,
        };
        return;
      }
      if (Number.isFinite(nextUsage.promptTokenCount)) {
        usageMetadata.promptTokenCount = nextUsage.promptTokenCount;
      }
      if (Number.isFinite(nextUsage.candidatesTokenCount)) {
        usageMetadata.candidatesTokenCount = nextUsage.candidatesTokenCount;
      }
      if (Number.isFinite(nextUsage.totalTokenCount)) {
        usageMetadata.totalTokenCount = nextUsage.totalTokenCount;
      }
      if (Number.isFinite(nextUsage.thoughtsTokenCount)) {
        usageMetadata.thoughtsTokenCount = nextUsage.thoughtsTokenCount;
      }
    }

    function mergeSafetyRatings(nextRatings, nextBlocked) {
      if (Array.isArray(nextRatings)) {
        for (let i = 0; i < nextRatings.length; i += 1) {
          const item = nextRatings[i];
          if (!item || !item.category) continue;
          safetyRatingsMap.set(item.category, {
            category: item.category,
            probability: item.probability ?? null,
            blocked: typeof item.blocked === 'boolean' ? item.blocked : null,
          });
        }
      }
      if (nextBlocked) {
        safetyBlocked = true;
      }
    }

    function setError(err) {
      if (streamError) return;
      streamError = err;
      succeeded = false;
      if (onError) {
        onError(err, getState());
      }
    }

    function evaluateProgress() {
      if (cancelled || streamError) return;

      const jState = jsonParser.getState();
      if (jState.jsonInvalid) {
        setError(createStreamError('INVALID_JSON', jState.error || 'JSON invalide.'));
        return;
      }

      if (!emotionCallbackFired && jState.emotionComplete) {
        emotionCallbackFired = true;
        if (onEmotionReady) {
          onEmotionReady(
            {
              emotionValue: jState.emotionValue,
              emotionValid: jState.emotionValid,
              emotionRaw: jState.emotionRaw,
            },
            getState()
          );
        }
      }

      if (!firstPhraseReady && jState.replyDecodedBuffer) {
        const extraction = findFirstCompleteSentence(jState.replyDecodedBuffer, {
          isReplyComplete: jState.replyComplete && jState.jsonValid,
          emotionComplete: jState.emotionComplete,
          emotionValid: jState.emotionValid,
        });
        if (extraction.ready && extraction.firstPhrase) {
          firstPhraseReady = true;
          firstPhrase = extraction.firstPhrase;
          firstPhraseMode = extraction.mode;
          if (onFirstPhraseReady) {
            onFirstPhraseReady(firstPhrase, getState());
          }
        }
      }
    }

    const sseParser = createSseEventParser({
      onEvent: (evt) => {
        if (cancelled || streamError || closed) return;
        sseEventCount += 1;

        const extracted = extractGeminiSsePayload(evt.data);
        thoughtPartsIgnored += extracted.thoughtPartsIgnored;
        if (extracted.usageMetadata) {
          mergeUsageMetadata(extracted.usageMetadata);
        }
        mergeSafetyRatings(extracted.safetyRatings, extracted.safetyBlocked);
        if (extracted.finishReason) {
          finishReason = extracted.finishReason;
        }

        if (!extracted.ok) {
          setError(extracted.error);
          return;
        }

        if (extracted.text) {
          usefulChunkCount += 1;
          jsonParser.push(extracted.text);
          evaluateProgress();
        }
      },
      onDone: () => {
        doneMarkerSeen = true;
      },
      onError: (err) => {
        setError(err);
      },
    });

    function pushChunk(chunk) {
      if (cancelled || closed || streamError) {
        return getState();
      }
      sseParser.push(chunk);
      return getState();
    }

    function cancel(reason = 'Annulé par le client.') {
      if (closed && cancelled) return getState();
      cancelled = true;
      closed = true;
      firstPhraseReady = false;
      firstPhrase = null;
      firstPhraseMode = null;
      if (!streamError) {
        streamError = createStreamError('STREAM_CANCELLED', String(reason), {
          cancelled: true,
        });
      }
      succeeded = false;
      if (onError) {
        onError(streamError, getState());
      }
      return getState();
    }

    function finish(finishOptions = {}) {
      if (closed) return getState();
      closed = true;

      if (cancelled) {
        return getState();
      }

      if (finishOptions && finishOptions.premature) {
        setError(
          createStreamError('STREAM_PREMATURE_CLOSE', 'Fermeture prématurée du flux SSE.')
        );
        return getState();
      }

      sseParser.finish();
      if (streamError) {
        return getState();
      }

      const jState = jsonParser.finish();
      if (jState.jsonInvalid || !jState.jsonValid) {
        setError(
          createStreamError(
            jState.state === 'INVALID' && jState.error && /tronqué|incomplet/i.test(jState.error)
              ? 'TRUNCATED_JSON'
              : 'INVALID_JSON',
            jState.error || 'JSON final invalide ou incomplet.'
          )
        );
        return getState();
      }

      if (finishReason !== 'STOP') {
        const code = finishReason ? 'GEMINI_FINISH_REASON' : 'MISSING_FINISH_REASON';
        const msg = finishReason
          ? 'Génération non terminée normalement (' + finishReason + ').'
          : 'Flux SSE terminé sans finishReason STOP.';
        setError(createStreamError(code, msg, { finishReason }));
        return getState();
      }

      if (!String(jState.replyDecodedBuffer || '').trim()) {
        setError(
          createStreamError('EMPTY_REPLY', "Pauline n'a pas pu formuler de réponse pour le moment.")
        );
        return getState();
      }

      succeeded = true;
      evaluateProgress();

      const finalState = getState();
      if (onComplete) {
        onComplete(finalState);
      }
      return finalState;
    }

    async function consumeStream(readableOrReader) {
      if (!readableOrReader) {
        return finish({ premature: true });
      }
      const reader =
        typeof readableOrReader.getReader === 'function'
          ? readableOrReader.getReader()
          : readableOrReader;

      if (!reader || typeof reader.read !== 'function') {
        throw createStreamError('INVALID_STREAM', 'Flux lisible invalide.');
      }

      try {
        while (!cancelled && !closed && !streamError) {
          const step = await reader.read();
          if (step && step.done) {
            break;
          }
          if (step && step.value !== undefined) {
            pushChunk(step.value);
          }
        }
        if (!closed) {
          finish();
        }
      } catch (err) {
        if (!cancelled && !streamError) {
          setError(
            createStreamError('STREAM_READ_ERROR', 'Erreur de lecture du flux SSE.', {
              cause: err,
            })
          );
          closed = true;
        }
      } finally {
        if (typeof reader.releaseLock === 'function') {
          try {
            reader.releaseLock();
          } catch {
            // Ignorer
          }
        }
      }
      return getState();
    }

    function buildErrorDiagFields() {
      if (!streamError) {
        return {
          httpStatus: null,
          apiStatus: null,
          apiCode: null,
          retryDelayMs: null,
          errorReason: null,
          quotaMetric: null,
          quotaId: null,
          isDailyQuota: false,
        };
      }
      const httpStatus =
        typeof streamError.httpStatus === 'number' && Number.isFinite(streamError.httpStatus)
          ? streamError.httpStatus
          : null;
      const apiStatus =
        typeof streamError.apiStatus === 'string' && streamError.apiStatus.trim()
          ? streamError.apiStatus.trim()
          : null;
      const hasApiCode =
        streamError.apiCode !== undefined &&
        streamError.apiCode !== null &&
        streamError.apiCode !== '';
      const apiCode = hasApiCode ? streamError.apiCode : null;
      const retryDelayMs =
        typeof streamError.retryDelayMs === 'number' && Number.isFinite(streamError.retryDelayMs)
          ? streamError.retryDelayMs
          : null;
      const errorReason =
        typeof streamError.errorReason === 'string' && streamError.errorReason
          ? streamError.errorReason
          : null;
      const quotaMetric =
        typeof streamError.quotaMetric === 'string' && streamError.quotaMetric
          ? streamError.quotaMetric
          : null;
      const quotaId =
        typeof streamError.quotaId === 'string' && streamError.quotaId
          ? streamError.quotaId
          : null;
      const isDailyQuota = Boolean(streamError.isDailyQuota);
      return {
        httpStatus,
        apiStatus,
        apiCode,
        retryDelayMs,
        errorReason,
        quotaMetric,
        quotaId,
        isDailyQuota,
      };
    }

    function buildSafetyDiagFields() {
      const safetyRatings = Array.from(safetyRatingsMap.values()).map((r) => ({
        category: r.category,
        probability: r.probability ?? null,
        blocked: typeof r.blocked === 'boolean' ? r.blocked : null,
      }));
      const safetyCategories = safetyRatings.map((r) => r.category);
      const safetyBlockedCategories = safetyRatings
        .filter((r) => r.blocked === true)
        .map((r) => r.category);
      const blocked = Boolean(
        safetyBlocked || finishReason === 'SAFETY' || safetyBlockedCategories.length > 0
      );
      return {
        safetyBlocked: blocked,
        safetyCategories,
        safetyBlockedCategories,
        safetyRatings,
      };
    }

    function resolveStreamEndStatus() {
      if (cancelled) return 'cancelled';
      if (succeeded) return 'success';
      if (streamError || closed) return 'error';
      return null;
    }

    function getState() {
      const jState = jsonParser.getState();
      const errMeta = buildErrorDiagFields();
      const safetyMeta = buildSafetyDiagFields();
      const partialReplyChars = succeeded ? 0 : jState.replyDecodedBuffer.length;
      return {
        firstPhraseReady,
        firstPhrase,
        firstPhraseMode,
        emotionRaw: jState.emotionRaw,
        emotionValue: jState.emotionValue,
        emotionComplete: jState.emotionComplete,
        emotionValid: jState.emotionValid,
        replyText: jState.replyDecodedBuffer,
        replyComplete: jState.replyComplete,
        jsonComplete: jState.jsonComplete,
        jsonValid: jState.jsonValid,
        jsonInvalid: jState.jsonInvalid,
        finishReason,
        usageMetadata,
        promptTokenCount: usageMetadata ? usageMetadata.promptTokenCount : null,
        candidatesTokenCount: usageMetadata ? usageMetadata.candidatesTokenCount : null,
        thoughtsTokenCount: usageMetadata ? usageMetadata.thoughtsTokenCount : null,
        partialReplyChars,
        doneMarkerSeen,
        sseEventCount,
        usefulChunkCount,
        thoughtPartsIgnored,
        cancelled,
        closed,
        succeeded,
        streamEndStatus: resolveStreamEndStatus(),
        error: streamError ? streamError.message : null,
        errorCode: streamError ? streamError.code : null,
        httpStatus: errMeta.httpStatus,
        apiStatus: errMeta.apiStatus,
        apiCode: errMeta.apiCode,
        retryDelayMs: errMeta.retryDelayMs,
        errorReason: errMeta.errorReason,
        quotaMetric: errMeta.quotaMetric,
        quotaId: errMeta.quotaId,
        isDailyQuota: errMeta.isDailyQuota,
        ...safetyMeta,
      };
    }

    function getDiagnostics() {
      const jState = jsonParser.getState();
      const errMeta = buildErrorDiagFields();
      const safetyMeta = buildSafetyDiagFields();
      const partialReplyChars = succeeded ? 0 : jState.replyDecodedBuffer.length;
      return {
        sseEventCount,
        usefulChunkCount,
        thoughtPartsIgnored,
        doneMarkerSeen,
        emotionComplete: jState.emotionComplete,
        emotionValid: jState.emotionValid,
        emotionValue: jState.emotionValue,
        replyChars: jState.replyDecodedBuffer.length,
        partialReplyChars,
        replyComplete: jState.replyComplete,
        firstPhraseReady,
        firstPhraseChars: firstPhrase ? firstPhrase.length : 0,
        firstPhraseMode,
        jsonComplete: jState.jsonComplete,
        jsonValid: jState.jsonValid,
        finishReason,
        usageMetadata,
        promptTokenCount: usageMetadata ? usageMetadata.promptTokenCount : null,
        candidatesTokenCount: usageMetadata ? usageMetadata.candidatesTokenCount : null,
        thoughtsTokenCount: usageMetadata ? usageMetadata.thoughtsTokenCount : null,
        cancelled,
        closed,
        succeeded,
        streamEndStatus: resolveStreamEndStatus(),
        errorCode: streamError ? streamError.code : null,
        httpStatus: errMeta.httpStatus,
        apiStatus: errMeta.apiStatus,
        apiCode: errMeta.apiCode,
        retryDelayMs: errMeta.retryDelayMs,
        errorReason: errMeta.errorReason,
        quotaMetric: errMeta.quotaMetric,
        quotaId: errMeta.quotaId,
        isDailyQuota: errMeta.isDailyQuota,
        ...safetyMeta,
      };
    }

    return {
      pushChunk,
      finish,
      cancel,
      consumeStream,
      getState,
      getDiagnostics,
    };
  }

  const exportedApi = {
    ALLOWED_EMOTIONS,
    EMOTION_ALIAS_MAP,
    PHASE4_SHORT_OPENER_MAX_CHARS,
    EARLY_FIRST_PHRASE_MIN_CHARS,
    EARLY_FIRST_PHRASE_MIN_WORDS,
    SHORT_PREAMBLE_MAX_CHARS,
    normalizeEmotion,
    parseGeminiDurationMs,
    parseRetryAfterHeaderMs,
    extractGeminiErrorMetadata,
    createSseEventParser,
    extractGeminiSsePayload,
    createIncrementalJsonReplyParser,
    parseStrictGeminiJsonReply,
    findFirstCompleteSentence,
    createGeminiStreamSession,
  };

  if (typeof window !== 'undefined') {
    window.PaulineGeminiStream = exportedApi;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.PaulineGeminiStream = exportedApi;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})();
