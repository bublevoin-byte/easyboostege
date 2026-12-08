export const VOCABULARY_MASTERY_VERSION = 1;
export const PERSONAL_VOCABULARY_CARD_VERSION = 1;
export const VOCABULARY_SESSION_SUMMARY_VERSION = 'vocabulary-session-summary-v1';

export const VOCABULARY_DIMENSIONS = Object.freeze([
  'meaning', 'spelling', 'context', 'listening',
]);

export const VOCABULARY_EVIDENCE_LEVELS = Object.freeze([
  'none', 'preliminary', 'guided', 'self_reported', 'objective',
]);

export const VOCABULARY_MODES = Object.freeze([
  'receptive_meaning', 'russian_reveal', 'english_production',
  'contextual_production', 'listening',
]);

export const VOCABULARY_OUTCOMES = Object.freeze([
  'correct', 'knew', 'almost', 'incorrect', 'not_known',
]);

const LEGACY_STAGE_SCORES = Object.freeze([0, 15, 30, 45, 60, 70]);
const EVIDENCE_LEVELS = new Set(VOCABULARY_EVIDENCE_LEVELS);
const EVIDENCE_RANK = Object.freeze({
  none: 0, preliminary: 1, guided: 2, self_reported: 2, objective: 3,
});
const VOCABULARY_OUTCOME_SET = new Set(VOCABULARY_OUTCOMES);
const MODE_RULES = Object.freeze({
  receptive_meaning: Object.freeze({ dimension: 'meaning', evidence: 'guided', correctDelta: 8 }),
  russian_reveal: Object.freeze({ dimension: 'meaning', evidence: 'self_reported', correctDelta: 10 }),
  english_production: Object.freeze({ dimension: 'spelling', evidence: 'objective', correctDelta: 20 }),
  contextual_production: Object.freeze({ dimension: 'context', evidence: 'objective', correctDelta: 20 }),
  listening: Object.freeze({ dimension: 'listening', evidence: 'objective', correctDelta: 20 }),
});
const FAILURE_OUTCOMES = new Set(['almost', 'incorrect', 'not_known']);
const PERSONAL_WORD_PARTS_OF_SPEECH = new Set(['n', 'v', 'adj', 'adv', 'ph', 'id']);
const PERSONAL_WORD_CONTEXT_LIMIT = 8;

function boundedInteger(value, minimum, maximum, fallback = minimum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(minimum, Math.min(maximum, Math.round(number)));
}

function nullableTimestamp(value) {
  if (value == null || value === '') return null;
  const timestamp = value instanceof Date ? value.getTime() : Number(value);
  return Number.isSafeInteger(timestamp) && timestamp >= 0 ? timestamp : null;
}

export function normalizeVocabularyWord(value) {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/^to\s+/iu, '')
    .toLocaleLowerCase('en');
}

