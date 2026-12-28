/* Laboratoire vocal indépendant : Piper fr_FR-siwis-low (16 kHz) vs Kitten TTS 2 Pico int4 / Amelie (24 kHz).
 * - Aucun chargement automatique au démarrage de la page.
 * - Aucun téléchargement distant, aucun accès micro, aucun Service Worker modifié.
 * - Mode strictement exclusif : un seul Worker TTS actif à la fois.
 * - Aucune dépendance vers app.js, pauline-speech.js, pauline-context.js, sw.js ou index.html.
 */

const PIPER_WORKER_URL = './piper-worker.js';
const KITTEN_WORKER_URL = './tts-bench-worker.js';
const PIPER_VOICE_ID = 'fr_FR-siwis-low';
const PIPER_OPFS_DIR = 'piper';
const KITTEN_OPFS_DIR = 'kitten-tts-pico-fr';
const KNOWN_ASSET_BYTES = {
  ortWasmApprox: 11 * 1024 * 1024,
  piperPhonemizeWasm: 621 * 1024,
  piperPhonemizeData: 18 * 1024 * 1024,
};

// Liste blanche stricte des 4 fichiers Kitten TTS 2 Pico français (aucun SHA-256 de référence inventé)
export const KITTEN_IMPORT_ALLOWED_FILES = Object.freeze({
  'kitten_tts_2_pico_fr_int4.onnx': Object.freeze({ kind: 'onnx', minBytes: 100 * 1024 }),
  'config.json': Object.freeze({ kind: 'config', minBytes: 20 }),
  'vocab.json': Object.freeze({ kind: 'vocab', minBytes: 20 }),
  'voices_fr.npz': Object.freeze({ kind: 'npz', minBytes: 100 }),
});
// Alias stricts ajoutés par Firefox Android lors du téléchargement depuis Hugging Face
export const KITTEN_IMPORT_NAME_ALIASES = Object.freeze({
  'config.json.txt': 'config.json',
  'vocab.json.txt': 'vocab.json',
});
const KITTEN_IMPORT_FILENAMES = Object.keys(KITTEN_IMPORT_ALLOWED_FILES);

export const KITTEN_VOICE_BIN_NAME = 'amelie.voice.bin';
export const KITTEN_VOICE_EXPECTED_ROWS = 510;
export const KITTEN_VOICE_EXPECTED_COLS = 256;
export const KITTEN_VOICE_EXPECTED_BYTES = KITTEN_VOICE_EXPECTED_ROWS * KITTEN_VOICE_EXPECTED_COLS * 4;

// Corpus figé de exactement 30 phrases françaises identiques pour les deux moteurs
export const TEST_CORPUS_30 = [
  // Courtes (1–4)
  'Salut !',
  'Oui, je t’écoute.',
  'C’est parfait comme ça.',
  'Tu es déjà rentré ?',
  // Nombres (5–8)
  'Il reste 3 pommes et 12 abricots dans le panier.',
  'La facture s’élève à 47,80 euros pour deux personnes.',
  'Nous sommes arrivés en 2e position sur 150 participants.',
  'La température est descendue à moins 4 degrés cette nuit.',
  // Dates et heures (9–12)
  'Nous avons rendez-vous le lundi 14 septembre 2026 à 18 h 30.',
  'Le réveil sonne à 6 h 45, mais je préfère me lever vers 7 h 10.',
  'Le passage à l’heure d’été aura lieu le dimanche 29 mars à 2 heures du matin.',
  'On se retrouve demain matin, entre 9 h 15 et 9 h 45, devant la boulangerie.',
  // Accents et élisions (13–16)
  'Élodie préfère l’été, l’odeur du café fraîchement moulu et les après-midis à l’ombre.',
  'J’ai oublié qu’il m’avait prêté l’œuvre complète dès l’automne dernier.',
  'L’élève était très ému d’avoir réussi l’épreuve grâce à sa détermination.',
  'C’est l’idée d’un cœur généreux qui n’hésite jamais à aider l’autre.',
  // Liaisons (17–20)
  'Les enfants sont très heureux d’aller voir leurs amis cet après-midi.',
  'C’est un petit effort, mais il est vraiment important pour nous deux.',
  'Nous avons attendu deux heures avant qu’ils arrivent enfin chez eux.',
  'Un ancien hôtel accueille les artistes français et étrangers chaque été.',
  // Questions (21–24)
  'Comment s’est passée ta journée au travail aujourd’hui ?',
  'Tu préfères qu’on dîne tranquillement ici ou qu’on sorte prendre l’air ?',
  'Est-ce que tu as bien pensé à prendre ton parapluie avant de partir ?',
  'Qu’est-ce qui te ferait le plus plaisir ce week-end ?',
  // Phrases affectueuses et conversations naturelles (25–28)
  'Coucou mon cœur, j’avais vraiment envie d’entendre ta voix quelques minutes.',
  'Ne t’inquiète pas, prends tout ton temps et profite bien de ta pause.',
  'J’ai pensé à toi tout à l’heure en écoutant un morceau que tu adores.',
  'C’est tellement rassurant de savoir qu’on peut se parler simplement, sans se presser.',
  // Phrases longues (29–30)
  'Quand je rentre le soir après une longue journée, j’aime bien me poser tranquillement avec une boisson chaude, regarder la pluie tomber derrière la fenêtre et te raconter tous les petits détails qui m’ont fait sourire.',
  'Même si la semaine a été bien chargée entre les déplacements, les courses et les imprévus de dernière minute, je garde toujours le moral parce qu’on finit par trouver un moment calme pour rire et souffler ensemble.',
];

const state = {
  activeEngine: null, // null | 'piper' | 'kitten'
  worker: null,
  workerSeq: 0,
  workerPending: new Map(),
  engineReady: false,
  kittenInferenceReady: false,
  sampleRate: 16000,
  busy: false,
  stopRequested: false,
  audioCtx: null,
  activeAudioSource: null,
  lastPcmBytes: 0,
  cumulativePcmBytes: 0,
  cumulativeAudioMs: 0,
  results: [],
  storageSnapshots: {
    piper: null,
    kitten: null,
  },
  baselineCaptured: false,
  kittenImportReport: null,
  kittenImportEntries: {},
  kittenAmelieExtraction: null,
};

const els = {
  statusPill: document.getElementById('bench-status-pill'),
  errorBanner: document.getElementById('bench-error-banner'),
  warnBanner: document.getElementById('bench-warn-banner'),
  btnBaseline: document.getElementById('btn-measure-baseline'),
  btnLoadPiper: document.getElementById('btn-load-piper'),
  btnLoadKitten: document.getElementById('btn-load-kitten'),
  btnImportKitten: document.getElementById('btn-import-kitten'),
  inputKittenFiles: document.getElementById('input-kitten-files'),
  overwriteBox: document.getElementById('kitten-overwrite-box'),
  overwriteText: document.getElementById('kitten-overwrite-text'),
  btnConfirmOverwrite: document.getElementById('btn-confirm-overwrite'),
  btnCancelOverwrite: document.getElementById('btn-cancel-overwrite'),
  kittenImportSummary: document.getElementById('kitten-import-summary'),
  kittenImportBody: document.getElementById('kitten-import-body'),
  btnExtractAmelie: document.getElementById('btn-extract-amelie'),
  kittenAmelieStatus: document.getElementById('kitten-amelie-status'),
  kittenCompatNote: document.getElementById('kitten-compat-note'),
  btnSpeakOne: document.getElementById('btn-speak-one'),
  btnRun10: document.getElementById('btn-run-10'),
  btnRun30: document.getElementById('btn-run-30'),
  btnResetSession: document.getElementById('btn-reset-session'),
  btnTerminate: document.getElementById('btn-terminate-worker'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnStopAudio: document.getElementById('btn-stop-audio'),
  chkPlayAudio: document.getElementById('chk-play-audio'),
  inputPhrase: document.getElementById('input-test-phrase'),
  progressWrap: document.getElementById('bench-progress-wrap'),
  progressFill: document.getElementById('bench-progress-fill'),
  progressText: document.getElementById('bench-progress-text'),
  memJsMain: document.getElementById('mem-js-main'),
  memJsWorker: document.getElementById('mem-js-worker'),
  memWasm: document.getElementById('mem-wasm'),
  memWasmSub: document.getElementById('mem-wasm-sub'),
  memAudio: document.getElementById('mem-audio'),
  memAudioSub: document.getElementById('mem-audio-sub'),
  memTotal: document.getElementById('mem-total'),
  memTotalSub: document.getElementById('mem-total-sub'),
  storageLine: document.getElementById('bench-storage-line'),
  resultsBody: document.getElementById('bench-results-body'),
  log: document.getElementById('bench-log'),
};

function fmtMo(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
  return (bytes / (1024 * 1024)).toFixed(2) + ' Mo';
}

function fmtBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return bytes + ' o';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
  return (bytes / (1024 * 1024)).toFixed(2) + ' Mo';
}

function logLine(msg) {
  if (!els.log) return;
  const stamp = new Date().toLocaleTimeString('fr-FR', { hour12: false });
  const prev = els.log.textContent ? els.log.textContent + '\n' : '';
  els.log.textContent = prev + '[' + stamp + '] ' + msg;
  els.log.scrollTop = els.log.scrollHeight;
}

function setStatus(label, tone = 'idle') {
  if (!els.statusPill) return;
  els.statusPill.textContent = label;
  els.statusPill.setAttribute('data-tone', tone);
}

function showError(message) {
  if (!els.errorBanner) return;
  els.errorBanner.textContent = message;
  els.errorBanner.classList.remove('hidden');
  logLine('ERREUR : ' + message);
}

function clearError() {
  if (!els.errorBanner) return;
  els.errorBanner.textContent = '';
  els.errorBanner.classList.add('hidden');
}

function showWarn(message) {
  if (!els.warnBanner) return;
  els.warnBanner.textContent = message;
  els.warnBanner.classList.remove('hidden');
}

function clearWarn() {
  if (!els.warnBanner) return;
  els.warnBanner.textContent = '';
  els.warnBanner.classList.add('hidden');
}

function readMainJsMemory() {
  const mem =
    typeof performance !== 'undefined' && performance.memory ? performance.memory : null;
  if (!mem) {
    return {
      available: false,
      reason: 'performance.memory indisponible sur ce navigateur',
    };
  }
  return {
    available: true,
    scope: 'main_js_heap_only',
    usedJSHeapSize: Number(mem.usedJSHeapSize || 0),
    totalJSHeapSize: Number(mem.totalJSHeapSize || 0),
    jsHeapSizeLimit: Number(mem.jsHeapSizeLimit || 0),
  };
}

