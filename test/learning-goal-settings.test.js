import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

import {
  learningGoalPayload, planningDateForYear, planningDateYear, planningYearOptions,
  presentLearningGoalForecast, targetScorePreset, weeklyTimeLabel,
} from '../public/learning-goal-settings.js';
import { adaptiveGoalSchema, isFutureExamDate } from '../validation/adaptive-learning.js';

const now = new Date('2026-10-07T12:00:00.000Z');
const goal = { targetScore: 90, examDate: '2028-05-20', weeklyMinutes: 300 };

test('year choices include the current horizon and restore an existing different year without inventing a date', () => {
  assert.deepEqual(planningYearOptions({ now }), [2026, 2027, 2028]);
  assert.deepEqual(planningYearOptions({ now, date: '2031-04-12' }), [2026, 2027, 2028, 2031]);
  assert.deepEqual(planningDateForYear('', 2028), { date: '', min: '2028-01-01', max: '2028-12-31' });
  assert.deepEqual(planningDateForYear('2027-05-20', 2028), { date: '', min: '2028-01-01', max: '2028-12-31' });
  assert.equal(planningDateForYear('2028-05-20', 2028).date, '2028-05-20');
  assert.equal(planningDateYear('2028-02-29'), 2028);
  assert.equal(planningDateYear('2027-02-29'), null);
  assert.equal(planningDateYear('2028-02-30'), null);
  assert.equal(planningDateYear('2028'), null);
});

test('target presets retain exact chosen targets and manual values in the existing strict goal DTO', () => {
  for (const score of [80, 85, 90, 95]) {
    const payload = learningGoalPayload({ ...goal, targetScore: targetScorePreset(score), examYear: '2028' });
    assert.equal(payload.targetScore, score);
    assert.deepEqual(Object.keys(payload), ['targetExam', 'targetScore', 'examDate', 'weeklyMinutes']);
    assert.equal(adaptiveGoalSchema.safeParse(payload).success, true);
  }
  assert.equal(learningGoalPayload({ ...goal, targetScore: 93, examYear: '2028' }).targetScore, 93);
  assert.throws(() => targetScorePreset(93), /Unknown/u);
  assert.throws(() => learningGoalPayload({ ...goal, targetScore: '', examYear: '2028' }));
});

test('a year alone, malformed date or year/date mismatch cannot be submitted as a goal', () => {
  assert.throws(() => learningGoalPayload({ ...goal, examDate: '', examYear: '2028' }), /дату для плана/u);
  assert.throws(() => learningGoalPayload({ ...goal, examDate: '2028-02-30', examYear: '2028' }));
  assert.throws(() => learningGoalPayload({ ...goal, examDate: '2027-05-20', examYear: '2028' }));
  assert.equal(learningGoalPayload({ ...goal, examYear: 'other' }).examDate, goal.examDate);
  const past = learningGoalPayload({ ...goal, examDate: '2026-10-06', examYear: '2026' });
  assert.equal(isFutureExamDate(past.examDate, now), false, 'existing API policy still rejects past dates');
  assert.equal(isFutureExamDate('2026-10-07', now), false);
  assert.equal(isFutureExamDate(goal.examDate, now), true);
});

test('weekly time displays the chosen budget in hours and minutes, without estimating required study time', () => {
  assert.equal(weeklyTimeLabel(300), '300 мин в неделю (5 ч)');
  assert.equal(weeklyTimeLabel(125), '125 мин в неделю (2 ч 5 мин)');
  assert.equal(weeklyTimeLabel(30), '30 мин в неделю (30 мин)');
  assert.equal(weeklyTimeLabel(''), '');
  assert.equal(weeklyTimeLabel(31), '');
});

test('independent evidence and high confidence never calibrate the score/time formula', () => {
  const forecast = {
    status: 'active', lowScore: 71, highScore: 99, currentEstimatedScore: 68,
    confidence: 98, requiredWeeklyMinutes: 1235, assumptionCodes: ['rule_based_not_calibrated'],
    choices: [{ type: 'adjust_target_score', targetScore: 71 }, { type: 'increase_weekly_time', weeklyMinutes: 1235 }],
  };
  for (const profile of [{ independentEvidenceCount: 0 }, { independentEvidenceCount: 1000 }]) {
    const display = presentLearningGoalForecast({ forecast, goal, profile });
    assert.equal(display.status, 'uncalibrated');
    assert.equal(display.showScoreNumbers, false);
    assert.equal(display.showAllocation, true);
    assert.deepEqual(display.choices, []);
    assert.match(display.lead, /Цель: 90\+ баллов/u);
    assert.match(display.detail, /300 мин в неделю/u);
    assert.doesNotMatch(JSON.stringify(display), /71|99|68|98%|1235/u);
  }
  for (const metadata of [undefined, null, [], ['unknown_model']]) {
    const display = presentLearningGoalForecast({ forecast: { ...forecast, assumptionCodes: metadata }, goal });
    assert.equal(display.status, 'unsupported_forecast_metadata');
    assert.equal(display.showScoreNumbers, false);
    assert.deepEqual(display.choices, []);
  }
  assert.equal(presentLearningGoalForecast({ forecast: null }).showScoreNumbers, false);
});

