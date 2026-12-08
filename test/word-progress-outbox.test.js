import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { applyVocabularyOutcome, localVocabularyProgress, migrateVocabularyProgress, mergeLegacyVocabularyProgress } from '../public/vocabulary-domain.js';
import { acknowledgeWordProgress, acknowledgeWordRewardChecks, enqueueWordProgress, mergeWordProgressOutboxes,
  mergeWordProgressSnapshot,readWordProgressOutbox, readWordRewardChecks, recoverWordProgress } from '../public/word-progress-outbox.js';
import {createWordProgressJournal} from '../public/word-progress-journal.js';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const wordSource = app.slice(app.indexOf('var W_SYNC='), app.indexOf('\nfunction wStats()'));
const apiSource = fs.readFileSync(new URL('../public/api.js', import.meta.url), 'utf8');
const storeSource = fs.readFileSync(new URL('../public/store.js', import.meta.url), 'utf8');
const clone = (value) => JSON.parse(JSON.stringify(value));
const authority = { owner: 'learner-a', ownerGeneration: 3 };
function deferred() {
  let resolve,reject;
  const promise = new Promise((done,fail) => { resolve = done; reject=fail; });
  return { promise, resolve,reject };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

function harness({ values = new Map(), online = true, serverState = { srs: {} }, generation = 3, queueSucceeds = true,
  failLocal=false,failSnapshot=false } = {}) {
  const requests = [];
  const timers = new Map();
  let nextTimerId = 0;
  const resetHooks = [];
  const listeners = {};
  const queued = [];
  const localStorage = { getItem: (key) => values.get(key) ?? null,
    get length(){return values.size;},key:(index)=>[...values.keys()][index]??null,
    setItem: (key, value) => {if(failLocal||failSnapshot&&key.startsWith('eb_data_'))throw new Error('Quota exceeded');
      values.set(key,String(value));}, removeItem: (key) => values.delete(key) };
  const context = vm.createContext({
    currentUser: 'learner-a', ADOPTED_OWNER_GENERATION: generation, TOKEN: 'cookie', SRV: true,
    navigator: { onLine: online }, S: null,
    ordinaryProgress: (state) => state,
    currentOwnerAuthorityCurrent() { return Boolean(context.TOKEN); },
    apiPut(path, body, headers) { const pending = deferred(); requests.push({ path, body: clone(body), headers, pending }); return pending.promise; },
    apiResponseOwner: (result) => result.owner,
    invalidateLearningAuthority() { throw new Error('unexpected authority invalidation'); },
    registerAuthorityReset: (hook) => resetHooks.push(hook),
    setTimeout(callback, delay) {
      const id = ++nextTimerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    applyVocabularyOutcome, localVocabularyProgress, migrateVocabularyProgress, mergeLegacyVocabularyProgress,
    acknowledgeWordProgress, acknowledgeWordRewardChecks, enqueueWordProgress, mergeWordProgressOutboxes,
    readWordProgressOutbox, readWordRewardChecks, recoverWordProgress,
    Map, Set, Object, Array, Date, JSON, Promise,
  });
  const sync = {
    isOwnerDeleted: () => false,
    ownerAuthSnapshot: () => ({ ownerGeneration: context.ADOPTED_OWNER_GENERATION, deleted: false }),
    currentOwnerBinding: () => ({ username: context.currentUser, generation: context.ADOPTED_OWNER_GENERATION }),
    async queueProgress(state, options) {
      assert.deepEqual(clone(options), { forceModules: ['srs'] });
      if (!queueSucceeds) return false;
      const record = { owner: context.currentUser, ownerGeneration: context.ADOPTED_OWNER_GENERATION, modules: { srs: clone(state.srs) } };
      queued.push(record);
      values.set('generic-pending', JSON.stringify(record));
      return true;
    },
    flush() {},
  };
  const window = {
    localStorage, EasyBoostSync: sync, location: new URL('http://127.0.0.1'),
    addEventListener: (name, callback) => { listeners[name] = callback; },
  };
  context.window = window;
  vm.runInContext(apiSource, context);
  context.apiIsAuthorityFailure = window.EasyBoostApi.isAuthorityFailure;
  context.apiCanUseOfflineFallback = window.EasyBoostApi.canUseOfflineFallback;
  vm.runInContext(storeSource, context);
  const store = window.EasyBoostStore;
  store.configureWordProgressSnapshots(mergeWordProgressSnapshot,createWordProgressJournal(localStorage));
  context.store = store;
  const local = store.loadLocal('learner-a', generation);
  const pending = JSON.parse(values.get('generic-pending') || 'null');
  const modules = pending?.owner === 'learner-a' && pending.ownerGeneration === generation ? pending.modules : {};
  context.S = recoverWordProgress(store.restore('learner-a', clone(serverState), modules, generation), local.wordProgressOutbox,
    { owner: 'learner-a', ownerGeneration: generation }).state;
  vm.runInContext(`${wordSource}\nthis.flush=wFlushServer;this.resume=wResumeServerQueue;this.grade=srsRecordVocabularyOutcome;`, context);
  return { context, values, requests, queued, listeners,
    snapshot: () => store.loadLocal('learner-a', generation),
    grade: (word = 'abroad', now = 1000, sessionId) => context.grade(word, { mode: 'english_production', outcome: 'correct', now, sessionId }),
    flush: () => context.flush({ owner: 'learner-a', ownerGeneration: generation }),
    resume: () => context.resume(),
    runNextTimer() {
      const next = timers.entries().next().value;
      if (!next) return null;
      const [id, { callback, delay }] = next;
      timers.delete(id);
      callback();
      return delay;
    },
    reset() { context.TOKEN = ''; resetHooks.forEach((hook) => hook({ owner: 'learner-a', ownerGeneration: generation })); },
  };
}

test('actual SRS commit is durable before either debounce and immediate reload retries the absolute record', async () => {
  const before = harness({ online: false });
  before.grade();
  assert.equal(before.requests.length, 0);
  assert.equal(before.snapshot().srs.abroad.n, 1);
  assert.equal(readWordProgressOutbox(before.snapshot().wordProgressOutbox, authority).length, 1);
  const after = harness({ values: before.values });
  assert.equal(after.context.S.srs.abroad.n, 1, 'stale /progress cannot erase unsent local SRS');
  after.resume();
  await tick();
  assert.equal(after.requests.length, 1);
  assert.equal(after.requests[0].body.words[0].reviewCount, 1, 'restore does not grade twice');
  assert.equal(after.requests[0].headers['X-EasyBoost-Expected-Owner'], authority.owner);
  assert.equal(after.queued[0].modules.srs.abroad.n, 1);
  after.requests[0].pending.resolve({ owner: 'learner-a', updated: 1 });
  await tick();
  assert.equal(readWordProgressOutbox(after.snapshot().wordProgressOutbox, authority).length, 0);
  const again = harness({ values: after.values });
  assert.equal(again.context.S.srs.abroad.n, 1, 'durable generic SRS survives word-progress ACK plus another stale GET');
});

test('offline queue retries on online and old ACK retains a newer absolute record', async () => {
  const active = harness({ online: false });
  active.grade('abroad', 1000);
  assert.equal(await active.flush(), false);
  assert.equal(active.requests.length, 0);
  active.context.navigator.onLine = true;
  active.listeners.online();
  await tick();
  assert.equal(active.requests.length, 1);
  active.grade('abroad', 2000);
  active.requests[0].pending.resolve({ owner: 'learner-a', updated: 1 });
  await tick();
  const remaining = readWordProgressOutbox(active.snapshot().wordProgressOutbox, authority);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].record.reviewCount, 2);
  assert.equal(active.snapshot().srs.abroad.n, 2);
});

