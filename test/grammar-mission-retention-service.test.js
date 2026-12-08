import assert from 'node:assert/strict';
import test from 'node:test';

import { createGrammarMissionRetentionService, grammarMissionDetailExpired,
  grammarMissionRecordedSupportKinds } from '../services/grammar-mission-retention.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('grammar retention starts immediately, drains bounded batches, and stops its timer', async () => {
  const instant = new Date('2026-10-01T08:00:00.000Z');
  const calls = [];
  const logs = [];
  const scheduled = [];
  const cleared = [];
  const timer = { unrefCalls: 0, unref() { this.unrefCalls += 1; } };
  const service = createGrammarMissionRetentionService({
    now: () => instant,
    batchSize: 2,
    maxBatches: 2,
    purgeExpiredDetails: async (input) => {
      calls.push(input);
      return { deletedDetails: calls.length <= 2 ? 2 : 0 };
    },
    logger: { info: (entry) => logs.push(entry), error: () => assert.fail('unexpected error') },
    setIntervalFn: (callback, intervalMs) => {
      scheduled.push({ callback, intervalMs });
      return timer;
    },
    clearIntervalFn: (value) => cleared.push(value),
  });

  service.start();
  service.start();
  await flush();
  assert.deepEqual(calls, [{ now: instant, limit: 2 }, { now: instant, limit: 2 }]);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].intervalMs, 60 * 60 * 1000);
  assert.equal(timer.unrefCalls, 1);
  assert.deepEqual(logs, [{
    timestamp: instant.toISOString(), level: 'info',
    type: 'grammar_mission_retention', deletedDetails: 4,
  }]);

  scheduled[0].callback();
  await flush();
  assert.equal(calls.length, 3);
  assert.equal(logs.length, 1, 'an empty pass stays quiet');
  service.stop();
  service.stop();
  assert.deepEqual(cleared, [timer]);
});

test('overlapping retention ticks share one purge and errors cannot log answer or token', async () => {
  const instant = new Date('2026-10-01T09:00:00.000Z');
  const errors = [];
  let release;
  let calls = 0;
  const service = createGrammarMissionRetentionService({
    now: () => instant,
    purgeExpiredDetails: async () => {
      calls += 1;
      await new Promise((resolve) => { release = resolve; });
      const error = new Error('rawAnswer=private-answer serverToken=private-token');
      error.code = 'PG_UNAVAILABLE';
      throw error;
    },
    logger: { info: () => assert.fail('unexpected success'), error: (entry) => errors.push(entry) },
  });

  const first = service.runOnce();
  const second = service.runOnce();
  assert.strictEqual(first, second);
  assert.equal(calls, 1);
  release();
  assert.equal(await first, null);
  assert.deepEqual(errors, [{
    timestamp: instant.toISOString(), level: 'error',
    type: 'grammar_mission_retention_failed', errorCode: 'PG_UNAVAILABLE',
  }]);
  assert.doesNotMatch(JSON.stringify(errors), /private-answer|private-token/u);
});

test('invalid purge counts fail closed with a bounded error', async () => {
  const errors = [];
  const service = createGrammarMissionRetentionService({
    batchSize: 2,
    purgeExpiredDetails: async () => ({ deletedDetails: 3 }),
    logger: { info: () => assert.fail('unexpected success'), error: (entry) => errors.push(entry) },
  });
  assert.equal(await service.runOnce(), null);
  assert.equal(errors[0].errorCode, 'INVALID_RETENTION_RESULT');
});

test('a failing clock on the scheduled startup pass is contained', async () => {
  const errors = [];
  const service = createGrammarMissionRetentionService({
    now: () => { throw new Error('rawAnswer=private-answer'); },
    purgeExpiredDetails: async () => assert.fail('purge must not run without a clock'),
    logger: { info: () => assert.fail('unexpected success'), error: (entry) => errors.push(entry) },
    setIntervalFn: () => ({ unref() {} }),
    clearIntervalFn: () => {},
  });
  service.start();
  await flush();
  service.stop();
  assert.deepEqual(errors, [{
    timestamp: null, level: 'error', type: 'grammar_mission_retention_failed',
    errorCode: 'RETENTION_FAILED',
  }]);
  assert.doesNotMatch(JSON.stringify(errors), /private-answer/u);
});

test('hostile uppercase error codes are not copied into logs', async () => {
  const errors = [];
  const service = createGrammarMissionRetentionService({
    purgeExpiredDetails: async () => {
      const error = new Error('rawAnswer=private-answer');
      error.code = 'PRIVATE_TOKEN_ABC';
      throw error;
    },
    logger: { info: () => assert.fail('unexpected success'), error: (entry) => errors.push(entry) },
  });
  assert.equal(await service.runOnce(), null);
  assert.equal(errors[0].errorCode, 'RETENTION_FAILED');
  assert.doesNotMatch(JSON.stringify(errors), /PRIVATE_TOKEN_ABC|private-answer/u);
});

test('ninety-day cutoff is exact and unknown local history is not recorded as no help', () => {
  const acceptedAt = Date.parse('2026-01-01T00:00:00.000Z');
  const cutoff = acceptedAt + 90 * 24 * 60 * 60 * 1_000;
  assert.equal(grammarMissionDetailExpired(acceptedAt, cutoff - 1), false);
  assert.equal(grammarMissionDetailExpired(acceptedAt, cutoff), true);
  assert.deepEqual(grammarMissionRecordedSupportKinds({ supportEvents: [
    { kind: 'rule' }, { kind: 'answer_reveal' },
  ] }), ['rule', 'answer_reveal']);
  assert.deepEqual(grammarMissionRecordedSupportKinds({ supportEvents: [] }), []);
  assert.equal(grammarMissionRecordedSupportKinds({
    supportEvents: [], unknownLocalHistory: true,
  }), null);
});

test('a full bounded pass schedules a further drain until backlog clears', async () => {
  const retries = [];
  const cleared = [];
  let count = 0;
  const service = createGrammarMissionRetentionService({
    batchSize: 1,
    maxBatches: 2,
    purgeExpiredDetails: async () => ({ deletedDetails: ++count <= 3 ? 1 : 0 }),
    setIntervalFn: () => ({ unref() {} }),
    clearIntervalFn: () => {},
    setTimeoutFn: (callback, intervalMs) => {
      const handle = { callback, intervalMs, unref() {} };
      retries.push(handle);
      return handle;
    },
    clearTimeoutFn: (handle) => cleared.push(handle),
  });
  service.start();
  await flush();
  assert.equal(count, 2);
  assert.equal(retries.length, 1);
  assert.equal(retries[0].intervalMs, 1_000);
  retries[0].callback();
  await flush();
  assert.equal(count, 4);
  assert.equal(retries.length, 1, 'a partial retry ends the drain');
  service.stop();
  assert.deepEqual(cleared, []);
});
