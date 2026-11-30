/* Isolated Pocket TTS French (french_24l) prototype Web Worker.
 * Runs ONNX Runtime Web 1.20.1 in single-thread WASM (no SharedArrayBuffer needed),
 * downloads only the 4 inference ONNX graphs on demand into OPFS ('pocket-tts-fr/'),
 * loads only one precomputed voice state (Fantine or Estelle) at a time, and supports
 * cancellation + explicit session/memory release.
 */

const ORT_DIST_BASE = new URL('./vendor/ort/', import.meta.url).href;
const ORT_ESM_URL = ORT_DIST_BASE + 'ort.wasm.min.mjs';
const ASSETS_BASE = new URL('./pocket-assets/', import.meta.url).href;
const HF_REPO_BASE = 'https://huggingface.co/prasadvittaldev/pocket-tts-french-onnx-int4/resolve/main/';
const OPFS_DIR_NAME = 'pocket-tts-fr';

const MODEL_FILES = [
  { key: 'text', name: 'text_conditioner.onnx', expectedBytes: 16388344 },
  { key: 'flow', name: 'flow_lm_flow_int8.onnx', expectedBytes: 9962530 },
  { key: 'dec', name: 'mimi_decoder_int8.onnx', expectedBytes: 22684077 },
  { key: 'main', name: 'flow_lm_main_int4.onnx', expectedBytes: 162867665 },
];

const VOICE_FILES = {
  fantine: {
    id: 'fantine',
    label: 'Fantine',
    license: 'CC-BY-4.0 (Kyutai / CSTR VCTK p244_023_enhanced)',
    meta: 'fantine.voice.json',
    bin: 'fantine.voice.bin',
  },
  estelle: {
    id: 'estelle',
    label: 'Estelle',
    license: 'CC0 (Kyutai / Unmute developpeuse-3)',
    meta: 'estelle.voice.json',
    bin: 'estelle.voice.bin',
  },
};

const state = {
  ort: null,
  bundle: null,
  tokenizer: null,
  sessions: null, // { text, flow, dec, main }
  sessionsLoadingPromise: null,
  loadedVoiceId: null,
  loadedVoice: null, // { meta, buffer }
  activeRunId: 0,
  cancelledRunIds: new Set(),
  stage: 'idle',
};

function post(type, payload = {}) {
  self.postMessage({ type, ...payload });
}

function setStage(stage) {
  state.stage = stage;
  post('stage', { stage });
}

function makeCancelledError(runId) {
  const err = new Error('Synthèse arrêtée (run ' + runId + ').');
  err.cancelled = true;
  return err;
}

function isCancelled(runId) {
  return runId !== undefined && runId !== null && state.cancelledRunIds.has(runId);
}

function markCancelled(runId) {
  if (runId === undefined || runId === null) return;
  state.cancelledRunIds.add(runId);
  if (state.cancelledRunIds.size > 32) {
    const first = state.cancelledRunIds.values().next().value;
    state.cancelledRunIds.delete(first);
  }
}

async function getMemorySnapshot() {
  let storageEstimate = null;
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      storageEstimate = {
        usageMB: Math.round(((est.usage || 0) / 1048576) * 10) / 10,
        quotaMB: Math.round(((est.quota || 0) / 1048576) * 10) / 10,
      };
    }
  } catch {
    // Ignore storage estimate failure
  }

  let jsHeapMB = null;
  let jsHeapLimitMB = null;
  try {
    if (self.performance && self.performance.memory) {
      jsHeapMB = Math.round((self.performance.memory.usedJSHeapSize / 1048576) * 10) / 10;
      jsHeapLimitMB = Math.round((self.performance.memory.jsHeapSizeLimit / 1048576) * 10) / 10;
    }
  } catch {
    // Ignore non-standard performance.memory errors
  }

  return {
    deviceMemoryGB: typeof navigator !== 'undefined' && navigator.deviceMemory ? navigator.deviceMemory : null,
    cores: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : null,
    jsHeapMB,
    jsHeapLimitMB,
    storageEstimate,
    sessionsLoaded: Boolean(state.sessions),
    loadedVoiceId: state.loadedVoiceId,
  };
}

