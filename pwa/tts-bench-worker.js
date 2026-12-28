/* Worker isolé pour le laboratoire vocal (Kitten TTS 2 Pico int4 / Amelie, 24 kHz).
 * - Aucun téléchargement distant (OPFS local uniquement).
 * - Réutilise onnxruntime-web 1.20.1 déjà présent dans ./vendor/ort/ (mono-thread).
 * - Ne réutilise PAS automatiquement le phonémiseur Piper tant que la compatibilité
 *   avec vocab.json de Kitten Pico n'a pas été vérifiée expérimentalement.
 * - Ne modifie ni n'importe aucun fichier applicatif de Pauline.
 */

const ORT_VERSION = '1.20.1';
const ORT_DIST_BASE = new URL('./vendor/ort/', import.meta.url).href;
const ORT_ESM_URL = ORT_DIST_BASE + 'ort.wasm.min.mjs';
const KITTEN_OPFS_DIR = 'kitten-tts-pico-fr';
const KITTEN_EXPECTED_FILES = {
  model: 'kitten_tts_2_pico_fr_int4.onnx',
  config: 'config.json',
  vocab: 'vocab.json',
  voiceCandidates: ['amelie.voice.bin', 'amelie.voice.json', 'voices_fr.npz'],
  phonemizerManifest: 'g2p_fr_compat.json',
};
const KITTEN_VOICE_BIN_NAME = 'amelie.voice.bin';
const KITTEN_VOICE_ROWS = 510;
const KITTEN_VOICE_COLS = 256;
const KITTEN_VOICE_BYTES = KITTEN_VOICE_ROWS * KITTEN_VOICE_COLS * 4;

const workerState = {
  startedAtMs: Date.now(),
  ortModule: null,
  ortSession: null,
  modelConfig: null,
  vocab: null,
  voiceFormat: null,
  phonemizerReady: false,
  storageInfo: null,
};

function readWorkerJsMemory() {
  const mem =
    typeof self !== 'undefined' &&
    self.performance &&
    self.performance.memory
      ? self.performance.memory
      : null;
  if (!mem) {
    return { available: false, reason: 'performance.memory indisponible dans ce Worker' };
  }
  return {
    available: true,
    scope: 'worker_js_heap_only',
    usedJSHeapSize: Number(mem.usedJSHeapSize || 0),
    totalJSHeapSize: Number(mem.totalJSHeapSize || 0),
    jsHeapSizeLimit: Number(mem.jsHeapSizeLimit || 0),
  };
}

