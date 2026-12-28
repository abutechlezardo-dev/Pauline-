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
    phonemizerManifestFound,
    metadata,
  };
}

function summarizeKittenMetadata(modelConfig, vocab) {
  const summary = {
    sampleRate: null,
    modelType: null,
    tokenCount: null,
    phonemizerHints: {},
  };
  if (modelConfig && typeof modelConfig === 'object' && !Array.isArray(modelConfig)) {
    const sr = Number(modelConfig.sample_rate || (modelConfig.audio && modelConfig.audio.sample_rate));
    if (Number.isFinite(sr) && sr > 0) summary.sampleRate = sr;
    if (typeof modelConfig.type === 'string') summary.modelType = modelConfig.type;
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
    summary.tokenCount = Object.keys(vocab).length;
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

  const sampleRate = Number(modelConfig?.sample_rate || modelConfig?.audio?.sample_rate || 24000);
  const loadMs = Number((performance.now() - t0).toFixed(2));
  const blockers = [];
  if (storage.voiceFound === 'voices_fr.npz') {
    blockers.push(
      'voices_fr.npz détecté : un extracteur NPZ→Float32Array pour la seule voix Amelie (amelie.voice.bin) est requis avant synthèse.'
    );
  }
  if (!storage.phonemizerManifestFound) {
    blockers.push(
      'Phonémiseur français compatible Kitten non validé : le phonémiseur Piper n’est PAS réutilisé automatiquement sans vérification de parité avec vocab.json.'
    );
  }

  return {
    loaded: true,
    inferenceReady: blockers.length === 0 && workerState.phonemizerReady,
    sampleRate,
    loadMs,
    inputNames: Array.isArray(ortSession.inputNames) ? ortSession.inputNames.slice() : [],
    outputNames: Array.isArray(ortSession.outputNames) ? ortSession.outputNames.slice() : [],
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
          '[Kitten phonémiseur non validé] La session ONNX est chargée, mais la synthèse est bloquée tant que la parité du phonémiseur français avec vocab.json de Kitten Pico et le format de l’embedding Amelie ne sont pas validés (Phase 2). Aucune fausse audio n’est générée et le phonémiseur Piper n’est pas réutilisé sans vérification.'
        );
      }
      throw new Error('[Kitten] Pipeline de synthèse Amelie en attente de validation Phase 2.');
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