async function ensureOrt() {
  if (state.ort) return state.ort;
  const mod = await import(ORT_ESM_URL);
  const ort = mod && mod.InferenceSession ? mod : mod && mod.default;
  if (!ort || !ort.InferenceSession || !ort.Tensor || !ort.env || !ort.env.wasm) {
    throw new Error('ONNX Runtime Web (1.20.1) invalide ou incomplet.');
  }
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = ORT_DIST_BASE;
  state.ort = ort;
  return ort;
}

async function ensureBundleAndTokenizer() {
  if (!state.bundle) {
    const res = await fetch(ASSETS_BASE + 'bundle.json', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Impossible de charger pocket-assets/bundle.json (' + res.status + ').');
    state.bundle = await res.json();
  }
  if (!state.tokenizer) {
    const res = await fetch(ASSETS_BASE + 'tokenizer.json', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('Impossible de charger pocket-assets/tokenizer.json (' + res.status + ').');
    const raw = await res.json();
    const pieceToId = new Map();
    const scores = new Map();
    raw.pieces.forEach((item, idx) => {
      pieceToId.set(item.p, idx);
      scores.set(item.p, item.s);
    });
    state.tokenizer = {
      pieceToId,
      scores,
      unkId: raw.unk_id ?? 0,
      addDummyPrefix: raw.add_dummy_prefix !== false,
      removeExtraWhitespaces: raw.remove_extra_whitespaces !== false,
    };
  }
  return { bundle: state.bundle, tokenizer: state.tokenizer };
}

async function getOpfsDir(create = false) {
  if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
    throw new Error('OPFS (Origin Private File System) indisponible dans ce navigateur.');
  }
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR_NAME, { create });
}

async function inspectOpfsStatus() {
  try {
    const dir = await getOpfsDir(false);
    const files = [];
    let totalBytes = 0;
    for (const model of MODEL_FILES) {
      try {
        const handle = await dir.getFileHandle(model.name, { create: false });
        const file = await handle.getFile();
        const valid = file.size >= model.expectedBytes * 0.95;
        files.push({ name: model.name, size: file.size, expectedBytes: model.expectedBytes, valid });
        if (valid) totalBytes += file.size;
      } catch {
        files.push({ name: model.name, size: 0, expectedBytes: model.expectedBytes, valid: false });
      }
    }
    const ready = files.every((f) => f.valid);
    return { ready, totalBytes, files, opfsSupported: true };
  } catch (err) {
    if (err && err.name === 'NotFoundError') {
      return {
        ready: false,
        totalBytes: 0,
        files: MODEL_FILES.map((m) => ({ name: m.name, size: 0, expectedBytes: m.expectedBytes, valid: false })),
        opfsSupported: true,
      };
    }
    return {
      ready: false,
      totalBytes: 0,
      files: [],
      opfsSupported: false,
      error: err ? String(err.message || err) : 'OPFS inaccessible',
    };
  }
}

