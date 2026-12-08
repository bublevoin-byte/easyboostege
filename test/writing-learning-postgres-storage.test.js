import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { createPostgresWritingLearningStore } from '../storage/writing-learning-postgres.js';

const NOW = new Date('2026-10-07T08:00:00Z');
const GOAL_ID = 'direct-wh-question-be';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

/**
 * Transactional pool substitute for adapter behavior, with one connection and failure injection.
 * It does not execute PostgreSQL SQL or validate the migration/real database lock behavior.
 */
class TransactionPool {
  data = {
    users: ['anna', 'boris'], sessions: [], requests: [], events: [], evidence: [],
    sources: [
      { id: 8, username: 'anna', status: 'completed', task_type: 'writing_37' },
      { id: 9, username: 'anna', status: 'pending', task_type: 'writing_37' },
      { id: 10, username: 'anna', status: 'completed', task_type: 'writing_38' },
    ],
  };

  connectionQueue = Promise.resolve();
  failNextMatching = null;
  queries = [];
  released = 0;

  async connect() {
    const preceding = this.connectionQueue;
    let releaseConnection;
    this.connectionQueue = new Promise((resolve) => { releaseConnection = resolve; });
    await preceding;
    let transactionData;
    let readOnly = false;
    let ownerLocked = false;
    return {
      release: () => { this.released++; releaseConnection(); },
      query: async (sql, args = []) => {
        sql = sql.replace(/\s+/gu, ' ').trim();
        this.queries.push({ sql, args: structuredClone(args) });
        if (this.failNextMatching?.test(sql)) {
          this.failNextMatching = null;
          throw new Error('INJECTED_PERSISTENCE_FAILURE');
        }
        if (sql.startsWith('BEGIN')) {
          transactionData = structuredClone(this.data);
          readOnly = sql.includes('READ ONLY');
          return { rows: [], rowCount: 0 };
        }
        if (sql === 'COMMIT') {
          if (!readOnly) this.data = transactionData;
          transactionData = undefined;
          return { rows: [], rowCount: 0 };
        }
        if (sql === 'ROLLBACK') {
          transactionData = undefined;
          return { rows: [], rowCount: 0 };
        }
        if (sql.startsWith('SELECT username FROM users') && sql.endsWith('FOR UPDATE')) {
          ownerLocked = transactionData.users.includes(args[0]);
        }
        if (/^(INSERT|UPDATE) /u.test(sql) || sql.startsWith('SELECT id FROM writing_attempts')) {
          assert.equal(ownerLocked, true, 'authoritative writes/source check must follow the owner lock');
          assert.equal(readOnly, false);
        }
        return this.execute(transactionData ?? this.data, sql, args);
      },
    };
  }

  async query(sql, args = []) {
    return this.execute(this.data, sql.replace(/\s+/gu, ' ').trim(), args);
  }