async function inspectOpfsKittenFiles() {
  if (!self.navigator || !self.navigator.storage || typeof self.navigator.storage.getDirectory !== 'function') {
    return {
      opfsAvailable: false,
      dirName: KITTEN_OPFS_DIR,
      files: {},
      totalBytes: 0,
      missing: [
        KITTEN_EXPECTED_FILES.model,
        KITTEN_EXPECTED_FILES.config,
        KITTEN_EXPECTED_FILES.vocab,
        KITTEN_EXPECTED_FILES.voiceCandidates.join(' ou '),
      ],
      error: 'OPFS (Origin Private File System) indisponible dans ce Worker.',
    };
  }

  let dirHandle = null;
  try {
    const root = await self.navigator.storage.getDirectory();
    dirHandle = await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: false });
  } catch {
    return {
      opfsAvailable: true,
      dirExists: false,
      dirName: KITTEN_OPFS_DIR,
      files: {},
      totalBytes: 0,
      missing: [
        KITTEN_EXPECTED_FILES.model,
        KITTEN_EXPECTED_FILES.config,
        KITTEN_EXPECTED_FILES.vocab,
        KITTEN_EXPECTED_FILES.voiceCandidates.join(' ou '),
      ],
      voiceFound: null,
      phonemizerManifestFound: false,
    };
  }

  const files = {};
  let totalBytes = 0;
  if (typeof dirHandle.values === 'function') {
    for await (const entry of dirHandle.values()) {
      if (entry && entry.kind === 'file') {
        try {
          const f = await entry.getFile();
          files[entry.name] = Number(f.size || 0);
          totalBytes += Number(f.size || 0);
        } catch {
          files[entry.name] = null;
        }
      }
    }
  }

  const missing = [];
  if (typeof files[KITTEN_EXPECTED_FILES.model] !== 'number') {
    missing.push(KITTEN_EXPECTED_FILES.model);
  }
  if (typeof files[KITTEN_EXPECTED_FILES.config] !== 'number') {
    missing.push(KITTEN_EXPECTED_FILES.config);
  }
  if (typeof files[KITTEN_EXPECTED_FILES.vocab] !== 'number') {
    missing.push(KITTEN_EXPECTED_FILES.vocab);
  }
  const voiceFound =
    KITTEN_EXPECTED_FILES.voiceCandidates.find((name) => typeof files[name] === 'number') || null;
  if (!voiceFound) {
    missing.push(KITTEN_EXPECTED_FILES.voiceCandidates.join(' ou '));
  }
  const phonemizerManifestFound = typeof files[KITTEN_EXPECTED_FILES.phonemizerManifest] === 'number';
  let amelieBinStatus = {
    present: typeof files[KITTEN_VOICE_BIN_NAME] === 'number',
    valid: false,
    byteLength: typeof files[KITTEN_VOICE_BIN_NAME] === 'number' ? files[KITTEN_VOICE_BIN_NAME] : null,
    expectedBytes: KITTEN_VOICE_BYTES,
    error: null,
  };
  if (amelieBinStatus.present) {
    try {
      const fh = await dirHandle.getFileHandle(KITTEN_VOICE_BIN_NAME, { create: false });
      const buf = await (await fh.getFile()).arrayBuffer();
      const check = validateAmelieVoiceBin(buf);
      amelieBinStatus = {
        present: true,
        valid: check.ok,
        byteLength: check.byteLength,
        expectedBytes: KITTEN_VOICE_BYTES,
        rows: check.rows || null,
        cols: check.cols || null,
        min: typeof check.min === 'number' ? check.min : null,
        max: typeof check.max === 'number' ? check.max : null,
        error: check.error || null,
      };
    } catch (err) {
      amelieBinStatus.error = (err && (err.message || String(err))) || 'Lecture impossible.';
    }
  }
  let metadata = null;
  if (
    typeof files[KITTEN_EXPECTED_FILES.config] === 'number' ||
    typeof files[KITTEN_EXPECTED_FILES.vocab] === 'number'
  ) {
    metadata = await summarizeKittenMetadataFromDir(dirHandle, files);
  }

  return {
    opfsAvailable: true,
    dirExists: true,
    dirName: KITTEN_OPFS_DIR,
    files,
    totalBytes,
    missing,
    voiceFound,
    amelieBinStatus,
    phonemizerManifestFound,
    metadata,
  };
}