async function writeOpfsFileAtomic(dir, filename, uint8Data) {
  const partName = filename + '.part';
  const partHandle = await dir.getFileHandle(partName, { create: true });
  if (typeof partHandle.createWritable === 'function') {
    const writable = await partHandle.createWritable();
    try {
      await writable.write(uint8Data);
      await writable.close();
    } catch (err) {
      try { await writable.abort(); } catch {}
      throw err;
    }
  } else if (typeof partHandle.createSyncAccessHandle === 'function') {
    const access = await partHandle.createSyncAccessHandle();
    try {
      access.truncate(0);
      access.write(uint8Data, { at: 0 });
      access.flush();
    } finally {
      access.close();
    }
  } else {
    throw new Error('Écriture OPFS non supportée sur ce navigateur.');
  }

  // Copy/move into final handle cleanly
  if (typeof partHandle.move === 'function') {
    try {
      await partHandle.move(filename);
      return;
    } catch {
      // Fallback to direct write if FileSystemHandle.move is unavailable/rejected
    }
  }
  const finalHandle = await dir.getFileHandle(filename, { create: true });
  if (typeof finalHandle.createWritable === 'function') {
    const writable = await finalHandle.createWritable();
    await writable.write(uint8Data);
    await writable.close();
  } else if (typeof finalHandle.createSyncAccessHandle === 'function') {
    const access = await finalHandle.createSyncAccessHandle();
    try {
      access.truncate(0);
      access.write(uint8Data, { at: 0 });
      access.flush();
    } finally {
      access.close();
    }
  }
  try { await dir.removeEntry(partName); } catch {}
}

async function readOpfsFileBytes(dir, filename) {
  const handle = await dir.getFileHandle(filename, { create: false });
  const file = await handle.getFile();
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

async function downloadEngineToOpfs() {
  setStage('demande stockage persistant');
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // Non-blocking
  }

  const dir = await getOpfsDir(true);
  const totalExpected = MODEL_FILES.reduce((sum, m) => sum + m.expectedBytes, 0);
  let cumulativeBytes = 0;

  // Check already valid files first
  const existingMap = new Map();
  for (const model of MODEL_FILES) {
    try {
      const fh = await dir.getFileHandle(model.name, { create: false });
      const f = await fh.getFile();
      if (f.size === model.expectedBytes) {
        existingMap.set(model.name, f.size);
        cumulativeBytes += f.size;
      }
    } catch {
      // Not cached yet
    }
  }

  post('download_progress', {
    loadedBytes: cumulativeBytes,
    totalBytes: totalExpected,
    pct: Math.round((cumulativeBytes / totalExpected) * 100),
    currentFile: 'Vérification OPFS…',
  });

  for (const model of MODEL_FILES) {
    if (existingMap.has(model.name)) {
      continue;
    }
    const url = HF_REPO_BASE + model.name + '?download=true';
    setStage('téléchargement ' + model.name);

    let res;
    try {
      res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    } catch (netErr) {
      throw new Error('Échec réseau pendant le téléchargement de ' + model.name + ' : ' + (netErr?.message || netErr));
    }
    if (!res.ok) {
      throw new Error('HTTP ' + res.status + ' sur ' + model.name);
    }

    const contentLength = Number(res.headers.get('content-length')) || model.expectedBytes;
    if (!res.body || typeof res.body.getReader !== 'function') {
      const arr = new Uint8Array(await res.arrayBuffer());
      cumulativeBytes += arr.byteLength;
      await writeOpfsFileAtomic(dir, model.name, arr);
      post('download_progress', {
        loadedBytes: cumulativeBytes,
        totalBytes: totalExpected,
        pct: Math.min(99, Math.round((cumulativeBytes / totalExpected) * 100)),
        currentFile: model.name,
      });
      continue;
    }

    const reader = res.body.getReader();
    const chunks = [];
    let fileReceived = 0;
    let lastReportAt = 0;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      fileReceived += value.byteLength;
      const now = Date.now();
      if (now - lastReportAt >= 120) {
        lastReportAt = now;
        const totalLoadedNow = cumulativeBytes + fileReceived;
        post('download_progress', {
          loadedBytes: totalLoadedNow,
          totalBytes: totalExpected,
          pct: Math.min(99, Math.round((totalLoadedNow / totalExpected) * 100)),
          currentFile: model.name + ' (' + (fileReceived / 1048576).toFixed(1) + ' / ' + (contentLength / 1048576).toFixed(1) + ' Mo)',
        });
      }
    }

    const merged = new Uint8Array(fileReceived);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    chunks.length = 0;

    if (fileReceived < model.expectedBytes * 0.95) {
      throw new Error('Fichier incomplet pour ' + model.name + ' (' + fileReceived + ' octets reçus).');
    }

    setStage('écriture OPFS ' + model.name);
    await writeOpfsFileAtomic(dir, model.name, merged);
    cumulativeBytes += fileReceived;
    post('download_progress', {
      loadedBytes: cumulativeBytes,
      totalBytes: totalExpected,
      pct: Math.min(100, Math.round((cumulativeBytes / totalExpected) * 100)),
      currentFile: model.name + ' enregistré dans OPFS',
    });
  }

  const status = await inspectOpfsStatus();
  if (!status.ready) {
    throw new Error('Vérification OPFS échouée après téléchargement.');
  }
  return status;
}

