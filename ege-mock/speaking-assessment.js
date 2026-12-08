import {
  AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT,
  EGE_MOCK_WRITING_ASSESSMENT_LABEL,
} from '../shared/automatic-assessment-contract.js';
import {
  EGE_MOCK_ORAL_MAXIMUM_SCORE,
  EGE_MOCK_ORAL_TASKS,
} from '../shared/ege-mock-oral-contract.js';
import {
  isSpeakingTextEstimateReview, isSpeakingTextEstimateScored, SPEAKING_ESTIMATE_WARNING,
} from '../public/speaking-estimate-contract.js';

export const EGE_MOCK_SPEAKING_ASSESSMENT_VERSION = 'ege-mock-speaking-assessment-v1';

function iso(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw Object.assign(new Error('EGE_MOCK_TIME_INVALID'), {
    code: 'EGE_MOCK_TIME_INVALID',
  });
  return date.toISOString();
}

export function beginEgeMockSpeakingAssessment(row, now) {
  if (row.speaking_assessment) return row;
  row.speaking_assessment = {
    version: EGE_MOCK_SPEAKING_ASSESSMENT_VERSION,
    status: 'pending',
    retry_count: 0,
    items: Object.fromEntries(EGE_MOCK_ORAL_TASKS.map((task) => [task.position, {
      position: task.position, maximum: task.maximumScore, status: 'pending', score: null,
      mode: 'experimental', score_kind: 'approximate', error_code: null,
    }])),
    updated_at: iso(now),
  };
  return row;
}

export function reconcileEgeMockSubjectiveAssessmentState(row) {
  const writingStatus = row?.writing_assessment?.status || 'not_started';
  const speakingStatus = row?.speaking_assessment?.status || 'not_started';
  const complete = writingStatus === 'completed'
    && ['completed', 'feedback_only', 'preliminary'].includes(speakingStatus);
  const retryable = ['retryable', 'ambiguous'].includes(writingStatus)
    || speakingStatus === 'retryable';
  row.assessment_status = complete ? 'completed' : retryable ? 'retryable' : 'pending';
  if (row.oral_submitted_at != null || ['assessment_pending', 'completed'].includes(row.state)) {
    row.state = complete ? 'completed' : 'assessment_pending';
  }
  return row;
}

export function egeMockSpeakingAssessmentPublicDto(row) {
  const assessment = row?.speaking_assessment;
  const status = assessment?.status || 'not_started';
  const estimateItems = Object.values(assessment?.items || {})
    .filter((item) => isSpeakingTextEstimateReview(item.review));
  const estimated = estimateItems.filter((item) => isSpeakingTextEstimateScored(item.review));
  const preliminary = estimateItems.length ? {
    score: estimated.length ? estimated.reduce((sum, item) => sum + item.review.got, 0) : null,
    maximum: 19,
    assessedTaskTypes: estimated.map((item) => item.review.taskType).sort((a, b) => a - b),
    complete: estimated.length === 3,
    assessmentMode: 'transcript_only',
  } : null;
  return {
    status,
    ...AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT,
    label: EGE_MOCK_WRITING_ASSESSMENT_LABEL,
    ...(status === 'feedback_only' ? {
      label: 'Разбор по расшифровке',
      warning: 'Произношение, интонация и беглость речи не оценивались. Балл ЕГЭ не выставляется.',
    } : {}),
    ...(preliminary ? {
      preliminary, label: 'Предварительно по расшифровке', warning: SPEAKING_ESTIMATE_WARNING,
      mode: 'transcript_only', scoreKind: estimated.length ? 'approximate' : 'none',
      pronunciationAssessed: false, methodicallyValidated: false, masteryEligible: false,
      scoreUse: 'training_only',
    } : {}),
    retryAllowed: false,
    retryCount: Number(assessment?.retry_count || 0),
    items: Object.fromEntries(Object.entries(assessment?.items || {}).map(([position, item]) => [
      position,
      {
        position: Number(item.position), maximum: Number(item.maximum),
        status: item.status, score: item.score == null ? null : Number(item.score),
        mode: item.mode, scoreKind: item.score_kind,
        ...(['feedback_only', 'not_assessed'].includes(item.status) ? {
          assessmentMode: 'transcript_only', pronunciationAssessed: false,
          criteria: [], feedback: structuredClone(item.feedback),
        } : {}),
        ...(isSpeakingTextEstimateReview(item.review) ? {
          assessmentMode: 'transcript_only', pronunciationAssessed: false,
          methodicallyValidated: false, masteryEligible: false, scoreUse: 'training_only',
          scoringVersion: item.review.scoringVersion, warning: item.review.warning,
          criteria: structuredClone(item.criteria), feedback: structuredClone(item.feedback),
          review: structuredClone(item.review),
        } : {}),
        ...(item.error_code ? { errorCode: item.error_code } : {}),
      },
    ])),
  };
}

export function egeMockSpeakingResultPublicDto(row) {
  const assessment = egeMockSpeakingAssessmentPublicDto(row);
  const scored = Object.values(assessment.items).filter(({ score }) => Number.isFinite(score));
  return {
    ...assessment,
    score: scored.length === 4 ? scored.reduce((total, item) => total + item.score, 0) : null,
    maximum: EGE_MOCK_ORAL_MAXIMUM_SCORE,
  };
}
