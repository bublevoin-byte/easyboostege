import assert from 'node:assert/strict';
import test from 'node:test';
import { createGrammarMissionRegistry } from '../public/grammar-mission-content.js';
import { pilotGrammarMissionPack } from '../public/grammar-mission-packs/index.js';
import { createGrammarMissionSnapshot, grammarMissionCompletionEnvelope,
  restoreGrammarMissionSnapshot, transition } from '../public/grammar-mission-runner.js';
import { createGrammarMissionOutbox } from '../public/grammar-mission-outbox.js';
import { grammarMissionCompletionEnvelopeSchema } from '../validation/grammar-mission.js';

const uuid = (number) => `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const pack = pilotGrammarMissionPack();
const approved = createGrammarMissionRegistry({ ...pack, items: pack.items.map((item) => ({ ...item,
  review: { machine: 'passed', independentLanguage: 'passed', status: 'approved',
    reviewedRevision: item.itemRevision } })) });
const learning = pack.forms.find((form) => form.mode === 'guided');
const initial = pack.forms.find((form) => form.mode === 'initial');
const delayed = pack.forms.find((form) => form.mode === 'delayed');
function manifest(mode = 'guided', optional = true) {
  const base = mode === 'guided' ? learning : mode === 'initial' ? initial : delayed;
  const roleAssignments = structuredClone(base.roleAssignments);
  if (mode === 'guided' && optional) roleAssignments.push(...initial.roleAssignments.map((row, index) =>
    ({ ...structuredClone(row), order: learning.roleAssignments.length + index })));
  return { schemaVersion: 1, missionId: uuid(1), objectiveRef: base.objectiveRef, topicId: 3,
    policyVersion: 'grammar-missions-v1', catalogVersion: pack.version,
    mode, checkpointKind: mode === 'guided' ? optional ? 'initial' : null : base.checkpointKind,
    stageAtIssue: 'learning', expectedObjectiveRevision: 0, issuedAt: 1000, expiresAt: 999999,
    eligibleAt: mode === 'delayed' ? 1000 : null, roleAssignments,
    manifestDigest: 'a'.repeat(64), serverToken: 'B'.repeat(43) };
}
let serial = 0;
function act(snapshot, type, rest = {}) {
  serial += 1;
  const outcome = transition(snapshot, { type, actionId: `action-${serial}`, ...rest }, approved);
  assert.equal(outcome.code, undefined, `${type}: ${outcome.code}`);
  return outcome.snapshot;
}
function correctValue(snapshot) {
  const row = snapshot.manifest.roleAssignments.find((assignment) =>
    `${snapshot.missionId}:${assignment.role}:${assignment.order}` === snapshot.currentQuestionInstanceId);
  const item = approved.resolveItem(row.itemRef);
  const value = item.acceptedVariants[0];
  return item.responseKind === 'choice' ? { selectedOptionId: value } : value;
}
function answer(snapshot, type = 'check', value = correctValue(snapshot)) {
  return act(snapshot, type, { answerId: uuid(100 + serial), value });
}
function toGuided() {
  let state = createGrammarMissionSnapshot(manifest());
  state = act(state, 'next');
  assert.equal(state.phase, 'worked');
  state = act(state, 'next');
  state = act(state, 'next');
  assert.equal(state.phase, 'guided_question');
  assert.equal(state.answers.length, 0);
  return state;
}

test('worked examples are not answers; mixed guided errors use at most two repairs and finish', () => {
  let state = toGuided();
  for (let index = 0; index < 6; index += 1) {
    state = answer(state, index < 3 ? 'dont_know' : 'check');
    assert.equal(state.phase, 'guided_feedback');
    const count = state.answers.length;
    const duplicate = transition(state, { type: 'check', actionId: `action-${serial}` }, approved);
    assert.strictEqual(duplicate.snapshot, state);
    assert.equal(duplicate.snapshot.answers.length, count);
    state = act(state, 'next');
    if (state.phase === 'repair_question') {
      state = answer(state, 'dont_know');
      state = act(state, 'next');
    }
  }
  assert.equal(state.phase, 'guided_complete');
  assert.equal(state.answers.filter((row) => row.role === 'guided').length, 6);
  assert.equal(state.answers.filter((row) => row.role === 'repair').length, 2);
  assert.equal(state.answers.length, 8);
  state = act(state, 'next');
  assert.equal(state.phase, 'checkpoint_intro');
  state = act(state, 'decline_checkpoint');
  assert.equal(state.terminalReason, 'completed');
  const parsed = grammarMissionCompletionEnvelopeSchema.safeParse(
    grammarMissionCompletionEnvelope(state, uuid(9)));
  assert.equal(parsed.success, true, parsed.error?.message);
});

test('checkpoint records every answer without feedback; review and result are separate', () => {
  let state = createGrammarMissionSnapshot(manifest('initial'));
  state = act(state, 'next');
  state = act(state, 'next');
  for (let index = 0; index < 4; index += 1) {
    const question = state.currentQuestionInstanceId;
    state = answer(state, index === 1 ? 'skip' : 'check');
    assert.equal(state.phase, 'checkpoint_recorded');
    assert.equal(state.feedback, null);
    assert.equal(state.currentQuestionInstanceId, question);
    assert.equal(state.answers.length, index + 1);
    state = act(state, 'next');
  }
  assert.equal(state.phase, 'checkpoint_complete');
  state = act(state, 'review');
  assert.equal(state.phase, 'checkpoint_review');
  state = act(state, 'next');
  assert.equal(state.phase, 'result');
  assert.equal(state.answers.length, 4);
  assert.equal(state.terminalReason, 'completed');
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(
    grammarMissionCompletionEnvelope(state, uuid(10))).success, true);
});

test('durable fence is required before help reveal; crash restores assisted checkpoint', () => {
  let state = createGrammarMissionSnapshot(manifest('delayed'));
  state = act(state, 'next'); state = act(state, 'next');
  const event = { eventId: uuid(201), kind: 'rule', questionInstanceId: state.currentQuestionInstanceId };
  const request = transition(state, { type: 'help', event, expectedRevision: 3 }, approved);
  assert.strictEqual(request.snapshot, state);
  assert.deepEqual(request.effects[0], { type: 'fenceAssistance', missionId: state.missionId,
    event, expectedRevision: 3 });
  assert.equal(transition(state, { type: 'help_confirmed', event,
    fence: { ok: false } }, approved).code, 'FENCE_NOT_DURABLE');
  assert.equal(state.checkpointAssisted, false);
  const restored = restoreGrammarMissionSnapshot({ ok: true, revision: 4,
    active: { draft: state, assisted: true, fences: [event] } }, state.missionId);
  assert.equal(restored.ok, true);
  assert.equal(restored.snapshot.checkpointAssisted, true);
  assert.equal(restored.snapshot.supportEvents.length, 1);
  assert.equal(restoreGrammarMissionSnapshot({ ok: true, missing: true }, state.missionId).code,
    'UNKNOWN_LOCAL_HISTORY');
  state = restored.snapshot;
  for (let index = 0; index < 3; index += 1) {
    state = answer(state, 'dont_know');
    state = act(state, 'next');
  }
  state = act(state, 'review'); state = act(state, 'next');
  assert.equal(state.terminalReason, 'assisted_checkpoint');
});

test('pause and partial restore an equivalent next action', () => {
  let state = toGuided();
  const originalId = state.currentQuestionInstanceId;
  state = act(state, 'draft', { value: { selectedOptionId: 'maybe' } });
  const paused = act(state, 'pause');
  const restored = restoreGrammarMissionSnapshot({ ok: true, revision: 2,
    active: { draft: paused, assisted: false, fences: [] } }, paused.missionId).snapshot;
  assert.equal(restored.phase, 'paused');
  state = act(restored, 'resume');
  assert.equal(state.currentQuestionInstanceId, originalId);
  assert.deepEqual(state.currentDraft, { selectedOptionId: 'maybe' });
  state = act(state, 'partial');
  assert.equal(state.terminalReason, 'partial');
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(
    grammarMissionCompletionEnvelope(state, uuid(11))).success, true);
});

test('runner fence effect uses real outbox revision; failed write reveals nothing', async () => {
  const values = new Map(); let failWrite = false;
  const storage = { getItem: (key) => values.get(key) ?? null,
    setItem(key, value) { if (failWrite) throw new Error('quota'); values.set(key, value); } };
  const sync = { currentOwnerBinding: () => ({ username: 'alice', generation: 0 }),
    ownerAuthSnapshot: () => ({ ownerGeneration: 0, deleted: false }),
    withDurableOwnerIncarnationLock: (_guard, callback) => callback(), onOwnerDeleted() {} };
  const outbox = createGrammarMissionOutbox({ sync, storage, editorId: 'editor-a',
    locks: { request: (_name, _options, callback) => callback({}) },
    api: { get: async () => ({}), post: async () => ({}) } });
  let state = createGrammarMissionSnapshot(manifest('initial'));
  assert.equal((await outbox.start(state)).ok, true);
  state = act(state, 'next'); state = act(state, 'next');
  let revision = (await outbox.inspect()).revision;
  assert.equal((await outbox.saveDraft(state, revision)).ok, true);
  revision = (await outbox.inspect()).revision;
  const event = { eventId: uuid(301), kind: 'context_hint',
    questionInstanceId: state.currentQuestionInstanceId };
  const intent = transition(state, { type: 'help', event, expectedRevision: revision }, approved);
  failWrite = true;
  const refused = await outbox.fenceAssistance(...[intent.effects[0].missionId,
    intent.effects[0].event, intent.effects[0].expectedRevision]);
  assert.equal(refused.ok, false);
  assert.equal(transition(state, { type: 'help_confirmed', event, fence: refused }, approved).code,
    'FENCE_NOT_DURABLE');
  assert.equal((await outbox.inspect()).active.assisted, false);
  failWrite = false;
  const durable = await outbox.fenceAssistance(state.missionId, event, revision);
  assert.equal(durable.ok, true);
  const revealed = transition(state, { type: 'help_confirmed', event, fence: durable }, approved);
  assert.equal(revealed.effects[0].type, 'revealHelp');
  assert.equal(revealed.snapshot.checkpointAssisted, true);
  const reloaded = restoreGrammarMissionSnapshot(await outbox.inspect(), state.missionId);
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.snapshot.checkpointAssisted, true);
  assert.deepEqual(reloaded.snapshot.supportEvents, [event]);
  assert.equal((await outbox.saveDraft(state, revision)).code, 'CONFLICT');
});

test('offline training completion carries its pinned local manifest', () => {
  const localManifest = { schemaVersion: 1, localMissionId: uuid(1), offlineTraining: true,
    objectiveRef: learning.objectiveRef, topicId: 3, policyVersion: 'grammar-missions-v1',
    catalogVersion: pack.version, mode: 'offlineTraining', checkpointKind: null,
    issuedAt: 1000, roleAssignments: learning.roleAssignments,
    manifestDigest: 'a'.repeat(64) };
  const state = createGrammarMissionSnapshot(localManifest);
  assert.ok(state);
  const partial = act(state, 'partial');
  const envelope = grammarMissionCompletionEnvelope(partial, uuid(12));
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(envelope).success, true);
  assert.equal(envelope.serverToken, undefined);
});

test('each phase resumes with the same next transition', () => {
  const cases = [];
  let state = createGrammarMissionSnapshot(manifest());
  const capture = (type, extra = {}) => { cases.push([structuredClone(state), type, extra]);
    state = act(state, type, extra); };
  capture('next'); capture('next'); capture('next');
  capture('dont_know', { answerId: uuid(401) });
  capture('next'); capture('dont_know', { answerId: uuid(402) });
  capture('next');
  for (let index = 1; index < 6; index += 1) {
    capture('check', { answerId: uuid(403 + index), value: correctValue(state) });
    capture('next');
  }
  capture('next'); capture('next');
  for (let index = 0; index < 4; index += 1) {
    capture('dont_know', { answerId: uuid(420 + index) });
    capture('next');
  }
  capture('review'); capture('next');
  const phases = new Set();
  for (const [before, type, extra] of cases) {
    phases.add(before.phase);
    const reloaded = restoreGrammarMissionSnapshot({ ok: true, revision: 7,
      active: { draft: before, assisted: false, fences: [] } }, before.missionId);
    assert.equal(reloaded.ok, true, before.phase);
    const action = { type, actionId: 'replay-action', ...extra };
    assert.deepEqual(transition(reloaded.snapshot, action, approved),
      transition(before, action, approved), before.phase);
  }
  assert.deepEqual([...phases].sort(), ['checkpoint_complete', 'checkpoint_intro',
    'checkpoint_question', 'checkpoint_recorded', 'checkpoint_review', 'guided_complete',
    'guided_feedback', 'guided_question', 'intro', 'repair_question', 'worked'].sort());
});

test('many draft edits and pauses never consume the bounded semantic action journal', () => {
  let state = toGuided();
  const before = state.actionIds.length;
  for (let index = 0; index < 300; index += 1) {
    state = act(state, 'draft', { value: `attempt ${index}` });
    if (index % 10 === 0) {
      state = act(state, 'pause'); state = act(state, 'resume');
    }
  }
  assert.equal(state.actionIds.length, before);
  state = answer(state, 'dont_know');
  assert.equal(state.phase, 'guided_feedback');
  state = act(state, 'partial');
  assert.equal(state.phase, 'result');
  assert.equal(state.terminalReason, 'partial');
});

test('guided help keeps optional checkpoint eligible; partial checkpoint does not complete', () => {
  let state = toGuided();
  const event = { eventId: uuid(500), kind: 'rule',
    questionInstanceId: state.currentQuestionInstanceId };
  const fence = { ok: true, record: { active: { draft: { missionId: state.missionId },
    fences: [event] } } };
  state = transition(state, { type: 'help_confirmed', event, fence }, approved).snapshot;
  assert.equal(state.assisted, true);
  assert.equal(state.checkpointAssisted, false);
  for (let index = 0; index < 6; index += 1) {
    state = answer(state);
    state = act(state, 'next');
  }
  assert.equal(state.phase, 'guided_complete');
  state = act(state, 'next'); state = act(state, 'next');
  assert.equal(state.phase, 'checkpoint_question');
  state = answer(state);
  state = act(state, 'partial');
  assert.equal(state.terminalReason, 'partial');
  assert.equal(state.checkpointAssisted, false);
  assert.equal(grammarMissionCompletionEnvelopeSchema.safeParse(
    grammarMissionCompletionEnvelope(state, uuid(13))).success, true);
});

test('restore rejects lost answer journals and inconsistent phase counters', () => {
  let state = createGrammarMissionSnapshot(manifest('initial'));
  state = act(state, 'next'); state = act(state, 'next');
  state = answer(state);
  assert.equal(state.phase, 'checkpoint_recorded');
  const inspect = (draft) => restoreGrammarMissionSnapshot({ ok: true, revision: 5,
    active: { draft, assisted: false, fences: [] } }, state.missionId);
  const lostAnswer = structuredClone(state); lostAnswer.answers = [];
  assert.equal(inspect(lostAnswer).code, 'UNKNOWN_LOCAL_HISTORY');
  const missingJournal = structuredClone(state); delete missingJournal.supportEvents;
  assert.equal(inspect(missingJournal).code, 'UNKNOWN_LOCAL_HISTORY');
  const nullAnswer = structuredClone(state); nullAnswer.answers = [null];
  assert.equal(inspect(nullAnswer).code, 'UNKNOWN_LOCAL_HISTORY');
  const nullSupport = structuredClone(state); nullSupport.supportEvents = [null];
  assert.equal(inspect(nullSupport).code, 'UNKNOWN_LOCAL_HISTORY');
  assert.equal(restoreGrammarMissionSnapshot({ ok: true, revision: 5,
    active: { draft: state, assisted: true, fences: [null] } }, state.missionId).code,
  'UNKNOWN_LOCAL_HISTORY');
  const wrongQuestion = structuredClone(state); wrongQuestion.currentQuestionInstanceId =
    `${state.missionId}:initial:2`;
  assert.equal(inspect(wrongQuestion).code, 'UNKNOWN_LOCAL_HISTORY');
  const wrongCounter = structuredClone(state); wrongCounter.checkpointIndex = 4;
  assert.equal(inspect(wrongCounter).code, 'UNKNOWN_LOCAL_HISTORY');
  const wrongPhase = structuredClone(state); wrongPhase.phase = 'made_up';
  assert.equal(inspect(wrongPhase).code, 'UNKNOWN_LOCAL_HISTORY');
  assert.equal(inspect(state).ok, true);
});

test('a valid guided plan with no worked examples reaches its guided questions', () => {
  const issued = manifest('guided', false);
  issued.roleAssignments = issued.roleAssignments.filter((row) => row.role !== 'worked')
    .map((row, order) => ({ ...row, order }));
  let state = createGrammarMissionSnapshot(issued);
  assert.ok(state);
  state = act(state, 'next');
  assert.equal(state.phase, 'guided_question');
  state = answer(state, 'dont_know');
  assert.equal(state.phase, 'guided_feedback');
  state = act(state, 'next');
  assert.equal(state.phase, 'repair_question');
});
