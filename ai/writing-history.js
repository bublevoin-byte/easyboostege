function positiveInteger(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/u.test(value)) return null;
  const result = Number(value);
  return Number.isSafeInteger(result) ? result : null;
}

export const writingAttemptId = positiveInteger;

export function writingHistoryQuery(query) {
  if (Object.keys(query).some((key) => !['beforeId', 'limit'].includes(key))) return null;
  const beforeId = query.beforeId === undefined ? null : positiveInteger(query.beforeId);
  const limit = query.limit === undefined ? 20 : positiveInteger(query.limit);
  if ((query.beforeId !== undefined && beforeId === null) || limit === null || limit > 50) return null;
  return { beforeId, limit };
}

function timestamp(value) {
  if (value == null) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function validTaskReference(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 120
    && value.trim() === value && !/[<>\u0000-\u001f\u007f]/u.test(value);
}

export function writingHistoryMetadata(attempt) {
  const attemptId = Number(attempt.id);
  if (!Number.isSafeInteger(attemptId) || attemptId < 1
    || !['writing_37', 'writing_38'].includes(attempt.task_type)) {
    throw new Error('WRITING_HISTORY_ROW_INVALID');
  }
  return {
    attemptId,
    taskType: attempt.task_type,
    taskId: validTaskReference(attempt.source_task_ref) ? attempt.source_task_ref : null,
    createdAt: timestamp(attempt.created_at),
    evaluatedAt: timestamp(attempt.evaluated_at),
  };
}

/* List availability and detail use the same archival prerequisites. Missing source identity
 * cannot be repaired by guessing a current bank task, and no read reruns the evaluator. */
export function readableWritingHistoryAttempt(attempt, replay) {
  const metadata = writingHistoryMetadata(attempt);
  if (attempt.status !== 'completed' || !replay || metadata.taskId === null
    || typeof attempt.answer !== 'string' || attempt.answer.length > 20_000
    || typeof attempt.evaluated_answer !== 'string' || attempt.evaluated_answer.length > 20_000) {
    throw new Error('WRITING_HISTORY_ROW_INVALID');
  }
  const assignment = writingAssignmentSchema.parse({
    taskType: attempt.task_type, assignment: attempt.assignment,
  }).assignment;
  return { metadata, assignment };
}

export function writingHistoryItem(attempt, replay) {
  let available = false;
  try { readableWritingHistoryAttempt(attempt, replay); available = true; } catch (_) { /* Keep the row, without a misleading open action. */ }
  return {
    ...writingHistoryMetadata(attempt),
    reviewAvailable: available,
    summary: available ? {
      got: replay.review.overall_got,
      max: replay.review.overall_max,
      words: replay.review.words,
      verdict: replay.review.verdict,
    } : null,
  };
}
import { writingAssignmentSchema } from './writing.js';
