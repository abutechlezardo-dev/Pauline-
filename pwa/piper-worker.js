/* Piper WASM + ONNX Runtime Web (1.20.1, single-thread) classic ES module Web Worker.
 * Runs offline with cached OPFS voice weights, RAM-cached WASM/DATA buffers, batch phonemization,
 * and zero-copy Float32Array PCM transfer back to the main thread. No SharedArrayBuffer required.
 */

const DEFAULT_PIPER_VOICE_ID = 'fr_FR-siwis-medium';
const ALLOWED_PIPER_VOICE_IDS = ['fr_FR-siwis-medium', 'fr_FR-siwis-low'];
const PIPER_OPFS_DIR = 'piper';

function normalizePiperVoiceId(candidate) {
  return ALLOWED_PIPER_VOICE_IDS.includes(candidate) ? candidate : DEFAULT_PIPER_VOICE_ID;
}

function getPiperFilenames(voiceId) {
  const safeId = normalizePiperVoiceId(voiceId);
  return {
    voiceId: safeId,
    modelFilename: safeId + '.onnx',
    configFilename: safeId + '.onnx.json',
  };
}

const ORT_VERSION = '1.20.1';
const ORT_DIST_BASE = new URL('./vendor/ort/', import.meta.url).href;
const ORT_ESM_URL = ORT_DIST_BASE + 'ort.wasm.min.mjs';
const ORT_WASM_MJS_URL = ORT_DIST_BASE + 'ort-wasm-simd-threaded.mjs';
const ORT_WASM_BIN_URL = ORT_DIST_BASE + 'ort-wasm-simd-threaded.wasm';

const PIPER_WASM_VERSION = '1.0.0';
const PIPER_WASM_BASE = new URL('./vendor/piper-wasm/', import.meta.url).href;
const PIPER_PHONEMIZE_ESM_URLS = [PIPER_WASM_BASE + 'piper_phonemize.mjs'];
const PIPER_PHONEMIZE_WASM = PIPER_WASM_BASE + 'piper_phonemize.wasm';
const PIPER_PHONEMIZE_DATA = PIPER_WASM_BASE + 'piper_phonemize.data';

const workerBootEpochBaseMs =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? typeof performance.timeOrigin === 'number'
      ? performance.timeOrigin
      : Date.now() - performance.now()
    : Date.now();

function nowEpochMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return typeof performance.timeOrigin === 'number'
      ? performance.timeOrigin + performance.now()
      : workerBootEpochBaseMs + performance.now();
  }
  return Date.now();
}

const WORKER_STARTED_AT_EPOCH_MS = nowEpochMs();

const workerState = {
  activeVoiceId: DEFAULT_PIPER_VOICE_ID,
  loadedVoiceId: null,
  ortModule: null,
  ortPromise: null,
  ortSession: null,
  ortSessionPromise: null,
  modelConfig: null,
  phonemizerFactory: null,
  phonemizerFactoryPromise: null,
  phonemizeWasmBytes: null,
  phonemizeDataBuffer: null,
  assetsPreloadPromise: null,
  persistentPhonemizer: null,
  persistentPhonemizerPromise: null,
  phonemizeQueue: Promise.resolve(),
  onnxQueue: Promise.resolve(),
  cancelledRunIds: new Set(),
  workerMsgSeq: 0,
};

function wrapStageError(stageLabel, err) {
  const raw = (err && (err.message || String(err))) || 'Erreur inconnue.';
  if (raw.startsWith('[')) return err instanceof Error ? err : new Error(raw);
  return new Error('[' + stageLabel + '] ' + raw);
}

function createCancelledError(runId) {
  const err = new Error('Synthèse interrompue (run ' + runId + ').');
  err.cancelled = true;
  return err;
}

function isRunCancelled(runId) {
  return runId !== undefined && runId !== null && workerState.cancelledRunIds.has(runId);
}

function markRunCancelled(runId) {
  if (runId === undefined || runId === null) return;
  workerState.cancelledRunIds.add(runId);
  if (workerState.cancelledRunIds.size > 48) {
    const first = workerState.cancelledRunIds.values().next().value;
    workerState.cancelledRunIds.delete(first);
  }
}

function resolveOrtNamespace(candidate) {
  if (!candidate) return null;
  if (candidate.InferenceSession && candidate.Tensor && candidate.env && candidate.env.wasm) {
    return candidate;
  }
  if (
    candidate.default &&
    candidate.default.InferenceSession &&
    candidate.default.Tensor &&
    candidate.default.env &&
    candidate.default.env.wasm
  ) {
    return candidate.default;
  }
  return null;
}

function applyOnnxSingleThreadConfig(ortCandidate) {
  const ort = resolveOrtNamespace(ortCandidate);
  if (!ort || !ort.env || !ort.env.wasm) return false;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = ORT_DIST_BASE;
  return true;
}

async function ensureOnnxRuntimeConfigured() {
  if (workerState.ortModule) {
    applyOnnxSingleThreadConfig(workerState.ortModule);
    return workerState.ortModule;
  }
  if (workerState.ortPromise) return workerState.ortPromise;

  workerState.ortPromise = (async () => {
    try {
      const imported = await import(ORT_ESM_URL);
      const ort = resolveOrtNamespace(imported);
      if (!ort || !applyOnnxSingleThreadConfig(ort)) {
        throw new Error('ONNX Runtime Web (' + ORT_VERSION + ') chargé sans API InferenceSession/Tensor.');
      }
      workerState.ortModule = ort;
      return ort;
    } catch (err) {
      workerState.ortPromise = null;
      throw wrapStageError('ONNX Runtime ' + ORT_VERSION, err);
    }
  })();

  return workerState.ortPromise;
}

