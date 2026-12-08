import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createFileRepository } from '../storage/file-repository.js';
import { createWritingLearningRoutes } from '../routes/writing-learning.js';
import { protectCookieRequests } from '../security/request-origin.js';
import { countWords, WRITING_PROMPT_VERSION } from '../ai/writing.js';
import { getCatalog } from '../writing-learning/catalog.js';

const NOW = new Date('2026-10-07T10:00:00Z');
const goalId = 'direct-wh-question-be';
const sourceInput = {
  taskType: 'writing_37',
  assignment: { from: 'Ben', stimulus: 'What do you cook? Who helps you? Where do you go?', questionsTopic: 'his dog' },
  answer: `Dear Ben,\nHow old your dog is?\n${Array.from({ length: 100 }, (_, i) => `word${i + 1}`).join(' ')}\nBest wishes, Ann`,
};
const review = {
  words: countWords(sourceInput.answer, sourceInput), in_range: true,
  overall_got: 5, overall_max: 6, verdict: 'Синтетический разбор для проверки восстановления.',
  sub: 'Не экспертная оценка и не доказательство обучения.',
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 2, max: 2 },
    { name: 'Организация текста', got: 2, max: 2 },
    { name: 'Языковое оформление', got: 1, max: 2 },
  ],
  errors: [{ kind: 'err', title: 'Порядок слов', wrong: 'How old your dog is?',
    right: 'How old is your dog?', note: 'Поставь be перед подлежащим.', example: 'Where is your school?' }],
};