function normalizedPersonalText(value, maximumLength) {
  const text = String(value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
  return text ? text.slice(0, maximumLength) : null;
}

export function personalVocabularyCardId(word) {
  const canonicalWord = normalizeVocabularyWord(word);
  return canonicalWord ? `personal:${canonicalWord}` : '';
}

function personalMeanings(input) {
  const values = (Array.isArray(input?.meanings) ? input.meanings : [])
    .concat(input?.translation ?? input?.tr ?? []);
  const seen = new Set();
  return values.map((value) => normalizedPersonalText(value, 240)).filter((value) => {
    if (!value) return false;
    const key = value.toLocaleLowerCase('ru');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 8);
}

function personalContexts(input) {
  const values = (Array.isArray(input?.contexts) ? input.contexts : [])
    .concat(input?.context ?? []);
  const normalized = values.map((value) => {
    const context = typeof value === 'string' ? { text: value } : value;
    const text = normalizedPersonalText(context?.text, 600);
    if (!text) return null;
    if (context?.source === 'practice') {
      const catalogWord = normalizeVocabularyWord(context.catalogWord);
      if (!catalogWord || catalogWord.length > 120
        || !['core', 'generated'].includes(context.catalogProvenance)) return null;
      return { text, source: 'practice', catalogWord, catalogProvenance: context.catalogProvenance };
    }
    if (context?.source === 'lookup') {
      const origin = ['vocabulary', 'listening', 'grammar', 'writing', 'speaking', 'reading', 'other']
        .includes(context.origin) ? context.origin : 'other';
      return { text, source: 'lookup', origin };
    }
    if (context?.source && context.source !== 'reading') return null;
    const source = 'reading';
    const readingProvenance = ['canonical', 'technical'].includes(context?.readingProvenance)
      ? context.readingProvenance : null;
    const readingSetId = normalizedPersonalText(context?.readingSetId, 140);
    const readingSetRevision = Number.isInteger(context?.readingSetRevision)
      && context.readingSetRevision >= 1 && context.readingSetRevision <= 10_000
      ? context.readingSetRevision : null;
    const readingKind = ['task10', 'task11', 'task12_18'].includes(context?.readingKind)
      ? context.readingKind : null;
    const position = normalizedPersonalText(context?.position, 20);
    const questionId = normalizedPersonalText(context?.questionId, 180);
    if (readingProvenance === 'canonical' && (!readingSetId || !readingSetRevision || !readingKind || !position)) {
      return null;
    }
    return {
      text, source,
      ...(readingProvenance ? { readingProvenance } : {}),
      ...(readingSetId ? { readingSetId } : {}),
      ...(readingSetRevision ? { readingSetRevision } : {}),
      ...(readingKind ? { readingKind } : {}),
      ...(position ? { position } : {}),
      ...(questionId ? { questionId } : {}),
    };
  }).filter(Boolean);
  const result = [], byText = new Map();
  const priority = (value) => value.source === 'reading'
    ? value.readingProvenance === 'canonical' ? 3 : 2
    : value.source === 'practice' ? 2 : 1;
  for (const value of normalized) {
    const key = value.text.toLocaleLowerCase('en');
    const index = byText.get(key);
    if (index == null) { byText.set(key, result.length); result.push(value); }
    else if (priority(value) > priority(result[index])) result[index] = value;
  }
  return result.slice(0, PERSONAL_WORD_CONTEXT_LIMIT);
}

export function mergePersonalVocabularyCard(existing, input, { now = Date.now() } = {}) {
  const canonicalWord = normalizeVocabularyWord(input?.word ?? input?.w);
  const id = personalVocabularyCardId(canonicalWord);
  const timestamp = nullableTimestamp(now);
  if (!id || canonicalWord.length > 120 || timestamp == null) {
    throw new TypeError('Invalid personal vocabulary card');
  }
  const current = existing?.id === id && existing?.provenance === 'personal' ? existing : {};
  const meanings = personalMeanings(current).concat(personalMeanings(input));
  const contexts = personalContexts(current).concat(personalContexts(input));
  const distinctMeanings = personalMeanings({ meanings });
  const distinctContexts = personalContexts({ contexts });
  const incomingPartOfSpeech = PERSONAL_WORD_PARTS_OF_SPEECH.has(input?.partOfSpeech ?? input?.p)
    ? (input.partOfSpeech ?? input.p)
    : null;
  const retainedPartOfSpeech = PERSONAL_WORD_PARTS_OF_SPEECH.has(current?.partOfSpeech)
    ? current.partOfSpeech
    : null;
  const updatedAt = Math.max(
    nullableTimestamp(current?.updatedAt) ?? 0,
    nullableTimestamp(input?.updatedAt) ?? 0,
    timestamp,
  );
  const createdAt = Math.min(
    nullableTimestamp(current?.createdAt) ?? updatedAt,
    nullableTimestamp(input?.createdAt) ?? updatedAt,
    updatedAt,
  );
  return {
    cardVersion: PERSONAL_VOCABULARY_CARD_VERSION,
    id,
    canonicalWord,
    word: canonicalWord,
    provenance: 'personal',
    meanings: distinctMeanings,
    pronunciation: normalizedPersonalText(input?.pronunciation ?? input?.ipa, 120)
      ?? normalizedPersonalText(current?.pronunciation, 120),
    partOfSpeech: incomingPartOfSpeech ?? retainedPartOfSpeech,
    level: normalizedPersonalText(input?.level ?? input?.cefr, 24)
      ?? normalizedPersonalText(current?.level, 24),
    contexts: distinctContexts,
    createdAt,
    updatedAt,
  };
}

export function normalizePersonalVocabularyCards(input, { now = Date.now(), limit = 500 } = {}) {
  const maximum = boundedInteger(limit, 1, 500, 500);
  const cardsById = new Map();
  for (const candidate of (Array.isArray(input) ? input : []).slice(0, maximum)) {
    try {
      const candidateTimestamp = nullableTimestamp(candidate?.updatedAt) ?? nullableTimestamp(now);
      const id = personalVocabularyCardId(candidate?.word ?? candidate?.canonicalWord ?? candidate?.w);
      if (!id || candidateTimestamp == null) continue;
      const merged = mergePersonalVocabularyCard(cardsById.get(id) || null, {
        ...candidate,
        word: candidate?.word ?? candidate?.canonicalWord ?? candidate?.w,
      }, { now: candidateTimestamp });
      cardsById.set(id, merged);
    } catch {
      // Malformed legacy/local cards are ignored instead of poisoning the whole library.
    }
  }
  return Array.from(cardsById.values())
    .filter((card) => card.contexts.length > 0)
    .sort((left, right) => left.id.localeCompare(right.id, 'en'));
}

export function upsertReadingVocabularyCard(cards, input, { now = Date.now() } = {}) {
  const context = input?.context;
  if (!context || context.source !== 'reading'
    || !['canonical', 'technical'].includes(context.readingProvenance)) {
    throw new TypeError('Reading vocabulary context provenance is required');
  }
  const normalized = normalizePersonalVocabularyCards(cards, { now });
  const id = personalVocabularyCardId(input?.word ?? input?.w);
  const current = normalized.find((card) => card.id === id) || null;
  if (!current && normalized.length >= 500) throw new RangeError('PERSONAL_WORDS_FULL');
  const card = mergePersonalVocabularyCard(current, input, { now });
  if (!card.contexts.some((item) => item.text === normalizedPersonalText(context.text, 600)
    && item.readingProvenance === context.readingProvenance)) {
    throw new TypeError('Reading vocabulary context is incomplete');
  }
  return normalized.filter((item) => item.id !== card.id).concat(card)
    .sort((left, right) => left.id.localeCompare(right.id, 'en'));
}

export function normalizeEnglishAnswer(value) {
  return normalizeVocabularyWord(value);
}

function normalizeFreeText(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

function isOneEditAway(left, right) {
  if (Math.abs(left.length - right.length) > 1) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = current[0];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1]
        + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        current[rightIndex - 1] + 1,
        substitution,
      );
      rowMinimum = Math.min(rowMinimum, current[rightIndex]);
    }
    if (rowMinimum > 1) return false;
    previous = current;
  }
  return previous[right.length] === 1;
}

