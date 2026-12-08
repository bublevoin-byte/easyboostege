import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVocabularyOutcome, buildVocabularyQueue, deriveVocabularyState, migrateVocabularyProgress,
} from '../public/vocabulary-domain.js';

const DAY = 86_400_000;
const START = Date.parse('2026-09-01T12:00:00Z');

test('repeating answers in one sitting never makes a word secure or pulls tomorrow into today', () => {
  let progress = migrateVocabularyProgress({ word: 'reliable' });
  const modes = ['receptive_meaning', 'russian_reveal', 'english_production',
    'contextual_production', 'listening'];
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const mode = modes[attempt % modes.length];
    progress = applyVocabularyOutcome(progress, {
      mode, outcome: mode === 'russian_reveal' ? 'knew' : 'correct',
      now: START, sessionId: 'same-session', contextId: 'reliable-new-context',
    });
  }
  assert.notEqual(deriveVocabularyState(progress), 'strong');
  const queue = buildVocabularyQueue([progress], { now: START, newWordBudget: 5 });
  assert.equal(queue.items.length, 0, 'tomorrow’s word must not be required again today');
});

test('secure status needs independent answers across sessions and a different context', () => {
  let progress = migrateVocabularyProgress({ word: 'reliable' });
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'correct', now: START, sessionId: 'first',
  });
  progress = applyVocabularyOutcome(progress, {
    mode: 'contextual_production', outcome: 'correct', now: START + 4 * DAY,
    sessionId: 'second', contextId: 'reliable-new-context',
  });
  assert.notEqual(deriveVocabularyState(progress), 'strong');
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'correct', now: START + 12 * DAY, sessionId: 'third',
  });
  assert.equal(deriveVocabularyState(progress), 'strong');
  assert.equal(progress.dimensions.spelling.checks.length, 2);
  assert.equal(progress.dimensions.context.checks.length, 1);
});

test('seeing the original example or using help cannot prove context use', () => {
  let progress = migrateVocabularyProgress({ word: 'reliable' });
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'correct', now: START, sessionId: 'first',
  });
  progress = applyVocabularyOutcome(progress, {
    mode: 'contextual_production', outcome: 'correct', now: START + 4 * DAY,
    sessionId: 'second',
  });
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'correct', now: START + 12 * DAY,
    sessionId: 'third', assisted: true,
  });
  assert.notEqual(deriveVocabularyState(progress), 'strong');
  assert.equal(progress.dimensions.context.checks?.length || 0, 0);
});

test('a later error holds secure status until an independent later check', () => {
  let progress = migrateVocabularyProgress({ word: 'reliable' });
  for (const [mode, days, sessionId, contextId] of [
    ['english_production', 0, 'first', null],
    ['contextual_production', 4, 'second', 'reliable-new-context'],
    ['english_production', 12, 'third', null],
  ]) {
    progress = applyVocabularyOutcome(progress, {
      mode, outcome: 'correct', now: START + days * DAY, sessionId, contextId,
    });
  }
  assert.equal(deriveVocabularyState(progress), 'strong');
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'incorrect', now: START + 13 * DAY,
    sessionId: 'mistake',
  });
  assert.notEqual(deriveVocabularyState(progress), 'strong');
  progress = applyVocabularyOutcome(progress, {
    mode: 'english_production', outcome: 'correct', now: START + 15 * DAY,
    sessionId: 'recheck',
  });
  assert.equal(deriveVocabularyState(progress), 'strong');
});
