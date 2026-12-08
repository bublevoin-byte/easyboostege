import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import express from 'express';

import { createAiRoutes } from '../routes/ai.js';

const owner = 'writing-recovery-owner';
const payload = {
  taskType: 'writing_37', taskId: 'builtin:writing_37:recovery',
  answer: Array.from({ length: 110 }, (_, index) => `word${index}`).join(' '),
};
const review = {
  words: 110, in_range: true, overall_got: 4, overall_max: 6,
  verdict: 'Готово', sub: 'Сохранённый разбор',
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 2, max: 2 },
    { name: 'Организация текста', got: 1, max: 2 },
    { name: 'Языковое оформление', got: 1, max: 2 },
  ],
  errors: [],
};

function savedAttempt(overrides = {}) {
  return {
    id: 91, username: owner, task_type: payload.taskType, source_task_ref: payload.taskId,
    assignment: {
      from: 'Emily', stimulus: 'How are you? What do you study? What do you enjoy?',
      questionsTopic: 'her new flat',
    },
    answer: payload.answer, evaluated_answer: payload.answer, prompt_version: 'writing-v9',
    request_fingerprint: crypto.createHash('sha256').update(JSON.stringify({
      contractVersion: 'writing-evaluation-v1', taskType: payload.taskType,
      taskId: '7', answer: payload.answer,
    })).digest('hex'),
    idempotency_key: crypto.randomUUID(), status: 'completed', review,
    provider: 'saved-provider', created_at: Date.now() - 60_000, evaluated_at: Date.now(),
    ...overrides,
  };
}

