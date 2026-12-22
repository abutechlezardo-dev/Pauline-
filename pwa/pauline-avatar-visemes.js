(() => {
  'use strict';

  const VISEME_BUILD_ID = 'p3c-avatar-visemes-20261222';

  const VISEME_TIMING_CONFIG = Object.freeze({
    // Durée minimale d'affichage pour un visème standard (~145 ms = articulation calme et naturelle)
    minVisemeDurationSec: 0.145,
    // Durée minimale légèrement plus courte pour préserver les consonnes saillantes (M/B/P, F/V)
    minSalientVisemeDurationSec: 0.115,
    // Durée minimale pour conserver une vraie fermeture de ponctuation (sinon absorbée)
    minPauseRestDurationSec: 0.165,
    // Seuil anti-rebond A -> B -> A dans la timeline
    bounceWindowSec: 0.200,
    // Cadence douce maximale (visèmes distincts par seconde) — rythme posé et réaliste en 2D
    maxVisemesPerSec: 4.5,
  });

  const SALIENT_CONSONANTS = new Set(['closed', 'fv']);

  const VISEME_SALIENCE = Object.freeze({
    open: 4.0,
    oo: 4.0,
    ee: 3.5,
    closed: 3.2,
    fv: 3.0,
    mid: 2.2,
    ldtn: 1.8,
    rest: 1.0,
  });

  const VISEME_IDS = Object.freeze([
    'rest',
    'closed',
    'fv',
    'open',
    'ee',
    'oo',
    'mid',
    'ldtn',
  ]);

  const VISEME_TO_LAYER_ID = Object.freeze({
    rest: 'mouth-closed',
    closed: 'mouth-mbp',
    fv: 'mouth-fv',
    open: 'mouth-open',
    ee: 'mouth-ee',
    oo: 'mouth-oo',
    mid: 'mouth-half',
    ldtn: 'mouth-ldtn',
  });

  /**
   * Repli immédiat vers les 3 calques historiques si un PNG optionnel manque.
   */
  const VISEME_CORE_FALLBACK = Object.freeze({
    rest: 'mouth-closed',
    closed: 'mouth-closed',
    fv: 'mouth-half',
    open: 'mouth-open',
    ee: 'mouth-half',
    oo: 'mouth-open',
    mid: 'mouth-half',
    ldtn: 'mouth-half',
  });

  const COMBINING_TILDE = '\u0303';
  const LENGTH_MARKS = new Set(['ː', 'ˑ']);
  const IGNORED_PROSODY = new Set([
    'ˈ',
    'ˌ',
    '‿',
    '͡',
    '͜',
    '^',
    '$',
    '_',
    'ʼ',
    'ʰ',
    'ʲ',
    'ʷ',
    'ˠ',
    'ˤ',
    '̃',
    '\u0301',
    '\u0300',
    '\u032f',
    '\u0329',
    '\u0361',
    '\u200d',
    '\u200c',
    '\ufeff',
  ]);

  const LONG_PUNCTUATION = new Set(['.', '!', '?', '…']);
  const SHORT_PUNCTUATION = new Set([',', ';', ':', '—', '–', '-', '(', ')', '«', '»', '"']);

  /**
   * Table de correspondance IPA français (sortie eSpeak-ng de piper_phonemize)
   * vers les 8 visèmes de Pauline.
   */
  const PHONEME_MAP = Object.freeze({
    // Bilabiales fermées : M, B, P
    m: { viseme: 'closed', weight: 0.92 },
    b: { viseme: 'closed', weight: 0.88 },
    p: { viseme: 'closed', weight: 0.88 },

    // Labiodentales : F, V
    f: { viseme: 'fv', weight: 0.96 },
    v: { viseme: 'fv', weight: 0.94 },

    // Voyelles ouvertes : A, ɑ, ɑ̃, ɔ, ɛ, œ
    a: { viseme: 'open', weight: 1.38 },
    ɑ: { viseme: 'open', weight: 1.40 },
    'ɑ̃': { viseme: 'open', weight: 1.48 },
    'ã': { viseme: 'open', weight: 1.48 },
    ɔ: { viseme: 'open', weight: 1.28 },
    ɛ: { viseme: 'open', weight: 1.22 },
    æ: { viseme: 'open', weight: 1.26 },
    ɐ: { viseme: 'open', weight: 1.15 },
    ʌ: { viseme: 'open', weight: 1.20 },
    œ: { viseme: 'open', weight: 1.22 },

    // Étirées horizontalement : I, É, et sifflantes/palatales étirées
    i: { viseme: 'ee', weight: 1.32 },
    ɪ: { viseme: 'ee', weight: 1.12 },
    e: { viseme: 'ee', weight: 1.30 },
    j: { viseme: 'ee', weight: 0.72 },
    s: { viseme: 'ee', weight: 0.96 },
    z: { viseme: 'ee', weight: 0.92 },
    ʃ: { viseme: 'ee', weight: 0.94 },
    ʒ: { viseme: 'ee', weight: 0.90 },
    ɲ: { viseme: 'ee', weight: 0.78 },

    // Arrondies : O, OU, U, semi-voyelles labio-vélaires, nasal ɔ̃
    o: { viseme: 'oo', weight: 1.38 },
    u: { viseme: 'oo', weight: 1.36 },
    ʊ: { viseme: 'oo', weight: 1.15 },
    y: { viseme: 'oo', weight: 1.26 },
    w: { viseme: 'oo', weight: 0.76 },
    ɥ: { viseme: 'oo', weight: 0.74 },
    'ɔ̃': { viseme: 'oo', weight: 1.46 },
    'õ': { viseme: 'oo', weight: 1.46 },

    // Moyennes / neutres ouvertes : E/ə, EU, nasales ɛ̃/œ̃, vélaires/uvulaires
    ə: { viseme: 'mid', weight: 0.85 },
    ø: { viseme: 'mid', weight: 1.28 },
    'ɛ̃': { viseme: 'mid', weight: 1.42 },
    'œ̃': { viseme: 'mid', weight: 1.40 },
    'ẽ': { viseme: 'mid', weight: 1.40 },
    k: { viseme: 'mid', weight: 0.70 },
    ɡ: { viseme: 'mid', weight: 0.70 },
    g: { viseme: 'mid', weight: 0.70 },
    ʁ: { viseme: 'mid', weight: 0.76 },
    ʀ: { viseme: 'mid', weight: 0.76 },
    r: { viseme: 'mid', weight: 0.74 },
    ɾ: { viseme: 'mid', weight: 0.72 },
    ŋ: { viseme: 'mid', weight: 0.76 },
    h: { viseme: 'mid', weight: 0.55 },
    x: { viseme: 'mid', weight: 0.72 },

    // Alvéolaires / dentales : L, D, T, N
    l: { viseme: 'ldtn', weight: 0.80 },
    d: { viseme: 'ldtn', weight: 0.76 },
    t: { viseme: 'ldtn', weight: 0.76 },
    n: { viseme: 'ldtn', weight: 0.80 },
    θ: { viseme: 'ldtn', weight: 0.80 },
    ð: { viseme: 'ldtn', weight: 0.78 },
  });

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  /**
   * Normalise un tableau brut de phonèmes eSpeak-ng en jetons articulatoires
   * (fusion des tildes nasales décomposées, allongement par 'ː', filtrage prosodique).
   */
  function normalizePhonemeTokens(rawPhonemes) {
    if (!Array.isArray(rawPhonemes) || rawPhonemes.length === 0) return [];
    const tokens = [];

    for (let i = 0; i < rawPhonemes.length; i += 1) {
      const raw = rawPhonemes[i];
      if (typeof raw !== 'string' || raw.length === 0) continue;

      const trimmed = raw;
      if (trimmed === COMBINING_TILDE && tokens.length > 0) {
        tokens[tokens.length - 1].symbol = (tokens[tokens.length - 1].symbol + COMBINING_TILDE).normalize('NFC');
        continue;
      }
      if (LENGTH_MARKS.has(trimmed)) {
        if (tokens.length > 0 && tokens[tokens.length - 1].kind === 'phone') {
          tokens[tokens.length - 1].lengthBoost = 1.45;
        }
        continue;
      }
      if (IGNORED_PROSODY.has(trimmed)) {
        continue;
      }

      if (trimmed === ' ' || trimmed === '\t' || trimmed === '\n') {
        tokens.push({ symbol: ' ', kind: 'space', lengthBoost: 1 });
        continue;
      }
      if (LONG_PUNCTUATION.has(trimmed)) {
        tokens.push({ symbol: trimmed, kind: 'long_punct', lengthBoost: 1 });
        continue;
      }
      if (SHORT_PUNCTUATION.has(trimmed)) {
        tokens.push({ symbol: trimmed, kind: 'short_punct', lengthBoost: 1 });
        continue;
      }

      // Certains symboles eSpeak arrivent déjà en plusieurs caractères (ex. 'ɑ̃', 'aː', 'ˈa')
      const cleaned = trimmed.replace(/[ˈˌ‿͜͡^$_ʼʰʲʷˠˤ\u200d\u200c\ufeff]/g, '');
      if (!cleaned) continue;
      if (cleaned.includes('ː') || cleaned.includes('ˑ')) {
        const base = cleaned.replace(/[ːˑ]/g, '').normalize('NFC');
        if (base) {
          tokens.push({ symbol: base, kind: 'phone', lengthBoost: 1.45 });
        } else if (tokens.length > 0 && tokens[tokens.length - 1].kind === 'phone') {
          tokens[tokens.length - 1].lengthBoost = 1.45;
        }
        continue;
      }

      tokens.push({ symbol: cleaned.normalize('NFC'), kind: 'phone', lengthBoost: 1 });
    }

    // Supprime les espaces et ponctuations de début/fin car le silence PCM est déjà trimmé
    while (tokens.length > 0 && tokens[0].kind !== 'phone') {
      tokens.shift();
    }
    while (tokens.length > 0 && tokens[tokens.length - 1].kind !== 'phone') {
      tokens.pop();
    }

    return tokens;
  }

  /**
   * Traduit un phonème IPA français individuel en { viseme, weight }.
   */
  function mapPhonemeToViseme(rawSymbol) {
    if (typeof rawSymbol !== 'string' || rawSymbol.length === 0) {
      return { viseme: 'rest', weight: 0.2 };
    }
    const nfc = rawSymbol.normalize('NFC');
    if (nfc === ' ') {
      return { viseme: 'rest', weight: 0.14 };
    }
    if (SHORT_PUNCTUATION.has(nfc)) {
      return { viseme: 'rest', weight: 1.1 };
    }
    if (LONG_PUNCTUATION.has(nfc)) {
      return { viseme: 'rest', weight: 1.55 };
    }

    if (Object.prototype.hasOwnProperty.call(PHONEME_MAP, nfc)) {
      return PHONEME_MAP[nfc];
    }

    // Normalisation NFD pour décomposer une voyelle nasalisée/diacritique inconnue
    const lower = nfc.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(PHONEME_MAP, lower)) {
      return PHONEME_MAP[lower];
    }

    // Si symbole composite (ex. diphtongue ou affriquée), prend le 1er caractère connu
    const baseChar = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (Object.prototype.hasOwnProperty.call(PHONEME_MAP, baseChar)) {
      return PHONEME_MAP[baseChar];
    }
    for (let i = 0; i < baseChar.length; i += 1) {
      const ch = baseChar[i];
      if (Object.prototype.hasOwnProperty.call(PHONEME_MAP, ch)) {
        return PHONEME_MAP[ch];
      }
    }

    return { viseme: 'mid', weight: 0.65 };
  }

  function resolveSegmentMinDurationSec(seg, cfg) {
    if (!seg) return cfg.minVisemeDurationSec;
    if (seg.viseme === 'rest') return cfg.minPauseRestDurationSec;
    if (SALIENT_CONSONANTS.has(seg.viseme)) return cfg.minSalientVisemeDurationSec;
    return cfg.minVisemeDurationSec;
  }

  function mergeIdenticalNeighbors(list) {
    const out = [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const last = out.length > 0 ? out[out.length - 1] : null;
      if (last && last.viseme === item.viseme) {
        last.weight += item.weight;
        last.phoneme += item.phoneme === ' ' ? '' : item.phoneme;
        last.dur += item.dur;
        last.isPunctRest = Boolean(last.isPunctRest || item.isPunctRest);
      } else {
        out.push({
          viseme: item.viseme,
          phoneme: item.phoneme,
          weight: item.weight,
          dur: item.dur,
          isPunctRest: Boolean(item.isPunctRest),
        });
      }
    }
    return out;
  }

  /**
   * Stabilise les segments d'une timeline pour éviter toute agitation ou effet saccadé :
   * 1) préserve les consonnes saillantes (M/B/P, F/V) en empruntant un peu aux voyelles longues ;
   * 2) absorbe les segments ultra-courts et micro-pauses dans le voisin le plus saillant ;
   * 3) supprime les oscillations rapides A -> B -> A ;
   * 4) respecte la cadence douce maximale (maxVisemesPerSec).
   */
  function stabilizeVisemeSegments(rawSegments, durationSec, timingOverrides) {
    const cfg = {
      ...VISEME_TIMING_CONFIG,
      ...(timingOverrides && typeof timingOverrides === 'object' ? timingOverrides : {}),
    };

    if (!Array.isArray(rawSegments) || rawSegments.length === 0 || durationSec <= 0) {
      return [];
    }

    let list = mergeIdenticalNeighbors(rawSegments);
    if (list.length === 1) return list;

    // Passe 1 : absorption itérative des segments non saillants trop courts (les voyelles voisines s'allongent ainsi naturellement)
    function borrowForSalientConsonants() {
      for (let i = 0; i < list.length; i += 1) {
        const seg = list[i];
        if (!SALIENT_CONSONANTS.has(seg.viseme)) continue;
        const needed = cfg.minSalientVisemeDurationSec - seg.dur;
        if (needed <= 0) continue;

        const prev = i > 0 ? list[i - 1] : null;
        const next = i < list.length - 1 ? list[i + 1] : null;
        const donor =
          prev && next
            ? prev.dur >= next.dur
              ? prev
              : next
            : prev || next;
        if (!donor) continue;

        const donorFloor = resolveSegmentMinDurationSec(donor, cfg);
        const transferable = Math.max(0, donor.dur - donorFloor);
        if (transferable > 0) {
          const take = Math.min(needed, transferable);
          donor.dur -= take;
          seg.dur += take;
        }
      }
    }

    function absorbShortSegments(onlyNonSalient) {
      let guard = 0;
      while (list.length > 1 && guard < 128) {
        guard += 1;
        let candidateIdx = -1;
        let candidateShortfall = 0;

        for (let i = 0; i < list.length; i += 1) {
          const seg = list[i];
          if (onlyNonSalient && SALIENT_CONSONANTS.has(seg.viseme)) continue;
          const minDur = resolveSegmentMinDurationSec(seg, cfg);
          const shortfall = minDur - seg.dur;
          if (shortfall > 0.0005 && (candidateIdx === -1 || shortfall > candidateShortfall)) {
            candidateIdx = i;
            candidateShortfall = shortfall;
          }
        }

        if (candidateIdx === -1) break;

        const seg = list[candidateIdx];
        const prev = candidateIdx > 0 ? list[candidateIdx - 1] : null;
        const next = candidateIdx < list.length - 1 ? list[candidateIdx + 1] : null;

        let target;
        if (prev && next && prev.viseme === next.viseme) {
          // Cas A -> tiny B -> A : fusionne proprement en un seul A
          target = prev;
          target.dur += seg.dur;
          target.weight += seg.weight;
          target.phoneme += seg.phoneme;
          list.splice(candidateIdx, 1);
          list = mergeIdenticalNeighbors(list);
          continue;
        } else if (prev && next) {
          const pScore = (VISEME_SALIENCE[prev.viseme] || 1) + (prev.dur >= cfg.minVisemeDurationSec ? 0.4 : 0);
          const nScore = (VISEME_SALIENCE[next.viseme] || 1) + (next.dur >= cfg.minVisemeDurationSec ? 0.4 : 0);
          target = nScore > pScore ? next : prev;
        } else {
          target = prev || next;
        }

        if (!target) break;
        target.dur += seg.dur;
        target.weight += seg.weight;
        target.phoneme += seg.phoneme;
        list.splice(candidateIdx, 1);
        list = mergeIdenticalNeighbors(list);
      }
    }

    absorbShortSegments(true);
    // Passe 2 : les consonnes saillantes (M/B/P, F/V) empruntent aux voyelles désormais consolidées
    borrowForSalientConsonants();
    // Nettoyage final si un segment reste encore sous sa durée minimale
    absorbShortSegments(false);

    // Passe 3 : anti-rebond A -> B -> A lorsque B reste bref et non saillant
    let bounced = true;
    let guard = 0;
    while (bounced && list.length >= 3 && guard < 32) {
      bounced = false;
      guard += 1;
      for (let i = 1; i < list.length - 1; i += 1) {
        const prev = list[i - 1];
        const mid = list[i];
        const next = list[i + 1];
        const isKeepable =
          (SALIENT_CONSONANTS.has(mid.viseme) && mid.dur >= cfg.minSalientVisemeDurationSec) ||
          (mid.viseme === 'rest' && mid.dur >= cfg.minPauseRestDurationSec);
        if (prev.viseme === next.viseme && !isKeepable && mid.dur < cfg.bounceWindowSec) {
          prev.dur += mid.dur + next.dur;
          prev.weight += mid.weight + next.weight;
          prev.phoneme += mid.phoneme + next.phoneme;
          list.splice(i, 2);
          bounced = true;
          break;
        }
      }
    }

    // Passe 4 : limite souple de cadence (maxVisemesPerSec) sur les phrases très rapides
    const maxCount = Math.max(1, Math.round(durationSec * cfg.maxVisemesPerSec));
    while (list.length > maxCount && list.length > 1) {
      let weakIdx = -1;
      let weakScore = Infinity;
      for (let i = 0; i < list.length; i += 1) {
        const s = list[i];
        // Préserve en priorité les longues pauses et les consonnes labiales saillantes (M/B/P, F/V)
        const sal = VISEME_SALIENCE[s.viseme] || 1;
        const bonus = (s.isPunctRest ? 2.5 : 0) + (SALIENT_CONSONANTS.has(s.viseme) ? 2.8 : 0);
        const score = s.dur * (sal + bonus);
        if (score < weakScore) {
          weakScore = score;
          weakIdx = i;
        }
      }
      if (weakIdx === -1) break;
      const seg = list[weakIdx];
      const prev = weakIdx > 0 ? list[weakIdx - 1] : null;
      const next = weakIdx < list.length - 1 ? list[weakIdx + 1] : null;
      const target =
        prev && next
          ? (VISEME_SALIENCE[next.viseme] || 1) > (VISEME_SALIENCE[prev.viseme] || 1)
            ? next
            : prev
          : prev || next;
      if (!target) break;
      target.dur += seg.dur;
      target.weight += seg.weight;
      target.phoneme += seg.phoneme;
      list.splice(weakIdx, 1);
      list = mergeIdenticalNeighbors(list);
    }

    // Renormalise la somme exacte des durées sur durationSec
    let sumDur = 0;
    for (let i = 0; i < list.length; i += 1) sumDur += Math.max(0.001, list[i].dur);
    if (sumDur > 0) {
      const scale = durationSec / sumDur;
      for (let i = 0; i < list.length; i += 1) {
        list[i].dur *= scale;
      }
    }

    return list;
  }

  /**
   * Construit une timeline synchronisée sur la fenêtre Web Audio exacte [startAtCtx, endAtCtx]
   * d'un chunk Piper déjà trimmé, puis lissée (durée minimale, fusion, anti-rebond).
   * Note honnête : le modèle .onnx de Piper Siwis n'expose pas de tenseur de durées par phonème ;
   * la fenêtre globale du chunk est donc exacte (AudioContext) et la répartition interne repose
   * sur des poids phonétiques français réalistes.
   */
  function buildChunkVisemeTimeline(rawPhonemes, startAtCtx, endAtCtx, timingOverrides = null) {
    if (
      !isFiniteNumber(startAtCtx) ||
      !isFiniteNumber(endAtCtx) ||
      endAtCtx <= startAtCtx
    ) {
      return null;
    }

    const tokens = normalizePhonemeTokens(rawPhonemes);
    if (tokens.length === 0) return null;

    const weighted = [];
    let totalWeight = 0;

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.kind === 'space') {
        // Les espaces inter-mots en parole continue ne ferment plus la bouche (anti-agitation).
        continue;
      }
      const mapped = mapPhonemeToViseme(token.symbol);
      let weight = mapped.weight * (token.lengthBoost || 1);
      let isPunctRest = false;

      if (token.kind === 'short_punct') {
        weight = 1.25;
        isPunctRest = true;
      } else if (token.kind === 'long_punct') {
        weight = 1.75;
        isPunctRest = true;
      }

      if (weight <= 0) continue;
      weighted.push({
        viseme: mapped.viseme,
        phoneme: token.symbol,
        weight,
        dur: 0,
        isPunctRest,
      });
      totalWeight += weight;
    }

    if (weighted.length === 0 || totalWeight <= 0) return null;

    const durationSec = endAtCtx - startAtCtx;
    for (let i = 0; i < weighted.length; i += 1) {
      weighted[i].dur = (weighted[i].weight / totalWeight) * durationSec;
    }

    const stabilized = stabilizeVisemeSegments(weighted, durationSec, timingOverrides);
    if (stabilized.length === 0) return null;

    const entries = [];
    let cursor = startAtCtx;

    for (let i = 0; i < stabilized.length; i += 1) {
      const seg = stabilized[i];
      const segEnd = i === stabilized.length - 1 ? endAtCtx : cursor + seg.dur;
      entries.push({
        viseme: seg.viseme,
        layerId: VISEME_TO_LAYER_ID[seg.viseme] || 'mouth-closed',
        phoneme: seg.phoneme,
        startAtCtx: cursor,
        endAtCtx: segEnd,
      });
      cursor = segEnd;
    }

    return {
      startAtCtx,
      endAtCtx,
      entries,
    };
  }

  /**
   * File ordonnée de chunks planifiés sur AudioContext.
   */
  function createVisemeQueue() {
    let chunks = [];

    function prune(nowCtx) {
      if (!isFiniteNumber(nowCtx)) return;
      chunks = chunks.filter((chunk) => chunk.endAtCtx >= nowCtx - 0.15);
    }

    function scheduleChunk(rawPhonemes, startAtCtx, endAtCtx, runId = null) {
      const timeline = buildChunkVisemeTimeline(rawPhonemes, startAtCtx, endAtCtx);
      if (!timeline) return null;
      timeline.runId = runId;
      chunks.push(timeline);
      chunks.sort((a, b) => a.startAtCtx - b.startAtCtx);
      return timeline;
    }

    function clear(onlyRunId = null) {
      if (onlyRunId === null) {
        chunks = [];
        return;
      }
      chunks = chunks.filter((chunk) => chunk.runId !== onlyRunId);
    }

    function sample(nowCtx) {
      if (!isFiniteNumber(nowCtx) || chunks.length === 0) {
        return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
      }

      prune(nowCtx);
      if (chunks.length === 0) {
        return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
      }

      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i];
        if (nowCtx >= chunk.startAtCtx && nowCtx <= chunk.endAtCtx) {
          const entries = chunk.entries;
          // Recherche binaire légère (adaptée aux phrases longues sur mobile)
          let lo = 0;
          let hi = entries.length - 1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            const entry = entries[mid];
            if (nowCtx < entry.startAtCtx) {
              hi = mid - 1;
            } else if (nowCtx > entry.endAtCtx) {
              lo = mid + 1;
            } else {
              return {
                active: true,
                viseme: entry.viseme,
                layerId: entry.layerId,
                phoneme: entry.phoneme,
                source: 'phoneme',
              };
            }
          }
          const last = entries[entries.length - 1];
          return {
            active: true,
            viseme: last.viseme,
            layerId: last.layerId,
            phoneme: last.phoneme,
            source: 'phoneme',
          };
        }
      }

      // Entre deux chunks pré-planifiés (pause respiratoire) : bouche neutre fermée
      const hasFuture = chunks.some((chunk) => chunk.startAtCtx > nowCtx);
      if (hasFuture) {
        return {
          active: true,
          viseme: 'rest',
          layerId: 'mouth-closed',
          phoneme: '',
          source: 'pause',
        };
      }

      return { active: false, viseme: 'rest', layerId: 'mouth-closed', phoneme: '', source: 'none' };
    }

    function size() {
      return chunks.length;
    }

    return {
      scheduleChunk,
      clear,
      sample,
      size,
    };
  }

  const exported = {
    VISEME_BUILD_ID,
    VISEME_IDS,
    VISEME_TO_LAYER_ID,
    VISEME_CORE_FALLBACK,
    VISEME_TIMING_CONFIG,
    VISEME_SALIENCE,
    PHONEME_MAP,
    normalizePhonemeTokens,
    mapPhonemeToViseme,
    stabilizeVisemeSegments,
    buildChunkVisemeTimeline,
    createVisemeQueue,
  };

  if (typeof window !== 'undefined') {
    window.PaulineAvatarVisemes = exported;
  } else if (typeof globalThis !== 'undefined') {
    globalThis.PaulineAvatarVisemes = exported;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})();
