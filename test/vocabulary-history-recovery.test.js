import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import * as vocabulary from '../public/vocabulary-domain.js';
import { clarifyVocabularyQueue, createVocabularySnapshot, restoreVocabularySnapshot } from '../public/vocabulary-runner.js';
import { reviewedVocabularyContent } from '../public/vocabulary-reviewed-content.js';
import { recoverWordProgress } from '../public/word-progress-outbox.js';
import { mergeWordLookupHistory } from '../public/word-lookup-history.js';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../public/app.js');
const screen = read('../public/screens/words-runtime.js').replace(/^import[\s\S]*?;\r?\n/gmu, '')
  .replace(/^export \{[\s\S]*?\};?\r?\n?/gmu, '');
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const owner = 'history-owner';
const catalog = [{ w: 'borrow', tr: 'брать на время', ex: 'Can I borrow your pen?', t: 2, provenance: 'core' }];
const oldEntry = { completedAt: 10, uniqueWords: 1, attempts: 2, independent: 0, errors: 1 };
const serverState = { srs: {}, vocabularyHistory: [oldEntry] };

function appFunction(name) {
  const match = app.match(new RegExp(`(?:async )?function ${name}\\([^]*?(?=\\r?\\n(?:async )?function |\\r?\\nwindow\\.)`, 'u'));
  return match?.[0] || '';
}

function harness({ values = new Map(), username = owner, holdLocks = false, failQueue = false } = {}) {
  const locks = [];
  const timers = new Map();
  let timerId = 0;
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (failQueue && key === 'easyboost_pending_modules_v3') throw new Error('queue unavailable');
      values.set(key, String(value));
    },
    removeItem: key => values.delete(key),
  };
  const navigator = { onLine: false, locks: { request(_name, _options, callback) {
    if (holdLocks) return new Promise(resolve => locks.push(() => resolve(callback({}))));
    return Promise.resolve(callback({}));
  } } };
  const window = { localStorage: storage, navigator, addEventListener() {} };
  const elements = new Map(['w_area', 'w_card', 'w_opts', 'w_action_dock'].map(id => [id, {
    innerHTML: '', dataset: {}, style: {}, replaceChildren() {}, setAttribute() {}, querySelector: () => null,
  }]));
  const context = vm.createContext({
    ...vocabulary, mergeWordLookupHistory, window, navigator, localStorage: storage, JSON, Object, Array, Number, String, Boolean, Date, Set, Map, Promise,
    S: null, SRV: true, TOKEN: 'cookie', currentUser: username, ADOPTED_OWNER_GENERATION: 0, _saveT: null,
    EGE_WORDS: catalog, recoverWordProgress, clarifyVocabularyQueue, reviewedVocabularyContent,
    createVocabularySnapshot: (input, options) => createVocabularySnapshot(plain(input), plain(options)),
    restoreVocabularySnapshot: (input, options) => restoreVocabularySnapshot(input == null ? input : plain(input), plain(options)),
    currentOwnerAuthorityCurrent: () => true,
    currentOwnerBinding: () => window.EasyBoostSync.currentOwnerBinding(),
    document: { getElementById: id => elements.get(id) || null, querySelectorAll: () => [], addEventListener() {} },
    queueMicrotask,
    setTimeout(callback) { const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    registerRouteHook() {}, registerAuthorityReset() {}, registerScreenGenerator() {}, subscribeWordSpeech() {},
    stopWordSpeech() {}, getWordSpeechState: () => ({}), requestAnimationFrame() {},
    wSync() {}, wMergeAi: () => [], toast() {}, todayStr: () => '2026-09-25',
    illustrationMarkup: () => '', ui: { escapeHtml: value => String(value) },
    syncModuleAttempt: async () => ({status:'queued_retry',code:'NETWORK_ERROR'}),
    canQueueVocabularyAttempt:()=>true,
    EasyBoostApi: { post() { throw new Error('offline test must not send'); } },
  });
  for (const file of ['owner-incarnation.js', 'sync.js', 'store.js', 'modules/words.js']) {
    vm.runInContext(read(`../public/${file}`), context);
  }
  context.store = window.EasyBoostStore;
  context.wordModule = window.EasyBoostWords;
  window.EasyBoostSync.setOwner(username);
  context.S = context.store.restore(username, plain(serverState), window.EasyBoostSync.pendingModules(), 0);
  window.EasyBoostSync.setBaseline(plain(serverState));
  vm.runInContext(appFunction('canSaveProgress'), context);
  vm.runInContext(appFunction('save'), context);
  vm.runInContext("const READING_WORD_MODULES=['personalWords','personalWordTombstones','wstatus'];", context);
  for (const name of ['ordinaryProgress', 'recoverVocabularyCompletionHistory', 'queueVocabularyCompletion', 'acknowledgeAdaptiveVocabularyCompletion']) {
    const source = appFunction(name); if (source) vm.runInContext(source, context);
  }
  vm.runInContext(screen, context);
  vm.runInContext(`wProgress=()=>{};wHeading=()=>{};wStateIllustration=()=>{};
    wPracticeCatalog=()=>EGE_WORDS;wLibraryEntries=()=>[];
    wPlan=()=>({items:[],due:[],fresh:[],weak:[],minutes:0});
    wSessionView=()=>({renderSummary(){},renderTask(){},trendMarkup:()=>''});wAnim=()=>{};`, context);
  const restoreStart = app.indexOf('S=store.restore(currentUser,served,currentlyQueued,ADOPTED_OWNER_GENERATION);');
  const restoreEnd = app.indexOf('\n    if(!served)try', restoreStart);
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart, 'exercise the actual startup restore seam');
  context.servedFixture = plain(serverState);
  vm.runInContext(`async function restoreStartup(){var served=JSON.parse(JSON.stringify(servedFixture)),
    localWorkflow=store.loadLocal(currentUser,ADOPTED_OWNER_GENERATION),startOwner=currentUser,
    startOwnerGeneration=ADOPTED_OWNER_GENERATION,currentlyQueued=store.sync.pendingModules();
    const startBinding={username:startOwner,generation:startOwnerGeneration};
    const startGeneration=1,readingWordRevision=0;
    // Reading dictionary projection is outside this Vocabulary recovery fixture.
    async function restoreReadingWords(){}
    function startStillCurrent(){return true;}
    ${app.slice(restoreStart, restoreEnd)}
  }`, context);
  return {
    context, values, timers, sync: window.EasyBoostSync,
    async releaseLocks() { holdLocks = false; while (locks.length) locks.shift()(); await tick(); },
    allowQueueWrites() { failQueue = false; },
    finish() {
      vm.runInContext(`W_VIEW='practice';W_SESSION_OWNER=currentOwnerBinding();W_SESSION_STARTED_AT=1000;
        W_SESSION_ATTEMPT_ID='history-session-1';WQ=[{id:'borrow:1',word:'borrow',mode:'english_production',introduced:false,reviewed:false}];WI=1;
        W_EVENTS=[{word:'borrow',mode:'english_production',outcome:'correct',independentSuccess:true,introduced:false,reviewed:false}];
        wRenderSession();`, context);
    },
  };
}

