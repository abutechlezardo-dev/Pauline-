(() => {
  'use strict';

  const STORAGE_KEY = 'pauline_pwa_life_v1';
  const AVAILABILITY_NOTIFICATION_TITLE = 'Pauline';
  const AVAILABILITY_NOTIFICATION_BODY =
    "Pauline est de nouveau disponible ❤️ Tu peux l'appeler si tu le souhaites.";

  const DEFAULT_MANUAL_BUSY_MINUTES = 60;
  const DEFAULT_MANUAL_UNAVAILABLE_MINUTES = 90;
  const MAX_DATE_MS = 8640000000000000;
  const MAX_EXPLICIT_OVERRIDE_MINUTES = 720;

  const VALID_AVAILABILITY_STATES = new Set([
    'available',
    'busy',
    'unavailable',
    'sleeping',
  ]);

  const VALID_MISSION_STATUSES = new Set([
    'proposed',
    'accepted',
    'in_service',
    'completed',
    'declined',
    'cancelled',
  ]);

  const VALID_SLOTS = new Set(['lunch', 'dinner', 'custom']);

  const MISSION_SLOT_DEFAULTS = {
    lunch: { startTime: '11:00', endTime: '15:00', label: 'service du midi' },
    dinner: { startTime: '18:00', endTime: '22:00', label: 'service du soir' },
    custom: { startTime: '11:00', endTime: '15:00', label: 'service' },
  };

  const VENUE_CATALOG = [
    { key: 'cantine', label: 'Cantine scolaire', patterns: [/\bcantine(?:\s+scolaire|\s+maternelle|\s+elementaire)?\b/i, /\becole\b/i] },
    { key: 'flunch', label: 'Flunch', patterns: [/\bflunch\b/i] },
    { key: 'casino', label: 'Cafétéria Casino', patterns: [/\bcasino\b/i] },
    { key: 'crescendo', label: 'Crescendo', patterns: [/\bcrescendo\b/i] },
    { key: 'cafeteria', label: 'Cafétéria', patterns: [/\bcafeteria\b/i] },
    { key: 'cafe_bar', label: 'Café / Bar', patterns: [/\bcafe\b|\bbar\b|\bbrasserie\b/i] },
    { key: 'boulangerie', label: 'Boulangerie', patterns: [/\bboulangerie\b/i] },
    { key: 'restaurant', label: 'Restaurant traditionnel', patterns: [/\brestaurant\b|\bresto\b/i] },
  ];

  function getContextHelper() {
    if (typeof window !== 'undefined' && window.PaulineContext) {
      return window.PaulineContext;
    }
    return null;
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s:/-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeTimeHHMM(rawTime) {
    const ctx = getContextHelper();
    if (ctx && typeof ctx.normalizeTimeHHMM === 'function') {
      // Fall through if context doesn't expose normalizeTimeHHMM
    }
    const str = String(rawTime || '').trim();
    const match = str.match(/^(\d{1,2})\s*[:hH]\s*(\d{2})?$/);
    if (!match) return '';
    const hh = Number(match[1]);
    const mm = match[2] !== undefined ? Number(match[2]) : 0;
    if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      return '';
    }
    return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  function isSafeEpochMs(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return false;
    }
    if (typeof value === 'object') return false;
    const n = Number(value);
    return Number.isFinite(n) && n > 0 && n <= MAX_DATE_MS;
  }

  function toSafeDate(input) {
    if (input instanceof Date) {
      const ms = input.getTime();
      return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? input : new Date(Date.now());
    }
    if (input && typeof input === 'object' && isSafeEpochMs(input.nowMs)) {
      return new Date(Number(input.nowMs));
    }
    if (isSafeEpochMs(input)) {
      return new Date(Number(input));
    }
    if (typeof input === 'string' && input.trim()) {
      const parsed = Date.parse(input.trim());
      if (Number.isFinite(parsed) && Math.abs(parsed) <= MAX_DATE_MS) {
        return new Date(parsed);
      }
    }
    return new Date(Date.now());
  }

  function getParisParts(nowInput) {
    const safeDate = toSafeDate(nowInput);
    const ctx = getContextHelper();
    if (ctx && typeof ctx.getParisParts === 'function') {
      return ctx.getParisParts(safeDate);
    }
    const date = safeDate;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      hourCycle: 'h23',
    }).formatToParts(date);

    const getNum = (type, fallback) => {
      const found = parts.find((p) => p.type === type);
      const n = Number(found && found.value);
      return Number.isFinite(n) ? n : fallback;
    };

    const year = getNum('year', date.getUTCFullYear());
    const month = getNum('month', date.getUTCMonth() + 1);
    const day = getNum('day', date.getUTCDate());
    const hour = getNum('hour', 0) % 24;
    const minute = getNum('minute', 0);
    const second = getNum('second', 0);
    const pad2 = (n) => String(n).padStart(2, '0');
    const isoDate = year + '-' + pad2(month) + '-' + pad2(day);
    const timeStr = pad2(hour) + ':' + pad2(minute);
    const weekday = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      timeZone: 'Europe/Paris',
    }).format(date);

    return { year, month, day, hour, minute, second, isoDate, timeStr, weekday };
  }

  function getParisUtcOffsetMinutes(dateInput) {
    const date = toSafeDate(dateInput);
    const p = getParisParts(date);
    const parisAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const epochSecMs = Math.floor(date.getTime() / 1000) * 1000;
    return Math.round((parisAsUtcMs - epochSecMs) / 60000);
  }

  function parisDateTimeToEpochMs(isoDate, hhmm) {
    const ctx = getContextHelper();
    if (ctx && typeof ctx.parisDateTimeToEpochMs === 'function') {
      return ctx.parisDateTimeToEpochMs(isoDate, hhmm);
    }
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate).trim())) return null;
    const cleanTime = normalizeTimeHHMM(hhmm);
    if (!cleanTime) return null;
    const [y, m, d] = String(isoDate).trim().split('-').map(Number);
    const [hh, mm] = cleanTime.split(':').map(Number);
    if (!Number.isFinite(y) || y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
      return null;
    }
    const wallUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
    if (!Number.isFinite(wallUtcMs) || Math.abs(wallUtcMs) > MAX_DATE_MS) return null;
    const offset1 = getParisUtcOffsetMinutes(new Date(wallUtcMs - 60 * 60000));
    const ts1 = wallUtcMs - offset1 * 60000;
    const offset2 = getParisUtcOffsetMinutes(new Date(ts1));
    const result = wallUtcMs - offset2 * 60000;
    return Number.isFinite(result) && Math.abs(result) <= MAX_DATE_MS ? result : null;
  }

  function resolveNowMs(nowInput) {
    if (nowInput instanceof Date) {
      const ms = nowInput.getTime();
      return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : Date.now();
    }
    if (nowInput && typeof nowInput === 'object' && isSafeEpochMs(nowInput.nowMs)) {
      return Number(nowInput.nowMs);
    }
    if (isSafeEpochMs(nowInput)) {
      return Number(nowInput);
    }
    if (typeof nowInput === 'string' && nowInput.trim()) {
      const parsed = Date.parse(nowInput.trim());
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= MAX_DATE_MS) {
        return parsed;
      }
    }
    return Date.now();
  }

  /**
   * Plage sommeil stricte : 00:00 (inclus) à 05:00 (exclus) heure Europe/Paris.
   */
  function isSleepWindow(nowInput) {
    const p = getParisParts(resolveNowMs(nowInput));
    return p.hour >= 0 && p.hour < 5;
  }

  function isBedtimeOnlyReason(reasonStr) {
    const norm = normalizeText(reasonStr);
    if (!norm) return false;
    return /\b(?:me\s+coucher|vais\s+(?:me\s+)?coucher|aller\s+(?:au\s+lit|dormir)|vais\s+dormir|je\s+(?:file\s+|vais\s+)?dorm(?:s|ir)|au\s+lit|dodo|bonne\s+nuit|m\s*endors|faire\s+dodo|me\s+repose(?:r)?\s+(?:pour\s+la\s+nuit|ce\s+soir)|extinction\s+des\s+feux|mode\s+avion(?:\s+pour\s+(?:la\s+nuit|dormir))?|telephone\s+(?:eteint|coupe|en\s+mode\s+avion)|(?:eteint?|coupe|pose)\s+(?:mon|le|son)\s+telephone\s+pour\s+(?:la\s+nuit|dormir))\b/i.test(
      norm
    );
  }

  function computeNextParisMidnightMs(refMs) {
    const p = getParisParts(refMs);
    const nextUtc = new Date(Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 0));
    const pad2 = (n) => String(n).padStart(2, '0');
    const nextIso =
      nextUtc.getUTCFullYear() +
      '-' +
      pad2(nextUtc.getUTCMonth() + 1) +
      '-' +
      pad2(nextUtc.getUTCDate());
    return parisDateTimeToEpochMs(nextIso, '00:00');
  }

  function computeBoundedManualUntilMs(refMs, targetState) {
    const p = getParisParts(refMs);
    const fallbackMinutes =
      targetState === 'unavailable'
        ? DEFAULT_MANUAL_UNAVAILABLE_MINUTES
        : DEFAULT_MANUAL_BUSY_MINUTES;
    const rawEnd = refMs + fallbackMinutes * 60000;
    const capMs =
      p.hour < 5
        ? parisDateTimeToEpochMs(p.isoDate, '05:00')
        : computeNextParisMidnightMs(refMs);
    return capMs && capMs > refMs ? Math.min(rawEnd, capMs) : rawEnd;
  }

  function shouldPurgeAutoBoundedManual(manual, nowMs, savedDateIso) {
    if (!manual || typeof manual !== 'object') return true;
    const setAtMs = isSafeEpochMs(manual.setAtMs) ? Number(manual.setAtMs) : 0;
    const untilMs = isSafeEpochMs(manual.untilMs) ? Number(manual.untilMs) : null;
    const explicitUntil = manual.explicitUntil === true;

    if (isBedtimeOnlyReason(manual.reason)) {
      return true;
    }

    if (untilMs !== null && nowMs >= untilMs) {
      return true;
    }
    if (untilMs === null && !setAtMs) {
      return true;
    }

    const maxRemainingMs = MAX_EXPLICIT_OVERRIDE_MINUTES * 60000;
    const hasReasonableExplicitUntil =
      explicitUntil && untilMs !== null && untilMs - nowMs <= maxRemainingMs;

    if (hasReasonableExplicitUntil) {
      return false;
    }

    const pNow = getParisParts(nowMs);
    const setDateIso = setAtMs > 0 ? getParisParts(setAtMs).isoDate : savedDateIso || '';

    if (untilMs === null) return true;
    if (setDateIso && setDateIso !== pNow.isoDate) return true;
    if (pNow.hour >= 5 && setAtMs > 0 && getParisParts(setAtMs).hour < 5) {
      return true;
    }

    return false;
  }

  function inferVenueLabel(rawVenueOrText) {
    const norm = normalizeText(rawVenueOrText);
    for (let i = 0; i < VENUE_CATALOG.length; i += 1) {
      const entry = VENUE_CATALOG[i];
      if (entry.patterns.some((re) => re.test(norm))) {
        return { venue: entry.label, venueType: entry.key };
      }
    }
    const clean = String(rawVenueOrText || '').trim().slice(0, 80);
    return {
      venue: clean || 'Mission en restauration',
      venueType: 'autre',
    };
  }

  function sanitizeMission(raw, fallbackDateIso) {
    if (!raw || typeof raw !== 'object') return null;
    const slot = VALID_SLOTS.has(raw.slot) ? raw.slot : 'lunch';
    const defaults = MISSION_SLOT_DEFAULTS[slot] || MISSION_SLOT_DEFAULTS.lunch;
    const dateIso =
      raw.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.dateIso).trim())
        ? String(raw.dateIso).trim()
        : fallbackDateIso;
    const status = VALID_MISSION_STATUSES.has(raw.status) ? raw.status : 'proposed';
    const startTime = normalizeTimeHHMM(raw.startTime) || defaults.startTime;
    const endTime = normalizeTimeHHMM(raw.endTime) || defaults.endTime;
    const startMs = isSafeEpochMs(raw.startMs)
      ? Number(raw.startMs)
      : parisDateTimeToEpochMs(dateIso, startTime);
    const endMs = isSafeEpochMs(raw.endMs)
      ? Number(raw.endMs)
      : parisDateTimeToEpochMs(dateIso, endTime);

    const inferred = inferVenueLabel(raw.venue || '');
    return {
      id: String(raw.id || '').trim() || 'mission-' + dateIso + '-' + slot + '-' + Math.random().toString(16).slice(2, 6),
      dateIso,
      slot,
      venue: String(raw.venue || inferred.venue).trim().slice(0, 90),
      venueType: String(raw.venueType || inferred.venueType).trim().slice(0, 30),
      status,
      startTime,
      endTime,
      startMs,
      endMs,
      proposedAtMs: isSafeEpochMs(raw.proposedAtMs) ? Number(raw.proposedAtMs) : null,
      acceptedAtMs: isSafeEpochMs(raw.acceptedAtMs) ? Number(raw.acceptedAtMs) : null,
      confirmedStartedAtMs: isSafeEpochMs(raw.confirmedStartedAtMs) ? Number(raw.confirmedStartedAtMs) : null,
      confirmedEndedAtMs: isSafeEpochMs(raw.confirmedEndedAtMs) ? Number(raw.confirmedEndedAtMs) : null,
      canBriefSmsDuringService: raw.canBriefSmsDuringService !== false,
      notes: String(raw.notes || '').trim().slice(0, 220),
      updatedAtMs: isSafeEpochMs(raw.updatedAtMs) ? Number(raw.updatedAtMs) : Date.now(),
    };
  }

  function createEmptyLifeState(nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const sleeping = isSleepWindow(nowMs);
    const earlyMorningBusy = p.hour === 5 && p.minute < 30;
    return {
      version: 1,
      dateIso: p.isoDate,
      dayBrief: {
        dateIso: p.isoDate,
        chosenActivity: null,
        eveningMealDone: false,
        comfortableAtHome: false,
        fatigueLevel: 'normale',
        notes: '',
      },
      missions: [],
      manualAvailability: null,
      availability: {
        state: sleeping ? 'sleeping' : earlyMorningBusy ? 'busy' : 'available',
        canSms: !sleeping,
        canCall: !sleeping && !earlyMorningBusy,
        phaseId: sleeping ? 'sleeping' : earlyMorningBusy ? 'waking_up' : 'free_day',
        phaseLabel: sleeping
          ? 'Mode sommeil (00 h – 05 h)'
          : earlyMorningBusy
            ? 'Réveil, douche & préparation'
            : 'Disponible',
        reason: sleeping
          ? 'Le téléphone de Pauline est en mode sommeil jusqu’à 05 h 00.'
          : earlyMorningBusy
            ? 'Réveil matinal (salle de bain, douche, préparation) — petits SMS possibles, appel impossible avant 05 h 30.'
            : 'Disponible pour discuter ou s’appeler.',
        updatedAtMs: nowMs,
        lastNonSleepingState: earlyMorningBusy ? 'busy' : 'available',
        transitionId: '',
      },
      pendingMessages: [],
      notifications: {
        enabled: false,
        permission: 'default',
        lastNotifiedTransitionKey: '',
        lastNotifiedAtMs: 0,
        lastObservedState: null,
      },
    };
  }

  function sanitizePersistedLifeState(raw, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const base = createEmptyLifeState(nowMs);
    if (!raw || typeof raw !== 'object') {
      return base;
    }

    const currentDateIso = getParisParts(nowMs).isoDate;
    const savedDateIso =
      raw.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.dateIso))
        ? String(raw.dateIso)
        : currentDateIso;

    const rawMissions = Array.isArray(raw.missions) ? raw.missions : [];
    const missions = [];
    const seenIds = new Set();
    for (let i = 0; i < rawMissions.length; i += 1) {
      const m = sanitizeMission(rawMissions[i], savedDateIso);
      if (!m || seenIds.has(m.id)) continue;
      seenIds.add(m.id);
      missions.push(m);
    }

    const rawDayBrief = raw.dayBrief && typeof raw.dayBrief === 'object' ? raw.dayBrief : {};
    const dayBrief = {
      dateIso:
        rawDayBrief.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(String(rawDayBrief.dateIso))
          ? String(rawDayBrief.dateIso)
          : savedDateIso,
      chosenActivity:
        rawDayBrief.chosenActivity &&
        typeof rawDayBrief.chosenActivity === 'object' &&
        rawDayBrief.chosenActivity.label
          ? {
              id: String(rawDayBrief.chosenActivity.id || 'act-1').slice(0, 60),
              label: String(rawDayBrief.chosenActivity.label).trim().slice(0, 140),
              category: String(rawDayBrief.chosenActivity.category || 'indoor').slice(0, 30),
              status:
                rawDayBrief.chosenActivity.status === 'in_progress' ||
                rawDayBrief.chosenActivity.status === 'done'
                  ? rawDayBrief.chosenActivity.status
                  : 'planned',
              basedOnWeather: String(rawDayBrief.chosenActivity.basedOnWeather || '').slice(0, 120),
              startedAtMs: isSafeEpochMs(rawDayBrief.chosenActivity.startedAtMs)
                ? Number(rawDayBrief.chosenActivity.startedAtMs)
                : null,
              completedAtMs: isSafeEpochMs(rawDayBrief.chosenActivity.completedAtMs)
                ? Number(rawDayBrief.chosenActivity.completedAtMs)
                : null,
            }
          : null,
      eveningMealDone: Boolean(rawDayBrief.eveningMealDone),
      comfortableAtHome: Boolean(rawDayBrief.comfortableAtHome),
      fatigueLevel:
        rawDayBrief.fatigueLevel === 'fraiche' || rawDayBrief.fatigueLevel === 'fatiguee'
          ? rawDayBrief.fatigueLevel
          : 'normale',
      notes: String(rawDayBrief.notes || '').trim().slice(0, 260),
    };

    let manualAvailability = null;
    if (raw.manualAvailability && typeof raw.manualAvailability === 'object') {
      const mState = raw.manualAvailability.state;
      if (mState === 'busy' || mState === 'unavailable' || mState === 'available') {
        const rawUntilMs = isSafeEpochMs(raw.manualAvailability.untilMs)
          ? Number(raw.manualAvailability.untilMs)
          : null;
        const rawSetAtMs = isSafeEpochMs(raw.manualAvailability.setAtMs)
          ? Number(raw.manualAvailability.setAtMs)
          : 0;
        const explicitUntil = raw.manualAvailability.explicitUntil === true;
        const reason = String(raw.manualAvailability.reason || '').trim().slice(0, 180);

        let effectiveUntilMs = rawUntilMs;
        if (effectiveUntilMs === null && rawSetAtMs > 0) {
          effectiveUntilMs = computeBoundedManualUntilMs(rawSetAtMs, mState);
        }

        const candidate = {
          state: mState,
          canSms:
            typeof raw.manualAvailability.canSms === 'boolean'
              ? raw.manualAvailability.canSms
              : mState !== 'unavailable',
          canCall:
            typeof raw.manualAvailability.canCall === 'boolean'
              ? raw.manualAvailability.canCall
              : mState === 'available',
          reason,
          untilMs: effectiveUntilMs,
          explicitUntil,
          setAtMs: rawSetAtMs,
        };

        if (!shouldPurgeAutoBoundedManual(candidate, nowMs, savedDateIso)) {
          manualAvailability = candidate;
        }
      }
    }

    const rawPending = Array.isArray(raw.pendingMessages) ? raw.pendingMessages : [];
    const pendingMessages = rawPending
      .filter((pm) => pm && typeof pm === 'object' && String(pm.text || '').trim())
      .slice(-20)
      .map((pm, idx) => ({
        id: String(pm.id || 'pending-' + idx).slice(0, 80),
        text: String(pm.text).trim().slice(0, 2000),
        createdAtMs: isSafeEpochMs(pm.createdAtMs) ? Number(pm.createdAtMs) : nowMs,
        reason: String(pm.reason || 'unavailable').slice(0, 40),
      }));

    const rawNotif = raw.notifications && typeof raw.notifications === 'object' ? raw.notifications : {};
    const notifications = {
      enabled: Boolean(rawNotif.enabled),
      permission:
        rawNotif.permission === 'granted' || rawNotif.permission === 'denied'
          ? rawNotif.permission
          : 'default',
      lastNotifiedTransitionKey: String(rawNotif.lastNotifiedTransitionKey || '').slice(0, 160),
      lastNotifiedAtMs: isSafeEpochMs(rawNotif.lastNotifiedAtMs) ? Number(rawNotif.lastNotifiedAtMs) : 0,
      lastObservedState: VALID_AVAILABILITY_STATES.has(rawNotif.lastObservedState)
        ? rawNotif.lastObservedState
        : null,
    };

    const rawAvail = raw.availability && typeof raw.availability === 'object' ? raw.availability : {};
    const availability = {
      state: VALID_AVAILABILITY_STATES.has(rawAvail.state) ? rawAvail.state : base.availability.state,
      canSms: typeof rawAvail.canSms === 'boolean' ? rawAvail.canSms : base.availability.canSms,
      canCall: typeof rawAvail.canCall === 'boolean' ? rawAvail.canCall : base.availability.canCall,
      phaseId: String(rawAvail.phaseId || base.availability.phaseId).slice(0, 50),
      phaseLabel: String(rawAvail.phaseLabel || base.availability.phaseLabel).slice(0, 90),
      reason: String(rawAvail.reason || base.availability.reason).slice(0, 200),
      updatedAtMs: isSafeEpochMs(rawAvail.updatedAtMs) ? Number(rawAvail.updatedAtMs) : nowMs,
      lastNonSleepingState:
        rawAvail.lastNonSleepingState === 'busy' ||
        rawAvail.lastNonSleepingState === 'unavailable' ||
        rawAvail.lastNonSleepingState === 'available'
          ? rawAvail.lastNonSleepingState
          : 'available',
      transitionId: String(rawAvail.transitionId || '').slice(0, 160),
    };

    return {
      version: 1,
      dateIso: savedDateIso,
      dayBrief,
      missions: missions.slice(0, 40),
      manualAvailability,
      availability,
      pendingMessages,
      notifications,
    };
  }

  /**
   * Sélectionne une activité personnelle cohérente sur temps libre à partir UNIQUEMENT
   * de la météo réelle de Saint-Pierre-des-Corps (jamais de Bron / Lyon).
   */
  function selectCoherentDailyActivity(weather, lifeState, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const cityWeather =
      weather && (!weather.city || /saint-pierre-des-corps|tours/i.test(String(weather.city)))
        ? weather
        : null;
    const current = cityWeather && cityWeather.current ? cityWeather.current : null;
    const condNorm = normalizeText(current ? current.condition : '');
    const precip = current ? Math.max(Number(current.precipitationMm || 0), Number(current.rainMm || 0)) : 0;
    const temp = current && Number.isFinite(Number(current.temperature)) ? Number(current.temperature) : null;
    const wind = current && Number.isFinite(Number(current.windKmh)) ? Number(current.windKmh) : 0;

    const isRainOrStorm =
      precip > 0.1 || /\b(pluie|bruine|averse|orage|neige|grele)\b/.test(condNorm);
    const isColdOrWindy = (temp !== null && temp < 8) || wind >= 38;
    const isHeatwave = temp !== null && temp >= 31;

    const todayMissions = (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : []).filter(
      (m) => m.dateIso === p.isoDate
    );
    const hadCompletedServiceToday = todayMissions.some((m) => m.status === 'completed');
    const hasPendingEveningMission = todayMissions.some(
      (m) => m.slot === 'dinner' && (m.status === 'accepted' || m.status === 'in_service')
    );
    const fatigue = lifeState && lifeState.dayBrief ? lifeState.dayBrief.fatigueLevel : 'normale';

    let weatherTag = 'météo inconnue';
    if (current) {
      weatherTag = `${current.condition}, ${current.temperature} °C à Saint-Pierre-des-Corps`;
    }

    if (hadCompletedServiceToday && (hasPendingEveningMission || fatigue === 'fatiguee')) {
      return {
        id: 'act-rest-between-services',
        label: 'Repos tranquille à la maison entre les deux services (tisane, jambes allongées, un peu de lecture)',
        category: 'rest',
        status: 'planned',
        basedOnWeather: weatherTag,
        startedAtMs: null,
        completedAtMs: null,
      };
    }

    if (isRainOrStorm || isColdOrWindy) {
      return {
        id: 'act-cozy-indoor',
        label:
          'Rester au chaud chez elle (rangement doux, lecture ou film tranquille, préparation d’un bon petit plat)',
        category: 'indoor',
        status: 'planned',
        basedOnWeather: weatherTag,
        startedAtMs: null,
        completedAtMs: null,
      };
    }

    if (isHeatwave) {
      return {
        id: 'act-cool-errand',
        label: 'Courses au frais ou boutiques climatisées à Tours, puis moment au calme à l’ombre',
        category: 'shopping',
        status: 'planned',
        basedOnWeather: weatherTag,
        startedAtMs: null,
        completedAtMs: null,
      };
    }

    if (current && temp !== null) {
      return {
        id: 'act-walk-spdc',
        label:
          'Balade tranquille au grand air du côté de Saint-Pierre-des-Corps / bords de Loire ou passage en ville à Tours',
        category: 'outdoor',
        status: 'planned',
        basedOnWeather: weatherTag,
        startedAtMs: null,
        completedAtMs: null,
      };
    }

    return {
      id: 'act-home-errands',
      label: 'Petites courses de quartier, rangement tranquille et lecture à la maison',
      category: 'indoor',
      status: 'planned',
      basedOnWeather: weatherTag,
      startedAtMs: null,
      completedAtMs: null,
    };
  }

  /**
   * Avance uniquement les missions RÉELLEMENT ACCEPTÉES dont les horaires sont connus.
   * RÈGLE CRITIQUE : une mission 'proposed', 'declined' ou 'cancelled' ne démarre JAMAIS
   * automatiquement et ne bloque JAMAIS la disponibilité.
   */
  function syncMissionsWithClock(lifeState, nowMs) {
    const p = getParisParts(nowMs);
    let changed = false;
    let justCompletedMission = null;
    let justStartedMission = null;

    if (!Array.isArray(lifeState.missions)) {
      lifeState.missions = [];
      return { changed: false, justCompletedMission: null, justStartedMission: null };
    }

    for (let i = 0; i < lifeState.missions.length; i += 1) {
      const m = lifeState.missions[i];
      if (!m) continue;
      if (m.status === 'proposed' || m.status === 'declined' || m.status === 'cancelled') {
        continue;
      }

      const startMs = isSafeEpochMs(m.startMs)
        ? Number(m.startMs)
        : parisDateTimeToEpochMs(m.dateIso, m.startTime);
      const endMs = isSafeEpochMs(m.endMs)
        ? Number(m.endMs)
        : parisDateTimeToEpochMs(m.dateIso, m.endTime);

      if (m.status === 'accepted' && startMs && endMs) {
        if (nowMs >= endMs) {
          m.status = 'completed';
          m.confirmedEndedAtMs = m.confirmedEndedAtMs || endMs;
          m.updatedAtMs = nowMs;
          justCompletedMission = m;
          changed = true;
          if (m.slot === 'dinner' && m.dateIso === p.isoDate) {
            lifeState.dayBrief.eveningMealDone = true;
          }
        } else if (nowMs >= startMs) {
          m.status = 'in_service';
          m.confirmedStartedAtMs = m.confirmedStartedAtMs || startMs;
          m.updatedAtMs = nowMs;
          justStartedMission = m;
          changed = true;
        }
      } else if (
        m.status === 'in_service' &&
        ((endMs && nowMs >= endMs) || (!endMs && m.dateIso && m.dateIso < p.isoDate))
      ) {
        m.status = 'completed';
        m.confirmedEndedAtMs = m.confirmedEndedAtMs || endMs || nowMs;
        m.updatedAtMs = nowMs;
        justCompletedMission = m;
        changed = true;
        if (m.slot === 'dinner' && m.dateIso === p.isoDate) {
          lifeState.dayBrief.eveningMealDone = true;
        }
      }
    }

    // Après un service du soir terminé (~22:20+), Pauline est rentrée et déjà mise à l'aise
    if (
      p.hour >= 22 &&
      p.minute >= 20 &&
      lifeState.missions.some(
        (m) => m.dateIso === p.isoDate && m.slot === 'dinner' && m.status === 'completed'
      )
    ) {
      if (!lifeState.dayBrief.eveningMealDone || !lifeState.dayBrief.comfortableAtHome) {
        lifeState.dayBrief.eveningMealDone = true;
        lifeState.dayBrief.comfortableAtHome = true;
        changed = true;
      }
    }

    return { changed, justCompletedMission, justStartedMission };
  }

  function getRoutinePhaseInfo(p, lifeState) {
    if (p.hour >= 0 && p.hour < 5) {
      return {
        phaseId: 'sleeping',
        phaseLabel: 'Mode sommeil (00 h – 05 h)',
        defaultState: 'sleeping',
        canSms: false,
        canCall: false,
        reason: 'Téléphone éteint pendant la nuit (00 h 00 – 05 h 00).',
      };
    }

    if (p.hour === 5 && p.minute < 30) {
      return {
        phaseId: 'waking_up',
        phaseLabel: 'Réveil, douche & préparation',
        defaultState: 'busy',
        canSms: true,
        canCall: false,
        reason:
          'Réveil matinal (salle de bain, douche, préparation) — petits SMS possibles, appel impossible avant 05 h 30.',
      };
    }

    if ((p.hour === 5 && p.minute >= 30) || p.hour === 6 || (p.hour === 7 && p.minute < 30)) {
      return {
        phaseId: 'breakfast',
        phaseLabel: 'Café & petit-déjeuner',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: 'Réveillée, prend son café et son petit-déjeuner calmement.',
      };
    }

    if ((p.hour === 7 && p.minute >= 30) || (p.hour === 8 && p.minute < 30)) {
      return {
        phaseId: 'getting_ready',
        phaseLabel: 'Fin de préparation du matin',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: 'Termine sa tenue, son maquillage et s’organise pour la journée.',
      };
    }

    const dinnerCompletedToday = (lifeState.missions || []).some(
      (m) => m.dateIso === p.isoDate && m.slot === 'dinner' && m.status === 'completed'
    );

    if ((p.hour === 22 && p.minute >= 30) || p.hour === 23) {
      return {
        phaseId: 'evening_relax',
        phaseLabel: 'Détente du soir à la maison',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: dinnerCompletedToday
          ? 'Rentrée du service, en tenue confortable avec plaid/tisane/musique douce.'
          : 'Moment calme sur le canapé (plaid, tisane, lecture ou jazz doux).',
      };
    }

    if (p.hour >= 18) {
      return {
        phaseId: 'evening_home',
        phaseLabel: 'Soirée tranquille',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: dinnerCompletedToday
          ? 'Rentrée de son service du soir, se détend chez elle.'
          : 'Soirée calme à la maison (dîner, télé/film, lecture ou échanges).',
      };
    }

    return {
      phaseId: 'free_day',
      phaseLabel: 'Journée disponible',
      defaultState: 'available',
      canSms: true,
      canCall: true,
      reason: 'Disponible entre ses activités personnelles à Saint-Pierre-des-Corps / Tours.',
    };
  }

  /**
   * Calcule la disponibilité réelle de Pauline à l'instant `nowInput` et évalue
   * s'il y a une véritable transition méritant une notification Android.
   */
  function syncLifeState(lifeStateInput, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const p = getParisParts(nowMs);
    const lifeState = sanitizePersistedLifeState(lifeStateInput, nowMs);
    const prevObservedState = lifeState.notifications.lastObservedState;
    const prevAvailability = { ...lifeState.availability };

    // Nouveau jour Europe/Paris : rafraîchir le bilan du jour sans effacer les missions futures
    const prevSavedDateIso = lifeState.dateIso;
    if (lifeState.dateIso !== p.isoDate) {
      lifeState.dateIso = p.isoDate;
      lifeState.dayBrief = {
        dateIso: p.isoDate,
        chosenActivity: null,
        eveningMealDone: false,
        comfortableAtHome: false,
        fatigueLevel: 'normale',
        notes: '',
      };
      // Nettoie d'éventuelles vieilles missions de plus de 7 jours
      const cutoffMs = nowMs - 7 * 24 * 3600 * 1000;
      lifeState.missions = lifeState.missions.filter(
        (m) => (m.endMs || m.updatedAtMs || nowMs) >= cutoffMs
      );
    }

    // Expire ou purge toute indisponibilité manuelle périmée, sans échéance valide ou de la veille non planifiée
    let expiredManual = null;
    if (lifeState.manualAvailability) {
      if (shouldPurgeAutoBoundedManual(lifeState.manualAvailability, nowMs, prevSavedDateIso)) {
        expiredManual = { ...lifeState.manualAvailability };
        lifeState.manualAvailability = null;
      }
    }

    const missionSync = syncMissionsWithClock(lifeState, nowMs);

    // Activité personnelle cohérente basée uniquement sur la météo de Saint-Pierre-des-Corps
    if (
      !lifeState.dayBrief.chosenActivity ||
      (options.weather &&
        (!lifeState.dayBrief.chosenActivity.basedOnWeather ||
          lifeState.dayBrief.chosenActivity.basedOnWeather === 'météo inconnue'))
    ) {
      lifeState.dayBrief.chosenActivity = selectCoherentDailyActivity(options.weather, lifeState, nowMs);
    }

    const routine = getRoutinePhaseInfo(p, lifeState);
    const activeMission = lifeState.missions.find(
      (m) => m.status === 'in_service' && (m.dateIso === p.isoDate || !m.dateIso)
    );

    let nextState = routine.defaultState;
    let canSms = routine.canSms;
    let canCall = routine.canCall;
    let reason = routine.reason;
    let phaseId = routine.phaseId;
    let phaseLabel = routine.phaseLabel;
    let transitionSource = '';

    if (p.hour >= 0 && p.hour < 5) {
      // RÈGLE TECHNIQUE STRICTE 00:00 -> 05:00 : prime sur tout
      nextState = 'sleeping';
      canSms = false;
      canCall = false;
      phaseId = 'sleeping';
      phaseLabel = 'Mode sommeil (00 h – 05 h)';
      reason = 'Le téléphone de Pauline est éteint entre minuit et 05 h 00.';
    } else if (lifeState.manualAvailability && lifeState.manualAvailability.state === 'unavailable') {
      nextState = 'unavailable';
      canSms = false;
      canCall = false;
      phaseId = 'manual_unavailable';
      phaseLabel = 'Momentanément indisponible';
      reason = lifeState.manualAvailability.reason || 'Indisponible pour le moment (pas de téléphone).';
    } else if (lifeState.manualAvailability && lifeState.manualAvailability.state === 'busy') {
      nextState = 'busy';
      canSms = lifeState.manualAvailability.canSms !== false;
      canCall = false;
      phaseId = 'manual_busy';
      phaseLabel = 'Occupée';
      reason =
        lifeState.manualAvailability.reason ||
        'Occupée pour un moment : SMS brefs possibles, pas d’appel.';
    } else if (activeMission) {
      nextState = activeMission.canBriefSmsDuringService === false ? 'unavailable' : 'busy';
      canSms = activeMission.canBriefSmsDuringService !== false;
      canCall = false;
      phaseId = 'in_service';
      phaseLabel =
        'En service · ' + activeMission.venue + ' (' + activeMission.startTime + '–' + activeMission.endTime + ')';
      reason = canSms
        ? 'En plein service (' + activeMission.venue + ') : appel impossible, petits SMS possibles entre deux moments.'
        : 'En plein coup de feu (' + activeMission.venue + ') : indisponible pour répondre.';
    }

    if (missionSync.justCompletedMission) {
      transitionSource =
        p.isoDate + ':mission:' + missionSync.justCompletedMission.id + ':completed->' + nextState;
    } else if (expiredManual) {
      transitionSource =
        p.isoDate + ':manual:' + expiredManual.setAtMs + ':expired->' + nextState;
    } else if (prevAvailability.state !== nextState) {
      transitionSource =
        p.isoDate + ':phase:' + (prevAvailability.phaseId || 'prev') + '->' + phaseId + ':' + nextState;
    } else {
      transitionSource = prevAvailability.transitionId || '';
    }

    const lastNonSleepingState =
      nextState === 'sleeping'
        ? prevAvailability.state !== 'sleeping'
          ? prevAvailability.state
          : prevAvailability.lastNonSleepingState || 'available'
        : nextState;

    lifeState.availability = {
      state: nextState,
      canSms,
      canCall,
      phaseId,
      phaseLabel,
      reason,
      updatedAtMs: nowMs,
      lastNonSleepingState,
      transitionId: transitionSource,
    };

    // Évaluation stricte de déclenchement de notification
    // Conditions :
    // 1. Vraie transition depuis 'busy' ou 'unavailable' vers 'available'
    // 2. Jamais en phase sommeil, jamais si canCall === false, jamais si aucun état antérieur observé
    // 3. Jamais répété tant qu'elle reste disponible ni avec la même clé de transition
    const wasBusyOrUnavailable =
      prevObservedState === 'busy' || prevObservedState === 'unavailable';
    const isNowFullyAvailable = nextState === 'available' && canCall === true;
    const transitionKey = transitionSource || p.isoDate + ':available:' + phaseId;
    const isDuplicateNotification =
      Boolean(transitionKey) && lifeState.notifications.lastNotifiedTransitionKey === transitionKey;

    let shouldNotifyAvailable = false;
    if (wasBusyOrUnavailable && isNowFullyAvailable && !isDuplicateNotification) {
      shouldNotifyAvailable = true;
    }

    lifeState.notifications.lastObservedState = nextState;

    return {
      lifeState,
      changed:
        missionSync.changed ||
        prevAvailability.state !== nextState ||
        prevAvailability.canCall !== canCall ||
        prevAvailability.canSms !== canSms,
      previousState: prevObservedState,
      currentState: nextState,
      shouldNotifyAvailable,
      notificationPayload: shouldNotifyAvailable
        ? {
            key: transitionKey,
            title: AVAILABILITY_NOTIFICATION_TITLE,
            body: AVAILABILITY_NOTIFICATION_BODY,
          }
        : null,
    };
  }

  function markNotificationDelivered(lifeState, transitionKey, nowInput) {
    if (!lifeState || !lifeState.notifications) return lifeState;
    const nowMs = resolveNowMs(nowInput);
    lifeState.notifications.lastNotifiedTransitionKey = String(transitionKey || '');
    lifeState.notifications.lastNotifiedAtMs = nowMs;
    return lifeState;
  }

  function proposeOrUpdateMission(lifeState, missionSpec, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    if (!lifeState || typeof lifeState !== 'object') return null;
    if (!Array.isArray(lifeState.missions)) lifeState.missions = [];

    const slot = VALID_SLOTS.has(missionSpec.slot) ? missionSpec.slot : 'lunch';
    const dateIso =
      missionSpec.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(String(missionSpec.dateIso))
        ? String(missionSpec.dateIso)
        : p.isoDate;

    const existing = lifeState.missions.find(
      (m) =>
        (missionSpec.id && m.id === missionSpec.id) ||
        (m.dateIso === dateIso &&
          m.slot === slot &&
          m.status !== 'declined' &&
          m.status !== 'cancelled')
    );

    const defaults = MISSION_SLOT_DEFAULTS[slot] || MISSION_SLOT_DEFAULTS.lunch;
    const nextStatus = VALID_MISSION_STATUSES.has(missionSpec.status)
      ? missionSpec.status
      : existing
        ? existing.status
        : 'proposed';

    if (existing) {
      if (missionSpec.venue) {
        const inferred = inferVenueLabel(missionSpec.venue);
        existing.venue = missionSpec.venue.trim().slice(0, 90);
        existing.venueType = missionSpec.venueType || inferred.venueType;
      }
      if (missionSpec.startTime) {
        const st = normalizeTimeHHMM(missionSpec.startTime);
        if (st) {
          existing.startTime = st;
          existing.startMs = parisDateTimeToEpochMs(dateIso, st);
        }
      }
      if (missionSpec.endTime) {
        const et = normalizeTimeHHMM(missionSpec.endTime);
        if (et) {
          existing.endTime = et;
          existing.endMs = parisDateTimeToEpochMs(dateIso, et);
        }
      }
      if (typeof missionSpec.canBriefSmsDuringService === 'boolean') {
        existing.canBriefSmsDuringService = missionSpec.canBriefSmsDuringService;
      }
      if (missionSpec.notes) {
        existing.notes = String(missionSpec.notes).trim().slice(0, 220);
      }
      if (nextStatus === 'accepted' && !existing.acceptedAtMs) {
        existing.acceptedAtMs = nowMs;
      }
      if (nextStatus === 'in_service' && !existing.confirmedStartedAtMs) {
        existing.acceptedAtMs = existing.acceptedAtMs || nowMs;
        existing.confirmedStartedAtMs = nowMs;
      }
      if (nextStatus === 'completed' && !existing.confirmedEndedAtMs) {
        existing.confirmedEndedAtMs = nowMs;
      }
      existing.status = nextStatus;
      existing.updatedAtMs = nowMs;
      return existing;
    }

    const created = sanitizeMission(
      {
        id: missionSpec.id || 'mission-' + dateIso + '-' + slot + '-' + nowMs,
        dateIso,
        slot,
        venue: missionSpec.venue || 'Mission restauration',
        venueType: missionSpec.venueType,
        status: nextStatus,
        startTime: missionSpec.startTime || defaults.startTime,
        endTime: missionSpec.endTime || defaults.endTime,
        proposedAtMs: nowMs,
        acceptedAtMs: nextStatus === 'accepted' || nextStatus === 'in_service' ? nowMs : null,
        confirmedStartedAtMs: nextStatus === 'in_service' ? nowMs : null,
        confirmedEndedAtMs: nextStatus === 'completed' ? nowMs : null,
        canBriefSmsDuringService:
          typeof missionSpec.canBriefSmsDuringService === 'boolean'
            ? missionSpec.canBriefSmsDuringService
            : true,
        notes: missionSpec.notes || '',
        updatedAtMs: nowMs,
      },
      dateIso
    );
    lifeState.missions.unshift(created);
    return created;
  }

  function applyLifeExtractionUpdates(lifeUpdates, lifeState, nowInput) {
    if (!lifeUpdates || typeof lifeUpdates !== 'object' || !lifeState) {
      return false;
    }
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    let changed = false;

    const missionOps = Array.isArray(lifeUpdates.missions) ? lifeUpdates.missions : [];
    for (let i = 0; i < missionOps.length; i += 1) {
      const op = missionOps[i];
      if (!op || typeof op !== 'object') continue;
      const actionMap = {
        propose: 'proposed',
        proposed: 'proposed',
        accept: 'accepted',
        accepted: 'accepted',
        decline: 'declined',
        declined: 'declined',
        refuse: 'declined',
        start: 'in_service',
        in_service: 'in_service',
        complete: 'completed',
        completed: 'completed',
        cancel: 'cancelled',
        cancelled: 'cancelled',
      };
      const actionKey = String(op.action || op.status || '').toLowerCase().trim();
      const mappedStatus = actionMap[actionKey];
      if (!mappedStatus) continue;

      const slot = VALID_SLOTS.has(op.slot) ? op.slot : 'lunch';
      proposeOrUpdateMission(
        lifeState,
        {
          id: op.id,
          dateIso: op.dateIso || p.isoDate,
          slot,
          venue: op.venue,
          status: mappedStatus,
          startTime: op.startTime,
          endTime: op.endTime,
          canBriefSmsDuringService: op.canBriefSmsDuringService,
          notes: op.notes,
        },
        nowMs
      );
      changed = true;
    }

    if (lifeUpdates.availabilityOverride && typeof lifeUpdates.availabilityOverride === 'object') {
      const ov = lifeUpdates.availabilityOverride;
      const act = String(ov.action || '').toLowerCase().trim();
      if (act === 'clear' || act === 'set_available') {
        if (lifeState.manualAvailability !== null) {
          lifeState.manualAvailability = null;
          changed = true;
        }
      } else if (act === 'set_busy' || act === 'set_unavailable') {
        const reason = String(ov.reason || '').trim().slice(0, 180);
        // Une simple annonce de coucher / sommeil ne crée jamais de verrouillage manuel : la plage 00h–05h gère la nuit
        if (!isBedtimeOnlyReason(reason)) {
          const targetState = act === 'set_unavailable' ? 'unavailable' : 'busy';
          const durMin = Number(ov.durationMinutes);
          const rawUntilMs = Number(ov.untilMs);
          const maxUntilMs = nowMs + MAX_EXPLICIT_OVERRIDE_MINUTES * 60000;
          const hasValidExplicitUntilMs =
            isSafeEpochMs(rawUntilMs) && rawUntilMs > nowMs && rawUntilMs <= maxUntilMs;
          const hasValidExplicitDuration =
            Number.isFinite(durMin) && durMin > 0 && durMin <= MAX_EXPLICIT_OVERRIDE_MINUTES;
          const explicitUntil = hasValidExplicitUntilMs || hasValidExplicitDuration;
          const untilMs = hasValidExplicitUntilMs
            ? rawUntilMs
            : hasValidExplicitDuration
              ? nowMs + Math.round(durMin * 60000)
              : computeBoundedManualUntilMs(nowMs, targetState);

          lifeState.manualAvailability = {
            state: targetState,
            canSms: targetState !== 'unavailable',
            canCall: false,
            reason,
            untilMs,
            explicitUntil,
            setAtMs: nowMs,
          };
          changed = true;
        }
      }
    }

    if (lifeUpdates.dailyActivity && typeof lifeUpdates.dailyActivity === 'object') {
      const da = lifeUpdates.dailyActivity;
      if (da.label) {
        lifeState.dayBrief.chosenActivity = {
          id: 'act-chat-' + p.isoDate,
          label: String(da.label).trim().slice(0, 140),
          category: String(da.category || 'indoor').slice(0, 30),
          status:
            da.status === 'in_progress' || da.status === 'done' ? da.status : 'planned',
          basedOnWeather:
            (lifeState.dayBrief.chosenActivity &&
              lifeState.dayBrief.chosenActivity.basedOnWeather) ||
            'Saint-Pierre-des-Corps',
          startedAtMs: da.status === 'in_progress' ? nowMs : null,
          completedAtMs: da.status === 'done' ? nowMs : null,
        };
        changed = true;
      }
    }

    if (
      lifeUpdates.fatigueLevel === 'fraiche' ||
      lifeUpdates.fatigueLevel === 'normale' ||
      lifeUpdates.fatigueLevel === 'fatiguee'
    ) {
      if (lifeState.dayBrief.fatigueLevel !== lifeUpdates.fatigueLevel) {
        lifeState.dayBrief.fatigueLevel = lifeUpdates.fatigueLevel;
        changed = true;
      }
    }

    return changed;
  }

  function queuePendingUserMessage(lifeState, text, nowInput, reason) {
    const clean = String(text || '').trim();
    if (!clean || !lifeState) return null;
    if (!Array.isArray(lifeState.pendingMessages)) {
      lifeState.pendingMessages = [];
    }
    const nowMs = resolveNowMs(nowInput);
    const entry = {
      id: 'pm-' + nowMs + '-' + Math.random().toString(16).slice(2, 6),
      text: clean.slice(0, 2000),
      createdAtMs: nowMs,
      reason: String(reason || (lifeState.availability && lifeState.availability.state) || 'unavailable'),
    };
    lifeState.pendingMessages.push(entry);
    if (lifeState.pendingMessages.length > 20) {
      lifeState.pendingMessages = lifeState.pendingMessages.slice(-20);
    }
    return entry;
  }

  function consumePendingUserMessages(lifeState, onlyIds) {
    if (!lifeState || !Array.isArray(lifeState.pendingMessages) || lifeState.pendingMessages.length === 0) {
      return [];
    }
    if (onlyIds && (onlyIds instanceof Set || Array.isArray(onlyIds))) {
      const idSet = onlyIds instanceof Set ? onlyIds : new Set(onlyIds);
      const drained = [];
      const remaining = [];
      for (let i = 0; i < lifeState.pendingMessages.length; i += 1) {
        const item = lifeState.pendingMessages[i];
        if (item && idSet.has(item.id)) {
          drained.push(item);
        } else {
          remaining.push(item);
        }
      }
      lifeState.pendingMessages = remaining;
      return drained;
    }
    const drained = lifeState.pendingMessages.slice();
    lifeState.pendingMessages = [];
    return drained;
  }

  function formatLifeStateForPrompt(lifeStateInput, weather, nowInput, options = {}) {
    const isVoiceMode = Boolean(options && options.voiceMode);
    const synced = syncLifeState(lifeStateInput, { now: nowInput, weather });
    const life = synced.lifeState;
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const avail = life.availability;
    const todayMissions = (life.missions || []).filter((m) => m.dateIso === p.isoDate);

    const statusFr =
      avail.state === 'available'
        ? isVoiceMode
          ? 'DISPONIBLE (actuellement en appel vocal en direct avec ton compagnon)'
          : 'DISPONIBLE (SMS et appel vocal possibles)'
        : avail.state === 'busy'
          ? isVoiceMode
            ? 'OCCUPÉE (actuellement en appel vocal en direct malgré une activité en cours)'
            : 'OCCUPÉE (petits SMS possibles, APPEL IMPOSSIBLE pour l’instant)'
          : avail.state === 'unavailable'
            ? 'INDISPONIBLE (ne peut pas répondre ni prendre d’appel)'
            : 'EN SOMMEIL (00 h 00 – 05 h 00 · téléphone éteint)';

    const lines = [
      '=== ÉTAT RÉEL DE LA JOURNÉE DE PAULINE (SAINT-PIERRE-DES-CORPS) ===',
      '- Moment de vie actuel : ' + avail.phaseLabel,
      '- Disponibilité exacte : ' + statusFr,
      '- Motif réel : ' + avail.reason,
    ];

    if (isVoiceMode) {
      lines.push(
        '- Canal de communication en cours : APPEL VOCAL EN DIRECT (vous êtes déjà en communication téléphonique en ce moment même).'
      );
    } else {
      lines.push('- Appel possible maintenant : ' + (avail.canCall ? 'OUI' : 'NON'));
      lines.push('- SMS bref possible maintenant : ' + (avail.canSms ? 'OUI' : 'NON'));
    }

    if (avail.state === 'available') {
      if (isVoiceMode) {
        lines.push(
          '- Note appel en cours : Vous êtes DÉJÀ en communication vocale ensemble en ce moment même — ne propose JAMAIS de t’appeler, de passer en appel ou de discuter de vive voix plus tard.'
        );
      } else {
        lines.push(
          '- Note appel naturelle : Comme tu es réellement disponible, tu peux parfois proposer spontanément (si cela s’y prête, sans répétition mécanique) : « Mon cœur, je suis tranquille pour le moment, tu peux m’appeler si tu veux. »'
        );
      }
    } else if (avail.state === 'busy') {
      if (isVoiceMode) {
        lines.push(
          '- Consigne état OCCUPÉE : Tu es déjà en communication vocale malgré une activité en cours — reste naturelle au téléphone sans proposer de futur appel ni inventer une fin de service prématurée.'
        );
      } else {
        lines.push(
          '- Consigne état OCCUPÉE : Tu peux répondre brièvement par SMS si besoin (ex. « Mon cœur, je suis en plein service… »), mais NE DIS JAMAIS que tu es libre pour un appel maintenant et ne termine pas artificiellement ton service plus tôt sans raison réelle.'
        );
      }
    }

    if (todayMissions.length === 0) {
      lines.push(
        '- Missions intérim du jour : AUCUNE mission acceptée aujourd’hui (journée sans mission pour l’instant). Ne t’invente JAMAIS un service ou un restaurant fictif.'
      );
    } else {
      lines.push('- Missions intérim du jour (STRICT : ne confonds jamais « proposée » et « acceptée/en service ») :');
      todayMissions.forEach((m) => {
        const statusLabel =
          m.status === 'proposed'
            ? 'PROPOSÉE PAR L’AGENCE (NON ACCEPTÉE — TU NE TRAVAILLES PAS DESSUS TANT QUE NON ACCEPTÉE)'
            : m.status === 'accepted'
              ? 'ACCEPTÉE À VENIR'
              : m.status === 'in_service'
                ? 'EN SERVICE EN COURS'
                : m.status === 'completed'
                  ? 'SERVICE TERMINÉ'
                  : m.status === 'declined'
                    ? 'REFUSÉE'
                    : 'ANNULÉE';
        lines.push(
          '  • [' +
            statusLabel +
            '] ' +
            m.venue +
            ' (' +
            (m.slot === 'lunch' ? 'midi' : m.slot === 'dinner' ? 'soir' : 'créneau') +
            ' ' +
            m.startTime +
            '–' +
            m.endTime +
            ')'
        );
      });
    }

    if (life.dayBrief && life.dayBrief.chosenActivity) {
      lines.push(
        '- Activité personnelle cohérente du jour (fondée sur la météo réelle de Saint-Pierre-des-Corps : ' +
          (life.dayBrief.chosenActivity.basedOnWeather || 'non précisée') +
          ') : ' +
          life.dayBrief.chosenActivity.label +
          ' (statut : ' +
          life.dayBrief.chosenActivity.status +
          ')'
      );
    }

    if (life.dayBrief && life.dayBrief.eveningMealDone) {
      lines.push(
        '- Repas du soir : Déjà dîné sur place pendant le service — ne fais pas comme si elle devait encore dîner chez elle.'
      );
    }
    if (life.dayBrief && life.dayBrief.comfortableAtHome) {
      lines.push(
        '- Tenue du soir : Rentrée à la maison, déjà mise à l’aise (tenue confortable / pyjama / nuisette).'
      );
    }

    if (Array.isArray(life.pendingMessages) && life.pendingMessages.length > 0) {
      lines.push(
        '- Messages reçus pendant son indisponibilité à reprendre maintenant avec naturel :'
      );
      life.pendingMessages.forEach((pm) => {
        const safePmMs = isSafeEpochMs(pm && pm.createdAtMs) ? Number(pm.createdAtMs) : nowMs;
        const tp = getParisParts(safePmMs);
        lines.push('  • [' + tp.timeStr + '] « ' + pm.text + ' »');
      });
    }

    lines.push(
      '- SÉPARATION GÉOGRAPHIQUE STRICTE : Ta météo et tes activités se vivent à Saint-Pierre-des-Corps (près de Tours). Si ton compagnon évoque Bron (près de Lyon) ou sa propre météo, c’est SON lieu à lui — ne confonds jamais les deux villes ni les deux météos.'
    );
    lines.push(
      '- LIMITES DE PÉRIMÈTRE ACTUEL : Pas de sons d’ambiance audio imaginés ni de planification de week-end avec Noémie pour le moment.'
    );

    return lines.join('\n');
  }

  function clearManualAvailability(lifeStateInput, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const lifeState = sanitizePersistedLifeState(lifeStateInput, nowMs);
    const hadManual = Boolean(lifeState.manualAvailability);
    lifeState.manualAvailability = null;
    const synced = syncLifeState(lifeState, { now: nowMs });
    return {
      ...synced,
      clearedManual: hadManual,
    };
  }

  const exported = {
    STORAGE_KEY,
    AVAILABILITY_NOTIFICATION_TITLE,
    AVAILABILITY_NOTIFICATION_BODY,
    MISSION_SLOT_DEFAULTS,
    isSafeEpochMs,
    toSafeDate,
    isSleepWindow,
    inferVenueLabel,
    createEmptyLifeState,
    sanitizePersistedLifeState,
    selectCoherentDailyActivity,
    syncLifeState,
    clearManualAvailability,
    markNotificationDelivered,
    proposeOrUpdateMission,
    applyLifeExtractionUpdates,
    queuePendingUserMessage,
    consumePendingUserMessages,
    formatLifeStateForPrompt,
  };

  if (typeof window !== 'undefined') {
    window.PaulineLife = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})();