test('failed durable generic queue prevents word send and retirement', async () => {
  const active = harness({ queueSucceeds: false });
  active.grade();
  assert.equal(await active.flush(), false);
  assert.equal(active.requests.length, 0);
  assert.equal(readWordProgressOutbox(active.snapshot().wordProgressOutbox, authority).length, 1);
});

test('an older tab ACK cannot overwrite the newer durable outbox saved by another tab', async () => {
  const first = harness();
  first.grade('abroad', 1000);
  const sent = first.flush();
  await tick();
  const second = harness({ values: first.values, online: false });
  second.grade('abroad', 2000);
  second.grade('skill', 2100);
  first.requests[0].pending.resolve({ owner: 'learner-a', updated: 1 });
  assert.equal(await sent, true);
  const durable = first.snapshot();
  assert.equal(durable.srs.abroad.n, 2);
  assert.equal(durable.srs.skill.n, 1);
  const pending = readWordProgressOutbox(durable.wordProgressOutbox, authority);
  assert.equal(pending.length, 2);
  assert.equal(pending.find((entry) => entry.record.word === 'abroad').record.reviewCount, 2);
});

test('owner reset cancels delayed flushes and an old response cannot acknowledge a new generation', async () => {
  const old = harness();
  old.grade();
  const sent = old.flush();
  await tick();
  old.reset();
  old.requests[0].pending.resolve({ owner: 'learner-a', updated: 1 });
  assert.equal(await sent, false);
  assert.equal(readWordProgressOutbox(old.snapshot().wordProgressOutbox, authority).length, 1);
  const newer = harness({ values: old.values, generation: 4 });
  assert.equal(newer.resume(), false);
  assert.equal(newer.context.S.srs.abroad, undefined);
  assert.equal(newer.requests.length, 0);
  assert.deepEqual(readWordProgressOutbox(old.snapshot().wordProgressOutbox, { owner: 'other', ownerGeneration: 3 }), []);
});

