import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';

import { applyFullSpeakingEvaluation, createFullSpeakingSession, submitFullSpeakingSession } from '../speaking/full-section-session.js';
import { publicSpeakingTranscriptFeedback } from '../ai/speaking-transcript.js';
import { SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_WARNING, isSpeakingTextEstimateReview } from '../public/speaking-estimate-contract.js';
import { EGE_MOCK_SPEAKING_CATALOGS, applyEgeMockSpeakingBridgeEvaluation, syncEgeMockFullSpeakingSession } from '../ege-mock/speaking-bridge.js';
import { egeMockSpeakingResultPublicDto, reconcileEgeMockSubjectiveAssessmentState } from '../ege-mock/speaking-assessment.js';
import { buildEgeMockCanonicalResult, egeMockAdaptiveEvidenceAttempts, egeMockErrorFocusEntries } from '../ege-mock/result.js';
import { getEgeMockForm } from '../ege-mock/catalog.js';
import { compileOpenApiSchema } from './support/openapi-schema-evaluator.js';
import { egeMockResultPublicDto } from '../ege-mock/attempt.js';
import { renderEgeMockResult } from '../public/ege-mock-result.js';

const NOW = new Date('2026-09-22T10:00:00Z');
const FORM = getEgeMockForm('ege-en-2026-form-1', 1);

function estimate(taskType, got = ({ 2: 3, 3: 4, 4: 7 })[taskType]) {
  const definitions = taskType === 2 ? Array.from({ length: 4 }, (_, i) => [`Вопрос ${i + 1}`, 1])
    : taskType === 3 ? Array.from({ length: 5 }, (_, i) => [`Ответ ${i + 1}`, 1])
      : [['Решение коммуникативной задачи', 4], ['Организация', 3], ['Языковое оформление', 3]];
  let remaining = got;
  const review = {
    taskType, status: got === null ? 'feedback_only' : 'estimated',
    assessmentMode: 'transcript_only', pronunciationAssessed: false,
    methodicallyValidated: false, masteryEligible: false, scoringVersion: SPEAKING_ESTIMATE_VERSION,
    transcript: 'This is my answer about school.', verdict: 'Проверьте полноту ответа.', good: [],
    fix: [{ wrong: '', right: '', note: 'Добавьте недостающий пункт.' }],
    warning: SPEAKING_ESTIMATE_WARNING, got, max: got === null ? null : ({ 2: 4, 3: 5, 4: 10 })[taskType],
    criteria: got === null ? [] : definitions.map(([name, maxScore]) => {
      const score = Math.min(maxScore, remaining);
      remaining -= score;
      return { name, score, maxScore, explanation: 'Основание по тексту ответа.' };
    }),
    ...(got === null ? { reason: 'transcript_uncertain' } : {}),
  };
  assert.equal(isSpeakingTextEstimateReview(review), true);
  return review;
}

function submitted(reviews = [2, 3, 4].map((taskType) => estimate(taskType))) {
  const session = createFullSpeakingSession({
    username: 'estimate-owner', catalogs: EGE_MOCK_SPEAKING_CATALOGS,
    variantIndex: 12, selectionReason: 'ege_mock', now: NOW,
  });
  session.responses.forEach((task) => task.entries.forEach((entry) => {
    Object.assign(entry, { status: 'completed', recordingDurationSeconds: 10,
      micCheck: 'passed', localPlayback: false, completedAt: NOW.toISOString() });
  }));
  session.phase = 'ready_to_submit';
  submitFullSpeakingSession(session, '75500000-0000-4000-8000-000000000091', NOW);
  const attempts = session.assignments.map((assignment, index) => ({
    id: 901 + index, username: session.username, task_type: assignment.task_type,
    source_session_id: session.id, source_task_ref: assignment.task_id,
    source_task_revision: assignment.task_revision, source_catalog_id: assignment.catalog_id,
    source_catalog_revision: assignment.catalog_revision, status: 'completed',
    review: index ? reviews[index - 1] : publicSpeakingTranscriptFeedback({
      taskType: 1, transcript: 'I read the assigned passage.',
    }, { verdict: 'Сверьте запись с текстом.', good: [], fix: [] }),
  }));
  return { session, attempts };
}