test('actual Words completion survives reload before the 600ms save debounce, once only', async () => {
  const first = harness(); first.finish();
  assert.equal(first.context.S.vocabularyHistory.length, 2);
  assert.equal(first.context.S.vocabularyRunner.summarySaved, true);
  await tick();
  const fresh = harness({ values: first.values }); await fresh.context.restoreStartup();
  assert.equal(fresh.context.S.vocabularyHistory.length, 2, 'the finished history entry survives a fresh server snapshot');
  assert.equal(fresh.context.S.vocabularyHistory[1].independent, 1);
  fresh.context.wShowHome(); await tick();
  const again = harness({ values: fresh.values }); await again.context.restoreStartup();
  again.context.wShowHome(); await tick();
  assert.equal(again.context.S.vocabularyHistory.length, 2, 'returning home and reloading does not append the completion twice');
  assert.equal(again.context.S.vocabularyRunner, null);
});

test('adaptive confirmation persists the Words acknowledgement before later plan blocks replace the result',async()=>{
  const first=harness();first.finish();await tick();
  const runner=first.context.S.vocabularyRunner;
  runner.moduleAttemptReported=false;runner.adaptiveActivity='vocabulary_productive_topic_1';runner.adaptiveMode='english_production';
  assert.equal(first.context.save({wordWorkflowWrite:true}),true);
  assert.equal(first.context.acknowledgeAdaptiveVocabularyCompletion({owner:'another-owner',ownerGeneration:0,
    attemptId:runner.sessionId,activityId:runner.adaptiveActivity}),false);
  assert.equal(runner.moduleAttemptReported,false);
  assert.equal(first.context.acknowledgeAdaptiveVocabularyCompletion({owner,ownerGeneration:0,
    attemptId:runner.sessionId,activityId:runner.adaptiveActivity}),true);
  const durable=first.context.store.loadLocal(owner,0);
  assert.equal(durable.vocabularyRunner.moduleAttemptReported,true);
  assert.equal(durable.vocabularyRunner.adaptiveReported,true);
  // No dependency on adaptive runtime.lastResult: another module may replace it.
  const fresh=harness({values:first.values});await fresh.context.restoreStartup();
  assert.equal(await fresh.context.queueVocabularyCompletion(),true);
  assert.equal(fresh.context.S.vocabularyRunner,null);
});

