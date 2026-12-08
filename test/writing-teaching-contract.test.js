import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWritingPrompt, countWords, getWritingRules, parseAndValidateWritingReview,
  parseStoredWritingReview, prepareWritingEvaluation, writingAssignmentSchema,
} from '../ai/writing.js';
import { writingRevisionState } from '../public/writing-workflow.js';
import { assignmentFor, contentHash } from '../ai/task-bank.js';
import * as assignmentBuilder from '../scripts/build-quality-assignments.js';

const input = {
  taskType: 'writing_37',
  assignment: { from: 'Ben', stimulus: 'What do you cook? Who helps you? Where do you go?', questionsTopic: 'his dog' },
  answer: `Dear Ben,\n${Array.from({ length: 100 }, (_, i) => `word${i + 1}`).join(' ')}\nI don’t often cook soup. I often cook pasta.\nBest wishes,\nAnn`,
};
function reviewFor(context, errors = []) {
  const rules = getWritingRules(context.taskType);
  const words = countWords(context.answer, context);
  return {
    words, in_range: words >= rules.minWords * 0.9 && words <= Math.round(rules.maxWords * 1.1),
    overall_got: rules.overallMax, overall_max: rules.overallMax,
    verdict: 'Отличный ответ, максимум баллов.', sub: 'Всё выполнено, переходи к следующей работе.',
    criteria: rules.criteria.map(([name, max]) => ({ name, got: max, max })), errors,
  };
}
const error = (wrong = 'I often cook pasta.') => ({
  kind: 'err', title: 'Синтетическая проверка цитаты', wrong, right: '',
  note: 'Синтетическая проверка контракта, не языковая оценка предложения.',
  example: 'This is an independent example.',
});
const parse = (context, review) => parseAndValidateWritingReview(JSON.stringify(review), context);

test('new Writing review rejects a quote absent from the evaluated learner answer', () => {
  assert.throws(() => parse(input, reviewFor(input, [error('Yesterday I go to school.')])), /AI_RESPONSE_INVALID_EVIDENCE/u);
  assert.throws(() => parse(input, reviewFor(input, [error('I often cook soup.')])), /AI_RESPONSE_INVALID_EVIDENCE/u,
    'repeated words from separate clauses cannot be stitched into an invented quote');
});

test('Writing quotes tolerate layout whitespace and typographic apostrophes without invented words', () => {
  assert.doesNotThrow(() => parse(input, reviewFor(input, [error("I don't\n often\u00a0cook soup.")])));
  assert.doesNotThrow(() => parse(input, reviewFor(input, [error('')])), 'an omitted aspect has no learner quote');
});

test('Writing quote grounding excludes the answer tail beyond the official assessable fragment', () => {
  const long = { ...input, answer: `${Array.from({ length: 155 }, (_, i) => `word${i + 1}`).join(' ')}. An unseen tail sentence.` };
  assert.equal(prepareWritingEvaluation(long).scope.truncated, true);
  assert.equal(prepareWritingEvaluation(long).evaluatedAnswer.includes('unseen'), false);
  assert.throws(() => parse(long, reviewFor(long, [error('An unseen tail sentence.')])), /AI_RESPONSE_INVALID_EVIDENCE/u);
});

for (const [taskType, below, minimum] of [['writing_37', 89, 90], ['writing_38', 179, 180]]) {
  test(`${taskType} deterministic short-answer zero explains the blocking reason in Russian`, () => {
    const context = { taskType, assignment: taskType === 'writing_37' ? input.assignment : { topic: 'Project', rows: [{ label: 'A', percent: 40 }, { label: 'B', percent: 35 }, { label: 'C', percent: 25 }] }, answer: Array.from({ length: below }, (_, i) => `word${i + 1}`).join(' ') };
    const review = parse(context, reviewFor(context));
    assert.equal(review.overall_got, 0);
    assert.match(review.verdict, /объём|слов/iu);
    assert.doesNotMatch(`${review.verdict} ${review.sub}`, /максимум баллов|Всё выполнено/u);
    assert.equal(review.errors[0].kind, 'err');
    assert.match(review.errors[0].note, new RegExp(`${below}.*${minimum}`, 'u'));
    const boundary = { ...context, answer: Array.from({ length: minimum }, (_, i) => `word${i + 1}`).join(' ') };
    assert.equal(parse(boundary, reviewFor(boundary)).overall_got, getWritingRules(taskType).overallMax);
  });
}