function rowFrom(session) {
  return {
    id: session.id, username: session.username, form_id: FORM.id, form_revision: FORM.revision,
    catalog_fingerprint: FORM.fingerprint, mode: 'diagnostic', attempt_number: 1,
    state: 'assessment_pending', oral_started_at: NOW.toISOString(), oral_submitted_at: NOW.toISOString(),
    oral_progress: { phase: 'ready_to_submit', position: 42, responseNumber: 1, recordings: {} },
    draft: {}, writing_assessment: { status: 'pending', items: [] },
    speaking_assessment: null, assessment_status: 'pending', assessment_retry_count: 0, revision: 3,
  };
}

test('full section preserves per-task estimates with a separate subtotal and exact replay, never an oral score', () => {
  const { session, attempts } = submitted();
  const result = applyFullSpeakingEvaluation(session, attempts, NOW);
  assert.deepEqual(result.preliminary, {
    score: 14, maximum: 19, assessedTaskTypes: [2, 3, 4], complete: true, assessmentMode: 'transcript_only',
  });
  assert.deepEqual(result.assessment.preliminary, result.preliminary);
  assert.equal(result.earnedScore, null);
  assert.equal(result.maximumScore, 20);
  assert.equal(result.assessment.status, 'preliminary');
  assert.equal(result.assessment.available, true);
  assert.equal(result.assessment.masteryEligible, false);
  assert.deepEqual(result.taskResults.map((item) => item.earnedScore), [null, null, null, null]);
  assert.deepEqual(result.taskResults.map((item) => item.assessmentStatus), ['feedback_only', 'estimated', 'estimated', 'estimated']);
  result.taskResults.slice(1).forEach((item, i) => assert.deepEqual(item.review, attempts[i + 1].review));
  assert.deepEqual(applyFullSpeakingEvaluation(session, attempts, new Date('2026-09-23T10:00:00Z')), result);
  assert.throws(() => applyFullSpeakingEvaluation(session, attempts.slice(1), NOW), { code: 'SPEAKING_FULL_EVALUATION_INVALID' });
});

test('uncertain transcript stays unscored while settled partial and zero subtotals are distinguished', () => {
  for (const [reviews, expected] of [
    [[estimate(2, 0), estimate(3, null), estimate(4, null)], { score: 0, assessedTaskTypes: [2], complete: false }],
    [[estimate(2, null), estimate(3, null), estimate(4, null)], { score: null, assessedTaskTypes: [], complete: false }],
  ]) {
    const { session, attempts } = submitted(reviews);
    const result = applyFullSpeakingEvaluation(session, attempts, NOW);
    assert.deepEqual(result.preliminary, { ...expected, maximum: 19, assessmentMode: 'transcript_only' });
    assert.equal(result.assessment.status, expected.score === null ? 'feedback_only' : 'preliminary');
    assert.equal(result.assessment.available, true);
    assert.equal(result.earnedScore, null);
  }
});

test('full section rejects malformed, mismatched and foreign-owner estimates', () => {
  for (const mutate of [
    (attempts) => { attempts[1].review.got = 4; },
    (attempts) => { attempts[1].review.pronunciationAssessed = true; },
    (attempts) => { attempts[1].review = estimate(3); },
    (attempts) => { attempts[1].username = 'other-owner'; },
  ]) {
    const { session, attempts } = submitted();
    mutate(attempts);
    assert.throws(() => applyFullSpeakingEvaluation(session, attempts, NOW), { code: 'SPEAKING_FULL_EVALUATION_INVALID' });
  }
});