test('duplicate online events serialize sends and cancelled transports leave the outbox durable', async () => {
  const active = harness();
  active.grade();
  const first = active.flush();
  const second = active.flush();
  await tick();
  assert.equal(await second, false);
  assert.equal(active.requests.length, 1);
  active.reset();
  active.requests[0].pending.resolve({ owner: 'learner-a', updated: 1 });
  assert.equal(await first, false);
  assert.equal(readWordProgressOutbox(active.snapshot().wordProgressOutbox, authority).length, 1);
});

test('recovery keeps a dominating served record and never replays an older success over a later error', () => {
  const old = applyVocabularyOutcome({ word: 'achieve' }, { mode: 'english_production', outcome: 'correct', now: 1000 });
  const current = applyVocabularyOutcome(old, { mode: 'english_production', outcome: 'incorrect', now: 2000 });
  const outbox = enqueueWordProgress(null, authority, 'to achieve', old);
  const recovered = recoverWordProgress({ srs: { achieve: localVocabularyProgress('achieve', current) } }, outbox, authority);
  assert.equal(recovered.state.srs['to achieve'].n, 2);
  assert.equal(recovered.state.srs['to achieve'].lastOutcome, 'incorrect');
  assert.equal(recovered.state.srs.achieve, undefined, 'aliases cannot leave two contradictory local records');
  assert.equal(recovered.entries[0].record.reviewCount, 2);
  assert.equal(readWordProgressOutbox(acknowledgeWordProgress(outbox, { ...authority, ownerGeneration: 4 }, outbox.entries), authority).length, 1);
});

test('thirteen offline recall checks survive the rolling mastery window before first sync', () => {
  let word=migrateVocabularyProgress({word:'reliable'}),outbox=null;
  const ids=[];
  for(let index=0;index<13;index++){
    const previous=word,id=`offline-${index}`;ids.push(id);
    word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',
      sessionId:id,now:1000+index*31*86400000});
    outbox=enqueueWordProgress(outbox,authority,'reliable',word,previous);
    assert.ok(outbox,'a full queue must not silently discard an accepted answer');
  }
  assert.equal(word.dimensions.spelling.checks.length,12);
  assert.deepEqual(outbox.rewardChecks?.map(row=>row.sessionId),ids);
  assert.equal(readWordProgressOutbox(outbox,authority).length,1);
});

test('actual offline grading delivers thirteen checks after reload and acknowledges only sent rows',async()=>{
  const before=harness({online:false});
  for(let index=0;index<13;index++)assert.ok(before.grade('reliable',1000+index*31*86400000,`offline-${index}`));
  assert.equal(before.snapshot().wordProgressOutbox.rewardChecks.length,13);
  const after=harness({values:before.values});after.resume();await tick();
  assert.equal(after.requests.length,1);
  assert.equal(after.requests[0].body.words[0].dimensions.spelling.checks.length,12);
  assert.equal(after.requests[0].body.rewardChecks.length,13);
  after.grade('reliable',1000+13*31*86400000,'later');
  after.requests[0].pending.resolve({owner:'learner-a',updated:1});await tick();
  assert.deepEqual(readWordRewardChecks(after.snapshot().wordProgressOutbox,authority).map(row=>row.sessionId),['later']);
});