export function gradeVocabularyAnswer({
  mode, answer, acceptedAnswers = [], selfRating = null, notKnown = false,
} = {}) {
  if (mode === 'russian_reveal') {
    const normalizedAnswer = normalizeFreeText(answer);
    const outcome = ['knew', 'almost', 'not_known'].includes(selfRating) ? selfRating : null;
    return {
      outcome,
      normalizedAnswer,
      independentSuccess: false,
      requiresSelfRating: outcome == null,
    };
  }
  if (!MODE_RULES[mode]) throw new TypeError('Unsupported vocabulary answer mode');
  const normalizedAnswer = normalizeEnglishAnswer(answer);
  if (notKnown) return { outcome: 'not_known', normalizedAnswer, independentSuccess: false };
  const accepted = (Array.isArray(acceptedAnswers) ? acceptedAnswers : [])
    .map(normalizeEnglishAnswer)
    .filter(Boolean);
  if (accepted.includes(normalizedAnswer)) {
    return {
      outcome: 'correct',
      normalizedAnswer,
      independentSuccess: MODE_RULES[mode].evidence === 'objective',
    };
  }
  const nearTypo = normalizedAnswer.length >= 4
    && accepted.some((candidate) => candidate.length >= 5 && isOneEditAway(normalizedAnswer, candidate));
  return {
    outcome: nearTypo ? 'almost' : 'incorrect',
    normalizedAnswer,
    independentSuccess: false,
  };
}

function preliminaryDimension(score, attempts = 0) {
  return {
    score,
    attempts,
    independentSuccesses: 0,
    evidence: score > 0 || attempts > 0 ? 'preliminary' : 'none',
    lastPracticedAt: null,
  };
}

function normalizeDimension(value, fallbackScore = 0) {
  const dimension = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const evidence = EVIDENCE_LEVELS.has(dimension.evidence) ? dimension.evidence : 'none';
  const checks = Array.isArray(dimension.checks) ? dimension.checks.filter((check) => (
    check && nullableTimestamp(check.at) != null
      && typeof check.sessionId === 'string' && check.sessionId.length > 0 && check.sessionId.length <= 120
      && (check.contextId == null || (typeof check.contextId === 'string' && check.contextId.length <= 120))
  )).slice(-12).map((check) => ({
    at: nullableTimestamp(check.at), sessionId: check.sessionId,
    ...(check.contextId ? { contextId: check.contextId } : {}),
  })) : null;
  const recent = Array.isArray(dimension.recent) ? dimension.recent.filter((entry) => (
    entry && nullableTimestamp(entry.at) != null && VOCABULARY_MODES.includes(entry.mode)
      && VOCABULARY_OUTCOME_SET.has(entry.outcome) && typeof entry.independent === 'boolean'
      && (entry.alternative == null || entry.alternative === true)
  )).slice(-2).map((entry) => ({
    at: nullableTimestamp(entry.at), mode: entry.mode, outcome: entry.outcome,
    independent: entry.independent,
    ...(entry.alternative ? { alternative: true } : {}),
  })) : null;
  const lastFailureAt = nullableTimestamp(dimension.lastFailureAt);
  return {
    score: boundedInteger(dimension.score, 0, 100, fallbackScore),
    attempts: boundedInteger(dimension.attempts, 0, 1_000_000),
    independentSuccesses: boundedInteger(dimension.independentSuccesses, 0, 1_000_000),
    evidence,
    lastPracticedAt: nullableTimestamp(dimension.lastPracticedAt),
    ...(checks ? { checks } : {}),
    ...(recent ? { recent } : {}),
    ...(lastFailureAt != null ? { lastFailureAt } : {}),
  };
}

export function migrateVocabularyProgress(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const word = normalizeVocabularyWord(source.word);
  const stage = boundedInteger(source.stage, 0, 5);
  const errorCount = boundedInteger(source.errorCount ?? source.error_count, 0, 1_000_000);
  const reviewCount = boundedInteger(source.reviewCount ?? source.review_count, 0, 1_000_000);
  const dueAt = nullableTimestamp(source.dueAt ?? source.due_at);
  const version = Number(source.masteryVersion ?? source.mastery_version ?? 0);

  if (version === VOCABULARY_MASTERY_VERSION && source.dimensions) {
    return {
      masteryVersion: VOCABULARY_MASTERY_VERSION,
      word,
      stage,
      errorCount,
      reviewCount,
      dueAt,
      dimensions: Object.fromEntries(VOCABULARY_DIMENSIONS.map((dimension) => [
        dimension, normalizeDimension(source.dimensions[dimension]),
      ])),
      lastMode: Object.hasOwn(MODE_RULES, source.lastMode ?? source.last_mode)
        ? (source.lastMode ?? source.last_mode)
        : null,
      lastOutcome: VOCABULARY_OUTCOME_SET.has(source.lastOutcome ?? source.last_outcome)
        ? (source.lastOutcome ?? source.last_outcome)
        : null,
    };
  }

  const preliminaryScore = LEGACY_STAGE_SCORES[stage];
  const attempts = boundedInteger(reviewCount + errorCount, 0, 1_000_000);
  return {
    masteryVersion: VOCABULARY_MASTERY_VERSION,
    word,
    stage,
    errorCount,
    reviewCount,
    dueAt,
    dimensions: {
      meaning: preliminaryDimension(preliminaryScore, attempts),
      spelling: preliminaryDimension(preliminaryScore),
      context: preliminaryDimension(preliminaryScore),
      listening: preliminaryDimension(preliminaryScore),
    },
    lastMode: null,
    lastOutcome: null,
  };
}

