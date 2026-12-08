import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import { reviewedVocabularyContent } from '../public/vocabulary-reviewed-content.js';
import { createVocabularySessionView } from '../public/vocabulary-session-view.js';
import { clarifyVocabularyQueue, clarifyVocabularySnapshot,
  createVocabularySnapshot, restoreVocabularySnapshot } from '../public/vocabulary-runner.js';
import { applyVocabularyOutcome, buildVocabularyModuleAttempt, composeVocabularySession,
  gradeVocabularyAnswer, normalizeVocabularyWord } from '../public/vocabulary-domain.js';

const source = await fs.readFile(new URL('../public/screens/words-runtime.js', import.meta.url), 'utf8');
const owner = { username: 'learner', generation: 3 };
const oldCatalog = [
  { w: 'repair', tr: 'ремонтировать', ex: 'Repair videos and a local workshop have helped me keep several useful things out of the rubbish bin.' },
  { w: 'rather', tr: 'скорее', ex: 'I choose loose fruit rather than ready-packed portions.' },
  { w: 'reliable', tr: 'надёжный', ex: 'It is reliable.', learningContext: reviewedVocabularyContent('reliable') },
];
const task = (word, mode = 'contextual_production') => ({ id: `${word}:${mode}`, word, mode,
  introduced: false, reviewed: true });
const snapshot = (overrides = {}) => createVocabularySnapshot({
  sessionId: '10000000-0000-4000-8000-000000000001', startedAt: 1_800_000_000_000,
  queue: oldCatalog.map(item => task(item.w)), ...overrides,
}, { owner, catalog: oldCatalog });
const copy = value => JSON.parse(JSON.stringify(value));

test('reviewed cloze questions have short prompts, a Russian meaning cue and translated feedback', () => {
  for (const word of ['reliable', 'responsibility', 'environment', 'opportunity', 'volunteer', 'repair', 'rather']) {
    const content = reviewedVocabularyContent(word);
    assert.equal(content.prompt.split('_____').length, 2, word);
    assert.ok(content.prompt.split(/\s+/u).length <= 14, word);
    assert.match(content.cue, /[а-яё]/iu, word);
    assert.match(content.translation, /[а-яё]/iu, word);
    assert.match(content.answer, /^[a-z]+$/iu, word);
    assert.ok(content.accepted.includes(content.answer), word);
  }
  assert.match(reviewedVocabularyContent('rather').meaningExplanation, /Rather than.*а не/u);
  assert.deepEqual(reviewedVocabularyContent('repair').accepted, ['repair', 'fix', 'mend']);
  assert.equal(reviewedVocabularyContent('loose'), null);
});

test('new queues replace unedited cloze with ordinary production and keep authored tasks', () => {
  const queue = oldCatalog.map(item => task(item.w));
  const result = clarifyVocabularyQueue(queue, oldCatalog);
  assert.deepEqual(result.map(item => item.mode), ['english_production', 'english_production', 'contextual_production']);
  assert.equal(result[0].id, queue[0].id);
  assert.equal(result[0].contextFallback, 'unreviewed');
  assert.equal(queue[0].mode, 'contextual_production', 'do not mutate an active queue');
  assert.deepEqual(clarifyVocabularyQueue(queue, oldCatalog.map(item => ({ ...item,
    learningContext: reviewedVocabularyContent(item.w) }))).map(item => item.mode),
  ['contextual_production', 'contextual_production', 'contextual_production']);
});

test('unreviewed context never starves listening across twelve successful spaced sessions', () => {
  const item = { w: 'healthy', tr: 'здоровый', ex: 'Stay healthy.' };
  let progress = { word: item.w };
  const modes = [];
  for (let day = 0; day < 12; day++) {
    const queue = composeVocabularySession([item], { progressByWord: { healthy: progress }, contextAvailable: () => false });
    const current = queue.find(candidate => !candidate.introduced);
    modes.push(current.mode);
    progress = applyVocabularyOutcome(progress, { mode: current.mode,
      outcome: current.mode === 'russian_reveal' ? 'knew' : 'correct',
      now: 1_800_000_000_000 + day * 86_400_000, sessionId: `spaced-${day}` });
  }
  assert.deepEqual(modes.slice(0, 4), ['receptive_meaning', 'russian_reveal', 'english_production', 'listening']);
  assert.ok(progress.dimensions.listening.attempts >= 2);
  assert.equal(progress.dimensions.context.attempts, 0);
  assert.equal(progress.dimensions.context.score, 0);
  assert.equal((progress.dimensions.context.checks || []).length, 0);
  assert.equal(modes.includes('contextual_production'), false);
});