function getEnvironmentCapabilities() {
  return {
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    hardwareConcurrency: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || null : null,
    deviceMemoryGb: typeof navigator !== 'undefined' ? navigator.deviceMemory || null : null,
    crossOriginIsolated: typeof self !== 'undefined' ? Boolean(self.crossOriginIsolated) : false,
    performanceMemoryAvailable: Boolean(typeof performance !== 'undefined' && performance.memory),
    measureUserAgentSpecificMemoryAvailable: Boolean(
      typeof performance !== 'undefined' &&
        typeof performance.measureUserAgentSpecificMemory === 'function' &&
        typeof self !== 'undefined' &&
        self.crossOriginIsolated
    ),
    opfsAvailable: Boolean(
      typeof navigator !== 'undefined' &&
        navigator.storage &&
        typeof navigator.storage.getDirectory === 'function'
    ),
  };
}

function updateMemoryCards(mainMem, workerMem) {
  const mm = mainMem || readMainJsMemory();
  if (els.memJsMain) {
    els.memJsMain.textContent = mm.available
      ? fmtMo(mm.usedJSHeapSize) + ' / ' + fmtMo(mm.totalJSHeapSize)
      : 'Indisponible (JS)';
  }
  if (els.memJsWorker) {
    if (!state.worker) {
      els.memJsWorker.textContent = 'Worker : inactif (non instancié / détruit)';
    } else if (workerMem && workerMem.available) {
      els.memJsWorker.textContent =
        'Worker JS heap : ' + fmtMo(workerMem.usedJSHeapSize) + ' / ' + fmtMo(workerMem.totalJSHeapSize);
    } else {
      els.memJsWorker.textContent =
        'Worker : actif (performance.memory indisponible dans le Worker)';
    }
  }
  if (els.memWasm) {
    if (!state.worker) {
      els.memWasm.textContent = '0 Mo (aucun Worker actif)';
    } else if (state.activeEngine === 'piper') {
      els.memWasm.textContent = 'Préchargé connu : ~29,6 Mo (+ tas WASM ORT non exposé)';
      if (els.memWasmSub) {
        els.memWasmSub.textContent =
          'ort-wasm ~11 Mo + piper_phonemize.wasm 621 Ko + piper_phonemize.data ~18 Mo (copié en FS Emscripten) + modèle ONNX en tas WASM.';
      }
    } else if (state.activeEngine === 'kitten') {
      els.memWasm.textContent = 'ORT ~11 Mo (+ graphe int4 non exposé)';
      if (els.memWasmSub) {
        els.memWasmSub.textContent =
          'Kitten Pico int4 n’expose pas la taille de WebAssembly.Memory via ORT 1.20.1.';
      }
    }
  }
  if (els.memAudio) {
    els.memAudio.textContent = fmtBytes(state.lastPcmBytes) + ' (dernier segment)';
  }
  if (els.memAudioSub) {
    const rateLabel = state.sampleRate === 24000 ? '93,75 Ko/s (24 kHz)' : '62,5 Ko/s (16 kHz)';
    els.memAudioSub.textContent =
      'Cumul session : ' + fmtBytes(state.cumulativePcmBytes) + ' · Débit PCM : ' + rateLabel;
  }
  const caps = getEnvironmentCapabilities();
  if (els.memTotal && els.memTotalSub) {
    if (caps.measureUserAgentSpecificMemoryAvailable) {
      els.memTotal.textContent = 'API disponible (non appelée)';
    } else {
      els.memTotal.textContent = 'Indisponible en JS';
      els.memTotalSub.textContent =
        'crossOriginIsolated=' +
        String(caps.crossOriginIsolated) +
        ' : utilisez chrome://inspect (USB) ou adb shell dumpsys meminfo.';
    }
  }
}

function updateButtons() {
  const hasWorker = Boolean(state.worker);
  const canSynthPiper = state.activeEngine === 'piper' && state.engineReady;
  const canSynthKitten = state.activeEngine === 'kitten' && state.kittenInferenceReady;
  const canSynth = (canSynthPiper || canSynthKitten) && !state.busy;

  if (els.btnBaseline) els.btnBaseline.disabled = state.busy;
  if (els.btnLoadPiper) els.btnLoadPiper.disabled = state.busy;
  if (els.btnLoadKitten) els.btnLoadKitten.disabled = state.busy;
  if (els.btnImportKitten) els.btnImportKitten.disabled = state.busy;
  if (els.btnExtractAmelie) els.btnExtractAmelie.disabled = state.busy;
  if (els.btnSpeakOne) els.btnSpeakOne.disabled = !canSynth;
  if (els.btnRun10) els.btnRun10.disabled = !canSynth;
  if (els.btnRun30) els.btnRun30.disabled = !canSynth;
  if (els.btnResetSession) els.btnResetSession.disabled = !hasWorker || state.busy;
  if (els.btnTerminate) els.btnTerminate.disabled = !hasWorker;
  if (els.btnStopAudio) els.btnStopAudio.disabled = !state.busy && !state.activeAudioSource;
}

function setProgress(done, total, label = '') {
  if (!els.progressWrap || !els.progressFill || !els.progressText) return;
  if (total <= 0) {
    els.progressWrap.classList.add('hidden');
    return;
  }
  els.progressWrap.classList.remove('hidden');
  const pct = Math.min(100, Math.round((done / total) * 100));
  els.progressFill.style.width = pct + '%';
  els.progressText.textContent = done + ' / ' + total + (label ? ' — ' + label : '');
}

function recordResult(row) {
  const entry = {
    timestampIso: new Date().toISOString(),
    step: row.step,
    engine: row.engine || state.activeEngine || 'aucun',
    timeMs: typeof row.timeMs === 'number' ? Number(row.timeMs.toFixed(1)) : null,
    audioMs: typeof row.audioMs === 'number' ? Number(row.audioMs.toFixed(1)) : null,
    rtf: typeof row.rtf === 'number' ? Number(row.rtf.toFixed(3)) : null,
    mainMem: row.mainMem || readMainJsMemory(),
    workerMem: row.workerMem || null,
    pcmBytes: typeof row.pcmBytes === 'number' ? row.pcmBytes : null,
    notes: row.notes || '',
    details: row.details || null,
  };
  state.results.push(entry);
  renderResultsTable();
  updateMemoryCards(entry.mainMem, entry.workerMem);
  return entry;
}

function renderResultsTable() {
  if (!els.resultsBody) return;
  if (state.results.length === 0) {
    els.resultsBody.innerHTML =
      '<tr><td colspan="9" style="color: var(--muted);">Aucune mesure enregistrée.</td></tr>';
    return;
  }
  els.resultsBody.innerHTML = '';
  for (let i = 0; i < state.results.length; i += 1) {
    const r = state.results[i];
    const tr = document.createElement('tr');
    const cells = [
      r.step,
      r.engine,
      r.timeMs !== null ? String(r.timeMs) : '—',
      r.audioMs !== null ? String(r.audioMs) : '—',
      r.rtf !== null ? String(r.rtf) : '—',
      r.mainMem && r.mainMem.available ? (r.mainMem.usedJSHeapSize / (1024 * 1024)).toFixed(2) : 'n/d',
      r.workerMem && r.workerMem.available
        ? (r.workerMem.usedJSHeapSize / (1024 * 1024)).toFixed(2)
        : 'n/d',
      r.pcmBytes !== null ? fmtBytes(r.pcmBytes) : '—',
      r.notes,
    ];
    for (let c = 0; c < cells.length; c += 1) {
      const td = document.createElement('td');
      td.textContent = cells[c];
      tr.appendChild(td);
    }
    els.resultsBody.appendChild(tr);
  }
}

async function inspectOpfsDir(dirName, expectedFilenames) {
  if (!navigator.storage || typeof navigator.storage.getDirectory !== 'function') {
    return { available: false, dirName, exists: false, files: {}, totalBytes: 0 };
  }
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(dirName, { create: false });
    const files = {};
    let totalBytes = 0;
    if (typeof dir.values === 'function') {
      for await (const entry of dir.values()) {
        if (entry && entry.kind === 'file') {
          const f = await entry.getFile();
          files[entry.name] = Number(f.size || 0);
          totalBytes += Number(f.size || 0);
        }
      }
    }
    const missing = expectedFilenames.filter((n) => typeof files[n] !== 'number');
    return { available: true, dirName, exists: true, files, totalBytes, missing };
  } catch {
    return { available: true, dirName, exists: false, files: {}, totalBytes: 0, missing: expectedFilenames.slice() };
  }
}

function bytesToHex(uint8) {
  let out = '';
  for (let i = 0; i < uint8.length; i += 1) {
    out += uint8[i].toString(16).padStart(2, '0');
  }
  return out;
}

export async function computeSha256Hex(arrayBuffer) {
  const subtle =
    typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle
      ? globalThis.crypto.subtle
      : null;
  if (!subtle || typeof subtle.digest !== 'function') {
    return { verified: false, sha256: null, status: 'NON VÉRIFIÉ (Web Crypto indisponible)' };
  }
  const digest = await subtle.digest('SHA-256', arrayBuffer);
  return { verified: true, sha256: bytesToHex(new Uint8Array(digest)), status: 'CALCULÉ' };
}

function readU16LE(view, offset) {
  return view.getUint16(offset, true);
}

function readU32LE(view, offset) {
  return view.getUint32(offset, true);
}