function legacyVocabularyProgress(word, input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  return {
    word: source.word || word,
    stage: source.stage ?? source.s,
    errorCount: source.errorCount ?? source.error_count ?? source.e,
    reviewCount: source.reviewCount ?? source.review_count ?? source.n,
    dueAt: source.dueAt ?? source.due_at ?? source.due ?? null,
  };
}

export function mergeLegacyVocabularyProgress(existing, legacy) {
  const legacyInput = legacyVocabularyProgress(existing?.word || legacy?.word, legacy);
  if (Number(existing?.masteryVersion ?? existing?.mastery_version) !== VOCABULARY_MASTERY_VERSION) {
    return migrateVocabularyProgress(legacyInput);
  }
  const current = migrateVocabularyProgress(existing);
  const compatible = migrateVocabularyProgress(legacyInput);
  return {
    ...current,
    stage: compatible.stage,
    errorCount: compatible.errorCount,
    reviewCount: compatible.reviewCount,
    dueAt: compatible.dueAt,
  };
}

export function localVocabularyProgress(word, input) {
  const progress = Number(input?.masteryVersion ?? input?.mastery_version) === VOCABULARY_MASTERY_VERSION
    ? migrateVocabularyProgress({ ...input, word: input.word || word })
    : migrateVocabularyProgress(legacyVocabularyProgress(word, input));
  return {
    s: progress.stage,
    e: progress.errorCount,
    n: progress.reviewCount,
    due: progress.dueAt ?? 0,
    ...progress,
  };
}

export function migrateLocalVocabularyProgress(records) {
  return Object.fromEntries(Object.entries(records && typeof records === 'object' ? records : {})
    .map(([word, record]) => [word, localVocabularyProgress(word, record)]));
}

function minimumDimensionScore(progress) {
  return Math.min(...VOCABULARY_DIMENSIONS.map((dimension) => progress.dimensions[dimension].score));
}

function intervalAfterSuccess(progress, evidence) {
  if (evidence !== 'objective') return 86_400_000;
  const checks = ['spelling', 'context'].flatMap((name) => progress.dimensions[name].checks || []);
  const stages = [1, 3, 7, 14, 30];
  return stages[Math.min(Math.max(0, checks.length - 1), stages.length - 1)] * 86_400_000;
}

function evidenceAfterAttempt(previous, next) {
  if (next === 'self_reported' && previous !== 'objective') return next;
  if (previous === 'self_reported' && next === 'guided') return previous;
  return EVIDENCE_RANK[next] > EVIDENCE_RANK[previous] ? next : previous;
}

function stageFromScores(progress) {
  const average = VOCABULARY_DIMENSIONS.reduce((sum, dimension) => (
    sum + progress.dimensions[dimension].score
  ), 0) / VOCABULARY_DIMENSIONS.length;
  if (average >= 90) return 5;
  if (average >= 75) return 4;
  if (average >= 55) return 3;
  if (average >= 35) return 2;
  if (average > 0) return 1;
  return 0;
}

export function deriveVocabularyState(input) {
  const progress = migrateVocabularyProgress(input);
  const hasPractice = VOCABULARY_DIMENSIONS.some((dimension) => (
    progress.dimensions[dimension].attempts > 0
  ));
  if (progress.stage === 0 && !hasPractice && minimumDimensionScore(progress) === 0) return 'new';
  const spelling = progress.dimensions.spelling.checks || [];
  const context = progress.dimensions.context.checks || [];
  const checks = [...spelling, ...context].sort((left, right) => left.at - right.at);
  const distinctSessions = new Set(checks.map((check) => check.sessionId));
  const distinctDays = new Set(checks.map((check) => Math.floor(check.at / 86_400_000)));
  const retainedAfterErrors = ['spelling', 'context'].every((name) => {
    const dimension = progress.dimensions[name];
    return dimension.lastFailureAt == null || (dimension.checks || []).some((check) => check.at > dimension.lastFailureAt);
  });
  if (spelling.length >= 2 && context.length >= 1 && distinctSessions.size >= 3
    && distinctDays.size >= 3 && checks.at(-1).at - checks[0].at >= 7 * 86_400_000
    && retainedAfterErrors) return 'strong';
  if (progress.stage >= 3 || stageFromScores(progress) >= 3) return 'review';
  return 'learning';
}

