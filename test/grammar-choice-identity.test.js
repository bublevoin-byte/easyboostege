import assert from 'node:assert/strict';
import test from 'node:test';

import { GRAMMAR_CATALOG, grammarCatalogCoverage } from '../public/grammar-catalog.js';
import { EasyBoostGrammar as grammar } from '../public/modules/grammar.js';

test('choice identity survives every display permutation without changing verdict or diagnosis', () => {
  const question = GRAMMAR_CATALOG.bank[2].c[0];
  assert.equal(question.optionIds.length, question.o.length);
  assert.equal(new Set(question.optionIds).size, question.o.length);
  assert.equal(Object.keys(question).includes('optionIds'), false,
    'derived option IDs must not alter the immutable catalog fingerprint');
  const correctId = question.optionIds[question.a];
  const wrongIndex = (question.a + 1) % question.o.length;
  const wrongId = question.optionIds[wrongIndex];
  for (let seed = 0; seed < 100; seed += 1) {
    const order = grammar.choiceOptionOrder(question, `session-${seed}`);
    assert.deepEqual([...order].sort(), [...question.optionIds].sort());
    assert.deepEqual(grammar.choiceOptionOrder(question, `session-${seed}`), order);
    const accepted = grammar.checkPracticeAnswer(question, { optionId: correctId });
    const rejected = grammar.checkPracticeAnswer(question, { optionId: wrongId });
    assert.equal(accepted.correct, true);
    assert.equal(rejected.correct, false);
    assert.equal(rejected.diagnosticId, question.diagnostics[wrongIndex]?.id || null);
    assert.equal(rejected.errorCode, question.diagnostics[wrongIndex]?.errorCode || question.errorSkill);
  }
  assert.equal(grammar.checkPracticeAnswer(question, { optionId: `${question.id}:foreign` }).correct, false);
  assert.equal(grammar.checkPracticeAnswer(question, question.a).correct, true,
    'archived numeric answers remain readable');
  assert.equal(grammarCatalogCoverage(GRAMMAR_CATALOG).contentFingerprint, 'fnv1a32:5e6f0cc8');
});

test('new sessions vary the correct display position for four predictable topics', () => {
  for (const topicId of [2, 5, 16, 17]) {
    const question = GRAMMAR_CATALOG.bank[topicId].c[0];
    const correctId = question.optionIds[question.a];
    const positions = new Set(Array.from({ length: 100 }, (_, seed) =>
      grammar.choiceOptionOrder(question, `session-${seed}`).indexOf(correctId)));
    assert.ok(positions.size > 1, `topic ${topicId} is not locked to one correct position`);
  }
});