function decodeUtf8(bytes) {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function parseNpzDirectory(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  if (bytes.byteLength < 22) {
    return { ok: false, error: 'Archive ZIP/NPZ trop courte (< 22 octets).', entries: [] };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig = readU32LE(view, 0);
  if (sig !== 0x04034b50 && sig !== 0x06054b50 && sig !== 0x02014b50) {
    return { ok: false, error: 'Signature ZIP/NPZ absente (fichier corrompu ou format invalide).', entries: [] };
  }

  // Recherche de l'en-tête EOCD (End of Central Directory) dans les 65 557 derniers octets
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (readU32LE(view, i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return { ok: false, error: 'Fin de répertoire central ZIP (EOCD) introuvable.', entries: [] };
  }

  const totalEntries = readU16LE(view, eocdOffset + 10);
  const cdSize = readU32LE(view, eocdOffset + 12);
  const cdOffset = readU32LE(view, eocdOffset + 16);
  if (cdOffset + cdSize > bytes.byteLength) {
    return { ok: false, error: 'Répertoire central ZIP tronqué ou incohérent.', entries: [] };
  }

  const entries = [];
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > bytes.byteLength || readU32LE(view, cursor) !== 0x02014b50) {
      return { ok: false, error: 'Entrée de répertoire central ZIP invalide.', entries: [] };
    }
    const compressionMethod = readU16LE(view, cursor + 10);
    const compressedSize = readU32LE(view, cursor + 20);
    const uncompressedSize = readU32LE(view, cursor + 24);
    const nameLen = readU16LE(view, cursor + 28);
    const extraLen = readU16LE(view, cursor + 30);
    const commentLen = readU16LE(view, cursor + 32);
    const localHeaderOffset = readU32LE(view, cursor + 42);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.byteLength) {
      return { ok: false, error: 'Nom d’entrée ZIP tronqué.', entries: [] };
    }
    const name = decodeUtf8(bytes.subarray(nameStart, nameEnd));
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = nameEnd + extraLen + commentLen;
  }

  return { ok: true, entries };
}

export function parseNpyHeader(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  if (
    bytes.byteLength < 10 ||
    bytes[0] !== 0x93 ||
    bytes[1] !== 0x4e || // N
    bytes[2] !== 0x55 || // U
    bytes[3] !== 0x4d || // M
    bytes[4] !== 0x50 || // P
    bytes[5] !== 0x59    // Y
  ) {
    return { ok: false, error: 'En-tête magique NumPy (\\x93NUMPY) invalide.' };
  }
  const major = bytes[6];
  const minor = bytes[7];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let headerLen = 0;
  let headerStart = 10;
  if (major === 1) {
    headerLen = readU16LE(view, 8);
    headerStart = 10;
  } else if (major === 2 || major === 3) {
    if (bytes.byteLength < 12) {
      return { ok: false, error: 'En-tête NumPy v2/v3 tronqué.' };
    }
    headerLen = readU32LE(view, 8);
    headerStart = 12;
  } else {
    return { ok: false, error: 'Version NumPy non prise en charge : ' + major + '.' + minor };
  }
  if (headerStart + headerLen > bytes.byteLength) {
    return { ok: false, error: 'Métadonnées NumPy tronquées.' };
  }
  const headerText = decodeUtf8(bytes.subarray(headerStart, headerStart + headerLen));
  const descrMatch = headerText.match(/'descr'\s*:\s*'([^']+)'/);
  const fortranMatch = headerText.match(/'fortran_order'\s*:\s*(True|False)/);
  const shapeMatch = headerText.match(/'shape'\s*:\s*\(([^)]*)\)/);
  let shapeDims = null;
  if (shapeMatch) {
    const rawParts = shapeMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (rawParts.length > 0 && rawParts.every((p) => /^\d+$/.test(p))) {
      shapeDims = rawParts.map((p) => Number(p));
    }
  }
  return {
    ok: true,
    version: major + '.' + minor,
    descr: descrMatch ? descrMatch[1] : null,
    fortranOrder: fortranMatch ? fortranMatch[1] === 'True' : null,
    shape: shapeMatch ? '(' + shapeMatch[1].trim() + ')' : null,
    shapeDims,
    dataOffset: headerStart + headerLen,
    dataBytes: bytes.byteLength - (headerStart + headerLen),
  };
}

async function extractZipEntryBytes(zipBytes, entry) {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const offset = entry.localHeaderOffset;
  if (offset + 30 > zipBytes.byteLength || readU32LE(view, offset) !== 0x04034b50) {
    return { ok: false, error: 'En-tête local ZIP invalide pour ' + entry.name };
  }
  const localNameLen = readU16LE(view, offset + 26);
  const localExtraLen = readU16LE(view, offset + 28);
  const dataStart = offset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > zipBytes.byteLength) {
    return { ok: false, error: 'Données ZIP tronquées pour ' + entry.name };
  }
  const rawPayload = zipBytes.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return { ok: true, bytes: rawPayload };
  }
  if (entry.compressionMethod === 8) {
    if (typeof DecompressionStream !== 'function') {
      return {
        ok: false,
        decompressionUnavailable: true,
        error: 'NON VÉRIFIÉ (décompression deflate-raw indisponible dans ce navigateur)',
      };
    }
    const stream = new Blob([rawPayload]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const decompressedBuf = await new Response(stream).arrayBuffer();
    return { ok: true, bytes: new Uint8Array(decompressedBuf) };
  }
  return {
    ok: false,
    decompressionUnavailable: true,
    error: 'NON VÉRIFIÉ (méthode de compression ZIP ' + entry.compressionMethod + ' non supportée)',
  };
}

export async function inspectVoicesNpz(inputBytes) {
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  const dir = parseNpzDirectory(bytes);
  if (!dir.ok) {
    return { ok: false, amelieFound: false, voices: [], error: dir.error };
  }
  const voices = dir.entries
    .filter((e) => /\.npy$/i.test(e.name))
    .map((e) => e.name.split('/').pop().replace(/\.npy$/i, ''));
  const amelieEntry = dir.entries.find((e) => {
    const base = e.name.split('/').pop();
    return /^amelie\.npy$/i.test(base);
  });
  if (!amelieEntry) {
    return {
      ok: false,
      amelieFound: false,
      voices,
      error:
        'Voix Amelie introuvable dans voices_fr.npz. Entrées détectées : ' +
        (voices.length > 0 ? voices.join(', ') : 'aucune entrée .npy'),
    };
  }
  const extracted = await extractZipEntryBytes(bytes, amelieEntry);
  if (!extracted.ok) {
    if (extracted.decompressionUnavailable) {
      return {
        ok: true,
        amelieFound: true,
        amelieEntryName: amelieEntry.name,
        voices,
        npyHeaderVerified: false,
        npyStatus: extracted.error,
        compressionMethod: amelieEntry.compressionMethod,
      };
    }
    return {
      ok: false,
      amelieFound: true,
      amelieEntryName: amelieEntry.name,
      voices,
      npyHeaderVerified: false,
      error: extracted.error,
    };
  }
  const npy = parseNpyHeader(extracted.bytes);
  if (!npy.ok) {
    return {
      ok: false,
      amelieFound: true,
      amelieEntryName: amelieEntry.name,
      voices,
      npyHeaderVerified: false,
      error: npy.error,
    };
  }
  return {
    ok: true,
    amelieFound: true,
    amelieEntryName: amelieEntry.name,
    voices,
    npyHeaderVerified: true,
    npyStatus: 'OK',
    npyVersion: npy.version,
    dtype: npy.descr,
    fortranOrder: npy.fortranOrder,
    shape: npy.shape,
    shapeDims: npy.shapeDims,
    dataBytes: npy.dataBytes,
    compressionMethod: amelieEntry.compressionMethod,
  };
}

export async function extractAmelieVoiceBuffer(inputBytes, options = {}) {
  const expectedRows = Number(options.expectedRows || KITTEN_VOICE_EXPECTED_ROWS);
  const expectedCols = Number(options.expectedCols || KITTEN_VOICE_EXPECTED_COLS);
  const expectedBytes = expectedRows * expectedCols * 4;
  const errors = [];

  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
  const dir = parseNpzDirectory(bytes);
  if (!dir.ok) {
    return { ok: false, errors: [dir.error], buffer: null };
  }
  const amelieEntry = dir.entries.find((e) => /^amelie\.npy$/i.test(e.name.split('/').pop()));
  if (!amelieEntry) {
    return { ok: false, errors: ['Entrée amelie.npy introuvable dans voices_fr.npz.'], buffer: null };
  }
  const extracted = await extractZipEntryBytes(bytes, amelieEntry);
  if (!extracted.ok) {
    return { ok: false, errors: [extracted.error || 'Échec extraction ZIP de amelie.npy.'], buffer: null };
  }
  const npy = parseNpyHeader(extracted.bytes);
  if (!npy.ok) {
    return { ok: false, errors: [npy.error], buffer: null };
  }
  if (npy.descr !== '<f4') {
    errors.push(
      'Type numérique non conforme : ' +
        String(npy.descr) +
        ' (attendu : <f4 Float32 little-endian, aucune conversion implicite appliquée).'
    );
  }
  if (npy.fortranOrder !== false) {
    errors.push(
      'Ordre des données non conforme (fortran_order=' +
        String(npy.fortranOrder) +
        ' ; ordre C ligne-majeur requis).'
    );
  }
  const dims = Array.isArray(npy.shapeDims) ? npy.shapeDims : [];
  if (dims.length !== 2 || dims[0] !== expectedRows || dims[1] !== expectedCols) {
    errors.push(
      'Dimensions inattendues : ' +
        String(npy.shape || 'inconnue') +
        ' (attendu : (' +
        expectedRows +
        ', ' +
        expectedCols +
        ')).'
    );
  }
  if (npy.dataBytes !== expectedBytes) {
    errors.push(
      'Taille brute inattendue : ' +
        npy.dataBytes +
        ' o (attendu : ' +
        expectedBytes +
        ' o = ' +
        expectedRows +
        ' × ' +
        expectedCols +
        ' × 4).'
    );
  }
  if (errors.length > 0) {
    return {
      ok: false,
      amelieEntryName: amelieEntry.name,
      npyVersion: npy.version,
      descr: npy.descr,
      fortranOrder: npy.fortranOrder,
      shape: npy.shape,
      dataBytes: npy.dataBytes,
      errors,
      buffer: null,
    };
  }

  // Copie exacte octet pour octet dans un ArrayBuffer aligné sur 4 octets (aucune transformation numérique)
  const rawView = extracted.bytes.subarray(npy.dataOffset, npy.dataOffset + expectedBytes);
  const outBuf = new ArrayBuffer(expectedBytes);
  const outBytes = new Uint8Array(outBuf);
  outBytes.set(rawView);

  const floats = new Float32Array(outBuf);
  let minVal = Infinity;
  let maxVal = -Infinity;
  let sumSq = 0;
  let nonFiniteCount = 0;
  let allZero = true;
  for (let i = 0; i < floats.length; i += 1) {
    const v = floats[i];
    if (!Number.isFinite(v)) {
      nonFiniteCount += 1;
      continue;
    }
    if (v !== 0) allZero = false;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
    sumSq += v * v;
  }
  if (nonFiniteCount > 0) {
    return {
      ok: false,
      amelieEntryName: amelieEntry.name,
      nonFiniteCount,
      errors: [nonFiniteCount + ' valeur(s) non finie(s) (NaN / Inf) détectée(s) dans amelie.npy.'],
      buffer: null,
    };
  }
  if (allZero) {
    return {
      ok: false,
      amelieEntryName: amelieEntry.name,
      errors: ['Toutes les valeurs de amelie.npy sont nulles (embedding invalide).'],
      buffer: null,
    };
  }

  const hashInfo = await computeSha256Hex(outBuf);
  return {
    ok: true,
    outputFileName: KITTEN_VOICE_BIN_NAME,
    amelieEntryName: amelieEntry.name,
    npyVersion: npy.version,
    descr: npy.descr,
    fortranOrder: npy.fortranOrder,
    rows: expectedRows,
    cols: expectedCols,
    floatCount: floats.length,
    byteLength: outBuf.byteLength,
    min: Number(minVal.toFixed(6)),
    max: Number(maxVal.toFixed(6)),
    l2Norm: Number(Math.sqrt(sumSq).toFixed(4)),
    nonFiniteCount: 0,
    sha256: hashInfo.sha256,
    sha256Status: hashInfo.status,
    errors: [],
    buffer: outBuf,
  };
}