export function applyVocabularyOutcome(input, {
  mode, outcome, now = Date.now(), sessionId = null, contextId = null, assisted = false, alternative = false,
} = {}) {
  const progress = migrateVocabularyProgress(input);
  const rule = MODE_RULES[mode];
  const timestamp = nullableTimestamp(now);
  if (!rule || timestamp == null) throw new TypeError('Unsupported vocabulary attempt');
  const validOutcomes = mode === 'russian_reveal'
    ? new Set(['knew', 'almost', 'not_known'])
    : new Set(['correct', 'almost', 'incorrect', 'not_known']);
  if (!validOutcomes.has(outcome)) throw new TypeError('Unsupported vocabulary outcome');

  const dimensions = Object.fromEntries(VOCABULARY_DIMENSIONS.map((dimension) => [
    dimension, { ...progress.dimensions[dimension] },
  ]));
  const target = dimensions[rule.dimension];
  const successful = outcome === 'correct' || outcome === 'knew';
  const delta = successful
    ? assisted ? Math.min(5, rule.correctDelta) : rule.correctDelta
    : outcome === 'almost' ? -5 : outcome === 'not_known' ? -20 : -15;
  target.score = boundedInteger(target.score + delta, 0, 100);
  target.attempts = boundedInteger(target.attempts + 1, 0, 1_000_000);
  target.independentSuccesses = boundedInteger(
    target.independentSuccesses + (successful && rule.evidence === 'objective' && !assisted ? 1 : 0),
    0,
    1_000_000,
  );
  target.evidence = evidenceAfterAttempt(target.evidence, rule.evidence);
  target.lastPracticedAt = timestamp;
  target.recent = [...(target.recent || []), { at: timestamp, mode, outcome,
    independent: successful && rule.evidence === 'objective' && !assisted,
    ...(alternative ? { alternative: true } : {}) }].slice(-2);
  if (!successful && ['spelling', 'context'].includes(rule.dimension)) target.lastFailureAt = timestamp;
  const scheduled = progress.dueAt == null || progress.dueAt <= timestamp;
  const eligibleContext = rule.dimension !== 'context'
    || (typeof contextId === 'string' && contextId.length > 0 && contextId.length <= 120);
  const eligibleSession = typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 120;
  if (successful && !assisted && scheduled && rule.evidence === 'objective'
    && ['spelling', 'context'].includes(rule.dimension) && eligibleContext && eligibleSession) {
    const checks = target.checks || [];
    if (!checks.some((check) => check.sessionId === sessionId)) {
      target.checks = [...checks, { at: timestamp, sessionId,
        ...(rule.dimension === 'context' ? { contextId } : {}) }].slice(-12);
    }
  }

  const candidate = { ...progress, dimensions };
  const stage = successful
    ? Math.max(progress.stage, stageFromScores(candidate))
    : Math.max(0, progress.stage - 1);
  const dueAt = successful
    ? scheduled ? timestamp + intervalAfterSuccess(candidate, rule.evidence) : progress.dueAt
    : timestamp + 86_400_000;
  return {
    ...candidate,
    stage,
    errorCount: progress.errorCount + (FAILURE_OUTCOMES.has(outcome) ? 1 : 0),
    reviewCount: progress.reviewCount + 1,
    dueAt,
    lastMode: mode,
    lastOutcome: outcome,
  };
}

function compareByWeakness(left, right) {
  const scoreDifference = minimumDimensionScore(left) - minimumDimensionScore(right);
  if (scoreDifference) return scoreDifference;
  const leftDue = left.dueAt == null ? Number.POSITIVE_INFINITY : left.dueAt;
  const rightDue = right.dueAt == null ? Number.POSITIVE_INFINITY : right.dueAt;
  return leftDue - rightDue || left.word.localeCompare(right.word, 'en');
}

export function buildVocabularyQueue(inputs, {
  now = Date.now(), newWordBudget = 10, newAlreadyUsed = 0, newPerSession = 5, reviewLimit = 20,
} = {}) {
  const timestamp = nullableTimestamp(now) ?? Date.now();
  const budget = [5, 10, 15, 20].includes(Number(newWordBudget)) ? Number(newWordBudget) : 10;
  const boundedReviewLimit = boundedInteger(reviewLimit, 1, 500, 20);
  const records = (Array.isArray(inputs) ? inputs : []).map(migrateVocabularyProgress);
  const due = records
    .filter((record) => deriveVocabularyState(record) !== 'new'
      && record.dueAt != null && record.dueAt <= timestamp)
    .sort((left, right) => left.dueAt - right.dueAt || compareByWeakness(left, right))
    .slice(0, boundedReviewLimit);
  const dueWords = new Set(due.map((record) => record.word));
  const weak = records
    .filter((record) => !dueWords.has(record.word)
      && record.dueAt == null && ['learning', 'review'].includes(deriveVocabularyState(record)))
    .sort(compareByWeakness)
    .slice(0, Math.max(0, boundedReviewLimit - due.length));
  const reviewDebt = due.length + weak.length;
  const effectiveNewWordBudget = Math.max(0, Math.min(
    budget - boundedInteger(newAlreadyUsed, 0, 1000),
    budget - reviewDebt,
    boundedInteger(newPerSession, 0, 20, 5),
  ));
  const newWords = records
    .filter((record) => deriveVocabularyState(record) === 'new')
    .sort((left, right) => left.word.localeCompare(right.word, 'en'))
    .slice(0, effectiveNewWordBudget);
  return {
    due,
    weak,
    new: newWords,
    effectiveNewWordBudget,
    items: [...due, ...weak, ...newWords],
  };
}

function sessionModeFor(progress, contextAvailable = true) {
  if (progress.stage <= 0) return 'receptive_meaning';
  if (progress.lastMode === 'receptive_meaning'
    && FAILURE_OUTCOMES.has(progress.lastOutcome)) return 'receptive_meaning';
  if (['none', 'preliminary', 'guided'].includes(progress.dimensions.meaning.evidence)) {
    return 'russian_reveal';
  }
  if (progress.lastMode === 'russian_reveal'
    && FAILURE_OUTCOMES.has(progress.lastOutcome)) return 'russian_reveal';
  const objectiveModes = [
    ['spelling', 'english_production'],
    ['context', 'contextual_production'],
    ['listening', 'listening'],
  ].filter(([dimension]) => contextAvailable || dimension !== 'context');
  const untested = objectiveModes.find(([dimension]) => (
    progress.dimensions[dimension].evidence !== 'objective'
      || progress.dimensions[dimension].attempts === 0
  ));
  if (untested) return untested[1];
  const practiceModes = [['meaning', 'russian_reveal'], ...objectiveModes];
  return practiceModes.sort(([left], [right]) => (
    progress.dimensions[left].score - progress.dimensions[right].score
      || progress.dimensions[left].attempts - progress.dimensions[right].attempts
  ))[0][1];
}

