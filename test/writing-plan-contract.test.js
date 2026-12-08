import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { assignmentFor, contentHash, readBuiltinTasks } from '../ai/task-bank.js';
import { buildWritingPrompt, getWritingRules, prepareWritingEvaluation, writingAssignmentSchema, writingRequestSchema } from '../ai/writing.js';
import { egeWritingPublishedSourceOverlap } from '../shared/ege-writing-text.js';
import { extractTask38Plan, readPage } from '../scripts/build-quality-assignments.js';
import { buildWritingSpeakingCapsule } from '../voice-tutor/capsule.js';

const shared = ['make an opening statement on the subject of the project;', 'select and report 2–3 facts;',
  'make 1–2 comparisons where relevant and give your comments;'];
const cases = [
  { id: 'w38-fipi-2024-8781', manual: 'fipi-pch-2024.txt', page: 124, plan: [...shared,
    'outline a problem that can arise with organizing a New Year party and suggest a way of solving it;',
    'conclude by giving and explaining your opinion on the importance of preparing for New Year celebrations well in advance.'] },
  { id: 'w38-fipi-2026-3896', manual: 'fipi-pch-2026.txt', page: 141, plan: [...shared,
    'outline a problem that can arise with preparing for final exams and suggest a way of solving it;',
    'conclude by giving and explaining your opinion on how to prepare for final exams.'] },
];
const content = { topic: 'Exam preparation', rows: [['A', 40], ['B', 30], ['C', 20], ['D', 10]] };
const student = Array.from({ length: 200 }, (_, i) => `word${i + 1}`).join(' ');

test('task38 preserves both original five-point plans through the bank and prompt', () => {
  for (const { plan } of cases) {
    const resolved = assignmentFor('writing_task_38', { ...content, plan });
    assert.deepEqual(resolved.plan, plan);
    assert.notEqual(resolved.plan, plan);
    const input = { taskType: 'writing_38', assignment: resolved, answer: student };
    assert.ok(writingAssignmentSchema.safeParse(input).success);
    const prompt = buildWritingPrompt(input).user;
    for (const point of plan) assert.ok(prompt.includes(point));
    assert.match(prompt, /Аспекты 4 и 5.*точной теме/u);
    assert.doesNotMatch(prompt, /Точный исходный план не предоставлен/u);
  }
});

test('old task38 hashes and absent plan are preserved; new content has a different hash', () => {
  for (const task of readBuiltinTasks().filter((item) => item.operation === 'writing_task_38')) {
    assert.equal(Object.hasOwn(task.content, 'plan'), false, 'legacy builtin must not be rewritten');
    const previousShape = { topic: task.content.topic,
      ...(task.content.surveyQuestion ? { surveyQuestion: task.content.surveyQuestion } : {}), rows: task.content.rows };
    const previousHash = crypto.createHash('sha256').update(JSON.stringify({ operation: task.operation, content: previousShape })).digest('hex');
    assert.equal(task.contentHash, previousHash);
  }
  const assignment = assignmentFor('writing_task_38', content);
  assert.equal(Object.hasOwn(assignment, 'plan'), false);
  assert.notEqual(contentHash('writing_task_38', content), contentHash('writing_task_38', { ...content, plan: cases[0].plan }));
  assert.match(buildWritingPrompt({ taskType: 'writing_38', assignment, answer: student }).user,
    /Точный исходный план не предоставлен.*не снижай балл/u);
});

test('malformed plans fail instead of silently becoming a generic plan; clients cannot supply one', () => {
  for (const plan of [null, [], cases[0].plan.slice(0, 4), [...cases[0].plan, 'extra'],
    ['', ...cases[0].plan.slice(1)], [42, ...cases[0].plan.slice(1)], ['x'.repeat(501), ...cases[0].plan.slice(1)]]) {
    assert.throws(() => assignmentFor('writing_task_38', { ...content, plan }), /TASK_CONTENT_INVALID/u);
    assert.equal(writingAssignmentSchema.safeParse({ taskType: 'writing_38', assignment: {
      ...assignmentFor('writing_task_38', content), plan,
    } }).success, false);
  }
  const payload = { taskType: 'writing_38', taskId: '42', answer: student };
  assert.ok(writingRequestSchema.safeParse(payload).success);
  for (const key of ['plan', 'assignment', 'fullInstructions']) {
    assert.equal(writingRequestSchema.safeParse({ ...payload, [key]: cases[0].plan }).success, false);
  }
});

test('preserving the plan does not change pinned word-count or published-source coverage', () => {
  const base = { taskType: 'writing_38', assignment: assignmentFor('writing_task_38', content),
    answer: `${cases[0].plan.join(' ')} ${student}` };
  const enriched = { ...base, assignment: { ...base.assignment, plan: cases[0].plan } };
  assert.deepEqual(prepareWritingEvaluation(enriched), prepareWritingEvaluation(base));
  assert.deepEqual(egeWritingPublishedSourceOverlap(base.answer, enriched.assignment),
    egeWritingPublishedSourceOverlap(base.answer, base.assignment));
});

