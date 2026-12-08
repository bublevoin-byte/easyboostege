import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import * as activity from '../public/learning-activity-contract.js';
import { handoffListeningEvidence } from '../public/learning-activity-recorder.js';
import * as grammarContract from '../public/grammar-domain-contract.js';
import * as grammarCatalog from '../public/grammar-catalog.js';
import * as readingContract from '../public/reading-catalog-contract.js';
import * as readingPilot from '../public/reading-pilot-v1.js';

const owner = { username: 'learner', generation: 4 };
const plain = value => JSON.parse(JSON.stringify(value));
const stripImports = source => source.replace(/^import[\s\S]*?;\r?\n/gmu, '').replace(/^export \{[\s\S]*?\};?\r?\n?/gmu, '').replace(/^export /gmu, '');
const listeningStorageKey = `easyboost.listening-workflow.v1:${owner.username}:${owner.generation}`;
const workflowStoreSource = await fs.readFile(new URL('../public/store.js', import.meta.url), 'utf8');
const ownerIncarnation = await fs.readFile(new URL('../public/owner-incarnation.js', import.meta.url), 'utf8');

async function screen(name, state = {}, { values = new Map(), clock = { now: Date.now() }, rejectArchive = false } = {}) {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', style: {}, dataset: {}, addEventListener() {}, classList: { add() {}, remove() {}, contains: () => true }, setAttribute() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => [], focus() {} });
    return elements.get(id);
  };
  const context = vm.createContext({
    ...activity, ...grammarContract, ...grammarCatalog, ...readingContract, ...readingPilot,
    window: { addEventListener() {} },
    document: { body: { dataset: { learningAccess: 'active' } }, addEventListener() {},
      getElementById: element, querySelector: () => null, querySelectorAll: () => [] },
    navigator: { onLine: true },
    refreshGrammarMissionEntry: async () => {}, leaveGrammarMission() {}, registerReadingDictionaryHistory() {},
    crypto: { randomUUID }, S: state, SRV: false, TOKEN: '', LSLOW: false,
    currentOwnerBinding: () => owner, registerRouteHook() {}, registerAuthorityReset() {}, registerScreenGenerator() {},
    save: () => true, setTxt() {}, toast() {}, gSync() {}, rSync() {}, lSync() {}, lSetSlow() {}, lStop() {},
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}, queueMicrotask: fn => fn(),
    prepareLearningActivityRecording: async () => {}, recordLearningActivityEvidence: async () => {},
    recordCompletedLearningActivity: async () => ({ recorded: true }),
    captureListeningDelivery: async () => ({ path: 'ordinary' }),
    createLearningActivityEvidence: input => ({ id: randomUUID(), helpUsed:false, ...input, startedAt:input.startedAt??Date.now() }),
    prepareVoiceTutorContextResult: () => null, verifyLearningAccessForLaunch: async () => true,
    ui: { escapeHtml: value => String(value) }, rEsc: value => String(value),
  });
  if (name === 'reading') {
    const revisions = { short: 0, full: 0 };
    context.window.EasyBoostStore = {
      readReadingDraft(_owner, kind, fallback) {
        return { revision: revisions[kind], draft: fallback ?? null };
      },
      writeReadingDraft(_owner, kind, revision, draft) {
        if (revisions[kind] !== revision) return { ok: false, reason: 'stale' };
        return { ok: true, revision: ++revisions[kind], draft };
      },
    };
  }
  if (name === 'listening') {
    context.window.localStorage = {
      get length() { return values.size; },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem(key, value) {
        if (context.rejectArchive && key.startsWith('easyboost.listening-review.v1:')) throw new Error('test archive unavailable');
        values.set(key, String(value));
      },
      removeItem: (key) => values.delete(key),
    };
    context.window.navigator = { locks: { request: (_name, _options, callback) => Promise.resolve().then(() => callback({})) } };
    context.window.EasyBoostSync = {
      currentOwnerBinding: () => context.currentOwnerBinding(),
      ownerAuthSnapshot: () => ({ deleted: false, ownerGeneration: owner.generation }),
      queueProgress: async () => true,
      flush() {
        if (!context.listeningEvidenceDrain) {
          const deliver = (...args) => context.recordLearningActivityEvidence(...args);
          context.listeningEvidenceDrain = handoffListeningEvidence(owner, context.window.EasyBoostStore, deliver)
            .finally(() => { context.listeningEvidenceDrain = null; });
        }
        return context.listeningEvidenceDrain;
      },
    };
    context.Date = class FixtureDate extends Date { static now() { return clock.now; } };
    context.rejectArchive = rejectArchive;
    context.listeningStorage = values;
    context.clock = clock;
    context.L_PLAYSVG = '';
    context.recordLearningActivityEvidence = async () => ({ recorded: true });
    vm.runInContext(ownerIncarnation, context);
    vm.runInContext(workflowStoreSource, context);
    const store = context.window.EasyBoostStore;
    if (Object.keys(state).length) store.saveLocal(owner.username, state, owner.generation);
    context.S = store.loadLocal(owner.username, owner.generation);
  }
  for (const module of ['reading', 'listening', 'grammar', 'exam']) {
    const source = await fs.readFile(new URL(`../public/modules/${module}.js`, import.meta.url), 'utf8');
    vm.runInContext(stripImports(source), context);
    context[`${module}Module`] = context.window[`EasyBoost${module[0].toUpperCase()}${module.slice(1)}`];
  }
  vm.runInContext(stripImports(await fs.readFile(new URL(`../public/screens/${name}.js`, import.meta.url), 'utf8')), context);
  context.lSt = () => (context.S.lis = context.listeningModule.normalizeState(context.S.lis));
  context.gExamFmt = seconds => String(seconds);
  return context;
}