async function deleteOpfsModels() {
  await releaseAllResources();
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(OPFS_DIR_NAME, { recursive: true });
  } catch (err) {
    if (!err || err.name !== 'NotFoundError') throw err;
  }
  return inspectOpfsStatus();
}

async function ensureSessions(runId) {
  if (state.sessions) return state.sessions;
  if (state.sessionsLoadingPromise) return state.sessionsLoadingPromise;

  state.sessionsLoadingPromise = (async () => {
    const status = await inspectOpfsStatus();
    if (!status.ready) {
      throw new Error('Moteur Pocket TTS absent d\'OPFS. Clique d\'abord sur « Télécharger le moteur ».');
    }

    setStage('initialisation ONNX Runtime Web');
    const ort = await ensureOrt();
    await ensureBundleAndTokenizer();
    const dir = await getOpfsDir(false);

    const sessionOptions = {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    };

    const sessions = {};
    // Load sequentially so temporary Uint8Array buffers are GC-eligible between each model
    for (const model of MODEL_FILES) {
      if (isCancelled(runId)) throw makeCancelledError(runId);
      setStage('chargement session ' + model.name);
      post('status', { text: 'Chargement en mémoire : ' + model.name + '…' });
      let bytes = await readOpfsFileBytes(dir, model.name);
      sessions[model.key] = await ort.InferenceSession.create(bytes, sessionOptions);
      bytes = null;
    }

    if (isCancelled(runId)) {
      for (const s of Object.values(sessions)) {
        try { await s.release(); } catch {}
      }
      throw makeCancelledError(runId);
    }

    state.sessions = sessions;
    return sessions;
  })();

  try {
    return await state.sessionsLoadingPromise;
  } finally {
    state.sessionsLoadingPromise = null;
  }
}

async function ensureVoiceLoaded(voiceId) {
  const cfg = VOICE_FILES[voiceId];
  if (!cfg) throw new Error('Voix inconnue : ' + voiceId);

  if (state.loadedVoiceId === voiceId && state.loadedVoice) {
    return state.loadedVoice;
  }

  // Release previous voice before loading the new one
  if (state.loadedVoiceId && state.loadedVoiceId !== voiceId) {
    state.loadedVoiceId = null;
    state.loadedVoice = null;
  }

  setStage('chargement état vocal ' + cfg.label);
  const [metaRes, binRes] = await Promise.all([
    fetch(ASSETS_BASE + cfg.meta, { credentials: 'same-origin' }),
    fetch(ASSETS_BASE + cfg.bin, { credentials: 'same-origin' }),
  ]);
  if (!metaRes.ok || !binRes.ok) {
    throw new Error('Impossible de charger l\'état vocal ' + cfg.label + ' (' + metaRes.status + '/' + binRes.status + ').');
  }
  const meta = await metaRes.json();
  const binBuffer = await binRes.arrayBuffer();
  state.loadedVoiceId = voiceId;
  state.loadedVoice = { meta, binBuffer, cfg };
  return state.loadedVoice;
}

function releaseActiveVoice() {
  state.loadedVoiceId = null;
  state.loadedVoice = null;
}