test('existing callers keep the original context-before-listening sequence by default', () => {
  const item = { w: 'reliable', tr: 'надёжный', ex: 'It is reliable.' };
  let progress = { word: item.w };
  const modes = [];
  for (let day = 0; day < 5; day++) {
    const current = composeVocabularySession([item], { progressByWord: { reliable: progress } })
      .find(candidate => !candidate.introduced);
    modes.push(current.mode);
    progress = applyVocabularyOutcome(progress, { mode: current.mode,
      outcome: current.mode === 'russian_reveal' ? 'knew' : 'correct',
      contextId: 'core:reliable:person-v1', now: 1_800_000_000_000 + day * 86_400_000,
      sessionId: `legacy-default-${day}` });
  }
  assert.deepEqual(modes, ['receptive_meaning', 'russian_reveal', 'english_production', 'contextual_production', 'listening']);
  assert.equal(composeVocabularySession([item], { forcedMode: 'listening', contextAvailable: () => false })
    .find(candidate => !candidate.introduced).mode, 'listening');
});

test('resume preserves draft and identity, converts only unanswered fallback and persists assistance', () => {
  const original = snapshot({ inputAnswer: 'repai' });
  const clarified = clarifyVocabularySnapshot(original);
  assert.equal(clarified.hinted, true);
  assert.equal(clarified.queue[0].contextFallback, 'restored');
  assert.equal(clarified.inputAnswer, 'repai');
  assert.equal(clarified.sessionId, original.sessionId);
  assert.equal(clarified.queue.length, original.queue.length);
  const persisted = createVocabularySnapshot(clarified, { owner, catalog: clarified.catalog });
  const restored = restoreVocabularySnapshot(copy(persisted), { owner });
  assert.ok(restored);
  assert.equal(restored.hinted, true);
  assert.equal(restored.queue[0].mode, 'english_production');
  assert.deepEqual(clarifyVocabularySnapshot(restored), restored, 'migration is idempotent');
  assert.deepEqual(original.events, []);
});

test('committed fallback feedback and past events are never regraded or rewritten', () => {
  const result = { outcome: 'correct', normalizedAnswer: 'repair', independentSuccess: false };
  const event = { word: 'repair', mode: 'contextual_production', outcome: 'correct',
    independentSuccess: false, introduced: false, reviewed: true };
  const original = snapshot({ phase: 'review', committed: true, reviewed: true,
    inputAnswer: 'repair', pendingResult: result, events: [event] });
  const clarified = clarifyVocabularySnapshot(original);
  assert.equal(clarified.queue[0].mode, 'contextual_production');
  assert.equal(clarified.queue[1].mode, 'english_production');
  assert.deepEqual(clarified.pendingResult, result);
  assert.deepEqual(clarified.events, [event]);
  assert.equal(clarified.hinted, undefined);
  assert.ok(createVocabularySnapshot(clarified, { owner, catalog: clarified.catalog }));
  const after = snapshot({ index: 1, inputAnswer: 'rat', events: [event] });
  const next = clarifyVocabularySnapshot(after);
  assert.equal(next.queue[0].mode, 'contextual_production');
  assert.equal(next.queue[1].contextFallback, 'restored');
  assert.equal(next.inputAnswer, 'rat');
  assert.deepEqual(next.events, [event]);
});

test('frozen revised content retains the cue and translation across reload', () => {
  const catalog = oldCatalog.map(item => ({ ...item, learningContext: reviewedVocabularyContent(item.w) }));
  const saved = createVocabularySnapshot({ sessionId: '10000000-0000-4000-8000-000000000002',
    startedAt: 1_800_000_000_000, queue: catalog.map(item => task(item.w)), hinted: true }, { owner, catalog });
  const restored = restoreVocabularySnapshot(copy(saved), { owner });
  assert.equal(restored.catalog[0].learningContext.cue, 'ремонтировать');
  assert.equal(restored.catalog[1].learningContext.translation, 'Я иду пешком, а не еду на автобусе.');
  assert.equal(restored.hinted, true);
  assert.equal(restoreVocabularySnapshot(saved, { owner: { ...owner, generation: 4 } }), null);
});

test('legacy v1 continuity is clarified only after owner/catalog validation', () => {
  const legacy = snapshot({ inputAnswer: 'repair' });
  legacy.schemaVersion = 1;
  delete legacy.catalog;
  const verified = restoreVocabularySnapshot(legacy, { owner, catalog: oldCatalog });
  assert.ok(verified);
  const clarified = clarifyVocabularySnapshot(verified, oldCatalog);
  const frozen = createVocabularySnapshot(clarified, { owner, catalog: oldCatalog });
  assert.equal(frozen.schemaVersion, 2);
  assert.equal(frozen.inputAnswer, 'repair');
  assert.equal(frozen.hinted, true);
  assert.equal(frozen.queue[0].mode, 'english_production');
  assert.equal(restoreVocabularySnapshot(legacy, { owner: { ...owner, username: 'other' }, catalog: oldCatalog }), null);
});

