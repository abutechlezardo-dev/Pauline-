(() => {
  'use strict';

  const UNITS_FR = [
    'zéro',
    'un',
    'deux',
    'trois',
    'quatre',
    'cinq',
    'six',
    'sept',
    'huit',
    'neuf',
    'dix',
    'onze',
    'douze',
    'treize',
    'quatorze',
    'quinze',
    'seize',
    'dix-sept',
    'dix-huit',
    'dix-neuf',
  ];

  const TENS_FR = {
    20: 'vingt',
    30: 'trente',
    40: 'quarante',
    50: 'cinquante',
    60: 'soixante',
    80: 'quatre-vingt',
  };

  const MONTHS_FR = [
    '',
    'janvier',
    'février',
    'mars',
    'avril',
    'mai',
    'juin',
    'juillet',
    'août',
    'septembre',
    'octobre',
    'novembre',
    'décembre',
  ];

  function integerToFrenchWords(numInput, options = {}) {
    const feminine = Boolean(options.feminine);
    const num = Math.trunc(Number(numInput));
    if (!Number.isFinite(num)) return String(numInput || '');
    if (num < 0) return 'moins ' + integerToFrenchWords(-num, options);
    if (num === 0) return 'zéro';
    if (num === 1) return feminine ? 'une' : 'un';
    if (num < 20) return UNITS_FR[num];

    if (num < 100) {
      if (num >= 70 && num < 80) {
        const rest = num - 60;
        if (rest === 11) return 'soixante et onze';
        return 'soixante-' + integerToFrenchWords(rest, { feminine });
      }
      if (num >= 90) {
        const rest = num - 80;
        return 'quatre-vingt-' + integerToFrenchWords(rest, { feminine });
      }
      if (num === 80) {
        return feminine ? 'quatre-vingt' : 'quatre-vingts';
      }
      const ten = Math.floor(num / 10) * 10;
      const unit = num % 10;
      const tenWord = TENS_FR[ten];
      if (unit === 0) return tenWord;
      if (unit === 1 && ten !== 80) {
        return tenWord + ' et ' + (feminine ? 'une' : 'un');
      }
      return tenWord + '-' + (unit === 1 && feminine ? 'une' : UNITS_FR[unit]);
    }

    if (num < 1000) {
      const hundreds = Math.floor(num / 100);
      const rest = num % 100;
      let prefix = hundreds === 1 ? 'cent' : UNITS_FR[hundreds] + ' cent';
      if (rest === 0 && hundreds > 1 && !options.inCompound) {
        prefix += 's';
      }
      if (rest === 0) return prefix;
      return prefix + ' ' + integerToFrenchWords(rest, { feminine });
    }

    if (num < 1000000) {
      const thousands = Math.floor(num / 1000);
      const rest = num % 1000;
      const prefix =
        thousands === 1
          ? 'mille'
          : integerToFrenchWords(thousands, { feminine: false, inCompound: true }) + ' mille';
      if (rest === 0) return prefix;
      return prefix + ' ' + integerToFrenchWords(rest, { feminine });
    }

    if (num < 1000000000) {
      const millions = Math.floor(num / 1000000);
      const rest = num % 1000000;
      const prefix =
        integerToFrenchWords(millions, { feminine: false, inCompound: true }) +
        (millions > 1 ? ' millions' : ' million');
      if (rest === 0) return prefix;
      return prefix + ' ' + integerToFrenchWords(rest, { feminine });
    }

    return String(num);
  }

  function decimalStrToFrenchWords(numStr, options = {}) {
    const clean = String(numStr || '').trim().replace(/\s+/g, '');
    const match = clean.match(/^(-?\+?)(\d+)(?:[.,](\d+))?$/);
    if (!match) return clean;
    const sign = match[1] === '-' ? 'moins ' : '';
    const intVal = Number(match[2]);
    const fracStr = match[3] || '';
    const intWords = integerToFrenchWords(intVal, { feminine: Boolean(options.feminine) });
    if (!fracStr) return sign + intWords;

    let leadingZeros = '';
    let i = 0;
    while (i < fracStr.length && fracStr[i] === '0') {
      leadingZeros += 'zéro ';
      i += 1;
    }
    const remainder = fracStr.slice(i);
    const fracWords = remainder
      ? integerToFrenchWords(Number(remainder), { feminine: false })
      : '';
    const joinedFrac = (leadingZeros + fracWords).trim() || 'zéro';
    return sign + intWords + ' virgule ' + joinedFrac;
  }

  function ordinalSuffixToFrench(num) {
    if (num === 1) return 'premier';
    const words = integerToFrenchWords(num);
    if (words.endsWith('e')) return words.slice(0, -1) + 'ième';
    if (words.endsWith('f')) return words.slice(0, -1) + 'vième';
    if (words.endsWith('q')) return words + 'uième';
    return words + 'ième';
  }

  function timeToFrenchWords(hourStr, minStr) {
    const h = Number(hourStr);
    const m = minStr !== undefined && minStr !== '' ? Number(minStr) : 0;
    if (!Number.isFinite(h) || h < 0 || h > 23 || !Number.isFinite(m) || m < 0 || m > 59) {
      return null;
    }

    let hourPart;
    if (h === 0) {
      hourPart = 'minuit';
    } else if (h === 12) {
      hourPart = 'midi';
    } else {
      hourPart = integerToFrenchWords(h, { feminine: true }) + ' heure' + (h > 1 ? 's' : '');
    }

    if (m === 0) return hourPart;
    return hourPart + ' ' + integerToFrenchWords(m);
  }

  function formatHalfUnitFrench(rawNumStr, unitSingular, unitPlural, demiWord) {
    const m = String(rawNumStr).match(/^(-?\+?)(\d+)[.,]50*$/);
    if (!m) return null;
    const sign = m[1] === '-' ? 'moins ' : '';
    const intVal = Number(m[2]);
    const feminineUnit = demiWord === 'demie';
    if (intVal === 0) {
      return sign + (feminineUnit ? 'une demi-' : 'un demi-') + unitSingular;
    }
    const countWord = integerToFrenchWords(intVal, { feminine: feminineUnit });
    const unitWord = intVal > 1 ? unitPlural : unitSingular;
    return sign + countWord + ' ' + unitWord + ' et ' + demiWord;
  }

  function formatStandardUnitFrench(rawNumStr, unitSingular, unitPlural, feminineUnit) {
    const cleaned = String(rawNumStr).replace(',', '.');
    const numericVal = Number(cleaned);
    const usePlural = Math.abs(numericVal) >= 2;
    const words = decimalStrToFrenchWords(rawNumStr, { feminine: feminineUnit });
    return words + ' ' + (usePlural ? unitPlural : unitSingular);
  }

  function normalizeFrenchForSpeech(rawText) {
    if (!rawText) return '';

    let text = String(rawText)
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) return '';

    // Collapses digit group thousands separators like "1 500" or "15 000" safely (avoid phone pairs like 06 12 34)
    text = text.replace(/(?<![\d/:-])([1-9]\d{0,2}(?:\s\d{3})+)(?![\d/:-])/g, (full) =>
      full.replace(/\s+/g, '')
    );

    // 1. Abbreviations and titles before number passes
    text = text
      .replace(/\bc\.?\s*-?\s*à\.?\s*-?\s*d\.?\b/gi, "c'est-à-dire")
      .replace(/\bp\.?\s*ex\.?(?=\s|$|[),])/gi, 'par exemple')
      .replace(/(?:^|(?<=[\s(]))ex\.(?=\s|$)/gi, 'par exemple')
      .replace(/\bM\.(?=\s+[A-ZÀ-Ÿ])/g, 'Monsieur')
      .replace(/\bMmes\b\.?/g, 'Mesdames')
      .replace(/\bMme\b\.?/g, 'Madame')
      .replace(/\bMlles\b\.?/g, 'Mesdemoiselles')
      .replace(/\bMlle\b\.?/g, 'Mademoiselle')
      .replace(/\bDr\b\.?(?=\s+[A-ZÀ-Ÿ])/g, 'Docteur')
      .replace(/\bPr\b\.?(?=\s+[A-ZÀ-Ÿ])/g, 'Professeur')
      .replace(/\bSt([-\s]+[A-ZÀ-Ÿ])/g, 'Saint$1')
      .replace(/\bSte([-\s]+[A-ZÀ-Ÿ])/g, 'Sainte$1')
      .replace(/\bBd\b\.?(?=\s+[A-ZÀ-Ÿ])/g, 'Boulevard')
      .replace(/\bAv\b\.?(?=\s+[A-ZÀ-Ÿ])/g, 'Avenue')
      .replace(/\bRDV\b|\brdv\b/g, 'rendez-vous')
      .replace(/\bSMS\b/g, 'S M S')
      .replace(/\bGPS\b/g, 'G P S')
      .replace(/\betc\.?(?=\s|$|[),!?:;])/gi, 'et cetera')
      .replace(/\benv\.(?=\s+\d)/gi, 'environ')
      .replace(/\btél\b\.?(?=\s|$|:)/gi, 'téléphone')
      .replace(/\bn[°º]\s*(\d+)\b/gi, (_, n) => 'numéro ' + integerToFrenchWords(Number(n)));

    // 2. ISO dates (YYYY-MM-DD) & French dates (DD/MM/YYYY or DD/MM)
    text = text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (full, y, m, d) => {
      const monthIdx = Number(m);
      const dayNum = Number(d);
      if (monthIdx < 1 || monthIdx > 12 || dayNum < 1 || dayNum > 31) return full;
      const dayWords = dayNum === 1 ? 'premier' : integerToFrenchWords(dayNum);
      return dayWords + ' ' + MONTHS_FR[monthIdx] + ' ' + integerToFrenchWords(Number(y));
    });

    text = text.replace(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g, (full, d, m, y, offset, whole) => {
      const dayNum = Number(d);
      const monthNum = Number(m);
      const hasLeadingZero = /^0\d$/.test(d) || /^0\d$/.test(m);
      const before = whole.slice(Math.max(0, offset - 12), offset).toLowerCase();
      const looksLikeDatePrep = /\b(le|du|au|ce|dès|avant|après)\s+$/.test(before);

      if (!y && !looksLikeDatePrep && !hasLeadingZero) {
        if ((monthNum === 10 && dayNum <= 10) || (monthNum === 20 && dayNum <= 20) || (monthNum === 5 && dayNum <= 5)) {
          return integerToFrenchWords(dayNum) + ' sur ' + integerToFrenchWords(monthNum);
        }
      }
      if (dayNum < 1 || dayNum > 31 || monthNum < 1 || monthNum > 12) {
        return full;
      }
      const dayWords = dayNum === 1 ? 'premier' : integerToFrenchWords(dayNum);
      const yearWords = y ? ' ' + integerToFrenchWords(Number(y)) : '';
      return dayWords + ' ' + MONTHS_FR[monthNum] + yearWords;
    });

    // 3. Temperatures: 25 °C, -4°C, 20 °F, 18°
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*°\s*([CF])(?![A-Za-zÀ-ÿ0-9])/gi,
      (_, numStr, scale) => {
        const val = Number(numStr.replace(',', '.'));
        const degWord = Math.abs(val) < 2 && !/[.,]/.test(numStr) ? 'degré' : 'degrés';
        const scaleWord = scale.toUpperCase() === 'F' ? 'Fahrenheit' : 'Celsius';
        return decimalStrToFrenchWords(numStr) + ' ' + degWord + ' ' + scaleWord;
      }
    );

    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*°(?![A-Za-zÀ-ÿ0-9])/g,
      (_, numStr) => {
        const val = Number(numStr.replace(',', '.'));
        const degWord = Math.abs(val) < 2 && !/[.,]/.test(numStr) ? 'degré' : 'degrés';
        return decimalStrToFrenchWords(numStr) + ' ' + degWord;
      }
    );

    // 4. Compound units: km/h, m/s
    text = text.replace(
      /\b(-?\d+(?:[.,]\d+)?)\s*km\s*\/\s*h\b/gi,
      (_, numStr) => formatStandardUnitFrench(numStr, 'kilomètre par heure', 'kilomètres par heure', false)
    );
    text = text.replace(
      /\b(-?\d+(?:[.,]\d+)?)\s*m\s*\/\s*s\b/gi,
      (_, numStr) => formatStandardUnitFrench(numStr, 'mètre par seconde', 'mètres par seconde', false)
    );

    // 5. Percentages: 10 %, 10%
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*%/g,
      (_, numStr) => decimalStrToFrenchWords(numStr) + ' pour cent'
    );

    // 6. Currency: 150 €, 2,50 €, 1 €, 20 $, 30 £
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*€/g,
      (_, numStr) => {
        const centMatch = numStr.match(/^(-?)(\d+)[.,](\d{1,2})$/);
        if (centMatch) {
          const sign = centMatch[1] === '-' ? 'moins ' : '';
          const euros = Number(centMatch[2]);
          const centsRaw = centMatch[3].length === 1 ? centMatch[3] + '0' : centMatch[3];
          const cents = Number(centsRaw);
          const euroWords =
            integerToFrenchWords(euros) + ' euro' + (euros > 1 ? 's' : '');
          if (cents === 0) return sign + euroWords;
          return sign + euroWords + ' ' + integerToFrenchWords(cents);
        }
        return formatStandardUnitFrench(numStr, 'euro', 'euros', false);
      }
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*\$/g,
      (_, numStr) => formatStandardUnitFrench(numStr, 'dollar', 'dollars', false)
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*£/g,
      (_, numStr) => formatStandardUnitFrench(numStr, 'livre', 'livres', true)
    );

    // 7. Times & decimal hour durations: 1,5 h -> une heure et demie ; 21:30 -> vingt et une heures trente
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9.,])(-?\d+[.,]\d+)\s*[hH](?![a-zA-ZÀ-ÿ0-9])/g,
      (_, numStr) => {
        const half = formatHalfUnitFrench(numStr, 'heure', 'heures', 'demie');
        if (half) return half;
        return formatStandardUnitFrench(numStr, 'heure', 'heures', true);
      }
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9.,])([01]?\d|2[0-3]):([0-5]\d)(?!:\d)/g,
      (full, hh, mm) => timeToFrenchWords(hh, mm) || full
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9.,])([01]?\d|2[0-3])\s*[hH]\s*([0-5]\d)\b/g,
      (full, hh, mm) => timeToFrenchWords(hh, mm) || full
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9.,])([01]?\d|2[0-3])\s*[hH](?![a-zA-ZÀ-ÿ0-9])/g,
      (full, hh) => timeToFrenchWords(hh, 0) || full
    );

    // 8. Measurement units with natural "et demi(e)" handling
    const unitSpecs = [
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*km²(?![a-zA-ZÀ-ÿ])/gi, sg: 'kilomètre carré', pl: 'kilomètres carrés', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*m²(?![a-zA-ZÀ-ÿ])/gi, sg: 'mètre carré', pl: 'mètres carrés', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*km\b/gi, sg: 'kilomètre', pl: 'kilomètres', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*cm\b/gi, sg: 'centimètre', pl: 'centimètres', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*mm\b/gi, sg: 'millimètre', pl: 'millimètres', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*kg\b/gi, sg: 'kilo', pl: 'kilos', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*mg\b/gi, sg: 'milligramme', pl: 'milligrammes', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*g\b/gi, sg: 'gramme', pl: 'grammes', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*m[lL]\b/g, sg: 'millilitre', pl: 'millilitres', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*c[lL]\b/g, sg: 'centilitre', pl: 'centilitres', demi: null },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*[lL]\b/g, sg: 'litre', pl: 'litres', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(?:min|mn)\b/gi, sg: 'minute', pl: 'minutes', demi: 'demie', fem: true },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(?:sec|s)\b/gi, sg: 'seconde', pl: 'secondes', demi: 'demie', fem: true },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*m\b(?![,.]?\d)/g, sg: 'mètre', pl: 'mètres', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(heures?)\b/gi, sg: 'heure', pl: 'heures', demi: 'demie', fem: true },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(ans?)\b/gi, sg: 'an', pl: 'ans', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(jours?)\b/gi, sg: 'jour', pl: 'jours', demi: 'demi' },
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*(mois)\b/gi, sg: 'mois', pl: 'mois', demi: 'demi' },
    ];

    for (let i = 0; i < unitSpecs.length; i += 1) {
      const spec = unitSpecs[i];
      text = text.replace(spec.re, (_, numStr) => {
        if (spec.demi) {
          const half = formatHalfUnitFrench(numStr, spec.sg, spec.pl, spec.demi);
          if (half) return half;
        }
        return formatStandardUnitFrench(numStr, spec.sg, spec.pl, Boolean(spec.fem));
      });
    }

    // 9. Ordinals: 1er, 1re, 1ère, 2e, 2ème...
    text = text.replace(/\b1\s*(?:re|ère)\b/gi, 'première');
    text = text.replace(/\b1\s*er\b/gi, 'premier');
    text = text.replace(/\b(\d{1,3})\s*(?:ème|eme|e)\b/gi, (_, numStr) =>
      ordinalSuffixToFrench(Number(numStr))
    );

    // 10. French phone pairs like "06 12 34 56 78"
    text = text.replace(
      /\b(0[1-9])(?:[\s.-](\d{2})){4}\b/g,
      (full) =>
        full
          .split(/[\s.-]+/)
          .map((pair) => (pair.startsWith('0') ? 'zéro ' + UNITS_FR[Number(pair[1])] : integerToFrenchWords(Number(pair))))
          .join(', ')
    );

    // 11. Remaining decimal & integer numbers (keep bounded so IDs/years/quantities speak cleanly)
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d{1,7}(?:[.,]\d{1,4})?)(?![A-Za-zÀ-ÿ0-9])/g,
      (full, numStr) => {
        if (!/[.,]/.test(numStr) && Math.abs(Number(numStr)) > 999999) {
          return full;
        }
        return decimalStrToFrenchWords(numStr);
      }
    );

    // 12. Preserve conversational French punctuation, strip leftover unreadable symbols
    text = text
      .replace(/[«»"“”]/g, ' ')
      .replace(/[^\p{L}\p{N}\s.,!?:;'’\-()…]/gu, ' ')
      .replace(/\s+([,.;:!?…])/g, '$1')
      .replace(/([?!]){2,}/g, '$1')
      .replace(/\.{3,}/g, '…')
      .replace(/\s+/g, ' ')
      .trim();

    return text;
  }

  const EMOTION_PROSODY_PROFILES = {
    neutre: {
      lengthScale: 1.0,
      noiseScale: 0.667,
      noiseW: 0.82,
      rate: 1.0,
      highShelfDb: 0,
      gain: 1.0,
      pauseFactor: 1.0,
    },
    tendresse: {
      lengthScale: 1.05,
      noiseScale: 0.62,
      noiseW: 0.85,
      rate: 0.992,
      highShelfDb: -1.1,
      gain: 0.97,
      pauseFactor: 1.12,
    },
    amour: {
      lengthScale: 1.05,
      noiseScale: 0.63,
      noiseW: 0.85,
      rate: 0.992,
      highShelfDb: -0.9,
      gain: 0.98,
      pauseFactor: 1.12,
    },
    joie: {
      lengthScale: 0.95,
      noiseScale: 0.70,
      noiseW: 0.86,
      rate: 1.01,
      highShelfDb: 1.2,
      gain: 1.02,
      pauseFactor: 0.90,
    },
    rire: {
      lengthScale: 0.94,
      noiseScale: 0.71,
      noiseW: 0.88,
      rate: 1.012,
      highShelfDb: 1.4,
      gain: 1.03,
      pauseFactor: 0.86,
    },
    surprise: {
      lengthScale: 0.95,
      noiseScale: 0.72,
      noiseW: 0.88,
      rate: 1.01,
      highShelfDb: 1.3,
      gain: 1.03,
      pauseFactor: 0.92,
    },
    tristesse: {
      lengthScale: 1.09,
      noiseScale: 0.58,
      noiseW: 0.80,
      rate: 0.985,
      highShelfDb: -1.8,
      gain: 0.94,
      pauseFactor: 1.18,
    },
    inquietude: {
      lengthScale: 1.04,
      noiseScale: 0.64,
      noiseW: 0.85,
      rate: 0.992,
      highShelfDb: -0.8,
      gain: 0.96,
      pauseFactor: 1.12,
    },
    contrariete: {
      lengthScale: 0.96,
      noiseScale: 0.69,
      noiseW: 0.78,
      rate: 1.005,
      highShelfDb: 1.0,
      gain: 1.02,
      pauseFactor: 0.90,
    },
    colere: {
      lengthScale: 0.93,
      noiseScale: 0.73,
      noiseW: 0.76,
      rate: 1.01,
      highShelfDb: 1.8,
      gain: 1.06,
      pauseFactor: 0.85,
    },
  };

  function getEmotionProsodyProfile(emotion) {
    const key = String(emotion || 'neutre')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z]/g, '');
    return EMOTION_PROSODY_PROFILES[key] || EMOTION_PROSODY_PROFILES.neutre;
  }

  function detectSentenceKind(sentence) {
    const trimmed = String(sentence || '').trim();
    if (!trimmed) return 'statement';
    if (trimmed.endsWith('?')) return 'question';
    if (trimmed.endsWith('!')) return 'exclamation';
    if (trimmed.endsWith('…') || trimmed.endsWith('...')) return 'ellipsis';
    if (trimmed.endsWith(';') || trimmed.endsWith(':') || trimmed.endsWith(',')) return 'clause';
    return 'statement';
  }

  function splitClauseAtNaturalBoundary(clause, maxChars) {
    if (!clause || clause.length <= maxChars) return clause ? [clause] : [];
    const results = [];
    let remaining = clause.trim();

    const conjunctionHints = [
      ', mais ',
      ', alors ',
      ', parce que ',
      ', donc ',
      ', puis ',
      ', et ',
      ' ; ',
      ' : ',
      ', ',
    ];

    while (remaining.length > maxChars) {
      const windowSlice = remaining.slice(0, maxChars);
      let cut = -1;

      for (let i = 0; i < conjunctionHints.length; i += 1) {
        const hint = conjunctionHints[i];
        const idx = windowSlice.lastIndexOf(hint);
        if (idx >= Math.floor(maxChars * 0.38)) {
          cut = idx + 1;
          break;
        }
      }

      if (cut < 0) {
        cut = Math.max(windowSlice.lastIndexOf(', '), windowSlice.lastIndexOf(': '));
        if (cut >= Math.floor(maxChars * 0.35)) {
          cut += 1;
        } else {
          cut = windowSlice.lastIndexOf(' ');
          if (cut < Math.floor(maxChars * 0.3)) {
            cut = maxChars;
          } else {
            cut += 1;
          }
        }
      }

      const part = remaining.slice(0, cut).trim();
      if (part) results.push(part);
      remaining = remaining.slice(cut).trim();
    }
    if (remaining) results.push(remaining);
    return results;
  }

  function buildProsodyForSegment(text, kind, isLast, emotionProfile) {
    let lengthMul = 1.0;
    let noiseScaleMul = 1.0;
    let noiseWMul = 1.0;
    let rateDelta = 0;
    let terminalRateDelta = 0;
    let gainMul = 1.0;
    let shelfDelta = 0;
    let basePauseMs = 155;

    if (kind === 'question') {
      lengthMul = 0.98;
      noiseScaleMul = 1.03;
      noiseWMul = 1.04;
      rateDelta = 0.004;
      terminalRateDelta = 0.048;
      shelfDelta = 0.45;
      basePauseMs = 175;
    } else if (kind === 'exclamation') {
      lengthMul = 0.96;
      noiseScaleMul = 1.05;
      noiseWMul = 1.04;
      rateDelta = 0.008;
      terminalRateDelta = 0.015;
      gainMul = 1.04;
      shelfDelta = 0.7;
      basePauseMs = 145;
    } else if (kind === 'ellipsis') {
      lengthMul = 1.04;
      noiseScaleMul = 0.96;
      noiseWMul = 1.02;
      rateDelta = -0.008;
      terminalRateDelta = -0.028;
      gainMul = 0.95;
      basePauseMs = 255;
    } else if (kind === 'clause') {
      lengthMul = 1.0;
      noiseScaleMul = 1.0;
      noiseWMul = 1.0;
      rateDelta = 0;
      terminalRateDelta = 0;
      basePauseMs = 75;
    } else {
      // statement
      lengthMul = 1.0;
      noiseScaleMul = 1.0;
      noiseWMul = 1.0;
      rateDelta = 0;
      terminalRateDelta = -0.024;
      basePauseMs = 155;
    }

    // Interjections very short ("Ah bon ?", "Oh !", "Vraiment ?") get crisp reactivity without rushing
    const cleanLen = text.length;
    if (cleanLen <= 18 && (kind === 'question' || kind === 'exclamation')) {
      lengthMul *= 0.97;
      basePauseMs = Math.round(basePauseMs * 0.82);
    }

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

    return {
      scales: {
        noiseScale: Number(clamp(emotionProfile.noiseScale * noiseScaleMul, 0.52, 0.78).toFixed(3)),
        lengthScale: Number(clamp(emotionProfile.lengthScale * lengthMul, 0.88, 1.14).toFixed(3)),
        noiseW: Number(clamp(emotionProfile.noiseW * noiseWMul, 0.65, 0.94).toFixed(3)),
      },
      audioProfile: {
        kind,
        baseRate: Number(clamp(emotionProfile.rate + rateDelta, 0.975, 1.025).toFixed(4)),
        terminalRateDelta: Number(clamp(terminalRateDelta, -0.035, 0.055).toFixed(4)),
        highShelfDb: Number(clamp(emotionProfile.highShelfDb + shelfDelta, -2.5, 2.5).toFixed(2)),
        gain: Number(clamp(emotionProfile.gain * gainMul, 0.88, 1.12).toFixed(3)),
      },
      pauseAfterMs: isLast ? 0 : Math.round(clamp(basePauseMs * emotionProfile.pauseFactor, 55, 320)),
    };
  }

  function segmentExpressiveSpeech(normalizedText, emotion = 'neutre') {
    const clean = String(normalizedText || '').trim();
    if (!clean) return [];

    const emotionProfile = getEmotionProsodyProfile(emotion);
    const rawMatches = clean.match(/[^.!?…;]+(?:[.!?…;]+|$)/g) || [clean];
    const rawSentences = rawMatches
      .map((s) => s.trim())
      .filter((s) => /[\p{L}\p{N}]/u.test(s));

    if (rawSentences.length === 0) return [];

    const SHORT_SEGMENT_MAX_CHARS = 45;
    const SHORT_MERGE_MAX_CHARS = 95;
    const INTERJECTION_MAX_CHARS = 26;
    const AFTER_SHORT_MAX_CHARS = 84;

    const canShortMerge = (prevSeg, nextText, nextKind, nextIsSplitFragment) => {
      if (!prevSeg || prevSeg.text.length > SHORT_SEGMENT_MAX_CHARS) return false;
      if (prevSeg.isSplitFragment || prevSeg.kind === 'ellipsis' || nextKind === 'ellipsis') {
        return false;
      }
      if (prevSeg.text.length + 1 + nextText.length > SHORT_MERGE_MAX_CHARS) {
        return false;
      }
      if (nextIsSplitFragment && prevSeg.text.length > INTERJECTION_MAX_CHARS) {
        return false;
      }
      if (
        prevSeg.mergedCount >= 2 &&
        prevSeg.hasExpressivePunct &&
        prevSeg.text.length > INTERJECTION_MAX_CHARS
      ) {
        return false;
      }
      if (prevSeg.mergedCount >= 3) {
        return false;
      }
      return true;
    };

    const merged = [];
    for (let i = 0; i < rawSentences.length; i += 1) {
      const sentence = rawSentences[i];
      const sentenceKind = detectSentenceKind(sentence);
      const prev = merged.length > 0 ? merged[merged.length - 1] : null;
      const prevIsShort = Boolean(prev && prev.text.length <= SHORT_SEGMENT_MAX_CHARS);

      if (canShortMerge(prev, sentence, sentenceKind, false)) {
        prev.text = prev.text + ' ' + sentence;
        prev.kind = sentenceKind;
        prev.mergedCount += 1;
        prev.hasExpressivePunct =
          prev.hasExpressivePunct || sentenceKind === 'question' || sentenceKind === 'exclamation';
        continue;
      }

      // Keep questions intact longer unless immediately following an unmerged short segment
      const defaultMaxClauseChars = sentenceKind === 'question' ? 185 : 160;
      const maxClauseChars = prevIsShort
        ? Math.min(defaultMaxClauseChars, AFTER_SHORT_MAX_CHARS)
        : defaultMaxClauseChars;
      const splitParts = splitClauseAtNaturalBoundary(sentence, maxClauseChars).filter((c) =>
        /[\p{L}\p{N}]/u.test(c)
      );

      for (let j = 0; j < splitParts.length; j += 1) {
        const partText = splitParts[j];
        const isFinalPartOfSentence = j === splitParts.length - 1;
        const partKind = isFinalPartOfSentence ? sentenceKind : 'clause';
        const isSplitFragment = !isFinalPartOfSentence;
        const curPrev = merged.length > 0 ? merged[merged.length - 1] : null;

        if (canShortMerge(curPrev, partText, partKind, isSplitFragment)) {
          curPrev.text = curPrev.text + ' ' + partText;
          curPrev.kind = partKind;
          curPrev.mergedCount += 1;
          curPrev.isSplitFragment = isSplitFragment;
          curPrev.hasExpressivePunct =
            curPrev.hasExpressivePunct || partKind === 'question' || partKind === 'exclamation';
          continue;
        }

        const isFirstSegment = merged.length === 1;
        const maxStatementMergeChars =
          curPrev && curPrev.afterShortUnmerged
            ? AFTER_SHORT_MAX_CHARS
            : isFirstSegment
              ? 90
              : 160;
        const canStatementMerge =
          curPrev &&
          curPrev.kind === 'statement' &&
          partKind === 'statement' &&
          !curPrev.isSplitFragment &&
          !isSplitFragment &&
          (!isFirstSegment || curPrev.text.length < 28) &&
          curPrev.text.length + 1 + partText.length <= maxStatementMergeChars;

        if (canStatementMerge) {
          curPrev.text = curPrev.text + ' ' + partText;
          curPrev.mergedCount += 1;
        } else {
          merged.push({
            text: partText,
            kind: partKind,
            mergedCount: 1,
            isSplitFragment,
            afterShortUnmerged: Boolean(curPrev && curPrev.text.length <= SHORT_SEGMENT_MAX_CHARS),
            hasExpressivePunct: partKind === 'question' || partKind === 'exclamation',
          });
        }
      }
    }

    if (merged.length === 0) return [];

    return merged.map((seg, idx) => {
      const prosody = buildProsodyForSegment(
        seg.text,
        seg.kind,
        idx === merged.length - 1,
        emotionProfile
      );
      return {
        text: seg.text,
        kind: seg.kind,
        scales: prosody.scales,
        audioProfile: prosody.audioProfile,
        pauseAfterMs: prosody.pauseAfterMs,
      };
    });
  }

  window.PaulineSpeech = {
    integerToFrenchWords,
    decimalStrToFrenchWords,
    ordinalSuffixToFrench,
    timeToFrenchWords,
    normalizeFrenchForSpeech,
    getEmotionProsodyProfile,
    segmentExpressiveSpeech,
  };
})();
