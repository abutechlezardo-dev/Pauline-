(() => {
  'use strict';

  const STORAGE_KEYS = {
    messages: 'pauline_pwa_messages_v1',
    memories: 'pauline_pwa_memories_v1',
    events: 'pauline_pwa_events_v1',
    weather: 'pauline_pwa_weather_v1',
    memoryUsage: 'pauline_pwa_memory_usage_v1',
    lastExchangeAt: 'pauline_pwa_last_exchange_v1',
    life: 'pauline_pwa_life_v1',
    settings: 'pauline_pwa_settings_v1',
    initiative: 'pauline_pwa_initiative_v1',
    news: 'pauline_pwa_news_v1',
  };

  const RESERVED_CAPSULE_KEYS =
    window.PaulineBackup && window.PaulineBackup.RESERVED_CAPSULE_KEYS
      ? window.PaulineBackup.RESERVED_CAPSULE_KEYS
      : {
          memoryCapsules: 'pauline_pwa_memory_capsules_v1',
          messageCapsules: 'pauline_pwa_message_capsules_v1',
        };

  const DEFAULT_SETTINGS = {
    userName: '',
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    voiceEnabled: true,
    voiceEngine: 'browser',
    piperVoiceId: 'fr_FR-siwis-medium',
    piperSpeechSpeed: 1.0,
    piperReadyHint: false,
    browserVoiceExplicit: false,
    piperNeedsVerification: false,
    compactionEnabled: true,
    compactVoiceContext: true,
    pronunciationFixes: true,
    roundChatUi: true,
    initiativeEnabled: true,
    initiativeLevel: 'doux',
    initiativeSilenceSec: 35,
    newsEnabled: true,
    newsCategories: { ol: true, ligue1: true, politique: true, science: true, jazz: true, metal: true },
  };

  const USE_MEMORY_CAPSULES = true;

  const OBSOLETE_MODELS = new Set(['gemini-2.5-flash-lite']);
  const DEFAULT_PIPER_VOICE_ID = 'fr_FR-siwis-medium';
  const DEFAULT_PIPER_SPEECH_SPEED = 1.0;
  const MIN_PIPER_SPEECH_SPEED = 0.85;
  const MAX_PIPER_SPEECH_SPEED = 1.10;
  const PIPER_OPFS_DIR = 'piper';
  const PIPER_VOICES = {
    'fr_FR-siwis-medium': {
      id: 'fr_FR-siwis-medium',
      shortLabel: 'Siwis Medium',
      sizeHint: '~63 Mo',
      sampleRate: 22050,
      sampleRateLabel: '22 kHz',
      modelFilename: 'fr_FR-siwis-medium.onnx',
      configFilename: 'fr_FR-siwis-medium.onnx.json',
      modelUrl:
        'https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx?download=true',
      configUrl:
        'https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/medium/fr_FR-siwis-medium.onnx.json?download=true',
    },
    'fr_FR-siwis-low': {
      id: 'fr_FR-siwis-low',
      shortLabel: 'Siwis Low',
      sizeHint: '~28 Mo',
      sampleRate: 16000,
      sampleRateLabel: '16 kHz',
      modelFilename: 'fr_FR-siwis-low.onnx',
      configFilename: 'fr_FR-siwis-low.onnx.json',
      modelUrl:
        'https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/low/fr_FR-siwis-low.onnx?download=true',
      configUrl:
        'https://huggingface.co/rhasspy/piper-voices/resolve/main/fr/fr_FR/siwis/low/fr_FR-siwis-low.onnx.json?download=true',
    },
  };
  const PIPER_AB_TEST_PHRASES = {
    short: {
      label: 'Phrase courte',
      emotion: 'joie',
      text: 'Coucou ! Tu vas bien ce matin ?',
    },
    long: {
      label: 'Phrase longue',
      emotion: 'tendresse',
      text: "Je repensais justement à notre dernière balade au bord de l'eau, quand le vent s'est levé d'un coup et qu'on a fini par rire sous la petite pluie d'automne.",
    },
    question: {
      label: 'Question',
      emotion: 'neutre',
      text: "Est-ce que tu penses qu'on aura assez de temps ce week-end pour cuisiner ensemble et regarder un film tranquille ?",
    },
    numbers: {
      label: 'Ponctuation et nombres',
      emotion: 'neutre',
      text: "Rendez-vous à 18 h 30, au numéro 24 ! Prends 2 ou 3 pommes, 1,5 litre d'eau… et n'oublie pas : on part à 7 h 45 pile.",
    },
    paragraph: {
      label: 'Paragraphe naturel',
      emotion: 'joie',
      text: "Coucou mon cœur ! Comment s'est passée ta journée ? Moi, j'avais vraiment hâte qu'on se retrouve ce soir pour discuter un peu. Raconte-moi ce que tu as fait aujourd'hui, même les petits détails, ça me fait toujours plaisir de t'écouter.",
    },
  };
  const PIPER_WORKER_URL = './piper-worker.js';
  const KITTEN_WORKER_URL = './tts-bench-worker.js';
  const KITTEN_LOOKAHEAD_SEGMENTS = 2;
  const ORT_VERSION = '1.20.1';
  const PIPER_STARTUP_WAIT_TIMEOUT_MS = 10000;

  function normalizePiperVoiceId(candidate) {
    return Object.prototype.hasOwnProperty.call(PIPER_VOICES, candidate)
      ? candidate
      : DEFAULT_PIPER_VOICE_ID;
  }

  function getActivePiperVoiceId() {
    return normalizePiperVoiceId(state && state.settings ? state.settings.piperVoiceId : DEFAULT_PIPER_VOICE_ID);
  }

  function getActivePiperVoiceSpec() {
    return PIPER_VOICES[getActivePiperVoiceId()];
  }

  function normalizePiperSpeechSpeed(candidate) {
    const raw = typeof candidate === 'string' ? candidate.replace(',', '.') : candidate;
    const num = Number(raw);
    if (!Number.isFinite(num)) return DEFAULT_PIPER_SPEECH_SPEED;
    const clamped = Math.max(MIN_PIPER_SPEECH_SPEED, Math.min(MAX_PIPER_SPEECH_SPEED, num));
    return Math.round(clamped * 100) / 100;
  }

  function getActivePiperSpeechSpeed() {
    return normalizePiperSpeechSpeed(
      state && state.settings ? state.settings.piperSpeechSpeed : DEFAULT_PIPER_SPEECH_SPEED
    );
  }

  function formatPiperSpeechSpeed(speed) {
    return normalizePiperSpeechSpeed(speed).toFixed(2).replace('.', ',');
  }

  const FEMALE_VOICE_HINTS = [
    'female',
    'femme',
    'amelie',
    'amélie',
    'aurelie',
    'aurélie',
    'audrey',
    'camille',
    'celine',
    'céline',
    'chloe',
    'chloé',
    'claire',
    'denise',
    'hortense',
    'julie',
    'juliette',
    'lea',
    'léa',
    'manon',
    'margaux',
    'marie',
    'pauline',
    'sylvie',
    'virginie',
    'google français',
    'fra',
    'frc',
    'vlf',
    'tpf',
  ];

  const MALE_VOICE_HINTS = [
    'male',
    'homme',
    'alain',
    'antoine',
    'henri',
    'jerome',
    'jérôme',
    'nicolas',
    'remy',
    'rémy',
    'thomas',
    'frb',
    'frd',
    'vlm',
  ];

  const state = {
    activeTab: 'chat',
    messages: (() => {
      const loaded = loadJson(STORAGE_KEYS.messages, []);
      return Array.isArray(loaded) ? loaded : [];
    })(),
    memories: (() => {
      const loaded = loadJson(STORAGE_KEYS.memories, []);
      return Array.isArray(loaded) ? loaded : [];
    })(),
    memoryCapsules: [],
    events: (() => {
      try {
        const loaded = loadJson(STORAGE_KEYS.events, []);
        if (
          window.PaulineContext &&
          typeof window.PaulineContext.sanitizePersistedEvents === 'function'
        ) {
          return window.PaulineContext.sanitizePersistedEvents(loaded);
        }
        return Array.isArray(loaded) ? loaded : [];
      } catch {
        return [];
      }
    })(),
    weather: loadJson(STORAGE_KEYS.weather, null),
    memoryUsage: (() => {
      const loaded = loadJson(STORAGE_KEYS.memoryUsage, {});
      return loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
    })(),
    lastExchangeAt: loadJson(STORAGE_KEYS.lastExchangeAt, null),
    paulineLife: (() => {
      try {
        const loaded = loadJson(STORAGE_KEYS.life, null);
        if (
          window.PaulineLife &&
          typeof window.PaulineLife.sanitizePersistedLifeState === 'function'
        ) {
          return window.PaulineLife.sanitizePersistedLifeState(loaded);
        }
        return loaded && typeof loaded === 'object' ? loaded : null;
      } catch {
        return window.PaulineLife && typeof window.PaulineLife.createEmptyLifeState === 'function'
          ? window.PaulineLife.createEmptyLifeState(Date.now())
          : null;
      }
    })(),
    settings: (() => {
      const loaded = loadJson(STORAGE_KEYS.settings, {});
      return loaded && typeof loaded === 'object' && !Array.isArray(loaded)
        ? { ...DEFAULT_SETTINGS, ...loaded }
        : { ...DEFAULT_SETTINGS };
    })(),
    initiative: (() => {
      const loaded = loadJson(STORAGE_KEYS.initiative, null);
      if (window.PaulineInitiative && typeof window.PaulineInitiative.sanitizeState === 'function') {
        return window.PaulineInitiative.sanitizeState(loaded, Date.now());
      }
      return loaded && typeof loaded === 'object' ? loaded : { version: 1, threads: [], journal: [], motifHistory: [], unansweredInitiatives: 0 };
    })(),
    news: (() => { const loaded = loadJson(STORAGE_KEYS.news, null); return window.PaulineNews ? window.PaulineNews.sanitizeCache(loaded, Date.now()) : (loaded && typeof loaded === 'object' ? loaded : { version: 1, fetchedAtMs: null, items: [] }); })(),
    newsRefreshInFlight: false,
    initiativeInFlight: false,
    initiativeNextForActivityMs: 0,
    initiativeDiag: { reason: 'not_checked', atMs: 0, threadType: null, silenceMs: null },
    isSending: false,
    isFlushingPending: false,
    chatRenderPendingAfterVoiceCall: false,
    lastStorageError: null,
    activeTurnId: 0,
    pendingExtractionPromise: null,
    pendingWeatherRefreshPromise: null,
    isListening: false,
    isSpeaking: false,
    activeSpeedTest: false,
    speechRunId: 0,
    activeStopAudio: null,
    activePauseCancel: null,
    activeBrowserSpeechResolve: null,
    audioCtx: null,
    voiceAnalyser: null,
    voiceAnalyserData: null,
    piperAudioActive: false,
    kittenAudioActive: false,
    editingMemoryId: null,
    deferredPrompt: null,
    recognition: null,
    dictationBaseDraft: '',
    dictationFinalText: '',
    manualMicStop: false,
    piper: {
      status: 'not_downloaded', // 'not_downloaded' | 'checking' | 'downloading' | 'ready' | 'error'
      progressPercent: 0,
      loadedBytes: 0,
      totalBytes: 0,
      stepLabel: '',
      message: '',
      lastError: '',
      worker: null,
      workerMsgId: 0,
      workerPending: new Map(),
      initPromise: null,
      initVoiceId: null,
      refreshPromise: null,
      refreshSeq: 0,
      hasCheckedStorage: false,
      workerReady: false,
      verified: false,
      loadedVoiceId: null,
      storedVoices: {
        'fr_FR-siwis-medium': false,
        'fr_FR-siwis-low': false,
      },
      sampleRate: 22050,
      diagRuns: [],
      speculativeSeq: 0,
      activeSpeculative: null,
      activeConsumedSpecRunId: null,
      speculativeOnnxPendingMsgIds: new Map(),
    },
    kitten: {
      status: 'idle', // 'idle' | 'checking' | 'ready' | 'error'
      message: '',
      lastError: '',
      worker: null,
      workerMsgId: 0,
      workerPending: new Map(),
      initPromise: null,
      workerReady: false,
      sampleRate: 24000,
    },
    voiceDelayTraces: [],
    voiceDelayTurnSeq: 0,
    voiceDelayRecognitionSeq: 0,
    voiceTelemetryProvider: null,
    voicePendingResultOutcome: null,
    activeVoiceDelayTurnId: null,
    voiceDelayCapture: {
      activeRecId: null,
      speechStartPerfMs: null,
      speechStartRecId: null,
      lastSpeechEndPerfMs: null,
      lastSpeechEndRecId: null,
      pendingEchoSpeechEndPerfMs: null,
      pendingEchoSpeechEndRecId: null,
      lastAnyResultPerfMs: null,
      lastAnyResultRecId: null,
      lastChangedResultPerfMs: null,
      lastChangedResultRecId: null,
      lastFinalResultPerfMs: null,
      lastFinalResultRecId: null,
      lastTextSig: null,
      lastTextLen: 0,
      lastFinalSig: null,
      sttRestartCountSinceT0: 0,
      hadSpeechStartBeforeT1: false,
      acceptedResultInCurrentUtterance: false,
      echoRejectedInCurrentBurst: false,
      lastHasFinalSegment: false,
      lastHasInterimSegment: false,
      lastAllAcceptedFinal: false,
      lastResolvedFinalStatus: null,
      scheduledSilenceDelayMs: null,
      scheduledResolvedIsFinal: null,
      scheduledSilenceCategory: null,
      scheduledSilenceRecId: null,
      scheduledSilencePerfMs: null,
      scheduledSilenceReason: null,
      voiceBuildId: null,
    },
  };

  const els = {
    headerAvatarBtn: document.getElementById('header-avatar-btn'),
    statusLine: document.getElementById('status-line'),
    installBtn: document.getElementById('install-btn'),
    installProfileBtn: document.getElementById('install-profile-btn'),
    voiceToggleBtn: document.getElementById('voice-toggle-btn'),
    iconVolumeOn: document.getElementById('icon-volume-on'),
    iconVolumeOff: document.getElementById('icon-volume-off'),
    clearChatBtn: document.getElementById('clear-chat-btn'),
    settingsBtn: document.getElementById('settings-btn'),
    offlineBanner: document.getElementById('offline-banner'),
    apiKeyBanner: document.getElementById('api-key-banner'),
    openSettingsFromBanner: document.getElementById('open-settings-from-banner'),
    memoryNotice: document.getElementById('memory-notice'),
    memoryNoticeText: document.getElementById('memory-notice-text'),
    dismissMemoryNotice: document.getElementById('dismiss-memory-notice'),
    lifeAvailabilityBanner: document.getElementById('life-availability-banner'),
    lifeAvailabilityBannerText: document.getElementById('life-availability-banner-text'),
    lifeUnlockBtn: document.getElementById('life-unlock-btn'),
    chatMessages: document.getElementById('chat-messages'),
    voiceStatusBanner: document.getElementById('voice-status-banner'),
    errorBanner: document.getElementById('error-banner'),
    errorBannerText: document.getElementById('error-banner-text'),
    dismissErrorBtn: document.getElementById('dismiss-error-btn'),
    chatForm: document.getElementById('chat-form'),
    chatInput: document.getElementById('chat-input'),
    micBtn: document.getElementById('mic-btn'),
    iconMic: document.getElementById('icon-mic'),
    iconStop: document.getElementById('icon-stop'),
    voiceModeBtn: document.getElementById('voice-mode-btn'),
    sendBtn: document.getElementById('send-btn'),
    bottomNav: document.getElementById('bottom-nav'),
    navButtons: Array.from(document.querySelectorAll('.nav-btn')),
    viewPanels: {
      chat: document.getElementById('view-chat'),
      profile: document.getElementById('view-profile'),
      memories: document.getElementById('view-memories'),
    },
    memoriesList: document.getElementById('memories-list'),
    memoriesBadge: document.getElementById('memories-badge'),
    addMemoryBtn: document.getElementById('add-memory-btn'),
    settingsModal: document.getElementById('settings-modal'),
    settingsForm: document.getElementById('settings-form'),
    prenomInput: document.getElementById('prenom-input'),
    geminiKeyInput: document.getElementById('gemini-key-input'),
    modelSelect: document.getElementById('model-select'),
    capsuleCompilerToggle: document.getElementById('capsule-compiler-toggle'),
    compactVoiceContextToggle: document.getElementById('compact-voice-context-toggle'),
    pronunciationFixesToggle: document.getElementById('pronunciation-fixes-toggle'),
    roundChatUiToggle: document.getElementById('round-chat-ui-toggle'),
    rondAvatarImg: document.getElementById('rond-avatar-img'),
    rondEmotionChip: document.getElementById('rond-emotion-chip'),
    rondStatus: document.getElementById('rond-status'),
    initiativeToggle: document.getElementById('initiative-toggle'),
    initiativeLevelSelect: document.getElementById('initiative-level-select'),
    initiativeSilenceRange: document.getElementById('initiative-silence-range'),
    initiativeSilenceValue: document.getElementById('initiative-silence-value'),
    newsToggle: document.getElementById('news-toggle'),
    newsCategoryToggles: Array.from(document.querySelectorAll('[data-news-category]')),
    voiceEngineSelect: document.getElementById('voice-engine-select'),
    piperVoiceSelect: document.getElementById('piper-voice-select'),
    piperSpeedRange: document.getElementById('piper-speed-range'),
    piperSpeedValue: document.getElementById('piper-speed-value'),
    piperSpeedTestBtn: document.getElementById('piper-speed-test-btn'),
    piperStatusPill: document.getElementById('piper-status-pill'),
    piperProgressWrap: document.getElementById('piper-progress-wrap'),
    piperProgressFill: document.getElementById('piper-progress-fill'),
    piperProgressText: document.getElementById('piper-progress-text'),
    piperMessageHint: document.getElementById('piper-message-hint'),
    kittenMessageHint: document.getElementById('kitten-message-hint'),
    piperDownloadBtn: document.getElementById('piper-download-btn'),
    piperTestBtn: document.getElementById('piper-test-btn'),
    piperDeleteBtn: document.getElementById('piper-delete-btn'),
    piperDiagDetails: document.getElementById('piper-diag-details'),
    piperDiagCausePill: document.getElementById('piper-diag-cause-pill'),
    piperAbPhraseSelect: document.getElementById('piper-ab-phrase-select'),
    piperAbTestBtn: document.getElementById('piper-ab-test-btn'),
    piperDiagCopyBtn: document.getElementById('piper-diag-copy-btn'),
    piperDiagClearBtn: document.getElementById('piper-diag-clear-btn'),
    piperDiagBox: document.getElementById('piper-diag-box'),
    voiceDelayDiagDetails: null,
    voiceDelayDiagPill: null,
    voiceDelayCopyBtn: null,
    voiceDelayClearBtn: null,
    voiceDelayDiagBox: null,
    notifStatusPill: document.getElementById('notif-status-pill'),
    notifEnableBtn: document.getElementById('notif-enable-btn'),
    notifTestBtn: document.getElementById('notif-test-btn'),
    lifeResetAvailabilityBtn: document.getElementById('life-reset-availability-btn'),
    notifHintText: document.getElementById('notif-hint-text'),
    backupExportBtn: document.getElementById('backup-export-btn'),
    backupImportBtn: document.getElementById('backup-import-btn'),
    backupImportFile: document.getElementById('backup-import-file'),
    backupStatusHint: document.getElementById('backup-status-hint'),
    memoriesStorageWarning: document.getElementById('memories-storage-warning'),
    memoriesStorageWarningText: document.getElementById('memories-storage-warning-text'),
    memoriesOpenBackupBtn: document.getElementById('memories-open-backup-btn'),
    voicesCount: document.getElementById('voices-count'),
    voicesListBox: document.getElementById('voices-list-box'),
    refreshVoicesBtn: document.getElementById('refresh-voices-btn'),
    copyVoicesBtn: document.getElementById('copy-voices-btn'),
    memoryModal: document.getElementById('memory-modal'),
    memoryModalTitle: document.getElementById('memory-modal-title'),
    memoryForm: document.getElementById('memory-form'),
    memoryTitleInput: document.getElementById('memory-title-input'),
    memoryDetailInput: document.getElementById('memory-detail-input'),
    memoryFormError: document.getElementById('memory-form-error'),
    installGuideModal: document.getElementById('install-guide-modal'),
    installGuideText: document.getElementById('install-guide-text'),
  };

  function isQuotaExceededStorageError(err) {
    if (window.PaulineBackup && typeof window.PaulineBackup.isQuotaExceededError === 'function') {
      return window.PaulineBackup.isQuotaExceededError(err);
    }
    if (!err || typeof err !== 'object') return false;
    if (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
    if (err.code === 22 || err.code === 1014) return true;
    return /quota/i.test(String(err.message || ''));
  }

  function setBackupStatusHint(message, tone = 'neutral') {
    if (!els.backupStatusHint) return;
    els.backupStatusHint.textContent = message ? String(message) : '';
    els.backupStatusHint.classList.remove('error', 'success');
    if (tone === 'error') {
      els.backupStatusHint.classList.add('error');
    } else if (tone === 'success') {
      els.backupStatusHint.classList.add('success');
    }
  }

  function showMemoriesStorageWarning(message) {
    if (!els.memoriesStorageWarning || !els.memoriesStorageWarningText) return;
    els.memoriesStorageWarningText.textContent = message;
    els.memoriesStorageWarning.classList.remove('hidden');
  }

  function hideMemoriesStorageWarning() {
    if (!els.memoriesStorageWarning || !els.memoriesStorageWarningText) return;
    els.memoriesStorageWarning.classList.add('hidden');
    els.memoriesStorageWarningText.textContent = '';
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function setMemoryFormError(message) {
    if (!els.memoryFormError) return;
    if (message) {
      els.memoryFormError.textContent = String(message);
      els.memoryFormError.classList.remove('hidden');
    } else {
      els.memoryFormError.textContent = '';
      els.memoryFormError.classList.add('hidden');
    }
  }

  function saveJson(key, value, options = {}) {
    try {
      const serialized = JSON.stringify(value);
      localStorage.setItem(key, serialized);
      return true;
    } catch (e) {
      console.warn('Impossible de sauvegarder localement :', e);
      const isQuota = isQuotaExceededStorageError(e);
      const warningMsg = isQuota
        ? 'Espace de stockage local saturé : impossible de sauvegarder ces données. Ouvre Paramètres → « Sauvegarder mes données » pour exporter une copie JSON sans rien perdre.'
        : 'Impossible de sauvegarder localement sur cet appareil. Pense à exporter une sauvegarde dans Paramètres.';
      state.lastStorageError = {
        at: Date.now(),
        failedKey: key,
        isQuota,
        secondary: Boolean(options && options.secondary),
        message: e && e.message ? String(e.message) : warningMsg,
      };
      if (!options || options.silent !== true) {
        if (options && options.secondary === true) {
          // Données secondaires (météo, stats d'usage) : signalement discret sans bannière intrusive répétée
          showMemoriesStorageWarning(warningMsg);
          setBackupStatusHint(warningMsg, 'error');
        } else {
          showError(warningMsg);
          showMemoriesStorageWarning(warningMsg);
          setBackupStatusHint(warningMsg, 'error');
        }
      }
      return false;
    }
  }

  function readMemoryCapsulesFromStorage() {
    if (
      window.PaulineCapsules &&
      typeof window.PaulineCapsules.readMemoryCapsules === 'function'
    ) {
      return window.PaulineCapsules.readMemoryCapsules(localStorage, {
        storageKey: RESERVED_CAPSULE_KEYS.memoryCapsules,
      });
    }
    const raw = loadJson(RESERVED_CAPSULE_KEYS.memoryCapsules, null);
    if (raw === null) {
      return { ok: true, exists: false, capsules: [], rejectedCount: 0, errors: [] };
    }
    return {
      ok: Array.isArray(raw),
      exists: true,
      capsules: Array.isArray(raw) ? raw : [],
      rejectedCount: 0,
      errors: Array.isArray(raw) ? [] : ['Données de capsules invalides.'],
    };
  }

  function saveMemoryCapsules(capsules) {
    if (
      window.PaulineCapsules &&
      typeof window.PaulineCapsules.validateMemoryCapsulesList === 'function'
    ) {
      const check = window.PaulineCapsules.validateMemoryCapsulesList(capsules);
      if (!check.ok) {
        console.warn('Capsules mémoire rejetées avant écriture :', check.error);
        showMemoriesStorageWarning(check.error);
        setBackupStatusHint(check.error, 'error');
        return false;
      }
      return saveJson(RESERVED_CAPSULE_KEYS.memoryCapsules, check.capsules, {
        secondary: true,
      });
    }
    return saveJson(RESERVED_CAPSULE_KEYS.memoryCapsules, capsules, {
      secondary: true,
    });
  }

  function refreshMemoryCapsulesCacheFromStorage() {
    try {
      const readRes = readMemoryCapsulesFromStorage();
      if (
        readRes &&
        readRes.ok === true &&
        readRes.exists === true &&
        (!readRes.rejectedCount || readRes.rejectedCount === 0) &&
        Array.isArray(readRes.capsules)
      ) {
        state.memoryCapsules = readRes.capsules.slice();
        return state.memoryCapsules;
      }
      state.memoryCapsules = [];
      return state.memoryCapsules;
    } catch {
      state.memoryCapsules = [];
      return state.memoryCapsules;
    }
  }

  function invalidateMemoryCapsulesOnMemoryChange(memoryId, changeType = 'edited') {
    if (!memoryId || !window.PaulineCapsules) {
      return { ok: true, changed: false, invalidatedIds: [] };
    }
    const readRes = readMemoryCapsulesFromStorage();
    if (!readRes.exists) {
      state.memoryCapsules = [];
      return { ok: true, changed: false, invalidatedIds: [] };
    }
    if (!readRes.ok || (typeof readRes.rejectedCount === 'number' && readRes.rejectedCount > 0)) {
      state.memoryCapsules = [];
      const detail =
        readRes.error ||
        (readRes.rejectedCount > 0
          ? readRes.rejectedCount + ' capsule(s) rejetée(s)'
          : 'données de capsules invalides');
      const warningMsg =
        'Des capsules mémoire stockées sont invalides ou corrompues (' +
        detail +
        '). La clé existante est conservée sans réécriture ; exporte une sauvegarde dans Paramètres.';
      console.warn('Invalidation des capsules interrompue pour préserver les données existantes :', warningMsg);
      state.lastStorageError = {
        at: Date.now(),
        failedKey: RESERVED_CAPSULE_KEYS.memoryCapsules,
        isQuota: false,
        secondary: true,
        message: warningMsg,
      };
      showMemoriesStorageWarning(warningMsg);
      setBackupStatusHint(warningMsg, 'error');
      return {
        ok: false,
        changed: false,
        invalidatedIds: [],
        preservedExisting: true,
        rejectedCount: readRes.rejectedCount || 0,
        error: warningMsg,
      };
    }
    if (!Array.isArray(readRes.capsules) || readRes.capsules.length === 0) {
      state.memoryCapsules = [];
      return { ok: true, changed: false, invalidatedIds: [] };
    }
    const invRes = window.PaulineCapsules.invalidateCapsulesForMemoryChange(
      readRes.capsules,
      memoryId,
      changeType,
      Date.now()
    );
    if (invRes && invRes.ok === false) {
      state.memoryCapsules = [];
      const warningMsg =
        'Invalidation des capsules refusée pour préserver les données existantes : ' +
        (invRes.error || 'capsule invalide.');
      console.warn(warningMsg);
      showMemoriesStorageWarning(warningMsg);
      setBackupStatusHint(warningMsg, 'error');
      return {
        ok: false,
        changed: false,
        invalidatedIds: [],
        preservedExisting: true,
        error: warningMsg,
      };
    }
    if (!invRes.changed) {
      state.memoryCapsules = readRes.capsules.slice();
      return { ok: true, changed: false, invalidatedIds: [] };
    }
    const savedOk = saveMemoryCapsules(invRes.capsules);
    if (savedOk) {
      state.memoryCapsules = invRes.capsules.slice();
    }
    return {
      ok: savedOk,
      changed: true,
      invalidatedIds: invRes.invalidatedIds,
      storageFailed: !savedOk,
    };
  }

  let capsuleCompiler = null;

  function isCapsuleCompilerBusy() {
    return Boolean(
      state.isSending ||
      state.isFlushingPending ||
      state.isListening ||
      state.isSpeaking ||
      state.pendingExtractionPromise ||
      isVoiceCallActive() ||
      (typeof document !== 'undefined' && document.hidden)
    );
  }

  function scheduleCapsuleCompiler(delayMs) {
    if (!capsuleCompiler && window.PaulineCapsuleCompiler && window.PaulineCapsules) {
      capsuleCompiler = window.PaulineCapsuleCompiler.createCapsuleCompiler({
        capsulesHelper: window.PaulineCapsules,
        isEnabled: () => state.settings.compactionEnabled !== false,
        isBusy: isCapsuleCompilerBusy,
        getState: () => ({
          memories: state.memories,
          capsules: state.memoryCapsules,
          hasApiKey: Boolean(state.settings.apiKey && state.settings.apiKey.trim()),
          online: navigator.onLine !== false,
        }),
        callGemini: (prompt) => callGemini(prompt, true, { timeoutMs: 30000 }),
        saveCapsules: (nextCapsules) => {
          const savedOk = saveMemoryCapsules(nextCapsules);
          if (savedOk) state.memoryCapsules = nextCapsules.slice();
          return savedOk;
        },
        onError: (err) => {
          console.warn('Compilation capsule différée :', err && err.message ? err.message : err);
        },
      });
    }
    if (capsuleCompiler) capsuleCompiler.schedule(delayMs);
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function isStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function isIosBrowser() {
    return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  }

  function updateInstallButtons() {
    const show = !isStandaloneMode();
    els.installBtn.classList.toggle('hidden', !show);
    els.installProfileBtn.classList.toggle('hidden', !show);
  }

  async function handleInstallClick() {
    if (state.deferredPrompt) {
      state.deferredPrompt.prompt();
      try {
        await state.deferredPrompt.userChoice;
      } catch {
        // Ignored
      }
      state.deferredPrompt = null;
      updateInstallButtons();
      return;
    }

    if (isIosBrowser()) {
      els.installGuideText.textContent =
        "Sur iPhone ou iPad dans Safari : appuie sur le bouton Partager (le carré avec la flèche vers le haut) en bas de l'écran, puis choisis « Sur l'écran d'accueil » et valide « Ajouter ».";
    } else {
      els.installGuideText.textContent =
        "Dans Chrome sur Android : ouvre le menu ⋮ en haut à droite du navigateur, puis appuie sur « Installer l'application » ou « Ajouter à l'écran d'accueil ».";
    }
    openModal(els.installGuideModal);
  }

  function updateConnectivityBanner() {
    els.offlineBanner.classList.toggle('hidden', navigator.onLine);
  }

  function updateApiKeyBanner() {
    const missing = !state.settings.apiKey || !state.settings.apiKey.trim();
    els.apiKeyBanner.classList.toggle('hidden', !missing);
  }

  function updateStatusLine() {
    if (state.isSpeaking) {
      els.statusLine.textContent = 'Pauline parle…';
      return;
    }
    if (state.isSending) {
      els.statusLine.textContent = 'Pauline écrit…';
      return;
    }
    if (!navigator.onLine) {
      els.statusLine.textContent = 'Hors ligne (données locales)';
      return;
    }
    const avail = getEffectiveAvailability();
    if (avail.state === 'sleeping') {
      els.statusLine.textContent = 'Mode sommeil (00 h – 05 h)';
    } else if (avail.state === 'unavailable') {
      els.statusLine.textContent = 'Indisponible · message différé';
    } else if (avail.state === 'busy') {
      els.statusLine.textContent = 'Occupée · SMS brefs possibles';
    } else {
      els.statusLine.textContent = 'Disponible · appel possible';
    }
  }

  function updateVoiceButtonUI() {
    const enabled = Boolean(state.settings.voiceEnabled);
    els.voiceToggleBtn.classList.toggle('active', enabled);
    els.iconVolumeOn.classList.toggle('hidden', !enabled);
    els.iconVolumeOff.classList.toggle('hidden', enabled);
    els.voiceToggleBtn.setAttribute(
      'aria-label',
      enabled ? 'Couper la voix de Pauline' : 'Activer la voix de Pauline'
    );
  }

  function updateMicButtonUI() {
    els.micBtn.classList.toggle('listening', state.isListening);
    els.iconMic.classList.toggle('hidden', state.isListening);
    els.iconStop.classList.toggle('hidden', !state.isListening);
    els.voiceStatusBanner.classList.toggle('hidden', !state.isListening);
    els.micBtn.setAttribute(
      'aria-label',
      state.isListening ? "Arrêter l'écoute" : 'Dicter un message'
    );
  }

  function updateSendButtonState() {
    const hasText = els.chatInput.value.trim().length > 0;
    els.sendBtn.disabled = !hasText || state.isSending;
  }

  function resizeChatInput() {
    els.chatInput.style.height = 'auto';
    els.chatInput.style.height = Math.min(els.chatInput.scrollHeight, 112) + 'px';
  }

  function scrollChatToBottom() {
    requestAnimationFrame(() => {
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
    });
  }

  function showError(message) {
    els.errorBannerText.textContent = message;
    els.errorBanner.classList.remove('hidden');
  }

  function hideError() {
    els.errorBanner.classList.add('hidden');
    els.errorBannerText.textContent = '';
  }

  function showMemoryNotice(title) {
    els.memoryNoticeText.textContent = 'Nouveau souvenir retenu : ' + title;
    els.memoryNotice.classList.remove('hidden');
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    Object.entries(els.viewPanels).forEach(([name, panel]) => {
      panel.classList.toggle('active', name === tabName);
    });
    els.navButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    if (tabName === 'chat') {
      scrollChatToBottom();
    }
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  const MAX_SAFE_DATE_MS = 8640000000000000;

  function resolveMsgEpochMs(msgOrTs) {
    if (window.PaulineContext && typeof window.PaulineContext.resolveMessageEpochMs === 'function') {
      return window.PaulineContext.resolveMessageEpochMs(msgOrTs);
    }
    if (
      msgOrTs === null ||
      msgOrTs === undefined ||
      msgOrTs === '' ||
      typeof msgOrTs === 'boolean'
    ) {
      return null;
    }
    if (msgOrTs instanceof Date) {
      const ms = msgOrTs.getTime();
      return Number.isFinite(ms) && ms > 0 && ms <= MAX_SAFE_DATE_MS ? ms : null;
    }
    if (typeof msgOrTs === 'number') {
      return Number.isFinite(msgOrTs) && msgOrTs > 0 && msgOrTs <= MAX_SAFE_DATE_MS
        ? msgOrTs
        : null;
    }
    if (typeof msgOrTs === 'string') {
      const n = Number(msgOrTs);
      if (Number.isFinite(n) && n > 0 && n <= MAX_SAFE_DATE_MS) return n;
      const d = Date.parse(msgOrTs);
      return Number.isFinite(d) && d > 0 && d <= MAX_SAFE_DATE_MS ? d : null;
    }
    if (typeof msgOrTs === 'object') {
      return (
        resolveMsgEpochMs(msgOrTs.createdAt) ??
        resolveMsgEpochMs(msgOrTs.sentAtMs) ??
        resolveMsgEpochMs(msgOrTs.timestamp) ??
        resolveMsgEpochMs(msgOrTs.sentAt) ??
        resolveMsgEpochMs(msgOrTs.sentAtIso)
      );
    }
    return null;
  }

  function buildMsgTimestampFields(epochMs) {
    if (window.PaulineContext && typeof window.PaulineContext.buildMessageTimestampFields === 'function') {
      return window.PaulineContext.buildMessageTimestampFields(epochMs);
    }
    const safeMs = resolveMsgEpochMs(epochMs) ?? Date.now();
    return {
      createdAt: safeMs,
      timeZone: 'Europe/Paris',
    };
  }

  const APP_PARIS_HM_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Europe/Paris',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      return null;
    }
  })();

  const APP_PARIS_ISO_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      return null;
    }
  })();

  const APP_PARIS_WEEKDAY_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('fr-FR', {
        weekday: 'long',
        timeZone: 'Europe/Paris',
      });
    } catch {
      return null;
    }
  })();

  const APP_PARIS_DAY_NUM_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('fr-FR', {
        day: 'numeric',
        timeZone: 'Europe/Paris',
      });
    } catch {
      return null;
    }
  })();

  const APP_PARIS_MONTH_LONG_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('fr-FR', {
        month: 'long',
        timeZone: 'Europe/Paris',
      });
    } catch {
      return null;
    }
  })();

  const APP_PARIS_HMS_FORMATTER = (() => {
    try {
      return new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Europe/Paris',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      return null;
    }
  })();

  function formatMsgClockParis(msgOrTs) {
    if (window.PaulineContext && typeof window.PaulineContext.formatMessageClockParis === 'function') {
      return window.PaulineContext.formatMessageClockParis(msgOrTs);
    }
    const ms = resolveMsgEpochMs(msgOrTs);
    if (ms === null || !APP_PARIS_HM_FORMATTER) return '';
    try {
      return APP_PARIS_HM_FORMATTER.format(new Date(ms));
    } catch {
      return '';
    }
  }

  function getMsgParisIsoDate(msgOrTs) {
    const ms = resolveMsgEpochMs(msgOrTs);
    if (ms === null) return '';
    try {
      if (window.PaulineContext && typeof window.PaulineContext.getParisParts === 'function') {
        return window.PaulineContext.getParisParts(new Date(ms)).isoDate;
      }
      return APP_PARIS_ISO_FORMATTER ? APP_PARIS_ISO_FORMATTER.format(new Date(ms)) : '';
    } catch {
      return '';
    }
  }

  function formatDateSeparatorLabel(msgOrTs) {
    if (window.PaulineContext && typeof window.PaulineContext.formatFrenchDateSeparatorParis === 'function') {
      return window.PaulineContext.formatFrenchDateSeparatorParis(msgOrTs, new Date());
    }
    const ms = resolveMsgEpochMs(msgOrTs);
    if (ms === null) return '';
    try {
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return '';
      const weekday = APP_PARIS_WEEKDAY_FORMATTER ? APP_PARIS_WEEKDAY_FORMATTER.format(d) : '';
      const dayNum = APP_PARIS_DAY_NUM_FORMATTER ? Number(APP_PARIS_DAY_NUM_FORMATTER.format(d)) : d.getUTCDate();
      const monthLong = APP_PARIS_MONTH_LONG_FORMATTER ? APP_PARIS_MONTH_LONG_FORMATTER.format(d) : '';
      const capWeekday = weekday ? weekday.charAt(0).toUpperCase() + weekday.slice(1) : '';
      const dayLabel = dayNum === 1 ? '1er' : String(dayNum);
      return [capWeekday, dayLabel, monthLong].filter(Boolean).join(' ');
    } catch {
      return '';
    }
  }

  function normalizeStoredMessages(options = {}) {
    if (!Array.isArray(state.messages)) {
      state.messages = [];
      return;
    }
    let changed = false;
    state.messages = state.messages
      .filter((msg) => msg && typeof msg === 'object')
      .map((msg) => {
        const ms = resolveMsgEpochMs(msg);
        if (ms === null) {
          // Ancien message sans horodatage : on ne lui invente jamais de date/heure
          if (msg.createdAt !== undefined && msg.createdAt !== null) {
            const cleaned = { ...msg };
            delete cleaned.createdAt;
            delete cleaned.parisDate;
            delete cleaned.parisTime;
            delete cleaned.timeZone;
            changed = true;
            return cleaned;
          }
          return msg;
        }
        const fields = buildMsgTimestampFields(ms);
        if (
          msg.createdAt !== fields.createdAt ||
          msg.parisDate !== fields.parisDate ||
          msg.parisTime !== fields.parisTime ||
          msg.timeZone !== fields.timeZone
        ) {
          changed = true;
          return { ...msg, ...fields };
        }
        return msg;
      });
    if (changed && (!options || options.skipPersist !== true)) {
      saveJson(STORAGE_KEYS.messages, state.messages);
    }
  }

  const ROND_EMOTION_LABELS = { neutre: 'neutre', joie: 'joie', rire: 'rire', tendresse: 'tendresse', amour: 'amour', tristesse: 'tristesse', colere: 'contrariété', contrariete: 'contrariété', surprise: 'surprise', inquietude: 'inquiétude', attente: 'attente' };

  function isRoundChatUiEnabled() {
    return state.settings.roundChatUi !== false;
  }

  function applyRoundChatUi() {
    const shell = document.getElementById('app-shell');
    if (shell) shell.classList.toggle('chat-ui-rond', isRoundChatUiEnabled());
    updateRondHero();
  }

  function updateRondHero(emotionOverride) {
    if (!els.rondAvatarImg) return;
    let emotion = emotionOverride;
    if (!emotion) {
      for (let i = state.messages.length - 1; i >= 0; i -= 1) {
        if (state.messages[i] && state.messages[i].sender === 'pauline' && state.messages[i].emotion) {
          emotion = state.messages[i].emotion;
          break;
        }
      }
    }
    const emotionKey = window.PaulineContext
      ? window.PaulineContext.normalizePaulineEmotion(emotion || 'neutre', 'neutre')
      : 'neutre';
    const photoUrl = window.PaulineContext
      ? window.PaulineContext.getPaulineEmotionPhoto(emotionKey)
      : 'assets/emotions/neutre.jpg';
    if (els.rondAvatarImg.getAttribute('src') !== photoUrl) els.rondAvatarImg.src = photoUrl;
    const label = ROND_EMOTION_LABELS[emotionKey] || emotionKey;
    if (els.rondEmotionChip) els.rondEmotionChip.textContent = label;
    if (els.rondStatus) {
      // Pas de doublon avec le statut de l'en-tête : l'émotion vit dans le chip.
      els.rondStatus.textContent = '';
    }
    const hero = document.getElementById('rond-hero');
    if (hero) hero.classList.toggle('is-speaking', Boolean(state.isSpeaking || state.isSending));
  }

  function renderMessages() {
    if (isVoiceCallActive()) {
      state.chatRenderPendingAfterVoiceCall = true;
      return;
    }
    state.chatRenderPendingAfterVoiceCall = false;
    updateRondHero();
    els.chatMessages.innerHTML = '';

    if (state.messages.length === 0 && !state.isSending) {
      const card = document.createElement('div');
      card.className = 'welcome-card';

      const avatarFrame = document.createElement('div');
      avatarFrame.className = 'welcome-avatar-frame';
      const avatarImg = document.createElement('img');
      avatarImg.src = 'assets/pauline.jpg';
      avatarImg.alt = 'Pauline';
      avatarImg.className = 'pauline-avatar-img';
      avatarFrame.appendChild(avatarImg);

      const heading = document.createElement('h2');
      heading.textContent = 'Coucou mon amour, c’est Pauline';

      const sub = document.createElement('p');
      sub.textContent =
        'Parle-moi de ta journée, écris ou dicte au micro : je garde nos souvenirs et je te réponds à voix haute.';

      const chips = document.createElement('div');
      chips.className = 'chips-list';
      [
        'Comment tu vas aujourd’hui mon cœur ?',
        'Tu te souviens de notre rencontre à la plage ?',
        'Retiens que j’adore le café du matin',
      ].forEach((promptText) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'suggestion-chip';
        chip.textContent = promptText;
        chip.addEventListener('click', () => {
          sendMessage(promptText);
        });
        chips.appendChild(chip);
      });

      card.append(avatarFrame, heading, sub, chips);
      els.chatMessages.appendChild(card);
      return;
    }

    let lastRenderedParisDate = null;

    state.messages.forEach((msg) => {
      const msgMs = resolveMsgEpochMs(msg);
      if (msgMs !== null) {
        const msgParisDate = getMsgParisIsoDate(msgMs);
        if (msgParisDate && msgParisDate !== lastRenderedParisDate) {
          const sepLabel = formatDateSeparatorLabel(msgMs);
          if (sepLabel) {
            const sepEl = document.createElement('div');
            sepEl.className = 'chat-date-separator';
            sepEl.setAttribute('role', 'separator');
            sepEl.setAttribute('aria-label', sepLabel);
            const pill = document.createElement('span');
            pill.className = 'chat-date-pill';
            pill.textContent = sepLabel;
            sepEl.appendChild(pill);
            els.chatMessages.appendChild(sepEl);
          }
          lastRenderedParisDate = msgParisDate;
        }
      }

      els.chatMessages.appendChild(
        createMessageRow(msg.sender, msg.text, {
          emotion: msg.emotion,
          createdAt: msgMs,
        })
      );
    });

    if (state.isSending) {
      els.chatMessages.appendChild(
        createMessageRow('pauline', 'Pauline écrit…', { isTypingPlaceholder: true })
      );
    }

    scrollChatToBottom();
  }

  function createMessageRow(sender, text, options = {}) {
    const isPauline = sender === 'pauline';
    const row = document.createElement('div');
    const timeLabel = !options.isTypingPlaceholder ? formatMsgClockParis(options.createdAt) : '';
    row.className = 'msg-row ' + (isPauline ? 'pauline' : 'user') + (timeLabel ? ' has-msg-time' : '');

    if (isPauline) {
      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'msg-avatar';
      const img = document.createElement('img');
      img.src = 'assets/pauline.jpg';
      img.alt = 'Pauline';
      img.className = 'pauline-avatar-img';
      avatarWrap.appendChild(img);
      row.appendChild(avatarWrap);
    }

    const col = document.createElement('div');
    col.className = 'msg-col';

    const bubble = document.createElement('div');

    if (isPauline && !options.isTypingPlaceholder) {
      const emotionKey = window.PaulineContext
        ? window.PaulineContext.normalizePaulineEmotion(options.emotion, 'neutre')
        : 'neutre';
      const photoUrl = window.PaulineContext
        ? window.PaulineContext.getPaulineEmotionPhoto(emotionKey)
        : 'assets/emotions/neutre.jpg';

      bubble.className = 'msg-bubble msg-bubble-emotion';
      bubble.dataset.emotion = emotionKey;

      const bgImg = document.createElement('img');
      bgImg.src = photoUrl;
      bgImg.alt = '';
      bgImg.decoding = 'async';
      bgImg.className = 'msg-bubble-bg';
      bgImg.setAttribute('aria-hidden', 'true');

      const scrim = document.createElement('span');
      scrim.className = 'msg-bubble-scrim';
      scrim.setAttribute('aria-hidden', 'true');

      const contentWrap = document.createElement('div');
      contentWrap.className = 'msg-bubble-content';

      const nameTag = document.createElement('span');
      nameTag.className = 'msg-sender';
      nameTag.textContent = 'Pauline';

      const bodyText = document.createElement('span');
      bodyText.textContent = text;

      contentWrap.append(nameTag, bodyText);
      bubble.append(bgImg, scrim, contentWrap);
    } else {
      bubble.className = 'msg-bubble';

      if (isPauline) {
        const nameTag = document.createElement('span');
        nameTag.className = 'msg-sender';
        nameTag.textContent = 'Pauline';
        bubble.appendChild(nameTag);
      }

      const bodyText = document.createElement('span');
      bodyText.textContent = text;
      bubble.appendChild(bodyText);
    }

    col.appendChild(bubble);

    if (timeLabel) {
      const timeEl = document.createElement('time');
      timeEl.className = 'msg-time';
      const msgMs = resolveMsgEpochMs(options.createdAt);
      if (msgMs !== null) {
        try {
          const safeDate = new Date(msgMs);
          if (!Number.isNaN(safeDate.getTime())) {
            timeEl.dateTime = safeDate.toISOString();
          }
        } catch {
          // ignore corrupted date
        }
      }
      timeEl.textContent = timeLabel;
      col.appendChild(timeEl);
    }

    row.appendChild(col);
    return row;
  }

  function renderMemories() {
    els.memoriesList.innerHTML = '';
    const count = state.memories.length;
    els.memoriesBadge.textContent = String(count);
    els.memoriesBadge.classList.toggle('hidden', count === 0);

    if (count === 0) {
      const empty = document.createElement('div');
      empty.className = 'memory-card';
      const p = document.createElement('p');
      p.className = 'subtitle';
      p.textContent =
        'Aucun souvenir pour le moment. Discute avec Pauline ou ajoute un souvenir manuellement.';
      empty.appendChild(p);
      els.memoriesList.appendChild(empty);
      return;
    }

    state.memories.forEach((mem) => {
      const card = document.createElement('div');
      card.className = 'memory-card';

      const header = document.createElement('div');
      header.className = 'memory-card-header';

      const title = document.createElement('span');
      title.className = 'memory-title';
      title.textContent = mem.title;

      const tag = document.createElement('span');
      tag.className = 'memory-tag';
      tag.textContent = mem.source === 'auto' ? 'Retenu en discussion' : 'Ajouté par toi';

      header.append(title, tag);

      const detail = document.createElement('p');
      detail.className = 'memory-detail';
      detail.textContent = mem.detail;

      const actions = document.createElement('div');
      actions.className = 'memory-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ghost-btn';
      editBtn.textContent = 'Modifier';
      editBtn.addEventListener('click', () => openMemoryDialog(mem));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ghost-btn';
      delBtn.textContent = 'Supprimer';
      delBtn.addEventListener('click', () => {
        const nextMemories = state.memories.filter((item) => item.id !== mem.id);
        const savedOk = saveJson(STORAGE_KEYS.memories, nextMemories);
        if (!savedOk) {
          // Ne pas supprimer le souvenir en mémoire si sa persistance a échoué
          return;
        }
        state.memories = nextMemories;
        invalidateMemoryCapsulesOnMemoryChange(mem.id, 'deleted');
        renderMemories();
      });

      actions.append(editBtn, delBtn);
      card.append(header, detail, actions);
      els.memoriesList.appendChild(card);
    });
  }

  function openMemoryDialog(memory = null) {
    state.editingMemoryId = memory ? memory.id : null;
    els.memoryModalTitle.textContent = memory ? 'Modifier le souvenir' : 'Nouveau souvenir';
    els.memoryTitleInput.value = memory ? memory.title : '';
    els.memoryDetailInput.value = memory ? memory.detail : '';
    setMemoryFormError('');
    openModal(els.memoryModal);
  }

  // ---- Speech Synthesis (Piper Siwis prosody + French normalization + fr-CA fallback) ----
  function sanitizeTextForSpeech(rawText, options = {}) {
    if (!rawText) return '';
    if (window.PaulineSpeech && typeof window.PaulineSpeech.normalizeFrenchForSpeech === 'function') {
      return window.PaulineSpeech.normalizeFrenchForSpeech(rawText, {
        ...options,
        pronunciationFixes: state.settings.pronunciationFixes !== false,
      });
    }
    return rawText
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
      .replace(/[^\p{L}\p{N}\s.,!?:;'’\-()…]/gu, ' ')
      .replace(/\s+([,.])/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isCanadianFrenchVoice(voice) {
    const lang = (voice.lang || '').toLowerCase().replace('_', '-');
    const name = (voice.name || '').toLowerCase();
    return (
      lang.includes('fr-ca') ||
      name.includes('canada') ||
      name.includes('québécois') ||
      name.includes('quebecois') ||
      name.includes('canadian')
    );
  }

  function scoreFrenchVoice(voice) {
    const lang = (voice.lang || '').toLowerCase().replace('_', '-');
    const isCanadian = isCanadianFrenchVoice(voice);
    if (!isCanadian && !lang.startsWith('fr')) return -1;

    const name = (voice.name || '').toLowerCase();
    const isFrFr = lang.startsWith('fr-fr');
    const hasFemale = FEMALE_VOICE_HINTS.some((hint) => name.includes(hint));
    const hasMale = !hasFemale && MALE_VOICE_HINTS.some((hint) => name.includes(hint));

    let score = 0;
    if (isCanadian) score += 100000;
    else if (isFrFr) score += 10000;
    else score += 5000;

    if (hasFemale) score += 5000;
    else if (hasMale) score -= 2000;
    else score += 1000;

    if (voice.localService) score += 100;
    if (voice.default) score += 20;
    return score;
  }

  function selectBestFrenchVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const canadianVoices = voices.filter(isCanadianFrenchVoice);
    const pool = canadianVoices.length > 0 ? canadianVoices : voices;

    let bestVoice = null;
    let bestScore = -1;
    pool.forEach((voice) => {
      const s = scoreFrenchVoice(voice);
      if (s > bestScore) {
        bestScore = s;
        bestVoice = voice;
      }
    });
    return bestVoice;
  }

  function logAndRenderVoices() {
    if (!('speechSynthesis' in window)) {
      els.voicesCount.textContent = '0';
      els.voicesListBox.innerHTML = '';
      const msg = document.createElement('p');
      msg.className = 'field-hint';
      msg.textContent = 'speechSynthesis non pris en charge par ce navigateur.';
      els.voicesListBox.appendChild(msg);
      return;
    }

    const voices = window.speechSynthesis.getVoices() || [];
    const selected = selectBestFrenchVoice();

    console.group('Voix speechSynthesis disponibles (' + voices.length + ')');
    console.table(
      voices.map((v, idx) => ({
        index: idx + 1,
        name: v.name,
        lang: v.lang,
        localService: v.localService,
        default: v.default,
      }))
    );
    voices.forEach((v, idx) => {
      console.log((idx + 1) + '. ' + v.name + ' | lang=' + v.lang);
    });
    console.groupEnd();

    els.voicesCount.textContent = String(voices.length);
    els.voicesListBox.innerHTML = '';

    if (voices.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'field-hint';
      empty.textContent = 'Aucune voix chargée pour le moment. Appuie sur Actualiser.';
      els.voicesListBox.appendChild(empty);
      return;
    }

    voices.forEach((voice) => {
      const isSelected = selected && selected.name === voice.name && selected.lang === voice.lang;
      const row = document.createElement('div');
      row.className = 'voice-row' + (isSelected ? ' selected' : '');

      const nameEl = document.createElement('span');
      nameEl.className = 'voice-name';
      nameEl.textContent = voice.name;

      const metaEl = document.createElement('div');
      metaEl.className = 'voice-meta';

      const langEl = document.createElement('span');
      langEl.textContent = 'lang : ' + voice.lang;
      metaEl.appendChild(langEl);

      if (isSelected) {
        const tagEl = document.createElement('span');
        tagEl.className = 'voice-selected-tag';
        tagEl.textContent = 'Choisie pour Pauline';
        metaEl.appendChild(tagEl);
      }

      row.append(nameEl, metaEl);
      els.voicesListBox.appendChild(row);
    });
  }

  function formatBytesMb(bytes) {
    if (!bytes || bytes <= 0) return '0 Mo';
    return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
  }

  function isPiperBrowserSupported() {
    return (
      typeof Worker === 'function' &&
      typeof WebAssembly === 'object' &&
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.getDirectory === 'function'
    );
  }

  function formatPiperError(err) {
    const raw = (err && (err.message || String(err))) || 'Erreur inconnue.';
    if (/getValue is not a function/i.test(raw)) {
      return 'Incompatibilité interne ONNX/WASM (' + raw + '). Réessaie ou vide le cache de l’appli.';
    }
    if (/magic word|CompileError|WebAssembly\.instantiate/i.test(raw)) {
      return 'Binaire WASM invalide ou bloqué (' + raw + ').';
    }
    if (/SharedArrayBuffer|crossOriginIsolated/i.test(raw)) {
      return 'Mode thread bloqué : force single-thread (' + raw + ').';
    }
    if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) {
      return 'Impossible de charger les ressources ONNX/WASM (' + raw + ').';
    }
    return raw;
  }

  function wrapPiperStageError(stageLabel, err) {
    const raw = (err && (err.message || String(err))) || 'Erreur inconnue.';
    if (raw.startsWith('[')) return err instanceof Error ? err : new Error(raw);
    return new Error('[' + stageLabel + '] ' + raw);
  }

  function createPiperCancelledError() {
    const err = new Error('Synthèse vocale interrompue.');
    err.cancelled = true;
    return err;
  }

  function rejectAllPendingWorkerCalls(reasonErr) {
    state.piper.workerPending.forEach((entry) => {
      try {
        entry.reject(reasonErr);
      } catch {
        // Ignore reject errors
      }
    });
    state.piper.workerPending.clear();
  }

  function terminatePiperWorker(reasonMessage) {
    if (typeof invalidateSpeculativePiper === 'function') {
      invalidateSpeculativePiper('worker_terminated');
    }
    if (state.piper.speculativeOnnxPendingMsgIds) {
      state.piper.speculativeOnnxPendingMsgIds.clear();
    }
    if (state.piper.worker) {
      try {
        state.piper.worker.terminate();
      } catch {
        // Ignore terminate failures
      }
      state.piper.worker = null;
    }
    state.piper.workerReady = false;
    state.piper.initPromise = null;
    rejectAllPendingWorkerCalls(new Error(reasonMessage || 'Worker Piper arrêté.'));
  }

  function getOrCreatePiperWorker() {
    if (state.piper.worker) return state.piper.worker;
    if (!isPiperBrowserSupported()) {
      throw wrapPiperStageError(
        'Web Worker',
        new Error('Web Worker / WebAssembly / OPFS non supporté sur ce navigateur.')
      );
    }

    let worker;
    try {
      worker = new Worker(PIPER_WORKER_URL, { type: 'module' });
    } catch (err) {
      throw wrapPiperStageError('Web Worker', err);
    }

    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg && msg.id !== undefined && state.piper.speculativeOnnxPendingMsgIds) {
        state.piper.speculativeOnnxPendingMsgIds.delete(msg.id);
      }
      const entry = state.piper.workerPending.get(msg.id);
      if (!entry) return;
      state.piper.workerPending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else if (msg.cancelled) {
        entry.reject(createPiperCancelledError());
      } else {
        entry.reject(new Error(msg.error || 'Erreur inconnue dans le Worker Piper.'));
      }
    };

    worker.onerror = (event) => {
      const detail = (event && event.message) || 'Erreur fatale dans le Web Worker Piper.';
      terminatePiperWorker('[Web Worker] ' + detail);
    };

    worker.onmessageerror = () => {
      terminatePiperWorker('[Web Worker] Message invalide reçu du Worker Piper.');
    };

    state.piper.worker = worker;
    return worker;
  }

  function callPiperWorker(type, payload = {}, options = {}) {
    const worker = getOrCreatePiperWorker();
    const msgId = (state.piper.workerMsgId += 1);
    const runId = options.runId !== undefined ? options.runId : null;
    const isSpeculative = Boolean(options.isSpeculative);
    const isSpeculativeOnnx = Boolean(options.isSpeculativeOnnx);
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 0;
    return new Promise((resolve, reject) => {
      if (isSpeculative) {
        if (typeof isSpeculativeRunStillValid !== 'function' || !isSpeculativeRunStillValid(runId)) {
          reject(createPiperCancelledError());
          return;
        }
      } else if (runId !== null && runId !== state.speechRunId) {
        reject(createPiperCancelledError());
        return;
      }
      let timerId = null;
      const wrappedResolve = (res) => {
        if (timerId !== null) clearTimeout(timerId);
        resolve(res);
      };
      const wrappedReject = (err) => {
        if (timerId !== null) clearTimeout(timerId);
        reject(err);
      };
      state.piper.workerPending.set(msgId, {
        resolve: wrappedResolve,
        reject: wrappedReject,
        runId,
      });
      if (isSpeculativeOnnx && state.piper.speculativeOnnxPendingMsgIds) {
        state.piper.speculativeOnnxPendingMsgIds.set(msgId, runId);
      }
      if (typeof options.onMsgId === 'function') {
        try {
          options.onMsgId(msgId);
        } catch {
          // Ignore observer errors
        }
      }
      if (timeoutMs > 0) {
        timerId = setTimeout(() => {
          if (state.piper.workerPending.has(msgId)) {
            state.piper.workerPending.delete(msgId);
            if (isSpeculativeOnnx && state.piper.speculativeOnnxPendingMsgIds) {
              state.piper.speculativeOnnxPendingMsgIds.delete(msgId);
            }
            wrappedReject(wrapPiperStageError('Web Worker', new Error('Délai Worker dépassé.')));
          }
        }, timeoutMs);
      }
      try {
        worker.postMessage({ id: msgId, type, payload });
      } catch (postErr) {
        if (timerId !== null) clearTimeout(timerId);
        state.piper.workerPending.delete(msgId);
        if (isSpeculativeOnnx && state.piper.speculativeOnnxPendingMsgIds) {
          state.piper.speculativeOnnxPendingMsgIds.delete(msgId);
        }
        reject(wrapPiperStageError('Web Worker', postErr));
      }
    });
  }

  function cancelPiperWorkerRun(cancelledRunId) {
    if (cancelledRunId === undefined || cancelledRunId === null) return;
    const cancelErr = createPiperCancelledError();
    state.piper.workerPending.forEach((entry, msgId) => {
      if (entry.runId === cancelledRunId) {
        state.piper.workerPending.delete(msgId);
        try {
          entry.reject(cancelErr);
        } catch {
          // Ignore reject failures
        }
      }
    });
    if (state.piper.worker) {
      try {
        state.piper.worker.postMessage({
          type: 'cancel',
          payload: { runId: cancelledRunId },
        });
      } catch {
        // Ignore postMessage failure on cancel
      }
    }
  }

  function updateKittenUI() {
    const kittenState = state.kitten;
    if (els.voiceEngineSelect) {
      const kittenOption = els.voiceEngineSelect.querySelector('option[value="kitten"]');
      if (kittenOption) {
        kittenOption.textContent =
          kittenState.status === 'ready'
            ? 'Kitten locale (Amélie — prête)'
            : kittenState.status === 'checking'
              ? 'Kitten locale (Amélie — chargement…)'
              : kittenState.status === 'error'
                ? 'Kitten locale (Amélie — erreur, réessayer)'
                : 'Kitten locale (Amélie — initialisation à la demande)';
      }
    }
    if (!els.kittenMessageHint) return;
    if (kittenState.status === 'ready') {
      els.kittenMessageHint.textContent =
        'Amélie est chargée localement. Piper Siwis reste disponible en retour et en secours.';
    } else if (kittenState.status === 'checking') {
      els.kittenMessageHint.textContent = 'Chargement local d’Amélie en cours…';
    } else if (kittenState.status === 'error') {
      els.kittenMessageHint.textContent =
        'Amélie indisponible : ' +
        (kittenState.message || 'initialisation impossible.') +
        ' Piper Siwis ou la voix du navigateur prendra le relais avant le premier son.';
    } else {
      els.kittenMessageHint.textContent =
        'Amélie n’est chargée que si tu la choisis. Piper Siwis reste disponible en retour et en secours.';
    }
  }

  function createKittenCancelledError() {
    const err = new Error('Synthèse Kitten interrompue.');
    err.cancelled = true;
    return err;
  }

  function rejectAllPendingKittenCalls(reasonErr) {
    state.kitten.workerPending.forEach((entry) => {
      try {
        entry.reject(reasonErr);
      } catch {
        // Ignore reject errors
      }
    });
    state.kitten.workerPending.clear();
  }

  function terminateKittenWorker(reasonMessage) {
    if (state.kitten.worker) {
      try {
        state.kitten.worker.terminate();
      } catch {
        // Ignore terminate failures
      }
      state.kitten.worker = null;
    }
    state.kitten.workerReady = false;
    state.kitten.initPromise = null;
    rejectAllPendingKittenCalls(new Error(reasonMessage || 'Worker Kitten arrêté.'));
  }

  function getOrCreateKittenWorker() {
    if (state.kitten.worker) return state.kitten.worker;
    if (!isPiperBrowserSupported()) {
      throw new Error('[Kitten] Web Worker / WebAssembly / OPFS non supporté sur ce navigateur.');
    }
    let worker;
    try {
      worker = new Worker(KITTEN_WORKER_URL, { type: 'module' });
    } catch (err) {
      throw new Error('[Kitten] ' + ((err && err.message) || String(err)));
    }
    worker.onmessage = (event) => {
      const msg = event.data || {};
      const entry = state.kitten.workerPending.get(msg.id);
      if (!entry) return;
      state.kitten.workerPending.delete(msg.id);
      if (msg.ok) {
        entry.resolve(msg.result);
      } else {
        entry.reject(new Error(msg.error || 'Erreur inconnue dans le Worker Kitten.'));
      }
    };
    worker.onerror = (event) => {
      const detail = (event && event.message) || 'Erreur fatale dans le Web Worker Kitten.';
      state.kitten.status = 'error';
      state.kitten.message = detail;
      state.kitten.lastError = detail;
      terminateKittenWorker('[Kitten] ' + detail);
      updateKittenUI();
    };
    worker.onmessageerror = () => {
      const detail = 'Message invalide reçu du Worker Kitten.';
      state.kitten.status = 'error';
      state.kitten.message = detail;
      state.kitten.lastError = detail;
      terminateKittenWorker('[Kitten] ' + detail);
      updateKittenUI();
    };
    state.kitten.worker = worker;
    return worker;
  }

  function callKittenWorker(type, payload = {}, options = {}) {
    const worker = getOrCreateKittenWorker();
    const msgId = (state.kitten.workerMsgId += 1);
    const runId = options.runId !== undefined ? options.runId : null;
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 0;
    return new Promise((resolve, reject) => {
      if (runId !== null && runId !== state.speechRunId) {
        reject(createKittenCancelledError());
        return;
      }
      let timerId = null;
      const wrappedResolve = (res) => {
        if (timerId !== null) clearTimeout(timerId);
        resolve(res);
      };
      const wrappedReject = (err) => {
        if (timerId !== null) clearTimeout(timerId);
        reject(err);
      };
      state.kitten.workerPending.set(msgId, {
        resolve: wrappedResolve,
        reject: wrappedReject,
        runId,
      });
      if (timeoutMs > 0) {
        timerId = setTimeout(() => {
          if (state.kitten.workerPending.delete(msgId)) {
            wrappedReject(new Error('[Kitten] Délai Worker dépassé.'));
          }
        }, timeoutMs);
      }
      try {
        worker.postMessage({ id: msgId, type, payload });
      } catch (postErr) {
        if (timerId !== null) clearTimeout(timerId);
        state.kitten.workerPending.delete(msgId);
        reject(new Error('[Kitten] ' + ((postErr && postErr.message) || String(postErr))));
      }
    });
  }

  function cancelKittenWorkerRun(cancelledRunId) {
    if (cancelledRunId === undefined || cancelledRunId === null) return;
    const cancelErr = createKittenCancelledError();
    state.kitten.workerPending.forEach((entry, msgId) => {
      if (entry.runId === cancelledRunId) {
        state.kitten.workerPending.delete(msgId);
        try {
          entry.reject(cancelErr);
        } catch {
          // Ignore reject failures
        }
      }
    });
    // Le worker Kitten partagé avec la page test n’expose pas d’annulation
    // coopérative : le résultat tardif est simplement ignoré côté Pauline.
  }

  async function ensureKittenWorkerReady() {
    if (state.kitten.status === 'ready' && state.kitten.worker && state.kitten.workerReady) {
      return { ready: true, sampleRate: state.kitten.sampleRate };
    }
    if (state.kitten.initPromise) return state.kitten.initPromise;

    state.kitten.status = 'checking';
    state.kitten.message = '';
    updateKittenUI();

    const promise = (async () => {
      try {
        const res = await callKittenWorker('init', {}, { timeoutMs: 30000 });
        if (!res || !res.inferenceReady) {
          const blockers =
            res && Array.isArray(res.blockers) && res.blockers.length > 0
              ? res.blockers.join(' ')
              : 'fichiers Kitten absents ou non validés dans OPFS.';
          throw new Error(blockers);
        }
        state.kitten.status = 'ready';
        state.kitten.workerReady = true;
        state.kitten.sampleRate = Number(res.sampleRate) > 0 ? Number(res.sampleRate) : 24000;
        state.kitten.message = '';
        state.kitten.lastError = '';
        updateKittenUI();
        return { ready: true, sampleRate: state.kitten.sampleRate, loadMs: res.loadMs };
      } catch (err) {
        const msg = (err && (err.message || String(err))) || 'Initialisation Kitten impossible.';
        state.kitten.status = 'error';
        state.kitten.workerReady = false;
        state.kitten.message = msg;
        state.kitten.lastError = msg;
        updateKittenUI();
        throw err instanceof Error ? err : new Error(msg);
      } finally {
        if (state.kitten.initPromise === promise) {
          state.kitten.initPromise = null;
        }
      }
    })();

    state.kitten.initPromise = promise;
    return promise;
  }

  async function ensurePiperWorkerReady(options = {}) {
    const forceReload = Boolean(options.forceReload);
    const verifyInference = Boolean(options.verifyInference);
    const activeVoiceId = normalizePiperVoiceId(options.voiceId || getActivePiperVoiceId());

    if (
      !forceReload &&
      !verifyInference &&
      state.piper.workerReady &&
      state.piper.worker &&
      state.piper.loadedVoiceId === activeVoiceId
    ) {
      return {
        stored: true,
        voiceId: activeVoiceId,
        storedVoices: state.piper.storedVoices,
        sampleRate: state.piper.sampleRate,
      };
    }
    if (
      !forceReload &&
      !verifyInference &&
      state.piper.initPromise &&
      state.piper.initVoiceId === activeVoiceId
    ) {
      return state.piper.initPromise;
    }

    const shouldForceReload =
      forceReload ||
      (Boolean(state.piper.loadedVoiceId) && state.piper.loadedVoiceId !== activeVoiceId);

    const promise = callPiperWorker('init', {
      voiceId: activeVoiceId,
      forceReload: shouldForceReload,
      verifyInference,
    })
      .then((res) => {
        if (res && res.storedVoices && typeof res.storedVoices === 'object') {
          state.piper.storedVoices = {
            ...state.piper.storedVoices,
            ...res.storedVoices,
          };
        }
        const resolvedVoiceId = normalizePiperVoiceId((res && res.voiceId) || activeVoiceId);
        if (resolvedVoiceId !== getActivePiperVoiceId()) {
          return res;
        }
        if (res && res.stored) {
          state.piper.workerReady = true;
          state.piper.loadedVoiceId = resolvedVoiceId;
          if (res.sampleRate) {
            state.piper.sampleRate = Number(res.sampleRate);
          }
        } else {
          state.piper.workerReady = false;
          state.piper.loadedVoiceId = null;
        }
        return res;
      })
      .catch((err) => {
        if (activeVoiceId === getActivePiperVoiceId()) {
          state.piper.workerReady = false;
          state.piper.loadedVoiceId = null;
        }
        throw err;
      })
      .finally(() => {
        if (state.piper.initPromise === promise) {
          state.piper.initPromise = null;
          state.piper.initVoiceId = null;
        }
      });

    state.piper.initPromise = promise;
    state.piper.initVoiceId = activeVoiceId;
    return promise;
  }

  async function ensurePersistentStorageForPiper() {
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.storage ||
        typeof navigator.storage.persisted !== 'function' ||
        typeof navigator.storage.persist !== 'function'
      ) {
        return false;
      }
      const alreadyPersisted = await navigator.storage.persisted();
      if (alreadyPersisted) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  async function writeOpfsFile(dirHandle, filename, blobOrBytes) {
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blobOrBytes);
    await writable.close();
  }

  async function removeOpfsEntrySafe(dirHandle, name) {
    try {
      await dirHandle.removeEntry(name);
    } catch {
      // Ignore missing entry
    }
  }

  async function fetchArrayBufferWithProgress(url, onProgress) {
    const response = await fetch(url, { mode: 'cors', redirect: 'follow' });
    if (!response.ok) {
      throw new Error('HTTP ' + response.status + ' lors du téléchargement (' + url + ').');
    }
    const total = Number(response.headers.get('content-length') || 0);
    if (!response.body || typeof response.body.getReader !== 'function') {
      const buffer = await response.arrayBuffer();
      if (typeof onProgress === 'function') {
        onProgress(buffer.byteLength, total || buffer.byteLength);
      }
      return buffer;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        if (typeof onProgress === 'function') {
          onProgress(loaded, total);
        }
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      merged.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return merged.buffer;
  }

  function encodePcmSamplesToWavBuffer(rawSamples, sampleRate) {
    const length = rawSamples && typeof rawSamples.length === 'number' ? rawSamples.length : 0;
    if (length <= 0) {
      throw new Error('Le tenseur audio de sortie est vide.');
    }
    const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 22050;
    const isInt16Source = rawSamples instanceof Int16Array;
    const dataByteLength = length * 2;
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    const writeAscii = (offset, str) => {
      for (let i = 0; i < str.length; i += 1) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataByteLength, true);

    let offset = 44;
    if (isInt16Source) {
      for (let i = 0; i < length; i += 1) {
        view.setInt16(offset, rawSamples[i], true);
        offset += 2;
      }
    } else {
      for (let i = 0; i < length; i += 1) {
        const sample = Number(rawSamples[i]) || 0;
        const clamped = Math.max(-1, Math.min(1, sample));
        const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
        view.setInt16(offset, int16, true);
        offset += 2;
      }
    }

    return buffer;
  }

  function updatePiperUI() {
    if (!els.piperStatusPill) return;
    const piperState = state.piper;
    const isSupported = isPiperBrowserSupported();
    const activeSpec = getActivePiperVoiceSpec();

    if (els.piperVoiceSelect) {
      Object.keys(PIPER_VOICES).forEach((voiceKey) => {
        const spec = PIPER_VOICES[voiceKey];
        const opt = els.piperVoiceSelect.querySelector('option[value="' + voiceKey + '"]');
        if (opt) {
          const isStored = Boolean(piperState.storedVoices && piperState.storedVoices[voiceKey]);
          const roleTag = voiceKey === DEFAULT_PIPER_VOICE_ID ? 'défaut' : 'test léger';
          const nextLabel =
            spec.id +
            ' (' +
            spec.sizeHint +
            ', ' +
            spec.sampleRateLabel +
            ' — ' +
            (isStored ? 'installé' : roleTag) +
            ')';
          if (opt.textContent !== nextLabel) {
            opt.textContent = nextLabel;
          }
        }
      });
      if (els.piperVoiceSelect.value !== activeSpec.id) {
        els.piperVoiceSelect.value = activeSpec.id;
      }
      els.piperVoiceSelect.disabled = piperState.status === 'downloading';
    }

    const activeSpeed = getActivePiperSpeechSpeed();
    if (els.piperSpeedRange) {
      const targetSpeedStr = activeSpeed.toFixed(2);
      if (els.piperSpeedRange.value !== targetSpeedStr) {
        els.piperSpeedRange.value = targetSpeedStr;
      }
    }
    if (els.piperSpeedValue) {
      els.piperSpeedValue.textContent = formatPiperSpeechSpeed(activeSpeed);
    }

    const piperOption = els.voiceEngineSelect.querySelector('option[value="piper"]');
    if (piperOption) {
      piperOption.disabled = piperState.status !== 'ready';
      const nextEngineLabel =
        piperState.status === 'ready'
          ? 'Piper locale (' + activeSpec.id + ')'
          : 'Piper locale (' + activeSpec.id + ' — à télécharger)';
      if (piperOption.textContent !== nextEngineLabel) {
        piperOption.textContent = nextEngineLabel;
      }
    }

    const targetEngineValue =
      piperState.status !== 'ready' && state.settings.voiceEngine === 'piper'
        ? 'browser'
        : ['browser', 'piper', 'kitten'].includes(state.settings.voiceEngine)
          ? state.settings.voiceEngine
          : 'browser';
    updateKittenUI();
    if (els.voiceEngineSelect.value !== targetEngineValue) {
      els.voiceEngineSelect.value = targetEngineValue;
    }

    els.piperStatusPill.classList.remove('ready', 'error');
    els.piperMessageHint.classList.remove('error');
    els.piperProgressWrap.classList.add('hidden');
    els.piperDeleteBtn.classList.add('hidden');
    els.piperDownloadBtn.classList.remove('hidden');
    els.piperDownloadBtn.disabled = false;

    if (!isSupported) {
      els.piperStatusPill.textContent = 'Non supporté';
      els.piperStatusPill.classList.add('error');
      els.piperDownloadBtn.disabled = true;
      els.piperMessageHint.classList.add('error');
      els.piperMessageHint.textContent =
        'Stockage OPFS/WebAssembly/Worker indisponible sur ce navigateur : la voix navigateur reste active.';
    } else if (piperState.status === 'checking') {
      els.piperStatusPill.textContent = 'Vérification…';
      els.piperDownloadBtn.disabled = true;
      els.piperDownloadBtn.textContent = 'Initialisation…';
      els.piperMessageHint.textContent =
        'Vérification du modèle local ' +
        activeSpec.id +
        ' et initialisation du Web Worker ONNX/WASM…';
    } else if (piperState.status === 'downloading') {
      els.piperStatusPill.textContent = piperState.progressPercent + ' %';
      els.piperProgressWrap.classList.remove('hidden');
      els.piperProgressFill.style.width = piperState.progressPercent + '%';
      els.piperProgressText.textContent =
        piperState.stepLabel ||
        (piperState.totalBytes > 0
          ? 'Téléchargement : ' +
            piperState.progressPercent +
            ' % (' +
            formatBytesMb(piperState.loadedBytes) +
            ' / ' +
            formatBytesMb(piperState.totalBytes) +
            ')'
          : 'Téléchargement du modèle en cours…');
      els.piperDownloadBtn.disabled = true;
      els.piperDownloadBtn.textContent = 'Installation…';
      els.piperMessageHint.textContent =
        'Téléchargement du modèle ' +
        activeSpec.id +
        ' et initialisation du Web Worker ONNX/WASM…';
    } else if (piperState.status === 'ready') {
      els.piperStatusPill.textContent = 'Prêt hors ligne';
      els.piperStatusPill.classList.add('ready');
      els.piperDownloadBtn.classList.add('hidden');
      els.piperDeleteBtn.classList.remove('hidden');
      els.piperDeleteBtn.textContent = 'Supprimer ' + activeSpec.shortLabel;
      els.piperMessageHint.textContent =
        state.settings.voiceEngine === 'piper'
          ? 'Piper locale (' +
            activeSpec.id +
            ', ' +
            activeSpec.sampleRateLabel +
            ', Worker ONNX ' +
            ORT_VERSION +
            ') active en mémoire.'
          : 'Modèle ' +
            activeSpec.id +
            ' prêt en mémoire sur l’appareil. Voix du navigateur actuellement sélectionnée.';
    } else if (piperState.status === 'error') {
      els.piperStatusPill.textContent = 'Erreur';
      els.piperStatusPill.classList.add('error');
      els.piperDownloadBtn.textContent = 'Réessayer ' + activeSpec.shortLabel;
      els.piperMessageHint.classList.add('error');
      els.piperMessageHint.textContent =
        'Erreur Piper (' +
        activeSpec.id +
        ') : ' +
        (piperState.message || 'Initialisation impossible.') +
        ' (Voix navigateur utilisée temporairement en secours.)';
    } else {
      els.piperStatusPill.textContent = 'Non téléchargé';
      els.piperDownloadBtn.textContent =
        'Télécharger ' + activeSpec.shortLabel + ' (' + activeSpec.sizeHint + ')';
      els.piperMessageHint.textContent =
        'Téléchargement manuel (' +
        activeSpec.sizeHint +
        ', ' +
        activeSpec.sampleRateLabel +
        ') stocké localement sur l’appareil, sans coût à l’usage.';
    }

    els.piperTestBtn.textContent = state.isSpeaking ? 'Arrêter' : 'Tester la voix';
    if (els.piperSpeedTestBtn) {
      els.piperSpeedTestBtn.textContent =
        state.isSpeaking && state.activeSpeedTest ? "Arrêter l'essai" : 'Écouter un essai';
    }
    if (els.piperAbTestBtn) {
      els.piperAbTestBtn.textContent = state.isSpeaking ? 'Arrêter' : 'Lire la phrase A/B';
    }
  }

  async function verifyPiperWorkerAliveAfterResume() {
    if (!isPiperBrowserSupported()) return;
    if (!wantsPiperAsPreferredEngine()) return;
    if (state.isSpeaking || state.piper.status === 'downloading') return;
    if (state.piper.initPromise || state.piper.refreshPromise) return;

    if (!state.piper.worker || !state.piper.workerReady || state.piper.status !== 'ready') {
      void refreshPiperStoredStatus();
      return;
    }

    try {
      const res = await callPiperWorker('ping', {}, { timeoutMs: 2500 });
      if (!res || !res.alive || !res.hasSession || !res.hasPhonemizer) {
        state.piper.workerReady = false;
        void ensurePiperWorkerReady().catch(() => undefined);
      }
    } catch {
      terminatePiperWorker('[Web Worker] Worker interrompu en arrière-plan.');
      void refreshPiperStoredStatus();
    }
  }

  async function refreshPiperStoredStatus(options = {}) {
    if (state.piper.status === 'downloading') {
      return { stored: false, downloading: true };
    }
    const activeVoiceId = getActivePiperVoiceId();
    const forceReload = Boolean(options && options.forceReload);
    if (!isPiperBrowserSupported()) {
      state.piper.status = 'not_downloaded';
      state.piper.hasCheckedStorage = true;
      updatePiperUI();
      return { stored: false };
    }
    if (
      !forceReload &&
      state.piper.status === 'ready' &&
      state.piper.verified &&
      state.piper.workerReady &&
      state.piper.loadedVoiceId === activeVoiceId
    ) {
      state.piper.hasCheckedStorage = true;
      updatePiperUI();
      return { stored: true, voiceId: activeVoiceId, sampleRate: state.piper.sampleRate };
    }
    if (!forceReload && state.piper.refreshPromise) {
      return state.piper.refreshPromise;
    }

    const mySeq = (state.piper.refreshSeq = (state.piper.refreshSeq || 0) + 1);
    const hadErrorBefore =
      state.piper.status === 'error' || Boolean(state.settings.piperNeedsVerification);
    if (
      state.piper.status === 'not_downloaded' &&
      (state.settings.voiceEngine === 'piper' || state.settings.piperReadyHint)
    ) {
      state.piper.status = 'checking';
      updatePiperUI();
    }

    const promise = (async () => {
      try {
        const res = await ensurePiperWorkerReady({
          voiceId: activeVoiceId,
          forceReload,
          verifyInference: hadErrorBefore,
        });
        if (mySeq !== state.piper.refreshSeq || activeVoiceId !== getActivePiperVoiceId()) {
          return { stored: false, stale: true, voiceId: activeVoiceId };
        }
        state.piper.hasCheckedStorage = true;

        if (!res || !res.stored) {
          state.piper.status = 'not_downloaded';
          state.piper.verified = false;
          state.piper.workerReady = false;
          state.piper.loadedVoiceId = null;
          state.settings.piperReadyHint = false;
          state.settings.piperNeedsVerification = false;
          if (state.settings.voiceEngine === 'piper') {
            state.settings.voiceEngine = 'browser';
          }
          saveJson(STORAGE_KEYS.settings, state.settings);
          return { stored: false, voiceId: activeVoiceId };
        }

        state.piper.status = 'ready';
        state.piper.verified = true;
        state.piper.loadedVoiceId = activeVoiceId;
        state.piper.message = '';
        state.piper.lastError = '';

        let settingsChanged = false;
        if (!state.settings.piperReadyHint) {
          state.settings.piperReadyHint = true;
          settingsChanged = true;
        }
        if (state.settings.piperNeedsVerification) {
          state.settings.piperNeedsVerification = false;
          settingsChanged = true;
        }
        // Automatically restore Piper as priority engine when OPFS model is present & functional,
        // unless the user explicitly selected browser synthesis in Settings.
        if (
          state.settings.voiceEngine !== 'piper' &&
          state.settings.voiceEngine !== 'kitten' &&
          !state.settings.browserVoiceExplicit
        ) {
          state.settings.voiceEngine = 'piper';
          settingsChanged = true;
        }
        if (settingsChanged) {
          saveJson(STORAGE_KEYS.settings, state.settings);
        }
        void ensurePersistentStorageForPiper();
        return {
          stored: true,
          voiceId: activeVoiceId,
          sampleRate: res.sampleRate || state.piper.sampleRate,
        };
      } catch (err) {
        if (mySeq !== state.piper.refreshSeq || activeVoiceId !== getActivePiperVoiceId()) {
          return { stored: false, stale: true, voiceId: activeVoiceId };
        }
        state.piper.hasCheckedStorage = true;
        const msg = formatPiperError(err);
        state.piper.status = 'error';
        state.piper.verified = false;
        state.piper.workerReady = false;
        state.piper.loadedVoiceId = null;
        state.piper.message = msg;
        state.piper.lastError = msg;
        // Keep voiceEngine untouched so browser fallback remains temporary and Piper
        // is automatically checked/restored on next startup.
        return { stored: false, voiceId: activeVoiceId, error: msg };
      } finally {
        if (state.piper.refreshPromise === promise) {
          state.piper.refreshPromise = null;
        }
        if (mySeq === state.piper.refreshSeq && activeVoiceId === getActivePiperVoiceId()) {
          updatePiperUI();
        }
      }
    })();

    state.piper.refreshPromise = promise;
    return promise;
  }

  async function downloadPiperModel() {
    if (state.piper.status === 'downloading') return;
    const spec = getActivePiperVoiceSpec();
    if (!isPiperBrowserSupported()) {
      state.piper.status = 'error';
      state.piper.message = 'Navigateur incompatible avec Web Worker/WebAssembly/OPFS.';
      updatePiperUI();
      return;
    }

    state.piper.status = 'downloading';
    state.piper.progressPercent = 0;
    state.piper.loadedBytes = 0;
    state.piper.totalBytes = 0;
    state.piper.stepLabel = 'Préparation du téléchargement…';
    state.piper.message = '';
    state.piper.lastError = '';
    state.piper.verified = false;
    state.piper.workerReady = false;
    state.piper.loadedVoiceId = null;
    updatePiperUI();

    try {
      state.piper.stepLabel = 'Téléchargement de la configuration ' + spec.id + '…';
      updatePiperUI();

      let configText;
      try {
        const configRes = await fetch(spec.configUrl, { mode: 'cors', redirect: 'follow' });
        if (!configRes.ok) {
          throw new Error('HTTP ' + configRes.status + ' sur la configuration du modèle.');
        }
        configText = await configRes.text();
        JSON.parse(configText);
      } catch (cfgErr) {
        throw wrapPiperStageError('Téléchargement config', cfgErr);
      }

      state.piper.progressPercent = 5;
      state.piper.stepLabel = 'Téléchargement du modèle ' + spec.id + '…';
      updatePiperUI();

      let modelBuffer;
      try {
        modelBuffer = await fetchArrayBufferWithProgress(spec.modelUrl, (loaded, total) => {
          state.piper.loadedBytes = loaded;
          state.piper.totalBytes = total;
          const rawPct =
            total > 0 ? 5 + Math.round((loaded / total) * 70) : state.piper.progressPercent;
          state.piper.progressPercent = Math.min(75, Math.max(5, rawPct));
          state.piper.stepLabel =
            total > 0
              ? 'Téléchargement modèle : ' +
                state.piper.progressPercent +
                ' % (' +
                formatBytesMb(loaded) +
                ' / ' +
                formatBytesMb(total) +
                ')'
              : 'Téléchargement modèle : ' + formatBytesMb(loaded);
          updatePiperUI();
        });
        if (!modelBuffer || modelBuffer.byteLength < 1024 * 1024) {
          throw new Error('Fichier ONNX téléchargé invalide ou incomplet.');
        }
      } catch (dlErr) {
        throw wrapPiperStageError('Téléchargement modèle', dlErr);
      }

      state.piper.progressPercent = 78;
      state.piper.stepLabel = 'Enregistrement local dans OPFS…';
      updatePiperUI();
      try {
        const root = await navigator.storage.getDirectory();
        const piperDir = await root.getDirectoryHandle(PIPER_OPFS_DIR, { create: true });
        await writeOpfsFile(piperDir, spec.configFilename, configText);
        await writeOpfsFile(piperDir, spec.modelFilename, modelBuffer);
      } catch (opfsErr) {
        throw wrapPiperStageError('Stockage OPFS', opfsErr);
      }

      state.piper.progressPercent = 88;
      state.piper.stepLabel = 'Initialisation Web Worker ONNX ' + ORT_VERSION + ' et test réel…';
      updatePiperUI();
      const res = await ensurePiperWorkerReady({
        voiceId: spec.id,
        forceReload: true,
        verifyInference: true,
      });
      if (!res || !res.stored) {
        throw wrapPiperStageError('Stockage OPFS', new Error('Modèle introuvable après écriture.'));
      }

      state.piper.status = 'ready';
      state.piper.progressPercent = 100;
      state.piper.stepLabel = '';
      state.piper.verified = true;
      state.piper.loadedVoiceId = spec.id;
      state.piper.storedVoices[spec.id] = true;
      state.piper.hasCheckedStorage = true;
      state.piper.lastError = '';
      state.piper.message = '';
      state.settings.piperReadyHint = true;
      if (state.settings.voiceEngine !== 'kitten') {
        state.settings.voiceEngine = 'piper';
        state.settings.browserVoiceExplicit = false;
      }
      state.settings.piperNeedsVerification = false;
      saveJson(STORAGE_KEYS.settings, state.settings);
      void ensurePersistentStorageForPiper();
      updatePiperUI();
    } catch (err) {
      const msg = formatPiperError(err);
      state.piper.status = 'error';
      state.piper.stepLabel = '';
      state.piper.verified = false;
      state.piper.workerReady = false;
      state.piper.loadedVoiceId = null;
      state.piper.hasCheckedStorage = true;
      state.piper.message = msg;
      state.piper.lastError = msg;
      if (!state.settings.piperReadyHint) {
        state.settings.voiceEngine = 'browser';
      } else {
        state.settings.piperNeedsVerification = true;
      }
      saveJson(STORAGE_KEYS.settings, state.settings);
      updatePiperUI();
    }
  }

  async function deletePiperModel() {
    stopSpeaking();
    const spec = getActivePiperVoiceSpec();
    try {
      if (state.piper.worker) {
        await callPiperWorker('resetSession', {});
      }
    } catch {
      // Ignore worker reset failure
    }
    state.piper.workerReady = false;
    state.piper.loadedVoiceId = null;
    state.piper.initPromise = null;
    state.piper.refreshPromise = null;
    state.piper.hasCheckedStorage = true;

    if (navigator.storage && typeof navigator.storage.getDirectory === 'function') {
      try {
        const root = await navigator.storage.getDirectory();
        await removeOpfsEntrySafe(root, spec.modelFilename);
        await removeOpfsEntrySafe(root, spec.configFilename);
        try {
          const piperDir = await root.getDirectoryHandle(PIPER_OPFS_DIR);
          await removeOpfsEntrySafe(piperDir, spec.modelFilename);
          await removeOpfsEntrySafe(piperDir, spec.configFilename);
        } catch {
          // Ignore missing subdir
        }
      } catch {
        // Ignore OPFS cleanup errors
      }
    }
    state.piper.storedVoices[spec.id] = false;
    state.piper.status = 'not_downloaded';
    state.piper.progressPercent = 0;
    state.piper.loadedBytes = 0;
    state.piper.totalBytes = 0;
    state.piper.stepLabel = '';
    state.piper.message = '';
    state.piper.lastError = '';
    state.piper.verified = false;
    state.settings.piperReadyHint = false;
    if (state.settings.voiceEngine !== 'kitten') {
      state.settings.voiceEngine = 'browser';
      state.settings.browserVoiceExplicit = false;
    }
    state.settings.piperNeedsVerification = false;
    saveJson(STORAGE_KEYS.settings, state.settings);
    updatePiperUI();
  }

  function unlockAudioForSpeech() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!state.audioCtx) {
        state.audioCtx = new AudioCtx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume().catch(() => undefined);
      }
      const silentBuffer = state.audioCtx.createBuffer(1, 1, 22050);
      const silentSource = state.audioCtx.createBufferSource();
      silentSource.buffer = silentBuffer;
      silentSource.connect(state.audioCtx.destination);
      silentSource.start(0);
    } catch {
      // Ignore AudioContext unlock issues
    }
  }

  function splitOversizedSpeechClause(clause, maxChars) {
    if (!clause || clause.length <= maxChars) return clause ? [clause] : [];
    const results = [];
    let remaining = clause.trim();
    while (remaining.length > maxChars) {
      const windowSlice = remaining.slice(0, maxChars);
      let cut = Math.max(windowSlice.lastIndexOf(', '), windowSlice.lastIndexOf(': '));
      if (cut < Math.floor(maxChars * 0.45)) {
        cut = windowSlice.lastIndexOf(' ');
      }
      if (cut < Math.floor(maxChars * 0.3)) {
        cut = maxChars;
      } else {
        cut += 1;
      }
      const part = remaining.slice(0, cut).trim();
      if (part) results.push(part);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) results.push(remaining);
    return results;
  }

  function splitTextIntoSpeechChunks(cleanText) {
    if (!cleanText) return [];
    const rawMatches = cleanText.match(/[^.!?…;]+(?:[.!?…;]+|$)/g);
    const sentences = (rawMatches || [cleanText])
      .map((s) => s.trim())
      .filter((s) => /[\p{L}\p{N}]/u.test(s));
    const clauses = [];
    for (let i = 0; i < sentences.length; i += 1) {
      clauses.push(
        ...splitOversizedSpeechClause(sentences[i], 210).filter((c) => /[\p{L}\p{N}]/u.test(c))
      );
    }
    if (clauses.length <= 1) {
      return clauses.length === 1 && clauses[0].length > 44
        ? splitOversizedSpeechClause(clauses[0], 44)
        : clauses;
    }
    if (clauses[0].length > 44) {
      const firstParts = splitOversizedSpeechClause(clauses[0], 44);
      clauses.splice(0, 1, ...firstParts);
    }

    const chunks = [];
    // Keep the first spoken chunk short for fast time-to-first-audio; only merge tiny openers.
    let current = clauses[0];
    let index = 1;
    if (current.length < 35 && current.length + 1 + clauses[1].length <= 44) {
      current = current + ' ' + clauses[1];
      index = 2;
    }
    chunks.push(current);

    // Group following short sentences up to ~200 chars to cut ONNX calls and reduce pauses.
    let group = '';
    let groupSentences = 0;
    for (; index < clauses.length; index += 1) {
      const nextClause = clauses[index];
      if (!group) {
        group = nextClause;
        groupSentences = 1;
      } else if (group.length + 1 + nextClause.length <= 200 && groupSentences < 3) {
        group = group + ' ' + nextClause;
        groupSentences += 1;
      } else {
        chunks.push(group);
        group = nextClause;
        groupSentences = 1;
      }
    }
    if (group) {
      chunks.push(group);
    }
    return chunks;
  }

  function ensureAudioContextInstance() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!state.audioCtx) {
      state.audioCtx = new AudioCtx();
    }
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => undefined);
    }
    return state.audioCtx;
  }

  function ensureVoiceAnalyserNode(audioCtx) {
    if (!audioCtx || typeof audioCtx.createAnalyser !== 'function') return null;
    if (!state.voiceAnalyser || state.voiceAnalyser.context !== audioCtx) {
      try {
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        analyser.connect(audioCtx.destination);
        state.voiceAnalyser = analyser;
        state.voiceAnalyserData = new Uint8Array(analyser.frequencyBinCount);
      } catch {
        return null;
      }
    }
    return state.voiceAnalyser;
  }

  function getVoiceAudioEnergyLevel() {
    if (!state.isSpeaking || (!state.piperAudioActive && !state.kittenAudioActive)) return 0;
    const analyser = state.voiceAnalyser;
    const data = state.voiceAnalyserData;
    if (!analyser || !data || typeof analyser.getByteTimeDomainData !== 'function') {
      return 0;
    }
    try {
      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i += 1) {
        const norm = (data[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / data.length);
      return Math.max(0, Math.min(1, rms * 3.4));
    } catch {
      return 0;
    }
  }

  function ensureVoiceVisemeQueue() {
    if (state.voiceVisemeQueue) return state.voiceVisemeQueue;
    if (
      typeof window !== 'undefined' &&
      window.PaulineAvatarVisemes &&
      typeof window.PaulineAvatarVisemes.createVisemeQueue === 'function'
    ) {
      state.voiceVisemeQueue = window.PaulineAvatarVisemes.createVisemeQueue();
      return state.voiceVisemeQueue;
    }
    return null;
  }

  function clearVoiceVisemeQueue(onlyRunId = null) {
    if (state.voiceVisemeQueue && typeof state.voiceVisemeQueue.clear === 'function') {
      state.voiceVisemeQueue.clear(onlyRunId);
    }
  }

  function scheduleVoiceVisemeChunk(runId, phonemes, startAtCtx, endAtCtx) {
    if (!Array.isArray(phonemes) || phonemes.length === 0) return null;
    const queue = ensureVoiceVisemeQueue();
    if (!queue) return null;
    return queue.scheduleChunk(phonemes, startAtCtx, endAtCtx, runId);
  }

  function getVoiceVisemeState() {
    if (!state.isSpeaking || (!state.piperAudioActive && !state.kittenAudioActive) || !state.audioCtx) {
      return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
    }
    const queue = state.voiceVisemeQueue;
    if (!queue || typeof queue.sample !== 'function') {
      return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
    }
    const nowCtx = Number(state.audioCtx.currentTime);
    if (!Number.isFinite(nowCtx)) {
      return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
    }
    return queue.sample(nowCtx);
  }

  function trimPcmSilence(samples, sampleRate) {
    if (!samples || samples.length === 0) return samples;
    const threshold = 0.003;
    let firstActive = -1;
    let lastActive = -1;
    for (let i = 0; i < samples.length; i += 1) {
      if (Math.abs(samples[i]) > threshold) {
        firstActive = i;
        break;
      }
    }
    if (firstActive < 0) return samples;
    for (let i = samples.length - 1; i >= firstActive; i -= 1) {
      if (Math.abs(samples[i]) > threshold) {
        lastActive = i;
        break;
      }
    }
    const preRoll = Math.round(sampleRate * 0.012); // 12 ms naturel en attaque
    const postRoll = Math.round(sampleRate * 0.028); // 28 ms naturel en fin
    const start = Math.max(0, firstActive - preRoll);
    const end = Math.min(samples.length, lastActive + 1 + postRoll);
    if (end - start <= Math.round(sampleRate * 0.04)) {
      return samples;
    }
    return samples.subarray(start, end);
  }

  function waitSpeechPause(ms, runId) {
    if (!ms || ms <= 0 || runId !== state.speechRunId) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (state.activePauseCancel === finish) {
          state.activePauseCancel = null;
        }
        resolve();
      };
      state.activePauseCancel = finish;
      timerId = setTimeout(finish, ms);
    });
  }

  function computePiperPlaybackTiming(sampleCount, sampleRate, audioProfile = null) {
    const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 22050;
    const count = Math.max(0, Number(sampleCount) || 0);
    const profile = audioProfile || {};
    const baseRate = Math.max(0.97, Math.min(1.03, Number(profile.baseRate) || 1.0));
    const terminalRateDelta = Math.max(
      -0.04,
      Math.min(0.06, Number(profile.terminalRateDelta) || 0)
    );
    const endRate = Math.max(0.945, Math.min(1.075, baseRate + terminalRateDelta));
    const nominalDur = count / rate;
    const approxDur = nominalDur / baseRate;
    const hasTerminalRamp = approxDur > 0.30 && Math.abs(endRate - baseRate) >= 0.004;

    let effectiveDur = approxDur;
    let rampStartOffset = 0;
    if (hasTerminalRamp) {
      const rampSpan = Math.min(0.26, approxDur * 0.42);
      rampStartOffset = Math.max(0.04, approxDur - rampSpan);
      const consumedBeforeRamp = rampStartOffset * baseRate;
      const remainingBufferDur = Math.max(0, nominalDur - consumedBeforeRamp);
      const avgRampRate = (baseRate + endRate) / 2;
      effectiveDur = rampStartOffset + remainingBufferDur / avgRampRate;
    }

    return {
      rate,
      baseRate,
      endRate,
      nominalDur,
      effectiveDur,
      rampStartOffset,
      hasTerminalRamp,
    };
  }

  function createPiperAudioQueue(audioCtx, runId) {
    let stopped = false;
    let nextStartTime = 0;
    let latestAudioEndAt = 0;
    const activeEntries = new Set();
    const scheduledPromises = [];

    const stopAll = () => {
      if (stopped) return;
      stopped = true;
      const snapshot = Array.from(activeEntries);
      activeEntries.clear();
      for (let i = 0; i < snapshot.length; i += 1) {
        const entry = snapshot[i];
        try {
          entry.source.onended = null;
          entry.source.stop(0);
        } catch {
          // Already stopped
        }
        try {
          entry.source.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        try {
          if (entry.filterNode) entry.filterNode.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        try {
          if (entry.gainNode) entry.gainNode.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        entry.resolveEnd();
      }
    };

    const scheduleChunk = (
      floatSamples,
      sampleRate,
      audioProfile = null,
      pauseAfterMs = 0,
      onEndedCb = null,
      onScheduledCb = null,
      chunkOptions = null
    ) => {
      if (stopped || runId !== state.speechRunId) {
        return Promise.resolve();
      }
      if (!floatSamples || floatSamples.length === 0) {
        return Promise.reject(new Error('Échantillons audio vides.'));
      }

      const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 22050;
      const alreadyTrimmed = Boolean(chunkOptions && chunkOptions.alreadyTrimmed);
      const rawPcmMs =
        alreadyTrimmed && Number(chunkOptions.rawPcmMs) > 0
          ? Number(chunkOptions.rawPcmMs)
          : (floatSamples.length / rate) * 1000;
      const trimmedSamples = alreadyTrimmed ? floatSamples : trimPcmSilence(floatSamples, rate);
      const trimmedPcmMs = (trimmedSamples.length / rate) * 1000;
      const profile = audioProfile || {};
      const timing = computePiperPlaybackTiming(trimmedSamples.length, rate, profile);
      const baseRate = timing.baseRate;
      const endRate = timing.endRate;
      const shelfDb = Math.max(-2.5, Math.min(2.5, Number(profile.highShelfDb) || 0));
      const targetGain = Math.max(0.85, Math.min(1.14, Number(profile.gain) || 1.0));

      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => undefined);
      }

      const audioBuffer = audioCtx.createBuffer(1, trimmedSamples.length, rate);
      audioBuffer.getChannelData(0).set(trimmedSamples);

      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;

      const hasTerminalRamp = timing.hasTerminalRamp;
      const effectiveDur = timing.effectiveDur;
      const rampStartOffset = timing.rampStartOffset;

      const now = audioCtx.currentTime;
      const hadPrevScheduled = nextStartTime > 0;
      const targetStartAt = hadPrevScheduled ? nextStartTime : now + 0.035;
      const queueBufferedBeforeSec = hadPrevScheduled ? Math.max(0, latestAudioEndAt - now) : 0;
      const startAt = nextStartTime <= 0 ? now + 0.035 : Math.max(nextStartTime, now + 0.012);
      const underrunMs = hadPrevScheduled ? Math.max(0, (startAt - targetStartAt) * 1000) : 0;
      const endAt = startAt + effectiveDur;
      const pauseSec = Math.max(0, Number(pauseAfterMs) || 0) / 1000;
      nextStartTime = endAt + pauseSec;
      latestAudioEndAt = endAt;
      const queueBufferedAfterSec = Math.max(0, endAt - now);

      if (source.playbackRate && typeof source.playbackRate.setValueAtTime === 'function') {
        source.playbackRate.setValueAtTime(baseRate, startAt);
        if (hasTerminalRamp) {
          source.playbackRate.setValueAtTime(baseRate, startAt + rampStartOffset);
          source.playbackRate.linearRampToValueAtTime(endRate, endAt);
        }
      }

      let lastNode = source;
      let filterNode = null;
      if (typeof audioCtx.createBiquadFilter === 'function' && Math.abs(shelfDb) >= 0.25) {
        filterNode = audioCtx.createBiquadFilter();
        filterNode.type = 'highshelf';
        filterNode.frequency.value = 2800;
        filterNode.gain.value = shelfDb;
        lastNode.connect(filterNode);
        lastNode = filterNode;
      }

      let gainNode = null;
      if (typeof audioCtx.createGain === 'function') {
        gainNode = audioCtx.createGain();
        gainNode.gain.setValueAtTime(0.001, startAt);
        gainNode.gain.linearRampToValueAtTime(
          targetGain,
          startAt + Math.min(0.006, effectiveDur * 0.15)
        );
        if (effectiveDur > 0.04) {
          const fadeOutStart = startAt + Math.max(0.015, effectiveDur - 0.010);
          gainNode.gain.setValueAtTime(targetGain, fadeOutStart);
          gainNode.gain.linearRampToValueAtTime(0.001, endAt);
        }
        lastNode.connect(gainNode);
        lastNode = gainNode;
      }

      const voiceAnalyser = ensureVoiceAnalyserNode(audioCtx);
      lastNode.connect(voiceAnalyser || audioCtx.destination);

      const scheduledPerfMs = performance.now();
      if (typeof onScheduledCb === 'function') {
        try {
          onScheduledCb({
            scheduledPerfMs,
            nowCtx: now,
            startAtCtx: startAt,
            endAtCtx: endAt,
            targetStartAtCtx: targetStartAt,
            underrunMs: Number(underrunMs.toFixed(2)),
            rawPcmMs: Number(rawPcmMs.toFixed(2)),
            trimmedPcmMs: Number(trimmedPcmMs.toFixed(2)),
            scheduledAudioMs: Number((effectiveDur * 1000).toFixed(2)),
            queueBufferedBeforeSec: Number(queueBufferedBeforeSec.toFixed(3)),
            queueBufferedAfterSec: Number(queueBufferedAfterSec.toFixed(3)),
            audioCtxState: audioCtx.state,
          });
        } catch {
          // Ignore diagnostic hook errors
        }
      }

      const p = new Promise((resolve) => {
        let settled = false;
        const resolveEnd = () => {
          if (settled) return;
          settled = true;
          activeEntries.delete(entry);
          try {
            source.disconnect();
          } catch {
            // Ignore
          }
          try {
            if (filterNode) filterNode.disconnect();
          } catch {
            // Ignore
          }
          try {
            if (gainNode) gainNode.disconnect();
          } catch {
            // Ignore
          }
          if (typeof onEndedCb === 'function') {
            try {
              const endedCtx = audioCtx.currentTime;
              onEndedCb({
                endedPerfMs: performance.now(),
                endedCtxTime: endedCtx,
                queueRemainingSecAtEnd: Number(Math.max(0, latestAudioEndAt - endedCtx).toFixed(3)),
                audioCtxState: audioCtx.state,
                stoppedByCancel: stopped,
              });
            } catch {
              // Ignore
            }
          }
          resolve();
        };
        const entry = { source, filterNode, gainNode, resolveEnd };
        activeEntries.add(entry);
        source.onended = resolveEnd;
        try {
          source.start(startAt);
        } catch {
          resolveEnd();
        }
      });

      scheduledPromises.push(p);
      return p;
    };

    const waitAllDone = () => Promise.all(scheduledPromises);

    return {
      scheduleChunk,
      stopAll,
      waitAllDone,
      isStopped: () => stopped,
    };
  }

  function playPcmSamples(floatSamples, sampleRate, runId, audioProfile = null) {
    if (runId !== state.speechRunId) {
      return Promise.resolve();
    }
    if (!floatSamples || floatSamples.length === 0) {
      return Promise.reject(new Error('Échantillons audio vides.'));
    }

    const rate = Number(sampleRate) > 0 ? Number(sampleRate) : 22050;
    const audioCtx = ensureAudioContextInstance();
    if (audioCtx && typeof audioCtx.createBuffer === 'function') {
      try {
        const queue = createPiperAudioQueue(audioCtx, runId);
        state.activeStopAudio = () => {
          if (state.activeStopAudio) state.activeStopAudio = null;
          queue.stopAll();
        };
        return queue.scheduleChunk(floatSamples, rate, audioProfile, 0).finally(() => {
          if (state.activeStopAudio) {
            state.activeStopAudio = null;
          }
        });
      } catch {
        // Fall back to HTMLAudioElement if Web Audio creation fails
      }
    }

    try {
      const trimmedSamples = trimPcmSilence(floatSamples, rate);
      const wavBuffer = encodePcmSamplesToWavBuffer(trimmedSamples, rate);
      const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
      return playWavWithHtmlAudio(wavBlob, runId);
    } catch (wavErr) {
      return Promise.reject(wavErr);
    }
  }

  function playWavWithHtmlAudio(wavBlob, runId) {
    return new Promise((resolve, reject) => {
      if (runId !== state.speechRunId) {
        resolve();
        return;
      }
      const objectUrl = URL.createObjectURL(wavBlob);
      const audio = new Audio(objectUrl);
      let settled = false;
      const cleanup = () => {
        if (settled) return;
        settled = true;
        if (state.activeStopAudio === stopHtmlAudio) {
          state.activeStopAudio = null;
        }
        URL.revokeObjectURL(objectUrl);
        resolve();
      };
      const stopHtmlAudio = () => {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // Ignore
        }
        cleanup();
      };
      state.activeStopAudio = stopHtmlAudio;
      audio.onended = cleanup;
      audio.onerror = () => {
        cleanup();
        reject(new Error('Lecture audio impossible.'));
      };
      audio.play().catch((err) => {
        if (!settled) {
          settled = true;
          if (state.activeStopAudio === stopHtmlAudio) {
            state.activeStopAudio = null;
          }
          URL.revokeObjectURL(objectUrl);
          reject(err);
        }
      });
    });
  }

  function stopSpeaking(stopOptions = {}) {
    const preserveTurnId =
      stopOptions && typeof stopOptions.preserveSpeculativeForTurnId === 'number'
        ? stopOptions.preserveSpeculativeForTurnId
        : null;
    const activeSpec = state.piper.activeSpeculative;
    if (activeSpec && (preserveTurnId === null || activeSpec.turnId !== preserveTurnId)) {
      invalidateSpeculativePiper('stop_speaking');
    }
    if (state.piper.activeConsumedSpecRunId !== null) {
      const consumedSpecRunId = state.piper.activeConsumedSpecRunId;
      state.piper.activeConsumedSpecRunId = null;
      cancelPiperWorkerRun(consumedSpecRunId);
    }
    const cancelledRunId = state.speechRunId;
    state.speechRunId += 1;
    state.piperAudioActive = false;
    state.kittenAudioActive = false;
    clearVoiceVisemeQueue();
    cancelPiperWorkerRun(cancelledRunId);
    cancelKittenWorkerRun(cancelledRunId);
    if (typeof state.activePauseCancel === 'function') {
      const cancelPause = state.activePauseCancel;
      state.activePauseCancel = null;
      cancelPause();
    }
    if (typeof state.activeStopAudio === 'function') {
      const stopFn = state.activeStopAudio;
      state.activeStopAudio = null;
      stopFn();
    }
    if (typeof state.activeBrowserSpeechResolve === 'function') {
      const resolveBrowser = state.activeBrowserSpeechResolve;
      state.activeBrowserSpeechResolve = null;
      resolveBrowser();
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    state.isSpeaking = false;
    state.activeSpeedTest = false;
    markVoiceDelaySpeechRunInterrupted(cancelledRunId);
    updateStatusLine();
    updatePiperUI();
  }

  function speakWithBrowserSynthesis(cleanText, runId, options = {}) {
    if (runId === state.speechRunId) {
      state.piperAudioActive = false;
    }
    if (!('speechSynthesis' in window) || !cleanText || runId !== state.speechRunId) {
      state.isSpeaking = false;
      updateStatusLine();
      updatePiperUI();
      return Promise.resolve();
    }

    return new Promise((resolveDone) => {
      let settled = false;
      const finishDone = () => {
        if (settled) return;
        settled = true;
        if (state.activeBrowserSpeechResolve === finishDone) {
          state.activeBrowserSpeechResolve = null;
        }
        resolveDone();
      };
      state.activeBrowserSpeechResolve = finishDone;

      window.speechSynthesis.cancel();

      const segments =
        window.PaulineSpeech && typeof window.PaulineSpeech.segmentExpressiveSpeech === 'function'
          ? window.PaulineSpeech.segmentExpressiveSpeech(cleanText, options.emotion)
          : [{ text: cleanText, kind: 'statement', audioProfile: { baseRate: 1.0 } }];

      const preferredVoice = selectBestFrenchVoice();
      const emotionKey = String(options.emotion || 'neutre').toLowerCase();
      let idx = 0;

      const speakNext = () => {
        if (runId !== state.speechRunId) {
          finishDone();
          return;
        }
        if (idx >= segments.length) {
          state.isSpeaking = false;
          updateStatusLine();
          updatePiperUI();
          finishDone();
          return;
        }

        const seg = segments[idx];
        idx += 1;
        const utterance = new SpeechSynthesisUtterance(seg.text);
        const baseBrowserRate =
          emotionKey === 'tristesse' || emotionKey === 'tendresse' || emotionKey === 'amour'
            ? 0.88
            : emotionKey === 'joie' || emotionKey === 'rire' || emotionKey === 'surprise'
              ? 0.96
              : 0.92;
        utterance.rate = Math.max(
          0.78,
          Math.min(1.08, baseBrowserRate * (seg.audioProfile ? seg.audioProfile.baseRate : 1))
        );
        utterance.pitch =
          seg.kind === 'question'
            ? 1.07
            : seg.kind === 'exclamation'
              ? 1.04
              : emotionKey === 'tristesse'
                ? 0.94
                : 1.0;
        utterance.lang = preferredVoice ? preferredVoice.lang || 'fr-CA' : 'fr-CA';
        if (preferredVoice) {
          utterance.voice = preferredVoice;
        }

        utterance.onstart = () => {
          if (runId !== state.speechRunId) {
            window.speechSynthesis.cancel();
            finishDone();
            return;
          }
          state.isSpeaking = true;
          updateStatusLine();
          updatePiperUI();
        };
        utterance.onend = () => {
          if (runId !== state.speechRunId) {
            finishDone();
            return;
          }
          speakNext();
        };
        utterance.onerror = () => {
          if (runId === state.speechRunId) {
            state.isSpeaking = false;
            updateStatusLine();
            updatePiperUI();
          }
          finishDone();
        };

        try {
          window.speechSynthesis.speak(utterance);
        } catch {
          if (runId === state.speechRunId) {
            state.isSpeaking = false;
            updateStatusLine();
            updatePiperUI();
          }
          finishDone();
        }
      };

      speakNext();
    });
  }

  const mainEpochBaseMs =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? typeof performance.timeOrigin === 'number'
        ? performance.timeOrigin
        : Date.now() - performance.now()
      : Date.now();

  function getHighResNowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function nowEpochMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return typeof performance.timeOrigin === 'number'
        ? performance.timeOrigin + performance.now()
        : mainEpochBaseMs + performance.now();
    }
    return Date.now();
  }

  function classifyPiperDiagCause(diagRun) {
    const segs = Array.isArray(diagRun.segments) ? diagRun.segments : [];
    const maxUnderrunMs = Number(diagRun.maxUnderrunMs || 0);
    const hasSessionCold = segs.some((s) => s.sessionCold) || Boolean(diagRun.sessionColdBeforeBatch);
    const hasPhonemizerCold = segs.some((s) => s.phonemizerCold);
    const maxEnsureMs = Math.max(
      Number(diagRun.workerEnsureMs || 0),
      Number(diagRun.ensureSessionBeforePhonemizeMs || 0),
      ...segs.map((s) => Number(s.ensureSessionMs || 0))
    );
    const maxTransitMs = Math.max(
      Number(diagRun.mainToWorkerPhonemizeMs || 0),
      ...segs.map((s) => Math.max(Number(s.mainToWorkerMs || 0), Number(s.workerToMainMs || 0)))
    );
    const underrunSegs = segs.filter((s) => Number(s.audioUnderrunMs || 0) > 40);
    const hadReadyBeforePrevEndUnderrun = underrunSegs.some(
      (s) => s.readyBeforePrevEnd && Number(s.audioUnderrunMs || 0) > 40
    );
    const maxClockDriftMs = Math.max(
      0,
      ...segs.map((s) => Math.abs(Number(s.webAudioClockDriftMs || 0)))
    );
    const hadSuspendedAudioCtx =
      diagRun.audioCtxStateStart === 'suspended' ||
      segs.some((s) => s.audioCtxState && s.audioCtxState !== 'running');
    const anySlowCompute = segs.some((s) => s.slowerThanAudio);

    if (hasSessionCold || hasPhonemizerCold || maxEnsureMs > 150 || maxTransitMs > 250) {
      return maxUnderrunMs > 40 ? 'REVEIL_WORKER' : 'REVEIL_WORKER_ABSORBE';
    }
    if (maxUnderrunMs <= 40) {
      return anySlowCompute ? 'FLUIDE_TENDU' : 'FLUIDE';
    }
    if (hadReadyBeforePrevEndUnderrun || (hadSuspendedAudioCtx && maxClockDriftMs > 150)) {
      return 'PLANIFICATION_WEBAUDIO';
    }
    if (Number(diagRun.phonemizeBatchTotalMs || 0) > 700 && underrunSegs.length === 0) {
      return 'PHONEMISATION';
    }
    return anySlowCompute ? 'ATTENTE_ONNX' : 'MIXTE';
  }

  function formatSinglePiperDiagRun(run) {
    const voiceLabel = run.voiceId || DEFAULT_PIPER_VOICE_ID;
    const rateLabel = run.sampleRate ? run.sampleRate + ' Hz' : '22050 Hz';
    const testLabel = run.testLabel ? ' · ' + run.testLabel : '';
    const globalOnnxRtf = Number(run.globalOnnxRtf || 0).toFixed(2);
    const globalComputeRtf = Number(run.globalComputeRtf || 0).toFixed(2);
    const prebufferedSuffix =
      Number(run.prebufferedChunks) > 0
        ? ` | prebufferedChunks=${Number(run.prebufferedChunks)}` +
          ` | prebufWait=${Number(run.prebufferWaitMs || 0).toFixed(0)}ms` +
          (run.prebufferDecisionReason
            ? ` (${run.prebufferDecisionReason}${run.prebufferTimedOut ? ', timeout' : ''})`
            : '') +
          (Number(run.seg0EffectiveAudioMs) > 0
            ? ` | seg0Audio=${Number(run.seg0EffectiveAudioMs).toFixed(0)}ms`
            : '') +
          (typeof run.seg1OnnxMs === 'number'
            ? ` | seg1Onnx=${run.seg1OnnxMs.toFixed(0)}ms`
            : '') +
          (typeof run.seg1RemainingAfterPrebufferMs === 'number'
            ? ` | seg1Restant=${run.seg1RemainingAfterPrebufferMs.toFixed(0)}ms`
            : '')
        : '';
    const header =
      `[Run #${run.runId} · ${run.timeLabel} · ${voiceLabel} (${rateLabel}) · ${run.segments.length} seg · ${run.emotion || 'neutre'}${testLabel}]\n` +
      `Cause probable : ${run.likelyCause}\n` +
      `RTF global : ONNX=${globalOnnxRtf} | Total(phon+ONNX)=${globalComputeRtf} | ` +
      `Trou audio max : ${run.maxUnderrunMs.toFixed(0)} ms (total ${run.totalUnderrunMs.toFixed(0)} ms)\n` +
      `Audio total : ${(run.totalAudioMs / 1000).toFixed(2)} s | ` +
      `ONNX total : ${(run.totalOnnxMs / 1000).toFixed(2)} s | ` +
      `Phoném. lot : ${Number(run.phonemizeBatchTotalMs || 0).toFixed(1)} ms\n` +
      `Worker : ensure=${Number(run.workerEnsureMs || 0).toFixed(1)} ms, ` +
      `uptime=${((run.workerUptimeMs || 0) / 1000).toFixed(1)} s, ` +
      `sessionCold=${run.sessionColdBeforeBatch ? 'oui' : 'non'} | ` +
      `AudioCtx=${run.audioCtxStateStart} (baseLat=${run.audioBaseLatencyMs}ms)\n` +
      `Segments plus lents que temps réel (RTF>1) : ${run.slowSegmentCount}/${run.segments.length}${prebufferedSuffix}`;

    const lines = run.segments.map((s) => {
      const slowFlag = s.slowerThanAudio ? ' [LENT>AUDIO]' : '';
      const gapFlag = s.audioUnderrunMs > 40 ? ` [TROU ${s.audioUnderrunMs.toFixed(0)}ms]` : '';
      const coldFlag = s.sessionCold || s.phonemizerCold ? ' [COLD]' : '';
      return (
        `  #${s.idx} (${s.kind}, ${s.chars} car, ${s.phonemeCount} ids)${slowFlag}${gapFlag}${coldFlag}\n` +
        `     phon=${s.phonemizeMs.toFixed(1)}ms | qWait=${s.onnxQueueWaitMs.toFixed(0)}ms | ` +
        `onnx=${s.onnxInferenceMs.toFixed(0)}ms | pcm=${s.scheduledAudioMs.toFixed(0)}ms | ` +
        `RTF=${s.rtf.toFixed(2)}\n` +
        `     fileAvant=${s.queueBufferedBeforeSec.toFixed(2)}s -> fileApres=${s.queueBufferedAfterSec.toFixed(2)}s | ` +
        `resteFinPrev=${s.queueRemainingSecAtPrevEnd.toFixed(2)}s | ` +
        `retardDispoApresFin=${s.readyDelayAfterPrevEndMs.toFixed(0)}ms | ` +
        `trouWebAudio=${s.audioUnderrunMs.toFixed(0)}ms | transitW=${(s.mainToWorkerMs + s.workerToMainMs).toFixed(1)}ms`
      );
    });

    return header + '\n' + lines.join('\n');
  }

  function formatPiperDiagReport() {
    const runs = state.piper.diagRuns;
    if (!runs || runs.length === 0) {
      return 'Aucune mesure Piper enregistrée pour le moment.';
    }
    const activeSpec = getActivePiperVoiceSpec();
    const meta =
      `Diagnostic Piper (anonymisé — aucun texte ni donnée personnelle)\n` +
      `Appareil/UA : ${navigator.userAgent}\n` +
      `Modèle actif : ${activeSpec.id} (${activeSpec.sampleRateLabel}) | ORT ${ORT_VERSION} mono-thread | Lookahead=${PIPER_LOOKAHEAD_CHUNKS}\n` +
      `----------------------------------------\n`;
    return meta + runs.slice().reverse().map(formatSinglePiperDiagRun).join('\n\n');
  }

  function renderPiperDiagUI() {
    if (!els.piperDiagBox || !els.piperDiagCausePill) return;
    const runs = state.piper.diagRuns;
    if (!runs || runs.length === 0) {
      els.piperDiagCausePill.textContent = 'Aucune mesure';
      els.piperDiagCausePill.classList.remove('warn', 'ok');
      els.piperDiagBox.textContent = 'Aucune mesure Piper enregistrée pour le moment.';
      return;
    }
    const latest = runs[runs.length - 1];
    const rtfText = Number(latest.globalOnnxRtf || 0).toFixed(2);
    els.piperDiagCausePill.textContent =
      latest.maxUnderrunMs > 40
        ? `${latest.likelyCause} · RTF ${rtfText} (${latest.maxUnderrunMs.toFixed(0)} ms)`
        : `${latest.likelyCause} · RTF ${rtfText}`;
    els.piperDiagCausePill.classList.toggle('warn', latest.maxUnderrunMs > 40);
    els.piperDiagCausePill.classList.toggle('ok', latest.maxUnderrunMs <= 40);
    els.piperDiagBox.textContent = formatPiperDiagReport();
  }

  function recordPiperDiagRun(diagRun) {
    const segs = diagRun.segments;
    diagRun.totalAudioMs = segs.reduce((acc, s) => acc + Number(s.scheduledAudioMs || 0), 0);
    diagRun.rawTotalAudioMs = segs.reduce((acc, s) => acc + Number(s.rawPcmMs || 0), 0);
    diagRun.totalOnnxMs = segs.reduce((acc, s) => acc + Number(s.onnxInferenceMs || 0), 0);
    diagRun.totalUnderrunMs = segs.reduce((acc, s) => acc + Number(s.audioUnderrunMs || 0), 0);
    diagRun.maxUnderrunMs = segs.reduce((mx, s) => Math.max(mx, Number(s.audioUnderrunMs || 0)), 0);
    diagRun.slowSegmentCount = segs.filter((s) => s.slowerThanAudio).length;
    diagRun.globalOnnxRtf =
      diagRun.totalAudioMs > 0 ? Number((diagRun.totalOnnxMs / diagRun.totalAudioMs).toFixed(3)) : 0;
    diagRun.rawOnnxRtf =
      diagRun.rawTotalAudioMs > 0
        ? Number((diagRun.totalOnnxMs / diagRun.rawTotalAudioMs).toFixed(3))
        : 0;
    const totalComputeMs = diagRun.totalOnnxMs + Number(diagRun.phonemizeBatchTotalMs || 0);
    diagRun.globalComputeRtf =
      diagRun.totalAudioMs > 0 ? Number((totalComputeMs / diagRun.totalAudioMs).toFixed(3)) : 0;
    diagRun.likelyCause = classifyPiperDiagCause(diagRun);

    state.piper.diagRuns.push(diagRun);
    if (state.piper.diagRuns.length > 6) {
      state.piper.diagRuns.shift();
    }
    console.info('[Pauline Piper Diag]\n' + formatSinglePiperDiagRun(diagRun));
    renderPiperDiagUI();
  }

  const APP_BUILD_ID = 'p8b1-app-20261218';
  const VOICE_DELAY_TRACE_MAX = 5;
  const VOICE_DELAY_STALE_T0_MAX_MS = 30000;

  function hashTextSignatureStep(hash, text) {
    let h = hash >>> 0;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function summarizeRecognitionResults(event) {
    const results = event && event.results;
    if (!results || typeof results.length !== 'number') {
      return {
        nonEmpty: false,
        textLen: 0,
        textSig: null,
        hasFinalSegment: false,
        hasInterimSegment: false,
        allAcceptedFinal: false,
        resolvedFinalStatus: null,
        hasFinal: false,
        finalSig: null,
        finalSegmentsSig: null,
      };
    }
    let textHash = 2166136261;
    let finalHash = 2166136261;
    let textLen = 0;
    let hasFinalSegment = false;
    let hasInterimSegment = false;
    let sawUncertainSlot = false;
    let lastAcceptedSlotIsFinal = null;
    for (let i = 0; i < results.length; i += 1) {
      const res = typeof results.item === 'function' ? results.item(i) : results[i];
      if (!res) continue;
      const alt0 = typeof res.item === 'function' ? res.item(0) : res[0];
      const normalized = alt0 && alt0.transcript ? String(alt0.transcript).trim() : '';
      if (!normalized) continue;
      textLen += normalized.length;
      textHash = hashTextSignatureStep(textHash, i + ':' + normalized + '|');
      if (typeof res.isFinal !== 'boolean') {
        sawUncertainSlot = true;
        hasInterimSegment = true;
        lastAcceptedSlotIsFinal = null;
      } else if (res.isFinal) {
        hasFinalSegment = true;
        lastAcceptedSlotIsFinal = true;
        finalHash = hashTextSignatureStep(finalHash, i + ':F:' + normalized + '|');
      } else {
        hasInterimSegment = true;
        lastAcceptedSlotIsFinal = false;
      }
    }
    if (textLen === 0) {
      return {
        nonEmpty: false,
        textLen: 0,
        textSig: null,
        hasFinalSegment: false,
        hasInterimSegment: false,
        allAcceptedFinal: false,
        resolvedFinalStatus: null,
        hasFinal: false,
        finalSig: null,
        finalSegmentsSig: null,
      };
    }
    const resolvedFinalStatus = sawUncertainSlot
      ? null
      : lastAcceptedSlotIsFinal === true && hasFinalSegment && !hasInterimSegment
        ? true
        : lastAcceptedSlotIsFinal === false || hasInterimSegment
          ? false
          : null;
    const allAcceptedFinal = resolvedFinalStatus === true;
    return {
      nonEmpty: true,
      textLen,
      textSig: textHash,
      hasFinalSegment,
      hasInterimSegment,
      allAcceptedFinal,
      resolvedFinalStatus,
      hasFinal: allAcceptedFinal,
      finalSig: allAcceptedFinal ? textHash : null,
      finalSegmentsSig: hasFinalSegment ? finalHash : null,
    };
  }

  function resetVoiceDelayCapture() {
    state.voicePendingResultOutcome = null;
    state.voiceDelayCapture = {
      activeRecId: null,
      speechStartPerfMs: null,
      speechStartRecId: null,
      lastSpeechEndPerfMs: null,
      lastSpeechEndRecId: null,
      pendingEchoSpeechEndPerfMs: null,
      pendingEchoSpeechEndRecId: null,
      lastAnyResultPerfMs: null,
      lastAnyResultRecId: null,
      lastChangedResultPerfMs: null,
      lastChangedResultRecId: null,
      lastFinalResultPerfMs: null,
      lastFinalResultRecId: null,
      lastTextSig: null,
      lastTextLen: 0,
      lastFinalSig: null,
      sttRestartCountSinceT0: 0,
      hadSpeechStartBeforeT1: false,
      acceptedResultInCurrentUtterance: false,
      echoRejectedInCurrentBurst: false,
      lastHasFinalSegment: false,
      lastHasInterimSegment: false,
      lastAllAcceptedFinal: false,
      lastResolvedFinalStatus: null,
      scheduledSilenceDelayMs: null,
      scheduledResolvedIsFinal: null,
      scheduledSilenceCategory: null,
      scheduledSilenceRecId: null,
      scheduledSilencePerfMs: null,
      scheduledSilenceReason: null,
      voiceBuildId: null,
    };
  }

  function snapshotAndResetVoiceDelayCapture() {
    const prev = state.voiceDelayCapture || {};
    const snap = {
      activeRecId: typeof prev.activeRecId === 'number' ? prev.activeRecId : null,
      speechStartPerfMs: typeof prev.speechStartPerfMs === 'number' ? prev.speechStartPerfMs : null,
      speechStartRecId: typeof prev.speechStartRecId === 'number' ? prev.speechStartRecId : null,
      lastSpeechEndPerfMs:
        typeof prev.lastSpeechEndPerfMs === 'number' ? prev.lastSpeechEndPerfMs : null,
      lastSpeechEndRecId:
        typeof prev.lastSpeechEndRecId === 'number' ? prev.lastSpeechEndRecId : null,
      lastAnyResultPerfMs:
        typeof prev.lastAnyResultPerfMs === 'number' ? prev.lastAnyResultPerfMs : null,
      lastAnyResultRecId:
        typeof prev.lastAnyResultRecId === 'number' ? prev.lastAnyResultRecId : null,
      lastChangedResultPerfMs:
        typeof prev.lastChangedResultPerfMs === 'number' ? prev.lastChangedResultPerfMs : null,
      lastChangedResultRecId:
        typeof prev.lastChangedResultRecId === 'number' ? prev.lastChangedResultRecId : null,
      lastFinalResultPerfMs:
        typeof prev.lastFinalResultPerfMs === 'number' ? prev.lastFinalResultPerfMs : null,
      lastFinalResultRecId:
        typeof prev.lastFinalResultRecId === 'number' ? prev.lastFinalResultRecId : null,
      sttRestartCountSinceT0: Number(prev.sttRestartCountSinceT0 || 0),
      hadSpeechStartBeforeT1: Boolean(prev.hadSpeechStartBeforeT1),
      lastHasFinalSegment: Boolean(prev.lastHasFinalSegment),
      lastHasInterimSegment: Boolean(prev.lastHasInterimSegment),
      lastAllAcceptedFinal: Boolean(prev.lastAllAcceptedFinal),
      lastResolvedFinalStatus:
        typeof prev.lastResolvedFinalStatus === 'boolean' ? prev.lastResolvedFinalStatus : null,
      scheduledSilenceDelayMs:
        typeof prev.scheduledSilenceDelayMs === 'number' ? prev.scheduledSilenceDelayMs : null,
      scheduledResolvedIsFinal:
        typeof prev.scheduledResolvedIsFinal === 'boolean' ? prev.scheduledResolvedIsFinal : null,
      scheduledSilenceCategory:
        typeof prev.scheduledSilenceCategory === 'string' ? prev.scheduledSilenceCategory : null,
      scheduledSilenceRecId:
        typeof prev.scheduledSilenceRecId === 'number' ? prev.scheduledSilenceRecId : null,
      scheduledSilencePerfMs:
        typeof prev.scheduledSilencePerfMs === 'number' ? prev.scheduledSilencePerfMs : null,
      scheduledSilenceReason:
        typeof prev.scheduledSilenceReason === 'string' ? prev.scheduledSilenceReason : null,
      voiceBuildId: typeof prev.voiceBuildId === 'string' ? prev.voiceBuildId : null,
    };
    resetVoiceDelayCapture();
    return snap;
  }

  function getVoiceTelemetrySnapshot() {
    if (typeof state.voiceTelemetryProvider === 'function') {
      try {
        return state.voiceTelemetryProvider() || null;
      } catch {
        return null;
      }
    }
    return null;
  }

  function isVoiceEchoGuardActive() {
    if (state.isSpeaking) return true;
    const tel = getVoiceTelemetrySnapshot();
    if (!tel) return false;
    if (tel.phase === 'speaking') return true;
    const nowMs = typeof tel.nowMs === 'number' ? tel.nowMs : Date.now();
    return (
      typeof tel.echoGuardUntilMs === 'number' &&
      tel.echoGuardUntilMs > 0 &&
      nowMs < tel.echoGuardUntilMs
    );
  }

  function isVoiceListeningPhaseActive() {
    const tel = getVoiceTelemetrySnapshot();
    if (!tel) return !state.isSpeaking;
    return tel.phase === 'listening';
  }

  function getInstrumentedSpeechRecognitionCtor() {
    const BaseCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!BaseCtor) return null;

    return function InstrumentedSpeechRecognition(...args) {
      const target = new BaseCtor(...args);
      const userHandlers = Object.create(null);
      const recognitionInstanceId = (state.voiceDelayRecognitionSeq += 1);
      let instanceClosed = false;

      const initCap = state.voiceDelayCapture;
      if (initCap) {
        initCap.activeRecId = recognitionInstanceId;
        initCap.lastTextSig = null;
        initCap.lastTextLen = 0;
        initCap.lastFinalSig = null;
        initCap.acceptedResultInCurrentUtterance = false;
        initCap.echoRejectedInCurrentBurst = false;
        if (initCap.speechStartRecId !== null && initCap.speechStartRecId !== recognitionInstanceId) {
          initCap.speechStartPerfMs = null;
          initCap.speechStartRecId = null;
        }
        if (
          initCap.pendingEchoSpeechEndRecId !== null &&
          initCap.pendingEchoSpeechEndRecId !== recognitionInstanceId
        ) {
          initCap.pendingEchoSpeechEndPerfMs = null;
          initCap.pendingEchoSpeechEndRecId = null;
        }
        if (
          initCap.lastSpeechEndPerfMs !== null &&
          initCap.lastSpeechEndRecId !== null &&
          initCap.lastSpeechEndRecId !== recognitionInstanceId
        ) {
          initCap.sttRestartCountSinceT0 = Number(initCap.sttRestartCountSinceT0 || 0) + 1;
        }
      }

      const handleSpeechStart = () => {
        if (instanceClosed || state.isSpeaking) return;
        if (!isVoiceListeningPhaseActive()) return;
        const cap = state.voiceDelayCapture;
        cap.activeRecId = recognitionInstanceId;
        cap.speechStartPerfMs = getHighResNowMs();
        cap.speechStartRecId = recognitionInstanceId;
        cap.pendingEchoSpeechEndPerfMs = null;
        cap.pendingEchoSpeechEndRecId = null;
        cap.lastSpeechEndPerfMs = null;
        cap.lastSpeechEndRecId = null;
        cap.sttRestartCountSinceT0 = 0;
        cap.acceptedResultInCurrentUtterance = false;
        cap.echoRejectedInCurrentBurst = false;
        cap.lastHasFinalSegment = false;
        cap.lastHasInterimSegment = false;
        cap.lastAllAcceptedFinal = false;
        cap.lastResolvedFinalStatus = null;
        cap.scheduledSilenceDelayMs = null;
        cap.scheduledResolvedIsFinal = null;
        cap.scheduledSilenceCategory = null;
        cap.scheduledSilenceRecId = null;
        cap.scheduledSilencePerfMs = null;
        cap.scheduledSilenceReason = null;
        if (cap.lastAnyResultRecId !== null && cap.lastAnyResultRecId !== recognitionInstanceId) {
          cap.lastAnyResultPerfMs = null;
          cap.lastAnyResultRecId = null;
          cap.hadSpeechStartBeforeT1 = false;
        }
        if (
          cap.lastChangedResultRecId !== null &&
          cap.lastChangedResultRecId !== recognitionInstanceId
        ) {
          cap.lastChangedResultPerfMs = null;
          cap.lastChangedResultRecId = null;
        }
        if (
          cap.lastFinalResultRecId !== null &&
          cap.lastFinalResultRecId !== recognitionInstanceId
        ) {
          cap.lastFinalResultPerfMs = null;
          cap.lastFinalResultRecId = null;
        }
      };

      const handleSpeechEnd = () => {
        if (instanceClosed || state.isSpeaking) return;
        if (!isVoiceListeningPhaseActive()) return;
        const cap = state.voiceDelayCapture;
        const endPerfMs = getHighResNowMs();
        if (isVoiceEchoGuardActive() && !cap.acceptedResultInCurrentUtterance) {
          if (cap.echoRejectedInCurrentBurst) {
            return;
          }
          cap.pendingEchoSpeechEndPerfMs = endPerfMs;
          cap.pendingEchoSpeechEndRecId = recognitionInstanceId;
          return;
        }
        cap.pendingEchoSpeechEndPerfMs = null;
        cap.pendingEchoSpeechEndRecId = null;
        cap.lastSpeechEndPerfMs = endPerfMs;
        cap.lastSpeechEndRecId = recognitionInstanceId;
        cap.sttRestartCountSinceT0 = 0;
      };

      const recordAcceptedResultMetrics = (resultPerfMs, summary) => {
        const cap = state.voiceDelayCapture;
        if (
          cap.pendingEchoSpeechEndPerfMs !== null &&
          cap.pendingEchoSpeechEndRecId === recognitionInstanceId &&
          cap.lastSpeechEndPerfMs === null &&
          !cap.echoRejectedInCurrentBurst &&
          resultPerfMs - cap.pendingEchoSpeechEndPerfMs <= 2500
        ) {
          cap.lastSpeechEndPerfMs = cap.pendingEchoSpeechEndPerfMs;
          cap.lastSpeechEndRecId = recognitionInstanceId;
          cap.sttRestartCountSinceT0 = 0;
        }
        cap.pendingEchoSpeechEndPerfMs = null;
        cap.pendingEchoSpeechEndRecId = null;
        cap.acceptedResultInCurrentUtterance = true;
        cap.echoRejectedInCurrentBurst = false;

        if (cap.lastAnyResultRecId !== null && cap.lastAnyResultRecId !== recognitionInstanceId) {
          cap.lastAnyResultPerfMs = null;
          cap.lastAnyResultRecId = null;
          cap.lastChangedResultPerfMs = null;
          cap.lastChangedResultRecId = null;
          cap.lastFinalResultPerfMs = null;
          cap.lastFinalResultRecId = null;
          cap.lastTextSig = null;
          cap.lastTextLen = 0;
          cap.lastFinalSig = null;
          cap.lastHasFinalSegment = false;
          cap.lastHasInterimSegment = false;
          cap.lastAllAcceptedFinal = false;
          cap.lastResolvedFinalStatus = null;
        }

        const hasInterimSeg = Boolean(summary.hasInterimSegment);
        const allFinal =
          typeof summary.allAcceptedFinal === 'boolean'
            ? summary.allAcceptedFinal
            : Boolean(summary.hasFinal && !hasInterimSeg);
        const hasFinalSeg =
          typeof summary.hasFinalSegment === 'boolean'
            ? summary.hasFinalSegment
            : Boolean(summary.hasFinal);
        const resolvedFinal =
          typeof summary.resolvedFinalStatus === 'boolean'
            ? summary.resolvedFinalStatus
            : summary.resolvedFinalStatus === null
              ? null
              : allFinal;

        cap.lastHasFinalSegment = hasFinalSeg;
        cap.lastHasInterimSegment = hasInterimSeg;
        cap.lastAllAcceptedFinal = allFinal;
        cap.lastResolvedFinalStatus = resolvedFinal;
        if (typeof summary.voiceBuildId === 'string' && summary.voiceBuildId) {
          cap.voiceBuildId = summary.voiceBuildId;
        }

        cap.hadSpeechStartBeforeT1 = Boolean(
          cap.speechStartPerfMs !== null && cap.speechStartRecId === recognitionInstanceId
        );
        cap.lastAnyResultPerfMs = resultPerfMs;
        cap.lastAnyResultRecId = recognitionInstanceId;
        if (summary.textSig !== cap.lastTextSig || summary.textLen !== cap.lastTextLen) {
          cap.lastTextSig = summary.textSig;
          cap.lastTextLen = summary.textLen;
          cap.lastChangedResultPerfMs = resultPerfMs;
          cap.lastChangedResultRecId = recognitionInstanceId;
        }
        if (allFinal) {
          cap.lastFinalSig = summary.finalSig || summary.textSig;
          cap.lastFinalResultPerfMs = resultPerfMs;
          cap.lastFinalResultRecId = recognitionInstanceId;
        } else {
          cap.lastFinalSig = null;
          cap.lastFinalResultPerfMs = null;
          cap.lastFinalResultRecId = null;
        }
      };

      const makeResultWrapper = (userFn) => (event) => {
        if (instanceClosed) {
          return undefined;
        }
        const resultPerfMs = getHighResNowMs();
        state.voicePendingResultOutcome = null;
        let ret;
        if (typeof userFn === 'function') {
          ret = userFn.call(target, event);
        }
        const outcome = state.voicePendingResultOutcome;
        state.voicePendingResultOutcome = null;

        if (instanceClosed || state.isSpeaking) {
          return ret;
        }

        const cap = state.voiceDelayCapture;
        if (outcome) {
          if (!outcome.accepted) {
            if (outcome.rejectedAsEcho) {
              cap.echoRejectedInCurrentBurst = true;
              if (
                cap.speechStartRecId === recognitionInstanceId &&
                !cap.acceptedResultInCurrentUtterance
              ) {
                cap.speechStartPerfMs = null;
                cap.speechStartRecId = null;
              }
              if (cap.pendingEchoSpeechEndRecId === recognitionInstanceId) {
                cap.pendingEchoSpeechEndPerfMs = null;
                cap.pendingEchoSpeechEndRecId = null;
              }
            }
            return ret;
          }
          if (!isVoiceListeningPhaseActive()) {
            return ret;
          }
          recordAcceptedResultMetrics(resultPerfMs, outcome);
          return ret;
        }

        if (!isVoiceListeningPhaseActive() || isVoiceEchoGuardActive()) {
          return ret;
        }
        const info = summarizeRecognitionResults(event);
        if (info.nonEmpty) {
          recordAcceptedResultMetrics(resultPerfMs, info);
        }
        return ret;
      };

      const makeEndWrapper = (userFn) => (...evtArgs) => {
        let ret;
        if (typeof userFn === 'function') {
          ret = userFn.apply(target, evtArgs);
        }
        instanceClosed = true;
        return ret;
      };

      try {
        target.onspeechstart = function onSpeechStartHook(...evtArgs) {
          handleSpeechStart();
          if (typeof userHandlers.onspeechstart === 'function') {
            return userHandlers.onspeechstart.apply(target, evtArgs);
          }
          return undefined;
        };
      } catch {
        // Ignore if SpeechRecognition property assignment is blocked
      }

      try {
        target.onspeechend = function onSpeechEndHook(...evtArgs) {
          handleSpeechEnd();
          if (typeof userHandlers.onspeechend === 'function') {
            return userHandlers.onspeechend.apply(target, evtArgs);
          }
          return undefined;
        };
      } catch {
        // Ignore if SpeechRecognition property assignment is blocked
      }

      try {
        target.onresult = makeResultWrapper(null);
      } catch {
        // Ignore if SpeechRecognition property assignment is blocked
      }

      try {
        target.onend = makeEndWrapper(null);
      } catch {
        // Ignore if SpeechRecognition property assignment is blocked
      }

      return new Proxy(target, {
        get(obj, prop) {
          if (
            prop === 'onspeechstart' ||
            prop === 'onspeechend' ||
            prop === 'onresult' ||
            prop === 'onend'
          ) {
            return Object.prototype.hasOwnProperty.call(userHandlers, prop)
              ? userHandlers[prop]
              : null;
          }
          if (prop === 'recognitionInstanceId') {
            return recognitionInstanceId;
          }
          if (prop === 'start') {
            return (...startArgs) => {
              instanceClosed = false;
              return obj.start(...startArgs);
            };
          }
          if (prop === 'abort') {
            return (...abortArgs) => {
              instanceClosed = true;
              return obj.abort(...abortArgs);
            };
          }
          if (prop === 'stop') {
            return (...stopArgs) => {
              if (userHandlers.onresult === null) {
                instanceClosed = true;
              }
              return obj.stop(...stopArgs);
            };
          }
          const val = obj[prop];
          return typeof val === 'function' ? val.bind(obj) : val;
        },
        set(obj, prop, value) {
          if (prop === 'onspeechstart') {
            userHandlers.onspeechstart = typeof value === 'function' ? value : null;
            obj.onspeechstart =
              typeof value === 'function'
                ? function onSpeechStartWrapped(...evtArgs) {
                    handleSpeechStart();
                    if (typeof userHandlers.onspeechstart === 'function') {
                      return userHandlers.onspeechstart.apply(obj, evtArgs);
                    }
                    return undefined;
                  }
                : null;
            return true;
          }
          if (prop === 'onspeechend') {
            userHandlers.onspeechend = typeof value === 'function' ? value : null;
            obj.onspeechend =
              typeof value === 'function'
                ? function onSpeechEndWrapped(...evtArgs) {
                    handleSpeechEnd();
                    if (typeof userHandlers.onspeechend === 'function') {
                      return userHandlers.onspeechend.apply(obj, evtArgs);
                    }
                    return undefined;
                  }
                : null;
            return true;
          }
          if (prop === 'onresult') {
            userHandlers.onresult = typeof value === 'function' ? value : null;
            obj.onresult =
              typeof value === 'function' ? makeResultWrapper(userHandlers.onresult) : null;
            return true;
          }
          if (prop === 'onend') {
            userHandlers.onend = typeof value === 'function' ? value : null;
            obj.onend = typeof value === 'function' ? makeEndWrapper(userHandlers.onend) : null;
            return true;
          }
          obj[prop] = value;
          return true;
        },
      });
    };
  }

  function formatVoiceDelayTimeLabel(nowDate) {
    if (!APP_PARIS_HMS_FORMATTER) return '';
    try {
      return APP_PARIS_HMS_FORMATTER.format(nowDate);
    } catch {
      return '';
    }
  }

  function roundPerfDeltaMs(startMs, endMs) {
    if (typeof startMs !== 'number' || typeof endMs !== 'number') return null;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
    return Number((endMs - startMs).toFixed(1));
  }

  function createVoiceTurnTrace({ turnId, t2aPerfMs, sttSnap, userTextChars }) {
    const snap = sttSnap || {};
    const sttRestartCountSinceT0 = Number(snap.sttRestartCountSinceT0 || 0);
    const hadSpeechStartBeforeT1 = Boolean(snap.hadSpeechStartBeforeT1);

    let t1PerfMs = null;
    let t1Source = 'unavailable';
    let t1RecId = null;
    let t1IsFinal = false;
    if (typeof snap.lastFinalResultPerfMs === 'number') {
      t1PerfMs = snap.lastFinalResultPerfMs;
      t1Source = 'isFinal';
      t1RecId = typeof snap.lastFinalResultRecId === 'number' ? snap.lastFinalResultRecId : null;
      t1IsFinal = true;
    } else if (typeof snap.lastChangedResultPerfMs === 'number') {
      t1PerfMs = snap.lastChangedResultPerfMs;
      t1Source = 'last_result_interim';
      t1RecId = typeof snap.lastChangedResultRecId === 'number' ? snap.lastChangedResultRecId : null;
      t1IsFinal = false;
    } else if (typeof snap.lastAnyResultPerfMs === 'number') {
      t1PerfMs = snap.lastAnyResultPerfMs;
      t1Source = 'last_result_interim';
      t1RecId = typeof snap.lastAnyResultRecId === 'number' ? snap.lastAnyResultRecId : null;
      t1IsFinal = false;
    }

    let rawT0PerfMs = null;
    let rawT0Source = 'unavailable';
    let rawT0RecId = null;
    if (typeof snap.lastSpeechEndPerfMs === 'number') {
      rawT0PerfMs = snap.lastSpeechEndPerfMs;
      rawT0Source = 'onspeechend';
      rawT0RecId = typeof snap.lastSpeechEndRecId === 'number' ? snap.lastSpeechEndRecId : null;
    } else if (typeof snap.lastChangedResultPerfMs === 'number') {
      rawT0PerfMs = snap.lastChangedResultPerfMs;
      rawT0Source = 'last_changed_result';
      rawT0RecId =
        typeof snap.lastChangedResultRecId === 'number' ? snap.lastChangedResultRecId : null;
    } else if (typeof snap.lastAnyResultPerfMs === 'number') {
      rawT0PerfMs = snap.lastAnyResultPerfMs;
      rawT0Source = 'last_any_result';
      rawT0RecId = typeof snap.lastAnyResultRecId === 'number' ? snap.lastAnyResultRecId : null;
    }

    let t0PerfMs = rawT0PerfMs;
    let t0Source = rawT0Source;
    const t0RecId = rawT0RecId;
    let t0T1Valid = false;
    let t0T1InvalidReason = null;

    if (rawT0PerfMs === null && t1PerfMs === null) {
      t0T1Valid = false;
      t0T1InvalidReason = 't0_and_t1_unavailable';
    } else if (rawT0PerfMs === null) {
      t0T1Valid = false;
      t0T1InvalidReason = 't0_unavailable';
    } else if (t1PerfMs === null) {
      t0PerfMs = null;
      t0Source = 'unavailable';
      t0T1Valid = false;
      t0T1InvalidReason = 't1_unavailable';
    } else if (t0RecId === null || t1RecId === null || t0RecId !== t1RecId) {
      t0PerfMs = null;
      t0Source = 'unavailable';
      t0T1Valid = false;
      t0T1InvalidReason = 'instance_mismatch';
    } else if (
      t1PerfMs - rawT0PerfMs > VOICE_DELAY_STALE_T0_MAX_MS ||
      (typeof t2aPerfMs === 'number' && t2aPerfMs - rawT0PerfMs > VOICE_DELAY_STALE_T0_MAX_MS)
    ) {
      t0PerfMs = null;
      t0Source = 'unavailable';
      t0T1Valid = false;
      t0T1InvalidReason = 't0_too_old';
    } else if (t1PerfMs < rawT0PerfMs) {
      t0T1Valid = false;
      t0T1InvalidReason = 't1_before_t0';
    } else {
      t0T1Valid = true;
      t0T1InvalidReason = null;
    }

    const activeSpec = getActivePiperVoiceSpec();
    const telSnap = getVoiceTelemetrySnapshot();
    const voiceBuildId =
      typeof snap.voiceBuildId === 'string' && snap.voiceBuildId
        ? snap.voiceBuildId
        : telSnap && typeof telSnap.voiceBuildId === 'string'
          ? telSnap.voiceBuildId
          : null;
    state.voiceDelayTurnSeq += 1;
    const trace = {
      id: state.voiceDelayTurnSeq,
      turnId,
      speechRunId: null,
      appBuildId: APP_BUILD_ID,
      voiceBuildId,
      timeLabel: formatVoiceDelayTimeLabel(new Date()),
      status: 'in_progress', // 'in_progress' | 'completed' | 'interrupted' | 'incomplete'
      interruptedStage: null,
      incompleteReason: null,
      voiceEngine: wantsKittenAsPreferredEngine()
        ? 'kitten'
        : wantsPiperAsPreferredEngine()
          ? 'piper'
          : 'browser',
      model:
        !state.settings.model || OBSOLETE_MODELS.has(state.settings.model)
          ? 'gemini-3.5-flash-lite'
          : state.settings.model,
      userChars: Number(userTextChars || 0),
      replyChars: 0,
      t0Source,
      t1Source,
      t1IsFinal,
      t1HasFinalSegment: Boolean(snap.lastHasFinalSegment),
      t1HasInterimSegment: Boolean(snap.lastHasInterimSegment),
      t1AllAcceptedFinal: Boolean(snap.lastAllAcceptedFinal),
      t1ResolvedFinalStatus:
        typeof snap.lastResolvedFinalStatus === 'boolean' ? snap.lastResolvedFinalStatus : null,
      scheduledSilenceDelayMs:
        typeof snap.scheduledSilenceDelayMs === 'number' ? snap.scheduledSilenceDelayMs : null,
      scheduledResolvedIsFinal:
        typeof snap.scheduledResolvedIsFinal === 'boolean' ? snap.scheduledResolvedIsFinal : null,
      scheduledSilenceCategory:
        typeof snap.scheduledSilenceCategory === 'string' ? snap.scheduledSilenceCategory : null,
      scheduledSilenceRecId:
        typeof snap.scheduledSilenceRecId === 'number' ? snap.scheduledSilenceRecId : null,
      scheduledSilenceReason:
        typeof snap.scheduledSilenceReason === 'string' ? snap.scheduledSilenceReason : null,
      t0RecId,
      t1RecId,
      sttRestartCountSinceT0,
      hadSpeechStartBeforeT1,
      t0T1Valid,
      t0T1InvalidReason,
      t3UnavailableReason: 'Non disponible en mode non-streaming (:generateContent)',
      milestones: {
        t0PerfMs,
        t1PerfMs,
        t2aPerfMs: typeof t2aPerfMs === 'number' ? t2aPerfMs : null,
        t2bPerfMs: null,
        t3PerfMs: null,
        t4PerfMs: null,
        t5aPerfMs: null,
        t5bPerfMs: null,
        t6aPerfMs: null,
        t6bPerfMs: null,
        t7PerfMs: null,
        t8PerfMs: null,
      },
      preGemini: {
        hadPendingExtraction: false,
        pendingExtractionWaitMs: null,
        weatherWaitMs: null,
        weatherMode: null,
        lifeSyncMs: null,
        buildPayloadMs: null,
        memorySelectionMs: null,
        dateFormattingMs: null,
        prepSyncMs: null,
        payloadBreakdown: null,
      },
      postGemini: {
        postT4PreparationMs: null,
        extractionPromptBuildMs: null,
      },
      sse: {
        geminiStreamMode: null,
        sseEventCount: 0,
        sseFirstEventMs: null,
        sseFirstTextMs: null,
        sseCompleteMs: null,
        sseEndMs: null,
        sseParseMs: null,
        sseErrorCode: null,
        httpStatus: null,
        apiStatus: null,
        apiCode: null,
        fallbackTriggerCode: null,
        fallbackTriggerHttpStatus: null,
        sseFinishReason: null,
        sseCancelled: false,
        streamEndStatus: null,
        retryCount: 0,
        retryReasonCode: null,
        retryTransport: null,
        retryWaitMs: null,
        retryDelayHintMs: null,
        retryFinalStatus: null,
        retryFinalHttpStatus: null,
        retryExhausted: false,
        watchdogTriggered: false,
        watchdogDelayMs: null,
        watchdogAttempt: null,
        watchdogResult: null,
        errorReason: null,
        quotaMetric: null,
        quotaId: null,
        isDailyQuota: false,
        safetyBlocked: false,
        safetyCategories: [],
        safetyBlockedCategories: [],
        safetyRatings: [],
        thoughtPartsIgnored: 0,
        promptTokenCount: null,
        candidatesTokenCount: null,
        thoughtsTokenCount: null,
        partialReplyChars: 0,
      },
      piper: {
        voiceId: activeSpec.id,
        sampleRate: state.piper.sampleRate || activeSpec.sampleRate,
        segmentCount: 0,
        prebufferedChunks: 0,
        prebufferWaitMs: 0,
        prebufferTimedOut: false,
        seg0EffectiveAudioMs: 0,
        seg1OnnxMs: null,
        seg1RemainingAfterPrebufferMs: null,
        prebufferDecisionReason: '',
        t5bEstimatedSeg0: false,
        workerEnsureMs: null,
        phonemizeBatchTotalMs: null,
        seg0PhonemizeMs: null,
        sessionColdBeforeBatch: false,
        onnxQueueWaitMs: null,
        onnxInferenceMs: null,
        workerTotalMs: null,
        seg0RawPcmMs: null,
        seg0SessionCold: false,
        unavailableReason: null,
        speculativeStatus: 'none',
        speculativeStartMs: null,
        speculativePhonemizeMs: null,
        speculativeOnnxMs: null,
        speculativeReadyMs: null,
        speculativeConsumed: false,
        speculativeInvalidatedReason: null,
        speculativeOnnxInFlightAtInvalidation: false,
        speculativeSavedMs: null,
        speculativeTurnId: null,
        speculativeAttemptSeq: null,
      },
      audio: {
        ctxState: 'none',
        webAudioStartDelayMs: null,
        baseLatencyMs: null,
        outputLatencyMs: null,
        hwLatencyMsUsed: null,
        t8IsEstimate: true,
        t8IncludesHwLatency: false,
        t8UnavailableReason: null,
      },
      durations: {},
    };

    for (let i = 0; i < state.voiceDelayTraces.length; i += 1) {
      const prev = state.voiceDelayTraces[i];
      if (prev && prev.status === 'in_progress') {
        finalizeVoiceTurnTrace(prev, 'incomplete', 'superseded_by_new_turn');
      }
    }

    state.voiceDelayTraces.push(trace);
    while (state.voiceDelayTraces.length > VOICE_DELAY_TRACE_MAX) {
      state.voiceDelayTraces.shift();
    }
    return trace;
  }

  function getActiveVoiceDelayTrace(turnId) {
    for (let i = state.voiceDelayTraces.length - 1; i >= 0; i -= 1) {
      const trace = state.voiceDelayTraces[i];
      if (trace && trace.turnId === turnId) return trace;
    }
    return null;
  }

  function computeVoiceDelayDurations(trace) {
    if (!trace || !trace.milestones) return;
    const m = trace.milestones;
    if (
      typeof m.t2aPerfMs === 'number' &&
      typeof m.t2bPerfMs === 'number' &&
      trace.preGemini
    ) {
      const totalPreGeminiMs = Math.max(0, m.t2bPerfMs - m.t2aPerfMs);
      const pendingMs = Number(trace.preGemini.pendingExtractionWaitMs || 0);
      const weatherMs = Number(trace.preGemini.weatherWaitMs || 0);
      trace.preGemini.prepSyncMs = Number(
        Math.max(0, totalPreGeminiMs - pendingMs - weatherMs).toFixed(1)
      );
    }
    trace.durations = {
      t1MinusT0Ms:
        trace.t0T1Valid === false ? null : roundPerfDeltaMs(m.t0PerfMs, m.t1PerfMs),
      t2aMinusT1Ms: roundPerfDeltaMs(m.t1PerfMs, m.t2aPerfMs),
      t2bMinusT2aMs: roundPerfDeltaMs(m.t2aPerfMs, m.t2bPerfMs),
      t4MinusT2bMs: roundPerfDeltaMs(m.t2bPerfMs, m.t4PerfMs),
      t5aMinusT4Ms: roundPerfDeltaMs(m.t4PerfMs, m.t5aPerfMs),
      t5bMinusT5aMs: roundPerfDeltaMs(m.t5aPerfMs, m.t5bPerfMs),
      t6aMinusT5bMs: roundPerfDeltaMs(m.t5bPerfMs, m.t6aPerfMs),
      t6bMinusT6aMs: roundPerfDeltaMs(m.t6aPerfMs, m.t6bPerfMs),
      t7MinusT6bMs: roundPerfDeltaMs(m.t6bPerfMs, m.t7PerfMs),
      t8MinusT7Ms: roundPerfDeltaMs(m.t7PerfMs, m.t8PerfMs),
      t8MinusT0Ms: roundPerfDeltaMs(m.t0PerfMs, m.t8PerfMs),
      t8MinusT2aMs: roundPerfDeltaMs(m.t2aPerfMs, m.t8PerfMs),
    };
  }

  function finalizeVoiceTurnTrace(trace, status, detailReason = null) {
    if (!trace || trace.status !== 'in_progress') return;
    trace.status = status;
    if (status === 'interrupted') {
      trace.interruptedStage = detailReason || 'cancelled';
    } else if (status === 'incomplete') {
      trace.incompleteReason = detailReason || 'incomplete';
    }
    if (state.activeVoiceDelayTurnId === trace.turnId) {
      state.activeVoiceDelayTurnId = null;
    }
    computeVoiceDelayDurations(trace);
    console.info('[Pauline Voice Delay T0-T8]\n' + formatSingleVoiceDelayTrace(trace));
    renderVoiceDelayDiagUI();
  }

  function markVoiceDelaySpeechRunInterrupted(cancelledRunId) {
    if (!Array.isArray(state.voiceDelayTraces)) return;
    for (let i = state.voiceDelayTraces.length - 1; i >= 0; i -= 1) {
      const trace = state.voiceDelayTraces[i];
      if (!trace || trace.status !== 'in_progress' || trace.speechRunId !== cancelledRunId) {
        continue;
      }
      const m = trace.milestones || {};
      let stage = 'tts_prepare';
      if (m.t7PerfMs !== null) {
        stage = 'audio_playback';
      } else if (m.t6aPerfMs !== null) {
        stage = 'piper_onnx';
      } else if (m.t5aPerfMs !== null) {
        stage = 'piper_phonemize';
      } else if (trace.voiceEngine === 'browser') {
        stage = 'browser_speech';
      }
      finalizeVoiceTurnTrace(trace, 'interrupted', stage);
    }
  }

  function fmtMsOrNull(val, unavailableLabel = 'null (non atteint)') {
    if (typeof val !== 'number' || !Number.isFinite(val)) return unavailableLabel;
    return val.toFixed(1) + ' ms';
  }

  function fmtRelativeFromT0(trace, milestoneMs, unavailableLabel = 'null (non atteint)') {
    if (typeof milestoneMs !== 'number' || !Number.isFinite(milestoneMs)) {
      return unavailableLabel;
    }
    const baseMs =
      trace && trace.milestones && typeof trace.milestones.t0PerfMs === 'number'
        ? trace.milestones.t0PerfMs
        : trace && trace.milestones && typeof trace.milestones.t2aPerfMs === 'number'
          ? trace.milestones.t2aPerfMs
          : null;
    if (baseMs === null) return milestoneMs.toFixed(1) + ' ms';
    const prefix =
      trace && trace.milestones && typeof trace.milestones.t0PerfMs === 'number' ? 'T0+' : 'T2a+';
    const rel = milestoneMs - baseMs;
    return (rel >= 0 ? prefix : prefix + '-') + Math.abs(rel).toFixed(1) + ' ms';
  }

  function formatSingleVoiceDelayTrace(trace) {
    computeVoiceDelayDurations(trace);
    const m = trace.milestones || {};
    const d = trace.durations || {};
    const pg = trace.preGemini || {};
    const postG = trace.postGemini || {};
    const p = trace.piper || {};
    const a = trace.audio || {};
    const statusText =
      trace.status === 'interrupted'
        ? `INTERRUPTED (${trace.interruptedStage || 'cancelled'})`
        : trace.status === 'incomplete'
          ? `INCOMPLETE (${trace.incompleteReason || 'error'})`
          : trace.status.toUpperCase();
    const totalSummary =
      typeof d.t8MinusT0Ms === 'number'
        ? `Total T8-T0 (est.) : ${d.t8MinusT0Ms.toFixed(1)} ms`
        : typeof d.t8MinusT2aMs === 'number'
          ? `Total T8-T2a (est., T0=null) : ${d.t8MinusT2aMs.toFixed(1)} ms`
          : 'Total T8-T0 : null (non atteint)';

    const t5bHint = p.t5bEstimatedSeg0 ? ' [est. seg 0]' : '';
    const t8Hint =
      typeof m.t8PerfMs === 'number'
        ? a.t8IncludesHwLatency
          ? ' [estimation Web Audio + latence HW]'
          : ' [estimation Web Audio sans latence HW]'
        : '';
    const piperEngineDisabled = trace.voiceEngine !== 'piper';
    const piperNullMsg = piperEngineDisabled
      ? `null (${p.unavailableReason || 'voix navigateur'})`
      : 'null (non atteint)';

    const t1Tag = trace.t1IsFinal
      ? 'isFinal'
      : trace.t1HasFinalSegment
        ? trace.t1ResolvedFinalStatus === null
          ? 'partiel_final+statut_incertain'
          : 'partiel_final+interim'
        : trace.t1ResolvedFinalStatus === null && trace.t1Source === 'last_result_interim'
          ? 'statut_incertain'
          : trace.t1Source === 'last_result_interim'
            ? 'interim_provisoire'
            : trace.t1Source;
    const t1ResolvedLabel =
      trace.t1ResolvedFinalStatus === true
        ? 'true'
        : trace.t1ResolvedFinalStatus === false
          ? 'false'
          : 'null';
    const timerDelayLabel =
      typeof trace.scheduledSilenceDelayMs === 'number'
        ? `${trace.scheduledSilenceDelayMs} ms`
        : 'null';
    const timerResolvedLabel =
      trace.scheduledResolvedIsFinal === true
        ? 'true'
        : trace.scheduledResolvedIsFinal === false
          ? 'false'
          : 'null';

    const sseDiag = trace.sse || {};
    const t3Line =
      typeof m.t3PerfMs === 'number'
        ? `  T3  (1er token Gemini)    : ${fmtRelativeFromT0(trace, m.t3PerfMs)} | T3-T2b = ${fmtMsOrNull(roundPerfDeltaMs(m.t2bPerfMs, m.t3PerfMs), 'null')}`
        : `  T3  (1er token Gemini)    : null (${trace.t3UnavailableReason})`;
    const sseDetailLine = sseDiag.geminiStreamMode
      ? `      └─ SSE: mode=${sseDiag.geminiStreamMode} | events=${sseDiag.sseEventCount ?? 0} | 1erEvt=${fmtMsOrNull(sseDiag.sseFirstEventMs, 'null')} | 1erTxt=${fmtMsOrNull(sseDiag.sseFirstTextMs, 'null')} | finSSE=${fmtMsOrNull(sseDiag.sseCompleteMs, 'null')} | finFlux=${fmtMsOrNull(sseDiag.sseEndMs, 'null')} | end=${sseDiag.streamEndStatus || 'null'} | parse=${fmtMsOrNull(sseDiag.sseParseMs, 'null')} | finish=${sseDiag.sseFinishReason || 'null'} | err=${sseDiag.sseErrorCode || 'aucune'} | cancel=${sseDiag.sseCancelled ? 'oui' : 'non'}`
      : null;
    const sseMetaLine =
      sseDiag.geminiStreamMode &&
      (sseDiag.sseErrorCode ||
        sseDiag.retryCount > 0 ||
        sseDiag.retryDelayHintMs !== null ||
        sseDiag.retryExhausted ||
        sseDiag.watchdogTriggered ||
        sseDiag.errorReason ||
        sseDiag.safetyBlocked ||
        (Array.isArray(sseDiag.safetyCategories) && sseDiag.safetyCategories.length > 0) ||
        sseDiag.thoughtPartsIgnored > 0 ||
        sseDiag.thoughtsTokenCount !== null ||
        sseDiag.partialReplyChars > 0)
        ? `      └─ SSE diag: http=${sseDiag.httpStatus ?? 'null'} | apiStatus=${sseDiag.apiStatus || 'null'} | apiCode=${sseDiag.apiCode ?? 'null'}${sseDiag.fallbackTriggerCode ? ` | fallbackFrom=${sseDiag.fallbackTriggerCode}` : ''}${sseDiag.retryCount > 0 || sseDiag.retryDelayHintMs !== null || sseDiag.retryExhausted ? ` | retry=${sseDiag.retryCount ?? 0} (${sseDiag.retryReasonCode || 'none'}->${sseDiag.retryTransport || 'none'}, wait=${fmtMsOrNull(sseDiag.retryWaitMs, 'null')}, hint=${fmtMsOrNull(sseDiag.retryDelayHintMs, 'null')}, res=${sseDiag.retryFinalStatus || 'null'}/${sseDiag.retryFinalHttpStatus ?? 'null'}, exhausted=${sseDiag.retryExhausted ? 'oui' : 'non'})` : ''}${sseDiag.watchdogTriggered ? ` | watchdog=oui (delay=${fmtMsOrNull(sseDiag.watchdogDelayMs, 'null')}, attempt=${sseDiag.watchdogAttempt ?? 'null'}, result=${sseDiag.watchdogResult || 'null'})` : ''}${sseDiag.errorReason ? ` | reason=${sseDiag.errorReason}` : ''} | safetyBlocked=${sseDiag.safetyBlocked ? 'oui' : 'non'} | safetyCats=${Array.isArray(sseDiag.safetyCategories) && sseDiag.safetyCategories.length > 0 ? sseDiag.safetyCategories.join(',') : 'aucune'} | thoughtIgn=${sseDiag.thoughtPartsIgnored ?? 0} | tokP=${sseDiag.promptTokenCount ?? 'null'} | tokC=${sseDiag.candidatesTokenCount ?? 'null'} | tokT=${sseDiag.thoughtsTokenCount ?? 'null'} | partialChars=${sseDiag.partialReplyChars ?? 0}`
        : null;

    return [
      `[Tour #${trace.id} · ${trace.timeLabel || '--:--:--'} · ${statusText} · ${trace.voiceEngine} · ${trace.model}]`,
      `${totalSummary} | U=${trace.userChars} car | R=${trace.replyChars} car | build=${trace.appBuildId || 'unknown'}/${trace.voiceBuildId || 'unknown'}`,
      `  T0  (fin parole)          : ${m.t0PerfMs !== null ? '0.0 ms' : 'null (indisponible)'} [${trace.t0Source}]`,
      `  T1  (STT final)           : ${fmtRelativeFromT0(trace, m.t1PerfMs, 'null (indisponible)')} [${t1Tag}] | T1-T0 = ${fmtMsOrNull(d.t1MinusT0Ms, 'null')}`,
      `      └─ diag STT: t0RecId=${trace.t0RecId ?? 'null'} | t1RecId=${trace.t1RecId ?? 'null'} | restarts=${trace.sttRestartCountSinceT0 ?? 0} | speechStart=${trace.hadSpeechStartBeforeT1 ? 'oui' : 'non'} | segFinal=${trace.t1HasFinalSegment ? 'oui' : 'non'} | interim=${trace.t1HasInterimSegment ? 'oui' : 'non'} | allFinal=${trace.t1AllAcceptedFinal ? 'oui' : 'non'} | resolvedFinal=${t1ResolvedLabel} | t0T1Valid=${trace.t0T1Valid ? 'oui' : 'non'}${trace.t0T1InvalidReason ? ' (' + trace.t0T1InvalidReason + ')' : ''}`,
      `  T2a (envoi tour vocal)    : ${fmtRelativeFromT0(trace, m.t2aPerfMs)} | T2a-T1 = ${fmtMsOrNull(d.t2aMinusT1Ms, 'null')} | timer=${timerDelayLabel} (${trace.scheduledSilenceCategory || 'n/a'}, resolvedFinal=${timerResolvedLabel})`,
      `  T2b (début fetch Gemini)  : ${fmtRelativeFromT0(trace, m.t2bPerfMs)} | T2b-T2a = ${fmtMsOrNull(d.t2bMinusT2aMs, 'null')}`,
      `      └─ attentes pré-Gemini: pendingExt=${fmtMsOrNull(pg.pendingExtractionWaitMs, 'null')} (${pg.hadPendingExtraction ? 'active' : 'aucune'}) | météo=${fmtMsOrNull(pg.weatherWaitMs, 'null')} (${pg.weatherMode || 'n/a'}) | prepSync=${fmtMsOrNull(pg.prepSyncMs, 'null')}`,
      `      └─ détail prépa: buildPayload=${fmtMsOrNull(pg.buildPayloadMs, 'null')} | lifeSync=${fmtMsOrNull(pg.lifeSyncMs, 'null')} | memSelect=${fmtMsOrNull(pg.memorySelectionMs, 'null')} | dateFmt=${fmtMsOrNull(pg.dateFormattingMs, 'null')}`,
      pg.payloadBreakdown ? `      └─ payload car: system=${pg.payloadBreakdown.systemChars} | contents=${pg.payloadBreakdown.contentsChars} | persona=${pg.payloadBreakdown.personaChars} | timeline=${pg.payloadBreakdown.timelineChars} | chronoRules=${pg.payloadBreakdown.chronologyRulesChars} | météo=${pg.payloadBreakdown.weatherChars} | events=${pg.payloadBreakdown.eventsChars} | memories=${pg.payloadBreakdown.memoriesChars} | art=${pg.payloadBreakdown.conversationArtChars} | life=${pg.payloadBreakdown.lifeChars || 0} | expression=${pg.payloadBreakdown.expressionChars || 0}` : null,
      t3Line,
      sseDetailLine,
      sseMetaLine,
      `  T4  (réponse complète)    : ${fmtRelativeFromT0(trace, m.t4PerfMs)} | T4-T2b = ${fmtMsOrNull(d.t4MinusT2bMs, 'null')}`,
      `      └─ post-T4: postT4Prep=${fmtMsOrNull(postG.postT4PreparationMs, 'null')} | extPromptBuild=${fmtMsOrNull(postG.extractionPromptBuildMs, 'null')}`,
      `  T5a (début phonémisation) : ${fmtRelativeFromT0(trace, m.t5aPerfMs, piperNullMsg)} | T5a-T4 = ${fmtMsOrNull(d.t5aMinusT4Ms, 'null')}`,
      `  T5b (fin phoném. seg 0)   : ${fmtRelativeFromT0(trace, m.t5bPerfMs, piperNullMsg)}${t5bHint} | T5b-T5a = ${fmtMsOrNull(d.t5bMinusT5aMs, 'null')}`,
      `      └─ workerEnsure=${fmtMsOrNull(p.workerEnsureMs, 'null')} | phonBatch=${fmtMsOrNull(p.phonemizeBatchTotalMs, 'null')} | phonSeg0=${fmtMsOrNull(p.seg0PhonemizeMs, 'null')} | segs=${p.segmentCount || 0}`,
      `  T6a (file ONNX seg 0)     : ${fmtRelativeFromT0(trace, m.t6aPerfMs, piperNullMsg)} | T6a-T5b = ${fmtMsOrNull(d.t6aMinusT5bMs, 'null')}`,
      `  T6b (fin ONNX seg 0)      : ${fmtRelativeFromT0(trace, m.t6bPerfMs, piperNullMsg)} | T6b-T6a = ${fmtMsOrNull(d.t6bMinusT6aMs, 'null')}`,
      `      └─ qWait=${fmtMsOrNull(p.onnxQueueWaitMs, 'null')} | onnx0=${fmtMsOrNull(p.onnxInferenceMs, 'null')} | prebuf=${p.prebufferedChunks || 0} (wait=${fmtMsOrNull(p.prebufferWaitMs, '0.0 ms')}, ${p.prebufferDecisionReason || 'n/a'}${p.prebufferTimedOut ? ', timeout' : ''}) | sessionCold=${p.sessionColdBeforeBatch ? 'oui' : 'non'}`,
      `      └─ seg0AudioEff=${fmtMsOrNull(p.seg0EffectiveAudioMs, 'null')} | seg1Onnx=${fmtMsOrNull(p.seg1OnnxMs, 'null')} | seg1Restant=${fmtMsOrNull(p.seg1RemainingAfterPrebufferMs, 'null')}`,
      p.speculativeStatus && p.speculativeStatus !== 'none'
        ? `      └─ spéculation seg0: status=${p.speculativeStatus} | turn=${p.speculativeTurnId ?? 'null'}/${p.speculativeAttemptSeq ?? 'null'} | start=${fmtMsOrNull(p.speculativeStartMs, 'null')} | phon=${fmtMsOrNull(p.speculativePhonemizeMs, 'null')} | onnx=${fmtMsOrNull(p.speculativeOnnxMs, 'null')} | ready=${fmtMsOrNull(p.speculativeReadyMs, 'null')} | consumed=${p.speculativeConsumed ? 'oui' : 'non'} | saved=${fmtMsOrNull(p.speculativeSavedMs, 'null')} | inval=${p.speculativeInvalidatedReason || 'aucune'} | onnxEnVolInval=${p.speculativeOnnxInFlightAtInvalidation ? 'oui' : 'non'}`
        : null,
      `  T7  (planif. Web Audio)   : ${fmtRelativeFromT0(trace, m.t7PerfMs, piperNullMsg)} | T7-T6b = ${fmtMsOrNull(d.t7MinusT6bMs, 'null')}`,
      `  T8  (1er son audible est.): ${fmtRelativeFromT0(trace, m.t8PerfMs, a.t8UnavailableReason ? 'null (' + a.t8UnavailableReason + ')' : piperNullMsg)}${t8Hint} | T8-T7 = ${fmtMsOrNull(d.t8MinusT7Ms, 'null')}`,
      `      └─ AudioCtx=${a.ctxState} | startDelay=${fmtMsOrNull(a.webAudioStartDelayMs, 'null')} | baseLat=${fmtMsOrNull(a.baseLatencyMs, 'null')} | outLat=${fmtMsOrNull(a.outputLatencyMs, 'null')}`,
    ]
      .filter((line) => line !== null)
      .join('\n');
  }

  function formatVoiceDelayReport() {
    const traces = state.voiceDelayTraces;
    if (!traces || traces.length === 0) {
      return 'Aucune mesure vocale enregistrée pour le moment.\n' + formatInitiativeDiagLine();
    }
    const activeSpec = getActivePiperVoiceSpec();
    const telSnap = getVoiceTelemetrySnapshot();
    const voiceBuildId =
      (telSnap && typeof telSnap.voiceBuildId === 'string' && telSnap.voiceBuildId) ||
      traces[traces.length - 1].voiceBuildId ||
      'unknown';
    const header =
      `Analyse du délai de réponse vocale (T0–T8) — RAM uniquement\n` +
      `Build chargé en mémoire : app=${APP_BUILD_ID} | voice=${voiceBuildId}\n` +
      `Appareil/UA : ${navigator.userAgent}\n` +
      `Modèle Piper configuré : ${activeSpec.id} (${activeSpec.sampleRateLabel})\n` +
      `Tours conservés : ${traces.length}/${VOICE_DELAY_TRACE_MAX} (aucun texte ni donnée personnelle)\n` +
      formatInitiativeDiagLine() + '\n' +
      `----------------------------------------\n`;
    return header + traces.slice().reverse().map(formatSingleVoiceDelayTrace).join('\n\n');
  }

  function ensureVoiceDelayDiagUI() {
    if (els.voiceDelayDiagDetails || !els.piperDiagDetails) return;
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return;

    const details = document.createElement('details');
    details.id = 'voice-delay-diag-details';
    details.className = 'piper-diag-details';

    const summary = document.createElement('summary');
    summary.className = 'piper-diag-summary-row';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = 'Analyse du délai de réponse vocale (T0–T8)';
    const pillSpan = document.createElement('span');
    pillSpan.id = 'voice-delay-diag-pill';
    pillSpan.className = 'piper-diag-pill';
    pillSpan.textContent = 'Aucune mesure';
    summary.appendChild(titleSpan);
    summary.appendChild(pillSpan);

    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.textContent =
      'Mesures en RAM uniquement (5 derniers tours vocaux, aucun texte enregistré). T8 est une estimation Web Audio.';

    const actions = document.createElement('div');
    actions.className = 'piper-diag-actions';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.id = 'voice-delay-copy-btn';
    copyBtn.className = 'ghost-btn mini-btn';
    copyBtn.textContent = 'Copier';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.id = 'voice-delay-clear-btn';
    clearBtn.className = 'ghost-btn mini-btn';
    clearBtn.textContent = 'Effacer';
    actions.appendChild(copyBtn);
    actions.appendChild(clearBtn);

    const box = document.createElement('pre');
    box.id = 'voice-delay-diag-box';
    box.className = 'piper-diag-box';
    box.setAttribute('aria-live', 'polite');
    box.textContent = 'Aucune mesure vocale enregistrée pour le moment.';

    details.appendChild(summary);
    details.appendChild(hint);
    details.appendChild(actions);
    details.appendChild(box);

    if (typeof els.piperDiagDetails.insertAdjacentElement === 'function') {
      els.piperDiagDetails.insertAdjacentElement('afterend', details);
    } else if (
      els.piperDiagDetails.parentNode &&
      typeof els.piperDiagDetails.parentNode.insertBefore === 'function'
    ) {
      els.piperDiagDetails.parentNode.insertBefore(details, els.piperDiagDetails.nextSibling || null);
    } else {
      return;
    }

    els.voiceDelayDiagDetails = details;
    els.voiceDelayDiagPill = pillSpan;
    els.voiceDelayCopyBtn = copyBtn;
    els.voiceDelayClearBtn = clearBtn;
    els.voiceDelayDiagBox = box;

    copyBtn.addEventListener('click', async () => {
      const text = formatVoiceDelayReport();
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        const oldLabel = copyBtn.textContent;
        copyBtn.textContent = 'Copié !';
        setTimeout(() => {
          copyBtn.textContent = oldLabel;
        }, 1500);
      } catch {
        window.prompt('Copie les mesures ci-dessous :', text);
      }
    });

    clearBtn.addEventListener('click', () => {
      state.voiceDelayTraces = [];
      state.activeVoiceDelayTurnId = null;
      renderVoiceDelayDiagUI();
    });
  }

  function renderVoiceDelayDiagUI() {
    if (!els.voiceDelayDiagBox || !els.voiceDelayDiagPill) return;
    const traces = state.voiceDelayTraces;
    if (!traces || traces.length === 0) {
      els.voiceDelayDiagPill.textContent = 'Aucune mesure';
      els.voiceDelayDiagPill.classList.remove('warn', 'ok');
      els.voiceDelayDiagBox.textContent = 'Aucune mesure vocale enregistrée pour le moment.';
      return;
    }
    const latest = traces[traces.length - 1];
    computeVoiceDelayDurations(latest);
    const totalT8 = latest.durations ? latest.durations.t8MinusT0Ms : null;
    if (latest.status === 'completed' && typeof totalT8 === 'number') {
      els.voiceDelayDiagPill.textContent = `T8-T0 ~${(totalT8 / 1000).toFixed(2)} s`;
      els.voiceDelayDiagPill.classList.toggle('warn', totalT8 > 4000);
      els.voiceDelayDiagPill.classList.toggle('ok', totalT8 <= 4000);
    } else if (latest.status === 'interrupted') {
      els.voiceDelayDiagPill.textContent = `Interrompu (${latest.interruptedStage || 'annulé'})`;
      els.voiceDelayDiagPill.classList.add('warn');
      els.voiceDelayDiagPill.classList.remove('ok');
    } else if (latest.status === 'incomplete') {
      els.voiceDelayDiagPill.textContent = `Incomplet (${latest.incompleteReason || 'erreur'})`;
      els.voiceDelayDiagPill.classList.add('warn');
      els.voiceDelayDiagPill.classList.remove('ok');
    } else {
      els.voiceDelayDiagPill.textContent = 'En cours…';
      els.voiceDelayDiagPill.classList.remove('warn', 'ok');
    }
    els.voiceDelayDiagBox.textContent = formatVoiceDelayReport();
  }

  const SPECULATIVE_SEG0_MIN_CHARS = 10;
  const SPECULATIVE_SEG0_MAX_CHARS = 44;
  const SPECULATIVE_MARKDOWN_OR_URL_RE = /[*_`~#\[\]<>]|https?:\/\/|www\./i;
  const SPECULATIVE_EMOJI_RE = /[\p{Extended_Pictographic}\uFE0F\u200D]/u;
  const SPECULATIVE_TRAILING_ABBREV_RE =
    /(?:^|[\s(])(?:M|Mme|Mmes|Mlle|Mlles|Dr|Pr|St|Ste|Bd|Av|ex|env|etc|tél|p\.\s*ex|c\.\s*-?\s*à\.\s*-?\s*d)\.?$/iu;
  const SPECULATIVE_CONTEXTUAL_ONOMATOPOEIA_RE =
    /(?<![\p{L}\p{N}])(h+u+m+h*|h+m{2,}h*|hm|m{3,}h*|m{2,}h+|m+h+m+h*)(?![\p{L}\p{N}])([ \t]*([…?!.,:;]+|\.{3}))?/giu;
  const SPECULATIVE_AMBIGUOUS_TRAILING_RE = /(?:\d|[.,]\d|\b\d{1,2}\/\d{1,2})$/;

  function hasSpeculativeOnnxInFlight() {
    return Boolean(
      state.piper.speculativeOnnxPendingMsgIds &&
        state.piper.speculativeOnnxPendingMsgIds.size > 0
    );
  }

  function isSpeculativeRunStillValid(specRunId) {
    const active = state.piper.activeSpeculative;
    return Boolean(
      active &&
        active.specRunId === specRunId &&
        !active.invalidated &&
        active.status !== 'invalidated' &&
        active.turnId === state.activeTurnId
    );
  }

  function resolveSpeculativeTraceTarget(explicitTrace, turnId) {
    if (explicitTrace && explicitTrace.piper) return explicitTrace;
    if (typeof turnId === 'number') {
      const found = getActiveVoiceDelayTrace(turnId);
      if (found && found.piper) return found;
    }
    return null;
  }

  function syncSpeculativeTraceFromTicket(ticket, explicitTrace = null) {
    if (!ticket) return;
    const trace = resolveSpeculativeTraceTarget(explicitTrace || ticket.voiceTrace, ticket.turnId);
    if (!trace || !trace.piper) return;
    const basePerf =
      trace.milestones && typeof trace.milestones.t2bPerfMs === 'number'
        ? trace.milestones.t2bPerfMs
        : ticket.startPerfMs;
    trace.piper.speculativeStatus = ticket.status;
    trace.piper.speculativeStartMs =
      typeof ticket.startPerfMs === 'number'
        ? Number(Math.max(0, ticket.startPerfMs - basePerf).toFixed(1))
        : null;
    trace.piper.speculativePhonemizeMs =
      typeof ticket.phonemizeMs === 'number' ? Number(ticket.phonemizeMs.toFixed(1)) : null;
    trace.piper.speculativeOnnxMs =
      typeof ticket.onnxMs === 'number' ? Number(ticket.onnxMs.toFixed(1)) : null;
    trace.piper.speculativeReadyMs =
      typeof ticket.readyPerfMs === 'number'
        ? Number(Math.max(0, ticket.readyPerfMs - ticket.startPerfMs).toFixed(1))
        : null;
    trace.piper.speculativeConsumed = Boolean(ticket.consumed);
    trace.piper.speculativeInvalidatedReason = ticket.invalidatedReason || null;
    trace.piper.speculativeOnnxInFlightAtInvalidation = Boolean(
      ticket.onnxInFlightAtInvalidation
    );
    trace.piper.speculativeSavedMs =
      typeof ticket.savedMs === 'number' ? Number(ticket.savedMs.toFixed(1)) : null;
    trace.piper.speculativeTurnId = ticket.turnId;
    trace.piper.speculativeAttemptSeq = ticket.attemptSeq;
  }

  function markSpeculativeSkippedInTrace(reason, context = {}) {
    const trace = resolveSpeculativeTraceTarget(context.voiceTrace, context.turnId);
    if (!trace || !trace.piper) return;
    if (trace.piper.speculativeStatus && trace.piper.speculativeStatus !== 'none') {
      return;
    }
    trace.piper.speculativeStatus = 'skipped';
    trace.piper.speculativeInvalidatedReason = reason || 'skipped';
    trace.piper.speculativeConsumed = false;
    trace.piper.speculativeOnnxInFlightAtInvalidation = false;
    trace.piper.speculativeTurnId = typeof context.turnId === 'number' ? context.turnId : null;
    trace.piper.speculativeAttemptSeq =
      typeof context.attemptSeq === 'number' ? context.attemptSeq : null;
  }

  function invalidateSpeculativePiper(reason = 'invalidated', options = {}) {
    const active = state.piper.activeSpeculative;
    if (!active) return false;
    if (
      typeof options.turnId === 'number' &&
      active.turnId !== options.turnId
    ) {
      return false;
    }
    if (
      typeof options.specRunId === 'number' &&
      active.specRunId !== options.specRunId
    ) {
      return false;
    }

    const onnxInFlight = Boolean(
      active.onnxSubmitted &&
        active.onnxMsgId !== null &&
        state.piper.speculativeOnnxPendingMsgIds &&
        state.piper.speculativeOnnxPendingMsgIds.has(active.onnxMsgId)
    );

    active.invalidated = true;
    active.status = 'invalidated';
    active.invalidatedReason = reason || 'invalidated';
    active.onnxInFlightAtInvalidation = onnxInFlight;
    active.consumed = false;
    active.savedMs = null;

    if (active.audioData) {
      active.audioData.samples = null;
      active.audioData = null;
    }
    active.phonemeIds = null;

    if (state.piper.activeSpeculative === active) {
      state.piper.activeSpeculative = null;
    }

    cancelPiperWorkerRun(active.specRunId);
    syncSpeculativeTraceFromTicket(active, options.voiceTrace || null);
    return true;
  }

  function evaluateSpeculativeSeg0Eligibility(firstPhrase, snap, context = {}) {
    if (!context.voiceMode) {
      return { eligible: false, reason: 'not_voice_mode' };
    }
    if (context.attemptSeq !== 1 || context.isRetryAttempt) {
      return { eligible: false, reason: 'retry_or_non_first_attempt' };
    }
    if (typeof context.turnId !== 'number' || context.turnId !== state.activeTurnId) {
      return { eligible: false, reason: 'stale_turn' };
    }
    if (context.aborted || context.timedOut || (context.signal && context.signal.aborted)) {
      return { eligible: false, reason: 'stream_aborted_or_timeout' };
    }
    if (!wantsPiperAsPreferredEngine(context)) {
      return { eligible: false, reason: 'browser_engine' };
    }
    const activeVoiceId = getActivePiperVoiceId();
    if (
      state.piper.status !== 'ready' ||
      !state.piper.workerReady ||
      !state.piper.worker ||
      state.piper.loadedVoiceId !== activeVoiceId
    ) {
      return { eligible: false, reason: 'worker_not_ready' };
    }
    if (!snap || snap.cancelled || snap.closed || snap.errorCode || snap.safetyBlocked) {
      return { eligible: false, reason: 'stream_inactive_or_error' };
    }
    // Réponse courte arrivée d'un bloc : démarrer quand même seg0 tout de
    // suite. La parité exacte texte/émotion/voix/vitesse/échelles reste
    // vérifiée avant consommation, donc aucun risque de double lecture.
    if (!snap.emotionComplete || !snap.emotionValid) {
      return { eligible: false, reason: 'emotion_not_validated' };
    }
    if (state.piper.activeSpeculative) {
      return { eligible: false, reason: 'speculation_already_active' };
    }
    if (hasSpeculativeOnnxInFlight()) {
      return { eligible: false, reason: 'onnx_in_flight_guard' };
    }

    const rawPhrase = String(firstPhrase || '').trim();
    if (!rawPhrase || !/[\p{L}\p{N}]/u.test(rawPhrase)) {
      return { eligible: false, reason: 'empty_first_phrase' };
    }
    if (rawPhrase.includes(';')) {
      return { eligible: false, reason: 'semicolon_risk' };
    }
    if (SPECULATIVE_EMOJI_RE.test(rawPhrase) || SPECULATIVE_MARKDOWN_OR_URL_RE.test(rawPhrase)) {
      return { eligible: false, reason: 'formatting_or_emoji_risk' };
    }
    if (SPECULATIVE_TRAILING_ABBREV_RE.test(rawPhrase) || SPECULATIVE_AMBIGUOUS_TRAILING_RE.test(rawPhrase)) {
      return { eligible: false, reason: 'trailing_abbreviation_or_numeric_risk' };
    }
    SPECULATIVE_CONTEXTUAL_ONOMATOPOEIA_RE.lastIndex = 0;
    let onomMatch;
    while ((onomMatch = SPECULATIVE_CONTEXTUAL_ONOMATOPOEIA_RE.exec(rawPhrase)) !== null) {
      const remainingAfterMatch = rawPhrase.length - (onomMatch.index + onomMatch[0].length);
      if (remainingAfterMatch < 105) {
        return { eligible: false, reason: 'contextual_onomatopoeia_risk' };
      }
    }

    const normalizedEmotion =
      window.PaulineContext && typeof window.PaulineContext.normalizePaulineEmotion === 'function'
        ? window.PaulineContext.normalizePaulineEmotion(
            snap.emotionRaw || snap.emotionValue,
            null
          )
        : snap.emotionValue || null;
    if (!normalizedEmotion) {
      return { eligible: false, reason: 'invalid_emotion' };
    }

    const normalizedFirst = sanitizeTextForSpeech(rawPhrase, { emotion: normalizedEmotion });
    if (!normalizedFirst || !/[\p{L}\p{N}]/u.test(normalizedFirst)) {
      return { eligible: false, reason: 'empty_after_normalization' };
    }
    if (normalizedFirst.includes(';')) {
      return { eligible: false, reason: 'semicolon_risk' };
    }
    if (normalizedFirst.length < SPECULATIVE_SEG0_MIN_CHARS) {
      return { eligible: false, reason: 'too_short_merge_risk' };
    }
    // Ne pas rejeter sur la longueur de la première phrase entière : seul le
    // segment 0 réellement synthétisé compte (contrôlé juste après).

    if (
      !window.PaulineSpeech ||
      typeof window.PaulineSpeech.segmentExpressiveSpeech !== 'function'
    ) {
      return { eligible: false, reason: 'speech_module_unavailable' };
    }

    const speechSpeed = getActivePiperSpeechSpeed();
    const preSegments = window.PaulineSpeech.segmentExpressiveSpeech(
      normalizedFirst,
      normalizedEmotion,
      { speechSpeed }
    );
    if (!Array.isArray(preSegments) || preSegments.length === 0) {
      return { eligible: false, reason: 'no_pre_segments' };
    }
    const seg0 = preSegments[0];
    if (!seg0 || !seg0.text) return { eligible: false, reason: 'seg0_missing' };
    if (seg0.text.includes(';')) return { eligible: false, reason: 'seg0_semicolon' };
    if (seg0.text.length < SPECULATIVE_SEG0_MIN_CHARS) return { eligible: false, reason: 'seg0_too_short' };
    if (seg0.text.length > SPECULATIVE_SEG0_MAX_CHARS) return { eligible: false, reason: 'seg0_too_long' };
    if (
      !seg0.scales ||
      !Number.isFinite(Number(seg0.scales.noiseScale)) ||
      !Number.isFinite(Number(seg0.scales.lengthScale)) ||
      !Number.isFinite(Number(seg0.scales.noiseW))
    ) {
      return { eligible: false, reason: 'seg0_missing_scales' };
    }

    return {
      eligible: true,
      voiceId: activeVoiceId,
      speechSpeed,
      emotion: normalizedEmotion,
      seg0: {
        text: seg0.text,
        kind: seg0.kind || 'statement',
        scales: {
          noiseScale: Number(seg0.scales.noiseScale),
          lengthScale: Number(seg0.scales.lengthScale),
          noiseW: Number(seg0.scales.noiseW),
        },
      },
    };
  }

  function startSpeculativePiperSeg0(firstPhrase, snap, context = {}) {
    const check = evaluateSpeculativeSeg0Eligibility(firstPhrase, snap, context);
    if (!check.eligible) {
      markSpeculativeSkippedInTrace(check.reason, context);
      return null;
    }

    state.piper.speculativeSeq += 1;
    const specRunId = -state.piper.speculativeSeq;
    let resolvePhonemizeDone;
    const phonemizeDonePromise = new Promise((resolve) => {
      resolvePhonemizeDone = resolve;
    });

    const ticket = {
      specRunId,
      turnId: context.turnId,
      attemptSeq: context.attemptSeq,
      voiceId: check.voiceId,
      speechSpeed: check.speechSpeed,
      emotion: check.emotion,
      seg0Text: check.seg0.text,
      scales: check.seg0.scales,
      status: 'phonemizing',
      invalidated: false,
      invalidatedReason: null,
      consumed: false,
      onnxSubmitted: false,
      onnxMsgId: null,
      onnxInFlightAtInvalidation: false,
      startPerfMs: getHighResNowMs(),
      phonemizeEndPerfMs: null,
      onnxStartPerfMs: null,
      readyPerfMs: null,
      phonemizeMs: null,
      onnxMs: null,
      savedMs: null,
      phonemeIds: null,
      phonemeStat: null,
      audioData: null,
      synthPromise: null,
      phonemizeDonePromise,
      voiceTrace: context.voiceTrace || null,
    };

    state.piper.activeSpeculative = ticket;
    syncSpeculativeTraceFromTicket(ticket);

    (async () => {
      try {
        const batchRes = await callPiperWorker(
          'phonemizeBatch',
          { runId: specRunId, chunks: [ticket.seg0Text], mainSentEpochMs: nowEpochMs() },
          { runId: specRunId, isSpeculative: true }
        );

        const stillActiveForRun =
          !ticket.invalidated &&
          ticket.turnId === state.activeTurnId &&
          (state.piper.activeSpeculative === ticket ||
            (ticket.consumed && state.piper.activeConsumedSpecRunId === specRunId));
        if (!stillActiveForRun) {
          resolvePhonemizeDone(false);
          return;
        }

        const phonemeIds =
          batchRes && Array.isArray(batchRes.phonemeIdsPerChunk)
            ? batchRes.phonemeIdsPerChunk[0]
            : null;
        if (!Array.isArray(phonemeIds) || phonemeIds.length === 0) {
          if (state.piper.activeSpeculative === ticket) {
            invalidateSpeculativePiper('phonemize_empty', { turnId: ticket.turnId, specRunId });
          }
          resolvePhonemizeDone(false);
          return;
        }

        if (hasSpeculativeOnnxInFlight()) {
          if (state.piper.activeSpeculative === ticket) {
            invalidateSpeculativePiper('onnx_in_flight_guard', {
              turnId: ticket.turnId,
              specRunId,
            });
          }
          resolvePhonemizeDone(false);
          return;
        }

        const phonemeStats = Array.isArray(batchRes.phonemizeStats) ? batchRes.phonemizeStats : [];
        const pStat = phonemeStats[0] || {};
        ticket.phonemizeEndPerfMs = getHighResNowMs();
        ticket.phonemizeMs = Number(
          (
            Number(pStat.phonemizeMs) ||
            Number(batchRes.phonemizeBatchTotalMs) ||
            Math.max(0, ticket.phonemizeEndPerfMs - ticket.startPerfMs)
          ).toFixed(2)
        );
        ticket.phonemeStat = {
          ...pStat,
          phonemizeMs: ticket.phonemizeMs,
          phonemeCount: Number(pStat.phonemeCount || phonemeIds.length),
          phonemizerCold: Boolean(pStat.phonemizerCold),
        };
        ticket.phonemeIds = phonemeIds;
        ticket.phonemes =
          batchRes && Array.isArray(batchRes.phonemesPerChunk) && Array.isArray(batchRes.phonemesPerChunk[0])
            ? batchRes.phonemesPerChunk[0]
            : null;
        if (!ticket.consumed) {
          ticket.status = 'synthesizing';
        }
        ticket.onnxSubmitted = true;
        ticket.onnxStartPerfMs = getHighResNowMs();

        const synthEnqueuePerfMs = performance.now();
        const synthMainSentEpochMs = nowEpochMs();
        const synthPromise = callPiperWorker(
          'synthesizeFromPhonemeIds',
          {
            runId: specRunId,
            phonemeIds,
            scales: ticket.scales,
            mainSentEpochMs: synthMainSentEpochMs,
          },
          {
            runId: specRunId,
            isSpeculative: true,
            isSpeculativeOnnx: true,
            onMsgId: (msgId) => {
              ticket.onnxMsgId = msgId;
            },
          }
        ).then((res) => {
          const resolvedPerfMs = performance.now();
          const resolvedEpochMs = nowEpochMs();
          const metrics = (res && res.metrics) || {};
          const workerSentEpochMs = Number(metrics.workerSentEpochMs || 0);
          const audioData = {
            samples: new Float32Array(res.samplesBuffer),
            sampleRate: Number(res.sampleRate || state.piper.sampleRate || 22050),
            diag: {
              enqueuedPerfMs: synthEnqueuePerfMs,
              resolvedPerfMs,
              mainRoundTripMs: Number((resolvedPerfMs - synthEnqueuePerfMs).toFixed(2)),
              workerToMainMs:
                workerSentEpochMs > 0
                  ? Number(Math.max(0, resolvedEpochMs - workerSentEpochMs).toFixed(2))
                  : 0,
              metrics,
              fromSpeculativeSeg0: true,
            },
          };

          const invalidatedAfterReply =
            ticket.invalidated ||
            ticket.status === 'invalidated' ||
            (!ticket.consumed && state.piper.activeSpeculative !== ticket) ||
            (ticket.consumed &&
              state.piper.activeConsumedSpecRunId !== null &&
              state.piper.activeConsumedSpecRunId !== specRunId);
          if (invalidatedAfterReply) {
            audioData.samples = null;
            return null;
          }

          ticket.readyPerfMs = getHighResNowMs();
          ticket.onnxMs = Number(
            (
              Number(metrics.onnxInferenceMs) ||
              Math.max(0, ticket.readyPerfMs - ticket.onnxStartPerfMs)
            ).toFixed(2)
          );

          if (!ticket.consumed) {
            ticket.audioData = audioData;
            ticket.status = 'ready';
          }
          syncSpeculativeTraceFromTicket(ticket);
          return audioData;
        });

        synthPromise.catch((err) => {
          if (state.piper.activeSpeculative === ticket && !ticket.consumed && !ticket.invalidated) {
            invalidateSpeculativePiper(
              err && err.cancelled ? 'worker_cancelled' : 'worker_onnx_error',
              { turnId: ticket.turnId, specRunId }
            );
          }
        });
        synthPromise.enqueuedPerfMs = synthEnqueuePerfMs;
        ticket.synthPromise = synthPromise;
        syncSpeculativeTraceFromTicket(ticket);
        resolvePhonemizeDone(true);
      } catch (err) {
        if (state.piper.activeSpeculative === ticket && !ticket.invalidated) {
          invalidateSpeculativePiper(
            err && err.cancelled ? 'worker_cancelled' : 'worker_phonemize_error',
            { turnId: ticket.turnId, specRunId }
          );
        }
        resolvePhonemizeDone(false);
      }
    })();

    return ticket;
  }

  function claimSpeculativePiperSeg0ForTurn(segments, options = {}) {
    const active = state.piper.activeSpeculative;
    if (!active) return null;

    const voiceTrace = options && options.voiceTrace ? options.voiceTrace : null;
    if (
      !voiceTrace ||
      typeof voiceTrace.turnId !== 'number' ||
      options.isTest ||
      options.isSpeedTest
    ) {
      invalidateSpeculativePiper('non_voice_playback');
      return null;
    }

    if (active.turnId !== voiceTrace.turnId || active.turnId !== state.activeTurnId) {
      invalidateSpeculativePiper('turn_mismatch', { voiceTrace });
      return null;
    }

    if (
      active.invalidated ||
      active.consumed ||
      (active.status !== 'phonemizing' &&
        active.status !== 'synthesizing' &&
        active.status !== 'ready')
    ) {
      invalidateSpeculativePiper('invalid_ticket_state', { voiceTrace });
      return null;
    }

    const finalSeg0 = Array.isArray(segments) && segments.length > 0 ? segments[0] : null;
    const activeVoiceId = getActivePiperVoiceId();
    const speechSpeed = getActivePiperSpeechSpeed();
    const normalizedFinalEmotion =
      window.PaulineContext && typeof window.PaulineContext.normalizePaulineEmotion === 'function'
        ? window.PaulineContext.normalizePaulineEmotion(options.emotion, 'neutre')
        : options.emotion || 'neutre';

    const finalScales = finalSeg0 && finalSeg0.scales ? finalSeg0.scales : null;
    const parityOk = Boolean(
      finalSeg0 &&
        finalScales &&
        activeVoiceId === active.voiceId &&
        speechSpeed === active.speechSpeed &&
        normalizedFinalEmotion === active.emotion &&
        finalSeg0.text === active.seg0Text &&
        Number(finalScales.noiseScale) === active.scales.noiseScale &&
        Number(finalScales.lengthScale) === active.scales.lengthScale &&
        Number(finalScales.noiseW) === active.scales.noiseW
    );

    if (!parityOk) {
      invalidateSpeculativePiper('t4_parity_mismatch', { voiceTrace });
      return null;
    }

    // Consommation à usage unique et prise en charge stricte par ce tour T4
    active.consumed = true;
    active.status = 'consumed';
    active.voiceTrace = voiceTrace;
    state.piper.activeSpeculative = null;
    state.piper.activeConsumedSpecRunId = active.specRunId;
    syncSpeculativeTraceFromTicket(active, voiceTrace);
    return active;
  }

  function startPiperChunkSynthesis(runId, phonemeIds, scales = null) {
    const enqueuedPerfMs = performance.now();
    const mainSentEpochMs = nowEpochMs();
    const promise = callPiperWorker(
      'synthesizeFromPhonemeIds',
      { runId, phonemeIds, scales, mainSentEpochMs },
      { runId }
    ).then((res) => {
      const resolvedPerfMs = performance.now();
      const resolvedEpochMs = nowEpochMs();
      const metrics = (res && res.metrics) || {};
      const workerSentEpochMs = Number(metrics.workerSentEpochMs || 0);
      return {
        samples: new Float32Array(res.samplesBuffer),
        sampleRate: Number(res.sampleRate || state.piper.sampleRate || 22050),
        diag: {
          enqueuedPerfMs,
          resolvedPerfMs,
          mainRoundTripMs: Number((resolvedPerfMs - enqueuedPerfMs).toFixed(2)),
          workerToMainMs:
            workerSentEpochMs > 0
              ? Number(Math.max(0, resolvedEpochMs - workerSentEpochMs).toFixed(2))
              : 0,
          metrics,
        },
      };
    });
    // Prevent unhandled rejections if cancelled while playing the preceding chunk
    promise.catch(() => undefined);
    promise.enqueuedPerfMs = enqueuedPerfMs;
    return promise;
  }

  const PIPER_LOOKAHEAD_CHUNKS = 4;
  const PIPER_PREBUFFER_MAX_CHUNKS = 2; // segment 0 + au plus segment 1 (jamais de blocage sur segment 2)
  const PIPER_PREBUFFER_MAX_AUDIO_MS = 4500;
  const PIPER_PREBUFFER_MAX_WAIT_MS = 800;
  const PIPER_PREBUFFER_SLOW_RTF_THRESHOLD = 0.95;
  const PIPER_PREBUFFER_MIN_SIGNIFICANT_GAP_MS = 300;
  const PIPER_PREBUFFER_DEFAULT_RTF_BY_VOICE = {
    'fr_FR-siwis-low': 0.85,
    'fr_FR-siwis-medium': 1.35,
  };

  function getPiperEffectiveIdCount(phonemeIds) {
    const rawLen = Array.isArray(phonemeIds)
      ? phonemeIds.length
      : Number.isFinite(Number(phonemeIds))
        ? Number(phonemeIds)
        : 0;
    if (rawLen <= 0) return 0;
    return rawLen > 4 ? rawLen - 3 : rawLen;
  }

  function resolvePiperAdaptiveRtf(activeVoiceId, currentOnnxMsSum, currentEffectivePlaybackMsSum) {
    const voiceKey = normalizePiperVoiceId(activeVoiceId);
    const allVoiceRuns = (Array.isArray(state.piper.diagRuns) ? state.piper.diagRuns : []).filter(
      (r) =>
        r &&
        r.voiceId === voiceKey &&
        (Number(r.totalAudioMs || r.rawTotalAudioMs) || 0) >= 500 &&
        (Number(r.globalOnnxRtf || r.rawOnnxRtf) || 0) > 0
    );
    const warmVoiceRuns = allVoiceRuns.filter((r) => !r.sessionColdBeforeBatch);
    const recentAll = allVoiceRuns.slice(-3);
    const recentWarm = warmVoiceRuns.slice(-3);
    const latestAllRun = recentAll.length > 0 ? recentAll[recentAll.length - 1] : null;
    const latestAllRtf = latestAllRun
      ? Number(latestAllRun.globalOnnxRtf || latestAllRun.rawOnnxRtf || 0)
      : 0;
    const candidateRuns =
      recentWarm.length > 0 && !(latestAllRun && latestAllRun.sessionColdBeforeBatch && latestAllRtf >= 0.92)
        ? recentWarm
        : recentAll;

    let histRtf = null;
    if (candidateRuns.length > 0) {
      const weights = [1, 2, 4];
      const offset = weights.length - candidateRuns.length;
      let weightedSum = 0;
      let weightTotal = 0;
      let latestCandRtf = 0;
      for (let i = 0; i < candidateRuns.length; i += 1) {
        const w = weights[Math.max(0, offset + i)] || i + 1;
        const rtfVal = Number(candidateRuns[i].globalOnnxRtf || candidateRuns[i].rawOnnxRtf || 0);
        if (Number.isFinite(rtfVal) && rtfVal > 0) {
          weightedSum += rtfVal * w;
          weightTotal += w;
          latestCandRtf = rtfVal;
        }
      }
      if (weightTotal > 0) {
        const weightedHist = Math.max(0.05, Math.min(3.0, weightedSum / weightTotal));
        // Ne pas laisser d'anciennes bonnes mesures masquer un ralentissement recent
        histRtf =
          latestCandRtf > weightedHist
            ? Math.max(weightedHist, 0.75 * latestCandRtf + 0.25 * weightedHist)
            : weightedHist;
      }
    }

    const priorRtf = PIPER_PREBUFFER_DEFAULT_RTF_BY_VOICE[voiceKey] || 0.85;
    const baselineRtf = histRtf !== null ? histRtf : priorRtf;

    if (currentEffectivePlaybackMsSum > 0 && currentOnnxMsSum > 0) {
      const observedPlaybackRtf = Math.max(
        0.05,
        Math.min(3.0, currentOnnxMsSum / currentEffectivePlaybackMsSum)
      );
      if (currentEffectivePlaybackMsSum >= 600) {
        const blended = 0.70 * observedPlaybackRtf + 0.30 * baselineRtf;
        if (observedPlaybackRtf > baselineRtf) {
          // Protection asymetrique : un ralentissement observe sur le segment 0 prime sur l'historique
          return currentEffectivePlaybackMsSum >= 900
            ? Math.max(blended, observedPlaybackRtf)
            : Math.max(blended, 0.85 * observedPlaybackRtf + 0.15 * baselineRtf);
        }
        return blended;
      }
      return 0.35 * observedPlaybackRtf + 0.65 * baselineRtf;
    }

    return baselineRtf;
  }

  function evaluatePiperPrebufferDecision(
    prebuffered,
    segments,
    phonemeIdsPerChunk,
    activeVoiceId,
    priorDecisionReason = ''
  ) {
    const k = Array.isArray(prebuffered) ? prebuffered.length : 0;
    const total = Array.isArray(segments) ? segments.length : 0;
    if (k <= 0) {
      return { shouldWait: false, reason: 'immediate_no_segment' };
    }
    if (k >= total) {
      return {
        shouldWait: false,
        reason:
          total <= 1
            ? 'immediate_single_segment'
            : priorDecisionReason === 'wait_seg1'
              ? 'wait_seg1_complete'
              : 'immediate_all_ready',
      };
    }
    if (k >= PIPER_PREBUFFER_MAX_CHUNKS) {
      return {
        shouldWait: false,
        reason: priorDecisionReason === 'wait_seg1' ? 'wait_seg1_limit_reached' : 'limit_reached',
      };
    }

    const item0 = prebuffered[0];
    if (!item0) {
      return { shouldWait: false, reason: 'immediate_no_segment' };
    }

    const seg0 = segments[0] || {};
    const seg0OnnxMs = Math.max(0, Number(item0.onnxInferenceMs) || 0);
    const seg0EffectiveAudioMs = Math.max(0, Number(item0.effectivePlaybackMs) || 0);
    const seg0TrimmedNominalMs = Math.max(0, Number(item0.trimmedNominalMs) || 0);
    const pause0Ms = total > 1 ? Math.max(0, Number(seg0.pauseAfterMs) || 0) : 0;
    const seg0PlaybackBudgetMs = seg0EffectiveAudioMs + pause0Ms;

    if (seg0PlaybackBudgetMs >= PIPER_PREBUFFER_MAX_AUDIO_MS) {
      return {
        shouldWait: false,
        reason: 'immediate_seg0_sufficient',
        seg0EffectiveAudioMs,
        seg0PlaybackBudgetMs,
      };
    }

    const effectivePlaybackRtf = resolvePiperAdaptiveRtf(
      activeVoiceId,
      seg0OnnxMs,
      seg0EffectiveAudioMs
    );

    if (effectivePlaybackRtf >= PIPER_PREBUFFER_SLOW_RTF_THRESHOLD) {
      return {
        shouldWait: false,
        reason: 'immediate_perf_insufficient',
        effectivePlaybackRtf,
        seg0EffectiveAudioMs,
        seg0PlaybackBudgetMs,
      };
    }

    const lenScale0 =
      Number(seg0.scales && seg0.scales.lengthScale) > 0 ? Number(seg0.scales.lengthScale) : 1.0;
    const baseRate0 = Math.max(
      0.97,
      Math.min(1.03, Number(seg0.audioProfile && seg0.audioProfile.baseRate) || 1.0)
    );
    const scaledId0 = getPiperEffectiveIdCount(phonemeIdsPerChunk[0]) * lenScale0;
    const refTrimmedNominalMs0 =
      seg0TrimmedNominalMs > 0 ? seg0TrimmedNominalMs : seg0EffectiveAudioMs * baseRate0;
    const trimmedNominalMsPerScaledId =
      scaledId0 > 0 && seg0EffectiveAudioMs >= 350
        ? Math.max(22, Math.min(105, refTrimmedNominalMs0 / scaledId0))
        : 42;

    // Horizon limite au seul segment suivant (m = 1)
    const seg1 = segments[1] || {};
    const effectiveIds1 = getPiperEffectiveIdCount(phonemeIdsPerChunk[1]);
    const lenScale1 =
      Number(seg1.scales && seg1.scales.lengthScale) > 0 ? Number(seg1.scales.lengthScale) : 1.0;
    const baseRate1 = Math.max(
      0.97,
      Math.min(1.03, Number(seg1.audioProfile && seg1.audioProfile.baseRate) || 1.0)
    );

    const estSeg1PlaybackMs = Math.max(
      120,
      (effectiveIds1 * lenScale1 * trimmedNominalMsPerScaledId) / baseRate1
    );
    const estSeg1OnnxMs = estSeg1PlaybackMs * effectivePlaybackRtf + 20;
    const safetyMarginMs = 90 + 0.05 * estSeg1OnnxMs;
    const projectedDeficitMs = estSeg1OnnxMs + safetyMarginMs - seg0PlaybackBudgetMs;

    if (projectedDeficitMs > PIPER_PREBUFFER_MAX_WAIT_MS) {
      return {
        shouldWait: false,
        reason: 'immediate_deficit_exceeds_cap',
        effectivePlaybackRtf,
        seg0EffectiveAudioMs,
        seg0PlaybackBudgetMs,
        estSeg1OnnxMs,
        projectedDeficitMs,
        maxWaitMs: PIPER_PREBUFFER_MAX_WAIT_MS,
      };
    }

    if (projectedDeficitMs > PIPER_PREBUFFER_MIN_SIGNIFICANT_GAP_MS) {
      const targetMaxWaitMs = Math.max(
        0,
        Math.min(PIPER_PREBUFFER_MAX_WAIT_MS, Math.ceil(projectedDeficitMs))
      );
      return {
        shouldWait: true,
        reason: 'wait_seg1',
        effectivePlaybackRtf,
        seg0EffectiveAudioMs,
        seg0PlaybackBudgetMs,
        estSeg1OnnxMs,
        projectedDeficitMs,
        maxWaitMs: targetMaxWaitMs,
      };
    }

    return {
      shouldWait: false,
      reason: 'immediate_seg0_sufficient',
      effectivePlaybackRtf,
      seg0EffectiveAudioMs,
      seg0PlaybackBudgetMs,
      estSeg1OnnxMs,
      projectedDeficitMs,
      maxWaitMs: 0,
    };
  }

  function shouldPrebufferMorePiperChunks(prebuffered, segments, phonemeIdsPerChunk, activeVoiceId) {
    return Boolean(
      evaluatePiperPrebufferDecision(prebuffered, segments, phonemeIdsPerChunk, activeVoiceId)
        .shouldWait
    );
  }

  async function runPiperPhonemizeWithRecovery(chunksText, runId) {
    const activeVoiceId = getActivePiperVoiceId();
    const ensureStartPerfMs = performance.now();
    try {
      const initRes = await ensurePiperWorkerReady({ voiceId: activeVoiceId });
      const workerEnsureMs = performance.now() - ensureStartPerfMs;
      if (runId !== state.speechRunId) return null;
      if (!initRes || !initRes.stored) {
        throw wrapPiperStageError(
          'Stockage OPFS',
          new Error('Modèle ' + activeVoiceId + ' introuvable dans OPFS.')
        );
      }
      const batchRes = await callPiperWorker(
        'phonemizeBatch',
        { runId, chunks: chunksText, mainSentEpochMs: nowEpochMs() },
        { runId }
      );
      if (batchRes && typeof batchRes === 'object') {
        batchRes.workerEnsureMs = Number(workerEnsureMs.toFixed(2));
      }
      return batchRes;
    } catch (err) {
      if ((err && err.cancelled) || runId !== state.speechRunId) {
        throw err;
      }
      const msg = (err && (err.message || String(err))) || '';
      if (!/\[Web Worker\]/i.test(msg)) {
        throw err;
      }
      // Transparently recover once if Android Chrome terminated the idle Worker in background
      terminatePiperWorker('[Web Worker] Reprise du Worker Piper…');
      const retryEnsureStartPerfMs = performance.now();
      const retryInit = await ensurePiperWorkerReady({
        voiceId: activeVoiceId,
        forceReload: true,
      });
      const workerEnsureMs = performance.now() - retryEnsureStartPerfMs;
      if (runId !== state.speechRunId) return null;
      if (!retryInit || !retryInit.stored) {
        throw err;
      }
      const retryBatchRes = await callPiperWorker(
        'phonemizeBatch',
        { runId, chunks: chunksText, mainSentEpochMs: nowEpochMs() },
        { runId }
      );
      if (retryBatchRes && typeof retryBatchRes === 'object') {
        retryBatchRes.workerEnsureMs = Number(workerEnsureMs.toFixed(2));
        retryBatchRes.workerRecovered = true;
      }
      return retryBatchRes;
    }
  }

  async function speakWithPiper(cleanText, runId, options = {}) {
    const voiceTrace =
      options && options.voiceTrace && options.voiceTrace.speechRunId === runId
        ? options.voiceTrace
        : null;
    const speechSpeed = getActivePiperSpeechSpeed();
    const fallbackLengthScale =
      speechSpeed !== 1 ? Number((1 / speechSpeed).toFixed(3)) : null;
    const segments =
      window.PaulineSpeech && typeof window.PaulineSpeech.segmentExpressiveSpeech === 'function'
        ? window.PaulineSpeech.segmentExpressiveSpeech(cleanText, options.emotion, { speechSpeed })
        : splitTextIntoSpeechChunks(cleanText).map((t) => ({
            text: t,
            kind: 'statement',
            scales: fallbackLengthScale !== null ? { lengthScale: fallbackLengthScale } : null,
            audioProfile: null,
            pauseAfterMs: 140,
          }));
    if (segments.length === 0) {
      if (voiceTrace) {
        finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'no_segments');
      }
      return;
    }

    state.isSpeaking = true;
    updateStatusLine();
    updatePiperUI();

    let playedAnyChunk = false;
    let audioQueue = null;
    const workerWasReadyBeforeRun = Boolean(state.piper.workerReady && state.piper.worker);
    let diagRecorded = false;
    const nowDate = new Date();
    const activeSpec = getActivePiperVoiceSpec();
    const diagTimeLabel = formatVoiceDelayTimeLabel(nowDate);
    const diagRun = {
      runId,
      voiceId: activeSpec.id,
      sampleRate: state.piper.sampleRate || activeSpec.sampleRate,
      testLabel: options.testLabel ? String(options.testLabel) : '',
      timeLabel: diagTimeLabel,
      emotion: String(options.emotion || 'neutre'),
      workerWasReadyBeforeRun,
      workerEnsureMs: 0,
      phonemizeBatchTotalMs: 0,
      ensureSessionBeforePhonemizeMs: 0,
      sessionColdBeforeBatch: false,
      mainToWorkerPhonemizeMs: 0,
      workerUptimeMs: 0,
      audioCtxStateStart: state.audioCtx ? state.audioCtx.state : 'none',
      audioBaseLatencyMs:
        state.audioCtx && typeof state.audioCtx.baseLatency === 'number'
          ? Number((state.audioCtx.baseLatency * 1000).toFixed(1))
          : -1,
      audioOutputLatencyMs:
        state.audioCtx && typeof state.audioCtx.outputLatency === 'number'
          ? Number((state.audioCtx.outputLatency * 1000).toFixed(1))
          : -1,
      segments: [],
      totalAudioMs: 0,
      rawTotalAudioMs: 0,
      totalOnnxMs: 0,
      totalUnderrunMs: 0,
      maxUnderrunMs: 0,
      globalOnnxRtf: 0,
      rawOnnxRtf: 0,
      globalComputeRtf: 0,
      slowSegmentCount: 0,
      prebufferedChunks: 0,
      prebufferWaitMs: 0,
      prebufferTimedOut: false,
      seg0EffectiveAudioMs: 0,
      seg1OnnxMs: null,
      seg1RemainingAfterPrebufferMs: null,
      prebufferDecisionReason: '',
      likelyCause: 'FLUIDE',
    };

    const t4BaselinePerfMs =
      voiceTrace && voiceTrace.milestones && typeof voiceTrace.milestones.t4PerfMs === 'number'
        ? voiceTrace.milestones.t4PerfMs
        : getHighResNowMs();
    let claimedSpeculative = claimSpeculativePiperSeg0ForTurn(segments, {
      ...options,
      voiceTrace,
    });
    const consumedSpecRunId = claimedSpeculative ? claimedSpeculative.specRunId : null;

    const prebuffered = [];
    let synthPromises = [];
    const clearPrebuffered = () => {
      for (let p = 0; p < prebuffered.length; p += 1) {
        const item = prebuffered[p];
        if (item) {
          if (item.audioData) {
            item.audioData.samples = null;
          }
          item.trimmedSamples = null;
          item.audioData = null;
          prebuffered[p] = null;
        }
      }
      prebuffered.length = 0;
    };

    try {
      const chunksText = segments.map((s) => s.text);
      const t5aPerfMs = Math.max(t4BaselinePerfMs, getHighResNowMs());
      if (voiceTrace) {
        voiceTrace.voiceEngine = 'piper';
        voiceTrace.milestones.t5aPerfMs = t5aPerfMs;
        voiceTrace.piper.voiceId = activeSpec.id;
      }

      if (claimedSpeculative && !claimedSpeculative.phonemeIds) {
        const phonOk = await claimedSpeculative.phonemizeDonePromise;
        if (runId !== state.speechRunId) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_phonemize');
          }
          return;
        }
        if (!phonOk || !claimedSpeculative.phonemeIds || !claimedSpeculative.synthPromise) {
          claimedSpeculative.consumed = false;
          claimedSpeculative.status = 'invalidated';
          claimedSpeculative.invalidatedReason =
            claimedSpeculative.invalidatedReason || 'phonemize_failed';
          syncSpeculativeTraceFromTicket(claimedSpeculative, voiceTrace);
          if (state.piper.activeConsumedSpecRunId === consumedSpecRunId) {
            state.piper.activeConsumedSpecRunId = null;
          }
          claimedSpeculative = null;
        }
      }

      let batch = null;
      let phonemeStats = [];
      let phonemeIdsPerChunk = [];
      let phonemesPerChunk = [];
      let t5BatchEndPerfMs = Math.max(t5aPerfMs, getHighResNowMs());

      if (claimedSpeculative) {
        const tailChunksText = chunksText.slice(1);
        if (tailChunksText.length > 0) {
          batch = await runPiperPhonemizeWithRecovery(tailChunksText, runId);
          t5BatchEndPerfMs = Math.max(t5aPerfMs, getHighResNowMs());
          if (!batch || runId !== state.speechRunId) {
            if (voiceTrace) {
              finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_phonemize');
            }
            return;
          }
          diagRun.workerEnsureMs = Number(batch.workerEnsureMs || 0);
          diagRun.phonemizeBatchTotalMs = Number(batch.phonemizeBatchTotalMs || 0);
          diagRun.ensureSessionBeforePhonemizeMs = Number(
            batch.ensureSessionBeforePhonemizeMs || 0
          );
          diagRun.sessionColdBeforeBatch = Boolean(
            batch.sessionColdBeforeBatch || batch.workerRecovered
          );
          diagRun.mainToWorkerPhonemizeMs = Number(batch.mainToWorkerPhonemizeMs || 0);
          diagRun.workerUptimeMs = Number(batch.workerUptimeMs || 0);
          if (batch.sampleRate) {
            diagRun.sampleRate = Number(batch.sampleRate);
          }
          const tailStats = Array.isArray(batch.phonemizeStats) ? batch.phonemizeStats : [];
          const tailIds = Array.isArray(batch.phonemeIdsPerChunk)
            ? batch.phonemeIdsPerChunk
            : [];
          const tailPhonemes = Array.isArray(batch.phonemesPerChunk)
            ? batch.phonemesPerChunk
            : [];
          phonemeStats = [
            claimedSpeculative.phonemeStat || {
              phonemizeMs: Number(claimedSpeculative.phonemizeMs || 0),
              phonemeCount: claimedSpeculative.phonemeIds.length,
              phonemizerCold: false,
            },
            ...tailStats,
          ];
          phonemeIdsPerChunk = [claimedSpeculative.phonemeIds, ...tailIds];
          phonemesPerChunk = [
            Array.isArray(claimedSpeculative.phonemes) ? claimedSpeculative.phonemes : [],
            ...tailPhonemes,
          ];
        } else {
          phonemeStats = [
            claimedSpeculative.phonemeStat || {
              phonemizeMs: Number(claimedSpeculative.phonemizeMs || 0),
              phonemeCount: claimedSpeculative.phonemeIds.length,
              phonemizerCold: false,
            },
          ];
          phonemeIdsPerChunk = [claimedSpeculative.phonemeIds];
          phonemesPerChunk = [
            Array.isArray(claimedSpeculative.phonemes) ? claimedSpeculative.phonemes : [],
          ];
        }
      } else {
        batch = await runPiperPhonemizeWithRecovery(chunksText, runId);
        t5BatchEndPerfMs = Math.max(t5aPerfMs, getHighResNowMs());
        if (!batch || runId !== state.speechRunId) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_phonemize');
          }
          return;
        }

        diagRun.workerEnsureMs = Number(batch.workerEnsureMs || 0);
        diagRun.phonemizeBatchTotalMs = Number(batch.phonemizeBatchTotalMs || 0);
        diagRun.ensureSessionBeforePhonemizeMs = Number(batch.ensureSessionBeforePhonemizeMs || 0);
        diagRun.sessionColdBeforeBatch = Boolean(
          batch.sessionColdBeforeBatch || batch.workerRecovered
        );
        diagRun.mainToWorkerPhonemizeMs = Number(batch.mainToWorkerPhonemizeMs || 0);
        diagRun.workerUptimeMs = Number(batch.workerUptimeMs || 0);
        if (batch.sampleRate) {
          diagRun.sampleRate = Number(batch.sampleRate);
        }

        phonemeStats = Array.isArray(batch.phonemizeStats) ? batch.phonemizeStats : [];
        phonemeIdsPerChunk = Array.isArray(batch.phonemeIdsPerChunk)
          ? batch.phonemeIdsPerChunk
          : [];
        phonemesPerChunk = Array.isArray(batch.phonemesPerChunk)
          ? batch.phonemesPerChunk
          : [];
      }

      if (phonemeIdsPerChunk.length === 0) {
        throw wrapPiperStageError(
          'Phonémisation WASM',
          new Error('Aucun phonème généré pour la réponse.')
        );
      }

      const total = phonemeIdsPerChunk.length;
      if (voiceTrace) {
        const seg0PhonMs =
          phonemeStats[0] && Number.isFinite(Number(phonemeStats[0].phonemizeMs))
            ? Number(phonemeStats[0].phonemizeMs)
            : null;
        let t5bPerfMs = t5BatchEndPerfMs;
        if (claimedSpeculative) {
          t5bPerfMs = t5aPerfMs;
          voiceTrace.piper.t5bEstimatedSeg0 = false;
        } else if (total > 1 && seg0PhonMs !== null) {
          const seg0EndEstimate =
            t5aPerfMs +
            diagRun.workerEnsureMs +
            diagRun.mainToWorkerPhonemizeMs +
            diagRun.ensureSessionBeforePhonemizeMs +
            seg0PhonMs;
          t5bPerfMs = Math.max(t5aPerfMs, Math.min(t5BatchEndPerfMs, seg0EndEstimate));
          voiceTrace.piper.t5bEstimatedSeg0 = true;
        }
        voiceTrace.milestones.t5bPerfMs = t5bPerfMs;
        voiceTrace.piper.sampleRate = diagRun.sampleRate;
        voiceTrace.piper.segmentCount = total;
        voiceTrace.piper.workerEnsureMs = diagRun.workerEnsureMs;
        voiceTrace.piper.phonemizeBatchTotalMs = diagRun.phonemizeBatchTotalMs;
        voiceTrace.piper.seg0PhonemizeMs = seg0PhonMs;
        voiceTrace.piper.sessionColdBeforeBatch = diagRun.sessionColdBeforeBatch;
      }

      synthPromises = new Array(total);
      const segDiagByIdx = new Array(total);
      let nextToEnqueue = 0;
      let completedCount = 0;

      if (claimedSpeculative) {
        nextToEnqueue = 1;
        const postT4EnqueuePerfMs = Math.max(
          t4BaselinePerfMs,
          voiceTrace && typeof voiceTrace.milestones.t5bPerfMs === 'number'
            ? voiceTrace.milestones.t5bPerfMs
            : t5aPerfMs,
          performance.now()
        );
        const wrapClaimedAudioData = (rawAudioData) => {
          const resolvedPostT4PerfMs = Math.max(
            postT4EnqueuePerfMs,
            getHighResNowMs(),
            rawAudioData && rawAudioData.diag && typeof rawAudioData.diag.resolvedPerfMs === 'number'
              ? rawAudioData.diag.resolvedPerfMs
              : 0
          );
          if (claimedSpeculative) {
            const totalSeg0ComputeMs =
              (Number(claimedSpeculative.phonemizeMs) || 0) +
              (Number(claimedSpeculative.onnxMs) || 0);
            const elapsedBeforeT4Ms = Math.max(0, t4BaselinePerfMs - claimedSpeculative.startPerfMs);
            claimedSpeculative.savedMs = Number(
              Math.min(elapsedBeforeT4Ms, totalSeg0ComputeMs).toFixed(1)
            );
            syncSpeculativeTraceFromTicket(claimedSpeculative, voiceTrace);
          }
          if (!rawAudioData) return null;
          return {
            ...rawAudioData,
            diag: {
              ...(rawAudioData.diag || {}),
              enqueuedPerfMs: postT4EnqueuePerfMs,
              resolvedPerfMs: resolvedPostT4PerfMs,
            },
          };
        };

        if (claimedSpeculative.audioData) {
          const preAudioData = claimedSpeculative.audioData;
          claimedSpeculative.audioData = null;
          synthPromises[0] = Promise.resolve(wrapClaimedAudioData(preAudioData));
        } else if (claimedSpeculative.synthPromise) {
          synthPromises[0] = claimedSpeculative.synthPromise.then((resAudio) =>
            wrapClaimedAudioData(resAudio)
          );
        } else {
          nextToEnqueue = 0;
        }
        if (synthPromises[0]) {
          synthPromises[0].catch(() => undefined);
          synthPromises[0].enqueuedPerfMs = postT4EnqueuePerfMs;
        }
      }

      const pumpSynthesisQueue = (baseIdx) => {
        const targetLimit = Math.min(total, baseIdx + PIPER_LOOKAHEAD_CHUNKS);
        while (nextToEnqueue < targetLimit && runId === state.speechRunId) {
          const idx = nextToEnqueue;
          nextToEnqueue += 1;
          const seg = segments[idx] || {};
          synthPromises[idx] = startPiperChunkSynthesis(
            runId,
            phonemeIdsPerChunk[idx],
            seg.scales || null
          );
        }
      };

      const audioCtx = ensureAudioContextInstance();
      if (audioCtx) {
        diagRun.audioCtxStateStart = audioCtx.state;
        diagRun.audioBaseLatencyMs =
          typeof audioCtx.baseLatency === 'number'
            ? Number((audioCtx.baseLatency * 1000).toFixed(1))
            : -1;
        diagRun.audioOutputLatencyMs =
          typeof audioCtx.outputLatency === 'number'
            ? Number((audioCtx.outputLatency * 1000).toFixed(1))
            : -1;
      }
      if (audioCtx && typeof audioCtx.createBuffer === 'function') {
        audioQueue = createPiperAudioQueue(audioCtx, runId);
        state.activeStopAudio = () => {
          if (audioQueue) audioQueue.stopAll();
        };
      }

      // Immediately pipeline the first window of segments into the Worker queue
      pumpSynthesisQueue(0);
      if (voiceTrace && synthPromises[0] && typeof synthPromises[0].enqueuedPerfMs === 'number') {
        const minT6a =
          typeof voiceTrace.milestones.t5bPerfMs === 'number'
            ? voiceTrace.milestones.t5bPerfMs
            : t5aPerfMs;
        voiceTrace.milestones.t6aPerfMs = Math.max(minT6a, synthPromises[0].enqueuedPerfMs);
      }

      let prevEndDiag = null;
      const scheduleAndConsumeSegment = async (
        idx,
        samplesForQueue,
        sampleRate,
        audioDiag,
        awaitedWaitMs,
        chunkOptions = null
      ) => {
        if (runId !== state.speechRunId) return false;

        const currentSeg = segments[idx] || {};
        const pStat = phonemeStats[idx] || {};
        const wMetrics = (audioDiag && audioDiag.metrics) || {};
        const resolvedPerfMs = (audioDiag && audioDiag.resolvedPerfMs) || performance.now();

        const segEntry = {
          idx,
          kind: currentSeg.kind || 'statement',
          chars: currentSeg.text ? currentSeg.text.length : 0,
          phonemeCount:
            Number(pStat.phonemeCount || wMetrics.phonemeCount || phonemeIdsPerChunk[idx].length),
          pauseAfterMs: idx < total - 1 ? Number(currentSeg.pauseAfterMs || 0) : 0,
          phonemizeMs: Number(pStat.phonemizeMs || 0),
          phonemizerCold: Boolean(pStat.phonemizerCold),
          mainToWorkerMs: Number(wMetrics.mainToWorkerMs || 0),
          workerToMainMs: Number((audioDiag && audioDiag.workerToMainMs) || 0),
          onnxQueueWaitMs: Number(wMetrics.onnxQueueWaitMs || 0),
          sessionCold: Boolean(wMetrics.sessionCold),
          ensureSessionMs: Number(wMetrics.ensureSessionMs || 0),
          tensorPrepMs: Number(wMetrics.tensorPrepMs || 0),
          onnxInferenceMs: Number(wMetrics.onnxInferenceMs || 0),
          extractPcmMs: Number(wMetrics.extractPcmMs || 0),
          workerTotalMs: Number(wMetrics.workerTotalMs || 0),
          awaitedWaitMs: Number(awaitedWaitMs.toFixed(2)),
          rawPcmMs: Number(wMetrics.rawPcmMs || 0),
          trimmedPcmMs: 0,
          scheduledAudioMs: 0,
          computeMs: 0,
          rtf: 0,
          slowerThanAudio: false,
          queueBufferedBeforeSec: 0,
          queueBufferedAfterSec: 0,
          queueRemainingSecAtPrevEnd: prevEndDiag ? Number(prevEndDiag.queueRemainingSecAtEnd || 0) : 0,
          readyDelayAfterPrevEndMs:
            prevEndDiag && prevEndDiag.endedPerfMs > 0
              ? Number(Math.max(0, resolvedPerfMs - prevEndDiag.endedPerfMs).toFixed(2))
              : 0,
          readyBeforePrevEnd: Boolean(prevEndDiag && resolvedPerfMs < prevEndDiag.endedPerfMs),
          audioUnderrunMs: 0,
          webAudioClockDriftMs: 0,
          audioCtxState: audioCtx ? audioCtx.state : 'fallback',
        };
        segDiagByIdx[idx] = segEntry;
        diagRun.segments.push(segEntry);

        if (audioQueue) {
          try {
            audioQueue.scheduleChunk(
              samplesForQueue,
              sampleRate,
              currentSeg.audioProfile || null,
              idx < total - 1 ? currentSeg.pauseAfterMs : 0,
              (endInfo) => {
                completedCount += 1;
                if (endInfo && segEntry._scheduledInfo) {
                  const expectedWallMs =
                    segEntry.scheduledAudioMs +
                    (segEntry._scheduledInfo.startAtCtx - segEntry._scheduledInfo.nowCtx) * 1000;
                  const wallPlayMs = endInfo.endedPerfMs - segEntry._scheduledInfo.scheduledPerfMs;
                  segEntry.webAudioClockDriftMs = Number((wallPlayMs - expectedWallMs).toFixed(1));
                }
                if (endInfo && !endInfo.stoppedByCancel) {
                  prevEndDiag = endInfo;
                }
                if (runId === state.speechRunId) {
                  pumpSynthesisQueue(completedCount);
                }
              },
              (schedInfo) => {
                segEntry._scheduledInfo = schedInfo;
                scheduleVoiceVisemeChunk(
                  runId,
                  phonemesPerChunk[idx],
                  schedInfo.startAtCtx,
                  schedInfo.endAtCtx
                );
                segEntry.rawPcmMs = schedInfo.rawPcmMs;
                segEntry.trimmedPcmMs = schedInfo.trimmedPcmMs;
                segEntry.scheduledAudioMs = schedInfo.scheduledAudioMs;
                segEntry.queueBufferedBeforeSec = schedInfo.queueBufferedBeforeSec;
                segEntry.queueBufferedAfterSec = schedInfo.queueBufferedAfterSec;
                segEntry.audioUnderrunMs = schedInfo.underrunMs;
                segEntry.audioCtxState = schedInfo.audioCtxState;
                const computeMs =
                  segEntry.phonemizeMs + segEntry.onnxInferenceMs + segEntry.extractPcmMs;
                segEntry.computeMs = Number(computeMs.toFixed(2));
                segEntry.rtf =
                  segEntry.scheduledAudioMs > 0
                    ? Number((computeMs / segEntry.scheduledAudioMs).toFixed(2))
                    : 0;
                segEntry.slowerThanAudio =
                  segEntry.scheduledAudioMs > 0 && computeMs > segEntry.scheduledAudioMs;
                if (idx === 0 && diagRun.seg0EffectiveAudioMs <= 0) {
                  diagRun.seg0EffectiveAudioMs = Number(segEntry.scheduledAudioMs.toFixed(1));
                  if (voiceTrace) {
                    voiceTrace.piper.seg0EffectiveAudioMs = diagRun.seg0EffectiveAudioMs;
                  }
                }
                if (idx === 1) {
                  diagRun.seg1OnnxMs = Number(segEntry.onnxInferenceMs.toFixed(1));
                  if (voiceTrace) {
                    voiceTrace.piper.seg1OnnxMs = diagRun.seg1OnnxMs;
                  }
                }
                if (idx === 0 && voiceTrace && voiceTrace.milestones.t7PerfMs === null) {
                  const t7PerfMs = Number(schedInfo.scheduledPerfMs);
                  const webAudioStartDelayMs = Math.max(
                    0,
                    (Number(schedInfo.startAtCtx) - Number(schedInfo.nowCtx)) * 1000
                  );
                  const baseLatMs =
                    typeof diagRun.audioBaseLatencyMs === 'number' && diagRun.audioBaseLatencyMs >= 0
                      ? diagRun.audioBaseLatencyMs
                      : null;
                  const outLatMs =
                    typeof diagRun.audioOutputLatencyMs === 'number' && diagRun.audioOutputLatencyMs >= 0
                      ? diagRun.audioOutputLatencyMs
                      : null;
                  const hwLatMs = outLatMs !== null ? outLatMs : baseLatMs;
                  voiceTrace.milestones.t7PerfMs = t7PerfMs;
                  voiceTrace.milestones.t8PerfMs =
                    t7PerfMs + webAudioStartDelayMs + (hwLatMs !== null ? hwLatMs : 0);
                  voiceTrace.audio.ctxState = schedInfo.audioCtxState || diagRun.audioCtxStateStart || 'none';
                  voiceTrace.audio.webAudioStartDelayMs = Number(webAudioStartDelayMs.toFixed(1));
                  voiceTrace.audio.baseLatencyMs = baseLatMs;
                  voiceTrace.audio.outputLatencyMs = outLatMs;
                  voiceTrace.audio.hwLatencyMsUsed = hwLatMs;
                  voiceTrace.audio.t8IsEstimate = true;
                  voiceTrace.audio.t8IncludesHwLatency = hwLatMs !== null;
                  voiceTrace.audio.t8UnavailableReason = null;
                  computeVoiceDelayDurations(voiceTrace);
                  renderVoiceDelayDiagUI();
                }
              },
              chunkOptions
            );
          } catch (playErr) {
            throw wrapPiperStageError('Lecture Audio', playErr);
          }
          if (runId !== state.speechRunId) return false;
          state.piperAudioActive = true;
          playedAnyChunk = true;
          pumpSynthesisQueue(Math.max(completedCount, idx + 1));
          return true;
        }

        pumpSynthesisQueue(idx + 1);
        if (idx === 0 && voiceTrace && voiceTrace.milestones.t7PerfMs === null) {
          voiceTrace.milestones.t7PerfMs = getHighResNowMs();
          voiceTrace.milestones.t8PerfMs = null;
          voiceTrace.audio.ctxState = 'html_audio';
          voiceTrace.audio.t8UnavailableReason = 'repli Audio HTML (sans Web Audio)';
          computeVoiceDelayDurations(voiceTrace);
          renderVoiceDelayDiagUI();
        }
        try {
          await playPcmSamples(
            samplesForQueue,
            sampleRate,
            runId,
            currentSeg.audioProfile || null
          );
        } catch (playErr) {
          throw wrapPiperStageError('Lecture Audio', playErr);
        }
        completedCount += 1;
        playedAnyChunk = true;

        if (idx < total - 1 && currentSeg.pauseAfterMs > 0) {
          await waitSpeechPause(currentSeg.pauseAfterMs, runId);
          if (runId !== state.speechRunId) return false;
        }
        return true;
      };

      const recordSeg0OnnxMetrics = (audioData) => {
        if (!voiceTrace || voiceTrace.milestones.t6bPerfMs !== null) return;
        const aDiag = audioData && audioData.diag ? audioData.diag : null;
        const wMetrics = aDiag && aDiag.metrics ? aDiag.metrics : {};
        const rawT6b =
          aDiag && typeof aDiag.resolvedPerfMs === 'number' ? aDiag.resolvedPerfMs : getHighResNowMs();
        const minT6a =
          typeof voiceTrace.milestones.t6aPerfMs === 'number' ? voiceTrace.milestones.t6aPerfMs : 0;
        voiceTrace.milestones.t6bPerfMs = Math.max(minT6a, rawT6b);
        voiceTrace.piper.onnxQueueWaitMs = Number(wMetrics.onnxQueueWaitMs || 0);
        voiceTrace.piper.onnxInferenceMs = Number(wMetrics.onnxInferenceMs || 0);
        voiceTrace.piper.workerTotalMs = Number(wMetrics.workerTotalMs || 0);
        voiceTrace.piper.seg0RawPcmMs = Number(wMetrics.rawPcmMs || 0);
        voiceTrace.piper.seg0SessionCold = Boolean(wMetrics.sessionCold);
      };

      const awaitPiperPrebufferWithTimeout = (synthPromise, timeoutMs) => {
        return new Promise((resolve, reject) => {
          if (runId !== state.speechRunId) {
            reject(createPiperCancelledError());
            return;
          }
          if (!(timeoutMs > 0)) {
            resolve({ status: 'timeout', audioData: null });
            return;
          }
          let settled = false;
          let timerId = null;
          const cleanup = () => {
            if (timerId !== null) {
              clearTimeout(timerId);
              timerId = null;
            }
            if (state.activePauseCancel === onExternalCancel) {
              state.activePauseCancel = null;
            }
          };
          const onExternalCancel = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(createPiperCancelledError());
          };
          state.activePauseCancel = onExternalCancel;
          timerId = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ status: 'timeout', audioData: null });
          }, timeoutMs);

          Promise.resolve(synthPromise).then(
            (audioData) => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve({ status: 'resolved', audioData });
            },
            (err) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(err);
            }
          );
        });
      };

      let startLoopIndex = 0;
      let prebufferEndPerfMs = 0;
      if (audioQueue) {
        let seg0ResolvedPerfMs = 0;
        let afterSeg0PerfMs = 0;
        let priorPrebufferReason = '';
        let finalPrebufferDecision = null;
        let prebufferTimedOut = false;
        let enteredSeg1Wait = false;
        while (prebuffered.length < total && prebuffered.length < PIPER_PREBUFFER_MAX_CHUNKS) {
          if (runId !== state.speechRunId) {
            if (voiceTrace) {
              finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_onnx');
            }
            return;
          }
          const idx = prebuffered.length;
          pumpSynthesisQueue(completedCount);
          const beforeAwaitPerfMs = performance.now();
          let audioData = null;
          let awaitedWaitMs = 0;

          if (idx === 1) {
            enteredSeg1Wait = true;
            const rawDeficitCapMs =
              finalPrebufferDecision &&
              Number.isFinite(Number(finalPrebufferDecision.projectedDeficitMs))
                ? Math.ceil(Number(finalPrebufferDecision.projectedDeficitMs))
                : PIPER_PREBUFFER_MAX_WAIT_MS;
            const decisionCapMs =
              finalPrebufferDecision && Number.isFinite(Number(finalPrebufferDecision.maxWaitMs))
                ? Number(finalPrebufferDecision.maxWaitMs)
                : PIPER_PREBUFFER_MAX_WAIT_MS;
            const capMs = Math.max(
              0,
              Math.min(PIPER_PREBUFFER_MAX_WAIT_MS, rawDeficitCapMs, decisionCapMs)
            );
            const waitOriginPerfMs =
              seg0ResolvedPerfMs > 0 && seg0ResolvedPerfMs <= beforeAwaitPerfMs
                ? seg0ResolvedPerfMs
                : afterSeg0PerfMs > 0 && afterSeg0PerfMs <= beforeAwaitPerfMs
                  ? afterSeg0PerfMs
                  : beforeAwaitPerfMs;
            const elapsedSinceSeg0Ms = Math.max(0, beforeAwaitPerfMs - waitOriginPerfMs);
            const remainingBudgetMs = Math.max(0, capMs - elapsedSinceSeg0Ms);
            const raceResult = await awaitPiperPrebufferWithTimeout(
              synthPromises[1],
              remainingBudgetMs
            );
            awaitedWaitMs = performance.now() - beforeAwaitPerfMs;
            if (runId !== state.speechRunId) {
              if (voiceTrace) {
                finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_onnx');
              }
              return;
            }
            if (!raceResult || raceResult.status === 'timeout') {
              // Propriétaire unique : on laisse synthPromises[1] intacte pour la boucle principale
              prebufferTimedOut = true;
              finalPrebufferDecision = {
                ...(finalPrebufferDecision || {}),
                shouldWait: false,
                reason: 'wait_seg1_timeout',
              };
              break;
            }
            audioData = raceResult.audioData;
            synthPromises[1] = null;
          } else {
            audioData = await synthPromises[idx];
            awaitedWaitMs = performance.now() - beforeAwaitPerfMs;
            synthPromises[idx] = null;
          }

          if (runId !== state.speechRunId) {
            if (voiceTrace) {
              finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_onnx');
            }
            return;
          }
          if (idx === 0) {
            recordSeg0OnnxMetrics(audioData);
            const resolved0 =
              audioData && audioData.diag && typeof audioData.diag.resolvedPerfMs === 'number'
                ? audioData.diag.resolvedPerfMs
                : performance.now();
            seg0ResolvedPerfMs = resolved0;
          }
          if (!audioData || !audioData.samples || audioData.samples.length === 0) {
            throw wrapPiperStageError('Lecture Audio', new Error('Échantillons audio vides.'));
          }

          const rate =
            Number(audioData.sampleRate) > 0
              ? Number(audioData.sampleRate)
              : diagRun.sampleRate || 22050;
          const rawPcmMs = (audioData.samples.length / rate) * 1000;
          const trimmedSamples = trimPcmSilence(audioData.samples, rate);
          audioData.samples = null;
          const currentSeg = segments[idx] || {};
          const timing = computePiperPlaybackTiming(
            trimmedSamples.length,
            rate,
            currentSeg.audioProfile || null
          );
          const audioDiag = audioData.diag || null;
          const wMetrics = (audioDiag && audioDiag.metrics) || {};
          audioData = null;

          prebuffered.push({
            idx,
            trimmedSamples,
            sampleRate: rate,
            rawPcmMs,
            trimmedNominalMs: timing.nominalDur * 1000,
            effectivePlaybackMs: timing.effectiveDur * 1000,
            onnxInferenceMs: Number(wMetrics.onnxInferenceMs || 0),
            audioDiag,
            awaitedWaitMs,
          });
          if (idx === 0) {
            afterSeg0PerfMs = performance.now();
          }

          finalPrebufferDecision = evaluatePiperPrebufferDecision(
            prebuffered,
            segments,
            phonemeIdsPerChunk,
            activeSpec.id,
            priorPrebufferReason
          );
          if (!finalPrebufferDecision.shouldWait) {
            break;
          }
          priorPrebufferReason = finalPrebufferDecision.reason;
        }

        if (runId !== state.speechRunId) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_onnx');
          }
          return;
        }
        prebufferEndPerfMs = performance.now();
        const waitBasePerfMs =
          seg0ResolvedPerfMs > 0 && seg0ResolvedPerfMs <= prebufferEndPerfMs
            ? seg0ResolvedPerfMs
            : afterSeg0PerfMs;
        const prebufferWaitMs =
          enteredSeg1Wait && waitBasePerfMs > 0
            ? Number(Math.max(0, prebufferEndPerfMs - waitBasePerfMs).toFixed(1))
            : 0;
        const seg0EffectiveAudioMs =
          prebuffered[0] && Number(prebuffered[0].effectivePlaybackMs) > 0
            ? Number(prebuffered[0].effectivePlaybackMs.toFixed(1))
            : 0;
        const seg1OnnxMs =
          prebuffered.length > 1 && prebuffered[1]
            ? Number(Number(prebuffered[1].onnxInferenceMs || 0).toFixed(1))
            : null;
        const seg1RemainingAfterPrebufferMs = prebuffered.length > 1 ? 0 : null;
        const prebufferDecisionReason =
          (finalPrebufferDecision && finalPrebufferDecision.reason) ||
          (prebuffered.length > 1 ? 'wait_seg1_limit_reached' : 'immediate_single_segment');

        diagRun.prebufferedChunks = prebuffered.length;
        diagRun.prebufferWaitMs = prebufferWaitMs;
        diagRun.prebufferTimedOut = prebufferTimedOut;
        diagRun.seg0EffectiveAudioMs = seg0EffectiveAudioMs;
        diagRun.seg1OnnxMs = seg1OnnxMs;
        diagRun.seg1RemainingAfterPrebufferMs = seg1RemainingAfterPrebufferMs;
        diagRun.prebufferDecisionReason = prebufferDecisionReason;
        if (voiceTrace) {
          voiceTrace.piper.prebufferedChunks = prebuffered.length;
          voiceTrace.piper.prebufferWaitMs = prebufferWaitMs;
          voiceTrace.piper.prebufferTimedOut = prebufferTimedOut;
          voiceTrace.piper.seg0EffectiveAudioMs = seg0EffectiveAudioMs;
          voiceTrace.piper.seg1OnnxMs = seg1OnnxMs;
          voiceTrace.piper.seg1RemainingAfterPrebufferMs = seg1RemainingAfterPrebufferMs;
          voiceTrace.piper.prebufferDecisionReason = prebufferDecisionReason;
        }
        startLoopIndex = prebuffered.length;

        for (let p = 0; p < prebuffered.length; p += 1) {
          if (runId !== state.speechRunId) {
            if (voiceTrace) {
              finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'audio_playback');
            }
            return;
          }
          const item = prebuffered[p];
          if (!item) continue;
          const trimmedRef = item.trimmedSamples;
          const sampleRateRef = item.sampleRate;
          const rawPcmMsRef = item.rawPcmMs;
          const diagRef = item.audioDiag;
          const waitRef = item.awaitedWaitMs;
          const itemIdx = item.idx;
          item.trimmedSamples = null;
          item.audioDiag = null;
          prebuffered[p] = null;

          const ok = await scheduleAndConsumeSegment(
            itemIdx,
            trimmedRef,
            sampleRateRef,
            diagRef,
            waitRef,
            { alreadyTrimmed: true, rawPcmMs: rawPcmMsRef }
          );
          if (!ok) {
            if (voiceTrace) {
              finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'audio_playback');
            }
            return;
          }
        }
        prebuffered.length = 0;
      } else {
        diagRun.prebufferedChunks = 1;
        diagRun.prebufferWaitMs = 0;
        diagRun.prebufferTimedOut = false;
        diagRun.seg1RemainingAfterPrebufferMs = null;
        diagRun.prebufferDecisionReason = 'immediate_no_audio_queue';
        if (voiceTrace) {
          voiceTrace.piper.prebufferedChunks = 1;
          voiceTrace.piper.prebufferWaitMs = 0;
          voiceTrace.piper.prebufferTimedOut = false;
          voiceTrace.piper.seg1RemainingAfterPrebufferMs = null;
          voiceTrace.piper.prebufferDecisionReason = 'immediate_no_audio_queue';
        }
      }

      for (let i = startLoopIndex; i < total; i += 1) {
        if (runId !== state.speechRunId) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(
              voiceTrace,
              'interrupted',
              voiceTrace.milestones.t7PerfMs !== null ? 'audio_playback' : 'piper_onnx'
            );
          }
          return;
        }
        pumpSynthesisQueue(completedCount);
        const beforeAwaitPerfMs = performance.now();
        let audioData = await synthPromises[i];
        const awaitedWaitMs = performance.now() - beforeAwaitPerfMs;
        synthPromises[i] = null;
        if (runId !== state.speechRunId) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(
              voiceTrace,
              'interrupted',
              voiceTrace.milestones.t7PerfMs !== null ? 'audio_playback' : 'piper_onnx'
            );
          }
          return;
        }
        if (i === 0) {
          recordSeg0OnnxMetrics(audioData);
        }
        if (i === 1 && prebufferEndPerfMs > 0) {
          const resolved1PerfMs =
            audioData && audioData.diag && typeof audioData.diag.resolvedPerfMs === 'number'
              ? audioData.diag.resolvedPerfMs
              : performance.now();
          const remaining1Ms = Number(Math.max(0, resolved1PerfMs - prebufferEndPerfMs).toFixed(1));
          diagRun.seg1RemainingAfterPrebufferMs = remaining1Ms;
          if (voiceTrace) {
            voiceTrace.piper.seg1RemainingAfterPrebufferMs = remaining1Ms;
          }
        }

        const samplesRef = audioData ? audioData.samples : null;
        const sampleRateRef = audioData ? audioData.sampleRate : diagRun.sampleRate;
        const diagRef = audioData ? audioData.diag : null;
        if (audioData) {
          audioData.samples = null;
          audioData = null;
        }

        const ok = await scheduleAndConsumeSegment(
          i,
          samplesRef,
          sampleRateRef,
          diagRef,
          awaitedWaitMs,
          null
        );
        if (!ok) {
          if (voiceTrace) {
            finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'audio_playback');
          }
          return;
        }
      }

      if (audioQueue) {
        await audioQueue.waitAllDone();
        if (runId === state.speechRunId && state.activeStopAudio) {
          state.activeStopAudio = null;
        }
      }

      if (runId !== state.speechRunId) {
        if (voiceTrace) {
          finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'audio_playback');
        }
        return;
      }

      state.piperAudioActive = false;
      clearVoiceVisemeQueue(runId);

      if (diagRun.segments.length > 0 && !diagRecorded) {
        diagRecorded = true;
        recordPiperDiagRun(diagRun);
      }

      state.piper.status = 'ready';
      state.piper.verified = true;
      state.piper.lastError = '';
      state.piper.message = '';
      if (state.settings.piperNeedsVerification) {
        state.settings.piperNeedsVerification = false;
        saveJson(STORAGE_KEYS.settings, state.settings);
      }
      state.isSpeaking = false;
      updateStatusLine();
      updatePiperUI();
      if (voiceTrace) {
        finalizeVoiceTurnTrace(
          voiceTrace,
          voiceTrace.milestones.t7PerfMs !== null ? 'completed' : 'incomplete',
          voiceTrace.milestones.t7PerfMs !== null ? null : 'no_audio_scheduled'
        );
      }
    } catch (err) {
      clearPrebuffered();
      if (audioQueue) {
        audioQueue.stopAll();
      }
      if ((err && err.cancelled) || runId !== state.speechRunId) {
        if (voiceTrace) {
          const m = voiceTrace.milestones;
          const stage =
            m.t7PerfMs !== null
              ? 'audio_playback'
              : m.t6aPerfMs !== null
                ? 'piper_onnx'
                : 'piper_phonemize';
          finalizeVoiceTurnTrace(voiceTrace, 'interrupted', stage);
        }
        if (runId === state.speechRunId) {
          state.piperAudioActive = false;
          clearVoiceVisemeQueue(runId);
          state.isSpeaking = false;
          updateStatusLine();
          updatePiperUI();
        }
        return;
      }

      if (diagRun.segments.length > 0 && !diagRecorded) {
        diagRecorded = true;
        recordPiperDiagRun(diagRun);
      }

      const errMsg = formatPiperError(err);
      console.error('Erreur Piper WASM :', err);
      state.piper.status = 'error';
      state.piper.verified = false;
      state.piper.workerReady = false;
      state.piper.message = errMsg;
      state.piper.lastError = msgOrEmpty(errMsg);
      // Keep voiceEngine untouched so fallback to speechSynthesis is temporary;
      // mark piperNeedsVerification so next startup verifies OPFS/ONNX before restoring Piper.
      if (!state.settings.piperNeedsVerification) {
        state.settings.piperNeedsVerification = true;
        saveJson(STORAGE_KEYS.settings, state.settings);
      }
      updatePiperUI();

      state.piperAudioActive = false;
      clearVoiceVisemeQueue(runId);
      if (!playedAnyChunk) {
        if (!options.isTest) {
          showError('Voix Piper indisponible (' + errMsg + '). Voix navigateur utilisée.');
        }
        if (voiceTrace) {
          voiceTrace.voiceEngine = 'browser';
          voiceTrace.piper.unavailableReason = 'repli navigateur après erreur Piper';
        }
        await speakWithBrowserSynthesis(cleanText, runId, options);
        if (voiceTrace) {
          finalizeVoiceTurnTrace(
            voiceTrace,
            runId === state.speechRunId ? 'completed' : 'interrupted',
            runId === state.speechRunId ? null : 'browser_speech'
          );
        }
      } else {
        state.isSpeaking = false;
        updateStatusLine();
        updatePiperUI();
        if (voiceTrace) {
          finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'piper_error_mid_playback');
        }
      }
    } finally {
      clearPrebuffered();
      if (Array.isArray(synthPromises)) {
        synthPromises.fill(null);
      }
      if (
        consumedSpecRunId !== null &&
        state.piper.activeConsumedSpecRunId === consumedSpecRunId
      ) {
        state.piper.activeConsumedSpecRunId = null;
      }
      if (claimedSpeculative && claimedSpeculative.audioData) {
        claimedSpeculative.audioData.samples = null;
        claimedSpeculative.audioData = null;
      }
    }
  }

  function msgOrEmpty(v) {
    return v ? String(v) : '';
  }

  function wantsKittenAsPreferredEngine(options = {}) {
    if (options.forceEngine === 'kitten') return true;
    if (options.forceEngine === 'piper' || options.forceEngine === 'browser') return false;
    return state.settings.voiceEngine === 'kitten';
  }

  async function speakWithKitten(cleanText, runId, options = {}) {
    const voiceTrace =
      options && options.voiceTrace && options.voiceTrace.speechRunId === runId
        ? options.voiceTrace
        : null;
    const speechSpeed = getActivePiperSpeechSpeed();
    const segments =
      window.PaulineSpeech && typeof window.PaulineSpeech.segmentExpressiveSpeech === 'function'
        ? window.PaulineSpeech.segmentExpressiveSpeech(cleanText, options.emotion, { speechSpeed })
        : splitTextIntoSpeechChunks(cleanText).map((t) => ({
            text: t,
            kind: 'statement',
            audioProfile: null,
            pauseAfterMs: 140,
          }));

    let playedAnyChunk = false;
    let audioQueue = null;

    const fallbackBeforeFirstSound = async (err) => {
      const errMsg = (err && (err.message || String(err))) || 'Erreur Kitten inconnue.';
      console.error('Erreur Kitten WASM :', err);
      state.kitten.status = 'error';
      state.kitten.workerReady = false;
      state.kitten.message = errMsg;
      state.kitten.lastError = errMsg;
      updateKittenUI();
      if (runId !== state.speechRunId) return;
      if (!options.isTest) {
        showError(
          'Voix Amélie indisponible (' +
            errMsg +
            '). ' +
            (state.piper.status === 'ready'
              ? 'Piper Siwis utilisée.'
              : 'Voix navigateur utilisée.')
        );
      }
      if (state.piper.status === 'ready') {
        if (voiceTrace) {
          voiceTrace.voiceEngine = 'piper';
          voiceTrace.piper.unavailableReason = 'repli Piper après erreur Kitten avant premier son';
        }
        await speakWithPiper(cleanText, runId, options);
      } else {
        if (voiceTrace) {
          voiceTrace.voiceEngine = 'browser';
          voiceTrace.piper.unavailableReason = 'repli navigateur après erreur Kitten avant premier son';
        }
        await speakWithBrowserSynthesis(cleanText, runId, options);
        if (voiceTrace) {
          finalizeVoiceTurnTrace(
            voiceTrace,
            runId === state.speechRunId ? 'completed' : 'interrupted',
            runId === state.speechRunId ? null : 'browser_speech'
          );
        }
      }
    };

    if (segments.length === 0) {
      if (voiceTrace) finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'no_segments');
      return;
    }

    state.isSpeaking = true;
    updateStatusLine();
    updateKittenUI();

    try {
      await ensureKittenWorkerReady();
      if (runId !== state.speechRunId) return;

      const audioCtx = ensureAudioContextInstance();
      if (!audioCtx || typeof audioCtx.createBuffer !== 'function') {
        throw new Error('[Kitten] Web Audio indisponible sur ce navigateur.');
      }
      audioQueue = createPiperAudioQueue(audioCtx, runId);
      state.activeStopAudio = () => {
        if (state.activeStopAudio) state.activeStopAudio = null;
        audioQueue.stopAll();
      };
      state.kittenAudioActive = true;

      if (voiceTrace) {
        voiceTrace.voiceEngine = 'kitten';
        voiceTrace.milestones.t5aPerfMs = getHighResNowMs();
        voiceTrace.milestones.t6aPerfMs = voiceTrace.milestones.t5aPerfMs;
      }

      const synthPromises = new Array(segments.length).fill(null);
      let nextToEnqueue = 0;
      const pumpSynthesisQueue = (baseIdx) => {
        const targetLimit = Math.min(segments.length, baseIdx + KITTEN_LOOKAHEAD_SEGMENTS);
        while (nextToEnqueue < targetLimit && runId === state.speechRunId) {
          const idx = nextToEnqueue;
          nextToEnqueue += 1;
          synthPromises[idx] = callKittenWorker(
            'synthesizeText',
            { text: segments[idx].text, speed: speechSpeed },
            { runId }
          );
          // Évite un rejet non géré si l’interruption survient avant l’attente du segment.
          synthPromises[idx].catch(() => undefined);
        }
      };

      pumpSynthesisQueue(0);
      for (let idx = 0; idx < segments.length; idx += 1) {
        pumpSynthesisQueue(idx);
        const res = await synthPromises[idx];
        if (runId !== state.speechRunId) return;
        if (!res || !res.samplesBuffer) {
          throw new Error('[Kitten] Réponse audio vide du Worker.');
        }
        const samples = new Float32Array(res.samplesBuffer);
        if (samples.length === 0) {
          throw new Error('[Kitten] Échantillons audio vides.');
        }
        const sampleRate = Number(res.sampleRate) > 0 ? Number(res.sampleRate) : 24000;
        const phonemes =
          res && Array.isArray(res.details)
            ? res.details.flatMap((detail) =>
                detail && typeof detail.phonemes === 'string'
                  ? Array.from(detail.phonemes)
                  : []
              )
            : [];

        if (idx === 0 && voiceTrace && voiceTrace.milestones.t6bPerfMs === null) {
          voiceTrace.milestones.t6bPerfMs = getHighResNowMs();
        }

        audioQueue.scheduleChunk(
          samples,
          sampleRate,
          segments[idx].audioProfile || null,
          Number(segments[idx].pauseAfterMs) || 0,
          null,
          (schedInfo) => {
            playedAnyChunk = true;
            if (phonemes.length > 0) {
              try {
                scheduleVoiceVisemeChunk(
                  runId,
                  phonemes,
                  schedInfo.startAtCtx,
                  schedInfo.endAtCtx
                );
              } catch {
                // Les visèmes ne doivent jamais bloquer l’audio Kitten.
              }
            }
            if (idx === 0 && voiceTrace && voiceTrace.milestones.t7PerfMs === null) {
              voiceTrace.milestones.t7PerfMs = Number(schedInfo.scheduledPerfMs);
              voiceTrace.milestones.t8PerfMs = voiceTrace.milestones.t7PerfMs + 35;
            }
          }
        );
        pumpSynthesisQueue(idx + 1);
      }

      await audioQueue.waitAllDone();
      if (runId !== state.speechRunId) {
        if (voiceTrace) finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'audio_playback');
        return;
      }
      state.kittenAudioActive = false;
      clearVoiceVisemeQueue(runId);
      if (state.activeStopAudio) state.activeStopAudio = null;
      state.isSpeaking = false;
      updateStatusLine();
      updateKittenUI();
      if (voiceTrace) {
        finalizeVoiceTurnTrace(
          voiceTrace,
          voiceTrace.milestones.t7PerfMs !== null ? 'completed' : 'incomplete',
          voiceTrace.milestones.t7PerfMs !== null ? null : 'no_audio_scheduled'
        );
      }
    } catch (err) {
      if (audioQueue) audioQueue.stopAll();
      if (audioQueue && state.activeStopAudio) state.activeStopAudio = null;
      state.kittenAudioActive = false;
      clearVoiceVisemeQueue(runId);
      if ((err && err.cancelled) || runId !== state.speechRunId) {
        if (voiceTrace) finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'kitten_synthesis');
        if (runId === state.speechRunId) {
          state.isSpeaking = false;
          updateStatusLine();
          updateKittenUI();
        }
        return;
      }
      if (!playedAnyChunk) {
        await fallbackBeforeFirstSound(err);
        return;
      }
      // Après le premier chunk planifié, on ne répète pas toute la réponse
      // avec un autre moteur : on s’arrête proprement sur l’erreur.
      const errMsg = (err && (err.message || String(err))) || 'Erreur Kitten inconnue.';
      console.error('Erreur Kitten WASM après début de lecture :', err);
      state.kitten.status = 'error';
      state.kitten.workerReady = false;
      state.kitten.message = errMsg;
      state.kitten.lastError = errMsg;
      state.isSpeaking = false;
      updateStatusLine();
      updateKittenUI();
      if (voiceTrace) finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'kitten_error_mid_playback');
    }
  }

  function wantsPiperAsPreferredEngine(options = {}) {
    if (options.forceEngine === 'browser' || options.forceEngine === 'kitten') return false;
    if (options.forceEngine === 'piper') return true;
    if (state.settings.voiceEngine === 'piper') return true;
    if (state.settings.voiceEngine === 'kitten') return false;
    return Boolean(state.settings.piperReadyHint && !state.settings.browserVoiceExplicit);
  }

  function shouldWaitForPiperStartup(options = {}) {
    if (!wantsPiperAsPreferredEngine(options)) return false;
    if (!isPiperBrowserSupported()) return false;
    if (
      state.piper.status === 'ready' ||
      state.piper.status === 'downloading' ||
      state.piper.status === 'error'
    ) {
      return false;
    }
    if (state.piper.refreshPromise) return true;
    return !state.piper.hasCheckedStorage;
  }

  function waitForPiperStartupReady(runId, timeoutMs = PIPER_STARTUP_WAIT_TIMEOUT_MS) {
    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (state.activePauseCancel === finish) {
          state.activePauseCancel = null;
        }
        resolve();
      };

      state.activePauseCancel = finish;
      timerId = setTimeout(finish, timeoutMs);

      Promise.resolve()
        .then(() => refreshPiperStoredStatus())
        .catch(() => undefined)
        .finally(() => {
          finish();
        });
    });
  }

  async function ensureVoiceAudioReady(options = {}) {
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }

    const hadSuspendedOrNoCtx = !state.audioCtx || state.audioCtx.state !== 'running';
    unlockAudioForSpeech();
    if (state.audioCtx && state.audioCtx.state === 'suspended' && typeof state.audioCtx.resume === 'function') {
      await Promise.race([
        state.audioCtx.resume().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }

    if (wantsKittenAsPreferredEngine(options)) {
      try {
        await ensureKittenWorkerReady();
      } catch {
        // speakText appliquera le repli Piper/navigateur avant le premier son.
      }
      if (signal && signal.aborted) {
        throw createTurnAbortError();
      }
    } else if (wantsPiperAsPreferredEngine(options) && isPiperBrowserSupported()) {
      if (state.piper.status === 'ready' && state.piper.worker && state.piper.workerReady) {
        try {
          const pingRes = await callPiperWorker('ping', {}, { timeoutMs: 2500 });
          if (!pingRes || !pingRes.alive || !pingRes.hasSession || !pingRes.hasPhonemizer) {
            state.piper.workerReady = false;
            await refreshPiperStoredStatus({ forceReload: true });
          }
        } catch {
          terminatePiperWorker('[Web Worker] Reprise avant appel vocal.');
          await refreshPiperStoredStatus({ forceReload: true });
        }
      } else if (state.piper.status !== 'downloading' && state.piper.status !== 'error') {
        await Promise.race([
          refreshPiperStoredStatus().catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, PIPER_STARTUP_WAIT_TIMEOUT_MS)),
        ]);
      }

      if (signal && signal.aborted) {
        throw createTurnAbortError();
      }
      if (state.piper.status === 'ready') {
        await ensurePiperWorkerReady({ voiceId: getActivePiperVoiceId() }).catch(() => undefined);
      }
    }

    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }

    // Small settle delay when audio hardware was just woken from idle so first syllable is never clipped
    if (hadSuspendedOrNoCtx && state.audioCtx && state.audioCtx.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 75));
      if (signal && signal.aborted) {
        throw createTurnAbortError();
      }
    }

    return {
      ready: true,
      engine:
        wantsKittenAsPreferredEngine(options) && state.kitten.status === 'ready'
          ? 'kitten'
          : wantsPiperAsPreferredEngine(options) && state.piper.status === 'ready'
            ? 'piper'
            : 'browser',
    };
  }

  async function speakText(rawText, options = {}) {
    const voiceTrace = options && options.voiceTrace ? options.voiceTrace : null;
    const ignoreVoiceToggle = Boolean(options.ignoreVoiceToggle);
    if (!ignoreVoiceToggle && !state.settings.voiceEnabled) {
      invalidateSpeculativePiper('voice_disabled');
      if (voiceTrace) {
        finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'voice_disabled');
      }
      return;
    }

    const clean = sanitizeTextForSpeech(rawText, { emotion: options.emotion });
    if (!clean) {
      invalidateSpeculativePiper('empty_speech_text');
      if (voiceTrace) {
        finalizeVoiceTurnTrace(voiceTrace, 'incomplete', 'empty_speech_text');
      }
      return;
    }

    const canPreserveSpeculativeForThisTurn =
      Boolean(voiceTrace && typeof voiceTrace.turnId === 'number') &&
      !options.isTest &&
      !options.isSpeedTest &&
      wantsPiperAsPreferredEngine(options) &&
      state.piper.status === 'ready';

    stopSpeaking(
      canPreserveSpeculativeForThisTurn
        ? { preserveSpeculativeForTurnId: voiceTrace.turnId }
        : {}
    );
    state.activeSpeedTest = Boolean(options.isSpeedTest);
    const runId = state.speechRunId;
    if (voiceTrace) {
      voiceTrace.speechRunId = runId;
      if (state.activeVoiceDelayTurnId === voiceTrace.turnId) {
        state.activeVoiceDelayTurnId = null;
      }
    }

    if (shouldWaitForPiperStartup(options)) {
      state.isSpeaking = true;
      updateStatusLine();
      updatePiperUI();
      await waitForPiperStartupReady(runId, PIPER_STARTUP_WAIT_TIMEOUT_MS);
      if (runId !== state.speechRunId) {
        if (voiceTrace) {
          finalizeVoiceTurnTrace(voiceTrace, 'interrupted', 'piper_startup_wait');
        }
        return;
      }
    }

    if (wantsKittenAsPreferredEngine(options)) {
      invalidateSpeculativePiper('kitten_engine_selected');
      await speakWithKitten(clean, runId, options);
    } else if (wantsPiperAsPreferredEngine(options) && state.piper.status === 'ready') {
      await speakWithPiper(clean, runId, options);
    } else {
      invalidateSpeculativePiper('browser_engine_fallback');
      if (voiceTrace) {
        voiceTrace.voiceEngine = 'browser';
        voiceTrace.piper.unavailableReason = wantsPiperAsPreferredEngine(options)
          ? 'Piper non prêt (' + state.piper.status + ')'
          : 'moteur navigateur sélectionné';
      }
      await speakWithBrowserSynthesis(clean, runId, options);
      if (voiceTrace) {
        finalizeVoiceTurnTrace(
          voiceTrace,
          runId === state.speechRunId ? 'completed' : 'interrupted',
          runId === state.speechRunId ? null : 'browser_speech'
        );
      }
    }
    if (runId === state.speechRunId) {
      state.activeSpeedTest = false;
    }
  }

  // ---- Speech Recognition (fr-FR, continuous + interim directly in input, second tap stops) ----
  function mergeDictatedText(base, spoken) {
    const cleanSpoken = (spoken || '').trim();
    if (!cleanSpoken) return base;
    if (!base || !base.trim()) return cleanSpoken;
    const needsSpace = !/\s$/.test(base);
    return needsSpace ? base + ' ' + cleanSpoken : base + cleanSpoken;
  }

  function startListening() {
    const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      showError("La reconnaissance vocale n'est pas supportée par ce navigateur.");
      return;
    }

    stopSpeaking();
    hideError();

    const recognition = new RecognitionCtor();
    recognition.lang = 'fr-FR';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    state.recognition = recognition;
    state.dictationBaseDraft = els.chatInput.value;
    state.dictationFinalText = '';
    state.manualMicStop = false;
    state.isListening = true;
    updateMicButtonUI();

    recognition.onspeechstart = () => {
      stopSpeaking();
    };

    recognition.onresult = (event) => {
      let finals = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res[0] ? res[0].transcript : '';
        if (res.isFinal) {
          finals += (finals ? ' ' : '') + transcript.trim();
        } else {
          interim += transcript;
        }
      }
      state.dictationFinalText = finals;
      const combinedSpoken = [finals, interim.trim()].filter(Boolean).join(' ');
      els.chatInput.value = mergeDictatedText(state.dictationBaseDraft, combinedSpoken);
      resizeChatInput();
      updateSendButtonState();
    };

    recognition.onerror = (event) => {
      const wasManual = state.manualMicStop;
      state.isListening = false;
      state.recognition = null;
      state.manualMicStop = false;
      updateMicButtonUI();

      if (wasManual && (event.error === 'aborted' || event.error === 'no-speech')) {
        return;
      }

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        showError("L'autorisation microphone est nécessaire pour la dictée vocale.");
      } else if (event.error === 'no-speech') {
        showError('Aucune parole détectée.');
      } else if (event.error === 'audio-capture') {
        showError('Impossible de capter le son du microphone.');
      } else if (event.error !== 'aborted') {
        showError('Erreur de reconnaissance vocale (' + event.error + ').');
      }
    };

    recognition.onend = () => {
      state.isListening = false;
      state.recognition = null;
      state.manualMicStop = false;
      updateMicButtonUI();
    };

    try {
      recognition.start();
    } catch {
      state.isListening = false;
      state.recognition = null;
      updateMicButtonUI();
      showError('Impossible de démarrer le microphone.');
    }
  }

  function stopListening() {
    if (!state.recognition) {
      state.isListening = false;
      updateMicButtonUI();
      return;
    }
    state.manualMicStop = true;
    try {
      state.recognition.stop();
    } catch {
      state.isListening = false;
      state.recognition = null;
      updateMicButtonUI();
    }
  }

  // ---- Weather & Real-Time Context Helpers ----
  const VOICE_BLOCKED_WHILE_SMS_MSG =
    'Pauline finit sa réponse écrite, tu pourras lancer l’appel dans un instant.';

  function createTurnAbortError() {
    const abortErr = new Error('Requête annulée.');
    abortErr.name = 'AbortError';
    return abortErr;
  }

  async function refreshWeatherIfNeeded(options = {}) {
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }
    if (!window.PaulineContext) return state.weather;

    let weatherPromise = !options.force && state.pendingWeatherRefreshPromise
      ? state.pendingWeatherRefreshPromise
      : null;

    if (!weatherPromise) {
      const requestSnapshotFetchedAt = Number(
        state.weather && state.weather.fetchedAt ? state.weather.fetchedAt : 0
      );
      const task = (async () => {
        const result = await window.PaulineContext.ensureFreshWeather(
          state.weather,
          options
        );
        const { weather, refreshed } = result || {};
        const currentFetchedAt = Number(
          state.weather && state.weather.fetchedAt ? state.weather.fetchedAt : 0
        );
        const nextFetchedAt = Number(weather && weather.fetchedAt ? weather.fetchedAt : 0);
        if (
          refreshed &&
          weather &&
          weather.current &&
          Number.isFinite(nextFetchedAt) &&
          nextFetchedAt > 0 &&
          nextFetchedAt >= Math.max(requestSnapshotFetchedAt, currentFetchedAt)
        ) {
          state.weather = weather;
          saveJson(STORAGE_KEYS.weather, weather, { secondary: true });
          if (!options.skipLifeSync) {
            syncPaulineLifeAndNotify({
              suppressNotification: Boolean(options.suppressNotification),
              skipFlushPending: Boolean(options.skipFlushPending),
            });
          }
        } else if (!state.weather && weather && weather.current) {
          state.weather = weather;
        }
        return state.weather;
      })()
        .catch(() => state.weather)
        .finally(() => {
          if (state.pendingWeatherRefreshPromise === task) {
            state.pendingWeatherRefreshPromise = null;
          }
        });
      state.pendingWeatherRefreshPromise = task;
      weatherPromise = task;
    }

    if (signal) {
      let onAbort = null;
      const abortPromise = new Promise((_, reject) => {
        onAbort = () => reject(createTurnAbortError());
        signal.addEventListener('abort', onAbort, { once: true });
      });
      try {
        await Promise.race([weatherPromise, abortPromise]);
      } finally {
        if (onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      }
      if (signal.aborted) {
        throw createTurnAbortError();
      }
      return state.weather;
    }

    return weatherPromise;
  }


  function getEnabledNewsCategories() {
    const cats = state.settings.newsCategories && typeof state.settings.newsCategories === 'object'
      ? state.settings.newsCategories : {};
    return ['ol', 'ligue1', 'politique', 'science', 'jazz', 'metal'].filter((c) => cats[c] !== false);
  }

  // Actualités RSS : arrière-plan uniquement, jamais bloquant, jamais
  // pendant un appel vocal. Échec silencieux, ancien cache conservé.
  function refreshNewsInBackground() {
    try {
      if (!window.PaulineNews || state.settings.newsEnabled === false) return;
      if (state.newsRefreshInFlight || isVoiceCallActive()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!window.PaulineNews.needsRefresh(state.news, Date.now())) return;
      state.newsRefreshInFlight = true;
      window.PaulineNews.refreshNews(state.news, { categories: getEnabledNewsCategories() })
        .then((result) => {
          if (result && result.refreshed) {
            state.news = result.cache;
            saveJson(STORAGE_KEYS.news, state.news, { secondary: true, silent: true });
          }
        })
        .catch(() => {})
        .finally(() => { state.newsRefreshInFlight = false; });
    } catch { /* les actualités ne doivent jamais casser l'app */ }
  }

  function triggerBackgroundWeatherRefresh(options = {}) {
    if (!window.PaulineContext) return 'unavailable';
    const maxAgeMs =
      Number(options.maxAgeMs) > 0
        ? Number(options.maxAgeMs)
        : Number(window.PaulineContext.WEATHER_REFRESH_INTERVAL_MS) || 60 * 60 * 1000;
    const w = state.weather;
    const isFresh = Boolean(
      w && w.current && Number(w.fetchedAt) > 0 && Date.now() - Number(w.fetchedAt) < maxAgeMs
    );
    if (isFresh && !options.force) {
      return 'cached';
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'offline';
    }
    void refreshWeatherIfNeeded({
      timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 3000,
      skipLifeSync: options.skipLifeSync !== false,
      suppressNotification: options.suppressNotification !== false,
      skipFlushPending: options.skipFlushPending !== false,
    });
    return 'background_refresh';
  }

  // ---- Pauline Daily Life, Availability & Notifications ----
  function getEffectiveAvailability() {
    if (state.paulineLife && state.paulineLife.availability) {
      return state.paulineLife.availability;
    }
    if (window.PaulineLife && typeof window.PaulineLife.isSleepWindow === 'function') {
      const sleeping = window.PaulineLife.isSleepWindow(Date.now());
      return {
        state: sleeping ? 'sleeping' : 'available',
        canSms: !sleeping,
        canCall: !sleeping,
        phaseLabel: sleeping ? 'Mode sommeil (00 h – 05 h)' : 'Disponible',
        reason: sleeping
          ? 'Le téléphone de Pauline est éteint entre minuit et 05 h 00.'
          : 'Disponible pour discuter ou s’appeler.',
      };
    }
    return {
      state: 'available',
      canSms: true,
      canCall: true,
      phaseLabel: 'Disponible',
      reason: 'Disponible',
    };
  }

  function getCallBlockedMessage(avail) {
    if (!avail) {
      return "Pauline n'est pas joignable par appel pour le moment.";
    }
    if (avail.state === 'sleeping') {
      return 'Mode sommeil (00 h 00 – 05 h 00) : le téléphone de Pauline est éteint. Appel impossible avant son réveil à 5 h.';
    }
    if (avail.state === 'unavailable') {
      return (
        'Pauline est momentanément indisponible (' +
        (avail.reason || 'sans téléphone') +
        '). Appel impossible pour le moment.'
      );
    }
    return (
      'Pauline est occupée (' +
      (avail.phaseLabel || avail.reason || 'en service') +
      ') : tu peux lui envoyer un petit SMS, mais elle ne peut pas prendre d’appel pour l’instant.'
    );
  }

  function updateLifeAvailabilityUI() {
    const avail = getEffectiveAvailability();
    const pendingCount =
      state.paulineLife && Array.isArray(state.paulineLife.pendingMessages)
        ? state.paulineLife.pendingMessages.length
        : 0;
    const hasManualOverride = Boolean(
      state.paulineLife && state.paulineLife.manualAvailability
    );

    if (els.voiceModeBtn) {
      els.voiceModeBtn.classList.toggle('call-blocked', !avail.canCall);
      els.voiceModeBtn.setAttribute(
        'title',
        avail.canCall
          ? 'Conversation vocale continue'
          : getCallBlockedMessage(avail)
      );
    }

    if (els.chatInput) {
      if (avail.state === 'sleeping') {
        els.chatInput.placeholder = 'Pauline dort (00 h–05 h)…';
      } else if (avail.state === 'unavailable') {
        els.chatInput.placeholder = 'Pauline indisponible…';
      } else if (avail.state === 'busy') {
        els.chatInput.placeholder = 'Petit SMS à Pauline…';
      } else {
        els.chatInput.placeholder = 'Écris à Pauline…';
      }
    }

    if (els.lifeUnlockBtn) {
      els.lifeUnlockBtn.classList.toggle(
        'hidden',
        !(avail.state === 'unavailable' && hasManualOverride)
      );
    }

    if (!els.lifeAvailabilityBanner || !els.lifeAvailabilityBannerText) return;

    els.lifeAvailabilityBanner.classList.remove('is-sleeping', 'is-unavailable', 'is-busy');
    if (avail.state === 'sleeping') {
      els.lifeAvailabilityBanner.classList.remove('hidden');
      els.lifeAvailabilityBanner.classList.add('is-sleeping');
      els.lifeAvailabilityBannerText.textContent =
        'Mode sommeil (00 h 00 – 05 h 00) : le téléphone de Pauline est éteint. Messages et appels reprennent après 5 h.';
    } else if (avail.state === 'unavailable') {
      els.lifeAvailabilityBanner.classList.remove('hidden');
      els.lifeAvailabilityBanner.classList.add('is-unavailable');
      els.lifeAvailabilityBannerText.textContent =
        pendingCount > 0
          ? 'Pauline est indisponible : ' +
            pendingCount +
            ' message(s) en attente, elle te répondra dès son retour.'
          : 'Pauline est momentanément indisponible (' + (avail.reason || 'sans téléphone') + ').';
    } else if (avail.state === 'busy') {
      els.lifeAvailabilityBanner.classList.remove('hidden');
      els.lifeAvailabilityBanner.classList.add('is-busy');
      els.lifeAvailabilityBannerText.textContent =
        pendingCount > 0
          ? avail.phaseLabel +
            ' · reprise de ' +
            pendingCount +
            ' message(s) en attente en cours.'
          : avail.phaseLabel + ' · petits SMS possibles, appels bloqués pour l’instant.';
    } else if (pendingCount > 0) {
      els.lifeAvailabilityBanner.classList.remove('hidden');
      els.lifeAvailabilityBanner.classList.add('is-busy');
      els.lifeAvailabilityBannerText.textContent =
        'Pauline est disponible · reprise de ' + pendingCount + ' message(s) en attente…';
    } else {
      els.lifeAvailabilityBanner.classList.add('hidden');
      els.lifeAvailabilityBannerText.textContent = '';
    }
  }

  function unlockManualAvailabilityFallback() {
    if (!state.paulineLife) return;
    if (window.PaulineLife && typeof window.PaulineLife.clearManualAvailability === 'function') {
      const res = window.PaulineLife.clearManualAvailability(state.paulineLife, Date.now());
      state.paulineLife = res.lifeState;
      saveJson(STORAGE_KEYS.life, state.paulineLife);
    } else {
      state.paulineLife.manualAvailability = null;
      saveJson(STORAGE_KEYS.life, state.paulineLife);
    }
    hideError();
    syncPaulineLifeAndNotify({ suppressNotification: true });
    const avail = getEffectiveAvailability();
    if (els.memoryNotice && els.memoryNoticeText) {
      if (avail.state === 'sleeping') {
        els.memoryNoticeText.textContent =
          'Verrouillage manuel retiré · mode sommeil actif (00 h – 05 h).';
      } else if (avail.phaseId === 'in_service') {
        els.memoryNoticeText.textContent =
          'Verrouillage manuel retiré · mission intérim en cours conservée.';
      } else {
        els.memoryNoticeText.textContent = 'Disponibilité de Pauline réinitialisée.';
      }
      els.memoryNotice.classList.remove('hidden');
    }
  }

  function updateNotificationSettingsUI() {
    if (!els.notifStatusPill || !els.notifEnableBtn) return;
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    const permission = supported ? window.Notification.permission : 'denied';
    const enabled = Boolean(
      state.paulineLife && state.paulineLife.notifications && state.paulineLife.notifications.enabled
    );

    els.notifStatusPill.classList.remove('ready', 'error');
    if (!supported) {
      els.notifStatusPill.textContent = 'Non supportées';
      els.notifStatusPill.classList.add('error');
      els.notifEnableBtn.disabled = true;
    } else if (permission === 'denied') {
      els.notifStatusPill.textContent = 'Bloquées par le navigateur';
      els.notifStatusPill.classList.add('error');
      els.notifEnableBtn.disabled = false;
      els.notifEnableBtn.textContent = 'Réessayer l’autorisation';
    } else if (permission === 'granted' && enabled) {
      els.notifStatusPill.textContent = 'Activées';
      els.notifStatusPill.classList.add('ready');
      els.notifEnableBtn.disabled = false;
      els.notifEnableBtn.textContent = 'Désactiver';
    } else {
      els.notifStatusPill.textContent = 'Désactivées';
      els.notifEnableBtn.disabled = false;
      els.notifEnableBtn.textContent = 'Activer les notifications';
    }
    if (els.notifTestBtn) {
      els.notifTestBtn.disabled = !supported || permission !== 'granted';
    }
  }

  async function dispatchAvailabilityNotification(payload) {
    if (!payload || !state.paulineLife || !state.paulineLife.notifications) return false;
    if (!state.paulineLife.notifications.enabled) return false;
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (window.Notification.permission !== 'granted') return false;
    if (
      payload.key &&
      state.paulineLife.notifications.lastNotifiedTransitionKey === payload.key
    ) {
      return false;
    }

    if (window.PaulineLife && typeof window.PaulineLife.markNotificationDelivered === 'function') {
      window.PaulineLife.markNotificationDelivered(state.paulineLife, payload.key, Date.now());
      saveJson(STORAGE_KEYS.life, state.paulineLife);
    }

    const notifOptions = {
      body: payload.body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'pauline-availability',
      renotify: false,
    };

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(payload.title || 'Pauline', notifOptions);
          return true;
        }
      }
      // Fallback quand le Service Worker n'est pas encore actif
      // eslint-disable-next-line no-new
      new window.Notification(payload.title || 'Pauline', notifOptions);
      return true;
    } catch {
      return false;
    }
  }

  async function requestOrToggleNotifications() {
    if (!state.paulineLife || !state.paulineLife.notifications) return;
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showError("Ce navigateur ne prend pas en charge l'API Notification.");
      updateNotificationSettingsUI();
      return;
    }

    if (window.Notification.permission === 'granted' && state.paulineLife.notifications.enabled) {
      state.paulineLife.notifications.enabled = false;
      saveJson(STORAGE_KEYS.life, state.paulineLife);
      updateNotificationSettingsUI();
      return;
    }

    const perm =
      window.Notification.permission === 'granted'
        ? 'granted'
        : await window.Notification.requestPermission();
    state.paulineLife.notifications.permission = perm;
    state.paulineLife.notifications.enabled = perm === 'granted';
    saveJson(STORAGE_KEYS.life, state.paulineLife);
    updateNotificationSettingsUI();

    if (perm !== 'granted') {
      showError(
        'Autorise les notifications dans les paramètres Android/Chrome pour être prévenu dès que Pauline redevient disponible.'
      );
    }
  }

  function isVoiceCallActive() {
    return Boolean(
      window.PaulineVoiceMode &&
        typeof window.PaulineVoiceMode.getState === 'function' &&
        window.PaulineVoiceMode.getState().isOpen
    );
  }

  function flushDeferredChatRenderAfterVoiceCall() {
    if (!isVoiceCallActive() && state.chatRenderPendingAfterVoiceCall) {
      renderMessages();
    }
  }

  async function flushPendingMessagesIfPossible() {
    if (!window.PaulineLife || !state.paulineLife) return;
    if (state.isSending || state.isFlushingPending) return;
    if (isVoiceCallActive()) return;
    const avail = getEffectiveAvailability();
    if (avail.state === 'sleeping' || !avail.canSms) return;
    if (!navigator.onLine) return;
    if (!state.settings.apiKey || !state.settings.apiKey.trim()) return;
    if (!Array.isArray(state.paulineLife.pendingMessages) || state.paulineLife.pendingMessages.length === 0) {
      return;
    }

    state.isFlushingPending = true;
    try {
      const pendingSnapshot = state.paulineLife.pendingMessages.slice();
      if (pendingSnapshot.length === 0) return;

      let trailingUserCount = 0;
      for (
        let i = state.messages.length - 1;
        i >= 0 && trailingUserCount < pendingSnapshot.length;
        i -= 1
      ) {
        if (state.messages[i] && state.messages[i].sender === 'user') {
          trailingUserCount += 1;
        } else {
          break;
        }
      }
      const priorBeforeQueued = state.messages.slice(
        0,
        Math.max(0, state.messages.length - trailingUserCount)
      );
      const combinedUserText = pendingSnapshot.map((d) => d.text).join('\n');
      const result = await processConversationTurn(combinedUserText, {
        voiceMode: false,
        skipAddingUserMessage: true,
        priorMessagesOverride: priorBeforeQueued,
      });

      const flushedIds = new Set(pendingSnapshot.map((d) => d.id));
      if (typeof window.PaulineLife.consumePendingUserMessages === 'function') {
        window.PaulineLife.consumePendingUserMessages(state.paulineLife, flushedIds);
      } else {
        state.paulineLife.pendingMessages = state.paulineLife.pendingMessages.filter(
          (pm) => !flushedIds.has(pm.id)
        );
      }
      saveJson(STORAGE_KEYS.life, state.paulineLife);
      updateLifeAvailabilityUI();
      updateStatusLine();
      speakText(result.reply, { emotion: result.emotion });
    } catch {
      // Reste silencieux si réseau coupé au moment de la reprise : la file reste intacte pour la prochaine tentative
    } finally {
      state.isFlushingPending = false;
    }
  }

  function syncPaulineLifeAndNotify(options = {}) {
    if (!window.PaulineLife || typeof window.PaulineLife.syncLifeState !== 'function') {
      return null;
    }
    const res = window.PaulineLife.syncLifeState(state.paulineLife, {
      now: options.now,
      weather: state.weather,
      events: state.events,
      autonomousLife: options.autonomousLife !== false,
    });
    state.paulineLife = res.lifeState;

    if (typeof window !== 'undefined' && 'Notification' in window) {
      state.paulineLife.notifications.permission = window.Notification.permission;
    }

    saveJson(STORAGE_KEYS.life, state.paulineLife);
    updateLifeAvailabilityUI();
    updateStatusLine();

    if (
      res.shouldNotifyAvailable &&
      state.paulineLife.notifications.enabled &&
      !options.suppressNotification
    ) {
      void dispatchAvailabilityNotification(res.notificationPayload);
    }

    const avail = state.paulineLife.availability;
    if (
      !options.skipFlushPending &&
      !isVoiceCallActive() &&
      avail &&
      avail.state !== 'sleeping' &&
      avail.canSms &&
      state.paulineLife.pendingMessages.length > 0
    ) {
      void flushPendingMessagesIfPossible();
    }
    return res;
  }

  // ---- Gemini API Calls ----
  function buildPaulinePrompt(userMessage, timeContext = {}) {
    const priorMessages = Array.isArray(timeContext.messages)
      ? timeContext.messages
      : state.messages;
    const previousExchangeAt =
      timeContext.previousExchangeAt !== undefined
        ? timeContext.previousExchangeAt
        : state.lastExchangeAt;
    const exchangeNowMs = Number.isFinite(Number(timeContext.nowMs))
      ? Number(timeContext.nowMs)
      : Date.now();

    if (window.PaulineContext) {
      return window.PaulineContext.buildPaulinePrompt({
        userMessage,
        userName: state.settings.userName,
        messages: priorMessages,
        previousExchangeAt,
        memories: state.memories,
        events: state.events,
        weather: state.weather,
        newsCache: state.news,
        newsEnabled: state.settings.newsEnabled !== false,
        newsCategories: getEnabledNewsCategories(),
        memoryUsage: state.memoryUsage,
        memoryCapsules: state.memoryCapsules,
        useMemoryCapsules: USE_MEMORY_CAPSULES,
        paulineLife: state.paulineLife,
        now: new Date(exchangeNowMs),
      });
    }

    const memoryBlock =
      state.memories.length === 0
        ? 'Aucun souvenir enregistré pour le moment.'
        : state.memories
            .slice(0, 25)
            .map((m) => '- ' + m.title + ' : ' + m.detail)
            .join('\n');

    const historyBlock = priorMessages
      .slice(-14)
      .map((m) => (m.sender === 'pauline' ? 'Pauline' : 'Utilisateur') + ': ' + m.text)
      .join('\n');

    const firstName = state.settings.userName.trim();

    return [
      'Tu es Pauline, 45 ans, fiancée aimante et spontanée vivant à Saint-Pierre-des-Corps.',
      firstName ? '- Prénom de ton compagnon : ' + firstName + '.' : '',
      'Souvenirs :',
      memoryBlock,
      historyBlock ? 'Historique :\n' + historyBlock : '',
      'Message : ' + userMessage,
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Tailles uniquement (aucun contenu) pour décider d'une éventuelle réduction du prompt.
  function measurePayloadBreakdown(payload) {
    try {
      const sys = String((payload && payload.systemInstruction) || '');
      const contents = Array.isArray(payload && payload.contents) ? payload.contents : [];
      const contentsChars = contents.reduce(
        (sum, turn) => sum + String(turn && turn.parts && turn.parts[0] && turn.parts[0].text || '').length,
        0
      );
      const section = (startMarker, endMarkers) => {
        const start = sys.indexOf(startMarker);
        if (start < 0) return 0;
        let end = sys.length;
        for (const marker of endMarkers) {
          const idx = sys.indexOf(marker, start + startMarker.length);
          if (idx >= 0 && idx < end) end = idx;
        }
        return Math.max(0, end - start);
      };
      const temporalStart = sys.indexOf('=== CONTEXTE TEMPOREL');
      return {
        systemChars: sys.length,
        contentsChars,
        personaChars: temporalStart > 0 ? temporalStart : 0,
        timelineChars: section('=== FIL CHRONOLOGIQUE', ['=== CHRONOLOGIE FINE']),
        chronologyRulesChars: section('=== CHRONOLOGIE FINE', ['=== MÉTÉO']),
        weatherChars: section('=== MÉTÉO', ['=== MÉMOIRE CHRONOLOGIQUE']),
        eventsChars: section('=== MÉMOIRE CHRONOLOGIQUE', ['=== SOUVENIRS ASSOCIÉS']),
        memoriesChars: section('=== SOUVENIRS ASSOCIÉS', ['=== ART DE LA CONVERSATION']),
        conversationArtChars: section('=== ART DE LA CONVERSATION', ['=== EXPRESSION ÉMOTIONNELLE']),
        lifeChars: section('=== ÉTAT RÉEL DE LA JOURNÉE DE PAULINE', ['=== CANAL DE COMMUNICATION', '=== FIL CHRONOLOGIQUE']),
        expressionChars: section('=== EXPRESSION ÉMOTIONNELLE', []),
      };
    } catch {
      return null;
    }
  }

  function buildPaulineChatPayload(userMessage, timeContext = {}) {
    const priorMessages = Array.isArray(timeContext.messages)
      ? timeContext.messages
      : state.messages;
    const previousExchangeAt =
      timeContext.previousExchangeAt !== undefined
        ? timeContext.previousExchangeAt
        : state.lastExchangeAt;
    const exchangeNowMs = Number.isFinite(Number(timeContext.nowMs))
      ? Number(timeContext.nowMs)
      : Date.now();

    if (window.PaulineContext && typeof window.PaulineContext.buildPaulineGeminiPayload === 'function') {
      return window.PaulineContext.buildPaulineGeminiPayload({
        userMessage,
        userName: state.settings.userName,
        messages: priorMessages,
        previousExchangeAt,
        memories: state.memories,
        events: state.events,
        weather: state.weather,
        newsCache: state.news,
        newsEnabled: state.settings.newsEnabled !== false,
        newsCategories: getEnabledNewsCategories(),
        memoryUsage: state.memoryUsage,
        memoryCapsules: state.memoryCapsules,
        useMemoryCapsules: USE_MEMORY_CAPSULES,
        paulineLife: state.paulineLife,
        now: new Date(exchangeNowMs),
        voiceMode: Boolean(timeContext.voiceMode),
        compactVoiceContext: state.settings.compactVoiceContext !== false,
        lifeAlreadySynced: Boolean(timeContext.lifeAlreadySynced),
        _perf: timeContext._perf || null,
      });
    }

    return buildPaulinePrompt(userMessage, timeContext);
  }

  function buildGeminiRequestSpec(promptOrPayload, jsonMode = false, streamSse = false) {
    const apiKey = state.settings.apiKey.trim();
    const model =
      !state.settings.model || OBSOLETE_MODELS.has(state.settings.model)
        ? 'gemini-3.5-flash-lite'
        : state.settings.model;
    const actionSuffix = streamSse ? ':streamGenerateContent?alt=sse' : ':generateContent';
    const endpoint =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) +
      actionSuffix;

    const generationConfig =
      jsonMode === 'chat'
        ? { responseMimeType: 'application/json', temperature: 0.88, maxOutputTokens: 1500 }
        : jsonMode
          ? { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: 760 }
          : { temperature: 0.88, maxOutputTokens: 1000 };

    const isStructuredPayload =
      promptOrPayload &&
      typeof promptOrPayload === 'object' &&
      Array.isArray(promptOrPayload.contents);

    const body = {
      contents: isStructuredPayload
        ? promptOrPayload.contents
        : [{ role: 'user', parts: [{ text: String(promptOrPayload || '') }] }],
      generationConfig,
    };

    if (isStructuredPayload && promptOrPayload.systemInstruction) {
      body.systemInstruction = {
        parts: [{ text: String(promptOrPayload.systemInstruction) }],
      };
    }

    if (jsonMode === 'chat') {
      body.safetySettings = [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
      ];
    }

    return { apiKey, model, endpoint, body };
  }

  const GEMINI_MAX_ATTEMPTS = 2;
  const GEMINI_RETRY_BASE_DELAY_MS = 350;
  const GEMINI_RETRY_MAX_JITTER_MS = 250;
  const GEMINI_RETRY_429_MAX_DELAY_MS = 4000;
  const GEMINI_RETRY_ELAPSED_CUTOFF_MS = 15000;
  const GEMINI_GLOBAL_TIMEOUT_MS = 30000;
  const GEMINI_FIRST_TOKEN_WATCHDOG_MS = 4000;

  function sanitizeGeminiTokenLocal(rawValue, maxLen = 64) {
    if (typeof rawValue !== 'string') return null;
    const trimmed = rawValue.trim();
    if (!trimmed || trimmed.length > maxLen) return null;
    if (!/^[A-Za-z0-9_.:/-]+$/.test(trimmed)) return null;
    return trimmed;
  }

  function extractGeminiHttpErrorMeta(data, response) {
    const retryAfterHeader =
      response && response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('Retry-After')
        : null;
    const httpStatus = response && typeof response.status === 'number' ? response.status : null;
    const streamApi = window.PaulineGeminiStream;
    if (streamApi && typeof streamApi.extractGeminiErrorMetadata === 'function') {
      return streamApi.extractGeminiErrorMetadata(data, {
        httpStatus,
        retryAfterHeader,
        fallbackApiCodeToHttpStatus: true,
      });
    }
    const errObj = data && data.error && typeof data.error === 'object' ? data.error : null;
    const apiStatus =
      errObj && typeof errObj.status === 'string' && errObj.status.trim()
        ? errObj.status.trim()
        : null;
    const hasRawCode =
      errObj && errObj.code !== undefined && errObj.code !== null && errObj.code !== '';
    return {
      httpStatus,
      apiStatus,
      apiCode: hasRawCode ? errObj.code : apiStatus || httpStatus,
      retryDelayMs: null,
      errorReason: null,
      quotaMetric: null,
      quotaId: null,
      isDailyQuota: false,
    };
  }

  function buildGeminiExhaustedUserError(attempt2Failure, attempt1Failure) {
    const err = attempt2Failure && attempt2Failure.err;
    const code = attempt2Failure && attempt2Failure.code;
    if (
      code === 'GEMINI_BLOCKED' ||
      code === 'GEMINI_FINISH_REASON' ||
      code === 'MISSING_FINISH_REASON' ||
      code === 'INVALID_JSON' ||
      code === 'EMPTY_REPLY' ||
      (code === 'TRUNCATED_JSON' && err && err.errorCode === 'TRUNCATED_JSON')
    ) {
      return err || new Error('Réponse Gemini invalide.');
    }
    if (
      code === 'SSE_FETCH_ERROR' ||
      code === 'SSE_STREAM_READ_ERROR' ||
      code === 'TRUNCATED_JSON' ||
      code === 'STREAM_PREMATURE_CLOSE' ||
      code === 'NETWORK_ERROR'
    ) {
      const netErr = new Error(
        'Problème réseau temporaire avec Gemini après deux tentatives. Réessaie dans un instant.'
      );
      netErr.errorCode = code;
      return netErr;
    }
    const m2 = (attempt2Failure && attempt2Failure.meta) || {};
    const m1 = (attempt1Failure && attempt1Failure.meta) || {};
    const status2 = m2.httpStatus ?? null;
    const apiStatus2 = m2.apiStatus || null;
    if (status2 === 503 || apiStatus2 === 'UNAVAILABLE') {
      return new Error(
        'Le service Gemini est temporairement indisponible (503) après deux tentatives. Réessaie dans un instant.'
      );
    }
    if (status2 === 500 || apiStatus2 === 'INTERNAL') {
      return new Error(
        'Le service Gemini rencontre un problème temporaire (500) après deux tentatives. Réessaie dans un instant.'
      );
    }
    if (status2 === 429 || apiStatus2 === 'RESOURCE_EXHAUSTED') {
      return new Error(
        'Limite temporaire de requêtes Gemini atteinte (429) après deux tentatives. Réessaie dans un instant.'
      );
    }
    if (status2 !== null && status2 >= 400 && status2 < 500) {
      return err || new Error('Erreur API Gemini (' + status2 + ').');
    }
    const status1 = m1.httpStatus ?? null;
    const apiStatus1 = m1.apiStatus || null;
    if (status1 === 503 || apiStatus1 === 'UNAVAILABLE') {
      return new Error(
        'Le service Gemini est temporairement indisponible (503) après deux tentatives. Réessaie dans un instant.'
      );
    }
    if (status1 === 500 || apiStatus1 === 'INTERNAL') {
      return new Error(
        'Le service Gemini rencontre un problème temporaire (500) après deux tentatives. Réessaie dans un instant.'
      );
    }
    if (status1 === 429 || apiStatus1 === 'RESOURCE_EXHAUSTED') {
      return new Error(
        'Limite temporaire de requêtes Gemini atteinte (429) après deux tentatives. Réessaie dans un instant.'
      );
    }
    return err || new Error('Problème temporaire de communication avec Gemini après deux tentatives.');
  }

  function collectRestSafetyAndUsage(data, candidate, blockReason, finishReason) {
    const ratingsMap = new Map();
    const ingestList = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item || typeof item !== 'object') continue;
        const category = sanitizeGeminiTokenLocal(item.category, 64);
        if (!category) continue;
        const probability = sanitizeGeminiTokenLocal(item.probability, 32);
        const blocked = typeof item.blocked === 'boolean' ? item.blocked : null;
        ratingsMap.set(category, { category, probability, blocked });
      }
    };
    if (data && data.promptFeedback && typeof data.promptFeedback === 'object') {
      ingestList(data.promptFeedback.safetyRatings);
    }
    if (candidate && typeof candidate === 'object') {
      ingestList(candidate.safetyRatings);
    }
    const safetyRatings = Array.from(ratingsMap.values());
    const safetyCategories = safetyRatings.map((r) => r.category);
    const safetyBlockedCategories = safetyRatings
      .filter((r) => r.blocked === true)
      .map((r) => r.category);
    const safetyBlocked = Boolean(
      blockReason || finishReason === 'SAFETY' || safetyBlockedCategories.length > 0
    );
    const rawUsage = data && data.usageMetadata && typeof data.usageMetadata === 'object' ? data.usageMetadata : null;
    const usageMetadata = rawUsage
      ? {
          promptTokenCount: Number.isFinite(rawUsage.promptTokenCount) ? rawUsage.promptTokenCount : null,
          candidatesTokenCount: Number.isFinite(rawUsage.candidatesTokenCount)
            ? rawUsage.candidatesTokenCount
            : null,
          totalTokenCount: Number.isFinite(rawUsage.totalTokenCount) ? rawUsage.totalTokenCount : null,
          thoughtsTokenCount: Number.isFinite(rawUsage.thoughtsTokenCount)
            ? rawUsage.thoughtsTokenCount
            : null,
        }
      : null;
    return {
      safetyMeta: {
        safetyRatings,
        safetyCategories,
        safetyBlockedCategories,
        safetyBlocked,
      },
      usageMetadata,
    };
  }

  async function callGemini(promptOrPayload, jsonMode = false, options = {}) {
    const { apiKey, endpoint, body } = buildGeminiRequestSpec(promptOrPayload, jsonMode, false);

    const controller = new AbortController();
    const externalSignal = options && options.signal ? options.signal : null;
    if (externalSignal && externalSignal.aborted) {
      const abortErr = new Error('Requête annulée.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const effectiveTimeoutMs =
      options && typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? Math.min(GEMINI_GLOBAL_TIMEOUT_MS, options.timeoutMs)
        : GEMINI_GLOBAL_TIMEOUT_MS;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeoutMs);

    try {
      if (options && options.voiceTrace) {
        if (typeof options.voiceTrace.milestones.t2bPerfMs !== 'number') {
          options.voiceTrace.milestones.t2bPerfMs = getHighResNowMs();
        }
        options.voiceTrace.t3UnavailableReason = options.isFallback
          ? 'Fallback non-streaming (:generateContent)'
          : 'Non disponible en mode non-streaming (:generateContent)';
      }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const httpMeta = extractGeminiHttpErrorMeta(data, response);
        const msg =
          (data.error && data.error.message) ||
          'Erreur API Gemini (' + response.status + ').';
        const httpErr = new Error(msg);
        httpErr.httpStatus = httpMeta.httpStatus;
        httpErr.apiStatus = httpMeta.apiStatus;
        httpErr.apiCode = httpMeta.apiCode;
        httpErr.retryDelayMs = httpMeta.retryDelayMs;
        httpErr.errorReason = httpMeta.errorReason;
        httpErr.quotaMetric = httpMeta.quotaMetric;
        httpErr.quotaId = httpMeta.quotaId;
        httpErr.isDailyQuota = Boolean(httpMeta.isDailyQuota);
        throw httpErr;
      }

      const candidate = data.candidates && data.candidates[0];
      const finishReason =
        candidate && typeof candidate.finishReason === 'string' && candidate.finishReason
          ? candidate.finishReason
          : null;
      const blockReason =
        data.promptFeedback && data.promptFeedback.blockReason
          ? String(data.promptFeedback.blockReason)
          : null;
      const ignoreThoughtParts = Boolean(options && (options.strictFinishReason || options.ignoreThoughtParts));
      let thoughtPartsIgnored = 0;
      const parts =
        candidate && candidate.content && Array.isArray(candidate.content.parts)
          ? candidate.content.parts
          : [];
      const textParts = [];
      for (let i = 0; i < parts.length; i += 1) {
        const p = parts[i];
        if (!p || typeof p !== 'object') continue;
        if (ignoreThoughtParts && p.thought === true) {
          thoughtPartsIgnored += 1;
          continue;
        }
        if (typeof p.text === 'string' && p.text.length > 0) {
          textParts.push(p.text);
        }
      }
      const rawText = textParts.join('');
      const text = rawText.trim();
      let validatedStrictJsonText = null;
      const { safetyMeta, usageMetadata } = collectRestSafetyAndUsage(
        data,
        candidate,
        blockReason,
        finishReason
      );

      if (options && options.strictFinishReason) {
        if (blockReason) {
          const blockErr = new Error(
            "Pauline n'a pas pu répondre sur cette formulation précise (" + blockReason + '). Reformule plus doucement.'
          );
          blockErr.errorCode = 'GEMINI_BLOCKED';
          blockErr.finishReason = blockReason;
          blockErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
          blockErr.safetyMeta = safetyMeta;
          blockErr.usageMetadata = usageMetadata;
          blockErr.thoughtPartsIgnored = thoughtPartsIgnored;
          throw blockErr;
        }
        if (finishReason !== 'STOP') {
          const code = finishReason ? 'GEMINI_FINISH_REASON' : 'MISSING_FINISH_REASON';
          const reasonLabel = finishReason || code;
          const finishErr = new Error(
            finishReason
              ? "Pauline n'a pas pu répondre sur cette formulation précise (" + reasonLabel + '). Reformule plus doucement.'
              : 'Réponse Gemini REST terminée sans finishReason STOP.'
          );
          finishErr.errorCode = code;
          finishErr.finishReason = finishReason;
          finishErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
          finishErr.safetyMeta = safetyMeta;
          finishErr.usageMetadata = usageMetadata;
          finishErr.thoughtPartsIgnored = thoughtPartsIgnored;
          throw finishErr;
        }
        if (!text) {
          const emptyErr = new Error("Pauline n'a pas pu formuler de réponse pour le moment.");
          emptyErr.errorCode = 'EMPTY_REPLY';
          emptyErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
          emptyErr.finishReason = finishReason;
          emptyErr.safetyMeta = safetyMeta;
          emptyErr.usageMetadata = usageMetadata;
          emptyErr.thoughtPartsIgnored = thoughtPartsIgnored;
          throw emptyErr;
        }
        const streamApiForRest = window.PaulineGeminiStream;
        if (streamApiForRest && typeof streamApiForRest.parseStrictGeminiJsonReply === 'function') {
          const strictRes = streamApiForRest.parseStrictGeminiJsonReply(rawText);
          if (!strictRes.ok) {
            const strictMsg =
              strictRes.errorCode === 'TRUNCATED_JSON'
                ? 'Réponse Gemini REST JSON invalide ou tronquée.'
                : strictRes.error || 'Réponse Gemini REST JSON invalide ou incomplète.';
            const strictErr = new Error(strictMsg);
            strictErr.errorCode = strictRes.errorCode || 'INVALID_JSON';
            strictErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
            strictErr.finishReason = finishReason;
            strictErr.safetyMeta = safetyMeta;
            strictErr.usageMetadata = usageMetadata;
            strictErr.thoughtPartsIgnored = thoughtPartsIgnored;
            throw strictErr;
          }
          validatedStrictJsonText = strictRes.jsonText;
        } else {
          let parsedObj = null;
          try {
            parsedObj = JSON.parse(text);
          } catch {
            parsedObj = null;
          }
          const hasReplyField = Boolean(
            parsedObj &&
              typeof parsedObj === 'object' &&
              !Array.isArray(parsedObj) &&
              typeof parsedObj.reply === 'string'
          );
          if (!hasReplyField) {
            const jsonErr = new Error('Réponse Gemini REST JSON invalide ou incomplète.');
            jsonErr.errorCode = 'INVALID_JSON';
            jsonErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
            jsonErr.finishReason = finishReason;
            jsonErr.safetyMeta = safetyMeta;
            jsonErr.usageMetadata = usageMetadata;
            jsonErr.thoughtPartsIgnored = thoughtPartsIgnored;
            throw jsonErr;
          }
          if (!parsedObj.reply.trim()) {
            const emptyReplyErr = new Error("Pauline n'a pas pu formuler de réponse pour le moment.");
            emptyReplyErr.errorCode = 'EMPTY_REPLY';
            emptyReplyErr.httpStatus = typeof response.status === 'number' ? response.status : 200;
            emptyReplyErr.finishReason = finishReason;
            emptyReplyErr.safetyMeta = safetyMeta;
            emptyReplyErr.usageMetadata = usageMetadata;
            emptyReplyErr.thoughtPartsIgnored = thoughtPartsIgnored;
            throw emptyReplyErr;
          }
        }
      } else if (!text) {
        const nonStrictReason = blockReason || finishReason;
        if (nonStrictReason && nonStrictReason !== 'STOP') {
          const blockErr = new Error(
            "Pauline n'a pas pu répondre sur cette formulation précise (" + nonStrictReason + '). Reformule plus doucement.'
          );
          blockErr.finishReason = String(nonStrictReason);
          throw blockErr;
        }
      }

      if (options && typeof options.onMeta === 'function') {
        options.onMeta({
          httpStatus: typeof response.status === 'number' ? response.status : 200,
          finishReason,
          usageMetadata,
          safetyMeta,
          thoughtPartsIgnored,
        });
      }

      return validatedStrictJsonText !== null ? validatedStrictJsonText : text;
    } catch (err) {
      if (timedOut && (!externalSignal || !externalSignal.aborted)) {
        const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async function callGeminiStreaming(promptOrPayload, jsonMode = false, options = {}) {
    const streamApi = window.PaulineGeminiStream;
    if (!streamApi || typeof streamApi.createGeminiStreamSession !== 'function') {
      return callGemini(promptOrPayload, jsonMode, options);
    }

    const voiceTrace = options && options.voiceTrace ? options.voiceTrace : null;
    const externalSignal = options && options.signal ? options.signal : null;
    const speculativeTurnId =
      typeof options.turnId === 'number'
        ? options.turnId
        : voiceTrace && typeof voiceTrace.turnId === 'number'
          ? voiceTrace.turnId
          : null;
    const speculativeVoiceMode = Boolean(options && options.voiceMode);
    if (externalSignal && externalSignal.aborted) {
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper('stream_aborted', { turnId: speculativeTurnId });
      }
      if (voiceTrace && voiceTrace.sse) {
        voiceTrace.sse.geminiStreamMode = 'sse';
        voiceTrace.sse.sseCancelled = true;
        voiceTrace.sse.sseErrorCode = 'STREAM_CANCELLED';
        voiceTrace.sse.streamEndStatus = 'cancelled';
      }
      throw createTurnAbortError();
    }

    let externalAborted = false;
    let timedOut = false;
    let sseSucceeded = false;
    let attemptsUsed = 0;
    let activeAttemptCanceller = null;
    let activeRetryWaitCanceller = null;

    const onExternalAbort = () => {
      externalAborted = true;
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper('stream_aborted', { turnId: speculativeTurnId });
      }
      if (activeRetryWaitCanceller) {
        activeRetryWaitCanceller('cancelled');
      }
      if (activeAttemptCanceller) {
        activeAttemptCanceller('Requête SSE annulée par le tour vocal.', true);
      }
    };
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const t2bPerfMs = getHighResNowMs();
    const globalDeadlinePerfMs = t2bPerfMs + GEMINI_GLOBAL_TIMEOUT_MS;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper('sse_timeout', { turnId: speculativeTurnId });
      }
      if (activeRetryWaitCanceller) {
        activeRetryWaitCanceller('timeout');
      }
      if (activeAttemptCanceller) {
        activeAttemptCanceller('Délai Gemini SSE dépassé.', false);
      }
    }, GEMINI_GLOBAL_TIMEOUT_MS);

    let sseFirstEventPerfMs = null;
    let sseFirstTextPerfMs = null;
    let sseCompletePerfMs = null;
    let sseEndPerfMs = null;
    let sseParseAccumMs = 0;
    let resolvedStreamEndStatus = null;
    let fallbackTriggerCode = null;
    let fallbackTriggerHttpStatus = null;
    let lastErrorMeta = null;

    let retryCount = 0;
    let retryReasonCode = null;
    let retryTransport = null;
    let retryWaitMs = null;
    let retryDelayHintMs = null;
    let retryFinalStatus = null;
    let retryFinalHttpStatus = null;
    let retryExhausted = false;
    let watchdogTriggered = false;
    let watchdogDelayMs = null;
    let watchdogAttempt = null;
    let watchdogResult = null;
    let attempt1PreservedMeta = null;

    if (voiceTrace) {
      voiceTrace.milestones.t2bPerfMs = t2bPerfMs;
      voiceTrace.t3UnavailableReason = null;
      if (voiceTrace.sse) {
        voiceTrace.sse.geminiStreamMode = 'sse';
      }
    }

    const syncSseTrace = (diagOrStateOverride = null, errorCodeOverride = undefined, extra = {}) => {
      if (!voiceTrace || !voiceTrace.sse) return;
      const d = diagOrStateOverride || {};
      const nextEndStatus =
        extra.streamEndStatus !== undefined
          ? extra.streamEndStatus
          : resolvedStreamEndStatus !== null
            ? resolvedStreamEndStatus
            : d.streamEndStatus || null;

      voiceTrace.sse.sseEventCount = Number(
        extra.sseEventCount !== undefined ? extra.sseEventCount : d.sseEventCount || 0
      );
      voiceTrace.sse.sseFirstEventMs = roundPerfDeltaMs(t2bPerfMs, sseFirstEventPerfMs);
      voiceTrace.sse.sseFirstTextMs = roundPerfDeltaMs(t2bPerfMs, sseFirstTextPerfMs);
      voiceTrace.sse.sseCompleteMs = roundPerfDeltaMs(t2bPerfMs, sseCompletePerfMs);
      voiceTrace.sse.sseEndMs = roundPerfDeltaMs(t2bPerfMs, sseEndPerfMs);
      voiceTrace.sse.sseParseMs = Number(sseParseAccumMs.toFixed(2));
      voiceTrace.sse.sseFinishReason =
        extra.finishReason !== undefined ? extra.finishReason : d.finishReason || null;
      voiceTrace.sse.sseCancelled = Boolean(externalAborted || d.cancelled);
      voiceTrace.sse.sseErrorCode =
        errorCodeOverride !== undefined
          ? errorCodeOverride
          : d.errorCode || voiceTrace.sse.sseErrorCode || null;
      voiceTrace.sse.streamEndStatus = nextEndStatus;

      const metaSrc = attempt1PreservedMeta || lastErrorMeta || d;
      voiceTrace.sse.httpStatus =
        extra.httpStatus !== undefined
          ? extra.httpStatus
          : metaSrc && typeof metaSrc.httpStatus === 'number'
            ? metaSrc.httpStatus
            : null;
      voiceTrace.sse.apiStatus =
        extra.apiStatus !== undefined
          ? extra.apiStatus
          : metaSrc && typeof metaSrc.apiStatus === 'string' && metaSrc.apiStatus
            ? metaSrc.apiStatus
            : null;
      voiceTrace.sse.apiCode =
        extra.apiCode !== undefined
          ? extra.apiCode
          : metaSrc && metaSrc.apiCode !== undefined && metaSrc.apiCode !== null
            ? metaSrc.apiCode
            : null;

      voiceTrace.sse.errorReason =
        extra.errorReason !== undefined
          ? extra.errorReason
          : metaSrc && typeof metaSrc.errorReason === 'string' && metaSrc.errorReason
            ? metaSrc.errorReason
            : null;
      voiceTrace.sse.quotaMetric =
        extra.quotaMetric !== undefined
          ? extra.quotaMetric
          : metaSrc && typeof metaSrc.quotaMetric === 'string' && metaSrc.quotaMetric
            ? metaSrc.quotaMetric
            : null;
      voiceTrace.sse.quotaId =
        extra.quotaId !== undefined
          ? extra.quotaId
          : metaSrc && typeof metaSrc.quotaId === 'string' && metaSrc.quotaId
            ? metaSrc.quotaId
            : null;
      voiceTrace.sse.isDailyQuota = Boolean(
        extra.isDailyQuota !== undefined
          ? extra.isDailyQuota
          : metaSrc && metaSrc.isDailyQuota
      );

      voiceTrace.sse.fallbackTriggerCode = fallbackTriggerCode;
      voiceTrace.sse.fallbackTriggerHttpStatus = fallbackTriggerHttpStatus;

      voiceTrace.sse.retryCount = retryCount;
      voiceTrace.sse.retryReasonCode = retryReasonCode;
      voiceTrace.sse.retryTransport = retryTransport;
      voiceTrace.sse.retryWaitMs = retryWaitMs;
      voiceTrace.sse.retryDelayHintMs = retryDelayHintMs;
      voiceTrace.sse.retryFinalStatus = retryFinalStatus;
      voiceTrace.sse.retryFinalHttpStatus = retryFinalHttpStatus;
      voiceTrace.sse.retryExhausted = Boolean(retryExhausted);
      voiceTrace.sse.watchdogTriggered = Boolean(watchdogTriggered);
      voiceTrace.sse.watchdogDelayMs = watchdogDelayMs;
      voiceTrace.sse.watchdogAttempt = watchdogAttempt;
      voiceTrace.sse.watchdogResult = watchdogResult;

      const safetySrc = extra.safetyMeta || d;
      voiceTrace.sse.safetyBlocked = Boolean(
        safetySrc.safetyBlocked || (attempt1PreservedMeta && attempt1PreservedMeta.safetyBlocked)
      );
      voiceTrace.sse.safetyCategories = Array.isArray(safetySrc.safetyCategories)
        ? safetySrc.safetyCategories.slice()
        : [];
      voiceTrace.sse.safetyBlockedCategories = Array.isArray(safetySrc.safetyBlockedCategories)
        ? safetySrc.safetyBlockedCategories.slice()
        : [];
      voiceTrace.sse.safetyRatings = Array.isArray(safetySrc.safetyRatings)
        ? safetySrc.safetyRatings.map((r) => ({
            category: r.category,
            probability: r.probability ?? null,
            blocked: typeof r.blocked === 'boolean' ? r.blocked : null,
          }))
        : [];
      voiceTrace.sse.thoughtPartsIgnored = Number(
        extra.thoughtPartsIgnored !== undefined
          ? extra.thoughtPartsIgnored
          : d.thoughtPartsIgnored || 0
      );
      const usageSrc = extra.usageMetadata || d;
      voiceTrace.sse.promptTokenCount =
        typeof usageSrc.promptTokenCount === 'number' ? usageSrc.promptTokenCount : null;
      voiceTrace.sse.candidatesTokenCount =
        typeof usageSrc.candidatesTokenCount === 'number' ? usageSrc.candidatesTokenCount : null;
      voiceTrace.sse.thoughtsTokenCount =
        typeof usageSrc.thoughtsTokenCount === 'number' ? usageSrc.thoughtsTokenCount : null;
      voiceTrace.sse.partialReplyChars = Number(
        attempt1PreservedMeta && typeof attempt1PreservedMeta.partialReplyChars === 'number'
          ? attempt1PreservedMeta.partialReplyChars
          : d.partialReplyChars || 0
      );

      const t3Candidate = sseFirstTextPerfMs !== null ? sseFirstTextPerfMs : sseFirstEventPerfMs;
      if (typeof t3Candidate === 'number') {
        voiceTrace.milestones.t3PerfMs = t3Candidate;
      }
    };

    const runProtocolFallbackIfEligible = async (fallbackErrorCode, triggerHttpStatus = null) => {
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper('protocol_fallback', { turnId: speculativeTurnId });
      }
      if (attemptsUsed >= GEMINI_MAX_ATTEMPTS) {
        throw new Error('Plafond maximal de requêtes Gemini atteint.');
      }
      attemptsUsed += 1;
      fallbackTriggerCode = fallbackErrorCode;
      fallbackTriggerHttpStatus =
        typeof triggerHttpStatus === 'number' ? triggerHttpStatus : null;
      if (voiceTrace && voiceTrace.sse) {
        voiceTrace.sse.geminiStreamMode = 'fallback';
        voiceTrace.sse.sseErrorCode = fallbackErrorCode;
        voiceTrace.sse.fallbackTriggerCode = fallbackTriggerCode;
        voiceTrace.sse.fallbackTriggerHttpStatus = fallbackTriggerHttpStatus;
        voiceTrace.sse.httpStatus = fallbackTriggerHttpStatus;
      }
      const attemptController = new AbortController();
      activeAttemptCanceller = () => {
        try {
          attemptController.abort();
        } catch {
          // Ignorer
        }
      };
      const remainingMs = Math.max(1, Math.round(globalDeadlinePerfMs - getHighResNowMs()));
      try {
        const fallbackResult = await callGemini(promptOrPayload, jsonMode, {
          ...options,
          signal: attemptController.signal,
          timeoutMs: remainingMs,
          isFallback: true,
        });
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = sseEndPerfMs;
        resolvedStreamEndStatus = 'success';
        syncSseTrace(null, fallbackErrorCode, {
          streamEndStatus: 'success',
          httpStatus: fallbackTriggerHttpStatus,
        });
        return fallbackResult;
      } catch (fallbackErr) {
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        if (externalAborted || (fallbackErr && fallbackErr.name === 'AbortError' && !timedOut)) {
          resolvedStreamEndStatus = 'cancelled';
          syncSseTrace(null, 'STREAM_CANCELLED', {
            streamEndStatus: 'cancelled',
            httpStatus: null,
            apiStatus: null,
            apiCode: null,
          });
          throw createTurnAbortError();
        }
        if (timedOut || (fallbackErr && fallbackErr.isTimeout)) {
          resolvedStreamEndStatus = 'timeout';
          syncSseTrace(null, 'SSE_TIMEOUT', {
            streamEndStatus: 'timeout',
            httpStatus: null,
            apiStatus: null,
            apiCode: null,
          });
          throw new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
        }
        resolvedStreamEndStatus = 'error';
        lastErrorMeta = {
          httpStatus:
            fallbackErr && typeof fallbackErr.httpStatus === 'number'
              ? fallbackErr.httpStatus
              : null,
          apiStatus:
            fallbackErr && typeof fallbackErr.apiStatus === 'string'
              ? fallbackErr.apiStatus
              : null,
          apiCode:
            fallbackErr &&
            fallbackErr.apiCode !== undefined &&
            fallbackErr.apiCode !== null
              ? fallbackErr.apiCode
              : fallbackErr && typeof fallbackErr.httpStatus === 'number'
                ? fallbackErr.httpStatus
                : null,
          retryDelayMs:
            fallbackErr && typeof fallbackErr.retryDelayMs === 'number'
              ? fallbackErr.retryDelayMs
              : null,
          errorReason: fallbackErr && fallbackErr.errorReason ? fallbackErr.errorReason : null,
          quotaMetric: fallbackErr && fallbackErr.quotaMetric ? fallbackErr.quotaMetric : null,
          quotaId: fallbackErr && fallbackErr.quotaId ? fallbackErr.quotaId : null,
          isDailyQuota: Boolean(fallbackErr && fallbackErr.isDailyQuota),
        };
        if (lastErrorMeta.retryDelayMs !== null && retryDelayHintMs === null) {
          retryDelayHintMs = lastErrorMeta.retryDelayMs;
        }
        syncSseTrace(null, 'SSE_FALLBACK_ERROR', {
          streamEndStatus: 'error',
          httpStatus: lastErrorMeta.httpStatus,
          apiStatus: lastErrorMeta.apiStatus,
          apiCode: lastErrorMeta.apiCode,
          finishReason:
            fallbackErr && fallbackErr.finishReason ? fallbackErr.finishReason : null,
        });
        throw fallbackErr;
      } finally {
        activeAttemptCanceller = null;
      }
    };

    const runSseAttempt = async (isRetryAttempt) => {
      if (isRetryAttempt && speculativeTurnId !== null) {
        invalidateSpeculativePiper('retry_attempt_started', { turnId: speculativeTurnId });
      }
      if (attemptsUsed >= GEMINI_MAX_ATTEMPTS) {
        throw new Error('Plafond maximal de requêtes Gemini atteint.');
      }
      attemptsUsed += 1;
      const attemptSeq = attemptsUsed;

      const { apiKey, endpoint, body } = buildGeminiRequestSpec(promptOrPayload, jsonMode, true);
      const attemptController = new AbortController();
      let activeReader = null;
      const canWireSpeculation =
        !isRetryAttempt &&
        attemptSeq === 1 &&
        speculativeVoiceMode &&
        speculativeTurnId !== null;
      const session = streamApi.createGeminiStreamSession(
        canWireSpeculation
          ? {
              onFirstPhraseReady: (firstPhrase, snap) => {
                startSpeculativePiperSeg0(firstPhrase, snap, {
                  voiceMode: speculativeVoiceMode,
                  turnId: speculativeTurnId,
                  attemptSeq,
                  isRetryAttempt: false,
                  aborted: externalAborted,
                  timedOut,
                  signal: externalSignal,
                  voiceTrace,
                });
              },
              onError: (streamErr) => {
                invalidateSpeculativePiper(
                  (streamErr && streamErr.code) || 'sse_session_error',
                  { turnId: speculativeTurnId, voiceTrace }
                );
              },
            }
          : {}
      );
      let hasHttpResponse = false;
      let hadReceivedAnySseByte = false;
      let hadReadError = false;
      let localResponseStatus = null;
      let watchdogTimerId = null;
      let watchdogFired = false;
      let firstUsefulTextSeen = false;
      let resolveWatchdog = null;
      const watchdogEnabled = !isRetryAttempt && attemptSeq === 1 && retryCount === 0;
      const watchdogPromise = watchdogEnabled
        ? new Promise((resolve) => {
            resolveWatchdog = resolve;
          })
        : null;
      const clearFirstTokenWatchdog = () => {
        if (watchdogTimerId !== null) {
          clearTimeout(watchdogTimerId);
          watchdogTimerId = null;
        }
      };
      const raceFirstTokenWatchdog = (promise) => {
        const guards = [promise];
        if (watchdogPromise) {
          guards.push(
            watchdogPromise.then(() => {
              const watchdogErr = new Error('Premier token Gemini absent après 4 secondes.');
              watchdogErr.code = 'FIRST_TOKEN_WATCHDOG';
              throw watchdogErr;
            })
          );
        }
        if (externalSignal) {
          guards.push(
            new Promise((_, reject) => {
              if (externalSignal.aborted) {
                reject(createTurnAbortError());
                return;
              }
              externalSignal.addEventListener(
                'abort',
                () => reject(createTurnAbortError()),
                { once: true }
              );
            })
          );
        }
        return guards.length > 1 ? Promise.race(guards) : promise;
      };
      const makeWatchdogOutcome = (diag) => ({
        outcome: 'error',
        afterStreamStart: false,
        code: 'FIRST_TOKEN_WATCHDOG',
        err: new Error('Premier token Gemini absent après 4 secondes.'),
        meta: {
          httpStatus: null,
          apiStatus: null,
          apiCode: null,
          retryDelayMs: null,
          errorReason: null,
          quotaMetric: null,
          quotaId: null,
          isDailyQuota: false,
        },
        httpStatus: null,
        diag: diag || session.getDiagnostics(),
      });

      activeAttemptCanceller = (reason, cancelledByCaller) => {
        try {
          if (cancelledByCaller) {
            session.cancel(reason);
          }
        } catch {
          // Ignorer
        }
        if (activeReader && typeof activeReader.cancel === 'function') {
          try {
            activeReader.cancel().catch(() => undefined);
          } catch {
            // Ignorer
          }
        }
        try {
          attemptController.abort();
        } catch {
          // Ignorer
        }
      };

      if (watchdogEnabled) {
        watchdogTimerId = setTimeout(() => {
          watchdogTimerId = null;
          if (
            firstUsefulTextSeen ||
            externalAborted ||
            (externalSignal && externalSignal.aborted) ||
            timedOut ||
            retryCount > 0
          ) {
            return;
          }
          watchdogFired = true;
          watchdogTriggered = true;
          watchdogDelayMs = GEMINI_FIRST_TOKEN_WATCHDOG_MS;
          watchdogAttempt = attemptSeq;
          watchdogResult = 'retrying';
          if (speculativeTurnId !== null) {
            invalidateSpeculativePiper('first_token_watchdog', {
              turnId: speculativeTurnId,
              voiceTrace,
            });
          }
          if (activeAttemptCanceller) {
            activeAttemptCanceller('Premier token Gemini absent après 4 secondes.', false);
          }
          if (resolveWatchdog) resolveWatchdog();
        }, GEMINI_FIRST_TOKEN_WATCHDOG_MS);
      }

      try {
        const response = await raceFirstTokenWatchdog(fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(body),
          signal: attemptController.signal,
        }));
        hasHttpResponse = true;
        localResponseStatus = typeof response.status === 'number' ? response.status : null;

        if (externalAborted || (externalSignal && externalSignal.aborted)) {
          return { outcome: 'cancelled', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
        }
        if (timedOut) {
          return { outcome: 'timeout', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
        }
        if (watchdogFired && !firstUsefulTextSeen) {
          return makeWatchdogOutcome();
        }

        if (!response.ok) {
          const errCode = 'HTTP_' + response.status;
          if (
            !isRetryAttempt &&
            attemptsUsed < GEMINI_MAX_ATTEMPTS &&
            !hadReceivedAnySseByte &&
            (response.status === 404 || response.status === 405 || response.status === 501)
          ) {
            return {
              outcome: 'protocol_fallback',
              triggerCode: errCode,
              triggerHttpStatus: response.status,
            };
          }
          const data = await raceFirstTokenWatchdog(response.json().catch(() => ({})));
          const httpMeta = extractGeminiHttpErrorMeta(data, response);
          const msg =
            (data.error && data.error.message) ||
            'Erreur API Gemini (' + response.status + ').';
          const err = new Error(msg);
          return {
            outcome: 'error',
            afterStreamStart: false,
            code: errCode,
            err,
            meta: httpMeta,
            httpStatus: localResponseStatus,
            diag: session.getDiagnostics(),
          };
        }

        if (!response.body || typeof response.body.getReader !== 'function') {
          if (!isRetryAttempt && attemptsUsed < GEMINI_MAX_ATTEMPTS) {
            return {
              outcome: 'protocol_fallback',
              triggerCode: 'STREAM_UNSUPPORTED',
              triggerHttpStatus: response.status,
            };
          }
          return {
            outcome: 'error',
            afterStreamStart: true,
            code: 'STREAM_UNSUPPORTED',
            err: new Error('Flux SSE non supporté par le navigateur.'),
            meta: {
              httpStatus: localResponseStatus,
              apiStatus: null,
              apiCode: localResponseStatus,
              retryDelayMs: null,
              errorReason: null,
              quotaMetric: null,
              quotaId: null,
              isDailyQuota: false,
            },
            httpStatus: localResponseStatus,
            diag: session.getDiagnostics(),
          };
        }

        const reader = response.body.getReader();
        activeReader = reader;

        try {
          while (true) {
            if (externalAborted || (externalSignal && externalSignal.aborted)) {
              return { outcome: 'cancelled', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
            }
            if (timedOut) {
              return { outcome: 'timeout', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
            }

            let step;
            try {
              step = await raceFirstTokenWatchdog(reader.read());
            } catch (readErr) {
              hadReadError = true;
              if (externalAborted || (externalSignal && externalSignal.aborted)) {
                return { outcome: 'cancelled', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
              }
              if (timedOut) {
                return { outcome: 'timeout', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
              }
              if (watchdogFired && !firstUsefulTextSeen) {
                return makeWatchdogOutcome();
              }
              return {
                outcome: 'error',
                afterStreamStart: true,
                code: 'SSE_STREAM_READ_ERROR',
                err: readErr,
                meta: {
                  httpStatus: localResponseStatus,
                  apiStatus: null,
                  apiCode: null,
                  retryDelayMs: null,
                  errorReason: null,
                  quotaMetric: null,
                  quotaId: null,
                  isDailyQuota: false,
                },
                httpStatus: localResponseStatus,
                diag: session.getDiagnostics(),
              };
            }

            if (step && step.done) {
              break;
            }
            if (!step || step.value === undefined || step.value === null) {
              continue;
            }
            if (
              typeof step.value.length === 'number'
                ? step.value.length > 0
                : String(step.value).length > 0
            ) {
              hadReceivedAnySseByte = true;
            }

            const chunkPerfMs = getHighResNowMs();
            const parseStartMs = getHighResNowMs();
            const snap = session.pushChunk(step.value);
            sseParseAccumMs += Math.max(0, getHighResNowMs() - parseStartMs);

            if (sseFirstEventPerfMs === null && snap.sseEventCount > 0) {
              sseFirstEventPerfMs = chunkPerfMs;
            }
            if (sseFirstTextPerfMs === null && snap.usefulChunkCount > 0) {
              sseFirstTextPerfMs = chunkPerfMs;
            }
            if (snap.usefulChunkCount > 0) {
              firstUsefulTextSeen = true;
              clearFirstTokenWatchdog();
            }
            if (snap.errorCode) {
              break;
            }
          }
        } finally {
          activeReader = null;
          if (typeof reader.releaseLock === 'function') {
            try {
              reader.releaseLock();
            } catch {
              // Ignorer
            }
          }
        }

        if (externalAborted || (externalSignal && externalSignal.aborted)) {
          return { outcome: 'cancelled', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
        }
        if (timedOut) {
          return { outcome: 'timeout', httpStatus: localResponseStatus, diag: session.getDiagnostics() };
        }

        const finishStartMs = getHighResNowMs();
        const finalState = session.finish();
        const finalDiag =
          typeof session.getDiagnostics === 'function' ? session.getDiagnostics() : finalState;
        sseParseAccumMs += Math.max(0, getHighResNowMs() - finishStartMs);

        const cleanReply = String(finalState.replyText || '').trim();
        const isStreamSuccess = Boolean(
          finalState.succeeded &&
            finalState.jsonValid &&
            finalState.finishReason === 'STOP' &&
            cleanReply
        );

        if (!isStreamSuccess) {
          let errObj;
          if (!finalState.succeeded || !finalState.jsonValid || finalState.finishReason !== 'STOP') {
            if (
              finalState.errorCode === 'GEMINI_FINISH_REASON' ||
              finalState.errorCode === 'GEMINI_BLOCKED'
            ) {
              const reasonLabel = finalState.finishReason || finalState.errorCode;
              errObj = new Error(
                "Pauline n'a pas pu répondre sur cette formulation précise (" +
                  reasonLabel +
                  '). Reformule plus doucement.'
              );
            } else {
              errObj = new Error(finalState.error || 'Réponse Gemini SSE invalide ou incomplète.');
            }
          } else {
            errObj = new Error("Pauline n'a pas pu formuler de réponse pour le moment.");
          }
          const resolvedSseErrorCode =
            finalState.errorCode ||
            (!cleanReply && finalState.jsonValid && finalState.finishReason === 'STOP'
              ? 'EMPTY_REPLY'
              : 'INVALID_JSON');
          return {
            outcome: 'error',
            afterStreamStart: true,
            code: resolvedSseErrorCode,
            err: errObj,
            meta: {
              httpStatus:
                finalState.errorCode === 'GEMINI_INLINE_ERROR'
                  ? finalDiag.httpStatus
                  : finalDiag.httpStatus !== null
                    ? finalDiag.httpStatus
                    : localResponseStatus,
              apiStatus: finalDiag.apiStatus ?? null,
              apiCode: finalDiag.apiCode ?? null,
              retryDelayMs: finalDiag.retryDelayMs ?? null,
              errorReason: finalDiag.errorReason ?? null,
              quotaMetric: finalDiag.quotaMetric ?? null,
              quotaId: finalDiag.quotaId ?? null,
              isDailyQuota: Boolean(finalDiag.isDailyQuota),
            },
            httpStatus:
              finalState.errorCode === 'GEMINI_INLINE_ERROR'
                ? finalDiag.httpStatus
                : finalDiag.httpStatus !== null
                  ? finalDiag.httpStatus
                  : localResponseStatus,
            diag: finalDiag,
          };
        }

        const normalizedEmotion =
          window.PaulineContext && typeof window.PaulineContext.normalizePaulineEmotion === 'function'
            ? window.PaulineContext.normalizePaulineEmotion(
                finalState.emotionRaw || finalState.emotionValue,
                'neutre'
              )
            : finalState.emotionValue || 'neutre';

        return {
          outcome: 'success',
          httpStatus: localResponseStatus || 200,
          diag: finalDiag,
          result: {
            reply: cleanReply,
            emotion: normalizedEmotion,
            __fromSseStream: true,
          },
        };
      } catch (err) {
        const diag =
          typeof session.getDiagnostics === 'function' ? session.getDiagnostics() : session.getState();
        if (watchdogFired && !firstUsefulTextSeen && !externalAborted && !timedOut) {
          return makeWatchdogOutcome(diag);
        }
        if (timedOut && !externalAborted) {
          return { outcome: 'timeout', httpStatus: localResponseStatus, diag };
        }
        if (externalAborted || (err && err.name === 'AbortError')) {
          return { outcome: 'cancelled', httpStatus: localResponseStatus, diag };
        }
        const transportCode =
          hadReadError || hasHttpResponse ? 'SSE_STREAM_READ_ERROR' : 'SSE_FETCH_ERROR';
        return {
          outcome: 'error',
          afterStreamStart: Boolean(hadReadError || hasHttpResponse),
          code: diag.errorCode || transportCode,
          err,
          meta: {
            httpStatus: diag.httpStatus !== null ? diag.httpStatus : localResponseStatus,
            apiStatus: diag.apiStatus ?? null,
            apiCode: diag.apiCode ?? null,
            retryDelayMs: diag.retryDelayMs ?? null,
            errorReason: diag.errorReason ?? null,
            quotaMetric: diag.quotaMetric ?? null,
            quotaId: diag.quotaId ?? null,
            isDailyQuota: Boolean(diag.isDailyQuota),
          },
          httpStatus: diag.httpStatus !== null ? diag.httpStatus : localResponseStatus,
          diag,
        };
      } finally {
        clearFirstTokenWatchdog();
        activeAttemptCanceller = null;
        try {
          if (!session.getState().closed) {
            // S'assurer qu'aucun état incomplet de session ne survive après un échec
            session.finish({ premature: true });
          }
        } catch {
          // Ignorer
        }
      }
    };

    const runRestRetryAttempt = async () => {
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper('retry_rest_started', { turnId: speculativeTurnId });
      }
      if (attemptsUsed >= GEMINI_MAX_ATTEMPTS) {
        throw new Error('Plafond maximal de requêtes Gemini atteint.');
      }
      attemptsUsed += 1;

      const attemptController = new AbortController();
      activeAttemptCanceller = () => {
        try {
          attemptController.abort();
        } catch {
          // Ignorer
        }
      };
      let restMeta = null;
      const remainingMs = Math.max(1, Math.round(globalDeadlinePerfMs - getHighResNowMs()));
      try {
        const rawReply = await callGemini(promptOrPayload, jsonMode, {
          ...options,
          signal: attemptController.signal,
          timeoutMs: remainingMs,
          voiceTrace: undefined,
          isFallback: false,
          strictFinishReason: true,
          ignoreThoughtParts: true,
          onMeta: (m) => {
            restMeta = m;
          },
        });
        const parsed =
          window.PaulineContext && typeof window.PaulineContext.parsePaulineChatResponse === 'function'
            ? window.PaulineContext.parsePaulineChatResponse(rawReply)
            : (() => {
                const obj = JSON.parse(rawReply);
                return {
                  reply: String((obj && obj.reply) || '').trim(),
                  emotion: (obj && obj.emotion) || 'neutre',
                };
              })();
        if (!parsed || !parsed.reply || !String(parsed.reply).trim()) {
          const emptyErr = new Error("Pauline n'a pas pu formuler de réponse pour le moment.");
          emptyErr.errorCode = 'EMPTY_REPLY';
          emptyErr.httpStatus = restMeta ? restMeta.httpStatus : 200;
          throw emptyErr;
        }
        return {
          outcome: 'success',
          httpStatus: restMeta && typeof restMeta.httpStatus === 'number' ? restMeta.httpStatus : 200,
          restMeta,
          result: {
            reply: String(parsed.reply).trim(),
            emotion: parsed.emotion || 'neutre',
            __fromSseStream: true,
          },
        };
      } catch (err) {
        if (externalAborted || (err && err.name === 'AbortError' && !timedOut)) {
          return { outcome: 'cancelled', httpStatus: null };
        }
        if (timedOut || (err && err.isTimeout)) {
          return { outcome: 'timeout', httpStatus: null };
        }
        return {
          outcome: 'error',
          code: (err && err.errorCode) || (err && typeof err.httpStatus === 'number' ? 'HTTP_' + err.httpStatus : 'SSE_FETCH_ERROR'),
          err,
          meta: {
            httpStatus: err && typeof err.httpStatus === 'number' ? err.httpStatus : null,
            apiStatus: err && typeof err.apiStatus === 'string' ? err.apiStatus : null,
            apiCode: err && err.apiCode !== undefined ? err.apiCode : null,
            retryDelayMs: err && typeof err.retryDelayMs === 'number' ? err.retryDelayMs : null,
            errorReason: err && err.errorReason ? err.errorReason : null,
            quotaMetric: err && err.quotaMetric ? err.quotaMetric : null,
            quotaId: err && err.quotaId ? err.quotaId : null,
            isDailyQuota: Boolean(err && err.isDailyQuota),
          },
          httpStatus: err && typeof err.httpStatus === 'number' ? err.httpStatus : null,
          restMeta: err && (err.safetyMeta || err.usageMetadata) ? {
            finishReason: err.finishReason || null,
            safetyMeta: err.safetyMeta || null,
            usageMetadata: err.usageMetadata || null,
            thoughtPartsIgnored: err.thoughtPartsIgnored || 0,
          } : null,
        };
      } finally {
        activeAttemptCanceller = null;
      }
    };

    const evaluateRetryDecision = (failure) => {
      if (!failure || failure.outcome !== 'error') {
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }
      if (
        attemptsUsed >= GEMINI_MAX_ATTEMPTS ||
        externalAborted ||
        (externalSignal && externalSignal.aborted) ||
        timedOut
      ) {
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }
      const nowMs = getHighResNowMs();
      const elapsedMs = nowMs - t2bPerfMs;
      const globalRemainingMs = globalDeadlinePerfMs - nowMs;
      if (elapsedMs > GEMINI_RETRY_ELAPSED_CUTOFF_MS || globalRemainingMs <= 0) {
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }

      const code = failure.code || null;
      const meta = failure.meta || {};
      const diag = failure.diag || {};
      const httpStatus = typeof meta.httpStatus === 'number' ? meta.httpStatus : null;
      const apiStatus = typeof meta.apiStatus === 'string' ? meta.apiStatus : null;
      const apiCode = meta.apiCode;

      if (code === 'FIRST_TOKEN_WATCHDOG') {
        const partialChars = Number(diag.partialReplyChars || 0);
        if (attemptsUsed !== 1 || retryCount > 0 || partialChars > 0) {
          return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
        }
        return {
          shouldRetry: true,
          transport: 'sse',
          waitMs: 0,
          reasonCode: 'FIRST_TOKEN_WATCHDOG',
        };
      }

      // Erreurs définitives -> jamais retentées
      if (
        code === 'STREAM_CANCELLED' ||
        code === 'SSE_TIMEOUT' ||
        code === 'GEMINI_BLOCKED' ||
        code === 'GEMINI_FINISH_REASON' ||
        code === 'EMPTY_REPLY' ||
        code === 'SSE_JSON_PARSE_ERROR' ||
        code === 'SSE_INVALID_PAYLOAD' ||
        code === 'SSE_DECODE_ERROR' ||
        code === 'SSE_FLUSH_ERROR' ||
        code === 'MISSING_FINISH_REASON' ||
        code === 'STREAM_UNSUPPORTED' ||
        diag.safetyBlocked ||
        (diag.finishReason && diag.finishReason !== 'STOP') ||
        (httpStatus !== null && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429) ||
        httpStatus === 501 ||
        apiStatus === 'INVALID_ARGUMENT' ||
        apiStatus === 'UNAUTHENTICATED' ||
        apiStatus === 'PERMISSION_DENIED'
      ) {
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }

      if (meta.isDailyQuota) {
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }

      if (code === 'INVALID_JSON') {
        if (attemptsUsed !== 1 || retryCount > 0) {
          return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
        }
        const jitter = Math.floor(Math.random() * (GEMINI_RETRY_MAX_JITTER_MS + 1));
        const hintMs = typeof meta.retryDelayMs === 'number' && Number.isFinite(meta.retryDelayMs) ? Math.min(meta.retryDelayMs, GEMINI_RETRY_429_MAX_DELAY_MS) : null;
        const waitMs = Math.max(GEMINI_RETRY_BASE_DELAY_MS + jitter, hintMs || 0);
        if (waitMs >= globalRemainingMs) {
          return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
        }
        return {
          shouldRetry: true,
          transport: 'rest',
          waitMs,
          reasonCode: 'INVALID_JSON',
        };
      }

      const targetTransport = failure.afterStreamStart ? 'rest' : 'sse';

      // Règle D : 429 / RESOURCE_EXHAUSTED
      if (httpStatus === 429 || apiCode === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
        if (meta.isDailyQuota) {
          return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
        }
        const hintMs =
          typeof meta.retryDelayMs === 'number' && Number.isFinite(meta.retryDelayMs)
            ? meta.retryDelayMs
            : null;
        if (
          hintMs !== null &&
          hintMs >= 1 &&
          hintMs <= GEMINI_RETRY_429_MAX_DELAY_MS &&
          hintMs < globalRemainingMs
        ) {
          return {
            shouldRetry: true,
            transport: targetTransport,
            waitMs: hintMs,
            reasonCode: code,
          };
        }
        return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
      }

      // Règles A, B, C : 503, 500, erreurs réseau/lecture SSE
      const is503 = httpStatus === 503 || apiCode === 503 || apiStatus === 'UNAVAILABLE';
      const is500 = httpStatus === 500 || apiCode === 500 || apiStatus === 'INTERNAL';
      const isRetriableNet =
        code === 'SSE_FETCH_ERROR' ||
        code === 'SSE_STREAM_READ_ERROR' ||
        code === 'TRUNCATED_JSON' ||
        code === 'STREAM_PREMATURE_CLOSE';

      if (is503 || is500 || isRetriableNet) {
        const jitter = Math.floor(Math.random() * (GEMINI_RETRY_MAX_JITTER_MS + 1));
        const hintMs = typeof meta.retryDelayMs === 'number' && Number.isFinite(meta.retryDelayMs) ? Math.min(meta.retryDelayMs, GEMINI_RETRY_429_MAX_DELAY_MS) : null;
        const waitMs = Math.max(GEMINI_RETRY_BASE_DELAY_MS + jitter, hintMs || 0);
        if (waitMs >= globalRemainingMs) {
          return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
        }
        return {
          shouldRetry: true,
          transport: isRetriableNet
            ? code === 'SSE_FETCH_ERROR'
              ? 'sse'
              : 'rest'
            : targetTransport,
          waitMs,
          reasonCode: code,
        };
      }

      return { shouldRetry: false, transport: null, waitMs: null, reasonCode: null };
    };

    const waitForRetryDelay = (waitMs) =>
      new Promise((resolve, reject) => {
        if (externalAborted || (externalSignal && externalSignal.aborted)) {
          reject(createTurnAbortError());
          return;
        }
        if (timedOut) {
          const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
          timeoutErr.isTimeout = true;
          reject(timeoutErr);
          return;
        }
        let timerId = null;
        let settled = false;
        const cleanup = () => {
          if (timerId !== null) {
            clearTimeout(timerId);
            timerId = null;
          }
          activeRetryWaitCanceller = null;
        };
        activeRetryWaitCanceller = (reason) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (reason === 'timeout') {
            const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
            timeoutErr.isTimeout = true;
            reject(timeoutErr);
          } else {
            reject(createTurnAbortError());
          }
        };
        timerId = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          if (externalAborted || (externalSignal && externalSignal.aborted)) {
            reject(createTurnAbortError());
            return;
          }
          if (timedOut) {
            const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
            timeoutErr.isTimeout = true;
            reject(timeoutErr);
            return;
          }
          resolve();
        }, waitMs);
      });

    const buildExhaustedUserError = (attempt2Failure, attempt1Failure) =>
      buildGeminiExhaustedUserError(attempt2Failure, attempt1Failure);

    try {
      const attempt1 = await runSseAttempt(false);

      if (attempt1.outcome === 'protocol_fallback') {
        if (speculativeTurnId !== null) {
          invalidateSpeculativePiper(attempt1.triggerCode || 'protocol_fallback', {
            turnId: speculativeTurnId,
            voiceTrace,
          });
        }
        clearTimeout(timeoutId);
        return await runProtocolFallbackIfEligible(
          attempt1.triggerCode,
          attempt1.triggerHttpStatus
        );
      }

      if (attempt1.outcome === 'cancelled') {
        if (speculativeTurnId !== null) {
          invalidateSpeculativePiper('sse_cancelled', {
            turnId: speculativeTurnId,
            voiceTrace,
          });
        }
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'cancelled';
        syncSseTrace(attempt1.diag, 'STREAM_CANCELLED', { streamEndStatus: 'cancelled' });
        throw createTurnAbortError();
      }

      if (attempt1.outcome === 'timeout') {
        if (speculativeTurnId !== null) {
          invalidateSpeculativePiper('sse_timeout', {
            turnId: speculativeTurnId,
            voiceTrace,
          });
        }
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'timeout';
        syncSseTrace(attempt1.diag, 'SSE_TIMEOUT', { streamEndStatus: 'timeout' });
        throw new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
      }

      if (attempt1.outcome === 'success') {
        sseSucceeded = true;
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = sseEndPerfMs;
        resolvedStreamEndStatus = 'success';
        syncSseTrace(attempt1.diag, null, { streamEndStatus: 'success' });
        return attempt1.result;
      }

      // Invalider immédiatement toute spéculation de tentative 1 avant décision/attente de retry
      if (speculativeTurnId !== null) {
        invalidateSpeculativePiper(attempt1.code || 'sse_attempt1_failed', {
          turnId: speculativeTurnId,
          voiceTrace,
        });
      }

      // Tentative 1 en erreur : capturer toutes les métadonnées anonymisées sans écrasement ultérieur
      const meta1 = attempt1.meta || {};
      const diag1 = attempt1.diag || {};
      if (typeof meta1.retryDelayMs === 'number' && Number.isFinite(meta1.retryDelayMs)) {
        retryDelayHintMs = meta1.retryDelayMs;
      }
      lastErrorMeta = meta1;

      const retryDecision = evaluateRetryDecision(attempt1);
      if (!retryDecision.shouldRetry) {
        if (watchdogTriggered) watchdogResult = 'not_retried';
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'error';
        syncSseTrace(diag1, attempt1.code, {
          streamEndStatus: 'error',
          httpStatus: meta1.httpStatus ?? null,
          apiStatus: meta1.apiStatus ?? null,
          apiCode: meta1.apiCode ?? null,
          errorReason: meta1.errorReason ?? null,
          quotaMetric: meta1.quotaMetric ?? null,
          quotaId: meta1.quotaId ?? null,
          isDailyQuota: Boolean(meta1.isDailyQuota),
        });
        throw attempt1.err || new Error('Erreur Gemini SSE.');
      }

      // Préserver les infos utiles de l'échec initial avant la 2e tentative
      attempt1PreservedMeta = {
        httpStatus: meta1.httpStatus ?? null,
        apiStatus: meta1.apiStatus ?? null,
        apiCode: meta1.apiCode ?? null,
        errorReason: meta1.errorReason ?? null,
        quotaMetric: meta1.quotaMetric ?? null,
        quotaId: meta1.quotaId ?? null,
        isDailyQuota: Boolean(meta1.isDailyQuota),
        partialReplyChars: Number(diag1.partialReplyChars || 0),
        safetyBlocked: Boolean(diag1.safetyBlocked),
      };

      retryReasonCode = retryDecision.reasonCode;
      retryTransport = retryDecision.transport;
      retryWaitMs = retryDecision.waitMs;
      // Enregistrer immédiatement dans la trace l'état intermédiaire en cas d'annulation pendant l'attente
      syncSseTrace(diag1, attempt1.code, { streamEndStatus: 'error' });

      try {
        await waitForRetryDelay(retryWaitMs);
      } catch (waitErr) {
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        if (timedOut && !externalAborted) {
          resolvedStreamEndStatus = 'timeout';
          retryFinalStatus = 'timeout';
          retryExhausted = true;
          if (watchdogTriggered) watchdogResult = 'timeout';
          syncSseTrace(diag1, 'SSE_TIMEOUT', { streamEndStatus: 'timeout' });
          throw waitErr;
        }
        resolvedStreamEndStatus = 'cancelled';
        retryFinalStatus = 'cancelled';
        if (watchdogTriggered) watchdogResult = 'cancelled';
        retryExhausted = false;
        syncSseTrace(diag1, 'STREAM_CANCELLED', { streamEndStatus: 'cancelled' });
        throw waitErr;
      }

      // Re-vérifier juste avant d'émettre la 2e requête
      if (externalAborted || (externalSignal && externalSignal.aborted)) {
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'cancelled';
        retryFinalStatus = 'cancelled';
        retryExhausted = false;
        syncSseTrace(diag1, 'STREAM_CANCELLED', { streamEndStatus: 'cancelled' });
        throw createTurnAbortError();
      }
      if (timedOut || getHighResNowMs() >= globalDeadlinePerfMs) {
        sseEndPerfMs = getHighResNowMs();
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'timeout';
        retryFinalStatus = 'timeout';
        retryExhausted = true;
        syncSseTrace(diag1, 'SSE_TIMEOUT', { streamEndStatus: 'timeout' });
        throw new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
      }

      // Exécuter la 2e et dernière tentative
      retryCount = 1;
      if (voiceTrace && voiceTrace.sse) {
        voiceTrace.sse.geminiStreamMode =
          retryTransport === 'rest' ? 'retry_rest' : 'retry_sse';
      }

      const attempt2 =
        retryTransport === 'rest'
          ? await runRestRetryAttempt()
          : await runSseAttempt(true);

      sseEndPerfMs = getHighResNowMs();

      if (attempt2.outcome === 'cancelled') {
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'cancelled';
        retryFinalStatus = 'cancelled';
        retryFinalHttpStatus = null;
        retryExhausted = false;
        if (watchdogTriggered) watchdogResult = 'cancelled';
        syncSseTrace(diag1, 'STREAM_CANCELLED', { streamEndStatus: 'cancelled' });
        throw createTurnAbortError();
      }

      if (attempt2.outcome === 'timeout') {
        sseCompletePerfMs = null;
        resolvedStreamEndStatus = 'timeout';
        retryFinalStatus = 'timeout';
        retryFinalHttpStatus = null;
        retryExhausted = true;
        if (watchdogTriggered) watchdogResult = 'timeout';
        syncSseTrace(diag1, 'SSE_TIMEOUT', { streamEndStatus: 'timeout' });
        throw new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
      }

      if (attempt2.outcome === 'success') {
        sseCompletePerfMs = sseEndPerfMs;
        resolvedStreamEndStatus = 'success';
        retryFinalStatus = 'success';
        retryFinalHttpStatus = attempt2.httpStatus ?? 200;
        retryExhausted = false;
        if (watchdogTriggered) watchdogResult = 'success';
        if (retryTransport === 'rest') {
          const rMeta = attempt2.restMeta || {};
          syncSseTrace(diag1, attempt1.code, {
            streamEndStatus: 'success',
            finishReason: rMeta.finishReason || 'STOP',
            safetyMeta: rMeta.safetyMeta || diag1,
            usageMetadata: rMeta.usageMetadata || {},
            thoughtPartsIgnored: rMeta.thoughtPartsIgnored || 0,
          });
        } else {
          const diag2 = attempt2.diag || diag1;
          syncSseTrace(diag2, attempt1.code, {
            streamEndStatus: 'success',
            finishReason: diag2.finishReason || 'STOP',
          });
        }
        return attempt2.result;
      }

      // Tentative 2 échouée : plafond atteint -> sortie propre sans 3e tentative
      sseCompletePerfMs = null;
      resolvedStreamEndStatus = 'error';
      retryFinalStatus = 'error';
      retryFinalHttpStatus =
        attempt2.httpStatus !== undefined ? attempt2.httpStatus : null;
      retryExhausted = true;
      if (watchdogTriggered) watchdogResult = 'error';
      const diag2OrRest = attempt2.diag || attempt2.restMeta || diag1;
      syncSseTrace(diag1, attempt1.code, {
        streamEndStatus: 'error',
        finishReason: diag2OrRest.finishReason || diag1.finishReason || null,
        safetyMeta: diag2OrRest.safetyMeta || diag2OrRest,
        usageMetadata: diag2OrRest.usageMetadata || diag2OrRest,
        thoughtPartsIgnored: diag2OrRest.thoughtPartsIgnored ?? diag1.thoughtPartsIgnored,
      });
      throw buildExhaustedUserError(attempt2, attempt1);
    } finally {
      clearTimeout(timeoutId);
      if (!sseSucceeded && speculativeTurnId !== null) {
        invalidateSpeculativePiper('stream_not_succeeded', {
          turnId: speculativeTurnId,
          voiceTrace,
        });
      }
      if (activeRetryWaitCanceller) {
        activeRetryWaitCanceller('cancelled');
      }
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  function maybeExtractMemory(
    userMessage,
    paulineReply,
    exchangeNowMs = Date.now(),
    priorMessagesSnapshot = null,
    options = {}
  ) {
    const previousExtractionTask = state.pendingExtractionPromise;
    const voiceTrace = options && options.voiceTrace ? options.voiceTrace : null;
    const deferPromptBuild = Boolean(options && options.deferPromptBuild);

    const task = (async () => {
      try {
        if (deferPromptBuild) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        if (previousExtractionTask) {
          try {
            await previousExtractionTask;
          } catch {
            // Poursuite séquentielle sans bloquer les extractions suivantes
          }
        }

        if (window.PaulineContext) {
          const extPerfStart = getHighResNowMs();
          const prompt = window.PaulineContext.buildExtractionPrompt({
            userMessage,
            paulineReply,
            existingMemories: state.memories,
            existingEvents: state.events,
            paulineLife: state.paulineLife,
            recentMessages: Array.isArray(priorMessagesSnapshot)
              ? priorMessagesSnapshot
              : state.messages.slice(-6),
            now: new Date(exchangeNowMs),
          });
          const extPromptMs = Number(Math.max(0, getHighResNowMs() - extPerfStart).toFixed(1));
          if (voiceTrace && voiceTrace.postGemini) {
            voiceTrace.postGemini.extractionPromptBuildMs = extPromptMs;
            renderVoiceDelayDiagUI();
          }

          const raw = await callGemini(prompt, true);
          if (!raw) return;
          const parsed = window.PaulineContext.parseGeminiJsonSafe(raw);
          const { addedMemories, eventsChanged, usageChanged, lifeChanged, openThreads } =
            window.PaulineContext.applyExtractionResult(parsed, state, createId, exchangeNowMs);

          if (addedMemories.length > 0) {
            const savedMemoriesOk = saveJson(STORAGE_KEYS.memories, state.memories);
            renderMemories();
            if (savedMemoriesOk) {
              showMemoryNotice(addedMemories[0].title);
            }
          }
          if (eventsChanged) {
            saveJson(STORAGE_KEYS.events, state.events);
          }
          if (usageChanged) {
            saveJson(STORAGE_KEYS.memoryUsage, state.memoryUsage, { secondary: true });
          }
          if (lifeChanged) {
            saveJson(STORAGE_KEYS.life, state.paulineLife);
            syncPaulineLifeAndNotify();
          }
          if (window.PaulineInitiative && Array.isArray(openThreads) && openThreads.length > 0) {
            const validThreads = window.PaulineInitiative.sanitizeExtractedOpenThreads(
              openThreads,
              exchangeNowMs
            );
            if (validThreads.length > 0) {
              state.initiative.threads = window.PaulineInitiative.upsertThreads(
                state.initiative.threads,
                validThreads,
                exchangeNowMs
              );
              saveInitiativeState();
            }
          }
          return;
        }

        const extPerfStart = getHighResNowMs();
        const existingSummary =
          state.memories.length === 0
            ? 'Aucun souvenir existant.'
            : state.memories
                .slice(0, 30)
                .map((m) => '- ' + m.title + ': ' + m.detail)
                .join('\n');

        const prompt = [
          "Analyse cet échange entre l'utilisateur (le fiancé) et Pauline.",
          'Réponds strictement en JSON : {"shouldSave": boolean, "title": string, "detail": string}.',
          '',
          'Souvenirs existants :',
          existingSummary,
          '',
          'Message utilisateur : ' + JSON.stringify(userMessage),
          'Réponse de Pauline : ' + JSON.stringify(paulineReply),
        ].join('\n');
        const extPromptMs = Number(Math.max(0, getHighResNowMs() - extPerfStart).toFixed(1));
        if (voiceTrace && voiceTrace.postGemini) {
          voiceTrace.postGemini.extractionPromptBuildMs = extPromptMs;
          renderVoiceDelayDiagUI();
        }

        const raw = await callGemini(prompt, true);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.shouldSave && parsed.title && parsed.detail) {
          const newMemory = {
            id: createId(),
            title: String(parsed.title).trim().slice(0, 120),
            detail: String(parsed.detail).trim().slice(0, 1000),
            source: 'auto',
            createdAt: Date.now(),
          };
          state.memories.unshift(newMemory);
          const savedMemoriesOk = saveJson(STORAGE_KEYS.memories, state.memories);
          renderMemories();
          if (savedMemoriesOk) {
            showMemoryNotice(newMemory.title);
          }
        }
      } catch {
        // Ne bloque pas la discussion si l'extraction échoue
      } finally {
        if (state.pendingExtractionPromise === task) {
          state.pendingExtractionPromise = null;
        }
        scheduleCapsuleCompiler();
      }
    })();
    state.pendingExtractionPromise = task;
    return task;
  }

  function resolvePreviousSubstantialExchangeMs(priorMessages) {
    if (
      window.PaulineContext &&
      typeof window.PaulineContext.resolveLastSubstantialExchangeMs === 'function'
    ) {
      const fromHistory = window.PaulineContext.resolveLastSubstantialExchangeMs(
        priorMessages,
        null
      );
      if (fromHistory !== null) {
        return fromHistory;
      }
      return resolveMsgEpochMs(state.lastExchangeAt);
    }
    if (Array.isArray(priorMessages) && priorMessages.length > 0) {
      for (let i = priorMessages.length - 1; i >= 0; i -= 1) {
        const candidate = priorMessages[i];
        if (!candidate || candidate.isVoiceGreeting || candidate.interruptedBeforeReply) {
          continue;
        }
        const candidateMs = resolveMsgEpochMs(candidate);
        if (candidateMs !== null) {
          return candidateMs;
        }
      }
      for (let i = priorMessages.length - 1; i >= 0; i -= 1) {
        const candidateMs = resolveMsgEpochMs(priorMessages[i]);
        if (candidateMs !== null) {
          return candidateMs;
        }
      }
    }
    return resolveMsgEpochMs(state.lastExchangeAt);
  }

  async function processConversationTurn(cleanText, options = {}) {
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }

    const turnId = (state.activeTurnId += 1);
    invalidateSpeculativePiper('new_turn');
    const isTurnStale = () =>
      turnId !== state.activeTurnId || Boolean(signal && signal.aborted);

    const exchangeNow = Date.now();
    const skipAddingUserMessage = Boolean(options && options.skipAddingUserMessage);
    const priorMessages =
      options && Array.isArray(options.priorMessagesOverride)
        ? options.priorMessagesOverride.slice()
        : state.messages.slice();
    const previousExchangeAt = resolvePreviousSubstantialExchangeMs(priorMessages);
    const prevLastExchangeAt = state.lastExchangeAt;
    let userMsg = null;
    let preSyncDone = false;

    const runLocalEventSync = () => {
      if (preSyncDone) return;
      preSyncDone = true;
      if (
        window.PaulineContext &&
        typeof window.PaulineContext.syncEventsFromUserMessage === 'function'
      ) {
        const preSync = window.PaulineContext.syncEventsFromUserMessage(
          cleanText,
          state,
          createId,
          exchangeNow,
          priorMessages.slice(-6)
        );
        if (preSync && preSync.eventsChanged) {
          saveJson(STORAGE_KEYS.events, state.events);
        }
      }
    };

    const turnChannel = Boolean(options && options.voiceMode) ? 'voice' : 'sms';
    const voiceTrace = Boolean(options && options.voiceMode)
      ? createVoiceTurnTrace({
          turnId,
          t2aPerfMs:
            typeof options.voiceDelayT2aPerfMs === 'number'
              ? options.voiceDelayT2aPerfMs
              : getHighResNowMs(),
          sttSnap: options.voiceDelaySttSnap || null,
          userTextChars: cleanText ? cleanText.length : 0,
        })
      : null;
    if (voiceTrace) {
      state.activeVoiceDelayTurnId = turnId;
    }
    if (!skipAddingUserMessage) {
      userMsg = {
        id: createId(),
        sender: 'user',
        text: cleanText,
        channel: turnChannel,
        ...buildMsgTimestampFields(exchangeNow),
      };

      state.messages.push(userMsg);
      saveJson(STORAGE_KEYS.messages, state.messages);
      if (window.PaulineInitiative) {
        state.initiative = window.PaulineInitiative.recordUserReply(state.initiative, exchangeNow);
        saveInitiativeState();
      }
      state.lastExchangeAt = exchangeNow;
      saveJson(STORAGE_KEYS.lastExchangeAt, exchangeNow);
    }

    state.isSending = true;
    updateSendButtonState();
    updateStatusLine();
    renderMessages();

    try {
      if (state.pendingExtractionPromise) {
        if (options && options.voiceMode) {
          // Appel vocal : ne pas bloquer avant Gemini ; maybeExtractMemory sérialise en FIFO après la réponse
          if (voiceTrace) {
            voiceTrace.preGemini.hadPendingExtraction = true;
            voiceTrace.preGemini.pendingExtractionWaitMs = 0;
          }
        } else {
          const pendingStartPerfMs = voiceTrace ? getHighResNowMs() : 0;
          if (voiceTrace) {
            voiceTrace.preGemini.hadPendingExtraction = true;
          }
          try {
            await Promise.race([
              state.pendingExtractionPromise,
              new Promise((resolve) => setTimeout(resolve, 1500)),
            ]);
          } finally {
            if (voiceTrace) {
              voiceTrace.preGemini.pendingExtractionWaitMs = Number(
                (getHighResNowMs() - pendingStartPerfMs).toFixed(1)
              );
            }
          }
          if (isTurnStale()) {
            throw createTurnAbortError();
          }
        }
      } else if (voiceTrace) {
        voiceTrace.preGemini.hadPendingExtraction = false;
        voiceTrace.preGemini.pendingExtractionWaitMs = 0;
      }

      const weatherStartPerfMs = voiceTrace ? getHighResNowMs() : 0;
      const weatherMode = triggerBackgroundWeatherRefresh({
        timeoutMs: 3000,
        skipLifeSync: true,
        suppressNotification: true,
        skipFlushPending: true,
      });
      if (voiceTrace) {
        voiceTrace.preGemini.weatherWaitMs = Number(
          (getHighResNowMs() - weatherStartPerfMs).toFixed(1)
        );
        voiceTrace.preGemini.weatherMode = weatherMode;
      }
      if (isTurnStale()) {
        throw createTurnAbortError();
      }

      runLocalEventSync();

      const lifeSyncStartPerfMs = voiceTrace ? getHighResNowMs() : 0;
      syncPaulineLifeAndNotify({ now: exchangeNow, skipFlushPending: true });
      const lifeSyncElapsedMs = voiceTrace
        ? Math.max(0, getHighResNowMs() - lifeSyncStartPerfMs)
        : 0;

      const perfCollector = voiceTrace
        ? { dateFormattingMs: 0, memorySelectionMs: 0, lifeFormatMs: 0 }
        : null;
      const buildPayloadStartPerfMs = voiceTrace ? getHighResNowMs() : 0;
      const chatPayload = buildPaulineChatPayload(cleanText, {
        messages: priorMessages,
        previousExchangeAt,
        nowMs: exchangeNow,
        voiceMode: Boolean(options.voiceMode),
        lifeAlreadySynced: true,
        _perf: perfCollector,
      });
      if (voiceTrace) {
        voiceTrace.preGemini.buildPayloadMs = Number(
          Math.max(0, getHighResNowMs() - buildPayloadStartPerfMs).toFixed(1)
        );
        voiceTrace.preGemini.lifeSyncMs = Number(lifeSyncElapsedMs.toFixed(1));
        voiceTrace.preGemini.memorySelectionMs = Number(
          (perfCollector.memorySelectionMs || 0).toFixed(1)
        );
        voiceTrace.preGemini.dateFormattingMs = Number(
          (perfCollector.dateFormattingMs || 0).toFixed(1)
        );
        voiceTrace.preGemini.payloadBreakdown = measurePayloadBreakdown(chatPayload);
      }

      const useVoiceSseStream =
        Boolean(options && options.voiceMode) &&
        Boolean(
          window.PaulineGeminiStream &&
            typeof window.PaulineGeminiStream.createGeminiStreamSession === 'function'
        );

      const rawReply = useVoiceSseStream
        ? await callGeminiStreaming(chatPayload, window.PaulineContext ? 'chat' : false, {
            signal,
            voiceTrace,
            voiceMode: Boolean(options && options.voiceMode),
            turnId,
          })
        : await callGemini(chatPayload, window.PaulineContext ? 'chat' : false, {
            signal,
            voiceTrace,
          });

      if (isTurnStale()) {
        throw createTurnAbortError();
      }

      const parsedReply =
        rawReply && typeof rawReply === 'object' && rawReply.__fromSseStream
          ? { reply: rawReply.reply, emotion: rawReply.emotion }
          : window.PaulineContext
            ? window.PaulineContext.parsePaulineChatResponse(rawReply)
            : { reply: String(rawReply || '').trim(), emotion: 'neutre' };

      if (!parsedReply.reply) {
        throw new Error("Pauline n'a pas pu formuler de réponse pour le moment.");
      }

      if (isTurnStale()) {
        throw createTurnAbortError();
      }
      if (voiceTrace) {
        voiceTrace.milestones.t4PerfMs = getHighResNowMs();
        voiceTrace.replyChars = parsedReply.reply.length;
      }

      // Si des messages précédents avaient été interrompus avant réponse, on les marque maintenant comme traités
      // et on transmet leur texte à l'extraction mémoire pour ne perdre aucun repère.
      const interruptedTexts = [];
      let clearedInterruptedFlag = false;
      for (let i = priorMessages.length - 1; i >= 0; i -= 1) {
        const pm = priorMessages[i];
        if (!pm) continue;
        if (pm.sender === 'pauline' && !pm.isVoiceGreeting) break;
        if (pm.sender === 'user' && pm.interruptedBeforeReply && pm.text) {
          interruptedTexts.unshift(String(pm.text).trim());
        }
      }
      for (let i = 0; i < state.messages.length; i += 1) {
        if (state.messages[i] && state.messages[i].interruptedBeforeReply) {
          delete state.messages[i].interruptedBeforeReply;
          clearedInterruptedFlag = true;
        }
      }

      const replyNow = Date.now();
      const botMsg = {
        id: createId(),
        sender: 'pauline',
        text: parsedReply.reply,
        emotion: parsedReply.emotion,
        channel: turnChannel,
        ...buildMsgTimestampFields(replyNow),
      };
      state.messages.push(botMsg);
      if (clearedInterruptedFlag || !skipAddingUserMessage || botMsg) {
        saveJson(STORAGE_KEYS.messages, state.messages);
      }
      state.lastExchangeAt = replyNow;
      saveJson(STORAGE_KEYS.lastExchangeAt, replyNow);

      state.isSending = false;
      updateSendButtonState();
      updateStatusLine();
      renderMessages();
      if (els.errorBannerText.textContent === VOICE_BLOCKED_WHILE_SMS_MSG) {
        hideError();
      }

      const extractionUserText =
        interruptedTexts.length > 0
          ? Array.from(new Set([...interruptedTexts, cleanText].filter(Boolean))).join('\n')
          : cleanText;
      maybeExtractMemory(extractionUserText, parsedReply.reply, exchangeNow, priorMessages.slice(-6), {
        deferPromptBuild: true,
        voiceTrace,
      });
      if (voiceTrace && voiceTrace.postGemini && typeof voiceTrace.milestones.t4PerfMs === 'number') {
        voiceTrace.postGemini.postT4PreparationMs = Number(
          Math.max(0, getHighResNowMs() - voiceTrace.milestones.t4PerfMs).toFixed(1)
        );
      }
      return {
        reply: parsedReply.reply,
        emotion: parsedReply.emotion,
      };
    } catch (err) {
      invalidateSpeculativePiper(
        isTurnStale() || (err && err.name === 'AbortError') ? 'turn_aborted' : 'turn_error',
        { turnId, voiceTrace }
      );
      if (err && err.name === 'AbortError') {
        if (userMsg) {
          userMsg.interruptedBeforeReply = true;
          saveJson(STORAGE_KEYS.messages, state.messages);
        }
        state.lastExchangeAt = prevLastExchangeAt;
        if (prevLastExchangeAt !== null && prevLastExchangeAt !== undefined) {
          saveJson(STORAGE_KEYS.lastExchangeAt, prevLastExchangeAt);
        } else {
          try {
            localStorage.removeItem(STORAGE_KEYS.lastExchangeAt);
          } catch {
            // ignore storage errors
          }
        }
        if (!preSyncDone && !skipAddingUserMessage) {
          runLocalEventSync();
        }
      }
      if (voiceTrace) {
        const isAbort = Boolean(err && err.name === 'AbortError') || isTurnStale();
        const m = voiceTrace.milestones;
        const stage =
          m.t2bPerfMs === null
            ? 'pre_gemini'
            : m.t4PerfMs === null
              ? isAbort
                ? 'gemini_inflight'
                : 'gemini_response'
              : 'post_gemini';
        finalizeVoiceTurnTrace(voiceTrace, isAbort ? 'interrupted' : 'incomplete', stage);
      }
      if (turnId === state.activeTurnId) {
        state.isSending = false;
        updateSendButtonState();
        updateStatusLine();
        renderMessages();
        if (els.errorBannerText.textContent === VOICE_BLOCKED_WHILE_SMS_MSG) {
          hideError();
        }
      }
      throw err;
    }
  }


  function saveInitiativeState() {
    if (window.PaulineInitiative && typeof window.PaulineInitiative.sanitizeState === 'function') {
      state.initiative = window.PaulineInitiative.sanitizeState(state.initiative, Date.now());
    }
    return saveJson(STORAGE_KEYS.initiative, state.initiative, { silent: true });
  }

  function getInitiativeMotifHistory(nowMs = Date.now()) {
    const api = window.PaulineInitiative;
    if (!api) return [];
    const fromState = Array.isArray(state.initiative.motifHistory) ? state.initiative.motifHistory : [];
    const fromMessages = [];
    const scanFloor = Math.max(0, state.messages.length - 160);
    for (let i = state.messages.length - 1; i >= scanFloor && fromMessages.length < 30; i -= 1) {
      const msg = state.messages[i];
      if (!msg || msg.sender !== 'pauline' || !msg.text) continue;
      const atMs = resolveMsgEpochMs(msg);
      if (!atMs || nowMs - atMs > 14 * 24 * 3600000) continue;
      for (const motif of api.detectMotifs(msg.text)) fromMessages.push({ motif, atMs });
    }
    return [...fromState, ...fromMessages];
  }

  function refreshInitiativeDerivedThreads(nowMs = Date.now()) {
    const api = window.PaulineInitiative;
    if (!api) return [];
    const motifHistory = getInitiativeMotifHistory(nowMs);
    const derived = [
      ...api.deriveThreadsFromEvents(state.events, nowMs),
      ...api.deriveThreadsFromLife(state.paulineLife, nowMs, motifHistory),
      ...api.deriveEvergreenThreads(nowMs),
    ];
    const before = JSON.stringify(state.initiative.threads || []);
    state.initiative.threads = api.upsertThreads(state.initiative.threads, derived, nowMs);
    if (JSON.stringify(state.initiative.threads) !== before) saveInitiativeState();
    return derived;
  }

  function noteInitiativeDiag(reason, decision = null, silenceMs = null) {
    const prev = state.initiativeDiag || {};
    const next = {
      reason: String(reason || 'unknown').slice(0, 60),
      atMs: Date.now(),
      threadType: decision && decision.thread ? decision.thread.type : null,
      silenceMs: typeof silenceMs === 'number' ? Math.round(silenceMs) : null,
    };
    if (prev.reason !== next.reason || prev.threadType !== next.threadType) {
      state.initiativeDiag = next;
      renderVoiceDelayDiagUI();
    } else {
      state.initiativeDiag = { ...prev, atMs: next.atMs, silenceMs: next.silenceMs };
    }
  }

  function formatInitiativeDiagLine() {
    const api = window.PaulineInitiative;
    const settings = api ? api.normalizeSettings(state.settings) : null;
    const diag = state.initiativeDiag || {};
    const today = api ? api.initiativesToday(state.initiative.journal, Date.now()) : 0;
    return (
      'Initiative vocale : ' +
      (settings && settings.enabled ? 'active' : 'inactive') +
      ' | niveau=' + (settings ? settings.level : 'n/a') +
      ' | silence=' + (settings ? Math.round(settings.voiceSilenceMs / 1000) + 's' : 'n/a') +
      ' | aujourd’hui=' + today + '/' + (settings ? settings.maxPerDay : 0) +
      ' | fils=' + ((state.initiative.threads || []).length) +
      ' | dernier=' + (diag.reason || 'not_checked') +
      (diag.threadType ? ' (' + diag.threadType + ')' : '') +
      ' (aucun contenu)'
    );
  }

  async function fetchVoiceInitiative(decision, options = {}) {
    const api = window.PaulineInitiative;
    if (!api || !decision || !decision.thread) return null;
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) throw createTurnAbortError();
    const turnId = (state.activeTurnId += 1);
    const isStale = () => turnId !== state.activeTurnId || Boolean(signal && signal.aborted);
    const exchangeNow = Date.now();
    const priorMessages = state.messages.slice();
    const motifHistory = getInitiativeMotifHistory(exchangeNow);
    const recentMotifs = Array.from(
      new Set(motifHistory.filter((m) => exchangeNow - m.atMs < 7 * 24 * 3600000).map((m) => m.motif))
    );

    state.isSending = true;
    updateSendButtonState();
    updateStatusLine();
    try {
      syncPaulineLifeAndNotify({ now: exchangeNow, skipFlushPending: true });
      const avail = getEffectiveAvailability();
      if (avail.state !== 'available') {
        noteInitiativeDiag('pauline_' + avail.state, decision);
        return null;
      }

      const buildPayloadFor = (extraInstruction) =>
        buildPaulineChatPayload(
          api.buildInitiativeInstruction(decision, recentMotifs) +
            (extraInstruction ? '\n' + extraInstruction : ''),
          {
            messages: priorMessages,
            previousExchangeAt: resolvePreviousSubstantialExchangeMs(priorMessages),
            nowMs: exchangeNow,
            voiceMode: true,
            lifeAlreadySynced: true,
          }
        );

      const generate = async (extraInstruction) => {
        const payload = buildPayloadFor(extraInstruction);
        const useStream =
          window.PaulineGeminiStream &&
          typeof window.PaulineGeminiStream.createGeminiStreamSession === 'function';
        const raw = useStream
          ? await callGeminiStreaming(payload, window.PaulineContext ? 'chat' : false, {
              signal,
              voiceMode: true,
              turnId,
            })
          : await callGemini(payload, window.PaulineContext ? 'chat' : false, { signal });
        if (isStale()) throw createTurnAbortError();
        return raw && typeof raw === 'object' && raw.__fromSseStream
          ? { reply: raw.reply, emotion: raw.emotion }
          : window.PaulineContext
            ? window.PaulineContext.parsePaulineChatResponse(raw)
            : { reply: String(raw || '').trim(), emotion: 'neutre' };
      };

      let parsed = await generate('');
      let validation = api.validateInitiativeReply(parsed.reply, motifHistory, Date.now());
      if (!validation.ok && validation.reason !== 'empty_reply') {
        noteInitiativeDiag('reply_rejected_' + validation.reason, decision);
        parsed = await generate(
          'CORRECTION OBLIGATOIRE : ta formulation précédente a été rejetée pour motif de décor répété. Recommence sans plaid, infusion, tisane, jazz, canapé ni couverture, et centre-toi uniquement sur le sujet de conversation.'
        );
        validation = api.validateInitiativeReply(parsed.reply, motifHistory, Date.now());
      }
      if (!parsed.reply || !validation.ok) {
        noteInitiativeDiag('reply_blocked_' + validation.reason, decision);
        state.initiative.nextAttemptAtMs = Date.now() + 30 * 60000;
        saveInitiativeState();
        return null;
      }

      const replyNow = Date.now();
      const botMsg = {
        id: createId(),
        sender: 'pauline',
        text: parsed.reply,
        emotion: parsed.emotion || 'neutre',
        channel: 'voice',
        isInitiative: true,
        ...buildMsgTimestampFields(replyNow),
      };
      state.messages.push(botMsg);
      saveJson(STORAGE_KEYS.messages, state.messages);
      state.lastExchangeAt = replyNow;
      saveJson(STORAGE_KEYS.lastExchangeAt, replyNow);
      state.initiative = api.recordInitiativeSent(state.initiative, decision, parsed.reply, replyNow);
      saveInitiativeState();
      noteInitiativeDiag('sent', decision);
      renderMessages();
      return { reply: parsed.reply, emotion: parsed.emotion || 'neutre' };
    } finally {
      if (turnId === state.activeTurnId) {
        state.isSending = false;
        updateSendButtonState();
        updateStatusLine();
      }
    }
  }

  function checkVoiceInitiative() {
    const api = window.PaulineInitiative;
    if (!api || state.initiativeInFlight) return;
    if (!window.PaulineVoiceMode || typeof window.PaulineVoiceMode.getState !== 'function') return;
    const voice = window.PaulineVoiceMode.getState();
    if (!voice.isOpen) return;

    const nowMs = Date.now();
    const settings = api.normalizeSettings(state.settings);
    const lastActivityAtMs = Math.max(
      Number(voice.lastVoiceActivityAtMs) || 0,
      Number(voice.lastUserSpeechAtMs) || 0,
      Number(voice.lastPaulineSpeechEndedAtMs) || 0
    );

    // Fenêtre de prochain essai avec jitter, recalculée à chaque activité.
    if (lastActivityAtMs && state.initiativeNextForActivityMs !== lastActivityAtMs) {
      state.initiativeNextForActivityMs = lastActivityAtMs;
      // RAM uniquement : pas d'écriture locale à chaque activité vocale.
      state.initiative.nextAttemptAtMs = api.computeNextAttemptAtMs(lastActivityAtMs, settings);
    }

    const avail = getEffectiveAvailability();
    const derivedThreads =
      voice.phase === 'listening' && lastActivityAtMs && nowMs - lastActivityAtMs >= settings.voiceSilenceMs - 5000
        ? refreshInitiativeDerivedThreads(nowMs)
        : [];
    const decision = api.decideInitiative({
      settings: state.settings,
      state: state.initiative,
      derivedThreads,
      motifHistory: getInitiativeMotifHistory(nowMs),
      nowMs,
      localHour:
        window.PaulineContext && typeof window.PaulineContext.getParisParts === 'function'
          ? window.PaulineContext.getParisParts(new Date(nowMs)).hour
          : new Date(nowMs).getHours(),
      voiceCallActive: voice.isOpen && voice.hasGreetedThisCall && !voice.greetingInFlight,
      documentHidden: typeof document !== 'undefined' && document.hidden,
      userIsSpeaking: Boolean(voice.userSpeechActive),
      hasBufferedTranscript: Boolean(voice.bufferedTranscript),
      isSpeaking: state.isSpeaking || voice.phase === 'speaking',
      isSending: state.isSending,
      turnInFlight: voice.phase === 'thinking' || voice.isSendingTurn || voice.greetingInFlight,
      ttsInFlight: state.isSpeaking,
      micMuted: voice.isMicMuted,
      online: navigator.onLine,
      hasApiKey: Boolean(state.settings.apiKey && state.settings.apiKey.trim()),
      availability: avail.state,
      lastActivityAtMs,
      nextAttemptAtMs: state.initiative.nextAttemptAtMs,
    });

    if (!decision.shouldInitiate) {
      noteInitiativeDiag(decision.reason, decision, decision.silenceMs);
      return;
    }
    if (typeof window.PaulineVoiceMode.dispatchInitiativeTurn !== 'function') {
      noteInitiativeDiag('dispatch_unavailable', decision, decision.silenceMs);
      return;
    }
    noteInitiativeDiag('triggered', decision, decision.silenceMs);
    state.initiativeInFlight = true;
    Promise.resolve(window.PaulineVoiceMode.dispatchInitiativeTurn(decision))
      .then((result) => {
        noteInitiativeDiag(result && result.sent ? 'spoken' : 'not_sent_' + ((result && result.reason) || 'unknown'), decision);
        if (!result || !result.sent) {
          state.initiative.nextAttemptAtMs = Date.now() + 5 * 60000;
          saveInitiativeState();
        }
      })
      .catch(() => {
        noteInitiativeDiag('dispatch_error', decision);
        state.initiative.nextAttemptAtMs = Date.now() + 5 * 60000;
        saveInitiativeState();
      })
      .finally(() => {
        state.initiativeInFlight = false;
      });
  }

  async function fetchVoiceCallGreeting(options = {}) {
    resetVoiceDelayCapture();
    const signal = options && options.signal ? options.signal : null;
    if (signal && signal.aborted) {
      throw createTurnAbortError();
    }

    const turnId = (state.activeTurnId += 1);
    const isStale = () =>
      turnId !== state.activeTurnId || Boolean(signal && signal.aborted);

    const exchangeNow = Date.now();
    const priorMessages = state.messages.slice();
    const previousExchangeAt = resolvePreviousSubstantialExchangeMs(priorMessages);

    state.isSending = true;
    updateSendButtonState();
    updateStatusLine();

    try {
      if (state.pendingExtractionPromise) {
        await Promise.race([
          state.pendingExtractionPromise,
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
        if (isStale()) {
          throw createTurnAbortError();
        }
      }

      triggerBackgroundWeatherRefresh({
        timeoutMs: 2500,
        skipLifeSync: true,
        suppressNotification: true,
        skipFlushPending: true,
      });
      if (isStale()) {
        throw createTurnAbortError();
      }

      syncPaulineLifeAndNotify({ now: exchangeNow, skipFlushPending: true });
      const callAvail = getEffectiveAvailability();
      if (!callAvail.canCall) {
        throw new Error(getCallBlockedMessage(callAvail));
      }

      const greetingPayload =
        window.PaulineContext && typeof window.PaulineContext.buildPaulineVoiceGreetingPayload === 'function'
          ? window.PaulineContext.buildPaulineVoiceGreetingPayload({
              userName: state.settings.userName,
              messages: priorMessages,
              previousExchangeAt,
              memories: state.memories,
              events: state.events,
              weather: state.weather,
              newsCache: state.news,
              newsEnabled: state.settings.newsEnabled !== false,
              newsCategories: getEnabledNewsCategories(),
              memoryUsage: state.memoryUsage,
              memoryCapsules: state.memoryCapsules,
              useMemoryCapsules: USE_MEMORY_CAPSULES,
              paulineLife: state.paulineLife,
              now: new Date(exchangeNow),
              lifeAlreadySynced: true,
              compactVoiceContext: state.settings.compactVoiceContext !== false,
            })
          : buildPaulinePrompt(
              'Ton compagnon vient de lancer un appel vocal. Décroche spontanément en commençant par « Allô ? ».',
              {
                messages: priorMessages,
                previousExchangeAt,
                nowMs: exchangeNow,
              }
            );

      const globalStartPerfMs = getHighResNowMs();
      const globalDeadlinePerfMs = globalStartPerfMs + GEMINI_GLOBAL_TIMEOUT_MS;

      const waitGreetingRetryDelay = (waitMs) =>
        new Promise((resolve, reject) => {
          if (isStale()) {
            reject(createTurnAbortError());
            return;
          }
          if (getHighResNowMs() >= globalDeadlinePerfMs) {
            const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
            timeoutErr.isTimeout = true;
            reject(timeoutErr);
            return;
          }
          let timerId = null;
          let settled = false;
          const onAbort = () => {
            if (settled) return;
            settled = true;
            if (timerId !== null) {
              clearTimeout(timerId);
              timerId = null;
            }
            reject(createTurnAbortError());
          };
          if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
          }
          timerId = setTimeout(() => {
            if (settled) return;
            settled = true;
            timerId = null;
            if (signal) {
              signal.removeEventListener('abort', onAbort);
            }
            if (isStale()) {
              reject(createTurnAbortError());
              return;
            }
            if (getHighResNowMs() >= globalDeadlinePerfMs) {
              const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
              timeoutErr.isTimeout = true;
              reject(timeoutErr);
              return;
            }
            resolve();
          }, waitMs);
        });

      const classifyGreetingRestFailure = (err) => {
        const httpStatus = err && typeof err.httpStatus === 'number' ? err.httpStatus : null;
        const apiStatus = err && typeof err.apiStatus === 'string' ? err.apiStatus : null;
        const apiCode = err ? err.apiCode : null;
        const finishReason = err && typeof err.finishReason === 'string' ? err.finishReason : null;
        const errorCode = err && typeof err.errorCode === 'string' ? err.errorCode : null;
        const safetyBlocked = Boolean(err && err.safetyMeta && err.safetyMeta.safetyBlocked);
        const code =
          errorCode ||
          (httpStatus !== null
            ? 'HTTP_' + httpStatus
            : finishReason
              ? finishReason === 'SAFETY'
                ? 'GEMINI_BLOCKED'
                : 'GEMINI_FINISH_REASON'
              : 'NETWORK_ERROR');
        const meta = {
          httpStatus,
          apiStatus,
          apiCode,
          retryDelayMs: err && typeof err.retryDelayMs === 'number' ? err.retryDelayMs : null,
          isDailyQuota: Boolean(err && err.isDailyQuota),
        };
        const isDefinitive =
          errorCode === 'GEMINI_BLOCKED' ||
          errorCode === 'GEMINI_FINISH_REASON' ||
          errorCode === 'MISSING_FINISH_REASON' ||
          errorCode === 'INVALID_JSON' ||
          errorCode === 'EMPTY_REPLY' ||
          safetyBlocked ||
          Boolean(finishReason && finishReason !== 'STOP') ||
          httpStatus === 400 ||
          httpStatus === 401 ||
          httpStatus === 403 ||
          httpStatus === 404 ||
          httpStatus === 405 ||
          httpStatus === 501 ||
          apiStatus === 'INVALID_ARGUMENT' ||
          apiStatus === 'UNAUTHENTICATED' ||
          apiStatus === 'PERMISSION_DENIED' ||
          apiStatus === 'NOT_FOUND';
        return { code, err, meta, isDefinitive };
      };

      const evaluateGreetingRetryDecision = (failure) => {
        if (!failure || failure.isDefinitive) {
          return { shouldRetry: false, waitMs: null };
        }
        const nowMs = getHighResNowMs();
        const globalRemainingMs = globalDeadlinePerfMs - nowMs;
        if (globalRemainingMs <= 0) {
          return { shouldRetry: false, waitMs: null };
        }
        const meta = failure.meta || {};
        const httpStatus = meta.httpStatus;
        const apiStatus = meta.apiStatus;
        const apiCode = meta.apiCode;

        if (httpStatus === 429 || apiCode === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
          if (meta.isDailyQuota) {
            return { shouldRetry: false, waitMs: null };
          }
          const hintMs =
            typeof meta.retryDelayMs === 'number' && Number.isFinite(meta.retryDelayMs)
              ? meta.retryDelayMs
              : null;
          if (
            hintMs !== null &&
            hintMs >= 1 &&
            hintMs <= GEMINI_RETRY_429_MAX_DELAY_MS &&
            hintMs < globalRemainingMs
          ) {
            return { shouldRetry: true, waitMs: hintMs };
          }
          return { shouldRetry: false, waitMs: null };
        }

        const is503 = httpStatus === 503 || apiCode === 503 || apiStatus === 'UNAVAILABLE';
        const is500 = httpStatus === 500 || apiCode === 500 || apiStatus === 'INTERNAL';
        const isNetworkError =
          failure.code === 'NETWORK_ERROR' &&
          httpStatus === null &&
          !apiStatus &&
          (apiCode === undefined || apiCode === null);

        if (is503 || is500 || isNetworkError) {
          const jitter = Math.floor(Math.random() * (GEMINI_RETRY_MAX_JITTER_MS + 1));
          const hintMs = typeof meta.retryDelayMs === 'number' && Number.isFinite(meta.retryDelayMs) ? Math.min(meta.retryDelayMs, GEMINI_RETRY_429_MAX_DELAY_MS) : null;
          const waitMs = Math.max(GEMINI_RETRY_BASE_DELAY_MS + jitter, hintMs || 0);
          if (waitMs >= globalRemainingMs) {
            return { shouldRetry: false, waitMs: null };
          }
          return { shouldRetry: true, waitMs };
        }
        return { shouldRetry: false, waitMs: null };
      };

      let attemptsUsed = 0;
      let attempt1Failure = null;
      let rawReply = null;

      while (attemptsUsed < GEMINI_MAX_ATTEMPTS) {
        if (isStale()) {
          throw createTurnAbortError();
        }
        const remainingMs = Math.round(globalDeadlinePerfMs - getHighResNowMs());
        if (remainingMs <= 0) {
          const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
          timeoutErr.isTimeout = true;
          throw timeoutErr;
        }
        attemptsUsed += 1;
        let attemptMeta = null;
        try {
          const candidateRaw = await callGemini(greetingPayload, window.PaulineContext ? 'chat' : false, {
            signal,
            timeoutMs: Math.min(GEMINI_GLOBAL_TIMEOUT_MS, remainingMs),
            ignoreThoughtParts: true,
            onMeta: (m) => {
              attemptMeta = m;
            },
          });
          if (isStale()) {
            throw createTurnAbortError();
          }
          if (
            attemptMeta &&
            ((attemptMeta.safetyMeta && attemptMeta.safetyMeta.safetyBlocked) ||
              (attemptMeta.finishReason && attemptMeta.finishReason !== 'STOP'))
          ) {
            const reasonLabel = attemptMeta.finishReason || 'SAFETY';
            const finishErr = new Error(
              "Pauline n'a pas pu répondre sur cette formulation précise (" +
                reasonLabel +
                '). Reformule plus doucement.'
            );
            finishErr.errorCode =
              reasonLabel === 'SAFETY' || (attemptMeta.safetyMeta && attemptMeta.safetyMeta.safetyBlocked)
                ? 'GEMINI_BLOCKED'
                : 'GEMINI_FINISH_REASON';
            finishErr.finishReason = attemptMeta.finishReason || reasonLabel;
            finishErr.safetyMeta = attemptMeta.safetyMeta || null;
            finishErr.httpStatus = attemptMeta.httpStatus || 200;
            throw finishErr;
          }
          const trimmedRaw = String(candidateRaw || '').trim();
          if (!trimmedRaw) {
            const emptyErr = new Error("Pauline n'a pas pu décrocher pour le moment.");
            emptyErr.errorCode = 'EMPTY_REPLY';
            emptyErr.httpStatus = (attemptMeta && attemptMeta.httpStatus) || 200;
            throw emptyErr;
          }
          if (trimmedRaw.startsWith('{') || trimmedRaw.startsWith('[')) {
            let parsedGreetingObj = null;
            try {
              parsedGreetingObj = JSON.parse(trimmedRaw);
            } catch {
              parsedGreetingObj = null;
            }
            const hasValidField = Boolean(
              parsedGreetingObj &&
                typeof parsedGreetingObj === 'object' &&
                !Array.isArray(parsedGreetingObj) &&
                ((typeof parsedGreetingObj.reply === 'string' && parsedGreetingObj.reply.trim()) ||
                  (typeof parsedGreetingObj.text === 'string' && parsedGreetingObj.text.trim()) ||
                  (typeof parsedGreetingObj.message === 'string' && parsedGreetingObj.message.trim()) ||
                  (typeof parsedGreetingObj.reponse === 'string' && parsedGreetingObj.reponse.trim()))
            );
            if (!hasValidField) {
              const jsonErr = new Error('Réponse Gemini greeting JSON invalide ou incomplète.');
              jsonErr.errorCode = 'INVALID_JSON';
              jsonErr.httpStatus = (attemptMeta && attemptMeta.httpStatus) || 200;
              throw jsonErr;
            }
          }
          rawReply = candidateRaw;
          break;
        } catch (err) {
          if (isStale() || (err && err.name === 'AbortError')) {
            throw createTurnAbortError();
          }
          if ((err && err.isTimeout) || getHighResNowMs() >= globalDeadlinePerfMs) {
            if (err && err.isTimeout) {
              throw err;
            }
            const timeoutErr = new Error('La réponse de Pauline a expiré (délai réseau dépassé).');
            timeoutErr.isTimeout = true;
            throw timeoutErr;
          }
          const failure = classifyGreetingRestFailure(err);
          if (attemptsUsed < GEMINI_MAX_ATTEMPTS) {
            const decision = evaluateGreetingRetryDecision(failure);
            if (decision.shouldRetry) {
              attempt1Failure = failure;
              await waitGreetingRetryDelay(decision.waitMs);
              if (isStale()) {
                throw createTurnAbortError();
              }
              continue;
            }
            throw err;
          }
          throw buildGeminiExhaustedUserError(failure, attempt1Failure);
        }
      }
      if (isStale()) {
        throw createTurnAbortError();
      }

      const parsedReply = window.PaulineContext
        ? window.PaulineContext.parsePaulineChatResponse(rawReply)
        : { reply: String(rawReply || '').trim(), emotion: 'neutre' };

      const withAllo =
        window.PaulineContext && typeof window.PaulineContext.ensureAlloGreetingPrefix === 'function'
          ? window.PaulineContext.ensureAlloGreetingPrefix(parsedReply.reply)
          : /^\s*all[oô]+(?:$|[?!.,;:\s—–-])/i.test(parsedReply.reply || '')
            ? String(parsedReply.reply || '').trim()
            : 'Allô ? ' + String(parsedReply.reply || '').trim();

      if (!withAllo) {
        throw new Error("Pauline n'a pas pu décrocher pour le moment.");
      }

      return {
        reply: withAllo,
        emotion: parsedReply.emotion || 'neutre',
      };
    } finally {
      if (turnId === state.activeTurnId) {
        state.isSending = false;
        updateSendButtonState();
        updateStatusLine();
      }
    }
  }

  function commitVoiceCallGreeting(greetingResult) {
    if (!greetingResult || !greetingResult.reply) return;
    const replyNow = Date.now();
    const botMsg = {
      id: createId(),
      sender: 'pauline',
      text: String(greetingResult.reply).trim(),
      emotion: greetingResult.emotion || 'neutre',
      channel: 'voice',
      isVoiceGreeting: true,
      ...buildMsgTimestampFields(replyNow),
    };
    state.messages.push(botMsg);
    saveJson(STORAGE_KEYS.messages, state.messages);
    renderMessages();
    updateStatusLine();
  }

  async function sendMessage(rawText) {
    const cleanText = (rawText || '').trim();
    if (!cleanText || state.isSending) return;

    if (state.isListening) {
      stopListening();
    }
    unlockAudioForSpeech();
    stopSpeaking();
    hideError();

    if (!navigator.onLine) {
      showError('Tu es hors ligne : reconnecte-toi pour envoyer un message à Pauline.');
      return;
    }

    syncPaulineLifeAndNotify({ skipFlushPending: true });
    const avail = getEffectiveAvailability();

    if (avail.state === 'sleeping') {
      showError(
        'Mode sommeil (00 h 00 – 05 h 00) : le téléphone de Pauline est éteint. Elle ne reçoit pas les messages ni les appels avant son réveil à 5 h.'
      );
      return;
    }

    if (avail.state === 'unavailable' || !avail.canSms) {
      const queuedNow = Date.now();
      const userMsg = {
        id: createId(),
        sender: 'user',
        text: cleanText,
        channel: 'sms',
        ...buildMsgTimestampFields(queuedNow),
      };
      state.messages.push(userMsg);
      saveJson(STORAGE_KEYS.messages, state.messages);
      state.lastExchangeAt = queuedNow;
      saveJson(STORAGE_KEYS.lastExchangeAt, queuedNow);
      if (window.PaulineLife && typeof window.PaulineLife.queuePendingUserMessage === 'function') {
        window.PaulineLife.queuePendingUserMessage(state.paulineLife, cleanText, queuedNow, avail.reason);
        saveJson(STORAGE_KEYS.life, state.paulineLife);
      }
      els.chatInput.value = '';
      resizeChatInput();
      updateSendButtonState();
      renderMessages();
      updateLifeAvailabilityUI();
      updateStatusLine();
      return;
    }

    if (!state.settings.apiKey || !state.settings.apiKey.trim()) {
      openSettingsDialog();
      showError('Renseigne ta clé API Gemini dans Paramètres pour discuter avec Pauline.');
      return;
    }

    els.chatInput.value = '';
    resizeChatInput();

    const pendingBeforeSend =
      state.paulineLife && Array.isArray(state.paulineLife.pendingMessages)
        ? state.paulineLife.pendingMessages.slice()
        : [];

    try {
      const result = await processConversationTurn(cleanText, { voiceMode: false });
      if (pendingBeforeSend.length > 0 && state.paulineLife) {
        const flushedIds = new Set(pendingBeforeSend.map((d) => d.id));
        if (window.PaulineLife && typeof window.PaulineLife.consumePendingUserMessages === 'function') {
          window.PaulineLife.consumePendingUserMessages(state.paulineLife, flushedIds);
        } else {
          state.paulineLife.pendingMessages = state.paulineLife.pendingMessages.filter(
            (pm) => !flushedIds.has(pm.id)
          );
        }
        saveJson(STORAGE_KEYS.life, state.paulineLife);
        updateLifeAvailabilityUI();
      }
      speakText(result.reply, { emotion: result.emotion });
    } catch (err) {
      showError(
        err && err.name === 'AbortError'
          ? 'Pauline met un peu trop de temps à répondre. Réessaie dans un instant.'
          : (err && err.message) || 'Erreur lors de la réponse de Pauline.'
      );
    }
  }

  function reloadAppStateFromStorage(options = {}) {
    const fromRestore = Boolean(options && options.fromRestore);
    const loadedMessages = loadJson(STORAGE_KEYS.messages, []);
    state.messages = Array.isArray(loadedMessages) ? loadedMessages : [];

    const loadedMemories = loadJson(STORAGE_KEYS.memories, []);
    state.memories = Array.isArray(loadedMemories) ? loadedMemories : [];
    refreshMemoryCapsulesCacheFromStorage();

    try {
      const loadedEvents = loadJson(STORAGE_KEYS.events, []);
      if (
        window.PaulineContext &&
        typeof window.PaulineContext.sanitizePersistedEvents === 'function'
      ) {
        state.events = window.PaulineContext.sanitizePersistedEvents(loadedEvents);
      } else {
        state.events = Array.isArray(loadedEvents) ? loadedEvents : [];
      }
    } catch {
      state.events = [];
    }

    state.weather = loadJson(STORAGE_KEYS.weather, null);
    state.news = window.PaulineNews ? window.PaulineNews.sanitizeCache(loadJson(STORAGE_KEYS.news, null), Date.now()) : state.news;

    const loadedUsage = loadJson(STORAGE_KEYS.memoryUsage, {});
    state.memoryUsage =
      loadedUsage && typeof loadedUsage === 'object' && !Array.isArray(loadedUsage)
        ? loadedUsage
        : {};

    state.lastExchangeAt = loadJson(STORAGE_KEYS.lastExchangeAt, null);

    try {
      const loadedLife = loadJson(STORAGE_KEYS.life, null);
      if (
        window.PaulineLife &&
        typeof window.PaulineLife.sanitizePersistedLifeState === 'function'
      ) {
        state.paulineLife = window.PaulineLife.sanitizePersistedLifeState(loadedLife);
      } else {
        state.paulineLife = loadedLife && typeof loadedLife === 'object' ? loadedLife : null;
      }
    } catch {
      state.paulineLife =
        window.PaulineLife && typeof window.PaulineLife.createEmptyLifeState === 'function'
          ? window.PaulineLife.createEmptyLifeState(Date.now())
          : null;
    }

    const loadedSettings = loadJson(STORAGE_KEYS.settings, {});
    state.settings =
      loadedSettings && typeof loadedSettings === 'object' && !Array.isArray(loadedSettings)
        ? { ...DEFAULT_SETTINGS, ...loadedSettings }
        : { ...DEFAULT_SETTINGS };

    state.lastStorageError = null;
    hideMemoriesStorageWarning();
    hideError();

    migrateSettings({ skipPersist: fromRestore });
    normalizeStoredMessages({ skipPersist: fromRestore });

    if (els.prenomInput) els.prenomInput.value = state.settings.userName || '';
    if (els.geminiKeyInput) els.geminiKeyInput.value = state.settings.apiKey || '';
    if (els.modelSelect) {
      els.modelSelect.value =
        !state.settings.model || OBSOLETE_MODELS.has(state.settings.model)
          ? 'gemini-3.5-flash-lite'
          : state.settings.model;
    }

    updateApiKeyBanner();
    updateVoiceButtonUI();
    updatePiperUI();
    updateNotificationSettingsUI();
    updateLifeAvailabilityUI();
    updateStatusLine();
    updateSendButtonState();
    renderMessages();
    renderMemories();
    void refreshPiperStoredStatus({ forceReload: true });
  }

  function exportBackupToFile() {
    if (!window.PaulineBackup) {
      const errMsg = 'Module de sauvegarde indisponible.';
      setBackupStatusHint(errMsg, 'error');
      return { ok: false, error: errMsg };
    }
    try {
      const nowMs = Date.now();
      const payload = window.PaulineBackup.buildBackupPayload({
        storage: localStorage,
        storageKeys: STORAGE_KEYS,
        appBuildId: APP_BUILD_ID,
        now: nowMs,
      });
      const jsonText = window.PaulineBackup.serializeBackupPayload(payload);
      const filename = window.PaulineBackup.formatBackupFilename(nowMs);

      const canTriggerBrowserDownload =
        typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function' &&
        document &&
        typeof document.createElement === 'function';

      if (!canTriggerBrowserDownload) {
        const errMsg =
          'Le navigateur ne permet pas de lancer un téléchargement Blob local pour exporter le fichier.';
        setBackupStatusHint(errMsg, 'error');
        showError(errMsg);
        return { ok: false, error: errMsg };
      }

      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      if (document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(link);
      }
      if (typeof link.click !== 'function') {
        if (document.body && typeof document.body.removeChild === 'function' && link.parentNode === document.body) {
          document.body.removeChild(link);
        }
        if (typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(url);
        }
        const errMsg = 'Impossible de déclencher l’export du fichier dans ce navigateur.';
        setBackupStatusHint(errMsg, 'error');
        showError(errMsg);
        return { ok: false, error: errMsg };
      }
      link.click();
      if (document.body && typeof document.body.removeChild === 'function' && link.parentNode === document.body) {
        document.body.removeChild(link);
      }
      if (typeof URL.revokeObjectURL === 'function') {
        setTimeout(() => URL.revokeObjectURL(url), 15000);
      }

      const memCount = Array.isArray(payload.keys[STORAGE_KEYS.memories])
        ? payload.keys[STORAGE_KEYS.memories].length
        : 0;
      const msgCount = Array.isArray(payload.keys[STORAGE_KEYS.messages])
        ? payload.keys[STORAGE_KEYS.messages].length
        : 0;
      const corruptedList =
        payload.corruptedKeys && typeof payload.corruptedKeys === 'object'
          ? Object.keys(payload.corruptedKeys)
          : [];

      if (corruptedList.length > 0) {
        const warnMsg =
          'Sauvegarde préparée et export lancé (' +
          filename +
          ') — Attention : ' +
          corruptedList.length +
          ' clé(s) illisible(s) en JSON ont été conservées à l’état brut (' +
          corruptedList.join(', ') +
          '). Vérifie le dossier Téléchargements.';
        setBackupStatusHint(warnMsg, 'error');
        showError(warnMsg);
      } else {
        setBackupStatusHint(
          'Sauvegarde préparée et export lancé : ' +
            filename +
            ' (' +
            memCount +
            ' souvenir(s), ' +
            msgCount +
            ' message(s)). Vérifie tes Téléchargements pour confirmer l’enregistrement sur l’appareil.',
          'success'
        );
      }
      return {
        ok: true,
        filename,
        jsonText,
        payload,
        corruptedKeyNames: corruptedList,
      };
    } catch (err) {
      const errMsg =
        err && err.message ? err.message : 'Impossible de générer la sauvegarde JSON.';
      setBackupStatusHint(errMsg, 'error');
      showError(errMsg);
      return { ok: false, error: errMsg };
    }
  }

  function importBackupFromText(rawText, confirmFn) {
    if (!window.PaulineBackup) {
      const errMsg = 'Module de sauvegarde indisponible.';
      setBackupStatusHint(errMsg, 'error');
      return { ok: false, error: errMsg, cancelled: false, rolledBack: false };
    }

    const maxBytes = window.PaulineBackup.MAX_BACKUP_BYTES || 20 * 1024 * 1024;
    if (typeof rawText === 'string' && rawText.length > maxBytes) {
      const sizeErr =
        'Le fichier de sauvegarde dépasse la limite autorisée de 20 Mo et ne peut pas être importé.';
      setBackupStatusHint(sizeErr, 'error');
      showError(sizeErr);
      return { ok: false, error: sizeErr, cancelled: false, rolledBack: false };
    }

    const validation = window.PaulineBackup.validateBackupPayload(rawText, {
      storageKeys: STORAGE_KEYS,
    });
    if (!validation.ok) {
      setBackupStatusHint(validation.error, 'error');
      showError(validation.error);
      return { ok: false, error: validation.error, cancelled: false, rolledBack: false };
    }

    const s = validation.summary;
    const corruptedWarnLine =
      s.corruptedKeyCount > 0
        ? '\nAttention : ' +
          s.corruptedKeyCount +
          ' clé(s) corrompue(s) brute(s) (' +
          s.corruptedKeyNames.join(', ') +
          ') seront restaurées à l’identique.'
        : '';
    const confirmPrompt =
      'Restaurer la sauvegarde du ' +
      s.exportedAt.slice(0, 10) +
      ' ?\n\nContenu : ' +
      s.memoryCount +
      ' souvenir(s), ' +
      s.messageCount +
      ' message(s), ' +
      s.eventCount +
      ' projet(s).' +
      corruptedWarnLine +
      '\n\nCette restauration remplacera les données actuelles de Pauline couvertes par la sauvegarde.';

    const askConfirm = typeof confirmFn === 'function' ? confirmFn : (msg) => window.confirm(msg);
    if (!askConfirm(confirmPrompt)) {
      setBackupStatusHint('Restauration annulée : aucune donnée actuelle n’a été modifiée.', 'neutral');
      return { ok: false, cancelled: true, rolledBack: false };
    }

    const restoreRes = window.PaulineBackup.restoreBackupToStorage(localStorage, validation.data, {
      storageKeys: STORAGE_KEYS,
    });
    if (!restoreRes.ok) {
      setBackupStatusHint(restoreRes.error, 'error');
      showError(restoreRes.error);
      if (restoreRes.isQuotaError || (restoreRes.failedRollbackKeys && restoreRes.failedRollbackKeys.length > 0)) {
        showMemoriesStorageWarning(restoreRes.error);
      }
      return restoreRes;
    }

    stopSpeaking();
    try {
      reloadAppStateFromStorage({ fromRestore: true });
    } catch (reloadErr) {
      const reloadMsg =
        'Les données ont été écrites dans le stockage, mais le rechargement de l’interface a échoué (' +
        (reloadErr && reloadErr.message ? reloadErr.message : 'erreur interne') +
        '). Recharge la page avant de continuer.';
      setBackupStatusHint(reloadMsg, 'error');
      showError(reloadMsg);
      showMemoriesStorageWarning(reloadMsg);
      return {
        ok: false,
        cancelled: false,
        rolledBack: false,
        reloadFailed: true,
        error: reloadMsg,
        summary: s,
        restoreRes,
      };
    }

    if (s.corruptedKeyCount > 0) {
      const warnSuccess =
        'Restauration effectuée (' +
        s.memoryCount +
        ' souvenir(s), ' +
        s.messageCount +
        ' message(s)), avec ' +
        s.corruptedKeyCount +
        ' clé(s) brute(s) conservée(s) (' +
        s.corruptedKeyNames.join(', ') +
        ').';
      setBackupStatusHint(warnSuccess, 'error');
    } else {
      setBackupStatusHint(
        'Restauration complète effectuée : ' +
          s.memoryCount +
          ' souvenir(s) et ' +
          s.messageCount +
          ' message(s) rétablis.',
        'success'
      );
    }
    return { ok: true, cancelled: false, rolledBack: false, reloadFailed: false, summary: s, restoreRes };
  }

  function openSettingsDialog() {
    els.prenomInput.value = state.settings.userName || '';
    els.geminiKeyInput.value = state.settings.apiKey || '';
    els.modelSelect.value =
      !state.settings.model || OBSOLETE_MODELS.has(state.settings.model)
        ? 'gemini-3.5-flash-lite'
        : state.settings.model;
    if (els.capsuleCompilerToggle) {
      els.capsuleCompilerToggle.checked = state.settings.compactionEnabled !== false;
    }
    if (els.compactVoiceContextToggle) {
      els.compactVoiceContextToggle.checked = state.settings.compactVoiceContext !== false;
    }
    if (els.pronunciationFixesToggle) {
      els.pronunciationFixesToggle.checked = state.settings.pronunciationFixes !== false;
    }
    if (els.roundChatUiToggle) {
      els.roundChatUiToggle.checked = state.settings.roundChatUi !== false;
    }
    if (els.initiativeToggle) {
      els.initiativeToggle.checked = state.settings.initiativeEnabled !== false;
    }
    if (els.newsToggle) {
      els.newsToggle.checked = state.settings.newsEnabled !== false;
    }
    (els.newsCategoryToggles || []).forEach((box) => {
      const cats = state.settings.newsCategories || {};
      box.checked = cats[box.dataset.newsCategory] !== false;
    });
    if (els.initiativeLevelSelect) {
      els.initiativeLevelSelect.value = ['doux', 'normal', 'vif'].includes(state.settings.initiativeLevel)
        ? state.settings.initiativeLevel
        : 'doux';
    }
    if (els.initiativeSilenceRange) {
      const silenceSec = Math.max(20, Math.min(90, Math.round(Number(state.settings.initiativeSilenceSec) || 35)));
      els.initiativeSilenceRange.value = String(silenceSec);
      if (els.initiativeSilenceValue) els.initiativeSilenceValue.textContent = String(silenceSec);
    }
    if (state.lastStorageError && state.lastStorageError.isQuota) {
      setBackupStatusHint(
        'Stockage local saturé : exporte une sauvegarde JSON maintenant pour sécuriser tes données.',
        'error'
      );
    } else {
      setBackupStatusHint('', 'neutral');
    }
    updatePiperUI();
    updateNotificationSettingsUI();
    renderPiperDiagUI();
    refreshPiperStoredStatus();
    logAndRenderVoices();
    openModal(els.settingsModal);
  }

  function setupKeyboardViewportBehavior() {
    if (!window.visualViewport) return;
    let baselineHeight = window.visualViewport.height;

    window.visualViewport.addEventListener('resize', () => {
      const currentHeight = window.visualViewport.height;
      if (currentHeight > baselineHeight) {
        baselineHeight = currentHeight;
      }
      const keyboardOpen = baselineHeight - currentHeight > 120;
      const hideBottomNav = keyboardOpen && state.activeTab === 'chat';
      els.bottomNav.classList.toggle('hidden', hideBottomNav);
      if (state.activeTab === 'chat') {
        scrollChatToBottom();
      }
    });
  }

  function bindEvents() {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.deferredPrompt = event;
      updateInstallButtons();
    });

    window.addEventListener('appinstalled', () => {
      state.deferredPrompt = null;
      updateInstallButtons();
    });

    window.addEventListener('online', () => {
      updateConnectivityBanner();
      updateStatusLine();
      refreshWeatherIfNeeded();
      syncPaulineLifeAndNotify();
    });

    window.addEventListener('offline', () => {
      updateConnectivityBanner();
      updateStatusLine();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refreshWeatherIfNeeded();
        syncPaulineLifeAndNotify();
        if (state.audioCtx && state.audioCtx.state === 'suspended' && state.isSpeaking) {
          state.audioCtx.resume().catch(() => undefined);
        }
        void verifyPiperWorkerAliveAfterResume();
      }
    });

    if ('speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        logAndRenderVoices();
      });
    }

    els.refreshVoicesBtn.addEventListener('click', () => {
      logAndRenderVoices();
    });

    els.copyVoicesBtn.addEventListener('click', async () => {
      if (!('speechSynthesis' in window)) return;
      const voices = window.speechSynthesis.getVoices() || [];
      const text = voices.map((v, i) => (i + 1) + '. ' + v.name + ' (' + v.lang + ')').join('\n');
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        const oldLabel = els.copyVoicesBtn.textContent;
        els.copyVoicesBtn.textContent = 'Copié !';
        setTimeout(() => {
          els.copyVoicesBtn.textContent = oldLabel;
        }, 1500);
      } catch {
        window.prompt('Copie la liste des voix ci-dessous :', text);
      }
    });

    els.installBtn.addEventListener('click', handleInstallClick);
    els.installProfileBtn.addEventListener('click', handleInstallClick);
    els.headerAvatarBtn.addEventListener('click', () => switchTab('profile'));

    els.voiceEngineSelect.addEventListener('change', () => {
      const chosen = els.voiceEngineSelect.value;
      if (chosen === 'kitten') {
        state.settings.voiceEngine = 'kitten';
        state.settings.browserVoiceExplicit = false;
      } else if (chosen === 'piper' && state.piper.status === 'ready') {
        state.settings.voiceEngine = 'piper';
        state.settings.browserVoiceExplicit = false;
      } else {
        state.settings.voiceEngine = 'browser';
        if (state.piper.status === 'ready') {
          state.settings.browserVoiceExplicit = true;
        }
        els.voiceEngineSelect.value = 'browser';
      }
      saveJson(STORAGE_KEYS.settings, state.settings);
      stopSpeaking();
      if (state.settings.voiceEngine === 'kitten') {
        void ensureKittenWorkerReady().catch(() => undefined);
      }
      updateKittenUI();
    });

    if (els.piperVoiceSelect) {
      els.piperVoiceSelect.addEventListener('change', () => {
        const nextVoiceId = normalizePiperVoiceId(els.piperVoiceSelect.value);
        if (nextVoiceId === getActivePiperVoiceId()) return;
        state.settings.piperVoiceId = nextVoiceId;
        state.settings.piperNeedsVerification = false;
        saveJson(STORAGE_KEYS.settings, state.settings);
        state.piper.refreshSeq = (state.piper.refreshSeq || 0) + 1;
        state.piper.workerReady = false;
        state.piper.verified = false;
        state.piper.loadedVoiceId = null;
        state.piper.initPromise = null;
        state.piper.initVoiceId = null;
        state.piper.refreshPromise = null;
        state.piper.status = 'checking';
        stopSpeaking();
        void refreshPiperStoredStatus({ forceReload: true });
      });
    }

    if (els.piperSpeedRange) {
      const handlePiperSpeedInput = () => {
        const nextSpeed = normalizePiperSpeechSpeed(els.piperSpeedRange.value);
        state.settings.piperSpeechSpeed = nextSpeed;
        state.activeSpeedTest = false;
        saveJson(STORAGE_KEYS.settings, state.settings);
        if (els.piperSpeedValue) {
          els.piperSpeedValue.textContent = formatPiperSpeechSpeed(nextSpeed);
        }
        if (els.piperSpeedTestBtn) {
          els.piperSpeedTestBtn.textContent = 'Écouter un essai';
        }
      };
      els.piperSpeedRange.addEventListener('input', handlePiperSpeedInput);
      els.piperSpeedRange.addEventListener('change', handlePiperSpeedInput);
    }

    const resolveSettingsTestEngine = () => {
      const selectValue = els.voiceEngineSelect.value;
      if (selectValue === 'kitten') return 'kitten';
      return state.piper.status === 'ready'
        ? selectValue === 'piper'
          ? 'piper'
          : 'browser'
        : state.settings.voiceEngine === 'piper' ||
            (state.settings.piperReadyHint && !state.settings.browserVoiceExplicit)
          ? undefined
          : 'browser';
    };

    if (els.piperSpeedTestBtn) {
      els.piperSpeedTestBtn.addEventListener('click', () => {
        unlockAudioForSpeech();
        if (state.isSpeaking && state.activeSpeedTest) {
          stopSpeaking();
          return;
        }
        if (els.piperSpeedRange) {
          state.settings.piperSpeechSpeed = normalizePiperSpeechSpeed(els.piperSpeedRange.value);
          saveJson(STORAGE_KEYS.settings, state.settings);
          if (els.piperSpeedValue) {
            els.piperSpeedValue.textContent = formatPiperSpeechSpeed(state.settings.piperSpeechSpeed);
          }
        }
        const forceEngine =
          els.voiceEngineSelect.value === 'kitten'
            ? 'kitten'
            : state.piper.status === 'ready'
              ? 'piper'
              : resolveSettingsTestEngine();
        speakText(
          "Bonjour ! Avec ce réglage, tu peux écouter facilement ma vitesse de parole.",
          {
            ignoreVoiceToggle: true,
            forceEngine,
            isTest: true,
            isSpeedTest: true,
            testLabel: 'Essai vitesse ' + formatPiperSpeechSpeed(getActivePiperSpeechSpeed()),
            emotion: 'neutre',
          }
        );
      });
    }

    els.piperDownloadBtn.addEventListener('click', () => {
      stopSpeaking();
      unlockAudioForSpeech();
      downloadPiperModel();
    });

    els.piperTestBtn.addEventListener('click', () => {
      unlockAudioForSpeech();
      if (state.isSpeaking) {
        stopSpeaking();
        return;
      }
      const forceEngine = resolveSettingsTestEngine();
      speakText(
        "Coucou mon cœur ! Comment s'est passée ta journée ? Moi, j'avais trop hâte de te retrouver !",
        {
          ignoreVoiceToggle: true,
          forceEngine,
          isTest: true,
          emotion: 'joie',
        }
      );
    });

    if (els.piperAbTestBtn) {
      els.piperAbTestBtn.addEventListener('click', () => {
        unlockAudioForSpeech();
        if (state.isSpeaking) {
          stopSpeaking();
          return;
        }
        const phraseKey =
          (els.piperAbPhraseSelect && els.piperAbPhraseSelect.value) || 'short';
        const phraseSpec =
          PIPER_AB_TEST_PHRASES[phraseKey] || PIPER_AB_TEST_PHRASES.short;
        const forceEngine = resolveSettingsTestEngine();
        speakText(phraseSpec.text, {
          ignoreVoiceToggle: true,
          forceEngine,
          isTest: true,
          testLabel: phraseSpec.label,
          emotion: phraseSpec.emotion,
        });
      });
    }

    els.piperDeleteBtn.addEventListener('click', () => {
      deletePiperModel();
    });

    if (els.piperDiagCopyBtn) {
      els.piperDiagCopyBtn.addEventListener('click', async () => {
        const text = formatPiperDiagReport();
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          const oldLabel = els.piperDiagCopyBtn.textContent;
          els.piperDiagCopyBtn.textContent = 'Copié !';
          setTimeout(() => {
            els.piperDiagCopyBtn.textContent = oldLabel;
          }, 1500);
        } catch {
          window.prompt('Copie le diagnostic ci-dessous :', text);
        }
      });
    }

    if (els.piperDiagClearBtn) {
      els.piperDiagClearBtn.addEventListener('click', () => {
        state.piper.diagRuns = [];
        renderPiperDiagUI();
      });
    }

    els.voiceToggleBtn.addEventListener('click', () => {
      unlockAudioForSpeech();
      state.settings.voiceEnabled = !state.settings.voiceEnabled;
      saveJson(STORAGE_KEYS.settings, state.settings);
      updateVoiceButtonUI();
      if (!state.settings.voiceEnabled) {
        stopSpeaking();
      }
    });

    els.clearChatBtn.addEventListener('click', () => {
      if (state.messages.length === 0) return;
      if (window.confirm('Effacer les messages de la discussion ? Pauline gardera tous tes souvenirs.')) {
        stopSpeaking();
        state.messages = [];
        state.lastExchangeAt = null;
        saveJson(STORAGE_KEYS.messages, state.messages);
        saveJson(STORAGE_KEYS.lastExchangeAt, null);
        renderMessages();
      }
    });

    els.settingsBtn.addEventListener('click', openSettingsDialog);
    els.openSettingsFromBanner.addEventListener('click', openSettingsDialog);
    els.dismissErrorBtn.addEventListener('click', hideError);
    els.dismissMemoryNotice.addEventListener('click', () => {
      els.memoryNotice.classList.add('hidden');
    });

    els.navButtons.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    els.chatInput.addEventListener('input', () => {
      if (state.isSpeaking) {
        stopSpeaking();
      }
      resizeChatInput();
      updateSendButtonState();
    });

    els.chatInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendMessage(els.chatInput.value);
      }
    });

    els.chatForm.addEventListener('submit', (event) => {
      event.preventDefault();
      sendMessage(els.chatInput.value);
    });

    els.micBtn.addEventListener('click', () => {
      unlockAudioForSpeech();
      if (state.isListening) {
        stopListening();
      } else {
        startListening();
      }
    });

    if (els.voiceModeBtn) {
      els.voiceModeBtn.addEventListener(
        'click',
        (event) => {
          syncPaulineLifeAndNotify({ skipFlushPending: true });
          const avail = getEffectiveAvailability();
          if (!avail.canCall) {
            event.preventDefault();
            event.stopImmediatePropagation();
            showError(getCallBlockedMessage(avail));
          }
        },
        true
      );
    }

    if (els.notifEnableBtn) {
      els.notifEnableBtn.addEventListener('click', () => {
        void requestOrToggleNotifications();
      });
    }

    if (els.notifTestBtn) {
      els.notifTestBtn.addEventListener('click', () => {
        if (!state.paulineLife || !state.paulineLife.notifications) return;
        const wasEnabled = state.paulineLife.notifications.enabled;
        state.paulineLife.notifications.enabled = true;
        const key = 'manual-test-' + Date.now();
        void dispatchAvailabilityNotification({
          key,
          title: window.PaulineLife ? window.PaulineLife.AVAILABILITY_NOTIFICATION_TITLE : 'Pauline',
          body: window.PaulineLife
            ? window.PaulineLife.AVAILABILITY_NOTIFICATION_BODY
            : "Pauline est de nouveau disponible ❤️ Tu peux l'appeler si tu le souhaites.",
        }).finally(() => {
          state.paulineLife.notifications.enabled = wasEnabled;
          saveJson(STORAGE_KEYS.life, state.paulineLife);
        });
      });
    }

    if (els.lifeUnlockBtn) {
      els.lifeUnlockBtn.addEventListener('click', unlockManualAvailabilityFallback);
    }

    if (els.lifeResetAvailabilityBtn) {
      els.lifeResetAvailabilityBtn.addEventListener('click', () => {
        unlockManualAvailabilityFallback();
        closeModal(els.settingsModal);
      });
    }

    els.addMemoryBtn.addEventListener('click', () => openMemoryDialog(null));

    els.settingsForm.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target && event.target.tagName === 'SELECT') {
        event.preventDefault();
      }
    });

    if (els.initiativeSilenceRange) {
      els.initiativeSilenceRange.addEventListener('input', () => {
        if (els.initiativeSilenceValue) {
          els.initiativeSilenceValue.textContent = String(els.initiativeSilenceRange.value);
        }
      });
    }
    els.settingsForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const prevEngine = state.settings.voiceEngine;
      const prevVoiceId = getActivePiperVoiceId();
      const prevSettings = { ...state.settings };
      const nextSettings = { ...state.settings };

      nextSettings.userName = els.prenomInput.value.trim();
      nextSettings.apiKey = els.geminiKeyInput.value.trim();
      nextSettings.model = els.modelSelect.value;
      nextSettings.compactionEnabled = els.capsuleCompilerToggle ? els.capsuleCompilerToggle.checked : true;
      nextSettings.compactVoiceContext = els.compactVoiceContextToggle ? els.compactVoiceContextToggle.checked : true;
      nextSettings.pronunciationFixes = els.pronunciationFixesToggle ? els.pronunciationFixesToggle.checked : true;
      nextSettings.roundChatUi = els.roundChatUiToggle ? els.roundChatUiToggle.checked : true;
      nextSettings.initiativeEnabled = els.initiativeToggle ? els.initiativeToggle.checked : true;
      nextSettings.newsEnabled = els.newsToggle ? els.newsToggle.checked : true;
      nextSettings.newsCategories = { ...(state.settings.newsCategories || {}) };
      (els.newsCategoryToggles || []).forEach((box) => {
        nextSettings.newsCategories[box.dataset.newsCategory] = box.checked;
      });
      nextSettings.initiativeLevel =
        els.initiativeLevelSelect && ['doux', 'normal', 'vif'].includes(els.initiativeLevelSelect.value)
          ? els.initiativeLevelSelect.value
          : 'doux';
      nextSettings.initiativeSilenceSec = els.initiativeSilenceRange
        ? Math.max(20, Math.min(90, Math.round(Number(els.initiativeSilenceRange.value) || 35)))
        : 35;
      if (els.piperVoiceSelect) {
        const selectedVoiceId = normalizePiperVoiceId(els.piperVoiceSelect.value);
        if (selectedVoiceId !== prevVoiceId) {
          nextSettings.piperVoiceId = selectedVoiceId;
          nextSettings.piperNeedsVerification = false;
        }
      }
      if (els.piperSpeedRange) {
        nextSettings.piperSpeechSpeed = normalizePiperSpeechSpeed(els.piperSpeedRange.value);
      }
      if (els.voiceEngineSelect.value === 'kitten') {
        nextSettings.voiceEngine = 'kitten';
        nextSettings.browserVoiceExplicit = false;
      } else if (state.piper.status === 'ready') {
        if (els.voiceEngineSelect.value === 'piper') {
          nextSettings.voiceEngine = 'piper';
          nextSettings.browserVoiceExplicit = false;
        } else {
          nextSettings.voiceEngine = 'browser';
          nextSettings.browserVoiceExplicit = true;
        }
      }

      const savedSettingsOk = saveJson(STORAGE_KEYS.settings, nextSettings);
      if (!savedSettingsOk) {
        state.settings = prevSettings;
        setBackupStatusHint(
          'Impossible d’enregistrer les paramètres sur cet appareil (stockage saturé ou bloqué). Exporte une sauvegarde JSON avant de réessayer.',
          'error'
        );
        return;
      }

      state.settings = nextSettings;
      applyRoundChatUi();
      renderMessages();
      if (state.settings.compactionEnabled !== false) scheduleCapsuleCompiler();
      else if (capsuleCompiler) capsuleCompiler.stop();
      if (state.settings.voiceEngine !== prevEngine || state.settings.piperVoiceId !== prevVoiceId) {
        stopSpeaking();
      }
      if (state.settings.voiceEngine === 'kitten' && prevEngine !== 'kitten') {
        void ensureKittenWorkerReady().catch(() => undefined);
      }
      if (state.settings.piperVoiceId !== prevVoiceId) {
        state.piper.refreshSeq = (state.piper.refreshSeq || 0) + 1;
        state.piper.workerReady = false;
        state.piper.verified = false;
        state.piper.loadedVoiceId = null;
        state.piper.initPromise = null;
        state.piper.initVoiceId = null;
        state.piper.refreshPromise = null;
        state.piper.status = 'checking';
        void refreshPiperStoredStatus({ forceReload: true });
      }
      updateApiKeyBanner();
      updatePiperUI();
      syncPaulineLifeAndNotify({ suppressNotification: true });
      closeModal(els.settingsModal);
    });

    els.memoryForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const title = els.memoryTitleInput.value.trim();
      const detail = els.memoryDetailInput.value.trim();
      if (!title || !detail) return;

      setMemoryFormError('');
      let nextMemories;
      if (state.editingMemoryId) {
        nextMemories = state.memories.map((item) =>
          item.id === state.editingMemoryId ? { ...item, title, detail } : item
        );
      } else {
        nextMemories = [
          {
            id: createId(),
            title,
            detail,
            source: 'manual',
            createdAt: Date.now(),
          },
          ...state.memories,
        ];
      }

      const savedMemoriesOk = saveJson(STORAGE_KEYS.memories, nextMemories);
      if (!savedMemoriesOk) {
        setMemoryFormError(
          'Impossible d’enregistrer ce souvenir sur cet appareil (stockage saturé ou bloqué). Tes saisies restent conservées ici ; exporte une sauvegarde dans Paramètres avant de réessayer.'
        );
        return;
      }

      const wasEditingMemoryId = state.editingMemoryId;
      state.memories = nextMemories;
      if (wasEditingMemoryId) {
        invalidateMemoryCapsulesOnMemoryChange(wasEditingMemoryId, 'edited');
      }
      renderMemories();
      closeModal(els.memoryModal);
    });

    if (els.backupExportBtn) {
      els.backupExportBtn.addEventListener('click', () => {
        exportBackupToFile();
      });
    }

    if (els.backupImportBtn && els.backupImportFile) {
      els.backupImportBtn.addEventListener('click', () => {
        els.backupImportFile.value = '';
        els.backupImportFile.click();
      });

      els.backupImportFile.addEventListener('change', async (event) => {
        const files = event && event.target && event.target.files ? event.target.files : null;
        const file = files && files[0] ? files[0] : null;
        if (!file) return;
        const maxBytes =
          window.PaulineBackup && window.PaulineBackup.MAX_BACKUP_BYTES
            ? window.PaulineBackup.MAX_BACKUP_BYTES
            : 20 * 1024 * 1024;
        if (typeof file.size === 'number' && file.size > maxBytes) {
          const sizeErr =
            'Le fichier sélectionné dépasse la limite de 20 Mo (' +
            (file.size / (1024 * 1024)).toFixed(1) +
            ' Mo) et ne peut pas être importé.';
          setBackupStatusHint(sizeErr, 'error');
          showError(sizeErr);
          els.backupImportFile.value = '';
          return;
        }
        try {
          const text =
            typeof file.text === 'function'
              ? await file.text()
              : await new Promise((resolve, reject) => {
                  const reader = new FileReader();
                  reader.onload = () => resolve(String(reader.result || ''));
                  reader.onerror = () => reject(new Error('Impossible de lire le fichier sélectionné.'));
                  reader.readAsText(file);
                });
          importBackupFromText(text);
        } catch (err) {
          const errMsg = err && err.message ? err.message : 'Lecture du fichier impossible.';
          setBackupStatusHint(errMsg, 'error');
          showError(errMsg);
        } finally {
          els.backupImportFile.value = '';
        }
      });
    }

    if (els.memoriesOpenBackupBtn) {
      els.memoriesOpenBackupBtn.addEventListener('click', () => {
        openSettingsDialog();
      });
    }

    document.querySelectorAll('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.close);
        if (target) closeModal(target);
      });
    });

    setupKeyboardViewportBehavior();
  }

  function migrateSettings(options = {}) {
    let changed = false;
    if (!state.settings.model || OBSOLETE_MODELS.has(state.settings.model)) {
      state.settings.model = 'gemini-3.5-flash-lite';
      changed = true;
    }
    if (
      state.settings.voiceEngine !== 'piper' &&
      state.settings.voiceEngine !== 'browser' &&
      state.settings.voiceEngine !== 'kitten'
    ) {
      state.settings.voiceEngine = 'browser';
      changed = true;
    }
    const safePiperVoiceId = normalizePiperVoiceId(state.settings.piperVoiceId);
    if (state.settings.piperVoiceId !== safePiperVoiceId) {
      state.settings.piperVoiceId = safePiperVoiceId;
      changed = true;
    }
    const safePiperSpeed = normalizePiperSpeechSpeed(state.settings.piperSpeechSpeed);
    if (state.settings.piperSpeechSpeed !== safePiperSpeed) {
      state.settings.piperSpeechSpeed = safePiperSpeed;
      changed = true;
    }
    if (typeof state.settings.browserVoiceExplicit !== 'boolean') {
      state.settings.browserVoiceExplicit = false;
      changed = true;
    }
    if (typeof state.settings.piperNeedsVerification !== 'boolean') {
      state.settings.piperNeedsVerification = false;
      changed = true;
    }
    if (typeof state.settings.compactionEnabled !== 'boolean') {
      state.settings.compactionEnabled = true;
      changed = true;
    }
    if (typeof state.settings.compactVoiceContext !== 'boolean') {
      state.settings.compactVoiceContext = true;
      changed = true;
    }
    // Migration unique : l'ancien défaut false n'était pas un choix utilisateur
    // (aucun interrupteur n'existait). On active le compilateur demandé, puis
    // le nouvel interrupteur des Paramètres fait foi.
    if (state.settings.capsuleCompilerV1Enabled !== true) {
      state.settings.capsuleCompilerV1Enabled = true;
      state.settings.compactionEnabled = true;
      changed = true;
    }
    if (changed && (!options || options.skipPersist !== true)) {
      saveJson(STORAGE_KEYS.settings, state.settings, { silent: true });
    }
  }

  function init() {
    const safeRun = (label, fn) => {
      try {
        fn();
      } catch (err) {
        console.warn('Initialisation partielle (' + label + ') :', err);
      }
    };

    safeRun('migrateSettings', () => migrateSettings());
    safeRun('normalizeStoredMessages', () => normalizeStoredMessages());
    safeRun('refreshMemoryCapsulesCache', () => refreshMemoryCapsulesCacheFromStorage());
    safeRun('scheduleCapsuleCompiler', () => scheduleCapsuleCompiler());
    safeRun('ui', () => {
      updateInstallButtons();
      updateConnectivityBanner();
      updateApiKeyBanner();
      updateVoiceButtonUI();
      updateMicButtonUI();
      updateStatusLine();
      updateSendButtonState();
    });
    safeRun('applyRoundChatUi', () => applyRoundChatUi());
    safeRun('renderMessages', () => renderMessages());
    safeRun('renderMemories', () => renderMemories());
    safeRun('voices', () => {
      logAndRenderVoices();
      updatePiperUI();
      updateNotificationSettingsUI();
    });
    safeRun('voiceDelayDiag', () => {
      ensureVoiceDelayDiagUI();
      renderVoiceDelayDiagUI();
    });
    safeRun('refreshPiperStoredStatus', () => refreshPiperStoredStatus());
    safeRun('refreshWeatherIfNeeded', () => refreshWeatherIfNeeded());
    safeRun('refreshNewsInBackground', () => refreshNewsInBackground());
    safeRun('syncPaulineLifeAndNotify', () =>
      syncPaulineLifeAndNotify({ suppressNotification: false })
    );
    setInterval(() => {
      try {
        refreshWeatherIfNeeded();
        refreshNewsInBackground();
      } catch {
        // ignore timer failure
      }
    }, 60 * 60 * 1000);
    setInterval(() => {
      try {
        syncPaulineLifeAndNotify();
      } catch {
        // ignore timer failure
      }
    }, 30 * 1000);
    safeRun('refreshInitiativeDerivedThreads', () => refreshInitiativeDerivedThreads());
    setInterval(() => {
      try {
        checkVoiceInitiative();
      } catch {
        // Une initiative ne doit jamais casser l'appel.
      }
    }, 1000);
    bindEvents();
    if (window.PaulineVoiceMode && typeof window.PaulineVoiceMode.init === 'function') {
      window.PaulineVoiceMode.init({
        isOnline: () => navigator.onLine,
        hasApiKey: () => Boolean(state.settings.apiKey && state.settings.apiKey.trim()),
        isTurnBusy: () => state.isSending,
        notifyVoiceBlockedWhileSending: () => {
          showError(VOICE_BLOCKED_WHILE_SMS_MSG);
        },
        openSettings: () => openSettingsDialog(),
        unlockAudio: () => unlockAudioForSpeech(),
        getCurrentEmotion: () =>
          window.PaulineContext && typeof window.PaulineContext.getLastPaulineEmotion === 'function'
            ? window.PaulineContext.getLastPaulineEmotion(state.messages)
            : 'neutre',
        getEmotionPhoto: (emotion) =>
          window.PaulineContext && typeof window.PaulineContext.getPaulineEmotionPhoto === 'function'
            ? window.PaulineContext.getPaulineEmotionPhoto(emotion)
            : 'assets/emotions/neutre.jpg',
        sendVoiceTurn: (cleanText, opts) => {
          const voiceDelayT2aPerfMs = getHighResNowMs();
          const voiceDelaySttSnap = snapshotAndResetVoiceDelayCapture();
          return processConversationTurn(cleanText, {
            ...opts,
            voiceMode: true,
            voiceDelayT2aPerfMs,
            voiceDelaySttSnap,
          });
        },
        ensureVoiceReady: (opts) => ensureVoiceAudioReady(opts),
        fetchVoiceGreeting: (opts) => fetchVoiceCallGreeting(opts),
        sendVoiceInitiative: (decision, opts) => fetchVoiceInitiative(decision, opts),
        onVoiceActivity: () => {
          state.initiativeNextForActivityMs = 0;
        },
        commitVoiceGreeting: (greeting) => commitVoiceCallGreeting(greeting),
        speakReply: (replyText, opts) => {
          const activeTrace =
            state.activeVoiceDelayTurnId === state.activeTurnId
              ? getActiveVoiceDelayTrace(state.activeVoiceDelayTurnId)
              : null;
          const voiceTrace =
            activeTrace && activeTrace.status === 'in_progress' && activeTrace.speechRunId === null
              ? activeTrace
              : null;
          return speakText(replyText, { ...(opts || {}), ignoreVoiceToggle: true, voiceTrace });
        },
        stopSpeaking: () => {
          stopSpeaking();
          flushDeferredChatRenderAfterVoiceCall();
        },
        isSpeaking: () => state.isSpeaking,
        stopDictation: () => {
          if (state.isListening) {
            stopListening();
          }
        },
        isAudioAnalyserActive: () =>
          Boolean(state.voiceAnalyser && (state.piperAudioActive || state.kittenAudioActive)),
        getVoiceEnergyLevel: () => getVoiceAudioEnergyLevel(),
        getVoiceVisemeState: () => getVoiceVisemeState(),
        getSpeechRecognitionCtor: () => getInstrumentedSpeechRecognitionCtor(),
        registerVoiceTelemetryProvider: (providerFn) => {
          state.voiceTelemetryProvider = typeof providerFn === 'function' ? providerFn : null;
        },
        onVoiceRecognitionResultOutcome: (outcome) => {
          state.voicePendingResultOutcome = outcome || null;
        },
        onVoiceSilenceTimerScheduled: (info) => {
          const cap = state.voiceDelayCapture;
          if (!cap || !info) return;
          cap.scheduledSilenceDelayMs =
            typeof info.delayMs === 'number' ? info.delayMs : null;
          cap.scheduledResolvedIsFinal =
            typeof info.resolvedFinalStatus === 'boolean' ? info.resolvedFinalStatus : null;
          cap.scheduledSilenceCategory =
            typeof info.category === 'string' ? info.category : null;
          cap.scheduledSilenceRecId =
            typeof info.recId === 'number' ? info.recId : cap.activeRecId;
          cap.scheduledSilenceReason =
            typeof info.reason === 'string' ? info.reason : null;
          cap.scheduledSilencePerfMs = getHighResNowMs();
          if (typeof info.voiceBuildId === 'string' && info.voiceBuildId) {
            cap.voiceBuildId = info.voiceBuildId;
          }
        },
        onVoiceSilenceTimerCancelled: () => {
          const cap = state.voiceDelayCapture;
          if (!cap) return;
          cap.scheduledSilenceDelayMs = null;
          cap.scheduledResolvedIsFinal = null;
          cap.scheduledSilenceCategory = null;
          cap.scheduledSilenceRecId = null;
          cap.scheduledSilencePerfMs = null;
          cap.scheduledSilenceReason = null;
        },
        onVoiceRecognitionReset: () => {
          resetVoiceDelayCapture();
        },
      });
    }
  }

  init();
})();
