import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

import { createAiRoutes } from '../routes/ai.js';
import { writingHistoryQuery } from '../ai/writing-history.js';
import { writingProgressSummary } from '../storage/writing-progress.js';
import { createFileRepository } from '../storage/file-repository.js';
import { assertWritingHistoryContract } from './support/writing-history-contract.js';
import { compileOpenApiSchema } from './support/openapi-schema-evaluator.js';

function completedAttempt(id, overrides = {}) {
  return {
    id, username: 'owner-a', task_type: 'writing_37', source_task_ref: 'builtin:writing_37:history',
    assignment: { from: 'Emily', stimulus: 'How are you? Where do you live? What do you enjoy?', questionsTopic: 'her new flat' },
    answer: Array.from({ length: 110 }, (_, index) => `word${index}`).join(' '),
    evaluated_answer: Array.from({ length: 110 }, (_, index) => `word${index}`).join(' '),
    prompt_version: 'writing-v9', provider: 'test', model: 'private-model', status: 'completed',
    created_at: 1000 + id, evaluated_at: 2000 + id,
    idempotency_key: 'PRIVATE_KEY', request_fingerprint: 'PRIVATE_FINGERPRINT', response_snapshot: { hidden: 'PRIVATE_SNAPSHOT' },
    review: {
      words: 110, in_range: true, overall_got: 4, overall_max: 6, verdict: 'Разбор готов', sub: 'Учебный разбор',
      criteria: [
        { name: 'Решение коммуникативной задачи', got: 2, max: 2 },
        { name: 'Организация текста', got: 1, max: 2 },
        { name: 'Языковое оформление', got: 1, max: 2 },
      ], errors: [],
    },
    ...overrides,
  };
}

