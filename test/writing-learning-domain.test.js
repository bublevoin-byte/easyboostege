import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { CONTENT_STATUS, CONTENT_VERSION, GOAL_ID, REPEAT_DELAY_MS, getCatalog, gradeLearningAnswer } from '../writing-learning/catalog.js';
import { createLearningState, learningEvidenceOnStart, learningProgressDto, learningSessionDto, sourceContext, transitionLearningState } from '../writing-learning/domain.js';

const NOW = Date.UTC(2026, 9, 7, 12);
const source = { id: 21, status: 'completed', task_type: 'writing_37', source_task_ref: 'builtin:writing_37:21',
  answer: 'Dear Ann,\nHow old your dog is?\nBest wishes, Max',
  review: { errors: [{ kind: 'err', wrong: 'How old your dog is?', right: 'How old is your dog?' }] } };
function setup(previousEvidence = {}) {
  return { state: createLearningState({ id: crypto.randomUUID(), source: sourceContext(source), now: NOW, previousEvidence }), evidence: previousEvidence };
}
function advance(run, type, answer, now = NOW) {
  return transitionLearningState(run.state, { eventId: crypto.randomUUID(), expectedRevision: run.state.revision, type,
    ...(answer === undefined ? {} : { answer }) }, { now, evidence: run.evidence });
}
function readyForControl(previousEvidence = {}) {
  let run = setup(previousEvidence); run = advance(run, 'continue');
  for (const task of getCatalog().practice) { run = advance(run, 'answer', task.answers[0]); run = advance(run, 'continue'); }
  run = advance(run, 'answer', 'How old is your dog?');
  return advance(run, 'continue');
}
function answerBlock(run, { help = false, wrong = false, unknown = false, now = NOW } = {}) {
  if (help) run = advance(run, 'help', undefined, now);
  const tasks = run.state.block.itemIds.map((id) => [...getCatalog().initial, ...getCatalog().delayed].find((item) => item.id === id));
  for (const [index, task] of tasks.entries()) run = advance(run, 'answer', index === 0 && wrong ? task.wrong[0]
    : index === 0 && unknown ? 'Could you tell me something different?' : task.answers[0], now);
  return run;
}

test('source eligibility uses a real anchored direct question and a supported correct be form', () => {
  assert.equal(sourceContext(source).goalId, GOAL_ID); assert.equal(sourceContext(source).taskId, source.source_task_ref);
  for (const mutation of [ { status: 'pending' }, { task_type: 'writing_38' },
    { answer: 'A different letter with no quote.' },
    { review: { errors: [{ kind: 'warn', wrong: 'How old your dog is?', right: 'How old is your dog?' }] } },
    { review: { errors: [{ kind: 'err', wrong: 'How old your dog is?', right: 'How old are your dog?' }] } } ])
    assert.equal(sourceContext({ ...source, ...mutation }), null);
  const indirect = 'Do you know how old your dog is?';
  assert.equal(sourceContext({ ...source, answer: indirect, review: { errors: [{ kind: 'err', wrong: indirect, right: 'How old is your dog?' }] } }), null);
  const bad = 'How old your dog are?';
  assert.equal(sourceContext({ ...source, answer: bad, review: { errors: [{ kind: 'err', wrong: bad, right: 'How old are your dog?' }] } }), null);
  const classroom = 'Where your class is?';
  assert.ok(sourceContext({ ...source, answer: classroom, review: { errors: [{ kind: 'err', wrong: classroom, right: 'Where is your class?' }] } }));
});

test('authored bank admits alternative formulations and leaves unlisted answers uncertain', () => {
  const colour = getCatalog().initial.find((item) => item.family === 'colour');
  for (const answer of ['What colour is your jacket?', 'WHAT COLOR IS YOUR JACKET?', 'What is the colour of your jacket'])
    assert.equal(gradeLearningAnswer(colour, answer).outcome, 'correct');
  assert.equal(gradeLearningAnswer(colour, 'What colour your jacket is?').outcome, 'incorrect');
  assert.equal(gradeLearningAnswer(colour, 'Could you tell me the colour of your coat?').outcome, 'uncertain');
  const all = [...getCatalog().practice, ...getCatalog().initial, ...getCatalog().delayed];
  assert.equal(new Set(all.map((item) => item.id)).size, all.length);
  assert.equal(getCatalog().practice[0].family, getCatalog().delayed.find((item) => item.id === 'repeat-location').family);
});