const listeningCatalogSetup = 'L_MATCHING_CATALOG_READY=L_TRUE_FALSE_CATALOG_READY=L_INTERVIEW_CATALOG_READY=true;lMtRender=lTfRender=lIqRender=lExamRender=()=>{};lTranscript=()=>"transcript";L_M.forEach((s,i)=>{s.id="matching"+i;s.revision=1});L_TF.forEach((s,i)=>{s.id="truefalse"+i;s.revision=1});L_IN.forEach((s,i)=>{s.id="interview"+i;s.revision=1;s.qs[0].o.push("Fourth option")});';

async function listeningScreen(options) {
  const context = await screen('listening', {}, options);
  vm.runInContext(listeningCatalogSetup, context);
  return context;
}

async function reopenListening(context, options = {}) {
  return listeningScreen({ values: context.listeningStorage, clock: context.clock, ...options });
}

function listeningWorkflow(context) {
  return context.window.EasyBoostStore.readListeningWorkflow(owner);
}

async function drainListening(context) {
  await context.listeningEvidenceDrain;
}

test('failed or concurrent exam audio starts never consume credits; actual start consumes once', async () => {
  const ctx = await listeningScreen();
  assert.equal(await ctx.lExamStart(), true);
  let starts = 0;
  ctx.lPlayListeningSet = async () => { starts++; return false; };
  await ctx.lExamPlay(); await ctx.lExamPlay(); await ctx.lExamPlay();
  assert.equal(starts, 3);
  assert.deepEqual(plain(vm.runInContext('LE.plays', ctx)), [0, 0, 0]);
  let resolve, callbacks, entered;
  const started = new Promise((done) => { entered = done; });
  ctx.lPlayListeningSet = (_set, _lines, _status, options) => { starts++; callbacks = options; entered(); return new Promise(done => { resolve = done; }); };
  const pending = ctx.lExamPlay();
  await started;
  await ctx.lExamPlay();
  assert.equal(starts, 4, 'a second tap cannot reserve another start');
  callbacks.onStarted(); callbacks.onStarted();
  assert.equal(await pending, true);
  assert.deepEqual(plain(listeningWorkflow(ctx).runner.plays), [1, 0, 0]);
  assert.deepEqual(plain(vm.runInContext('LE.plays', ctx)), [1, 0, 0]);
  resolve(false);
  assert.deepEqual(plain(vm.runInContext('LE.plays', ctx)), [1, 0, 0], 'a stop after actual playback still counts');
});