function renderView(item, mode = 'contextual_production') {
  const view = createVocabularySessionView({ escapeHtml: value => String(value), decoration: () => '',
    badge: () => '', speaker: () => '', handlerValue: value => value, requestFrame: () => {},
    setPrimaryAction: () => {} });
  const card = {}, options = {};
  view.renderTask(card, options, { task: task(item.w, mode), item, token: 1,
    contextPrompt: item.learningContext?.prompt });
  return { view, card, options };
}

test('learner sees a meaning cue and one-word instruction, not the English answer', () => {
  for (const word of ['repair', 'rather', 'volunteer']) {
    const item = { w: word, tr: 'значение', learningContext: reviewedVocabularyContent(word) };
    const { card } = renderView(item);
    assert.match(card.innerHTML, /Вспомни слово по смыслу/u);
    assert.match(card.innerHTML, /Впиши одно английское слово/u);
    assert.match(card.innerHTML, /Одно слово по-английски/u);
    assert.ok(card.innerHTML.includes(item.learningContext.cue));
    assert.equal(card.innerHTML.includes(item.learningContext.answer), false, word);
    assert.equal(card.innerHTML.includes(item.learningContext.translation), false, 'translation is post-answer');
  }
});

test('rather introduction explains the whole phrase before recall', () => {
  const { card } = renderView({ w: 'rather', tr: 'скорее', ex: 'I walk rather than take the bus.',
    learningContext: reviewedVocabularyContent('rather') }, 'introduction');
  assert.match(card.innerHTML, /Rather than значит «а не»/u);
});

function submit(answer, { hinted = false } = {}) {
  const current = task('repair');
  const item = { w: 'repair', tr: 'ремонтировать', learningContext: reviewedVocabularyContent('repair') };
  const input = { value: answer, dataset: {} };
  const messages = [];
  let recorded;
  const context = vm.createContext({ WQ: [current], WI: 0, W_TASK_HINTED: hinted,
    document: { getElementById: () => input }, wSessionItem: () => item, wTokenCurrent: () => true,
    gradeVocabularyAnswer, normalizeVocabularyWord, wBase: value => value,
    wRecordSessionOutcome: (givenTask, givenItem, result) => { recorded = result; return true; },
    toast: value => messages.push(value),
  });
  vm.runInContext(source.slice(source.indexOf('function wSubmitSession('), source.indexOf('function wNotKnown(')), context);
  context.wSubmitSession(1);
  return { recorded, messages, input };
}

test('repair synonyms are accepted but do not certify recalling the target word', () => {
  for (const answer of ['repair', 'fix', 'mend']) {
    const { recorded } = submit(answer);
    assert.equal(recorded.outcome, 'correct', answer);
    assert.equal(recorded.independentSuccess, answer === 'repair');
    assert.equal(recorded.alternative === true, answer !== 'repair');
    const progress = applyVocabularyOutcome({ word: 'repair' }, { mode: 'contextual_production',
      outcome: recorded.outcome, assisted: !recorded.independentSuccess, alternative: recorded.alternative,
      contextId: 'core:repair:bike-v1', sessionId: 'new-session', now: 1_800_000_000_000 });
    assert.equal((progress.dimensions.context.checks || []).length, answer === 'repair' ? 1 : 0);
  }
  assert.equal(submit('repair', { hinted: true }).recorded.independentSuccess, false);
});

test('empty or full-sentence input asks for one word without saving an error', () => {
  for (const answer of ['', '  ', 'I repair my bike']) {
    const result = submit(answer);
    assert.equal(result.recorded, undefined);
    assert.equal(result.input.dataset.done, undefined);
    assert.equal(result.messages.length, 1);
  }
});