test('a quoted substring of an indirect question is never diagnosed as a direct-question error', () => {
  for (const answer of ['Do you know how old your dog is?', 'I would like to know\nhow old your dog is?',
    'Do you have any idea\nhow old your dog is?', 'My parents asked me\nhow old your dog is?',
    'Please send me information on\nhow old your dog is?']) {
    const quote = 'how old your dog is';
    assert.equal(sourceContext({ ...source, answer, review: { errors: [{ kind: 'err', wrong: quote, right: 'How old is your dog?' }] } }), null);
  }
});

test('location exposure does not become fresh merely by replacing a classroom with an animal', () => {
  const quote = 'Where your cat is?';
  const context = sourceContext({ ...source, answer: quote, review: { errors: [{ kind: 'err', wrong: quote, right: 'Where is your cat?' }] } });
  assert.equal(context.family, 'location');
  const run = readyForControl({ exposedFamilies: ['animal-location'] });
  assert.ok(run.evidence.exposedFamilies.includes('location'));
  assert.equal(run.evidence.exposedFamilies.includes('animal-location'), false);
});

test('relearning resets the delayed boundary even when the previous due date already passed', () => {
  let run = answerBlock(readyForControl(), { wrong: true });
  const later = NOW + REPEAT_DELAY_MS;
  run = advance(run, 'continue', undefined, later); run = advance(run, 'continue', undefined, later);
  for (const task of getCatalog().practice) { run = advance(run, 'answer', task.answers[0], later); run = advance(run, 'continue', undefined, later); }
  run = advance(run, 'answer', 'How old is your dog?', later); run = advance(run, 'continue', undefined, later);
  run = answerBlock(run, { now: later });
  assert.equal(run.evidence.initialIndependentSuccess, true); assert.equal(run.state.dueAt, later + REPEAT_DELAY_MS);
  assert.equal(learningSessionDto(run.state, { now: later, evidence: run.evidence }).canStartDelayed, false);
  assert.throws(() => advance(run, 'start_delayed', undefined, later), { code: 'WRITING_LEARNING_REPEAT_NOT_DUE' });
});

test('an old source session cannot bypass a newer shared learning interval', () => {
  const run = answerBlock(readyForControl()), later = NOW + REPEAT_DELAY_MS;
  const latest = { ...run.evidence, dueAt: later + REPEAT_DELAY_MS };
  assert.equal(learningSessionDto(run.state, { now: later, evidence: latest }).canStartDelayed, false);
  assert.equal(learningSessionDto(run.state, { now: later, evidence: latest }).dueAt, latest.dueAt);
  assert.throws(() => transitionLearningState(run.state, { eventId: crypto.randomUUID(), expectedRevision: run.state.revision,
    type: 'start_delayed' }, { now: later, evidence: latest }), { code: 'WRITING_LEARNING_REPEAT_NOT_DUE' });
});

test('reading a lesson does not grant participation or evidence; content is explicitly draft', () => {
  const run = setup(), dto = learningSessionDto(run.state, { now: NOW });
  assert.equal(dto.contentStatus, CONTENT_STATUS); assert.equal(dto.contentVersion, CONTENT_VERSION);
  assert.equal(dto.phase, 'lesson'); assert.equal(learningProgressDto(run.evidence, { now: NOW }).participationCount, 0);
  assert.equal(dto.result, null); assert.equal(dto.currentItem.rule, getCatalog().rule);
});

