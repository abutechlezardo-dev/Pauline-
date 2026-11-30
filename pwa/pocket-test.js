/* Isolated controller for pwa/pocket-test.html.
 * Zero shared state with Pauline's main app.js, Piper, Gemini, photos, or memories.
 */
(() => {
  'use strict';

  const DEFAULT_TEST_TEXT =
    "Bonjour, je suis Pauline. Tu m'as manqué aujourd'hui. Comment s'est passée ta journée ?";

  const ui = {
    downloadBtn: document.getElementById('pocket-download-btn'),
    deleteBtn: document.getElementById('pocket-delete-btn'),
    fantineBtn: document.getElementById('pocket-fantine-btn'),
    estelleBtn: document.getElementById('pocket-estelle-btn'),
    stopBtn: document.getElementById('pocket-stop-btn'),
    releaseBtn: document.getElementById('pocket-release-btn'),
    textInput: document.getElementById('pocket-text-input'),
    resetTextBtn: document.getElementById('pocket-reset-text-btn'),
    statusPill: document.getElementById('pocket-status-pill'),
    progressWrap: document.getElementById('pocket-progress-wrap'),
    progressFill: document.getElementById('pocket-progress-fill'),
    progressText: document.getElementById('pocket-progress-text'),
    genTimeValue: document.getElementById('pocket-gen-time'),
    audioDurationValue: document.getElementById('pocket-audio-duration'),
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
    busy: false,
    activeRunId: 0,
    audioCtx: null,
    activeSource: null,
    lastBlobUrl: null,
    cancelWatchdog: null,
    currentStage: 'idle',
  };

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

  function formatMemoryInfo(mem) {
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
    parts.push('Sessions ONNX : ' + (mem && mem.sessionsLoaded ? 'chargées' : 'libérées'));
    if (mem && mem.loadedVoiceId) parts.push('Voix active : ' + mem.loadedVoiceId);
    ui.memoryValue.textContent = parts.join(' · ');
  }

  function updateButtons() {
    ui.downloadBtn.disabled = state.downloading || state.busy;
    ui.deleteBtn.disabled = state.downloading || state.busy || !state.engineReady;
    ui.fantineBtn.disabled = !state.engineReady || state.downloading || state.busy;
    ui.estelleBtn.disabled = !state.engineReady || state.downloading || state.busy;
    ui.stopBtn.disabled = !state.busy && !state.activeSource && (!ui.audioPlayer || ui.audioPlayer.paused);
    ui.releaseBtn.disabled = state.downloading || state.busy;
  }

  function stopAudioPlayback(releaseBlob = false) {
    if (state.activeSource) {
      try {
        state.activeSource.onended = null;
        state.activeSource.stop();
      } catch {
        // Ignore stop errors
      }
      state.activeSource = null;
    }
    if (ui.audioPlayer && !ui.audioPlayer.paused) {
      try {
        ui.audioPlayer.pause();
        ui.audioPlayer.currentTime = 0;
      } catch {
        // Ignore pause errors
      }
    }
    if (releaseBlob && state.lastBlobUrl) {
      URL.revokeObjectURL(state.lastBlobUrl);
      state.lastBlobUrl = null;
      ui.audioPlayer.removeAttribute('src');
      ui.audioPlayer.load();
      ui.audioWrap.classList.add('hidden');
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

  async function playSynthesizedAudio(pcm, sampleRate) {
    stopAudioPlayback(true);
    const wavBlob = encodeWavBlob(pcm, sampleRate);
    state.lastBlobUrl = URL.createObjectURL(wavBlob);
    ui.audioPlayer.src = state.lastBlobUrl;
    ui.audioWrap.classList.remove('hidden');

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      if (!state.audioCtx) state.audioCtx = new AudioCtx({ sampleRate });
      if (state.audioCtx.state === 'suspended') {
        await state.audioCtx.resume();
      }
      const audioBuffer = state.audioCtx.createBuffer(1, pcm.length, sampleRate);
      audioBuffer.copyToChannel(pcm, 0);
      const src = state.audioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(state.audioCtx.destination);
      state.activeSource = src;
      src.onended = () => {
        if (state.activeSource === src) state.activeSource = null;
        updateButtons();
      };
      src.start(0);
    } else {
      await ui.audioPlayer.play();
    }
    updateButtons();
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
      const wasActive = state.busy || state.downloading;
      clearCancelWatchdog();
      state.busy = false;
      state.downloading = false;
      stopAudioPlayback(false);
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

    worker.onmessage = async (event) => {
      const msg = event.data || {};
      if (msg.memory) formatMemoryInfo(msg.memory);

      switch (msg.type) {
        case 'stage':
          state.currentStage = msg.stage;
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
          appendLog('Cache OPFS Pocket TTS supprimé.');
          updateButtons();
          break;

        case 'generation_progress':
          if (msg.runId === state.activeRunId && state.busy) {
            setStatus('Synthèse ' + msg.voiceId + '…', 'busy');
            appendLog(
              'Bloc ' + msg.chunkIndex + '/' + msg.chunkCount + ' · frame ' + msg.step + '/' + msg.maxFrames
            );
          }
          break;

        case 'synthesized':
          clearCancelWatchdog();
          if (msg.runId !== state.activeRunId) return;
          state.busy = false;
          ui.genTimeValue.textContent =
            (msg.genMs / 1000).toFixed(2) +
            ' s (AR : ' +
            (msg.arMs / 1000).toFixed(2) +
            ' s, Mimi : ' +
            (msg.decMs / 1000).toFixed(2) +
            ' s, ' +
            Math.round(msg.genMs / Math.max(1, msg.frames)) +
            ' ms/frame)';
          ui.audioDurationValue.textContent =
            msg.audioDurationSec.toFixed(2) + ' s (' + msg.frames + ' frames, ' + msg.chunks + ' bloc(s))';
          ui.audioMeta.textContent = msg.voiceLabel + ' · ' + msg.voiceLicense;
          setStatus('Lecture : ' + msg.voiceLabel, 'ready');
          appendLog('Synthèse terminée (' + msg.audioDurationSec.toFixed(2) + ' s audio).');
          updateButtons();
          try {
            await playSynthesizedAudio(msg.pcm, msg.sampleRate);
          } catch (playErr) {
            showError('Audio généré mais lecture bloquée : ' + (playErr?.message || playErr));
          }
          break;

        case 'cancelled':
          clearCancelWatchdog();
          state.busy = false;
          setStatus(state.engineReady ? 'Prêt (OPFS)' : 'Non téléchargé', state.engineReady ? 'ready' : 'idle');
          appendLog('Test arrêté et état vocal libéré.');
          updateButtons();
          break;

        case 'released':
          clearCancelWatchdog();
          state.busy = false;
          setStatus(state.engineReady ? 'Prêt (mémoire libérée)' : 'Non téléchargé', state.engineReady ? 'ready' : 'idle');
          appendLog('Sessions ONNX et mémoire Worker libérées.');
          updateButtons();
          break;

        case 'error':
        case 'fatal_error':
          clearCancelWatchdog();
          state.downloading = false;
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
    if (state.downloading || state.busy) return;
    showError('');
    state.downloading = true;
    setStatus('Téléchargement…', 'busy');
    ui.progressWrap.classList.remove('hidden');
    ui.progressFill.style.width = '0%';
    ui.progressText.textContent = 'Connexion à Hugging Face…';
    updateButtons();
    ensureWorker().postMessage({ type: 'download' });
  });

  ui.deleteBtn.addEventListener('click', () => {
    if (state.downloading || state.busy) return;
    showError('');
    stopAudioPlayback(true);
    ensureWorker().postMessage({ type: 'delete_opfs' });
  });

  function startVoiceTest(voiceId) {
    if (!state.engineReady || state.downloading || state.busy) return;
    const text = (ui.textInput.value || '').trim();
    if (!text) {
      showError('Saisis une phrase en français avant de lancer le test.');
      return;
    }
    showError('');
    stopAudioPlayback(true);
    state.busy = true;
    state.activeRunId += 1;
    setStatus('Préparation ' + voiceId + '…', 'busy');
    ui.genTimeValue.textContent = 'En cours…';
    ui.audioDurationValue.textContent = 'En attente…';
    appendLog('Lancement test ' + voiceId + ' (run #' + state.activeRunId + ')…');
    updateButtons();
    ensureWorker().postMessage({
      type: 'synthesize',
      runId: state.activeRunId,
      voiceId,
      text,
    });
  }

  ui.fantineBtn.addEventListener('click', () => startVoiceTest('fantine'));
  ui.estelleBtn.addEventListener('click', () => startVoiceTest('estelle'));

  ui.stopBtn.addEventListener('click', () => {
    stopAudioPlayback(true);
    if (!state.busy) {
      if (state.worker) state.worker.postMessage({ type: 'cancel', runId: state.activeRunId });
      updateButtons();
      return;
    }
    const runToAbort = state.activeRunId;
    state.activeRunId += 1;
    if (state.worker) {
      state.worker.postMessage({ type: 'cancel', runId: runToAbort });
      clearCancelWatchdog();
      // If WASM is blocked inside a long synchronous call, terminate Worker to free CPU & RAM immediately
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
    if (state.downloading || state.busy) return;
    stopAudioPlayback(true);
    if (state.worker) {
      state.worker.postMessage({ type: 'release' });
    }
  });

  ui.resetTextBtn.addEventListener('click', () => {
    ui.textInput.value = DEFAULT_TEST_TEXT;
  });

  window.addEventListener('beforeunload', () => {
    stopAudioPlayback(true);
    if (state.worker) {
      try { state.worker.terminate(); } catch {}
    }
  });

  // Init UI
  ui.textInput.value = DEFAULT_TEST_TEXT;
  formatMemoryInfo(null);
  updateButtons();
  inspectServiceWorkerSafety();
  ensureWorker().postMessage({ type: 'check_status' });
})();