async function fixture(run, { enabled = true, noStorage = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-writing-learning-api-'));
  const filePath = path.join(directory, 'data.json');
  const db = createFileRepository(filePath);
  await db.createUser('anna', 'test-password-hash');
  await db.createUser('boris', 'test-password-hash');
  const sourceAttemptId = await db.createWritingAttempt('anna', sourceInput, WRITING_PROMPT_VERSION);
  await db.finishWritingAttempt(sourceAttemptId, { status: 'completed', review });
  let accessAllowed = true;
  let accessCalls = 0;
  const clock = { value: NOW };
  const app = express();
  app.use(express.json());
  app.use(protectCookieRequests('http://localhost:3000'));
  app.use(createWritingLearningRoutes({
    authentication: { auth(req, res, next) {
      req.user = req.get('X-Test-User');
      if (!req.user) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
      next();
    } },
    access: { async requireActiveSubscription(_req, res, next) {
      accessCalls += 1;
      if (!accessAllowed) return res.status(403).json({ error: { code: 'SUBSCRIPTION_REQUIRED' } });
      next();
    } },
    db: noStorage ? new Proxy({}, { get() { throw new Error('disabled discovery accessed storage'); } }) : db,
    enabled, now: () => clock.value,
  }));
  app.use((error, _req, res, _next) => {
    res.status(500).json({ error: { code: error.code || 'TEST_UNEXPECTED_ERROR', message: error.message } });
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const request = async (url, { method = 'GET', body, user = 'anna', expectedOwner = user, headers = {} } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, {
      method, headers: { 'Content-Type': 'application/json',
        ...(user ? { 'X-Test-User': user } : {}),
        ...(expectedOwner == null ? {} : { 'X-EasyBoost-Expected-Owner': expectedOwner }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const input = () => ({ requestId: crypto.randomUUID(), sourceAttemptId, goalId });
  try { await run({ db, filePath, request, input, sourceAttemptId, clock,
    setAccess(value) { accessAllowed = value; }, accessCalls() { return accessCalls; } }); } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

const api = '/api/v1/writing-learning';

test('disabled discovery returns availability without reading storage; starts remain off', async () => {
  await fixture(async ({ request, input, sourceAttemptId }) => {
    const options = await request(`${api}/options?attemptId=${sourceAttemptId}`);
    assert.equal(options.status, 200);
    assert.equal(options.body.enabled, false);
    assert.equal(options.body.eligible, false);
    const start = await request(`${api}/sessions`, { method: 'POST', body: input() });
    assert.equal(start.status, 503);
    assert.equal(start.body.error.code, 'WRITING_LEARNING_DISABLED');
  }, { enabled: false, noStorage: true });
});

test('auth, expected owner, same-origin and strict input reject before private operations', async () => {
  await fixture(async ({ request, input, sourceAttemptId, accessCalls }) => {
    assert.equal((await request(`${api}/options?attemptId=${sourceAttemptId}`, { user: null })).status, 401);
    assert.equal((await request(`${api}/options?attemptId=${sourceAttemptId}`, { expectedOwner: null })).status, 400);
    assert.equal((await request(`${api}/options?attemptId=${sourceAttemptId}`, { expectedOwner: 'boris' })).status, 409);
    assert.equal((await request(`${api}/sessions`, { method: 'POST', body: input(),
      headers: { Cookie: 'eb_token=test', Origin: 'https://another.example', 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await request(`${api}/sessions`, { method: 'POST', body: { ...input(), owner: 'anna' } })).status, 400);
    assert.equal((await request(`${api}/sessions`, { method: 'POST', body: { ...input(), dueAt: NOW.getTime() } })).status, 400);
    assert.equal(accessCalls(), 0);
  });
});

test('new starts require active access; existing replay/resume/read survive access expiry and reload', async () => {
  await fixture(async ({ db, filePath, request, input, sourceAttemptId, setAccess, accessCalls }) => {
    const options = await request(`${api}/options?attemptId=${sourceAttemptId}`);
    assert.equal(options.body.eligible, true);
    assert.equal(options.headers.get('X-EasyBoost-Response-Owner'), 'anna');
    assert.equal(options.headers.get('Cache-Control'), 'no-store');
    assert.equal((await request(`${api}/options?attemptId=${sourceAttemptId}`, { user: 'boris' })).status, 404);
    const startInput = input();
    const started = await request(`${api}/sessions`, { method: 'POST', body: startInput });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(accessCalls(), 1);
    const event = { eventId: crypto.randomUUID(), expectedRevision: started.body.revision, type: 'continue' };
    const continued = await request(`${api}/sessions/${started.body.id}/events`, { method: 'POST', body: event });
    assert.equal(continued.status, 200);
    setAccess(false);
    assert.deepEqual((await request(`${api}/sessions`, { method: 'POST', body: startInput })).body, started.body);
    assert.equal((await request(`${api}/sessions`, { method: 'POST', body: input() })).body.revision, continued.body.revision);
    const restored = await request(`${api}/sessions/${started.body.id}`);
    assert.deepEqual(restored.body, continued.body);
    assert.equal(accessCalls(), 1);
    const reopened = createFileRepository(filePath);
    assert.equal((await reopened.getWritingLearningSession('anna', started.body.id)).revision, continued.body.revision);
    assert.equal((await db.getWritingAttempt('anna', sourceAttemptId)).answer, sourceInput.answer);
    assert.equal((await db.getWritingAttempt('anna', sourceAttemptId)).review.overall_got, 5);
    assert.equal((await request(`${api}/sessions/${started.body.id}`, { user: 'boris' })).status, 404);
    const newSource = await db.createWritingAttempt('anna', sourceInput, WRITING_PROMPT_VERSION);
    await db.finishWritingAttempt(newSource, { status: 'completed', review });
    assert.equal((await request(`${api}/sessions`, { method: 'POST', body: { ...input(), sourceAttemptId: newSource } })).status, 403);
    await reopened.close();
  });
});

test('lost event response replays exactly; stale/changed/forged client outcomes cannot advance state', async () => {
  await fixture(async ({ request, input }) => {
    const started = await request(`${api}/sessions`, { method: 'POST', body: input() });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const url = `${api}/sessions/${started.body.id}/events`;
    const event = { eventId: crypto.randomUUID(), expectedRevision: started.body.revision, type: 'continue' };
    const accepted = await request(url, { method: 'POST', body: event });
    assert.equal(accepted.status, 200);
    assert.deepEqual((await request(url, { method: 'POST', body: event })).body, accepted.body);
    assert.equal((await request(url, { method: 'POST', body: { ...event, type: 'help' } })).body.error.code,
      'WRITING_LEARNING_REQUEST_CONFLICT');
    assert.equal((await request(url, { method: 'POST', body: { ...event, eventId: crypto.randomUUID() } })).body.error.code,
      'WRITING_LEARNING_REVISION_CONFLICT');
    for (const forgery of [{ passed: true }, { now: NOW.getTime() }, { answerKeys: ['solution'] }, { evidence: {} }]) {
      assert.equal((await request(url, { method: 'POST', body: { ...event, ...forgery } })).status, 400);
    }
    assert.equal((await request(url, { method: 'POST', body: {
      eventId: crypto.randomUUID(), expectedRevision: accepted.body.revision, type: 'answer', answer: 'a'.repeat(301),
    } })).status, 400);
    assert.equal((await request(`${api}/sessions/${started.body.id}`)).body.revision, accepted.body.revision);
  });
});

test('full owner-bound lesson, correction, new control and delayed control persist narrow evidence', async () => {
  await fixture(async ({ db, request, input, clock, sourceAttemptId }) => {
    let session = (await request(`${api}/sessions`, { method: 'POST', body: input() })).body;
    const send = async (type, answer) => {
      const response = await request(`${api}/sessions/${session.id}/events`, {
        method: 'POST', body: { eventId: crypto.randomUUID(), expectedRevision: session.revision,
          type, ...(answer === undefined ? {} : { answer }) },
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      session = response.body;
    };
    const catalog = getCatalog();
    const answerCurrent = () => [...catalog.practice, ...catalog.initial, ...catalog.delayed]
      .find((item) => item.id === session.currentItem.id).answers[0];
    const finishTraining = async () => {
      if (session.phase === 'result') await send('continue');
      await send('continue');
      for (let i = 0; i < 2; i += 1) {
        await send('answer', answerCurrent());
        assert.equal(session.feedback.outcome, 'correct');
        await send('continue');
      }
      assert.equal(session.phase, 'correction');
      await send('answer', 'How old is your dog?');
      await send('continue');
    };
    await finishTraining();
    assert.equal(session.phase, 'control');
    for (let i = 0; i < 3; i += 1) {
      assert.equal(session.feedback, null);
      assert.equal(session.source, null);
      assert.equal(JSON.stringify(session).includes('correctAnswer'), false);
      await send('answer', answerCurrent());
    }
    assert.equal(session.result.kind, 'independent_application');
    assert.equal(session.result.items.length, 3);
    const tooEarly = await request(`${api}/sessions/${session.id}/events`, { method: 'POST', body: {
      eventId: crypto.randomUUID(), expectedRevision: session.revision, type: 'start_delayed',
    } });
    assert.equal(tooEarly.body.error.code, 'WRITING_LEARNING_REPEAT_NOT_DUE');
    assert.equal((await request(`${api}/progress`)).body.stage, 'independent_application');
    clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    session = (await request(`${api}/sessions/${session.id}`)).body;
    assert.equal(session.canStartDelayed, true);
    await send('start_delayed');
    for (let i = 0; i < 3; i += 1) await send('answer', answerCurrent());
    assert.equal(session.result.kind, 'retained_application');
    assert.equal((await request(`${api}/progress`)).body.stage, 'retained_application');
    await finishTraining();
    for (let i = 0; i < 3; i += 1) {
      const item = catalog.initial.find((row) => row.id === session.currentItem.id);
      await send('answer', item.wrong[0]);
    }
    assert.equal(session.result.kind, 'not_yet');
    const progress = (await request(`${api}/progress`)).body;
    assert.equal(progress.stage, 'retained_application', 'later failure preserves earlier observed success');
    assert.equal(Object.hasOwn(progress, 'estimatedScore'), false);
    const exported = await db.exportUserData('anna');
    assert.equal(exported.writing_learning_evidence[0].stage, 'retained_application');
    assert.ok(exported.writing_learning_events.some((event) => event.answer === 'How old is your dog?'));
    assert.equal(Object.hasOwn(exported.writing_learning_sessions[0], 'block'), false);
    assert.equal((await db.getWritingAttempt('anna', sourceAttemptId)).review.overall_got, 5);
  });
});

test('control content help remains recorded after reload and prevents independent evidence', async () => {
  await fixture(async ({ db, request, input }) => {
    let session = (await request(`${api}/sessions`, { method: 'POST', body: input() })).body;
    const send = async (type, answer) => {
      const response = await request(`${api}/sessions/${session.id}/events`, { method: 'POST', body: {
        eventId: crypto.randomUUID(), expectedRevision: session.revision, type,
        ...(answer === undefined ? {} : { answer }),
      } });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      session = response.body;
    };
    await send('continue');
    for (const task of getCatalog().practice) {
      await send('answer', task.answers[0]);
      await send('continue');
    }
    await send('answer', 'How old is your dog?');
    await send('continue');
    await send('help');
    session = (await request(`${api}/sessions/${session.id}`)).body;
    assert.equal(session.helpUsed, true);
    assert.equal((await db.exportUserData('anna')).writing_learning_sessions[0].helpUsed, true);
    assert.equal(session.feedback, null);
    for (let i = 0; i < 3; i += 1) {
      const item = getCatalog().initial.find((row) => row.id === session.currentItem.id);
      await send('answer', item.answers[0]);
    }
    assert.equal(session.result.kind, 'assisted_application');
    assert.equal(session.result.independent, false);
    assert.equal((await db.exportUserData('anna')).writing_learning_sessions[0].helpUsed, true);
    assert.equal((await request(`${api}/progress`)).body.stage, 'participation');
  });
});

test('new learning in another source fences old delayed control and read/resume use latest shared due', async () => {
  await fixture(async ({ db, request, input, clock }) => {
    let old = (await request(`${api}/sessions`, { method: 'POST', body: input() })).body;
    const advanceOld = async (type, answer) => {
      const response = await request(`${api}/sessions/${old.id}/events`, { method: 'POST', body: {
        eventId: crypto.randomUUID(), expectedRevision: old.revision, type,
        ...(answer === undefined ? {} : { answer }),
      } });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      old = response.body;
    };
    const onlyStarted = (await request(`${api}/progress`)).body;
    assert.equal(onlyStarted.participationCount, 0);
    assert.equal(onlyStarted.initialIndependentSuccess, false);
    await advanceOld('continue');
    for (const task of getCatalog().practice) {
      await advanceOld('answer', task.answers[0]); await advanceOld('continue');
    }
    await advanceOld('answer', 'How old is your dog?'); await advanceOld('continue');
    for (let i = 0; i < 3; i += 1) {
      const task = getCatalog().initial.find((row) => row.id === old.currentItem.id);
      await advanceOld('answer', task.answers[0]);
    }
    clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    assert.equal((await request(`${api}/sessions/${old.id}`)).body.canStartDelayed, true);
    const secondSource = await db.createWritingAttempt('anna', sourceInput, WRITING_PROMPT_VERSION);
    await db.finishWritingAttempt(secondSource, { status: 'completed', review });
    const secondInput = { ...input(), sourceAttemptId: secondSource };
    const secondStart = await request(`${api}/sessions`, { method: 'POST', body: secondInput });
    assert.equal(secondStart.status, 200);
    let second = secondStart.body;
    const afterNew = (await request(`${api}/progress`)).body;
    assert.equal(afterNew.participationCount, 1, 'opening another lesson cannot manufacture participation');
    assert.equal(afterNew.stage, 'independent_application');
    assert.equal(afterNew.dueAt, clock.value.getTime() + 86_400_000);
    const oldRead = (await request(`${api}/sessions/${old.id}`)).body;
    assert.equal(oldRead.canStartDelayed, false);
    assert.equal(oldRead.dueAt, afterNew.dueAt);
    const oldResume = await request(`${api}/sessions`, { method: 'POST', body: input() });
    assert.equal(oldResume.body.canStartDelayed, false);
    assert.equal(oldResume.body.dueAt, afterNew.dueAt);
    const early = await request(`${api}/sessions/${old.id}/events`, { method: 'POST', body: {
      eventId: crypto.randomUUID(), expectedRevision: old.revision, type: 'start_delayed',
    } });
    assert.equal(early.body.error.code, 'WRITING_LEARNING_REPEAT_NOT_DUE');
    clock.value = new Date(clock.value.getTime() + 60 * 60 * 1000);
    const continued = await request(`${api}/sessions/${second.id}/events`, { method: 'POST', body: {
      eventId: crypto.randomUUID(), expectedRevision: second.revision, type: 'continue',
    } });
    assert.equal(continued.status, 200);
    second = continued.body;
    const lastLearningDue = clock.value.getTime() + 86_400_000;
    assert.equal((await request(`${api}/progress`)).body.dueAt, lastLearningDue);
    assert.equal((await request(`${api}/sessions/${old.id}`)).body.dueAt, lastLearningDue);
    clock.value = new Date(clock.value.getTime() + 60 * 60 * 1000);
    assert.deepEqual((await request(`${api}/sessions`, { method: 'POST', body: secondInput })).body, secondStart.body);
    assert.equal((await request(`${api}/progress`)).body.dueAt, lastLearningDue, 'creation replay cannot reset shared clock');
    assert.equal((await request(`${api}/sessions/${second.id}`)).body.phase, 'practice');
  });
});

test('a new lesson during an issued delayed block is content help before the old block is next saved', async () => {
  await fixture(async ({ db, request, input, clock }) => {
    let session = (await request(`${api}/sessions`, { method: 'POST', body: input() })).body;
    const send = async (type, answer) => {
      const response = await request(`${api}/sessions/${session.id}/events`, { method: 'POST', body: {
        eventId: crypto.randomUUID(), expectedRevision: session.revision, type,
        ...(answer === undefined ? {} : { answer }),
      } });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      session = response.body;
    };
    const answerCurrent = () => [...getCatalog().practice, ...getCatalog().initial, ...getCatalog().delayed]
      .find((task) => task.id === session.currentItem.id).answers[0];
    await send('continue');
    for (let i = 0; i < 2; i += 1) { await send('answer', answerCurrent()); await send('continue'); }
    await send('answer', 'How old is your dog?'); await send('continue');
    for (let i = 0; i < 3; i += 1) await send('answer', answerCurrent());
    clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    await send('start_delayed');
    await send('answer', answerCurrent());
    assert.equal(session.helpUsed, false);
    const oldId = session.id;
    const oldStoredRevision = session.revision;
    const secondSource = await db.createWritingAttempt('anna', sourceInput, WRITING_PROMPT_VERSION);
    await db.finishWritingAttempt(secondSource, { status: 'completed', review });
    const newLesson = await request(`${api}/sessions`, { method: 'POST', body: { ...input(), sourceAttemptId: secondSource } });
    assert.equal(newLesson.status, 200);
    session = (await request(`${api}/sessions/${oldId}`)).body;
    assert.equal(session.revision, oldStoredRevision, 'projection must not manufacture a mutation');
    assert.equal(session.helpUsed, true);
    assert.ok(session.message);
    assert.ok(session.currentItem.rule);
    const beforeAnotherOldEvent = await db.exportUserData('anna');
    assert.equal(beforeAnotherOldEvent.writing_learning_sessions.find((row) => row.id === oldId).helpUsed, true);
    assert.equal(beforeAnotherOldEvent.writing_learning_sessions.find((row) => row.id === newLesson.body.id).helpUsed, false);
    for (let i = 0; i < 2; i += 1) await send('answer', answerCurrent());
    assert.equal(session.result.kind, 'assisted_application');
    assert.equal(session.result.independent, false);
    const progress = (await request(`${api}/progress`)).body;
    assert.equal(progress.delayedIndependentSuccess, false);
    assert.equal(progress.stage, 'independent_application');
    assert.equal((await db.exportUserData('anna')).writing_learning_sessions.find((row) => row.id === oldId).helpUsed, true);
  });
});

test('saved lessons and results stay content-locked during control until explicitly opened as help', async () => {
  await fixture(async ({ db, request, input, clock }) => {
    const newSession = async () => {
      const sourceAttemptId = await db.createWritingAttempt('anna', sourceInput, WRITING_PROMPT_VERSION);
      await db.finishWritingAttempt(sourceAttemptId, { status: 'completed', review });
      const response = await request(`${api}/sessions`, { method: 'POST', body: { ...input(), sourceAttemptId } });
      assert.equal(response.status, 200);
      return response.body;
    };
    const emit = async (session, type, answer) => {
      const response = await request(`${api}/sessions/${session.id}/events`, { method: 'POST', body: {
        eventId: crypto.randomUUID(), expectedRevision: session.revision, type,
        ...(answer === undefined ? {} : { answer }),
      } });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      return response.body;
    };
    const correct = (session) => [...getCatalog().practice, ...getCatalog().initial, ...getCatalog().delayed]
      .find((task) => task.id === session.currentItem.id).answers[0];
    const finishInitial = async (session) => {
      session = await emit(session, 'continue');
      for (let i = 0; i < 2; i += 1) {
        session = await emit(session, 'answer', correct(session)); session = await emit(session, 'continue');
      }
      session = await emit(session, 'answer', 'How old is your dog?'); session = await emit(session, 'continue');
      for (let i = 0; i < 3; i += 1) session = await emit(session, 'answer', correct(session));
      return session;
    };
    let active = await finishInitial(await newSession());
    const savedResult = await finishInitial(await newSession());
    const savedLesson = await newSession();
    assert.equal(savedLesson.phase, 'lesson');
    clock.value = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    active = await emit(active, 'start_delayed');
    assert.equal(active.helpUsed, false);
    const beforeReads = await db.getWritingLearningEvidence('anna', goalId);
    for (const saved of [savedLesson, savedResult]) {
      const response = await request(`${api}/sessions/${saved.id}`);
      assert.equal(response.status, 200);
      assert.equal(response.body.contentLocked, true);
      assert.equal(response.body.revision, saved.revision);
      assert.equal(response.body.feedback, null);
      assert.equal(response.body.result, null);
      assert.equal(response.body.source, null);
      assert.equal(response.body.currentItem.rule, undefined);
      assert.equal(response.body.currentItem.example, undefined);
      assert.equal(JSON.stringify(response.body).includes('correctAnswer'), false);
      assert.equal((await db.getWritingLearningSession('anna', saved.id)).revision, saved.revision);
    }
    assert.deepEqual(await db.getWritingLearningEvidence('anna', goalId), beforeReads,
      'GET of protected material must not write epoch, due date or assistance');
    const opened = await emit(savedLesson, 'help');
    assert.equal(opened.contentLocked, undefined);
    assert.ok(opened.currentItem.rule);
    active = (await request(`${api}/sessions/${active.id}`)).body;
    assert.equal(active.helpUsed, true);
    assert.ok(active.currentItem.rule);
    for (let i = 0; i < 3; i += 1) active = await emit(active, 'answer', correct(active));
    assert.equal(active.result.kind, 'assisted_application');
    assert.equal(active.result.independent, false);
    const progress = (await request(`${api}/progress`)).body;
    assert.equal(progress.delayedIndependentSuccess, false);
    assert.equal(progress.stage, 'independent_application');
  });
});