export async function extractAndSaveAmelieToOpfs(deps = {}) {
  const storageApi = deps.storage || (typeof navigator !== 'undefined' ? navigator.storage : null);
  const confirmOverwrite =
    typeof deps.confirmOverwrite === 'function' ? deps.confirmOverwrite : async () => false;

  if (!storageApi || typeof storageApi.getDirectory !== 'function') {
    return {
      ok: false,
      written: false,
      skippedOverwrite: false,
      errors: ['OPFS (navigator.storage.getDirectory) indisponible dans ce navigateur.'],
    };
  }

  let dirHandle;
  try {
    const root = await storageApi.getDirectory();
    dirHandle = await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: false });
  } catch {
    return {
      ok: false,
      written: false,
      skippedOverwrite: false,
      errors: ['Dossier OPFS/' + KITTEN_OPFS_DIR + '/ introuvable. Importez d’abord voices_fr.npz.'],
    };
  }

  let npzFile;
  try {
    const npzHandle = await dirHandle.getFileHandle('voices_fr.npz', { create: false });
    npzFile = await npzHandle.getFile();
  } catch {
    return {
      ok: false,
      written: false,
      skippedOverwrite: false,
      errors: ['Fichier voices_fr.npz introuvable dans OPFS/' + KITTEN_OPFS_DIR + '/.'],
    };
  }

  const npzBuffer = await npzFile.arrayBuffer();
  const extracted = await extractAmelieVoiceBuffer(npzBuffer);
  if (!extracted.ok) {
    return {
      ok: false,
      written: false,
      skippedOverwrite: false,
      errors: extracted.errors,
    };
  }

  let existsAlready = false;
  try {
    await dirHandle.getFileHandle(KITTEN_VOICE_BIN_NAME, { create: false });
    existsAlready = true;
  } catch {
    existsAlready = false;
  }

  if (existsAlready) {
    const allow = Boolean(await confirmOverwrite([KITTEN_VOICE_BIN_NAME], [KITTEN_VOICE_BIN_NAME]));
    if (!allow) {
      return {
        ok: true,
        written: false,
        skippedOverwrite: true,
        outputFileName: KITTEN_VOICE_BIN_NAME,
        byteLength: extracted.byteLength,
        rows: extracted.rows,
        cols: extracted.cols,
        floatCount: extracted.floatCount,
        min: extracted.min,
        max: extracted.max,
        l2Norm: extracted.l2Norm,
        sha256: extracted.sha256,
        sha256Status: extracted.sha256Status,
        errors: [],
      };
    }
  }

  const outHandle = await dirHandle.getFileHandle(KITTEN_VOICE_BIN_NAME, { create: true });
  const writable = await outHandle.createWritable();
  await writable.write(extracted.buffer);
  await writable.close();

  const savedFile = await outHandle.getFile();
  const savedSize = Number(savedFile.size || 0);
  if (savedSize !== extracted.byteLength) {
    return {
      ok: false,
      written: false,
      skippedOverwrite: false,
      errors: [
        'Vérification post-écriture échouée : ' +
          savedSize +
          ' o écrits au lieu de ' +
          extracted.byteLength +
          ' o.',
      ],
    };
  }

  return {
    ok: true,
    extractedAtIso: new Date().toISOString(),
    written: true,
    skippedOverwrite: false,
    outputFileName: KITTEN_VOICE_BIN_NAME,
    amelieEntryName: extracted.amelieEntryName,
    npyVersion: extracted.npyVersion,
    descr: extracted.descr,
    fortranOrder: extracted.fortranOrder,
    rows: extracted.rows,
    cols: extracted.cols,
    floatCount: extracted.floatCount,
    byteLength: savedSize,
    min: extracted.min,
    max: extracted.max,
    l2Norm: extracted.l2Norm,
    nonFiniteCount: 0,
    sha256: extracted.sha256,
    sha256Status: extracted.sha256Status,
    errors: [],
  };
}

function looksLikeTextMarkupOrJson(bytes) {
  let i = 0;
  while (i < bytes.byteLength && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) {
    i += 1;
  }
  if (i >= bytes.byteLength) return 'empty';
  const ch = bytes[i];
  if (ch === 0x3c) return 'html'; // '<'
  if (ch === 0x7b || ch === 0x5b) return 'json'; // '{' ou '['
  return null;
}

export async function validateKittenImportFile(fileLike) {
  const rawName = String((fileLike && fileLike.name) || '');
  if (!rawName || rawName.includes('/') || rawName.includes('\\') || rawName.includes('..')) {
    return {
      ok: false,
      name: rawName || '(sans nom)',
      originalName: rawName || '(sans nom)',
      canonicalName: null,
      usedAlias: false,
      size: Number((fileLike && fileLike.size) || 0),
      sha256: null,
      sha256Status: 'NON VÉRIFIÉ',
      details: {},
      errors: ['Nom de fichier interdit ou chemin invalide.'],
      buffer: null,
    };
  }
  const canonicalName = Object.prototype.hasOwnProperty.call(KITTEN_IMPORT_NAME_ALIASES, rawName)
    ? KITTEN_IMPORT_NAME_ALIASES[rawName]
    : rawName;
  const usedAlias = canonicalName !== rawName;
  const spec = Object.prototype.hasOwnProperty.call(KITTEN_IMPORT_ALLOWED_FILES, canonicalName)
    ? KITTEN_IMPORT_ALLOWED_FILES[canonicalName]
    : null;
  if (!spec) {
    return {
      ok: false,
      name: rawName,
      originalName: rawName,
      canonicalName: null,
      usedAlias: false,
      size: Number((fileLike && fileLike.size) || 0),
      sha256: null,
      sha256Status: 'NON VÉRIFIÉ',
      details: {},
      errors: [
        'Fichier non autorisé. Fichiers attendus : ' +
          KITTEN_IMPORT_FILENAMES.join(', ') +
          ' (alias JSON Firefox Android acceptés : config.json.txt, vocab.json.txt).',
      ],
      buffer: null,
    };
  }

  const buffer = await fileLike.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const size = bytes.byteLength;
  const errors = [];
  const details = { kind: spec.kind, referenceSha256: 'NON VÉRIFIÉ (aucune empreinte de référence fournie)' };

  if (size < spec.minBytes) {
    errors.push(
      'Taille trop petite (' + size + ' o, minimum attendu : ' + spec.minBytes + ' o).'
    );
  }

  if (spec.kind === 'onnx' && errors.length === 0) {
    const textHint = looksLikeTextMarkupOrJson(bytes);
    if (textHint === 'html') {
      errors.push('Le fichier .onnx contient du HTML (probablement une page d’erreur téléchargée).');
    } else if (textHint === 'json') {
      errors.push('Le fichier .onnx commence par du JSON au lieu d’un graphe protobuf ONNX.');
    } else if (textHint === 'empty') {
      errors.push('Le fichier .onnx ne contient que des espaces.');
    } else {
      let hasNonZero = false;
      const sampleLen = Math.min(bytes.byteLength, 4096);
      for (let i = 0; i < sampleLen; i += 1) {
        if (bytes[i] !== 0) {
          hasNonZero = true;
          break;
        }
      }
      if (!hasNonZero) {
        errors.push('Le fichier .onnx semble vide (octets nuls uniquement).');
      } else {
        details.binaryCheck = 'OK (non-HTML, non-JSON, non-nul ; compatibilité ORT 1.20.1 / Opset 21 à vérifier au chargement)';
      }
    }
  } else if ((spec.kind === 'config' || spec.kind === 'vocab') && errors.length === 0) {
    let parsed = null;
    try {
      parsed = JSON.parse(decodeUtf8(bytes));
    } catch {
      errors.push('JSON invalide dans ' + rawName + '.');
    }
    if (parsed !== null && errors.length === 0) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) {
        errors.push(rawName + ' doit contenir un objet JSON.');
      } else if (spec.kind === 'config') {
        const sr = Number(parsed.sample_rate || (parsed.audio && parsed.audio.sample_rate));
        details.sampleRate = Number.isFinite(sr) && sr > 0 ? sr : null;
        details.modelType = typeof parsed.type === 'string' ? parsed.type : null;
        const g2pKeys = Object.keys(parsed).filter((k) =>
          /phonem|g2p|espeak|lang|frontend|normaliz/i.test(k)
        );
        details.g2pHints = g2pKeys.length > 0 ? g2pKeys.join(', ') : 'NON VÉRIFIÉ (aucun champ G2P explicite)';
      } else if (spec.kind === 'vocab') {
        const tokenCount = Object.keys(parsed).length;
        if (tokenCount === 0) {
          errors.push('vocab.json est vide (0 entrée).');
        } else {
          details.tokenCount = tokenCount;
        }
      }
    }
  } else if (spec.kind === 'npz' && errors.length === 0) {
    const npz = await inspectVoicesNpz(bytes);
    details.npz = npz;
    if (!npz.ok) {
      errors.push(npz.error || 'Archive voices_fr.npz invalide.');
    }
  }

  const hashInfo = await computeSha256Hex(buffer);
  return {
    ok: errors.length === 0,
    name: canonicalName,
    originalName: rawName,
    canonicalName,
    usedAlias,
    size,
    sha256: hashInfo.sha256,
    sha256Status: hashInfo.status,
    details,
    errors,
    buffer: errors.length === 0 ? buffer : null,
  };
}

