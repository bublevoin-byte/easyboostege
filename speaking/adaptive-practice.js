import { ADAPTIVE_ACTIVITY_DEFINITIONS } from '../public/adaptive-activity-contract.js';
import { adaptiveSpeakingTask } from '../public/adaptive-speaking-tasks.js';
import { SPEAKING_TRANSCRIPT_PROMPT_VERSION, validSpeakingTranscriptReview } from '../ai/speaking-transcript.js';
import { SPEAKING_ESTIMATE_VERSION, isSpeakingTextEstimateReview } from '../public/speaking-estimate-contract.js';
import { assertSpeakingTargetedPractice } from './learning-loop.js';

// Completion of a recorded exercise is not evidence of pronunciation or mastery.
// Repositories still enforce owner, assignment, assistance and claim-time bindings.
export function isSpeakingTranscriptPractice(attempt) {
  if (attempt?.status !== 'completed' || attempt.transcript !== attempt.review?.transcript) return false;
  if (attempt.prompt_version === SPEAKING_ESTIMATE_VERSION) {
    return isSpeakingTextEstimateReview(attempt.review)
      && Number(attempt.task_type) === attempt.review.taskType;
  }
  return attempt.prompt_version === SPEAKING_TRANSCRIPT_PROMPT_VERSION
    && validSpeakingTranscriptReview(attempt.review);
}

export function speakingTranscriptPracticeMatchesTarget(attempt, { skillId, focusRef = null } = {}) {
  if (!isSpeakingTranscriptPractice(attempt)) return false;
  const taskType = Number(attempt.task_type);
  const registered = ADAPTIVE_ACTIVITY_DEFINITIONS.some((activity) => (
    activity.launch.kind === 'speaking_task' && activity.launch.taskNumber === taskType
    && activity.skillId === skillId
  ));
  if (!registered) return false;
  if (!focusRef) return true;
  const expectedKind = skillId === 'ege.speaking.pronunciation_words' ? 'word'
    : skillId === 'ege.speaking.pronunciation_phonemes' ? 'phoneme' : null;
  try {
    const targeted = assertSpeakingTargetedPractice(attempt.targeted_practice);
    const descriptor = adaptiveSpeakingTask(targeted.contentRef);
    return Boolean(expectedKind && targeted.skillId === skillId
      && descriptor?.taskNumber === taskType && descriptor.skillId === skillId
      && descriptor.focusRef === focusRef
      && targeted.focus?.kind === expectedKind && targeted.focus?.ref === focusRef);
  } catch { return false; }
}