  execute(data, sql, args) {
    const result = (rows) => ({ rows: structuredClone(rows), rowCount: rows.length });
    if (sql.startsWith('SELECT username FROM users')) {
      return result(data.users.includes(args[0]) ? [{ username: args[0] }] : []);
    }
    if (sql.startsWith('SELECT id FROM writing_attempts')) {
      return result(data.sources.filter((row) => row.username === args[0] && row.id === args[1]
        && row.status === 'completed' && row.task_type === 'writing_37'));
    }
    if (sql.startsWith('SELECT request_hash, response_snapshot FROM writing_learning_creation_requests')) {
      return result(data.requests.filter((row) => row.username === args[0] && row.request_id === args[1]));
    }
    if (sql.startsWith('SELECT id, revision, state, response_snapshot FROM writing_learning_sessions')) {
      return result(data.sessions.filter((row) => row.username === args[0]
        && row.source_attempt_id === args[1] && row.goal_id === args[2]));
    }
    if (sql.startsWith('SELECT state FROM writing_learning_sessions')) {
      return result(data.sessions.filter((row) => row.username === args[0]
        && (sql.includes('source_attempt_id')
          ? row.source_attempt_id === args[1] && row.goal_id === args[2] : row.id === args[1])));
    }
    if (sql.startsWith('SELECT * FROM writing_learning_sessions')) {
      return result(data.sessions.filter((row) => row.username === args[0]
        && (args.length === 1 || row.id === args[1])));
    }
    if (sql.startsWith('SELECT evidence FROM writing_learning_evidence')) {
      return result(data.evidence.filter((row) => row.username === args[0] && row.goal_id === args[1]));
    }
    if (sql.startsWith('SELECT goal_id, evidence FROM writing_learning_evidence')) {
      return result(data.evidence.filter((row) => row.username === args[0]));
    }
    if (sql.startsWith('SELECT request_hash, response_snapshot FROM writing_learning_events')) {
      return result(data.events.filter((row) => row.username === args[0]
        && row.session_id === args[1] && row.event_id === args[2]));
    }
    if (sql.startsWith('SELECT session_id, event_id, event_type, answer, created_at')) {
      return result(data.events.filter((row) => row.username === args[0]));
    }
    if (sql.startsWith('INSERT INTO writing_learning_sessions')) {
      data.sessions.push({
        id: args[0], username: args[1], source_attempt_id: args[2], goal_id: args[3],
        revision: args[4], state: JSON.parse(args[5]), response_snapshot: JSON.parse(args[6]),
        created_at: args[7], updated_at: args[7],
      });
      return result([{}]);
    }
    if (sql.startsWith('INSERT INTO writing_learning_creation_requests')) {
      data.requests.push({
        username: args[0], request_id: args[1], request_hash: args[2], session_id: args[3],
        response_snapshot: JSON.parse(args[4]), created_at: args[5],
      });
      return result([{}]);
    }
    if (sql.startsWith('UPDATE writing_learning_sessions SET response_snapshot')) {
      const row = data.sessions.find((item) => item.username === args[0] && item.id === args[1]);
      if (!row) return result([]);
      row.response_snapshot = JSON.parse(args[2]);
      return result([{ id: row.id }]);
    }
    if (sql.startsWith('UPDATE writing_learning_sessions')) {
      const row = data.sessions.find((item) => item.username === args[0]
        && item.id === args[1] && item.revision === args[6]);
      if (!row) return result([]);
      Object.assign(row, {
        revision: args[2], state: JSON.parse(args[3]), response_snapshot: JSON.parse(args[4]),
        updated_at: args[5],
      });
      return result([{ id: row.id }]);
    }
    if (sql.startsWith('INSERT INTO writing_learning_evidence')) {
      const prior = data.evidence.find((row) => row.username === args[0] && row.goal_id === args[1]);
      const row = { username: args[0], goal_id: args[1], evidence: JSON.parse(args[2]), updated_at: args[3] };
      if (prior) Object.assign(prior, row); else data.evidence.push(row);
      return result([{}]);
    }
    if (sql.startsWith('INSERT INTO writing_learning_events')) {
      data.events.push({
        username: args[0], session_id: args[1], event_id: args[2], request_hash: args[3],
        event_type: args[4], answer: args[5], response_snapshot: JSON.parse(args[6]), created_at: args[7],
      });
      return result([{}]);
    }
    throw new Error(`Unhandled query in PostgreSQL pool substitute: ${sql}`);
  }
}

function fixture() {
  const pool = new TransactionPool();
  const store = createPostgresWritingLearningStore(pool);
  const input = {
    requestId: crypto.randomUUID(), requestHash: hash('start'), sourceAttemptId: 8,
    goalId: GOAL_ID, now: NOW,
  };
  function makeState(evidence, existingState) {
    const state = existingState ?? {
      id: crypto.randomUUID(), revision: 0, goalId: GOAL_ID, sourceAttemptId: 8,
      phase: 'lesson', contentVersion: 'v1', contentStatus: 'draft', result: null,
      privateControl: { answerKeys: ['secret-control-solution'] },
    };
    return { state, response: { id: state.id, revision: state.revision, phase: state.phase } };
  }
  return { pool, store, input, makeState };
}

function eventInput(expectedRevision = 0) {
  const eventId = crypto.randomUUID();
  return {
    eventId, requestHash: hash(eventId), expectedRevision,
    event: { type: 'answer', answer: 'How old is your dog?' }, now: new Date(NOW.getTime() + 1000),
  };
}

function transition(state, priorEvidence) {
  const next = { ...state, revision: state.revision + 1, phase: 'practice' };
  return {
    state: next,
    evidence: {
      goalId: GOAL_ID, contentVersion: 'v1', contentStatus: 'draft', stage: 'participation',
      participationCount: (priorEvidence?.participationCount ?? 0) + 1, exposedFamilies: ['dog'],
    },
    response: { id: next.id, revision: next.revision, phase: next.phase, feedback: 'authored-explanation' },
  };
}

