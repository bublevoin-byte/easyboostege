import assert from 'node:assert/strict';
import test from 'node:test';

import { GRAMMAR_CATALOG, GRAMMAR_CATALOG_V4, createGrammarCatalog } from '../public/grammar-catalog.js';
import { GRAMMAR_CATALOG_CONTENT } from '../public/grammar-catalog-content.js';
import { EasyBoostGrammar as grammar } from '../public/modules/grammar.js';

const cases = [
  ['core.g.1.correction.5', "We're not waiting for anyone.", 'We is not waiting for anyone.'],
  ['core.g.4.transform.4', "We're meeting the guide at ten tomorrow.", "We won't meet the guide at ten tomorrow."],
  ['core.g.4.correction.6', "I promise I'll call you tonight.", "I promise I won't call you tonight."],
  ['core.g.13.correction.8', 'We had not eaten before the trip.', 'We have not eaten before the trip.'],
  ['core.g.6.correction.8', "If she had called, I wouldn't have answered her.", "If she had called, I wouldn't answer her."],
  ['core.g.3.transform.3', 'Yesterday I sent the parcel.', 'Yesterday I have sent the parcel.'],
  ['core.g.1.transform.4', 'Usually Kate goes to the gym.', 'Usually Kate go to the gym.'],
  ['core.g.8.correction.1', "You needn't pay; admission is free.", "You mustn't pay; admission is free."],
];

function item(catalog, id) {
  const [, , topic, kind, number] = id.split('.');
  const question = catalog.bank[topic][kind][Number(number) - 1];
  assert.equal(question.id, id);
  return question;
}

test('eight proved alternatives are accepted only in the new catalog, with contrastive errors rejected', () => {
  assert.equal(GRAMMAR_CATALOG.version, 'grammar-core-v5');
  assert.equal(GRAMMAR_CATALOG_V4.version, 'grammar-core-v4');
  for (const [id, accepted, rejected] of cases) {
    const current = item(GRAMMAR_CATALOG, id);
    const old = item(GRAMMAR_CATALOG_V4, id);
    assert.equal(current.revision, 5, id);
    assert.equal(old.revision, 3, id);
    assert.equal(grammar.checkPracticeAnswer(current, accepted).correct, true, `${id}: proved alternative`);
    assert.equal(grammar.checkPracticeAnswer(current, rejected).correct, false, `${id}: wrong contrast`);
    assert.equal(grammar.checkPracticeAnswer(old, accepted).correct, false, `${id}: old revision stays immutable`);
    for (const answer of old.ans) assert.equal(grammar.checkPracticeAnswer(current, answer).correct, true, id);
  }
});

test('text diagnostics distinguish an authored error, a possible typo, and an unknown answer', () => {
  const current = GRAMMAR_CATALOG.bank[1].f[0];
  const old = GRAMMAR_CATALOG_V4.bank[1].f[0];
  const typo = grammar.checkPracticeAnswer(current, 'watchse');
  const knownAgreement = grammar.checkPracticeAnswer(current, 'watch');
  const knownTime = grammar.checkPracticeAnswer(current, 'is watching');
  const unknown = grammar.checkPracticeAnswer(current, 'banana');
  assert.equal(typo.diagnosticStatus, 'possible_typo');
  assert.equal(typo.errorCode, null);
  assert.equal(knownAgreement.diagnosticStatus, 'known_error');
  assert.equal(knownAgreement.errorCode, 'agreement');
  assert.equal(knownTime.diagnosticStatus, 'known_error');
  assert.equal(knownTime.errorCode, 'confusion_pair');
  assert.equal(unknown.diagnosticStatus, 'unclassified');
  assert.equal(unknown.errorCode, null);
  assert.equal(grammar.checkPracticeAnswer(old, 'banana').errorCode, 'agreement',
    'an archived attempt retains its old assessment contract');
});

test('authored diagnostics cannot mark an accepted answer as a known error', () => {
  const source = structuredClone(GRAMMAR_CATALOG_CONTENT);
  source.bank[1].f[0].knownErrors[0].answer = 'watches';
  assert.throws(() => createGrammarCatalog(source), /INVALID_GRAMMAR_TEXT_DIAGNOSTICS/u);
  source.bank[1].f[0].knownErrors[0].answer = 'watch';
  source.bank[1].f[0].knownErrors[0].errorCode = 'invented';
  assert.throws(() => createGrammarCatalog(source), /INVALID_GRAMMAR_TEXT_DIAGNOSTICS/u);
});