async function fetchValidatedAsset(url, kind) {
  let response;
  try {
    response = await fetch(url, { credentials: 'same-origin' });
  } catch (fetchErr) {
    throw wrapStageError('Préchargement WASM', fetchErr);
  }
  if (!response.ok) {
    throw wrapStageError('Préchargement WASM', new Error('HTTP ' + response.status + ' sur ' + url));
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw wrapStageError(
      'Préchargement WASM',
      new Error('Réponse HTML inattendue au lieu de ' + kind + ' (' + url + ')')
    );
  }
  const buffer = await response.arrayBuffer();
  if (!buffer || buffer.byteLength === 0) {
    throw wrapStageError('Préchargement WASM', new Error('Fichier vide : ' + url));
  }
  if (kind === 'wasm') {
    const header = new Uint8Array(buffer.slice(0, 4));
    const isWasm =
      header.length === 4 &&
      header[0] === 0x00 &&
      header[1] === 0x61 &&
      header[2] === 0x73 &&
      header[3] === 0x6d;
    if (!isWasm) {
      throw wrapStageError('Préchargement WASM', new Error('En-tête WASM invalide pour ' + url));
    }
  }
  return buffer;
}

async function ensureRuntimeAssetsPreloaded() {
  if (workerState.phonemizeWasmBytes && workerState.phonemizeDataBuffer) {
    return;
  }
  if (workerState.assetsPreloadPromise) {
    return workerState.assetsPreloadPromise;
  }

  workerState.assetsPreloadPromise = (async () => {
    try {
      const [phonemizeWasmBuf, phonemizeDataBuf] = await Promise.all([
        fetchValidatedAsset(PIPER_PHONEMIZE_WASM, 'wasm'),
        fetchValidatedAsset(PIPER_PHONEMIZE_DATA, 'data'),
        loadPiperPhonemizerFactory(),
      ]);
      workerState.phonemizeWasmBytes = new Uint8Array(phonemizeWasmBuf);
      workerState.phonemizeDataBuffer = phonemizeDataBuf;
    } catch (err) {
      workerState.assetsPreloadPromise = null;
      throw err;
    }
  })();

  return workerState.assetsPreloadPromise;
}

async function loadPiperPhonemizerFactory() {
  if (workerState.phonemizerFactory) return workerState.phonemizerFactory;
  if (workerState.phonemizerFactoryPromise) return workerState.phonemizerFactoryPromise;

  workerState.phonemizerFactoryPromise = (async () => {
    let lastError = null;
    for (let i = 0; i < PIPER_PHONEMIZE_ESM_URLS.length; i += 1) {
      const url = PIPER_PHONEMIZE_ESM_URLS[i];
      try {
        const mod = await import(url);
        const factory =
          (mod && typeof mod.createPiperPhonemize === 'function' && mod.createPiperPhonemize) ||
          (mod && typeof mod.default === 'function' && mod.default) ||
          (typeof globalThis !== 'undefined' &&
          typeof globalThis.createPiperPhonemize === 'function'
            ? globalThis.createPiperPhonemize
            : null);
        if (factory) {
          workerState.phonemizerFactory = factory;
          return factory;
        }
      } catch (err) {
        lastError = err;
      }
    }
    workerState.phonemizerFactoryPromise = null;
    throw wrapStageError(
      'Phonémisation WASM',
      lastError || new Error('Factory createPiperPhonemize introuvable.')
    );
  })();

  return workerState.phonemizerFactoryPromise;
}

async function findOpfsFileHandle(dirHandle, targetName, maxDepth = 3) {
  if (!dirHandle) return null;
  try {
    return await dirHandle.getFileHandle(targetName);
  } catch {
    // Not in this directory
  }
  if (maxDepth <= 0 || typeof dirHandle.values !== 'function') return null;
  for await (const entry of dirHandle.values()) {
    if (entry && entry.kind === 'directory') {
      const nested = await findOpfsFileHandle(entry, targetName, maxDepth - 1);
      if (nested) return nested;
    }
  }
  return null;
}

async function findOpfsVoiceHandles(voiceId = workerState.activeVoiceId) {
  if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
    return { modelHandle: null, configHandle: null };
  }
  const { modelFilename, configFilename } = getPiperFilenames(voiceId);
  const root = await navigator.storage.getDirectory();
  let modelHandle = null;
  let configHandle = null;
  try {
    const piperDir = await root.getDirectoryHandle(PIPER_OPFS_DIR);
    modelHandle = await findOpfsFileHandle(piperDir, modelFilename, 1);
    configHandle = await findOpfsFileHandle(piperDir, configFilename, 1);
  } catch {
    // Directory not created yet
  }
  if (!modelHandle) {
    modelHandle = await findOpfsFileHandle(root, modelFilename, 3);
  }
  if (!configHandle) {
    configHandle = await findOpfsFileHandle(root, configFilename, 3);
  }
  return { modelHandle, configHandle };
}

async function isPiperModelStoredInOpfs(voiceId = workerState.activeVoiceId) {
  try {
    const { modelHandle, configHandle } = await findOpfsVoiceHandles(voiceId);
    if (!modelHandle || !configHandle) return false;
    const [modelFile, configFile] = await Promise.all([
      modelHandle.getFile(),
      configHandle.getFile(),
    ]);
    return Boolean(modelFile && modelFile.size > 1024 * 1024 && configFile && configFile.size > 50);
  } catch {
    return false;
  }
}

async function getStoredVoicesMap() {
  const entries = await Promise.all(
    ALLOWED_PIPER_VOICE_IDS.map(async (id) => [id, await isPiperModelStoredInOpfs(id)])
  );
  const map = {};
  for (let i = 0; i < entries.length; i += 1) {
    map[entries[i][0]] = entries[i][1];
  }
  return map;
}