export async function importKittenFilesToOpfs(fileList, deps = {}) {
  const storageApi = deps.storage || (typeof navigator !== 'undefined' ? navigator.storage : null);
  const onProgress = typeof deps.onProgress === 'function' ? deps.onProgress : () => {};
  const confirmOverwrite =
    typeof deps.confirmOverwrite === 'function' ? deps.confirmOverwrite : async () => false;

  const files = Array.from(fileList || []);
  const report = {
    importedAtIso: new Date().toISOString(),
    opfsDir: KITTEN_OPFS_DIR,
    accepted: [],
    rejected: [],
    skippedOverwrite: [],
    written: [],
    missingAfterImport: [],
    errors: [],
  };

  if (files.length === 0) {
    report.errors.push('Aucun fichier sélectionné.');
    return report;
  }

  // Étape 1 : valider tous les fichiers sélectionnés avant toute écriture OPFS
  const acceptedByCanonical = new Map();
  for (let i = 0; i < files.length; i += 1) {
    onProgress(i, files.length, 'Validation : ' + (files[i].name || 'fichier'));
    const validated = await validateKittenImportFile(files[i]);
    if (validated.ok) {
      const bucket = acceptedByCanonical.get(validated.canonicalName) || [];
      bucket.push(validated);
      acceptedByCanonical.set(validated.canonicalName, bucket);
    } else {
      report.rejected.push(validated);
    }
  }

  // Rejeter toute collision ambiguë dans la même sélection (ex. config.json + config.json.txt)
  acceptedByCanonical.forEach((bucket, canonicalName) => {
    if (bucket.length === 1) {
      report.accepted.push(bucket[0]);
      return;
    }
    const origNames = bucket.map((b) => b.originalName).join(', ');
    for (let i = 0; i < bucket.length; i += 1) {
      const dup = bucket[i];
      report.rejected.push({
        ok: false,
        name: dup.originalName,
        originalName: dup.originalName,
        canonicalName,
        usedAlias: dup.usedAlias,
        size: dup.size,
        sha256: dup.sha256,
        sha256Status: dup.sha256Status,
        details: dup.details,
        errors: [
          'Collision dans la sélection pour ' +
            canonicalName +
            ' (' +
            origNames +
            ') : importez un seul de ces fichiers.',
        ],
        buffer: null,
      });
    }
  });

  if (report.accepted.length === 0) {
    report.errors.push('Aucun fichier valide à copier dans OPFS.');
    return report;
  }

  if (!storageApi || typeof storageApi.getDirectory !== 'function') {
    report.errors.push('OPFS (navigator.storage.getDirectory) indisponible dans ce navigateur.');
    return report;
  }

  const root = await storageApi.getDirectory();
  // Étape 2 : vérifier l'existant AVANT création ou remplacement (par nom canonique)
  const existingNames = [];
  const existingLabels = [];
  let dirExistsBefore = false;
  try {
    const existingDir = await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: false });
    dirExistsBefore = true;
    for (let i = 0; i < report.accepted.length; i += 1) {
      const entry = report.accepted[i];
      const name = entry.canonicalName;
      try {
        await existingDir.getFileHandle(name, { create: false });
        existingNames.push(name);
        existingLabels.push(
          entry.usedAlias ? name + ' (depuis ' + entry.originalName + ')' : name
        );
      } catch {
        // Fichier absent
      }
    }
  } catch {
    dirExistsBefore = false;
  }

  let allowOverwrite = false;
  if (existingNames.length > 0) {
    allowOverwrite = Boolean(await confirmOverwrite(existingNames, existingLabels));
    if (!allowOverwrite) {
      report.skippedOverwrite = existingNames.slice();
    }
  }

  const toWrite = report.accepted.filter(
    (entry) => allowOverwrite || !existingNames.includes(entry.name)
  );

  if (toWrite.length > 0 || dirExistsBefore) {
    const dirHandle =
      toWrite.length > 0
        ? await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: true })
        : await root.getDirectoryHandle(KITTEN_OPFS_DIR, { create: false });

    for (let i = 0; i < toWrite.length; i += 1) {
      const item = toWrite[i];
      onProgress(i, toWrite.length, 'Copie OPFS : ' + item.name);
      try {
        const fh = await dirHandle.getFileHandle(item.name, { create: true });
        const writable = await fh.createWritable();
        await writable.write(item.buffer);
        await writable.close();
        report.written.push(item.name);
      } catch (writeErr) {
        report.errors.push(
          'Échec écriture OPFS pour ' +
            item.name +
            ' : ' +
            ((writeErr && (writeErr.message || String(writeErr))) || 'erreur inconnue')
        );
      }
    }

    // Étape 3 : inventorier les fichiers effectivement présents après import
    const present = {};
    if (typeof dirHandle.values === 'function') {
      for await (const entry of dirHandle.values()) {
        if (entry && entry.kind === 'file') {
          const f = await entry.getFile();
          present[entry.name] = Number(f.size || 0);
        }
      }
    }
    report.presentFiles = present;
    report.missingAfterImport = KITTEN_IMPORT_FILENAMES.filter(
      (n) => typeof present[n] !== 'number'
    );
  } else {
    report.presentFiles = {};
    report.missingAfterImport = KITTEN_IMPORT_FILENAMES.slice();
  }

  onProgress(toWrite.length || 1, toWrite.length || 1, 'Importation terminée');
  return report;
}

function askOverwriteConfirmationUi(existingNames, existingLabels) {
  return new Promise((resolve) => {
    if (!els.overwriteBox || !els.overwriteText || !els.btnConfirmOverwrite || !els.btnCancelOverwrite) {
      resolve(false);
      return;
    }
    const labels =
      Array.isArray(existingLabels) && existingLabels.length > 0 ? existingLabels : existingNames;
    els.overwriteText.textContent =
      'Ces fichiers existent déjà dans OPFS/' +
      KITTEN_OPFS_DIR +
      '/ : ' +
      labels.join(', ') +
      '. Confirmez-vous leur remplacement ? (Annuler conserve les fichiers existants intacts.)';
    els.overwriteBox.classList.remove('hidden');

    const cleanup = () => {
      els.overwriteBox.classList.add('hidden');
      els.btnConfirmOverwrite.removeEventListener('click', onConfirm);
      els.btnCancelOverwrite.removeEventListener('click', onCancel);
    };
    const onConfirm = () => {
      cleanup();
      resolve(true);
    };
    const onCancel = () => {
      cleanup();
      resolve(false);
    };
    els.btnConfirmOverwrite.addEventListener('click', onConfirm);
    els.btnCancelOverwrite.addEventListener('click', onCancel);
  });
}

function formatImportDetails(entry) {
  if (!entry) return '—';
  if (entry.errors && entry.errors.length > 0) return entry.errors.join(' | ');
  const d = entry.details || {};
  const parts = [];
  if (entry.usedAlias && entry.originalName && entry.canonicalName) {
    parts.push('Alias Firefox : ' + entry.originalName + ' → ' + entry.canonicalName);
  }
  if (d.kind === 'onnx' && d.binaryCheck) parts.push(d.binaryCheck);
  if (d.kind === 'config') {
    if (d.modelType) parts.push('type=' + d.modelType);
    if (d.sampleRate) parts.push(d.sampleRate + ' Hz');
    if (d.g2pHints) parts.push('G2P : ' + d.g2pHints);
  }
  if (d.kind === 'vocab' && typeof d.tokenCount === 'number') {
    parts.push(d.tokenCount + ' tokens');
  }
  if (d.kind === 'npz' && d.npz) {
    const n = d.npz;
    if (n.amelieFound) {
      parts.push(
        'Amelie détectée (' +
          (n.amelieEntryName || 'Amelie.npy') +
          ')' +
          (n.npyHeaderVerified
            ? ' · ' + (n.dtype || '?') + ' ' + (n.shape || '?')
            : ' · en-tête NPY : ' + (n.npyStatus || 'NON VÉRIFIÉ'))
      );
      if (Array.isArray(n.voices) && n.voices.length > 0) {
        parts.push('Voix : ' + n.voices.join(', '));
      }
    }
  }
  return parts.length > 0 ? parts.join(' · ') : 'Validé';
}

function renderKittenImportTable(report) {
  if (!els.kittenImportBody) return;
  const rows = [];
  for (let i = 0; i < KITTEN_IMPORT_FILENAMES.length; i += 1) {
    const name = KITTEN_IMPORT_FILENAMES[i];
    const cachedEntry = state.kittenImportEntries[name] || null;
    const diskSize =
      report && report.presentFiles && typeof report.presentFiles[name] === 'number'
        ? report.presentFiles[name]
        : state.storageSnapshots.kitten &&
            state.storageSnapshots.kitten.files &&
            typeof state.storageSnapshots.kitten.files[name] === 'number'
          ? state.storageSnapshots.kitten.files[name]
          : null;
    const wasSkipped = report && report.skippedOverwrite && report.skippedOverwrite.includes(name);
    const statusLabel = cachedEntry
      ? cachedEntry.ok
        ? wasSkipped
          ? 'Conservé (non remplacé)'
          : diskSize !== null
            ? 'Présent (importé)'
            : 'Validé'
        : 'Refusé'
      : diskSize !== null
        ? 'Présent (OPFS)'
        : 'Absent';
    const displayName =
      cachedEntry && cachedEntry.usedAlias && cachedEntry.originalName
        ? name + ' (' + cachedEntry.originalName + ')'
        : name;
    rows.push({
      name: displayName,
      status: statusLabel,
      size: cachedEntry ? fmtBytes(cachedEntry.size) : diskSize !== null ? fmtBytes(diskSize) : '—',
      sha256: cachedEntry && cachedEntry.sha256 ? cachedEntry.sha256 : 'NON VÉRIFIÉ',
      notes: cachedEntry ? formatImportDetails(cachedEntry) : diskSize !== null ? 'Présent dans OPFS (non réimporté dans cette session).' : 'Fichier manquant dans OPFS.',
    });
  }
  if (report && Array.isArray(report.rejected)) {
    for (let i = 0; i < report.rejected.length; i += 1) {
      const rej = report.rejected[i];
      const rejLabel = rej.originalName || rej.name;
      if (!KITTEN_IMPORT_FILENAMES.includes(rejLabel)) {
        rows.push({
          name: rejLabel,
          status: 'Refusé',
          size: fmtBytes(rej.size),
          sha256: rej.sha256 || 'NON VÉRIFIÉ',
          notes: rej.errors.join(' | '),
        });
      }
    }
  }

  els.kittenImportBody.innerHTML = '';
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const tr = document.createElement('tr');
    const cells = [r.name, r.status, r.size, r.sha256, r.notes];
    for (let c = 0; c < cells.length; c += 1) {
      const td = document.createElement('td');
      if (c === 3 && r.sha256 !== 'NON VÉRIFIÉ') {
        td.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
        td.style.fontSize = '0.72rem';
        td.style.wordBreak = 'break-all';
      }
      td.textContent = cells[c];
      tr.appendChild(td);
    }
    els.kittenImportBody.appendChild(tr);
  }
}