test('opening a saved lesson requires recorded help and demotes an interrupted control', () => {
  let run = answerBlock(readyForControl());
  const context = { ...sourceContext(source), attemptId: 22 };
  const evidence = learningEvidenceOnStart(run.evidence, { now: NOW + 1, source: context });
  const savedLesson = createLearningState({ id: crypto.randomUUID(), source: context, now: NOW + 1, previousEvidence: evidence });
  run.evidence = evidence;
  const later = evidence.dueAt;
  run = advance(run, 'start_delayed', undefined, later);
  const item = getCatalog().delayed.find((entry) => entry.id === run.state.block.itemIds[0]);
  run = advance(run, 'answer', item.answers[0], later);
  assert.equal(learningSessionDto(savedLesson, { now: later, evidence: run.evidence }).contentLocked, true);
  // This lesson was created before the control; no creation event now demotes it.
  // An explicit help read is still recorded, unlike a read-only metadata request.
  const helped = transitionLearningState(savedLesson, { eventId: crypto.randomUUID(), expectedRevision: 0, type: 'help' },
    { now: later + 1, evidence: run.evidence });
  assert.ok(learningSessionDto(helped.state, { now: later + 1, evidence: helped.evidence }).currentItem.rule);
  const dto = learningSessionDto(run.state, { now: later + 1, evidence: helped.evidence });
  assert.equal(dto.helpUsed, true);
  run.evidence = helped.evidence;
  for (const id of run.state.block.itemIds.slice(1)) run = advance(run, 'answer',
    getCatalog().delayed.find((entry) => entry.id === id).answers[0], later + 2);
  assert.equal(run.state.result.kind, 'assisted_application');
  assert.equal(run.evidence.delayedIndependentSuccess, false);
});

test('older instructional DTOs expose metadata until an explicit help event', () => {
  const result = answerBlock(readyForControl());
  const newer = { ...result.evidence, teachingEpoch: result.evidence.teachingEpoch + 1 };
  for (const state of [setup().state, result.state]) {
    const dto = learningSessionDto(state, { now: NOW, evidence: newer });
    assert.equal(dto.contentLocked, true);
    assert.equal(dto.source, null); assert.equal(dto.feedback, null); assert.equal(dto.result, null);
    assert.equal(Object.hasOwn(dto.currentItem, 'rule'), false);
    const helped = transitionLearningState(state, { eventId: crypto.randomUUID(), expectedRevision: state.revision, type: 'help' },
      { now: NOW, evidence: newer });
    assert.notEqual(learningSessionDto(helped.state, { now: NOW, evidence: helped.evidence }).contentLocked, true);
  }
});

test('a correction must be correct before entering a new independent block', () => {
  let run = setup(); run = advance(run, 'continue');
  for (const task of getCatalog().practice) { run = advance(run, 'answer', task.answers[0]); run = advance(run, 'continue'); }
  run = advance(run, 'answer', source.review.errors[0].wrong);
  assert.equal(learningSessionDto(run.state, { now: NOW }).canContinue, false);
  assert.throws(() => advance(run, 'continue'), { code: 'WRITING_LEARNING_EVENT_NOT_ALLOWED' });
  run = advance(run, 'answer', 'How old is your dog?');
  assert.equal(learningSessionDto(run.state, { now: NOW }).source.learnerCorrection, 'How old is your dog?');
  run = advance(run, 'continue'); assert.equal(run.state.phase, 'control');
});

test('the control DTO never reveals its solutions or individual correctness before block end', () => {
  let run = readyForControl();
  const tasks = run.state.block.itemIds.map((id) => getCatalog().initial.find((item) => item.id === id));
  for (let index = 0; index < 3; index += 1) {
    const dto = learningSessionDto(run.state, { now: NOW }), serialized = JSON.stringify(dto);
    assert.equal(dto.feedback, null); assert.equal(dto.result, null); assert.equal(dto.source, null);
    assert.equal(Object.hasOwn(dto.currentItem, 'rule'), false); assert.equal(Object.hasOwn(dto.currentItem, 'example'), false);
    for (const task of tasks) for (const answer of task.answers) assert.equal(serialized.includes(answer), false);
    run = advance(run, 'answer', tasks[index].answers[0]);
  }
  assert.equal(run.state.phase, 'result');
  const dto = learningSessionDto(run.state, { now: NOW });
  assert.equal(dto.result.correct, 3); assert.equal(dto.result.items.length, 3);
  assert.equal(dto.result.independent, true); assert.match(dto.result.scopeNotice, /не повышает общий балл/u);
  assert.equal(run.evidence.participationCount, 1);
  assert.equal(run.evidence.stage, 'independent_application');
});