async function readPiperAssetsFromOpfs(voiceId = workerState.activeVoiceId) {
  const safeId = normalizePiperVoiceId(voiceId);
  try {
    const { modelHandle, configHandle } = await findOpfsVoiceHandles(safeId);
    if (!modelHandle || !configHandle) {
      throw new Error('Modèle ou configuration introuvable dans OPFS (' + safeId + ').');
    }
    const [modelFile, configFile] = await Promise.all([
      modelHandle.getFile(),
      configHandle.getFile(),
    ]);
    if (!modelFile || modelFile.size < 1024 * 1024) {
      throw new Error(
        'Fichier ONNX incomplet dans OPFS (' + safeId + ', ' + (modelFile ? modelFile.size : 0) + ' o).'
      );
    }
    const [modelBuffer, configText] = await Promise.all([
      modelFile.arrayBuffer(),
      configFile.text(),
    ]);
    const modelConfig = JSON.parse(configText);
    if (!modelConfig || typeof modelConfig !== 'object') {
      throw new Error('Fichier .onnx.json invalide (' + safeId + ').');
    }
    return {
      voiceId: safeId,
      modelBytes: new Uint8Array(modelBuffer),
      modelConfig,
    };
  } catch (err) {
    throw wrapStageError('Stockage OPFS', err);
  }
}

async function ensureOnnxSessionReady() {
  const ort = await ensureOnnxRuntimeConfigured();
  const targetVoiceId = normalizePiperVoiceId(workerState.activeVoiceId);
  if (
    workerState.ortSession &&
    workerState.modelConfig &&
    workerState.loadedVoiceId === targetVoiceId
  ) {
    return {
      ort,
      ortSession: workerState.ortSession,
      modelConfig: workerState.modelConfig,
      voiceId: workerState.loadedVoiceId,
    };
  }
  if (workerState.ortSessionPromise && workerState.loadedVoiceId === targetVoiceId) {
    return workerState.ortSessionPromise;
  }
  if (workerState.loadedVoiceId && workerState.loadedVoiceId !== targetVoiceId) {
    await resetSessionInternal();
  }

  workerState.loadedVoiceId = targetVoiceId;
  workerState.ortSessionPromise = (async () => {
    try {
      const [{ modelBytes, modelConfig, voiceId }] = await Promise.all([
        readPiperAssetsFromOpfs(targetVoiceId),
        ensureRuntimeAssetsPreloaded(),
      ]);
      applyOnnxSingleThreadConfig(ort);
      let ortSession;
      try {
        ortSession = await ort.InferenceSession.create(modelBytes, {
          executionProviders: ['wasm'],
        });
      } catch (sessionErr) {
        throw wrapStageError('Session ONNX', sessionErr);
      }
      workerState.ortSession = ortSession;
      workerState.modelConfig = modelConfig;
      workerState.loadedVoiceId = voiceId;
      return { ort, ortSession, modelConfig, voiceId };
    } catch (err) {
      workerState.ortSession = null;
      workerState.ortSessionPromise = null;
      workerState.loadedVoiceId = null;
      throw err;
    }
  })();

  return workerState.ortSessionPromise;
}

async function createPhonemizerInstance() {
  await ensureRuntimeAssetsPreloaded();
  const createPhonemizer = await loadPiperPhonemizerFactory();
  const collector = { lines: [], errors: [] };

  const moduleOptions = {
    noExitRuntime: true,
    locateFile: (path) => {
      if (!path) return path;
      if (path.endsWith('.wasm')) return PIPER_PHONEMIZE_WASM;
      if (path.endsWith('.data')) return PIPER_PHONEMIZE_DATA;
      return PIPER_WASM_BASE + path;
    },
    getPreloadedPackage: (_remoteName, remoteSize) => {
      const buf = workerState.phonemizeDataBuffer;
      if (!buf) return null;
      if (!remoteSize || buf.byteLength === remoteSize) {
        return buf;
      }
      return null;
    },
    print: (line) => {
      if (typeof line === 'string' && line.trim()) {
        collector.lines.push(line.trim());
      }
    },
    printErr: (errLine) => {
      if (typeof errLine === 'string' && errLine.trim()) {
        collector.errors.push(errLine.trim());
      }
    },
  };

  if (workerState.phonemizeWasmBytes) {
    moduleOptions.wasmBinary = workerState.phonemizeWasmBytes;
  }

  const instance = await createPhonemizer(moduleOptions);
  return { instance, collector };
}

function invalidatePersistentPhonemizer() {
  workerState.persistentPhonemizer = null;
  workerState.persistentPhonemizerPromise = null;
}

async function ensurePersistentPhonemizer() {
  if (workerState.persistentPhonemizer) {
    return workerState.persistentPhonemizer;
  }
  if (workerState.persistentPhonemizerPromise) {
    return workerState.persistentPhonemizerPromise;
  }

  workerState.persistentPhonemizerPromise = createPhonemizerInstance()
    .then((slot) => {
      workerState.persistentPhonemizer = slot;
      return slot;
    })
    .catch((err) => {
      invalidatePersistentPhonemizer();
      throw err;
    });

  return workerState.persistentPhonemizerPromise;
}

function enqueuePhonemizeWork(taskFn) {
  const next = workerState.phonemizeQueue.then(taskFn, taskFn);
  workerState.phonemizeQueue = next.catch(() => undefined);
  return next;
}

