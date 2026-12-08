import { SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_WARNING } from '../../public/speaking-estimate-contract.js';

// Deliberately synthetic public results for persistence and learning-boundary tests.
export function speakingEstimateReviewFixture(taskType, {
  uncertain = false, transcript = 'A complete contract transcript.',
} = {}) {
  const rows = taskType === 2
    ? Array.from({ length: 4 }, (_, index) => [`Вопрос ${index + 1}`, 1])
    : taskType === 3 ? Array.from({ length: 5 }, (_, index) => [`Ответ ${index + 1}`, 1])
      : [['Решение коммуникативной задачи', 4], ['Организация', 3], ['Языковое оформление', 3]];
  const criteria = uncertain ? [] : rows.map(([name, maxScore], index) => ({
    name, score: index === rows.length - 1 ? maxScore - 1 : maxScore, maxScore,
    explanation: index === rows.length - 1 ? 'Последний пункт раскрыт не полностью.' : 'Пункт раскрыт.',
  }));
  return {
    taskType, status: uncertain ? 'feedback_only' : 'estimated', assessmentMode: 'transcript_only',
    pronunciationAssessed: false, methodicallyValidated: false, masteryEligible: false,
    scoringVersion: SPEAKING_ESTIMATE_VERSION, transcript,
    verdict: uncertain ? 'Сверьте сомнительный фрагмент с записью.' : 'Уточните последний пункт.',
    good: ['Ответ относится к теме.'], fix: [], warning: SPEAKING_ESTIMATE_WARNING,
    got: uncertain ? null : criteria.reduce((sum, criterion) => sum + criterion.score, 0),
    max: uncertain ? null : ({ 2: 4, 3: 5, 4: 10 })[taskType], criteria,
    ...(uncertain ? { reason: 'transcript_uncertain' } : {}),
  };
}