test('help permanently changes the issued control to assisted, including after restart', () => {
  let run = readyForControl(); run = advance(run, 'help');
  assert.equal(learningSessionDto(run.state, { now: NOW }).helpUsed, true);
  assert.ok(learningSessionDto(run.state, { now: NOW }).currentItem.rule);
  run = JSON.parse(JSON.stringify(run)); run = answerBlock(run);
  assert.equal(run.state.result.kind, 'assisted_application'); assert.equal(run.state.result.independent, false);
  assert.equal(run.evidence.initialIndependentSuccess, false);
});

test('delayed control is server due, uses other families, and preserves historical independent evidence', () => {
  let run = answerBlock(readyForControl());
  const initialFamilies = [...run.evidence.exposedFamilies];
  assert.equal(run.state.dueAt, NOW + REPEAT_DELAY_MS);
  assert.equal(learningSessionDto(run.state, { now: NOW }).canStartDelayed, false);
  assert.throws(() => advance(run, 'start_delayed', undefined, NOW + REPEAT_DELAY_MS - 1), { code: 'WRITING_LEARNING_REPEAT_NOT_DUE' });
  const later = NOW + REPEAT_DELAY_MS;
  run = advance(run, 'start_delayed', undefined, later);
  for (const id of run.state.block.itemIds) assert.equal(initialFamilies.includes(getCatalog().delayed.find((item) => item.id === id).family), false);
  run = answerBlock(run, { now: later });
  assert.equal(run.evidence.stage, 'retained_application'); assert.equal(run.evidence.delayedIndependentSuccess, true);
  run = advance(run, 'continue', undefined, later);
  run = advance(run, 'continue', undefined, later);
  for (const task of getCatalog().practice) { run = advance(run, 'answer', task.answers[0], later); run = advance(run, 'continue', undefined, later); }
  run = advance(run, 'answer', 'How old is your dog?', later); run = advance(run, 'continue', undefined, later);
  run = answerBlock(run, { wrong: true, now: later });
  assert.equal(run.state.result.kind, 'not_yet'); assert.equal(run.evidence.stage, 'retained_application');
});

test('unknown control alternatives are not labelled wrong or independently successful', () => {
  const run = answerBlock(readyForControl(), { unknown: true });
  assert.equal(run.state.result.kind, 'uncertain'); assert.equal(run.state.result.independent, false);
  const first = learningSessionDto(run.state, { now: NOW }).result.items[0];
  assert.equal(first.outcome, 'uncertain'); assert.match(first.explanation, /не объявляем его ошибкой/u);
});

test('new sessions cannot reissue exposed families as a fresh independent control', () => {
  const first = answerBlock(readyForControl());
  const next = readyForControl(first.evidence);
  for (const id of next.state.block.itemIds) assert.equal(first.evidence.exposedFamilies.includes(getCatalog().initial.find((item) => item.id === id).family), false);
  const exhausted = { ...next.evidence, exposedFamilies: [...new Set([...next.evidence.exposedFamilies, ...getCatalog().initial.map((item) => item.family)])] };
  let run = setup(exhausted); run = advance(run, 'continue');
  for (const task of getCatalog().practice) { run = advance(run, 'answer', task.answers[0]); run = advance(run, 'continue'); }
  run = advance(run, 'answer', 'How old is your dog?');
  assert.throws(() => advance(run, 'continue'), { code: 'WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED' });
});

test('events cannot forge time, outcome or revision and never mutate the input on rejection', () => {
  const run = readyForControl(), before = structuredClone(run);
  const base = { eventId: crypto.randomUUID(), expectedRevision: run.state.revision, type: 'answer', answer: 'Something' };
  for (const extra of [{ now: NOW + REPEAT_DELAY_MS }, { correct: true }, { owner: 'other' }, { expectedRevision: -1 }])
    assert.throws(() => transitionLearningState(run.state, { ...base, ...extra }, { now: NOW, evidence: run.evidence }));
  assert.throws(() => transitionLearningState(run.state, { ...base, answer: 'x'.repeat(301) }, { now: NOW, evidence: run.evidence }), { code: 'WRITING_LEARNING_ANSWER_INVALID' });
  assert.deepEqual(run, before);
});