function formatUnmappedSymbolLabel(symbol) {
  const str = String(symbol || '');
  const codes = Array.from(str)
    .map((ch) => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'))
    .join(',');
  return JSON.stringify(str) + ' (' + codes + ')';
}

function resolveModelNumSymbols(modelConfig) {
  const n = Number(modelConfig && modelConfig.num_symbols);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function validateAndPushPhonemeIds(targetIds, rawIds, numSymbols, outOfRangeSet) {
  if (!Array.isArray(rawIds)) return;
  for (let i = 0; i < rawIds.length; i += 1) {
    const id = Number(rawIds[i]);
    if (!Number.isInteger(id) || id < 0 || (numSymbols !== null && id >= numSymbols)) {
      if (outOfRangeSet) outOfRangeSet.add(id);
      continue;
    }
    targetIds.push(id);
  }
}

const PHONEME_SENTENCE_TERMINATORS = new Set(['.', '!', '?']);

function mapPhonemesArrayWithDiag(phonemes, phonemeIdMap, modelConfig = null) {
  const diag = {
    ids: [],
    mappedSymbolCount: 0,
    unmappedCounts: Object.create(null),
    outOfRangeIds: [],
    maxPhonemeId: -1,
    numSymbols: resolveModelNumSymbols(modelConfig),
    sentenceCount: 0,
  };
  if (!Array.isArray(phonemes) || !phonemeIdMap || typeof phonemeIdMap !== 'object') {
    return diag;
  }

  const outOfRangeSet = new Set();
  const bos = phonemeIdMap['^'];
  const pad = phonemeIdMap['_'];
  const eos = phonemeIdMap['$'];
  const phonemeMap =
    modelConfig && modelConfig.phoneme_map && typeof modelConfig.phoneme_map === 'object'
      ? modelConfig.phoneme_map
      : null;

  if (phonemes.length > 0) {
    diag.sentenceCount = 1;
    validateAndPushPhonemeIds(diag.ids, bos, diag.numSymbols, outOfRangeSet);
    validateAndPushPhonemeIds(diag.ids, pad, diag.numSymbols, outOfRangeSet);
  }

  for (let i = 0; i < phonemes.length; i += 1) {
    const rawSymbol = phonemes[i];
    const expanded =
      phonemeMap && Array.isArray(phonemeMap[rawSymbol]) ? phonemeMap[rawSymbol] : [rawSymbol];

    for (let k = 0; k < expanded.length; k += 1) {
      const symbol = expanded[k];
      const mapped = phonemeIdMap[symbol];
      if (Array.isArray(mapped) && mapped.length > 0) {
        const beforeLen = diag.ids.length;
        validateAndPushPhonemeIds(diag.ids, mapped, diag.numSymbols, outOfRangeSet);
        if (diag.ids.length > beforeLen) {
          diag.mappedSymbolCount += 1;
          validateAndPushPhonemeIds(diag.ids, pad, diag.numSymbols, outOfRangeSet);
        }
      } else {
        const key = String(symbol || '');
        diag.unmappedCounts[key] = (diag.unmappedCounts[key] || 0) + 1;
      }
    }

    if (PHONEME_SENTENCE_TERMINATORS.has(rawSymbol) && i < phonemes.length - 1) {
      const nextSymbol = phonemes[i + 1];
      if (nextSymbol !== ' ' && !PHONEME_SENTENCE_TERMINATORS.has(nextSymbol)) {
        validateAndPushPhonemeIds(diag.ids, eos, diag.numSymbols, outOfRangeSet);
        validateAndPushPhonemeIds(diag.ids, bos, diag.numSymbols, outOfRangeSet);
        validateAndPushPhonemeIds(diag.ids, pad, diag.numSymbols, outOfRangeSet);
        diag.sentenceCount += 1;
      }
    }
  }

  if (phonemes.length > 0) {
    validateAndPushPhonemeIds(diag.ids, eos, diag.numSymbols, outOfRangeSet);
  }

  diag.outOfRangeIds = Array.from(outOfRangeSet);
  for (let i = 0; i < diag.ids.length; i += 1) {
    if (diag.ids[i] > diag.maxPhonemeId) {
      diag.maxPhonemeId = diag.ids[i];
    }
  }
  return diag;
}

function mapPhonemesArrayToIds(phonemes, phonemeIdMap, modelConfig = null) {
  return mapPhonemesArrayWithDiag(phonemes, phonemeIdMap, modelConfig).ids;
}

function parsePhonemeLines(lines, modelConfig, diagnosticsOut = null) {
  const parsedIdsList = [];
  const parsedPhonemesList = [];
  const hasModelMap = Boolean(
    modelConfig && modelConfig.phoneme_id_map && typeof modelConfig.phoneme_id_map === 'object'
  );
  const numSymbols = resolveModelNumSymbols(modelConfig);
  const voiceId = workerState.loadedVoiceId || workerState.activeVoiceId;
  const aggUnmapped = Object.create(null);
  const aggOutOfRange = new Set();
  let maxIdSeen = -1;
  let usedModelMapCount = 0;
  let usedFallbackIdsCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || !line.startsWith('{')) continue;
    const parsed = JSON.parse(line);
    let ids = [];
    const linePhonemes = Array.isArray(parsed.phonemes)
      ? parsed.phonemes.filter((p) => typeof p === 'string')
      : [];

    if (Array.isArray(parsed.phonemes) && hasModelMap) {
      usedModelMapCount += 1;
      const diag = mapPhonemesArrayWithDiag(
        parsed.phonemes,
        modelConfig.phoneme_id_map,
        modelConfig
      );
      ids = diag.ids;
      if (diag.maxPhonemeId > maxIdSeen) {
        maxIdSeen = diag.maxPhonemeId;
      }
      for (let j = 0; j < diag.outOfRangeIds.length; j += 1) {
        aggOutOfRange.add(diag.outOfRangeIds[j]);
      }
      const missingKeys = Object.keys(diag.unmappedCounts);
      for (let j = 0; j < missingKeys.length; j += 1) {
        const sym = missingKeys[j];
        aggUnmapped[sym] = (aggUnmapped[sym] || 0) + diag.unmappedCounts[sym];
      }
      if (diag.mappedSymbolCount === 0 && parsed.phonemes.length > 0) {
        throw new Error(
          'Aucun phonème de la phrase ne figure dans phoneme_id_map (' + voiceId + ').'
        );
      }
    } else if (!hasModelMap && Array.isArray(parsed.phoneme_ids) && parsed.phoneme_ids.length > 0) {
      usedFallbackIdsCount += 1;
      for (let j = 0; j < parsed.phoneme_ids.length; j += 1) {
        const id = Number(parsed.phoneme_ids[j]);
        if (!Number.isInteger(id) || id < 0 || (numSymbols !== null && id >= numSymbols)) {
          aggOutOfRange.add(id);
          continue;
        }
        if (id > maxIdSeen) maxIdSeen = id;
        ids.push(id);
      }
    } else if (hasModelMap) {
      throw new Error(
        'Sortie piper_phonemize dépourvue du tableau phonemes requis pour ' + voiceId + '.'
      );
    }

    if (aggOutOfRange.size > 0) {
      throw new Error(
        'Identifiant phonétique hors limites pour ' +
          voiceId +
          ' (num_symbols=' +
          numSymbols +
          ') : [' +
          Array.from(aggOutOfRange).join(', ') +
          '].'
      );
    }

    if (ids.length > 0) {
      parsedIdsList.push(ids);
      parsedPhonemesList.push(linePhonemes);
    }
  }

  const unmappedEntries = Object.keys(aggUnmapped).map(
    (sym) => formatUnmappedSymbolLabel(sym) + ' x' + aggUnmapped[sym]
  );
  if (unmappedEntries.length > 0) {
    console.warn(
      '[Piper Worker] Phonème(s) absent(s) du phoneme_id_map de ' +
        voiceId +
        ' (num_symbols=' +
        (numSymbols !== null ? numSymbols : 'inconnu') +
        ') — symbole(s) omis sans inventer d’identifiant : ' +
        unmappedEntries.join(', ')
    );
  }

  if (diagnosticsOut && typeof diagnosticsOut === 'object') {
    diagnosticsOut.voiceId = voiceId;
    diagnosticsOut.numSymbols = numSymbols;
    diagnosticsOut.maxPhonemeId = maxIdSeen;
    diagnosticsOut.mappingSource =
      usedModelMapCount > 0 ? 'modelConfig.phoneme_id_map' : 'piper_phonemize_fallback';
    diagnosticsOut.usedFallbackIdsCount = usedFallbackIdsCount;
    diagnosticsOut.unmappedPhonemes = unmappedEntries;
    diagnosticsOut.unmappedCounts = aggUnmapped;
    diagnosticsOut.parsedPhonemesPerLine = parsedPhonemesList;
  }

  return parsedIdsList;
}

