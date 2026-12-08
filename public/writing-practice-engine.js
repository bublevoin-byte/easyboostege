import { GOALS, PRACTICE_VERSION } from './writing-practice-content.js';

const BLOCKS = ['checkA', 'checkB'];
const PHASES = ['lesson', 'practice', 'check', 'result'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, fields) => object(value) && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const goalById = id => GOALS.find(goal => goal.id === id);
const itemsFor = (goal, block) => goal.items.filter(item => item.phase === block);
const freshGoal = () => ({ phase: 'lesson', practiceIndex: 0, answers: {}, feedbackItemId: null, attempts: [], activeBlock: null });
export function freshPracticeState() {
  return { version: PRACTICE_VERSION, revision: 0, open: false, goalId: null,
    goals: Object.fromEntries(GOALS.map(goal => [goal.id, freshGoal()])) };
}
export function goalProgress(state, id) { return state.goals[id] || freshGoal(); }
export function trainingItems(goal, progress) {
  return goal.items.filter(item => item.phase === 'practice' || progress.attempts.some(attempt => attempt.blockId === item.phase && attempt.complete));
}
export function validAnswer(item, answer, complete = false) {
  if (item.kind === 'choice') return typeof answer === 'string'
    && ((!complete && answer === '') || item.options.some(option => option.id === answer));
  return Array.isArray(answer) && new Set(answer).size === answer.length
    && answer.every(id => item.tokens.some(token => token.id === id))
    && (complete ? answer.length === item.tokens.length : answer.length <= item.tokens.length);
}
export function evaluateItem(item, answer) {
  if (!validAnswer(item, answer, true)) return false;
  return item.kind === 'choice' ? item.correctOptionId === answer
    : item.acceptedOrders.some(order => order.every((id, index) => id === answer[index]));
}
export function solutionText(item) {
  return answerText(item, item.kind === 'choice' ? item.correctOptionId : item.acceptedOrders[0]);
}
export function answerText(item, answer) {
  if (item.kind === 'choice') return item.options.find(option => option.id === answer)?.text || '';
  return (Array.isArray(answer) ? answer : []).map(id => item.tokens.find(token => token.id === id)?.text || '')
    .join(item.answerSeparator || ' ').replace(/ +([?.!,;:])/gu, '$1');
}
const answerMap = (value, items) => object(value) && Object.entries(value).every(([id, answer]) => {
  const item = items.find(row => row.id === id); return item && validAnswer(item, answer);
});
function validAttempt(attempt, goal) {
  if (!exact(attempt, ['blockId', 'answers', 'submitted', 'helpItems', 'assisted', 'complete'])
    || !BLOCKS.includes(attempt.blockId) || typeof attempt.assisted !== 'boolean' || typeof attempt.complete !== 'boolean') return false;
  const items = itemsFor(goal, attempt.blockId);
  return answerMap(attempt.answers, items) && Array.isArray(attempt.submitted)
    && attempt.submitted.length <= items.length
    && attempt.submitted.every((id, index) => id === items[index].id && validAnswer(items[index], attempt.answers[id], true))
    && attempt.complete === (attempt.submitted.length === items.length)
    && Array.isArray(attempt.helpItems) && new Set(attempt.helpItems).size === attempt.helpItems.length
    && attempt.helpItems.every(id => items.some(item => item.id === id))
    && (attempt.helpItems.length === 0 || attempt.assisted);
}
export function validPracticeState(state) {
  if (!exact(state, ['version', 'revision', 'open', 'goalId', 'goals']) || state.version !== PRACTICE_VERSION
    || !Number.isSafeInteger(state.revision) || state.revision < 0 || typeof state.open !== 'boolean'
    || (state.goalId !== null && !goalById(state.goalId)) || !object(state.goals)
    || Object.keys(state.goals).length !== GOALS.length) return false;
  return GOALS.every(goal => {
    const row = state.goals[goal.id];
    if (!exact(row, ['phase', 'practiceIndex', 'answers', 'feedbackItemId', 'attempts', 'activeBlock'])
      || !PHASES.includes(row.phase) || !Number.isInteger(row.practiceIndex) || row.practiceIndex < 0
      || !Array.isArray(row.attempts) || row.attempts.length > BLOCKS.length
      || !row.attempts.every((attempt, index) => attempt.blockId === BLOCKS[index] && validAttempt(attempt, goal))
      || row.attempts.slice(0, -1).some(attempt => !attempt.complete)) return false;
    const practice = trainingItems(goal, row), attempt = row.attempts.find(item => item.blockId === row.activeBlock);
    if (row.practiceIndex >= practice.length || !answerMap(row.answers, practice)
      || row.feedbackItemId !== null && (row.feedbackItemId !== practice[row.practiceIndex].id
        || !validAnswer(practice[row.practiceIndex], row.answers[row.feedbackItemId], true))) return false;
    if (row.activeBlock !== (row.attempts.at(-1)?.blockId || null)) return false;
    if (row.phase === 'check' && (!attempt || attempt.complete)) return false;
    if (row.phase === 'result' && !attempt?.complete) return false;
    return true;
  });
}
function attemptResult(goal, attempt) {
  if (!attempt?.complete) return null;
  const items = itemsFor(goal, attempt.blockId).map(item => ({ item, answer: attempt.answers[item.id], correct: evaluateItem(item, attempt.answers[item.id]) }));
  return { correct: items.filter(item => item.correct).length, total: items.length, assisted: attempt.assisted, items };
}
export function practiceView(state) {
  const goal = goalById(state.goalId);
  if (!goal) return { goal: null, phase: 'menu' };
  const progress = goalProgress(state, goal.id), attempt = progress.attempts.find(row => row.blockId === progress.activeBlock) || null;
  const practiceItems = trainingItems(goal, progress);
  const item = progress.phase === 'practice' ? practiceItems[progress.practiceIndex]
    : progress.phase === 'check' ? itemsFor(goal, attempt.blockId)[attempt.submitted.length] : null;
  const answer = item ? (progress.phase === 'check' ? attempt.answers[item.id] : progress.answers[item.id]) ?? (item.kind === 'choice' ? '' : []) : null;
  const helpShown = Boolean(item && progress.phase === 'check' && attempt.helpItems.includes(item.id));
  const canStartCheck = Boolean(attempt && !attempt.complete) || progress.attempts.length < BLOCKS.length;
  const checkLabel = attempt && !attempt.complete ? 'Продолжить проверку'
    : progress.attempts.length === 0 ? 'Начать проверку без подсказок'
      : canStartCheck ? 'Новый блок без подсказок' : null;
  return { goal, progress, phase: progress.phase, item, answer, helpShown,
    feedback: Boolean(item && (progress.phase === 'practice' && progress.feedbackItemId === item.id || helpShown)),
    attempt, result: progress.phase === 'result' ? attemptResult(goal, attempt) : null,
    canStartCheck, checkLabel, practiceItems };
}
const fail = code => { throw Object.assign(new Error(code), { code }); };
function assistPending(state) {
  for (const row of Object.values(state.goals)) for (const attempt of row.attempts) if (!attempt.complete) attempt.assisted = true;
}
/** Bounded local tasks only. This reducer cannot write exam scores or server learning facts. */
export function reducePractice(state, event) {
  if (!validPracticeState(state) || !event || typeof event.type !== 'string') return fail('PRACTICE_INVALID_STATE');
  const next = structuredClone(state);
  if (event.type === 'open') {
    if (typeof event.value !== 'boolean') return fail('PRACTICE_INVALID_ACTION');
    next.open = event.value;
  } else if (event.type === 'menu') next.goalId = null;
  else if (event.type === 'select') {
    if (!goalById(event.goalId)) return fail('PRACTICE_INVALID_GOAL');
    next.goalId = event.goalId; next.open = true;
    if (next.goals[event.goalId].phase !== 'check') assistPending(next);
  } else {
    const view = practiceView(next), { goal, progress: row, item, attempt } = view;
    if (!goal) return fail('PRACTICE_NO_GOAL');
    if (event.type === 'lesson') { assistPending(next); row.phase = 'lesson'; }
    else if (event.type === 'practice') {
      assistPending(next);
      if (row.phase !== 'practice') { row.practiceIndex = 0; row.feedbackItemId = null; delete row.answers[trainingItems(goal, row)[0].id]; }
      row.phase = 'practice';
    } else if (event.type === 'startCheck') {
      if (!view.canStartCheck) return fail('PRACTICE_NO_NEW_BLOCK');
      if (!attempt || attempt.complete) {
        const blockId = BLOCKS[row.attempts.length];
        row.attempts.push({ blockId, answers: {}, submitted: [], helpItems: [], assisted: false, complete: false });
        row.activeBlock = blockId;
      }
      row.phase = 'check';
    } else if (event.type === 'answer') {
      if (!item || item.id !== event.itemId || !validAnswer(item, event.answer) || row.phase === 'practice' && row.feedbackItemId) return fail('PRACTICE_INVALID_ANSWER');
      (row.phase === 'check' ? attempt.answers : row.answers)[item.id] = structuredClone(event.answer);
    } else if (event.type === 'submit') {
      if (!item || event.itemId !== item.id || !validAnswer(item, view.answer, true)) return fail('PRACTICE_ANSWER_REQUIRED');
      if (row.phase === 'practice') row.feedbackItemId = item.id;
      else {
        attempt.submitted.push(item.id);
        attempt.complete = attempt.submitted.length === itemsFor(goal, attempt.blockId).length;
        if (attempt.complete) row.phase = 'result';
      }
    } else if (event.type === 'help') {
      if (row.phase !== 'check' || !item || item.id !== event.itemId) return fail('PRACTICE_INVALID_ACTION');
      attempt.assisted = true; if (!attempt.helpItems.includes(item.id)) attempt.helpItems.push(item.id);
    } else if (['next', 'previous', 'retryItem'].includes(event.type)) {
      if (row.phase !== 'practice') return fail('PRACTICE_INVALID_ACTION');
      if (event.type === 'next' && row.feedbackItemId !== item.id) return fail('PRACTICE_SUBMIT_FIRST');
      const pool = trainingItems(goal, row);
      if (event.type !== 'retryItem') row.practiceIndex = (row.practiceIndex + (event.type === 'next' ? 1 : -1) + pool.length) % pool.length;
      row.feedbackItemId = null; delete row.answers[pool[row.practiceIndex].id];
    } else return fail('PRACTICE_INVALID_ACTION');
  }
  next.revision++;
  if (!validPracticeState(next)) return fail('PRACTICE_INVALID_TRANSITION');
  return next;
}
