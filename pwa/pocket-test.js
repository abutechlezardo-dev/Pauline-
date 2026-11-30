/* Isolated controller for pwa/pocket-test.html.
 * Zero shared state with Pauline's main app.js, Piper, Gemini, photos, or memories.
 */
(() => {
  'use strict';

  const DEFAULT_TEST_TEXT =
    "Bonjour, je suis Pauline. Tu m'as manqué aujourd'hui. Comment s'est passée ta journée ?";

  const ui = {
    downloadBtn: document.getElementById('pocket-download-btn'),
    preloadBtn: document.getElementById('pocket-preload-btn'),
    deleteBtn: document.getElementById('pocket-delete-btn'),
    speakBtn: document.getElementById('pocket-speak-btn'),
    fantineBtn: document.getElementById('pocket-fantine-btn'),
    estelleBtn: document.getElementById('pocket-estelle-btn'),
    voiceFantineOpt: document.getElementById('pocket-voice-fantine-opt'),
    voiceEstelleOpt: document.getElementById('pocket-voice-estelle-opt'),
    stopBtn: document.getElementById('pocket-stop-btn'),
    releaseBtn: document.getElementById('pocket-release-btn'),
    textInput: document.getElementById('pocket-text-input'),
    resetTextBtn: document.getElementById('pocket-reset-text-btn'),
    clearTextBtn: document.getElementById('pocket-clear-text-btn'),
    statusPill: document.getElementById('pocket-status-pill'),
    progressWrap: document.getElementById('pocket-progress-wrap'),
    progressFill: document.getElementById('pocket-progress-fill'),
    progressText: document.getElementById('pocket-progress-text'),
    initTimeValue: document.getElementById('pocket-init-time'),
    genTimeValue: document.getElementById('pocket-gen-time'),
    audioDurationValue: document.getElementById('pocket-audio-duration'),
    frameTimeValue: document.getElementById('pocket-frame-time'),
    sessionsStateValue: document.getElementById('pocket-sessions-state'),
    voiceStateValue: document.getElementById('pocket-voice-state'),
    memoryValue: document.getElementById('pocket-memory-info'),
    stageLog: document.getElementById('pocket-stage-log'),
    errorBox: document.getElementById('pocket-error-box'),
    audioWrap: document.getElementById('pocket-audio-wrap'),
    audioPlayer: document.getElementById('pocket-audio-player'),
    audioMeta: document.getElementById('pocket-audio-meta'),
    swWarningBox: document.getElementById('pocket-sw-warning'),
  };

  const state = {
    worker: null,
    engineReady: false,
    downloading: false,
    preloading: false,
    releasing: false,
    busy: false,
    selectedVoice: 'fantine',
    activeRunId: 0,
    firstInitMsRecorded: null,
    audioCtx: null,
    activeSources: [],
    nextPlayTime: 0,
    receivedChunks: [],
    receivedSampleRate: 24000,
    lastBlobUrl: null,
    cancelWatchdog: null,
    currentStage: 'idle',
  };

  function isActionLocked() {
    return state.downloading || state.preloading || state.releasing || state.busy;
  }

  function setStatus(text, tone = 'idle') {
    ui.statusPill.textContent = text;
    ui.statusPill.dataset.tone = tone;
  }

  function showError(message) {
    if (!message) {
      ui.errorBox.classList.add('hidden');
      ui.errorBox.textContent = '';
      return;
    }
    ui.errorBox.textContent = message;
    ui.errorBox.classList.remove('hidden');
  }

  function appendLog(line) {
    const stamp = new Date().toLocaleTimeString('fr-FR');
    ui.stageLog.textContent = '[' + stamp + '] ' + line;
  }

  function setSelectedVoice(voiceId) {
    if (voiceId !== 'fantine' && voiceId !== 'estelle') return;
    state.selectedVoice = voiceId;
    ui.voiceFantineOpt.setAttribute('aria-pressed', voiceId === 'fantine' ? 'true' : 'false');
    ui.voiceEstelleOpt.setAttribute('aria-pressed', voiceId === 'estelle' ? 'true' : 'false');
  }

  function formatRuntimeSummary(mem) {
    const rt = mem && mem.runtimeInfo;
    if (!rt) return 'WASM SIMD (en attente)';
    const threadLabel = rt.wasmThreads > 1 ? rt.wasmThreads + ' threads WASM' : '1 thread WASM';
    const isoLabel = rt.crossOriginIsolated ? 'COOP/COEP actif' : 'mono-thread (GitHub Pages sans COOP/COEP)';
    return threadLabel + ' SIMD · ' + isoLabel;
  }

  function formatMemoryInfo(mem) {
    if (mem) {
      if (mem.sessionsLoaded) {
        ui.sessionsStateValue.textContent = 'En mémoire (prêtes · ' + formatRuntimeSummary(mem) + ')';
      } else {
        ui.sessionsStateValue.textContent = 'Non chargées';
      }
      if (mem.loadedVoiceLabel) {
        ui.voiceStateValue.textContent = mem.loadedVoiceLabel + ' en mémoire (KV pré-décodé)';
      } else {
        ui.voiceStateValue.textContent = 'Aucun en mémoire';
      }
    }

    const parts = [];
    if (mem && mem.deviceMemoryGB) parts.push('RAM appareil ~' + mem.deviceMemoryGB + ' Go');
    if (mem && mem.cores) parts.push(mem.cores + ' cœurs CPU');
    if (mem && mem.jsHeapMB !== null) {
      parts.push('Tas JS Worker : ' + mem.jsHeapMB + ' / ' + mem.jsHeapLimitMB + ' Mo');
    } else if (window.performance && window.performance.memory) {
      const used = Math.round((window.performance.memory.usedJSHeapSize / 1048576) * 10) / 10;
      parts.push('Tas JS page : ' + used + ' Mo');
    } else {
      parts.push('Tas WASM non exposé directement par Chrome Android');
    }
    if (mem && mem.storageEstimate) {
      parts.push('Stockage origine : ' + mem.storageEstimate.usageMB + ' / ' + mem.storageEstimate.quotaMB + ' Mo');
    }
    if (mem && mem.runtimeInfo) {
      parts.push(formatRuntimeSummary(mem));
    }
    ui.memoryValue.textContent = parts.join(' · ');
  }

  function updateButtons() {
    const locked = isActionLocked();
    const canRun = state.engineReady && !locked;
    ui.downloadBtn.disabled = locked;
    ui.preloadBtn.disabled = !canRun;
    ui.deleteBtn.disabled = !canRun;
    ui.speakBtn.disabled = !canRun;
    ui.fantineBtn.disabled = !canRun;
    ui.estelleBtn.disabled = !canRun;
    ui.voiceFantineOpt.disabled = locked;
    ui.voiceEstelleOpt.disabled = locked;
    ui.releaseBtn.disabled = locked;
    ui.stopBtn.disabled =
      !state.busy &&
      state.activeSources.length === 0 &&
      (!ui.audioPlayer || ui.audioPlayer.paused);
  }

  function unlockAudioContext(sampleRate = 24000) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) {
      state.audioCtx = new AudioCtx({ sampleRate });
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }
    return state.audioCtx;
  }

  function stopAudioPlayback(releaseBlob = false) {
    for (const src of state.activeSources) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // Ignore stop errors
      }
    }
    state.activeSources = [];
    state.nextPlayTime = 0;

    if (ui.audioPlayer && !ui.audioPlayer.paused) {
      try {
        ui.audioPlayer.pause();
        ui.audioPlayer.currentTime = 0;
      } catch {
        // Ignore pause errors
      }
    }
    if (releaseBlob) {
      state.receivedChunks = [];
      if (state.lastBlobUrl) {
        URL.revokeObjectURL(state.lastBlobUrl);
        state.lastBlobUrl = null;
        ui.audioPlayer.removeAttribute('src');
        ui.audioPlayer.load();
        ui.audioWrap.classList.add('hidden');
      }
    }
  }

  function encodeWavBlob(pcm, sampleRate) {
    const byteLen = pcm.length * 2;
    const buffer = new ArrayBuffer(44 + byteLen);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + byteLen, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, byteLen, true);
    let offset = 44;
    for (let i = 0; i < pcm.length; i++) {
      const clamped = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(offset, Math.round(clamped * 32767), true);
      offset += 2;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function scheduleChunkPlayback(pcm, sampleRate) {
    const ctx = unlockAudioContext(sampleRate);
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const audioBuffer = ctx.createBuffer(1, pcm.length, sampleRate);
    audioBuffer.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, state.nextPlayTime || 0);
    state.nextPlayTime = startAt + audioBuffer.duration;
    state.activeSources.push(src);

    src.onended = () => {
      state.activeSources = state.activeSources.filter((item) => item !== src);
      updateButtons();
    };
    src.start(startAt);
    updateButtons();
  }

  function buildFullWavFromChunks(chunks, sampleRate) {
    const totalSamples = chunks.reduce((sum, seg) => sum + seg.length, 0);
    const fullPcm = new Float32Array(totalSamples);
    let cursor = 0;
    for (const seg of chunks) {
      fullPcm.set(seg, cursor);
      cursor += seg.length;
    }
    const wavBlob = encodeWavBlob(fullPcm, sampleRate);
    if (state.lastBlobUrl) URL.revokeObjectURL(state.lastBlobUrl);
    state.lastBlobUrl = URL.createObjectURL(wavBlob);
    ui.audioPlayer.src = state.lastBlobUrl;
    ui.audioWrap.classList.remove('hidden');
  }

  function spawnWorker() {
    if (state.worker) {
      try {
        state.worker.terminate();
      } catch {
        // Ignore terminate error
      }
      state.worker = null;
    }

    const worker = new Worker('./pocket-worker.js', { type: 'module' });
    state.worker = worker;

    worker.onerror = (event) => {
      const wasActive = isActionLocked();
      clearCancelWatchdog();
      state.busy = false;
      state.downloading = false;
      state.preloading = false;
      state.releasing = false;
      stopAudioPlayback(false);
      ui.sessionsStateValue.textContent = 'Non chargées (Worker interrompu)';
      ui.voiceStateValue.textContent = 'Aucun en mémoire';
      setStatus('Worker interrompu', 'error');
      showError(
        'Le Web Worker a été interrompu à l\'étape [' +
          state.currentStage +
          '] (' +
          (event?.message || 'arrêt brutal sans message — probable saturation mémoire / OOM sur mobile') +
          ').'
      );
      if (wasActive) appendLog('Crash Worker détecté et état réinitialisé.');
      state.worker = null;
      updateButtons();
    };

    worker.onmessageerror = () => {
      showError('Erreur de communication avec le Web Worker Pocket TTS.');
    };

    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.memory) formatMemoryInfo(msg.memory);

      switch (msg.type) {
        case 'stage':
          state.currentStage = msg.stage;
          if (msg.stage && msg.stage.startsWith('chargement session')) {
            ui.sessionsStateValue.textContent = 'Chargement en cours…';
          } else if (msg.stage && msg.stage.includes('voix')) {
            ui.voiceStateValue.textContent = 'Chargement en cours…';
          }
          appendLog('Étape : ' + msg.stage);
          break;

        case 'status':
          appendLog(msg.text || '');
          break;

        case 'status_result':
          applyOpfsStatus(msg.opfs);
          break;

        case 'download_progress':
          ui.progressWrap.classList.remove('hidden');
          ui.progressFill.style.width = (msg.pct || 0) + '%';
          ui.progressText.textContent =
            (msg.pct || 0) +
            '% · ' +
            (msg.loadedBytes / 1048576).toFixed(1) +
            ' / ' +
            (msg.totalBytes / 1048576).toFixed(1) +
            ' Mo — ' +
            (msg.currentFile || '');
          break;

        case 'download_done':
          state.downloading = false;
          applyOpfsStatus(msg.opfs);
          ui.progressFill.style.width = '100%';
          ui.progressText.textContent = 'Téléchargement terminé dans OPFS (202 Mo).';
          appendLog('Moteur français prêt dans OPFS (mimi_encoder exclu).');
          updateButtons();
          break;

        case 'deleted_opfs':
          applyOpfsStatus(msg.opfs);
          ui.progressWrap.classList.add('hidden');
          state.firstInitMsRecorded = null;
          ui.initTimeValue.textContent = '—';
          appendLog('Cache OPFS Pocket TTS supprimé.');
          updateButtons();
          break;

        case 'preloaded':
          state.preloading = false;
          if (!msg.sessionsReused && msg.initMs > 0) {
            state.firstInitMsRecorded = msg.initMs;
            ui.initTimeValue.textContent = (msg.initMs / 1000).toFixed(2) + ' s (initialisation complète)';
          } else if (state.firstInitMsRecorded !== null) {
            ui.initTimeValue.textContent =
              '0.00 s (déjà en mémoire · 1re init : ' + (state.firstInitMsRecorded / 1000).toFixed(2) + ' s)';
          } else {
            ui.initTimeValue.textContent = '0.00 s (sessions déjà en mémoire)';
          }
          setStatus('Prêt en mémoire (' + msg.voiceLabel + ')', 'ready');
          appendLog(
            'Préchargement terminé : ' +
              msg.voiceLabel +
              ' prêt (' +
              (msg.totalMs / 1000).toFixed(2) +
              ' s).'
          );
          updateButtons();
          break;

        case 'generation_progress':
          if (msg.runId === state.activeRunId && state.busy) {
            setStatus('Synthèse ' + msg.voiceId + ' (' + msg.chunkIndex + '/' + msg.chunkCount + ')…', 'busy');
            appendLog(
              'Bloc ' + msg.chunkIndex + '/' + msg.chunkCount + ' · frame ' + msg.step + '/' + msg.maxFrames
            );
          }
          break;

        case 'chunk_audio':
          if (msg.runId !== state.activeRunId) return;
          state.receivedSampleRate = msg.sampleRate;
          state.receivedChunks.push(msg.pcm);
          ui.audioMeta.textContent =
            msg.voiceLabel +
            ' · bloc ' +
            msg.chunkIndex +
            '/' +
            msg.chunkCount +
            ' (' +
            msg.audioDurationSec.toFixed(2) +
            ' s)';
          appendLog(
            'Bloc ' +
              msg.chunkIndex +
              '/' +
              msg.chunkCount +
              ' audible (' +
              msg.audioDurationSec.toFixed(2) +
              ' s en ' +
              (msg.chunkGenMs / 1000).toFixed(2) +
              ' s).'
          );
          try {
            scheduleChunkPlayback(msg.pcm, msg.sampleRate);
          } catch (playErr) {
            showError('Bloc audio généré mais lecture bloquée : ' + (playErr?.message || playErr));
          }
          break;

        case 'synthesized':
          clearCancelWatchdog();
          if (msg.runId !== state.activeRunId) return;
          state.busy = false;

          if (!msg.sessionsReused && msg.initMs > 0) {
            state.firstInitMsRecorded = msg.initMs;
            ui.initTimeValue.textContent =
              (msg.initMs / 1000).toFixed(2) +
              ' s (sessions)' +
              (msg.voiceLoadMs > 0 ? ' + ' + (msg.voiceLoadMs / 1000).toFixed(2) + ' s (voix)' : '');
          } else {
            const firstRef =
              state.firstInitMsRecorded !== null
                ? ' · 1re init : ' + (state.firstInitMsRecorded / 1000).toFixed(2) + ' s'
                : '';
            const voiceSuffix = msg.voiceLoadMs > 0 ? ' · changement voix : ' + (msg.voiceLoadMs / 1000).toFixed(2) + ' s' : '';
            ui.initTimeValue.textContent = '0.00 s (réutilisation en mémoire' + firstRef + voiceSuffix + ')';
          }

          ui.genTimeValue.textContent =
            (msg.genMs / 1000).toFixed(2) +
            ' s (1er son : ' +
            (msg.firstChunkMs / 1000).toFixed(2) +
            ' s · AR : ' +
            (msg.arMs / 1000).toFixed(2) +
            ' s · Mimi : ' +
            (msg.decMs / 1000).toFixed(2) +
            ' s)';
          ui.audioDurationValue.textContent =
            msg.audioDurationSec.toFixed(2) + ' s (' + msg.frames + ' frames, ' + msg.chunks + ' bloc(s))';
          ui.frameTimeValue.textContent = msg.avgMsPerFrame + ' ms / frame';
          ui.audioMeta.textContent = msg.voiceLabel + ' · ' + msg.voiceLicense;

          if (state.receivedChunks.length > 0) {
            buildFullWavFromChunks(state.receivedChunks, state.receivedSampleRate);
          }

          setStatus('Prêt (' + msg.voiceLabel + ' en mémoire)', 'ready');
          appendLog(
            'Synthèse terminée : ' +
              msg.audioDurationSec.toFixed(2) +
              ' s audio en ' +
              (msg.genMs / 1000).toFixed(2) +
              ' s (' +
              msg.avgMsPerFrame +
              ' ms/frame).'
          );
          updateButtons();
          break;

        case 'busy_ignored':
          appendLog('Clic supplémentaire ignoré : génération précédente déjà en cours.');
          break;

        case 'cancelled':
          clearCancelWatchdog();
          state.busy = false;
          setStatus(state.engineReady ? 'Prêt (OPFS)' : 'Non téléchargé', state.engineReady ? 'ready' : 'idle');
          appendLog('Génération arrêtée.');
          updateButtons();
          break;

        case 'released':
          clearCancelWatchdog();
          state.busy = false;
          state.releasing = false;
          state.firstInitMsRecorded = null;
          ui.initTimeValue.textContent = '— (sessions libérées)';
          setStatus(state.engineReady ? 'Prêt (mémoire libérée)' : 'Non téléchargé', state.engineReady ? 'ready' : 'idle');
          appendLog('Sessions ONNX et profil vocal libérés de la mémoire.');
          updateButtons();
          break;

        case 'error':
        case 'fatal_error':
          clearCancelWatchdog();
          state.downloading = false;
          state.preloading = false;
          state.releasing = false;
          state.busy = false;
          setStatus('Erreur', 'error');
          showError(msg.message || 'Erreur inconnue du moteur Pocket TTS.');
          appendLog('Échec : ' + (msg.message || 'erreur inconnue'));
          updateButtons();
          break;
      }
    };

    return worker;
  }

  function ensureWorker() {
    return state.worker || spawnWorker();
  }

  function clearCancelWatchdog() {
    if (state.cancelWatchdog !== null) {
      clearTimeout(state.cancelWatchdog);
      state.cancelWatchdog = null;
    }
  }

  function applyOpfsStatus(opfs) {
    if (!opfs || !opfs.opfsSupported) {
      state.engineReady = false;
      setStatus('OPFS indisponible', 'error');
      showError(opfs && opfs.error ? opfs.error : 'OPFS indisponible dans ce navigateur.');
      updateButtons();
      return;
    }
    state.engineReady = Boolean(opfs.ready);
    if (state.engineReady) {
      setStatus('Prêt dans OPFS (' + (opfs.totalBytes / 1048576).toFixed(1) + ' Mo)', 'ready');
    } else {
      const partialMB = (opfs.totalBytes / 1048576).toFixed(1);
      setStatus(opfs.totalBytes > 0 ? 'Partiel (' + partialMB + ' Mo)' : 'Non téléchargé', 'idle');
    }
    updateButtons();
  }

  async function inspectServiceWorkerSafety() {
    if (!ui.swWarningBox || !('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (reg && reg.active) {
        ui.swWarningBox.classList.remove('hidden');
      }
    } catch {
      // Ignore SW check error
    }
  }

  ui.downloadBtn.addEventListener('click', () => {
    if (isActionLocked()) return;
    showError('');
    state.downloading = true;
    setStatus('Téléchargement…', 'busy');
    ui.progressWrap.classList.remove('hidden');
    ui.progressFill.style.width = '0%';
    ui.progressText.textContent = 'Connexion à Hugging Face…';
    updateButtons();
    ensureWorker().postMessage({ type: 'download' });
  });

  ui.preloadBtn.addEventListener('click', () => {
    if (!state.engineReady || isActionLocked()) return;
    showError('');
    state.preloading = true;
    setStatus('Préchargement ' + state.selectedVoice + '…', 'busy');
    appendLog('Préchargement des sessions ONNX + profil ' + state.selectedVoice + '…');
    updateButtons();
    ensureWorker().postMessage({ type: 'preload_voice', voiceId: state.selectedVoice });
  });

  ui.deleteBtn.addEventListener('click', () => {
    if (isActionLocked()) return;
    showError('');
    stopAudioPlayback(true);
    ensureWorker().postMessage({ type: 'delete_opfs' });
  });

  ui.voiceFantineOpt.addEventListener('click', () => {
    if (isActionLocked()) return;
    setSelectedVoice('fantine');
  });

  ui.voiceEstelleOpt.addEventListener('click', () => {
    if (isActionLocked()) return;
    setSelectedVoice('estelle');
  });

  function startVoiceTest(voiceId) {
    if (!state.engineReady || isActionLocked()) return;
    const text = (ui.textInput.value || '').trim();
    if (!text) {
      showError('Saisis une phrase en français avant de lancer la lecture.');
      return;
    }

    // Lock synchronously before any async boundary to block double-clicks
    state.busy = true;
    state.activeRunId += 1;
    setSelectedVoice(voiceId);
    showError('');
    stopAudioPlayback(true);
    unlockAudioContext(24000);

    setStatus('Préparation ' + voiceId + '…', 'busy');
    ui.genTimeValue.textContent = 'En cours…';
    ui.audioDurationValue.textContent = 'En attente…';
    ui.frameTimeValue.textContent = 'En attente…';
    appendLog('Lancement lecture ' + voiceId + ' (run #' + state.activeRunId + ')…');
    updateButtons();

    ensureWorker().postMessage({
      type: 'synthesize',
      runId: state.activeRunId,
      voiceId,
      text,
    });
  }

  ui.speakBtn.addEventListener('click', () => startVoiceTest(state.selectedVoice));
  ui.fantineBtn.addEventListener('click', () => startVoiceTest('fantine'));
  ui.estelleBtn.addEventListener('click', () => startVoiceTest('estelle'));

  ui.stopBtn.addEventListener('click', () => {
    stopAudioPlayback(false);
    if (!state.busy) {
      updateButtons();
      return;
    }
    const runToAbort = state.activeRunId;
    state.activeRunId += 1;
    if (state.worker) {
      state.worker.postMessage({ type: 'cancel', runId: runToAbort });
      clearCancelWatchdog();
      state.cancelWatchdog = setTimeout(() => {
        if (!state.busy) return;
        state.busy = false;
        spawnWorker().postMessage({ type: 'check_status' });
        setStatus(state.engineReady ? 'Interrompu (Worker redémarré)' : 'Non téléchargé', 'idle');
        appendLog('Worker réinitialisé pour stopper immédiatement l\'exécution WASM.');
        updateButtons();
      }, 1500);
    }
  });

  ui.releaseBtn.addEventListener('click', () => {
    if (isActionLocked()) return;
    state.releasing = true;
    updateButtons();
    stopAudioPlayback(true);
    if (state.worker) {
      state.worker.postMessage({ type: 'release' });
    } else {
      state.releasing = false;
      updateButtons();
    }
  });

  ui.resetTextBtn.addEventListener('click', () => {
    ui.textInput.value = DEFAULT_TEST_TEXT;
  });

  ui.clearTextBtn.addEventListener('click', () => {
    ui.textInput.value = '';
    ui.textInput.focus();
  });

  window.addEventListener('beforeunload', () => {
    stopAudioPlayback(true);
    if (state.worker) {
      try { state.worker.terminate(); } catch {}
    }
  });

  // Init UI
  setSelectedVoice('fantine');
  ui.textInput.value = DEFAULT_TEST_TEXT;
  formatMemoryInfo(null);
  updateButtons();
  inspectServiceWorkerSafety();
  ensureWorker().postMessage({ type: 'check_status' });
})();