function invokePhonemizerCallMain(slot, textArray, espeakVoice, modelConfig) {
  slot.collector.lines.length = 0;
  slot.collector.errors.length = 0;
  const payload = JSON.stringify(textArray.map((text) => ({ text })));
  slot.instance.callMain([
    '-l',
    espeakVoice,
    '--input',
    payload,
    '--espeak_data',
    '/espeak-ng-data',
  ]);
  const mappingDiag = {};
  const perLineIds = parsePhonemeLines(slot.collector.lines, modelConfig, mappingDiag);
  return {
    perLineIds,
    perLinePhonemes: Array.isArray(mappingDiag.parsedPhonemesPerLine)
      ? mappingDiag.parsedPhonemesPerLine
      : [],
    mappingDiag,
    errors: slot.collector.errors.slice(),
  };
}

async function runBatchWithPersistentFallback(textArray, espeakVoice, modelConfig) {
  let phonemizerCold = !workerState.persistentPhonemizer;
  const ensureStartMs = performance.now();
  let slot = await ensurePersistentPhonemizer();
  let ensurePhonemizerMs = performance.now() - ensureStartMs;

  try {
    const callStartMs = performance.now();
    const res = invokePhonemizerCallMain(slot, textArray, espeakVoice, modelConfig);
    const callMainMs = performance.now() - callStartMs;
    if (res.perLineIds.length > 0) {
      return {
        ...res,
        phonemizerCold,
        ensurePhonemizerMs,
        callMainMs,
      };
    }
  } catch (err) {
    if (err && /phoneme_id_map|hors limites|dépourvue/i.test(err.message || '')) {
      throw err;
    }
    // Persistent instance failed: recreate cleanly below
  }

  phonemizerCold = true;
  invalidatePersistentPhonemizer();
  const retryEnsureStartMs = performance.now();
  slot = await ensurePersistentPhonemizer();
  ensurePhonemizerMs += performance.now() - retryEnsureStartMs;
  const retryCallStartMs = performance.now();
  const retryRes = invokePhonemizerCallMain(slot, textArray, espeakVoice, modelConfig);
  const callMainMs = performance.now() - retryCallStartMs;
  if (retryRes.perLineIds.length === 0) {
    throw new Error(retryRes.errors.join(' | ') || 'Aucun phoneme_id généré.');
  }
  return {
    ...retryRes,
    phonemizerCold,
    ensurePhonemizerMs,
    callMainMs,
  };
}