async function handleKittenFilesSelected(fileList) {
  clearError();
  clearWarn();
  state.busy = true;
  updateButtons();
  setStatus('Import Kitten…', 'busy');
  try {
    const report = await importKittenFilesToOpfs(fileList, {
      onProgress: (done, total, label) => setProgress(done, total, label),
      confirmOverwrite: askOverwriteConfirmationUi,
    });
    state.kittenImportReport = {
      importedAtIso: report.importedAtIso,
      written: report.written,
      skippedOverwrite: report.skippedOverwrite,
      missingAfterImport: report.missingAfterImport,
      rejected: report.rejected.map((r) => ({
        name: r.name,
        originalName: r.originalName || r.name,
        canonicalName: r.canonicalName || null,
        usedAlias: Boolean(r.usedAlias),
        size: r.size,
        errors: r.errors,
      })),
      accepted: report.accepted.map((a) => ({
        name: a.name,
        originalName: a.originalName || a.name,
        canonicalName: a.canonicalName || a.name,
        usedAlias: Boolean(a.usedAlias),
        size: a.size,
        sha256: a.sha256,
        sha256Status: a.sha256Status,
        details: a.details,
      })),
      errors: report.errors,
    };

    for (let i = 0; i < report.accepted.length; i += 1) {
      const a = report.accepted[i];
      if (!report.skippedOverwrite.includes(a.canonicalName)) {
        state.kittenImportEntries[a.canonicalName] = a;
      }
    }
    for (let i = 0; i < report.rejected.length; i += 1) {
      const r = report.rejected[i];
      const targetKey = r.canonicalName || r.name;
      if (KITTEN_IMPORT_FILENAMES.includes(targetKey) && !state.kittenImportEntries[targetKey]) {
        state.kittenImportEntries[targetKey] = r;
      }
    }

    const disk = await inspectOpfsDir(KITTEN_OPFS_DIR, KITTEN_IMPORT_FILENAMES);
    state.storageSnapshots.kitten = disk;
    renderKittenImportTable(report);

    if (els.storageLine) {
      const pText = state.storageSnapshots.piper && state.storageSnapshots.piper.exists
        ? 'Piper OPFS : ' + fmtBytes(state.storageSnapshots.piper.totalBytes)
        : 'Piper OPFS : non inspecté';
      const kText = disk.exists
        ? 'Kitten OPFS : ' + fmtBytes(disk.totalBytes) + ' (' + Object.keys(disk.files).length + ' fichiers)'
        : 'Kitten OPFS : absent';
      els.storageLine.textContent = pText + ' · ' + kText;
    }

    const summaryParts = [];
    summaryParts.push(report.written.length + ' copié(s)');
    if (report.skippedOverwrite.length > 0) {
      summaryParts.push(report.skippedOverwrite.length + ' conservé(s) sans écrasement');
    }
    if (report.rejected.length > 0) {
      summaryParts.push(report.rejected.length + ' refusé(s)');
    }
    if (report.missingAfterImport.length > 0) {
      summaryParts.push('manquants : ' + report.missingAfterImport.join(', '));
    } else {
      summaryParts.push('4/4 fichiers présents dans OPFS/' + KITTEN_OPFS_DIR + '/');
    }
    if (els.kittenImportSummary) {
      els.kittenImportSummary.textContent =
        'Import terminé — ' +
        summaryParts.join(' · ') +
        '. Aucun moteur démarré et aucune synthèse lancée.';
    }

    if (report.rejected.length > 0 || report.errors.length > 0) {
      const msgs = [];
      for (let i = 0; i < report.errors.length; i += 1) msgs.push(report.errors[i]);
      for (let i = 0; i < report.rejected.length; i += 1) {
        msgs.push(report.rejected[i].name + ' : ' + report.rejected[i].errors.join(' '));
      }
      showWarn(msgs.join(' | '));
    }

    setStatus(
      report.missingAfterImport.length === 0 ? 'Kitten importé (4/4)' : 'Import partiel Kitten',
      report.missingAfterImport.length === 0 ? 'ready' : 'busy'
    );
    logLine('Import Kitten : ' + summaryParts.join(' · '));
  } catch (err) {
    setStatus('Erreur import Kitten', 'error');
    showError((err && (err.message || String(err))) || 'Échec de l’importation Kitten.');
  } finally {
    if (els.inputKittenFiles) els.inputKittenFiles.value = '';
    setProgress(0, 0);
    state.busy = false;
    updateButtons();
  }
}

async function handleExtractAmelie() {
  clearError();
  clearWarn();
  state.busy = true;
  updateButtons();
  setStatus('Extraction Amelie…', 'busy');
  try {
    const res = await extractAndSaveAmelieToOpfs({
      confirmOverwrite: askOverwriteConfirmationUi,
    });
    state.kittenAmelieExtraction = res;
    if (!res.ok) {
      const msg = (res.errors || []).join(' | ') || 'Échec extraction Amelie.';
      if (els.kittenAmelieStatus) els.kittenAmelieStatus.textContent = 'Échec : ' + msg;
      showError(msg);
      setStatus('Erreur extraction Amelie', 'error');
      return;
    }
    const disk = await inspectOpfsDir(KITTEN_OPFS_DIR, KITTEN_IMPORT_FILENAMES.concat([KITTEN_VOICE_BIN_NAME]));
    state.storageSnapshots.kitten = disk;
    if (res.skippedOverwrite) {
      if (els.kittenAmelieStatus) {
        els.kittenAmelieStatus.textContent =
          KITTEN_VOICE_BIN_NAME + ' déjà présent et conservé (remplacement annulé).';
      }
      setStatus('Amelie conservé', 'ready');
      logLine('Extraction Amelie annulée : fichier existant conservé intact.');
      return;
    }
    const summary =
      KITTEN_VOICE_BIN_NAME +
      ' extrait et vérifié (' +
      res.rows +
      '×' +
      res.cols +
      ' Float32, ' +
      res.byteLength +
      ' o, min=' +
      res.min +
      ', max=' +
      res.max +
      ', SHA-256=' +
      (res.sha256 ? res.sha256.slice(0, 16) + '…' : 'NON VÉRIFIÉ') +
      '). Synthèse toujours bloquée tant que la parité G2P n’est pas validée.';
    if (els.kittenAmelieStatus) els.kittenAmelieStatus.textContent = summary;
    setStatus('Amelie extrait (522 240 o)', 'ready');
    logLine(summary);
  } catch (err) {
    const msg = (err && (err.message || String(err))) || 'Erreur extraction Amelie.';
    if (els.kittenAmelieStatus) els.kittenAmelieStatus.textContent = 'Échec : ' + msg;
    showError(msg);
    setStatus('Erreur extraction Amelie', 'error');
  } finally {
    state.busy = false;
    updateButtons();
  }
}

function rejectAllPendingWorkerCalls(reason) {
  state.workerPending.forEach((entry) => {
    try {
      entry.reject(new Error(reason));
    } catch {
      // Ignore
    }
  });
  state.workerPending.clear();
}

function stopAudioPlayback() {
  state.stopRequested = true;
  if (state.activeAudioSource) {
    try {
      state.activeAudioSource.stop();
      state.activeAudioSource.disconnect();
    } catch {
      // Ignore
    }
    state.activeAudioSource = null;
  }
  updateButtons();
}

function terminateActiveWorker(reason = 'Worker détruit par l’utilisateur.') {
  const prevEngine = state.activeEngine;
  stopAudioPlayback();
  if (state.worker) {
    try {
      state.worker.terminate();
    } catch {
      // Ignore
    }
    state.worker = null;
  }
  rejectAllPendingWorkerCalls(reason);
  state.activeEngine = null;
  state.engineReady = false;
  state.kittenInferenceReady = false;
  state.busy = false;
  setProgress(0, 0);
  updateButtons();
  updateMemoryCards(readMainJsMemory(), null);
  return prevEngine;
}

function createWorkerForEngine(engine) {
  const url = engine === 'piper' ? PIPER_WORKER_URL : KITTEN_WORKER_URL;
  const worker = new Worker(url, { type: 'module' });
  worker.onmessage = (event) => {
    const msg = event.data || {};
    const entry = state.workerPending.get(msg.id);
    if (!entry) return;
    state.workerPending.delete(msg.id);
    if (msg.ok) {
      entry.resolve(msg.result);
    } else {
      const err = new Error(msg.error || 'Erreur Worker inconnue.');
      err.workerMemory = msg.memory || null;
      entry.reject(err);
    }
  };
  worker.onerror = (event) => {
    const detail = (event && event.message) || 'Erreur fatale dans le Worker.';
    rejectAllPendingWorkerCalls('[Worker ' + engine + '] ' + detail);
    terminateActiveWorker('[Worker ' + engine + '] Arrêt après erreur : ' + detail);
    showError('[Worker ' + engine + '] ' + detail);
    setStatus('Erreur Worker', 'error');
  };
  state.worker = worker;
  state.activeEngine = engine;
  state.engineReady = false;
  state.kittenInferenceReady = false;
  return worker;
}

function callWorker(type, payload = {}) {
  if (!state.worker) {
    return Promise.reject(new Error('Aucun Worker actif. Chargez d’abord un moteur.'));
  }
  const id = (state.workerSeq += 1);
  return new Promise((resolve, reject) => {
    state.workerPending.set(id, { resolve, reject });
    state.worker.postMessage({ id, type, payload });
  });
}

