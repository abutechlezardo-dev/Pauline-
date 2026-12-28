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
};

const els = {
  statusPill: document.getElementById('bench-status-pill'),
  errorBanner: document.getElementById('bench-error-banner'),
  warnBanner: document.getElementById('bench-warn-banner'),
  btnBaseline: document.getElementById('btn-measure-baseline'),
  btnLoadPiper: document.getElementById('btn-load-piper'),
  btnLoadKitten: document.getElementById('btn-load-kitten'),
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

    if (!state.kittenInferenceReady && Array.isArray(res.blockers) && res.blockers.length > 0) {
      setStatus('Kitten ONNX chargé (synthèse bloquée)', 'busy');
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
        : 'Session ONNX chargée ; synthèse bloquée (Phase 2 : phonémiseur / format voix Amelie).',
      details: res,
    });
    logLine('Kitten Pico Amelie vérifié en ' + (res.loadMs || loadMs).toFixed(0) + ' ms.');
  } catch (err) {
    const workerMem = err && err.workerMemory ? err.workerMemory : null;
    terminateActiveWorker('Kitten non prêt ou incompatible.');
    setStatus('Kitten en attente', 'error');
    const msg = (err && (err.message || String(err))) || 'Échec du chargement de Kitten.';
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
    return res;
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
