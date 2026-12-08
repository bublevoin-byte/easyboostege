import { CONTENT_STATUS, CONTENT_VERSION, GOAL_ID, REPEAT_DELAY_MS, getCatalog,
  gradeLearningAnswer, normalizeLearningAnswer } from './catalog.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const phases = new Set(['lesson', 'practice', 'correction', 'control', 'delayed_control', 'result']);
const clone = (value) => structuredClone(value);
const canonicalFamily = (value) => ['building-location', 'animal-location'].includes(value) ? 'location' : value;
function effectiveDue(state, evidence) {
  const values = [state?.dueAt, evidence?.dueAt].filter((value) => Number.isSafeInteger(value) && value >= 0);
  return values.length ? Math.max(...values) : null;
}
function standaloneQuestion(answer, quote) {
  let offset = answer.indexOf(quote);
  while (offset >= 0) {
    const before = answer.slice(0, offset), end = offset + quote.length;
    const sentenceBoundary = Math.max(before.lastIndexOf('.'), before.lastIndexOf('?'), before.lastIndexOf('!'));
    const prefix = before.slice(sentenceBoundary + 1);
    const linePrefix = before.slice(before.lastIndexOf('\n') + 1).trim();
    const startsLine = /^["'“‘(\s]*$/u.test(linePrefix);
    const noEarlierWords = /^["'“‘(\s]*$/u.test(prefix);
    const prior = prefix.slice(0, Math.max(0, prefix.length - linePrefix.length)).trim();
    const greeting = /^(?:dear|hi|hello)\s+[a-z][a-z '\-]{0,80},?$/iu.test(prior);
    const questionEnd = quote.trim().endsWith('?') || /^\s*\?/u.test(answer.slice(end));
    if (questionEnd && (noEarlierWords || startsLine && greeting)) return true;
    offset = answer.indexOf(quote, offset + 1);
  }
  return false;
}
function supportedBe(subject, verb) {
  const pronouns = { i: 'am', he: 'is', she: 'is', it: 'is', you: 'are', we: 'are', they: 'are' };
  if (pronouns[subject]) return pronouns[subject] === verb;
  const matched = /^(?:my|your|his|her|our|their|the|this|that|these|those|a|an) (?:(?:new|old|little|big|small|young|red|blue|favourite|favorite) )?(dog|cat|brother|sister|friend|teacher|classroom|class|jacket|coat|car|book|house|dogs|cats|brothers|sisters|friends|teachers|classrooms|classes|jackets|coats|cars|books|houses)$/u.exec(subject);
  if (!matched) return false;
  const plural = ['dogs', 'cats', 'brothers', 'sisters', 'friends', 'teachers', 'classrooms', 'classes',
    'jackets', 'coats', 'cars', 'books', 'houses'].includes(matched[1]);
  if (/^(?:this|that|a|an) /u.test(subject) && plural) return false;
  if (/^(?:these|those) /u.test(subject) && !plural) return false;
  return verb === (plural ? 'are' : 'is');
}
function failure(code, status = 409) { return Object.assign(new Error(code), { code, status }); }
function validNow(now) { if (!Number.isSafeInteger(now) || now < 0) throw failure('WRITING_LEARNING_CLOCK_INVALID', 503); }
function evidenceBase(previous = {}, now = 0) {
  previous ||= {};
  return { goalId: GOAL_ID, contentVersion: CONTENT_VERSION, contentStatus: CONTENT_STATUS,
    stage: ['independent_application', 'retained_application'].includes(previous.stage) ? previous.stage : 'participation',
    participationCount: Math.max(0, Number(previous.participationCount) || 0),
    initialIndependentSuccess: previous.initialIndependentSuccess === true,
    delayedIndependentSuccess: previous.delayedIndependentSuccess === true,
    teachingEpoch: Number.isSafeInteger(previous.teachingEpoch) && previous.teachingEpoch >= 0 ? previous.teachingEpoch : 0,
    dueAt: Number.isSafeInteger(previous.dueAt) ? previous.dueAt : null,
    lastResult: previous.lastResult ? clone(previous.lastResult) : null,
    exposedFamilies: [...new Set((Array.isArray(previous.exposedFamilies) ? previous.exposedFamilies : []).filter((value) => typeof value === 'string').map(canonicalFamily))],
    updatedAt: now };
}
export function sourceContext(attempt) {
  if (!attempt || attempt.status !== 'completed' || (attempt.task_type ?? attempt.taskType) !== 'writing_37'
    || !Number.isSafeInteger(Number(attempt.id ?? attempt.attemptId)) || Number(attempt.id ?? attempt.attemptId) < 1) return null;
  const answer = String(attempt.evaluated_answer ?? attempt.answer ?? '');
  for (const error of Array.isArray(attempt.review?.errors) ? attempt.review.errors : []) {
    if (error?.kind !== 'err' || typeof error.wrong !== 'string' || typeof error.right !== 'string'
      || error.wrong.length > 250 || !answer.includes(error.wrong) || !standaloneQuestion(answer, error.wrong)) continue;
    const wrong = normalizeLearningAnswer(error.wrong);
    const matched = /^(how old|how tall|where|what colou?r) ([a-z][a-z '\-]{0,150}) (am|is|are)$/u.exec(wrong);
    if (!matched || !supportedBe(matched[2], matched[3])) continue;
    const correction = `${matched[1]} ${matched[3]} ${matched[2]}`;
    if (normalizeLearningAnswer(error.right) !== correction) continue;
    const family = matched[1] === 'how old' ? 'age' : matched[1] === 'how tall' ? 'height'
      : matched[1] === 'where' ? 'location' : 'colour';
    return { attemptId: Number(attempt.id ?? attempt.attemptId), taskId: String(attempt.task_id ?? attempt.taskId ?? attempt.source_task_ref ?? ''),
      quote: error.wrong, correction: error.right, goalId: GOAL_ID, contentVersion: CONTENT_VERSION, family };
  }
  return null;
}
export function learningEvidenceOnStart(previous, { now, source }) {
  validNow(now);
  if (source?.goalId !== GOAL_ID || typeof source.family !== 'string') throw failure('WRITING_LEARNING_SOURCE_INVALID', 422);
  const evidence = evidenceBase(previous, now);
  evidence.teachingEpoch += 1;
  evidence.dueAt = Math.max(evidence.dueAt || 0, now + REPEAT_DELAY_MS);
  evidence.exposedFamilies = [...new Set([...evidence.exposedFamilies, canonicalFamily(source.family)])];
  return evidence;
}
export function createLearningState({ id, source, now, previousEvidence = {} }) {
  validNow(now);
  if (!UUID.test(String(id)) || source?.goalId !== GOAL_ID || source.contentVersion !== CONTENT_VERSION
    || !Number.isSafeInteger(source.attemptId) || source.attemptId < 1) throw failure('WRITING_LEARNING_SOURCE_INVALID', 422);
  const evidence = evidenceBase(previousEvidence, now);
  return { id, revision: 0, goalId: GOAL_ID, contentVersion: CONTENT_VERSION, contentStatus: CONTENT_STATUS,
    sourceAttemptId: source.attemptId, source: clone(source), phase: 'lesson', createdAt: now, updatedAt: now,
    practiceIndex: 0, feedback: null, waitingContinue: false, participated: false, block: null,
    trainingEpoch: evidence.teachingEpoch,
    result: null, dueAt: evidence.dueAt, exposedFamilies: [...new Set([...evidence.exposedFamilies, canonicalFamily(source.family)])],
    priorInitialSuccess: evidence.initialIndependentSuccess };
}
function assertState(state) {
  if (!state || !UUID.test(String(state.id)) || state.goalId !== GOAL_ID || state.contentVersion !== CONTENT_VERSION
    || !phases.has(state.phase) || !Number.isSafeInteger(state.revision) || state.revision < 0
    || !Array.isArray(state.exposedFamilies)) throw failure('WRITING_LEARNING_STATE_UNAVAILABLE', 503);
}
function available(state, evidence, pool) {
  const seen = new Set([...state.exposedFamilies, ...evidence.exposedFamilies].map(canonicalFamily));
  return pool.filter((task) => !seen.has(canonicalFamily(task.family)));
}
function startBlock(state, evidence, kind) {
  const pool = kind === 'delayed' ? getCatalog().delayed : getCatalog().initial;
  const selected = available(state, evidence, pool).slice(0, 3);
  if (selected.length < 3) throw failure('WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED');
  // Fence previously saved explanations while this independent block is issued.
  evidence.teachingEpoch += 1;
  state.block = { kind, itemIds: selected.map((task) => task.id), answers: [], helpUsed: false, fresh: true,
    teachingEpoch: evidence.teachingEpoch };
  state.phase = kind === 'delayed' ? 'delayed_control' : 'control';
  state.feedback = null; state.waitingContinue = false; state.result = null;
  state.exposedFamilies = [...new Set([...state.exposedFamilies, ...selected.map((task) => task.family)])];
  evidence.exposedFamilies = [...new Set([...evidence.exposedFamilies, ...state.exposedFamilies])];
}
function taskFor(id) {
  const task = [...getCatalog().practice, ...getCatalog().initial, ...getCatalog().delayed].find((entry) => entry.id === id);
  if (!task) throw failure('WRITING_LEARNING_STATE_UNAVAILABLE', 503);
  return task;
}
function resultItems(state) {
  return state.block.itemIds.map((id, index) => {
    const task = taskFor(id), answer = state.block.answers[index];
    return { id, prompt: task.prompt, answer, ...gradeLearningAnswer(task, answer) };
  });
}
function finishBlock(state, evidence, now) {
  const items = resultItems(state), correct = items.filter((item) => item.outcome === 'correct').length;
  const uncertain = items.some((item) => item.outcome === 'uncertain');
  const independent = correct === 3 && !state.block.helpUsed && state.block.fresh === true;
  const retained = independent && state.block.kind === 'delayed' && state.priorInitialSuccess;
  const kind = retained ? 'retained_application' : independent ? 'independent_application'
    : state.block.helpUsed && correct === 3 ? 'assisted_application' : uncertain ? 'uncertain' : 'not_yet';
  state.result = { kind, correct, total: 3, assisted: state.block.helpUsed, independent };
  if (independent) evidence.initialIndependentSuccess = true;
  if (retained) evidence.delayedIndependentSuccess = true;
  if (evidence.delayedIndependentSuccess) evidence.stage = 'retained_application';
  else if (evidence.initialIndependentSuccess) evidence.stage = 'independent_application';
  evidence.lastResult = clone(state.result);
  // Publishing the block's explanations is teaching for other concurrent controls.
  evidence.teachingEpoch += 1; state.trainingEpoch = evidence.teachingEpoch;
  evidence.dueAt = Math.max(evidence.dueAt || 0, now + REPEAT_DELAY_MS);
  state.dueAt = evidence.dueAt; state.phase = 'result'; state.feedback = null;
}
export function transitionLearningState(input, event, { now, evidence: previousEvidence = {} }) {
  validNow(now); assertState(input);
  if (!event || !UUID.test(String(event.eventId)) || !Number.isSafeInteger(event.expectedRevision)
    || !['continue', 'answer', 'help', 'start_delayed'].includes(event.type)
    || Object.keys(event).some((key) => !['eventId', 'expectedRevision', 'type', 'answer'].includes(key)))
    throw failure('WRITING_LEARNING_EVENT_INVALID', 422);
  if (event.expectedRevision !== input.revision) throw failure('WRITING_LEARNING_REVISION_CONFLICT');
  if (event.type !== 'answer' && Object.hasOwn(event, 'answer')) throw failure('WRITING_LEARNING_EVENT_INVALID', 422);
  const state = clone(input), evidence = evidenceBase(previousEvidence, now);
  const teaching = ['lesson', 'practice', 'correction'].includes(input.phase)
    || event.type === 'help' || event.type === 'continue' && input.phase === 'result';
  if (teaching) evidence.teachingEpoch += 1;
  if (teaching) state.trainingEpoch = evidence.teachingEpoch;
  if (['control', 'delayed_control'].includes(state.phase)
    && (state.block?.teachingEpoch ?? 0) !== evidence.teachingEpoch) state.block.helpUsed = true;
  if (event.type === 'start_delayed') {
    const dueAt = effectiveDue(state, evidence);
    if (state.phase !== 'result' || !Number.isSafeInteger(dueAt) || now < dueAt)
      throw failure('WRITING_LEARNING_REPEAT_NOT_DUE');
    state.priorInitialSuccess = evidence.initialIndependentSuccess;
    startBlock(state, evidence, 'delayed');
  } else if (event.type === 'help') {
    if (!['lesson', 'practice', 'correction', 'control', 'delayed_control', 'result'].includes(state.phase))
      throw failure('WRITING_LEARNING_EVENT_NOT_ALLOWED');
    if (state.block && ['control', 'delayed_control'].includes(state.phase)) state.block.helpUsed = true;
    else if (['practice', 'correction'].includes(state.phase)) {
      state.feedback = { outcome: 'uncertain', title: 'Подсказка для тренировки', explanation: getCatalog().rule,
        correctAnswer: state.phase === 'correction' ? state.source.correction : getCatalog().practice[state.practiceIndex].answers[0] };
      if (state.phase === 'correction') state.waitingContinue = false;
    }
  } else if (event.type === 'continue') {
    if (state.phase === 'lesson') { state.phase = 'practice'; state.practiceIndex = 0; }
    else if (state.phase === 'practice' && state.waitingContinue) {
      state.practiceIndex += 1; state.feedback = null; state.waitingContinue = false;
      if (state.practiceIndex >= getCatalog().practice.length) state.phase = 'correction';
    } else if (state.phase === 'correction' && state.waitingContinue && state.feedback?.outcome === 'correct') startBlock(state, evidence, 'initial');
    else if (state.phase === 'result') {
      if (available(state, evidence, getCatalog().initial).length < 3) throw failure('WRITING_LEARNING_FRESH_CONTENT_EXHAUSTED');
      state.phase = 'lesson'; state.practiceIndex = 0; state.feedback = null; state.waitingContinue = false; state.result = null;
    } else throw failure('WRITING_LEARNING_EVENT_NOT_ALLOWED');
  } else {
    if (typeof event.answer !== 'string' || !event.answer.trim() || event.answer.length > 300)
      throw failure('WRITING_LEARNING_ANSWER_INVALID', 422);
    if (!['practice', 'correction', 'control', 'delayed_control'].includes(state.phase)
      || state.waitingContinue) throw failure('WRITING_LEARNING_EVENT_NOT_ALLOWED');
    if (!state.participated) { state.participated = true; evidence.participationCount += 1; }
    if (state.phase === 'practice') {
      const task = getCatalog().practice[state.practiceIndex];
      state.feedback = gradeLearningAnswer(task, event.answer); state.waitingContinue = true;
      state.exposedFamilies = [...new Set([...state.exposedFamilies, task.family])];
    } else if (state.phase === 'correction') {
      state.feedback = gradeLearningAnswer({ answers: [state.source.correction], wrong: [state.source.quote],
        explanation: getCatalog().rule }, event.answer);
      state.correctionAnswer = event.answer.trim(); state.waitingContinue = state.feedback.outcome === 'correct';
    } else {
      if (!state.block || state.block.answers.length >= 3) throw failure('WRITING_LEARNING_STATE_UNAVAILABLE', 503);
      state.block.answers.push(event.answer.trim());
      if (state.block.answers.length === 3) finishBlock(state, evidence, now);
    }
  }
  // New teaching/help resets the observation interval without erasing historical success.
  if (teaching) {
    evidence.dueAt = Math.max(evidence.dueAt || 0, now + REPEAT_DELAY_MS);
    state.dueAt = evidence.dueAt;
  }
  evidence.exposedFamilies = [...new Set([...evidence.exposedFamilies, ...state.exposedFamilies])];
  state.revision += 1; state.updatedAt = now; evidence.updatedAt = now;
  return { state, evidence };
}
export function learningSessionDto(state, { now, evidence = {} }) {
  validNow(now); assertState(state);
  const catalog = getCatalog(), control = ['control', 'delayed_control'].includes(state.phase);
  const currentEvidence = evidenceBase(evidence, now), dueAt = effectiveDue(state, currentEvidence);
  const locked = !control && Object.hasOwn(evidence, 'teachingEpoch')
    && (state.trainingEpoch ?? 0) !== currentEvidence.teachingEpoch;
  const helped = control && (state.block.helpUsed || Object.hasOwn(evidence, 'teachingEpoch')
    && (state.block.teachingEpoch ?? 0) !== currentEvidence.teachingEpoch);
  if (locked) return {
    contractVersion: 'writing-learning-session-v1', id: state.id, revision: state.revision,
    goalId: GOAL_ID, contentVersion: CONTENT_VERSION, contentStatus: CONTENT_STATUS,
    sourceAttemptId: state.sourceAttemptId, phase: state.phase, contentLocked: true,
    currentItem: { id: 'saved-material', kind: state.phase, prompt: 'Сохранённый материал',
      instruction: 'Открытие объяснения будет учтено как помощь для текущих проверок этой темы.' },
    feedback: null, result: null, source: null, dueAt, helpUsed: false,
    canStartDelayed: state.phase === 'result' && Number.isSafeInteger(dueAt) && now >= dueAt
      && available(state, currentEvidence, catalog.delayed).length >= 3,
    canContinue: state.phase === 'result' && available(state, currentEvidence, catalog.initial).length >= 3,
    message: 'Объяснение сохранено. Открой его отдельным действием или начни доступное повторение без подсказок.',
  };
  let currentItem = null;
  if (state.phase === 'lesson') currentItem = { id: 'lesson-be', kind: 'lesson', prompt: catalog.title,
    instruction: 'Разберём один приём, затем проверим его на новых заданиях.', rule: catalog.rule, example: clone(catalog.example) };
  else if (state.phase === 'practice') {
    const task = catalog.practice[state.practiceIndex];
    currentItem = { id: task.id, kind: 'practice', prompt: task.prompt, instruction: 'Это тренировка: подсказки разрешены.', placeholder: 'Напиши вопрос по-английски' };
  } else if (state.phase === 'correction') currentItem = { id: 'source-correction', kind: 'correction',
    prompt: state.source.quote, instruction: 'Исправь свой фрагмент. Общий балл письма от этого не меняется.', placeholder: 'Твой вариант исправления' };
  else if (control) {
    const task = taskFor(state.block.itemIds[state.block.answers.length]);
    currentItem = { id: task.id, kind: state.phase, prompt: task.prompt,
      instruction: `Задание ${state.block.answers.length + 1} из 3. Разбор ответов появится после всего блока.`, placeholder: 'Твой самостоятельный вопрос' };
    if (helped) { currentItem.rule = catalog.rule; currentItem.example = clone(catalog.example); }
  }
  const result = state.phase === 'result' ? { ...clone(state.result), items: resultItems(state),
    scopeNotice: 'Результат относится только к этим авторским заданиям пилота. Он не повышает общий балл за письмо или прогноз ЕГЭ; содержание ещё ожидает методическую приёмку.' } : null;
  const visibleSource = control && !helped ? null : { quote: state.source.quote, correction: state.source.correction,
    ...(state.correctionAnswer ? { learnerCorrection: state.correctionAnswer } : {}) };
  return { contractVersion: 'writing-learning-session-v1', id: state.id, revision: state.revision,
    goalId: GOAL_ID, contentVersion: CONTENT_VERSION, contentStatus: CONTENT_STATUS,
    sourceAttemptId: state.sourceAttemptId, phase: state.phase, currentItem,
    feedback: control ? null : state.feedback ? clone(state.feedback) : null, result, source: visibleSource,
    dueAt, helpUsed: control ? Boolean(helped) : state.result?.assisted === true,
    canStartDelayed: state.phase === 'result' && Number.isSafeInteger(dueAt) && now >= dueAt
      && available(state, currentEvidence, catalog.delayed).length >= 3,
    canContinue: state.phase === 'lesson' || state.waitingContinue === true
      || (state.phase === 'result' && available(state, currentEvidence, catalog.initial).length >= 3),
    message: helped ? 'По этой теме была открыта помощь или тренировка: этот блок теперь считается тренировкой.' : null };
}
export function learningProgressDto(previous, { now }) {
  validNow(now); const evidence = evidenceBase(previous, now);
  return { contractVersion: 'writing-learning-progress-v1', ...evidence,
    scopeNotice: 'Наблюдения по узкой цели в пилоте. Участие и ответы с помощью отделены от самостоятельных ответов; прогноз балла ЕГЭ не рассчитывается.' };
}
