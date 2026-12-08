import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { enqueueWordProgress, recoverWordProgress } from '../public/word-progress-outbox.js';
import { appendVocabularySessionHistory, mergePersonalVocabularyCard, normalizePersonalVocabularyCards,
  summarizeVocabularySession } from '../public/vocabulary-domain.js';
import { mergeWordLookupHistory } from '../public/word-lookup-history.js';

const source = await fs.readFile(new URL('../public/store.js', import.meta.url), 'utf8');
const ownerIncarnationSource = await fs.readFile(new URL('../public/owner-incarnation.js', import.meta.url), 'utf8');
const appSource = (await fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8')).replace(/\r\n/gu, '\n');
const readingWordRecoverySource=appSource.slice(
  appSource.indexOf('const READING_WORD_MODULES='),
  appSource.indexOf('\nfunction save(options='),
);
const recoverVocabularyCompletionHistorySource = appSource.slice(
  appSource.indexOf('function recoverVocabularyCompletionHistory('),
  appSource.indexOf('\nasync function queueVocabularyCompletion('),
);
const startLearningSource = appSource.match(
  /async function startLearningWithVerifiedSession\(session,\{signal=null\}=\{\}\)\{[\s\S]*?\n\}\nasync function startLearningWithDeadline/u,
)[0].replace(/\nasync function startLearningWithDeadline$/u, '');
const applyDeletedOwnerSource = appSource.match(
  /function applyDeletedOwner\(update\)\{[\s\S]*?\n\}/u,
)[0];
const invalidateLearningAuthoritySource = appSource.match(
  /async function invalidateLearningAuthority\(authority,\{deferPresentation=false\}=\{\}\)\{[\s\S]*?\n\}/u,
)[0];
const clearNoSessionAuthoritySource = appSource.match(
  /async function clearNoSessionAuthority\(authGuard\)\{[\s\S]*?\n\}/u,
)[0];
const checkLearningAccessSource = appSource.match(
  /async function checkLearningAccess\(session=null,[\s\S]*?\n\}/u,
)[0];

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function createStartLearningHarness({
  deferTaskBank = false,
  deferProgress = false,
  progressError = null,
  progressResponseOwner = 'grammar-owner',
  localWorkflow = {},
  restoredState = { learned: 1 },
  progressState = { owner: { custom: 'kept' }, learned: 1 },
  pendingModules = {},
  storeInstance = null,
} = {}) {
  const taskBank = deferred();
  const progress = deferred();
  const calls = [];
  let progressRequest = null;
  let restoredPayload = null;
  let savedState = null;
  let readingWordProjection = null;
  const localReads = [];
  const deleted = new Set();
  const context = vm.createContext({
    window: {},
    currentUser: 'grammar-owner',
    TOKEN: 'cookie',
    S: null,
    AUTH_SESSION_GENERATION: 0,
    SRV: true,
    LEARNING_ACCESS_STATES: { ACTIVE: 'active' },
    normalizedAuthOwner(value) { return String(value || '').trim() || null; },
    ADOPTED_OWNER_GENERATION: 0,
    classifyLearningAccess() { return { state: 'active' }; },
    recoverWordProgress,
    appendVocabularySessionHistory, mergePersonalVocabularyCard, normalizePersonalVocabularyCards, summarizeVocabularySession,
    mergeWordLookupHistory,
    applyLearningAccess() {},
    authorizeLearningShell() {},
    currentOwnerAuthorityCurrent() { return true; },
    currentOwnerBinding() { return { username: context.currentUser, generation: context.ADOPTED_OWNER_GENERATION }; },
    adoptServerSession(session) {
      context.AUTH_SESSION_GENERATION += 1;
      context.currentUser = session.username;
      context.TOKEN = 'cookie';
    },
    loadTaskBank() { calls.push('task-bank'); return deferTaskBank ? taskBank.promise : Promise.resolve(); },
    apiGet(pathname, options) {
      calls.push('progress'); progressRequest = { pathname, options };
      if (progressError) return Promise.reject(progressError);
      return deferProgress ? progress.promise : Promise.resolve(structuredClone(progressState));
    },
    apiResponseOwner() { return progressResponseOwner; },
    apiIsAuthorityFailure(error) {
      return String(error && error.code || '') === 'OWNER_CHANGED' || [401, 403].includes(Number(error && error.status));
    },
    apiCanUseOfflineFallback(error) {
      const status = Number(error && error.status) || 0;
      const code = String(error && error.code || '');
      return !['OWNER_CHANGED'].includes(String(error && error.code || ''))
        && ![401, 403].includes(status) && (['NETWORK_ERROR', 'REQUEST_TIMEOUT', 'TIMEOUT'].includes(code) || status >= 500);
    },
    async invalidateLearningAuthority(authority) { calls.push(`invalidate:${authority.owner}:${authority.ownerGeneration}`); return true; },
    store: {
      sync: {
        isOwnerDeleted(owner) { return deleted.has(owner); },
        setOwner(owner) { calls.push(`owner:${owner}`); },
        pendingModules() { return structuredClone(pendingModules); },
        queueProgress(_state, options) { calls.push(`queue:${options?.forceModules?.join(',') || 'ordinary'}`); return Promise.resolve(true); },
        async withOwnerIncarnationLock(_owner, action) { return action(Symbol('owner-lock')); },
        setBaseline() { calls.push('baseline'); },
        flush() { return Promise.resolve(false); },
      },
      readingWordEdits() { return []; },
      readingWordProjection() { return readingWordProjection && structuredClone(readingWordProjection); },
      saveReadingWordProjection(_owner, value) { readingWordProjection=structuredClone(value);return true; },
      loadLocal(owner, ownerGeneration) {
        calls.push('load-local'); localReads.push({ owner, ownerGeneration });
        return storeInstance ? storeInstance.loadLocal(owner, ownerGeneration) : structuredClone(localWorkflow);
      },
      readListeningWorkflow: (authority) => storeInstance?.readListeningWorkflow(authority),
      refreshListeningWorkflowProjection: (...args) => storeInstance?.refreshListeningWorkflowProjection(...args),
      restore(owner, serverState, queuedModules, ownerGeneration) {
        calls.push('restore'); restoredPayload = serverState;
        return storeInstance ? storeInstance.restore(owner, serverState, queuedModules, ownerGeneration) : structuredClone(restoredState);
      },
      saveLocal(owner, state, ownerGeneration) {
        calls.push('save'); savedState = structuredClone(state);
        return storeInstance ? storeInstance.saveLocal(owner, state, ownerGeneration) : true;
      },
    },
    tab(screen) { calls.push(`tab:${screen}`); },
    START_HOOKS: [async () => { calls.push('hook'); }],
    toast() {},
    Promise,
  });
  vm.runInContext(`${readingWordRecoverySource}\n${recoverVocabularyCompletionHistorySource}\n${startLearningSource}\nthis.startLearningWithVerifiedSession=startLearningWithVerifiedSession;`, context);
  return {
    calls,
    start: (session = { authenticated: true, username: 'grammar-owner' }, options) => context.startLearningWithVerifiedSession(session, options),
    resolveTaskBank: (value) => taskBank.resolve(value),
    resolveProgress: (value) => progress.resolve(value),
    progressRequest: () => progressRequest,
    restoredPayload: () => restoredPayload,
    localReads: () => localReads,
    savedState: () => savedState,
    deleteOwner({ recreate = false } = {}) {
      context.AUTH_SESSION_GENERATION += 1;
      context.TOKEN = '';
      context.currentUser = null;
      context.S = null;
      deleted.add('grammar-owner');
      if (recreate) {
        context.AUTH_SESSION_GENERATION += 1;
        context.TOKEN = 'cookie';
        context.currentUser = 'grammar-owner';
        deleted.delete('grammar-owner');
      }
    },
  };
}

function createStore(initial = {}, syncOverrides = {}, androidRuntime, shared = {}) {
  const values = shared.values || new Map(Object.entries(initial));
  const localStorage = {
    get length() { return values.size; },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (shared.rejectWrite?.(key)) throw new Error('test storage unavailable');
      shared.beforeWrite?.(key);
      values.set(key, String(value));
    },
    removeItem: (key) => values.delete(key),
  };
  const sync = Object.freeze({ saveProgress() {}, setBaseline() {}, isOwnerDeleted() { return false; }, ...syncOverrides });
  const navigator = { locks: shared.locks || { request(_name, _options, callback) { return Promise.resolve(callback({})); } } };
  const window = { localStorage, navigator, EasyBoostSync: sync, EasyBoostAndroidRuntime: androidRuntime };
  const context = vm.createContext({ window, navigator, Date, JSON, Object, Number, String, Boolean, Set, Map, Symbol, Promise });
  vm.runInContext(ownerIncarnationSource, context);
  vm.runInContext(source, context);
  return { store: window.EasyBoostStore, values, sync };
}