test('EGE bridge finishes partial assessment, retains review on replay, and leaves forecast/mastery unchanged', () => {
  const { session, attempts } = submitted();
  const row = rowFrom(session);
  const before = buildEgeMockCanonicalResult(row, FORM);
  const result = applyFullSpeakingEvaluation(session, attempts, NOW);
  applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
  assert.equal(row.speaking_assessment.status, 'preliminary');
  assert.equal(row.state, 'assessment_pending', 'writing still pending');
  const dto = egeMockSpeakingResultPublicDto(row);
  assert.deepEqual(dto.preliminary, result.preliminary);
  assert.equal(dto.score, null);
  assert.equal(dto.retryAllowed, false);
  assert.deepEqual(dto.items[40].review, attempts[1].review);
  const canonical = buildEgeMockCanonicalResult(row, FORM);
  assert.deepEqual(canonical.sections.at(-1).preliminary, result.preliminary);
  assert.deepEqual(canonical.items[39].review, attempts[1].review);
  assert.equal(canonical.items[39].score, null);
  assert.equal(canonical.items[38].score, null);
  assert.equal(canonical.score.primaryTotal, null);
  assert.deepEqual(canonical.score.range, before.score.range);
  assert.deepEqual(canonical.forecast, before.forecast);
  assert.equal(canonical.recommendations.some((item) => item.module === 'speaking'), false);
  assert.equal(egeMockErrorFocusEntries(row, FORM).some((item) => item.module === 'speaking'), false);
  assert.equal(egeMockAdaptiveEvidenceAttempts([row], FORM).some((item) => item.module === 'speaking'), false);
  row.writing_assessment.status = 'completed';
  reconcileEgeMockSubjectiveAssessmentState(row);
  assert.equal(row.state, 'completed');
  assert.equal(row.assessment_status, 'completed');
  const settled = structuredClone(row);
  applyEgeMockSpeakingBridgeEvaluation(row, result, new Date('2026-09-23T10:00:00Z'));
  assert.deepEqual(row, settled);
  assert.deepEqual(syncEgeMockFullSpeakingSession(session, {
    username: row.username, attempt: row, form: FORM,
  }).submission_response, result);
  const changed = structuredClone(result);
  changed.taskResults[1].review.verdict = 'Другой разбор.';
  assert.throws(() => applyEgeMockSpeakingBridgeEvaluation(row, changed, NOW), { code: 'EGE_MOCK_SPEAKING_BRIDGE_INVALID' });
});

test('EGE rejects a preliminary score smuggled into the acoustic score and preserves settled uncertainties', () => {
  for (const mutate of [
    (result) => { result.taskResults[1].earnedScore = 3; },
    (result) => { result.taskResults[1].review.taskType = 3; },
    (result) => { result.taskResults[1].review.got = 4; },
  ]) {
    const { session, attempts } = submitted();
    const result = applyFullSpeakingEvaluation(session, attempts, NOW);
    mutate(result);
    assert.throws(() => applyEgeMockSpeakingBridgeEvaluation(rowFrom(session), result, NOW), { code: 'EGE_MOCK_SPEAKING_BRIDGE_INVALID' });
  }
  const { session, attempts } = submitted([estimate(2, 0), estimate(3, null), estimate(4, null)]);
  const result = applyFullSpeakingEvaluation(session, attempts, NOW);
  const row = rowFrom(session);
  row.writing_assessment.status = 'completed';
  applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
  assert.equal(row.state, 'completed');
  const dto = egeMockSpeakingResultPublicDto(row);
  assert.deepEqual(dto.preliminary, result.preliminary);
  assert.equal(dto.items[41].review.reason, 'transcript_uncertain');
  assert.equal(dto.items[41].score, null);
});

