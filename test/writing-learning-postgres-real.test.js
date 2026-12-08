import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import express from 'express';
import { createPostgresRepository } from '../storage/postgres-repository.js';
import { createWritingLearningRoutes } from '../routes/writing-learning.js';
import { getCatalog } from '../writing-learning/catalog.js';
import { countWords, WRITING_PROMPT_VERSION } from '../ai/writing.js';

const url = process.env.TEST_WRITING_LEARNING_DATABASE_URL;
if (url) {
  const connection = new URL(url);
  assert.equal(connection.hostname, '127.0.0.1');
  assert.equal(connection.username, 'writing_learning_test');
  assert.equal(connection.pathname, '/writing_learning_test');
}
const NOW = new Date('2026-10-07T10:00:00Z');
const goalId = 'direct-wh-question-be';
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const sourceInput = {
  taskType: 'writing_37',
  assignment: { from: 'Ben', stimulus: 'What do you cook? Who helps you? Where do you go?', questionsTopic: 'his dog' },
  answer: `Dear Ben,\nHow old your dog is?\n${Array.from({ length: 100 }, (_, i) => `word${i + 1}`).join(' ')}\nBest wishes, Ann`,
};
const review = {
  words: countWords(sourceInput.answer, sourceInput), in_range: true,
  overall_got: 5, overall_max: 6, verdict: 'Синтетическая проверка интеграции.', sub: 'Не экспертная оценка.',
  criteria: [{ name: 'Решение коммуникативной задачи', got: 2, max: 2 },
    { name: 'Организация текста', got: 2, max: 2 }, { name: 'Языковое оформление', got: 1, max: 2 }],
  errors: [{ kind: 'err', title: 'Порядок слов', wrong: 'How old your dog is?', right: 'How old is your dog?',
    note: 'Поставь be перед подлежащим.', example: 'Where is your school?' }],
};

async function fixture(run) {
  const db = createPostgresRepository(url);
  const client = new pg.Client({ connectionString: url });
  const owner = `writing_anna_${crypto.randomBytes(6).toString('hex')}`;
  const stranger = `writing_boris_${crypto.randomBytes(6).toString('hex')}`;
  try {
    await client.connect();
    await db.createUser(owner, 'test-password-hash');
    await db.createUser(stranger, 'test-password-hash');
    const sourceAttemptId = await db.createWritingAttempt(owner, sourceInput, WRITING_PROMPT_VERSION);
    await db.finishWritingAttempt(sourceAttemptId, { status: 'completed', review });
    await run({ db, client, owner, stranger, sourceAttemptId });
  } finally {
    await db.deleteUserData(owner);
    await db.deleteUserData(stranger);
    await client.end();
    await db.close();
  }
}

function creation(sourceAttemptId) {
  return { requestId: crypto.randomUUID(), requestHash: hash('new-session'), sourceAttemptId, goalId, now: NOW };
}
function makeState(evidence, existing = null) {
  if (existing) return { state: existing, response: { id: existing.id, revision: existing.revision } };
  const state = { id: crypto.randomUUID(), revision: 0, phase: 'lesson', goalId,
    contentVersion: 'test-v1', contentStatus: 'draft', privateControlKey: 'do-not-export-this-key' };
  return { state, response: { id: state.id, revision: 0 } };
}
function event(expectedRevision = 0) {
  const eventId = crypto.randomUUID();
  return { eventId, requestHash: hash(eventId), expectedRevision, now: NOW,
    event: { type: 'answer', answer: 'How old is your dog?' } };
}
function transition(state) {
  return { state: { ...state, revision: state.revision + 1, phase: 'practice' },
    evidence: { goalId, stage: 'participation', participationCount: 1 },
    response: { id: state.id, revision: state.revision + 1 } };
}