test('short Reading restores zero answers, exact revision, evidence and submitted review without replaying completion', async () => {
  const ctx = await screen('reading');
  const catalog = await readingPilot.loadReadingPilotCatalog();
  ctx.fixtureCatalog = catalog;
  vm.runInContext('catalog=fixtureCatalog;renderTraining=()=>{};renderTrainingResult=()=>{};', ctx);
  for (const kind of ['task10', 'task11', 'task12_18']) {
    await ctx.startTraining(kind);
    await vm.runInContext("editReadingDraft(training,'short',draft=>{draft.answers[0]=0},()=>{})", ctx);
    const snapshot = plain(ctx.S.readingTrainingDraft);
    assert.equal(snapshot.answers[0], 0);
    assert.ok(!JSON.stringify(snapshot).includes('explanationRu'), 'draft contains references and learner state, no catalog keys');
    vm.runInContext('training=null;', ctx);
    assert.equal(ctx.restoreTrainingDraft(), true);
    assert.equal(vm.runInContext('training.answers[0]', ctx), 0);
    assert.equal(vm.runInContext('training.evidence.id', ctx), snapshot.evidence.id);
    ctx.S.readingTrainingDraft.owner.generation++;
    vm.runInContext('training=null;', ctx);
    assert.equal(ctx.restoreTrainingDraft(), false);
    assert.equal(ctx.S.readingTrainingDraft, null);
    ctx.S.readingTrainingDraft = snapshot;
    ctx.S.readingTrainingDraft.set.revision++;
    assert.equal(ctx.restoreTrainingDraft(), false);
  }
});

test('Listening persists matching order, all short responses and full phase/play counters across fresh screen instances', async () => {
  for (const [start, variable] of [['lMt', 'LM'], ['lTf', 'LT'], ['lIq', 'LI']]) {
    const ctx = await listeningScreen();
    assert.equal(await ctx[start](), true);
    assert.equal(await vm.runInContext(`${variable}.sel[0]=0;LPLAYS=1;lPersistRunner();`, ctx), true);
    const fresh = await reopenListening(ctx);
    assert.equal(fresh.lRestoreRunner(), true);
    assert.equal(vm.runInContext(`${variable}.sel[0]`, fresh), 0);
    assert.equal(vm.runInContext('LPLAYS', fresh), 1);
    assert.deepEqual(plain(vm.runInContext(`${variable}.set`, fresh)), plain(vm.runInContext(`${variable}.set`, ctx)));
  }
  const ctx = await listeningScreen();
  assert.equal(await ctx.lExamStart(), true);
  assert.equal(await vm.runInContext('LE.stage=1;LE.selM[0]=0;LE.selT[0]=0;LE.plays=[2,1,0];lPersistRunner();', ctx), true);
  const fresh = await reopenListening(ctx);
  assert.equal(fresh.lRestoreRunner(), true);
  assert.deepEqual(plain(vm.runInContext('[LE.stage,LE.selM[0],LE.selT[0],LE.plays]', fresh)), [1, 0, 0, [2, 1, 0]]);
  const tampered = new Map(ctx.listeningStorage);
  const saved = JSON.parse(tampered.get(listeningStorageKey));
  saved.runner.owner.generation++;
  tampered.set(listeningStorageKey, JSON.stringify(saved));
  const mismatched = await reopenListening(ctx, { values: tampered });
  assert.equal(mismatched.lRestoreRunner(), false);
  assert.equal(vm.runInContext('LE', mismatched), null);
});