test('a deleted owner tombstone blocks snapshot restore and recreation', () => {
  const { store, values } = createStore({ eb_data_deleted: JSON.stringify({ learned: 99 }) }, {
    isOwnerDeleted(username) { return username === 'deleted'; },
  });
  assert.equal(store.saveLocal('deleted', { learned: 100 }), false);
  assert.equal(store.loadLocal('deleted').learned, 0);
  assert.equal(store.restore('deleted', { learned: 100 }, {}).learned, 0);
  assert.equal(values.get('eb_data_deleted'), JSON.stringify({ learned: 99 }),
    'the guarded store never rewrites a deleted owner snapshot');
});

test('startup aborted during task-bank load cannot reopen learning after owner deletion', async () => {
  const harness = createStartLearningHarness({ deferTaskBank: true });
  const started = harness.start();
  await Promise.resolve();
  harness.deleteOwner();
  harness.resolveTaskBank();
  assert.equal(await started, false);
  assert.doesNotMatch(harness.calls.join(','), /progress|restore|save|tab:scr1|hook/u);
});

test('stale progress restore cannot replace a recreated same-name owner session', async () => {
  const harness = createStartLearningHarness({ deferProgress: true });
  const started = harness.start();
  await Promise.resolve();
  await Promise.resolve();
  harness.deleteOwner({ recreate: true });
  harness.resolveProgress({ learned: 99 });
  assert.equal(await started, false);
  assert.doesNotMatch(harness.calls.join(','), /restore|save|baseline|tab:scr1|hook/u);
});

test('startup aborted by its bootstrap deadline cannot commit after task-bank or progress waits', async () => {
  for (const mode of ['task-bank', 'progress']) {
    const harness = createStartLearningHarness({
      deferTaskBank: mode === 'task-bank',
      deferProgress: mode === 'progress',
    });
    const controller = new AbortController();
    const started = harness.start(undefined, { signal: controller.signal });
    await Promise.resolve();
    await Promise.resolve();
    controller.abort(Object.assign(new Error('deadline'), { code: 'REQUEST_TIMEOUT' }));
    if (mode === 'task-bank') harness.resolveTaskBank();
    else harness.resolveProgress({ learned: 99 });
    assert.equal(await started, false);
    assert.doesNotMatch(harness.calls.join(','), /restore|save|baseline|tab:scr1|hook/u,
      `late ${mode} completion must not release Today`);
  }
});

test('startup progress restore sends and verifies the captured owner contract', async () => {
  const valid = createStartLearningHarness();
  assert.equal(await valid.start(), true);
  assert.deepEqual(
    JSON.parse(JSON.stringify(valid.progressRequest())),
    {
      pathname: '/api/v1/progress',
      options: { headers: { 'X-EasyBoost-Expected-Owner': 'grammar-owner' } },
    },
  );

  const switched = createStartLearningHarness({ deferProgress: true, progressResponseOwner: 'different-owner' });
  const started = switched.start(); await Promise.resolve(); await Promise.resolve();
  switched.resolveProgress({ learned: 99 });
  assert.equal(await started, false);
  assert.match(switched.calls.join(','), /invalidate:grammar-owner:0/u,
    'missing or mismatched response authority must close the adopted session');
  assert.doesNotMatch(switched.calls.join(','), /restore|save|baseline|tab:scr1|hook/u);
});

test('startup authority failures never fall back to an offline snapshot or open learning', async () => {
  for (const progressError of [
    Object.assign(new Error('owner changed'), { code: 'OWNER_CHANGED', status: 409 }),
    Object.assign(new Error('session expired'), { code: 'SESSION_EXPIRED', status: 401 }),
  ]) {
    const harness = createStartLearningHarness({ progressError });
    assert.equal(await harness.start(), false);
    assert.match(harness.calls.join(','), /invalidate:grammar-owner:0/u);
    assert.doesNotMatch(harness.calls.join(','), /restore|save|baseline|tab:scr1|hook/u);
  }
});

test('startup keeps a legitimate extensible owner progress field separate from response metadata', async () => {
  const harness = createStartLearningHarness();
  assert.equal(await harness.start(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.restoredPayload())), { owner: { custom: 'kept' }, learned: 1 });
});

test('startup overlays only the exact owner-generation local grammar workflow, never server-owned mastery or Writing progress', async () => {
  const localRunner = {
    schema: 'grammar-runner-v1', catalogVersion: 'grammar-core-v2', sessionId: 'local-session', queue: [],
  };
  const harness = createStartLearningHarness({
    localWorkflow: {
      grammarRunner: localRunner,
      grammarMastery: { 2: { stage: 'stable', forged: true } },
      writingTaskType: 37,
      writingDrafts: { d37_0: 'stale local draft' },
      works: [{ attemptId: 3, g: 1, m: 6 }],
      learned: 999,
    },
    restoredState: {
      grammarRunner: { sessionId: 'stale-server-session' },
      grammarMastery: { 2: { stage: 'learning', masteryRevision: 4 } },
      writingTaskType: 38,
      writingDrafts: { d38_0: 'newer server draft' },
      works: [{ attemptId: 8, g: 6, m: 6 }],
      learned: 7,
    },
  });

  assert.equal(await harness.start(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.localReads())), [
    { owner: 'grammar-owner', ownerGeneration: 0 },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.savedState())), {
    grammarRunner: localRunner,
    grammarMastery: { 2: { stage: 'learning', masteryRevision: 4 } },
    writingTaskType: 38,
    writingDrafts: { d38_0: 'newer server draft' },
    works: [{ attemptId: 8, g: 6, m: 6 }],
    learned: 7,
    personalWords: [],
    personalWordTombstones: [],
    wstatus: {},
    personalWordProjectionRevision: 1,
  });

  const completed = createStartLearningHarness({
    localWorkflow: { grammarRunner: null, grammarMastery: { forged: true } },
    restoredState: { grammarRunner: { sessionId: 'stale-server-session' }, grammarMastery: { server: true } },
  });
  assert.equal(await completed.start(), true);
  assert.equal(completed.savedState().grammarRunner, null, 'local null intentionally clears a stale server workflow');
  assert.deepEqual(JSON.parse(JSON.stringify(completed.savedState().grammarMastery)), { server: true });
});

