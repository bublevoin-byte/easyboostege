import assert from 'node:assert/strict';
import test from 'node:test';

import { EasyBoostGrammar } from '../public/modules/grammar.js';
import * as domain from '../public/grammar-mission-domain.js';
import { grade, normalizeGrammarMissionText } from '../public/grammar-mission-grading.js';

test('Grammar exposes its mission contracts through the real lazy ES entrypoint', async () => {
  const runtime = await EasyBoostGrammar.loadMissionRuntime();

  assert.ok(Object.isFrozen(EasyBoostGrammar));
  assert.ok(Object.isFrozen(runtime));
  assert.equal(runtime.GRAMMAR_MISSION_SCHEMA_VERSION, domain.GRAMMAR_MISSION_SCHEMA_VERSION);
  assert.equal(runtime.grammarMissionQuestionInstanceId, domain.grammarMissionQuestionInstanceId);
  assert.equal(runtime.grammarMissionQuestionInstanceId('mission-1', 'guided', 0), 'mission-1:guided:0');
  assert.equal(runtime.grammarMissionSupportIsSubstantive('rule'), true);
  assert.equal(runtime.grammarMissionSupportIsSubstantive('format_help'), false);
  assert.equal(runtime.grade, grade);
  assert.equal(runtime.normalizeGrammarMissionText, normalizeGrammarMissionText);
  assert.equal(await EasyBoostGrammar.loadMissionRuntime(), runtime);
});