test('PostgreSQL adapter saves new-session evidence in the same transaction and ignores resume evidence', async () => {
  const { pool, store, input, makeState } = fixture();
  const evidence = { goalId: GOAL_ID, stage: 'participation', participationCount: 0,
    initialIndependentSuccess: false, dueAt: NOW.getTime() + 86_400_000, exposedFamilies: ['age'] };
  const create = () => ({ ...makeState(), evidence });
  pool.failNextMatching = /^INSERT INTO writing_learning_creation_requests/u;
  await assert.rejects(store.createWritingLearningSession('anna', input, create));
  assert.equal(pool.data.sessions.length, 0);
  assert.equal(pool.data.requests.length, 0);
  assert.equal(pool.data.evidence.length, 0);
  const started = await store.createWritingLearningSession('anna', input, create);
  assert.deepEqual(await store.getWritingLearningEvidence('anna', GOAL_ID), evidence);
  await store.createWritingLearningSession('anna', { ...input, requestId: crypto.randomUUID() }, (_prior, state) => ({
    state, response: started, evidence: { ...evidence, dueAt: NOW.getTime() + 999_999_999 },
  }));
  assert.deepEqual(await store.getWritingLearningEvidence('anna', GOAL_ID), evidence);
  assert.deepEqual(await store.createWritingLearningSession('anna', input, () => assert.fail('replay callback')), started);
  assert.deepEqual(await store.getWritingLearningEvidence('anna', GOAL_ID), evidence);
});

test('PostgreSQL adapter isolates saved state, source sessions and evidence by owner', async () => {
  const { store, input, makeState } = fixture();
  const started = await store.createWritingLearningSession('anna', input, makeState);
  assert.equal(await store.getWritingLearningSession('boris', started.id), null);
  assert.equal(await store.getWritingLearningSourceSession('boris', 8, GOAL_ID), null);
  const loaded = await store.getWritingLearningSession('anna', started.id);
  loaded.privateControl.answerKeys.push('client-mutation');
  assert.deepEqual((await store.getWritingLearningSession('anna', started.id)).privateControl.answerKeys,
    ['secret-control-solution']);
  assert.equal((await store.getWritingLearningSourceSession('anna', 8, GOAL_ID)).id, started.id);
  await store.mutateWritingLearningSession('anna', started.id, eventInput(), transition);
  assert.equal((await store.getWritingLearningEvidence('anna', GOAL_ID)).participationCount, 1);
  assert.equal(await store.getWritingLearningEvidence('boris', GOAL_ID), null);
});

test('PostgreSQL adapter accepts only an owner-scoped completed Writing37 source under the lock', async () => {
  const { pool, store, input } = fixture();
  for (const [username, sourceAttemptId] of [['boris', 8], ['anna', 9], ['anna', 10], ['anna', 11], ['missing', 8]]) {
    await assert.rejects(store.createWritingLearningSession(username, { ...input, sourceAttemptId }, () => {
      assert.fail('an invalid source cannot create teaching state');
    }), { code: 'WRITING_LEARNING_SOURCE_NOT_FOUND', status: 404 });
  }
  assert.equal(pool.data.sessions.length, 0);
  assert.equal(pool.data.requests.length, 0);
  assert.equal(pool.released, 5);
});

test('PostgreSQL adapter replays the original start and refreshes a resumed DTO without changing state', async () => {
  const { pool, store, input, makeState } = fixture();
  const started = await store.createWritingLearningSession('anna', input, makeState);
  await store.mutateWritingLearningSession('anna', started.id, eventInput(), transition);
  const savedState = await store.getWritingLearningSession('anna', started.id);
  const oldTime = pool.data.sessions[0].updated_at;
  const alias = { ...input, requestId: crypto.randomUUID(), requestHash: hash('resume'), now: new Date(NOW.getTime() + 86_400_000) };
  const resumed = await store.createWritingLearningSession('anna', alias, (evidence, existingState) => {
    assert.deepEqual(existingState, savedState);
    assert.equal(evidence.participationCount, 1);
    existingState.revision = 999;
    return { state: existingState, response: { ...started, revision: 1, phase: 'practice', canStartDelayed: true } };
  });
  assert.equal(resumed.canStartDelayed, true);
  assert.equal(pool.data.sessions.length, 1);
  assert.deepEqual(await store.getWritingLearningSession('anna', started.id), savedState);
  assert.equal(pool.data.sessions[0].updated_at, oldTime);
  assert.deepEqual(await store.getWritingLearningCreationReplay('anna', alias.requestId, alias.requestHash), resumed);
  assert.deepEqual(await store.createWritingLearningSession('anna', input, () => {
    assert.fail('original request replay must not run callback or check new access');
  }), started);
  await assert.rejects(store.getWritingLearningCreationReplay('anna', input.requestId, hash('changed')),
    { code: 'WRITING_LEARNING_REQUEST_CONFLICT', status: 409 });
});