test('Writing source-overlap zero replaces praise and makes the blocking reason Russian', () => {
  const copied = Array.from({ length: 70 }, (_, i) => `source${i + 1}`);
  const context = { taskType: 'writing_38', assignment: { topic: [...copied, ...Array.from({ length: 30 }, (_, i) => `unused${i + 1}`)].join(' '), rows: [{ label: 'A', percent: 40 }, { label: 'B', percent: 35 }, { label: 'C', percent: 25 }] }, answer: [...copied, ...Array.from({ length: 130 }, (_, i) => `original${i + 1}`)].join(' ') };
  const review = parse(context, reviewFor(context));
  assert.equal(review.overall_got, 0);
  assert.match(review.verdict, /совпаден|источник/iu);
  assert.match(review.errors[0].note, /70.*200.*30/u);
  assert.match(review.errors[0].title, /[А-Яа-я]/u);
  assert.doesNotMatch(review.verdict, /максимум баллов/u);
  assert.deepEqual(parse(context, review), review, 'replay cannot duplicate the deterministic feedback');
});

test('score-loss feedback wins the initial and resumed focus without changing archived order', () => {
  const warning = { ...error(''), kind: 'warn', title: 'Необязательное пожелание', example: '' };
  const correction = error();
  const candidate = reviewFor(input, [warning, correction]);
  const current = parse(input, candidate);
  assert.deepEqual(current.errors.map((item) => item.kind), ['err', 'warn']);
  const archived = parseStoredWritingReview(candidate, input, 'writing-v9');
  assert.deepEqual(archived.errors.map((item) => item.kind), ['warn', 'err']);
  const state = writingRevisionState({ attemptId: 1, taskId: 'test' }, { attemptId: 1, taskId: 'test', answer: input.answer, evaluation: { review: archived } }, input.answer);
  assert.equal(state.firstFeedback.kind, 'err');
  assert.deepEqual(archived.errors.map((item) => item.kind), ['warn', 'err']);
});

test('stored v9 feedback keeps its original contract, including formerly accepted ungrounded quotes', () => {
  const candidate = reviewFor(input, [error('Yesterday I go to school.')]);
  assert.deepEqual(parseStoredWritingReview(candidate, input, 'writing-v9'), candidate);
  const legacy = structuredClone(candidate);
  delete legacy.errors[0].example;
  const old = parseStoredWritingReview(legacy, input, 'writing-v8');
  assert.match(old.errors[0].example, /Архивный разбор/u);
});

test('Writing prompt names evidence, alternatives and the order of independent self-editing', () => {
  const prompt = buildWritingPrompt(input).user;
  assert.match(prompt, /дословн/iu);
  assert.match(prompt, /допустим.*(?:вариант|альтернатив)/iu);
  assert.match(prompt, /самостоятельн/iu);
  assert.match(prompt, /сначала.*err.*warn/iu);
});

test('task38 optional survey question survives the bank and reaches grading without changing legacy content', () => {
  const content = { topic: 'Preparation for final exams', rows: [['Regular study routine', 40], ['Parents’ support', 35], ['Practice', 25]] };
  const legacy = assignmentFor('writing_task_38', content);
  const originalHash = contentHash('writing_task_38', content);
  assert.equal(Object.hasOwn(legacy, 'surveyQuestion'), false);
  const question = 'What helped you the most in preparing for final exams?';
  const enriched = assignmentFor('writing_task_38', { ...content, surveyQuestion: question });
  assert.equal(enriched.surveyQuestion, question);
  assert.equal(contentHash('writing_task_38', content), originalHash);
  assert.notEqual(contentHash('writing_task_38', { ...content, surveyQuestion: question }), originalHash);
  assert.equal(writingAssignmentSchema.safeParse({ taskType: 'writing_38', assignment: enriched }).success, true);
  assert.equal(writingAssignmentSchema.safeParse({ taskType: 'writing_38', assignment: { ...legacy, surveyQuestion: '' } }).success, false);
  assert.equal(writingAssignmentSchema.safeParse({ taskType: 'writing_38', assignment: { ...legacy, surveyQuestion: 'x'.repeat(501) } }).success, false);
  const present = buildWritingPrompt({ taskType: 'writing_38', assignment: enriched, answer: 'An example answer about the survey.' }).user;
  assert.ok(present.includes(question));
  const absent = buildWritingPrompt({ taskType: 'writing_38', assignment: legacy, answer: 'An example answer about the survey.' }).user;
  assert.match(absent, /Вопрос опроса не указан/u);
  assert.match(absent, /не снижай балл.*непредоставленн/u);
});

test('survey extraction only uses one explicit published question and never infers it from a topic', () => {
  const extract = assignmentBuilder.extractTask38SurveyQuestion;
  assert.equal(typeof extract, 'function');
  const question = 'What helped you the most in preparing for final exams?';
  assert.equal(extract(`A project on exams. The survey question: ${question} 1. Choose one option`), question);
  assert.equal(extract('The opinion poll question: What is the most important thing for you\nin preparing for the New Year? Write 200–250 words.'), 'What is the most important thing for you in preparing for the New Year?');
  assert.equal(extract('A project about exam preparation. Regular study routine: 40%.'), null);
  assert.equal(extract('The survey question: What helped you'), null);
  assert.equal(extract(`The survey question: ${'x'.repeat(501)}?`), null);
  assert.equal(extract('The survey question: First? The survey question: Second?'), null);
});
