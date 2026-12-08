import assert from 'node:assert/strict';
import test from 'node:test';
import { RELEASED_WRITING_PROMPT_VERSION, WRITING_PROMPT_VERSION, buildWritingPrompt, writingReviewSchema, parseAndValidateWritingReview, parseStoredWritingReview } from '../ai/writing.js';

const input = {
  taskType: 'writing_37',
  assignment: { from: 'Ben', stimulus: 'How do you help at home? What is your favourite room? Where would you like to live?', questionsTopic: 'his pet' },
  answer: `Dear Ben,\n${Array.from({ length: 100 }, (_, index) => `word${index + 1}`).join(' ')}\nBest wishes,\nAnn`,
};
const review = {
  words: 105, in_range: true, overall_got: 6, overall_max: 6,
  verdict: 'Синтетическая проверка совместимости', sub: 'Не экспертная оценка текста.',
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 2, max: 2 },
    { name: 'Организация текста', got: 2, max: 2 },
    { name: 'Языковое оформление', got: 2, max: 2 },
  ], errors: [],
};

test('v12 has distinct provenance while stored v10/v11 retain their score and grading contract', () => {
  assert.equal(WRITING_PROMPT_VERSION, 'writing-v12');
  const original = structuredClone(review);
  assert.deepEqual(parseStoredWritingReview(review, input, 'writing-v10'), parseAndValidateWritingReview(JSON.stringify(review), input));
  assert.deepEqual(parseStoredWritingReview(review, input, 'writing-v11'), parseAndValidateWritingReview(JSON.stringify(review), input));
  assert.deepEqual(review, original);
  const invented = { ...review, errors: [{ kind: 'err', title: 'Fixture', wrong: 'A sentence that is not present.', right: '', note: 'Fixture.', example: 'Another example.' }] };
  assert.throws(() => parseStoredWritingReview(invented, input, 'writing-v10'), /AI_RESPONSE_INVALID_EVIDENCE/u);
  assert.doesNotThrow(() => parseStoredWritingReview(invented, input, 'writing-v9'));
  assert.throws(() => parseAndValidateWritingReview(JSON.stringify(invented), input, {
    promptVersion: RELEASED_WRITING_PROMPT_VERSION,
  }), /AI_RESPONSE_INVALID_EVIDENCE/u);
});

test('the prompt does not allow empty examples for score-loss feedback rejected by the schema', () => {
  const prompt = buildWritingPrompt(input).user;
  assert.doesNotMatch(prompt, /Для замечания без исправления example может быть пустой строкой/u);
  assert.match(prompt, /Для каждого kind: "err" пример example обязателен, даже если поле right пустое/u);
  assert.match(prompt, /Только у kind: "warn" с пустым right поле example может быть пустой строкой/u);
  for (const kind of ['err', 'warn']) {
    for (const right of ['', 'Write back soon.']) {
      const item = { kind, right, wrong: '', title: 'Fixture', note: 'Fixture teaching rule.', example: '' };
      assert.equal(writingReviewSchema.safeParse({ ...review, errors: [item] }).success,
        kind === 'warn' && !right, `${kind}/${right || 'no correction'}`);
      assert.equal(writingReviewSchema.safeParse({ ...review, errors: [{ ...item, example: 'I hope to hear from you soon.' }] }).success, true);
    }
  }
});
