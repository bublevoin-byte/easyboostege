/* Editing references contain no assessment or essay. The canonical version stays on the server. */
import {sanitizeEgeWritingText} from '../shared/ege-writing-text-sanitizer.js';

const REVISION_VERSION = 'writing-revisions-v1';
const REVISION_LIMIT = 30;

function validReference(value) {
  return Boolean(value && /^d(?:37|38)_\d+$/u.test(value.draftKey)
    && typeof value.taskId === 'string' && value.taskId.length > 0 && value.taskId.length <= 120
    && Number.isSafeInteger(value.attemptId) && value.attemptId > 0);
}

export function writingRevisionReference(state, draftKey, taskId) {
  const source = state?.writingRevisions;
  if (source?.version !== REVISION_VERSION || !Array.isArray(source.items)) return null;
  const found = source.items.slice(-REVISION_LIMIT).find((item) => validReference(item)
    && item.draftKey === draftKey && item.taskId === taskId);
  return found ? { draftKey: found.draftKey, taskId: found.taskId, attemptId: found.attemptId } : null;
}

export function rememberWritingRevision(state, reference) {
  if (!state || !validReference(reference)) return false;
  const source = state.writingRevisions;
  const items = source?.version === REVISION_VERSION && Array.isArray(source.items)
    ? source.items.filter((item) => validReference(item) && item.draftKey !== reference.draftKey) : [];
  state.writingRevisions = {
    version: REVISION_VERSION,
    items: items.concat([reference]).slice(-REVISION_LIMIT).map((item) => ({
      draftKey: item.draftKey, taskId: item.taskId, attemptId: item.attemptId,
    })),
  };
  return true;
}

export function validWritingAttemptDetail(detail, attemptId, writing, disclaimer) {
  const task = detail?.taskType === 'writing_37' ? 37 : detail?.taskType === 'writing_38' ? 38 : null;
  return Boolean(task && detail?.contractVersion === 'writing-attempt-detail-v1'
    && Number.isSafeInteger(attemptId) && attemptId > 0 && detail.attemptId === attemptId
    && typeof detail.taskId === 'string' && detail.taskId.length > 0 && detail.taskId.length <= 120
    && typeof detail.answer === 'string' && detail.answer.length <= 20_000
    && detail.evaluation?.attemptId === attemptId
    && writing.validEvaluationResponse(detail.evaluation, task, disclaimer, detail.taskId));
}

export function prioritizedWritingFeedback(errors) {
  return (Array.isArray(errors) ? errors : []).slice()
    .sort((left, right) => Number(left.kind === 'warn') - Number(right.kind === 'warn'));
}

export function writingRevisionState(reference, detail, answer) {
  if (!reference) return { phase: 'draft', original: null, firstFeedback: null };
  if (!detail || detail.attemptId !== reference.attemptId || detail.taskId !== reference.taskId) {
    return { phase: 'unavailable', original: null, firstFeedback: null };
  }
  return {
    phase: sanitizeEgeWritingText(answer) === detail.answer ? 'reviewed' : 'unreviewed',
    original: detail.answer,
    firstFeedback: prioritizedWritingFeedback(detail.evaluation.review.errors)[0] || null,
  };
}
