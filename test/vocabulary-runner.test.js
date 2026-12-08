import assert from 'node:assert/strict';
import test from 'node:test';
import { composeVocabularySession, reinsertVocabularyFailure } from '../public/vocabulary-domain.js';
import { createVocabularySnapshot, restoreVocabularySnapshot } from '../public/vocabulary-runner.js';

const owner = { username: 'learner@example.test', generation: 3 };
const catalog = [
  { w: 'to achieve', tr: 'достигать', ex: 'You can achieve your goals.', p: 'v', t: 2 },
  { w: 'skill', tr: 'навык', ex: 'Writing is a useful skill.', p: 'n', t: 2 },
  { w: 'career', tr: 'карьера', ex: 'She has a successful career.', p: 'n', t: 3 },
];
const options = { owner, catalog };
const base = (overrides = {}) => ({ sessionId: '81026cd3-1234-4567-9876-192020304050', startedAt: 1_800_000_000_000,
  queue: composeVocabularySession(catalog), ...overrides });
const copy = (value) => JSON.parse(JSON.stringify(value));
const introduction = (word) => ({ word, mode: 'introduction', introduced: true, reviewed: false });
const result = { outcome: 'correct', normalizedAnswer: 'достигать', independentSuccess: false };
const recognitionEvent = (word = 'achieve', outcome = 'correct') => ({ word, mode: 'receptive_meaning', outcome,
  independentSuccess: false, introduced: false, reviewed: false });

test('fresh actual composed session round-trips as an independent owner-bound local snapshot', () => {
  const input = base();
  const snapshot = createVocabularySnapshot(input, options);
  assert.ok(snapshot);
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.queue[0].word, 'achieve');
  assert.equal(snapshot.phase, 'task');
  assert.deepEqual(restoreVocabularySnapshot(copy(snapshot), options), snapshot);
  input.queue[0].word = 'changed';
  owner.unrelated = 'not saved';
  assert.equal(snapshot.queue[0].word, 'achieve');
  assert.deepEqual(snapshot.owner, { username: 'learner@example.test', generation: 3 });
  delete owner.unrelated;
});

test('fingerprint follows canonical catalog content, independent of ordering and metadata', () => {
  const snapshot = createVocabularySnapshot(base(), options);
  snapshot.schemaVersion=1;delete snapshot.catalog;
  const rearranged = catalog.toReversed().map((item) => ({ ...item, loadedAt: Date.now(), voice: { revision: 9 } }));
  assert.ok(restoreVocabularySnapshot(snapshot, { owner, catalog: rearranged }));
  const formatted = catalog.map((item) => ({ ...item, w: `  ${item.w.toUpperCase()}  `, ex: ` ${item.ex} ` }));
  assert.ok(restoreVocabularySnapshot(snapshot, { owner, catalog: formatted }));
  for (const field of ['w', 'tr', 'ex']) {
    const changed = copy(catalog);
    changed[0][field] += ' changed';
    assert.equal(restoreVocabularySnapshot(snapshot, { owner, catalog: changed }), null, field);
  }
  assert.equal(restoreVocabularySnapshot(snapshot, { owner, catalog: catalog.slice(0, 2) }), null);
  assert.equal(createVocabularySnapshot(base(), { owner, catalog: catalog.concat({ ...catalog[0], tr: 'другой перевод' }) }), null);
});

test('a frozen running session survives unrelated personal dictionary additions and content edits',()=>{
  const snapshot=createVocabularySnapshot(base({inputAnswer:'my draft'}),options);
  const changed=catalog.map(item=>({...item,tr:'updated translation'})).concat({w:'friend',tr:'друг',ex:'My friend.'});
  const resumed=restoreVocabularySnapshot(snapshot,{owner,catalog:changed});
  assert.equal(resumed.inputAnswer,'my draft');
  assert.equal(resumed.catalog[0].tr,catalog[0].tr);
  assert.equal(resumed.catalog.length,catalog.length);
  const corrupt=copy(snapshot);corrupt.catalog[0].tr='tampered';
  assert.equal(restoreVocabularySnapshot(corrupt,options),null);
});

test('owner identity and generation are checked on create and restore', () => {
  const snapshot = createVocabularySnapshot(base(), options);
  for (const foreignOwner of [{ ...owner, username: 'other@example.test' }, { ...owner, generation: 4 },
    { ...owner, generation: '3' }, { ...owner, generation: -1 }, null]) {
    assert.equal(restoreVocabularySnapshot(snapshot, { owner: foreignOwner, catalog }), null);
  }
  assert.equal(createVocabularySnapshot({ ...base(), owner: { ...owner, generation: 2 } }, options), null);
});

