import crypto from 'node:crypto';
import { parseStoredWritingReview } from '../ai/writing.js';
import { GOAL_ID, CONTENT_STATUS } from '../writing-learning/catalog.js';
import {
  sourceContext, createLearningState, transitionLearningState,
  learningSessionDto, learningProgressDto, learningEvidenceOnStart,
} from '../writing-learning/domain.js';

export function writingLearningError(code, status = 409) {
  return Object.assign(new Error(code), { code, status });
}

function bodyHash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** No model calls: the owner-scoped archive is the only source for this pilot. */
export function createWritingLearningService({ db, enabled = false, now = () => new Date() }) {
  async function canonicalSource(username, sourceAttemptId) {
    const attempt = await db.getWritingAttempt(username, sourceAttemptId);
    if (!attempt) throw writingLearningError('WRITING_LEARNING_SOURCE_NOT_FOUND', 404);
    if (attempt.status !== 'completed' || attempt.task_type !== 'writing_37') return null;
    try {
      const review = parseStoredWritingReview(attempt.review, {
        taskType: attempt.task_type, assignment: attempt.assignment, answer: attempt.answer,
      }, attempt.prompt_version);
      return sourceContext({ ...attempt, review });
    } catch {
      return null;
    }
  }

  function assertEnabled() {
    if (!enabled) throw writingLearningError('WRITING_LEARNING_DISABLED', 503);
  }

  return {
    async options(username, sourceAttemptId) {
      const base = {
        contractVersion: 'writing-learning-options-v1', enabled: Boolean(enabled),
        eligible: false, goalId: GOAL_ID, contentStatus: CONTENT_STATUS,
        sourceAttemptId, activeSessionId: null,
      };
      if (!enabled) return base;
      const source = await canonicalSource(username, sourceAttemptId);
      if (!source) return base;
      const session = await db.getWritingLearningSourceSession(username, sourceAttemptId, GOAL_ID);
      return { ...base, eligible: true, activeSessionId: session?.id || null };
    },

    async start(username, input, { assertActiveAccess = async () => {} } = {}) {
      assertEnabled();
      if (input.goalId !== GOAL_ID) throw writingLearningError('WRITING_LEARNING_GOAL_UNSUPPORTED', 400);
      const requestHash = bodyHash([input.sourceAttemptId, input.goalId]);
      const replay = await db.getWritingLearningCreationReplay(username, input.requestId, requestHash);
      if (replay) return replay;
      const source = await canonicalSource(username, input.sourceAttemptId);
      if (!source) throw writingLearningError('WRITING_LEARNING_SOURCE_INELIGIBLE', 409);
      const instant = new Date(now());
      return db.createWritingLearningSession(username, { ...input, requestHash, now: instant }, async (evidence, existingState = null) => {
        if (existingState) return {
          state: existingState, response: learningSessionDto(existingState, { now: instant.getTime(), evidence: evidence || {} }),
        };
        await assertActiveAccess();
        const startedAt = new Date(now()).getTime();
        const nextEvidence = learningEvidenceOnStart(evidence || {}, { now: startedAt, source });
        const state = createLearningState({
          id: crypto.randomUUID(), source, now: startedAt, previousEvidence: nextEvidence,
        });
        return { state, evidence: nextEvidence,
          response: learningSessionDto(state, { now: startedAt, evidence: nextEvidence }) };
      });
    },

    async get(username, id) {
      const state = await db.getWritingLearningSession(username, id);
      if (!state) throw writingLearningError('WRITING_LEARNING_SESSION_NOT_FOUND', 404);
      const evidence = await db.getWritingLearningEvidence(username, GOAL_ID);
      return learningSessionDto(state, { now: new Date(now()).getTime(), evidence: evidence || {} });
    },

    async event(username, id, event) {
      assertEnabled();
      const instant = new Date(now());
      return db.mutateWritingLearningSession(username, id, {
        eventId: event.eventId,
        requestHash: bodyHash([event.expectedRevision, event.type, event.answer ?? null]),
        expectedRevision: event.expectedRevision, event, now: instant,
      }, (state, evidence) => {
        const acceptedAt = new Date(now()).getTime();
        const outcome = transitionLearningState(state, event, { now: acceptedAt, evidence: evidence || {} });
        return { ...outcome, response: learningSessionDto(outcome.state, { now: acceptedAt, evidence: outcome.evidence }) };
      });
    },

    async progress(username) {
      const evidence = await db.getWritingLearningEvidence(username, GOAL_ID);
      return learningProgressDto(evidence || {}, { now: new Date(now()).getTime() });
    },
  };
}
