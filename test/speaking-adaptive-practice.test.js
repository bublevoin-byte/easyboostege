import assert from 'node:assert/strict';
import test from 'node:test';
import { ADAPTIVE_ACTIVITY_DEFINITIONS } from '../public/adaptive-activity-contract.js';
import { publicSpeakingTranscriptFeedback, SPEAKING_TRANSCRIPT_PROMPT_VERSION } from '../ai/speaking-transcript.js';
import { speakingTranscriptPracticeMatchesTarget } from '../speaking/adaptive-practice.js';
import { buildSpeakingLearningAttempt, speakingAdaptiveEvidenceMatchesTarget } from '../speaking/learning-loop.js';

const source = (taskType) => ({
  id: 99, task_type: taskType, status: 'completed', prompt_version: SPEAKING_TRANSCRIPT_PROMPT_VERSION,
  transcript: 'A recorded practice answer.', assistance_used: false,
  review: publicSpeakingTranscriptFeedback({ taskType, transcript: 'A recorded practice answer.' }, {
    verdict: 'Текст ответа разобран.', good: [], fix: [],
  }),
});

test('registered speaking activities can record transcript practice but never mastery evidence', () => {
  const activities = ADAPTIVE_ACTIVITY_DEFINITIONS.filter((item) => item.launch.kind === 'speaking_task');
  for (const activity of activities) {
    const attempt = source(activity.launch.taskNumber);
    const target = { skillId: activity.skillId };
    assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, target), true, activity.activityId);
    assert.equal(speakingAdaptiveEvidenceMatchesTarget(buildSpeakingLearningAttempt(attempt), target), false);
    assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, { skillId: 'ege.writing.email' }), false);
    assert.equal(speakingTranscriptPracticeMatchesTarget({ ...attempt, prompt_version: 'untrusted' }, target), false);
    assert.equal(speakingTranscriptPracticeMatchesTarget({ ...attempt, status: 'pending' }, target), false);
    assert.equal(speakingTranscriptPracticeMatchesTarget({ ...attempt, transcript: 'Unrelated transcript.' }, target), false);
    assert.equal(speakingTranscriptPracticeMatchesTarget({ ...attempt, review: { ...attempt.review, got: 1 } }, target), false);
  }
});

test('focused transcript practice retains exact assigned word or phoneme binding without claiming improvement', () => {
  const attempt = source(1);
  const target = { skillId: 'ege.speaking.pronunciation_words', focusRef: 'word.12.0' };
  assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, target), false);
  attempt.targeted_practice = {
    sourceAttemptId: 12, reportRevision: 'attempt.12.1', accentLocale: 'en-GB',
    skillId: target.skillId, label: 'Слово weather',
    contentRef: 'server:speaking:task:1:skill:ege.speaking.pronunciation_words:focus:word.12.0:new:v1',
    focus: { kind: 'word', ref: 'word.12.0', value: 'weather', anchorWord: 'weather' },
  };
  assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, target), true);
  assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, { ...target, focusRef: 'word.12.1' }), false);
  assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, { ...target, skillId: 'ege.speaking.pronunciation_phonemes' }), false);
  assert.equal(speakingAdaptiveEvidenceMatchesTarget(buildSpeakingLearningAttempt(attempt), target), false);
  attempt.targeted_practice.contentRef = 'server:speaking:task:4:skill:ege.speaking.pronunciation_words:focus:word.12.0:new:v1';
  assert.equal(speakingTranscriptPracticeMatchesTarget(attempt, target), false);
});
