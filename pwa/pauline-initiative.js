'use strict';
/*
 * Initiative conversationnelle de Pauline — lot 1, vocal uniquement.
 * Moteur pur : décide si une relance est permise et quel fil reprendre.
 * Priorité à la conversation (question, projet, curiosité, humour, opinion,
 * jeu) ; la vie simulée ne sert que si l'événement est nouveau et non répété.
 */
(function initPaulineInitiative(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PaulineInitiative = api;
})(typeof window !== 'undefined' ? window : null, function factory() {
  const LEVELS = {
    doux: { cooldownMs: 4 * 3600000, maxPerDay: 2, jitterMaxMs: 10000, backoffMultiplier: 3 },
    normal: { cooldownMs: 90 * 60000, maxPerDay: 4, jitterMaxMs: 8000, backoffMultiplier: 2.5 },
    vif: { cooldownMs: 45 * 60000, maxPerDay: 6, jitterMaxMs: 6000, backoffMultiplier: 2 },
  };

  const THREAD_TYPES = new Set([
    'question_en_attente',
    'fil_ouvert',
    'projet_commun',
    'evenement_a_suivre',
    'curiosite',
    'humour_callback',
    'opinion',
    'jeu_defi',
    'rituel',
    'vie_de_pauline',
  ]);

  const TYPE_BONUS = {
    question_en_attente: 34,
    projet_commun: 30,
    evenement_a_suivre: 28,
    curiosite: 26,
    fil_ouvert: 24,
    humour_callback: 22,
    opinion: 20,
    jeu_defi: 18,
    rituel: 12,
    vie_de_pauline: 0,
  };

  // Motifs de décor du soir : cooldown long, jamais le sujet par défaut.
  const MOTIF_RULES = [
    {
      id: 'cocooning_soir',
      cooldownMs: 7 * 24 * 3600000,
      terms: ['plaid', 'infusion', 'tisane', 'jazz', 'couverture', 'sous la couette'],
      comboTerms: ['canape', 'bouquin', 'roman', 'the vert', 'playlist douce', 'musique douce'],
    },
    {
      id: 'decor_maison_soir',
      cooldownMs: 3 * 24 * 3600000,
      terms: ['pyjama', 'bain chaud', 'soin du visage', 'cocooning', 'serie tranquille', 'film tranquille'],
      comboTerms: [],
    },
  ];

  function clampInt(value, fallback, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  function normalizeText(value) {
    return String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function cleanText(value, max = 240) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  function topicKeyFromText(value) {
    const stop = new Set(['avec', 'pour', 'dans', 'chez', 'alors', 'juste', 'faire', 'fait', 'plus', 'moins', 'tres', 'cette', 'celui', 'celle', 'notre', 'votre', 'leur', 'elle', 'lui', 'moi', 'toi', 'nous', 'vous', 'quand', 'comment', 'pourquoi', 'parce', 'aussi', 'encore', 'toujours', 'souvent', 'soir', 'soiree', 'jour', 'journee', 'maison', 'pauline']);
    return normalizeText(value)
      .split(' ')
      .filter((w) => w.length >= 4 && !stop.has(w))
      .slice(0, 4)
      .join('-');
  }

  function normalizeSettings(raw = {}) {
    const level = Object.prototype.hasOwnProperty.call(LEVELS, raw.initiativeLevel)
      ? raw.initiativeLevel
      : Object.prototype.hasOwnProperty.call(LEVELS, raw.level)
        ? raw.level
        : 'doux';
    const base = LEVELS[level];
    const silenceSecRaw =
      raw.initiativeSilenceSec !== undefined ? raw.initiativeSilenceSec : raw.voiceSilenceSec;
    return {
      enabled: raw.initiativeEnabled !== undefined ? raw.initiativeEnabled !== false : raw.enabled !== false,
      level,
      voiceSilenceMs: clampInt(Number(silenceSecRaw) * 1000, 35000, 20000, 90000),
      cooldownMs: clampInt(raw.cooldownMs, base.cooldownMs, 10 * 60000, 24 * 3600000),
      maxPerDay: clampInt(raw.maxPerDay, base.maxPerDay, 0, 12),
      jitterMaxMs: clampInt(raw.jitterMaxMs, base.jitterMaxMs, 0, 30000),
      backoffMultiplier: base.backoffMultiplier,
      quietStartHour: clampInt(raw.quietStartHour, 0, 0, 23),
      quietEndHour: clampInt(raw.quietEndHour, 7, 0, 23),
    };
  }

  function detectMotifs(text) {
    const norm = ' ' + normalizeText(text) + ' ';
    const found = [];
    for (const rule of MOTIF_RULES) {
      const strong = rule.terms.filter((t) => norm.includes(' ' + t) || norm.includes(t + ' '));
      const combo = rule.comboTerms.filter((t) => norm.includes(t));
      // plaid/infusion/jazz : un seul terme fort suffit à marquer le motif,
      // deux termes d'ambiance aussi (canapé + roman, etc.).
      if (strong.length >= 1 || combo.length >= 2) found.push(rule.id);
    }
    return found;
  }

  function motifCooldownMs(motifId) {
    const rule = MOTIF_RULES.find((r) => r.id === motifId);
    return rule ? rule.cooldownMs : 3 * 24 * 3600000;
  }

  function sanitizeMotifHistory(raw, nowMs = Date.now()) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((m) => m && typeof m === 'object' && typeof m.motif === 'string')
      .map((m) => ({ motif: cleanText(m.motif, 40), atMs: Number(m.atMs) || 0 }))
      .filter((m) => m.motif && m.atMs > 0 && nowMs - m.atMs < 30 * 24 * 3600000)
      .slice(-40);
  }

  function repeatedMotifsForText(text, motifHistory, nowMs = Date.now()) {
    const history = sanitizeMotifHistory(motifHistory, nowMs);
    return detectMotifs(text).filter((motif) =>
      history.some((h) => h.motif === motif && nowMs - h.atMs < motifCooldownMs(motif))
    );
  }

  function sanitizeThread(raw, nowMs = Date.now()) {
    if (!raw || typeof raw !== 'object') return null;
    const title = cleanText(raw.title, 140);
    const promptHint = cleanText(raw.promptHint || raw.hint, 320);
    if (!title || !promptHint) return null;
    const type = THREAD_TYPES.has(raw.type) ? raw.type : 'fil_ouvert';
    const createdAtMs = Number.isFinite(Number(raw.createdAtMs)) ? Number(raw.createdAtMs) : nowMs;
    const expiresAtMs = Number.isFinite(Number(raw.expiresAtMs))
      ? Number(raw.expiresAtMs)
      : createdAtMs + 14 * 24 * 3600000;
    if (expiresAtMs <= nowMs) return null;
    const motifs = Array.from(new Set([...(Array.isArray(raw.motifs) ? raw.motifs : []), ...detectMotifs(title + ' ' + promptHint)]))
      .map((m) => cleanText(m, 40))
      .filter(Boolean)
      .slice(0, 4);
    return {
      id: cleanText(raw.id, 90) || type + ':' + (topicKeyFromText(title) || normalizeText(title).slice(0, 40)),
      type,
      title,
      promptHint,
      source: cleanText(raw.source || 'conversation', 40),
      priority: clampInt(raw.priority, 50, 0, 100),
      topicKey: cleanText(raw.topicKey, 80) || topicKeyFromText(title),
      angle: cleanText(raw.angle, 60) || type,
      motifs,
      novel: raw.novel === true,
      sensitivity: raw.sensitivity === 'high' ? 'high' : 'normal',
      createdAtMs,
      updatedAtMs: Number.isFinite(Number(raw.updatedAtMs)) ? Number(raw.updatedAtMs) : createdAtMs,
      expiresAtMs,
      lastUsedAtMs: Number.isFinite(Number(raw.lastUsedAtMs)) && Number(raw.lastUsedAtMs) > 0 ? Number(raw.lastUsedAtMs) : null,
      useCount: clampInt(raw.useCount, 0, 0, 99),
      status: raw.status === 'done' || raw.status === 'dismissed' ? raw.status : 'open',
    };
  }

  function upsertThreads(threads, incomingList, nowMs = Date.now(), maxThreads = 40) {
    let current = (Array.isArray(threads) ? threads : [])
      .map((t) => sanitizeThread(t, nowMs))
      .filter((t) => t && t.status === 'open');
    for (const raw of Array.isArray(incomingList) ? incomingList : []) {
      const incoming = sanitizeThread(raw, nowMs);
      if (!incoming || incoming.status !== 'open') continue;
      const idx = current.findIndex((t) => t.id === incoming.id);
      if (idx >= 0) {
        current[idx] = {
          ...current[idx],
          ...incoming,
          createdAtMs: current[idx].createdAtMs,
          useCount: current[idx].useCount,
          lastUsedAtMs: current[idx].lastUsedAtMs,
        };
      } else {
        current.push(incoming);
      }
    }
    return current
      .sort((a, b) => b.priority - a.priority || b.updatedAtMs - a.updatedAtMs)
      .slice(0, maxThreads);
  }

  function sanitizeJournal(raw, nowMs = Date.now()) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((j) => j && typeof j === 'object')
      .map((j) => ({
        atMs: Number(j.atMs) || 0,
        threadId: cleanText(j.threadId, 90),
        type: THREAD_TYPES.has(j.type) ? j.type : 'fil_ouvert',
        topicKey: cleanText(j.topicKey, 80),
        angle: cleanText(j.angle, 60),
        motifs: (Array.isArray(j.motifs) ? j.motifs : []).map((m) => cleanText(m, 40)).filter(Boolean).slice(0, 4),
        answered: j.answered === true,
        outcome: cleanText(j.outcome || 'sent', 30),
      }))
      .filter((j) => j.atMs > 0 && nowMs - j.atMs < 60 * 24 * 3600000)
      .slice(-60);
  }

  function sanitizeState(raw, nowMs = Date.now()) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const journal = sanitizeJournal(src.journal, nowMs);
    const motifHistory = sanitizeMotifHistory(
      [
        ...(Array.isArray(src.motifHistory) ? src.motifHistory : []),
        ...journal.flatMap((j) => j.motifs.map((motif) => ({ motif, atMs: j.atMs }))),
      ],
      nowMs
    );
    return {
      version: 1,
      threads: upsertThreads(src.threads, [], nowMs),
      journal,
      motifHistory,
      unansweredInitiatives: clampInt(src.unansweredInitiatives, 0, 0, 9),
      lastInitiativeAtMs: Number(src.lastInitiativeAtMs) > 0 ? Number(src.lastInitiativeAtMs) : null,
      nextAttemptAtMs: Number(src.nextAttemptAtMs) > 0 ? Number(src.nextAttemptAtMs) : null,
      lastUserReplyAtMs: Number(src.lastUserReplyAtMs) > 0 ? Number(src.lastUserReplyAtMs) : null,
    };
  }

  function parisDayKey(nowMs) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(nowMs));
    } catch {
      return new Date(nowMs).toISOString().slice(0, 10);
    }
  }

  function initiativesToday(journal, nowMs) {
    const key = parisDayKey(nowMs);
    return sanitizeJournal(journal, nowMs).filter(
      (j) => j.outcome === 'sent' && parisDayKey(j.atMs) === key
    ).length;
  }

  function isQuietHour(hour, settings) {
    const h = clampInt(hour, 12, 0, 23);
    const { quietStartHour: start, quietEndHour: end } = settings;
    if (start === end) return false;
    if (start < end) return h >= start && h < end;
    return h >= start || h < end;
  }

  function computeNextAttemptAtMs(lastActivityAtMs, settings, randomValue) {
    const s = normalizeSettings(settings || {});
    const last = Number(lastActivityAtMs) || 0;
    if (!last) return null;
    const r = typeof randomValue === 'number' && Number.isFinite(randomValue)
      ? Math.max(0, Math.min(0.999999, randomValue))
      : Math.random();
    return Math.round(last + s.voiceSilenceMs + r * s.jitterMaxMs);
  }

  function scoreThread(thread, ctx) {
    const nowMs = ctx.nowMs;
    const journal = ctx.journal;
    let score = thread.priority + (TYPE_BONUS[thread.type] || 0);
    const ageHours = Math.max(0, (nowMs - thread.createdAtMs) / 3600000);
    if (ageHours >= 1 && ageHours <= 96) score += 8;
    if (ageHours > 14 * 24) score -= 18;
    score -= thread.useCount * 22;
    if (thread.lastUsedAtMs && nowMs - thread.lastUsedAtMs < 48 * 3600000) score -= 45;

    // Diversité : même sujet, même angle ou même type récemment relancé.
    for (const j of journal.slice(-8)) {
      const ageMs = nowMs - j.atMs;
      if (thread.topicKey && j.topicKey && thread.topicKey === j.topicKey) {
        if (ageMs < 24 * 3600000) score -= 70;
        else if (ageMs < 7 * 24 * 3600000) score -= 30;
      }
      if (thread.angle && j.angle && thread.angle === j.angle && ageMs < 7 * 24 * 3600000) score -= 18;
      if (thread.type === j.type && ageMs < 24 * 3600000) score -= 14;
    }

    if (thread.type === 'vie_de_pauline') {
      // Décor seulement si événement nouveau, et jamais devant un vrai sujet.
      if (!thread.novel) score -= 80;
      score -= 25;
    }
    return score;
  }

  function decideInitiative(rawContext = {}) {
    const settings = normalizeSettings(rawContext.settings || {});
    const nowMs = Number.isFinite(Number(rawContext.nowMs)) ? Number(rawContext.nowMs) : Date.now();
    const state = sanitizeState(rawContext.state || {}, nowMs);
    const journal = state.journal;
    const motifHistory = sanitizeMotifHistory(
      [...state.motifHistory, ...(Array.isArray(rawContext.motifHistory) ? rawContext.motifHistory : [])],
      nowMs
    );
    const deny = (reason, extra = {}) => ({
      shouldInitiate: false,
      reason,
      settings,
      thread: null,
      initiativesToday: initiativesToday(journal, nowMs),
      ...extra,
    });

    if (!settings.enabled || settings.maxPerDay === 0) return deny('disabled');
    if (rawContext.voiceCallActive !== true) return deny('voice_call_inactive');
    if (rawContext.documentHidden) return deny('app_hidden');
    if (rawContext.userIsSpeaking || rawContext.hasBufferedTranscript) return deny('user_speaking');
    if (rawContext.isSpeaking) return deny('pauline_speaking');
    if (rawContext.isSending || rawContext.turnInFlight || rawContext.ttsInFlight) return deny('turn_in_flight');
    if (rawContext.micMuted) return deny('mic_muted');
    if (rawContext.online === false) return deny('offline');
    if (rawContext.hasApiKey === false) return deny('no_api_key');
    const availability = rawContext.availability || 'available';
    if (availability !== 'available') return deny('pauline_' + cleanText(availability, 30));
    if (isQuietHour(rawContext.localHour, settings)) return deny('quiet_hours');

    const lastActivityAtMs = Number(rawContext.lastActivityAtMs || 0);
    if (!lastActivityAtMs) return deny('no_activity_reference');
    const silenceMs = nowMs - lastActivityAtMs;
    if (silenceMs < settings.voiceSilenceMs) return deny('silence_too_short', { silenceMs });

    const nextAttemptAtMs = Number(rawContext.nextAttemptAtMs || state.nextAttemptAtMs || 0);
    if (nextAttemptAtMs && nowMs < nextAttemptAtMs) {
      return deny('waiting_jitter', { silenceMs, nextAttemptAtMs });
    }

    const lastInitiativeAtMs = Number(rawContext.lastInitiativeAtMs || state.lastInitiativeAtMs || 0);
    if (lastInitiativeAtMs && nowMs - lastInitiativeAtMs < settings.cooldownMs) return deny('cooldown');
    if (initiativesToday(journal, nowMs) >= settings.maxPerDay) return deny('daily_cap');

    const unanswered = Number(
      rawContext.unansweredInitiatives !== undefined
        ? rawContext.unansweredInitiatives
        : state.unansweredInitiatives
    ) || 0;
    if (unanswered >= 2) return deny('too_many_unanswered');
    if (unanswered === 1 && silenceMs < settings.voiceSilenceMs * settings.backoffMultiplier) {
      return deny('unanswered_backoff', { silenceMs });
    }

    const extraThreads = Array.isArray(rawContext.derivedThreads) ? rawContext.derivedThreads : [];
    const allThreads = upsertThreads(state.threads, extraThreads, nowMs);
    const eligible = [];
    let blockedByMotif = 0;
    for (const thread of allThreads) {
      const repeated = thread.motifs.filter((motif) =>
        motifHistory.some((h) => h.motif === motif && nowMs - h.atMs < motifCooldownMs(motif))
      );
      if (repeated.length > 0) {
        blockedByMotif += 1;
        continue;
      }
      if (thread.type === 'vie_de_pauline' && !thread.novel) continue;
      const score = scoreThread(thread, { nowMs, journal });
      if (score >= 45) eligible.push({ thread, score });
    }
    eligible.sort((a, b) => b.score - a.score || b.thread.updatedAtMs - a.thread.updatedAtMs);
    if (eligible.length === 0) {
      return deny(blockedByMotif > 0 ? 'only_repeated_motifs' : 'no_open_thread', { blockedByMotif });
    }

    // Un fil conversationnel passe toujours devant un fil de décor.
    const conversational = eligible.filter((e) => e.thread.type !== 'vie_de_pauline');
    const chosen = (conversational.length > 0 ? conversational : eligible)[0];
    return {
      shouldInitiate: true,
      reason: 'voice_silence_with_open_thread',
      settings,
      thread: chosen.thread,
      score: chosen.score,
      silenceMs,
      initiativesToday: initiativesToday(journal, nowMs),
      blockedByMotif,
    };
  }

  function buildInitiativeInstruction(decision, recentMotifs = []) {
    if (!decision || !decision.shouldInitiate || !decision.thread) return '';
    const t = decision.thread;
    const lines = [
      'INITIATIVE CONVERSATIONNELLE UNIQUE (appel vocal, silence naturel) :',
      '- Tu relances toi-même la discussion, une seule fois, courte et vivante (1 à 3 phrases orales).',
      '- Sujet à lancer : ' + t.title + '.',
      '- Repère interne, à reformuler sans le réciter : ' + t.promptHint,
      '- Centre la relance sur la conversation : question de suivi, curiosité, humour, opinion, projet commun ou petit jeu selon le sujet. La question n’est pas obligatoire, mais invite-le à réagir.',
      '- Ne décris pas ton décor ni ton occupation du soir. Pas de plaid, pas d’infusion/tisane, pas de jazz, pas de canapé/couverture comme sujet. Ta vie simulée ne doit pas devenir le sujet sauf événement nouveau explicitement indiqué ci-dessus.',
      '- Pas de « tu es là ? », pas de reproche sur le silence, pas de deuxième message derrière. Puis laisse-lui vraiment la place.',
      '- Si le sujet ne prend pas, abandonne-le sans insister.',
    ];
    const motifs = Array.from(new Set(recentMotifs)).filter(Boolean);
    if (motifs.length > 0) {
      lines.push('- Motifs déjà trop utilisés récemment, à éviter complètement : ' + motifs.join(', ') + '.');
    }
    return lines.join('\n');
  }

  function validateInitiativeReply(reply, motifHistory, nowMs = Date.now()) {
    const text = String(reply || '').trim();
    if (!text) return { ok: false, reason: 'empty_reply', repeatedMotifs: [] };
    if (/\btu es l[aà]\s*\?/i.test(text)) return { ok: false, reason: 'presence_check', repeatedMotifs: [] };
    const motifs = detectMotifs(text);
    const repeated = repeatedMotifsForText(text, motifHistory, nowMs);
    // Même sans historique, le trio plaid/infusion/jazz est interdit en relance.
    const norm = normalizeText(text);
    const trioCount = ['plaid', 'infusion', 'tisane', 'jazz'].filter((w) => norm.includes(w)).length;
    if (trioCount >= 2 || repeated.length > 0) {
      return { ok: false, reason: 'repeated_life_motif', repeatedMotifs: Array.from(new Set([...repeated, ...motifs])) };
    }
    if (motifs.includes('cocooning_soir')) {
      return { ok: false, reason: 'cocooning_decor', repeatedMotifs: motifs };
    }
    return { ok: true, reason: 'ok', motifs };
  }

  function deriveThreadsFromEvents(events, nowMs = Date.now()) {
    const out = [];
    for (const ev of Array.isArray(events) ? events : []) {
      if (!ev || typeof ev !== 'object') continue;
      const status = String(ev.status || '');
      if (['done', 'cancelled', 'postponed'].includes(status)) continue;
      const title = cleanText(ev.title, 120);
      if (!title) continue;
      const steps = Array.isArray(ev.steps) ? ev.steps : [];
      const nextStep = steps.find((s) => s && (s.status === 'in_progress' || s.status === 'pending'));
      const scheduledAtMs = Number(ev.scheduledAtMs) || 0;
      const dueSoon = scheduledAtMs && Math.abs(scheduledAtMs - nowMs) < 48 * 3600000;
      const isProject = steps.length >= 2 || status === 'in_progress' || status === 'partial';
      out.push({
        id: 'event:' + cleanText(ev.id || topicKeyFromText(title), 70),
        type: isProject ? 'projet_commun' : 'evenement_a_suivre',
        title,
        promptHint:
          'Reprendre ce fil naturellement' +
          (nextStep && nextStep.label ? ', prochaine étape repérée : ' + cleanText(nextStep.label, 100) : '') +
          (dueSoon ? ', échéance proche' : '') +
          '. Demander où ça en est ou proposer la suite, sans réciter un planning.',
        source: 'events',
        priority: status === 'in_progress' || status === 'partial' ? 78 : dueSoon ? 72 : 58,
        angle: isProject ? 'projet_suivi' : 'evenement_suivi',
        createdAtMs: Number(ev.createdAt) || nowMs,
        updatedAtMs: Number(ev.updatedAt) || Number(ev.lastConfirmedAt) || nowMs,
        expiresAtMs: nowMs + 21 * 24 * 3600000,
      });
      if (out.length >= 12) break;
    }
    return out;
  }

  function deriveThreadsFromLife(life, nowMs = Date.now(), motifHistory = []) {
    const out = [];
    if (!life || typeof life !== 'object') return out;
    const log = Array.isArray(life.lifeLog) ? life.lifeLog : [];
    // Seulement un événement récent (<36 h), marquant, sans motif de décor répété.
    for (const entry of log.slice(0, 12)) {
      if (!entry || typeof entry !== 'object') continue;
      const label = cleanText(entry.label || entry.title || entry.text, 130);
      if (!label) continue;
      const atMs = Number(entry.atMs || entry.createdAtMs || entry.updatedAtMs || entry.timestampMs) || 0;
      const isRecent = atMs > 0 && nowMs - atMs < 36 * 3600000;
      const highlight = entry.highlight === true || entry.kind === 'highlight' || entry.category === 'highlight';
      if (!isRecent || !highlight) continue;
      if (detectMotifs(label).length > 0) continue;
      if (repeatedMotifsForText(label, motifHistory, nowMs).length > 0) continue;
      out.push({
        id: 'life:' + cleanText(entry.id || topicKeyFromText(label), 70),
        type: 'vie_de_pauline',
        title: label,
        promptHint: 'Événement nouveau de ta journée à raconter brièvement, puis revenir à lui. Ne pas décrire ton décor du soir.',
        source: 'life_log',
        priority: 42,
        angle: 'vie_nouvelle',
        novel: true,
        createdAtMs: atMs,
        updatedAtMs: atMs,
        expiresAtMs: atMs + 72 * 3600000,
      });
      if (out.length >= 2) break;
    }
    return out;
  }


  // Sujets de secours conversationnels, priorité basse : seulement si aucun
  // vrai fil n'est disponible. Jamais de décor, angles variés et espacés.
  function deriveEvergreenThreads(nowMs = Date.now()) {
    const specs = [
      ['curiosite', 'Un souvenir de concert ou de musique', 'Lui demander un concert ou un morceau qui l’a marqué, et pourquoi celui-là.', 'curiosite_musique'],
      ['opinion', 'Un film à défendre ou à descendre', 'Donner un avis tranché sur un film et lui demander s’il est d’accord, en le taquinant un peu.', 'opinion_cinema'],
      ['jeu_defi', 'Deux vérités et un mensonge', 'Proposer un mini jeu deux vérités un mensonge, commencer par tes trois propositions.', 'jeu_verites'],
      ['curiosite', 'Une question sur son enfance ou ses débuts', 'Lui poser une vraie question sur un souvenir ancien, sans questionnaire.', 'curiosite_souvenir'],
      ['projet_commun', 'Une idée de sortie ou de projet à deux', 'Proposer une idée simple à faire ensemble et lui demander ce qu’il en pense.', 'projet_sortie'],
      ['humour_callback', 'Une blague ou un jeu de mots à lancer', 'Lancer une blague courte ou un jeu de mots, puis rebondir sur sa réaction.', 'humour_libre'],
    ];
    return specs.map(([type, title, promptHint, angle], i) => ({
      id: 'evergreen:' + angle,
      type,
      title,
      promptHint,
      source: 'evergreen',
      priority: 40,
      angle,
      createdAtMs: nowMs - i * 3600000,
      updatedAtMs: nowMs - i * 3600000,
      expiresAtMs: nowMs + 30 * 24 * 3600000,
    }));
  }

  function sanitizeExtractedOpenThreads(rawList, nowMs = Date.now()) {
    if (!Array.isArray(rawList)) return [];
    const allowed = new Set(['question_en_attente', 'fil_ouvert', 'projet_commun', 'curiosite', 'humour_callback', 'opinion', 'jeu_defi']);
    const out = [];
    for (const raw of rawList.slice(0, 2)) {
      if (!raw || typeof raw !== 'object') continue;
      const type = allowed.has(raw.type) ? raw.type : null;
      if (!type) continue;
      const title = cleanText(raw.title, 120);
      const promptHint = cleanText(raw.promptHint || raw.hint, 280);
      if (title.length < 8 || promptHint.length < 20) continue;
      if (detectMotifs(title + ' ' + promptHint).includes('cocooning_soir')) continue;
      const thread = sanitizeThread(
        {
          id: 'extract:' + topicKeyFromText(title),
          type,
          title,
          promptHint,
          source: 'extraction',
          priority: clampInt(raw.priority, 68, 40, 92),
          angle: cleanText(raw.angle, 50) || type,
          sensitivity: raw.sensitivity === 'high' ? 'high' : 'normal',
          createdAtMs: nowMs,
          updatedAtMs: nowMs,
          expiresAtMs: nowMs + clampInt(raw.expiresInDays, 10, 1, 21) * 24 * 3600000,
        },
        nowMs
      );
      if (thread) out.push(thread);
    }
    return out;
  }

  function recordInitiativeSent(state, decision, replyText, nowMs = Date.now()) {
    const next = sanitizeState(state, nowMs);
    const thread = decision && decision.thread;
    if (!thread) return next;
    const motifs = Array.from(new Set([...(thread.motifs || []), ...detectMotifs(replyText || '')]));
    next.journal = sanitizeJournal(
      [
        ...next.journal,
        {
          atMs: nowMs,
          threadId: thread.id,
          type: thread.type,
          topicKey: thread.topicKey,
          angle: thread.angle,
          motifs,
          answered: false,
          outcome: 'sent',
        },
      ],
      nowMs
    );
    next.motifHistory = sanitizeMotifHistory(
      [...next.motifHistory, ...motifs.map((motif) => ({ motif, atMs: nowMs }))],
      nowMs
    );
    next.threads = next.threads.map((t) =>
      t.id === thread.id
        ? { ...t, lastUsedAtMs: nowMs, useCount: t.useCount + 1, updatedAtMs: nowMs }
        : t
    );
    next.lastInitiativeAtMs = nowMs;
    next.unansweredInitiatives = clampInt(next.unansweredInitiatives + 1, 1, 0, 9);
    next.nextAttemptAtMs = null;
    return next;
  }

  function recordUserReply(state, nowMs = Date.now()) {
    const next = sanitizeState(state, nowMs);
    next.unansweredInitiatives = 0;
    next.lastUserReplyAtMs = nowMs;
    next.nextAttemptAtMs = null;
    if (next.journal.length > 0) {
      const last = next.journal[next.journal.length - 1];
      if (last.outcome === 'sent' && !last.answered && nowMs - last.atMs < 24 * 3600000) {
        last.answered = true;
      }
    }
    return next;
  }

  return {
    LEVELS,
    normalizeSettings,
    normalizeText,
    detectMotifs,
    repeatedMotifsForText,
    sanitizeThread,
    upsertThreads,
    sanitizeState,
    sanitizeJournal,
    initiativesToday,
    computeNextAttemptAtMs,
    decideInitiative,
    buildInitiativeInstruction,
    validateInitiativeReply,
    deriveThreadsFromEvents,
    deriveThreadsFromLife,
    deriveEvergreenThreads,
    sanitizeExtractedOpenThreads,
    recordInitiativeSent,
    recordUserReply,
    _scoreThread: scoreThread,
  };
});
