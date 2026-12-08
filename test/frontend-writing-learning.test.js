import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  createWritingLearningController, validWritingLearningOptions, validWritingLearningSession,
} from '../public/writing-learning.js';

const sourceAttemptId = 91;
const id = crypto.randomUUID();
const owner = 'writing-learning-owner';
function options(overrides = {}) {
  return { contractVersion: 'writing-learning-options-v1', enabled: true, eligible: true,
    goalId: 'direct-wh-question-be', contentStatus: 'draft', sourceAttemptId,
    activeSessionId: null, ...overrides };
}
function session(overrides = {}) {
  const phase = overrides.phase || 'lesson';
  return { contractVersion: 'writing-learning-session-v1', id, revision: 0,
    goalId: 'direct-wh-question-be', contentVersion: 'test-v1', contentStatus: 'draft', sourceAttemptId,
    phase, currentItem: { id: 'lesson:1', kind: phase, prompt: 'Порядок слов', instruction: 'Прочитай пример.' },
    feedback: null, result: null, dueAt: null, helpUsed: false, canStartDelayed: false, ...overrides };
}
function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}
function harness({ get = async () => options(), post = async () => session(), requestTimeoutMs = 15_000 } = {}) {
  const reads = [], writes = [], states = [], invalidations = [];
  let current = true, uuidCalls = 0;
  const controller = createWritingLearningController({
    sourceAttemptId, authority: { username: owner, generation: 3 }, isCurrent: () => current,
    apiGet: async (path, config) => { reads.push({ path, config }); return get(path); },
    apiPost: async (path, body, headers) => {
      writes.push({ path, body: structuredClone(body), headers }); return post(path, body);
    },
    responseOwner: (value) => value.responseOwner || owner,
    onAuthorityFailure: (error) => invalidations.push(error.code),
    onChange: (value) => states.push(structuredClone(value)),
    randomUUID: () => { uuidCalls += 1; return crypto.randomUUID(); },
    requestTimeoutMs,
  });
  return { controller, reads, writes, states, invalidations, uuidCalls: () => uuidCalls,
    leave: () => { current = false; } };
}

test('opening an eligible letter reads options without creating a request identity or session', async () => {
  const h = harness();
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().status, 'available');
  assert.deepEqual(h.reads.map((row) => row.path), ['/api/v1/writing-learning/options?attemptId=91']);
  assert.equal(h.reads[0].config.headers['X-EasyBoost-Expected-Owner'], owner);
  assert.equal(h.writes.length, 0);
  assert.equal(h.uuidCalls(), 0);
});

test('reload resumes the server-issued session with GET and keeps its identity', async () => {
  const h = harness({ get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : session({ revision: 5 }) });
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.id, id);
  assert.equal(h.controller.snapshot().session.revision, 5);
  assert.equal(h.reads[1].path, `/api/v1/writing-learning/sessions/${id}`);
  await h.controller.start();
  assert.equal(h.writes.length, 0);
  assert.equal(h.uuidCalls(), 0);
});

test('pilot disabled or ineligible does not read a session or permit an implicit start', async () => {
  for (const value of [options({ enabled: false, eligible: false }), options({ eligible: false })]) {
    const h = harness({ get: async () => value });
    await h.controller.refresh();
    assert.equal(h.controller.snapshot().status, 'disabled');
    assert.equal(await h.controller.start(), false);
    assert.equal(h.reads.length, 1);
    assert.equal(h.writes.length, 0);
    assert.equal(h.uuidCalls(), 0);
  }
});

test('a double click creates one session and one explicit creation identity', async () => {
  const hold = deferred();
  const h = harness({ post: async () => { await hold.promise; return session(); } });
  await h.controller.refresh();
  const first = h.controller.start();
  assert.equal(await h.controller.start(), false);
  hold.resolve(); await first;
  assert.equal(h.writes.length, 1);
  assert.equal(h.uuidCalls(), 1);
  assert.equal(h.writes[0].headers['X-EasyBoost-Expected-Owner'], owner);
  assert.deepEqual(Object.keys(h.writes[0].body).sort(), ['goalId', 'requestId', 'sourceAttemptId']);
});

