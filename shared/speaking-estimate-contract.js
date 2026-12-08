// Shared strict read contract. These numbers are text practice, never mastery evidence.
export const SPEAKING_ESTIMATE_VERSION = 'speaking-text-estimate-v1';
export const SPEAKING_ESTIMATE_CLIENT = 'text-estimate-v1';
export const SPEAKING_ESTIMATE_WARNING = 'Предварительная оценка по расшифровке. Произношение, интонация и беглость не проверены. Балл может отличаться от оценки на экзамене.';

const text = (value, maximum, empty = false) => typeof value === 'string'
  && value.length <= maximum && (empty || value.trim().length > 0) && !/[<>]/u.test(value);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => object(value) && Object.keys(value).length === keys.length
  && keys.every((key) => Object.hasOwn(value, key));
const criteriaFor = (taskType) => taskType === 2
  ? Array.from({ length: 4 }, (_, index) => [`Вопрос ${index + 1}`, 1])
  : taskType === 3 ? Array.from({ length: 5 }, (_, index) => [`Ответ ${index + 1}`, 1])
    : [['Решение коммуникативной задачи', 4], ['Организация', 3], ['Языковое оформление', 3]];
const baseKeys = ['taskType', 'status', 'assessmentMode', 'pronunciationAssessed',
  'methodicallyValidated', 'masteryEligible', 'scoringVersion', 'transcript', 'verdict',
  'good', 'fix', 'warning', 'got', 'max', 'criteria'];

export function isSpeakingTextEstimateReview(review) {
  if (!object(review) || ![2, 3, 4].includes(review.taskType)
    || !exactKeys(review, review.status === 'feedback_only' ? [...baseKeys, 'reason'] : baseKeys)
    || review.assessmentMode !== 'transcript_only' || review.pronunciationAssessed !== false
    || review.methodicallyValidated !== false || review.masteryEligible !== false
    || review.scoringVersion !== SPEAKING_ESTIMATE_VERSION || review.warning !== SPEAKING_ESTIMATE_WARNING
    || typeof review.transcript !== 'string' || !review.transcript.trim() || review.transcript.length > 20000
    || !text(review.verdict, 600) || !Array.isArray(review.good) || review.good.length > 3
    || review.good.some((item) => !text(item, 400)) || !Array.isArray(review.fix) || review.fix.length > 12
    || review.fix.some((item) => !exactKeys(item, ['wrong', 'right', 'note'])
      || !text(item.wrong, 400, true) || !text(item.right, 500, true) || !text(item.note, 600)
      || (item.wrong && !review.transcript.includes(item.wrong))) || !Array.isArray(review.criteria)) return false;
  if (review.status === 'feedback_only') return review.reason === 'transcript_uncertain'
    && review.got === null && review.max === null && review.criteria.length === 0;
  const expected = criteriaFor(review.taskType);
  if (review.status !== 'estimated' || review.max !== ({ 2: 4, 3: 5, 4: 10 })[review.taskType]
    || !Number.isInteger(review.got) || review.got < 0 || review.got > review.max
    || review.criteria.length !== expected.length) return false;
  return review.criteria.every((criterion, index) => exactKeys(criterion, ['name', 'score', 'maxScore', 'explanation'])
    && criterion.name === expected[index][0] && criterion.maxScore === expected[index][1]
    && Number.isInteger(criterion.score) && criterion.score >= 0 && criterion.score <= criterion.maxScore
    && text(criterion.explanation, 2400))
    && review.criteria.reduce((sum, criterion) => sum + criterion.score, 0) === review.got
    && !(review.taskType === 4 && review.criteria[0].score === 0 && review.got !== 0);
}

export function isSpeakingTextEstimateScored(review) {
  return isSpeakingTextEstimateReview(review) && review.status === 'estimated';
}