async function phonemizeChunksBatchWithMetrics(chunks, modelConfig, runId) {
  const cleanChunks = Array.isArray(chunks)
    ? chunks.map((c) => String(c || '').trim()).filter(Boolean)
    : [];
  if (cleanChunks.length === 0) {
    return {
      phonemeIdsPerChunk: [],
      phonemesPerChunk: [],
      phonemizeStats: [],
      phonemizeBatchTotalMs: 0,
    };
  }

  const espeakVoice =
    (modelConfig && modelConfig.espeak && modelConfig.espeak.voice) || 'fr';

  return enqueuePhonemizeWork(async () => {
    try {
      const batchStartMs = performance.now();
      const phonemeIdsPerChunk = [];
      const phonemesPerChunk = [];
      const phonemizeStats = [];

      for (let i = 0; i < cleanChunks.length; i += 1) {
        if (isRunCancelled(runId)) {
          throw createCancelledError(runId);
        }
        const chunkStartMs = performance.now();
        const {
          perLineIds,
          perLinePhonemes,
          mappingDiag,
          errors,
          phonemizerCold,
          ensurePhonemizerMs,
          callMainMs,
        } = await runBatchWithPersistentFallback([cleanChunks[i]], espeakVoice, modelConfig);
        if (isRunCancelled(runId)) {
          throw createCancelledError(runId);
        }
        const merged = [];
        const mergedPhonemes = [];
        for (let j = 0; j < perLineIds.length; j += 1) {
          merged.push(...perLineIds[j]);
          if (Array.isArray(perLinePhonemes) && Array.isArray(perLinePhonemes[j])) {
            if (mergedPhonemes.length > 0 && perLinePhonemes[j].length > 0) {
              mergedPhonemes.push(' ');
            }
            mergedPhonemes.push(...perLinePhonemes[j]);
          }
        }
        if (merged.length === 0) {
          throw new Error(errors.join(' | ') || 'Aucun phoneme_id généré.');
        }
        const phonemizeMs = performance.now() - chunkStartMs;
        phonemeIdsPerChunk.push(merged);
        phonemesPerChunk.push(mergedPhonemes);
        phonemizeStats.push({
          idx: i,
          phonemizeMs: Number(phonemizeMs.toFixed(2)),
          callMainMs: Number(callMainMs.toFixed(2)),
          ensurePhonemizerMs: Number(ensurePhonemizerMs.toFixed(2)),
          phonemizerCold: Boolean(phonemizerCold),
          phonemeCount: merged.length,
          mappingSource: mappingDiag ? mappingDiag.mappingSource : 'unknown',
          maxPhonemeId: mappingDiag ? mappingDiag.maxPhonemeId : -1,
          numSymbols: mappingDiag ? mappingDiag.numSymbols : null,
          unmappedPhonemes: mappingDiag ? mappingDiag.unmappedPhonemes : [],
        });
      }

      return {
        phonemeIdsPerChunk,
        phonemesPerChunk,
        phonemizeStats,
        phonemizeBatchTotalMs: Number((performance.now() - batchStartMs).toFixed(2)),
      };
    } catch (err) {
      if (err && err.cancelled) throw err;
      throw wrapStageError('Phonémisation WASM', err);
    }
  });
}

async function phonemizeChunksBatch(chunks, modelConfig, runId) {
  const { phonemeIdsPerChunk } = await phonemizeChunksBatchWithMetrics(
    chunks,
    modelConfig,
    runId
  );
  return phonemeIdsPerChunk;
}

function enqueueOnnxWork(taskFn) {
  const next = workerState.onnxQueue.then(taskFn, taskFn);
  workerState.onnxQueue = next.catch(() => undefined);
  return next;
}

async function extractNormalizedFloatSamples(outputTensor) {
  if (!outputTensor) {
    throw new Error('Tenseur de sortie absent après session.run().');
  }
  let raw = null;
  if (typeof outputTensor.getData === 'function') {
    raw = await outputTensor.getData();
  } else if (outputTensor.data != null) {
    raw = outputTensor.data;
  }
  if (
    !raw ||
    (!(raw instanceof Float32Array) &&
      !(raw instanceof Int16Array) &&
      !(raw instanceof Float64Array) &&
      !ArrayBuffer.isView(raw) &&
      !Array.isArray(raw))
  ) {
    throw new Error('Format de sortie audio ONNX inattendu (data manquante).');
  }

  const len = raw.length;
  if (len <= 0) {
    throw new Error('Le tenseur audio de sortie est vide.');
  }

  if (
    raw instanceof Float32Array &&
    raw.byteOffset === 0 &&
    raw.buffer &&
    raw.buffer.byteLength === raw.byteLength
  ) {
    return raw;
  }

  const out = new Float32Array(len);
  if (raw instanceof Int16Array) {
    for (let i = 0; i < len; i += 1) {
      out[i] = Math.max(-1, Math.min(1, raw[i] / 32768));
    }
  } else if (raw instanceof Float32Array) {
    out.set(raw);
  } else {
    for (let i = 0; i < len; i += 1) {
      out[i] = Number(raw[i]) || 0;
    }
  }
  return out;
}

function resolveSafeInferenceScales(modelConfig, customScales) {
  const defaultNoiseScale = Number(modelConfig?.inference?.noise_scale ?? 0.667);
  const defaultLengthScale = Number(modelConfig?.inference?.length_scale ?? 1.0);
  const defaultNoiseW = Number(modelConfig?.inference?.noise_w ?? 0.8);

  const clamp = (val, fallback, min, max) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  const noiseScale = customScales
    ? clamp(customScales.noiseScale, defaultNoiseScale, 0.45, 0.85)
    : defaultNoiseScale;
  const lengthScale = customScales
    ? clamp(customScales.lengthScale, defaultLengthScale, 0.76, 1.36)
    : defaultLengthScale;
  const noiseW = customScales
    ? clamp(customScales.noiseW, defaultNoiseW, 0.55, 1.00)
    : defaultNoiseW;

  return { noiseScale, lengthScale, noiseW };
}