test('an ambiguous start can be recovered by GET without a second POST', async () => {
  let created = false;
  const h = harness({
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: created ? id : null }) : session(),
    post: async () => { created = true; throw Object.assign(new Error('lost response'), { code: 'NETWORK_ERROR' }); },
  });
  await h.controller.refresh(); await h.controller.start();
  assert.ok(h.controller.snapshot().pending);
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.id, id);
  assert.equal(h.controller.snapshot().pending, null);
  assert.equal(h.writes.length, 1);
  assert.equal(h.uuidCalls(), 1);
});

test('retry replays the exact event id, revision and answer after a lost response', async () => {
  let posted = 0;
  const h = harness({
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : session({ phase: 'control', revision: 4 }),
    post: async () => {
      posted += 1;
      if (posted === 1) throw Object.assign(new Error('lost'), { code: 'NETWORK_ERROR' });
      return session({ phase: 'control', revision: 5, currentItem: { id: 'control:2', kind: 'control', prompt: 'New condition', instruction: 'Write a question.' } });
    },
  });
  await h.controller.refresh();
  await h.controller.event('answer', 'Where is the library?');
  assert.ok(h.controller.snapshot().pending);
  assert.equal(await h.controller.event('answer', 'Another answer'), false);
  await h.controller.retry();
  assert.deepEqual(h.writes[0], h.writes[1]);
  assert.equal(h.uuidCalls(), 1);
  assert.equal(h.controller.snapshot().pending, null);
  assert.equal(h.controller.snapshot().session.revision, 5);
});

test('a stalled save reaches recovery and a later stale response cannot overwrite the refreshed state', async () => {
  const hold = deferred();
  let saved = false;
  const h = harness({ requestTimeoutMs: 5,
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: saved ? id : null }) : session({ revision: 1 }),
    post: async () => { saved = true; await hold.promise; return session({ revision: 0 }); },
  });
  await h.controller.refresh(); await h.controller.start();
  assert.equal(h.controller.snapshot().error.code, 'REQUEST_TIMEOUT');
  assert.equal(h.controller.snapshot().busy, false);
  assert.ok(h.controller.snapshot().pending);
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.revision, 1);
  hold.resolve(); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.controller.snapshot().session.revision, 1);
  assert.equal(h.writes.length, 1);
});

test('content help is applied only after server acknowledgement and records a help event', async () => {
  const hold = deferred();
  const h = harness({
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : session({ phase: 'control', revision: 3 }),
    post: async () => { await hold.promise; return session({ phase: 'control', revision: 4, helpUsed: true, message: 'Подсказка сервера' }); },
  });
  await h.controller.refresh();
  const pending = h.controller.event('help');
  assert.equal(h.controller.snapshot().session.helpUsed, false);
  assert.equal(h.controller.snapshot().session.message, undefined);
  assert.equal(h.writes[0].body.type, 'help');
  assert.equal(h.writes[0].body.expectedRevision, 3);
  hold.resolve(); await pending;
  assert.equal(h.controller.snapshot().session.helpUsed, true);
  assert.equal(h.controller.snapshot().session.message, 'Подсказка сервера');
});

test('late owner or route responses cannot expose or mutate the next learner state', async () => {
  const hold = deferred();
  const h = harness({ get: async () => { await hold.promise; return options(); } });
  const loading = h.controller.refresh();
  const before = h.states.length;
  h.leave(); hold.resolve(); await loading;
  assert.equal(h.states.length, before);
  assert.equal(await h.controller.start(), false);
  assert.equal(h.writes.length, 0);
  const mismatch = harness({ get: async () => ({ ...options(), responseOwner: 'different-owner' }) });
  await mismatch.controller.refresh();
  assert.equal(mismatch.controller.snapshot().status, 'closed');
  assert.deepEqual(mismatch.invalidations, ['OWNER_CHANGED']);
  assert.equal(mismatch.writes.length, 0);
});