async function withRecoveryApp({ attempt = savedAttempt(), authenticated = true, lookupFailure = false } = {}, run) {
  const calls = { lookup: 0, task: 0, creation: 0, settlement: 0, meter: 0,
    subscription: 0, consent: 0, budget: 0, limiter: 0, provider: 0, recovery: 0 };
  const before = structuredClone(attempt);
  const unexpectedMutation = (name) => async () => {
    calls[name] += 1;
    throw new Error(`Unexpected Writing mutation: ${name}`);
  };
  const denyAccess = (name) => (_req, res) => {
    calls[name] += 1;
    return res.status(403).json({ error: { code: 'UNEXPECTED_STATUS_ACCESS_GATE' } });
  };
  const app = express();
  app.use(express.json());
  app.use(createAiRoutes({
    authentication: {
      auth(req, res, next) {
        if (!authenticated) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
        req.user = owner;
        return next();
      },
    },
    access: {
      privacyPolicyVersion: 'writing-recovery-test-v1',
      createOperationLimiter: () => denyAccess('limiter'),
      requireActiveSubscription: denyAccess('subscription'),
      requirePrivacyConsent: () => denyAccess('consent'),
      requireAiBudget: denyAccess('budget'),
      hasAiBudget: async () => { calls.budget += 1; return false; },
    },
    db: {
      async getBankTask() { calls.task += 1; return null; },
      async getBankTaskByExternalId() {
        calls.task += 1;
        return { id: 7, externalId: payload.taskId, operation: 'writing_task_37', content: {
          from: 'Emily', stim: 'How are you? What do you study? What do you enjoy?', ask: 'her new flat',
        } };
      },
      async getWritingEvaluationClaim(username, key) {
        calls.lookup += 1;
        if (lookupFailure) throw new Error('Writing lookup unavailable');
        return attempt?.username === username && attempt.idempotency_key === key
          ? structuredClone(attempt) : null;
      },
      async getWritingProgressSummary() {
        return { version: 'writing-progress-v1', attemptCount: 1, average: 67, works: [{
          attemptId: 91, t: 37, taskId: payload.taskId, g: 4, m: 6, n: 110,
          ts: Number(attempt.evaluated_at),
        }] };
      },
      claimWritingEvaluation: unexpectedMutation('creation'),
      finishWritingAttempt: unexpectedMutation('settlement'),
      markWritingEvaluationAmbiguous: unexpectedMutation('settlement'),
      claimAiOperationSlot: unexpectedMutation('meter'),
      settleAiOperationSlot: unexpectedMutation('meter'),
      logAiRequest: unexpectedMutation('meter'),
    },
    providerClient: {
      limitsFor: () => ({ requestsPerHour: 5 }), aiProviders: () => [],
      askWithFallback: unexpectedMutation('provider'),
      parseWithOneRepair: unexpectedMutation('provider'),
      recoverByIdempotencyKey: unexpectedMutation('recovery'),
    },
  }).router);
  app.use((_error, _req, res, _next) => res.status(503).json({ error: { code: 'LOOKUP_UNAVAILABLE' } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  async function request(method, key, headers = {}) {
    const requestHeaders = {
      'x-easyboost-expected-owner': owner,
      ...(key == null ? {} : { 'idempotency-key': key }),
      ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
      ...headers,
    };
    for (const [name, value] of Object.entries(requestHeaders)) {
      if (value == null) delete requestHeaders[name];
    }
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/ai/${
      method === 'GET' ? 'writing-evaluation-status' : 'evaluate-writing'
    }`, {
      method,
      headers: requestHeaders,
      ...(method === 'POST' ? { body: JSON.stringify(payload) } : {}),
    });
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch (_) { body = null; }
    return { status: response.status, body, headers: response.headers };
  }
  try {
    await run({ attempt, calls, request });
    assert.deepEqual(attempt, before, 'observing or replaying never changes the saved attempt');
    for (const name of ['creation', 'settlement', 'meter', 'subscription', 'consent',
      'budget', 'limiter', 'provider', 'recovery']) {
      assert.equal(calls[name], 0, `status/replay never enters ${name}`);
    }
  } finally { await new Promise((resolve) => server.close(resolve)); }
}

test('Writing GET status returns a saved result despite an earlier ambiguity marker, without task resolution', async () => {
  await withRecoveryApp({ attempt: savedAttempt({ provider_result_ambiguous_at: Date.now() - 30_000 }) },
    async ({ attempt, calls, request }) => {
      const result = await request('GET', attempt.idempotency_key.toUpperCase());
      assert.equal(result.status, 200);
      assert.equal(result.body.contractVersion, 'writing-evaluation-response-v1');
      assert.deepEqual(result.body.review, review);
      assert.equal(result.body.attemptId, attempt.id);
      assert.equal(result.body.writingProgress.confirmedAttempt.attemptId, attempt.id);
      assert.equal(result.headers.get('cache-control'), 'private, no-store');
      assert.equal(result.headers.get('x-easyboost-response-owner'), owner);
      assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), 'completed');
      assert.equal(calls.task, 0, 'a missing or retired bank task cannot block saved-result recovery');
      assert.equal(calls.lookup, 1);
    });
});

test('Writing POST terminal replay takes precedence over an earlier ambiguity marker', async () => {
  for (const status of ['completed', 'failed']) {
    await withRecoveryApp({ attempt: savedAttempt({ status, review: status === 'completed' ? review : null,
      error_code: status === 'failed' ? 'AI_RESPONSE_INVALID' : null,
      provider_result_ambiguous_at: Date.now() - 30_000 }) }, async ({ attempt, request }) => {
      const result = await request('POST', attempt.idempotency_key);
      assert.equal(result.status, status === 'completed' ? 200 : 502);
      if (status === 'completed') assert.deepEqual(result.body.review, review);
      else assert.equal(result.body.error.code, 'AI_RESPONSE_INVALID');
    });
  }
});

test('Writing GET status preserves failed and acknowledged-predecessor terminal errors', async () => {
  for (const [code, status] of [['AI_RESPONSE_INVALID', 502], ['RATE_LIMITED', 429],
    ['WRITING_EVALUATION_REPEAT_ACKNOWLEDGED', 409]]) {
    await withRecoveryApp({ attempt: savedAttempt({ status: 'failed', review: null,
      error_code: code, provider_result_ambiguous_at: Date.now() - 30_000 }) },
    async ({ attempt, calls, request }) => {
      const result = await request('GET', attempt.idempotency_key);
      assert.equal(result.status, status);
      assert.equal(result.body.error.code, code);
      assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), 'failed');
      assert.equal(calls.task, 0);
    });
  }
});

test('Writing GET observes fresh, stale and marked pending claims without settling or redispatching them', async () => {
  for (const [overrides, code] of [
    [{ created_at: Date.now() }, 'WRITING_EVALUATION_IN_PROGRESS'],
    [{ created_at: Date.now() - 10 * 60_000 }, 'WRITING_EVALUATION_SETTLEMENT_UNKNOWN'],
    [{ created_at: Date.now(), provider_result_ambiguous_at: Date.now() }, 'WRITING_EVALUATION_SETTLEMENT_UNKNOWN'],
  ]) {
    await withRecoveryApp({ attempt: savedAttempt({ status: 'pending', review: null, ...overrides }) },
      async ({ attempt, calls, request }) => {
        const result = await request('GET', attempt.idempotency_key);
        assert.equal(result.status, 409);
        assert.equal(result.body.error.code, code);
        assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), 'pending');
        assert.equal(calls.task, 0);
      });
  }
});

test('Writing GET missing or unowned claim stays missing without creating a paid attempt', async () => {
  for (const attempt of [null, savedAttempt({ username: 'other-owner' })]) {
    await withRecoveryApp({ attempt }, async ({ calls, request }) => {
      const result = await request('GET', attempt?.idempotency_key || crypto.randomUUID());
      assert.equal(result.status, 404);
      assert.equal(result.body.error.code, 'WRITING_EVALUATION_NOT_FOUND');
      assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), null);
      assert.equal(calls.lookup, 1);
      assert.equal(calls.task, 0);
    });
  }
});

test('Writing GET validates its UUID header without reading attempts', async () => {
  await withRecoveryApp({}, async ({ calls, request }) => {
    for (const key of [null, 'not-a-uuid', '00000000-0000-1000-8000-000000000000']) {
      const result = await request('GET', key);
      assert.equal(result.status, 400);
      assert.equal(result.body.error.code, 'WRITING_EVALUATION_IDEMPOTENCY_INVALID');
      assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), null);
    }
    assert.equal(calls.lookup, 0);
    assert.equal(calls.task, 0);
  });
});

test('Writing GET rejects changed or missing expected owners before attempt lookup', async () => {
  await withRecoveryApp({}, async ({ attempt, calls, request }) => {
    const mismatch = await request('GET', attempt.idempotency_key, { 'x-easyboost-expected-owner': 'other-owner' });
    assert.equal(mismatch.status, 409);
    assert.equal(mismatch.body.error.code, 'OWNER_CHANGED');
    assert.equal(mismatch.headers.get('x-easyboost-writing-evaluation-state'), null);
    const empty = await request('GET', attempt.idempotency_key, { 'x-easyboost-expected-owner': '' });
    assert.equal(empty.status, 409);
    assert.equal(empty.body.error.code, 'OWNER_CHANGED');
    const missing = await request('GET', attempt.idempotency_key, { 'x-easyboost-expected-owner': null });
    assert.equal(missing.status, 428);
    assert.equal(missing.body.error.code, 'CLIENT_UPDATE_REQUIRED');
    assert.equal(calls.lookup, 0);
  });
});

test('Writing GET requires authentication before observing a saved attempt', async () => {
  await withRecoveryApp({ authenticated: false }, async ({ attempt, calls, request }) => {
    const result = await request('GET', attempt.idempotency_key);
    assert.equal(result.status, 401);
    assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), null);
    assert.equal(calls.lookup, 0);
  });
});

test('Writing GET lookup failure does not advertise a persisted evaluation state', async () => {
  await withRecoveryApp({ lookupFailure: true }, async ({ attempt, calls, request }) => {
    const result = await request('GET', attempt.idempotency_key);
    assert.equal(result.status, 503);
    assert.equal(result.headers.get('x-easyboost-writing-evaluation-state'), null);
    assert.equal(calls.lookup, 1);
    assert.equal(calls.task, 0);
  });
});