async function ensureAudioContext() {
  if (!state.audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API indisponible dans ce navigateur.');
    }
    state.audioCtx = new AudioCtx();
  }
  if (state.audioCtx.state === 'suspended') {
    await state.audioCtx.resume();
  }
  return state.audioCtx;
}

async function playPcmBuffer(floatSamples, sampleRate) {
  const audioCtx = await ensureAudioContext();
  const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 16000;
  const buf = audioCtx.createBuffer(1, floatSamples.length, rate);
  buf.getChannelData(0).set(floatSamples);
  return new Promise((resolve) => {
    const source = audioCtx.createBufferSource();
    source.buffer = buf;
    source.connect(audioCtx.destination);
    state.activeAudioSource = source;
    updateButtons();
    source.onended = () => {
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
      if (state.activeAudioSource === source) {
        state.activeAudioSource = null;
      }
      updateButtons();
      resolve();
    };
    source.start();
  });
}

async function handleMeasureBaseline() {
  clearError();
  const mainMem = readMainJsMemory();
  let storageEstimate = null;
  if (navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      storageEstimate = await navigator.storage.estimate();
    } catch {
      storageEstimate = null;
    }
  }
  const [piperDisk, kittenDisk] = await Promise.all([
    inspectOpfsDir(PIPER_OPFS_DIR, [PIPER_VOICE_ID + '.onnx', PIPER_VOICE_ID + '.onnx.json']),
    inspectOpfsDir(KITTEN_OPFS_DIR, ['kitten_tts_2_pico_fr_int4.onnx', 'config.json', 'vocab.json']),
  ]);
  state.storageSnapshots.piper = piperDisk;
  state.storageSnapshots.kitten = kittenDisk;
  state.baselineCaptured = true;

  if (els.storageLine) {
    const pText = piperDisk.exists
      ? 'Piper OPFS : ' + fmtBytes(piperDisk.totalBytes) + ' (' + Object.keys(piperDisk.files).length + ' fichiers)'
      : 'Piper OPFS : absent';
    const kText = kittenDisk.exists
      ? 'Kitten OPFS : ' + fmtBytes(kittenDisk.totalBytes) + ' (' + Object.keys(kittenDisk.files).length + ' fichiers)'
      : 'Kitten OPFS : absent';
    const qText = storageEstimate && storageEstimate.usage != null
      ? ' · Quota origine utilisé : ' + fmtMo(storageEstimate.usage)
      : '';
    els.storageLine.textContent = pText + ' · ' + kText + qText;
  }

  const workerMem = state.worker
    ? await callWorker('ping').then((r) => (r && r.memory) || null).catch(() => null)
    : null;

  recordResult({
    step: 'Mémoire initiale',
    engine: state.activeEngine || 'aucun',
    mainMem,
    workerMem,
    notes: mainMem.available
      ? 'JS heap uniquement (hors WASM/RSS). Voir DevTools USB pour la RAM totale.'
      : 'performance.memory indisponible ; relevez le PSS via DevTools USB / dumpsys meminfo.',
    details: { storageEstimate, piperDisk, kittenDisk, capabilities: getEnvironmentCapabilities() },
  });
  logLine('Mémoire initiale relevée (OPFS inspecté sans téléchargement).');
}

async function handleLoadPiper() {
  clearError();
  clearWarn();
  state.busy = true;
  state.stopRequested = false;
  updateButtons();
  setStatus('Chargement Piper…', 'busy');

  try {
    if (state.worker) {
      const prev = terminateActiveWorker('Bascule exclusive vers Piper Siwis Low.');
      logLine('Mode exclusif : Worker précédent terminé (' + prev + ').');
    }
    state.busy = true;
    updateButtons();

    const disk = await inspectOpfsDir(PIPER_OPFS_DIR, [
      PIPER_VOICE_ID + '.onnx',
      PIPER_VOICE_ID + '.onnx.json',
    ]);
    state.storageSnapshots.piper = disk;
    if (!disk.exists || disk.missing.length > 0) {
      throw new Error(
        'Voix Piper fr_FR-siwis-low introuvable dans OPFS (' +
          PIPER_OPFS_DIR +
          '/). Téléchargez-la d’abord dans les paramètres de Pauline. Fichiers manquants : ' +
          disk.missing.join(', ')
      );
    }

    createWorkerForEngine('piper');
    const t0 = performance.now();
    const res = await callWorker('init', {
      voiceId: PIPER_VOICE_ID,
      forceReload: true,
      verifyInference: false,
    });
    const loadMs = performance.now() - t0;

    if (!res || !res.stored) {
      throw new Error('Le Worker Piper ne détecte pas fr_FR-siwis-low dans OPFS.');
    }

    state.sampleRate = Number(res.sampleRate || 16000);
    state.engineReady = true;
    state.lastPcmBytes = 0;
    state.cumulativePcmBytes = 0;
    state.cumulativeAudioMs = 0;
    setStatus('Piper prêt (' + state.sampleRate + ' Hz)', 'ready');

    recordResult({
      step: 'Chargement moteur',
      engine: 'piper (' + PIPER_VOICE_ID + ')',
      timeMs: loadMs,
      mainMem: readMainJsMemory(),
      workerMem: null,
      notes:
        'OPFS=' +
        fmtBytes(disk.totalBytes) +
        ' ; worker piper-worker.js inchangé (performance.memory non exposé par piper-worker.js).',
      details: { sampleRate: state.sampleRate, disk, knownStaticAssets: KNOWN_ASSET_BYTES },
    });
    logLine(
      'Piper ' + PIPER_VOICE_ID + ' chargé en ' + loadMs.toFixed(0) + ' ms (' + state.sampleRate + ' Hz).'
    );
  } catch (err) {
    terminateActiveWorker('Échec chargement Piper.');
    setStatus('Erreur Piper', 'error');
    showError((err && (err.message || String(err))) || 'Échec du chargement de Piper.');
  } finally {
    state.busy = false;
    updateButtons();
  }
}

async function handleLoadKitten() {
  clearError();
  clearWarn();
  state.busy = true;
  state.stopRequested = false;
  updateButtons();
  setStatus('Vérification Kitten…', 'busy');

  try {
    if (state.worker) {
      const prev = terminateActiveWorker('Bascule exclusive vers Kitten Pico Amelie.');
      logLine('Mode exclusif : Worker précédent terminé (' + prev + ').');
    }
    state.busy = true;
    updateButtons();

    createWorkerForEngine('kitten');
    const t0 = performance.now();
    const res = await callWorker('init', {});
    const loadMs = performance.now() - t0;

    state.sampleRate = Number(res.sampleRate || 24000);
    state.engineReady = Boolean(res.loaded);
    state.kittenInferenceReady = Boolean(res.inferenceReady);
    state.storageSnapshots.kitten = res.storage || null;

    if (els.kittenCompatNote) {
      const meta = res.metadata || {};
      const metaParts = [];
      if (meta.modelType) metaParts.push('type=' + meta.modelType);
      if (meta.sampleRate) metaParts.push(meta.sampleRate + ' Hz');
      if (typeof meta.tokenCount === 'number') metaParts.push(meta.tokenCount + ' tokens');
      if (res.onnxContract && Array.isArray(res.onnxContract.inputNames)) {
        metaParts.push('inputs=[' + res.onnxContract.inputNames.join(', ') + ']');
      }
      if (res.onnxContract && Array.isArray(res.onnxContract.outputNames)) {
        metaParts.push('outputs=[' + res.onnxContract.outputNames.join(', ') + ']');
      }
      els.kittenCompatNote.textContent =
        'ORT 1.20.1 (GatherSliceToSplitFusion désactivé) : SESSION ONNX CHARGÉE' +
        (metaParts.length > 0 ? ' (' + metaParts.join(', ') + ')' : '') +
        '. Synthèse Amelie activée dans ce laboratoire isolé ; Piper Siwis reste inchangé et disponible en retour.';
    }

    if (!state.kittenInferenceReady && Array.isArray(res.blockers) && res.blockers.length > 0) {
      setStatus('Kitten ONNX chargé (Amelie à préparer)', 'busy');
      showWarn(res.blockers.join(' '));
    } else {
      setStatus('Kitten prêt (' + state.sampleRate + ' Hz)', 'ready');
    }

    recordResult({
      step: 'Chargement moteur',
      engine: 'kitten-pico-amelie',
      timeMs: res.loadMs || loadMs,
      mainMem: readMainJsMemory(),
      workerMem: res.memory || null,
      notes: state.kittenInferenceReady
        ? 'Session ORT 1.20.1 Opset 21 OK (24 kHz).'
        : 'Session ONNX chargée ; extraction de amelie.voice.bin encore nécessaire avant synthèse.',
      details: res,
    });
    logLine('Kitten Pico Amelie vérifié en ' + (res.loadMs || loadMs).toFixed(0) + ' ms.');
  } catch (err) {
    const workerMem = err && err.workerMemory ? err.workerMemory : null;
    terminateActiveWorker('Kitten non prêt ou incompatible.');
    setStatus('Kitten en attente', 'error');
    const msg = (err && (err.message || String(err))) || 'Échec du chargement de Kitten.';
    if (els.kittenCompatNote) {
      els.kittenCompatNote.textContent =
        'Compatibilité ORT 1.20.1 / Opset 21 / DequantizeLinear block_size 128 : ÉCHEC ou NON VÉRIFIÉ — ' + msg;
    }
    showError(msg);
    recordResult({
      step: 'Chargement moteur (échec)',
      engine: 'kitten-pico-amelie',
      mainMem: readMainJsMemory(),
      workerMem,
      notes: msg,
    });
  } finally {
    state.busy = false;
    updateButtons();
  }
}

