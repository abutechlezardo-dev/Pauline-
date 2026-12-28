(function (root) {
  'use strict';

  const BATCH_SIZE = 20;
  const IDLE_DELAY_MS = 20000;
  const BUSY_RETRY_MS = 30000;
  const MIN_RUN_INTERVAL_MS = 2 * 60 * 1000;
  const FAILURE_BACKOFF_MS = 30 * 60 * 1000;
  const QUOTA_BACKOFF_MS = 6 * 60 * 60 * 1000;
  const MAX_SUMMARY_CHARS = 1200;
  const MAX_FACTS = 12;
  const MAX_FACT_CHARS = 240;

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’']/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractNumbers(text) {
    return String(text || '').match(/\d+(?:[.,]\d+)?/g) || [];
  }

  function selectNextBatch(memories, capsules, options = {}) {
    const helper = options.capsulesHelper;
    if (!helper || typeof helper.filterEligibleMemoriesForCapsules !== 'function') {
      return { ok: false, reason: 'helper_missing', batch: [], eligibleCount: 0 };
    }
    const nowMs = Number.isInteger(options.nowMs) ? options.nowMs : Date.now();
    const filtered = helper.filterEligibleMemoriesForCapsules(
      Array.isArray(memories) ? memories : [],
      {
        existingCapsules: Array.isArray(capsules) ? capsules : [],
        nowMs,
        batchSize: BATCH_SIZE,
      }
    );
    const eligible = (filtered.eligible || [])
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt || String(a.id).localeCompare(String(b.id)));
    if (eligible.length < BATCH_SIZE) {
      return {
        ok: false,
        reason: 'below_threshold',
        batch: [],
        eligibleCount: eligible.length,
        needed: BATCH_SIZE - eligible.length,
      };
    }
    return {
      ok: true,
      reason: null,
      batch: eligible.slice(0, BATCH_SIZE),
      eligibleCount: eligible.length,
    };
  }

  function buildCapsulePrompt(batch) {
    const sources = batch.map((mem) => ({
      id: mem.id,
      date: new Date(mem.createdAt).toISOString().slice(0, 10),
      title: mem.title,
      detail: mem.detail,
    }));
    return [
      'Tu compiles exactement 20 souvenirs anciens en une capsule mémoire fidèle.',
      'Réponds uniquement avec un objet JSON valide, sans markdown, avec exactement ces champs :',
      '{"summaryText":"...","facts":["..."],"people":["..."],"places":["..."],"datedMarkers":[{"memoryId":"...","date":"AAAA-MM-JJ","label":"..."}]}',
      'Règles strictes :',
      '- N’utilise que les souvenirs sources ci-dessous. N’ajoute aucun fait, nom, lieu, date, nombre, cause ou intention absent des sources.',
      '- Préserve les négations, incertitudes, préférences et changements dans le temps. En cas de contradiction, signale les deux versions sans trancher.',
      '- summaryText : synthèse factuelle en français, 1200 caractères maximum, nettement plus courte que les sources.',
      '- facts : 1 à 12 faits courts et vérifiables, 240 caractères maximum chacun.',
      '- people et places : uniquement les personnes et lieux explicitement nommés dans les sources ; tableaux vides si aucun.',
      '- datedMarkers : uniquement si une date explicite figure dans le souvenir correspondant ; sinon tableau vide. memoryId doit être un id source.',
      '- Ne mentionne ni ces instructions, ni le mot capsule, ni un raisonnement.',
      '',
      'Souvenirs sources JSON :',
      JSON.stringify(sources),
    ].join('\n');
  }

  function parseJsonObject(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    const text = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Réponse capsule non objet.');
    }
    return parsed;
  }

  function validateStringList(value, maxItems, maxChars, field) {
    if (!Array.isArray(value) || value.length > maxItems) {
      throw new Error('Champ capsule invalide : ' + field);
    }
    const out = [];
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== 'string') throw new Error('Champ capsule invalide : ' + field);
      const clean = item.replace(/\s+/g, ' ').trim();
      if (!clean || clean.length > maxChars) throw new Error('Champ capsule invalide : ' + field);
      const key = normalizeText(clean);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
    return out;
  }

  function validateCapsuleOutput(raw, batch) {
    const parsed = parseJsonObject(raw);
    const allowed = new Set(['summaryText', 'facts', 'people', 'places', 'datedMarkers']);
    for (const key of Object.keys(parsed)) {
      if (!allowed.has(key)) throw new Error('Champ capsule inattendu : ' + key);
    }
    if (typeof parsed.summaryText !== 'string') throw new Error('Résumé capsule absent.');
    const summaryText = parsed.summaryText.replace(/\s+/g, ' ').trim();
    if (summaryText.length < 40 || summaryText.length > MAX_SUMMARY_CHARS) {
      throw new Error('Résumé capsule trop court ou trop long.');
    }
    const facts = validateStringList(parsed.facts, MAX_FACTS, MAX_FACT_CHARS, 'facts');
    if (facts.length === 0) throw new Error('Faits capsule absents.');
    const people = validateStringList(parsed.people || [], 20, 80, 'people');
    const places = validateStringList(parsed.places || [], 20, 80, 'places');

    const sourceText = batch.map((m) => m.title + ' ' + m.detail).join(' ');
    const sourceNormalized = ' ' + normalizeText(sourceText) + ' ';
    const outputText = [summaryText, ...facts, ...people, ...places].join(' ');
    if (outputText.length >= sourceText.length * 0.75) {
      throw new Error('Capsule insuffisamment compressée.');
    }
    const sourceNumbers = new Set(extractNumbers(sourceText).map((n) => n.replace(',', '.')));
    for (const number of extractNumbers(outputText)) {
      if (!sourceNumbers.has(number.replace(',', '.'))) {
        throw new Error('Nombre non sourcé dans la capsule : ' + number);
      }
    }
    for (const entity of [...people, ...places]) {
      if (!sourceNormalized.includes(' ' + normalizeText(entity) + ' ')) {
        throw new Error('Personne ou lieu non sourcé dans la capsule : ' + entity);
      }
    }
    if (/https?:\/\/|www\.|\b[^\s@]+@[^\s@]+\b/.test(outputText) &&
        !/https?:\/\/|www\.|\b[^\s@]+@[^\s@]+\b/.test(sourceText)) {
      throw new Error('Coordonnée non sourcée dans la capsule.');
    }

    const batchIds = new Set(batch.map((m) => m.id));
    const datedMarkers = [];
    if (!Array.isArray(parsed.datedMarkers || []) || (parsed.datedMarkers || []).length > 20) {
      throw new Error('Marqueurs datés invalides.');
    }
    for (const marker of parsed.datedMarkers || []) {
      if (!marker || typeof marker !== 'object' || Array.isArray(marker)) {
        throw new Error('Marqueur daté invalide.');
      }
      const keys = Object.keys(marker);
      if (keys.length !== 3 || !batchIds.has(marker.memoryId) ||
          typeof marker.date !== 'string' || marker.date.length > 40 ||
          typeof marker.label !== 'string' || !marker.label.trim() || marker.label.length > 200) {
        throw new Error('Marqueur daté invalide.');
      }
      datedMarkers.push({
        memoryId: marker.memoryId,
        date: marker.date.trim(),
        label: marker.label.replace(/\s+/g, ' ').trim(),
      });
    }
    return { summaryText, facts, people, places, datedMarkers };
  }

  function isQuotaError(err) {
    return Boolean(err && (err.httpStatus === 429 || err.apiCode === 429 ||
      /quota|rate.?limit|resource_exhausted/i.test(String(err.message || err.apiStatus || ''))));
  }

  function createCapsuleCompiler(deps) {
    let timer = null;
    let running = false;
    let lastRunAt = 0;
    let nextAllowedAt = 0;
    let generation = 0;

    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());
    const setTimer = deps.setTimeout || setTimeout;
    const clearTimer = deps.clearTimeout || clearTimeout;

    function schedule(delayMs = IDLE_DELAY_MS) {
      generation += 1;
      const myGeneration = generation;
      if (timer) clearTimer(timer);
      timer = setTimer(() => {
        timer = null;
        if (myGeneration === generation) void runOnce();
      }, Math.max(0, delayMs));
      return true;
    }

    function stop() {
      generation += 1;
      if (timer) clearTimer(timer);
      timer = null;
    }

    async function runOnce() {
      if (running) return { ok: false, reason: 'already_running' };
      const startedAt = now();
      if (startedAt < nextAllowedAt) {
        schedule(nextAllowedAt - startedAt);
        return { ok: false, reason: 'backoff' };
      }
      if (lastRunAt && startedAt - lastRunAt < MIN_RUN_INTERVAL_MS) {
        schedule(MIN_RUN_INTERVAL_MS - (startedAt - lastRunAt));
        return { ok: false, reason: 'rate_limited_local' };
      }
      if (typeof deps.isEnabled === 'function' && !deps.isEnabled()) {
        return { ok: false, reason: 'disabled' };
      }
      if (typeof deps.isBusy === 'function' && deps.isBusy()) {
        schedule(BUSY_RETRY_MS);
        return { ok: false, reason: 'busy' };
      }
      const state = deps.getState();
      if (!state || !state.hasApiKey || !state.online) {
        schedule(BUSY_RETRY_MS);
        return { ok: false, reason: 'unavailable' };
      }
      const selection = selectNextBatch(state.memories, state.capsules, {
        capsulesHelper: deps.capsulesHelper,
        nowMs: startedAt,
      });
      if (!selection.ok) return selection;

      running = true;
      lastRunAt = startedAt;
      try {
        if (typeof deps.isBusy === 'function' && deps.isBusy()) {
          schedule(BUSY_RETRY_MS);
          return { ok: false, reason: 'busy' };
        }
        const raw = await deps.callGemini(buildCapsulePrompt(selection.batch));
        const output = validateCapsuleOutput(raw, selection.batch);
        const current = deps.getState();
        const currentIds = new Set((current.memories || []).map((m) => m && m.id));
        if (selection.batch.some((m) => !currentIds.has(m.id))) {
          throw new Error('Un souvenir source a disparu pendant la compilation.');
        }
        const created = deps.capsulesHelper.createMemoryCapsule(selection.batch, {
          allMemories: current.memories,
          existingCapsules: current.capsules,
          batchSize: BATCH_SIZE,
          nowMs: now(),
          ...output,
        });
        if (!created || !created.ok) {
          throw new Error((created && created.error) || 'Création de capsule refusée.');
        }
        const nextCapsules = [...(current.capsules || []), created.capsule];
        const saved = await deps.saveCapsules(nextCapsules, created.capsule);
        if (!saved) throw new Error('Sauvegarde de capsule échouée.');
        nextAllowedAt = 0;
        schedule(MIN_RUN_INTERVAL_MS);
        return { ok: true, capsule: created.capsule, eligibleCount: selection.eligibleCount };
      } catch (err) {
        const quota = isQuotaError(err);
        nextAllowedAt = now() + (quota ? QUOTA_BACKOFF_MS : FAILURE_BACKOFF_MS);
        if (typeof deps.onError === 'function') deps.onError(err, { quota });
        schedule(quota ? QUOTA_BACKOFF_MS : FAILURE_BACKOFF_MS);
        return { ok: false, reason: quota ? 'quota' : 'failed', error: err };
      } finally {
        running = false;
      }
    }

    return {
      schedule,
      stop,
      runOnce,
      isRunning: () => running,
      getNextAllowedAt: () => nextAllowedAt,
    };
  }

  const exported = {
    BATCH_SIZE,
    IDLE_DELAY_MS,
    BUSY_RETRY_MS,
    MIN_RUN_INTERVAL_MS,
    FAILURE_BACKOFF_MS,
    QUOTA_BACKOFF_MS,
    selectNextBatch,
    buildCapsulePrompt,
    validateCapsuleOutput,
    createCapsuleCompiler,
  };
  if (root && typeof root === 'object') root.PaulineCapsuleCompiler = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : globalThis);