test('real PostgreSQL owner/FK/replay/CAS/rollback/export/delete contract', { skip: !url }, async () => {
  await fixture(async ({ db, client, owner, stranger, sourceAttemptId }) => {
    const input = creation(sourceAttemptId);
    const initialEvidence = { goalId, stage: 'participation', participationCount: 0,
      initialIndependentSuccess: false, dueAt: NOW.getTime() + 86_400_000, exposedFamilies: ['age'] };
    const createWithEvidence = (prior, existing) => ({ ...makeState(prior, existing), evidence: initialEvidence });
    // The last creation alias INSERT fails its real SQL hash CHECK after session/evidence writes.
    const failedStart = { ...input, requestHash: 'invalid-sha256' };
    await assert.rejects(db.createWritingLearningSession(owner, failedStart, createWithEvidence), { code: '23514' });
    assert.equal(await db.getWritingLearningSourceSession(owner, sourceAttemptId, goalId), null);
    assert.equal(await db.getWritingLearningEvidence(owner, goalId), null);
    assert.equal(await db.getWritingLearningCreationReplay(owner, input.requestId, failedStart.requestHash), null);
    const started = await db.createWritingLearningSession(owner, input, createWithEvidence);
    assert.deepEqual(await db.getWritingLearningEvidence(owner, goalId), initialEvidence);
    await db.createWritingLearningSession(owner, { ...input, requestId: crypto.randomUUID() }, (prior, existing) => ({
      ...makeState(prior, existing), evidence: { ...prior, dueAt: NOW.getTime() + 999_999_999 },
    }));
    assert.deepEqual(await db.getWritingLearningEvidence(owner, goalId), initialEvidence);
    assert.equal(await db.getWritingLearningSession(stranger, started.id), null);
    await assert.rejects(db.createWritingLearningSession(stranger, input, makeState),
      { code: 'WRITING_LEARNING_SOURCE_NOT_FOUND' });
    await assert.rejects(client.query(
      `INSERT INTO writing_learning_sessions(id,username,source_attempt_id,goal_id,revision,state,response_snapshot)
       VALUES ($1,$2,$3,'fk-owner-test',0,'{}','{}')`, [crypto.randomUUID(), stranger, sourceAttemptId],
    ), { code: '23503' });
    const acceptedInput = event();
    const accepted = await db.mutateWritingLearningSession(owner, started.id, acceptedInput, transition);
    assert.deepEqual(await db.mutateWritingLearningSession(owner, started.id, acceptedInput,
      () => assert.fail('exact replay must not repeat transition')), accepted);
    assert.deepEqual(await db.getWritingLearningCreationReplay(owner, input.requestId, input.requestHash), started);
    await assert.rejects(db.getWritingLearningCreationReplay(owner, input.requestId, hash('changed')),
      { code: 'WRITING_LEARNING_REQUEST_CONFLICT' });
    const competing = await Promise.allSettled([
      db.mutateWritingLearningSession(owner, started.id, event(1), transition),
      db.mutateWritingLearningSession(owner, started.id, event(1), transition),
    ]);
    assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(competing.find((result) => result.status === 'rejected').reason.code,
      'WRITING_LEARNING_REVISION_CONFLICT');
    const before = await db.getWritingLearningSession(owner, started.id);
    // A real SQL CHECK failure occurs after session and evidence UPDATE, forcing a transaction rollback.
    await assert.rejects(db.mutateWritingLearningSession(owner, started.id,
      { ...event(2), event: { type: 'not-allowed-by-sql', answer: 'raw own response' } }, (state) => ({
        ...transition(state), evidence: { goalId, stage: 'retained_application', participationCount: 999 },
      })), { code: '23514' });
    assert.deepEqual(await db.getWritingLearningSession(owner, started.id), before);
    assert.equal((await db.getWritingLearningEvidence(owner, goalId)).participationCount, 1);
    const reopened = createPostgresRepository(url);
    assert.deepEqual(await reopened.getWritingLearningSession(owner, started.id), before);
    await reopened.close();
    const exported = await db.exportUserData(owner);
    assert.equal(exported.writing_learning_events.length, 2);
    assert.ok(exported.writing_learning_events.every((row) => row.answer === 'How old is your dog?'));
    assert.equal(JSON.stringify(exported).includes('do-not-export-this-key'), false);
    assert.equal((await db.exportUserData(stranger)).writing_learning_events.length, 0);
    await db.deleteUserData(owner);
    for (const table of ['writing_learning_sessions', 'writing_learning_creation_requests',
      'writing_learning_events', 'writing_learning_evidence']) {
      assert.equal(Number((await client.query(`SELECT count(*) FROM ${table} WHERE username=$1`, [owner])).rows[0].count), 0);
    }
    assert.equal((await db.getUser(stranger)).username, stranger);
  });
});