async function withHistoryApp({ attempts = [completedAttempt(1)], progressFailure = false } = {}, run) {
  const calls = { privateReads: 0, progressReads: 0, paidWork: 0 };
  const forbidden = () => { calls.paidWork += 1; throw new Error('HISTORY_MUST_NOT_DISPATCH'); };
  const app = express();
  app.use(createAiRoutes({
    authentication: { auth(req, res, next) {
      if (!req.get('x-test-owner')) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
      req.user = req.get('x-test-owner'); return next();
    } },
    access: {
      createOperationLimiter: () => forbidden, requireAiBudget: forbidden,
      requireActiveSubscription: forbidden, requirePrivacyConsent: () => forbidden,
    },
    db: {
      async getWritingAttempt(owner, id) {
        calls.privateReads += 1;
        return attempts.find((attempt) => attempt.username === owner && attempt.id === id) || null;
      },
      async getWritingCompletedAttempts(owner, { beforeId, limit }) {
        calls.privateReads += 1;
        return attempts.filter((attempt) => attempt.username === owner && attempt.status === 'completed'
          && (beforeId === null || attempt.id < beforeId)).sort((left, right) => right.id - left.id).slice(0, limit);
      },
      async getWritingProgressSummary(owner) {
        calls.progressReads += 1;
        if (progressFailure) throw new Error('TEST_PROGRESS_OFFLINE');
        return writingProgressSummary(attempts.filter((attempt) => attempt.username === owner));
      },
      claimWritingEvaluation: forbidden, finishWritingAttempt: forbidden,
      claimAiOperationSlot: forbidden, settleAiOperationSlot: forbidden,
    },
    providerClient: { askWithFallback: forbidden, askProvider: forbidden, aiProviders: forbidden },
  }).router);
  app.use((error, _req, res, _next) => res.status(500).json({ error: { code: error.message } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    await run({ calls, async get(suffix = '', headers = {}) {
      const requestHeaders = { 'x-test-owner': 'owner-a', 'x-easyboost-expected-owner': 'owner-a', ...headers };
      for (const key of Object.keys(requestHeaders)) if (requestHeaders[key] === null) delete requestHeaders[key];
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/ai/writing-attempts${suffix}`, {
        headers: requestHeaders,
      });
      return { status: response.status, headers: response.headers, body: await response.json() };
    } });
    assert.equal(calls.paidWork, 0, 'all history reads must avoid provider, quota, access and evaluation mutations');
  } finally { await new Promise((resolve) => server.close(resolve)); }
}

test('Writing history query is bounded and rejects ambiguous cursor syntax', () => {
  assert.deepEqual(writingHistoryQuery({}), { beforeId: null, limit: 20 });
  assert.deepEqual(writingHistoryQuery({ beforeId: '31', limit: '50' }), { beforeId: 31, limit: 50 });
  for (const query of [{ limit: '0' }, { limit: '51' }, { limit: ['1', '2'] }, { beforeId: '1e3' }, { beforeId: '9007199254740992' }, { beforeId: '-1' }, { beforeId: '01' }, { owner: 'someone' }]) {
    assert.equal(writingHistoryQuery(query), null);
  }
});

test('Writing history authenticates and binds the captured owner before private reads', async () => {
  await withHistoryApp({}, async ({ get, calls }) => {
    assert.equal((await get('', { 'x-test-owner': '' })).status, 401);
    assert.equal((await get('', { 'x-easyboost-expected-owner': null })).status, 428);
    assert.equal((await get('', { 'x-easyboost-expected-owner': '' })).status, 409);
    assert.equal((await get('', { 'x-easyboost-expected-owner': 'owner-b' })).body.error.code, 'OWNER_CHANGED');
    assert.equal(calls.privateReads, 0);
    const result = await get('');
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('x-easyboost-response-owner'), 'owner-a');
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
  });
});

test('Writing history pages completed owner works and excludes private source fields', async () => {
  const attempts = [completedAttempt(1), completedAttempt(2), completedAttempt(3), completedAttempt(4, { username: 'owner-b' }), completedAttempt(5, { status: 'pending' })];
  await withHistoryApp({ attempts }, async ({ get }) => {
    const first = await get('?limit=2');
    assert.equal(first.body.contractVersion, 'writing-attempt-history-v1');
    assert.deepEqual(first.body.items.map((item) => item.attemptId), [3, 2]);
    assert.equal(first.body.nextBeforeId, 2);
    assert.deepEqual(first.body.items[0].summary, { got: 4, max: 6, words: 110, verdict: 'Разбор готов' });
    assert.deepEqual(Object.keys(first.body.items[0]).sort(), ['attemptId', 'createdAt', 'evaluatedAt', 'reviewAvailable', 'summary', 'taskId', 'taskType']);
    const next = await get('?limit=2&beforeId=2');
    assert.deepEqual(next.body.items.map((item) => item.attemptId), [1]);
    assert.equal(next.body.nextBeforeId, null);
    assert.doesNotMatch(JSON.stringify(first.body), /PRIVATE_|private-model|word0|username/u);
  });
});

test('Writing detail returns original text and canonical evaluation without altering archived rows', async () => {
  const attempt = completedAttempt(1, { prompt_version: 'writing-v8' });
  attempt.review.errors = [{ kind: 'err', title: 'Языковое оформление', wrong: 'three book', right: 'three books', note: 'После three нужна форма множественного числа.' }];
  const before = structuredClone(attempt);
  await withHistoryApp({ attempts: [attempt] }, async ({ get }) => {
    const result = await get('/1');
    assert.equal(result.status, 200);
    assert.equal(result.body.contractVersion, 'writing-attempt-detail-v1');
    assert.equal(result.body.answer, attempt.answer);
    assert.equal(result.body.evaluatedAnswer, attempt.evaluated_answer);
    assert.deepEqual(result.body.assignment, attempt.assignment);
    assert.equal(result.body.evaluation.contractVersion, 'writing-evaluation-response-v1');
    assert.equal(result.body.evaluation.writingProgress.confirmedAttempt.attemptId, 1);
    assert.equal(result.body.evaluation.review.overall_got, 4);
    assert.match(result.body.evaluation.review.errors[0].example, /Архивный разбор/u);
    assert.deepEqual(Object.keys(result.body).sort(), ['answer', 'assignment', 'attemptId', 'contractVersion', 'createdAt', 'evaluatedAnswer', 'evaluatedAt', 'evaluation', 'taskId', 'taskType']);
    assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE_|private-model|username|prompt_version/u);
    assert.deepEqual(attempt, before);
  });
});

test('Writing archive corruption stays listed and fails closed only on detail', async () => {
  for (const overrides of [{ prompt_version: 'writing-v99' }, { review: { injected: 'PRIVATE_PAYLOAD' } }]) {
    await withHistoryApp({ attempts: [completedAttempt(1, overrides)] }, async ({ get }) => {
      const list = await get();
      assert.equal(list.status, 200);
      assert.equal(list.body.items[0].reviewAvailable, false);
      assert.equal(list.body.items[0].summary, null);
      const detail = await get('/1');
      assert.equal(detail.status, 503);
      assert.equal(detail.body.error.code, 'WRITING_REPLAY_CONTRACT_UNAVAILABLE');
    });
  }
});

test('Writing history availability matches detail prerequisites for incomplete archival rows', async () => {
  const incomplete = [
    { source_task_ref: null }, { source_task_ref: '' }, { source_task_ref: '   ' },
    { source_task_ref: 'x'.repeat(121) }, { source_task_ref: '<not-a-task>' },
    { assignment: null }, { assignment: { from: 'Emily' } },
    { answer: null }, { answer: 'x'.repeat(20_001) },
    { evaluated_answer: null }, { evaluated_answer: 42 }, { evaluated_answer: 'x'.repeat(20_001) },
  ];
  for (const overrides of incomplete) {
    const attempt = completedAttempt(1, overrides);
    const before = structuredClone(attempt);
    await withHistoryApp({ attempts: [attempt] }, async ({ get, calls }) => {
      const history = await get();
      assert.equal(history.status, 200);
      assert.equal(history.body.items.length, 1, 'unreadable completed works stay in history');
      assert.equal(history.body.items[0].reviewAvailable, false, JSON.stringify(overrides));
      assert.equal(history.body.items[0].summary, null);
      const detail = await get('/1');
      assert.equal(detail.status, 503);
      assert.equal(detail.body.error.code, 'WRITING_REPLAY_CONTRACT_UNAVAILABLE');
      assert.equal(calls.progressReads, 0, 'an unreadable archive fails before requesting an authoritative summary');
      assert.deepEqual(attempt, before, 'read availability never repairs or overwrites canonical evidence');
    });
  }
});

test('unavailable legacy source identities preserve pagination while known tasks stay readable', async () => {
  const attempts = [completedAttempt(1), completedAttempt(2, { source_task_ref: null }), completedAttempt(3)];
  await withHistoryApp({ attempts }, async ({ get }) => {
    const first = await get('?limit=2');
    assert.deepEqual(first.body.items.map((item) => [item.attemptId, item.reviewAvailable]), [[3, true], [2, false]]);
    assert.equal(first.body.items[1].taskId, null);
    assert.equal(first.body.nextBeforeId, 2);
    const next = await get('?limit=2&beforeId=2');
    assert.deepEqual(next.body.items.map((item) => item.attemptId), [1]);
    assert.equal((await get('/1')).status, 200);
    assert.equal((await get('/3')).status, 200);
    assert.equal((await get('/2')).body.error.code, 'WRITING_REPLAY_CONTRACT_UNAVAILABLE');
  });
});

test('Writing detail rejects invalid ids and conceals missing, foreign and unfinished works', async () => {
  await withHistoryApp({ attempts: [completedAttempt(2, { username: 'owner-b' }), completedAttempt(3, { status: 'pending' })] }, async ({ get, calls }) => {
    for (const suffix of ['/0', '/-1', '/1e3', '/9007199254740992', '/abc']) {
      assert.equal((await get(suffix)).body.error.code, 'WRITING_ATTEMPT_ID_INVALID');
    }
    for (const suffix of ['?limit=51', '?limit=1&limit=2', '?beforeId=-1']) assert.equal((await get(suffix)).status, 400);
    assert.equal(calls.privateReads, 0);
    for (const suffix of ['/1', '/2', '/3']) {
      const result = await get(suffix);
      assert.equal(result.status, 404);
      assert.equal(result.body.error.code, 'WRITING_ATTEMPT_NOT_FOUND');
    }
  });
});

test('Writing detail reports a progress outage without rerunning the evaluation', async () => {
  await withHistoryApp({ progressFailure: true }, async ({ get }) => {
    const detail = await get('/1');
    assert.equal(detail.status, 503);
    assert.equal(detail.body.error.code, 'WRITING_PROGRESS_UNAVAILABLE');
    assert.equal((await get()).status, 200);
  });
});

test('Writing history and detail responses satisfy their published OpenAPI schemas', async () => {
  const specification = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  const historySchema = compileOpenApiSchema(specification, 'WritingAttemptHistory');
  const detailSchema = compileOpenApiSchema(specification, 'WritingAttemptDetail');
  await withHistoryApp({}, async ({ get }) => {
    const history = await get();
    const detail = await get('/1');
    assert.equal(historySchema(history.body), true, JSON.stringify(historySchema.errors));
    assert.equal(detailSchema(detail.body), true, JSON.stringify(detailSchema.errors));
  });
});

test('File Writing history preserves originals and owner-isolated cursor pagination', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'writing-history-'));
  const repository = createFileRepository(path.join(directory, 'data.json'));
  try {
    const owner = await repository.createTelegramUser(76_100_001, 'History owner');
    const otherOwner = await repository.createTelegramUser(76_100_002, 'History other');
    await assertWritingHistoryContract(assert, repository, owner, otherOwner);
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
