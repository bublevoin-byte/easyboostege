import assert from 'node:assert/strict';
import test from 'node:test';
import { createGrammarMissionPlanSync } from '../services/grammar-mission-plan-sync.js';

test('plan worker settles success and terminal conflict while retaining transient work safely', async () => {
  const settled = [];
  const logged = [];
  const entries = ['applied', 'conflict', 'retry'].map((kind) => ({
    username: 'learner', missionId: `mission-${kind}`,
    intent: { receiptId: `receipt-${kind}` },
  }));
  const worker = createGrammarMissionPlanSync({
    listPending: async (limit) => { assert.equal(limit, 25); return entries; },
    settle: async (...args) => { settled.push(args); },
    reconcile: async (_owner, intent) => {
      if (intent.receiptId === 'receipt-conflict') throw new Error('ADAPTIVE_SESSION_REVISION_CONFLICT');
      if (intent.receiptId === 'receipt-retry') throw new Error('SQL secret: private answer');
    },
    logger: { error: (entry) => logged.push(entry) },
  });
  await worker.runOnce();
  assert.deepEqual(settled.map((row) => row.at(-1)), ['applied', 'conflict']);
  assert.deepEqual(logged, [{ type: 'grammar_plan_reconcile_pending',
    receiptId: 'receipt-retry', code: 'RECONCILE_FAILED' }]);
});

test('plan worker starts immediately, skips overlapping ticks and stops its timer', async () => {
  let tick;
  let timer;
  let released;
  const gate = new Promise((resolve) => { released = resolve; });
  let scans = 0;
  const worker = createGrammarMissionPlanSync({
    listPending: async (limit) => { assert.equal(limit, 25); scans += 1; await gate; return []; },
    settle: async () => {}, reconcile: async () => {},
    setIntervalFn: (callback, delay) => {
      assert.equal(delay, 30_000);
      tick = callback;
      timer = { unref() {} };
      return timer;
    },
    clearIntervalFn: (value) => { assert.equal(value, timer); timer = null; },
  });
  worker.start();
  worker.start();
  await Promise.resolve();
  tick();
  assert.equal(scans, 1);
  released();
  await new Promise((resolve) => setTimeout(resolve, 0));
  worker.stop();
  assert.equal(timer, null);
});