test('real PostgreSQL HTTP learning cycle saves retention and restores without another evaluation', { skip: !url }, async () => {
  await fixture(async ({ db, owner, stranger, sourceAttemptId }) => {
    const clock = { value: NOW };
    let access = true;
    let accessCalls = 0;
    const app = express();
    app.use(express.json());
    app.use(createWritingLearningRoutes({ enabled: true, db, now: () => clock.value,
      authentication: { auth(req, res, next) {
        req.user = req.get('X-Test-User');
        return req.user ? next() : res.status(401).end();
      } }, access: { async requireActiveSubscription(_req, res, next) {
        accessCalls += 1;
        return access ? next() : res.status(403).json({ error: { code: 'SUBSCRIPTION_REQUIRED' } });
      } },
    }));
    app.use((error, _req, res, _next) => res.status(500).json({ error: { code: error.code || 'TEST_FAILURE' } }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const request = async (pathname, { method = 'GET', body, username = owner } = {}) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, {
        method, headers: { 'Content-Type': 'application/json', 'X-Test-User': username,
          'X-EasyBoost-Expected-Owner': username }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, body: await response.json() };
    };
    try {
      const prefix = '/api/v1/writing-learning';
      assert.equal((await request(`${prefix}/options?attemptId=${sourceAttemptId}`)).body.eligible, true);
      const createBody = { requestId: crypto.randomUUID(), sourceAttemptId, goalId };
      const start = await request(`${prefix}/sessions`, { method: 'POST', body: createBody });
      assert.equal(start.status, 200);
      let session = start.body;
      const send = async (type, answer) => {
        const response = await request(`${prefix}/sessions/${session.id}/events`, { method: 'POST', body: {
          eventId: crypto.randomUUID(), expectedRevision: session.revision, type,
          ...(answer === undefined ? {} : { answer }),
        } });
        assert.equal(response.status, 200, JSON.stringify(response.body));
        session = response.body;
      };
      await send('continue');
      for (const task of getCatalog().practice) { await send('answer', task.answers[0]); await send('continue'); }
      await send('answer', 'How old is your dog?'); await send('continue');
      for (let index = 0; index < 3; index += 1) {
        assert.equal(session.feedback, null); assert.equal(session.source, null);
        const task = getCatalog().initial.find((row) => row.id === session.currentItem.id);
        await send('answer', task.answers[0]);
      }
      assert.equal(session.result.kind, 'independent_application');
      access = false;
      assert.equal((await request(`${prefix}/sessions`, { method: 'POST', body: {
        ...createBody, requestId: crypto.randomUUID(),
      } })).body.revision, session.revision);
      assert.equal(accessCalls, 1);
      clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
      session = (await request(`${prefix}/sessions/${session.id}`)).body;
      assert.equal(session.canStartDelayed, true);
      const secondSource = await db.createWritingAttempt(owner, sourceInput, WRITING_PROMPT_VERSION);
      await db.finishWritingAttempt(secondSource, { status: 'completed', review });
      access = true;
      const secondInput = { requestId: crypto.randomUUID(), sourceAttemptId: secondSource, goalId };
      const secondStart = await request(`${prefix}/sessions`, { method: 'POST', body: secondInput });
      assert.equal(secondStart.status, 200);
      access = false;
      assert.equal(accessCalls, 2);
      const sharedDue = clock.value.getTime() + 86_400_000;
      const afterAnotherLesson = (await request(`${prefix}/sessions/${session.id}`)).body;
      assert.equal(afterAnotherLesson.canStartDelayed, false);
      assert.equal(afterAnotherLesson.dueAt, sharedDue);
      const tooEarly = await request(`${prefix}/sessions/${session.id}/events`, { method: 'POST', body: {
        eventId: crypto.randomUUID(), expectedRevision: session.revision, type: 'start_delayed',
      } });
      assert.equal(tooEarly.body.error.code, 'WRITING_LEARNING_REPEAT_NOT_DUE');
      clock.value = new Date(clock.value.getTime() + 25 * 60 * 60 * 1000);
      assert.deepEqual((await request(`${prefix}/sessions`, { method: 'POST', body: secondInput })).body, secondStart.body);
      assert.equal((await request(`${prefix}/progress`)).body.dueAt, sharedDue);
      session = (await request(`${prefix}/sessions/${session.id}`)).body;
      assert.equal(session.canStartDelayed, true);
      await send('start_delayed');
      for (let index = 0; index < 3; index += 1) {
        const task = getCatalog().delayed.find((row) => row.id === session.currentItem.id);
        await send('answer', task.answers[0]);
      }
      assert.equal(session.result.kind, 'retained_application');
      assert.equal((await request(`${prefix}/progress`)).body.stage, 'retained_application');
      assert.deepEqual((await request(`${prefix}/sessions/${session.id}`)).body, session);
      assert.equal((await request(`${prefix}/sessions/${session.id}`, { username: stranger })).status, 404);
      assert.equal((await db.getWritingAttempt(owner, sourceAttemptId)).answer, sourceInput.answer);
      assert.equal((await db.getWritingAttempt(owner, sourceAttemptId)).review.overall_got, 5);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
});

test('real PostgreSQL issued control reflects intervening same-goal teaching in read/export/result', { skip: !url }, async () => {
  await fixture(async ({ db, owner, sourceAttemptId }) => {
    const clock = { value: NOW };
    const app = express();
    app.use(express.json());
    app.use(createWritingLearningRoutes({ enabled: true, db, now: () => clock.value,
      authentication: { auth(req, _res, next) { req.user = owner; next(); } },
      access: { requireActiveSubscription(_req, _res, next) { next(); } },
    }));
    app.use((error, _req, res, _next) => res.status(500).json({ error: { code: error.code || 'TEST_FAILURE' } }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const prefix = '/api/v1/writing-learning';
    const request = async (pathname, body) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, {
        method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json',
          'X-EasyBoost-Expected-Owner': owner }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const result = await response.json();
      assert.equal(response.status, 200, JSON.stringify(result));
      return result;
    };
    try {
      let session = await request(`${prefix}/sessions`, { requestId: crypto.randomUUID(), sourceAttemptId, goalId });
      const send = async (type, answer) => {
        session = await request(`${prefix}/sessions/${session.id}/events`, {
          eventId: crypto.randomUUID(), expectedRevision: session.revision, type,
          ...(answer === undefined ? {} : { answer }),
        });
      };
      const answerCurrent = () => [...getCatalog().practice, ...getCatalog().initial, ...getCatalog().delayed]
        .find((task) => task.id === session.currentItem.id).answers[0];
      await send('continue');
      for (let i = 0; i < 2; i += 1) { await send('answer', answerCurrent()); await send('continue'); }
      await send('answer', 'How old is your dog?'); await send('continue');
      for (let i = 0; i < 3; i += 1) await send('answer', answerCurrent());
      clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
      await send('start_delayed'); await send('answer', answerCurrent());
      assert.equal(session.helpUsed, false);
      const oldId = session.id, oldRevision = session.revision;
      const newSource = await db.createWritingAttempt(owner, sourceInput, WRITING_PROMPT_VERSION);
      await db.finishWritingAttempt(newSource, { status: 'completed', review });
      const newLesson = await request(`${prefix}/sessions`, { requestId: crypto.randomUUID(), sourceAttemptId: newSource, goalId });
      session = await request(`${prefix}/sessions/${oldId}`);
      assert.equal(session.revision, oldRevision);
      assert.equal(session.helpUsed, true);
      assert.ok(session.currentItem.rule);
      const exported = await db.exportUserData(owner);
      assert.equal(exported.writing_learning_sessions.find((row) => row.id === oldId).helpUsed, true);
      assert.equal(exported.writing_learning_sessions.find((row) => row.id === newLesson.id).helpUsed, false);
      for (let i = 0; i < 2; i += 1) await send('answer', answerCurrent());
      assert.equal(session.result.kind, 'assisted_application');
      assert.equal(session.result.independent, false);
      const progress = await request(`${prefix}/progress`);
      assert.equal(progress.delayedIndependentSuccess, false);
      assert.equal(progress.stage, 'independent_application');
      assert.equal((await db.exportUserData(owner)).writing_learning_sessions.find((row) => row.id === oldId).helpUsed, true);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
});
