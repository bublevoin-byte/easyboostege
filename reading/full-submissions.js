import { isDeepStrictEqual } from 'node:util';
import { splitLearningActivityDuration } from '../public/learning-activity-contract.js';
import { READING_KIND_RULES, READING_KINDS } from '../public/reading-catalog-contract.js';
import { FULL_ATTEMPT_ID, rawReadingSetScore, readFullReadingReceipt } from './report.js';

const METADATA_FIELDS = [
  'mode', 'source', 'helpUsed', 'hintsUsed', 'readingProvenance', 'readingSetId', 'readingSetRefs',
  'readingSetRevision', 'readingKind', 'readingCefr', 'readingContentRef', 'readingAttemptId',
  'readingSlice', 'readingIndependent', 'readingAnswers', 'readingCatalogRevision',
];

export const READING_FULL_COMMIT_MARKER = 'readingAtomicCommit';

export function fullReadingAttemptId(attempt) {
  const id = attempt.metadata?.readingAttemptId;
  return attempt.module === 'reading' && typeof id === 'string' && FULL_ATTEMPT_ID.test(id) ? id : null;
}

export function isAtomicReadingSlice(attempt) {
  return attempt.module === 'reading' && attempt.metadata?.[READING_FULL_COMMIT_MARKER] === true;
}

export function toReadingSubmissionRow(attempt, username, createdAt) {
  return {
    id: attempt.id, username, module: 'reading', activity: attempt.activity,
    score: attempt.score, max_score: attempt.maxScore, duration_ms: attempt.durationMs,
    metadata: structuredClone(attempt.metadata), evidence_quality: 'client_reported', created_at: createdAt,
  };
}

export function prepareFullReadingSubmission(attempts) {
  if (attempts.length !== 2) return null;
  const [gist, detail] = attempts;
  const attemptId = fullReadingAttemptId(gist);
  const incomplete = gist.metadata.readingIncomplete === true;
  if (!attemptId || fullReadingAttemptId(detail) !== attemptId || gist.id === detail.id
    || gist.activity !== 'reading_headings' || detail.activity !== 'reading_detail'
    || detail.metadata.readingKind !== 'full_detail'
    || detail.metadata.readingIndependent !== gist.metadata.readingIndependent
    || attempts.some(({ adaptiveExecutionClaim, durationMs, metadata }) => (
      adaptiveExecutionClaim || !Number.isInteger(durationMs)
      || (Object.hasOwn(metadata, 'readingIncomplete') && metadata.readingIncomplete !== true)
      || (metadata.readingIncomplete === true) !== incomplete || (incomplete && metadata.readingIndependent !== false)
      || typeof metadata.helpUsed !== 'boolean' || !Number.isInteger(metadata.hintsUsed)
      || metadata.hintsUsed < 0 || metadata.hintsUsed > 100
      || (metadata.readingIndependent === true && (metadata.helpUsed || metadata.hintsUsed))
    ))) return null;

  const sanitized = attempts.map(({ id, activity, score, maxScore, durationMs, metadata }) => ({
    id, module: 'reading', activity, score, maxScore, durationMs,
    metadata: {
      ...Object.fromEntries(METADATA_FIELDS.filter((key) => Object.hasOwn(metadata, key)).map((key) => [key, metadata[key]])),
      ...(incomplete ? { readingIncomplete: true } : { rewardKind: 'full_section', rewardSessionId: attemptId }),
      [READING_FULL_COMMIT_MARKER]: true,
    },
  }));
  const accepted = readFullReadingReceipt(sanitized.map((attempt) => toReadingSubmissionRow(attempt, null, 0)));
  return accepted ? { attemptId, attempts: sanitized, accepted } : null;
}

export function readingFullProgress(value) {
  return value?.version === 1 ? value : {
    version: 1, completedSections: 0,
    totals: Object.fromEntries(READING_KINDS.map((kind) => [kind, { correct: 0, total: 0 }])),
    sets: [],
  };
}

export function applyFullReadingProgress(value, accepted, recordedAt) {
  const progress = structuredClone(readingFullProgress(value));
  const { work, independent } = accepted;
  const records = new Map(progress.sets.map((set) => [set.id + '@' + set.revision, set]));
  const durations = splitLearningActivityDuration(work.sets.map(({ kind }) => ({
    kind, maxScore: READING_KIND_RULES[kind].rawMaxScore,
  })), work.durationMs);
  work.sets.forEach((set, index) => {
    const key = set.id + '@' + set.revision;
    const previous = records.get(key);
    const score = rawReadingSetScore(set);
    const maxScore = READING_KIND_RULES[set.kind].rawMaxScore;
    progress.totals[set.kind].correct += score;
    progress.totals[set.kind].total += maxScore;
    records.set(key, {
      id: set.id, revision: set.revision, kind: set.kind, attempts: (previous?.attempts || 0) + 1,
      score: (previous?.score || 0) + score, maxScore: (previous?.maxScore || 0) + maxScore,
      durationMs: (previous?.durationMs || 0) + durations[index].durationMs,
      firstAttemptAt: previous?.firstAttemptAt ?? recordedAt, lastAttemptAt: recordedAt,
      assistance: independent ? previous?.assistance || {} : { support: true }, source: 'catalog',
    });
  });
  progress.completedSections += 1;
  progress.sets = [...records.values()].sort((left, right) => right.lastAttemptAt - left.lastAttemptAt
    || left.id.localeCompare(right.id)).slice(0, 200);
  return progress;
}

export function fullReadingSubmissionReceipt(existing, submission, progress) {
  const accepted = existing.length ? readFullReadingReceipt(existing) : submission.accepted;
  if (!accepted) throw new Error('READING_LEGACY_PARTIAL_CONFLICT');
  const duplicate = existing.length > 0;
  const conflict = duplicate && (accepted.incomplete !== submission.accepted.incomplete
    || accepted.independent !== submission.accepted.independent
    || !isDeepStrictEqual(accepted.work.sets, submission.accepted.work.sets));
  return { ...accepted, duplicate, conflict, readingFullProgress: readingFullProgress(progress) };
}
