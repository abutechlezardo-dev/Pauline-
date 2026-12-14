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
    'expired',
  ]);

  const VALID_SLOTS = new Set(['lunch', 'dinner', 'custom']);
  const VALID_LOG_KINDS = new Set([
    'mission',
    'agency',
    'outing',
    'social',
    'home',
    'errand',
    'impromptu',
  ]);
  const VALID_LOG_PERIODS = new Set(['matin', 'midi', 'apres_midi', 'soiree']);
  const VALID_LOG_STATUSES = new Set([
    'planned',
    'in_progress',
    'done',
    'declined',
    'cancelled',
    'expired',
    'changed',
  ]);
  const LOG_PERIOD_ORDER = {
    matin: 1,
    midi: 2,
    apres_midi: 3,
    soiree: 4,
  };
  const MAX_LIFE_LOG_ENTRIES = 240;
  const DEFAULT_AGENCY_NAME = 'Tours Intérim Restauration';
  const BACKUP_AGENCIES = [
    'Adecco Hôtellerie-Restauration Tours',
    'Randstad Tours',
    'Proman Saint-Pierre-des-Corps',
  ];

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

  const AGENCY_MISSION_CATALOG = [
    {
      key: 'cantine-curie',
      venue: 'Cantine scolaire Curie (SPDC)',
      venueType: 'cantine',
      missionType: 'Service cantine scolaire',
      slot: 'lunch',
      startTime: '11:00',
      endTime: '14:30',
      weekdays: [1, 2, 4, 5],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.78,
    },
    {
      key: 'cantine-jean-jaures',
      venue: 'Cantine scolaire Jean-Jaurès (Tours)',
      venueType: 'cantine',
      missionType: 'Service cantine scolaire',
      slot: 'lunch',
      startTime: '11:15',
      endTime: '14:30',
      weekdays: [1, 2, 4, 5],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.76,
    },
    {
      key: 'collective-chu',
      venue: 'Self restauration collective (Tours)',
      venueType: 'cafeteria',
      missionType: 'Restauration collective',
      slot: 'lunch',
      startTime: '11:00',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.72,
    },
    {
      key: 'flunch-lunch',
      venue: 'Flunch Tours Nord',
      venueType: 'flunch',
      missionType: 'Service cafétéria & caisse',
      slot: 'lunch',
      startTime: '11:00',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.68,
    },
    {
      key: 'flunch-dinner',
      venue: 'Flunch Tours Nord',
      venueType: 'flunch',
      missionType: 'Service cafétéria & caisse',
      slot: 'dinner',
      startTime: '18:00',
      endTime: '22:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.62,
    },
    {
      key: 'casino-lunch',
      venue: 'Cafétéria Casino Chambray',
      venueType: 'casino',
      missionType: 'Service self & accueil',
      slot: 'lunch',
      startTime: '11:00',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.66,
    },
    {
      key: 'crescendo-lunch',
      venue: 'Crescendo Restauration (Tours)',
      venueType: 'crescendo',
      missionType: 'Service cafétéria',
      slot: 'lunch',
      startTime: '11:00',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.65,
    },
    {
      key: 'boulangerie-matin',
      venue: 'Boulangerie La Mie Dorée (SPDC)',
      venueType: 'boulangerie',
      missionType: 'Vente & mise en rayon',
      slot: 'custom',
      startTime: '06:45',
      endTime: '13:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: false,
      canBriefSmsDuringService: false,
      desirability: 0.72,
    },
    {
      key: 'boulangerie-jour',
      venue: 'Boulangerie L’Épi Tourangeau (Tours)',
      venueType: 'boulangerie',
      missionType: 'Vente & snacking midi',
      slot: 'custom',
      startTime: '10:30',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.74,
    },
    {
      key: 'brasserie-midi',
      venue: 'Café de la Gare (SPDC)',
      venueType: 'cafe_bar',
      missionType: 'Service brasserie',
      slot: 'lunch',
      startTime: '11:30',
      endTime: '15:00',
      weekdays: [1, 2, 3, 4, 5, 6],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.74,
    },
    {
      key: 'brasserie-soir',
      venue: 'Brasserie Place Plumereau (Tours)',
      venueType: 'cafe_bar',
      missionType: 'Service en salle & comptoir',
      slot: 'dinner',
      startTime: '18:00',
      endTime: '22:30',
      weekdays: [2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.64,
    },
    {
      key: 'resto-bistrot-soir',
      venue: 'Bistrot Saint-Pierre (SPDC)',
      venueType: 'restaurant',
      missionType: 'Service en salle',
      slot: 'dinner',
      startTime: '18:30',
      endTime: '22:30',
      weekdays: [2, 3, 4, 5, 6],
      allowSameDay: true,
      canBriefSmsDuringService: false,
      desirability: 0.68,
    },
    {
      key: 'resto-tourangeau-midi',
      venue: 'Restaurant Le Tourangeau (Tours)',
      venueType: 'restaurant',
      missionType: 'Service en salle',
      slot: 'lunch',
      startTime: '11:30',
      endTime: '15:00',
      weekdays: [2, 3, 4, 5, 6, 0],
      allowSameDay: true,
      canBriefSmsDuringService: true,
      desirability: 0.73,
    },
  ];

  const PERSONAL_ACTIVITY_CATALOG = [
    // --- Relations avec sa sœur Noémie ---
    {
      key: 'noemie-visite-chez-elle',
      title: 'Après-midi chez sa sœur Noémie (thé, papotage et cuisine ensemble)',
      kind: 'social',
      category: 'social',
      location: 'Chez Noémie (Tours)',
      people: ['Noémie'],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 135,
      weatherFit: 'any',
      costTier: 'free',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'noemie-passe-appart',
      title: 'Café et moment complice à l’appartement avec Noémie',
      kind: 'social',
      category: 'social',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: ['Noémie'],
      preferredPeriods: ['matin', 'apres_midi'],
      durationMinutes: 105,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'noemie-balade-tours',
      title: 'Balade en ville et lèche-vitrines à Tours avec Noémie',
      kind: 'social',
      category: 'outdoor',
      location: 'Tours centre',
      people: ['Noémie'],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 120,
      weatherFit: 'outdoor',
      costTier: 'free',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'noemie-appel-long',
      title: 'Long appel en visio avec Noémie pour se raconter les nouvelles',
      kind: 'home',
      category: 'indoor',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: ['Noémie'],
      preferredPeriods: ['soiree', 'apres_midi'],
      durationMinutes: 55,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },

    // --- Sorties avec ses amies (Charlène, Éléonore, Estelle, Manon) ---
    {
      key: 'charlene-cafe-plum',
      title: 'Café en terrasse Place Plumereau avec Charlène',
      kind: 'social',
      category: 'social',
      location: 'Place Plumereau (Tours)',
      people: ['Charlène'],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 100,
      weatherFit: 'outdoor',
      costTier: 'low',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'charlene-salon-the',
      title: 'Pause pâtisserie et thé chaud à Tours avec Charlène',
      kind: 'social',
      category: 'social',
      location: 'Tours centre',
      people: ['Charlène'],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 95,
      weatherFit: 'indoor',
      costTier: 'low',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'eleonore-shopping-tours',
      title: 'Session shopping rue Nationale et Galeries avec Éléonore',
      kind: 'social',
      category: 'shopping',
      location: 'Rue Nationale (Tours)',
      people: ['Éléonore'],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 135,
      weatherFit: 'any',
      costTier: 'moderate',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'manon-cinema-tours',
      title: 'Séance de cinéma aux Studios / CGR à Tours avec Manon',
      kind: 'social',
      category: 'outing',
      location: 'Cinéma (Tours centre)',
      people: ['Manon'],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 130,
      weatherFit: 'any',
      costTier: 'moderate',
      blocksCall: true,
      highlight: true,
    },
    {
      key: 'manon-balade-loire',
      title: 'Grande marche le long des bords de Loire avec Manon',
      kind: 'social',
      category: 'outdoor',
      location: 'Bords de Loire (Tours / SPDC)',
      people: ['Manon'],
      preferredPeriods: ['apres_midi', 'matin'],
      durationMinutes: 105,
      weatherFit: 'outdoor',
      costTier: 'free',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'estelle-diner-tours',
      title: 'Dîner dans un petit resto convivial à Tours avec Estelle',
      kind: 'social',
      category: 'social',
      location: 'Vieux-Tours',
      people: ['Estelle'],
      preferredPeriods: ['soiree'],
      durationMinutes: 135,
      weatherFit: 'any',
      costTier: 'moderate',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'estelle-apero-maison',
      title: 'Apéro dînatoire tranquille chez Estelle',
      kind: 'social',
      category: 'social',
      location: 'Chez Estelle (Tours)',
      people: ['Estelle'],
      preferredPeriods: ['soiree'],
      durationMinutes: 130,
      weatherFit: 'indoor',
      costTier: 'low',
      blocksCall: false,
      highlight: true,
    },
    {
      key: 'amies-brunch-weekend',
      title: 'Brunch du week-end en ville avec Charlène et Éléonore',
      kind: 'social',
      category: 'social',
      location: 'Tours centre',
      people: ['Charlène', 'Éléonore'],
      preferredPeriods: ['matin'],
      durationMinutes: 115,
      weatherFit: 'any',
      weekdays: [0, 6],
      costTier: 'moderate',
      blocksCall: false,
      highlight: true,
    },

    // --- Sorties solo à Tours & Saint-Pierre-des-Corps ---
    {
      key: 'solo-balade-gloriette',
      title: 'Balade au grand air au parc de la Gloriette et bords du Cher',
      kind: 'outing',
      category: 'outdoor',
      location: 'Parc de la Gloriette (Tours / SPDC)',
      people: [],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 90,
      weatherFit: 'outdoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'solo-prebendes-tours',
      title: 'Promenade au Jardin des Prébendes d’Oé et pause lecture sur un banc',
      kind: 'outing',
      category: 'outdoor',
      location: 'Jardin des Prébendes (Tours)',
      people: [],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 85,
      weatherFit: 'outdoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'solo-marche-spdc',
      title: 'Tour au marché pour prendre des fruits frais et du bon pain',
      kind: 'errand',
      category: 'errand',
      location: 'Marché de Saint-Pierre-des-Corps / Halles',
      people: [],
      preferredPeriods: ['matin'],
      durationMinutes: 75,
      weatherFit: 'any',
      weekdays: [0, 3, 6],
      costTier: 'low',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'solo-shopping-tours',
      title: 'Courses et flânerie dans les boutiques climatisées à Tours',
      kind: 'outing',
      category: 'shopping',
      location: 'L’Heure Tranquille / Rue Nationale (Tours)',
      people: [],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 100,
      weatherFit: 'cool',
      costTier: 'low',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'solo-courses-quartier',
      title: 'Courses alimentaires de la semaine et passage à la boulangerie',
      kind: 'errand',
      category: 'errand',
      location: 'Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['matin', 'apres_midi'],
      durationMinutes: 70,
      weatherFit: 'any',
      costTier: 'low',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'solo-expo-cinema-pluie',
      title: 'Séance ciné solo ou visite tranquille d’une expo au CCC OD à Tours',
      kind: 'outing',
      category: 'indoor',
      location: 'Tours centre',
      people: [],
      preferredPeriods: ['apres_midi'],
      durationMinutes: 115,
      weatherFit: 'indoor',
      costTier: 'low',
      blocksCall: true,
      highlight: true,
    },

    // --- Vie calme à la maison (variée, sans répétition plaid/livre/jazz) ---
    {
      key: 'home-cuisine-patisserie',
      title: 'Après-midi cuisine et pâtisserie maison (tarte salée et gâteau pour la semaine)',
      kind: 'home',
      category: 'indoor',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 95,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'home-tri-rangement',
      title: 'Tri du dressing, lessive et réaménagement cosy du salon en musique',
      kind: 'home',
      category: 'indoor',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['matin', 'apres_midi'],
      durationMinutes: 90,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'home-soin-detente',
      title: 'Moment cocooning : bain chaud, soin du visage et playlist soul tranquille',
      kind: 'home',
      category: 'rest',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 75,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'home-film-serie',
      title: 'Soirée tranquille devant un bon film et dîner léger fait maison',
      kind: 'home',
      category: 'indoor',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['soiree', 'apres_midi'],
      durationMinutes: 110,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'home-lecture-calme',
      title: 'Fin d’après-midi calme avec son roman du moment et un thé vert',
      kind: 'home',
      category: 'indoor',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 80,
      weatherFit: 'indoor',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
    {
      key: 'home-recuperation-repos',
      title: 'Repos tranquille à la maison pour recharger les batteries après le service',
      kind: 'home',
      category: 'rest',
      location: 'Appartement Saint-Pierre-des-Corps',
      people: [],
      preferredPeriods: ['apres_midi', 'soiree'],
      durationMinutes: 90,
      weatherFit: 'any',
      costTier: 'free',
      blocksCall: false,
      highlight: false,
    },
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

  const LIFE_PARIS_PARTS_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  });
  const LIFE_PARIS_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    timeZone: 'Europe/Paris',
  });

  function getParisParts(nowInput) {
    const safeDate = toSafeDate(nowInput);
    const ctx = getContextHelper();
    if (ctx && typeof ctx.getParisParts === 'function') {
      return ctx.getParisParts(safeDate);
    }
    const date = safeDate;
    const parts = LIFE_PARIS_PARTS_FORMATTER.formatToParts(date);

    let year = date.getUTCFullYear();
    let month = date.getUTCMonth() + 1;
    let day = date.getUTCDate();
    let hour = 0;
    let minute = 0;
    let second = 0;

    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      const n = Number(p.value);
      if (!Number.isFinite(n)) continue;
      if (p.type === 'year') year = n;
      else if (p.type === 'month') month = n;
      else if (p.type === 'day') day = n;
      else if (p.type === 'hour') hour = n % 24;
      else if (p.type === 'minute') minute = n;
      else if (p.type === 'second') second = n;
    }

    const pad2 = (n) => String(n).padStart(2, '0');
    const isoDate = year + '-' + pad2(month) + '-' + pad2(day);
    const timeStr = pad2(hour) + ':' + pad2(minute);
    const weekday = LIFE_PARIS_WEEKDAY_FORMATTER.format(date);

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

  function isValidIsoDate(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate).trim())) return false;
    const [y, m, d] = String(isoDate).trim().split('-').map(Number);
    if (!Number.isFinite(y) || y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) {
      return false;
    }
    const probe = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return (
      probe.getUTCFullYear() === y &&
      probe.getUTCMonth() === m - 1 &&
      probe.getUTCDate() === d
    );
  }

  /**
   * Arithmétique calendaire sur midi UTC puis relecture Europe/Paris :
   * reste exacte même les jours de changement d'heure (23 h ou 25 h).
   */
  function addDaysToIsoDate(isoDate, deltaDays) {
    if (!isValidIsoDate(isoDate)) return '';
    const delta = Math.trunc(Number(deltaDays) || 0);
    const [y, m, d] = String(isoDate).trim().split('-').map(Number);
    const middayUtcMs = Date.UTC(y, m - 1, d + delta, 12, 0, 0);
    if (!Number.isFinite(middayUtcMs) || Math.abs(middayUtcMs) > MAX_DATE_MS) return '';
    return getParisParts(middayUtcMs).isoDate;
  }

  function diffDaysIso(fromIso, toIso) {
    if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return null;
    const [fy, fm, fd] = String(fromIso).trim().split('-').map(Number);
    const [ty, tm, td] = String(toIso).trim().split('-').map(Number);
    const fromMs = Date.UTC(fy, fm - 1, fd, 12, 0, 0);
    const toMs = Date.UTC(ty, tm - 1, td, 12, 0, 0);
    return Math.round((toMs - fromMs) / 86400000);
  }

  function createDeterministicRng(seedStr) {
    const str = String(seedStr || 'pauline-life');
    let hash = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    let state = hash >>> 0;
    return function nextFloat() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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
    const explicitDur = Number(raw.durationMinutes);
    const computedDur =
      startMs && endMs && endMs > startMs ? Math.round((endMs - startMs) / 60000) : null;
    const durationMinutes =
      Number.isFinite(explicitDur) && explicitDur > 0 && explicitDur <= 1440
        ? Math.round(explicitDur)
        : computedDur;

    return {
      id: String(raw.id || '').trim() || 'mission-' + dateIso + '-' + slot + '-' + Math.random().toString(16).slice(2, 6),
      dateIso,
      slot,
      venue: String(raw.venue || inferred.venue).trim().slice(0, 90),
      venueType: String(raw.venueType || inferred.venueType).trim().slice(0, 30),
      missionType: String(raw.missionType || '').trim().slice(0, 40),
      agencyName: String(raw.agencyName || '').trim().slice(0, 80),
      status,
      startTime,
      endTime,
      startMs,
      endMs,
      durationMinutes,
      responseDeadlineMs: isSafeEpochMs(raw.responseDeadlineMs) ? Number(raw.responseDeadlineMs) : null,
      decisionReason: String(raw.decisionReason || '').trim().slice(0, 180),
      proposedAtMs: isSafeEpochMs(raw.proposedAtMs) ? Number(raw.proposedAtMs) : null,
      acceptedAtMs: isSafeEpochMs(raw.acceptedAtMs) ? Number(raw.acceptedAtMs) : null,
      confirmedStartedAtMs: isSafeEpochMs(raw.confirmedStartedAtMs) ? Number(raw.confirmedStartedAtMs) : null,
      confirmedEndedAtMs: isSafeEpochMs(raw.confirmedEndedAtMs) ? Number(raw.confirmedEndedAtMs) : null,
      canBriefSmsDuringService: raw.canBriefSmsDuringService !== false,
      source: String(raw.source || '').trim().slice(0, 40),
      notes: String(raw.notes || '').trim().slice(0, 220),
      updatedAtMs: isSafeEpochMs(raw.updatedAtMs) ? Number(raw.updatedAtMs) : Date.now(),
    };
  }

  function createEmptyAgencyState() {
    return {
      name: DEFAULT_AGENCY_NAME,
      lastCheckDateIso: '',
      lastContactDateIso: '',
      lastContactAtMs: 0,
      lastScheduledContactHHMM: '',
      lastContactType: '',
      lastOutcomeSummary: '',
      lastFollowUpDateIso: '',
      activeSearchBroadened: false,
      backupAgenciesContacted: [],
    };
  }

  function sanitizeAgencyState(rawAgency) {
    const base = createEmptyAgencyState();
    if (!rawAgency || typeof rawAgency !== 'object') return base;
    const backups = Array.isArray(rawAgency.backupAgenciesContacted)
      ? Array.from(
          new Set(
            rawAgency.backupAgenciesContacted
              .map((a) => String(a || '').trim().slice(0, 80))
              .filter(Boolean)
          )
        ).slice(0, 5)
      : [];
    return {
      name: String(rawAgency.name || base.name).trim().slice(0, 80) || base.name,
      lastCheckDateIso: isValidIsoDate(rawAgency.lastCheckDateIso)
        ? String(rawAgency.lastCheckDateIso).trim()
        : '',
      lastContactDateIso: isValidIsoDate(rawAgency.lastContactDateIso)
        ? String(rawAgency.lastContactDateIso).trim()
        : '',
      lastContactAtMs: isSafeEpochMs(rawAgency.lastContactAtMs)
        ? Number(rawAgency.lastContactAtMs)
        : 0,
      lastScheduledContactHHMM: normalizeTimeHHMM(rawAgency.lastScheduledContactHHMM) || '',
      lastContactType: String(rawAgency.lastContactType || '').trim().slice(0, 40),
      lastOutcomeSummary: String(rawAgency.lastOutcomeSummary || '').trim().slice(0, 200),
      lastFollowUpDateIso: isValidIsoDate(rawAgency.lastFollowUpDateIso)
        ? String(rawAgency.lastFollowUpDateIso).trim()
        : '',
      activeSearchBroadened: Boolean(rawAgency.activeSearchBroadened),
      backupAgenciesContacted: backups,
    };
  }

  function resolveLogPeriodFromSlotOrTime(slot, timeHHMM) {
    if (slot === 'dinner') return 'soiree';
    if (slot === 'lunch') return 'midi';
    const norm = normalizeTimeHHMM(timeHHMM);
    if (norm) {
      const hour = Number(norm.split(':')[0]);
      if (hour < 12) return 'matin';
      if (hour < 14) return 'midi';
      if (hour < 18) return 'apres_midi';
      return 'soiree';
    }
    return 'apres_midi';
  }

  function sanitizeLifeLogEntry(raw, fallbackDateIso, fallbackNowMs) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim().slice(0, 140);
    if (!title) return null;
    const dateIso = isValidIsoDate(raw.dateIso)
      ? String(raw.dateIso).trim()
      : isValidIsoDate(fallbackDateIso)
        ? fallbackDateIso
        : getParisParts(fallbackNowMs).isoDate;
    const period = VALID_LOG_PERIODS.has(raw.period) ? raw.period : 'apres_midi';
    const kind = VALID_LOG_KINDS.has(raw.kind) ? raw.kind : 'home';
    const status = VALID_LOG_STATUSES.has(raw.status) ? raw.status : 'done';
    const people = Array.isArray(raw.people)
      ? Array.from(
          new Set(
            raw.people
              .map((person) => String(person || '').trim().slice(0, 40))
              .filter(Boolean)
          )
        ).slice(0, 8)
      : [];
    const safeUpdatedMs = isSafeEpochMs(raw.updatedAtMs) ? Number(raw.updatedAtMs) : fallbackNowMs;
    const cleanId =
      String(raw.id || '').trim().slice(0, 100) ||
      'log-' + dateIso + '-' + period + '-' + kind + '-' + normalizeText(title).replace(/\s+/g, '-').slice(0, 32);

    return {
      id: cleanId,
      dateIso,
      period,
      kind,
      title,
      location: String(raw.location || '').trim().slice(0, 90),
      people,
      status,
      outcome: String(raw.outcome || '').trim().slice(0, 220),
      highlight: Boolean(raw.highlight),
      source: String(raw.source || 'life_engine').trim().slice(0, 40),
      missionId: String(raw.missionId || '').trim().slice(0, 90),
      updatedAtMs: safeUpdatedMs,
    };
  }

  function sortAndTrimLifeLog(entries) {
    const sorted = entries.slice().sort((a, b) => {
      if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
      const pa = LOG_PERIOD_ORDER[a.period] || 0;
      const pb = LOG_PERIOD_ORDER[b.period] || 0;
      if (pa !== pb) return pb - pa;
      return (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
    });
    if (sorted.length <= MAX_LIFE_LOG_ENTRIES) return sorted;

    const keepIds = new Set();
    const recentSlice = sorted.slice(0, 120);
    for (let i = 0; i < recentSlice.length; i += 1) {
      keepIds.add(recentSlice[i].id);
    }
    for (let i = 120; i < sorted.length && keepIds.size < MAX_LIFE_LOG_ENTRIES; i += 1) {
      if (sorted[i].highlight || sorted[i].kind === 'mission') {
        keepIds.add(sorted[i].id);
      }
    }
    for (let i = 120; i < sorted.length && keepIds.size < MAX_LIFE_LOG_ENTRIES; i += 1) {
      keepIds.add(sorted[i].id);
    }
    return sorted.filter((entry) => keepIds.has(entry.id));
  }

  function createEmptyLifeState(nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const sleeping = isSleepWindow(nowMs);
    const earlyMorningBusy = p.hour === 5 && p.minute < 30;
    return {
      version: 1,
      dateIso: p.isoDate,
      lastSyncedDateIso: p.isoDate,
      dayBrief: {
        dateIso: p.isoDate,
        chosenActivity: null,
        personalPlan: [],
        personalPlannedDateIso: '',
        impromptuAppliedKeys: [],
        eveningMealDone: false,
        comfortableAtHome: false,
        fatigueLevel: 'normale',
        notes: '',
      },
      missions: [],
      agency: createEmptyAgencyState(),
      lifeLog: [],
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

  function sanitizePersonalPlanItem(raw, fallbackDateIso) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim().slice(0, 140);
    if (!title) return null;
    const dateIso = isValidIsoDate(raw.dateIso)
      ? String(raw.dateIso).trim()
      : isValidIsoDate(fallbackDateIso)
        ? fallbackDateIso
        : getParisParts(Date.now()).isoDate;
    const period = VALID_LOG_PERIODS.has(raw.period) ? raw.period : 'apres_midi';
    const kind = VALID_LOG_KINDS.has(raw.kind) ? raw.kind : 'home';
    const status = VALID_LOG_STATUSES.has(raw.status) ? raw.status : 'planned';
    const startTime = normalizeTimeHHMM(raw.startTime) || (period === 'matin' ? '09:45' : period === 'soiree' ? '19:30' : '15:00');
    const endTime = normalizeTimeHHMM(raw.endTime) || (period === 'matin' ? '11:15' : period === 'soiree' ? '21:15' : '16:45');
    const startMs = isSafeEpochMs(raw.startMs) ? Number(raw.startMs) : parisDateTimeToEpochMs(dateIso, startTime);
    const endMs = isSafeEpochMs(raw.endMs) ? Number(raw.endMs) : parisDateTimeToEpochMs(dateIso, endTime);
    const people = Array.isArray(raw.people)
      ? Array.from(new Set(raw.people.map((x) => String(x || '').trim().slice(0, 40)).filter(Boolean))).slice(0, 8)
      : [];
    const id = String(raw.id || '').trim().slice(0, 90) || ('pers-' + dateIso + '-' + period + '-' + normalizeText(title).replace(/\s+/g, '-').slice(0, 24));
    return {
      id,
      catalogKey: String(raw.catalogKey || '').trim().slice(0, 60),
      dateIso,
      period,
      kind,
      category: String(raw.category || 'indoor').trim().slice(0, 30),
      title,
      location: String(raw.location || '').trim().slice(0, 90),
      people,
      startTime,
      endTime,
      startMs,
      endMs,
      status,
      blocksCall: Boolean(raw.blocksCall),
      highlight: Boolean(raw.highlight),
      basedOnWeather: String(raw.basedOnWeather || '').trim().slice(0, 120),
      impromptuNote: String(raw.impromptuNote || '').trim().slice(0, 200),
      replacedFromId: String(raw.replacedFromId || '').trim().slice(0, 90),
      logId: String(raw.logId || ('log-' + id)).trim().slice(0, 100),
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
    const dayBriefDateIso =
      rawDayBrief.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(String(rawDayBrief.dateIso))
        ? String(rawDayBrief.dateIso)
        : savedDateIso;
    const rawPersonalPlan = Array.isArray(rawDayBrief.personalPlan) ? rawDayBrief.personalPlan : [];
    const personalPlan = [];
    const seenPersonalIds = new Set();
    for (let i = 0; i < rawPersonalPlan.length && personalPlan.length < 4; i += 1) {
      const item = sanitizePersonalPlanItem(rawPersonalPlan[i], dayBriefDateIso);
      if (!item || seenPersonalIds.has(item.id)) continue;
      seenPersonalIds.add(item.id);
      personalPlan.push(item);
    }
    const impromptuAppliedKeys = Array.isArray(rawDayBrief.impromptuAppliedKeys)
      ? Array.from(
          new Set(
            rawDayBrief.impromptuAppliedKeys
              .map((k) => String(k || '').trim().slice(0, 80))
              .filter(Boolean)
          )
        ).slice(0, 10)
      : [];
    const dayBrief = {
      dateIso: dayBriefDateIso,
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
      personalPlan,
      personalPlannedDateIso: isValidIsoDate(rawDayBrief.personalPlannedDateIso)
        ? String(rawDayBrief.personalPlannedDateIso).trim()
        : '',
      impromptuAppliedKeys,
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

    const rawLog = Array.isArray(raw.lifeLog) ? raw.lifeLog : [];
    const lifeLog = [];
    const seenLogIds = new Set();
    for (let i = 0; i < rawLog.length; i += 1) {
      const entry = sanitizeLifeLogEntry(rawLog[i], savedDateIso, nowMs);
      if (!entry || seenLogIds.has(entry.id)) continue;
      seenLogIds.add(entry.id);
      lifeLog.push(entry);
    }

    const sanitized = {
      version: 1,
      dateIso: savedDateIso,
      lastSyncedDateIso: isValidIsoDate(raw.lastSyncedDateIso)
        ? String(raw.lastSyncedDateIso).trim()
        : savedDateIso,
      dayBrief,
      missions: missions.slice(0, 40),
      agency: sanitizeAgencyState(raw.agency),
      lifeLog: sortAndTrimLifeLog(lifeLog),
      manualAvailability,
      availability,
      pendingMessages,
      notifications,
    };

    archiveFinishedMissions(sanitized, nowMs);
    return sanitized;
  }

  function recordLifeLogEntry(lifeState, entrySpec, nowInput) {
    if (!lifeState || typeof lifeState !== 'object' || !entrySpec || typeof entrySpec !== 'object') {
      return null;
    }
    const nowMs = resolveNowMs(nowInput);
    if (!Array.isArray(lifeState.lifeLog)) {
      lifeState.lifeLog = [];
    }
    const clean = sanitizeLifeLogEntry(entrySpec, lifeState.dateIso, nowMs);
    if (!clean) return null;

    const normTitle = normalizeText(clean.title);
    const existingIdx = lifeState.lifeLog.findIndex(
      (item) =>
        item &&
        (item.id === clean.id ||
          (clean.missionId && item.missionId && item.missionId === clean.missionId) ||
          (item.dateIso === clean.dateIso &&
            item.period === clean.period &&
            item.kind === clean.kind &&
            normalizeText(item.title) === normTitle))
    );

    if (existingIdx >= 0) {
      const prev = lifeState.lifeLog[existingIdx];
      const merged = {
        ...prev,
        ...clean,
        id: prev.id,
        people: clean.people.length > 0 ? clean.people : prev.people,
        outcome: clean.outcome || prev.outcome,
        location: clean.location || prev.location,
        highlight: Boolean(prev.highlight || clean.highlight),
        updatedAtMs: Math.max(prev.updatedAtMs || 0, clean.updatedAtMs || nowMs),
      };
      lifeState.lifeLog[existingIdx] = merged;
      lifeState.lifeLog = sortAndTrimLifeLog(lifeState.lifeLog);
      return merged;
    }

    lifeState.lifeLog.unshift(clean);
    lifeState.lifeLog = sortAndTrimLifeLog(lifeState.lifeLog);
    return clean;
  }

  function archiveFinishedMissions(lifeState, nowInput) {
    if (!lifeState || !Array.isArray(lifeState.missions) || lifeState.missions.length === 0) {
      return 0;
    }
    const nowMs = resolveNowMs(nowInput);
    let archivedCount = 0;
    for (let i = 0; i < lifeState.missions.length; i += 1) {
      const m = lifeState.missions[i];
      if (!m) continue;
      if (
        m.status !== 'completed' &&
        m.status !== 'declined' &&
        m.status !== 'cancelled' &&
        m.status !== 'expired'
      ) {
        continue;
      }
      const mappedStatus = m.status === 'completed' ? 'done' : m.status;
      const period = resolveLogPeriodFromSlotOrTime(m.slot, m.startTime);
      const outcomeParts = [];
      if (m.status === 'completed') {
        outcomeParts.push('Mission effectuée (' + m.startTime + '–' + m.endTime + ')');
      } else if (m.status === 'declined') {
        outcomeParts.push('Proposition déclinée');
      } else if (m.status === 'cancelled') {
        outcomeParts.push('Mission annulée');
      } else {
        outcomeParts.push('Proposition expirée sans réponse');
      }
      if (m.decisionReason) outcomeParts.push(m.decisionReason);
      if (m.notes) outcomeParts.push(m.notes);

      const entry = recordLifeLogEntry(
        lifeState,
        {
          id: 'log-mission-' + m.id,
          missionId: m.id,
          dateIso: m.dateIso,
          period,
          kind: 'mission',
          title: 'Mission intérim · ' + m.venue,
          location: m.venue,
          people: [],
          status: mappedStatus,
          outcome: outcomeParts.join(' · '),
          highlight: m.status === 'completed',
          source: 'mission_archive',
          updatedAtMs: m.confirmedEndedAtMs || m.updatedAtMs || m.endMs || nowMs,
        },
        nowMs
      );
      if (entry) archivedCount += 1;
    }
    return archivedCount;
  }

  function collectCompletedMissionEntries(lifeState) {
    const seenMissionKeys = new Set();
    const completed = [];
    const log = lifeState && Array.isArray(lifeState.lifeLog) ? lifeState.lifeLog : [];
    for (let i = 0; i < log.length; i += 1) {
      const entry = log[i];
      if (!entry || entry.kind !== 'mission' || entry.status !== 'done' || !isValidIsoDate(entry.dateIso)) {
        continue;
      }
      const dedupeKey = entry.missionId || entry.dateIso + '|' + entry.period + '|' + normalizeText(entry.location || entry.title);
      seenMissionKeys.add(dedupeKey);
      completed.push({ dateIso: entry.dateIso, key: dedupeKey });
    }
    const missions = lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [];
    for (let i = 0; i < missions.length; i += 1) {
      const m = missions[i];
      if (!m || m.status !== 'completed' || !isValidIsoDate(m.dateIso)) continue;
      const period = resolveLogPeriodFromSlotOrTime(m.slot, m.startTime);
      const dedupeKey = m.id || m.dateIso + '|' + period + '|' + normalizeText(m.venue);
      if (seenMissionKeys.has(dedupeKey)) continue;
      seenMissionKeys.add(dedupeKey);
      completed.push({ dateIso: m.dateIso, key: dedupeKey });
    }
    return completed;
  }

  function computeWorkGapDays(lifeState, todayIsoInput) {
    const todayIso = isValidIsoDate(todayIsoInput)
      ? String(todayIsoInput).trim()
      : lifeState && isValidIsoDate(lifeState.dateIso)
        ? lifeState.dateIso
        : getParisParts(Date.now()).isoDate;
    const completed = collectCompletedMissionEntries(lifeState);
    let lastWorkedDateIso = '';
    for (let i = 0; i < completed.length; i += 1) {
      const d = completed[i].dateIso;
      if (d <= todayIso && (!lastWorkedDateIso || d > lastWorkedDateIso)) {
        lastWorkedDateIso = d;
      }
    }
    if (!lastWorkedDateIso) {
      return { lastWorkedDateIso: '', consecutiveDaysWithoutWork: null };
    }
    const diff = diffDaysIso(lastWorkedDateIso, todayIso);
    return {
      lastWorkedDateIso,
      consecutiveDaysWithoutWork: diff !== null && diff >= 0 ? diff : 0,
    };
  }

  /**
   * Indicateur qualitatif léger sans comptabilité ni montants fictifs :
   * déduit simplement l'aisance relative des 14 derniers jours travaillés.
   */
  function computeResourceComfort(lifeStateOrLog, todayIsoInput) {
    const lifeState = Array.isArray(lifeStateOrLog)
      ? { lifeLog: lifeStateOrLog, missions: [] }
      : lifeStateOrLog || { lifeLog: [], missions: [] };
    const todayIso = isValidIsoDate(todayIsoInput)
      ? String(todayIsoInput).trim()
      : isValidIsoDate(lifeState.dateIso)
        ? lifeState.dateIso
        : getParisParts(Date.now()).isoDate;
    const completed = collectCompletedMissionEntries(lifeState);
    let count14d = 0;
    let count7d = 0;
    for (let i = 0; i < completed.length; i += 1) {
      const diff = diffDaysIso(completed[i].dateIso, todayIso);
      if (diff !== null && diff >= 0 && diff <= 14) {
        count14d += 1;
        if (diff <= 7) count7d += 1;
      }
    }
    if (count14d >= 4 || count7d >= 2) return 'confortable';
    if (count14d >= 1) return 'equilibre';
    return 'serre';
  }

  function analyzeSpdcWeather(weather) {
    const cityWeather =
      weather && (!weather.city || /saint-pierre-des-corps|tours/i.test(String(weather.city)))
        ? weather
        : null;
    const current = cityWeather && cityWeather.current ? cityWeather.current : null;
    const condNorm = normalizeText(current ? current.condition : '');
    const precip = current
      ? Math.max(Number(current.precipitationMm || 0), Number(current.rainMm || 0))
      : 0;
    const temp =
      current && Number.isFinite(Number(current.temperature)) ? Number(current.temperature) : null;
    const wind = current && Number.isFinite(Number(current.windKmh)) ? Number(current.windKmh) : 0;

    const isRainOrStorm =
      precip > 0.1 || /\b(pluie|bruine|averse|orage|neige|grele)\b/.test(condNorm);
    const isColdOrWindy = (temp !== null && temp < 8) || wind >= 38;
    const isHeatwave = temp !== null && temp >= 31;
    const isGoodOutdoor = Boolean(current && temp !== null && !isRainOrStorm && !isColdOrWindy && !isHeatwave);

    let weatherTag = 'météo inconnue';
    if (current) {
      weatherTag = `${current.condition}, ${current.temperature} °C à Saint-Pierre-des-Corps`;
    }
    return {
      current,
      temp,
      isRainOrStorm,
      isColdOrWindy,
      isHeatwave,
      isGoodOutdoor,
      weatherTag,
    };
  }

  function getRecentPersonalContext(lifeState, refDateIso) {
    const log = lifeState && Array.isArray(lifeState.lifeLog) ? lifeState.lifeLog : [];
    const recentTitles = new Set();
    const recentPeople = [];
    for (let i = 0; i < log.length; i += 1) {
      const entry = log[i];
      if (!entry || entry.kind === 'mission' || entry.kind === 'agency') continue;
      if (entry.status === 'cancelled' || entry.status === 'expired') continue;
      const diff = refDateIso && entry.dateIso ? diffDaysIso(entry.dateIso, refDateIso) : null;
      if (diff !== null && diff >= 0 && diff <= 7) {
        recentTitles.add(normalizeText(entry.title));
        if (Array.isArray(entry.people)) {
          entry.people.forEach((person) => {
            if (person && !recentPeople.includes(person)) {
              recentPeople.push(person);
            }
          });
        }
      }
    }
    return { recentTitles, recentPeople };
  }

  /**
   * Sélectionne une activité personnelle cohérente et variée sur temps libre à partir UNIQUEMENT
   * de la météo réelle de Saint-Pierre-des-Corps (jamais de Bron / Lyon).
   */
  function selectCoherentDailyActivity(weather, lifeState, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const wInfo = analyzeSpdcWeather(weather);

    const todayMissions = (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : []).filter(
      (m) => m.dateIso === p.isoDate
    );
    const hadCompletedServiceToday = todayMissions.some((m) => m.status === 'completed');
    const hasPendingEveningMission = todayMissions.some(
      (m) => m.slot === 'dinner' && (m.status === 'accepted' || m.status === 'in_service')
    );
    const fatigue = lifeState && lifeState.dayBrief ? lifeState.dayBrief.fatigueLevel : 'normale';
    const recentCtx = getRecentPersonalContext(lifeState, p.isoDate);
    const rng = createDeterministicRng(p.isoDate + '|coherent-activity|' + wInfo.weatherTag);

    function pickVaried(optionsList, fallbackItem) {
      const fresh = optionsList.filter((opt) => !recentCtx.recentTitles.has(normalizeText(opt.label)));
      const pool = fresh.length > 0 ? fresh : optionsList;
      const chosen = pool[Math.floor(rng() * pool.length) % pool.length] || fallbackItem;
      return {
        id: chosen.id,
        label: chosen.label,
        category: chosen.category,
        status: 'planned',
        basedOnWeather: wInfo.weatherTag,
        startedAtMs: null,
        completedAtMs: null,
      };
    }

    if (hadCompletedServiceToday && (hasPendingEveningMission || fatigue === 'fatiguee')) {
      return pickVaried([
        {
          id: 'act-rest-between-services',
          label: 'Pause récupération au calme à la maison (jambes allongées, collation légère et un peu de musique)',
          category: 'rest',
        },
        {
          id: 'act-rest-soin',
          label: 'Douche chaude et vraie pause tranquille chez elle pour recharger les batteries',
          category: 'rest',
        },
        {
          id: 'act-rest-sieste',
          label: 'Petite sieste ou film tranquille à la maison entre deux services',
          category: 'rest',
        },
      ]);
    }

    if (wInfo.isRainOrStorm || wInfo.isColdOrWindy) {
      return pickVaried([
        {
          id: 'act-indoor-cooking',
          label: 'Cuisine maison au chaud (tarte salée ou gâteau) et série tranquille à l’appartement',
          category: 'indoor',
        },
        {
          id: 'act-indoor-noemie',
          label: 'Café chaleureux avec sa sœur Noémie ou coup de fil tranquille bien au sec',
          category: 'indoor',
        },
        {
          id: 'act-indoor-cinema',
          label: 'Séance cinéma à Tours ou moment cocooning chez elle à l’abri de la pluie',
          category: 'indoor',
        },
        {
          id: 'act-indoor-tri',
          label: 'Tri de dressing en musique et dîner mijoté tranquillement à la maison',
          category: 'indoor',
        },
      ]);
    }

    if (wInfo.isHeatwave) {
      return pickVaried([
        {
          id: 'act-cool-errand',
          label: 'Boutiques climatisées à Tours avec Éléonore ou pauses à l’ombre au frais',
          category: 'shopping',
        },
        {
          id: 'act-cool-glace',
          label: 'Courses au frais à L’Heure Tranquille et glace artisanale en ville à Tours',
          category: 'shopping',
        },
      ]);
    }

    if (wInfo.current && wInfo.temp !== null) {
      return pickVaried([
        {
          id: 'act-walk-spdc',
          label: 'Balade au grand air vers les bords de Loire à Saint-Pierre-des-Corps ou au parc de la Gloriette',
          category: 'outdoor',
        },
        {
          id: 'act-outdoor-tours',
          label: 'Café en terrasse Place Plumereau à Tours avec Charlène et flânerie en ville',
          category: 'outdoor',
        },
        {
          id: 'act-outdoor-prebendes',
          label: 'Promenade au Jardin des Prébendes à Tours ou marche tranquille avec Manon',
          category: 'outdoor',
        },
        {
          id: 'act-outdoor-noemie',
          label: 'Balade ensoleillée à Tours et pause en terrasse avec sa sœur Noémie',
          category: 'outdoor',
        },
      ]);
    }

    return pickVaried([
      {
        id: 'act-home-errands',
        label: 'Courses de quartier à Saint-Pierre-des-Corps, cuisine simple et appel à Noémie',
        category: 'indoor',
      },
      {
        id: 'act-home-pastry',
        label: 'Matinée rangement tranquille et préparation d’un gâteau maison pour la semaine',
        category: 'indoor',
      },
      {
        id: 'act-home-series',
        label: 'Temps calme à l’appartement (courses rapides, musique et film en soirée)',
        category: 'indoor',
      },
    ]);
  }

  function formatPersonalPeriodLabel(period) {
    if (period === 'matin') return 'Matin';
    if (period === 'soiree') return 'Soirée';
    return 'Après-midi';
  }

  function getFreePersonalWindows(lifeState, todayIso, options = {}) {
    const busyIntervals = [];
    const missions = lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [];
    for (let i = 0; i < missions.length; i += 1) {
      const m = missions[i];
      if (!m || m.dateIso !== todayIso) continue;
      if (m.status !== 'accepted' && m.status !== 'in_service' && m.status !== 'completed') continue;
      const startMs = isSafeEpochMs(m.startMs)
        ? Number(m.startMs)
        : parisDateTimeToEpochMs(todayIso, m.startTime);
      const endMs = isSafeEpochMs(m.endMs)
        ? Number(m.endMs)
        : parisDateTimeToEpochMs(todayIso, m.endTime);
      if (startMs && endMs) {
        busyIntervals.push({ startMs: startMs - 55 * 60000, endMs: endMs + 30 * 60000 });
      }
    }

    const candidates = [
      { period: 'matin', startTime: '09:30', endTime: '11:15' },
      { period: 'apres_midi', startTime: '14:30', endTime: '17:00' },
      { period: 'apres_midi', startTime: '15:45', endTime: '17:30' },
      { period: 'soiree', startTime: '19:30', endTime: '21:45' },
    ];

    const free = [];
    const seenPeriod = new Set();
    for (let i = 0; i < candidates.length; i += 1) {
      const cand = candidates[i];
      if (seenPeriod.has(cand.period)) continue;
      const startMs = parisDateTimeToEpochMs(todayIso, cand.startTime);
      const endMs = parisDateTimeToEpochMs(todayIso, cand.endTime);
      if (!startMs || !endMs) continue;
      const overlapsWork = busyIntervals.some(
        (b) => startMs < b.endMs && b.startMs < endMs
      );
      if (overlapsWork) continue;
      if (hasActiveUserEventConflict(options.events, todayIso, startMs, endMs)) continue;
      seenPeriod.add(cand.period);
      free.push({ ...cand, startMs, endMs });
    }
    return free;
  }

  function buildPersonalItemFromCatalog(tpl, windowSlot, todayIso, weatherTag) {
    const dur = Math.max(45, Math.min(180, Number(tpl.durationMinutes) || 90));
    const startMs = windowSlot.startMs;
    const endMs = Math.min(windowSlot.endMs, startMs + dur * 60000);
    const endParts = getParisParts(endMs);
    const id = 'pers-' + todayIso + '-' + windowSlot.period + '-' + tpl.key;
    return {
      id,
      catalogKey: tpl.key,
      dateIso: todayIso,
      period: windowSlot.period,
      kind: tpl.kind,
      category: tpl.category,
      title: tpl.title,
      location: tpl.location,
      people: Array.isArray(tpl.people) ? tpl.people.slice() : [],
      startTime: windowSlot.startTime,
      endTime: endParts.timeStr,
      startMs,
      endMs,
      status: 'planned',
      blocksCall: Boolean(tpl.blocksCall),
      highlight: Boolean(tpl.highlight),
      basedOnWeather: weatherTag,
      impromptuNote: '',
      replacedFromId: '',
      logId: 'log-' + id,
    };
  }

  function syncPersonalPlanToLifeLog(lifeState, item, nowMs) {
    if (!lifeState || !item) return null;
    const outcomeParts = [];
    if (item.status === 'done') {
      outcomeParts.push('Réalisé (' + item.startTime + '–' + item.endTime + ')');
    } else if (item.status === 'in_progress') {
      outcomeParts.push('En cours (' + item.startTime + '–' + item.endTime + ')');
    } else if (item.status === 'changed') {
      outcomeParts.push('Programme modifié en cours de route');
    } else if (item.status === 'cancelled') {
      outcomeParts.push('Annulé avant réalisation');
    } else {
      outcomeParts.push('Prévu (' + item.startTime + '–' + item.endTime + ')');
    }
    if (item.impromptuNote) outcomeParts.push(item.impromptuNote);

    return recordLifeLogEntry(
      lifeState,
      {
        id: item.logId || 'log-' + item.id,
        dateIso: item.dateIso,
        period: item.period,
        kind: item.kind,
        title: item.title,
        location: item.location,
        people: item.people,
        status: item.status,
        outcome: outcomeParts.join(' · '),
        highlight: Boolean(item.highlight && item.status !== 'cancelled'),
        source: item.kind === 'impromptu' ? 'personal_impromptu' : 'personal_planner',
        updatedAtMs: nowMs,
      },
      nowMs
    );
  }

  function resolvePersonalConflictsWithWork(lifeState, nowMs) {
    if (!lifeState || !lifeState.dayBrief || !Array.isArray(lifeState.dayBrief.personalPlan)) {
      return false;
    }
    const p = getParisParts(nowMs);
    const activeWork = (lifeState.missions || []).filter(
      (m) =>
        m &&
        m.dateIso === p.isoDate &&
        (m.status === 'accepted' || m.status === 'in_service' || m.status === 'completed')
    );
    if (activeWork.length === 0) return false;

    let changed = false;
    for (let i = 0; i < lifeState.dayBrief.personalPlan.length; i += 1) {
      const item = lifeState.dayBrief.personalPlan[i];
      if (!item || item.dateIso !== p.isoDate) continue;
      if (item.status === 'done' || item.status === 'cancelled' || item.status === 'changed') continue;

      const overlaps = activeWork.some((w) => {
        const wStart = isSafeEpochMs(w.startMs) ? Number(w.startMs) - 55 * 60000 : 0;
        const wEnd = isSafeEpochMs(w.endMs) ? Number(w.endMs) + 30 * 60000 : 0;
        return wStart && wEnd && item.startMs < wEnd && wStart < item.endMs;
      });
      if (overlaps) {
        item.status = 'cancelled';
        item.impromptuNote = 'Annulé : mission d’intérim acceptée sur ce créneau';
        if (
          lifeState.dayBrief.chosenActivity &&
          lifeState.dayBrief.chosenActivity.id === item.id
        ) {
          lifeState.dayBrief.chosenActivity = null;
        }
        syncPersonalPlanToLifeLog(lifeState, item, nowMs);
        changed = true;
      }
    }
    return changed;
  }

  function syncPersonalActivitiesWithClock(lifeState, nowMs) {
    if (!lifeState || !lifeState.dayBrief || !Array.isArray(lifeState.dayBrief.personalPlan)) {
      return false;
    }
    let changed = false;
    for (let i = 0; i < lifeState.dayBrief.personalPlan.length; i += 1) {
      const item = lifeState.dayBrief.personalPlan[i];
      if (!item) continue;
      if (item.status === 'cancelled' || item.status === 'changed' || item.status === 'done') continue;

      if (item.endMs && nowMs >= item.endMs) {
        item.status = 'done';
        syncPersonalPlanToLifeLog(lifeState, item, nowMs);
        changed = true;
      } else if (item.startMs && nowMs >= item.startMs && item.status !== 'in_progress') {
        item.status = 'in_progress';
        syncPersonalPlanToLifeLog(lifeState, item, nowMs);
        changed = true;
      }
    }

    // Aligne chosenActivity avec l'activité personnelle active/principale du jour
    const todayItems = lifeState.dayBrief.personalPlan.filter(
      (item) => item && item.dateIso === lifeState.dateIso && item.status !== 'cancelled' && item.status !== 'changed'
    );
    const activeOrNext =
      todayItems.find((x) => x.status === 'in_progress') ||
      todayItems.find((x) => x.status === 'planned') ||
      todayItems[todayItems.length - 1];
    if (activeOrNext) {
      lifeState.dayBrief.chosenActivity = {
        id: activeOrNext.id,
        label: activeOrNext.title,
        category: activeOrNext.category,
        status: activeOrNext.status === 'in_progress' ? 'in_progress' : activeOrNext.status === 'done' ? 'done' : 'planned',
        basedOnWeather: activeOrNext.basedOnWeather || 'Saint-Pierre-des-Corps',
        startedAtMs: activeOrNext.status === 'in_progress' || activeOrNext.status === 'done' ? activeOrNext.startMs : null,
        completedAtMs: activeOrNext.status === 'done' ? activeOrNext.endMs : null,
      };
    }

    return changed;
  }

  /**
   * Planifie de façon réaliste les activités personnelles et sociales de la journée :
   * - Respecte les missions pro, la météo de Saint-Pierre-des-Corps, le jour de semaine et l'aisance
   * - Évite les journées artificiellement surchargées (certaines journées restent calmes à la maison)
   * - Anti-répétition contre les 7 derniers jours de `lifeLog`
   * - Jamais de fabrication rétroactive d'activité déjà terminée lors d'une ouverture tardive
   */
  function planPersonalDay(lifeStateInput, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const p = getParisParts(nowMs);
    const lifeState =
      lifeStateInput && typeof lifeStateInput === 'object' && lifeStateInput.dayBrief
        ? lifeStateInput
        : sanitizePersistedLifeState(lifeStateInput, nowMs);

    if (lifeState.dayBrief.personalPlannedDateIso === p.isoDate) {
      return { lifeState, planned: lifeState.dayBrief.personalPlan || [], changed: false };
    }

    lifeState.dayBrief.personalPlannedDateIso = p.isoDate;
    lifeState.dayBrief.personalPlan = [];

    const wInfo = analyzeSpdcWeather(options.weather);
    const weekday = getParisWeekdayIndex(p.isoDate);
    const isWeekend = weekday === 0 || weekday === 6;
    const comfort = computeResourceComfort(lifeState, p.isoDate);
    const fatigue = lifeState.dayBrief.fatigueLevel || 'normale';
    const todayWorkCount = countCommittedMissionsOnDate(lifeState, p.isoDate);

    // Créneaux libres futurs uniquement (aucune activité déjà terminée avant nowMs !)
    const freeWindows = getFreePersonalWindows(lifeState, p.isoDate, options).filter(
      (win) => win.endMs > nowMs
    );
    if (freeWindows.length === 0) {
      return { lifeState, planned: [], changed: true };
    }

    const rng = createDeterministicRng(p.isoDate + '|personal-plan|' + todayWorkCount);
    let targetCount = 0;
    let isCalmDay = false;

    if (todayWorkCount >= 2 || (todayWorkCount === 1 && fatigue === 'fatiguee')) {
      targetCount = rng() < 0.5 ? 1 : 0; // récupération calme ou rien d'imposé
      isCalmDay = true;
    } else if (todayWorkCount === 1) {
      targetCount = rng() < 0.55 ? 1 : 0;
    } else {
      const densityRoll = rng();
      if (densityRoll < 0.14) {
        targetCount = 0; // vraie journée calme sans activité imposée
        isCalmDay = true;
      } else if (densityRoll < 0.32) {
        targetCount = 1; // journée calme sans surcharge
        isCalmDay = true;
      } else if (densityRoll < (isWeekend ? 0.64 : 0.74)) {
        targetCount = 1;
      } else {
        targetCount = Math.min(2, freeWindows.length);
      }
    }

    if (targetCount === 0) {
      return { lifeState, planned: [], changed: true };
    }

    const recentCtx = getRecentPersonalContext(lifeState, p.isoDate);
    const forceCalmOnly = todayWorkCount >= 2 || (todayWorkCount === 1 && fatigue === 'fatiguee');

    function matchesWeatherAndContext(tpl, period) {
      if (!tpl.preferredPeriods.includes(period)) return false;
      if (Array.isArray(tpl.weekdays) && !tpl.weekdays.includes(weekday)) return false;
      if (forceCalmOnly && tpl.kind !== 'home' && tpl.category !== 'rest') return false;
      if (comfort === 'serre' && tpl.costTier === 'moderate') return false;

      if (wInfo.isRainOrStorm || wInfo.isColdOrWindy) {
        if (tpl.weatherFit === 'outdoor') return false;
      } else if (wInfo.isHeatwave) {
        if (tpl.weatherFit === 'outdoor' && period === 'apres_midi') return false;
      } else if (!wInfo.current) {
        // Sans météo connue, autoriser polyvalent et intérieur/quartier
        if (tpl.weatherFit === 'outdoor' && tpl.kind === 'outing' && rng() < 0.5) return false;
      }
      return true;
    }

    // Sélectionner les fenêtres à remplir (privilégier l'après-midi ou soirée si dispo)
    const chosenWindows =
      targetCount === 1
        ? [freeWindows.find((w) => w.period === 'apres_midi') || freeWindows[0]]
        : freeWindows.slice(0, 2);

    const pickedItems = [];
    const usedKeysToday = new Set();
    const usedPeopleToday = new Set();

    // Une journée calme reste à la maison / petites courses plutôt que sortie sociale lourde
    const calmDayBias = isCalmDay || (todayWorkCount === 0 && targetCount === 1 && rng() < 0.22);

    for (let i = 0; i < chosenWindows.length; i += 1) {
      const win = chosenWindows[i];
      let pool = PERSONAL_ACTIVITY_CATALOG.filter((tpl) => {
        if (usedKeysToday.has(tpl.key)) return false;
        if (!matchesWeatherAndContext(tpl, win.period)) return false;
        if (calmDayBias && (tpl.kind === 'social' || tpl.category === 'shopping')) return false;
        if (Array.isArray(tpl.people) && tpl.people.some((person) => usedPeopleToday.has(person))) {
          return false;
        }
        return true;
      });

      // Exclure ce qui a déjà été fait dans les 7 derniers jours
      const antiRepeatPool = pool.filter(
        (tpl) =>
          !recentCtx.recentTitles.has(normalizeText(tpl.title)) &&
          !(Array.isArray(tpl.people) && tpl.people.length > 0 && tpl.people.every((per) => recentCtx.recentPeople.slice(0, 2).includes(per)))
      );
      if (antiRepeatPool.length > 0) {
        pool = antiRepeatPool;
      } else {
        const nonTitleDup = pool.filter((tpl) => !recentCtx.recentTitles.has(normalizeText(tpl.title)));
        if (nonTitleDup.length > 0) pool = nonTitleDup;
      }

      if (pool.length === 0) continue;

      // En week-end / beau temps, donner un poids naturel aux sorties/amies/Noémie sans exclure le reste
      const weightedPool = [];
      for (let j = 0; j < pool.length; j += 1) {
        const tpl = pool[j];
        let weight = 1;
        if (tpl.people && tpl.people.includes('Noémie')) weight += 1;
        if (isWeekend && tpl.kind === 'social') weight += 1;
        if (wInfo.isGoodOutdoor && tpl.weatherFit === 'outdoor') weight += 1;
        if (todayWorkCount === 1 && tpl.kind === 'home') weight += 1;
        for (let k = 0; k < weight; k += 1) weightedPool.push(tpl);
      }

      const selected = weightedPool[Math.floor(rng() * weightedPool.length) % weightedPool.length];
      usedKeysToday.add(selected.key);
      if (Array.isArray(selected.people)) {
        selected.people.forEach((per) => usedPeopleToday.add(per));
      }

      const item = buildPersonalItemFromCatalog(selected, win, p.isoDate, wInfo.weatherTag);
      if (item.startMs <= nowMs && nowMs < item.endMs) {
        item.status = 'in_progress';
      }
      pickedItems.push(item);
      syncPersonalPlanToLifeLog(lifeState, item, nowMs);
    }

    lifeState.dayBrief.personalPlan = pickedItems;
    syncPersonalActivitiesWithClock(lifeState, nowMs);
    return { lifeState, planned: pickedItems, changed: pickedItems.length > 0 };
  }

  /**
   * Applique un imprévu spontané sur le programme personnel sans créer de contradictions dans lifeLog :
   * - Marque toute activité remplacée comme 'changed' ou 'cancelled' dans personalPlan ET dans lifeLog
   * - Ajoute l'activité de rechange (ou imprévue) en conservant la traçabilité (`replacedFromId`)
   */
  function applyImpromptuChange(lifeStateInput, impromptuSpec, nowInput) {
    if (!lifeStateInput || !impromptuSpec || typeof impromptuSpec !== 'object') {
      return { lifeState: lifeStateInput, changed: false, affectedItem: null, newItem: null };
    }
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const lifeState =
      lifeStateInput.dayBrief && Array.isArray(lifeStateInput.lifeLog)
        ? lifeStateInput
        : sanitizePersistedLifeState(lifeStateInput, nowMs);

    if (!Array.isArray(lifeState.dayBrief.personalPlan)) {
      lifeState.dayBrief.personalPlan = [];
    }

    const mode = String(impromptuSpec.type || 'replace').toLowerCase().trim(); // 'cancel' | 'replace' | 'add' | 'weather_pivot'
    const reason = String(impromptuSpec.reason || 'Changement de programme spontané').trim().slice(0, 180);
    const targetPeriod = VALID_LOG_PERIODS.has(impromptuSpec.period) ? impromptuSpec.period : '';

    let affectedItem = null;
    if (impromptuSpec.targetId) {
      affectedItem = lifeState.dayBrief.personalPlan.find((x) => x && x.id === impromptuSpec.targetId) || null;
    } else if (targetPeriod) {
      affectedItem =
        lifeState.dayBrief.personalPlan.find(
          (x) =>
            x &&
            x.dateIso === p.isoDate &&
            x.period === targetPeriod &&
            (x.status === 'planned' || x.status === 'in_progress')
        ) || null;
    } else if (mode !== 'add') {
      affectedItem =
        lifeState.dayBrief.personalPlan.find(
          (x) => x && x.dateIso === p.isoDate && (x.status === 'planned' || x.status === 'in_progress')
        ) || null;
    }

    // Ne jamais modifier rétroactivement une activité déjà terminée ('done')
    if (affectedItem && affectedItem.status === 'done') {
      return { lifeState, changed: false, affectedItem: null, newItem: null };
    }

    let changed = false;
    if (affectedItem) {
      affectedItem.status = mode === 'cancel' ? 'cancelled' : 'changed';
      affectedItem.impromptuNote = reason;
      syncPersonalPlanToLifeLog(lifeState, affectedItem, nowMs);
      changed = true;
    }

    let newItem = null;
    if (mode !== 'cancel' && impromptuSpec.replacement && typeof impromptuSpec.replacement === 'object') {
      const rep = impromptuSpec.replacement;
      const period = VALID_LOG_PERIODS.has(rep.period)
        ? rep.period
        : (affectedItem && affectedItem.period) || targetPeriod || 'apres_midi';
      const startTime =
        normalizeTimeHHMM(rep.startTime) ||
        (affectedItem ? affectedItem.startTime : period === 'matin' ? '10:00' : period === 'soiree' ? '19:45' : '15:15');
      const endTime =
        normalizeTimeHHMM(rep.endTime) ||
        (affectedItem ? affectedItem.endTime : period === 'matin' ? '11:30' : period === 'soiree' ? '21:30' : '17:00');
      const startMs = parisDateTimeToEpochMs(p.isoDate, startTime);
      const endMs = parisDateTimeToEpochMs(p.isoDate, endTime);

      // Chronologie : ne jamais créer un imprévu déjà expiré dans le passé
      if (endMs && endMs > nowMs) {
        const suffix = normalizeText(rep.title || 'imprevu').replace(/\s+/g, '-').slice(0, 20) || 'imprevu';
        const id = String(rep.id || ('pers-imp-' + p.isoDate + '-' + period + '-' + suffix)).slice(0, 90);
        newItem = sanitizePersonalPlanItem(
          {
            id,
            catalogKey: rep.catalogKey || '',
            dateIso: p.isoDate,
            period,
            kind: VALID_LOG_KINDS.has(rep.kind) ? rep.kind : 'impromptu',
            category: rep.category || 'indoor',
            title: rep.title,
            location: rep.location || 'Saint-Pierre-des-Corps / Tours',
            people: Array.isArray(rep.people) ? rep.people : [],
            startTime,
            endTime,
            startMs,
            endMs,
            status: startMs && nowMs >= startMs ? 'in_progress' : 'planned',
            blocksCall: Boolean(rep.blocksCall),
            highlight: rep.highlight !== false,
            basedOnWeather: rep.basedOnWeather || (affectedItem && affectedItem.basedOnWeather) || 'Saint-Pierre-des-Corps',
            impromptuNote: reason,
            replacedFromId: affectedItem ? affectedItem.id : '',
            logId: 'log-' + id,
          },
          p.isoDate
        );
        if (newItem) {
          lifeState.dayBrief.personalPlan.push(newItem);
          lifeState.dayBrief.personalPlan = lifeState.dayBrief.personalPlan.slice(-4);
          syncPersonalPlanToLifeLog(lifeState, newItem, nowMs);
          changed = true;
        }
      }
    }

    if (changed) {
      syncPersonalActivitiesWithClock(lifeState, nowMs);
    }

    return { lifeState, changed, affectedItem, newItem };
  }

  function evaluateAutonomousImpromptu(lifeState, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const p = getParisParts(nowMs);
    if (!lifeState || !lifeState.dayBrief) return { changed: false };
    if (isSleepWindow(nowMs)) return { changed: false };

    const plan = Array.isArray(lifeState.dayBrief.personalPlan) ? lifeState.dayBrief.personalPlan : [];
    const wInfo = analyzeSpdcWeather(options.weather);
    const appliedKeys = Array.isArray(lifeState.dayBrief.impromptuAppliedKeys)
      ? lifeState.dayBrief.impromptuAppliedKeys
      : [];

    // 1) Imprévu météo réel : une sortie extérieure encore 'planned' est compromise par pluie/vent/froid
    const weatherKey = p.isoDate + '|weather_pivot';
    if ((wInfo.isRainOrStorm || wInfo.isColdOrWindy) && !appliedKeys.includes(weatherKey)) {
      const outdoorPlanned = plan.find(
        (item) =>
          item &&
          item.dateIso === p.isoDate &&
          item.status === 'planned' &&
          item.category === 'outdoor' &&
          item.endMs > nowMs
      );
      if (outdoorPlanned) {
        const fallbackCandidates = PERSONAL_ACTIVITY_CATALOG.filter(
          (tpl) =>
            (tpl.weatherFit === 'indoor' || tpl.weatherFit === 'any') &&
            tpl.category !== 'outdoor' &&
            tpl.preferredPeriods.includes(outdoorPlanned.period)
        );
        const rngW = createDeterministicRng(p.isoDate + '|weather-fallback');
        const picked =
          fallbackCandidates[Math.floor(rngW() * fallbackCandidates.length) % Math.max(1, fallbackCandidates.length)];
        const res = applyImpromptuChange(
          lifeState,
          {
            type: 'weather_pivot',
            targetId: outdoorPlanned.id,
            reason: 'Changement météo à Saint-Pierre-des-Corps (' + wInfo.weatherTag + ') : repli à l’abri.',
            replacement: picked
              ? {
                  catalogKey: picked.key,
                  kind: picked.kind === 'social' ? 'social' : 'impromptu',
                  category: picked.category,
                  title: picked.title,
                  location: picked.location,
                  people: picked.people,
                  period: outdoorPlanned.period,
                  startTime: outdoorPlanned.startTime,
                  endTime: outdoorPlanned.endTime,
                  blocksCall: picked.blocksCall,
                  basedOnWeather: wInfo.weatherTag,
                }
              : null,
          },
          nowMs
        );
        lifeState.dayBrief.impromptuAppliedKeys = [...appliedKeys, weatherKey].slice(-10);
        return { changed: res.changed, trigger: 'weather_pivot', result: res };
      }
    }

    // 2) Imprévu spontané (annulation d'une amie OU invitation de dernière minute), au plus 1 fois/jour
    const dailyKey = p.isoDate + '|daily_impromptu';
    if (appliedKeys.includes(dailyKey)) return { changed: false };
    if (p.hour < 10 || p.hour >= 20) return { changed: false };

    const rng = createDeterministicRng(p.isoDate + '|impromptu-roll');
    if (rng() >= 0.25) {
      lifeState.dayBrief.impromptuAppliedKeys = [...appliedKeys, dailyKey].slice(-10);
      return { changed: false };
    }

    const futurePlanned = plan.find(
      (item) => item && item.dateIso === p.isoDate && item.status === 'planned' && item.startMs > nowMs
    );

    if (futurePlanned && futurePlanned.kind === 'social' && futurePlanned.people.length > 0 && rng() < 0.5) {
      const friendName = futurePlanned.people[0];
      const soloFallback = PERSONAL_ACTIVITY_CATALOG.find(
        (tpl) => tpl.people.length === 0 && tpl.weatherFit !== 'outdoor' && tpl.preferredPeriods.includes(futurePlanned.period)
      );
      const res = applyImpromptuChange(
        lifeState,
        {
          type: 'replace',
          targetId: futurePlanned.id,
          reason: friendName + ' a eu un empêchement de dernière minute — plan improvisé à la place.',
          replacement: soloFallback
            ? {
                catalogKey: soloFallback.key,
                kind: 'impromptu',
                category: soloFallback.category,
                title: soloFallback.title,
                location: soloFallback.location,
                people: [],
                period: futurePlanned.period,
                startTime: futurePlanned.startTime,
                endTime: futurePlanned.endTime,
                blocksCall: false,
                basedOnWeather: wInfo.weatherTag,
              }
            : null,
        },
        nowMs
      );
      lifeState.dayBrief.impromptuAppliedKeys = [...appliedKeys, dailyKey].slice(-10);
      return { changed: res.changed, trigger: 'friend_cancel', result: res };
    }

    if (futurePlanned && futurePlanned.kind === 'home') {
      const spontaneousPool = PERSONAL_ACTIVITY_CATALOG.filter(
        (tpl) =>
          tpl.kind === 'social' &&
          tpl.preferredPeriods.includes(futurePlanned.period) &&
          (!wInfo.isRainOrStorm || tpl.weatherFit !== 'outdoor')
      );
      if (spontaneousPool.length > 0) {
        const picked = spontaneousPool[Math.floor(rng() * spontaneousPool.length) % spontaneousPool.length];
        const res = applyImpromptuChange(
          lifeState,
          {
            type: 'replace',
            targetId: futurePlanned.id,
            reason:
              (picked.people[0] || 'Une amie') +
              ' lui a écrit au dernier moment — elle a accepté sur un coup de tête.',
            replacement: {
              catalogKey: picked.key,
              kind: 'impromptu',
              category: picked.category,
              title: picked.title,
              location: picked.location,
              people: picked.people,
              period: futurePlanned.period,
              startTime: futurePlanned.startTime,
              endTime: futurePlanned.endTime,
              blocksCall: picked.blocksCall,
              basedOnWeather: wInfo.weatherTag,
            },
          },
          nowMs
        );
        lifeState.dayBrief.impromptuAppliedKeys = [...appliedKeys, dailyKey].slice(-10);
        return { changed: res.changed, trigger: 'spontaneous_invite', result: res };
      }
    }

    lifeState.dayBrief.impromptuAppliedKeys = [...appliedKeys, dailyKey].slice(-10);
    return { changed: false };
  }

  function runAutonomousPersonalCycle(lifeStateInput, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const lifeState =
      lifeStateInput && typeof lifeStateInput === 'object' && lifeStateInput.dayBrief
        ? lifeStateInput
        : sanitizePersistedLifeState(lifeStateInput, nowMs);

    let changed = false;
    if (resolvePersonalConflictsWithWork(lifeState, nowMs)) changed = true;
    const planRes = planPersonalDay(lifeState, options);
    if (planRes.changed) changed = true;
    if (syncPersonalActivitiesWithClock(lifeState, nowMs)) changed = true;
    const impRes = evaluateAutonomousImpromptu(lifeState, options);
    if (impRes.changed) changed = true;
    if (syncPersonalActivitiesWithClock(lifeState, nowMs)) changed = true;

    return {
      lifeState,
      changed,
      personalPlan: lifeState.dayBrief.personalPlan || [],
      impromptu: impRes.changed ? impRes : null,
    };
  }

  function getPersonalTimelinePhase(lifeState, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const plan =
      lifeState && lifeState.dayBrief && Array.isArray(lifeState.dayBrief.personalPlan)
        ? lifeState.dayBrief.personalPlan
        : [];
    const active = plan.find(
      (item) =>
        item &&
        item.dateIso === p.isoDate &&
        item.status === 'in_progress' &&
        (!item.startMs || nowMs >= item.startMs) &&
        (!item.endMs || nowMs < item.endMs)
    );
    if (!active) return null;

    if (active.blocksCall) {
      return {
        kind: 'personal_cinema',
        item: active,
        state: 'busy',
        canSms: true,
        canCall: false,
        phaseId: 'personal_cinema',
        phaseLabel: active.title,
        reason:
          active.title +
          ' (' +
          active.startTime +
          '–' +
          active.endTime +
          ') — petits SMS discrets possibles, appel impossible pendant la séance.',
      };
    }

    return {
      kind: 'personal_activity',
      item: active,
      state: 'available',
      canSms: true,
      canCall: true,
      phaseId: 'personal_activity',
      phaseLabel: active.title,
      reason: active.title + ' (' + active.location + ') — disponible par SMS ou appel.',
    };
  }

  function getParisWeekdayIndex(isoDate) {
    if (!isValidIsoDate(isoDate)) return null;
    const [y, m, d] = String(isoDate).trim().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  }

  /**
   * Calcule la fenêtre matinale variable de contact de l'agence autour de 08 h (07:50–08:25 Europe/Paris).
   */
  function getDailyAgencyContactWindow(dayIso) {
    if (!isValidIsoDate(dayIso)) return null;
    const rng = createDeterministicRng(dayIso + '|agency-contact-window');
    const totalMinutes = 7 * 60 + 50 + Math.floor(rng() * 36); // 07:50 .. 08:25
    const hh = Math.floor(totalMinutes / 60);
    const mm = totalMinutes % 60;
    const hhmm = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    return {
      dateIso: dayIso,
      hhmm,
      contactMs: parisDateTimeToEpochMs(dayIso, hhmm),
    };
  }

  function computeDaysWithoutWorkEffective(lifeState, todayIso) {
    const gap = computeWorkGapDays(lifeState, todayIso);
    if (gap.consecutiveDaysWithoutWork !== null) {
      return gap.consecutiveDaysWithoutWork;
    }
    const log = lifeState && Array.isArray(lifeState.lifeLog) ? lifeState.lifeLog : [];
    let earliestAgencyIso = '';
    for (let i = 0; i < log.length; i += 1) {
      const entry = log[i];
      if (!entry || entry.kind !== 'agency' || !isValidIsoDate(entry.dateIso)) continue;
      if (entry.dateIso <= todayIso && (!earliestAgencyIso || entry.dateIso < earliestAgencyIso)) {
        earliestAgencyIso = entry.dateIso;
      }
    }
    if (!earliestAgencyIso) return 0;
    const diff = diffDaysIso(earliestAgencyIso, todayIso);
    return diff !== null && diff >= 0 ? diff : 0;
  }

  function missionsOverlapInTime(a, b, bufferMinutes = 40) {
    if (!a || !b || a.dateIso !== b.dateIso) return false;
    const aStart = isSafeEpochMs(a.startMs)
      ? Number(a.startMs)
      : parisDateTimeToEpochMs(a.dateIso, a.startTime);
    const aEnd = isSafeEpochMs(a.endMs)
      ? Number(a.endMs)
      : parisDateTimeToEpochMs(a.dateIso, a.endTime);
    const bStart = isSafeEpochMs(b.startMs)
      ? Number(b.startMs)
      : parisDateTimeToEpochMs(b.dateIso, b.startTime);
    const bEnd = isSafeEpochMs(b.endMs)
      ? Number(b.endMs)
      : parisDateTimeToEpochMs(b.dateIso, b.endTime);
    if (!aStart || !aEnd || !bStart || !bEnd) {
      return a.slot === b.slot;
    }
    const bufMs = Math.max(0, Number(bufferMinutes) || 0) * 60000;
    return aStart < bEnd + bufMs && bStart < aEnd + bufMs;
  }

  function hasActiveUserEventConflict(events, dateIso, startMs, endMs) {
    if (!Array.isArray(events) || !dateIso || !startMs || !endMs) return null;
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev || typeof ev !== 'object') continue;
      if (ev.status !== 'planned' && ev.status !== 'in_progress' && ev.status !== 'postponed') {
        continue;
      }
      if (ev.scheduledDate !== dateIso) continue;
      const evTime = normalizeTimeHHMM(ev.scheduledTime);
      if (!evTime) continue;
      const evStart = parisDateTimeToEpochMs(dateIso, evTime);
      if (!evStart) continue;
      const evDurMin = Math.max(30, Math.min(240, Number(ev.durationMinutes) || 90));
      const evEnd = evStart + evDurMin * 60000;
      const padMs = 30 * 60000;
      if (startMs < evEnd + padMs && evStart < endMs + padMs) {
        return ev.title ? String(ev.title).trim().slice(0, 80) : 'événement personnel';
      }
    }
    return null;
  }

  function computeRecentConsecutiveWorkedDays(lifeState, refIso) {
    const completed = collectCompletedMissionEntries(lifeState);
    const workedDates = new Set(completed.map((c) => c.dateIso));
    let streak = 0;
    for (let offset = 1; offset <= 7; offset += 1) {
      const d = addDaysToIsoDate(refIso, -offset);
      if (workedDates.has(d)) {
        streak += 1;
      } else {
        break;
      }
    }
    return streak;
  }

  function countCommittedMissionsOnDate(lifeState, dateIso) {
    const missions = lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [];
    let count = 0;
    for (let i = 0; i < missions.length; i += 1) {
      const m = missions[i];
      if (
        m &&
        m.dateIso === dateIso &&
        (m.status === 'accepted' || m.status === 'in_service' || m.status === 'completed')
      ) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Évalue de manière autonome et cohérente une proposition de mission.
   * RÈGLE CHRONOLOGIQUE CRITIQUE : jamais d'acceptation rétroactive si l'heure de début
   * ou l'échéance de réponse est déjà dépassée à `nowMs`.
   */
  function evaluateMissionOffer(lifeState, offerInput, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const p = getParisParts(nowMs);
    const offer = sanitizeMission(offerInput, p.isoDate);
    if (!offer) {
      return { decision: 'expired', reason: 'Proposition invalide ou incomplète.' };
    }

    const startMs = isSafeEpochMs(offer.startMs)
      ? Number(offer.startMs)
      : parisDateTimeToEpochMs(offer.dateIso, offer.startTime);
    const endMs = isSafeEpochMs(offer.endMs)
      ? Number(offer.endMs)
      : parisDateTimeToEpochMs(offer.dateIso, offer.endTime);

    if (!startMs || nowMs >= startMs) {
      return {
        decision: 'expired',
        reason: 'Proposition manquée : le créneau de début (' + offer.startTime + ') était déjà passé avant réponse.',
      };
    }

    if (isSafeEpochMs(offer.responseDeadlineMs) && nowMs > Number(offer.responseDeadlineMs)) {
      return {
        decision: 'expired',
        reason: 'Proposition expirée : le délai de confirmation de l’agence était dépassé.',
      };
    }

    const activeMissions = (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : []).filter(
      (m) =>
        m &&
        m.id !== offer.id &&
        (m.status === 'accepted' || m.status === 'in_service' || m.status === 'completed')
    );

    const conflictingMission = activeMissions.find((m) => missionsOverlapInTime(m, offer, 40));
    if (conflictingMission) {
      return {
        decision: 'declined',
        reason: 'Créneau incompatible avec une mission déjà prévue (' + conflictingMission.venue + ').',
      };
    }

    const eventConflict = hasActiveUserEventConflict(options.events, offer.dateIso, startMs, endMs);
    if (eventConflict) {
      return {
        decision: 'declined',
        reason: 'Préfère garder ce créneau libre pour un moment déjà prévu (' + eventConflict + ').',
      };
    }

    // Si Pauline dort ou est actuellement occupée/indisponible mais que l'échéance n'est pas passée,
    // elle peut différer sa réponse lorsqu'elle exécute le cycle autonome.
    if (options.allowDefer === true) {
      const inServiceNow = activeMissions.some((m) => m.status === 'in_service');
      const manualBlocked =
        lifeState &&
        lifeState.manualAvailability &&
        lifeState.manualAvailability.state === 'unavailable';
      const sleepNow = isSleepWindow(nowMs);
      if (sleepNow || inServiceNow || manualBlocked) {
        const manualUntil =
          manualBlocked && isSafeEpochMs(lifeState.manualAvailability.untilMs)
            ? Number(lifeState.manualAvailability.untilMs)
            : 0;
        if (!offer.responseDeadlineMs || nowMs + 15 * 60000 < offer.responseDeadlineMs) {
          if (!manualBlocked || !manualUntil || !offer.responseDeadlineMs || manualUntil < offer.responseDeadlineMs) {
            return {
              decision: 'deferred',
              reason: 'Pas disponible à cet instant précis, verra la proposition juste après.',
            };
          }
        }
        return {
          decision: 'declined',
          reason: 'Indisponible pour confirmer à temps avant la clôture de l’offre.',
        };
      }
    }

    const sameDayCommittedCount = countCommittedMissionsOnDate(lifeState, offer.dateIso);
    if (sameDayCommittedCount >= 2) {
      return {
        decision: 'declined',
        reason: 'Journée déjà complète avec deux services prévus.',
      };
    }

    const fatigue = lifeState && lifeState.dayBrief ? lifeState.dayBrief.fatigueLevel : 'normale';
    if (sameDayCommittedCount >= 1 && fatigue === 'fatiguee') {
      return {
        decision: 'declined',
        reason: 'Préfère éviter un deuxième service aujourd’hui pour récupérer.',
      };
    }

    const comfort = computeResourceComfort(lifeState, p.isoDate);
    const gapEffective = computeDaysWithoutWorkEffective(lifeState, p.isoDate);
    const streak = computeRecentConsecutiveWorkedDays(lifeState, offer.dateIso);

    if (streak >= 5 && comfort === 'confortable') {
      return {
        decision: 'declined',
        reason: 'Besoin d’une vraie pause après plusieurs journées de service d’affilée.',
      };
    }

    let acceptProb =
      comfort === 'serre'
        ? 0.88
        : comfort === 'equilibre'
          ? 0.72
          : 0.54;

    if (gapEffective >= 4) acceptProb += 0.1;
    if (fatigue === 'fatiguee') acceptProb -= 0.28;
    else if (fatigue === 'fraiche') acceptProb += 0.08;
    if (sameDayCommittedCount >= 1) acceptProb -= 0.25;
    if (offer.dateIso === p.isoDate && offer.slot === 'dinner' && comfort === 'confortable') {
      acceptProb -= 0.12;
    }
    if (streak >= 4) acceptProb -= 0.2;

    const catalogEntry = AGENCY_MISSION_CATALOG.find(
      (item) => normalizeText(item.venue) === normalizeText(offer.venue)
    );
    if (catalogEntry && Number.isFinite(catalogEntry.desirability)) {
      acceptProb += (catalogEntry.desirability - 0.7) * 0.4;
    }

    acceptProb = Math.max(0.15, Math.min(0.95, acceptProb));

    const rng = createDeterministicRng((offer.id || offer.venue) + '|decision|' + offer.dateIso);
    const roll = rng();

    if (roll < acceptProb) {
      const reason =
        comfort === 'serre' || gapEffective >= 3
          ? 'Belle occasion de reprendre du rythme et de rester active cette semaine.'
          : offer.dateIso === p.isoDate
            ? 'Créneau bien calé dans sa journée et poste adapté à son profil.'
            : 'Planning libre ce jour-là, mission cohérente avec son expérience en restauration.';
      return { decision: 'accepted', reason };
    }

    const declineReason =
      fatigue === 'fatiguee' || streak >= 3
        ? 'Préfère souffler un peu et garder son rythme sans s’épuiser.'
        : offer.slot === 'dinner'
          ? 'Horaires tardifs peu idéaux par rapport à son envie du moment.'
          : 'A choisi de laisser passer ce créneau, le rythme récent étant déjà satisfaisant.';
    return { decision: 'declined', reason: declineReason };
  }

  function buildAutonomousMissionOffer(lifeState, dayIso, contactMs, nowMs, options = {}) {
    const rng = createDeterministicRng(dayIso + '|offer-builder');
    const offsetRoll = rng();
    const targetOffset = offsetRoll < 0.46 ? 0 : offsetRoll < 0.84 ? 1 : 2;
    const targetDateIso =
      targetOffset === 0 ? dayIso : addDaysToIsoDate(dayIso, targetOffset);
    if (!isValidIsoDate(targetDateIso)) return null;

    const weekday = getParisWeekdayIndex(targetDateIso);
    const existingOnTarget = (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : []).filter(
      (m) =>
        m &&
        m.dateIso === targetDateIso &&
        (m.status === 'accepted' || m.status === 'in_service' || m.status === 'proposed')
    );
    if (existingOnTarget.filter((m) => m.status !== 'proposed').length >= 2) {
      return null;
    }

    const recentVenueKeys = new Set(
      (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [])
        .slice(0, 3)
        .map((m) => normalizeText(m.venue))
    );

    const eligible = AGENCY_MISSION_CATALOG.filter((tpl) => {
      if (Array.isArray(tpl.weekdays) && !tpl.weekdays.includes(weekday)) return false;
      if (targetOffset === 0 && tpl.allowSameDay === false) return false;
      const candStart = parisDateTimeToEpochMs(targetDateIso, tpl.startTime);
      const candEnd = parisDateTimeToEpochMs(targetDateIso, tpl.endTime);
      if (!candStart || !candEnd) return false;
      const probe = { dateIso: targetDateIso, slot: tpl.slot, startTime: tpl.startTime, endTime: tpl.endTime, startMs: candStart, endMs: candEnd };
      if (existingOnTarget.some((m) => missionsOverlapInTime(m, probe, 40))) return false;
      if (hasActiveUserEventConflict(options.events, targetDateIso, candStart, candEnd)) {
        return false;
      }
      return true;
    });

    if (eligible.length === 0) return null;

    const freshVenues = eligible.filter((tpl) => !recentVenueKeys.has(normalizeText(tpl.venue)));
    const pool = freshVenues.length > 0 ? freshVenues : eligible;
    const picked = pool[Math.floor(rng() * pool.length) % pool.length];

    const startMs = parisDateTimeToEpochMs(targetDateIso, picked.startTime);
    const endMs = parisDateTimeToEpochMs(targetDateIso, picked.endTime);
    if (!startMs || !endMs) return null;

    let responseDeadlineMs = null;
    if (targetOffset === 0) {
      const capAfterContact = contactMs + (picked.slot === 'dinner' ? 240 : 135) * 60000;
      responseDeadlineMs = Math.min(startMs - 45 * 60000, capAfterContact);
    } else {
      const eveningCap = parisDateTimeToEpochMs(dayIso, '19:30');
      responseDeadlineMs = Math.min(startMs - 120 * 60000, eveningCap || startMs - 120 * 60000);
    }

    const agencyPool =
      lifeState &&
      lifeState.agency &&
      lifeState.agency.activeSearchBroadened &&
      Array.isArray(lifeState.agency.backupAgenciesContacted) &&
      lifeState.agency.backupAgenciesContacted.length > 0 &&
      rng() < 0.35
        ? lifeState.agency.backupAgenciesContacted[
            Math.floor(rng() * lifeState.agency.backupAgenciesContacted.length) %
              lifeState.agency.backupAgenciesContacted.length
          ]
        : (lifeState && lifeState.agency && lifeState.agency.name) || DEFAULT_AGENCY_NAME;

    return {
      id: 'mission-auto-' + dayIso + '-' + targetDateIso + '-' + picked.key,
      dateIso: targetDateIso,
      slot: picked.slot,
      venue: picked.venue,
      venueType: picked.venueType,
      missionType: picked.missionType,
      agencyName: agencyPool,
      status: 'proposed',
      startTime: picked.startTime,
      endTime: picked.endTime,
      startMs,
      endMs,
      responseDeadlineMs,
      proposedAtMs: contactMs,
      canBriefSmsDuringService: picked.canBriefSmsDuringService,
      source: 'autonomous_agency',
      notes: 'Proposition matinale de ' + agencyPool + ' pour ' + (targetOffset === 0 ? 'aujourd’hui' : targetOffset === 1 ? 'demain' : 'après-demain') + '.',
    };
  }

  function runUnemploymentFollowUp(lifeState, nowMs, p) {
    if (!lifeState || !lifeState.agency) return null;
    const agency = lifeState.agency;
    if (agency.lastCheckDateIso !== p.isoDate) return null;
    if (agency.lastFollowUpDateIso === p.isoDate) return null;
    if (p.hour < 10 || (p.hour === 10 && p.minute < 30) || p.hour >= 19) return null;
    if (isSleepWindow(nowMs)) return null;
    if (
      lifeState.manualAvailability &&
      lifeState.manualAvailability.state === 'unavailable'
    ) {
      return null;
    }
    const inServiceNow = (lifeState.missions || []).some(
      (m) => m && m.dateIso === p.isoDate && m.status === 'in_service'
    );
    if (inServiceNow) return null;

    const hasUpcomingAccepted = (lifeState.missions || []).some(
      (m) =>
        m &&
        m.dateIso >= p.isoDate &&
        (m.status === 'accepted' || m.status === 'in_service')
    );
    if (hasUpcomingAccepted) return null;

    const effectiveGap = computeDaysWithoutWorkEffective(lifeState, p.isoDate);
    if (effectiveGap < 2) return null;

    const daysSinceLastFollowUp = agency.lastFollowUpDateIso
      ? diffDaysIso(agency.lastFollowUpDateIso, p.isoDate)
      : null;
    if (daysSinceLastFollowUp !== null && daysSinceLastFollowUp < 2) {
      return null;
    }

    if (effectiveGap >= 4) {
      const rng = createDeterministicRng(p.isoDate + '|broad-search');
      const pickedBackups = BACKUP_AGENCIES.slice(0, rng() < 0.5 ? 2 : 3);
      agency.activeSearchBroadened = true;
      agency.backupAgenciesContacted = Array.from(
        new Set([...(agency.backupAgenciesContacted || []), ...pickedBackups])
      ).slice(0, 5);
      agency.lastFollowUpDateIso = p.isoDate;
      agency.lastContactDateIso = p.isoDate;
      agency.lastContactAtMs = nowMs;
      agency.lastContactType = 'broadened_search';
      agency.lastOutcomeSummary =
        'Sans mission depuis ' +
        effectiveGap +
        ' jours : a relancé son agence, élargi aux agences de Tours (' +
        pickedBackups.slice(0, 2).join(', ') +
        ') et déposé des CV en boulangerie/brasserie.';

      recordLifeLogEntry(
        lifeState,
        {
          id: 'log-agency-followup-' + p.isoDate,
          dateIso: p.isoDate,
          period: p.hour < 12 ? 'matin' : 'apres_midi',
          kind: 'agency',
          title: 'Relance élargie & dépôt de CV (Tours / SPDC)',
          location: 'Tours & Saint-Pierre-des-Corps',
          status: 'done',
          outcome: agency.lastOutcomeSummary,
          highlight: true,
          source: 'autonomous_agency',
          updatedAtMs: nowMs,
        },
        nowMs
      );
      return { type: 'broadened_search', effectiveGap, summary: agency.lastOutcomeSummary };
    }

    agency.lastFollowUpDateIso = p.isoDate;
    agency.lastContactDateIso = p.isoDate;
    agency.lastContactAtMs = nowMs;
    agency.lastContactType = 'followup_call';
    agency.lastOutcomeSummary =
      'Sans mission depuis ' +
      effectiveGap +
      ' jours : a envoyé un message et appelé ' +
      agency.name +
      ' pour rappeler ses disponibilités.';

    recordLifeLogEntry(
      lifeState,
      {
        id: 'log-agency-followup-' + p.isoDate,
        dateIso: p.isoDate,
        period: p.hour < 12 ? 'matin' : 'apres_midi',
        kind: 'agency',
        title: 'Relance auprès de ' + agency.name,
        location: 'Tours',
        status: 'done',
        outcome: agency.lastOutcomeSummary,
        highlight: false,
        source: 'autonomous_agency',
        updatedAtMs: nowMs,
      },
      nowMs
    );
    return { type: 'followup_call', effectiveGap, summary: agency.lastOutcomeSummary };
  }

  /**
   * Exécute un cycle complet du moteur professionnel autonome pour l'instant `options.now`.
   * - Contact matinal variable autour de 08 h Europe/Paris
   * - Propositions irrégulières (avec jours sans offre) pour aujourd'hui, demain ou après-demain
   * - Décision autonome cohérente sans JAMAIS accepter rétroactivement une mission déjà passée
   * - Relances progressives après plusieurs jours sans travail
   */
  function runAutonomousWorkCycle(lifeStateInput, options = {}) {
    const nowMs = resolveNowMs(options.now);
    const p = getParisParts(nowMs);
    const lifeState =
      lifeStateInput && typeof lifeStateInput === 'object' && lifeStateInput.agency && Array.isArray(lifeStateInput.lifeLog)
        ? lifeStateInput
        : sanitizePersistedLifeState(lifeStateInput, nowMs);

    let changed = false;
    const preClock = syncMissionsWithClock(lifeState, nowMs);
    if (preClock.changed) {
      archiveFinishedMissions(lifeState, nowMs);
      changed = true;
    }

    // 1) Réévaluer d'éventuelles offres autonomes restées en attente ('proposed')
    let processedOffer = null;
    for (let i = 0; i < lifeState.missions.length; i += 1) {
      const m = lifeState.missions[i];
      if (!m || m.status !== 'proposed' || m.source !== 'autonomous_agency') continue;
      const decision = evaluateMissionOffer(lifeState, m, {
        now: nowMs,
        events: options.events,
        allowDefer: true,
      });
      if (decision.decision === 'deferred') continue;
      const updated = proposeOrUpdateMission(
        lifeState,
        {
          id: m.id,
          dateIso: m.dateIso,
          slot: m.slot,
          status: decision.decision,
          decisionReason: decision.reason,
        },
        nowMs
      );
      if (decision.decision === 'accepted' && updated) {
        recordLifeLogEntry(
          lifeState,
          {
            id: 'log-mission-' + updated.id,
            missionId: updated.id,
            dateIso: updated.dateIso,
            period: resolveLogPeriodFromSlotOrTime(updated.slot, updated.startTime),
            kind: 'mission',
            title: 'Mission intérim · ' + updated.venue,
            location: updated.venue,
            status: 'planned',
            outcome: 'Acceptée (' + updated.startTime + '–' + updated.endTime + ') · ' + decision.reason,
            highlight: false,
            source: 'autonomous_agency',
            updatedAtMs: nowMs,
          },
          nowMs
        );
      }
      processedOffer = { mission: updated || m, decision };
      changed = true;
    }

    // 2) Point matinal de l'agence autour de 08 h (uniquement pour aujourd'hui >= heure de contact)
    const windowInfo = getDailyAgencyContactWindow(p.isoDate);
    if (
      windowInfo &&
      lifeState.agency.lastCheckDateIso !== p.isoDate &&
      nowMs >= windowInfo.contactMs
    ) {
      lifeState.agency.lastCheckDateIso = p.isoDate;
      lifeState.agency.lastScheduledContactHHMM = windowInfo.hhmm;

      const weekday = getParisWeekdayIndex(p.isoDate);
      const gapEffective = computeDaysWithoutWorkEffective(lifeState, p.isoDate);
      const futureBooked = (lifeState.missions || []).filter(
        (m) => m && m.dateIso >= p.isoDate && (m.status === 'accepted' || m.status === 'in_service')
      ).length;

      let offerProb = weekday === 0 ? 0.24 : weekday === 6 ? 0.45 : 0.54;
      if (lifeState.agency.activeSearchBroadened || gapEffective >= 4) {
        offerProb += 0.16;
      }
      if (futureBooked >= 2) {
        offerProb -= 0.24;
      }
      offerProb = Math.max(0.15, Math.min(0.78, offerProb));

      const offerRoll = createDeterministicRng(p.isoDate + '|agency-offer-roll')();
      let candidate = null;
      if (offerRoll < offerProb) {
        candidate = buildAutonomousMissionOffer(lifeState, p.isoDate, windowInfo.contactMs, nowMs, options);
      }

      if (candidate) {
        const decision = evaluateMissionOffer(lifeState, candidate, {
          now: nowMs,
          events: options.events,
          allowDefer: true,
        });
        const targetStatus = decision.decision === 'deferred' ? 'proposed' : decision.decision;
        const stored = proposeOrUpdateMission(
          lifeState,
          {
            ...candidate,
            status: targetStatus,
            decisionReason: decision.reason,
          },
          nowMs
        );
        if (stored && candidate.proposedAtMs) {
          stored.proposedAtMs = candidate.proposedAtMs;
        }
        if (targetStatus === 'accepted' && stored) {
          recordLifeLogEntry(
            lifeState,
            {
              id: 'log-mission-' + stored.id,
              missionId: stored.id,
              dateIso: stored.dateIso,
              period: resolveLogPeriodFromSlotOrTime(stored.slot, stored.startTime),
              kind: 'mission',
              title: 'Mission intérim · ' + stored.venue,
              location: stored.venue,
              status: 'planned',
              outcome: 'Acceptée (' + stored.startTime + '–' + stored.endTime + ') · ' + decision.reason,
              highlight: false,
              source: 'autonomous_agency',
              updatedAtMs: nowMs,
            },
            nowMs
          );
        }

        lifeState.agency.lastContactDateIso = p.isoDate;
        lifeState.agency.lastContactAtMs = nowMs;
        lifeState.agency.lastContactType = 'mission_offer';
        lifeState.agency.lastOutcomeSummary =
          targetStatus === 'accepted'
            ? 'Offre reçue (' + candidate.venue + ' le ' + candidate.dateIso + ') — acceptée.'
            : targetStatus === 'declined'
              ? 'Offre reçue (' + candidate.venue + ' le ' + candidate.dateIso + ') — refusée (' + decision.reason + ').'
              : targetStatus === 'expired'
                ? 'Offre du matin (' + candidate.venue + ') manquée avant réouverture.'
                : 'Offre reçue (' + candidate.venue + ') — en attente de réponse.';
        processedOffer = { mission: stored, decision };
      } else {
        const silentNoCall = createDeterministicRng(p.isoDate + '|agency-no-offer-type')() < 0.6;
        lifeState.agency.lastContactDateIso = silentNoCall ? lifeState.agency.lastContactDateIso : p.isoDate;
        lifeState.agency.lastContactAtMs = silentNoCall ? lifeState.agency.lastContactAtMs : windowInfo.contactMs;
        lifeState.agency.lastContactType = 'no_offer';
        lifeState.agency.lastOutcomeSummary = silentNoCall
          ? 'Aucun appel ni mission proposée ce matin par l’agence.'
          : 'Message rapide de l’agence : rien à proposer pour le moment.';

        recordLifeLogEntry(
          lifeState,
          {
            id: 'log-agency-check-' + p.isoDate,
            dateIso: p.isoDate,
            period: 'matin',
            kind: 'agency',
            title: 'Point matin · Aucune mission proposée',
            location: lifeState.agency.name,
            status: 'done',
            outcome: lifeState.agency.lastOutcomeSummary,
            highlight: false,
            source: 'autonomous_agency',
            updatedAtMs: windowInfo.contactMs,
          },
          nowMs
        );
      }
      changed = true;
    }

    // 3) Relances progressives en cas de période sans travail
    const followUp = runUnemploymentFollowUp(lifeState, nowMs, p);
    if (followUp) {
      changed = true;
    }

    return {
      lifeState,
      changed,
      offer: processedOffer,
      followUp,
    };
  }

  function getMissionTimelinePhase(lifeState, nowInput) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const missions = lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [];
    const todayMissions = missions.filter((m) => m && (m.dateIso === p.isoDate || !m.dateIso));

    const inService = todayMissions.find((m) => m.status === 'in_service');
    if (inService) {
      const canSms = inService.canBriefSmsDuringService !== false;
      return {
        kind: 'in_service',
        mission: inService,
        state: canSms ? 'busy' : 'unavailable',
        canSms,
        canCall: false,
        phaseId: 'in_service',
        phaseLabel:
          'En service · ' + inService.venue + ' (' + inService.startTime + '–' + inService.endTime + ')',
        reason: canSms
          ? 'En plein service (' + inService.venue + ') : appel impossible, petits SMS possibles entre deux moments.'
          : 'En plein coup de feu (' + inService.venue + ') : indisponible pour répondre.',
      };
    }

    const acceptedToday = todayMissions
      .filter((m) => m.status === 'accepted')
      .map((m) => {
        const startMs = isSafeEpochMs(m.startMs)
          ? Number(m.startMs)
          : parisDateTimeToEpochMs(m.dateIso || p.isoDate, m.startTime);
        return { mission: m, startMs };
      })
      .filter((item) => Boolean(item.startMs))
      .sort((a, b) => a.startMs - b.startMs);

    for (let i = 0; i < acceptedToday.length; i += 1) {
      const { mission, startMs } = acceptedToday[i];
      if (nowMs >= startMs - 20 * 60000 && nowMs < startMs) {
        return {
          kind: 'mission_commute',
          mission,
          state: 'busy',
          canSms: true,
          canCall: false,
          phaseId: 'mission_commute',
          phaseLabel: 'Trajet vers ' + mission.venue + ' (' + mission.startTime + ')',
          reason:
            'En route ou tout juste arrivée pour son service à ' +
            mission.venue +
            ' (' +
            mission.startTime +
            ') — petits SMS possibles, appel impossible.',
        };
      }
      if (nowMs >= startMs - 50 * 60000 && nowMs < startMs - 20 * 60000) {
        return {
          kind: 'mission_prep',
          mission,
          state: 'available',
          canSms: true,
          canCall: true,
          phaseId: 'mission_prep',
          phaseLabel: 'Préparation avant service · ' + mission.venue + ' (' + mission.startTime + ')',
          reason:
            'Se prépare tranquillement chez elle avant de partir pour ' +
            mission.venue +
            ' (début à ' +
            mission.startTime +
            ') — disponible par SMS ou appel.',
        };
      }
    }

    const completedToday = todayMissions
      .filter((m) => m.status === 'completed')
      .map((m) => {
        const endMs = isSafeEpochMs(m.endMs)
          ? Number(m.endMs)
          : parisDateTimeToEpochMs(m.dateIso || p.isoDate, m.endTime);
        return { mission: m, endMs };
      })
      .filter((item) => Boolean(item.endMs))
      .sort((a, b) => b.endMs - a.endMs);

    for (let i = 0; i < completedToday.length; i += 1) {
      const { mission, endMs } = completedToday[i];
      if (nowMs >= endMs && nowMs < endMs + 25 * 60000) {
        return {
          kind: 'mission_return',
          mission,
          state: 'available',
          canSms: true,
          canCall: true,
          phaseId: 'mission_return',
          phaseLabel: 'Retour de service · ' + mission.venue,
          reason:
            'A terminé son service à ' +
            mission.venue +
            ' (' +
            mission.endTime +
            ') et rentre chez elle — disponible par SMS et appel.',
        };
      }
    }

    return null;
  }

  /**
   * Avance uniquement les missions RÉELLEMENT ACCEPTÉES dont les horaires sont connus,
   * et expire uniquement les offres autonomes (ou avec échéance explicite) dont le délai/début est passé.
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

      const startMs = isSafeEpochMs(m.startMs)
        ? Number(m.startMs)
        : parisDateTimeToEpochMs(m.dateIso, m.startTime);
      const endMs = isSafeEpochMs(m.endMs)
        ? Number(m.endMs)
        : parisDateTimeToEpochMs(m.dateIso, m.endTime);

      if (m.status === 'proposed') {
        const hasDeadlineExpired =
          isSafeEpochMs(m.responseDeadlineMs) && nowMs >= Number(m.responseDeadlineMs);
        const isAutonomousPastStart =
          m.source === 'autonomous_agency' && Boolean(startMs && nowMs >= startMs);
        if (hasDeadlineExpired || isAutonomousPastStart) {
          m.status = 'expired';
          m.decisionReason =
            m.decisionReason || 'Proposition expirée sans confirmation avant l’heure limite.';
          m.updatedAtMs = nowMs;
          changed = true;
        }
        continue;
      }

      if (m.status === 'declined' || m.status === 'cancelled' || m.status === 'expired') {
        continue;
      }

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

    // Ajuste le niveau de fatigue après 2 services dans la journée ou un service du soir terminé
    const completedTodayCount = lifeState.missions.filter(
      (m) => m && m.dateIso === p.isoDate && m.status === 'completed'
    ).length;
    if (
      completedTodayCount >= 2 ||
      (justCompletedMission && justCompletedMission.slot === 'dinner' && lifeState.dayBrief.fatigueLevel === 'normale')
    ) {
      if (lifeState.dayBrief.fatigueLevel !== 'fatiguee') {
        lifeState.dayBrief.fatigueLevel = 'fatiguee';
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
      const relaxMoods = [
        'Moment calme à la maison : série tranquille et tisane avant de dormir.',
        'Fin de soirée posée chez elle après avoir échangé des messages avec Noémie.',
        'Détente tranquille : soin du visage, musique douce et pyjama confortable.',
        'Soirée apaisée au salon avec un bon roman et une infusion.',
        'Temps calme à écouter une playlist douce en se préparant doucement pour la nuit.',
      ];
      const moodRng = createDeterministicRng(p.isoDate + '|evening-relax');
      const calmMood = relaxMoods[Math.floor(moodRng() * relaxMoods.length) % relaxMoods.length];
      return {
        phaseId: 'evening_relax',
        phaseLabel: 'Détente du soir à la maison',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: dinnerCompletedToday
          ? 'Rentrée du service, en tenue confortable en train de souffler tranquillement chez elle.'
          : calmMood,
      };
    }

    if (p.hour >= 18) {
      const eveningMoods = [
        'Soirée tranquille à l’appartement (préparation du dîner, série ou film).',
        'Soirée posée chez elle : appel rapide à sa sœur ou cuisine maison.',
        'Fin de journée au calme entre musique, repas simple et discussions.',
        'Soirée détendue à la maison après sa journée à Saint-Pierre-des-Corps.',
      ];
      const eveRng = createDeterministicRng(p.isoDate + '|evening-home');
      const eveMood = eveningMoods[Math.floor(eveRng() * eveningMoods.length) % eveningMoods.length];
      return {
        phaseId: 'evening_home',
        phaseLabel: 'Soirée tranquille',
        defaultState: 'available',
        canSms: true,
        canCall: true,
        reason: dinnerCompletedToday
          ? 'Rentrée de son service du soir, se détend chez elle.'
          : eveMood,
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

    // Nouveau jour Europe/Paris : finaliser les activités personnelles achevées de la veille,
    // archiver les missions finies, puis réinitialiser dayBrief et nettoyer la fenêtre active
    const prevSavedDateIso = lifeState.dateIso;
    lifeState.lastSyncedDateIso = p.isoDate;
    if (lifeState.dateIso !== p.isoDate) {
      syncPersonalActivitiesWithClock(lifeState, nowMs);
      archiveFinishedMissions(lifeState, nowMs);
      lifeState.dateIso = p.isoDate;
      lifeState.dayBrief = {
        dateIso: p.isoDate,
        chosenActivity: null,
        personalPlan: [],
        personalPlannedDateIso: '',
        impromptuAppliedKeys: [],
        eveningMealDone: false,
        comfortableAtHome: false,
        fatigueLevel: 'normale',
        notes: '',
      };
      // Nettoie uniquement les vieilles missions terminées/expirées (> 7 jours) de la fenêtre active
      // tout en les conservant durablement dans lifeState.lifeLog.
      const cutoffMs = nowMs - 7 * 24 * 3600 * 1000;
      lifeState.missions = lifeState.missions.filter(
        (m) =>
          (m.dateIso && m.dateIso >= p.isoDate) ||
          m.status === 'accepted' ||
          m.status === 'in_service' ||
          (m.endMs || m.updatedAtMs || nowMs) >= cutoffMs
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
    if (missionSync.changed) {
      archiveFinishedMissions(lifeState, nowMs);
    }

    let autonomousWorkChanged = false;
    if (options.autonomousWork === true || options.autonomousLife === true) {
      const workRes = runAutonomousWorkCycle(lifeState, {
        now: nowMs,
        events: options.events,
        weather: options.weather,
      });
      autonomousWorkChanged = Boolean(workRes && workRes.changed);
    }

    let autonomousPersonalChanged = false;
    if (options.autonomousPersonal === true || options.autonomousLife === true) {
      const personalRes = runAutonomousPersonalCycle(lifeState, {
        now: nowMs,
        events: options.events,
        weather: options.weather,
      });
      autonomousPersonalChanged = Boolean(personalRes && personalRes.changed);
    } else if (syncPersonalActivitiesWithClock(lifeState, nowMs)) {
      autonomousPersonalChanged = true;
    }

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
    const missionPhase = getMissionTimelinePhase(lifeState, nowMs);
    const personalPhase = getPersonalTimelinePhase(lifeState, nowMs);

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
    } else if (missionPhase && missionPhase.kind === 'in_service') {
      nextState = missionPhase.state;
      canSms = missionPhase.canSms;
      canCall = missionPhase.canCall;
      phaseId = missionPhase.phaseId;
      phaseLabel = missionPhase.phaseLabel;
      reason = missionPhase.reason;
    } else if (p.hour === 5 && p.minute < 30) {
      // Règle stricte 05:00–05:29 : réveil, appel bloqué
      nextState = routine.defaultState;
      canSms = routine.canSms;
      canCall = routine.canCall;
      phaseId = routine.phaseId;
      phaseLabel = routine.phaseLabel;
      reason = routine.reason;
    } else if (missionPhase) {
      nextState = missionPhase.state;
      canSms = missionPhase.canSms;
      canCall = missionPhase.canCall;
      phaseId = missionPhase.phaseId;
      phaseLabel = missionPhase.phaseLabel;
      reason = missionPhase.reason;
    } else if (
      personalPhase &&
      (options.autonomousPersonal === true || options.autonomousLife === true || personalPhase.blocksCall || personalPhase.kind === 'personal_cinema')
    ) {
      nextState = personalPhase.state;
      canSms = personalPhase.canSms;
      canCall = personalPhase.canCall;
      phaseId = personalPhase.phaseId;
      phaseLabel = personalPhase.phaseLabel;
      reason = personalPhase.reason;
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
        autonomousWorkChanged ||
        autonomousPersonalChanged ||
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
          m.status !== 'cancelled' &&
          m.status !== 'expired')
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
      if (missionSpec.missionType) {
        existing.missionType = String(missionSpec.missionType).trim().slice(0, 40);
      }
      if (missionSpec.agencyName) {
        existing.agencyName = String(missionSpec.agencyName).trim().slice(0, 80);
      }
      if (missionSpec.decisionReason) {
        existing.decisionReason = String(missionSpec.decisionReason).trim().slice(0, 180);
      }
      if (isSafeEpochMs(missionSpec.responseDeadlineMs)) {
        existing.responseDeadlineMs = Number(missionSpec.responseDeadlineMs);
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
      if (existing.startMs && existing.endMs && existing.endMs > existing.startMs) {
        existing.durationMinutes = Math.round((existing.endMs - existing.startMs) / 60000);
      }
      if (typeof missionSpec.canBriefSmsDuringService === 'boolean') {
        existing.canBriefSmsDuringService = missionSpec.canBriefSmsDuringService;
      }
      if (missionSpec.source) {
        existing.source = String(missionSpec.source).trim().slice(0, 40);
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
      if (
        nextStatus === 'completed' ||
        nextStatus === 'declined' ||
        nextStatus === 'cancelled' ||
        nextStatus === 'expired'
      ) {
        archiveFinishedMissions(lifeState, nowMs);
      }
      return existing;
    }

    const created = sanitizeMission(
      {
        id: missionSpec.id || 'mission-' + dateIso + '-' + slot + '-' + nowMs,
        dateIso,
        slot,
        venue: missionSpec.venue || 'Mission restauration',
        venueType: missionSpec.venueType,
        missionType: missionSpec.missionType || '',
        agencyName: missionSpec.agencyName || '',
        status: nextStatus,
        startTime: missionSpec.startTime || defaults.startTime,
        endTime: missionSpec.endTime || defaults.endTime,
        durationMinutes: missionSpec.durationMinutes,
        responseDeadlineMs: missionSpec.responseDeadlineMs,
        decisionReason: missionSpec.decisionReason || '',
        proposedAtMs: isSafeEpochMs(missionSpec.proposedAtMs) ? Number(missionSpec.proposedAtMs) : nowMs,
        acceptedAtMs: nextStatus === 'accepted' || nextStatus === 'in_service' ? nowMs : null,
        confirmedStartedAtMs: nextStatus === 'in_service' ? nowMs : null,
        confirmedEndedAtMs: nextStatus === 'completed' ? nowMs : null,
        canBriefSmsDuringService:
          typeof missionSpec.canBriefSmsDuringService === 'boolean'
            ? missionSpec.canBriefSmsDuringService
            : true,
        source: missionSpec.source || '',
        notes: missionSpec.notes || '',
        updatedAtMs: nowMs,
      },
      dateIso
    );
    lifeState.missions.unshift(created);
    if (
      nextStatus === 'completed' ||
      nextStatus === 'declined' ||
      nextStatus === 'cancelled' ||
      nextStatus === 'expired'
    ) {
      archiveFinishedMissions(lifeState, nowMs);
    }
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

  const LIFE_LOG_STOP_WORDS = new Set([
    'les', 'des', 'une', 'avec', 'pour', 'dans', 'sur', 'pas', 'que', 'qui', 'quoi',
    'mon', 'ton', 'son', 'mes', 'tes', 'ses', 'notre', 'votre', 'leur', 'est', 'sont',
    'suis', 'etre', 'avoir', 'fait', 'faire', 'aller', 'vais', 'bien', 'tout', 'tous',
    'plus', 'tres', 'comme', 'mais', 'donc', 'alors', 'elle', 'lui', 'vous', 'nous',
    'ils', 'elles', 'cest', 'cet', 'cette', 'hier', 'aujourd', 'hui', 'demain',
    'matin', 'midi', 'soir', 'jour', 'apres', 'avant', 'chez', 'encore', 'aussi',
    'coucou', 'salut', 'bonjour', 'bonsoir', 'comment', 'ca', 'va', 'rien', 'trop',
    'peu', 'beaucoup', 'meme', 'quand', 'puis', 'depuis', 'parce', 'fois', 'vraiment',
  ]);

  const LIFE_TOPIC_EXPANSIONS = [
    { triggers: ['noemie', 'soeur', 'palier', 'appartement', 'fringue', 'vetement'], terms: ['noemie', 'soeur'] },
    { triggers: ['amie', 'amies', 'copine', 'copines', 'filles', 'bande'], terms: ['charlene', 'eleonore', 'estelle', 'manon', 'social'] },
    { triggers: ['charlene'], terms: ['charlene'] },
    { triggers: ['eleonore'], terms: ['eleonore'] },
    { triggers: ['estelle'], terms: ['estelle'] },
    { triggers: ['manon'], terms: ['manon'] },
    { triggers: ['travail', 'travailler', 'boulot', 'mission', 'missions', 'interim', 'service', 'agence', 'cv'], terms: ['mission', 'interim', 'cantine', 'flunch', 'casino', 'crescendo', 'boulangerie', 'brasserie', 'restaurant', 'bistrot', 'agence', 'relance', 'cv'] },
    { triggers: ['cantine', 'ecole', 'enfants'], terms: ['cantine'] },
    { triggers: ['boulangerie', 'pain', 'viennoiserie'], terms: ['boulangerie'] },
    { triggers: ['cinema', 'cine', 'film', 'studios', 'seance'], terms: ['cinema', 'cine', 'film', 'studios'] },
    { triggers: ['shopping', 'boutique', 'magasin', 'nationale', 'galeries', 'fringues'], terms: ['shopping', 'nationale', 'galeries', 'boutiques'] },
    { triggers: ['cuisine', 'cuisiner', 'gateau', 'patisserie', 'tarte', 'repas', 'mijote'], terms: ['cuisine', 'gateau', 'patisserie', 'tarte', 'diner'] },
    { triggers: ['balade', 'promenade', 'marche', 'loire', 'parc', 'prebendes', 'gloriette', 'terrasse', 'plumereau'], terms: ['balade', 'promenade', 'marche', 'loire', 'prebendes', 'gloriette', 'plumereau', 'terrasse'] },
    { triggers: ['courses', 'supermarche', 'marche'], terms: ['courses', 'marche'] },
    { triggers: ['tours', 'spdc', 'saint pierre'], terms: ['tours', 'saint pierre'] },
  ];

  function extractLifeQueryTerms(userMessage, recentMessages) {
    const parts = [];
    if (userMessage) parts.push(String(userMessage));
    if (Array.isArray(recentMessages) && recentMessages.length > 0) {
      recentMessages.slice(-4).forEach((m) => {
        if (m && m.text) parts.push(String(m.text));
      });
    }
    const rawNorm = normalizeText(parts.join(' '));
    if (!rawNorm) return [];

    const tokens = rawNorm
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !LIFE_LOG_STOP_WORDS.has(t));
    const expanded = new Set(tokens);

    for (let i = 0; i < LIFE_TOPIC_EXPANSIONS.length; i += 1) {
      const group = LIFE_TOPIC_EXPANSIONS[i];
      const hit = group.triggers.some((trig) =>
        trig.includes(' ')
          ? rawNorm.includes(trig)
          : tokens.some((tok) => tok === trig || (trig.length >= 5 && tok.startsWith(trig.slice(0, 5))))
      );
      if (hit) {
        group.terms.forEach((term) => expanded.add(term));
      }
    }
    return Array.from(expanded);
  }

  function formatLifeLogPeriodFr(period) {
    if (period === 'matin') return 'matin';
    if (period === 'midi') return 'midi';
    if (period === 'apres_midi') return 'après-midi';
    if (period === 'soiree') return 'soirée';
    return period || '';
  }

  function formatLifeLogEntryCompact(entry) {
    if (!entry) return '';
    const statusLabel =
      entry.status === 'done'
        ? 'vécu'
        : entry.status === 'in_progress'
          ? 'en cours'
          : entry.status === 'planned'
            ? 'prévu'
            : entry.status === 'changed'
              ? 'modifié'
              : entry.status === 'declined'
                ? 'refusé'
                : entry.status === 'cancelled'
                  ? 'annulé'
                  : entry.status === 'expired'
                    ? 'expiré'
                    : entry.status || '';
    const who = Array.isArray(entry.people) && entry.people.length > 0 ? ' · avec ' + entry.people.join(', ') : '';
    const where = entry.location ? ' (' + entry.location + ')' : '';
    const note = entry.outcome ? ' — ' + entry.outcome : '';
    const periodLabel = formatLifeLogPeriodFr(entry.period);
    return (
      '[' +
      entry.dateIso +
      (periodLabel ? ' · ' + periodLabel : '') +
      '] ' +
      entry.title +
      where +
      who +
      (statusLabel ? ' [' + statusLabel + ']' : '') +
      note
    );
  }

  function selectRelevantLifeLogEntries(lifeState, nowInput, options = {}) {
    const nowMs = resolveNowMs(nowInput);
    const p = getParisParts(nowMs);
    const log = lifeState && Array.isArray(lifeState.lifeLog) ? lifeState.lifeLog : [];
    if (log.length === 0) {
      return { recent: [], topicMatches: [] };
    }

    const activePlanLogIds = new Set(
      (lifeState && lifeState.dayBrief && Array.isArray(lifeState.dayBrief.personalPlan)
        ? lifeState.dayBrief.personalPlan
        : []
      )
        .filter((item) => item && item.dateIso === p.isoDate && item.logId)
        .map((item) => item.logId)
    );
    const activeTodayMissionLogIds = new Set(
      (lifeState && Array.isArray(lifeState.missions) ? lifeState.missions : [])
        .filter((m) => m && m.dateIso === p.isoDate && m.id)
        .map((m) => 'log-mission-' + m.id)
    );

    const eligible = [];
    for (let i = 0; i < log.length; i += 1) {
      const entry = log[i];
      if (!entry || !isValidIsoDate(entry.dateIso)) continue;
      if (entry.dateIso > p.isoDate) continue;
      const ageDays = diffDaysIso(entry.dateIso, p.isoDate);
      if (ageDays === null || ageDays < 0) continue;
      // Ne pas dupliquer les éléments du jour déjà détaillés dans le programme d'aujourd'hui
      if (entry.dateIso === p.isoDate && (activePlanLogIds.has(entry.id) || activeTodayMissionLogIds.has(entry.id))) {
        continue;
      }
      const isNoOfferRoutine =
        entry.kind === 'agency' &&
        /aucune mission proposee|point matin/i.test(normalizeText(entry.title));
      if (isNoOfferRoutine && ageDays > 0) {
        continue;
      }
      eligible.push({ entry, ageDays });
    }

    const recentCandidates = eligible
      .filter(({ entry, ageDays }) => {
        if (ageDays > 4) return false;
        if (entry.kind === 'agency' && /aucune mission proposee|point matin/i.test(normalizeText(entry.title))) {
          return false;
        }
        return (
          entry.status === 'done' ||
          entry.status === 'in_progress' ||
          entry.status === 'changed' ||
          Boolean(entry.highlight)
        );
      })
      .sort((a, b) => {
        if (a.ageDays !== b.ageDays) return a.ageDays - b.ageDays;
        const hlDiff = (b.entry.highlight ? 1 : 0) - (a.entry.highlight ? 1 : 0);
        if (hlDiff !== 0) return hlDiff;
        return (b.entry.updatedAtMs || 0) - (a.entry.updatedAtMs || 0);
      });

    const recent = recentCandidates.slice(0, 4).map((x) => x.entry);
    const recentIds = new Set(recent.map((e) => e.id));

    const queryTerms = extractLifeQueryTerms(options.userMessage, options.recentMessages);
    if (queryTerms.length === 0) {
      return { recent, topicMatches: [] };
    }

    const scoredMatches = [];
    for (let i = 0; i < eligible.length; i += 1) {
      const { entry, ageDays } = eligible[i];
      const hay = normalizeText(
        [
          entry.title,
          entry.location,
          entry.outcome,
          entry.kind,
          Array.isArray(entry.people) ? entry.people.join(' ') : '',
        ].join(' ')
      );
      if (!hay) continue;

      let score = 0;
      const peopleNorm = (Array.isArray(entry.people) ? entry.people : []).map((n) => normalizeText(n));
      for (let t = 0; t < queryTerms.length; t += 1) {
        const term = queryTerms[t];
        if (!term) continue;
        if (peopleNorm.some((pn) => pn === term || pn.includes(term))) {
          score += 12;
        } else if (hay.includes(term)) {
          score += term.length >= 5 ? 6 : 4;
        }
      }
      if (score <= 0) continue;

      if (entry.status === 'done' || entry.status === 'in_progress') score += 3;
      if (entry.highlight) score += 2;
      // Favoriser aussi les souvenirs plus anciens quand ils correspondent au sujet
      if (ageDays > 4 && !recentIds.has(entry.id)) score += 3;

      scoredMatches.push({ entry, ageDays, score });
    }

    scoredMatches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.ageDays - b.ageDays;
    });

    const topicMatches = [];
    for (let i = 0; i < scoredMatches.length && topicMatches.length < 4; i += 1) {
      const cand = scoredMatches[i].entry;
      if (recentIds.has(cand.id) && scoredMatches[i].ageDays <= 4) continue;
      topicMatches.push(cand);
    }

    return { recent, topicMatches };
  }

  function formatMissionStatusLabelFr(status, isFutureDay) {
    if (status === 'proposed') {
      return isFutureDay
        ? 'PROPOSÉE PAR L’AGENCE (EN ATTENTE DE DÉCISION)'
        : 'PROPOSÉE PAR L’AGENCE (NON ACCEPTÉE — TU NE TRAVAILLES PAS DESSUS TANT QUE NON ACCEPTÉE)';
    }
    if (status === 'accepted') return 'ACCEPTÉE À VENIR';
    if (status === 'in_service') return 'EN SERVICE EN COURS';
    if (status === 'completed') return 'SERVICE TERMINÉ';
    if (status === 'declined') return 'REFUSÉE';
    if (status === 'expired') return 'EXPIRÉE';
    return 'ANNULÉE';
  }

  function formatPersonalStatusLabelFr(status) {
    if (status === 'in_progress') return 'EN COURS';
    if (status === 'done') return 'FAIT';
    if (status === 'changed') return 'MODIFIÉ';
    if (status === 'cancelled') return 'ANNULÉ';
    return 'PRÉVU';
  }

  function formatLifeStateForPrompt(lifeStateInput, weather, nowInput, options = {}) {
    const isVoiceMode = Boolean(options && options.voiceMode);
    const nowMs = resolveNowMs(nowInput);
    const canSkipSync = Boolean(
      options &&
        options.skipSync === true &&
        lifeStateInput &&
        typeof lifeStateInput === 'object' &&
        lifeStateInput.availability &&
        Number(lifeStateInput.availability.updatedAtMs) === nowMs &&
        lifeStateInput.dateIso &&
        lifeStateInput.lastSyncedDateIso === lifeStateInput.dateIso
    );
    const synced = canSkipSync
      ? { lifeState: lifeStateInput }
      : syncLifeState(lifeStateInput, {
          now: nowMs,
          weather,
          events: options.events,
        });
    const life = synced.lifeState;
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
        const statusLabel = formatMissionStatusLabelFr(m.status, false);
        const reasonSuffix = m.decisionReason ? ' · ' + m.decisionReason : '';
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
            ')' +
            reasonSuffix
        );
      });
    }

    // Synthèse quotidienne personnelle & vie sociale du jour
    const todayPersonalItems = (life.dayBrief && Array.isArray(life.dayBrief.personalPlan)
      ? life.dayBrief.personalPlan
      : []
    )
      .filter((item) => item && item.dateIso === p.isoDate)
      .slice()
      .sort((a, b) => (a.startMs || 0) - (b.startMs || 0));

    if (todayPersonalItems.length > 0) {
      lines.push('- Vie personnelle & sorties du jour (Saint-Pierre-des-Corps / Tours) :');
      todayPersonalItems.forEach((item) => {
        const stLbl = formatPersonalStatusLabelFr(item.status);
        const withWho =
          Array.isArray(item.people) && item.people.length > 0
            ? ' · avec ' + item.people.join(', ')
            : '';
        const where = item.location ? ' (' + item.location + ')' : '';
        const note = item.impromptuNote ? ' — ' + item.impromptuNote : '';
        lines.push(
          '  • [' +
            stLbl +
            ' ' +
            item.startTime +
            '–' +
            item.endTime +
            '] ' +
            item.title +
            where +
            withWho +
            note
        );
      });
    } else if (life.dayBrief && life.dayBrief.chosenActivity) {
      lines.push(
        '- Activité personnelle cohérente du jour (fondée sur la météo réelle de Saint-Pierre-des-Corps : ' +
          (life.dayBrief.chosenActivity.basedOnWeather || 'non précisée') +
          ') : ' +
          life.dayBrief.chosenActivity.label +
          ' (statut : ' +
          life.dayBrief.chosenActivity.status +
          ')'
      );
    } else {
      lines.push('- Vie personnelle du jour : journée calme à la maison, sans sortie imposée.');
    }

    // Situation agence & rythme qualitatif (sans montants financiers inventés)
    const comfort = computeResourceComfort(life, p.isoDate);
    const workGap = computeWorkGapDays(life, p.isoDate);
    const comfortLabel =
      comfort === 'confortable'
        ? 'rythme confortable ces jours-ci'
        : comfort === 'equilibre'
          ? 'rythme équilibré'
          : 'période un peu serrée (privilégie les plaisirs simples à la maison ou peu coûteux)';
    const agencyName = (life.agency && life.agency.name) || DEFAULT_AGENCY_NAME;
    const agencySummaryParts = [comfortLabel];
    if (
      life.agency &&
      life.agency.lastCheckDateIso === p.isoDate &&
      life.agency.lastOutcomeSummary
    ) {
      agencySummaryParts.push(life.agency.lastOutcomeSummary);
    } else if (
      life.agency &&
      life.agency.activeSearchBroadened &&
      workGap.consecutiveDaysWithoutWork !== null &&
      workGap.consecutiveDaysWithoutWork >= 4
    ) {
      agencySummaryParts.push(
        'recherche élargie active auprès d’autres agences de Tours et dépôts de CV'
      );
    }
    lines.push('- Travail & agence (' + agencyName + ') : ' + agencySummaryParts.join(' · '));

    // Horizon des prochains jours (J+1 / J+2)
    const tomorrowIso = addDaysToIsoDate(p.isoDate, 1);
    const dayAfterIso = addDaysToIsoDate(p.isoDate, 2);
    const upcomingMissions = (life.missions || [])
      .filter((m) => m && m.dateIso && m.dateIso > p.isoDate && diffDaysIso(p.isoDate, m.dateIso) <= 2)
      .slice()
      .sort((a, b) => {
        if (a.dateIso !== b.dateIso) return a.dateIso < b.dateIso ? -1 : 1;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });

    lines.push('- Prochains jours (J+1 / J+2 — missions & disponibilités à venir) :');
    [tomorrowIso, dayAfterIso].forEach((futureIso, idx) => {
      if (!futureIso) return;
      const dayTag = idx === 0 ? 'Demain (' + futureIso + ')' : 'Après-demain (' + futureIso + ')';
      const forDay = upcomingMissions.filter((m) => m.dateIso === futureIso);
      if (forDay.length === 0) {
        lines.push('  • ' + dayTag + ' : aucune mission prévue pour l’instant (disponible).');
      } else {
        forDay.forEach((m) => {
          const st = formatMissionStatusLabelFr(m.status, true);
          lines.push(
            '  • ' +
              dayTag +
              ' · [' +
              st +
              '] ' +
              m.venue +
              ' (' +
              m.startTime +
              '–' +
              m.endTime +
              ')'
          );
        });
      }
    });

    // Souvenirs de vie personnelle (récents + anciens pertinents au sujet)
    const relevantLog = selectRelevantLifeLogEntries(life, nowMs, {
      userMessage: options.userMessage,
      recentMessages: options.recentMessages,
    });
    if (relevantLog.recent.length > 0 || relevantLog.topicMatches.length > 0) {
      lines.push('- Repères de ta vie personnelle (journal personnel — distinct des projets de ton compagnon) :');
      relevantLog.recent.forEach((entry) => {
        lines.push('  • Récent · ' + formatLifeLogEntryCompact(entry));
      });
      relevantLog.topicMatches.forEach((entry) => {
        lines.push('  • Souvenir lié au sujet · ' + formatLifeLogEntryCompact(entry));
      });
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
      '- USAGE NATUREL DU JOURNAL DE VIE : Appuie-toi sur ces repères pour parler spontanément de ta journée, de ton travail, de Noémie ou de tes amies (Charlène, Éléonore, Estelle, Manon) quand ça vient naturellement — sans JAMAIS réciter ton journal ni transformer chaque réponse en compte rendu de planning.'
    );
    lines.push(
      '- SÉPARATION GÉOGRAPHIQUE STRICTE : Ta météo et tes activités se vivent à Saint-Pierre-des-Corps (près de Tours). Si ton compagnon évoque Bron (près de Lyon) ou sa propre météo, c’est SON lieu à lui — ne confonds jamais les deux villes ni les deux météos.'
    );
    lines.push(
      '- LIMITES DE PÉRIMÈTRE ACTUEL : Pas de sons d’ambiance audio imaginés (bruitages inventés), et ne t’invente pas de week-end ou voyage lointain avec Noémie absent de ton journal ou de vos projets.'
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
    AGENCY_MISSION_CATALOG,
    PERSONAL_ACTIVITY_CATALOG,
    isSafeEpochMs,
    toSafeDate,
    isSleepWindow,
    isValidIsoDate,
    addDaysToIsoDate,
    diffDaysIso,
    createDeterministicRng,
    inferVenueLabel,
    createEmptyLifeState,
    sanitizePersistedLifeState,
    recordLifeLogEntry,
    archiveFinishedMissions,
    computeWorkGapDays,
    computeResourceComfort,
    getDailyAgencyContactWindow,
    evaluateMissionOffer,
    runAutonomousWorkCycle,
    getMissionTimelinePhase,
    planPersonalDay,
    applyImpromptuChange,
    runAutonomousPersonalCycle,
    getPersonalTimelinePhase,
    selectCoherentDailyActivity,
    selectRelevantLifeLogEntries,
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