async function releaseAllResources() {
  releaseActiveVoice();
  if (state.sessions) {
    const sessionsToClose = Object.values(state.sessions);
    state.sessions = null;
    for (const s of sessionsToClose) {
      try {
        if (s && typeof s.release === 'function') await s.release();
      } catch {
        // Ignore release error
      }
    }
  }
}

const _f32View = new Float32Array(1);
const _u32View = new Uint32Array(_f32View.buffer);

function float16ToFloat32(h) {
  const s = (h & 0x8000) << 16;
  let e = (h >> 10) & 0x1f;
  let m = h & 0x03ff;
  if (e === 0) {
    if (m === 0) {
      _u32View[0] = s;
      return _f32View[0];
    }
    while ((m & 0x0400) === 0) {
      m <<= 1;
      e -= 1;
    }
    e += 1;
    m &= ~0x0400;
  } else if (e === 31) {
    _u32View[0] = s | 0x7f800000 | (m << 13);
    return _f32View[0];
  }
  _u32View[0] = s | ((e + 112) << 23) | (m << 13);
  return _f32View[0];
}

function hydrateVoiceStateToFlowInputs(ort, voiceData) {
  const { meta, binBuffer } = voiceData;
  const view = new DataView(binBuffer);
  const flowState = {};
  let byteOffset = 0;

  for (const t of meta.tensors) {
    if (t.kind === 'kv') {
      const [kDim, bDim, maxCap, hDim, dDim] = t.shape;
      const vecLen = hDim * dDim;
      const fullArr = new Float32Array(kDim * bDim * maxCap * vecLen);
      fullArr.fill(NaN);
      const u16 = new Uint16Array(binBuffer, byteOffset, t.bytes / 2);
      let srcIdx = 0;
      for (let k = 0; k < kDim; k++) {
        for (let b = 0; b < bDim; b++) {
          for (let step = 0; step < t.used; step++) {
            const dstBase = ((k * bDim + b) * maxCap + step) * vecLen;
            for (let i = 0; i < vecLen; i++) {
              fullArr[dstBase + i] = float16ToFloat32(u16[srcIdx++]);
            }
          }
        }
      }
      flowState[t.name] = new ort.Tensor('float32', fullArr, t.shape);
      byteOffset += t.bytes;
    } else if (t.dtype === 'int64') {
      const stepVal = view.getBigInt64(byteOffset, true);
      const arr = new BigInt64Array([stepVal]);
      flowState[t.name] = new ort.Tensor('int64', arr, t.shape);
      byteOffset += t.bytes;
    } else {
      flowState[t.name] = new ort.Tensor('float32', new Float32Array(0), t.shape);
    }
  }
  return flowState;
}

function initManifestState(ort, manifest) {
  const out = {};
  for (const entry of manifest) {
    const size = entry.shape.reduce((acc, v) => acc * v, 1);
    if (entry.dtype === 'int64') {
      out[entry.input_name] = new ort.Tensor('int64', new BigInt64Array(size), entry.shape);
    } else if (entry.dtype === 'bool') {
      const arr = new Uint8Array(size);
      if (entry.fill === 'ones') arr.fill(1);
      out[entry.input_name] = new ort.Tensor('bool', arr, entry.shape);
    } else {
      const arr = new Float32Array(size);
      if (entry.fill === 'nan') arr.fill(NaN);
      else if (entry.fill === 'ones') arr.fill(1);
      out[entry.input_name] = new ort.Tensor('float32', arr, entry.shape);
    }
  }
  return out;
}

function updateStateFromOutputs(targetState, outputs, manifest) {
  for (const entry of manifest) {
    targetState[entry.input_name] = outputs[entry.output_name];
  }
}