test('new preliminary DTOs have strict OpenAPI parity and reject score inflation and uncertainty laundering', async () => {
  const document = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  const fullSchema = compileOpenApiSchema(document, 'SpeakingFullSubmission');
  const mockSchema = compileOpenApiSchema(document, 'EgeMockSpeakingResult');
  const canonicalSchema = compileOpenApiSchema(document, 'EgeMockCanonicalResult');
  const reviewSchema = compileOpenApiSchema(document, 'SpeakingTextEstimateReview');
  for (const reviews of [
    [estimate(2), estimate(3), estimate(4)],
    [estimate(2, 0), estimate(3, null), estimate(4, null)],
    [estimate(2, null), estimate(3, null), estimate(4, null)],
  ]) {
    reviews.forEach((review) => assert.equal(reviewSchema(review), true, JSON.stringify(reviewSchema.errors)));
    const { session, attempts } = submitted(reviews);
    const result = applyFullSpeakingEvaluation(session, attempts, NOW);
    assert.equal(fullSchema(result), true, JSON.stringify(fullSchema.errors));
    const row = rowFrom(session);
    applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
    const speaking = egeMockSpeakingResultPublicDto(row);
    assert.equal(mockSchema(speaking), true, JSON.stringify(mockSchema.errors));
    const canonical = buildEgeMockCanonicalResult(row, FORM);
    assert.equal(canonicalSchema(canonical), true, JSON.stringify(canonicalSchema.errors));
    const rendered = renderEgeMockResult(egeMockResultPublicDto(row));
    assert.match(rendered, /по расшифровке/u);
    for (const mutate of [
      (value) => { value.preliminary.score = 19; },
      (value) => { value.preliminary.complete = !value.preliminary.complete; },
      (value) => { value.items[40].score = 3; },
      (value) => { value.items[40].review.pronunciationAssessed = true; },
      (value) => { value.items[40].criteria = []; },
    ]) {
      const invalid = structuredClone(speaking);
      mutate(invalid);
      // Empty criteria are already the expected representation of an uncertain review.
      if (JSON.stringify(invalid) !== JSON.stringify(speaking)) assert.equal(mockSchema(invalid), false);
    }
  }
});

test('a pinned legacy acoustic result can coexist with estimates without turning the subtotal into a forecast', async () => {
  const { session, attempts } = submitted();
  attempts[0].review = { status: 'scored', got: 1, max: 1, verdict: 'Acoustic review.',
    criteria: [{ name: 'Reading', got: 1, max: 1 }], good: [], fix: [],
    scoringVersion: 'speaking-fipi-combiner-v2' };
  const result = applyFullSpeakingEvaluation(session, attempts, NOW);
  assert.equal(result.earnedScore, null);
  assert.equal(result.taskResults[0].earnedScore, 1);
  const row = rowFrom(session);
  applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
  const canonical = buildEgeMockCanonicalResult(row, FORM);
  assert.equal(canonical.sections.at(-1).score, null);
  assert.equal(canonical.sections.at(-1).preliminary.score, 14);
  assert.equal(canonical.score.primaryTotal, null);
  assert.equal(canonical.score.provisionalSubjectivePrimary, 1, 'only the pinned acoustic point contributes');
  assert.equal(canonical.score.range.minimum, 1);
  const document = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  const schema = compileOpenApiSchema(document, 'EgeMockCanonicalResult');
  assert.equal(schema(canonical), true, JSON.stringify(schema.errors));
});

