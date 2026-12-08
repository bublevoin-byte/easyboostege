/* UI choices keep the existing goal DTO. A selected year never fabricates an exam day. */
export const TARGET_SCORE_PRESETS = Object.freeze([80, 85, 90, 95]);

export function planningDateYear(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(String(value || ''));
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() + 1 === month && parsed.getUTCDate() === day ? year : null;
}

export function planningYearOptions({ date = '', selectedYear = null, now = new Date() } = {}) {
  const instant = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(instant.getTime())) throw new Error('Invalid reference time');
  const current = instant.getFullYear();
  const years = new Set([current, current + 1, current + 2]);
  const saved = planningDateYear(date);
  if (saved) years.add(saved);
  if (Number.isInteger(Number(selectedYear)) && Number(selectedYear) >= 1000 && Number(selectedYear) <= 9999) years.add(Number(selectedYear));
  return [...years].sort((first, second) => first - second);
}

export function planningDateForYear(date, selectedYear) {
  const year = Number(selectedYear);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return { date: String(date || ''), min: '', max: '' };
  return {
    date: planningDateYear(date) === year ? date : '',
    min: `${year}-01-01`, max: `${year}-12-31`,
  };
}

export function targetScorePreset(value) {
  const score = Number(value);
  if (!TARGET_SCORE_PRESETS.includes(score)) throw new Error('Unknown target score preset');
  return score;
}

export function learningGoalPayload({ targetScore, examDate, weeklyMinutes, examYear = '' }) {
  const year = planningDateYear(examDate);
  const score = Number(targetScore), minutes = Number(weeklyMinutes);
  if (!year || (examYear !== '' && examYear !== 'other' && year !== Number(examYear))) {
    throw new Error('Укажи дату для плана в выбранном году. Год сам по себе не задаёт дату.');
  }
  if (targetScore == null || String(targetScore).trim() === '' || !Number.isInteger(score) || score < 0 || score > 100
    || !Number.isInteger(minutes) || minutes < 30 || minutes > 2520 || minutes % 5 !== 0) {
    throw new Error('Проверь целевой балл и доступное время в неделю.');
  }
  // Future-date validation remains on the existing API, including its calendar/UTC policy.
  return { targetExam: 'ege_english', targetScore: score, examDate, weeklyMinutes: minutes };
}

export function weeklyTimeLabel(value) {
  const minutes = Number(value);
  if (!Number.isInteger(minutes) || minutes < 30 || minutes > 2520 || minutes % 5 !== 0) return '';
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  const time = [hours ? `${hours} ч` : '', remainder ? `${remainder} мин` : ''].filter(Boolean).join(' ');
  return `${minutes} мин в неделю (${time})`;
}

/* No supported calibrated exam-score model exists in this DTO. More evidence does not calibrate
 * its rule-based arithmetic, so ranges/confidence/required time are never promoted to a promise. */
export function presentLearningGoalForecast({ forecast = {}, goal = null, profile = null } = {}) {
  const source = forecast && typeof forecast === 'object' ? forecast : {};
  if (source.status === 'exam_date_expired') return {
    status: 'date_expired',
    lead: 'Дата цели уже наступила. Выбери будущую дату для плана.',
    detail: 'Недельный фокус обновится после изменения даты.',
    disclaimer: 'Выбранная цель сохранена. Официальную дату экзамена уточни по расписанию.',
    showAllocation: false, choices: [{ type: 'update_exam_date' }], showScoreNumbers: false,
  };
  const target = Number(goal?.targetScore);
  const targetLabel = goal && goal.targetScore != null && Number.isInteger(target) && target >= 0 && target <= 100
    ? `Цель: ${target}+ баллов. ` : '';
  const time = weeklyTimeLabel(goal?.weeklyMinutes ?? source.availableWeeklyMinutes);
  const hasIndependentWork = Number(profile?.independentEvidenceCount) > 0;
  return {
    status: Array.isArray(source.assumptionCodes) && source.assumptionCodes.includes('rule_based_not_calibrated')
      ? 'uncalibrated' : 'unsupported_forecast_metadata',
    lead: `${targetLabel}Прогноз ЕГЭ пока не подтверждён.`,
    detail: `${time ? `Доступное время: ${time}. ` : ''}${hasIndependentWork
      ? 'Распределение времени ниже пока предварительное; приоритеты уточняются по самостоятельным ответам.'
      : 'Распределение времени ниже пока предварительное — уточним его по новым самостоятельным ответам.'}`,
    disclaimer: 'Учебные приоритеты помогают выбрать занятие. Этот расчёт не подтверждает будущий балл ЕГЭ или время, необходимое для его достижения.',
    showAllocation: true, choices: [], showScoreNumbers: false,
  };
}