export function composeVocabularySession(items, { progressByWord = {}, forcedMode = null,
  contextAvailable = () => true } = {}) {
  if (forcedMode != null && !Object.hasOwn(MODE_RULES, forcedMode)) {
    throw new TypeError('Unsupported vocabulary session mode');
  }
  if (typeof contextAvailable !== 'function') throw new TypeError('Context availability must be a function');
  const records = new Map(Object.entries(
    progressByWord && typeof progressByWord === 'object' ? progressByWord : {},
  ).map(([word, progress]) => [normalizeVocabularyWord(progress?.word || word), progress]));
  const tasks = [];
  for (const item of Array.isArray(items) ? items : []) {
    const word = normalizeVocabularyWord(item?.w ?? item?.word);
    if (!word) continue;
    const progress = migrateVocabularyProgress(records.get(word) || { word });
    const isNew = deriveVocabularyState(progress) === 'new';
    if (isNew) {
      tasks.push({ id: `${word}:introduction`, word, mode: 'introduction', introduced: true, reviewed: false });
    }
    const mode = forcedMode || sessionModeFor(progress, Boolean(contextAvailable(item)));
    tasks.push({
      id: `${word}:${mode}`,
      word,
      mode,
      introduced: false,
      reviewed: !isNew,
    });
  }
  return tasks;
}

// These near-synonyms need sentence context to be contrasted fairly. Recognition
// asks for a word's meaning alone, so keep them out of the same choice set.
const RECOGNITION_MEANING_FAMILIES = [
  ['salary', 'wage'], ['convince', 'persuade'], ['take care of', 'look after'],
  ['relationship', 'bond'],
  ['argue', 'quarrel'], ['employ', 'hire', 'take on'],
  ['journey', 'voyage'], ['manage', 'be in charge of', 'run a business'],
  ['succeed', 'make progress', 'achieve'], ['take up', 'be keen on'],
];

function recognitionRandom(seed) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffledRecognitionValues(values, random) {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function recognitionGrammar(item) {
  const part = item?.p ?? item?.partOfSpeech;
  return ['v', 'ph', 'id'].includes(part) ? 'v' : part;
}

function recognitionMeanings(item) {
  return normalizeFreeText(item?.tr).replace(/\([^)]*\)/gu, '')
    .split(/[,;/]/u).map((value) => value.trim()).filter(Boolean);
}

function recognitionMeaningsOverlap(left, right) {
  const leftWord = normalizeVocabularyWord(left?.w ?? left?.word);
  const rightWord = normalizeVocabularyWord(right?.w ?? right?.word);
  if (leftWord && leftWord === rightWord) return true;
  if (RECOGNITION_MEANING_FAMILIES.some((family) => family.includes(leftWord) && family.includes(rightWord))) return true;
  const leftMeanings = recognitionMeanings(left);
  return recognitionMeanings(right).some((meaning) => leftMeanings.includes(meaning));
}

export function buildVocabularyRecognitionOptions(catalog, target, { limit = 4, seed = 'recognition-v2' } = {}) {
  const answer = normalizeFreeText(target?.tr);
  if (!answer) return [];
  const maximum = boundedInteger(limit, 2, 8, 4);
  const word = normalizeVocabularyWord(target?.w ?? target?.word);
  const random = recognitionRandom(`${seed}|${word}|${answer}`);
  const grammar = recognitionGrammar(target);
  const topic = target?.t ?? target?.topic;
  const pool = (Array.isArray(catalog) ? catalog : [])
    .filter((item) => normalizeFreeText(item?.tr) && !recognitionMeaningsOverlap(target, item));
  // Manual content QA: abroad is the core bank's only adverb. These location
  // adverbials are distinct meanings; nouns/verbs would reveal its answer by form.
  if (word === 'abroad' && grammar === 'adv'
    && new Set(pool.filter((item) => recognitionGrammar(item) === grammar)
      .map((item) => normalizeFreeText(item.tr))).size < maximum - 1) {
    pool.push(...[
      { w: 'domestically', tr: 'внутри страны' },
      { w: 'nearby', tr: 'поблизости' },
      { w: 'indoors', tr: 'в помещении' },
    ].map((item) => ({ ...item, p: 'adv', t: topic })));
  }
  const candidates = pool
    .map((item) => ({ item, meaning: normalizeFreeText(item.tr),
      tier: (grammar && grammar === recognitionGrammar(item) ? 0 : 2)
        + (topic != null && topic === (item.t ?? item.topic) ? 0 : 1) }))
    .sort((left, right) => left.meaning.localeCompare(right.meaning, 'ru')
      || normalizeVocabularyWord(left.item.w ?? left.item.word)
        .localeCompare(normalizeVocabularyWord(right.item.w ?? right.item.word), 'en'));
  const selected = [];
  for (let tier = 0; tier < 4 && selected.length < maximum - 1; tier += 1) {
    for (const candidate of shuffledRecognitionValues(candidates.filter((item) => item.tier === tier), random)) {
      if (selected.some((value) => value.meaning === candidate.meaning
        || recognitionMeaningsOverlap(value.item, candidate.item))) continue;
      selected.push(candidate);
      if (selected.length >= maximum - 1) break;
    }
  }
  // The caller supplies one seed per attempt; rendering the same attempt is pure.
  return shuffledRecognitionValues([answer, ...selected.map((item) => item.meaning)], random);
}