async function runOnnxForPhonemeIds(phonemeIds, runId, customScales = null, diagMeta = null) {
  const enqueuedPerfMs = performance.now();
  const workerRecvEpochMs =
    diagMeta && Number(diagMeta.workerRecvEpochMs) > 0
      ? Number(diagMeta.workerRecvEpochMs)
      : nowEpochMs();
  const mainSentEpochMs =
    diagMeta && Number(diagMeta.mainSentEpochMs) > 0 ? Number(diagMeta.mainSentEpochMs) : 0;

  return enqueueOnnxWork(async () => {
    if (isRunCancelled(runId)) {
      throw createCancelledError(runId);
    }

    const queueStartPerfMs = performance.now();
    const onnxQueueWaitMs = queueStartPerfMs - enqueuedPerfMs;
    const sessionCold = !(workerState.ortSession && workerState.modelConfig);

    const ensureStartPerfMs = performance.now();
    const { ort, ortSession, modelConfig } = await ensureOnnxSessionReady();
    const ensureSessionMs = performance.now() - ensureStartPerfMs;
    if (isRunCancelled(runId)) {
      throw createCancelledError(runId);
    }

    let inputTensor = null;
    let lengthsTensor = null;
    let scalesTensor = null;
    let sidTensor = null;
    let outputTensor = null;

    try {
      let results;
      let tensorPrepMs = 0;
      let onnxInferenceMs = 0;
      try {
        const tensorStartPerfMs = performance.now();
        const numSymbols = resolveModelNumSymbols(modelConfig);
        if (numSymbols !== null && Array.isArray(phonemeIds)) {
          for (let i = 0; i < phonemeIds.length; i += 1) {
            const id = Number(phonemeIds[i]);
            if (!Number.isInteger(id) || id < 0 || id >= numSymbols) {
              throw new Error(
                'Identifiant phonétique hors limites pour ' +
                  (workerState.loadedVoiceId || workerState.activeVoiceId) +
                  ' : idx=' +
                  id +
                  ' (attendu dans [0, ' +
                  (numSymbols - 1) +
                  ']).'
              );
            }
          }
        }
        const phonemeBigInts = BigInt64Array.from(phonemeIds, (id) => BigInt(id));
        inputTensor = new ort.Tensor('int64', phonemeBigInts, [1, phonemeBigInts.length]);
        lengthsTensor = new ort.Tensor(
          'int64',
          BigInt64Array.from([BigInt(phonemeBigInts.length)]),
          [1]
        );
        const { noiseScale, lengthScale, noiseW } = resolveSafeInferenceScales(
          modelConfig,
          customScales
        );
        scalesTensor = new ort.Tensor(
          'float32',
          new Float32Array([noiseScale, lengthScale, noiseW]),
          [3]
        );

        const feeds = {
          input: inputTensor,
          input_lengths: lengthsTensor,
          scales: scalesTensor,
        };
        if (Array.isArray(ortSession.inputNames) && ortSession.inputNames.includes('sid')) {
          const speakerMap = modelConfig && modelConfig.speaker_id_map;
          const defaultSid =
            speakerMap && typeof speakerMap === 'object'
              ? Number(Object.values(speakerMap)[0] ?? 0)
              : 0;
          sidTensor = new ort.Tensor('int64', BigInt64Array.from([BigInt(defaultSid)]), [1]);
          feeds.sid = sidTensor;
        }
        const runStartPerfMs = performance.now();
        tensorPrepMs = runStartPerfMs - tensorStartPerfMs;

        results = await ortSession.run(feeds);
        onnxInferenceMs = performance.now() - runStartPerfMs;
      } catch (inferErr) {
        throw wrapStageError('Inférence Tensor', inferErr);
      }

      if (isRunCancelled(runId)) {
        throw createCancelledError(runId);
      }

      const outKey =
        (Array.isArray(ortSession.outputNames) && ortSession.outputNames[0]) || 'output';
      outputTensor =
        (results && results[outKey]) || (results && Object.values(results)[0]) || null;

      let floatSamples;
      let extractPcmMs = 0;
      try {
        const extractStartPerfMs = performance.now();
        floatSamples = await extractNormalizedFloatSamples(outputTensor);
        extractPcmMs = performance.now() - extractStartPerfMs;
      } catch (extractErr) {
        throw wrapStageError('Encodage Audio', extractErr);
      }

      const sampleRate = Number(modelConfig?.audio?.sample_rate || 22050);
      const endPerfMs = performance.now();
      const rawPcmMs = (floatSamples.length / sampleRate) * 1000;
      return {
        samples: floatSamples,
        sampleRate,
        metrics: {
          phonemeCount: Array.isArray(phonemeIds) ? phonemeIds.length : 0,
          mainToWorkerMs:
            mainSentEpochMs > 0 ? Number(Math.max(0, workerRecvEpochMs - mainSentEpochMs).toFixed(2)) : 0,
          onnxQueueWaitMs: Number(onnxQueueWaitMs.toFixed(2)),
          sessionCold,
          ensureSessionMs: Number(ensureSessionMs.toFixed(2)),
          tensorPrepMs: Number(tensorPrepMs.toFixed(2)),
          onnxInferenceMs: Number(onnxInferenceMs.toFixed(2)),
          extractPcmMs: Number(extractPcmMs.toFixed(2)),
          workerTotalMs: Number((endPerfMs - enqueuedPerfMs).toFixed(2)),
          rawPcmMs: Number(rawPcmMs.toFixed(2)),
          workerSentEpochMs: nowEpochMs(),
          workerUptimeMs: Number(Math.max(0, nowEpochMs() - WORKER_STARTED_AT_EPOCH_MS).toFixed(1)),
          workerMsgSeq: diagMeta && diagMeta.workerMsgSeq ? diagMeta.workerMsgSeq : workerState.workerMsgSeq,
        },
      };
    } finally {
      [inputTensor, lengthsTensor, scalesTensor, sidTensor, outputTensor].forEach((tensor) => {
        if (tensor && typeof tensor.dispose === 'function') {
          try {
            tensor.dispose();
          } catch {
            // Ignore dispose failures
          }
        }
      });
    }
  });
}