test('source-plan extraction is opt-in and rejects missing, duplicate, incomplete and oversized plans', () => {
  const source = `Use the following plan:\n${cases[0].plan.map((point) => `– ${point}`).join('\n')}`;
  assert.deepEqual(extractTask38Plan(source), cases[0].plan);
  assert.deepEqual(extractTask38Plan(source.replace('suggest a way', 'suggest\n\na way')), cases[0].plan);
  for (const invalid of ['', 'A project on exams.', `${source}\n${source}`,
    source.replace(`– ${cases[0].plan[4]}`, ''), `${source}\n– an extra requirement;`,
    source.replace(cases[0].plan[0], 'make an opening statement ' + 'x'.repeat(501) + ';')]) {
    assert.equal(extractTask38Plan(invalid), null);
  }
});

for (const item of cases) {
  let manual;
  try { manual = await fs.readFile(new URL(`../quality/sources/${item.manual}`, import.meta.url), 'utf8'); }
  catch { /* Source files are optional in a clean clone; no source is invented. */ }
  test(`${item.id}: extract exact plan from the source page, preserving its final requirement`,
    { skip: !manual && 'local FIPI source is absent' }, () => {
      assert.deepEqual(extractTask38Plan(readPage(manual, item.page)), item.plan);
    });
}

test('both authored plans reach Asya intact within its existing 2500-character assignment limit', async () => {
  const stubs = JSON.parse(await fs.readFile(new URL('../quality/writing-fipi-stubs.json', import.meta.url), 'utf8'));
  for (const item of cases) {
    const original = stubs.find((entry) => entry.id === item.id);
    const assignment = { ...original.assignmentData, plan: item.plan };
    const rules = getWritingRules('writing_38');
    const attempt = { id: 901, status: 'completed', task_type: 'writing_38', assignment,
      answer: student, evaluated_answer: student, prompt_version: 'writing-v9',
      review: { words: 200, in_range: true, overall_got: 0, overall_max: 14,
        verdict: 'Синтетическая проверка передачи условия.', sub: 'Проверь план.',
        criteria: rules.criteria.map(([name, max]) => ({ name, max, got: 0 })), errors: [] } };
    const capsule = buildWritingSpeakingCapsule({ source: 'writing', attempt, expectedRevision: 1, criterionIndex: 0 });
    for (const point of item.plan) assert.ok(capsule.item.prompt.includes(point));
    assert.ok(JSON.stringify(assignment).length < 2500);
    const oversized = { ...attempt, assignment: { ...assignment, plan: Array(5).fill('x'.repeat(500)) } };
    assert.throws(() => buildWritingSpeakingCapsule({ source: 'writing', attempt: oversized, expectedRevision: 1, criterionIndex: 0 }),
      (error) => error.code === 'VOICE_TUTOR_CAPSULE_TOO_LARGE');
  }
});

test('the actual EGE task renderer displays an escaped optional question and all five points', async () => {
  const source = await fs.readFile(new URL('../public/screens/ege-mock.js', import.meta.url), 'utf8');
  const taskFunction = source.slice(source.indexOf('function taskFields('), source.indexOf('\nfunction writingCriteriaMarkup('));
  const context = vm.createContext({ countEgeWritingWords: () => 0, sanitizeEgeWritingText: (value) => value,
    AUTOMATIC_ASSESSMENT_WARNING: 'Test only', escapeHtml: (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') });
  vm.runInContext(taskFunction, context);
  const presentation = { kind: 'writing_report', ...assignmentFor('writing_task_38', content),
    surveyQuestion: 'What helped <most> & why?', plan: cases[0].plan };
  const markup = context.taskFields({ presentation }, '');
  assert.match(markup, /What helped &lt;most&gt; &amp; why\?/u);
  for (const point of cases[0].plan) assert.ok(markup.includes(point));
  assert.equal((markup.match(/<li>/gu) || []).length, 5);
  assert.doesNotMatch(markup, /Опишите 2–3 факта/u);
  assert.match(context.taskFields({ presentation: { ...presentation, plan: [] } }, ''), /Не удалось открыть полный план/u);
});

test('the shell builtin mapping preserves valid plans without depending on a loaded lazy Writing screen', async () => {
  const source = await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const mapping = source.slice(source.indexOf('function applyTaskBank('), source.indexOf('\nfunction loadTaskBank('));
  const context = vm.createContext({ W37: [], W38: [] });
  vm.runInContext(mapping, context);
  context.applyTaskBank({ writing_task_38: [{ id: 'old', ...content }, { id: 'new', ...content, plan: cases[0].plan },
    { id: 'invalid', ...content, plan: [] }] });
  assert.equal(context.W38.length, 2);
  assert.equal(Object.hasOwn(context.W38[0], 'plan'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(context.W38[1].plan)), cases[0].plan);
});