function validateAmelieVoiceBin(inputBuffer) {
  const bytes =
    inputBuffer instanceof Uint8Array
      ? inputBuffer
      : new Uint8Array(inputBuffer || new ArrayBuffer(0));
  if (bytes.byteLength !== KITTEN_VOICE_BYTES) {
    return {
      ok: false,
      byteLength: bytes.byteLength,
      error:
        'Taille amelie.voice.bin invalide : ' +
        bytes.byteLength +
        ' o (attendu : ' +
        KITTEN_VOICE_BYTES +
        ' o = 510 × 256 × 4 Float32).',
    };
  }
  const alignedBuf =
    bytes.byteOffset % 4 === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  const floats = new Float32Array(alignedBuf);
  let minVal = Infinity;
  let maxVal = -Infinity;
  let allZero = true;
  for (let i = 0; i < floats.length; i += 1) {
    const v = floats[i];
    if (!Number.isFinite(v)) {
      return {
        ok: false,
        byteLength: bytes.byteLength,
        error: 'Valeur non finie (NaN / Inf) détectée à l’index Float32 ' + i + '.',
      };
    }
    if (v !== 0) allZero = false;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  if (allZero) {
    return {
      ok: false,
      byteLength: bytes.byteLength,
      error: 'amelie.voice.bin ne contient que des zéros.',
    };
  }
  return {
    ok: true,
    rows: KITTEN_VOICE_ROWS,
    cols: KITTEN_VOICE_COLS,
    floatCount: floats.length,
    byteLength: bytes.byteLength,
    min: Number(minVal.toFixed(6)),
    max: Number(maxVal.toFixed(6)),
    error: null,
  };
}

function selectStyleRow(inputBuffer, tokenCount) {
  const check = validateAmelieVoiceBin(inputBuffer);
  if (!check.ok) {
    throw new Error('[Kitten voix Amelie] ' + check.error);
  }
  const bytes =
    inputBuffer instanceof Uint8Array
      ? inputBuffer
      : new Uint8Array(inputBuffer);
  const alignedBuf =
    bytes.byteOffset % 4 === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  const floats = new Float32Array(alignedBuf);
  const idx = Math.max(0, Math.min(Math.floor(Number(tokenCount) || 0), KITTEN_VOICE_ROWS - 1));
  const offset = idx * KITTEN_VOICE_COLS;
  return {
    rowIndex: idx,
    style: floats.slice(offset, offset + KITTEN_VOICE_COLS),
  };
}

function summarizeKittenMetadata(modelConfig, vocab) {
  const summary = {
    sampleRate: null,
    modelType: null,
    g2pDir: null,
    phonemizer: null,
    configKeys: [],
    tokenCount: null,
    zeroTokenKey: null,
    vocabSample: [],
    phonemizerHints: {},
  };
  if (modelConfig && typeof modelConfig === 'object' && !Array.isArray(modelConfig)) {
    const sr = Number(modelConfig.sample_rate || (modelConfig.audio && modelConfig.audio.sample_rate));
    if (Number.isFinite(sr) && sr > 0) summary.sampleRate = sr;
    if (typeof modelConfig.type === 'string') summary.modelType = modelConfig.type;
    if (typeof modelConfig.g2p_dir === 'string') summary.g2pDir = modelConfig.g2p_dir;
    if (typeof modelConfig.phonemizer === 'string') summary.phonemizer = modelConfig.phonemizer;
    summary.configKeys = Object.keys(modelConfig).slice(0, 40);
    const hintKeys = Object.keys(modelConfig).filter((k) =>
      /phonem|g2p|espeak|lang|frontend|normaliz|text/i.test(k)
    );
    for (let i = 0; i < hintKeys.length; i += 1) {
      const k = hintKeys[i];
      const v = modelConfig[k];
      if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        summary.phonemizerHints[k] = v;
      } else if (Array.isArray(v)) {
        summary.phonemizerHints[k] = v.slice(0, 12);
      } else if (typeof v === 'object') {
        summary.phonemizerHints[k] = Object.keys(v).slice(0, 12);
      }
    }
  }
  if (vocab && typeof vocab === 'object' && !Array.isArray(vocab)) {
    const keys = Object.keys(vocab);
    summary.tokenCount = keys.length;
    summary.vocabSample = keys.slice(0, 20);
    const zeroKey = keys.find((k) => vocab[k] === 0);
    if (typeof zeroKey === 'string') summary.zeroTokenKey = zeroKey;
  }
  return summary;
}

async function summarizeKittenMetadataFromDir(dirHandle, files) {
  let modelConfig = null;
  let vocab = null;
  if (typeof files[KITTEN_EXPECTED_FILES.config] === 'number') {
    try {
      const fh = await dirHandle.getFileHandle(KITTEN_EXPECTED_FILES.config);
      const text = await (await fh.getFile()).text();
      modelConfig = JSON.parse(text);
    } catch {
      modelConfig = null;
    }
  }
  if (typeof files[KITTEN_EXPECTED_FILES.vocab] === 'number') {
    try {
      const fh = await dirHandle.getFileHandle(KITTEN_EXPECTED_FILES.vocab);
      const text = await (await fh.getFile()).text();
      vocab = JSON.parse(text);
    } catch {
      vocab = null;
    }
  }
  return summarizeKittenMetadata(modelConfig, vocab);
}

async function readOpfsFile(fileName) {
  const root = await self.navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: false });
  const fh = await dir.getFileHandle(fileName);
  return fh.getFile();
}