async function handleWorkerInit(payload) {
  const forceReload = Boolean(payload && payload.forceReload);
  const verifyInference = Boolean(payload && payload.verifyInference);
  const requestedVoiceId = normalizePiperVoiceId(
    (payload && payload.voiceId) || workerState.activeVoiceId
  );
  const voiceChanged = requestedVoiceId !== workerState.loadedVoiceId;
  workerState.activeVoiceId = requestedVoiceId;

  if (forceReload || voiceChanged) {
    await resetSessionInternal();
  }

  const storedVoices = await getStoredVoicesMap();
  const stored = Boolean(storedVoices[requestedVoiceId]);
  if (!stored) {
    return { stored: false, voiceId: requestedVoiceId, storedVoices };
  }

  const { modelConfig } = await ensureOnnxSessionReady();
  await ensurePersistentPhonemizer();

  if (verifyInference) {
    const [phonemeIds] = await phonemizeChunksBatch(['Bonjour, ma voix est prête.'], modelConfig, null);
    const audio = await runOnnxForPhonemeIds(phonemeIds, null);
    if (!audio || !audio.samples || audio.samples.length === 0) {
      throw wrapStageError('Encodage Audio', new Error('La vérification audio Piper a échoué.'));
    }
  }

  const sampleRate = Number(modelConfig?.audio?.sample_rate || 22050);
  return { stored: true, voiceId: requestedVoiceId, storedVoices, sampleRate };
}

async function resetSessionInternal() {
  if (workerState.ortSession && typeof workerState.ortSession.release === 'function') {
    try {
      await workerState.ortSession.release();
    } catch {
      // Ignore release errors
    }
  }
  workerState.ortSession = null;
  workerState.ortSessionPromise = null;
  workerState.modelConfig = null;
  workerState.loadedVoiceId = null;
  invalidatePersistentPhonemizer();
}

self.addEventListener('message', async (event) => {
  const data = event.data || {};
  const id = data.id;
  const type = data.type;
  const payload = data.payload || {};
  const workerRecvEpochMs = nowEpochMs();
  workerState.workerMsgSeq += 1;
  const currentMsgSeq = workerState.workerMsgSeq;

  if (type === 'cancel') {
    markRunCancelled(payload.runId);
    return;
  }

  try {
    if (type === 'ping') {
      const sampleRate = Number(workerState.modelConfig?.audio?.sample_rate || 22050);
      self.postMessage({
        id,
        ok: true,
        result: {
          alive: true,
          voiceId: workerState.loadedVoiceId || workerState.activeVoiceId,
          hasSession: Boolean(workerState.ortSession && workerState.modelConfig),
          hasPhonemizer: Boolean(workerState.persistentPhonemizer),
          sampleRate,
          workerUptimeMs: Number(Math.max(0, nowEpochMs() - WORKER_STARTED_AT_EPOCH_MS).toFixed(1)),
          workerMsgSeq: currentMsgSeq,
        },
      });
      return;
    }

    if (type === 'init') {
      const result = await handleWorkerInit(payload);
      self.postMessage({ id, ok: true, result });
      return;
    }

    if (type === 'resetSession') {
      await resetSessionInternal();
      self.postMessage({ id, ok: true, result: { reset: true } });
      return;
    }

    if (type === 'phonemizeBatch') {
      const runId = payload.runId;
      const chunks = payload.chunks || [];
      const mainSentEpochMs = Number(payload.mainSentEpochMs || 0);
      const sessionColdBeforeBatch = !(workerState.ortSession && workerState.modelConfig);
      const ensureStartMs = performance.now();
      const { modelConfig } = await ensureOnnxSessionReady();
      const ensureSessionBeforePhonemizeMs = Number((performance.now() - ensureStartMs).toFixed(2));
      const { phonemeIdsPerChunk, phonemesPerChunk, phonemizeStats, phonemizeBatchTotalMs } =
        await phonemizeChunksBatchWithMetrics(chunks, modelConfig, runId);
      const sampleRate = Number(modelConfig?.audio?.sample_rate || 22050);
      self.postMessage({
        id,
        ok: true,
        result: {
          phonemeIdsPerChunk,
          phonemesPerChunk,
          sampleRate,
          phonemizeStats,
          phonemizeBatchTotalMs,
          sessionColdBeforeBatch,
          ensureSessionBeforePhonemizeMs,
          mainToWorkerPhonemizeMs:
            mainSentEpochMs > 0
              ? Number(Math.max(0, workerRecvEpochMs - mainSentEpochMs).toFixed(2))
              : 0,
          workerSentEpochMs: nowEpochMs(),
          workerUptimeMs: Number(Math.max(0, nowEpochMs() - WORKER_STARTED_AT_EPOCH_MS).toFixed(1)),
          workerMsgSeq: currentMsgSeq,
        },
      });
      return;
    }

    if (type === 'synthesizeFromPhonemeIds') {
      const runId = payload.runId;
      const phonemeIds = payload.phonemeIds || [];
      const customScales = payload.scales || null;
      const { samples, sampleRate, metrics } = await runOnnxForPhonemeIds(
        phonemeIds,
        runId,
        customScales,
        {
          mainSentEpochMs: payload.mainSentEpochMs,
          workerRecvEpochMs,
          workerMsgSeq: currentMsgSeq,
        }
      );
      const samplesBuffer = samples.buffer;
      self.postMessage(
        { id, ok: true, result: { samplesBuffer, sampleRate, metrics } },
        [samplesBuffer]
      );
      return;
    }

    if (type === 'synthesizeText') {
      const runId = payload.runId;
      const text = payload.text || '';
      const customScales = payload.scales || null;
      const { modelConfig } = await ensureOnnxSessionReady();
      const [phonemeIds] = await phonemizeChunksBatch([text], modelConfig, runId);
      const { samples, sampleRate } = await runOnnxForPhonemeIds(
        phonemeIds,
        runId,
        customScales
      );
      const samplesBuffer = samples.buffer;
      self.postMessage(
        { id, ok: true, result: { samplesBuffer, sampleRate } },
        [samplesBuffer]
      );
      return;
    }

    throw new Error('Commande Worker Piper inconnue : ' + type);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      cancelled: Boolean(err && err.cancelled),
      error: (err && (err.message || String(err))) || 'Erreur Worker Piper inconnue.',
    });
  }
});
