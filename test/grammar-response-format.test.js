import assert from 'node:assert/strict';
import test from 'node:test';

import * as grammarCatalog from '../public/grammar-catalog.js';
import { EasyBoostGrammar } from '../public/modules/grammar.js';
import { grammarInputExampleParts, grammarInputPresentation } from '../public/grammar-response-format.js';

const { GRAMMAR_CATALOG, getGrammarCatalogRuntime } = grammarCatalog;

const questions = [
  {
    topicId: 1, id: 'core.g.1.f.8', answer: 'Are your cousins waiting outside right now?',
    oldAnswer: 'are your cousins waiting',
  },
  {
    topicId: 2, id: 'core.g.2.f.8', answer: 'Did Maya call you after the lesson yesterday?',
    oldAnswer: 'did Maya call',
  },
  {
    topicId: 3, id: 'core.g.3.f.8', answer: 'Have you ever tried snowboarding?',
    oldAnswer: 'have you ever tried',
  },
];

test('three real two-blank exercises become explicit whole-question inputs', () => {
  assert.equal(GRAMMAR_CATALOG.version, 'grammar-core-v5');
  assert.equal(GRAMMAR_CATALOG.revision, 5);
  for (const { topicId, id, answer, oldAnswer } of questions) {
    const question = GRAMMAR_CATALOG.bank[topicId].f[7];
    assert.equal(question.id, id);
    assert.equal(question.answerFormat, 'sentence');
    assert.equal(question.revision, 4);
    assert.equal((question.s.match(/_____/gu) || []).length, 0, `${id}: no hidden second gap`);
    assert.equal(question.ans[0], answer);
    assert.equal(EasyBoostGrammar.checkPracticeAnswer(question, answer).correct, true);
    assert.equal(EasyBoostGrammar.checkPracticeAnswer(question, oldAnswer).correct, false,
      `${id}: a fragment is no longer mistaken for a complete answer`);
    const presentation = grammarInputPresentation(question);
    assert.equal(presentation.kind, 'sentence');
    assert.match(presentation.instruction, /весь вопрос/iu);
    const example = grammarInputExampleParts(question, answer);
    assert.equal(example.before + example.answer + example.after, answer);
  }
});

test('existing version-three runners still resolve their exact original questions', () => {
  const { GRAMMAR_CATALOG_V3 } = grammarCatalog;
  assert.ok(GRAMMAR_CATALOG_V3, 'the old catalog remains addressable by its version');
  assert.equal(GRAMMAR_CATALOG_V3.version, 'grammar-core-v3');
  assert.equal(GRAMMAR_CATALOG_V3.revision, 3);
  const oldRuntime = getGrammarCatalogRuntime('grammar-core-v3', 3);
  assert.ok(oldRuntime);
  for (const { topicId, id, oldAnswer, answer } of questions) {
    const question = oldRuntime.getItem(id)?.item;
    assert.equal(question, GRAMMAR_CATALOG_V3.bank[topicId].f[7]);
    assert.equal((question.s.match(/_____/gu) || []).length, 2);
    assert.deepEqual(question.ans, [oldAnswer]);
    assert.equal(question.revision, 3);
    const presentation = grammarInputPresentation(question);
    assert.equal(presentation.kind, 'legacy-phrase');
    assert.equal((presentation.displayPrompt.match(/_____/gu) || []).length, 1);
    assert.match(presentation.instruction, /включая/iu);
    const example = grammarInputExampleParts(question, oldAnswer);
    assert.equal((example.before + example.answer + example.after).includes('_____'), false);
    assert.equal(example.before + example.answer + example.after, answer,
      `${id}: the historical answer still renders a complete capitalized question`);
  }
});

test('every current active input declares a structurally unambiguous response', () => {
  let sentenceCount = 0;
  for (const bank of Object.values(GRAMMAR_CATALOG.bank)) {
    for (const question of bank.f) {
      const gaps = (question.s.match(/_____/gu) || []).length;
      if (question.answerFormat === 'sentence') {
        sentenceCount += 1;
        assert.equal(gaps, 0, question.id);
      } else {
        assert.equal(gaps, 1, question.id);
      }
    }
  }
  assert.equal(sentenceCount, 3);
});
