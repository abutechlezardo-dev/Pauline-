(() => {
  'use strict';

  const EMOTION_PRELOAD_LIST = [
    'neutre',
    'joie',
    'tendresse',
    'amour',
    'rire',
    'surprise',
    'inquietude',
    'contrariete',
    'colere',
    'tristesse',
  ];

  const BARGE_IN_KEYWORDS = new Set([
    'stop',
    'arrete',
    'attends',
    'attendez',
    'chut',
    'silence',
    'pardon',
    'excuse',
    'ecoute',
    'pauline',
  ]);

  const HESITATION_SUFFIX_RE =
    /(?:[,…]|\.\.\.|(?:\b(?:et|mais|donc|alors|puis|car|ou|si|quand|comme|enfin|euh|ben|voila|attends|parce que|du coup|tu vois)))$/i;
  const TERMINAL_PUNCT_RE = /[.!?]$/;

  function splitNormalizedWords(text) {
    const clean = String(text || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/['’]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim();
    if (!clean) return [];
    return clean.split(/\s+/).filter(Boolean);
  }

  function computeSilenceDelayMs(transcript) {
    const clean = String(transcript || '').replace(/\s+/g, ' ').trim();
    if (!clean) return 1800;

    const normalizedTail = clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    if (HESITATION_SUFFIX_RE.test(normalizedTail)) {
      return 2250;
    }

    const words = splitNormalizedWords(clean);
    if (words.length <= 2 && !TERMINAL_PUNCT_RE.test(clean)) {
      return 2050;
    }

    if (TERMINAL_PUNCT_RE.test(clean)) {
      return 1250;
    }

    return 1650;
  }

  function isLikelyAcousticEcho(candidateText, activeSpokenText) {
    const candWords = splitNormalizedWords(candidateText);
    if (candWords.length === 0) return true;

    const spokenWords = splitNormalizedWords(activeSpokenText);
    if (spokenWords.length === 0) return false;

    const spokenSet = new Set(spokenWords);
    let matches = 0;
    let nonStopMatches = 0;

    for (let i = 0; i < candWords.length; i += 1) {
      const w = candWords[i];
      if (spokenSet.has(w)) {
        matches += 1;
        if (!BARGE_IN_KEYWORDS.has(w)) {
          nonStopMatches += 1;
        }
      }
    }

    const hasDistinctStopKeyword = candWords.some(
      (w) => BARGE_IN_KEYWORDS.has(w) && !spokenSet.has(w)
    );
    if (hasDistinctStopKeyword && candWords.length <= 4) {
      return false;
    }

    const overlapRatio = matches / candWords.length;
    if (candWords.length === 1) {
      return spokenSet.has(candWords[0]) || !BARGE_IN_KEYWORDS.has(candWords[0]);
    }

    const joinedCand = candWords.join(' ');
    const joinedSpoken = spokenWords.join(' ');
    if (joinedSpoken.includes(joinedCand)) {
      return true;
    }

    if (overlapRatio >= 0.52 && nonStopMatches >= 1) {
      return true;
    }

    return false;
  }

  function resolveEmotionVisual(rawEmotion, bridge) {
    const ctx = typeof window !== 'undefined' ? window.PaulineContext : null;
    const normalized =
      ctx && typeof ctx.normalizePaulineEmotion === 'function'
        ? ctx.normalizePaulineEmotion(rawEmotion, 'neutre')
        : 'neutre';
    const photo =
      bridge && typeof bridge.getEmotionPhoto === 'function'
        ? bridge.getEmotionPhoto(normalized)
        : ctx && typeof ctx.getPaulineEmotionPhoto === 'function'
          ? ctx.getPaulineEmotionPhoto(normalized)
          : 'assets/emotions/neutre.jpg';
    return {
      emotion: normalized,
      photo: photo || 'assets/emotions/neutre.jpg',
    };
  }

  function createVoiceOrbRenderer(canvasEl, getMetricsFn) {
    if (!canvasEl || typeof canvasEl.getContext !== 'function') {
      return {
        start: () => undefined,
        stop: () => undefined,
        pulseInput: () => undefined,
      };
    }

    const ctx = canvasEl.getContext('2d');
    if (!ctx) {
      return {
        start: () => undefined,
        stop: () => undefined,
        pulseInput: () => undefined,
      };
    }

    let rafId = null;
    let running = false;
    let smoothedEnergy = 0;
    let inputPulse = 0;
    let lastTime = 0;
    let phaseTime = 0;

    const syncCanvasResolution = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvasEl.getBoundingClientRect();
      const cssW = Math.max(160, Math.round(rect.width || 210));
      const cssH = Math.max(160, Math.round(rect.height || 210));
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvasEl.width !== targetW || canvasEl.height !== targetH) {
        canvasEl.width = targetW;
        canvasEl.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: cssW, h: cssH };
    };

    const drawOrganicSmokeBlob = (cx, cy, baseRadius, lobeCount, seed, wobbleAmp, t, fillStyle) => {
      ctx.beginPath();
      const steps = 64;
      for (let i = 0; i <= steps; i += 1) {
        const angle = (i / steps) * Math.PI * 2;
        const n1 = Math.sin(angle * lobeCount + t * 1.45 + seed);
        const n2 = Math.cos(angle * (lobeCount + 1) - t * 1.05 + seed * 1.7);
        const n3 = Math.sin(angle * 2 + t * 2.1 + seed * 0.5);
        const radius =
          baseRadius *
          (1 + wobbleAmp * (0.5 * n1 + 0.32 * n2 + 0.18 * n3));
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    };

    const renderFrame = (nowMs) => {
      if (!running) return;
      const dt = lastTime > 0 ? Math.min(0.05, (nowMs - lastTime) / 1000) : 0.016;
      lastTime = nowMs;

      const metrics = getMetricsFn();
      const phase = metrics.phase || 'listening';
      const targetEnergy = Math.max(0, Math.min(1, Number(metrics.energy) || 0));

      inputPulse = Math.max(0, inputPulse - dt * 2.2);
      const attack = targetEnergy > smoothedEnergy ? 0.34 : 0.14;
      smoothedEnergy += (targetEnergy - smoothedEnergy) * attack;

      const speedMult =
        phase === 'speaking'
          ? 1.25 + smoothedEnergy * 1.65
          : phase === 'thinking'
            ? 1.55
            : phase === 'error'
              ? 0.3
              : 0.72 + inputPulse * 0.85;
      phaseTime += dt * speedMult;

      const { w, h } = syncCanvasResolution();
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const minSide = Math.min(w, h);
      const activeEnergy =
        phase === 'speaking'
          ? Math.max(smoothedEnergy, 0.14)
          : phase === 'thinking'
            ? 0.22 + 0.1 * Math.sin(phaseTime * 2.4)
            : phase === 'error'
              ? 0.05
              : 0.12 + inputPulse * 0.36;

      const orbRadius =
        minSide *
        (0.28 +
          activeEnergy * 0.085 +
          Math.sin(phaseTime * 1.4) * (phase === 'listening' ? 0.015 : 0.01));

      // Outer atmospheric warm aura fading naturally into black
      const auraGrad = ctx.createRadialGradient(
        cx,
        cy,
        orbRadius * 0.25,
        cx,
        cy,
        orbRadius * 1.65
      );
      if (phase === 'error') {
        auraGrad.addColorStop(0, 'rgba(220, 68, 68, 0.35)');
        auraGrad.addColorStop(0.55, 'rgba(130, 32, 42, 0.16)');
        auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else if (phase === 'thinking') {
        auraGrad.addColorStop(0, 'rgba(255, 198, 152, 0.38)');
        auraGrad.addColorStop(0.5, 'rgba(232, 122, 93, 0.22)');
        auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      } else {
        auraGrad.addColorStop(0, 'rgba(255, 173, 153, ' + (0.34 + activeEnergy * 0.26).toFixed(3) + ')');
        auraGrad.addColorStop(0.52, 'rgba(232, 122, 93, ' + (0.2 + activeEnergy * 0.2).toFixed(3) + ')');
        auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      }
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius * 1.65, 0, Math.PI * 2);
      ctx.fill();

      // Clip soft circular core for layered organic smoke ribbons
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius * 1.16, 0, Math.PI * 2);
      ctx.clip();

      ctx.globalCompositeOperation = 'lighter';

      const wobble =
        phase === 'speaking'
          ? 0.09 + smoothedEnergy * 0.17
          : phase === 'thinking'
            ? 0.12
            : phase === 'error'
              ? 0.04
              : 0.075 + inputPulse * 0.11;

      const smokeLayers =
        phase === 'error'
          ? [
              { r: 0.96, lobes: 3, seed: 0.4, color: 'rgba(180, 48, 56, 0.45)' },
              { r: 0.8, lobes: 4, seed: 2.1, color: 'rgba(230, 88, 88, 0.35)' },
              { r: 0.62, lobes: 3, seed: 4.3, color: 'rgba(255, 170, 160, 0.25)' },
            ]
          : phase === 'thinking'
            ? [
                { r: 0.98, lobes: 3, seed: 0.2, color: 'rgba(214, 92, 68, 0.44)' },
                { r: 0.86, lobes: 4, seed: 1.9, color: 'rgba(242, 142, 115, 0.44)' },
                { r: 0.72, lobes: 5, seed: 3.4, color: 'rgba(255, 206, 168, 0.38)' },
                { r: 0.56, lobes: 3, seed: 5.1, color: 'rgba(255, 232, 214, 0.34)' },
              ]
            : [
                { r: 1.0, lobes: 3, seed: 0.3, color: 'rgba(202, 78, 58, 0.46)' },
                { r: 0.9, lobes: 4, seed: 1.6, color: 'rgba(232, 122, 93, 0.46)' },
                { r: 0.77, lobes: 3, seed: 3.1, color: 'rgba(255, 168, 146, 0.42)' },
                { r: 0.61, lobes: 5, seed: 4.7, color: 'rgba(255, 224, 198, 0.36)' },
              ];

      for (let i = 0; i < smokeLayers.length; i += 1) {
        const layer = smokeLayers[i];
        const driftX = Math.cos(phaseTime * (0.9 + i * 0.22) + layer.seed) * orbRadius * 0.085;
        const driftY = Math.sin(phaseTime * (0.8 + i * 0.19) + layer.seed) * orbRadius * 0.085;
        drawOrganicSmokeBlob(
          cx + driftX,
          cy + driftY,
          orbRadius * layer.r,
          layer.lobes,
          layer.seed,
          wobble,
          phaseTime * (1 + i * 0.15),
          layer.color
        );
      }

      // Inner warm luminous heart
      const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, orbRadius * 0.75);
      coreGrad.addColorStop(0, 'rgba(255, 246, 238, ' + (0.62 + activeEnergy * 0.28).toFixed(3) + ')');
      coreGrad.addColorStop(0.5, 'rgba(255, 184, 158, ' + (0.35 + activeEnergy * 0.2).toFixed(3) + ')');
      coreGrad.addColorStop(1, 'rgba(232, 122, 93, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius * 0.75, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // Delicate luminous rim
      ctx.beginPath();
      ctx.arc(cx, cy, orbRadius * (1.03 + activeEnergy * 0.04), 0, Math.PI * 2);
      ctx.strokeStyle =
        phase === 'error'
          ? 'rgba(248, 113, 113, 0.42)'
          : 'rgba(255, 196, 176, ' + (0.28 + activeEnergy * 0.38).toFixed(3) + ')';
      ctx.lineWidth = phase === 'speaking' ? 1.8 : 1.2;
      ctx.stroke();

      rafId = window.requestAnimationFrame(renderFrame);
    };

    return {
      start: () => {
        if (running) return;
        running = true;
        lastTime = 0;
        rafId = window.requestAnimationFrame(renderFrame);
      },
      stop: () => {
        running = false;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        try {
          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        } catch {
          // Ignore canvas clear errors in headless environments
        }
      },
      pulseInput: (strength = 0.75) => {
        inputPulse = Math.max(inputPulse, Math.min(1, strength));
      },
    };
  }

  function createController() {
    let bridge = null;
    let dom = {};
    let orbRenderer = null;
    let preloadedEmotions = false;

    const voiceState = {
      isOpen: false,
      phase: 'inactive', // 'inactive' | 'listening' | 'thinking' | 'speaking' | 'error'
      sessionId: 0,
      turnId: 0,
      recognition: null,
      accumulatedTranscript: '',
      sessionFinalTranscript: '',
      sessionInterimTranscript: '',
      echoWatermarkIdx: 0,
      ignoredInterimEcho: null,
      sawUnfinalizedEchoDuringSpeech: false,
      silenceTimerId: null,
      restartTimerId: null,
      echoTailTimerId: null,
      speakingPollTimerId: null,
      activeAbortController: null,
      activeSpokenText: '',
      speechStartedAtMs: 0,
      echoGuardUntilMs: 0,
      concurrentSpeechConflicts: 0,
      useHalfDuplexGuard: false,
      consecutiveStartErrors: 0,
      consecutiveNoSpeechCount: 0,
      lastErrorWasNoSpeech: false,
      hadListeningSpeechActivity: false,
      isSendingTurn: false,
      currentEmotion: 'neutre',
      activeLayer: 'a',
    };

    function cacheDom() {
      dom = {
        triggerBtn: document.getElementById('voice-mode-btn'),
        overlay: document.getElementById('voice-mode-overlay'),
        portraitA: document.getElementById('voice-portrait-a'),
        portraitB: document.getElementById('voice-portrait-b'),
        orbBtn: document.getElementById('voice-orb-btn'),
        orbCanvas: document.getElementById('voice-orb-canvas'),
        stateLabel: document.getElementById('voice-state-label'),
        transcriptHint: document.getElementById('voice-transcript-hint'),
        errorBox: document.getElementById('voice-error-box'),
        errorText: document.getElementById('voice-error-text'),
        errorRetryBtn: document.getElementById('voice-error-retry-btn'),
        errorSettingsBtn: document.getElementById('voice-error-settings-btn'),
        errorExitBtn: document.getElementById('voice-error-exit-btn'),
        hangupBtn: document.getElementById('voice-hangup-btn'),
      };
    }

    function preloadEmotionPortraits() {
      if (preloadedEmotions || typeof Image === 'undefined') return;
      preloadedEmotions = true;
      for (let i = 0; i < EMOTION_PRELOAD_LIST.length; i += 1) {
        const visual = resolveEmotionVisual(EMOTION_PRELOAD_LIST[i], bridge);
        const img = new Image();
        img.src = visual.photo;
      }
    }

    function applyPortrait(rawEmotion) {
      const visual = resolveEmotionVisual(rawEmotion, bridge);
      voiceState.currentEmotion = visual.emotion;
      if (!dom.portraitA || !dom.portraitB) return;

      const currentImg = voiceState.activeLayer === 'a' ? dom.portraitA : dom.portraitB;
      const nextImg = voiceState.activeLayer === 'a' ? dom.portraitB : dom.portraitA;

      if (currentImg.dataset.emotion === visual.emotion && currentImg.getAttribute('src') === visual.photo) {
        return;
      }

      const swapToNext = () => {
        nextImg.classList.add('active');
        currentImg.classList.remove('active');
        voiceState.activeLayer = voiceState.activeLayer === 'a' ? 'b' : 'a';
      };

      nextImg.onerror = () => {
        const fallback = resolveEmotionVisual('neutre', bridge);
        if (nextImg.getAttribute('src') !== fallback.photo) {
          nextImg.src = fallback.photo;
        }
      };

      nextImg.dataset.emotion = visual.emotion;
      nextImg.alt = 'Portrait de Pauline';

      if (nextImg.getAttribute('src') === visual.photo && nextImg.complete) {
        swapToNext();
        return;
      }

      nextImg.onload = () => {
        nextImg.onload = null;
        swapToNext();
      };
      nextImg.src = visual.photo;

      if (nextImg.complete) {
        nextImg.onload = null;
        swapToNext();
      }
    }

    function clearTimers() {
      if (voiceState.silenceTimerId !== null) {
        clearTimeout(voiceState.silenceTimerId);
        voiceState.silenceTimerId = null;
      }
      if (voiceState.restartTimerId !== null) {
        clearTimeout(voiceState.restartTimerId);
        voiceState.restartTimerId = null;
      }
      if (voiceState.echoTailTimerId !== null) {
        clearTimeout(voiceState.echoTailTimerId);
        voiceState.echoTailTimerId = null;
      }
      if (voiceState.speakingPollTimerId !== null) {
        clearInterval(voiceState.speakingPollTimerId);
        voiceState.speakingPollTimerId = null;
      }
    }

    function abortPendingTurnRequest() {
      if (voiceState.activeAbortController) {
        try {
          voiceState.activeAbortController.abort();
        } catch {
          // Ignore
        }
        voiceState.activeAbortController = null;
      }
    }

    function stopRecognitionInstance(useAbort = true) {
      const rec = voiceState.recognition;
      voiceState.recognition = null;
      if (!rec) return;
      try {
        rec.onspeechstart = null;
        rec.onsoundstart = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (useAbort && typeof rec.abort === 'function') {
          rec.abort();
        } else if (typeof rec.stop === 'function') {
          rec.stop();
        }
      } catch {
        // Ignore already-stopped recognition
      }
    }

    function updateOverlayUI() {
      if (!dom.overlay) return;
      dom.overlay.dataset.phase = voiceState.phase;

      let label = '';
      if (voiceState.phase === 'listening') {
        label = 'À ton écoute…';
      } else if (voiceState.phase === 'thinking') {
        label = 'Pauline réfléchit…';
      } else if (voiceState.phase === 'speaking') {
        label = 'Pauline te parle · touche le cercle pour interrompre';
      } else if (voiceState.phase === 'error') {
        label = 'Conversation interrompue';
      }

      if (dom.stateLabel) {
        dom.stateLabel.textContent = label;
      }

      if (dom.transcriptHint) {
        const liveText = getCombinedTranscript();
        if (voiceState.phase === 'listening' && liveText) {
          dom.transcriptHint.textContent =
            liveText.length > 110 ? '…' + liveText.slice(-107) : liveText;
          dom.transcriptHint.classList.remove('hidden');
        } else {
          dom.transcriptHint.textContent = '';
          dom.transcriptHint.classList.add('hidden');
        }
      }
    }

    function hideVoiceError() {
      if (dom.errorBox) {
        dom.errorBox.classList.add('hidden');
      }
      if (dom.errorSettingsBtn) {
        dom.errorSettingsBtn.classList.add('hidden');
      }
      if (dom.errorRetryBtn) {
        dom.errorRetryBtn.classList.remove('hidden');
      }
    }

    function showVoiceError(message, options = {}) {
      voiceState.phase = 'error';
      voiceState.isSendingTurn = false;
      clearTimers();
      stopRecognitionInstance(true);
      if (dom.errorText) {
        dom.errorText.textContent = message;
      }
      if (dom.errorBox) {
        dom.errorBox.classList.remove('hidden');
      }
      if (dom.errorRetryBtn) {
        dom.errorRetryBtn.classList.toggle('hidden', options.allowRetry === false);
      }
      if (dom.errorSettingsBtn) {
        dom.errorSettingsBtn.classList.toggle('hidden', !options.showSettings);
      }
      updateOverlayUI();
    }

    function getCombinedTranscript() {
      return [
        voiceState.accumulatedTranscript,
        voiceState.sessionFinalTranscript,
        voiceState.sessionInterimTranscript,
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function resetTranscriptBuffer(seed = '') {
      voiceState.accumulatedTranscript = String(seed || '').trim();
      voiceState.sessionFinalTranscript = '';
      voiceState.sessionInterimTranscript = '';
    }

    function commitCurrentSessionBuffer() {
      const merged = getCombinedTranscript();
      voiceState.accumulatedTranscript = merged;
      voiceState.sessionFinalTranscript = '';
      voiceState.sessionInterimTranscript = '';
      return merged;
    }

    function scheduleSilenceEvaluation(explicitText = null) {
      if (voiceState.silenceTimerId !== null) {
        clearTimeout(voiceState.silenceTimerId);
        voiceState.silenceTimerId = null;
      }
      const text = explicitText !== null ? explicitText : getCombinedTranscript();
      if (!text || !voiceState.isOpen || voiceState.phase !== 'listening') {
        return;
      }

      const expectedSessionId = voiceState.sessionId;
      const expectedTurnId = voiceState.turnId;
      const delayMs = computeSilenceDelayMs(text);

      voiceState.silenceTimerId = setTimeout(() => {
        voiceState.silenceTimerId = null;
        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== expectedSessionId ||
          voiceState.turnId !== expectedTurnId ||
          voiceState.phase !== 'listening' ||
          voiceState.isSendingTurn
        ) {
          return;
        }
        const finalPayload = commitCurrentSessionBuffer();
        if (finalPayload) {
          void dispatchUserTurn(finalPayload);
        }
      }, delayMs);
    }

    function computeIdleRestartDelayMs() {
      const count = voiceState.consecutiveNoSpeechCount;
      if (count <= 1) return 180;
      if (count === 2) return 450;
      if (count === 3) return 1000;
      if (count === 4) return 2000;
      return 3500;
    }

    function scheduleRecognitionRestart(delayMs = 140) {
      if (!voiceState.isOpen) return;
      if (voiceState.restartTimerId !== null) {
        clearTimeout(voiceState.restartTimerId);
        voiceState.restartTimerId = null;
      }
      const expectedSessionId = voiceState.sessionId;
      const expectedTurnId = voiceState.turnId;
      const safeDelay = Math.max(0, Number(delayMs) || 0);
      voiceState.restartTimerId = setTimeout(() => {
        voiceState.restartTimerId = null;
        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== expectedSessionId ||
          voiceState.turnId !== expectedTurnId
        ) {
          return;
        }
        if (
          voiceState.phase === 'listening' ||
          (voiceState.phase === 'speaking' && !voiceState.useHalfDuplexGuard)
        ) {
          startVoiceRecognition();
        }
      }, safeDelay);
    }

    function handleBargeInSpeech(newSpokenText) {
      if (!voiceState.isOpen) return;
      const cleanSeed = String(newSpokenText || '').trim();
      voiceState.turnId += 1;
      voiceState.isSendingTurn = false;
      abortPendingTurnRequest();
      if (bridge && typeof bridge.stopSpeaking === 'function') {
        bridge.stopSpeaking();
      }
      voiceState.activeSpokenText = '';
      voiceState.echoGuardUntilMs = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = Boolean(cleanSeed);
      voiceState.phase = 'listening';
      resetTranscriptBuffer(cleanSeed);
      if (orbRenderer) {
        orbRenderer.pulseInput(0.9);
      }
      updateOverlayUI();

      // Re-open clean SpeechRecognition buffer if previous instance had earlier echo segments
      stopRecognitionInstance(true);
      scheduleRecognitionRestart(80);
      if (cleanSeed) {
        scheduleSilenceEvaluation(cleanSeed);
      }
    }

    function startVoiceRecognition() {
      if (!voiceState.isOpen || voiceState.recognition) return;
      if (voiceState.phase !== 'listening' && (voiceState.phase !== 'speaking' || voiceState.useHalfDuplexGuard)) {
        return;
      }

      const RecognitionCtor =
        bridge && typeof bridge.getSpeechRecognitionCtor === 'function'
          ? bridge.getSpeechRecognitionCtor()
          : window.SpeechRecognition || window.webkitSpeechRecognition;

      if (!RecognitionCtor) {
        showVoiceError(
          "La reconnaissance vocale directe n'est pas disponible sur ce navigateur. Tu peux continuer par messages écrits.",
          { allowRetry: false }
        );
        return;
      }

      const expectedSessionId = voiceState.sessionId;
      const recognition = new RecognitionCtor();
      recognition.lang = 'fr-FR';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      voiceState.recognition = recognition;
      voiceState.echoWatermarkIdx = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;

      recognition.onspeechstart = () => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;
        if (voiceState.phase === 'listening') {
          voiceState.consecutiveNoSpeechCount = 0;
          voiceState.hadListeningSpeechActivity = true;
          if (orbRenderer) {
            orbRenderer.pulseInput(0.65);
          }
        }
        if (voiceState.silenceTimerId !== null) {
          clearTimeout(voiceState.silenceTimerId);
          voiceState.silenceTimerId = null;
        }
      };

      recognition.onresult = (event) => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;

        const nowMs = Date.now();
        const inAcousticGuard =
          voiceState.phase === 'speaking' ||
          (voiceState.echoGuardUntilMs > 0 && nowMs < voiceState.echoGuardUntilMs);

        const echoQuarantine =
          voiceState.ignoredInterimEcho && nowMs < voiceState.ignoredInterimEcho.untilMs
            ? voiceState.ignoredInterimEcho
            : null;
        if (!echoQuarantine && voiceState.ignoredInterimEcho) {
          voiceState.ignoredInterimEcho = null;
        }

        let finals = '';
        let interim = '';
        const startIdx = Math.max(0, voiceState.echoWatermarkIdx);
        for (let i = startIdx; i < event.results.length; i += 1) {
          const res = event.results[i];
          const chunk = res && res[0] ? String(res[0].transcript || '') : '';
          if (!chunk.trim()) continue;

          // Suppress delayed finalization of a previously quarantined interim echo slot
          // without discarding real user speech that arrives in new slots or overrides it.
          if (
            !inAcousticGuard &&
            echoQuarantine &&
            i < echoQuarantine.endIdx &&
            isLikelyAcousticEcho(chunk, echoQuarantine.spokenText)
          ) {
            if (res.isFinal && i === voiceState.echoWatermarkIdx) {
              voiceState.echoWatermarkIdx += 1;
            }
            continue;
          }

          if (res.isFinal) {
            finals += (finals ? ' ' : '') + chunk.trim();
          } else {
            interim += (interim ? ' ' : '') + chunk.trim();
          }
        }

        if (
          voiceState.ignoredInterimEcho &&
          voiceState.echoWatermarkIdx >= voiceState.ignoredInterimEcho.endIdx
        ) {
          voiceState.ignoredInterimEcho = null;
        }

        const mergedSessionText = [finals, interim].filter(Boolean).join(' ').trim();
        if (!mergedSessionText) return;

        const advanceFinalEchoWatermark = (results) => {
          let nextIdx = voiceState.echoWatermarkIdx;
          while (nextIdx < results.length && results[nextIdx] && results[nextIdx].isFinal) {
            nextIdx += 1;
          }
          voiceState.echoWatermarkIdx = nextIdx;
        };

        if (inAcousticGuard) {
          // Wait at least 400ms after speech start before evaluating acoustic barge-in
          if (voiceState.phase === 'speaking' && nowMs - voiceState.speechStartedAtMs < 400) {
            advanceFinalEchoWatermark(event.results);
            if (voiceState.echoWatermarkIdx < event.results.length) {
              voiceState.sawUnfinalizedEchoDuringSpeech = true;
              voiceState.ignoredInterimEcho = {
                endIdx: event.results.length,
                spokenText: voiceState.activeSpokenText,
                untilMs: nowMs + 6000,
              };
            }
            return;
          }
          if (isLikelyAcousticEcho(mergedSessionText, voiceState.activeSpokenText)) {
            advanceFinalEchoWatermark(event.results);
            if (voiceState.echoWatermarkIdx < event.results.length) {
              if (voiceState.phase === 'speaking') {
                voiceState.sawUnfinalizedEchoDuringSpeech = true;
              }
              voiceState.ignoredInterimEcho = {
                endIdx: event.results.length,
                spokenText: voiceState.activeSpokenText,
                untilMs: nowMs + 6000,
              };
            }
            return;
          }
          // Distinct user voice detected over Pauline's speaker: trigger instant interruption!
          if (voiceState.phase === 'speaking') {
            handleBargeInSpeech(mergedSessionText);
            return;
          }
        }

        if (voiceState.phase !== 'listening') {
          return;
        }

        voiceState.consecutiveStartErrors = 0;
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        voiceState.hadListeningSpeechActivity = true;
        voiceState.sessionFinalTranscript = finals;
        voiceState.sessionInterimTranscript = interim;
        if (orbRenderer) {
          orbRenderer.pulseInput(0.75);
        }
        updateOverlayUI();
        scheduleSilenceEvaluation();
      };

      recognition.onerror = (event) => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;
        const errCode = event && event.error ? String(event.error) : 'unknown';

        if (voiceState.recognition === recognition) {
          voiceState.recognition = null;
        }

        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          showVoiceError(
            "L'accès au microphone a été refusé. Autorise le micro dans les réglages de ton navigateur puis réessaie.",
            { allowRetry: true }
          );
          return;
        }

        if (errCode === 'network') {
          showVoiceError(
            'La reconnaissance vocale nécessite une connexion active. Vérifie ta connexion puis réessaie.',
            { allowRetry: true }
          );
          return;
        }

        if (errCode === 'audio-capture') {
          if (voiceState.phase === 'speaking') {
            voiceState.concurrentSpeechConflicts += 1;
            if (voiceState.concurrentSpeechConflicts >= 1) {
              voiceState.useHalfDuplexGuard = true;
            }
            return;
          }
          showVoiceError(
            'Impossible de capter le microphone pour le moment. Vérifie qu’aucune autre application ne l’utilise.',
            { allowRetry: true }
          );
          return;
        }

        if (errCode === 'no-speech' || errCode === 'aborted') {
          if (voiceState.phase === 'speaking' && errCode === 'aborted') {
            voiceState.concurrentSpeechConflicts += 1;
            if (voiceState.concurrentSpeechConflicts >= 2) {
              voiceState.useHalfDuplexGuard = true;
            }
            return;
          }
          if (voiceState.phase === 'listening') {
            if (errCode === 'no-speech') {
              voiceState.consecutiveNoSpeechCount = Math.min(
                10,
                voiceState.consecutiveNoSpeechCount + 1
              );
              voiceState.lastErrorWasNoSpeech = true;
              scheduleRecognitionRestart(computeIdleRestartDelayMs());
            } else {
              scheduleRecognitionRestart(180);
            }
          }
          return;
        }

        voiceState.consecutiveStartErrors += 1;
        if (voiceState.consecutiveStartErrors >= 3) {
          showVoiceError(
            'Erreur de reconnaissance vocale (' + errCode + '). Tu peux réessayer ou revenir aux messages.',
            { allowRetry: true }
          );
        } else if (voiceState.phase === 'listening') {
          scheduleRecognitionRestart(300);
        }
      };

      recognition.onend = () => {
        if (voiceState.recognition === recognition) {
          voiceState.recognition = null;
        }
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;

        if (voiceState.phase === 'listening') {
          const mergedAfterEnd = commitCurrentSessionBuffer();
          const wasNoSpeech = voiceState.lastErrorWasNoSpeech;
          voiceState.lastErrorWasNoSpeech = false;
          if (wasNoSpeech && voiceState.restartTimerId !== null) {
            return;
          }
          if (!mergedAfterEnd && !voiceState.hadListeningSpeechActivity) {
            voiceState.consecutiveNoSpeechCount = Math.min(
              10,
              voiceState.consecutiveNoSpeechCount + 1
            );
            scheduleRecognitionRestart(computeIdleRestartDelayMs());
          } else {
            scheduleRecognitionRestart(120);
          }
        } else if (voiceState.phase === 'speaking' && !voiceState.useHalfDuplexGuard) {
          scheduleRecognitionRestart(180);
        }
      };

      try {
        recognition.start();
      } catch {
        voiceState.recognition = null;
        if (voiceState.phase === 'listening') {
          voiceState.consecutiveStartErrors += 1;
          if (voiceState.consecutiveStartErrors >= 3) {
            showVoiceError('Impossible de démarrer le microphone.', { allowRetry: true });
          } else {
            scheduleRecognitionRestart(250);
          }
        }
      }
    }

    async function dispatchUserTurn(userText) {
      const clean = String(userText || '').trim();
      if (!clean || !voiceState.isOpen || voiceState.isSendingTurn) return;

      if (bridge && typeof bridge.isOnline === 'function' && !bridge.isOnline()) {
        showVoiceError(
          'Tu es hors ligne : reconnecte-toi à Internet pour continuer la conversation vocale avec Pauline.',
          { allowRetry: true }
        );
        return;
      }

      if (bridge && typeof bridge.hasApiKey === 'function' && !bridge.hasApiKey()) {
        showVoiceError(
          'Ajoute ta clé API Gemini dans les Paramètres avant de lancer l’appel avec Pauline.',
          { allowRetry: true, showSettings: true }
        );
        return;
      }

      voiceState.turnId += 1;
      const mySessionId = voiceState.sessionId;
      const myTurnId = voiceState.turnId;
      voiceState.isSendingTurn = true;
      voiceState.phase = 'thinking';
      clearTimers();
      stopRecognitionInstance(true);
      resetTranscriptBuffer('');
      updateOverlayUI();

      abortPendingTurnRequest();
      const abortController = new AbortController();
      voiceState.activeAbortController = abortController;

      try {
        const result = await bridge.sendVoiceTurn(clean, {
          signal: abortController.signal,
          voiceMode: true,
        });

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.turnId !== myTurnId
        ) {
          return;
        }

        voiceState.activeAbortController = null;
        voiceState.isSendingTurn = false;

        if (!result || !result.reply) {
          throw new Error("Pauline n'a pas pu répondre pour le moment.");
        }

        applyPortrait(result.emotion || 'neutre');

        voiceState.phase = 'speaking';
        voiceState.activeSpokenText = result.reply;
        voiceState.speechStartedAtMs = Date.now();
        voiceState.echoGuardUntilMs = Date.now() + 60000;
        voiceState.ignoredInterimEcho = null;
        voiceState.sawUnfinalizedEchoDuringSpeech = false;
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        updateOverlayUI();

        if (!voiceState.useHalfDuplexGuard) {
          scheduleRecognitionRestart(260);
        }

        await bridge.speakReply(result.reply, {
          emotion: result.emotion,
          ignoreVoiceToggle: true,
        });

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.turnId !== myTurnId
        ) {
          return;
        }

        // Speech ended naturally -> protect briefly against trailing room echo, then listen again
        voiceState.echoGuardUntilMs = Date.now() + 1200;
        const recentSpokenRef = voiceState.activeSpokenText;
        voiceState.echoTailTimerId = setTimeout(() => {
          voiceState.echoTailTimerId = null;
          if (voiceState.sessionId === mySessionId && voiceState.activeSpokenText === recentSpokenRef) {
            voiceState.activeSpokenText = '';
          }
        }, 1250);

        const hadDirtyInterimFromSpeech =
          Boolean(voiceState.recognition) && voiceState.sawUnfinalizedEchoDuringSpeech;
        voiceState.sawUnfinalizedEchoDuringSpeech = false;

        voiceState.phase = 'listening';
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        resetTranscriptBuffer('');
        updateOverlayUI();
        if (hadDirtyInterimFromSpeech) {
          stopRecognitionInstance(true);
          scheduleRecognitionRestart(60);
        } else if (!voiceState.recognition) {
          scheduleRecognitionRestart(voiceState.useHalfDuplexGuard ? 220 : 80);
        }
      } catch (err) {
        if (voiceState.activeAbortController === abortController) {
          voiceState.activeAbortController = null;
        }
        voiceState.isSendingTurn = false;

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.turnId !== myTurnId ||
          (err && err.name === 'AbortError')
        ) {
          return;
        }

        showVoiceError(
          (err && err.message) || 'Une erreur est survenue pendant la conversation avec Pauline.',
          { allowRetry: true }
        );
      }
    }

    function getOrbMetrics() {
      if (voiceState.phase !== 'speaking') {
        return {
          phase: voiceState.phase,
          energy: 0,
        };
      }
      const hasAnalyser =
        bridge && typeof bridge.isAudioAnalyserActive === 'function'
          ? bridge.isAudioAnalyserActive()
          : false;
      if (hasAnalyser && typeof bridge.getVoiceEnergyLevel === 'function') {
        return {
          phase: 'speaking',
          energy: bridge.getVoiceEnergyLevel(),
        };
      }
      if (bridge && typeof bridge.isSpeaking === 'function' && bridge.isSpeaking()) {
        const t = Date.now() / 1000;
        const synthEnergy =
          0.18 + 0.32 * Math.abs(Math.sin(t * 7.4)) * (0.62 + 0.38 * Math.cos(t * 2.7));
        return {
          phase: 'speaking',
          energy: synthEnergy,
        };
      }
      return {
        phase: 'speaking',
        energy: 0.1,
      };
    }

    function open() {
      if (!dom.overlay || !bridge) return false;
      if (voiceState.isOpen) return true;

      if (typeof bridge.isTurnBusy === 'function' && bridge.isTurnBusy()) {
        if (typeof bridge.notifyVoiceBlockedWhileSending === 'function') {
          bridge.notifyVoiceBlockedWhileSending();
        }
        return false;
      }

      if (typeof bridge.stopDictation === 'function') {
        bridge.stopDictation();
      }
      if (typeof bridge.stopSpeaking === 'function') {
        bridge.stopSpeaking();
      }
      if (typeof bridge.unlockAudio === 'function') {
        bridge.unlockAudio();
      }

      voiceState.sessionId += 1;
      voiceState.turnId += 1;
      voiceState.isOpen = true;
      voiceState.isSendingTurn = false;
      voiceState.activeSpokenText = '';
      voiceState.echoGuardUntilMs = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.consecutiveStartErrors = 0;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;
      voiceState.concurrentSpeechConflicts = 0;
      voiceState.useHalfDuplexGuard = false;
      resetTranscriptBuffer('');
      clearTimers();
      abortPendingTurnRequest();

      preloadEmotionPortraits();
      const startEmotion =
        typeof bridge.getCurrentEmotion === 'function' ? bridge.getCurrentEmotion() : 'neutre';
      applyPortrait(startEmotion);

      dom.overlay.classList.remove('hidden');
      dom.overlay.setAttribute('aria-hidden', 'false');
      document.body.classList.add('voice-mode-open');
      hideVoiceError();

      if (!orbRenderer && dom.orbCanvas) {
        orbRenderer = createVoiceOrbRenderer(dom.orbCanvas, getOrbMetrics);
      }
      if (orbRenderer) {
        orbRenderer.start();
      }

      const RecognitionCtor =
        typeof bridge.getSpeechRecognitionCtor === 'function'
          ? bridge.getSpeechRecognitionCtor()
          : window.SpeechRecognition || window.webkitSpeechRecognition;

      if (!RecognitionCtor) {
        showVoiceError(
          "La reconnaissance vocale directe n'est pas prise en charge par ce navigateur. Reviens aux messages écrits pour discuter avec Pauline.",
          { allowRetry: false }
        );
        return true;
      }

      if (typeof bridge.isOnline === 'function' && !bridge.isOnline()) {
        showVoiceError(
          'Tu es hors ligne : la conversation vocale en direct nécessite une connexion Internet.',
          { allowRetry: true }
        );
        return true;
      }

      if (typeof bridge.hasApiKey === 'function' && !bridge.hasApiKey()) {
        showVoiceError(
          'Renseigne ta clé API Gemini dans Paramètres pour démarrer un appel avec Pauline.',
          { allowRetry: true, showSettings: true }
        );
        return true;
      }

      voiceState.phase = 'listening';
      updateOverlayUI();
      startVoiceRecognition();
      return true;
    }

    function close() {
      voiceState.sessionId += 1;
      voiceState.turnId += 1;
      const wasOpen = voiceState.isOpen;
      voiceState.isOpen = false;
      voiceState.phase = 'inactive';
      voiceState.isSendingTurn = false;
      voiceState.activeSpokenText = '';
      voiceState.echoGuardUntilMs = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;

      clearTimers();
      abortPendingTurnRequest();
      stopRecognitionInstance(true);
      resetTranscriptBuffer('');

      if (bridge && typeof bridge.stopSpeaking === 'function') {
        bridge.stopSpeaking();
      }

      if (orbRenderer) {
        orbRenderer.stop();
      }

      if (dom.overlay) {
        dom.overlay.classList.add('hidden');
        dom.overlay.setAttribute('aria-hidden', 'true');
        dom.overlay.dataset.phase = 'inactive';
      }
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.remove('voice-mode-open');
      }

      if (wasOpen && dom.triggerBtn && typeof dom.triggerBtn.focus === 'function') {
        try {
          dom.triggerBtn.focus();
        } catch {
          // Ignore focus failures
        }
      }
    }

    function retryListening() {
      if (!voiceState.isOpen) return;
      hideVoiceError();
      if (bridge && typeof bridge.unlockAudio === 'function') {
        bridge.unlockAudio();
      }
      if (typeof bridge.isOnline === 'function' && !bridge.isOnline()) {
        showVoiceError(
          'Tu es toujours hors ligne. Reconnecte-toi à Internet puis réessaie.',
          { allowRetry: true }
        );
        return;
      }
      if (typeof bridge.hasApiKey === 'function' && !bridge.hasApiKey()) {
        showVoiceError(
          'Ajoute ta clé API Gemini dans Paramètres puis réessaie.',
          { allowRetry: true, showSettings: true }
        );
        return;
      }
      voiceState.consecutiveStartErrors = 0;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;
      voiceState.phase = 'listening';
      resetTranscriptBuffer('');
      updateOverlayUI();
      startVoiceRecognition();
    }

    function interruptPauline(initialSeed = '') {
      if (!voiceState.isOpen) return;
      if (voiceState.phase === 'speaking' || voiceState.phase === 'thinking') {
        handleBargeInSpeech(initialSeed);
      } else if (voiceState.phase === 'listening') {
        const text = commitCurrentSessionBuffer();
        if (text) {
          void dispatchUserTurn(text);
        } else {
          if (!voiceState.recognition) {
            voiceState.consecutiveNoSpeechCount = 0;
            scheduleRecognitionRestart(0);
          }
          if (orbRenderer) {
            orbRenderer.pulseInput(0.7);
          }
        }
      }
    }

    function bindEvents() {
      if (dom.triggerBtn) {
        dom.triggerBtn.addEventListener('click', () => {
          open();
        });
      }
      if (dom.hangupBtn) {
        dom.hangupBtn.addEventListener('click', () => {
          close();
        });
      }
      if (dom.orbBtn) {
        dom.orbBtn.addEventListener('click', () => {
          interruptPauline();
        });
      }
      if (dom.errorRetryBtn) {
        dom.errorRetryBtn.addEventListener('click', () => {
          retryListening();
        });
      }
      if (dom.errorSettingsBtn) {
        dom.errorSettingsBtn.addEventListener('click', () => {
          close();
          if (bridge && typeof bridge.openSettings === 'function') {
            bridge.openSettings();
          }
        });
      }
      if (dom.errorExitBtn) {
        dom.errorExitBtn.addEventListener('click', () => {
          close();
        });
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && voiceState.isOpen) {
            event.preventDefault();
            close();
          }
        });
      }
    }

    function init(bridgeApi) {
      bridge = bridgeApi;
      cacheDom();
      bindEvents();
    }

    return {
      init,
      open,
      close,
      interruptPauline,
      retryListening,
      applyPortrait,
      getState: () => ({
        isOpen: voiceState.isOpen,
        phase: voiceState.phase,
        sessionId: voiceState.sessionId,
        turnId: voiceState.turnId,
        currentEmotion: voiceState.currentEmotion,
        isSendingTurn: voiceState.isSendingTurn,
        useHalfDuplexGuard: voiceState.useHalfDuplexGuard,
        consecutiveNoSpeechCount: voiceState.consecutiveNoSpeechCount,
        bufferedTranscript: getCombinedTranscript(),
      }),
      __testHooks: {
        splitNormalizedWords,
        computeSilenceDelayMs,
        isLikelyAcousticEcho,
        resolveEmotionVisual,
        computeIdleRestartDelayMs,
        dispatchUserTurn,
        handleBargeInSpeech,
      },
    };
  }

  window.PaulineVoiceMode = createController();
})();
