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

  function formatCurrencyAmountFrench(numStr, symbol) {
    if (symbol === '€') {
      const centMatch = String(numStr).match(/^(-?)(\d+)[.,](\d{1,2})$/);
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
    if (symbol === '$') {
      return formatStandardUnitFrench(numStr, 'dollar', 'dollars', false);
    }
    if (symbol === '£') {
      return formatStandardUnitFrench(numStr, 'livre', 'livres', true);
    }
    return String(numStr) + ' ' + String(symbol);
  }

  function mapTariffPerUnitFrench(rawPer) {
    const key = String(rawPer || '').toLowerCase().replace(/\.$/, '');
    const map = {
      h: 'heure',
      heure: 'heure',
      heures: 'heure',
      j: 'jour',
      jour: 'jour',
      jours: 'jour',
      semaine: 'semaine',
      semaines: 'semaine',
      mois: 'mois',
      an: 'an',
      ans: 'an',
      année: 'année',
      années: 'année',
      personne: 'personne',
      personnes: 'personne',
      pers: 'personne',
      kg: 'kilo',
      kilo: 'kilo',
      kilos: 'kilo',
      l: 'litre',
      litre: 'litre',
      litres: 'litre',
      km: 'kilomètre',
      kilomètre: 'kilomètre',
      kilomètres: 'kilomètre',
    };
    return ' par ' + (map[key] || key);
  }

  /**
   * Registre extensible de prononciation pour Piper / eSpeak-NG (français).
   * S'applique exclusivement au texte envoyé à la synthèse vocale (jamais à l'affichage UI).
   *
   * Structure par phases ordonnées :
   * - preUnitRules : motifs contenant des chiffres/barres obliques à traiter avant dates et heures.
   * - postUnitRules : abréviations/unités à barre oblique sans chiffre ou après expansion de devises.
   * - onomatopoeiaRules : interjections vocales résolues selon ponctuation, contexte et émotion.
   * - lexicalRules : substitutions lexicales mot-entier insensibles à la casse (enabled: true/false).
   */
  const ONOMATOPOEIA_HESITATION_CLUES_RE =
    /(?<![\p{L}\p{N}])(laisse[- ]moi|réfléchi\p{L}*|attends?|voyons|je\s+(?:ne\s+)?sais\s+pas|je\s+(?:ne\s+)?crois\s+pas|pas\s+s[ûu]r\p{L}*|pas\s+certain\p{L}*|on\s+verra|à\s+voir|difficile|compliqu\p{L}*|bizarre|étrange|peut[- ]être|je\s+vois|je\s+comprends|comment|pourquoi|pas\s+vraiment|hésit\p{L}*|doute\p{L}*)(?![\p{L}\p{N}])/iu;

  const ONOMATOPOEIA_SATISFACTION_CLUES_RE =
    /(?<![\p{L}\p{N}])(bon(?:ne|s|nes)?|délicieu\p{L}*|savoureu\p{L}*|miam|j['’]adore|j['’]aime|j['’]en\s+ai\s+envie|tellement|trop\s+(?:bien|hâte)|c['’]est\s+(?:bon|vrai|doux|agréable|parfait|génial|super|top|divin|chouette)|ça\s+a\s+l['’]air|ça\s+fait\s+(?:du\s+)?bien|ça\s+me\s+plaît|sent\s+(?:bon|si\s+bon)|ravi(?:e|s|es)?|content(?:e|s|es)?|heureu(?:x|se|ses)|enchanté(?:e|s|es)?|sympa|chouette|génial\p{L}*|super|parfait\p{L}*|formidable\p{L}*|adorable\p{L}*|café|chocolat|croissant|gâteau|câlin|bisou|tendresse|doux|douce|plaisir|hâte|merveilleu\p{L}*|magnifique|quel\s+(?:bonheur|délice)|quelle\s+bonne)(?![\p{L}\p{N}])/iu;

  function normalizeSpeechEmotionKey(emotion) {
    return String(emotion || 'neutre')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z]/g, '') || 'neutre';
  }

  function classifyOnomatopoeiaFamily(rawToken) {
    const token = String(rawToken || '').toLowerCase();
    if (/^m+h+m+h*$/.test(token)) return 'mhm';
    if (/^m{2,}/.test(token)) return 'm_long';
    if (/^h+u+m+h*$/.test(token)) return 'hum';
    return 'hmm';
  }

  function resolveContextualOnomatopoeia(match, rawWord, rawPunctGap, rawPunct, offset, wholeText, options) {
    const family = classifyOnomatopoeiaFamily(rawWord);
    const punct = String(rawPunct || '').replace(/\.{3,}/g, '…');
    const afterRaw = wholeText.slice(offset + match.length);
    const beforeRaw = wholeText.slice(Math.max(0, offset - 80), offset);
    const afterLower = afterRaw.slice(0, 100).toLowerCase().trim();
    const beforeLower = beforeRaw.toLowerCase().trim();
    const hasAfterText = /[\p{L}\p{N}]/u.test(afterRaw);
    const emotion = normalizeSpeechEmotionKey(options && options.emotion);

    const isPositiveEmotion =
      emotion === 'joie' || emotion === 'rire' || emotion === 'tendresse' || emotion === 'amour';
    const isGrumpyEmotion = emotion === 'contrariete' || emotion === 'colere';

    const hasQuestion = punct.includes('?');
    const hasExclamation = punct.includes('!');
    const clauseMatch = afterRaw.match(/^[^.!?…\n]*([.!?…])?/);
    const clauseText = clauseMatch ? clauseMatch[0].toLowerCase() : '';
    const clauseEndsWithExclamation = Boolean(clauseMatch && clauseMatch[1] === '!');
    const hasNegativeOrWarningInClause =
      /(?<![\p{L}\p{N}])(?:pas|jamais|rien|aucun\p{L}*|attention|méfi\p{L}*|dommage|hélas|désolé\p{L}*|triste\p{L}*|peur)(?![\p{L}\p{N}])/iu.test(
        clauseText
      );
    const isElongatedHum = /^h+u+m{2,}h*$/i.test(rawWord);

    const hasHesitationClue =
      ONOMATOPOEIA_HESITATION_CLUES_RE.test(afterLower) ||
      ONOMATOPOEIA_HESITATION_CLUES_RE.test(beforeLower);
    const hasSatisfactionClue =
      ONOMATOPOEIA_SATISFACTION_CLUES_RE.test(afterLower) ||
      ONOMATOPOEIA_SATISFACTION_CLUES_RE.test(beforeLower);

    let intent = 'hesitation';
    if (hasQuestion) {
      intent = 'question';
    } else if (hasHesitationClue && !hasSatisfactionClue) {
      intent = 'hesitation';
    } else if (hasSatisfactionClue) {
      intent = 'satisfaction';
    } else if (hasExclamation && !isGrumpyEmotion && emotion !== 'tristesse' && emotion !== 'inquietude') {
      intent = 'satisfaction';
    } else if (
      clauseEndsWithExclamation &&
      !hasNegativeOrWarningInClause &&
      !isGrumpyEmotion &&
      emotion !== 'tristesse' &&
      emotion !== 'inquietude' &&
      (family === 'm_long' || family === 'mhm' || isElongatedHum)
    ) {
      intent = 'satisfaction';
    } else if (
      isPositiveEmotion &&
      (family === 'm_long' || family === 'mhm' || (family === 'hum' && punct !== '…'))
    ) {
      intent = 'satisfaction';
    }

    const startsWithWord = (word) => new RegExp('^' + word + '(?![\\p{L}\\p{N}])', 'iu').test(afterLower);
    const hadWordJustBefore = (word) => new RegExp('(?<![\\p{L}\\p{N}])' + word + '$', 'iu').test(beforeLower);

    let spoken = 'Euh';

    if (intent === 'question') {
      // Expressions testées eSpeak-NG fr : "Oui ?" [w ˈi ?], "Hein ?" [ˈɛ ̃ ?], "Vraiment ?" [v ʁ ɛ m ˈɑ ̃ ?]
      if (isPositiveEmotion || family === 'mhm' || emotion === 'tristesse') {
        spoken = 'Oui';
      } else if (emotion === 'surprise' && family !== 'hmm') {
        spoken = 'Vraiment';
      } else {
        spoken = 'Hein';
      }
    } else if (intent === 'satisfaction') {
      // Expressions testées eSpeak-NG fr : "Oh oui" [ˈɔ  wˈi], "Oh" [ˈɔ], "Ah" [ˈa], "Ah oui" [ˈa  wˈi], "Oui" [wˈi]
      if (family === 'mhm') {
        spoken = !hasAfterText || hasExclamation ? 'Oh oui' : 'Oui';
      } else if (family === 'm_long') {
        if (!hasAfterText || (hasExclamation && !hasSatisfactionClue)) {
          spoken = startsWithWord('oui') ? 'Oh' : 'Oh oui';
        } else if (
          (emotion === 'joie' || emotion === 'rire') &&
          !startsWithWord('oui') &&
          !startsWithWord('oh') &&
          !hasSatisfactionClue
        ) {
          spoken = 'Ah oui';
        } else {
          spoken = startsWithWord('oh') ? 'Ah' : 'Oh';
        }
      } else if (family === 'hum') {
        if (!hasAfterText && (hasExclamation || emotion === 'joie' || emotion === 'rire')) {
          spoken = startsWithWord('oui') ? 'Ah' : 'Ah oui';
        } else {
          spoken = startsWithWord('ah') ? 'Oh' : 'Ah';
        }
      } else {
        spoken = emotion === 'tendresse' || emotion === 'amour' ? 'Oh' : 'Ah';
      }
    } else {
      // Hésitation / doute / réflexion : "Euh" [ˈœ], "Heu" [ˈø], "Voyons" [v w a j ˈɔ ̃], "Mouais" [m w ˈɛ]
      const hasReflectiveClue =
        /^(?:laisse[- ]moi|réfléchi|attends?|voyons|comment|pourquoi)/i.test(afterLower) ||
        /\b(?:laisse[- ]moi\s+réfléchir|attends)\b/i.test(afterLower);
      const alreadyHasVoyons = startsWithWord('voyons') || hadWordJustBefore('voyons');
      const alreadyHasEuh = startsWithWord('euh') || hadWordJustBefore('euh');
      const alreadyHasHeu = startsWithWord('heu') || hadWordJustBefore('heu');

      if (isGrumpyEmotion && (family === 'm_long' || family === 'hmm')) {
        spoken = startsWithWord('mouais') ? 'Euh' : 'Mouais';
      } else if (family === 'mhm') {
        spoken = isGrumpyEmotion ? 'Euh' : 'Oui';
      } else if (family === 'hum') {
        if (hasReflectiveClue && !alreadyHasVoyons) {
          spoken = 'Voyons';
        } else {
          spoken = alreadyHasHeu ? 'Euh' : 'Heu';
        }
      } else if (family === 'm_long') {
        if (hasReflectiveClue && !alreadyHasVoyons) {
          spoken = 'Voyons';
        } else if (/\b(?:pas\s+s[ûu]r|bof|peut[- ]être)\b/i.test(afterLower)) {
          spoken = 'Mouais';
        } else {
          spoken = alreadyHasEuh ? 'Heu' : 'Euh';
        }
      } else if (hasReflectiveClue && !alreadyHasVoyons) {
        spoken = 'Voyons';
      } else {
        spoken = alreadyHasEuh ? 'Heu' : 'Euh';
      }
    }

    if (offset > 0 && /[\p{L}\p{N}]/u.test(wholeText[offset - 1])) {
      spoken = spoken.toLowerCase();
    } else if (offset > 0 && /[,;:—–-]\s*$/.test(beforeRaw)) {
      spoken = spoken.toLowerCase();
    }

    if (punct) {
      return spoken + punct;
    }
    if (hasAfterText) {
      return spoken + ',';
    }
    return spoken + '…';
  }

  const SPEECH_LEXICON = {
    version: 1,

    // 1. Rapports et unités à barre oblique évalués avant l'étape dates/heures
    preUnitRules: [
      {
        id: 'slash_24h_24',
        note: 'Évite la lecture brute de 24h/24',
        pattern: /\b24\s*h\s*\/\s*24\b/gi,
        replace: () => 'vingt-quatre heures sur vingt-quatre',
      },
      {
        id: 'slash_jours_sur_7',
        note: 'Ex. 7j/7, 5j/7 -> sept jours sur sept',
        pattern: /\b([1-7])\s*j(?:ours?)?\s*\/\s*7\b/gi,
        replace: (_, d) => integerToFrenchWords(Number(d)) + ' jours sur sept',
      },
      {
        id: 'slash_km_heure_avec_nombre',
        note: 'Variantes 30 km/heure, 1 km/heure (avant conversion des nombres seuls)',
        pattern: /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*km\s*\/\s*heures?(?![\p{L}\p{N}])/giu,
        replace: (_, numStr) =>
          formatStandardUnitFrench(numStr, 'kilomètre par heure', 'kilomètres par heure', false),
      },
      {
        id: 'slash_litres_aux_100',
        note: 'Ex. 6,5 L/100 ou 8 L/100 km -> huit litres aux cent',
        pattern: /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*[lL]\s*\/\s*100(?:\s*km\b)?(?![\p{L}\p{N}])/giu,
        replace: (full, numStr) => {
          const hasKm = /\bkm\s*$/i.test(full);
          return (
            formatStandardUnitFrench(numStr, 'litre', 'litres', false) +
            ' aux cent' +
            (hasKm ? ' kilomètres' : '')
          );
        },
      },
      {
        id: 'slash_debits_octets',
        note: 'Ex. 120 Mo/s, 2 Go/s -> cent vingt mégaoctets par seconde',
        pattern: /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*(To|Go|Mo|Ko)\s*\/\s*(s|sec|min|mn|h)\b/giu,
        replace: (_, numStr, sizeUnit, timeUnit) => {
          const sizeMap = {
            to: ['téraoctet', 'téraoctets'],
            go: ['gigaoctet', 'gigaoctets'],
            mo: ['mégaoctet', 'mégaoctets'],
            ko: ['kilooctet', 'kilooctets'],
          };
          const timeMap = {
            s: 'seconde',
            sec: 'seconde',
            min: 'minute',
            mn: 'minute',
            h: 'heure',
          };
          const [sg, pl] = sizeMap[String(sizeUnit).toLowerCase()] || ['octet', 'octets'];
          const perUnit = timeMap[String(timeUnit).toLowerCase()] || 'seconde';
          return formatStandardUnitFrench(numStr, sg, pl, false) + ' par ' + perUnit;
        },
      },
      {
        id: 'slash_tours_minute',
        note: 'Ex. 2000 tr/min -> deux mille tours par minute',
        pattern: /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*(?:tr|tours?)\s*\/\s*(min|mn|s|sec)\b/giu,
        replace: (_, numStr, timeUnit) => {
          const perUnit = String(timeUnit).toLowerCase().startsWith('s') ? 'seconde' : 'minute';
          return formatStandardUnitFrench(numStr, 'tour', 'tours', false) + ' par ' + perUnit;
        },
      },
      {
        id: 'slash_tarif_devise_avec_montant',
        note: 'Ex. 2,50 €/h, 2,50 €/mois, 50 €/mois, 1,85 €/L (avant expansion centimes)',
        pattern:
          /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*(€|\$|£)\s*\/\s*(heures?|h|jours?|j|semaines?|mois|ans?|années?|personnes?|pers\.?|kilos?|kg|litres?|l|km|kilomètres?)(?![\p{L}\p{N}])/giu,
        replace: (_, numStr, symbol, rawPer) =>
          formatCurrencyAmountFrench(numStr, symbol) + mapTariffPerUnitFrench(rawPer),
      },
      {
        id: 'slash_litres_par_temps',
        note: 'Ex. 5 L/min, 2 L/h -> cinq litres par minute',
        pattern: /(?<![\p{L}\p{N}])(-?\d+(?:[.,]\d+)?)\s*[lL]\s*\/\s*(min|mn|h|heure|heures|j|jour|jours|s|sec)\b/giu,
        replace: (_, numStr, timeUnit) => {
          const t = String(timeUnit).toLowerCase();
          const perUnit =
            t === 's' || t === 'sec'
              ? 'seconde'
              : t === 'min' || t === 'mn'
                ? 'minute'
                : t.startsWith('h')
                  ? 'heure'
                  : 'jour';
          return formatStandardUnitFrench(numStr, 'litre', 'litres', false) + ' par ' + perUnit;
        },
      },
    ],

    // 2. Unités / tarifs / conjonctions à barre oblique évalués après expansion des unités et devises
    postUnitRules: [
      {
        id: 'slash_km_h_sans_nombre',
        note: 'Ex. "en km/h" sans chiffre devant (sans impacter "30 km/h")',
        pattern: /(?<![\p{L}\p{N}])km\s*\/\s*h(?:eures?)?(?![\p{L}\p{N}])/giu,
        replace: () => 'kilomètres par heure',
      },
      {
        id: 'slash_m_s_sans_nombre',
        note: 'Ex. "en m/s" sans chiffre devant',
        pattern: /(?<![\p{L}\p{N}])m\s*\/\s*s(?![\p{L}\p{N}])/giu,
        replace: () => 'mètres par seconde',
      },
      {
        id: 'slash_tarif_apres_devise',
        note: 'Repli si la devise est déjà écrite en lettres (ex. cent euros/mois)',
        pattern:
          /(?<=\b(?:euro|euros|dollar|dollars|livre|livres))\s*\/\s*(heures?|h|jours?|j|semaines?|mois|ans?|années?|personnes?|pers\.?|kilos?|kg|litres?|l|km|kilomètres?)(?![\p{L}\p{N}])/giu,
        replace: (_, rawPer) => mapTariffPerUnitFrench(rawPer),
      },
      {
        id: 'slash_et_ou',
        note: 'Ex. et/ou -> et ou',
        pattern: /(?<![\p{L}\p{N}])et\s*\/\s*ou(?![\p{L}\p{N}])/giu,
        replace: () => 'et ou',
      },
      {
        id: 'slash_ou_et',
        note: 'Ex. ou/et -> ou et',
        pattern: /(?<![\p{L}\p{N}])ou\s*\/\s*et(?![\p{L}\p{N}])/giu,
        replace: () => 'ou et',
      },
      {
        id: 'slash_oui_non',
        note: 'Ex. oui/non -> oui ou non',
        pattern: /(?<![\p{L}\p{N}])oui\s*\/\s*non(?![\p{L}\p{N}])/giu,
        replace: () => 'oui ou non',
      },
      {
        id: 'slash_vrai_faux',
        note: 'Ex. vrai/faux -> vrai ou faux',
        pattern: /(?<![\p{L}\p{N}])vrai\s*\/\s*faux(?![\p{L}\p{N}])/giu,
        replace: () => 'vrai ou faux',
      },
      {
        id: 'slash_entre_mots_fallback',
        note: 'Évite toute lecture littérale de "/" entre deux mots français (ex. matin/soir)',
        pattern: /(?<=[\p{L}])\s*\/\s*(?=[\p{L}])/gu,
        replace: () => ' ',
      },
    ],

    // 3. Onomatopées vocales contextuelles (distinction hésitation / interrogation / satisfaction)
    onomatopoeiaRules: [
      {
        id: 'onomatopoeia_hum_hmm_mmmm',
        note: 'Évite épellation "m m m" ou prononciations artificielles via eSpeak-NG',
        pattern:
          /(?<![\p{L}\p{N}])(h+u+m+h*|h+m{2,}h*|hm|m{3,}h*|m{2,}h+|m+h+m+h*)(?![\p{L}\p{N}])([ \t]*([…?!.,:;]+|\.{3}))?/giu,
        replace: (match, word, _punctWithGap, punct, offset, wholeText, options) =>
          resolveContextualOnomatopoeia(match, word, _punctWithGap, punct, offset, wholeText, options),
      },
    ],

    // 4. Dictionnaire lexical extensible (mots entiers, insensible à la casse)
    lexicalRules: [
      {
        id: 'lex_coquin_audit_ref',
        enabled: false,
        note:
          'AUDIT PHONÉMIQUE (piper_phonemize.wasm / eSpeak-NG fr) : "coquin" -> [k o k ˈɛ ̃]. ' +
          'Les graphies "coquain", "cokin", "kokin", "coquint" génèrent exactement les mêmes phonèmes ' +
          '[k o k ˈɛ ̃] (gain nul). "co-quin" ne décale que l’accent sur o ; "coquun" bascule vers /œ̃/. ' +
          'Conservé intact tant qu’un test A/B sur fr_FR-siwis-low n’a pas validé une graphie plus fiable.',
        pattern: /(?<![\p{L}\p{N}])coquin(s)?(?![\p{L}\p{N}])/giu,
        replace: (full) => full,
      },
    ],
  };


  // 5. Dictionnaire de prononciation Piper Siwis (réversible, A/B par interrupteur)
  // Constat mesuré avec piper_phonemize.wasm (eSpeak-NG fr) le 29/12/2026 :
  // les phonèmes sont déjà corrects (bouquet [b u k ɛ] vs bouquin [b u k ɛ̃],
  // plains [plɛ̃] vs plais [plɛ], plaid [plɛd]). La confusion vient du modèle
  // acoustique low qui réalise mal la voyelle nasale finale. Une graphie qui
  // donne les mêmes phonèmes ne change donc RIEN (plaid/plaide/plède = [plɛd]).
  // Les entrées actives ci-dessous changent réellement la séquence : la nasale
  // finale devient voyelle orale + /n/ audible, perceptuellement distincte.
  // Le texte affiché et la mémoire ne sont jamais modifiés : seule la copie
  // envoyée à la synthèse passe par ce dictionnaire.
  const PRONUNCIATION_DICTIONARY = [
    {
      id: 'pron_bouquin',
      word: 'bouquin',
      spoken: 'bouquaine',
      ipaBefore: 'b u k ɛ̃',
      ipaAfter: 'b u k ɛ n',
      enabled: true,
      note: 'Distingue bouquin de bouquet [b u k ɛ] par un /n/ final audible.',
    },
    {
      id: 'pron_bouquins',
      word: 'bouquins',
      spoken: 'bouquaines',
      ipaBefore: 'b u k ɛ̃',
      ipaAfter: 'b u k ɛ n',
      enabled: true,
      note: 'Pluriel de bouquin.',
    },
    {
      id: 'pron_plains',
      word: 'plains',
      spoken: 'plaine',
      ipaBefore: 'p l ɛ̃',
      ipaAfter: 'p l ɛ n',
      enabled: true,
      note: '« je te plains » distingué de « je te plais » [p l ɛ].',
    },
    {
      id: 'pron_plaint',
      word: 'plaint',
      spoken: 'plaine',
      ipaBefore: 'p l ɛ̃',
      ipaAfter: 'p l ɛ n',
      enabled: true,
      note: '« il se plaint » ; ne touche pas plainte/plaintes.',
    },
    {
      id: 'pron_coquin',
      word: 'coquin',
      spoken: 'coquaine',
      ipaBefore: 'k o k ɛ̃',
      ipaAfter: 'k o k ɛ n',
      enabled: false,
      note: 'En attente de validation A/B à l’oreille avant activation.',
    },
    {
      id: 'pron_plaid',
      word: 'plaid',
      spoken: 'plaide',
      ipaBefore: 'p l ɛ d',
      ipaAfter: 'p l ɛ d',
      enabled: false,
      note: 'Graphie sans effet : phonèmes identiques. Le défaut est acoustique, pas phonémique.',
    },
  ];

  const PRONUNCIATION_TEST_PHRASES = [
    'Je suis sous mon plaid avec une infusion.',
    'Tu m’offres un bouquet ou un bouquin ?',
    'Je te plains, mais tu me plais.',
    'Il se plaint souvent, ce coquin.',
    'Un bon vin blanc, du pain et du vent.',
    'Mon bouquin est près du bouquet.',
  ];

  let lastPronunciationFixes = [];

  function applyPronunciationDictionary(text, options = {}) {
    const applied = [];
    if (!text || options.pronunciationFixes === false) {
      lastPronunciationFixes = applied;
      return { text: String(text || ''), applied };
    }
    let out = String(text);
    for (const entry of PRONUNCIATION_DICTIONARY) {
      if (!entry || entry.enabled === false || !entry.word || !entry.spoken) continue;
      const re = new RegExp('(?<![\\p{L}\\p{N}])' + entry.word + '(?![\\p{L}\\p{N}])', 'giu');
      out = out.replace(re, (match) => {
        applied.push(entry.id);
        if (match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase()) {
          return entry.spoken[0].toUpperCase() + entry.spoken.slice(1);
        }
        return entry.spoken;
      });
    }
    lastPronunciationFixes = applied;
    if (typeof options.onPronunciationFix === 'function' && applied.length > 0) {
      try { options.onPronunciationFix(applied.slice()); } catch (_) {}
    }
    return { text: out, applied };
  }

  function applyLexiconCategory(rules, text, options) {
    if (!Array.isArray(rules) || rules.length === 0 || !text) return text;
    let out = text;
    for (let i = 0; i < rules.length; i += 1) {
      const rule = rules[i];
      if (!rule || rule.enabled === false || !rule.pattern || typeof rule.replace !== 'function') {
        continue;
      }
      out = out.replace(rule.pattern, (...args) => rule.replace(...args, options));
    }
    return out;
  }

  function normalizeFrenchForSpeech(rawText, options = {}) {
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

    // 0. Custom pre-unit lexicon (24h/24, 7j/7, L/100, Mo/s, tr/min)
    text = applyLexiconCategory(SPEECH_LEXICON.preUnitRules, text, options);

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

    // 4. Compound units: km/h, m/s (règle existante "30 km/h" préservée intacte)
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
      (_, numStr) => formatCurrencyAmountFrench(numStr, '€')
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*\$/g,
      (_, numStr) => formatCurrencyAmountFrench(numStr, '$')
    );
    text = text.replace(
      /(?<![A-Za-zÀ-ÿ0-9])(-?\d+(?:[.,]\d+)?)\s*£/g,
      (_, numStr) => formatCurrencyAmountFrench(numStr, '£')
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
      { re: /\b(-?\d+(?:[.,]\d+)?)\s*hm\b/gi, sg: 'hectomètre', pl: 'hectomètres', demi: 'demi' },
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

    // 11b. Custom post-unit slash lexicon, contextual onomatopoeias & lexical pronunciation rules
    text = applyLexiconCategory(SPEECH_LEXICON.postUnitRules, text, options);
    text = applyLexiconCategory(SPEECH_LEXICON.onomatopoeiaRules, text, options);
    text = applyLexiconCategory(SPEECH_LEXICON.lexicalRules, text, options);
    text = applyPronunciationDictionary(text, options).text;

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

  const DEFAULT_SPEECH_SPEED = 1.0;
  const MIN_SPEECH_SPEED = 0.85;
  const MAX_SPEECH_SPEED = 1.10;

  function normalizeSpeechSpeed(candidate) {
    const raw = typeof candidate === 'string' ? candidate.replace(',', '.') : candidate;
    const num = Number(raw);
    if (!Number.isFinite(num)) return DEFAULT_SPEECH_SPEED;
    const clamped = Math.max(MIN_SPEECH_SPEED, Math.min(MAX_SPEECH_SPEED, num));
    return Math.round(clamped * 100) / 100;
  }

  function buildProsodyForSegment(
    text,
    kind,
    isLast,
    emotionProfile,
    speechSpeed = DEFAULT_SPEECH_SPEED
  ) {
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
    const baseLengthScale = Number(clamp(emotionProfile.lengthScale * lengthMul, 0.88, 1.14).toFixed(3));
    const safeSpeed = normalizeSpeechSpeed(speechSpeed);
    const lengthScale =
      safeSpeed === 1
        ? baseLengthScale
        : Number(clamp(baseLengthScale / safeSpeed, 0.78, 1.35).toFixed(3));

    return {
      scales: {
        noiseScale: Number(clamp(emotionProfile.noiseScale * noiseScaleMul, 0.52, 0.78).toFixed(3)),
        lengthScale,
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

  function segmentExpressiveSpeech(normalizedText, emotionOrOptions = 'neutre', maybeOptions = {}) {
    const clean = String(normalizedText || '').trim();
    if (!clean) return [];

    const optsObj =
      emotionOrOptions && typeof emotionOrOptions === 'object'
        ? emotionOrOptions
        : maybeOptions && typeof maybeOptions === 'object'
          ? maybeOptions
          : {};
    const emotion =
      typeof emotionOrOptions === 'string'
        ? emotionOrOptions
        : optsObj.emotion || 'neutre';
    const speechSpeed = normalizeSpeechSpeed(optsObj.speechSpeed);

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

    const FIRST_SEG_SHORT_MAX_CHARS = 26;
    const FIRST_SEG_MERGE_MAX_CHARS = 44;
    const FIRST_SEG_CLAUSE_PREFERRED_CHARS = 40;
    const FIRST_SEG_CLAUSE_MAX_CHARS = 44;
    const SECOND_SEG_MERGE_MAX_CHARS = 64;
    const SECOND_SEG_CLAUSE_PREFERRED_CHARS = 58;
    const SECOND_SEG_CLAUSE_MAX_CHARS = 64;
    const MIN_NATURAL_SPLIT_PREFIX_CHARS = 26;
    const MIN_NATURAL_SPLIT_TAIL_CHARS = 16;

    const NATURAL_CLAUSE_BOUNDARIES = [
      ', mais ',
      ', alors ',
      ', parce que ',
      ', donc ',
      ', puis ',
      ', et ',
      ' ; ',
      ' : ',
      ': ',
      ', ',
    ];

    const findNaturalClauseCut = (text, maxChars) => {
      if (!text || text.length <= maxChars) return -1;
      const windowSlice = text.slice(0, maxChars);

      for (let k = 0; k < NATURAL_CLAUSE_BOUNDARIES.length; k += 1) {
        const hint = NATURAL_CLAUSE_BOUNDARIES[k];
        let searchFrom = windowSlice.length;
        while (searchFrom >= 0) {
          const idx = windowSlice.lastIndexOf(hint, searchFrom);
          if (idx < 0) break;
          const cut = hint === ' ; ' || hint === ' : ' ? idx + 2 : idx + 1;
          if (cut >= MIN_NATURAL_SPLIT_PREFIX_CHARS) {
            const tailLen = text.slice(cut).trim().length;
            if (tailLen >= MIN_NATURAL_SPLIT_TAIL_CHARS) {
              return cut;
            }
          }
          searchFrom = idx - 1;
        }
      }
      return -1;
    };

    const wordBoundaryCut = (text, maxChars, minChars) => {
      const windowSlice = text.slice(0, maxChars + 1);
      let cut = windowSlice.lastIndexOf(' ', maxChars);
      while (cut >= minChars) {
        const tailWord = windowSlice.slice(0, cut).trim().split(/\s+/).pop().toLowerCase();
        if (!/^(?:ce|cet|cette|le|la|les|de|des|du|au|aux|un|une|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|votre|leur|leurs)$/.test(tailWord)) break;
        cut = windowSlice.lastIndexOf(' ', cut - 1);
      }
      return cut >= minChars ? cut : -1;
    };

    const takeNextClausePart = (remainingText, defaultMaxChars, slotIndex, currentSentenceKind) => {
      if (slotIndex === 0) {
        if (remainingText.length <= FIRST_SEG_CLAUSE_MAX_CHARS) {
          return { part: remainingText, rest: '', isFinal: true };
        }
        let cut = findNaturalClauseCut(remainingText, FIRST_SEG_CLAUSE_PREFERRED_CHARS);
        if (cut < 0) {
          cut = findNaturalClauseCut(remainingText, FIRST_SEG_CLAUSE_MAX_CHARS);
        }
        if (cut > 0) {
          const part = remainingText.slice(0, cut).trim();
          const rest = remainingText.slice(cut).trim();
          if (part && rest) {
            return { part, rest, isFinal: false };
          }
        }
        // RTF Piper mesuré > 1 sur Redmi : sans virgule exploitable, couper le
        // premier segment à une frontière de mot (idéalement avant un mot-outil)
        // plutôt que synthétiser 100-160 caractères avant le premier son.
        const firstWindow = remainingText.slice(0, FIRST_SEG_CLAUSE_MAX_CHARS + 1);
        const functionWordRe = /\s+(?=(?:que|qui|quand|comme|avec|pour|dans|sur|chez|sans|vers|après|avant|pendant|parce|mais|alors|donc|puis|et)\b)/giu;
        let wordCut = -1;
        let wm;
        while ((wm = functionWordRe.exec(firstWindow)) !== null) {
          if (wm.index >= 30) wordCut = wm.index;
        }
        if (wordCut < 0) {
          let spaceCut = firstWindow.lastIndexOf(' ', FIRST_SEG_CLAUSE_MAX_CHARS);
          while (spaceCut >= 30) {
            const tailWord = firstWindow.slice(0, spaceCut).trim().split(/\s+/).pop().toLowerCase();
            if (!/^(?:ce|cet|cette|le|la|les|de|des|du|au|aux|un|une|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|votre|leur|leurs)$/.test(tailWord)) break;
            spaceCut = firstWindow.lastIndexOf(' ', spaceCut - 1);
          }
          if (spaceCut >= 30) wordCut = spaceCut;
        }
        if (wordCut > 0) {
          const part = remainingText.slice(0, wordCut).trim();
          const rest = remainingText.slice(wordCut).trim();
          if (part && rest.length >= 12) {
            return { part, rest, isFinal: false };
          }
        }
        if (remainingText.length <= defaultMaxChars) {
          return { part: remainingText, rest: '', isFinal: true };
        }
        const fallbackParts = splitClauseAtNaturalBoundary(remainingText, defaultMaxChars).filter((c) =>
          /[\p{L}\p{N}]/u.test(c)
        );
        if (fallbackParts.length > 1) {
          return {
            part: fallbackParts[0],
            rest: fallbackParts.slice(1).join(' ').trim(),
            isFinal: false,
          };
        }
        return { part: remainingText, rest: '', isFinal: true };
      }

      if (slotIndex === 1) {
        const seg0 = merged[0];
        if (
          seg0 &&
          seg0.text.length <= FIRST_SEG_SHORT_MAX_CHARS &&
          !seg0.isSplitFragment &&
          (seg0.kind !== 'ellipsis' || seg0.text.length <= 12) &&
          currentSentenceKind !== 'ellipsis' &&
          seg0.mergedCount < 3
        ) {
          const roomInSeg0 = FIRST_SEG_MERGE_MAX_CHARS - seg0.text.length - 1;
          if (roomInSeg0 >= MIN_NATURAL_SPLIT_PREFIX_CHARS && remainingText.length > roomInSeg0) {
            const openerClauseCut = findNaturalClauseCut(remainingText, roomInSeg0);
            const openerCut = openerClauseCut > 0
              ? openerClauseCut
              : wordBoundaryCut(remainingText, roomInSeg0, 18);
            if (openerCut > 0) {
              const part = remainingText.slice(0, openerCut).trim();
              const rest = remainingText.slice(openerCut).trim();
              if (part && rest) {
                return { part, rest, isFinal: false };
              }
            }
          }
        }
        if (remainingText.length <= SECOND_SEG_CLAUSE_MAX_CHARS) {
          return { part: remainingText, rest: '', isFinal: true };
        }
        let cut = findNaturalClauseCut(remainingText, SECOND_SEG_CLAUSE_PREFERRED_CHARS);
        if (cut < 0) {
          cut = findNaturalClauseCut(remainingText, SECOND_SEG_CLAUSE_MAX_CHARS);
        }
        if (cut > 0) {
          const part = remainingText.slice(0, cut).trim();
          const rest = remainingText.slice(cut).trim();
          if (part && rest) {
            return { part, rest, isFinal: false };
          }
        }
        const seg1WordCut = wordBoundaryCut(remainingText, SECOND_SEG_CLAUSE_MAX_CHARS, 40);
        if (seg1WordCut > 0) {
          const part = remainingText.slice(0, seg1WordCut).trim();
          const rest = remainingText.slice(seg1WordCut).trim();
          if (part && rest) return { part, rest, isFinal: false };
        }
        if (remainingText.length <= defaultMaxChars) {
          return { part: remainingText, rest: '', isFinal: true };
        }
        const fallbackParts = splitClauseAtNaturalBoundary(remainingText, defaultMaxChars).filter((c) =>
          /[\p{L}\p{N}]/u.test(c)
        );
        if (fallbackParts.length > 1) {
          return {
            part: fallbackParts[0],
            rest: fallbackParts.slice(1).join(' ').trim(),
            isFinal: false,
          };
        }
        return { part: remainingText, rest: '', isFinal: true };
      }

      const tailParts = splitClauseAtNaturalBoundary(remainingText, defaultMaxChars).filter((c) =>
        /[\p{L}\p{N}]/u.test(c)
      );
      if (tailParts.length === 0) {
        return { part: '', rest: '', isFinal: true };
      }
      if (tailParts.length === 1) {
        return { part: tailParts[0], rest: '', isFinal: true };
      }
      return {
        part: tailParts[0],
        rest: tailParts.slice(1).join(' ').trim(),
        isFinal: false,
      };
    };

    const merged = [];

    const canShortMerge = (prevSeg, nextText, nextKind, nextIsSplitFragment) => {
      if (!prevSeg) return false;
      const isSeg0 = merged.length === 1 && prevSeg === merged[0];
      const isSeg1 = merged.length === 2 && prevSeg === merged[1];
      const shortMaxChars = isSeg0 ? FIRST_SEG_SHORT_MAX_CHARS : SHORT_SEGMENT_MAX_CHARS;
      const mergeMaxChars = isSeg0
        ? FIRST_SEG_MERGE_MAX_CHARS
        : isSeg1
          ? SECOND_SEG_MERGE_MAX_CHARS
          : SHORT_MERGE_MAX_CHARS;

      if (prevSeg.text.length > shortMaxChars) return false;
      if (
        prevSeg.isSplitFragment ||
        (prevSeg.kind === 'ellipsis' && prevSeg.text.length > 12) ||
        nextKind === 'ellipsis'
      ) {
        return false;
      }
      if (prevSeg.text.length + 1 + nextText.length > mergeMaxChars) {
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

    for (let i = 0; i < rawSentences.length; i += 1) {
      const sentence = rawSentences[i];
      const sentenceKind = detectSentenceKind(sentence);
      const prev = merged.length > 0 ? merged[merged.length - 1] : null;
      const prevShortLimit =
        merged.length === 1 && prev === merged[0]
          ? FIRST_SEG_SHORT_MAX_CHARS
          : SHORT_SEGMENT_MAX_CHARS;
      const prevIsShort = Boolean(prev && prev.text.length <= prevShortLimit);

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
      const maxClauseChars =
        prevIsShort && merged.length >= 2
          ? Math.min(defaultMaxClauseChars, AFTER_SHORT_MAX_CHARS)
          : defaultMaxClauseChars;

      let remainingSentence = sentence;
      while (remainingSentence) {
        const slotIndex = merged.length;
        const chunk = takeNextClausePart(remainingSentence, maxClauseChars, slotIndex, sentenceKind);
        const partText = chunk.part;
        remainingSentence = chunk.rest;
        if (!partText || !/[\p{L}\p{N}]/u.test(partText)) {
          continue;
        }

        const isFinalPartOfSentence = chunk.isFinal || !remainingSentence;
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
        const isSecondSegment = merged.length === 2;
        const maxStatementMergeChars = isFirstSegment
          ? FIRST_SEG_MERGE_MAX_CHARS
          : isSecondSegment
            ? Math.min(
                SECOND_SEG_MERGE_MAX_CHARS,
                curPrev && curPrev.afterShortUnmerged ? AFTER_SHORT_MAX_CHARS : SECOND_SEG_MERGE_MAX_CHARS
              )
            : curPrev && curPrev.afterShortUnmerged
              ? AFTER_SHORT_MAX_CHARS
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
            afterShortUnmerged: Boolean(
              curPrev &&
                curPrev.text.length <=
                  (merged.length === 1 ? FIRST_SEG_SHORT_MAX_CHARS : SHORT_SEGMENT_MAX_CHARS)
            ),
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
        emotionProfile,
        speechSpeed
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
    SPEECH_LEXICON,
    DEFAULT_SPEECH_SPEED,
    MIN_SPEECH_SPEED,
    MAX_SPEECH_SPEED,
    normalizeSpeechSpeed,
    integerToFrenchWords,
    decimalStrToFrenchWords,
    ordinalSuffixToFrench,
    timeToFrenchWords,
    normalizeFrenchForSpeech,
    PRONUNCIATION_DICTIONARY,
    PRONUNCIATION_TEST_PHRASES,
    applyPronunciationDictionary,
    getLastPronunciationFixes: () => lastPronunciationFixes.slice(),
    getEmotionProsodyProfile,
    segmentExpressiveSpeech,
  };
})();
