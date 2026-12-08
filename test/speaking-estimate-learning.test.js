import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildSpeakingLearningAttempt, buildSpeakingLearningReport,
  speakingAdaptiveEvidenceAttempts, speakingAdaptiveEvidenceMatchesTarget,
} from '../speaking/learning-loop.js';
import { isSpeakingTranscriptPractice, speakingTranscriptPracticeMatchesTarget } from '../speaking/adaptive-practice.js';
import { ADAPTIVE_ACTIVITY_DEFINITIONS } from '../public/adaptive-activity-contract.js';
import { SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_WARNING } from '../public/speaking-estimate-contract.js';
import { speakingEstimateReviewFixture } from './support/speaking-estimate-fixture.js';
import { createFileRepository } from '../storage/file-repository.js';

function attempt(taskType, options = {}) {
  const review = speakingEstimateReviewFixture(taskType, options);
  return {
    id: 991, task_type: taskType, status: 'completed', prompt_version: SPEAKING_ESTIMATE_VERSION,
    review, transcript: review.transcript, assistance_used: false, accent_locale: 'en-GB',
    source_session_id: '10000000-0000-4000-8000-000000000001',
    source_task_ref: 'task-2', source_task_revision: 1,
    created_at: '2026-09-22T12:00:00Z', evaluated_at: '2026-09-22T12:01:00Z',
  };
}

for (const taskType of [2, 3, 4]) {
  for (const uncertain of [false, true]) {
    test(`task ${taskType} ${uncertain ? 'uncertain feedback' : 'estimate'} persists as versioned history without mastery, pronunciation or trends`, () => {
      const stored = attempt(taskType, { uncertain });
      const evidence = buildSpeakingLearningAttempt(stored);
      assert.equal(evidence.status, uncertain ? 'feedback_only' : 'estimated');
      assert.equal(evidence.score, stored.review.got);
      assert.equal(evidence.maxScore, stored.review.max);
      assert.equal(evidence.promptVersion, SPEAKING_ESTIMATE_VERSION);
      assert.equal(evidence.scoringVersion, SPEAKING_ESTIMATE_VERSION);
      assert.deepEqual(evidence.review, stored.review);
      assert.equal(evidence.warning, SPEAKING_ESTIMATE_WARNING);
      assert.equal(evidence.masteryEligible, false);
      assert.equal(evidence.methodicallyValidated, false);
      assert.equal(evidence.signal.quality, 'unavailable');
      assert.equal(evidence.signal.highConfidence, false);
      assert.equal(evidence.signal.phonemeAccuracyScore, null);
      assert.equal(evidence.signal.wordAccuracyScore, null);
      assert.equal(evidence.signal.fluencyScore, null);
      assert.deepEqual(evidence.wordIssues, []);
      assert.deepEqual(evidence.languageDiagnostics, []);
      assert.ok(evidence.criteria.every((item) => item.masteryEligible === false && item.skillIds.length === 0));
      assert.deepEqual(speakingAdaptiveEvidenceAttempts([evidence]), []);
      const report = buildSpeakingLearningReport([evidence], { quota: { tier: 'premium' } });
      assert.equal(report.assessment.scoreKind, uncertain ? 'none' : 'approximate');
      assert.equal(report.assessment.allowNumericScore, !uncertain);
      assert.equal(report.assessment.scoreUse, 'training_only');
      assert.equal(report.nextStep.reason, 'practice_from_transcript_feedback');
      assert.equal(report.attemptTimeline[0].score, stored.review.got);
      assert.deepEqual(report.attemptTimeline[0].review, stored.review);
      assert.equal(report.attemptTimeline[0].promptVersion, SPEAKING_ESTIMATE_VERSION);
      assert.deepEqual(report.premium.trend, []);
      assert.deepEqual(report.premium.phonemeDynamics, []);
      assert.deepEqual(report.premium.fluencyDynamics, []);
      assert.equal(report.premium.voiceTutor, null);
      assert.equal(report.premium.targetedPractice, null);
    });
  }
}

test('new estimate and uncertain review can finish registered practice with immutable source bindings', () => {
  for (const activity of ADAPTIVE_ACTIVITY_DEFINITIONS.filter((item) => (
    item.launch.kind === 'speaking_task' && item.launch.taskNumber > 1
  ))) {
    for (const uncertain of [false, true]) {
      const source = attempt(activity.launch.taskNumber, { uncertain });
      const target = { skillId: activity.skillId };
      assert.equal(isSpeakingTranscriptPractice(source), true);
      assert.equal(speakingTranscriptPracticeMatchesTarget(source, target), true);
      assert.equal(speakingAdaptiveEvidenceMatchesTarget(buildSpeakingLearningAttempt(source), target), false);
      assert.equal(speakingTranscriptPracticeMatchesTarget(source, { skillId: 'ege.writing.email' }), false);
      for (const invalid of [
        { ...source, task_type: 1 }, { ...source, status: 'pending' },
        { ...source, prompt_version: 'untrusted' }, { ...source, transcript: 'Different answer.' },
        { ...source, review: { ...source.review, masteryEligible: true } },
        { ...source, review: { ...source.review, got: 100 } },
      ]) {
        assert.equal(isSpeakingTranscriptPractice(invalid), false);
        assert.equal(speakingTranscriptPracticeMatchesTarget(invalid, target), false);
        assert.equal(buildSpeakingLearningAttempt(invalid).masteryEligible, false);
      }
    }
  }
});

test('assistance is visible in estimate history and never upgrades an estimate to mastery evidence', () => {
  const stored = attempt(2);
  stored.assistance_used = true;
  const report = buildSpeakingLearningReport([buildSpeakingLearningAttempt(stored)]);
  assert.equal(report.currentAttempt.provenance.assistance, 'assisted');
  assert.equal(report.attemptTimeline[0].provenance.assistance, 'assisted');
  assert.equal(report.currentAttempt.masteryEligible, false);
});

test('estimate history reopens from storage with exact saved numbers and owner isolation', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-estimate-history-'));
  const file = path.join(directory, 'data.json');
  let repository = createFileRepository(file);
  try {
    const owner = await repository.createTelegramUser(98971, 'Estimate History Owner');
    const stranger = await repository.createTelegramUser(98972, 'Estimate History Stranger');
    const saved = [];
    for (const taskType of [2, 3, 4]) {
      for (const uncertain of [false, true]) {
        const review = speakingEstimateReviewFixture(taskType, { uncertain });
        const id = await repository.createSpeakingAttempt(owner, {
          taskType, assignment: {}, transcript: review.transcript,
        }, SPEAKING_ESTIMATE_VERSION);
        await repository.finishSpeakingAttempt(id, { status: 'completed', review });
        saved.push({ id, review });
      }
    }
    const first = await repository.getSpeakingLearningAttempts(owner);
    await repository.close();
    repository = createFileRepository(file);
    const restored = await repository.getSpeakingLearningAttempts(owner);
    assert.deepEqual(restored, first);
    assert.equal(restored.length, 6);
    assert.deepEqual(await repository.getSpeakingLearningAttempts(stranger), []);
    for (const { id, review } of saved) {
      const row = restored.find((item) => item.attemptId === id);
      assert.deepEqual(row.review, review);
      assert.equal(row.score, review.got);
      assert.equal(row.promptVersion, SPEAKING_ESTIMATE_VERSION);
      assert.equal(row.masteryEligible, false);
    }
    assert.deepEqual((await repository.getAdaptiveLearningEvidenceSources(owner)).attempts, []);
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