test('reload recovers only the completed owner-bound entry when queue locks have not run yet', async () => {
  const first = harness({ holdLocks: true }); first.finish();
  first.context.S.vocabularyHistory.unshift({ ...oldEntry, completedAt: 5, attempts: 99 });
  first.context.save();
  assert.deepEqual(plain(first.sync.pendingModules()), {});
  const fresh = harness({ values: new Map(first.values) }); await fresh.context.restoreStartup();
  assert.equal(fresh.context.S.vocabularyHistory.length, 2, 'unrelated stale local history is not restored');
  assert.equal(fresh.context.S.vocabularyHistory[1].attempts, 1);
  assert.equal(fresh.sync.pendingModules().vocabularyHistory.length, 2);
  await first.releaseLocks();
});

test('completion recovery rejects another owner or generation and inconsistent history evidence', async () => {
  const first = harness({ holdLocks: true }); first.finish();
  const key = `eb_data_${owner}_g0`;
  const snapshot = JSON.parse(first.values.get(key));
  for (const mutate of [
    value => { value.state.vocabularyRunner.owner.username = 'another-owner'; },
    value => { value.state.vocabularyRunner.owner.generation++; },
    value => { value.state.vocabularyHistory.at(-1).attempts = 22; },
    value => { value.state.vocabularyRunner.index = 0; },
  ]) {
    const invalid = plain(snapshot); mutate(invalid);
    const values = new Map([[key, JSON.stringify(invalid)]]);
    const fresh = harness({ values }); await fresh.context.restoreStartup();
    assert.deepEqual(plain(fresh.context.S.vocabularyHistory), [oldEntry]);
  }
  const other = harness({ values: new Map(first.values), username: 'another-owner' });
  await other.context.restoreStartup();
  assert.deepEqual(plain(other.context.S.vocabularyHistory), [oldEntry]);
  await first.releaseLocks();
});

test('home keeps the completion snapshot on a queue write failure so reload can retry safely', async () => {
  const first = harness({ failQueue: true }); first.finish(); first.context.wShowHome(); await tick();
  assert.equal(first.context.S.vocabularyRunner?.phase, 'summary', 'the only recovery proof must not be discarded');
  const fresh = harness({ values: first.values }); await fresh.context.restoreStartup();
  fresh.context.wShowHome(); await tick();
  assert.equal(fresh.context.S.vocabularyRunner, null);
  assert.equal(fresh.sync.pendingModules().vocabularyHistory.length, 2);
});

test('starting the next session can retry after a queue write failure without losing the prior completion', async () => {
  const first = harness({ failQueue: true }); first.finish();
  await first.context.wBeginSession(catalog);
  assert.equal(first.context.S.vocabularyRunner.sessionId, 'history-session-1');
  first.allowQueueWrites();
  await first.context.wBeginSession(catalog);
  assert.notEqual(first.context.S.vocabularyRunner.sessionId, 'history-session-1');
  assert.equal(first.context.S.vocabularyRunner.phase, 'task');
  assert.equal(first.sync.pendingModules().vocabularyHistory.length, 2);
});

test('late completion queue resolution cannot clear a different owner snapshot', async () => {
  const first = harness({ holdLocks: true }); first.finish();
  const pending = first.context.queueVocabularyCompletion();
  first.sync.setOwner('another-owner');
  first.context.S = { vocabularyRunner: { sessionId: 'other-session', phase: 'summary' } };
  await first.releaseLocks();
  assert.equal(await pending, false);
  assert.equal(first.context.S.vocabularyRunner.sessionId, 'other-session');
  assert.deepEqual(plain(first.sync.pendingModules()), {});
});

test('a delayed completion cannot enter a recreated same-name owner generation', async () => {
  const first = harness({ holdLocks: true }); first.finish();
  const pending = first.context.queueVocabularyCompletion();
  // A different tab has deleted and recreated this account while this tab waits for the lock.
  first.values.set('easyboost_deleted_owners_v1', JSON.stringify({
    version: 1, owners: {}, generations: { [owner]: 1 }, globalGeneration: 1,
  }));
  first.sync.setOwner(owner);
  first.context.ADOPTED_OWNER_GENERATION = 1;
  first.context.S = { vocabularyHistory: [], vocabularyRunner: null };
  await first.releaseLocks();
  assert.equal(await pending, false);
  assert.deepEqual(plain(first.sync.pendingModules()), {}, 'old completion must not be stamped with the new owner generation');
});

test('the debounced save cannot enqueue old completion history after same-name owner recreation', async () => {
  const first = harness({ holdLocks: true }); first.finish();
  const pending = first.sync.saveProgress(first.context.S);
  first.values.set('easyboost_deleted_owners_v1', JSON.stringify({
    version: 1, owners: {}, generations: { [owner]: 1 }, globalGeneration: 1,
  }));
  first.sync.setOwner(owner);
  await first.releaseLocks();
  assert.equal(await pending, false);
  assert.deepEqual(plain(first.sync.pendingModules()), {});
});