test('Listening restores the fourth interview choice in a short or full attempt but rejects it for a three-choice question', async () => {
  for (const full of [false, true]) {
    const active = await listeningScreen();
    if (full) {
      assert.equal(await active.lExamStart(), true);
      assert.equal(await vm.runInContext('LE.stage=2;LE.selI[0]=3;LE.plays=[2,1,1];lPersistRunner();', active), true);
    } else {
      assert.equal(await active.lIq(), true);
      assert.equal(await vm.runInContext('LI.sel[0]=3;LPLAYS=1;lPersistRunner();', active), true);
    }

    const expected = plain(listeningWorkflow(active).runner);
    const fresh = await reopenListening(active);
    assert.equal(fresh.lRestoreRunner(), true, full ? 'full' : 'short');
    assert.deepEqual(plain(fresh.S.listeningRunner), expected);

    const tampered = new Map(active.listeningStorage);
    const saved = JSON.parse(tampered.get(listeningStorageKey));
    saved.runner.answers[full ? 2 : 0][1] = 3;
    tampered.set(listeningStorageKey, JSON.stringify(saved));
    const corrupted = await reopenListening(active, { values: tampered });
    assert.equal(corrupted.lRestoreRunner(), false, 'the other question has only three choices');
    assert.equal(vm.runInContext('LE||LI', corrupted), null);
  }
});

test('Listening opens an earlier result without replacing the active attempt or recording a completion', async () => {
  const active = await listeningScreen();
  assert.equal(await active.lIq(), true);
  vm.runInContext('LI.sel=LI.set.qs.map((item,index)=>index===0?3:item.a);LPLAYS=2;', active);
  assert.equal(await active.lIqCheck(), true);
  await drainListening(active);
  const firstResult = plain(active.S.listeningRunner);

  assert.equal(await active.lMt(), true);
  vm.runInContext('LM.sel=LM.set.a.slice();', active);
  assert.equal(await active.lMtCheck(), true);
  await drainListening(active);
  const secondResult = plain(active.S.listeningRunner);

  assert.equal(await active.lExamStart(), true);
  assert.equal(await vm.runInContext('LE.stage=1;LE.selM[0]=0;LE.plays=[2,1,0];lPersistRunner();', active), true);
  const draft = plain(active.S.listeningRunner);
  const history = plain(active.S.listeningPilotHistory);
  const summary = plain(active.S.lis);

  const fresh = await reopenListening(active);
  let recorded = 0;
  fresh.recordLearningActivityEvidence = async () => { recorded++; };
  fresh.lHub();
  assert.match(fresh.document.getElementById('l_area').innerHTML, /История аудирования/u);
  assert.equal(await fresh.lOpenReview(firstResult.evidence.id), true);
  assert.equal(vm.runInContext('LI.evidence.id', fresh), firstResult.evidence.id);
  assert.deepEqual(plain(vm.runInContext('LI.sel', fresh)), firstResult.answers[0]);
  fresh.lHub();
  assert.equal(await fresh.lOpenReview(secondResult.evidence.id), true);
  assert.equal(vm.runInContext('LM.evidence.id', fresh), secondResult.evidence.id);
  fresh.lHub();
  assert.deepEqual(plain(fresh.S.listeningRunner), draft);
  assert.equal(fresh.lRestoreRunner(), true);
  assert.deepEqual(plain(vm.runInContext('[LE.stage,LE.selM[0],LE.plays,LE.evidence.gist.id]', fresh)),
    [1, 0, [2, 1, 0], draft.evidence.gist.id]);
  assert.deepEqual(plain(fresh.S.lis), summary);
  assert.deepEqual(plain(fresh.S.listeningPilotHistory), history);
  assert.equal(recorded, 0);
});