export function summarizeVocabularySession(events) {
  const rows = Array.isArray(events) ? events : [];
  const words = new Set();
  const introduced = new Set();
  const reviewed = new Set();
  const attemptsByWord = new Map();
  const errorsByWord = new Map();
  let attempts = 0;
  let independent = 0;
  let assisted = 0;
  let errors = 0;
  for (const event of rows) {
    const word = normalizeVocabularyWord(event?.word);
    if (!word) continue;
    words.add(word);
    if (event.introduced || event.mode === 'introduction') introduced.add(word);
    if (event.reviewed) reviewed.add(word);
    if (event.mode === 'introduction' || !VOCABULARY_OUTCOME_SET.has(event.outcome)) continue;
    attempts += 1;
    attemptsByWord.set(word, (attemptsByWord.get(word) || 0) + 1);
    const successful = event.outcome === 'correct' || event.outcome === 'knew';
    if (successful && event.independentSuccess) independent += 1;
    else if (successful) assisted += 1;
    if (FAILURE_OUTCOMES.has(event.outcome)) {
      errors += 1;
      errorsByWord.set(word, (errorsByWord.get(word) || 0) + 1);
    }
  }
  const difficultWords = Array.from(errorsByWord, ([word, wordErrors]) => ({
    word,
    attempts: attemptsByWord.get(word) || 0,
    errors: wordErrors,
  })).sort((left, right) => (
    right.errors - left.errors || right.attempts - left.attempts || left.word.localeCompare(right.word, 'en')
  ));
  return {
    uniqueWords: words.size,
    attempts,
    introduced: introduced.size,
    reviewed: reviewed.size,
    independent,
    assisted,
    errors,
    difficultWords,
  };
}

export function buildVocabularyModuleAttempt(events, {
  id, durationMs = 0, activity = 'vocabulary_active_recall_session',
} = {}) {
  const counters = {
    objectiveAttempts: 0, objectiveCorrect: 0,
    guidedAttempts: 0, guidedCorrect: 0,
    assistedAttempts: 0, assistedCorrect: 0,
    selfReportedAttempts: 0, selfReportedKnown: 0,
    receptiveAttempts: 0, receptiveCorrect: 0,
    productionAttempts: 0, productionCorrect: 0,
    contextAttempts: 0, contextCorrect: 0,
    listeningAttempts: 0, listeningCorrect: 0,
    errors: 0,
  };
  const rows = (Array.isArray(events) ? events : []).slice(0, 1_000);
  for (const event of rows) {
    const mode = event?.mode;
    const outcome = event?.outcome;
    if (!Object.hasOwn(MODE_RULES, mode) || !VOCABULARY_OUTCOME_SET.has(outcome)) continue;
    const correct = outcome === 'correct';
    if (mode === 'receptive_meaning') {
      counters.guidedAttempts += 1;
      counters.receptiveAttempts += 1;
      if (correct) {
        counters.guidedCorrect += 1;
        counters.receptiveCorrect += 1;
      }
    } else if (mode === 'russian_reveal') {
      counters.selfReportedAttempts += 1;
      if (outcome === 'knew') counters.selfReportedKnown += 1;
    } else if (event.assisted === true || (correct && event.independentSuccess === false)) {
      counters.guidedAttempts += 1;
      counters.assistedAttempts += 1;
      if (correct) { counters.guidedCorrect += 1; counters.assistedCorrect += 1; }
    } else {
      counters.objectiveAttempts += 1;
      const prefix = mode === 'english_production'
        ? 'production' : mode === 'contextual_production' ? 'context' : 'listening';
      counters[`${prefix}Attempts`] += 1;
      if (correct) {
        counters.objectiveCorrect += 1;
        counters[`${prefix}Correct`] += 1;
      }
    }
    if (FAILURE_OUTCOMES.has(outcome)) counters.errors += 1;
  }
  return {
    id: String(id || ''),
    module: 'vocabulary',
    activity: String(activity || 'vocabulary_active_recall_session'),
    score: counters.objectiveCorrect,
    maxScore: Math.max(1, counters.objectiveAttempts),
    durationMs: boundedInteger(durationMs, 0, 14_400_000),
    metadata: {
      summaryVersion: VOCABULARY_SESSION_SUMMARY_VERSION,
      objectiveEvidence: 'objective',
      objectiveAttempts: counters.objectiveAttempts,
      objectiveCorrect: counters.objectiveCorrect,
      guidedEvidence: 'guided',
      guidedAttempts: counters.guidedAttempts,
      guidedCorrect: counters.guidedCorrect,
      assistedAttempts: counters.assistedAttempts,
      assistedCorrect: counters.assistedCorrect,
      selfReportedEvidence: 'self_reported',
      selfReportedAttempts: counters.selfReportedAttempts,
      selfReportedKnown: counters.selfReportedKnown,
      receptiveAttempts: counters.receptiveAttempts,
      receptiveCorrect: counters.receptiveCorrect,
      productionAttempts: counters.productionAttempts,
      productionCorrect: counters.productionCorrect,
      contextAttempts: counters.contextAttempts,
      contextCorrect: counters.contextCorrect,
      listeningAttempts: counters.listeningAttempts,
      listeningCorrect: counters.listeningCorrect,
      errors: counters.errors,
    },
  };
}

