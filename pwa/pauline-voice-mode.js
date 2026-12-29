(() => {
  'use strict';

  const VOICE_MODE_BUILD_ID = 'p6c-vm-20261214';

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
  const HESITATION_INLINE_RE = /\b(?:euh|hum|hmm)\b/i;
  const PURE_HESITATION_RE = /^(?:euh|hum|hmm)[.!?…,\s]*$/i;
  const ELLIPSIS_SUFFIX_RE = /(?:\.\.\.|…)$/;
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

  function hashVoiceTextSig(text) {
    const str = String(text || '');
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function classifySilenceDelay(transcript, options = {}) {
    const clean = String(transcript || '').replace(/\s+/g, ' ').trim();
    const isFinal =
      options && typeof options === 'object' && typeof options.isFinal === 'boolean'
        ? options.isFinal
        : null;

    if (!clean) {
      return { delayMs: 1800, isFinal: null, category: 'statut incertain' };
    }

    const normalizedTail = clean
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    const hasEllipsis = ELLIPSIS_SUFFIX_RE.test(normalizedTail);
    const hasTerminalPunct = !hasEllipsis && TERMINAL_PUNCT_RE.test(clean);

    if (
      HESITATION_SUFFIX_RE.test(normalizedTail) ||
      PURE_HESITATION_RE.test(normalizedTail) ||
      (!hasTerminalPunct && HESITATION_INLINE_RE.test(normalizedTail))
    ) {
      return { delayMs: 2250, isFinal, category: 'hésitation' };
    }

    const words = splitNormalizedWords(clean);
    if (words.length === 0) {
      return { delayMs: 1800, isFinal, category: 'statut incertain' };
    }

    if (words.length <= 2 && !hasTerminalPunct) {
      const shortCategory =
        isFinal === true ? 'final standard' : isFinal === false ? 'provisoire' : 'statut incertain';
      return { delayMs: 2050, isFinal, category: shortCategory };
    }

    if (isFinal === null) {
      return {
        delayMs: hasTerminalPunct ? 1250 : 1650,
        isFinal: null,
        category: 'statut incertain',
      };
    }

    if (isFinal === false) {
      return { delayMs: 1650, isFinal: false, category: 'provisoire' };
    }

    if (hasTerminalPunct) {
      return { delayMs: 950, isFinal: true, category: 'final ponctué' };
    }

    if (words.length >= 8) {
      return { delayMs: 750, isFinal: true, category: 'final long' };
    }

    return { delayMs: 1050, isFinal: true, category: 'final standard' };
  }

  function computeSilenceDelayMs(transcript, options = {}) {
    return classifySilenceDelay(transcript, options).delayMs;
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

  function isAvatarFeatureEnabled(searchOverride) {
    try {
      const search =
        searchOverride !== undefined
          ? String(searchOverride || '')
          : typeof window !== 'undefined' && window.location
            ? String(window.location.search || '')
            : '';
      if (!search) return false;
      const params = new URLSearchParams(search);
      return params.get('avatar') === '1';
    } catch {
      return false;
    }
  }

  function isVideoFeatureEnabled(searchOverride) {
    try {
      const search =
        searchOverride !== undefined
          ? String(searchOverride || '')
          : typeof window !== 'undefined' && window.location
            ? String(window.location.search || '')
            : '';
      const params = new URLSearchParams(search);
      const videoParam = params.get('video');
      if (videoParam === '0') return false;
      if (videoParam === '1') return true;
      // L'ancien avatar reste accessible explicitement avec ?avatar=1,
      // mais les vidéos gagnent si ?video=1 est aussi présent.
      if (params.get('avatar') === '1') return false;
      return true;
    } catch {
      return true;
    }
  }

  function isReducedMotionPreferred() {
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        return Boolean(mq && mq.matches);
      }
    } catch {
      // Ignore matchMedia errors
    }
    return false;
  }

  function createController() {
    let bridge = null;
    let dom = {};
    let preloadedEmotions = false;
    let avatarView = null;
    let emotionVideoPlayer = null;
    let videoVisibilityListener = null;

    const voiceState = {
      isOpen: false,
      phase: 'inactive', // 'inactive' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error'
      sessionId: 0,
      turnId: 0,
      recognition: null,
      accumulatedTranscript: '',
      sessionFinalTranscript: '',
      sessionInterimTranscript: '',
      echoWatermarkIdx: 0,
      ignoredInterimEcho: null,
      sawUnfinalizedEchoDuringSpeech: false,
      lastAcceptedResultIsFinal: null,
      lastAcceptedResultRec: null,
      lastScheduledSilenceDelayMs: null,
      lastScheduledResolvedIsFinal: null,
      lastScheduledSilenceCategory: null,
      silenceTimerId: null,
      restartTimerId: null,
      echoTailTimerId: null,
      speakingPollTimerId: null,
      portraitSwapTimerId: null,
      portraitSwapSeq: 0,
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
      userSpeechActive: false,
      lastUserSpeechAtMs: 0,
      lastPaulineSpeechEndedAtMs: 0,
      lastVoiceActivityAtMs: 0,
      isSendingTurn: false,
      hasGreetedThisCall: false,
      greetingInFlight: false,
      isMicMuted: false,
      currentEmotion: 'neutre',
      activeLayer: 'a',
      avatarEnabled: false,
      avatarMode: 'disabled', // 'disabled' | 'active' | 'fallback'
      avatarFailed: false,
      avatarErrorReason: null,
      videoEnabled: false,
      videoMode: 'disabled', // 'disabled' | 'active' | 'fallback'
      videoFailed: false,
      videoErrorReason: null,
    };

    function cacheDom() {
      dom = {
        triggerBtn: document.getElementById('voice-mode-btn'),
        overlay: document.getElementById('voice-mode-overlay'),
        portraitA: document.getElementById('voice-portrait-a'),
        portraitB: document.getElementById('voice-portrait-b'),
        videoLayer: document.getElementById('voice-video-layer'),
        videoA: document.getElementById('voice-video-a'),
        videoB: document.getElementById('voice-video-b'),
        avatarMount: document.getElementById('voice-avatar-mount'),
        stateLabel: document.getElementById('voice-state-label'),
        micToggleBtn: document.getElementById('voice-mic-toggle-btn'),
        micIconOn: document.getElementById('voice-mic-icon-on'),
        micIconOff: document.getElementById('voice-mic-icon-off'),
        errorBox: document.getElementById('voice-error-box'),
        errorText: document.getElementById('voice-error-text'),
        errorRetryBtn: document.getElementById('voice-error-retry-btn'),
        errorSettingsBtn: document.getElementById('voice-error-settings-btn'),
        errorExitBtn: document.getElementById('voice-error-exit-btn'),
        hangupBtn: document.getElementById('voice-hangup-btn'),
      };
    }

    function syncOverlayAvatarMode() {
      if (dom.overlay && dom.overlay.dataset) {
        dom.overlay.dataset.avatarMode = voiceState.avatarMode;
        dom.overlay.dataset.videoMode = voiceState.videoMode;
      }
      if (dom.avatarMount && dom.avatarMount.classList) {
        dom.avatarMount.classList.toggle('hidden', voiceState.avatarMode !== 'active');
      }
      if (dom.videoLayer && dom.videoLayer.classList) {
        dom.videoLayer.classList.toggle('hidden', voiceState.videoMode !== 'active');
      }
    }

    const avatarMouthShaper = {
      peak: 0.52,
      slowAvg: 0.35,
      lastNowMs: null,
    };

    const AVATAR_VIEW_CONFIG = Object.freeze({
      motionScale: 1.0,
      tiltScale: 0,
      maxTiltDeg: 0,
      mouthTransitionMs: 130,
    });

    const AVATAR_VISEME_TIMING = Object.freeze({
      minHoldMs: 135,
      switchDebounceMs: 40,
      antiBounceMs: 240,
    });

    const avatarVisemeStabilizer = {
      current: 'auto',
      previous: 'auto',
      changedAtMs: 0,
      pending: null,
      pendingSinceMs: 0,
    };

    const AVATAR_CONTROLLER_CONFIG = Object.freeze({
      // Posture stable : zéro balancement latéral, zéro inclinaison du buste
      headSwayXMaxPx: 0,
      headSwayYMaxPx: 0,
      headTiltMaxDeg: 0,
      speakingHeadPulseDeg: 0,
      // Respiration verticale très légère et régulière
      breathCycleMs: 4800,
      breathAmpPx: 2.8,
      breathScaleAmp: 0.008,
      // Articulation buccale de repli RMS apaisée (évite toute saccade si le mode visème est indisponible)
      attackMs: 55,
      releaseMs: 115,
      energyNoiseFloor: 0.05,
      halfCloseThreshold: 0.27,
      halfOpenThreshold: 0.38,
      openToHalfThreshold: 0.62,
      openThreshold: 0.74,
      minMouthHoldMs: 135,
    });

    function getAvatarClockMs() {
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        const t = performance.now();
        if (Number.isFinite(t)) return t;
      }
      return Date.now();
    }

    function resetAvatarMouthShaper() {
      avatarMouthShaper.peak = 0.52;
      avatarMouthShaper.slowAvg = 0.35;
      avatarMouthShaper.lastNowMs = null;
    }

    function shapeAvatarMouthEnergy(rawEnergy, nowMsOverride) {
      const clamped = Number.isFinite(rawEnergy) ? Math.max(0, Math.min(1, rawEnergy)) : 0;
      const nowMs = Number.isFinite(nowMsOverride) ? nowMsOverride : getAvatarClockMs();
      const dtMs =
        avatarMouthShaper.lastNowMs === null
          ? 16
          : Math.max(0, Math.min(120, nowMs - avatarMouthShaper.lastNowMs));
      avatarMouthShaper.lastNowMs = nowMs;

      if (clamped < 0.06) {
        avatarMouthShaper.peak = Math.max(0.45, avatarMouthShaper.peak * Math.exp(-dtMs / 1200));
        avatarMouthShaper.slowAvg *= Math.exp(-dtMs / 180);
        return 0;
      }

      if (clamped > avatarMouthShaper.peak) {
        avatarMouthShaper.peak = clamped;
      } else {
        const targetPeak = Math.max(clamped, 0.45);
        avatarMouthShaper.peak = Math.max(
          0.45,
          avatarMouthShaper.peak + (targetPeak - avatarMouthShaper.peak) * (1 - Math.exp(-dtMs / 1600))
        );
      }

      const avgAlpha = 1 - Math.exp(-dtMs / 360);
      avatarMouthShaper.slowAvg += (clamped - avatarMouthShaper.slowAvg) * avgAlpha;

      const norm = Math.max(0, Math.min(1, clamped / Math.max(0.45, avatarMouthShaper.peak)));
      const rel = avatarMouthShaper.slowAvg > 0.08 ? clamped / avatarMouthShaper.slowAvg : 1;
      // Atténue les creux brusques inter-syllabes pour supprimer tout claquement de mâchoire en repli RMS
      const dipFactor = rel < 0.80 ? Math.max(0.32, Math.pow(rel / 0.80, 1.5)) : 1.0;
      return Math.max(0, Math.min(1, norm * dipFactor));
    }

    function destroyAvatarView() {
      resetAvatarMouthShaper();
      resetAvatarVisemeStabilizer();
      const view = avatarView;
      avatarView = null;
      if (!view) return;
      try {
        if (typeof view.setAudioState === 'function') {
          view.setAudioState({ active: false, rms: 0 });
        }
        if (typeof view.setPhase === 'function') {
          view.setPhase('inactive');
        }
        if (typeof view.stop === 'function') {
          view.stop();
        }
        if (typeof view.destroy === 'function') {
          view.destroy();
        }
      } catch {
        // Ignore cleanup errors during avatar teardown
      }
    }

    function fallbackToPortraits(reason) {
      destroyAvatarView();
      voiceState.avatarFailed = true;
      voiceState.avatarErrorReason = String(reason || 'avatar_error');
      voiceState.avatarMode = voiceState.avatarEnabled ? 'fallback' : 'disabled';
      syncOverlayAvatarMode();
      applyPortrait(voiceState.currentEmotion || 'neutre');
    }

    function resetAvatarVisemeStabilizer() {
      avatarVisemeStabilizer.current = 'auto';
      avatarVisemeStabilizer.previous = 'auto';
      avatarVisemeStabilizer.changedAtMs = 0;
      avatarVisemeStabilizer.pending = null;
      avatarVisemeStabilizer.pendingSinceMs = 0;
    }

    function stabilizeAvatarViseme(targetViseme, source, nowMsOverride) {
      const normalized =
        typeof targetViseme === 'string' && targetViseme.trim()
          ? targetViseme.trim().toLowerCase()
          : 'auto';

      if (normalized === 'auto') {
        resetAvatarVisemeStabilizer();
        return 'auto';
      }

      const nowMs = Number.isFinite(nowMsOverride) ? nowMsOverride : getAvatarClockMs();
      const st = avatarVisemeStabilizer;

      if (st.current === 'auto') {
        st.previous = 'auto';
        st.current = normalized;
        st.changedAtMs = nowMs;
        st.pending = null;
        return st.current;
      }

      if (normalized === st.current) {
        st.pending = null;
        return st.current;
      }

      // Pause réelle entre segments : fermeture immédiate et naturelle sans délai parasite
      if (source === 'pause' && normalized === 'rest') {
        st.previous = st.current;
        st.current = 'rest';
        st.changedAtMs = nowMs;
        st.pending = null;
        return 'rest';
      }

      const elapsedMs = nowMs - st.changedAtMs;
      // Durée minimale d'affichage avant d'autoriser une nouvelle forme
      if (elapsedMs < AVATAR_VISEME_TIMING.minHoldMs) {
        if (st.pending !== normalized) {
          st.pending = normalized;
          st.pendingSinceMs = nowMs;
        }
        return st.current;
      }

      // Anti-rebond A -> B -> A : bloque le retour immédiat vers la forme précédente
      if (normalized === st.previous && elapsedMs < AVATAR_VISEME_TIMING.antiBounceMs) {
        return st.current;
      }

      // Légère temporisation / debounce : le candidat doit persister quelques ms
      if (st.pending !== normalized) {
        st.pending = normalized;
        st.pendingSinceMs = nowMs;
        return st.current;
      }
      if (nowMs - st.pendingSinceMs < AVATAR_VISEME_TIMING.switchDebounceMs) {
        return st.current;
      }

      st.previous = st.current;
      st.current = normalized;
      st.changedAtMs = nowMs;
      st.pending = null;
      return st.current;
    }

    function applyAvatarViseme(visemeId, source = 'phoneme') {
      if (!avatarView || typeof avatarView.setViseme !== 'function') return;
      if (typeof avatarView.isDestroyed === 'function' && avatarView.isDestroyed()) return;
      try {
        const stable = stabilizeAvatarViseme(visemeId || 'auto', source);
        avatarView.setViseme(stable);
      } catch {
        // Ignore viseme update errors and preserve RMS fallback
      }
    }

    function getAvatarAudioSample() {
      if (!voiceState.isOpen || voiceState.phase !== 'speaking' || !bridge) {
        resetAvatarMouthShaper();
        applyAvatarViseme('auto', 'none');
        return { active: false, rms: 0 };
      }
      try {
        const visemeState =
          typeof bridge.getVoiceVisemeState === 'function' ? bridge.getVoiceVisemeState() : null;
        if (visemeState && visemeState.active && visemeState.source !== 'none') {
          applyAvatarViseme(visemeState.viseme || 'rest', visemeState.source || 'phoneme');
          // Ne pas faire osciller le moteur RMS caché pendant qu'un visème phonétique est actif
          resetAvatarMouthShaper();
          return { active: false, rms: 0 };
        }
        applyAvatarViseme('auto', 'none');

        const analyserActive =
          typeof bridge.isAudioAnalyserActive === 'function' &&
          Boolean(bridge.isAudioAnalyserActive());
        if (!analyserActive) {
          resetAvatarMouthShaper();
          return { active: false, rms: 0 };
        }
        const rawEnergy =
          typeof bridge.getVoiceEnergyLevel === 'function'
            ? Number(bridge.getVoiceEnergyLevel())
            : 0;
        const shaped = shapeAvatarMouthEnergy(rawEnergy);
        return { active: true, rms: shaped };
      } catch {
        resetAvatarMouthShaper();
        applyAvatarViseme('auto', 'none');
        return { active: false, rms: 0 };
      }
    }

    function syncAvatarEmotion(emotion) {
      if (!avatarView || (typeof avatarView.isDestroyed === 'function' && avatarView.isDestroyed())) {
        return;
      }
      try {
        if (typeof avatarView.setEmotion === 'function') {
          avatarView.setEmotion(emotion || 'neutre');
        }
      } catch (err) {
        fallbackToPortraits((err && err.message) || 'avatar_emotion_error');
      }
    }

    function syncAvatarPhase() {
      if (!avatarView || (typeof avatarView.isDestroyed === 'function' && avatarView.isDestroyed())) {
        return;
      }
      try {
        if (voiceState.phase !== 'speaking') {
          resetAvatarMouthShaper();
          applyAvatarViseme('auto', 'none');
          if (typeof avatarView.setAudioState === 'function') {
            avatarView.setAudioState({ active: false, rms: 0 });
          }
        }
        if (typeof avatarView.setPhase === 'function') {
          avatarView.setPhase(voiceState.phase);
        }
      } catch (err) {
        fallbackToPortraits((err && err.message) || 'avatar_phase_error');
      }
    }

    function unbindVideoVisibilityListener() {
      if (videoVisibilityListener && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', videoVisibilityListener);
      }
      videoVisibilityListener = null;
    }

    function destroyEmotionVideoPlayer() {
      unbindVideoVisibilityListener();
      const player = emotionVideoPlayer;
      emotionVideoPlayer = null;
      if (player) {
        try {
          if (typeof player.destroy === 'function') {
            player.destroy();
          } else if (typeof player.stop === 'function') {
            player.stop();
          }
        } catch {
          // Ignore cleanup errors during video teardown
        }
      }
      if (dom.videoLayer && dom.videoLayer.classList) {
        dom.videoLayer.classList.add('hidden');
      }
    }

    function fallbackFromVideoToPortraits(reason) {
      destroyEmotionVideoPlayer();
      voiceState.videoFailed = true;
      voiceState.videoErrorReason = String(reason || 'video_error');
      voiceState.videoMode = voiceState.videoEnabled ? 'fallback' : 'disabled';
      syncOverlayAvatarMode();
    }

    function syncEmotionVideo(phaseOverride, emotionOverride) {
      if (!emotionVideoPlayer || voiceState.videoMode !== 'active') return;
      if (typeof emotionVideoPlayer.isDestroyed === 'function' && emotionVideoPlayer.isDestroyed()) {
        return;
      }
      try {
        emotionVideoPlayer.show(
          phaseOverride || voiceState.phase,
          emotionOverride !== undefined ? emotionOverride : voiceState.currentEmotion
        );
      } catch (err) {
        fallbackFromVideoToPortraits((err && err.message) || 'video_show_error');
      }
    }

    function ensureEmotionVideoPlayer() {
      voiceState.videoEnabled = isVideoFeatureEnabled();
      if (!voiceState.videoEnabled) {
        destroyEmotionVideoPlayer();
        voiceState.videoMode = 'disabled';
        syncOverlayAvatarMode();
        return null;
      }
      if (voiceState.videoFailed) {
        destroyEmotionVideoPlayer();
        voiceState.videoMode = 'fallback';
        syncOverlayAvatarMode();
        return null;
      }
      if (isReducedMotionPreferred()) {
        destroyEmotionVideoPlayer();
        voiceState.videoErrorReason = 'reduced_motion';
        voiceState.videoMode = 'fallback';
        syncOverlayAvatarMode();
        return null;
      }
      if (emotionVideoPlayer && (typeof emotionVideoPlayer.isDestroyed !== 'function' || !emotionVideoPlayer.isDestroyed())) {
        voiceState.videoMode = 'active';
        syncOverlayAvatarMode();
        return emotionVideoPlayer;
      }
      const videoApi =
        typeof window !== 'undefined' && window.PaulineEmotionVideos
          ? window.PaulineEmotionVideos
          : null;
      if (
        !dom.videoA ||
        !dom.videoB ||
        !videoApi ||
        typeof videoApi.createEmotionVideoPlayer !== 'function'
      ) {
        fallbackFromVideoToPortraits('video_module_missing');
        return null;
      }

      try {
        const mySessionId = voiceState.sessionId;
        emotionVideoPlayer = videoApi.createEmotionVideoPlayer({
          videoA: dom.videoA,
          videoB: dom.videoB,
          basePath: './assets/emotion-videos/',
          transitionMs: 380,
          onFallback: (reason) => {
            if (voiceState.sessionId !== mySessionId) return;
            fallbackFromVideoToPortraits(reason);
          },
        });
        voiceState.videoMode = 'active';
        syncOverlayAvatarMode();

        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          unbindVideoVisibilityListener();
          videoVisibilityListener = () => {
            if (!emotionVideoPlayer) return;
            emotionVideoPlayer.setHidden(Boolean(document.hidden));
          };
          document.addEventListener('visibilitychange', videoVisibilityListener);
          if (document.hidden) {
            emotionVideoPlayer.setHidden(true);
          }
        }

        if (typeof videoApi.loadVideoManifest === 'function') {
          videoApi
            .loadVideoManifest('./assets/emotion-videos/manifest.json')
            .then((loadedManifest) => {
              if (!emotionVideoPlayer || voiceState.sessionId !== mySessionId) return;
              emotionVideoPlayer.setManifest(loadedManifest);
            })
            .catch(() => undefined);
        }

        return emotionVideoPlayer;
      } catch (err) {
        fallbackFromVideoToPortraits((err && err.message) || 'video_init_error');
        return null;
      }
    }

    function ensureAvatarView() {
      voiceState.avatarEnabled = !voiceState.videoEnabled && isAvatarFeatureEnabled();
      if (!voiceState.avatarEnabled) {
        destroyAvatarView();
        voiceState.avatarMode = 'disabled';
        syncOverlayAvatarMode();
        return null;
      }
      if (voiceState.avatarFailed) {
        destroyAvatarView();
        voiceState.avatarMode = 'fallback';
        syncOverlayAvatarMode();
        return null;
      }
      if (avatarView && (typeof avatarView.isDestroyed !== 'function' || !avatarView.isDestroyed())) {
        voiceState.avatarMode = 'active';
        syncOverlayAvatarMode();
        return avatarView;
      }
      const viewApi =
        typeof window !== 'undefined' && window.PaulineAvatarView ? window.PaulineAvatarView : null;
      const coreApi =
        typeof window !== 'undefined' && window.PaulineAvatar ? window.PaulineAvatar : null;
      if (
        !dom.avatarMount ||
        !coreApi ||
        !viewApi ||
        typeof viewApi.createAvatarView !== 'function'
      ) {
        fallbackToPortraits('avatar_module_missing');
        return null;
      }
      try {
        resetAvatarMouthShaper();
        avatarView = viewApi.createAvatarView({
          container: dom.avatarMount,
          avatarApi: coreApi,
          basePath: './assets/avatar/',
          motionScale: AVATAR_VIEW_CONFIG.motionScale,
          tiltScale: AVATAR_VIEW_CONFIG.tiltScale,
          maxTiltDeg: AVATAR_VIEW_CONFIG.maxTiltDeg,
          mouthTransitionMs: AVATAR_VIEW_CONFIG.mouthTransitionMs,
          controllerOptions: {
            initialPhase: voiceState.phase,
            initialEmotion: voiceState.currentEmotion || 'neutre',
            getAudioSample: getAvatarAudioSample,
            config: AVATAR_CONTROLLER_CONFIG,
          },
          onLoadProgress: (progress) => {
            if (progress && progress.failed > 0 && !voiceState.avatarFailed) {
              fallbackToPortraits('avatar_layer_load_failed');
            }
          },
        });
        voiceState.avatarMode = 'active';
        syncOverlayAvatarMode();
        return avatarView;
      } catch (err) {
        fallbackToPortraits((err && err.message) || 'avatar_init_error');
        return null;
      }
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
      if (voiceState.videoEnabled) {
        syncEmotionVideo(voiceState.phase, visual.emotion);
      } else {
        syncAvatarEmotion(visual.emotion);
      }
      if (!dom.portraitA || !dom.portraitB) return;

      const currentImg = voiceState.activeLayer === 'a' ? dom.portraitA : dom.portraitB;
      const nextImg = voiceState.activeLayer === 'a' ? dom.portraitB : dom.portraitA;

      if (
        currentImg.dataset.emotion === visual.emotion &&
        currentImg.getAttribute('src') === visual.photo &&
        currentImg.classList.contains('active')
      ) {
        return;
      }

      const mySwapSeq = (voiceState.portraitSwapSeq += 1);

      const swapToNext = () => {
        if (voiceState.portraitSwapSeq !== mySwapSeq) return;
        if (voiceState.portraitSwapTimerId !== null) {
          clearTimeout(voiceState.portraitSwapTimerId);
          voiceState.portraitSwapTimerId = null;
        }
        if (nextImg.style) nextImg.style.zIndex = '2';
        if (currentImg.style) currentImg.style.zIndex = '1';
        nextImg.classList.add('active');
        voiceState.activeLayer = voiceState.activeLayer === 'a' ? 'b' : 'a';

        voiceState.portraitSwapTimerId = setTimeout(() => {
          voiceState.portraitSwapTimerId = null;
          if (voiceState.portraitSwapSeq !== mySwapSeq) return;
          currentImg.classList.remove('active');
          if (nextImg.style) nextImg.style.zIndex = '1';
        }, 500);
      };

      const finishLoadedSwap = () => {
        if (voiceState.portraitSwapSeq !== mySwapSeq) return;
        if (typeof nextImg.decode === 'function') {
          nextImg
            .decode()
            .catch(() => undefined)
            .then(swapToNext);
        } else {
          swapToNext();
        }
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
        finishLoadedSwap();
        return;
      }

      nextImg.onload = () => {
        nextImg.onload = null;
        finishLoadedSwap();
      };
      nextImg.src = visual.photo;

      if (nextImg.complete) {
        nextImg.onload = null;
        finishLoadedSwap();
      }
    }

    function clearTimers() {
      if (voiceState.silenceTimerId !== null) {
        clearTimeout(voiceState.silenceTimerId);
        voiceState.silenceTimerId = null;
      }
      voiceState.lastScheduledSilenceDelayMs = null;
      voiceState.lastScheduledResolvedIsFinal = null;
      voiceState.lastScheduledSilenceCategory = null;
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
      if (voiceState.portraitSwapTimerId !== null) {
        clearTimeout(voiceState.portraitSwapTimerId);
        voiceState.portraitSwapTimerId = null;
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
      voiceState.lastAcceptedResultIsFinal = null;
      voiceState.lastAcceptedResultRec = null;
      if (!rec) return;
      try {
        rec.onspeechstart = null;
        rec.onspeechend = null;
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
      dom.overlay.dataset.muted = voiceState.isMicMuted ? 'true' : 'false';
      syncOverlayAvatarMode();
      if (voiceState.videoEnabled) {
        syncEmotionVideo(voiceState.phase, voiceState.currentEmotion);
      } else {
        syncAvatarPhase();
      }

      let label = '';
      if (voiceState.phase === 'connecting') {
        label = 'Connexion avec Pauline…';
      } else if (voiceState.phase === 'listening') {
        label = voiceState.isMicMuted ? 'Micro coupé' : 'À ton écoute';
      } else if (voiceState.phase === 'thinking') {
        label = 'Pauline réfléchit…';
      } else if (voiceState.phase === 'speaking') {
        label = 'Pauline te parle';
      } else if (voiceState.phase === 'error') {
        label = 'Appel interrompu';
      }

      if (dom.stateLabel) {
        dom.stateLabel.textContent = label;
      }

      if (dom.micToggleBtn) {
        const muted = Boolean(voiceState.isMicMuted);
        dom.micToggleBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
        dom.micToggleBtn.setAttribute(
          'aria-label',
          muted ? 'Réactiver le micro' : 'Couper le micro'
        );
        dom.micToggleBtn.title = muted ? 'Réactiver le micro' : 'Couper le micro';
      }
      if (dom.micIconOn) {
        dom.micIconOn.classList.toggle('hidden', Boolean(voiceState.isMicMuted));
      }
      if (dom.micIconOff) {
        dom.micIconOff.classList.toggle('hidden', !voiceState.isMicMuted);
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

    function markVoiceActivity(kind) {
      const nowMs = Date.now();
      voiceState.lastVoiceActivityAtMs = nowMs;
      if (kind === 'user') voiceState.lastUserSpeechAtMs = nowMs;
      if (kind === 'pauline_ended') voiceState.lastPaulineSpeechEndedAtMs = nowMs;
      if (bridge && typeof bridge.onVoiceActivity === 'function') {
        bridge.onVoiceActivity({ kind, atMs: nowMs, phase: voiceState.phase });
      }
    }

    function resetTranscriptBuffer(seed = '') {
      voiceState.accumulatedTranscript = String(seed || '').trim();
      voiceState.sessionFinalTranscript = '';
      voiceState.sessionInterimTranscript = '';
      voiceState.lastAcceptedResultIsFinal = null;
      voiceState.lastAcceptedResultRec = null;
    }

    function commitCurrentSessionBuffer() {
      const merged = getCombinedTranscript();
      voiceState.accumulatedTranscript = merged;
      voiceState.sessionFinalTranscript = '';
      voiceState.sessionInterimTranscript = '';
      return merged;
    }

    function scheduleSilenceEvaluation(explicitText = null, evalOptions = null) {
      const hadTimer = voiceState.silenceTimerId !== null;
      if (hadTimer) {
        clearTimeout(voiceState.silenceTimerId);
        voiceState.silenceTimerId = null;
      }
      voiceState.lastScheduledSilenceDelayMs = null;
      voiceState.lastScheduledResolvedIsFinal = null;
      voiceState.lastScheduledSilenceCategory = null;

      const text = explicitText !== null ? explicitText : getCombinedTranscript();
      if (
        !text ||
        !voiceState.isOpen ||
        voiceState.isMicMuted ||
        voiceState.phase !== 'listening' ||
        voiceState.isSendingTurn
      ) {
        if (hadTimer && bridge && typeof bridge.onVoiceSilenceTimerCancelled === 'function') {
          bridge.onVoiceSilenceTimerCancelled('invalid_state');
        }
        return;
      }

      let isFinal = null;
      if (evalOptions && typeof evalOptions === 'object' && typeof evalOptions.isFinal === 'boolean') {
        isFinal = evalOptions.isFinal;
      } else if (
        explicitText === null &&
        voiceState.recognition &&
        voiceState.lastAcceptedResultRec === voiceState.recognition &&
        typeof voiceState.lastAcceptedResultIsFinal === 'boolean'
      ) {
        isFinal = voiceState.lastAcceptedResultIsFinal;
      }

      const expectedSessionId = voiceState.sessionId;
      const expectedTurnId = voiceState.turnId;
      const decision = classifySilenceDelay(text, { isFinal });
      const delayMs = decision.delayMs;
      voiceState.lastScheduledSilenceDelayMs = delayMs;
      voiceState.lastScheduledResolvedIsFinal = decision.isFinal;
      voiceState.lastScheduledSilenceCategory = decision.category;

      if (bridge && typeof bridge.onVoiceSilenceTimerScheduled === 'function') {
        bridge.onVoiceSilenceTimerScheduled({
          delayMs,
          resolvedFinalStatus: decision.isFinal,
          category: decision.category,
          voiceBuildId: VOICE_MODE_BUILD_ID,
          reason: explicitText !== null ? 'barge_in_seed' : 'onresult',
          recId:
            voiceState.recognition && typeof voiceState.recognition.recognitionInstanceId === 'number'
              ? voiceState.recognition.recognitionInstanceId
              : null,
        });
      }

      voiceState.silenceTimerId = setTimeout(() => {
        voiceState.silenceTimerId = null;
        if (
          !voiceState.isOpen ||
          voiceState.isMicMuted ||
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
      if (!voiceState.isOpen || voiceState.isMicMuted) return;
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
          voiceState.isMicMuted ||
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
      voiceState.userSpeechActive = Boolean(cleanSeed);
      markVoiceActivity('user');
      voiceState.phase = 'listening';
      resetTranscriptBuffer(cleanSeed);
      updateOverlayUI();

      if (bridge && typeof bridge.onVoiceRecognitionReset === 'function') {
        bridge.onVoiceRecognitionReset('barge_in');
      }
      if (!voiceState.isMicMuted) {
        // Re-open clean SpeechRecognition buffer if previous instance had earlier echo segments
        stopRecognitionInstance(true);
        scheduleRecognitionRestart(80);
        if (cleanSeed) {
          scheduleSilenceEvaluation(cleanSeed, { isFinal: false });
        }
      }
    }

    function startVoiceRecognition() {
      if (!voiceState.isOpen || voiceState.isMicMuted || voiceState.recognition) return;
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
      voiceState.lastAcceptedResultIsFinal = null;
      voiceState.lastAcceptedResultRec = null;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;

      recognition.onspeechstart = () => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;
        if (voiceState.isMicMuted || voiceState.recognition !== recognition) return;
        if (voiceState.phase === 'listening') {
          voiceState.consecutiveNoSpeechCount = 0;
          voiceState.hadListeningSpeechActivity = true;
          voiceState.userSpeechActive = true;
          markVoiceActivity('user');
        }
        if (voiceState.silenceTimerId !== null) {
          clearTimeout(voiceState.silenceTimerId);
          voiceState.silenceTimerId = null;
          voiceState.lastScheduledSilenceDelayMs = null;
          voiceState.lastScheduledResolvedIsFinal = null;
          voiceState.lastScheduledSilenceCategory = null;
          if (bridge && typeof bridge.onVoiceSilenceTimerCancelled === 'function') {
            bridge.onVoiceSilenceTimerCancelled('speech_start');
          }
        }
      };

      recognition.onspeechend = () => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;
        if (voiceState.recognition !== recognition) return;
        voiceState.userSpeechActive = false;
        if (voiceState.phase === 'listening') markVoiceActivity('user');
      };

      recognition.onresult = (event) => {
        if (!voiceState.isOpen || voiceState.sessionId !== expectedSessionId) return;
        if (voiceState.isMicMuted || voiceState.recognition !== recognition) return;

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
        let lastAcceptedSlotIsFinal = null;
        let sawUncertainSlot = false;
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

          if (typeof res.isFinal !== 'boolean') {
            sawUncertainSlot = true;
            interim += (interim ? ' ' : '') + chunk.trim();
            lastAcceptedSlotIsFinal = null;
          } else if (res.isFinal) {
            finals += (finals ? ' ' : '') + chunk.trim();
            lastAcceptedSlotIsFinal = true;
          } else {
            interim += (interim ? ' ' : '') + chunk.trim();
            lastAcceptedSlotIsFinal = false;
          }
        }

        if (
          voiceState.ignoredInterimEcho &&
          voiceState.echoWatermarkIdx >= voiceState.ignoredInterimEcho.endIdx
        ) {
          voiceState.ignoredInterimEcho = null;
        }

        const notifyResultOutcome = (outcome) => {
          if (bridge && typeof bridge.onVoiceRecognitionResultOutcome === 'function') {
            bridge.onVoiceRecognitionResultOutcome(outcome);
          }
        };

        const mergedSessionText = [finals, interim].filter(Boolean).join(' ').trim();
        if (!mergedSessionText) {
          if (echoQuarantine && !inAcousticGuard) {
            notifyResultOutcome({
              accepted: false,
              rejectedAsEcho: true,
              reason: 'echo_quarantine',
            });
          }
          return;
        }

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
            notifyResultOutcome({
              accepted: false,
              rejectedAsEcho: true,
              reason: 'echo_guard_400ms',
            });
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
            notifyResultOutcome({
              accepted: false,
              rejectedAsEcho: true,
              reason: 'acoustic_echo',
            });
            return;
          }
          // Distinct user voice detected over Pauline's speaker: trigger instant interruption!
          if (voiceState.phase === 'speaking') {
            handleBargeInSpeech(mergedSessionText);
            notifyResultOutcome({
              accepted: false,
              rejectedAsEcho: false,
              reason: 'barge_in_transition',
            });
            return;
          }
        }

        if (voiceState.phase !== 'listening') {
          notifyResultOutcome({
            accepted: false,
            rejectedAsEcho: false,
            reason: 'non_listening_phase',
          });
          return;
        }

        const hasFinalSegment = Boolean(finals);
        const hasInterimSegment = Boolean(interim);
        const resolvedFinalStatus =
          sawUncertainSlot
            ? null
            : lastAcceptedSlotIsFinal === true && hasFinalSegment && !hasInterimSegment
              ? true
              : lastAcceptedSlotIsFinal === false || hasInterimSegment
                ? false
                : null;
        const allAcceptedFinal = resolvedFinalStatus === true;

        notifyResultOutcome({
          accepted: true,
          rejectedAsEcho: false,
          hasFinalSegment,
          hasInterimSegment,
          allAcceptedFinal,
          resolvedFinalStatus,
          hasFinal: allAcceptedFinal,
          textLen: mergedSessionText.length,
          textSig: hashVoiceTextSig(mergedSessionText),
          finalSig: allAcceptedFinal ? hashVoiceTextSig(mergedSessionText) : null,
          finalSegmentsSig: hasFinalSegment ? hashVoiceTextSig(finals) : null,
          voiceBuildId: VOICE_MODE_BUILD_ID,
        });

        voiceState.consecutiveStartErrors = 0;
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        voiceState.hadListeningSpeechActivity = true;
        voiceState.userSpeechActive = hasInterimSegment;
        markVoiceActivity('user');
        voiceState.sessionFinalTranscript = finals;
        voiceState.sessionInterimTranscript = interim;
        voiceState.lastAcceptedResultIsFinal = resolvedFinalStatus;
        voiceState.lastAcceptedResultRec = recognition;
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
      voiceState.userSpeechActive = false;
      markVoiceActivity('user');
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
        markVoiceActivity('pauline_ended');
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
        if (voiceState.isMicMuted) {
          stopRecognitionInstance(true);
        } else if (hadDirtyInterimFromSpeech) {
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


    async function dispatchInitiativeTurn(decision) {
      if (
        !voiceState.isOpen ||
        voiceState.phase !== 'listening' ||
        voiceState.isSendingTurn ||
        voiceState.isMicMuted ||
        voiceState.userSpeechActive ||
        getCombinedTranscript() ||
        !bridge ||
        typeof bridge.sendVoiceInitiative !== 'function'
      ) {
        return { sent: false, reason: 'voice_not_idle' };
      }
      if (typeof bridge.isOnline === 'function' && !bridge.isOnline()) {
        return { sent: false, reason: 'offline' };
      }
      if (typeof bridge.hasApiKey === 'function' && !bridge.hasApiKey()) {
        return { sent: false, reason: 'no_api_key' };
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
        const result = await bridge.sendVoiceInitiative(decision, {
          signal: abortController.signal,
          voiceMode: true,
        });
        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.turnId !== myTurnId
        ) {
          return { sent: false, reason: 'interrupted' };
        }
        voiceState.activeAbortController = null;
        voiceState.isSendingTurn = false;
        if (!result || !result.reply) {
          voiceState.phase = 'listening';
          updateOverlayUI();
          if (!voiceState.isMicMuted && !voiceState.recognition) scheduleRecognitionRestart(80);
          return { sent: false, reason: 'empty_reply' };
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
        if (!voiceState.useHalfDuplexGuard) scheduleRecognitionRestart(260);

        await bridge.speakReply(result.reply, {
          emotion: result.emotion,
          ignoreVoiceToggle: true,
        });
        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.turnId !== myTurnId
        ) {
          return { sent: true, reason: 'spoken_interrupted' };
        }
        markVoiceActivity('pauline_ended');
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
        if (voiceState.isMicMuted) {
          stopRecognitionInstance(true);
        } else if (hadDirtyInterimFromSpeech) {
          stopRecognitionInstance(true);
          scheduleRecognitionRestart(60);
        } else if (!voiceState.recognition) {
          scheduleRecognitionRestart(voiceState.useHalfDuplexGuard ? 220 : 80);
        }
        return { sent: true, reason: 'spoken' };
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
          return { sent: false, reason: 'interrupted' };
        }
        // Une initiative ratée ne doit jamais casser l'appel : retour en écoute.
        voiceState.phase = 'listening';
        updateOverlayUI();
        if (!voiceState.isMicMuted && !voiceState.recognition) scheduleRecognitionRestart(80);
        return { sent: false, reason: 'initiative_error' };
      }
    }

    async function checkMicrophonePermissionDenied() {
      try {
        if (
          typeof navigator !== 'undefined' &&
          navigator.permissions &&
          typeof navigator.permissions.query === 'function'
        ) {
          const status = await navigator.permissions.query({ name: 'microphone' });
          return Boolean(status && status.state === 'denied');
        }
      } catch {
        // Ignore browsers/WebViews that don't expose microphone permissions query
      }
      return false;
    }

    async function startInitialCallGreeting(mySessionId) {
      if (
        !voiceState.isOpen ||
        voiceState.sessionId !== mySessionId ||
        voiceState.hasGreetedThisCall ||
        voiceState.greetingInFlight
      ) {
        return;
      }

      voiceState.greetingInFlight = true;
      voiceState.phase = 'connecting';
      updateOverlayUI();

      const abortController = new AbortController();
      abortPendingTurnRequest();
      voiceState.activeAbortController = abortController;

      try {
        const micDenied = await checkMicrophonePermissionDenied();
        if (!voiceState.isOpen || voiceState.sessionId !== mySessionId || voiceState.hasGreetedThisCall) {
          return;
        }
        if (micDenied) {
          showVoiceError(
            "L'accès au microphone a été refusé. Autorise le micro dans les réglages de ton navigateur puis réessaie.",
            { allowRetry: true }
          );
          return;
        }

        const readyPromise =
          bridge && typeof bridge.ensureVoiceReady === 'function'
            ? bridge.ensureVoiceReady({ signal: abortController.signal })
            : Promise.resolve({ ready: true });

        const greetingPromise =
          bridge && typeof bridge.fetchVoiceGreeting === 'function'
            ? bridge.fetchVoiceGreeting({ signal: abortController.signal })
            : Promise.resolve({ reply: 'Allô ?', emotion: voiceState.currentEmotion || 'neutre' });

        const [readyResult, greeting] = await Promise.all([readyPromise, greetingPromise]);

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.hasGreetedThisCall
        ) {
          return;
        }

        if (readyResult && readyResult.ready === false) {
          throw new Error("Le moteur vocal n'est pas prêt pour démarrer l'appel.");
        }
        if (!greeting || !greeting.reply) {
          throw new Error("Pauline n'a pas pu décrocher pour le moment.");
        }

        if (voiceState.activeAbortController === abortController) {
          voiceState.activeAbortController = null;
        }
        voiceState.greetingInFlight = false;
        // Lock single initial greeting for this call session before playback begins
        voiceState.hasGreetedThisCall = true;

        if (bridge && typeof bridge.commitVoiceGreeting === 'function') {
          bridge.commitVoiceGreeting(greeting);
        }

        applyPortrait(greeting.emotion || 'neutre');

        // Guarantee SpeechRecognition cannot capture Pauline's own "Allô ?" greeting
        stopRecognitionInstance(true);
        resetTranscriptBuffer('');

        voiceState.phase = 'speaking';
        voiceState.activeSpokenText = greeting.reply;
        voiceState.speechStartedAtMs = Date.now();
        voiceState.echoGuardUntilMs = Date.now() + 60000;
        voiceState.ignoredInterimEcho = null;
        voiceState.sawUnfinalizedEchoDuringSpeech = false;
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        updateOverlayUI();

        await bridge.speakReply(greeting.reply, {
          emotion: greeting.emotion,
          ignoreVoiceToggle: true,
        });

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          voiceState.phase === 'error'
        ) {
          return;
        }

        // Briefly retain echo guard against room tail echo before resuming continuous listening
        markVoiceActivity('pauline_ended');
        voiceState.echoGuardUntilMs = Date.now() + 1200;
        const recentSpokenRef = voiceState.activeSpokenText;
        voiceState.echoTailTimerId = setTimeout(() => {
          voiceState.echoTailTimerId = null;
          if (voiceState.sessionId === mySessionId && voiceState.activeSpokenText === recentSpokenRef) {
            voiceState.activeSpokenText = '';
          }
        }, 1250);

        voiceState.sawUnfinalizedEchoDuringSpeech = false;
        voiceState.phase = 'listening';
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        resetTranscriptBuffer('');
        updateOverlayUI();
        if (!voiceState.isMicMuted) {
          scheduleRecognitionRestart(voiceState.useHalfDuplexGuard ? 220 : 80);
        }
      } catch (err) {
        if (voiceState.activeAbortController === abortController) {
          voiceState.activeAbortController = null;
        }
        voiceState.greetingInFlight = false;

        if (
          !voiceState.isOpen ||
          voiceState.sessionId !== mySessionId ||
          (err && err.name === 'AbortError')
        ) {
          return;
        }

        showVoiceError(
          (err && err.message) || "Impossible de démarrer l'appel avec Pauline.",
          { allowRetry: true }
        );
      }
    }

    function toggleMicMute() {
      if (!voiceState.isOpen) return false;
      voiceState.isMicMuted = !voiceState.isMicMuted;
      if (voiceState.isMicMuted) {
        if (voiceState.silenceTimerId !== null) {
          clearTimeout(voiceState.silenceTimerId);
          voiceState.silenceTimerId = null;
        }
        voiceState.lastScheduledSilenceDelayMs = null;
        voiceState.lastScheduledResolvedIsFinal = null;
        voiceState.lastScheduledSilenceCategory = null;
        if (voiceState.restartTimerId !== null) {
          clearTimeout(voiceState.restartTimerId);
          voiceState.restartTimerId = null;
        }
        resetTranscriptBuffer('');
        if (bridge && typeof bridge.onVoiceRecognitionReset === 'function') {
          bridge.onVoiceRecognitionReset('mic_muted');
        }
        stopRecognitionInstance(true);
      } else {
        voiceState.consecutiveStartErrors = 0;
        voiceState.consecutiveNoSpeechCount = 0;
        voiceState.lastErrorWasNoSpeech = false;
        if (
          voiceState.phase === 'listening' ||
          (voiceState.phase === 'speaking' && !voiceState.useHalfDuplexGuard)
        ) {
          startVoiceRecognition();
        }
      }
      updateOverlayUI();
      return voiceState.isMicMuted;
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
      voiceState.hasGreetedThisCall = false;
      voiceState.greetingInFlight = false;
      voiceState.isMicMuted = false;
      voiceState.activeSpokenText = '';
      voiceState.echoGuardUntilMs = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.consecutiveStartErrors = 0;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;
      voiceState.userSpeechActive = false;
      voiceState.lastUserSpeechAtMs = 0;
      voiceState.lastPaulineSpeechEndedAtMs = 0;
      voiceState.lastVoiceActivityAtMs = 0;
      voiceState.concurrentSpeechConflicts = 0;
      voiceState.useHalfDuplexGuard = false;
      resetTranscriptBuffer('');
      clearTimers();
      abortPendingTurnRequest();

      preloadEmotionPortraits();
      const startEmotion =
        typeof bridge.getCurrentEmotion === 'function' ? bridge.getCurrentEmotion() : 'neutre';
      voiceState.avatarFailed = false;
      voiceState.avatarErrorReason = null;
      voiceState.videoFailed = false;
      voiceState.videoErrorReason = null;
      voiceState.videoEnabled = isVideoFeatureEnabled();
      voiceState.avatarEnabled = !voiceState.videoEnabled && isAvatarFeatureEnabled();
      applyPortrait(startEmotion);

      if (voiceState.videoEnabled) {
        destroyAvatarView();
        voiceState.avatarMode = 'disabled';
        const activeVideo = ensureEmotionVideoPlayer();
        if (activeVideo) {
          syncEmotionVideo('connecting', startEmotion);
        }
      } else {
        destroyEmotionVideoPlayer();
        voiceState.videoMode = 'disabled';
        const activeAvatar = ensureAvatarView();
        if (activeAvatar) {
          try {
            if (typeof activeAvatar.setEmotion === 'function') {
              activeAvatar.setEmotion(startEmotion);
            }
            if (typeof activeAvatar.setPhase === 'function') {
              activeAvatar.setPhase('connecting');
            }
            if (typeof activeAvatar.start === 'function') {
              activeAvatar.start();
            }
          } catch (err) {
            fallbackToPortraits((err && err.message) || 'avatar_start_error');
          }
        } else {
          syncOverlayAvatarMode();
        }
      }

      dom.overlay.classList.remove('hidden');
      dom.overlay.setAttribute('aria-hidden', 'false');
      document.body.classList.add('voice-mode-open');
      hideVoiceError();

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

      void startInitialCallGreeting(voiceState.sessionId);
      return true;
    }

    function close() {
      voiceState.sessionId += 1;
      voiceState.turnId += 1;
      const wasOpen = voiceState.isOpen;
      voiceState.isOpen = false;
      voiceState.phase = 'inactive';
      voiceState.isSendingTurn = false;
      voiceState.hasGreetedThisCall = false;
      voiceState.greetingInFlight = false;
      voiceState.isMicMuted = false;
      voiceState.activeSpokenText = '';
      voiceState.echoGuardUntilMs = 0;
      voiceState.ignoredInterimEcho = null;
      voiceState.sawUnfinalizedEchoDuringSpeech = false;
      voiceState.consecutiveNoSpeechCount = 0;
      voiceState.lastErrorWasNoSpeech = false;
      voiceState.hadListeningSpeechActivity = false;
      voiceState.userSpeechActive = false;

      clearTimers();
      abortPendingTurnRequest();
      destroyEmotionVideoPlayer();
      voiceState.videoFailed = false;
      voiceState.videoErrorReason = null;
      voiceState.videoEnabled = isVideoFeatureEnabled();
      voiceState.videoMode = 'disabled';
      destroyAvatarView();
      voiceState.avatarFailed = false;
      voiceState.avatarErrorReason = null;
      voiceState.avatarEnabled = !voiceState.videoEnabled && isAvatarFeatureEnabled();
      voiceState.avatarMode = 'disabled';
      if (bridge && typeof bridge.onVoiceRecognitionReset === 'function') {
        bridge.onVoiceRecognitionReset('call_closed');
      }
      stopRecognitionInstance(true);
      resetTranscriptBuffer('');

      if (bridge && typeof bridge.stopSpeaking === 'function') {
        bridge.stopSpeaking();
      }

      if (dom.overlay) {
        dom.overlay.classList.add('hidden');
        dom.overlay.setAttribute('aria-hidden', 'true');
        dom.overlay.dataset.phase = 'inactive';
        dom.overlay.dataset.muted = 'false';
        dom.overlay.dataset.avatarMode = 'disabled';
        dom.overlay.dataset.videoMode = 'disabled';
      }
      if (dom.videoLayer && dom.videoLayer.classList) {
        dom.videoLayer.classList.add('hidden');
      }
      if (dom.avatarMount && dom.avatarMount.classList) {
        dom.avatarMount.classList.add('hidden');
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

      if (!voiceState.hasGreetedThisCall) {
        void startInitialCallGreeting(voiceState.sessionId);
        return;
      }

      voiceState.phase = 'listening';
      resetTranscriptBuffer('');
      updateOverlayUI();
      if (!voiceState.isMicMuted) {
        startVoiceRecognition();
      }
    }

    function interruptPauline(initialSeed = '') {
      if (!voiceState.isOpen) return;
      if (voiceState.phase === 'speaking' || voiceState.phase === 'thinking') {
        handleBargeInSpeech(initialSeed);
      } else if (voiceState.phase === 'listening') {
        const text = commitCurrentSessionBuffer();
        if (text) {
          void dispatchUserTurn(text);
        } else if (!voiceState.isMicMuted && !voiceState.recognition) {
          voiceState.consecutiveNoSpeechCount = 0;
          scheduleRecognitionRestart(0);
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
      if (dom.micToggleBtn) {
        dom.micToggleBtn.addEventListener('click', () => {
          toggleMicMute();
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
      if (bridge && typeof bridge.registerVoiceTelemetryProvider === 'function') {
        bridge.registerVoiceTelemetryProvider(() => ({
          phase: voiceState.phase,
          echoGuardUntilMs: voiceState.echoGuardUntilMs,
          nowMs: Date.now(),
          voiceBuildId: VOICE_MODE_BUILD_ID,
        }));
      }
      cacheDom();
      bindEvents();
    }

    return {
      init,
      open,
      close,
      toggleMicMute,
      interruptPauline,
      dispatchInitiativeTurn,
      retryListening,
      applyPortrait,
      getState: () => ({
        buildId: VOICE_MODE_BUILD_ID,
        isOpen: voiceState.isOpen,
        phase: voiceState.phase,
        sessionId: voiceState.sessionId,
        turnId: voiceState.turnId,
        currentEmotion: voiceState.currentEmotion,
        isSendingTurn: voiceState.isSendingTurn,
        hasGreetedThisCall: voiceState.hasGreetedThisCall,
        isMicMuted: voiceState.isMicMuted,
        userSpeechActive: voiceState.userSpeechActive,
        lastUserSpeechAtMs: voiceState.lastUserSpeechAtMs,
        lastPaulineSpeechEndedAtMs: voiceState.lastPaulineSpeechEndedAtMs,
        lastVoiceActivityAtMs: voiceState.lastVoiceActivityAtMs,
        greetingInFlight: voiceState.greetingInFlight,
        useHalfDuplexGuard: voiceState.useHalfDuplexGuard,
        consecutiveNoSpeechCount: voiceState.consecutiveNoSpeechCount,
        bufferedTranscript: getCombinedTranscript(),
        lastAcceptedResultIsFinal: voiceState.lastAcceptedResultIsFinal,
        lastScheduledSilenceDelayMs: voiceState.lastScheduledSilenceDelayMs,
        lastScheduledResolvedIsFinal: voiceState.lastScheduledResolvedIsFinal,
        lastScheduledSilenceCategory: voiceState.lastScheduledSilenceCategory,
        avatarEnabled: voiceState.avatarEnabled,
        avatarMode: voiceState.avatarMode,
        avatarErrorReason: voiceState.avatarErrorReason,
        videoEnabled: voiceState.videoEnabled,
        videoMode: voiceState.videoMode,
        videoErrorReason: voiceState.videoErrorReason,
      }),
      __testHooks: {
        splitNormalizedWords,
        classifySilenceDelay,
        computeSilenceDelayMs,
        isLikelyAcousticEcho,
        resolveEmotionVisual,
        computeIdleRestartDelayMs,
        dispatchUserTurn,
        dispatchInitiativeTurn,
        handleBargeInSpeech,
        startInitialCallGreeting,
        toggleMicMute,
        isAvatarFeatureEnabled,
        isVideoFeatureEnabled,
        getAvatarAudioSample,
        getEmotionVideoState: () => (emotionVideoPlayer ? emotionVideoPlayer.getState() : null),
        fallbackToPortraits,
        fallbackFromVideoToPortraits,
      },
    };
  }

  window.PaulineVoiceMode = createController();
})();