test('Listening full review retries local storage from the catalog button without recording a second completion', async () => {
  const active = await listeningScreen({ rejectArchive: true });
  const recorded = [];
  active.recordLearningActivityEvidence = async (evidence) => { recorded.push(evidence.id); return { recorded: true }; };
  assert.equal(await active.lExamStart(), true);
  vm.runInContext('LE.selM=LE.m.a.slice();LE.selT=LE.tf.st.map(item=>item.a);LE.selI=LE.iq.qs.map(item=>item.a);', active);
  assert.equal(await active.lExamFinish(), true);
  await drainListening(active);
  assert.equal(active.S.listeningReviewHistory, undefined);
  assert.match(active.document.getElementById('l_network_state').textContent, /Результат сохранён\. История пока недоступна/u);
  const result = plain(listeningWorkflow(active).runner);
  assert.equal(result.phase, 'result');
  const initialWrites = recorded.slice();
  assert.equal(new Set(initialWrites).size, 2, 'one completed full attempt records the two established evidence slices');
  assert.equal(active.S.lis.done, 1);
  const reopened = await reopenListening(active, { rejectArchive: true });
  reopened.recordLearningActivityEvidence = active.recordLearningActivityEvidence;
  assert.equal(reopened.lRestoreRunner(), true);
  assert.equal(await reopened.lExamFinish(), false, 'a persisted result never becomes an editable runner again');
  reopened.lHub();
  assert.match(reopened.document.getElementById('l_network_state').textContent, /Результат сохранён\. История пока недоступна/u);

  reopened.rejectArchive = false;
  reopened.lHub();
  assert.deepEqual(plain(reopened.S.listeningReviewHistory), [result]);
  assert.deepEqual(plain(listeningWorkflow(reopened).runner), result);
  assert.equal(reopened.document.getElementById('l_network_state').textContent, '');
  assert.deepEqual(recorded, initialWrites);
  assert.equal(reopened.S.lis.done, 1);
});

test('Listening full review keeps the exact elapsed time through a cold start, latest review and archive', async () => {
  const active = await listeningScreen();
  assert.equal(await active.lExamStart(), true);
  active.clock.now += 3_260;
  vm.runInContext('LE.selM=LE.m.a.slice();LE.selT=LE.tf.st.map(item=>item.a);LE.selI=LE.iq.qs.map(item=>item.a);', active);
  assert.equal(await active.lExamFinish(), true);
  await drainListening(active);
  const saved = plain(listeningWorkflow(active).runner);
  assert.equal(saved.elapsedMs, 3260);

  active.clock.now += 11_000;
  const fresh = await reopenListening(active);
  assert.equal(fresh.lRestoreRunner(), true);
  assert.match(fresh.document.getElementById('l_area').innerHTML, /Время: 3 ·/u);
  fresh.lHub();
  assert.match(fresh.document.getElementById('l_action_dock').innerHTML, /Открыть последний разбор/u);
  assert.equal(fresh.lRestoreRunner(), true);
  assert.match(fresh.document.getElementById('l_area').innerHTML, /Время: 3 ·/u);
  fresh.lHub();
  assert.equal(await fresh.lOpenReview(saved.evidence.gist.id), true);
  assert.match(fresh.document.getElementById('l_area').innerHTML, /Время: 3 ·/u);
  assert.deepEqual(plain(listeningWorkflow(fresh).runner), saved);
  assert.deepEqual(plain(fresh.S.listeningReviewHistory), [saved]);
});

test('Listening requires confirmation before replacing either a started exam or training', async () => {
  for (const [initial, replacement, field] of [['lExamStart', 'lIq', 'LE.selM'], ['lIq', 'lExamStart', 'LI.sel']]) {
    const active = await listeningScreen();
    assert.equal(await active[initial](), true);
    assert.equal(await vm.runInContext(`${field}[0]=0;lPersistRunner();`, active), true);
    if (initial === 'lExamStart') assert.equal(await active.lExamPause(), true);
    const original = plain(listeningWorkflow(active).runner);
    active.lHub();
    assert.equal(await active[replacement](), false);
    assert.match(active.document.getElementById('l_area').innerHTML, /Заменить незавершённую попытку/u);
    assert.match(active.document.getElementById('l_action_dock').innerHTML, /Отмена/u);
    active.lHub();
    const cold = await reopenListening(active);
    assert.equal(cold.lRestoreRunner(), true);
    assert.deepEqual(plain(listeningWorkflow(cold).runner), original);

    if (initial === 'lExamStart') assert.equal(await cold.lExamPause(), true);
    cold.lHub();
    assert.equal(await cold[replacement](), false);
    assert.equal(await cold.lConfirmReplacement(), true);
    const changed = listeningWorkflow(cold).runner;
    assert.notEqual(changed.kind, original.kind);
    assert.notEqual(changed.evidence.gist?.id ?? changed.evidence.id, original.evidence.gist?.id ?? original.evidence.id);
    assert.ok(changed.answers.every((group) => group.every((answer) => answer === null)));
  }
});