test('hint marking is synchronous, saved, and cannot be undone by closing the hint', () => {
  let saved = 0;
  let notices = 0;
  const host = { querySelector: () => notices ? {} : null, insertAdjacentHTML: () => { notices++; } };
  const context = vm.createContext({ W_TASK_HINTED: false, W_VIEW: 'practice',
    wTokenCurrent: token => token === 7, wArea: () => ({ dataset: { sessionPhase: 'task' } }),
    document: { querySelector: () => host }, wPersistSession: () => { saved++; },
  });
  vm.runInContext(source.slice(source.indexOf('function wMarkHelp('), source.indexOf("document.addEventListener('aisy:word-help'")), context);
  context.wMarkHelp(6);
  assert.equal(context.W_TASK_HINTED, false);
  context.wMarkHelp(7);
  assert.equal(context.W_TASK_HINTED, true);
  assert.equal(saved, 1);
  context.wMarkHelp(7);
  assert.equal(context.W_TASK_HINTED, true);
  assert.equal(notices, 1);
  assert.match(source, /<summary onclick="wMarkHelp\('\+token\+'\)">Подсказка/u,
    'click marks before a later toggle event or a fast Verify click');
});

test('context feedback shows translation and explanation even after an independent answer', () => {
  const item = { w: 'repair', tr: 'ремонтировать', learningContext: reviewedVocabularyContent('repair') };
  const { view, card, options } = renderView(item);
  const previous = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try { view.renderFeedback(card, options, task('repair'), item,
    { outcome: 'correct', normalizedAnswer: 'repair', independentSuccess: true }, 1); }
  finally { if (previous) globalThis.document = previous; else delete globalThis.document; }
  assert.ok(card.innerHTML.includes(item.learningContext.translation));
  assert.ok(card.innerHTML.includes(item.learningContext.prompt.replace('_____', 'repair')));
  assert.equal(card.innerHTML.includes('<details class="vocab-feedback-more">'), false);
});

test('adaptive fallback preserves its assigned plan through reload and submits only production evidence', async () => {
  const catalog = [{ w: 'healthy', tr: 'здоровый', t: 7, ex: 'Stay healthy.' }];
  let launched;
  const context = vm.createContext({ S: { wday: 'today', srs: {} }, reviewedVocabularyContent,
    wMigrate() {}, wMergeAi() {}, todayStr: () => 'today', wOwnerCatalog: () => catalog,
    wordModule: { buildDailyQueue: pool => pool }, toast() {}, wSync() {},
    wBeginSession: (items, forcedMode) => { launched = { items, forcedMode }; },
  });
  vm.runInContext(source.slice(source.indexOf('function launchVocabularyPractice('), source.indexOf('function wBadge(')), context);
  assert.equal(context.launchVocabularyPractice('contextual_production', 7), true);
  assert.equal(launched.forcedMode, 'english_production');
  assert.equal(context.W_ADAPTIVE_MODE, 'contextual_production');
  const assigned = 'vocabulary_context_topic_7';
  assert.equal(context.W_ADAPTIVE_ACTIVITY, assigned);
  const queue = composeVocabularySession(launched.items, { forcedMode: launched.forcedMode });
  const events = [
    { word: 'healthy', mode: 'introduction', introduced: true, reviewed: false },
    { word: 'healthy', mode: 'english_production', outcome: 'correct', independentSuccess: true,
      introduced: false, reviewed: false },
  ];
  const saved = createVocabularySnapshot({ sessionId: '10000000-0000-4000-8000-000000000003',
    startedAt: Date.now() - 45_000, queue, index: queue.length, phase: 'summary', events,
    summarySaved: true, adaptiveMode: context.W_ADAPTIVE_MODE, adaptiveActivity: assigned }, { owner, catalog });
  const restored = restoreVocabularySnapshot(copy(saved), { owner });
  assert.ok(restored, 'identity must remain valid for the existing runner contract');
  let submitted;
  const reportContext = vm.createContext({ S: { vocabularyRunner: restored }, SRV: true, TOKEN: 'synthetic',
    W_REPORT_PENDING: null, W_SESSION_ATTEMPT_ID: restored.sessionId,
    currentOwnerBinding: () => owner, wSameOwner: (left, right) => left.username === right.username && left.generation === right.generation,
    buildVocabularyModuleAttempt, save() {}, wRefreshRewards() {},
    completeAdaptiveModuleActivity: async value => { submitted = value; return { queued: true }; },
  });
  vm.runInContext(source.slice(source.indexOf('function wReportSessionAttempt('), source.indexOf('function wAcceptAdaptiveCompletion(')), reportContext);
  assert.equal(await reportContext.wReportSessionAttempt(), true);
  assert.equal(submitted.activityId, assigned);
  assert.equal(submitted.metadata.productionAttempts, 1);
  assert.equal(submitted.metadata.productionCorrect, 1);
  assert.equal(submitted.metadata.contextAttempts, 0);
  assert.equal(submitted.metadata.contextCorrect, 0);
  assert.equal(reportContext.S.vocabularyRunner.moduleAttemptReported, true);
});