test('immutable missing recordings finish new-mode partial results without a zero or a retry loop', async () => {
  const document = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  const fullSchema = compileOpenApiSchema(document, 'SpeakingFullSubmission');
  const mockSchema = compileOpenApiSchema(document, 'EgeMockSpeakingResult');
  const canonicalSchema = compileOpenApiSchema(document, 'EgeMockCanonicalResult');
  for (const responseStatus of ['technical_issue', 'skipped']) {
    for (const uncertain of [false, true]) {
      const { session, attempts } = submitted(uncertain
        ? [estimate(2, null), estimate(3, null), estimate(4, null)] : undefined);
      const missingTask = session.responses[2];
      missingTask.entries.forEach((entry) => { entry.status = responseStatus; });
      session.submission_response.taskResults[2].recordingStatus = responseStatus;
      const submittedAttempts = attempts.filter((attempt) => attempt.task_type !== 3);
      const result = applyFullSpeakingEvaluation(session, submittedAttempts, NOW);
      assert.equal(result.assessment.status, uncertain ? 'feedback_only' : 'preliminary');
      assert.equal(result.assessment.available, true);
      assert.equal(result.taskResults[2].assessmentStatus, 'not_assessed');
      assert.equal(result.taskResults[2].earnedScore, null);
      assert.deepEqual(result.preliminary, {
        score: uncertain ? null : 10, maximum: 19, assessedTaskTypes: uncertain ? [] : [2, 4],
        complete: false, assessmentMode: 'transcript_only',
      });
      assert.equal(fullSchema(result), true, JSON.stringify(fullSchema.errors));
      const row = rowFrom(session);
      row.writing_assessment.status = 'completed';
      applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
      assert.equal(row.state, 'completed');
      assert.equal(row.assessment_status, 'completed');
      const speaking = egeMockSpeakingResultPublicDto(row);
      assert.equal(speaking.retryCount, 0);
      assert.equal(speaking.retryAllowed, false);
      assert.equal(speaking.items[41].status, 'not_assessed');
      assert.equal(speaking.items[41].score, null);
      assert.equal(speaking.items[41].errorCode, 'recording_unavailable');
      assert.equal(mockSchema(speaking), true, JSON.stringify(mockSchema.errors));
      row.writing_assessment.status = 'pending';
      reconcileEgeMockSubjectiveAssessmentState(row);
      const canonical = buildEgeMockCanonicalResult(row, FORM);
      assert.equal(canonicalSchema(canonical), true, JSON.stringify(canonicalSchema.errors));
      const rendered = renderEgeMockResult(egeMockResultPublicDto(row));
      assert.match(rendered, /нет завершённой записи|Нет записи/u);
      const snapshot = structuredClone(row);
      assert.deepEqual(applyFullSpeakingEvaluation(session, submittedAttempts, NOW), result);
      applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
      assert.deepEqual(row, snapshot);
    }
  }
});

test('an existing completed recording cannot be laundered into terminal missing evidence after a provider failure', () => {
  const { session, attempts } = submitted();
  assert.throws(() => applyFullSpeakingEvaluation(session, attempts.filter((attempt) => attempt.task_type !== 3), NOW),
    { code: 'SPEAKING_FULL_EVALUATION_INVALID' });
  attempts[2].status = 'needs_retry';
  attempts[2].review = { status: 'needs_retry', got: null, max: 5, verdict: 'Нужна повторная проверка.',
    criteria: [], good: [], fix: [], scoringVersion: 'speaking-fipi-combiner-v2' };
  const result = applyFullSpeakingEvaluation(session, attempts, NOW);
  assert.equal(result.assessment.status, 'needs_retry');
  const row = rowFrom(session);
  applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
  assert.equal(row.state, 'assessment_pending');
  assert.equal(row.speaking_assessment.status, 'retryable');
  assert.equal(row.speaking_assessment.items[41].status, 'retryable');
});

test('missing reading audio never blocks the completed three-task text subtotal or becomes 0 out of 1', () => {
  const { session, attempts } = submitted();
  session.responses[0].entries[0].status = 'technical_issue';
  session.submission_response.taskResults[0].recordingStatus = 'technical_issue';
  const result = applyFullSpeakingEvaluation(session, attempts.slice(1), NOW);
  assert.equal(result.preliminary.complete, true);
  assert.equal(result.preliminary.score, 14);
  assert.equal(result.taskResults[0].earnedScore, null);
  const row = rowFrom(session);
  row.writing_assessment.status = 'completed';
  applyEgeMockSpeakingBridgeEvaluation(row, result, NOW);
  assert.equal(row.state, 'completed');
  assert.equal(row.speaking_assessment.items[39].score, null);
  assert.equal(row.speaking_assessment.items[39].status, 'not_assessed');
});