test('Grammar spaced review restores the committed explanation and stable completion event IDs', async () => {
  const ctx = await screen('grammar');
  vm.runInContext('gDue=()=>[1,2];gRenderQ=()=>{};gMap=()=>{};', ctx);
  ctx.gReview();
  vm.runInContext('GS.selectedChoice=0;GS.draftAnswer="kept answer";GS.phase="selected";gPersistRunner();', ctx);
  assert.equal(ctx.S.grammarRunner.schema, 'grammar-review-runner-v1');
  const ids = plain(ctx.S.grammarRunner.queue);
  vm.runInContext('GS=null;', ctx);
  const restored = ctx.gRestoreRunner();
  assert.ok(restored);
  assert.equal(restored.draftAnswer, 'kept answer');
  assert.deepEqual(plain(restored.queue.map(item => ({ id: item.q.id, topicId: item.t, transfer: false }))), ids);
  ctx.S.grammarRunner.owner.generation++;
  assert.equal(ctx.gRestoreRunner(), null);
});

test('Reading completed review restores exact answers without counting a second attempt', async () => {
  const ctx = await screen('reading');ctx.fixtureCatalog = await readingPilot.loadReadingPilotCatalog();
  vm.runInContext('catalog=fixtureCatalog;renderTraining=renderTrainingResult=()=>{};', ctx);
  await ctx.startTraining('task10');
  vm.runInContext('training.answers=training.set.task.texts.map((_,i)=>i);', ctx);
  await ctx.submitTraining();
  const after = plain(ctx.S.readingPilot), eventId = ctx.S.readingTrainingDraft.evidence.id;
  const fresh = await screen('reading', plain(ctx.S));fresh.fixtureCatalog = ctx.fixtureCatalog;
  vm.runInContext('catalog=fixtureCatalog;renderTrainingResult=()=>{};', fresh);
  assert.equal(fresh.restoreTrainingDraft(), true);
  await fresh.submitTraining();
  assert.deepEqual(plain(fresh.S.readingPilot), after);
  assert.equal(fresh.S.readingTrainingDraft.evidence.id, eventId);
  assert.ok(vm.runInContext('training.result', fresh));
  assert.equal(vm.runInContext('training.finishedAt', fresh), ctx.S.readingTrainingDraft.finishedAt);
});

test('Listening short and full submitted reviews restore without inflating history or recording evidence', async () => {
  for (const kind of ['matching', 'true_false', 'interview', 'exam']) {
    const ctx = await listeningScreen();
    if (kind === 'exam') {await ctx.lExamStart();vm.runInContext('LE.selM=LE.m.a.slice();LE.selT=LE.tf.st.map(item=>item.a);LE.selI=LE.iq.qs.map(item=>item.a);', ctx);assert.equal(await ctx.lExamFinish(), true);}
    else if (kind === 'matching') {await ctx.lMt();vm.runInContext('LM.sel=LM.set.a.slice();',ctx);assert.equal(await ctx.lMtCheck(), true);}
    else if (kind === 'true_false') {await ctx.lTf();vm.runInContext('LT.sel=LT.set.st.map(item=>item.a);',ctx);assert.equal(await ctx.lTfCheck(), true);}
    else {await ctx.lIq();vm.runInContext('LI.sel=LI.set.qs.map(item=>item.a);',ctx);assert.equal(await ctx.lIqCheck(), true);}
    await drainListening(ctx);
    const after = plain(ctx.S), fresh = await reopenListening(ctx);
    let recorded = 0;fresh.recordLearningActivityEvidence = async () => { recorded++; };
    assert.equal(fresh.lRestoreRunner(), true, kind);
    assert.equal(recorded, 0, kind);
    assert.deepEqual(plain(fresh.S.lis), after.lis, kind);
    assert.deepEqual(plain(fresh.S.listeningPilotHistory), after.listeningPilotHistory, kind);
    assert.equal(fresh.S.listeningRunner.phase, 'result', kind);
  }
});