async function synthesizeOneSentence(text) {
  if (state.activeEngine === 'piper') {
    const t0 = performance.now();
    const phonRes = await callWorker('phonemizeBatch', {
      runId: 'bench-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      chunks: [text],
      mainSentEpochMs: Date.now(),
    });
    const phonemeIds =
      phonRes && Array.isArray(phonRes.phonemeIdsPerChunk) && phonRes.phonemeIdsPerChunk[0]
        ? phonRes.phonemeIdsPerChunk[0]
        : null;
    if (!phonemeIds || phonemeIds.length === 0) {
      throw new Error('Phonémisation Piper vide pour la phrase : ' + text);
    }
    const synthRes = await callWorker('synthesizeFromPhonemeIds', {
      runId: 'bench-onnx-' + Date.now(),
      phonemeIds,
      mainSentEpochMs: Date.now(),
    });
    const genMs = performance.now() - t0;
    const samplesBuffer = synthRes.samplesBuffer;
    const pcmBytes = samplesBuffer ? samplesBuffer.byteLength : 0;
    const sampleRate = Number(synthRes.sampleRate || state.sampleRate || 16000);
    const floatSamples = new Float32Array(samplesBuffer);
    const audioMs = (floatSamples.length / sampleRate) * 1000;
    const rtf = audioMs > 0 ? genMs / audioMs : 0;
    return { genMs, audioMs, rtf, pcmBytes, sampleRate, floatSamples };
  }

  if (state.activeEngine === 'kitten') {
    const res = await callWorker('synthesizeText', { text });
    if (!res || !res.samplesBuffer) {
      throw new Error('Kitten n’a renvoyé aucun échantillon audio.');
    }
    return {
      ...res,
      floatSamples: new Float32Array(res.samplesBuffer),
    };
  }

  throw new Error('Aucun moteur chargé.');
}

async function handleSpeakOne() {
  clearError();
  const text = (els.inputPhrase && els.inputPhrase.value ? els.inputPhrase.value : '').trim();
  if (!text) {
    showError('Saisissez une phrase de test avant de lancer la synthèse.');
    return;
  }
  state.busy = true;
  state.stopRequested = false;
  updateButtons();
  setStatus('Synthèse 1 phrase…', 'busy');

  try {
    const res = await synthesizeOneSentence(text);
    state.lastPcmBytes = res.pcmBytes;
    state.cumulativePcmBytes += res.pcmBytes;
    state.cumulativeAudioMs += res.audioMs;
    recordResult({
      step: '1 phrase (1er segment)',
      engine: state.activeEngine,
      timeMs: res.genMs,
      audioMs: res.audioMs,
      rtf: res.rtf,
      pcmBytes: res.pcmBytes,
      mainMem: readMainJsMemory(),
      notes: 'Échantillonnage ' + res.sampleRate + ' Hz ; RTF = temps_gen / durée_audio.',
      details: res.details || null,
    });
    if (els.chkPlayAudio && els.chkPlayAudio.checked) {
      await playPcmBuffer(res.floatSamples, res.sampleRate);
    }
    setStatus('Prêt (' + res.sampleRate + ' Hz)', 'ready');
    logLine(
      '1 phrase : ' +
        res.genMs.toFixed(0) +
        ' ms / audio ' +
        res.audioMs.toFixed(0) +
        ' ms (RTF ' +
        res.rtf.toFixed(3) +
        ', ' +
        fmtBytes(res.pcmBytes) +
        ').'
    );
  } catch (err) {
    showError((err && (err.message || String(err))) || 'Échec de synthèse.');
    setStatus('Erreur synthèse', 'error');
  } finally {
    state.busy = false;
    updateButtons();
  }
}

async function runCorpusBatch(count) {
  clearError();
  const sentences = TEST_CORPUS_30.slice(0, count);
  state.busy = true;
  state.stopRequested = false;
  updateButtons();
  setStatus('Série ' + count + ' phrases…', 'busy');
  setProgress(0, count, 'Démarrage');

  let totalGenMs = 0;
  let totalAudioMs = 0;
  let totalPcmBytes = 0;
  let maxRtf = 0;
  let firstSegmentMs = null;
  const perSentence = [];

  try {
    for (let i = 0; i < sentences.length; i += 1) {
      if (state.stopRequested) {
        logLine('Série interrompue à ' + i + ' / ' + count + '.');
        break;
      }
      const res = await synthesizeOneSentence(sentences[i]);
      if (firstSegmentMs === null) firstSegmentMs = res.genMs;
      totalGenMs += res.genMs;
      totalAudioMs += res.audioMs;
      totalPcmBytes += res.pcmBytes;
      if (res.rtf > maxRtf) maxRtf = res.rtf;
      state.lastPcmBytes = res.pcmBytes;
      state.cumulativePcmBytes += res.pcmBytes;
      state.cumulativeAudioMs += res.audioMs;
      perSentence.push({
        index: i + 1,
        chars: sentences[i].length,
        genMs: Number(res.genMs.toFixed(1)),
        audioMs: Number(res.audioMs.toFixed(1)),
        rtf: Number(res.rtf.toFixed(3)),
        pcmBytes: res.pcmBytes,
      });
      setProgress(i + 1, count, 'RTF=' + res.rtf.toFixed(2));
      if (els.chkPlayAudio && els.chkPlayAudio.checked && !state.stopRequested) {
        await playPcmBuffer(res.floatSamples, res.sampleRate);
      }
    }

    const avgRtf = totalAudioMs > 0 ? totalGenMs / totalAudioMs : 0;
    const workerMem = state.worker
      ? await callWorker('ping').then((r) => (r && r.memory) || null).catch(() => null)
      : null;

    recordResult({
      step: 'Après ' + perSentence.length + ' phrases',
      engine: state.activeEngine,
      timeMs: totalGenMs,
      audioMs: totalAudioMs,
      rtf: avgRtf,
      pcmBytes: totalPcmBytes,
      mainMem: readMainJsMemory(),
      workerMem,
      notes:
        '1er segment=' +
        (firstSegmentMs !== null ? firstSegmentMs.toFixed(0) : '—') +
        ' ms ; RTF pic=' +
        maxRtf.toFixed(3) +
        (state.stopRequested ? ' (interrompu)' : ''),
      details: { countRequested: count, countDone: perSentence.length, maxRtf, firstSegmentMs, perSentence },
    });
    setStatus('Prêt (' + state.sampleRate + ' Hz)', 'ready');
    logLine(
      'Série ' +
        perSentence.length +
        ' phrases : total ' +
        totalGenMs.toFixed(0) +
        ' ms / audio ' +
        totalAudioMs.toFixed(0) +
        ' ms (RTF moyen ' +
        avgRtf.toFixed(3) +
        ', pic ' +
        maxRtf.toFixed(3) +
        ').'
    );
  } catch (err) {
    showError((err && (err.message || String(err))) || 'Erreur durant la série.');
    setStatus('Erreur série', 'error');
  } finally {
    state.busy = false;
    updateButtons();
  }
}

async function handleResetSession() {
  clearError();
  if (!state.worker) return;
  state.busy = true;
  updateButtons();
  try {
    const t0 = performance.now();
    const res = await callWorker('resetSession', {});
    const ms = performance.now() - t0;
    state.engineReady = false;
    state.kittenInferenceReady = false;
    const workerMem = (res && res.memory) || null;
    recordResult({
      step: 'Après resetSession',
      engine: state.activeEngine,
      timeMs: ms,
      mainMem: readMainJsMemory(),
      workerMem,
      notes: 'Session ONNX libérée ; mémoire linéaire WASM toujours réservée tant que le Worker existe.',
    });
    setStatus('Session réinitialisée (Worker vivant)', 'busy');
    logLine('Session réinitialisée (Worker encore en mémoire).');
  } catch (err) {
    showError((err && (err.message || String(err))) || 'Échec de resetSession.');
  } finally {
    state.busy = false;
    updateButtons();
  }
}

function handleTerminateWorker() {
  clearError();
  const prevEngine = terminateActiveWorker('Destruction explicite du Worker.');
  recordResult({
    step: 'Après destruction Worker',
    engine: prevEngine || 'aucun',
    mainMem: readMainJsMemory(),
    workerMem: null,
    notes: 'worker.terminate() exécuté : libération complète de la mémoire WASM du Worker.',
  });
  setStatus('Worker détruit', 'idle');
  logLine('Worker détruit complètement (' + (prevEngine || 'aucun') + ').');
}

function handleExportJson() {
  const payload = {
    schema: 'pauline-tts-bench-v1',
    exportedAtIso: new Date().toISOString(),
    environment: getEnvironmentCapabilities(),
    androidLimitsNote:
      'performance.memory ne mesure que le tas JS (hors WASM, AudioBuffer et vidéos). ' +
      'Sur GitHub Pages (sans COOP/COEP), la RAM totale (RSS/PSS) doit être relevée via chrome://inspect ou adb shell dumpsys meminfo.',
    corpusCount: TEST_CORPUS_30.length,
    corpus: TEST_CORPUS_30,
    storageSnapshots: state.storageSnapshots,
    kittenImport: state.kittenImportReport,
    kittenAmelieExtraction: state.kittenAmelieExtraction,
    knownStaticVendorBytes: KNOWN_ASSET_BYTES,
    results: state.results,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = 'tts-bench-report-' + stamp + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  logLine('Rapport JSON exporté (' + state.results.length + ' entrées).');
}

function wireEvents() {
  if (els.btnBaseline) els.btnBaseline.addEventListener('click', () => void handleMeasureBaseline());
  if (els.btnLoadPiper) els.btnLoadPiper.addEventListener('click', () => void handleLoadPiper());
  if (els.btnLoadKitten) els.btnLoadKitten.addEventListener('click', () => void handleLoadKitten());
  if (els.btnImportKitten && els.inputKittenFiles) {
    els.btnImportKitten.addEventListener('click', () => els.inputKittenFiles.click());
    els.inputKittenFiles.addEventListener('change', (event) => {
      const files = event && event.target && event.target.files ? event.target.files : [];
      if (files.length > 0) {
        void handleKittenFilesSelected(files);
      }
    });
  }
  if (els.btnExtractAmelie) els.btnExtractAmelie.addEventListener('click', () => void handleExtractAmelie());
  if (els.btnSpeakOne) els.btnSpeakOne.addEventListener('click', () => void handleSpeakOne());
  if (els.btnRun10) els.btnRun10.addEventListener('click', () => void runCorpusBatch(10));
  if (els.btnRun30) els.btnRun30.addEventListener('click', () => void runCorpusBatch(30));
  if (els.btnResetSession) els.btnResetSession.addEventListener('click', () => void handleResetSession());
  if (els.btnTerminate) els.btnTerminate.addEventListener('click', () => handleTerminateWorker());
  if (els.btnExportJson) els.btnExportJson.addEventListener('click', () => handleExportJson());
  if (els.btnStopAudio) els.btnStopAudio.addEventListener('click', () => stopAudioPlayback());
}

// Initialisation passive uniquement : aucun Worker, aucun téléchargement, aucun AudioContext au démarrage.
wireEvents();
updateButtons();
updateMemoryCards(readMainJsMemory(), null);