test('stale revision recovery reads the current item and only an explicit next action gets a new id', async () => {
  let revision = 2;
  const h = harness({
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : session({ phase: 'control', revision }),
    post: async () => { revision = 3; throw Object.assign(new Error('stale'), { code: 'WRITING_LEARNING_REVISION_CONFLICT', status: 409 }); },
  });
  await h.controller.refresh(); await h.controller.event('answer', 'Where is your classroom?');
  assert.equal(h.controller.snapshot().pending, null);
  assert.equal(await h.controller.event('answer', 'Another answer'), false, 'a definitive rejection requires reading current state first');
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.revision, 3);
  assert.equal(h.controller.snapshot().pending, null);
  assert.equal(h.writes.length, 1);
  assert.equal(h.uuidCalls(), 1);
});

test('a changed shared due date does not trap a rejected delayed-start identity at the same revision', async () => {
  const now = Date.now();
  let postponed = false;
  const result = { kind: 'independent_application', correct: 3, total: 3, independent: true, assisted: false,
    scopeNotice: 'Narrow pilot result', items: Array.from({ length: 3 }, (_, index) => ({ id: `item-${index}`,
      prompt: 'A new question', answer: 'Where is it?', outcome: 'correct', explanation: 'Fixture', correctAnswer: 'Where is it?' })) };
  const ready = () => session({ phase: 'result', currentItem: null, result, revision: 9,
    dueAt: postponed ? now + 86_400_000 : now - 1000, canStartDelayed: !postponed, canContinue: true });
  const h = harness({
    get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : ready(),
    post: async (_path, body) => {
      if (body.type === 'start_delayed') {
        postponed = true;
        throw Object.assign(new Error('due changed'), { code: 'WRITING_LEARNING_REPEAT_NOT_DUE', status: 409 });
      }
      return session({ revision: 10 });
    },
  });
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.canStartDelayed, true);
  await h.controller.event('start_delayed');
  assert.equal(h.controller.snapshot().pending, null);
  assert.equal(await h.controller.event('continue'), false);
  await h.controller.refresh();
  assert.equal(h.controller.snapshot().session.revision, 9);
  assert.equal(h.controller.snapshot().session.canStartDelayed, false);
  assert.equal(h.controller.snapshot().session.dueAt, now + 86_400_000);
  assert.equal(h.controller.snapshot().error, null);
  assert.equal(await h.controller.event('continue'), true);
  assert.equal(h.uuidCalls(), 2, 'only the explicit post-recovery action gets a fresh id');
});

test('content exhaustion is definitive while a network failure keeps its exact replay envelope', async () => {
  for (const error of [
    { code: 'WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED', status: 409 },
    { code: 'NETWORK_ERROR', status: 0 },
  ]) {
    const h = harness({ get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : session(),
      post: async () => { throw Object.assign(new Error(error.code), error); } });
    await h.controller.refresh(); await h.controller.event('continue');
    assert.equal(Boolean(h.controller.snapshot().pending), error.code === 'NETWORK_ERROR');
    assert.equal(h.controller.snapshot().error.code, error.code);
  }
});