function encodeSentencePiece(text, tok) {
  let s = text
    .normalize('NFKC')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/[\u200B-\u200F\u2028\u2029\uFEFF]/g, ' ');
  if (tok.removeExtraWhitespaces) s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/ /g, '▁');
  if (tok.addDummyPrefix && !s.startsWith('▁')) s = '▁' + s;
  if (!s) return [];

  let tokens = Array.from(s);
  for (;;) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const sc = tok.scores.get(tokens[i] + tokens[i + 1]);
      if (sc !== undefined && sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    tokens = tokens.slice(0, bestIdx).concat(tokens[bestIdx] + tokens[bestIdx + 1], tokens.slice(bestIdx + 2));
  }

  const ids = [];
  let prevUnk = false;
  const pushId = (id) => {
    const isUnk = id === tok.unkId;
    if (isUnk && prevUnk) return;
    ids.push(id);
    prevUnk = isUnk;
  };
  for (const piece of tokens) {
    const id = tok.pieceToId.get(piece);
    if (id !== undefined) pushId(id);
    else {
      for (const ch of Array.from(piece)) {
        const cid = tok.pieceToId.get(ch);
        pushId(cid !== undefined ? cid : tok.unkId);
      }
    }
  }
  return ids;
}

function prepareFrenchText(rawText, bundle) {
  let text = String(rawText || '').trim();
  // Replace characters absent from french_24l training config
  text = text
    .replace(/["“”„«»()[\]]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[:–—]/g, ',')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (bundle.remove_semicolons) {
    text = text.replace(/;/g, ',');
  }
  if (!text) throw new Error('Le texte à synthétiser est vide.');
  text = text[0].toUpperCase() + text.slice(1);
  if (/[\p{L}\p{N}]/u.test(text[text.length - 1])) {
    text += '.';
  }
  const wordCount = text.split(/\s+/).length;
  if (bundle.pad_with_spaces_for_short_inputs && wordCount < 5) {
    text = ' '.repeat(8) + text;
  }
  return {
    text,
    framesAfterEos: bundle.model_recommended_frames_after_eos ?? ((wordCount <= 4 ? 3 : 1) + 2),
  };
}

function splitIntoChunks(rawText, bundle, tok) {
  const maxTokens = bundle.max_token_per_chunk || 50;
  const cleaned = prepareFrenchText(rawText, bundle).text;
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const merged = [];
  let current = '';
  for (const sentence of sentences.length ? sentences : [cleaned]) {
    const candidate = current ? current + ' ' + sentence : sentence;
    if (current && encodeSentencePiece(candidate, tok).length > maxTokens) {
      merged.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) merged.push(current);

  const finalChunks = [];
  for (const seg of merged) {
    if (encodeSentencePiece(seg, tok).length <= maxTokens) {
      finalChunks.push(seg);
      continue;
    }
    let sub = '';
    for (const part of seg.split(/(?<=[,;:])\s+/)) {
      const candidate = sub ? sub + ' ' + part : part;
      if (sub && encodeSentencePiece(candidate, tok).length > maxTokens) {
        finalChunks.push(sub);
        sub = part;
      } else {
        sub = candidate;
      }
    }
    if (sub) finalChunks.push(sub);
  }
  return finalChunks;
}

function randn() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

async function synthesizeText({ runId, voiceId, text }) {
  const tTotal0 = performance.now();
  const sessions = await ensureSessions(runId);
  if (isCancelled(runId)) throw makeCancelledError(runId);

  const voiceData = await ensureVoiceLoaded(voiceId);
  if (isCancelled(runId)) throw makeCancelledError(runId);

  const ort = state.ort;
  const bundle = state.bundle;
  const tok = state.tokenizer;

  const chunks = splitIntoChunks(text, bundle, tok);
  const pcmSegments = [];
  let totalFrames = 0;
  let totalArMs = 0;
  let totalDecMs = 0;
  const temperature = 0.5;
  const lsdSteps = 1;
  const dt = 1.0 / lsdSteps;
  const eosThreshold = -4.0;
  const emptyText = new ort.Tensor('float32', new Float32Array(0), [1, 0, bundle.conditioning_dim]);

  const tGenStart = performance.now();

  for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
    if (isCancelled(runId)) throw makeCancelledError(runId);
    const chunkInfo = prepareFrenchText(chunks[cIdx], bundle);
    const tokenIds = encodeSentencePiece(chunkInfo.text, tok);

    setStage('conditionnement voix & texte (' + (cIdx + 1) + '/' + chunks.length + ')');
    const flowState = hydrateVoiceStateToFlowInputs(ort, voiceData);

    const textRes = await sessions.text.run({
      token_ids: new ort.Tensor('int64', BigInt64Array.from(tokenIds.map(BigInt)), [1, tokenIds.length]),
    });
    const textEmb = textRes[sessions.text.outputNames[0]];

    const condOut = await sessions.main.run({
      sequence: new ort.Tensor('float32', new Float32Array(0), [1, 0, bundle.latent_dim]),
      text_embeddings: textEmb,
      ...flowState,
    });
    updateStateFromOutputs(flowState, condOut, bundle.flow_lm_state_manifest);

    let currLatent = new ort.Tensor('float32', new Float32Array(bundle.latent_dim).fill(NaN), [1, 1, bundle.latent_dim]);
    const maxFrames = Math.ceil((tokenIds.length / 3 + 2) * bundle.frame_rate) + 18;
    const latents = [];
    let eosStep = null;

    setStage('génération latente (' + (cIdx + 1) + '/' + chunks.length + ')');
    const tAr0 = performance.now();

    for (let step = 0; step < maxFrames; step++) {
      if (isCancelled(runId)) throw makeCancelledError(runId);

      const mainOut = await sessions.main.run({
        sequence: currLatent,
        text_embeddings: emptyText,
        ...flowState,
      });
      const conditioning = mainOut[sessions.main.outputNames[0]];
      const eosLogit = mainOut[sessions.main.outputNames[1]].data[0];
      updateStateFromOutputs(flowState, mainOut, bundle.flow_lm_state_manifest);

      if (eosLogit > eosThreshold && eosStep === null) {
        eosStep = step;
      }
      if (eosStep !== null && step >= eosStep + chunkInfo.framesAfterEos) {
        break;
      }

      const std = Math.sqrt(temperature);
      let xArr = new Float32Array(bundle.latent_dim);
      for (let i = 0; i < xArr.length; i++) xArr[i] = randn() * std;

      for (let j = 0; j < lsdSteps; j++) {
        const s = j / lsdSteps;
        const flowOut = await sessions.flow.run({
          c: conditioning,
          s: new ort.Tensor('float32', Float32Array.from([s]), [1, 1]),
          t: new ort.Tensor('float32', Float32Array.from([s + dt]), [1, 1]),
          x: new ort.Tensor('float32', xArr, [1, bundle.latent_dim]),
        });
        const dir = flowOut[sessions.flow.outputNames[0]].data;
        const nextX = new Float32Array(bundle.latent_dim);
        for (let i = 0; i < nextX.length; i++) nextX[i] = xArr[i] + dir[i] * dt;
        xArr = nextX;
      }

      latents.push(xArr);
      currLatent = new ort.Tensor('float32', xArr, [1, 1, bundle.latent_dim]);

      if (step % 4 === 0) {
        post('generation_progress', {
          runId,
          voiceId,
          chunkIndex: cIdx + 1,
          chunkCount: chunks.length,
          step: step + 1,
          maxFrames,
        });
        // Yield briefly so cancel messages can be queued on main event loop
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    totalArMs += performance.now() - tAr0;
    totalFrames += latents.length;

    setStage('décodage audio Mimi (' + (cIdx + 1) + '/' + chunks.length + ')');
    const tDec0 = performance.now();
    const mimiState = initManifestState(ort, bundle.mimi_state_manifest);
    const decodeChunkSize = 15;

    for (let idx = 0; idx < latents.length; idx += decodeChunkSize) {
      if (isCancelled(runId)) throw makeCancelledError(runId);
      const sub = latents.slice(idx, idx + decodeChunkSize);
      const flat = new Float32Array(sub.length * bundle.latent_dim);
      sub.forEach((f, j) => flat.set(f, j * bundle.latent_dim));
      const decOut = await sessions.dec.run({
        latent: new ort.Tensor('float32', flat, [1, sub.length, bundle.latent_dim]),
        ...mimiState,
      });
      pcmSegments.push(new Float32Array(decOut[sessions.dec.outputNames[0]].data));
      updateStateFromOutputs(mimiState, decOut, bundle.mimi_state_manifest);
    }
    totalDecMs += performance.now() - tDec0;
  }

  const totalSamples = pcmSegments.reduce((sum, seg) => sum + seg.length, 0);
  const pcm = new Float32Array(totalSamples);
  let cursor = 0;
  for (const seg of pcmSegments) {
    pcm.set(seg, cursor);
    cursor += seg.length;
  }

  const genMs = Math.round(performance.now() - tGenStart);
  const totalWithLoadMs = Math.round(performance.now() - tTotal0);
  const audioDurationSec = totalSamples / bundle.sample_rate;
  const memory = await getMemorySnapshot();
  setStage('idle');

  self.postMessage(
    {
      type: 'synthesized',
      runId,
      voiceId,
      voiceLabel: voiceData.cfg.label,
      voiceLicense: voiceData.cfg.license,
      sampleRate: bundle.sample_rate,
      pcm,
      frames: totalFrames,
      chunks: chunks.length,
      audioDurationSec,
      genMs,
      arMs: Math.round(totalArMs),
      decMs: Math.round(totalDecMs),
      totalWithLoadMs,
      memory,
    },
    [pcm.buffer]
  );
}

self.onerror = (event) => {
  post('fatal_error', {
    stage: state.stage,
    message: 'Erreur interne Worker à [' + state.stage + '] : ' + (event?.message || event),
  });
};

self.onunhandledrejection = (event) => {
  post('fatal_error', {
    stage: state.stage,
    message: 'Rejet asynchrone Worker à [' + state.stage + '] : ' + (event?.reason?.message || event?.reason || event),
  });
};

self.onmessage = async (event) => {
  const msg = event.data || {};
  try {
    if (msg.type === 'check_status') {
      const opfs = await inspectOpfsStatus();
      const memory = await getMemorySnapshot();
      post('status_result', { opfs, memory });
      return;
    }

    if (msg.type === 'download') {
      const opfs = await downloadEngineToOpfs();
      const memory = await getMemorySnapshot();
      setStage('idle');
      post('download_done', { opfs, memory });
      return;
    }

    if (msg.type === 'delete_opfs') {
      const opfs = await deleteOpfsModels();
      const memory = await getMemorySnapshot();
      setStage('idle');
      post('deleted_opfs', { opfs, memory });
      return;
    }

    if (msg.type === 'cancel') {
      markCancelled(msg.runId ?? state.activeRunId);
      releaseActiveVoice();
      const memory = await getMemorySnapshot();
      post('cancelled', { runId: msg.runId ?? state.activeRunId, memory });
      return;
    }

    if (msg.type === 'release') {
      markCancelled(state.activeRunId);
      await releaseAllResources();
      const memory = await getMemorySnapshot();
      setStage('idle');
      post('released', { memory });
      return;
    }

    if (msg.type === 'synthesize') {
      state.activeRunId = msg.runId;
      await synthesizeText({
        runId: msg.runId,
        voiceId: msg.voiceId,
        text: msg.text,
      });
    }
  } catch (err) {
    if (err && err.cancelled) {
      const memory = await getMemorySnapshot();
      setStage('idle');
      post('cancelled', { runId: msg.runId ?? state.activeRunId, memory });
      return;
    }
    const memory = await getMemorySnapshot();
    setStage('error');
    post('error', {
      runId: msg.runId,
      stage: state.stage,
      message: '[' + state.stage + '] ' + (err && err.message ? err.message : String(err)),
      memory,
    });
  }
};