async function ensureOrtConfigured() {
  if (workerState.ortModule) return workerState.ortModule;
  const imported = await import(ORT_ESM_URL);
  const ort =
    (imported && imported.InferenceSession && imported.Tensor && imported.env && imported.env.wasm && imported) ||
    (imported &&
      imported.default &&
      imported.default.InferenceSession &&
      imported.default.Tensor &&
      imported.default.env &&
      imported.default.env.wasm &&
      imported.default) ||
    null;
  if (!ort) {
    throw new Error(
      '[ORT ' + ORT_VERSION + '] Module ONNX Runtime Web introuvable ou incomplet dans ./vendor/ort/.'
    );
  }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = ORT_DIST_BASE;
  workerState.ortModule = ort;
  return ort;
}

async function resetSessionInternal() {
  if (workerState.ortSession && typeof workerState.ortSession.release === 'function') {
    try {
      await workerState.ortSession.release();
    } catch {
      // Ignore release failures
    }
  }
  workerState.ortSession = null;
  workerState.modelConfig = null;
  workerState.vocab = null;
  workerState.voiceFormat = null;
  workerState.phonemizerReady = false;
  return {
    reset: true,
    memory: readWorkerJsMemory(),
    note: 'Session ONNX libérée ; la mémoire linéaire WASM ne rétrécit qu’à la destruction du Worker (terminate).',
  };
}

async function handleInit() {
  const t0 = performance.now();
  const storage = await inspectOpfsKittenFiles();
  workerState.storageInfo = storage;

  if (!storage.opfsAvailable) {
    throw new Error('[Kitten OPFS] ' + (storage.error || 'OPFS indisponible sur ce navigateur.'));
  }

  if (!storage.dirExists || storage.missing.length > 0) {
    throw new Error(
      '[Kitten modèles absents] Aucun téléchargement automatique n’est activé. ' +
        'Placez les fichiers français vérifiés dans OPFS « ' +
        KITTEN_OPFS_DIR +
        '/ » : ' +
        storage.missing.join(', ') +
        '.'
    );
  }

  // Charge uniquement ORT Web 1.20.1 local (mono-thread, SIMD) et contourne uniquement
  // le bug de noms dupliqués GatherSliceToSplitFusion (Issue #24203) sans désactiver les autres optimisations
  const ort = await ensureOrtConfigured();
  const [modelFile, configFile, vocabFile] = await Promise.all([
    readOpfsFile(KITTEN_EXPECTED_FILES.model),
    readOpfsFile(KITTEN_EXPECTED_FILES.config),
    readOpfsFile(KITTEN_EXPECTED_FILES.vocab),
  ]);
  const [modelBuffer, configText, vocabText] = await Promise.all([
    modelFile.arrayBuffer(),
    configFile.text(),
    vocabFile.text(),
  ]);
  const modelConfig = JSON.parse(configText);
  const vocab = JSON.parse(vocabText);
  const modelBytes = new Uint8Array(modelBuffer);

  let ortSession;
  try {
    ortSession = await ort.InferenceSession.create(modelBytes, {
      executionProviders: ['wasm'],
      extra: {
        optimization: {
          disable_specified_optimizers: 'GatherSliceToSplitFusion',
        },
      },
    });
  } catch (err) {
    const detail = (err && (err.message || String(err))) || 'erreur inconnue';
    throw new Error(
      '[Kitten ONNX Runtime ' +
        ORT_VERSION +
        ' — échec de création de session (GatherSliceToSplitFusion désactivé)] ' +
        detail
    );
  }

  workerState.ortSession = ortSession;
  workerState.modelConfig = modelConfig;
  workerState.vocab = vocab;
  workerState.voiceFormat = storage.voiceFound;
  // Intentionnellement false tant qu'un phonémiseur français vérifié compatible avec vocab.json n'est pas fourni
  workerState.phonemizerReady = false;

  const inputNames = Array.isArray(ortSession.inputNames) ? ortSession.inputNames.slice() : [];
  const outputNames = Array.isArray(ortSession.outputNames) ? ortSession.outputNames.slice() : [];
  const expectedCandidateInputs = ['input_ids', 'style', 'speed'];
  const contractMatchesCandidates = expectedCandidateInputs.every((n) => inputNames.includes(n));

  const sampleRate = Number(modelConfig?.sample_rate || modelConfig?.audio?.sample_rate || 24000);
  const loadMs = Number((performance.now() - t0).toFixed(2));
  const blockers = [];
  const amelieBinOk = Boolean(storage.amelieBinStatus && storage.amelieBinStatus.valid);
  if (!amelieBinOk) {
    if (storage.amelieBinStatus && storage.amelieBinStatus.present && storage.amelieBinStatus.error) {
      blockers.push('amelie.voice.bin invalide : ' + storage.amelieBinStatus.error);
    } else if (storage.voiceFound === 'voices_fr.npz') {
      blockers.push(
        'voices_fr.npz détecté : cliquez sur « Extraire Amelie (amelie.voice.bin) » pour produire et valider les 522 240 octets Float32 (510 × 256).'
      );
    } else {
      blockers.push('Fichier de voix Amelie (amelie.voice.bin) absent ou non validé.');
    }
  }
  if (!storage.phonemizerManifestFound) {
    blockers.push(
      'Phonémiseur français compatible Kitten non validé : parité IPA entre espeak-ng / ressources g2p/ et vocab.json non démontrée. Synthèse maintenue bloquée.'
    );
  }
  if (!contractMatchesCandidates) {
    blockers.push(
      'Contrat d’entrées ONNX inattendu : ' +
        JSON.stringify(inputNames) +
        ' (candidats attendus : input_ids, style, speed).'
    );
  }

  return {
    loaded: true,
    inferenceReady: false,
    sampleRate,
    loadMs,
    inputNames,
    outputNames,
    onnxContract: {
      inputNames,
      outputNames,
      expectedCandidateInputs,
      contractMatchesCandidates,
    },
    metadata: summarizeKittenMetadata(modelConfig, vocab),
    storage,
    blockers,
    memory: readWorkerJsMemory(),
  };
}