test('a lost response keeps the check for idempotent delivery',async()=>{
  const active=harness();active.grade('reliable',1000,'first');
  const { ApiError } = active.context.window.EasyBoostApi;
  assert.equal(active.runNextTimer(),900);
  await tick();
  assert.equal(active.requests.length,1);
  active.requests[0].pending.reject(new ApiError('network timeout',{code:'NETWORK_ERROR'}));
  await tick();
  assert.deepEqual(readWordRewardChecks(active.snapshot().wordProgressOutbox,authority).map(row=>row.sessionId),['first']);
  assert.equal(active.runNextTimer(),900);
  await tick();
  assert.equal(active.requests.length,2);
  assert.deepEqual(active.requests[1].body,active.requests[0].body);
  assert.equal(active.requests[1].body.rewardChecks[0].sessionId,'first');
  active.requests[1].pending.resolve({owner:'learner-a',updated:1});
  await tick();
  assert.deepEqual(readWordRewardChecks(active.snapshot().wordProgressOutbox,authority),[]);
  assert.equal(active.runNextTimer(),null);
});

test('the 501st pending check is delivered in a second bounded check-only batch',async()=>{
  const active=harness({online:false});
  for(let index=0;index<501;index++)assert.ok(active.grade('reliable',1000+index*31*86400000,`batch-${index}`));
  active.context.navigator.onLine=true;
  const first=active.flush();await tick();
  assert.equal(active.requests[0].body.rewardChecks.length,500);
  active.requests[0].pending.resolve({owner:'learner-a',updated:1});assert.equal(await first,true);
  assert.equal(readWordRewardChecks(active.snapshot().wordProgressOutbox,authority).length,1);
  const next=active.flush();await tick();
  assert.deepEqual(active.requests[1].body.words,[]);
  assert.equal(active.requests[1].body.rewardChecks[0].sessionId,'batch-500');
  active.requests[1].pending.resolve({owner:'learner-a',updated:0});assert.equal(await next,true);
  assert.deepEqual(readWordRewardChecks(active.snapshot().wordProgressOutbox,authority),[]);
});

test('a version-one pending mastery row keeps its older checks when upgraded',()=>{
  let word=migrateVocabularyProgress({word:'reliable'});
  for(let index=0;index<12;index++)word=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',
    now:1000+index*31*86400000,sessionId:`old-${index}`});
  const old=enqueueWordProgress(null,authority,'reliable',word);
  assert.equal(old.version,1);
  const next=applyVocabularyOutcome(word,{mode:'english_production',outcome:'correct',
    now:1000+12*31*86400000,sessionId:'new'});
  const upgraded=enqueueWordProgress(old,authority,'reliable',next,word);
  assert.equal(upgraded.version,2);
  assert.equal(readWordRewardChecks(upgraded,authority).length,13);
});

test('local storage failure does not report a grade as saved',()=>{
  const active=harness({failLocal:true});
  assert.equal(active.grade('reliable',1000,'unsaved'),null);
  assert.equal(active.context.S.srs.reliable.reviewCount??active.context.S.srs.reliable.n,0);
  assert.equal(active.requests.length,0);
});

test('an unrelated save from an older tab preserves another tab’s unsent word answer',()=>{
  const first=harness({online:false});
  const second=harness({values:first.values,online:false});
  first.grade('reliable',1000,'tab-a');
  second.context.S.dayMin=1;
  assert.equal(second.context.store.saveLocal('learner-a',second.context.S,3),true);
  const durable=first.snapshot();
  assert.deepEqual(readWordRewardChecks(durable.wordProgressOutbox,authority).map(row=>row.sessionId),['tab-a']);
  assert.equal(durable.srs.reliable.n,1);
  const restored=harness({values:first.values,online:false});
  assert.equal(restored.resume(),true);
});

test('an unrelated stale save cannot resurrect already acknowledged word checks',async()=>{
  const first=harness();first.grade('reliable',1000,'acknowledged');
  const second=harness({values:first.values,online:false});
  const sending=first.flush();await tick();
  first.requests[0].pending.resolve({owner:'learner-a',updated:1});assert.equal(await sending,true);
  second.context.S.dayMin=2;second.context.store.saveLocal('learner-a',second.context.S,3);
  assert.deepEqual(readWordRewardChecks(first.snapshot().wordProgressOutbox,authority),[]);
  assert.equal(readWordProgressOutbox(first.snapshot().wordProgressOutbox,authority).length,0);
});

test('two simultaneous tab writes retain both independently stored answer records',()=>{
  const shared=new Map(),first=harness({values:shared,online:false}),second=harness({values:shared,online:false});
  const baseSet=shared.set.bind(shared);let crossed=false,secondResult;
  shared.set=(key,value)=>{
    if(!crossed&&key==='eb_data_learner-a_g3'){crossed=true;secondResult=second.grade('abroad',2000,'tab-b')}
    return baseSet(key,value);
  };
  assert.ok(first.grade('reliable',1000,'tab-a'));assert.ok(secondResult);
  const durable=first.snapshot();
  assert.deepEqual(new Set(readWordRewardChecks(durable.wordProgressOutbox,authority).map(row=>row.sessionId)),new Set(['tab-a','tab-b']));
  assert.equal(durable.srs.reliable.n,1);assert.equal(durable.srs.abroad.n,1);
});