test('verified startup cannot restore private runners from server or pending modules on a new device', async () => {
  const privateKeys = ['grammarRunner', 'readingTrainingDraft', 'listeningRunner', 'listeningReviewHistory', 'vocabularyRunner', 'wordProgressOutbox', 'writingComparisons'];
  const forged = Object.fromEntries(privateKeys.map((key) => [key, { answer: `remote-${key}` }]));
  for (const channel of ['server', 'pending', 'both', 'offline-pending']) {
    const { store } = createStore();
    // A different local learner is also not a source for this newly verified owner.
    store.saveLocal('other-owner', forged, 0);
    const harness = createStartLearningHarness({
      storeInstance: store,
      progressError: channel === 'offline-pending'
        ? Object.assign(new Error('offline'), { code: 'NETWORK_ERROR', status: 0 }) : null,
      progressState: { learned: 12, grammarMastery: { authoritative: true },
        ...(channel !== 'pending' ? forged : {}), readingPilotDraft: { origin: 'server' } },
      pendingModules: { learned: 13, ...(channel !== 'server' ? forged : {}),
        readingPilotDraft: { origin: 'pending' } },
    });
    assert.equal(await harness.start(), true);
    const saved = harness.savedState();
    for (const key of privateKeys) {
      assert.equal(Object.hasOwn(saved, key), false, `${channel}: ${key} cannot arrive through progress restore`);
      assert.equal(Object.hasOwn(store.loadLocal('grammar-owner', 0), key), false,
        `${channel}: startup must not persist a forged private runner`);
    }
    assert.equal(saved.learned, 13, 'ordinary pending progress retains its existing precedence');
    assert.deepEqual(saved.grammarMastery, channel === 'offline-pending' ? undefined : { authoritative: true });
    assert.deepEqual(saved.readingPilotDraft, { origin: 'pending' }, 'legacy full-reading draft semantics are unchanged');
    assert.deepEqual(JSON.parse(JSON.stringify(harness.localReads())), [{ owner: 'grammar-owner', ownerGeneration: 0 }]);
  }
});

test('verified startup preserves exact local private runner snapshots and completed null values', async () => {
  const snapshots = {
    readingTrainingDraft: { version: 1, type: 'matching', answers: { 0: 0, 1: 2 }, elapsedSeconds: 19 },
    listeningRunner: { version: 1, stage: 2, answers: { 0: 0 }, playCounts: [1, 0, 0] },
    vocabularyRunner: { version: 1, mode: 'translate', queue: ['apple'], index: 0, input: 'яблоко' },
    writingComparisons: [{ taskId: 'builtin:writing_38:teen-sport', keys: ['["To keep fit",45]', '["To meet friends",25]'] }],
  };
  for (const completed of [false, true]) {
    const { store } = createStore();
    const local = Object.fromEntries(Object.entries(snapshots).map(([key, value]) => [key, completed ? null : value]));
    assert.equal(store.saveLocal('grammar-owner', { ...local, learned: 999 }, 0), true);
    const forged = Object.fromEntries(Object.keys(snapshots).map((key) => [key, { origin: 'foreign-device' }]));
    const harness = createStartLearningHarness({
      storeInstance: store,
      progressState: { learned: 12, grammarMastery: { authoritative: true }, ...forged },
      pendingModules: forged,
    });
    assert.equal(await harness.start(), true);
    const saved = harness.savedState();
    const reloaded = store.loadLocal('grammar-owner', 0);
    for (const [key, expected] of Object.entries(local)) {
      assert.equal(Object.hasOwn(saved, key), true, `${key}: explicit local completion is not omission`);
      assert.deepEqual(saved[key], expected, `${key}: startup preserves every local field, including zero answers`);
      assert.deepEqual(JSON.parse(JSON.stringify(reloaded[key])), expected, `${key}: a second reload keeps the saved workflow`);
    }
    assert.equal(saved.learned, 12, 'private workflow overlay cannot overwrite authoritative progress');
    assert.deepEqual(saved.grammarMastery, { authoritative: true });
  }
});

test('Listening review history merges stale tab saves and returns after verified startup only for the same owner generation', async () => {
  const { store } = createStore();
  const review = (index, options = {}) => ({
    schema: 'listening-runner-v1', kind: 'matching', phase: 'result',
    owner: { username: 'grammar-owner', generation: 0 },
    evidence: { id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0') },
    finishedAt: 100 + index,
    ...options,
  });
  const older = review(1), newest = review(2);
  const forged = review(3, { owner: { username: 'grammar-owner', generation: 1 } });
  const oldTab = store.loadLocal('grammar-owner', 0);
  const otherTab = store.loadLocal('grammar-owner', 0);
  assert.equal(store.saveLocal('grammar-owner', { ...otherTab, listeningReviewHistory: [newest, forged] }, 0), true);
  assert.equal(store.saveLocal('grammar-owner', { ...oldTab, listeningReviewHistory: [older] }, 0), true);
  assert.equal(store.saveLocal('grammar-owner', oldTab, 0), true, 'unrelated old-tab autosave retains both results');
  const harness = createStartLearningHarness({
    storeInstance: store,
    progressState: { learned: 12, listeningReviewHistory: [forged] },
    pendingModules: { listeningReviewHistory: [forged] },
  });
  assert.equal(await harness.start(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(harness.savedState().listeningReviewHistory)), [newest, older]);
  assert.equal(store.loadLocal('grammar-owner', 1).listeningReviewHistory, undefined);
  assert.equal(store.loadLocal('other-owner', 0).listeningReviewHistory, undefined);
});

test('Listening archive survives interleaved writes from two tabs and reports a rejected write for retry', () => {
  const owner = 'simultaneous-listener';
  const values = new Map();
  const review = (index) => ({
    schema: 'listening-runner-v1', kind: 'matching', phase: 'result',
    owner: { username: owner, generation: 0 },
    evidence: { id: '00000000-0000-4000-8000-' + String(index).padStart(12, '0') },
    finishedAt: 100 + index,
  });
  const [aReview, bReview, retry] = [review(1), review(2), review(3)];
  const tabB = createStore({}, {}, null, { values }).store;
  let interleaved = false;
  const tabA = createStore({}, {}, null, {
    values,
    beforeWrite(key) {
      if (key !== 'eb_data_' + owner + '_g0' || interleaved) return;
      interleaved = true;
      assert.equal(tabB.saveLocal(owner, { listeningReviewHistory: [bReview] }, 0), true);
    },
  }).store;
  assert.equal(tabA.saveLocal(owner, { listeningReviewHistory: [aReview] }, 0), true);
  assert.equal(interleaved, true);
  assert.deepEqual(JSON.parse(JSON.stringify(tabA.loadLocal(owner, 0).listeningReviewHistory)), [bReview, aReview]);

  const blocked = createStore({}, {}, null, {
    values, rejectWrite: (key) => key.endsWith(retry.evidence.id),
  }).store;
  const draft = { listeningReviewHistory: [retry] };
  assert.equal(blocked.saveLocal(owner, draft, 0), false);
  assert.deepEqual(JSON.parse(JSON.stringify(tabB.loadLocal(owner, 0).listeningReviewHistory)), [bReview, aReview]);
  assert.equal(tabB.saveLocal(owner, draft, 0), true);
  assert.deepEqual(JSON.parse(JSON.stringify(tabA.loadLocal(owner, 0).listeningReviewHistory)), [retry, bReview, aReview]);
});

test('Listening workflow commits a result and evidence before an independently failing archive write', async () => {
  const owner = { username: 'grammar-owner', generation: 0 };
  const id = '00000000-0000-4000-8000-000000000022';
  const prior = { schema: 'listening-runner-v1', kind: 'matching', phase: 'question',
    owner, evidence: { id }, answers: [[1]], plays: [1] };
  const { store, values } = createStore({}, {
    currentOwnerBinding: () => owner,
  }, undefined, { rejectWrite: (key) => key.startsWith('easyboost.listening-review.v1:') });
  assert.equal(store.saveLocal(owner.username, { listeningRunner: prior, lis: { done: 4 } }, owner.generation), true);
  const legacy = store.readListeningWorkflow(owner);
  assert.equal(legacy.revision, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(legacy.runner)), prior);

  const result = { ...prior, phase: 'result', finishedAt: 25, elapsedMs: 980 };
  const entry = { id, evidence: { id, module: 'listening', ownerBinding: owner },
    result: { score: 1, maxScore: 1, durationMs: 980 } };
  const committed = await store.withListeningWorkflow(owner, (current, lockToken) =>
    store.commitListeningWorkflow(owner, current.revision,
      { runner: result, progress: { lis: { done: 5 } }, pending: [entry] }, lockToken));
  assert.equal(committed.status, 'saved');
  assert.equal(store.saveListeningReview(owner, result), false);

  const reopened = createStore({}, { currentOwnerBinding: () => owner }, undefined, { values }).store;
  const durable = reopened.readListeningWorkflow(owner);
  assert.equal(durable.revision, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(durable.runner)), result);
  assert.deepEqual(JSON.parse(JSON.stringify(durable.pending)), [entry]);
  assert.equal(reopened.loadLocal(owner.username, 0).lis.done, 5);
  assert.equal(reopened.loadLocal(owner.username, 0).listeningReviewHistory, undefined);
  assert.equal(reopened.saveListeningReview(owner, result), true);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.loadLocal(owner.username, 0).listeningReviewHistory)), [result]);
  assert.equal(await reopened.ackListeningEvidence(owner, [id]), true);
  assert.equal(reopened.readListeningWorkflow(owner).revision, 1, 'a transport receipt does not change the runner revision');
  assert.equal(reopened.readListeningWorkflow(owner).pending.length, 0);
});