self.addEventListener('message', async (event) => {
  const data = event.data || {};
  const id = data.id;
  const type = data.type;

  try {
    if (type === 'ping') {
      self.postMessage({
        id,
        ok: true,
        result: {
          alive: true,
          engine: 'kitten-pico-amelie',
          ortVersion: ORT_VERSION,
          hasSession: Boolean(workerState.ortSession),
          phonemizerReady: workerState.phonemizerReady,
          voiceFormat: workerState.voiceFormat,
          uptimeMs: Math.max(0, Date.now() - workerState.startedAtMs),
          memory: readWorkerJsMemory(),
        },
      });
      return;
    }

    if (type === 'inspectStorage') {
      const storage = await inspectOpfsKittenFiles();
      workerState.storageInfo = storage;
      self.postMessage({
        id,
        ok: true,
        result: { storage, memory: readWorkerJsMemory() },
      });
      return;
    }

    if (type === 'inspectAmelieBin') {
      const f = await readOpfsFile(KITTEN_VOICE_BIN_NAME);
      const buf = await f.arrayBuffer();
      const validation = validateAmelieVoiceBin(buf);
      self.postMessage({
        id,
        ok: true,
        result: { validation, memory: readWorkerJsMemory() },
      });
      return;
    }

    if (type === 'init') {
      const result = await handleInit();
      self.postMessage({ id, ok: true, result });
      return;
    }

    if (type === 'resetSession') {
      const result = await resetSessionInternal();
      self.postMessage({ id, ok: true, result });
      return;
    }

    if (type === 'synthesizeText') {
      if (!workerState.ortSession) {
        throw new Error(
          '[Kitten] Session ONNX non initialisée. Cliquez sur « Charger Kitten Pico Amelie » après ajout des modèles OPFS.'
        );
      }
      if (!workerState.phonemizerReady) {
        throw new Error(
          '[Kitten phonémiseur non validé] La session ONNX est chargée, mais la synthèse est volontairement bloquée tant que la parité du phonémiseur français (espeak-ng / ressources g2p/ ↔ vocab.json) et la validation du contrat exact du graphe sur le modèle réel ne sont pas établies. Aucune fausse audio n’est générée.'
        );
      }
      throw new Error('[Kitten] Synthèse Amelie non activée.');
    }

    throw new Error('[Kitten Worker] Commande inconnue : ' + String(type));
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: (err && (err.message || String(err))) || 'Erreur Worker Kitten inconnue.',
      memory: readWorkerJsMemory(),
    });
  }
});