test('journal cleanup is restricted to the deleted owner generation',()=>{
  const active=harness({online:false});active.grade('reliable',1000,'old-owner');
  const newer=harness({values:active.values,online:false,generation:4});newer.grade('abroad',2000,'new-owner');
  assert.equal(active.context.store.clearWordProgressJournal('learner-a',3),true);
  assert.equal([...active.values.keys()].some(key=>key.startsWith('easyboost.word-progress-journal.v1:learner-a:g3:')),false);
  assert.equal([...active.values.keys()].some(key=>key.startsWith('easyboost.word-progress-journal.v1:learner-a:g4:')),true);
});

test('reading card edits survive a stale snapshot and acknowledge only the queued owner generation',()=>{
  const first=harness({online:false});
  const second=harness({values:first.values,online:false});
  const owner={username:'learner-a',generation:3};
  const edit={card:{id:'personal:reliable'},status:'learn',readded:false};
  assert.equal(first.context.store.saveLocal(owner.username,first.context.S,owner.generation,{readingWordEdit:edit}),true);
  second.context.store.saveLocal(owner.username,second.context.S,owner.generation);
  const [written]=first.context.store.readingWordEdits(owner);
  assert.equal(written.edit.card.id,edit.card.id);
  const later={...edit,status:'know'};
  assert.equal(first.context.store.saveLocal(owner.username,first.context.S,owner.generation,{readingWordEdit:later}),true);
  assert.equal(first.context.store.readingWordEdits({...owner,generation:4},[written]).length,0);
  assert.equal(first.context.store.readingWordEdits(owner).length,2);
  assert.equal(first.context.store.readingWordEdits(owner,[written])[0].edit.status,'know');
  assert.equal(first.context.store.clearWordProgressJournal(owner.username,owner.generation),true);
  assert.equal(first.context.store.readingWordEdits(owner).length,0);
});

test('the owner-word projection survives stale general saves and is erased with the owner',()=>{
  const first=harness({online:false});
  const second=harness({values:first.values,online:false});
  const owner={username:'learner-a',generation:3};
  const state={revision:2,personalWords:[{word:'abroad'}],personalWordTombstones:['personal:reliable'],wstatus:{abroad:'learn'}};
  assert.equal(first.context.store.saveReadingWordProjection(owner,state),true);
  assert.equal(second.context.store.saveLocal(owner.username,second.context.S,owner.generation),true);
  assert.deepEqual(first.context.store.readingWordProjection(owner),state);
  assert.equal(second.context.store.readingWordProjection({...owner,username:'learner-b'}),null);
  assert.equal(second.context.store.readingWordProjection({...owner,generation:4}),null);
  assert.equal(first.context.store.clearWordProgressJournal(owner.username,owner.generation),true);
  assert.equal(first.context.store.readingWordProjection(owner),null);
});

test('failed main snapshot rolls back only the newly appended journal answer',()=>{
  const active=harness({online:false,failSnapshot:true});
  assert.equal(active.grade('reliable',1000,'failed-snapshot'),null);
  const restored=harness({values:active.values,online:false});
  assert.equal(restored.context.S.srs.reliable,undefined);
  assert.deepEqual(readWordRewardChecks(restored.snapshot().wordProgressOutbox,authority),[]);
});

test('an unrelated stale save preserves the active lesson and cannot resurrect a cleared lesson',()=>{
  const first=harness({online:false}),second=harness({values:first.values,online:false});
  first.context.S.vocabularyRunner={sessionId:'active-lesson',owner:{username:'learner-a',generation:3},phase:'task'};
  first.context.store.saveLocal('learner-a',first.context.S,3,{wordWorkflowWrite:true});
  second.context.S.dayMin=1;second.context.store.saveLocal('learner-a',second.context.S,3);
  assert.equal(first.snapshot().vocabularyRunner?.sessionId,'active-lesson');
  first.context.S.vocabularyRunner=null;
  first.context.store.saveLocal('learner-a',first.context.S,3,{wordWorkflowWrite:true});
  second.context.store.saveLocal('learner-a',second.context.S,3);
  assert.equal(first.snapshot().vocabularyRunner,null);
});
