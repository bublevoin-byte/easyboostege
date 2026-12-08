import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readWritingComparison, toggleWritingComparison, writingComparisonRows } from '../public/writing-comparison.js';

const [sport, leisure] = JSON.parse(readFileSync(new URL('../public/task-bank.json', import.meta.url), 'utf8')).writing_task_38;
const sportOrdinary = { taskId: sport.id, draftKey: 'd38_0', ordinaryDraftKey: 'd38_0' };
const sportRestored = { ...sportOrdinary, draftKey: 'd38_12345678' };
const leisureOrdinary = { taskId: leisure.id, draftKey: 'd38_1', ordinaryDraftKey: 'd38_1' };

test('writing comparison keeps the selected bank values with the owner snapshot, topic and exact draft', () => {
  const learnerA = {};
  const learnerB = {};
  const sportRows = writingComparisonRows(sport);
  const leisureRows = writingComparisonRows(leisure);
  assert.equal(sport.id, 'builtin:writing_38:teen-sport');
  assert.deepEqual(sportRows.slice(0, 2).map(row => row.value), [45, 25]);
  toggleWritingComparison(learnerA, sportOrdinary, sportRows, 0);
  const chosen = toggleWritingComparison(learnerA, sportOrdinary, sportRows, 1);
  assert.equal(Math.abs(chosen[0].value - chosen[1].value), 20);
  assert.deepEqual(readWritingComparison(learnerA, leisureOrdinary, leisureRows), []);
  assert.deepEqual(readWritingComparison(learnerA, sportRestored, sportRows), []);
  assert.deepEqual(readWritingComparison(learnerB, sportOrdinary, sportRows), []);

  toggleWritingComparison(learnerA, sportRestored, sportRows, 2);
  const restored = toggleWritingComparison(learnerA, sportRestored, sportRows, 3);
  assert.deepEqual(restored.map(row => row.value), [18, 12]);
  assert.equal(Math.abs(restored[0].value - restored[1].value), 6);
  toggleWritingComparison(learnerA, leisureOrdinary, leisureRows, 0);
  const saved = JSON.parse(JSON.stringify(learnerA));
  assert.deepEqual(readWritingComparison(saved, sportOrdinary, [...sportRows].reverse()), chosen);
  assert.deepEqual(readWritingComparison(saved, sportRestored, sportRows), restored);
  assert.deepEqual(readWritingComparison(saved, leisureOrdinary, leisureRows), [leisureRows[0]]);
  const changedRows = writingComparisonRows({ ...sport, rows: [[sport.rows[0][0], 44], ...sport.rows.slice(1)] });
  assert.deepEqual(readWritingComparison(saved, sportOrdinary, changedRows), [], 'a changed source cannot reuse an obsolete pair');
});

test('writing comparison keeps at most two distinct values and accepts legacy drafts without comparison metadata', () => {
  const state = { drafts: { d38_0: 'Student draft' } };
  const rows = writingComparisonRows(sport);
  assert.deepEqual(readWritingComparison(state, sportOrdinary, rows), []);
  for (const index of [0, 1, 2]) toggleWritingComparison(state, sportOrdinary, rows, index);
  assert.deepEqual(readWritingComparison(state, sportOrdinary, rows), [rows[1], rows[2]]);
  toggleWritingComparison(state, sportOrdinary, rows, 1);
  assert.deepEqual(readWritingComparison(state, sportOrdinary, rows), [rows[2]]);
  assert.equal(toggleWritingComparison(state, sportOrdinary, rows, 99), null);
  assert.equal(toggleWritingComparison(state, { ...sportOrdinary, draftKey: 'd37_0' }, rows, 0), null);
  assert.equal(state.drafts.d38_0, 'Student draft');
  assert.deepEqual(writingComparisonRows({ ...sport, rows: [['Invalid', 101], ['B', 25]] }), []);
});

test('legacy topic-level pairs belong to the ordinary draft only and convert on its first edit', () => {
  const rows = writingComparisonRows(sport);
  const saved = { writingComparisons: [{ taskId: sport.id, keys: [rows[0].key, rows[1].key] }] };
  assert.deepEqual(readWritingComparison(saved, sportOrdinary, rows), rows.slice(0, 2));
  assert.deepEqual(readWritingComparison(saved, sportRestored, rows), []);
  toggleWritingComparison(saved, sportRestored, rows, 2);
  toggleWritingComparison(saved, sportRestored, rows, 3);
  assert.deepEqual(readWritingComparison(saved, sportOrdinary, rows), rows.slice(0, 2));

  toggleWritingComparison(saved, sportOrdinary, rows, 0);
  assert.deepEqual(saved.writingComparisons.find(row => row.draftKey === 'd38_0'), {
    taskId: sport.id, draftKey: 'd38_0', keys: [rows[1].key],
  });
  assert.ok(saved.writingComparisons.every(row => row.draftKey));
  toggleWritingComparison(saved, sportOrdinary, rows, 1);
  assert.deepEqual(readWritingComparison(saved, sportOrdinary, rows), []);
  assert.deepEqual(readWritingComparison(saved, sportRestored, rows), rows.slice(2));
});
