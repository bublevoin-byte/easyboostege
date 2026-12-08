import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createFileRepository } from '../storage/file-repository.js';
import { writingLearningSessionExport } from '../storage/writing-learning-export.js';

const NOW = new Date('2026-10-07T08:00:00Z');
const goalId = 'direct-wh-question-be';
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

async function fixture(run, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-writing-learning-store-'));
  const filePath = path.join(directory, 'data.json');
  const db = createFileRepository(filePath, options);
  await db.createUser('anna', 'test-password-hash');
  await db.createUser('boris', 'test-password-hash');
  const sourceAttemptId = await db.createWritingAttempt('anna', {
    taskType: 'writing_37', assignment: { from: 'Ben' }, answer: 'How old your dog is?',
  }, 'writing-v12');
  await db.finishWritingAttempt(sourceAttemptId, { status: 'completed', review: {} });
  const input = {
    requestId: crypto.randomUUID(), requestHash: hash('start'), sourceAttemptId, goalId, now: NOW,
  };
  function makeState() {
    const id = crypto.randomUUID();
    return {
      state: { id, revision: 0, goalId, sourceAttemptId, phase: 'lesson',
        contentVersion: 'v1', contentStatus: 'draft', privateAnswerKeys: ['secret-control-solution'] },
      response: { id, revision: 0, phase: 'lesson' },
    };
  }
  try { await run({ db, filePath, input, makeState }); } finally {
    await db.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

function eventInput(expectedRevision = 0) {
  const eventId = crypto.randomUUID();
  return { eventId, requestHash: hash(eventId), expectedRevision,
    event: { type: 'answer', answer: 'How old is your dog?' }, now: NOW };
}

function transition(state) {
  return {
    state: { ...state, revision: state.revision + 1, phase: 'practice' },
    evidence: { goalId, stage: 'participation', participationCount: 1, exposedFamilies: ['new-family'] },
    response: { id: state.id, revision: state.revision + 1, phase: 'practice' },
  };
}

test('file learning state survives restart and response replay without repeating an event', async () => {
  await fixture(async ({ db, filePath, input, makeState }) => {
    const started = await db.createWritingLearningSession('anna', input, makeState);
    const event = eventInput();
    const changed = await db.mutateWritingLearningSession('anna', started.id, event, transition);
    const reopened = createFileRepository(filePath);
    const replay = await reopened.mutateWritingLearningSession('anna', started.id, event, () => {
      assert.fail('accepted response replay must not run the domain transition');
    });
    assert.deepEqual(replay, changed);
    assert.equal((await reopened.getWritingLearningSession('anna', started.id)).revision, 1);
    assert.equal((await reopened.getWritingLearningEvidence('anna', goalId)).participationCount, 1);
    assert.deepEqual(await reopened.getWritingLearningCreationReplay('anna', input.requestId, input.requestHash), started);
    assert.deepEqual(await reopened.createWritingLearningSession('anna', { ...input, requestId: crypto.randomUUID() }, (_evidence, existingState) => {
      assert.equal(existingState.id, started.id, 'same source and goal must resume the existing block');
      return { state: existingState, response: changed };
    }), changed);
    await reopened.close();
  });
});

test('owner and hash binding fail closed; competing tabs cannot both advance a revision', async () => {
  await fixture(async ({ db, input, makeState }) => {
    const started = await db.createWritingLearningSession('anna', input, makeState);
    assert.equal(await db.getWritingLearningSession('boris', started.id), null);
    await assert.rejects(db.createWritingLearningSession('boris', input, makeState),
      { code: 'WRITING_LEARNING_SOURCE_NOT_FOUND' });
    await assert.rejects(db.getWritingLearningCreationReplay('anna', input.requestId, hash('another-start')),
      { code: 'WRITING_LEARNING_REQUEST_CONFLICT' });
    const first = eventInput();
    const results = await Promise.allSettled([
      db.mutateWritingLearningSession('anna', started.id, first, transition),
      db.mutateWritingLearningSession('anna', started.id, eventInput(), transition),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'WRITING_LEARNING_REVISION_CONFLICT');
    await assert.rejects(db.mutateWritingLearningSession('anna', started.id,
      { ...first, requestHash: hash('changed-answer') }, transition), { code: 'WRITING_LEARNING_REQUEST_CONFLICT' });
    await assert.rejects(db.mutateWritingLearningSession('boris', started.id, first, transition),
      { code: 'WRITING_LEARNING_SESSION_NOT_FOUND' });
  });
});

test('failed atomic persistence does not retain session advancement, evidence or accepted replay', async () => {
  let failRename = false;
  const fileSystem = { ...fs, async rename(...args) {
    if (failRename) { failRename = false; throw Object.assign(new Error('simulated disk failure'), { code: 'EIO' }); }
    return fs.rename(...args);
  } };
  await fixture(async ({ db, input, makeState }) => {
    const started = await db.createWritingLearningSession('anna', input, makeState);
    const event = eventInput();
    failRename = true;
    await assert.rejects(db.mutateWritingLearningSession('anna', started.id, event, transition), { code: 'EIO' });
    assert.equal((await db.getWritingLearningSession('anna', started.id)).revision, 0);
    assert.equal(await db.getWritingLearningEvidence('anna', goalId), null);
    const changed = await db.mutateWritingLearningSession('anna', started.id, event, transition);
    assert.equal(changed.revision, 1);
    assert.equal((await db.exportUserData('anna')).writing_learning_events.length, 1);
  }, { fileSystem });
});

test('account export includes own raw responses without control keys; deletion removes all pilot data', async () => {
  await fixture(async ({ db, input, makeState }) => {
    const started = await db.createWritingLearningSession('anna', input, makeState);
    await db.mutateWritingLearningSession('anna', started.id, eventInput(), transition);
    const exported = await db.exportUserData('anna');
    assert.equal(exported.writing_learning_events[0].answer, 'How old is your dog?');
    assert.equal(exported.writing_learning_evidence[0].stage, 'participation');
    assert.equal(JSON.stringify(exported).includes('secret-control-solution'), false);
    assert.equal(JSON.stringify(exported.writing_learning_sessions).includes('response_snapshot'), false);
    assert.equal((await db.exportUserData('boris')).writing_learning_events.length, 0);
    await db.deleteUserData('anna');
    assert.equal(await db.getWritingLearningSession('anna', started.id), null);
    assert.equal(await db.getWritingLearningEvidence('anna', goalId), null);
    assert.equal(await db.getWritingLearningCreationReplay('anna', input.requestId, input.requestHash), null);
    assert.equal((await db.exportUserData('boris')).account.username, 'boris');
  });
});

test('file new-session evidence persists atomically; failed creation, resume and replay do not redate it', async () => {
  let failRename = false;
  const fileSystem = { ...fs, async rename(...args) {
    if (failRename) { failRename = false; throw Object.assign(new Error('simulated disk failure'), { code: 'EIO' }); }
    return fs.rename(...args);
  } };
  await fixture(async ({ db, input, makeState }) => {
    const initialEvidence = { goalId, stage: 'participation', participationCount: 0,
      initialIndependentSuccess: false, dueAt: NOW.getTime() + 86_400_000, exposedFamilies: ['age'] };
    const create = () => ({ ...makeState(), evidence: initialEvidence });
    failRename = true;
    await assert.rejects(db.createWritingLearningSession('anna', input, create), { code: 'EIO' });
    assert.equal(await db.getWritingLearningEvidence('anna', goalId), null);
    assert.equal(await db.getWritingLearningSourceSession('anna', input.sourceAttemptId, goalId), null);
    assert.equal(await db.getWritingLearningCreationReplay('anna', input.requestId, input.requestHash), null);
    const started = await db.createWritingLearningSession('anna', input, create);
    assert.deepEqual(await db.getWritingLearningEvidence('anna', goalId), initialEvidence);
    await db.createWritingLearningSession('anna', { ...input, requestId: crypto.randomUUID() }, (_evidence, state) => ({
      state, response: started, evidence: { ...initialEvidence, dueAt: NOW.getTime() + 999_999_999 },
    }));
    assert.deepEqual(await db.getWritingLearningEvidence('anna', goalId), initialEvidence);
    assert.deepEqual(await db.createWritingLearningSession('anna', input, () => assert.fail('replay callback')), started);
    assert.deepEqual(await db.getWritingLearningEvidence('anna', goalId), initialEvidence);
  }, { fileSystem });
});

test('export help flag reflects active or completed control assistance, ignoring stale unrelated fields', () => {
  const cases = [
    [{ phase: 'control', block: { helpUsed: true } }, true],
    [{ phase: 'delayed_control', block: { helpUsed: true } }, true],
    [{ phase: 'result', result: { assisted: true } }, true],
    [{ phase: 'result', result: { assisted: false }, block: { helpUsed: true } }, false],
    [{ phase: 'practice', block: { helpUsed: true }, helpUsed: true }, false],
    [{ phase: 'lesson', block: { helpUsed: true }, result: { assisted: true } }, false],
    [{ phase: 'control', block: { helpUsed: false }, result: { assisted: true } }, false],
  ];
  for (const [state, expected] of cases) {
    assert.equal(writingLearningSessionExport({ id: 'test', state }).helpUsed, expected);
  }
  const legacy = { id: 'legacy', state: { phase: 'control', block: { helpUsed: false } } };
  assert.equal(writingLearningSessionExport(legacy, { evidence: { teachingEpoch: 0 } }).helpUsed, false);
  assert.equal(writingLearningSessionExport(legacy, { evidence: { teachingEpoch: -1 } }).helpUsed, false);
  assert.equal(writingLearningSessionExport(legacy, { evidence: { teachingEpoch: null } }).helpUsed, false);
  assert.equal(writingLearningSessionExport(legacy, { evidence: { teachingEpoch: 1 } }).helpUsed, true);
  const control = { id: 'active', state: { phase: 'delayed_control', block: { helpUsed: false, teachingEpoch: 3 } } };
  assert.equal(writingLearningSessionExport(control).helpUsed, false);
  assert.equal(writingLearningSessionExport(control, { evidence: { teachingEpoch: 3 } }).helpUsed, false);
  assert.equal(writingLearningSessionExport(control, { evidence: { teachingEpoch: 4 } }).helpUsed, true);
  const result = { id: 'finished', state: { phase: 'result', result: { assisted: false }, block: { teachingEpoch: 3 } } };
  assert.equal(writingLearningSessionExport(result, { evidence: { teachingEpoch: 4 } }).helpUsed, false,
    'later teaching cannot rewrite an already observed independent block');
});
