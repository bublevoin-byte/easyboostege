import assert from 'node:assert/strict';
import test from 'node:test';
import { initialPedagogicalState, transitionPedagogicalState } from '../voice-tutor/state-machine.js';
import { createRecoveryLedger, createRecoveryOutcome, planRecoveryFromTransfer, recoveryPotentialPoints } from '../voice-tutor/recovery.js';
import { buildVoiceTutorInstructions, buildVoiceTutorRealtimeInstructions, textTurnRequest } from '../voice-tutor/prompt.js';

const revisionCapsule = Object.freeze({ learning_mode: 'revision_required', module: 'writing', error: { type: 'writing_criterion_loss', lost_points: 2 } });

test('Speaking guidance describes a future recording without claiming a same-task revision action', () => {
  const capsule = { ...revisionCapsule, module: 'speaking', item: { prompt: 'Describe the photographs.' }, skill: {}, rule: {} };
  for (const instructions of [buildVoiceTutorInstructions(capsule), buildVoiceTutorRealtimeInstructions(capsule)]) {
    assert.match(instructions, /следующей самостоятельной записи/u);
    assert.match(instructions, /закрытие разбора возвращает к экрану/u);
    assert.doesNotMatch(instructions, /explain → самостоятельная правка исходной работы/u);
  }
  assert.match(textTurnRequest(capsule, 'ended'), /следующей самостоятельной записи/u);
  assert.match(textTurnRequest(capsule, 'ended'), /Балл прежней версии остаётся прежним/u);
});

test('a broad review ends after explanation and leaves mastery unassessed', () => {
  const diagnosed = transitionPedagogicalState(initialPedagogicalState(), { type: 'diagnosis_complete' }, revisionCapsule);
  assert.equal(diagnosed.state, 'explain');
  const explained = transitionPedagogicalState(diagnosed, { type: 'explanation_complete' }, revisionCapsule);
  assert.deepEqual(explained, { state: 'ended', outcome: 'ended', micro_check_passed: null, transfer_passed: null });
  assert.deepEqual(transitionPedagogicalState(explained, { type: 'transfer_answer', answer: 'because' }, revisionCapsule), explained);
});

test('revision-required capsules cannot enter a drill through stale pedagogical state', () => {
  for (const [state, type] of [['micro_check', 'check_answer'], ['transfer_task', 'transfer_answer']]) {
    assert.throws(() => transitionPedagogicalState({ state, micro_check_passed: true }, { type, answer: 'because' }, revisionCapsule),
      (error) => error.code === 'VOICE_TUTOR_TRANSITION_INVALID');
  }
});

test('neither new nor legacy broad criterion reviews can create recovered-skill evidence', () => {
  for (const source of ['writing', 'speaking']) {
    for (const learningMode of [undefined, 'revision_required']) {
      const capsule = { module: source, error: { type: `${source}_criterion_loss`, lost_points: 3 }, ...(learningMode ? { learning_mode: learningMode } : {}) };
      const input = {
        sessionId: 'criterion-session', capsule, username: 'test-student',
        pedagogicalState: { state: 'resolved', micro_check_passed: true, transfer_passed: true, outcome: 'resolved' },
        observedAt: '2026-09-15T00:00:00.000Z', ledger: createRecoveryLedger(),
      };
      assert.equal(recoveryPotentialPoints(capsule), 0);
      assert.equal(planRecoveryFromTransfer(input), null);
      assert.throws(() => createRecoveryOutcome(input), (error) => error.code === 'VOICE_TUTOR_RECOVERY_EVENT_INVALID');
    }
  }
});

test('precise-skill pronunciation still requires its existing micro and transfer checks', () => {
  const capsule = { error: { type: 'speaking_pronunciation_error' }, checks: { micro_check: { answers: ['weather'] }, transfer_task: { answers: ['I can say weather clearly'] } } };
  let state = transitionPedagogicalState(initialPedagogicalState(), { type: 'diagnosis_complete' }, capsule);
  state = transitionPedagogicalState(state, { type: 'explanation_complete' }, capsule);
  assert.equal(state.state, 'micro_check');
  state = transitionPedagogicalState(state, { type: 'check_answer', answer: 'weather' }, capsule);
  assert.equal(state.state, 'transfer_task');
  state = transitionPedagogicalState(state, { type: 'transfer_answer', answer: 'I can say weather clearly' }, capsule);
  assert.equal(state.state, 'resolved');
  assert.equal(state.transfer_passed, true);
});