function fakeNode() {
  return {
    textContent: '', children: [], hidden: true,
    replaceChildren(...nodes) { this.children = nodes; },
    appendChild(node) { this.children.push(node); return node; },
  };
}

test('the actual renderer withholds guessed ranges and goal reductions while keeping the weekly focus visible', async () => {
  const source = await fs.readFile(new URL('../public/screens/progress.js', import.meta.url), 'utf8');
  const start = source.indexOf('function drawAdaptiveForecast(');
  const end = source.indexOf('\nfunction adaptiveDiagnosticDue', start);
  assert.ok(start >= 0 && end > start);
  const nodes = new Map([
    'adaptive_forecast', 'adaptive_forecast_range', 'adaptive_forecast_confidence',
    'adaptive_weekly_allocation', 'adaptive_plan_choices', 'adaptive_forecast_disclaimer',
  ].map((id) => [id, fakeNode()]));
  const context = {
    document: { getElementById: (id) => nodes.get(id), createElement: () => fakeNode() },
    text: (_, value) => Object.assign(fakeNode(), { textContent: value }),
    presentLearningGoalForecast, adaptiveModuleLabel: (id) => id, adaptiveReasonLabels: { due_review: 'пора повторить' },
    plan: { forecast: { status: 'active', assumptionCodes: ['rule_based_not_calibrated'],
      lowScore: 71, highScore: 99, confidence: 98, requiredWeeklyMinutes: 1235,
      choices: [{ type: 'adjust_target_score', targetScore: 71 }] },
    allocation: { modules: [{ id: 'writing', percentage: 40, reasonCodes: ['due_review'] }] } },
    profile: { independentEvidenceCount: 1000 }, goal,
  };
  vm.runInNewContext(`${source.slice(start, end)}\ndrawAdaptiveForecast(plan,profile,goal);`, context);
  assert.equal(nodes.get('adaptive_forecast').hidden, false);
  assert.equal(nodes.get('adaptive_weekly_allocation').children.length, 1);
  assert.equal(nodes.get('adaptive_plan_choices').hidden, true);
  assert.equal(nodes.get('adaptive_plan_choices').children.length, 0);
  const copy = [...nodes.values()].map((node) => node.textContent).join(' ');
  assert.match(copy, /Цель: 90\+ баллов/u);
  assert.doesNotMatch(copy, /71|99|98%|1235|Уверенность прогноза/u);
  context.plan.forecast.status = 'exam_date_expired';
  vm.runInNewContext(`${source.slice(start, end)}\ndrawAdaptiveForecast(plan,profile,goal);`, context);
  assert.equal(nodes.get('adaptive_weekly_allocation').children.length, 0);
  assert.match(nodes.get('adaptive_forecast_range').textContent, /Дата цели уже наступила/u);
  assert.equal(nodes.get('adaptive_plan_choices').hidden, false);
});

test('new controls retain accessibility, access blocking and owner reset without adding fields to goal storage', async () => {
  const [markup, source, profile] = await Promise.all([
    fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/screens/progress.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../public/screens/profile.js', import.meta.url), 'utf8'),
  ]);
  assert.match(markup, /<label for="adaptive_exam_year">Год ЕГЭ<\/label>/u);
  assert.match(markup, /id="adaptive_exam_date"[^>]*type="date" required/u);
  assert.match(markup, /Выбор года не подставляет день экзамена/u);
  for (const value of [80, 85, 90, 95]) assert.match(markup, new RegExp(`data-goal-score="${value}" aria-pressed=`, 'u'));
  assert.match(source, /form\.querySelectorAll\('input,select,button'\)/u);
  assert.match(source, /'adaptive_exam_date','adaptive_exam_year','adaptive_weekly_minutes'/u);
  assert.match(source, /refreshLearningGoalControls\(\{showPreferences:false\}\)/u);
  assert.match(source, /event\.target\.id!=='adaptive_exam_year'/u, 'select input must not restore the previous date year before its change handler');
  assert.match(profile, /Дата цели · /u);
  assert.doesNotMatch(profile, /'Экзамен · '/u);
});