test('recognition answer and review preserve a committed grade without regrading or adding evidence', () => {
  const snapshot = createVocabularySnapshot(base({ index: 1, phase: 'answer', committed: true,
    selectedChoice: 'достигать', pendingResult: { ...result, dimensions: { spelling: { score: 100 } }, score: 100 },
    events: [introduction('achieve'), recognitionEvent()], masteryVersion: 999 }), options);
  assert.ok(snapshot);
  assert.deepEqual(snapshot.pendingResult, result);
  assert.equal('masteryVersion' in snapshot, false);
  const restored = restoreVocabularySnapshot(copy(snapshot), options);
  assert.deepEqual(restored, snapshot);
  assert.equal(restored.events.length, 2, 'restoration must not append another attempt');
  const review = createVocabularySnapshot({ ...snapshot, phase: 'review', reviewed: true }, options);
  assert.ok(review);
  assert.equal(review.pendingResult.outcome, 'correct');
  const forged = copy(snapshot);
  forged.pendingResult.independentSuccess = true;
  forged.events[1].independentSuccess = true;
  assert.equal(restoreVocabularySnapshot(forged, options), null, 'guided recognition cannot claim objective success');
});

test('typed draft and Russian reveal/self-rating continue at their exact phase', () => {
  const queue = composeVocabularySession(catalog.slice(0, 1), { forcedMode: 'russian_reveal' });
  const draft = createVocabularySnapshot(base({ queue, index: 1, events: [introduction('achieve')],
    inputAnswer: '  мой черновик\n', phase: 'task' }), options);
  assert.equal(draft.inputAnswer, '  мой черновик\n');
  const revealed = createVocabularySnapshot({ ...draft, phase: 'answer', reviewed: true, selectedRating: 'almost' }, options);
  assert.ok(revealed);
  assert.equal(restoreVocabularySnapshot(copy(revealed), options).selectedRating, 'almost');
  const rated = createVocabularySnapshot({ ...revealed, phase: 'review', committed: true,
    pendingResult: { outcome: 'almost', normalizedAnswer: 'мой черновик', independentSuccess: false, requiresSelfRating: false },
    events: [...revealed.events, { word: 'achieve', mode: 'russian_reveal', outcome: 'almost',
      independentSuccess: false, introduced: false, reviewed: false }] }, options);
  assert.ok(rated);
  assert.equal(restoreVocabularySnapshot(copy(rated), options).pendingResult.outcome, 'almost');
});

test('objective grade survives restore even when a later grader might classify differently', () => {
  const queue = composeVocabularySession(catalog.slice(0, 1), { forcedMode: 'english_production' });
  const snapshot = createVocabularySnapshot(base({ queue, index: 1, phase: 'review', committed: true,
    inputAnswer: 'achieve', pendingResult: { outcome: 'incorrect', normalizedAnswer: 'achieve', independentSuccess: false },
    events: [introduction('achieve'), { word: 'achieve', mode: 'english_production', outcome: 'incorrect',
      independentSuccess: false, introduced: false, reviewed: false }] }), options);
  assert.ok(snapshot);
  assert.equal(restoreVocabularySnapshot(copy(snapshot), options).pendingResult.outcome, 'incorrect');
});

test('a valid alternative answer remains acknowledged after reload without target-word credit', () => {
  const item = { w: 'reliable', tr: 'надёжный', ex: 'Is this website reliable?' };
  const queue = composeVocabularySession([item], { forcedMode: 'english_production' });
  const scoped = { owner, catalog: [item] };
  const snapshot = createVocabularySnapshot(base({ queue, index: 1, phase: 'review', committed: true,
    events: [introduction('reliable'), { word: 'reliable', mode: 'english_production',
      outcome: 'correct', independentSuccess: false, introduced: false, reviewed: false }],
    pendingResult: { outcome: 'correct', normalizedAnswer: 'dependable',
      independentSuccess: false, alternative: true },
  }), scoped);
  assert.equal(snapshot?.pendingResult.alternative, true);
  assert.equal(restoreVocabularySnapshot(copy(snapshot), scoped)?.pendingResult.alternative, true);
});