export function appendVocabularySessionHistory(history, summary, {
  completedAt = Date.now(), maxEntries = 90,
} = {}) {
  const timestamp = nullableTimestamp(completedAt);
  if (timestamp == null) throw new TypeError('Invalid vocabulary session completion time');
  const entry = {
    completedAt: timestamp,
    uniqueWords: boundedInteger(summary?.uniqueWords, 0, 10_000),
    attempts: boundedInteger(summary?.attempts, 0, 10_000),
    independent: boundedInteger(summary?.independent, 0, 10_000),
    errors: boundedInteger(summary?.errors, 0, 10_000),
  };
  const limit = boundedInteger(maxEntries, 1, 365, 90);
  return [...(Array.isArray(history) ? history : []), entry]
    .filter((item) => nullableTimestamp(item?.completedAt) != null)
    .sort((left, right) => Number(left.completedAt) - Number(right.completedAt))
    .slice(-limit);
}

function localCalendarDay(timestamp, timezoneOffsetMinutes) {
  if (timezoneOffsetMinutes != null && timezoneOffsetMinutes !== ''
    && Number.isFinite(Number(timezoneOffsetMinutes))) {
    const offset = boundedInteger(timezoneOffsetMinutes, -840, 840);
    return new Date(timestamp - offset * 60_000).toISOString().slice(0, 10);
  }
  const date = new Date(timestamp);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')]
    .join('-');
}

export function buildVocabularyTrend(history, {
  days = 7, now = Date.now(), timezoneOffsetMinutes = null,
} = {}) {
  const period = boundedInteger(days, 1, 365, 7);
  const timestamp = nullableTimestamp(now) ?? Date.now();
  const threshold = timestamp - period * 86_400_000;
  const entries = (Array.isArray(history) ? history : [])
    .filter((entry) => {
      const completedAt = nullableTimestamp(entry?.completedAt);
      return completedAt != null && completedAt > threshold && completedAt <= timestamp;
    });
  const totals = entries.reduce((result, entry) => ({
    attempts: result.attempts + boundedInteger(entry.attempts, 0, 10_000),
    independent: result.independent + boundedInteger(entry.independent, 0, 10_000),
    errors: result.errors + boundedInteger(entry.errors, 0, 10_000),
  }), { attempts: 0, independent: 0, errors: 0 });
  const byDay = new Map();
  for (const entry of entries) {
    const day = localCalendarDay(Number(entry.completedAt), timezoneOffsetMinutes);
    const point = byDay.get(day) || { day, attempts: 0, independent: 0, errors: 0 };
    point.attempts += boundedInteger(entry.attempts, 0, 10_000);
    point.independent += boundedInteger(entry.independent, 0, 10_000);
    point.errors += boundedInteger(entry.errors, 0, 10_000);
    byDay.set(day, point);
  }
  const rate = (independentCount, attemptCount) => (
    attemptCount ? Math.min(100, Math.round(independentCount * 100 / attemptCount)) : 0
  );
  const points = Array.from(byDay.values()).sort((left, right) => left.day.localeCompare(right.day))
    .map((point) => ({
      ...point,
      independentRate: rate(point.independent, point.attempts),
    }));
  return {
    days: period,
    sessions: entries.length,
    ...totals,
    independentRate: rate(totals.independent, totals.attempts),
    points,
  };
}

export function reinsertVocabularyFailure(items, failedItem, {
  afterIndex,
  minInterveningItems = 2,
  repeatCounts = {},
  maxRepeatsPerWord = 2,
  fallbackItems = [],
} = {}) {
  const queue = Array.isArray(items) ? [...items] : [];
  const word = normalizeVocabularyWord(failedItem?.word);
  const counts = { ...repeatCounts };
  const count = boundedInteger(counts[word], 0, 1_000_000);
  const cap = boundedInteger(maxRepeatsPerWord, 0, 20, 2);
  if (!word || count >= cap) return {
    items: queue, repeatCounts: counts, insertedAt: null, interveningAdded: 0,
  };
  const currentIndex = boundedInteger(afterIndex, 0, Math.max(0, queue.length - 1));
  const separation = boundedInteger(minInterveningItems, 0, 100, 2);
  const needed = Math.max(0, separation - (queue.length - currentIndex - 1));
  const bridges = [];
  const bridgeWords = new Set();
  if (needed > 0) {
    for (const candidate of Array.isArray(fallbackItems) ? fallbackItems : []) {
      const candidateWord = normalizeVocabularyWord(candidate?.word);
      if (!candidateWord || candidateWord === word || bridgeWords.has(candidateWord)) continue;
      bridges.push({ ...candidate, bridge: true });
      bridgeWords.add(candidateWord);
      if (bridges.length === needed) break;
    }
  }
  if (bridges.length < needed) {
    return { items: queue, repeatCounts: counts, insertedAt: null, interveningAdded: 0 };
  }
  queue.push(...bridges);
  const insertedAt = currentIndex + separation + 1;
  queue.splice(insertedAt, 0, { ...failedItem, word, relearn: true });
  counts[word] = count + 1;
  return { items: queue, repeatCounts: counts, insertedAt, interveningAdded: bridges.length };
}