test('Listening preserves both versions when a legacy draft disagrees with a receipt', async () => {
  const owner = { username: 'grammar-owner', generation: 0 };
  const id = '00000000-0000-4000-8000-000000000033';
  const draft = { schema: 'listening-runner-v1', kind: 'interview', phase: 'question',
    owner, evidence: { id }, answers: [[1]], plays: [1] };
  const confirmedReview = { ...draft, phase: 'result', answers: [[0]], finishedAt: 25 };
  const receipts = [{ score: 1, maxScore: 1 }];
  const binding = { currentOwnerBinding: () => owner };
  let quotaFull = false;
  const { store, values } = createStore({}, binding, undefined, {
    rejectWrite: (key) => quotaFull && key.startsWith('easyboost.listening-workflow.v1:'),
  });
  assert.equal(store.saveLocal(owner.username, { listeningRunner: draft, lis: { done: 1 } }, 0), true);
  assert.equal(store.saveListeningReview(owner, confirmedReview), true);
  const detach = () => store.withListeningWorkflow(owner, (current, lockToken) =>
    store.commitListeningWorkflow(owner, current.revision, { runner: null, progress: current.progress,
      pending: current.pending, disputedReceipts: receipts }, lockToken));

  quotaFull = true;
  assert.equal((await detach()).status, 'storage_unavailable');
  assert.deepEqual(JSON.parse(JSON.stringify(store.readListeningWorkflow(owner).runner)), draft);
  quotaFull = false;
  assert.equal((await detach()).status, 'saved');

  const reopened = createStore({}, binding, undefined, { values }).store;
  const differentDraft = { ...draft, kind: 'true_false', evidence: { id: '00000000-0000-4000-8000-000000000034' } };
  const saved = await reopened.withListeningWorkflow(owner, (current, lockToken) =>
    reopened.commitListeningWorkflow(owner, current.revision,
      { runner: differentDraft, progress: current.progress, pending: current.pending }, lockToken));
  assert.equal(saved.status, 'saved');
  assert.equal(await reopened.refreshListeningWorkflowProjection(owner, saved.record.revision, { lis: { done: 1 } }), true);
  const reopenedRecord = JSON.parse(JSON.stringify(reopened.readListeningWorkflow(owner)));
  assert.deepEqual(reopenedRecord.runner, differentDraft);
  assert.deepEqual(reopenedRecord.disputedDrafts, [{ runner: draft, receipts }]);
  assert.equal(reopenedRecord.progress.lis.done, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.loadLocal(owner.username, 0).listeningReviewHistory)), [confirmedReview]);
  assert.equal(reopened.readListeningWorkflow({ ...owner, username: 'other-owner' }), null);
});

test('Listening workflow rejects stale tabs, protects a finished result and preserves reading', async () => {
  const owner = { username: 'grammar-owner', generation: 0 };
  const id = '00000000-0000-4000-8000-000000000041';
  const previous = { schema: 'listening-runner-v1', kind: 'matching', phase: 'question',
    owner, evidence: { id }, answers: [[null]], plays: [0] };
  const reading = { id: 'my-reading-draft', owner };
  const values = new Map();
  const owners = { currentOwnerBinding: () => owner };
  const tabA = createStore({}, owners, undefined, { values }).store;
  const tabB = createStore({}, owners, undefined, { values }).store;
  const commit = (tab, revision, runner, done) => tab.withListeningWorkflow(owner, (_, token) =>
    tab.commitListeningWorkflow(owner, revision, { runner, progress: { lis: { done } }, pending: [] }, token));
  tabA.saveLocal(owner.username, { listeningRunner: previous, readingTrainingDraft: reading }, 0);
  const before = tabB.readListeningWorkflow(owner);
  const answer = { ...previous, answers: [[0]], plays: [2], help: { synthFallback: true } };
  const [fresh, stale] = await Promise.all([commit(tabA, before.revision, answer, 5), commit(tabB, before.revision, previous, 4)]);
  assert.equal(fresh.status, 'saved');
  assert.equal(stale.status, 'stale');
  assert.deepEqual(JSON.parse(JSON.stringify(stale.record.runner)), answer);
  assert.equal(tabB.saveLocal(owner.username, { listeningRunner: previous, lis: { done: 4 }, readingTrainingDraft: null }, 0), true);
  assert.deepEqual(JSON.parse(JSON.stringify(tabA.loadLocal(owner.username, 0).listeningRunner)), answer);
  assert.deepEqual(JSON.parse(JSON.stringify(tabA.loadLocal(owner.username, 0).readingTrainingDraft)), reading);
  assert.equal(tabA.restore(owner.username, { lis: { done: 1 } }, { lis: { done: 2 } }, 0).lis.done, 5);

  const blocked = createStore({}, owners, undefined, { values,
    rejectWrite: (key) => key.startsWith('easyboost.listening-workflow.v1:'),
  }).store;
  const rejected = await commit(blocked, fresh.record.revision, { ...answer, phase: 'result', elapsedMs: 350 }, 6);
  assert.equal(rejected.status, 'storage_unavailable');
  assert.equal(tabA.readListeningWorkflow(owner).revision, fresh.record.revision);
  assert.deepEqual(JSON.parse(JSON.stringify(tabA.readListeningWorkflow(owner).runner)), answer);

  const settled = await commit(tabA, fresh.record.revision, { ...answer, phase: 'result', elapsedMs: 350 }, 6);
  assert.equal(settled.status, 'saved');
  assert.equal((await commit(tabB, settled.record.revision, previous, 4)).status, 'stale');
  assert.equal(tabA.readListeningWorkflow(owner).runner.elapsedMs, 350);
  assert.equal(tabA.readListeningWorkflow({ ...owner, generation: 1 }), null);
  assert.equal((await tabA.withListeningWorkflow({ ...owner, username: 'other' }, () => null)).status, 'owner_changed');
});

test('Listening startup adopts fresh server aggregates only while the same workflow remains clean', async () => {
  for (const scenario of ['clean', 'legacy', 'local-completion', 'retired-queue', 'new-queue', 'advanced-revision']) {
    const owner = { username: 'grammar-owner', generation: 0 };
    const queued = {};
    const { store } = createStore({}, { currentOwnerBinding: () => owner, pendingModules: () => queued });
    const id = '00000000-0000-4000-8000-000000000033';
    const question = { schema: 'listening-runner-v1', kind: 'matching', owner, phase: 'question',
      evidence: { id }, answers: [[0]], plays: [1] };
    const entry = { id, evidence: { id, module: 'listening', ownerBinding: owner },
      result: { score: 1, maxScore: 1, durationMs: 980 } };
    const commit = (runner, done = 3, pending = []) => store.withListeningWorkflow(owner, (current, lockToken) =>
      store.commitListeningWorkflow(owner, current.revision,
        { runner, progress: { lis: { done } }, pending }, lockToken));
    if (scenario === 'legacy') store.saveLocal(owner.username, { listeningRunner: question, lis: { done: 3 } }, owner.generation);
    else assert.equal((await commit(question)).status, 'saved');
    if (scenario === 'local-completion') assert.equal((await commit({ ...question, phase: 'result' }, 4, [entry])).status, 'saved');
    if (scenario === 'retired-queue') queued.lis = { done: 3 };

    const harness = createStartLearningHarness({ storeInstance: store, pendingModules: queued, deferProgress: true });
    const started = harness.start();
    await new Promise(setImmediate);
    assert.ok(harness.progressRequest(), 'the startup GET captured the original local state');
    if (scenario === 'retired-queue') delete queued.lis;
    if (scenario === 'new-queue') queued.lis = { done: 3 };
    if (scenario === 'advanced-revision') assert.equal((await commit({ ...question, answers: [[1]] }, 4)).status, 'saved');
    const original = JSON.parse(JSON.stringify(store.readListeningWorkflow(owner)));
    harness.resolveProgress({ lis: { done: 9 }, learned: 20 });
    assert.equal(await started, true);

    const refreshed = scenario === 'clean' || scenario === 'legacy';
    const expected = refreshed ? 9 : original.progress.lis.done;
    assert.equal(harness.savedState().lis.done, expected, scenario);
    assert.equal(harness.savedState().learned, 20, scenario);
    const current = JSON.parse(JSON.stringify(store.readListeningWorkflow(owner)));
    assert.equal(current.progress.lis.done, expected, scenario);
    assert.equal(current.revision, original.revision, scenario);
    assert.deepEqual(current.pending, original.pending, scenario);
    assert.deepEqual(current.runner, original.runner, scenario);
  }
});