test('failed retry and inserted bridge persist without changing queue identity or counting bridge as evidence', () => {
  const initial = composeVocabularySession(catalog.slice(0, 1));
  const retried = reinsertVocabularyFailure(initial, initial[1], { afterIndex: 1,
    fallbackItems: catalog.slice(1).map((item) => ({ id: `${item.w}:bridge`, word: item.w,
      mode: 'bridge', introduced: false, reviewed: false })) });
  const snapshot = createVocabularySnapshot(base({ queue: retried.items, repeatCounts: retried.repeatCounts,
    index: 2, events: [introduction('achieve'), recognitionEvent('achieve', 'incorrect')] }), options);
  assert.ok(snapshot);
  assert.equal(snapshot.queue[2].bridge, true);
  assert.equal(snapshot.queue.at(-1).relearn, true);
  assert.deepEqual(restoreVocabularySnapshot(copy(snapshot), options), snapshot);
  const missingCount = copy(snapshot);
  missingCount.repeatCounts = {};
  assert.equal(restoreVocabularySnapshot(missingCount, options), null);
});

test('summary retains already-saved/reported flags so reload cannot request duplicate local work', () => {
  const queue = composeVocabularySession(catalog.slice(0, 1));
  const snapshot = createVocabularySnapshot(base({ queue, index: 2, phase: 'summary', summarySaved: true,
    moduleAttemptReported: true, adaptiveMode: 'receptive_meaning', adaptiveActivity: 'vocabulary_lexical_choice_topic_2',
    adaptiveReported: true, events: [introduction('achieve'), recognitionEvent()] }), options);
  assert.ok(snapshot);
  assert.deepEqual(restoreVocabularySnapshot(copy(snapshot), options), snapshot);
  assert.equal(snapshot.summarySaved, true);
  assert.equal(snapshot.moduleAttemptReported, true);
  assert.equal(snapshot.adaptiveReported, true);
});

test('invalid workflow phases, counts, grade/event mismatch and unbounded input fail closed', () => {
  const initial = createVocabularySnapshot(base(), options);
  const invalid = [
    { schemaVersion: 3 }, { catalog: null }, { owner: null }, { catalogFingerprint: 'changed' },
    { queue: [] }, { queue: Array(501).fill(initial.queue[0]) },
    { index: -1 }, { index: 1.1 }, { index: 7 }, { index: 6 },
    { phase: 'summary' }, { phase: 'review' }, { phase: 'answer' }, { phase: 'server_verified' },
    { committed: true }, { reviewed: true }, { summarySaved: true }, { moduleAttemptReported: true },
    { startedAt: NaN }, { startedAt: 0 }, { sessionId: '<script>' },
    { repeatCounts: { achieve: 3 } }, { repeatCounts: { achieve: -1 } }, { repeatCounts: { unknown: 1 } },
    { inputAnswer: 'x'.repeat(2001) }, { selectedChoice: 'x'.repeat(241) }, { selectedRating: 'strong' },
    { events: Array(501).fill(introduction('achieve')) },
    { adaptiveMode: 'receptive_meaning', adaptiveActivity: 'vocabulary_productive_topic_2' },
  ];
  for (const patch of invalid) assert.equal(restoreVocabularySnapshot({ ...initial, ...patch }, options), null, JSON.stringify(patch).slice(0, 120));
  for (const patch of [{ word: 'missing' }, { mode: 'server_verified' }, { introduced: false }, { bridge: true }, { id: '' }]) {
    const changed = copy(initial);
    Object.assign(changed.queue[0], patch);
    assert.equal(restoreVocabularySnapshot(changed, options), null, JSON.stringify(patch));
  }
  assert.equal(createVocabularySnapshot(null, options), null);
  assert.equal(restoreVocabularySnapshot('{bad json', options), null);
});

test('queue limit permits exactly 500 bounded tasks and safely rejects malformed objects', () => {
  const task = composeVocabularySession(catalog)[0];
  assert.ok(createVocabularySnapshot(base({ queue: Array.from({ length: 500 }, () => ({ ...task })) }), options));
  assert.equal(createVocabularySnapshot(base({ queue: Array.from({ length: 501 }, () => ({ ...task })) }), options), null);
  assert.equal(createVocabularySnapshot(base(), { ...options, owner: { username: {}, generation: 3 } }), null);
  assert.equal(createVocabularySnapshot(base(), { ...options, catalog: [{ w: {}, tr: 'wrong' }] }), null);
});
