import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVocabularyOutcome,
  migrateVocabularyProgress,
} from '../public/vocabulary-domain.js';
import {
  wordProgressPersistenceCandidate,
  wordProgressStorageDto,
} from '../storage/word-progress-dto.js';
import { isWordProgressDominated } from '../shared/word-progress-order.js';

const now = Date.parse('2026-09-15T10:00:00.000Z');

function practicePair() {
  const older = applyVocabularyOutcome({ word: 'achieve', stage: 3 }, {
    mode: 'english_production', outcome: 'correct', now,
  });
  const newer = applyVocabularyOutcome(older, {
    mode: 'english_production', outcome: 'incorrect', now: now + 1_000,
  });
  return { older, newer };
}

test('delayed absolute replay cannot erase a newer failed attempt or restore its old score and schedule', () => {
  const { older, newer } = practicePair();
  const stored = wordProgressStorageDto(newer, now + 2_000);
  assert.ok(older.stage > newer.stage);
  assert.ok(older.dimensions.spelling.score > newer.dimensions.spelling.score);
  assert.equal(newer.dueAt, now + 1_000 + 86_400_000);
  assert.notEqual(older.dueAt, newer.dueAt);
  assert.deepEqual(wordProgressPersistenceCandidate(stored, older), newer);
  assert.deepEqual(wordProgressPersistenceCandidate(stored, older), newer);
});

test('new evidence and exact repeated payloads retain absolute-upsert idempotency', () => {
  const { older, newer } = practicePair();
  assert.deepEqual(wordProgressPersistenceCandidate(older, newer), newer);
  assert.deepEqual(wordProgressPersistenceCandidate(newer, newer), newer);
  assert.deepEqual(wordProgressPersistenceCandidate(null, newer), newer);
});

test('legacy absolute updates still change SRS fields while preserving independent evidence', () => {
  const { newer } = practicePair();
  const legacy = { word: 'to achieve', stage: 4, errorCount: 0, reviewCount: 1, dueAt: now };
  for (const input of [legacy, { ...migrateVocabularyProgress(legacy), legacyInput: true }]) {
    assert.deepEqual(wordProgressPersistenceCandidate(newer, input), {
      ...newer, stage: 4, errorCount: 0, reviewCount: 1, dueAt: now,
    });
  }
});

test('timestamp-only changes do not order records with equal counters', () => {
  const { older } = practicePair();
  const current = structuredClone(older);
  current.dimensions.spelling.lastPracticedAt += 1_000;
  current.dimensions.spelling.score = 90;
  assert.deepEqual(wordProgressPersistenceCandidate(current, older), older);
});

test('mixed practice evidence remains incomparable even with fewer total reviews', () => {
  const { older, newer } = practicePair();
  const pending = applyVocabularyOutcome(older, {
    mode: 'listening', outcome: 'correct', now: now + 500,
  });
  pending.reviewCount = older.reviewCount;
  assert.deepEqual(wordProgressPersistenceCandidate(newer, pending), pending);
});

test('newer timestamps on a lower-count record prevent assuming it is a stale replay', () => {
  const { older, newer } = practicePair();
  older.dimensions.spelling.lastPracticedAt = now + 2_000;
  assert.deepEqual(wordProgressPersistenceCandidate(newer, older), older);
});

test('dominance accounts for each review, error and dimension evidence counter', () => {
  const current = migrateVocabularyProgress({ word: 'achieve' });
  const paths = [['reviewCount'], ['errorCount']];
  for (const name of Object.keys(current.dimensions)) {
    current.dimensions[name] = {
      score: 50, attempts: 2, independentSuccesses: 1, evidence: 'objective', lastPracticedAt: now,
    };
    paths.push(['dimensions', name, 'attempts'], ['dimensions', name, 'independentSuccesses']);
  }
  for (const path of paths) {
    const advanced = structuredClone(current);
    const parent = path.slice(0, -1).reduce((record, field) => record[field], advanced);
    parent[path.at(-1)] += 1;
    assert.equal(isWordProgressDominated(current, advanced), true, path.join('.'));
    assert.equal(isWordProgressDominated(advanced, current), false, path.join('.'));
  }
});

test('every dimension timestamp gates dominance and null precedes the Unix epoch', () => {
  const older = migrateVocabularyProgress({ word: 'achieve' });
  const newer = { ...structuredClone(older), reviewCount: 1 };
  for (const name of Object.keys(older.dimensions)) {
    const timestamped = structuredClone(older);
    timestamped.dimensions[name].lastPracticedAt = 0;
    assert.equal(isWordProgressDominated(timestamped, newer), false, name);
    const practiced = structuredClone(newer);
    practiced.dimensions[name].lastPracticedAt = 0;
    assert.equal(isWordProgressDominated(older, practiced), true, name);
  }
});

test('dominance requires the same canonical word and usable version-1 evidence', () => {
  const { older, newer } = practicePair();
  const inputs = [
    null,
    { ...older, word: 'another' },
    { ...older, masteryVersion: 0 },
    { ...older, reviewCount: Number.NaN },
    { ...older, dimensions: {} },
    {
      ...older,
      dimensions: { ...older.dimensions, spelling: { ...older.dimensions.spelling, lastPracticedAt: -1 } },
    },
  ];
  for (const invalid of inputs) {
    assert.equal(isWordProgressDominated(invalid, newer), false);
    assert.equal(isWordProgressDominated(older, invalid), false);
  }
});