test('Grammar answer/explanation and next position resume without skipping or re-counting', async () => {
  const ctx = await screen('grammar');
  vm.runInContext('gDue=()=>[1,2];gRenderQ=()=>{};gMap=()=>{};gAnim=()=>{};', ctx);ctx.gReview();
  vm.runInContext('GS.uiToken=1;',ctx);ctx.gInputChanged('saved before submit', 1);
  assert.equal(ctx.S.grammarRunner.draftAnswer, 'saved before submit');
  vm.runInContext('gAnswer(true,GS.queue[GS.i],{correct:true});GS.phase="explain";gPersistRunner();',ctx);
  const fresh = await screen('grammar', plain(ctx.S));
  vm.runInContext('GS=gRestoreRunner();', fresh);
  assert.equal(vm.runInContext('GS.answerCommitted',fresh), true);
  assert.equal(vm.runInContext('gAnswer(true,GS.queue[GS.i],{correct:true})',fresh), false);
  assert.equal(vm.runInContext('GS.itemOutcomes.at(-1).correct',fresh), true);
  vm.runInContext('gRenderQ=()=>{};', fresh);fresh.gAfterExplain();
  vm.runInContext('GS=gRestoreRunner();', fresh);
  assert.equal(vm.runInContext('GS.i',fresh), 1, 'advance snapshot already incremented the index');
  assert.equal(vm.runInContext('GS.done',fresh), 1);
});

test('Grammar pending completion persists identical event material through failure, reload and retry', async () => {
  const ctx = await screen('grammar');
  vm.runInContext('gDue=()=>[1,2];gRenderQ=()=>{};gMap=()=>{};gAnim=()=>{};', ctx);ctx.gReview();
  vm.runInContext('while(GS.i<GS.queue.length){gAnswer(true,GS.queue[GS.i],{correct:true});GS.phase="explain";gAfterExplain()}',ctx);
  const batches = [];
  ctx.gSubmitMasteryBatch = async entries => { batches.push(plain(entries)); return { queued:false }; };
  await ctx.gFinishRev();
  assert.equal(ctx.S.grammarRunner.phase,'completion_pending');
  const fresh = await screen('grammar',plain(ctx.S));
  vm.runInContext('gAnim=()=>{};GS=gRestoreRunner();',fresh);
  assert.ok(vm.runInContext('GS',fresh));
  fresh.gSubmitMasteryBatch = async entries => { batches.push(plain(entries)); return { results: entries.map(entry => ({ eventId:entry.event.id,applied:true })) }; };
  await fresh.gFinishRev();
  assert.deepEqual(batches[1],batches[0]);
  assert.equal(fresh.S.grammarRunner.phase,'result');
  assert.ok(Object.values(fresh.S.grammarRunner.evidence).every(evidence => evidence.reported),
    'the settled review has durable history as well as a confirmed mastery result');
  vm.runInContext('GS=gRestoreRunner();',fresh);
  await fresh.gFinishRev();
  assert.equal(batches.length,2,'reopening saved result never resubmits mastery');
});

test('late media startup cannot charge a changed owner or a different exam stage', async () => {
  const ctx = await listeningScreen();
  assert.equal(await ctx.lExamStart(), true);
  let options, resolve, entered;
  ctx.lPlayListeningSet = (_set,_lines,_status,callbacks) => {options=callbacks;entered();return new Promise(done => {resolve=done;});};
  const stageStart = new Promise((done) => { entered = done; });
  const pending=ctx.lExamPlay();await stageStart;vm.runInContext('LE.stage=1;',ctx);options.onStarted();resolve(false);await pending;
  assert.deepEqual(plain(vm.runInContext('LE.plays',ctx)),[0,0,0]);
  vm.runInContext('LE.stage=0;',ctx);
  const ownerStart = new Promise((done) => { entered = done; });
  const second=ctx.lExamPlay();await ownerStart;ctx.currentOwnerBinding=()=>({...owner,generation:5});options.onStarted();resolve(false);await second;
  assert.deepEqual(plain(vm.runInContext('LE.plays',ctx)),[0,0,0]);
});