test('PostgreSQL adapter replays an accepted event before CAS and rejects competing revisions', async () => {
  const { store, input, makeState } = fixture();
  const started = await store.createWritingLearningSession('anna', input, makeState);
  const event = eventInput();
  const changed = await store.mutateWritingLearningSession('anna', started.id, event, transition);
  assert.deepEqual(await store.mutateWritingLearningSession('anna', started.id, event, () => {
    assert.fail('replayed event must not apply twice');
  }), changed);
  await assert.rejects(store.mutateWritingLearningSession('anna', started.id,
    { ...event, requestHash: hash('changed-answer') }, transition),
  { code: 'WRITING_LEARNING_REQUEST_CONFLICT', status: 409 });
  await assert.rejects(store.mutateWritingLearningSession('anna', started.id, eventInput(), transition),
    { code: 'WRITING_LEARNING_REVISION_CONFLICT', status: 409 });
  const results = await Promise.allSettled([
    store.mutateWritingLearningSession('anna', started.id, eventInput(1), transition),
    store.mutateWritingLearningSession('anna', started.id, eventInput(1), transition),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'WRITING_LEARNING_REVISION_CONFLICT');
  assert.equal((await store.getWritingLearningSession('anna', started.id)).revision, 2);
  assert.equal((await store.getWritingLearningEvidence('anna', GOAL_ID)).participationCount, 2);
  await assert.rejects(store.mutateWritingLearningSession('boris', started.id, event, transition),
    { code: 'WRITING_LEARNING_SESSION_NOT_FOUND', status: 404 });
});

test('PostgreSQL adapter rolls session, evidence and replay back when the final event write fails', async () => {
  const { pool, store, input, makeState } = fixture();
  const started = await store.createWritingLearningSession('anna', input, makeState);
  const event = eventInput();
  pool.failNextMatching = /^INSERT INTO writing_learning_events /u;
  await assert.rejects(store.mutateWritingLearningSession('anna', started.id, event, transition),
    /INJECTED_PERSISTENCE_FAILURE/u);
  assert.equal((await store.getWritingLearningSession('anna', started.id)).revision, 0);
  assert.equal(await store.getWritingLearningEvidence('anna', GOAL_ID), null);
  assert.equal(pool.data.events.length, 0);
  assert.equal(pool.queries.at(-1).sql, 'ROLLBACK');
  const accepted = await store.mutateWritingLearningSession('anna', started.id, event, transition);
  assert.equal(accepted.revision, 1);
  assert.equal((await store.getWritingLearningEvidence('anna', GOAL_ID)).participationCount, 1);
  assert.equal(pool.data.events.length, 1);
});

test('PostgreSQL adapter rolls a failed creation alias and refreshed projection back', async () => {
  const { pool, store, input, makeState } = fixture();
  pool.failNextMatching = /^INSERT INTO writing_learning_creation_requests /u;
  await assert.rejects(store.createWritingLearningSession('anna', input, makeState), /INJECTED_PERSISTENCE_FAILURE/u);
  assert.equal(pool.data.sessions.length, 0);
  assert.equal(await store.getWritingLearningCreationReplay('anna', input.requestId, input.requestHash), null);
  const started = await store.createWritingLearningSession('anna', input, makeState);
  const oldProjection = structuredClone(pool.data.sessions[0].response_snapshot);
  pool.failNextMatching = /^INSERT INTO writing_learning_creation_requests /u;
  const alias = { ...input, requestId: crypto.randomUUID(), requestHash: hash('resume') };
  await assert.rejects(store.createWritingLearningSession('anna', alias, (evidence, existingState) => ({
    state: existingState, response: { ...started, canStartDelayed: true },
  })), /INJECTED_PERSISTENCE_FAILURE/u);
  assert.deepEqual(pool.data.sessions[0].response_snapshot, oldProjection);
  assert.equal(await store.getWritingLearningCreationReplay('anna', alias.requestId, alias.requestHash), null);
});

test('PostgreSQL adapter export includes own raw work and observations without authored control data', async () => {
  const { pool, store, input, makeState } = fixture();
  const started = await store.createWritingLearningSession('anna', input, makeState);
  const event = eventInput();
  await store.mutateWritingLearningSession('anna', started.id, event, transition);
  const exported = await store.exportWritingLearningData('anna');
  assert.equal(exported.writing_learning_sessions.length, 1);
  assert.equal(exported.writing_learning_sessions[0].sourceAttemptId, 8);
  assert.equal(exported.writing_learning_events[0].answer, event.event.answer);
  assert.equal(exported.writing_learning_events[0].eventId, event.eventId);
  assert.equal(exported.writing_learning_evidence[0].stage, 'participation');
  for (const privateValue of ['secret-control-solution', 'authored-explanation', 'request_hash', 'response_snapshot']) {
    assert.equal(JSON.stringify(exported).includes(privateValue), false);
  }
  exported.writing_learning_evidence[0].exposedFamilies.push('client-mutation');
  assert.deepEqual((await store.getWritingLearningEvidence('anna', GOAL_ID)).exposedFamilies, ['dog']);
  assert.deepEqual(await store.exportWritingLearningData('boris'), {
    writing_learning_sessions: [], writing_learning_events: [], writing_learning_evidence: [],
  });
  assert.ok(pool.queries.some((query) => query.sql === 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'));
});