test('verified startup recovers locally unsent SRS over stale progress without crossing owner generation', async () => {
  const wordProgressOutbox = enqueueWordProgress(null, { owner: 'grammar-owner', ownerGeneration: 0 }, 'abroad',
    { word: 'abroad', stage: 1, errorCount: 0, reviewCount: 1, dueAt: 1000 });
  const active = createStartLearningHarness({ localWorkflow: { wordProgressOutbox }, restoredState: { srs: {} } });
  assert.equal(await active.start(), true);
  assert.equal(active.savedState().srs.abroad.n, 1);
  assert.equal(active.savedState().wordProgressOutbox.entries.length, 1);
  const wrongGeneration = createStartLearningHarness({
    localWorkflow: { wordProgressOutbox: { ...wordProgressOutbox, ownerGeneration: 1 } }, restoredState: { srs: {} },
  });
  assert.equal(await wrongGeneration.start(), true);
  assert.equal(wrongGeneration.savedState().srs.abroad, undefined);
});

test('server session adoption stays inside the durable owner-incarnation lock', () => {
  assert.match(appSource, /const adopted=await store\.sync\.adoptOwner\?\.\(sessionOwner,generation,\{/u,
    'the canonical /me bootstrap must adopt the opaque server owner through durable authority');
  assert.match(appSource, /canCommit:function\(\)\{return authGuard\.sessionGeneration===AUTH_SESSION_GENERATION&&signal\?\.aborted!==true\}/u,
    'a stale or timed-out /me response cannot commit after logout, deletion or deadline');
  assert.match(appSource, /commit:function\(committedGeneration\)\{return adoptServerSession\(current,committedGeneration\)\}/u,
    'app session state is written only by the adoption lock callback');
  assert.match(appSource, /if\(adopted!==sessionOwner\)return failClosedStaleAuthority\(\)/u,
    'failed or stale adoption must revoke any prior learner presentation');
  assert.match(appSource, /if\(authGuard\.owner&&sessionOwner!==authGuard\.owner\)return failClosedStaleAuthority\(\)/u,
    'an unbound owner mismatch must fail closed before any new adoption');
  assert.doesNotMatch(appSource, /auth\.(?:login|register|startTelegramLogin|checkTelegramLogin)\(/u,
    'removed password and Telegram learner flows cannot bypass the canonical /me adoption seam');
});

test('authoritative no-session clears only the generation-bound current-owner marker', () => {
  assert.match(clearNoSessionAuthoritySource, /previousOwner=authGuard\.owner,previousGeneration=authGuard\.ownerGeneration/u);
  assert.match(clearNoSessionAuthoritySource, /store\.clearCurrentOwner\?\.\(previousOwner,previousGeneration\)/u);
  assert.match(clearNoSessionAuthoritySource, /currentUser=null;currentDisplayName=null;S=null;window\.__sub=null/u);
  assert.doesNotMatch(appSource, /else\{[^}]*deleteUserData/u,
    'natural session expiry must not delete the previous learner data partition');
});

test('a real 401 /me response clears the stale marker before another VK account can sign in', async () => {
  const calls = [];
  const context = vm.createContext({
    SRV: true,
    currentUser: 'owner-a', ADOPTED_OWNER_GENERATION: 3, AUTH_SESSION_GENERATION: 7,
    TOKEN: 'cookie', S: { learned: 19 }, OFFLINE_EGE_MOCK_CONTINUATION: false,
    window: { __sub: { username: 'owner-a' } },
    auth: { async currentSession() { throw Object.assign(new Error('expired'), { status: 401 }); } },
    store: {
      sync: {
        ownerAuthSnapshot(owner) {
          return owner ? { ownerGeneration: 3, deleted: false } : { globalGeneration: 8 };
        },
        setOwner(owner) { calls.push(`set-owner:${owner}`); },
      },
      async clearCurrentOwner(owner, generation) { calls.push(`clear:${owner}:${generation}`); return true; },
    },
    rememberSessionOwnerGeneration(owner, generation) { calls.push(`remember:${owner}:${generation}`); },
    async notifyAuthorityReset(authority) { calls.push(`reset:${authority.owner}:${authority.ownerGeneration}`); },
    classifyLearningAccess() { return { state: 'no-session', session: null }; },
    LEARNING_ACCESS_STATES: { NETWORK_UNKNOWN: 'network-unknown', NO_SESSION: 'no-session' },
    offlineEgeMockContinuation() { return null; },
    closeAccessGate() {}, hideLearningShell() { calls.push('hide-shell'); },
    firstLaunch: { showLogin() { calls.push('show-login'); } },
    queueMicrotask() {}, tab() {}, applyLearningAccess() {},
    Number, Boolean, Object, String, Date, Promise,
  });
  vm.runInContext(`${clearNoSessionAuthoritySource}\n${checkLearningAccessSource}\nthis.checkLearningAccess=checkLearningAccess;`, context);
  const result = await context.checkLearningAccess(null, { deferPresentation: true });
  assert.equal(result.state, 'no-session');
  assert.equal(context.currentUser, null);
  assert.equal(context.ADOPTED_OWNER_GENERATION, null);
  assert.equal(context.TOKEN, '');
  assert.equal(context.S, null);
  assert.deepEqual(calls, [
    'remember:null:null', 'set-owner:null', 'hide-shell', 'reset:owner-a:3', 'clear:owner-a:3',
  ]);
});

test('an authenticated /me owner mismatch closes the prior learner before returning unknown authority', async () => {
  for (const deferPresentation of [false, true]) {
    const calls = [];
    const context = vm.createContext({
      SRV: true,
      currentUser: 'owner-a', ADOPTED_OWNER_GENERATION: 3, AUTH_SESSION_GENERATION: 7,
      TOKEN: 'cookie', S: { learned: 19 }, OFFLINE_EGE_MOCK_CONTINUATION: false,
      window: { __sub: { username: 'owner-a' } },
      auth: { async currentSession() { return { authenticated: true, active: true, username: 'owner-b' }; } },
      store: {
        sync: {
          ownerAuthSnapshot(owner) {
            return owner ? { ownerGeneration: owner === 'owner-a' ? 3 : 0, deleted: false }
              : { globalGeneration: 8 };
          },
        },
      },
      normalizedAuthOwner(value) { return String(value || '').trim() || null; },
      classifyLearningAccess(session) { return { state: 'active', session }; },
      LEARNING_ACCESS_STATES: { ACTIVE: 'active', NETWORK_UNKNOWN: 'network-unknown', NO_SESSION: 'no-session' },
      async invalidateLearningAuthority(authority, options) {
        calls.push(`invalidate:${authority.owner}:${authority.ownerGeneration}:${options.deferPresentation}`);
        context.currentUser = null; context.ADOPTED_OWNER_GENERATION = null; context.TOKEN = '';
        return true;
      },
      async notifyAuthorityReset() {},
      applyLearningAccess(result) { calls.push(`apply:${result.state}`); },
      closeAccessGate() {}, hideLearningShell() { calls.push('hide-shell'); },
      Number, Boolean, Object, String, Date, Promise,
    });
    vm.runInContext(`${clearNoSessionAuthoritySource}\n${checkLearningAccessSource}\nthis.checkLearningAccess=checkLearningAccess;`, context);
    const result = await context.checkLearningAccess(null, { deferPresentation });

    assert.deepEqual(JSON.parse(JSON.stringify(result)), {
      state: 'network-unknown', session: null, stale: true,
    });
    assert.deepEqual(calls, [
      `invalidate:owner-a:3:${deferPresentation}`,
      ...(deferPresentation ? [] : ['apply:network-unknown']),
    ]);
    assert.equal(context.currentUser, null);
    assert.equal(context.TOKEN, '');
  }
});

test('owner deletion logs out only the matching session while durable sync authority invalidates every pending auth', () => {
  const context = vm.createContext({
    currentUser: null,
  });
  vm.runInContext(`${applyDeletedOwnerSource}\nthis.applyDeletedOwner=applyDeletedOwner;`, context);
  assert.equal(context.applyDeletedOwner({ owner: 'grammar-owner' }), false);
  context.currentUser = 'different-owner';
  assert.equal(context.applyDeletedOwner({ owner: 'second-owner' }), false);
  assert.match(appSource, /store\.sync\.ownerAuthSnapshot\?\.\(sessionOwner\)/u,
    'pending auth validity comes from shared durable authority, not currentUser or Broadcast timing');
});

test('a delayed deletion logs out only an older adopted owner generation', () => {
  function run(adoptedOwnerGeneration) {
    const calls = [];
    const context = vm.createContext({
      currentUser: 'grammar-owner', ADOPTED_OWNER_GENERATION: adoptedOwnerGeneration,
      AUTH_SESSION_GENERATION: 2, TOKEN: 'cookie', S: { learned: 4 },
      rememberSessionOwnerGeneration() {},
      window: { __sub: {} }, notifyAuthorityReset() {},
      store: { sync: { setOwner() {} }, clearCurrentOwner(owner, generation) { calls.push(`owner:${owner}:${generation}`); } },
      localStorage: { removeItem() {} }, clearAdaptiveRuntime() { calls.push('runtime'); },
      clearAdaptiveOverviewCache() {}, hideLearningShell() {}, show(screen) { calls.push(screen); },
    });
    vm.runInContext(`${applyDeletedOwnerSource}\nthis.applyDeletedOwner=applyDeletedOwner;`, context);
    return { applied: context.applyDeletedOwner({ owner: 'grammar-owner', ownerGeneration: 1 }), calls };
  }
  assert.equal(run(1).applied, false, 'the recreated generation ignores an older delayed deletion notification');
  assert.equal(run(0).applied, true, 'the pre-delete generation is logged out even after revival');
  assert.match(appSource, /function currentOwnerAuthorityCurrent/u);
  assert.match(appSource, /function save\([^)]*\)\{[\s\S]*?currentOwnerAuthorityCurrent/u,
    'a missed Broadcast must still fail closed before a stale local snapshot is saved');
  assert.match(appSource, /function startStillCurrent\(\)[\s\S]*?currentOwnerAuthorityCurrent/u,
    'a missed Broadcast must still fail closed before the old learning shell reopens');
  assert.doesNotMatch(startLearningSource, /adoptServerSession/u,
    'routine launch must never resample and upgrade the owner generation');
});

test('the shared current-owner marker is generation-bound and clears by exact incarnation', async () => {
  const { store, values } = createStore({ eb_current: 'legacy-owner' });
  assert.equal(JSON.stringify(store.readCurrentOwner()), JSON.stringify({ owner: 'legacy-owner', ownerGeneration: 0 }));
  assert.equal(await store.writeCurrentOwner('grammar-owner', 1), true);
  assert.equal(JSON.stringify(store.readCurrentOwner()), JSON.stringify({ owner: 'grammar-owner', ownerGeneration: 1 }));
  assert.equal(await store.clearCurrentOwner('grammar-owner', 0), false,
    'an old tab cannot remove the marker adopted by a recreated account');
  assert.equal(values.has('eb_current'), true);
  assert.equal(await store.clearCurrentOwner('grammar-owner', 1), true);
  assert.equal(values.has('eb_current'), false);
});

test('owner-incarnation storage takes the global lock before the owner partition lock', async () => {
  const calls = [];
  const values = new Map();
  const localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
  const navigator = { locks: { async request(name, _options, action) {
    calls.push(`enter:${name}`);
    try { return await action({ name }); } finally { calls.push(`leave:${name}`); }
  } } };
  const window = { localStorage, navigator };
  const context = vm.createContext({ window, navigator, JSON, Object, Number, String, Boolean, Set, Map, Symbol, Promise });
  vm.runInContext(ownerIncarnationSource, context);

  await window.EasyBoostOwnerIncarnation.withOwnerLock('student-a', () => true);
  assert.deepEqual(calls, [
    'enter:easyboost-owner-incarnation:global',
    'enter:easyboost-owner-incarnation:student-a',
    'leave:easyboost-owner-incarnation:student-a',
    'leave:easyboost-owner-incarnation:global',
  ]);
});

test('a delayed old-generation logout preserves the revived tab marker and cleanup scope', async () => {
  const { store, values } = createStore();
  await store.writeCurrentOwner('grammar-owner', 1);
  const runtimeClears = [];
  const context = vm.createContext({
    currentUser: 'grammar-owner', ADOPTED_OWNER_GENERATION: 0,
    AUTH_SESSION_GENERATION: 2, TOKEN: 'cookie', S: { learned: 4 },
    rememberSessionOwnerGeneration() {}, window: { __sub: {} }, notifyAuthorityReset() {},
    store: { ...store, sync: { setOwner() {} } },
    localStorage: {
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) { values.set(key, String(value)); },
      removeItem(key) { values.delete(key); },
    },
    clearAdaptiveRuntime(authority) { runtimeClears.push(authority); return false; },
    clearAdaptiveOverviewCache(_storage, authority) { runtimeClears.push(authority); return false; },
    hideLearningShell() {}, show() {},
  });
  vm.runInContext(`${applyDeletedOwnerSource}\nthis.applyDeletedOwner=applyDeletedOwner;`, context);
  assert.equal(context.applyDeletedOwner({ owner: 'grammar-owner', ownerGeneration: 1 }), true);
  assert.equal(JSON.stringify(store.readCurrentOwner()), JSON.stringify({ owner: 'grammar-owner', ownerGeneration: 1 }),
    'the revived tab keeps the shared marker written for generation 1');
  assert.deepEqual(runtimeClears, [],
    'storage cleanup is completed by the serialized deletion operation before the app logout notification');
});

test('bootstrap keeps first launch and session authority parallel behind one private gate', () => {
  assert.match(appSource, /const opening=firstLaunch\.start\(\);[\s\S]*const accessCheck=[\s\S]*await opening;[\s\S]*const access=await accessCheck/u);
  assert.match(appSource, /runWithAbortDeadline\([\s\S]*checkLearningAccess\(null,\{deferPresentation:true,signal\}\)[\s\S]*FIRST_LAUNCH_SESSION_TIMEOUT_MS/u,
    'the parallel /me request must stay private and terminate through a bounded abort deadline');
  assert.match(appSource, /timedOut:true/u,
    'an exhausted bootstrap deadline must become the deterministic network-unknown presentation');
  assert.match(appSource, /if\(access\.state===LEARNING_ACCESS_STATES\.ACTIVE\)return startLearningWithDeadline\(access\.session\)/u,
    'only the canonical coordinator may release an authenticated returning learner to Today');
  assert.match(appSource, /async function startLearningWithDeadline\(session\)[\s\S]*runWithAbortDeadline\([\s\S]*startLearningWithVerifiedSession\(session,\{signal\}\)[\s\S]*NETWORK_UNKNOWN/u,
    'task-bank and progress bootstrap must terminate in the recoverable network gate');
  assert.match(startLearningSource, /tab\('scr1',function\(\)\{closeAccessGate\(\);firstLaunch\.release\(\);focusTodayHeading\(\)\}\)/u,
    'the access gate and splash stay private until Today commits, then focus enters that destination');
});

test('exact authority invalidation clears the captured subscription before showing login', () => {
  assert.match(invalidateLearningAuthoritySource, /window\.__sub=null/u);
  assert.match(appSource, /function registerAuthorityReset\(hook\)/u);
  assert.match(invalidateLearningAuthoritySource, /notifyAuthorityReset\(authority\)/u);
});

test('production owner cleanup delegates compare-remove to the shared incarnation lock', () => {
  assert.match(source, /EasyBoostOwnerIncarnation/u);
  assert.match(source, /clearMatchingStorage/u);
  assert.match(appSource, /store\.sync\.adoptOwner\?\.\(/u);
});

test('local snapshots use generation-qualified keys and reject delete-revive resurrection', () => {
  let generation = 0;
  const sync = {
    isOwnerDeleted() { return false; },
    ownerAuthSnapshot() { return { ownerGeneration: generation, globalGeneration: generation, deleted: false }; },
    ownerBoundGeneration() { return 0; },
  };
  const { store, values } = createStore({}, sync);
  assert.equal(store.saveLocal('student', { learned: 7 }, 0), true);
  const envelope = JSON.parse(values.get('eb_data_student_g0'));
  assert.equal(envelope.ownerGeneration, 0);
  assert.equal(envelope.state.learned, 7);

  generation = 1;
  assert.equal(store.loadLocal('student', 1).learned, 0,
    'the recreated account cannot restore the deleted incarnation snapshot');
  assert.equal(store.saveLocal('student', { learned: 8 }, 0), false,
    'an old tab cannot stamp stale state with the current generation');
  assert.equal(values.has('eb_data_student_g0'), true,
    'generation partitioning keeps stale bytes isolated until the deletion purge removes that exact partition');
  assert.equal(store.loadLocal('student', 1).learned, 0,
    'the stale generation partition can never be restored by the recreated account');
});

test('frontend store normalizes and persists isolated user state', () => {
  const { store, values } = createStore();
  const state = store.normalize({ learned: 4 });
  assert.equal(state.learned, 4);
  assert.deepEqual(Object.keys(state.prog), ['words', 'gram', 'read', 'listen', 'write', 'speak']);
  assert.equal(store.saveLocal('student', state), true);
  assert.equal(JSON.parse(values.get('eb_data_student_g0')).state.learned, 4);
  assert.equal(store.loadLocal('student').learned, 4);
});

test('an unrelated autosave cannot replace a newer full Reading draft or accepted projection', () => {
  const { store } = createStore();
  const authority = { readingWorkflowWrite: true };
  assert.equal(store.saveLocal('reading-owner', {
    readingPilotDraft: { id: 'newer-full-work' }, readingFullProgress: { version: 1, completedSections: 2 },
  }, 0, authority), true);
  assert.equal(store.saveLocal('reading-owner', {
    readingPilotDraft: { id: 'older-full-work' }, readingFullProgress: { version: 1, completedSections: 1 }, learned: 5,
  }, 0), true);
  const latest = store.loadLocal('reading-owner', 0);
  assert.equal(latest.readingPilotDraft.id, 'newer-full-work');
  assert.equal(latest.readingFullProgress.completedSections, 2);
  assert.equal(latest.learned, 5);
  assert.equal(store.saveLocal('reading-owner', { ...latest, readingPilotDraft: null }, 0, authority), true);
  assert.equal(store.saveLocal('reading-owner', latest, 0), true);
  assert.equal(store.loadLocal('reading-owner', 0).readingPilotDraft, null);
  assert.equal(store.loadLocal('other-owner', 0).readingPilotDraft, undefined);
});

test('Android restores the native Reading draft ahead of the WebView mirror', () => {
  const previous = { id: 'full', answers: ['first'], durationMs: 200 };
  const next = { id: 'full', answers: ['first', 'second'], durationMs: 300 };
  let nativeDraft = previous;
  const writes = [];
  const { store, values } = createStore({}, {}, {
    readReadingDraft(owner, generation) {
      return owner === 'reader' && generation === 0 ? nativeDraft : undefined;
    },
    writeReadingDraft(owner, generation, draft) {
      if (owner !== 'reader' || generation !== 0) return false;
      writes.push(draft);
      nativeDraft = draft;
      return true;
    },
  });
  const durable = { readingWorkflowWrite: true };
  assert.equal(store.saveLocal('reader', { readingPilotDraft: next }, 0, durable), true);
  assert.deepEqual(writes, [next]);
  // Simulate process death before Chromium has flushed the latest mirror.
  values.set('eb_data_reader_g0', JSON.stringify({ version: 2, ownerGeneration: 0, state: { readingPilotDraft: previous } }));
  const restored = store.loadLocal('reader', 0, { restoreAndroidReadingDraft: true });
  assert.deepEqual(restored.readingPilotDraft, next);
  assert.equal(store.saveLocal('reader', restored, 0, { ...durable, durableReadingDraft: false }), true);
  assert.equal(writes.length, 1, 'startup mirror reconciliation does not rewrite native storage');
  const ticked = { ...next, durationMs: 480 };
  assert.equal(store.saveLocal('reader', { readingPilotDraft: ticked }, 0, { ...durable, durableReadingDraft: false }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(store.loadLocal('reader', 0, {
    restoreAndroidReadingDraft: true,
  }).readingPilotDraft)), ticked);
  assert.equal(store.saveLocal('reader', { readingPilotDraft: null }, 0, durable), true);
  assert.equal(store.loadLocal('reader', 0, { restoreAndroidReadingDraft: true }).readingPilotDraft, null);
  assert.equal(store.loadLocal('other', 0, { restoreAndroidReadingDraft: true }).readingPilotDraft, undefined);
  assert.equal(store.saveLocal('other', { readingPilotDraft: next }, 0, durable), false);
  assert.equal(store.loadLocal('other', 0).readingPilotDraft, undefined);
});

function sharedReadingLocks() {
  const tails = new Map();
  return {
    request(name, _options, callback) {
      const current = (tails.get(name) || Promise.resolve()).then(() => callback({ name }));
      tails.set(name, current.catch(() => {}));
      return current;
    },
  };
}

const plainState = (value) => JSON.parse(JSON.stringify(value));

test('one owner has independent full and short draft revisions across tabs', async () => {
  const authority = { username: 'reader', generation: 0 };
  const scope = { currentOwnerBinding: () => authority };
  const shared = { values: new Map(), locks: sharedReadingLocks() };
  const first = createStore({}, scope, undefined, shared).store;
  const second = createStore({}, scope, undefined, shared).store;
  const oldFull = { ownerId: authority.username, id: 'full', answers: ['first'], currentPosition: 0, durationMs: 120 };
  const oldShort = { owner: authority, id: 'short', answers: ['first'], position: 0, helpUsed: false };
  assert.equal((await first.writeReadingDraft(authority, 'full', 0, oldFull)).revision, 1);
  assert.equal((await first.writeReadingDraft(authority, 'short', 0, oldShort)).revision, 1);

  const newFull = { ...oldFull, answers: ['first', 'second'], currentPosition: 1, durationMs: 410 };
  const newShort = { ...oldShort, answers: ['first', 'second'], position: 1, helpUsed: true };
  const [winner, loser] = await Promise.all([
    second.writeReadingDraft(authority, 'full', 1, newFull),
    first.writeReadingDraft(authority, 'full', 1, oldFull),
  ]);
  assert.equal(winner.revision, 2);
  assert.equal(loser.reason, 'stale');
  assert.deepEqual(plainState(loser.current), { revision: 2, draft: newFull });
  assert.equal((await second.writeReadingDraft(authority, 'short', 1, newShort)).revision, 2);

  assert.equal(first.saveLocal(authority.username, { readingPilotDraft: oldFull, readingTrainingDraft: oldShort }), true);
  const current = first.loadLocal(authority.username);
  assert.deepEqual(plainState(current.readingPilotDraft), newFull);
  assert.deepEqual(plainState(current.readingTrainingDraft), newShort);
  assert.equal((await first.writeReadingDraft(authority, 'full', 1, { ...oldFull, durationMs: 900 }, { clockOnly: true })).reason, 'stale');
  const clock = await second.writeReadingDraft(authority, 'full', 2, { ...oldFull, durationMs: 850 }, { clockOnly: true });
  assert.equal(clock.revision, 2);
  assert.deepEqual(plainState(clock.draft), { ...newFull, durationMs: 850 });

  assert.equal((await second.writeReadingDraft(authority, 'full', 2, null)).revision, 3);
  const replacement = { ...newShort, id: 'replacement', answers: [], position: 0, helpUsed: false };
  assert.equal((await second.writeReadingDraft(authority, 'short', 2, replacement)).revision, 3);
  assert.deepEqual(plainState(first.readReadingDraft(authority, 'full', oldFull)), { revision: 3, draft: null });
  assert.equal((await first.writeReadingDraft(authority, 'short', 2, newShort)).current.draft.id, replacement.id);
  assert.equal(first.saveLocal(authority.username, { readingPilotDraft: newFull, readingTrainingDraft: newShort }), true);
  assert.equal(first.loadLocal(authority.username).readingPilotDraft, null);
  assert.equal(first.loadLocal(authority.username).readingTrainingDraft.id, replacement.id);
});

test('Reading generations cannot resurrect deleted or replaced drafts', async () => {
  let generation = 0;
  const authority = { username: 'reader', generation };
  const { store, values } = createStore({}, {
    currentOwnerBinding: () => ({ username: 'reader', generation }),
    ownerAuthSnapshot: () => ({ ownerGeneration: generation }),
  });
  const draft = { id: 'old', ownerId: authority.username };
  assert.equal((await store.writeReadingDraft(authority, 'full', 0, draft)).ok, true);
  generation = 1;
  assert.equal((await store.writeReadingDraft(authority, 'full', 1, draft)).reason, 'owner_changed');
  assert.equal(store.loadLocal(authority.username, 1).readingPilotDraft, undefined);
  const newAuthority = { ...authority, generation };
  assert.equal((await store.writeReadingDraft(newAuthority, 'short', 0, { id: 'fresh', owner: newAuthority })).ok, true);
  assert.equal(store.clearReadingDrafts(authority.username, authority.generation), true);
  assert.equal(values.has('easyboost_reading_draft_v1:reader:0:full'), false);
  assert.equal(store.readReadingDraft(newAuthority, 'short').draft.id, 'fresh');
});

test('a native Reading edit and clear are synchronous and recover ahead of a failed WebView mirror', () => {
  const authority = { username: 'reader', generation: 0 };
  const scope = { currentOwnerBinding: () => authority };
  let nativeDraft;
  const native = {
    readReadingDraft(owner, generation) {
      return owner === authority.username && generation === authority.generation ? nativeDraft : undefined;
    },
    writeReadingDraft(owner, generation, draft) {
      if (owner !== authority.username || generation !== authority.generation) return false;
      nativeDraft = plainState(draft);
      return true;
    },
  };
  let mirrorUnavailable = false;
  const shared = { values: new Map(), rejectWrite: (key) => mirrorUnavailable && key.startsWith('easyboost_reading_draft_v1:') };
  const { store } = createStore({}, scope, native, shared);
  const draft = { id: 'first', ownerId: authority.username, answers: ['first'] };
  const first = store.writeReadingDraft(authority, 'full', 0, draft);
  assert.equal(first.ok, true);
  assert.equal(nativeDraft._aisyReadingDraftRevision, 1);
  mirrorUnavailable = true;
  const newest = { ...draft, answers: ['first', 'second'], currentPosition: 1 };
  assert.equal(store.writeReadingDraft(authority, 'full', 1, newest).revision, 2);
  const cold = createStore({}, scope, native, shared).store;
  assert.deepEqual(plainState(cold.readReadingDraft(authority, 'full')), { revision: 2, draft: newest });
  assert.deepEqual(plainState(cold.loadLocal(authority.username, 0, { restoreAndroidReadingDraft: true }).readingPilotDraft), newest);
  assert.equal(cold.writeReadingDraft(authority, 'full', 2, null).revision, 3);
  const restarted = createStore({}, scope, native, shared).store;
  assert.deepEqual(plainState(restarted.readReadingDraft(authority, 'full', draft)), { revision: 3, draft: null });
  assert.equal(restarted.loadLocal(authority.username, 0, { restoreAndroidReadingDraft: true }).readingPilotDraft, null);
});

test('listening rotation history remains isolated in the existing per-user offline snapshots', () => {
  const { store } = createStore();
  const student = store.normalize({
    listeningPilotHistory: {
      version: 1,
      items: {
        'listening-pilot-v1.matching.sample@1': {
          id: 'listening-pilot-v1.matching.sample', revision: 1, attempts: 1,
          lastScore: 4, lastMaxScore: 6, lastAttemptAt: 100,
          transcriptExposed: true,
          help: { slowPlayback: false, additionalPlaybacks: 0, synthFallback: false },
        },
      },
      lastSelected: { matching: { id: 'listening-pilot-v1.matching.sample', revision: 1 } },
    },
  });
  assert.equal(store.saveLocal('student-a', student), true);

  assert.equal(store.loadLocal('student-b').listeningPilotHistory, undefined);
  assert.equal(Object.keys(store.loadLocal('student-a').listeningPilotHistory.items).length, 1);
});

test('frontend store exposes the offline synchronization layer', () => {
  const { store, sync } = createStore({ eb_data_broken: '{invalid' });
  assert.equal(store.sync, sync);
  assert.equal(store.loadLocal('broken').learned, 0);
  assert.equal(store.saveLocal('', {}), false);
});

test('restore prefers the server answer and normalizes it', () => {
  const { store } = createStore({ eb_data_student: JSON.stringify({ learned: 4, streak: 9 }) });
  const state = store.restore('student', { learned: 12 }, {});

  assert.equal(state.learned, 12);
  assert.equal(state.streak, 0, 'the server answer replaces the snapshot, it is not merged into it');
  assert.deepEqual(Object.keys(state.prog), ['words', 'gram', 'read', 'listen', 'write', 'speak']);
});

test('restore falls back to the local snapshot when the network is gone', () => {
  const { store } = createStore({
    eb_data_student: JSON.stringify({ learned: 4, streak: 9, box: { apple: 3 }, prog: { words: 40 } }),
  });
  const state = store.restore('student', null, {});

  assert.equal(state.learned, 4);
  assert.equal(state.streak, 9);
  assert.equal(state.box.apple, 3);
  assert.equal(state.prog.words, 40);
});

test('restore starts from zero on a device with no snapshot', () => {
  const { store } = createStore();
  const state = store.restore('newcomer', null, {});

  assert.equal(state.learned, 0);
  assert.equal(state.streak, 0);
  assert.deepEqual(Object.keys(state.box), []);
});

test('queued modules win over both the server answer and the snapshot', () => {
  const { store } = createStore({ eb_data_student: JSON.stringify({ learned: 4 }) });
  const fromServer = store.restore('student', { learned: 12, srs: { a: 1 } }, { learned: 15 });
  const offline = store.restore('student', null, { learned: 15 });

  assert.equal(fromServer.learned, 15);
  assert.deepEqual({ ...fromServer.srs }, { a: 1 }, 'untouched modules keep the server value');
  assert.equal(offline.learned, 15);
  assert.equal(store.applyModules({ learned: 1 }, { learned: undefined }).learned, 1);
  assert.equal(store.applyModules({ learned: 1 }, null).learned, 1);
});
