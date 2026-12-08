import { SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_CLIENT } from '../public/speaking-estimate-contract.js';

// Inspect trusted result objects, not learner text. Old clients must not coerce an
// unfamiliar result into an exam score or a failed exercise, including after rollback.
export function containsSpeakingEstimate(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (value.scoringVersion === SPEAKING_ESTIMATE_VERSION
      || (value.preliminary?.assessmentMode === 'transcript_only')) return true;
  return Object.values(value).some(item => containsSpeakingEstimate(item, seen));
}

export function sendSpeakingAwareResult(req, res, result, status = 200) {
  if (containsSpeakingEstimate(result)
      && req.get('X-EasyBoost-Speaking-Feedback') !== SPEAKING_ESTIMATE_CLIENT) {
    return res.status(428).json({ error: {
      code: 'SPEAKING_CLIENT_UPDATE_REQUIRED',
      message: 'Результат сохранён. Обнови приложение, чтобы увидеть предварительный балл и разбор.',
      requestId: req.requestId,
    } });
  }
  return res.status(status).json(result);
}