test('controls reject leaked answer keys or feedback and options bind the exact source letter', () => {
  assert.equal(validWritingLearningOptions(options(), sourceAttemptId + 1), false);
  const value = session({ phase: 'control' });
  assert.equal(validWritingLearningSession(value, sourceAttemptId), true);
  assert.equal(validWritingLearningSession({ ...value, feedback: { outcome: 'correct', title: 'Right', explanation: '', correctAnswer: 'Key' } }, sourceAttemptId), false);
  assert.equal(validWritingLearningSession({ ...value, currentItem: { ...value.currentItem, rule: 'Solution' } }, sourceAttemptId), false);
  assert.equal(validWritingLearningSession({ ...value, currentItem: { ...value.currentItem, acceptedAnswers: ['Key'] } }, sourceAttemptId), false);
  assert.equal(validWritingLearningSession({ ...value, sourceAttemptId: 92 }, sourceAttemptId), false);
  assert.equal(validWritingLearningSession({ ...value, source: { quote: 'Previous error', correction: 'Previous answer' } }, sourceAttemptId), false);
  assert.equal(validWritingLearningSession({ ...value, helpUsed: true, currentItem: { ...value.currentItem, rule: 'Registered help' } }, sourceAttemptId), true);
});

test('saved lesson or result content remains locked until explicit persisted help', async () => {
  for (const phase of ['lesson', 'result']) {
    const locked = session({ phase, contentLocked: true, source: null, canContinue: false,
      currentItem: { id: 'saved-material', kind: phase, prompt: 'Сохранённый материал', instruction: 'Открытие объяснения будет учтено как помощь.' } });
    assert.equal(validWritingLearningSession(locked, sourceAttemptId), true);
    assert.equal(validWritingLearningSession({ ...locked, source: { quote: 'Old quote', correction: 'Old key' } }, sourceAttemptId), false);
    assert.equal(validWritingLearningSession({ ...locked, currentItem: { ...locked.currentItem, rule: 'Old rule' } }, sourceAttemptId), false);
    const h = harness({ get: async (path) => path.includes('/options?') ? options({ activeSessionId: id }) : locked,
      post: async () => session({ revision: 1 }) });
    await h.controller.refresh();
    assert.equal(h.writes.length, 0);
    assert.equal(h.uuidCalls(), 0);
    assert.equal(await h.controller.event('answer', 'An exposed answer'), false);
    assert.equal(await h.controller.event('continue'), false);
    assert.equal(await h.controller.event('help'), true);
    assert.equal(h.writes[0].body.type, 'help');
    assert.equal(h.uuidCalls(), 1);
  }
});

test('the frontend accepts actual pilot lesson, helped control and completed result DTOs', async () => {
  const { createLearningState, learningSessionDto, transitionLearningState } = await import('../writing-learning/domain.js');
  const { getCatalog } = await import('../writing-learning/catalog.js');
  const now = Date.now();
  let state = createLearningState({ id: crypto.randomUUID(), now, source: { attemptId: sourceAttemptId,
    goalId: 'direct-wh-question-be', contentVersion: 'writing-wh-be-v1', quote: 'How old your dog is?',
    correction: 'How old is your dog?', family: 'age' } });
  let evidence = {};
  for (let count = 0; state.phase !== 'result' && count < 25; count += 1) {
    const dto = learningSessionDto(state, { now, evidence });
    assert.equal(validWritingLearningSession(dto, sourceAttemptId), true, `phase ${dto.phase}`);
    let type = dto.phase === 'lesson' || dto.canContinue ? 'continue' : 'answer';
    if (dto.phase === 'control' && !dto.helpUsed) type = 'help';
    const event = { eventId: crypto.randomUUID(), expectedRevision: dto.revision, type };
    if (type === 'answer') {
      const bank = getCatalog();
      event.answer = dto.phase === 'correction' ? 'How old is your dog?'
        : [...bank.practice, ...bank.initial, ...bank.delayed].find((row) => row.id === dto.currentItem.id).answers[0];
    }
    const outcome = transitionLearningState(state, event, { now, evidence });
    state = outcome.state; evidence = outcome.evidence;
  }
  const result = learningSessionDto(state, { now, evidence });
  assert.equal(result.phase, 'result');
  assert.equal(result.result.kind, 'assisted_application');
  assert.equal(validWritingLearningSession(result, sourceAttemptId), true);
  assert.equal(validWritingLearningSession({ ...result, result: { ...result.result, independent: true } }, sourceAttemptId), false);
});