test('Listening rejects changed catalog revisions, corrupt matching order and malformed assistance state', async () => {
  const ctx = await listeningScreen();
  assert.equal(await ctx.lMt(), true);
  for(const corrupt of [snapshot=>{snapshot.sets[0].revision++;},snapshot=>{snapshot.sets[0].order.fill(0);},snapshot=>{snapshot.help=true;}]){
    const tampered = new Map(ctx.listeningStorage);
    const saved = JSON.parse(tampered.get(listeningStorageKey));
    corrupt(saved.runner);
    tampered.set(listeningStorageKey, JSON.stringify(saved));
    const fresh = await reopenListening(ctx, { values: tampered });
    assert.equal(fresh.lRestoreRunner(),false);
    assert.equal(vm.runInContext('LM', fresh),null);
  }
});

test('Grammar rejects stale revisions and explains discarded review state at entry', async () => {
  const ctx=await screen('grammar');vm.runInContext('gDue=()=>[1];gRenderQ=()=>{};gMap=()=>{};',ctx);ctx.gReview();
  ctx.S.grammarRunner.catalogRevision='missing-revision';
  ctx.initGrammar();
  assert.equal(ctx.S.grammarRunner,null);
  assert.match(ctx.document.getElementById('g_network_state').textContent,/устарел/u);
});

test('adaptive Listening reopens the same catalog set and attempt after return', async () => {
  const active = await listeningScreen();
  const adaptiveBinding = { sessionId: randomUUID(), blockId: 'asb_aaaaaaaaaaaaaaaa_01', expectedRevision: 1 };
  const options = { adaptiveBinding, authorityCurrent: () => true };
  const contentRef = 'builtin:listening:matching:v1';
  const launch = (view) => view.launchListeningPractice
    ? view.launchListeningPractice('matching', contentRef, options)
    : view.lMt();
  assert.equal(await launch(active), true);
  assert.equal(await active.lMtPick(0, 0), true);
  const started = plain(listeningWorkflow(active));

  const reopened = await reopenListening(active);
  assert.equal(reopened.lRestoreRunner(), true);
  assert.equal(await launch(reopened), true, 'the plan must reopen its draft without a replacement dialog');
  assert.deepEqual(started.runner.adaptiveBinding, adaptiveBinding);
  assert.deepEqual(plain(listeningWorkflow(reopened)), started, 're-entry preserves the set, answer, UUID and workflow revision');

  const renewed = { ...adaptiveBinding, expectedRevision: 2 };
  assert.equal(await reopened.launchListeningPractice('matching', contentRef, { ...options, adaptiveBinding: renewed }), true);
  const updated = plain(listeningWorkflow(reopened));
  assert.deepEqual(updated.runner, { ...started.runner, adaptiveBinding: renewed });

  const different = { ...adaptiveBinding, blockId: 'asb_aaaaaaaaaaaaaaaa_02', expectedRevision: 3 };
  assert.equal(await reopened.launchListeningPractice('matching', contentRef, { ...options, adaptiveBinding: different }), false);
  assert.match(reopened.document.getElementById('l_area').innerHTML, /Заменить незавершённую попытку/u);
  assert.deepEqual(plain(listeningWorkflow(reopened)), updated, 'a different block cannot silently replace an unfinished answer');
  reopened.prepareLearningActivityRecording = async () => ({ adaptiveRuntimeSnapshot: () => ({ active: different }) });
  assert.equal(await reopened.lConfirmReplacement(), true);
  const next = plain(listeningWorkflow(reopened)).runner;
  assert.notEqual(next.evidence.id, started.runner.evidence.id, 'explicitly opening a different block allocates its own attempt');
  assert.deepEqual(next.adaptiveBinding, different);
  assert.deepEqual(next.answers[0], next.answers[0].map(() => null));
});
