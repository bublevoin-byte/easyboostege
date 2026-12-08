import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  learningActivityPool,
  learningActivitySource,
  listeningActivityId,
  readingActivityId,
  splitLearningActivityDuration,
} from '../public/learning-activity-contract.js';
import {
  interviewSetForLegacyScreen,
  loadInterviewCatalog,
  loadMatchingCatalog,
  loadTrueFalseCatalog,
  matchingSetForLegacyScreen,
  trueFalseSetForLegacyScreen,
} from '../public/listening-catalog-contract.js';
import {
  READING_CATALOG_ID,
  READING_CATALOG_REVISION,
  READING_FULL_ATTEMPT_VERSION,
  READING_KINDS,
  READING_KIND_RULES,
  adaptLegacyReadingFallback,
  assertReadingCatalog,
  assertReadingSet,
  loadReadingCatalog,
  parseReadingAdaptiveContentRef,
  readingAdaptiveContentRef,
  readingLearningActivityContract,
  readingSavedWorkMetadata,
  readingSourceContext,
  readingSourceContextFromSets,
  readingSetForLegacyScreen,
  readingSetForVoiceTutor,
  readingSetReference,
} from '../public/reading-catalog-contract.js';
import {
  normalizeVocabularyWord,
  personalVocabularyCardId,
  upsertReadingVocabularyCard,
} from '../public/vocabulary-domain.js';
import {
  assembleReadingPilotCatalog,
  loadReadingPilotCatalog,
  loadReadingTask10Shard,
  loadReadingTask11Shard,
  loadReadingTask12Shard,
} from '../public/reading-pilot-v1.js';
import {
  LISTENING_INTERVIEW_SETS,
  LISTENING_MATCHING_SETS,
  LISTENING_TRUE_FALSE_SETS,
} from '../public/listening-pilot-v1.js';
import {
  GRAMMAR_PRACTICE_MODES,
  isGrammarErrorCode,
  parseGrammarConfusionPair,
} from '../public/grammar-domain-contract.js';

const [
  recorderFile,
  ownerIncarnationFile,
  syncFile,
  readingModuleFile,
  readingScreenFile,
  listeningModuleFile,
  listeningScreenFile,
] = await Promise.all([
  fs.readFile(new URL('../public/learning-activity-recorder.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/owner-incarnation.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/sync.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/modules/reading.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/screens/reading.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/modules/listening.js', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/screens/listening.js', import.meta.url), 'utf8'),
]);

const recorderSource = recorderFile
  .replace(/^import\s*\{[\s\S]*?\}\s*from\s*'\.\/adaptive-session-runtime\.js';\r?\n/mu, '')
  .replace(/^import .*;\r?\n/gmu, '')
  .replace(/^export /gmu, '')
  .concat('\nwindow.__learningActivityRecorderTest={captureListeningDelivery,createLearningActivityEvidence,recordCompletedLearningActivity,recordLearningActivityEvidence,handoffListeningEvidence,stageReadingSection,flushStagedReadingSection,ackStagedReadingSection};');
const readingModuleSource = readingModuleFile.replace(/^import[\s\S]*?from ['"][^'"]+['"];\r?\n/gmu, '');
const listeningModuleSource = listeningModuleFile.replace(/^import .*;\r?\n/mu, '');
const readingPilotCatalog = await loadReadingPilotCatalog();

function executableScreen(source, exposed) {
  return source
    .replace(/^import(?:[\s\S]*?)from '[^']+';\r?\n/gmu, '')
    .replace(/^export \{[\s\S]*?\};\r?\n?/mu, '')
    .concat(exposed);
}

function elementStore() {
  const elements = new Map();
  let created = 0;
  function radioGroups(markup) {
    const groups = [...markup.matchAll(/<div\b(?=[^>]*\brole="radiogroup")[^>]*>[\s\S]*?<\/div>/gu)];
    return groups.map(([group]) => ({
      children: [...group.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gu)].map(([, attributes, innerHTML]) => {
        const values = new Map([...attributes.matchAll(/\b(aria-checked|tabindex|class)="([^"]*)"/gu)]
          .map(([, name, value]) => [name, value]));
        return {
          innerHTML,
          getAttribute(name) { return values.get(name) ?? null; },
          setAttribute(name, value) { values.set(name, value); },
        };
      }),
    }));
  }
  function element(id) {
    if (!elements.has(id)) {
      let markup = '';
      let groups = [];
      elements.set(id, {
        id,
        get innerHTML() { return markup; },
        set innerHTML(value) { markup = value; groups = radioGroups(value); this.fullRenders += 1; },
        fullRenders: 0,
        textContent: '',
        value: '',
        style: {},
        dataset: {},
        children: [],
        firstChild: null,
        setAttribute() {},
        addEventListener() {},
        focus() {},
        classList: { contains() { return true; }, add() {}, remove() {} },
        appendChild(child) { this.children.push(child); },
        insertBefore(child) { this.children.unshift(child); },
        scrollIntoView() {},
        querySelector() { return element(`${id}:child`); },
        querySelectorAll(selector) {
          return selector === '[role="radiogroup"]' ? groups : [];
        },
      });
    }
    return elements.get(id);
  }
  return {
    element,
    document: {
      addEventListener() {},
      getElementById: element,
      querySelector() { return element('query'); },
      createElement(tag) {
        created += 1;
        const node = element('created:' + created);
        if (tag === 'template') node.content = { querySelectorAll: (selector) => node.querySelectorAll(selector) };
        return node;
      },
    },
  };
}

function createSubjectHarness(subject, {
  offline = false,
  slow = false,
  listeningAudioStatus = 'static',
  listeningStartGate = null,
  generateAiContentImpl = null,
  apiGetImpl = null,
  readingCatalogLoader = null,
  listeningCatalogLoaders = null,
  verifyLearningAccessImpl = null,
  preinstallCatalogs = true,
  server = false,
  deferTimers = false,
  listeningArchiveAvailable = true,
} = {}) {
  let now = 10_000;
  let intervalSequence = 0;
  let timeoutSequence = 0;
  let stopCalls = 0;
  let listeningPlaying = false;
  let canWriteListeningArchive = listeningArchiveAvailable;
  let nextListeningLock = null;
  const intervals = new Map();
  const delayedTimeouts = new Map();
  let active = null;
  let activeOwner = { username: 'learner-a', generation: 0 };
  let uuid = 100;
  const ordinary = [];
  const adaptive = [];
  const posts = [];
  const voiceResults = [];
  const staticPlays = [];
  const invalidations = [];
  const routeHooks = [];
  const authorityResetHooks = [];
  const values = new Map();
  const localSnapshots = new Map();
  const localReadingDrafts = new Map();
  const localListeningWorkflows = new Map();
  const localListeningReviews = new Map();
  const fullReceipts = new Map();
  const fullReadingTotals = { task10: { correct: 0, total: 0 }, task11: { correct: 0, total: 0 }, task12_18: { correct: 0, total: 0 } };
  let completedSections = 0;
  const snapshot = (value) => JSON.parse(JSON.stringify(value));
  const localKey = (username, generation) => JSON.stringify([username, generation]);
  const listeningKey = (authority) => localKey(authority.username, authority.generation);
  const ownsListeningWorkflow = (authority) => authority?.username === activeOwner.username
    && authority.generation === activeOwner.generation;
  const readingKey = (authority, kind) => JSON.stringify([authority.username, authority.generation, kind]);
  const readingFields = { full: 'readingPilotDraft', short: 'readingTrainingDraft' };
  const navigator = { onLine: !offline, locks: {
    request(_name, _options, callback) { return Promise.resolve(callback({ name: 'owner-incarnation' })); },
  } };
  const localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  const { element, document } = elementStore();
  class TestDate extends Date {
    static now() { return now; }
  }
  const window = {
    localStorage,
    navigator,
    __sub: { authenticated: true, active: true, username: activeOwner.username, capabilities: { readingFullCommit: true } },
    addEventListener() {},
    EasyBoostApi: {
      async post(path, body) {
        posts.push({ path, body: JSON.parse(JSON.stringify(body)) });
        if (path === '/api/v1/reading/full-submissions') return confirmReadingRows(body.attempts);
        return { ok: true };
      },
      responseOwner: (payload) => payload?.__owner || '',
    },
  };
  const S = subject === 'reading'
    ? { read: { h: { ok: 0, tot: 0 }, q: { ok: 0, tot: 0 }, g: { ok: 0, tot: 0 }, texts: 0 } }
    : { lis: { m: { ok: 0, tot: 0 }, tf: { ok: 0, tot: 0 }, iq: { ok: 0, tot: 0 }, done: 0 } };
  window.EasyBoostStore = {
    loadLocal(username, generation) {
      const state = snapshot(localSnapshots.get(localKey(username, generation)) ?? S);
      for (const [kind, field] of Object.entries(readingFields)) {
        const current = localReadingDrafts.get(readingKey({ username, generation }, kind));
        if (current) state[field] = snapshot(current.draft);
      }
      const reviews = localListeningReviews.get(localKey(username, generation));
      if (reviews) state.listeningReviewHistory = snapshot([...reviews.values()]);
      return state;
    },
    saveLocal(username, state, generation) { localSnapshots.set(localKey(username, generation), snapshot(state)); return true; },
    readReadingDraft(authority, kind, fallback) {
      const current = localReadingDrafts.get(readingKey(authority, kind));
      if (current) return snapshot(current);
      const state = window.EasyBoostStore.loadLocal(authority.username, authority.generation);
      const field = readingFields[kind];
      return { revision: 0, draft: Object.hasOwn(state, field) ? state[field] : fallback };
    },
    writeReadingDraft(authority, kind, revision, draft, options = {}) {
      if (authority.username !== activeOwner.username || authority.generation !== activeOwner.generation) {
        return { ok: false, reason: 'owner_changed' };
      }
      const current = window.EasyBoostStore.readReadingDraft(authority, kind);
      if (current.revision !== revision) return { ok: false, reason: 'stale', current };
      const next = options.clockOnly
        ? { revision, draft: { ...current.draft, durationMs: Math.max(current.draft?.durationMs ?? 0, draft.durationMs) } }
        : { revision: revision + 1, draft: snapshot(draft) };
      localReadingDrafts.set(readingKey(authority, kind), next);
      return { ok: true, ...snapshot(next) };
    },
    readListeningWorkflow(authority) {
      if (!ownsListeningWorkflow(authority)) return null;
      const record = localListeningWorkflows.get(listeningKey(authority));
      return snapshot(record ?? { revision: 0, runner: null, progress: {}, pending: [] });
    },
    checkpointListeningClock(authority, revision, id, elapsedMs) {
      const record = this.readListeningWorkflow(authority);
      const runner = record?.runner;
      if (record?.revision !== revision || runner?.kind !== 'exam' || runner.phase !== 'question'
        || runner.evidence.gist.id !== id) return false;
      runner.elapsedMs = Math.max(runner.elapsedMs, elapsedMs);
      localListeningWorkflows.set(listeningKey(authority), record);
      return true;
    },
    withListeningWorkflow(authority, callback) {
      const run = () => {
        const record = this.readListeningWorkflow(authority);
        if (!record) return { status: 'owner_changed', record: null };
        return callback(record, authority);
      };
      if (!nextListeningLock) return run();
      const lock = nextListeningLock;
      nextListeningLock = null;
      return lock.promise.then(run);
    },
    commitListeningWorkflow(authority, expectedRevision, next, lockToken) {
      const record = this.readListeningWorkflow(authority);
      if (!record) return { status: 'owner_changed', record: null };
      assert.equal(lockToken, authority, 'a Listening mutation must run under the workflow lock');
      if (record.revision !== expectedRevision) return { status: 'stale', record };
      const pending = new Map(record.pending.map((entry) => [entry.id, entry]));
      for (const entry of next.pending) if (!pending.has(entry.id)) pending.set(entry.id, entry);
      const saved = snapshot({ ...next, revision: expectedRevision + 1, pending: [...pending.values()] });
      localListeningWorkflows.set(listeningKey(authority), saved);
      return { status: 'saved', record: snapshot(saved) };
    },
    ackListeningEvidence(authority, ids) {
      const record = this.readListeningWorkflow(authority);
      if (!record) return false;
      record.pending = record.pending.filter(({ id }) => !ids.includes(id));
      localListeningWorkflows.set(listeningKey(authority), record);
      return true;
    },
    saveListeningReview(authority, review) {
      if (!ownsListeningWorkflow(authority) || !canWriteListeningArchive) return false;
      const key = listeningKey(authority);
      const reviews = localListeningReviews.get(key) || new Map();
      const id = review.kind === 'exam' ? review.evidence.gist.id : review.evidence.id;
      if (!reviews.has(id)) reviews.set(id, snapshot(review));
      localListeningReviews.set(key, reviews);
      return true;
    },
  };
  function confirmReadingRows(attempts) {
    const [gist, detail] = attempts;
    const attemptId = gist.metadata.readingAttemptId;
    const accepted = fullReceipts.get(attemptId);
    if (accepted) return { ...snapshot(accepted), duplicate: true };
    const refs = [gist.metadata.readingSetId, ...detail.metadata.readingSetRefs.split('|').map((ref) => ref.split('@')[0])];
    const vectors = [gist.metadata.readingAnswers, detail.metadata.readingAnswers.slice(0, 6), detail.metadata.readingAnswers.slice(6)];
    const sets = refs.map((id, index) => {
      const { kind, revision } = readingPilotCatalog.sets.find((set) => set.id === id);
      return { id, kind, revision, answers: [...vectors[index]].map((digit) => digit === '-' ? null : Number(digit)) };
    });
    const incomplete = vectors.some((vector) => vector.includes('-'));
    if (!incomplete) {
      completedSections += 1;
      for (const { id, kind, answers } of sets) {
        const { task } = readingPilotCatalog.sets.find((set) => set.id === id);
        const expected = task.answers || task.questions.map(({ answer }) => answer);
        fullReadingTotals[kind].correct += answers.filter((answer, index) => answer === expected[index]).length;
        fullReadingTotals[kind].total += answers.length;
      }
    }
    const receipt = { __owner: activeOwner.username, incomplete, duplicate: false, conflict: false,
      work: { attemptId, catalogRevision: gist.metadata.readingCatalogRevision, durationMs: gist.durationMs + detail.durationMs, sets },
      readingFullProgress: { version: 1, completedSections, totals: snapshot(fullReadingTotals), sets: [] } };
    fullReceipts.set(attemptId, snapshot(receipt));
    return receipt;
  }
  const context = vm.createContext({
    window,
    localStorage,
    navigator,
    EasyBoostApi: window.EasyBoostApi,
    readingActivityId,
    listeningActivityId,
    learningActivityPool,
    learningActivitySource,
    splitLearningActivityDuration,
    assertReadingCatalog,
    loadReadingCatalog,
    parseReadingAdaptiveContentRef,
    readingAdaptiveContentRef,
    readingLearningActivityContract,
    readingSourceContext,
    readingSourceContextFromSets,
    readingSetForLegacyScreen,
    readingSetForVoiceTutor,
    READING_CATALOG_ID,
    READING_CATALOG_REVISION,
    READING_FULL_ATTEMPT_VERSION,
    READING_KINDS,
    READING_KIND_RULES,
    assertReadingSet,
    readingSetReference,
    adaptLegacyReadingFallback,
    assembleReadingPilotCatalog,
    loadReadingPilotCatalog,
    loadReadingTask10Shard,
    loadReadingTask11Shard,
    loadReadingTask12Shard,
    LISTENING_MATCHING_SETS,
    LISTENING_INTERVIEW_SETS,
    LISTENING_TRUE_FALSE_SETS,
    interviewSetForLegacyScreen,
    loadInterviewCatalog: listeningCatalogLoaders?.interview || loadInterviewCatalog,
    loadMatchingCatalog: listeningCatalogLoaders?.matching || loadMatchingCatalog,
    loadTrueFalseCatalog: listeningCatalogLoaders?.trueFalse || loadTrueFalseCatalog,
    matchingSetForLegacyScreen,
    trueFalseSetForLegacyScreen,
    loadAdaptiveSessionRuntime: async () => ({
      adaptiveRuntimeSnapshot: () => ({ active }),
      completeAdaptiveModuleActivity: async (completion) => {
        adaptive.push(JSON.parse(JSON.stringify(completion)));
        return { execution: { revision: 2 } };
      },
    }),
    S,
    currentUser: activeOwner.username,
    PILOT_CATALOG: readingPilotCatalog,
    SRV: server,
    TOKEN: server ? 'test-token' : '',
    WBTN: 'background:#fff;color:#2B2B2B;border:1px solid #F0EAE2;',
    EGE_WORDS: [],
    LSLOW: slow,
    L_PLAYSVG: '',
    document,
    TextEncoder,
    crypto: { subtle: crypto.subtle, randomUUID: () => `10000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` },
    Date: TestDate,
    Math,
    JSON,
    Object,
    Number,
    String,
    Boolean,
    Array,
    Set,
    Promise,
    RegExp,
    Error,
    TypeError,
    console,
    setInterval: (callback) => { const id = ++intervalSequence; intervals.set(id, callback); return id; },
    clearInterval: (id) => { intervals.delete(id); },
    setTimeout: (callback, milliseconds = 0) => {
      const id = ++timeoutSequence;
      if (!deferTimers && milliseconds < 15_000) callback();
      else delayedTimeouts.set(id, { callback, at: now + milliseconds });
      return id;
    },
    clearTimeout(id) { delayedTimeouts.delete(id); },
    queueMicrotask: (callback) => callback(),
    matchMedia: () => ({ matches: false }),
    registerRouteHook(callback) { routeHooks.push(callback); },
    registerReadingDictionaryHistory() {},
    registerAuthorityReset(callback) { authorityResetHooks.push(callback); },
    registerScreenGenerator() {},
    currentOwnerBinding: () => ({ ...activeOwner }),
    closeReadingWordPopover() {},
    apiGet: (...args) => (apiGetImpl ? apiGetImpl(...args) : Promise.reject(new Error('Unexpected Reading report request'))),
    apiResponseOwner: (payload) => payload?.__owner || '',
    apiIsAuthorityFailure: () => false,
    invalidateLearningAuthority: async (authority) => { invalidations.push({ ...authority }); },
    verifyLearningAccessForLaunch: (...args) => verifyLearningAccessImpl ? verifyLearningAccessImpl(...args) : Promise.resolve(true),
    prepareVoiceTutorContextResult: ({ module, set, selections }) => ({
      module,
      setId: set.voice.id,
      revision: set.voice.revision,
      answers: set.qs.map((question, index) => question.o[selections[index]]),
      resultSlot(question, index) {
        return selections[index] === question.a ? '' : `<div data-voice-item="${question.voice.id}"></div>`;
      },
    }),
    registerVoiceTutorContextResult: async (result) => { voiceResults.push(result); return result; },
    generateAiContent: (...args) => (generateAiContentImpl ? generateAiContentImpl(...args) : Promise.resolve(null)),
    save() { return window.EasyBoostStore.saveLocal(activeOwner.username, S, activeOwner.generation); },
    setTxt() {},
    toast() {},
    ui: { animate() {}, markAnswer() {} },
    wDeco: () => '',
    rWordsHtml: (value) => String(value),
    rEsc: (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'),
    rSync() {},
    wSync() {},
    wBase: (value) => value,
    normalizeVocabularyWord,
    personalVocabularyCardId,
    upsertReadingVocabularyCard,
    GRAMMAR_PRACTICE_MODES,
    isGrammarErrorCode,
    parseGrammarConfusionPair,
    readingSavedWorkMetadata,
    srsRecordVocabularyOutcome() {},
    lSync() {},
    lSetSlow() {},
    lPlayRaw() {},
    lPlayListeningSet(set, lines, onStatus, lifecycle) {
      staticPlays.push({ setId: set?.id || null, lines: lines.length });
      const source = slow ? 'assisted-slow' : listeningAudioStatus;
      const start = async () => {
        if (lifecycle?.isCurrent?.() === false) return false;
        if (typeof onStatus === 'function') onStatus(source);
        const approved = source === 'static' ? await lifecycle?.onStarted?.() : await lifecycle?.authorizeAssistance?.(source);
        if (approved === false || lifecycle?.isCurrent?.() === false) return false;
        // This fixture represents audio that actually started, including assisted fallback.
        listeningPlaying = true;
        return source === 'static';
      };
      return listeningStartGate ? listeningStartGate.then(start) : Promise.resolve(start());
    },
    lPause() { return true; },
    lResume() { return Promise.resolve(true); },
    lStop() { stopCalls += 1; listeningPlaying = false; },
    examModule: {
      elapsedSeconds: (startedAt, endedAt) => Math.floor((endedAt - startedAt) / 1_000),
      record: (record, score) => ({
        ...(record || {}),
        n: Number(record?.n || 0) + 1,
        last: score,
        best: Math.max(Number(record?.best || 0), score),
      }),
      maxScore: (parts) => parts.reduce((sum, part) => sum + part[2], 0),
      weakestSection: (parts) => ({ label: parts[0][0] }),
      badge: () => '',
      sectionLine: () => '',
    },
    gExamFmt: (seconds) => String(seconds),
  });

  if (offline) {
    vm.runInContext(ownerIncarnationFile, context);
    vm.runInContext(syncFile, context);
    window.EasyBoostSync.setOwner('learner-a');
  } else {
    const stagedReading = new Map();
    window.EasyBoostSync = {
      currentOwnerBinding() { return { ...activeOwner }; },
      async saveModuleAttempt(attempt) {
        ordinary.push(JSON.parse(JSON.stringify(attempt)));
        return true;
      },
      async queueReadingFullSubmission(attempts) {
        const id = attempts[0].metadata.readingAttemptId;
        if (!stagedReading.has(id)) stagedReading.set(id, snapshot(attempts));
        return { queued: true };
      },
      async queueProgress() { return true; },
      async flushReadingFullSubmission(id) {
        const rows = stagedReading.get(id);
        if (!rows) return { status: 'not_staged' };
        if (!fullReceipts.has(id)) ordinary.push(...snapshot(rows));
        return { status: 'confirmed', receipt: confirmReadingRows(rows) };
      },
      async ackReadingFullSubmission(id) { return stagedReading.delete(id); },
    };
  }
  vm.runInContext(recorderSource, context);
  context.captureListeningDelivery = window.__learningActivityRecorderTest.captureListeningDelivery;
  context.recordCompletedLearningActivity = window.__learningActivityRecorderTest.recordCompletedLearningActivity;
  context.createLearningActivityEvidence = window.__learningActivityRecorderTest.createLearningActivityEvidence;
  context.recordLearningActivityEvidence = window.__learningActivityRecorderTest.recordLearningActivityEvidence;
  context.stageReadingSection = window.__learningActivityRecorderTest.stageReadingSection;
  context.flushStagedReadingSection = window.__learningActivityRecorderTest.flushStagedReadingSection;
  context.ackStagedReadingSection = window.__learningActivityRecorderTest.ackStagedReadingSection;

  if (subject === 'listening') {
    const sync = window.EasyBoostStore.sync = window.EasyBoostSync;
    const { handoffListeningEvidence } = window.__learningActivityRecorderTest;
    if (offline) sync.configureListeningHandoff(handoffListeningEvidence);
    else {
      let handoff;
      sync.flush = () => handoff ??= handoffListeningEvidence(sync.currentOwnerBinding(), window.EasyBoostStore)
        .finally(() => { handoff = null; });
    }
  }

  if (subject === 'reading') {
    context.rSt = () => S.read;
    vm.runInContext(readingModuleSource, context);
    context.readingModule = readingCatalogLoader
      ? { ...window.EasyBoostReading, loadPilotCatalog: readingCatalogLoader }
      : window.EasyBoostReading;
    vm.runInContext(executableScreen(readingScreenFile, `
      var __readingQuestionIndex=0;
      window.__subjectEvidenceTest={
        installCatalog:function(){catalog=PILOT_CATALOG},
        init:initReading,
        hub:rHub,
        loadReport:loadReadingReport,
        invalidateView:function(){readingViewGeneration+=1;reportRequestId+=1},
        startAdaptive:function(kind,cefr,contentRef){return launchReadingPractice(kind,cefr,contentRef)},
        currentContract:function(){return training&&readingModule.learningContract(training.set)},
        currentOwner:function(){return training&&training.authority.username},
        startHeadings:function(){return rHl()},
        completeHeadings:function(correct){training.answers=training.set.task.answers.map(function(answer){return correct===false?(answer+1)%training.set.task.headings.length:answer});submitTraining()},
        startQuestions:function(){__readingQuestionIndex=0;return rQs()},
        answerQuestion:function(correct){if(!training||__readingQuestionIndex>=training.set.task.questions.length)return false;
          var question=training.set.task.questions[__readingQuestionIndex];training.answers[__readingQuestionIndex]=correct===false?(question.answer+1)%question.options.length:question.answer;
          __readingQuestionIndex+=1;if(__readingQuestionIndex===training.answers.length)submitTraining();return true},
        startGaps:function(){return rGp()},
        completeGaps:function(correct){training.answers=training.set.task.answers.map(function(answer){return correct===false?(answer+1)%training.set.task.fragments.length:answer});submitTraining()},
        startExam:rExamStart,
        completeExam:function(){KINDS.forEach(function(kind){var set=full.attempt.section.sets[kind];full.attempt.answers[kind]=kind==='task12_18'?set.task.questions.map(function(question){return question.answer}):set.task.answers.slice()});return confirmFullSubmit()},
      };
    `), context);
    if (preinstallCatalogs) window.__subjectEvidenceTest.installCatalog();
  } else {
    context.lSt = () => S.lis;
    vm.runInContext(listeningModuleSource, context);
    context.listeningModule = window.EasyBoostListening;
    vm.runInContext(executableScreen(listeningScreenFile, `
      window.__subjectEvidenceTest={
        init:initListening,
        generateDialog:genListening,
        generateBackground:lGen,
        invalidateView:function(){L_VIEW_GENERATION+=1;L_AI_GENERATION+=1},
        dialog:function(){return LIS},
        ai:function(){return S.lisAi},
        startMatching:lMt,
        installMatchingCatalog:function(sets){lSetMatchingCatalog(sets||LISTENING_MATCHING_SETS)},
        installTrueFalseCatalog:function(sets){lSetTrueFalseCatalog(sets||LISTENING_TRUE_FALSE_SETS)},
        installInterviewCatalog:function(sets){lSetInterviewCatalog(sets||LISTENING_INTERVIEW_SETS)},
        currentSetIds:function(){return {matching:LM&&LM.set.id,trueFalse:LT&&LT.set.id,interview:LI&&LI.set.id,
          exam:LE&&{matching:LE.m.id,trueFalse:LE.tf.id,interview:LE.iq.id}}},
        playMatching:function(){return lPlay(lMtLines())},
        stopListening:lStopListening,
        selectMatching:function(index){return lMtPick(index,LM.set.a[index])},
        completeMatching:async function(correct){
          for(const [index,answer] of LM.set.a.entries())await lMtPick(index,correct===false?(answer+1)%LM.set.st.length:answer);
          return lMtCheck();
        },
        nextMatching:lMtNext,
        startTrueFalse:lTf,
        playTrueFalse:function(){return lPlay(LT.set.d)},
        completeTrueFalse:async function(correct){
          for(const [index,item] of LT.set.st.entries())await lTfPick(index,correct===false?(item.a+1)%3:item.a);
          return lTfCheck();
        },
        nextTrueFalse:lTfNext,
        startInterview:lIq,
        playInterview:function(){return lPlay(LI.set.d)},
        completeInterview:async function(correct){
          for(const [index,item] of LI.set.qs.entries())await lIqPick(index,correct===false?(item.a+1)%item.o.length:item.a);
          return lIqCheck();
        },
        nextInterview:lIqNext,
        startExam:lExamStart,
        playExam:lExamPlay,
        selectExamMatching:async function(){
          for(const [index,answer] of LE.m.a.entries())await lExamPick('selM',index,answer);
        },
        nextExamStage:function(){return lExamStage(1)},
        hub:lHub,
        resumeExam:lRestoreRunner,
        examState:function(){return LE&&{stage:LE.stage,t0:LE.t0,pausedAt:LE.pausedAt,interval:LE.iv,selections:LE.selM.slice(),plays:LE.plays.slice()}},
        showExamInterview:advanceToInterview,
        firstExamInterviewExplanation:function(){return LE.iq.qs[0].e},
        completeExam:async function(interviewCorrect){
          await advanceToInterview();
          for(const [index,item] of LE.iq.qs.entries())await lExamPick('selI',index,interviewCorrect===false?(item.a+1)%item.o.length:item.a);
          return lExamFinish();
        },
        finishExam:lExamFinish,
        restartExam:lExamRestart,
      };
      async function advanceToInterview(){
        if(LE.stage===0){
          for(const [index,answer] of LE.m.a.entries())await lExamPick('selM',index,answer);
          await lExamStage(1);
        }
        if(LE.stage===1){
          for(const [index,item] of LE.tf.st.entries())await lExamPick('selT',index,item.a);
          await lExamStage(2);
        }
      }
    `), context);
    if (preinstallCatalogs) {
      window.__subjectEvidenceTest.installMatchingCatalog();
      window.__subjectEvidenceTest.installTrueFalseCatalog();
      window.__subjectEvidenceTest.installInterviewCatalog();
    }
  }

  return {
    screen: window.__subjectEvidenceTest,
    element,
    ordinary,
    adaptive,
    posts,
    voiceResults,
    staticPlays,
    invalidations,
    values,
    navigator,
    sync: window.EasyBoostSync,
    state: S,
    intervals,
    stopCount: () => stopCalls,
    playing: () => listeningPlaying,
    setListeningArchiveAvailable(value) { canWriteListeningArchive = value; },
    delayNextListeningLock() {
      nextListeningLock = deferred();
      return nextListeningLock.resolve;
    },
    listeningWorkflow: () => window.EasyBoostStore.readListeningWorkflow(activeOwner),
    advance(milliseconds) {
      now += milliseconds;
      for (const [id, { callback, at }] of delayedTimeouts) {
        if (at > now || deferTimers) continue;
        delayedTimeouts.delete(id);
        callback();
      }
    },
    setActive(value) { active = value; },
    setOwner(username, generation) {
      activeOwner = { username, generation };
      context.currentUser = username;
      window.__sub = { ...window.__sub, username };
    },
    navigate(id) { routeHooks.forEach((hook) => hook(id)); },
    resetAuthority(authority) { authorityResetHooks.forEach((hook) => hook(authority)); },
  };
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

test('Reading submit, finish and explicit next seams are idempotent', async () => {
  const harness = createSubjectHarness('reading');

  const firstLaunch = harness.screen.startHeadings();
  const duplicateLaunch = harness.screen.startHeadings();
  assert.equal(await duplicateLaunch, false, 'a second Next cannot replace an in-flight launch');
  assert.equal(await firstLaunch, true);
  harness.screen.completeHeadings(true);
  harness.screen.completeHeadings(true);
  await settle();
  assert.equal(harness.ordinary.length, 1, 'double submit records one ordinary attempt');

  await harness.screen.startExam();
  const firstFinish = harness.screen.completeExam();
  assert.equal(await harness.screen.completeExam(), false, 'a second finish cannot bypass an in-flight submission');
  assert.equal(await firstFinish, true);
  assert.equal(harness.ordinary.length, 3, 'double finish records exactly gist plus detail once');
});

test('a refused full Reading stage keeps the timed draft and retries the same pair when capacity opens', async () => {
  const harness = createSubjectHarness('reading', { offline: true });
  const { screen, sync, navigator, state, posts } = harness;
  for (let index = 0; index < 19; index += 1) {
    await sync.saveModuleAttempt({ id: `existing-${index}`, module: 'vocabulary' });
  }
  await screen.startExam();
  harness.advance(425);
  assert.equal(await screen.completeExam(), false);
  const pending = state.readingPilotDraft;
  assert.equal(pending.durationMs, 425);
  assert.equal(pending.submission.durationMs, pending.durationMs);
  assert.equal(state.readingPilot.completedSets, 0);
  assert.equal(sync.pendingModuleAttempts().length, 19);
  assert.deepEqual(posts, []);

  navigator.onLine = true;
  assert.equal(await sync.flush(), true);
  harness.advance(1_000);
  navigator.onLine = false;
  assert.equal(await screen.completeExam(), false, 'the offline result has no confirmed receipt');
  assert.equal(state.readingPilotDraft.id, pending.id);
  assert.equal(state.readingPilot.completedSets, 0);
  assert.equal(state.readingFullProgress, undefined);
  assert.equal(sync.pendingModules().readingPilotDraft, undefined);
  const [queued] = sync.pendingReadingFullSubmissions();
  assert.deepEqual(queued.attempts.map(({ id }) => id), [pending.submission.ids.gist, pending.submission.ids.detail]);
  assert.equal(queued.attempts.reduce((total, { durationMs }) => total + durationMs, 0), pending.durationMs);

  navigator.onLine = true;
  assert.equal(await sync.flush(), true);
  assert.equal(state.readingPilotDraft.id, pending.id, 'background transport alone does not clear a draft');
  assert.equal(await screen.completeExam(), true);
  await settle();
  assert.equal(state.readingPilotDraft, null);
  assert.equal(state.readingPilot.completedSets, 0);
  assert.equal(state.readingFullProgress.completedSections, 1);
  assert.equal(sync.pendingReadingFullSubmissions().length, 0);
  assert.equal(posts.filter(({ path }) => path === '/api/v1/reading/full-submissions').length, 1);
});

test('a stale owner launch cannot clear the replacement owner launch lock', async () => {
  const ownerA = deferred(), ownerB = deferred();let accessCalls = 0;
  const harness = createSubjectHarness('reading', {
    verifyLearningAccessImpl: () => (++accessCalls === 1 ? ownerA.promise : ownerB.promise),
  });

  const staleA = harness.screen.startHeadings();
  harness.resetAuthority({ owner: 'learner-a', ownerGeneration: 0 });
  harness.setOwner('learner-b', 1);
  const currentB = harness.screen.startHeadings();
  assert.equal(await harness.screen.startHeadings(), false, 'a second B launch is blocked while B access is pending');

  ownerA.resolve(true);assert.equal(await staleA, false, 'late A access cannot create owner B practice');
  assert.equal(await harness.screen.startHeadings(), false, 'A finally cannot clear B launch ownership');
  ownerB.resolve(true);assert.equal(await currentB, true);
  assert.equal(harness.screen.currentOwner(), 'learner-b');
  assert.equal(accessCalls, 2, 'exactly one access launch runs for each owner');
});

test('Listening submit, finish and explicit next seams are idempotent', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startMatching();
  await harness.screen.completeMatching(true);
  await harness.screen.completeMatching(true);
  await settle();
  assert.equal(harness.ordinary.length, 1, 'double ordinary submit records once');
  assert.equal(await harness.screen.nextMatching(), true);
  const afterNext = harness.screen.currentSetIds().matching;
  assert.equal(await harness.screen.nextMatching(), false, 'the replacement session rejects a second Next');
  assert.equal(harness.screen.currentSetIds().matching, afterNext);

  const exam = createSubjectHarness('listening');
  await exam.screen.startExam();
  await exam.screen.completeExam(true);
  await exam.screen.finishExam();
  await settle();
  assert.equal(exam.ordinary.length, 2, 'double exam finish records exactly gist plus detail once');
  assert.equal(exam.state.lisExam.n, 1);
  assert.equal(await exam.screen.restartExam(), true);
  assert.equal(await exam.screen.restartExam(), false, 'a second restart cannot replace the new exam');
  assert.equal(exam.state.lisExam.n, 1);
});

test('Listening hub pauses an exact exam and resume excludes hub time', async () => {
  const harness = createSubjectHarness('listening');
  await harness.screen.startExam();
  const before = harness.screen.examState();
  assert.equal(harness.intervals.size, 1);

  harness.advance(2_000);
  await harness.screen.hub();
  const paused = harness.listeningWorkflow().runner;
  assert.equal(paused.stage, before.stage);
  assert.deepEqual(paused.answers[0], [...before.selections]);
  assert.deepEqual(paused.plays, [...before.plays]);
  assert.equal(paused.elapsedMs, 2_000);
  assert.equal(harness.intervals.size, 0);

  harness.advance(5_000);
  assert.equal(await harness.screen.resumeExam(), true);
  const resumed = harness.screen.examState();
  assert.equal(resumed.t0, before.t0 + 5_000, 'hub time is excluded from elapsed exam time');
  assert.equal(Number.isFinite(resumed.pausedAt), false, 'restored exam no longer has a pause timestamp');
  assert.notEqual(resumed.interval, null);
  assert.deepEqual([...resumed.selections], [...before.selections]);
  assert.deepEqual([...resumed.plays], [...before.plays]);
  assert.equal(harness.intervals.size, 1);
});

test('Listening catalog retry replaces rejected loader promises and recovers', async () => {
  const calls = { matching: 0, trueFalse: 0, interview: 0 };
  function retrying(key, value) {
    return () => {
      calls[key] += 1;
      return calls[key] === 1 ? Promise.reject(new Error(`${key} unavailable`)) : Promise.resolve(value);
    };
  }
  const harness = createSubjectHarness('listening', {
    preinstallCatalogs: false,
    listeningCatalogLoaders: {
      matching: retrying('matching', LISTENING_MATCHING_SETS),
      trueFalse: retrying('trueFalse', LISTENING_TRUE_FALSE_SETS),
      interview: retrying('interview', LISTENING_INTERVIEW_SETS),
    },
  });

  harness.screen.init();
  await settle();
  await settle();
  assert.match(harness.element('l_area').innerHTML, /Каталог аудирования недоступен/u);
  harness.screen.init();
  await settle();
  await settle();
  assert.match(harness.element('l_area').innerHTML, /Каталог аудирования/u);
  assert.deepEqual(calls, { matching: 2, trueFalse: 2, interview: 2 });
});

test('Listening answers leave the visible transport playing until submission and escape catalog markup', async () => {
  const harness = createSubjectHarness('listening');
  const hostile = JSON.parse(JSON.stringify(LISTENING_MATCHING_SETS));
  hostile[0].task.statements[0] = '<img src=x onerror=alert(1)>';
  hostile[0].task.evidence[0].explanationRu = '<script>alert(2)</script> Русское объяснение.';
  harness.screen.installMatchingCatalog([hostile[0]]);
  await harness.screen.startMatching();
  const markup = harness.element('l_area').innerHTML;
  assert.doesNotMatch(markup, /<img|<script/u);
  assert.match(markup, /&lt;img/u);

  await harness.screen.playMatching();
  assert.equal(harness.playing(), true);
  const stopsBefore = harness.stopCount();
  const area = harness.element('l_area');
  const rendersBefore = area.fullRenders;
  const radioGroupsBefore = area.querySelectorAll('[role="radiogroup"]');
  const neighboringRadio = radioGroupsBefore[1].children[0];
  await harness.screen.selectMatching(0);
  assert.equal(harness.stopCount(), stopsBefore, 'choosing an answer must not interrupt the recording');
  assert.equal(harness.playing(), true);
  assert.equal(area.fullRenders, rendersBefore, 'keeping the same player also keeps its transport state');
  const radioGroupsAfter = area.querySelectorAll('[role="radiogroup"]');
  assert.equal(radioGroupsAfter[1].children[0], neighboringRadio, 'a neighboring radio stays mounted during keyboard activation');
  assert.equal(radioGroupsAfter[0].children.filter((radio) => radio.getAttribute('aria-checked') === 'true').length, 1);
  assert.match(harness.element('l_area').innerHTML, /class="listening-audio"/u);
  assert.doesNotMatch(harness.element('l_area').innerHTML, /<img|<script/u);

  await harness.screen.completeMatching(true);
  assert.ok(harness.stopCount() > stopsBefore, 'submitting must not leave hidden audio playing');
  assert.equal(harness.playing(), false);
  assert.match(harness.element('l_area').innerHTML, /&lt;script&gt;/u);
});

test('Listening exam stops transport at a stage change and when leaving the route', async () => {
  const harness = createSubjectHarness('listening');
  await harness.screen.startExam();
  await harness.screen.playExam();
  assert.equal(harness.playing(), true);
  const before = harness.stopCount();
  await harness.screen.selectExamMatching();
  assert.deepEqual([...harness.screen.examState().plays], [1, 0, 0]);
  assert.equal(harness.stopCount(), before);
  assert.equal(harness.playing(), true);

  await harness.screen.nextExamStage();
  assert.equal(harness.screen.examState().stage, 1);
  assert.ok(harness.stopCount() > before);
  assert.equal(harness.playing(), false);
  await harness.screen.playExam();
  assert.equal(harness.playing(), true);
  harness.navigate('scr1');
  assert.equal(harness.playing(), false, 'leaving the exercise must stop the recording');
});

test('Listening cancels audio still loading on route exit without spending a play', async () => {
  const canStart = deferred();
  const harness = createSubjectHarness('listening', { listeningStartGate: canStart.promise });
  await harness.screen.startMatching();
  const pending = harness.screen.playMatching();
  await settle();
  assert.equal(harness.staticPlays.length, 1, 'the recording has reached the loading boundary');
  assert.equal(harness.playing(), false);
  const stopsBefore = harness.stopCount();
  harness.navigate('scr1');
  assert.ok(harness.stopCount() > stopsBefore);
  canStart.resolve();
  assert.equal(await pending, false);
  assert.equal(harness.playing(), false);
  assert.deepEqual(harness.listeningWorkflow().runner.plays, [0]);
});

test('Listening Stop cancels a play awaiting the owner lock before opening any media', async () => {
  const harness = createSubjectHarness('listening');
  await harness.screen.startMatching();
  const releaseLock = harness.delayNextListeningLock();
  const pending = harness.screen.playMatching();
  await settle();
  assert.equal(harness.staticPlays.length, 0, 'the owner lock still blocks the media request');
  harness.screen.stopListening();
  releaseLock();
  const started = await pending;
  assert.equal(harness.staticPlays.length, 0, 'Stop cancels the queued intent before any media request');
  assert.equal(started, false);
  assert.equal(harness.playing(), false);
  assert.deepEqual(harness.listeningWorkflow().runner.plays, [0]);
});

test('late Reading catalog and report responses from owner A cannot render for owner B', async () => {
  const catalogWork = deferred();
  const reportWork = deferred();
  const requests = [];
  const catalogHarness = createSubjectHarness('reading', {
    preinstallCatalogs: false,
    readingCatalogLoader: () => catalogWork.promise,
  });

  const loading = catalogHarness.screen.init();
  assert.match(catalogHarness.element('r_area').innerHTML, /Каталог загружается/u);
  catalogHarness.setOwner('learner-b', 1);
  catalogWork.resolve(readingPilotCatalog);
  await loading;
  assert.doesNotMatch(catalogHarness.element('r_area').innerHTML, /Каталог чтения/u);

  const reportHarness = createSubjectHarness('reading', {
    apiGetImpl: (path, options) => {
      requests.push({ path, options });
      return reportWork.promise;
    },
  });
  reportHarness.screen.hub();
  await settle();
  const reportShell = reportHarness.element('r_area:child');
  const loadingReport = reportShell.innerHTML;
  assert.match(loadingReport, /Обновляем отчёт/u);
  assert.equal(requests[0].options.headers['X-EasyBoost-Expected-Owner'], 'learner-a');
  reportHarness.setOwner('learner-b', 1);
  reportWork.resolve({ __owner: 'learner-a' });
  await settle();
  assert.equal(reportShell.innerHTML, loadingReport, 'owner A report cannot replace owner B view');
});

test('late Listening catalogs and AI generation from owner A cannot render or write for owner B', async () => {
  const matchingWork = deferred();
  const trueFalseWork = deferred();
  const interviewWork = deferred();
  const catalogHarness = createSubjectHarness('listening', {
    preinstallCatalogs: false,
    listeningCatalogLoaders: {
      matching: () => matchingWork.promise,
      trueFalse: () => trueFalseWork.promise,
      interview: () => interviewWork.promise,
    },
  });
  catalogHarness.screen.init();
  const loadingMarkup = catalogHarness.element('l_area').innerHTML;
  catalogHarness.setOwner('learner-b', 1);
  matchingWork.resolve(LISTENING_MATCHING_SETS);
  trueFalseWork.resolve(LISTENING_TRUE_FALSE_SETS);
  interviewWork.resolve(LISTENING_INTERVIEW_SETS);
  await settle();
  await settle();
  assert.equal(catalogHarness.element('l_area').innerHTML, loadingMarkup);

  const dialogWork = deferred();
  const dialogRequests = [];
  const dialogHarness = createSubjectHarness('listening', {
    generateAiContentImpl: (operation, body, headers) => {
      dialogRequests.push({ operation, body, headers });
      return dialogWork.promise;
    },
  });
  const originalDialog = JSON.stringify(dialogHarness.screen.dialog());
  const dialogPromise = dialogHarness.screen.generateDialog();
  dialogHarness.setOwner('learner-b', 1);
  dialogWork.resolve({
    __owner: 'learner-a', title: 'Late A', dialog: 'late owner A dialog',
    q1: { q: 'one', o: ['a'], a: 0 }, q2: { q: 'two', o: ['b'], a: 0 },
  });
  assert.equal(await dialogPromise, false);
  assert.equal(JSON.stringify(dialogHarness.screen.dialog()), originalDialog);
  assert.equal(dialogRequests[0].headers['X-EasyBoost-Expected-Owner'], 'learner-a');

  const backgroundWork = deferred();
  const backgroundHarness = createSubjectHarness('listening', {
    preinstallCatalogs: false,
    server: true,
    generateAiContentImpl: () => backgroundWork.promise,
  });
  const backgroundPromise = backgroundHarness.screen.generateBackground();
  backgroundHarness.setOwner('learner-b', 1);
  backgroundWork.resolve({
    __owner: 'learner-a',
    st: ['one', 'two', 'three', 'four', 'five'],
    sp: [{ t: 'a' }, { t: 'b' }, { t: 'c' }, { t: 'd' }],
    a: [0, 1, 2, 3], k: ['a', 'b', 'c', 'd'],
  });
  await backgroundPromise;
  assert.equal(JSON.stringify(backgroundHarness.screen.ai()), JSON.stringify({ m: [], tf: [], iq: [] }));
});

test('a stale Listening generator cannot keep a re-entered owner dormant or clear its run', async () => {
  const ownerA = deferred();
  let requestCount = 0;
  const generated = (owner, label) => ({
    __owner: owner,
    st: [`${label} one`, `${label} two`, `${label} three`, `${label} four`, `${label} five`],
    sp: [{ t: `${label} a` }, { t: `${label} b` }, { t: `${label} c` }, { t: `${label} d` }],
    a: [0, 1, 2, 3], k: ['Русское объяснение а', 'Русское объяснение б', 'Русское объяснение в', 'Русское объяснение г'],
  });
  const harness = createSubjectHarness('listening', {
    preinstallCatalogs: false,
    server: true,
    deferTimers: true,
    generateAiContentImpl: () => {
      requestCount += 1;
      return requestCount === 1 ? ownerA.promise : Promise.resolve(generated('learner-b', 'B'));
    },
  });

  const staleRun = harness.screen.generateBackground();
  harness.navigate('scr1');
  harness.setOwner('learner-b', 1);
  const currentRun = harness.screen.generateBackground();
  await currentRun;
  assert.equal(requestCount, 2, 'owner B starts immediately while owner A generation is pending');
  assert.equal(harness.screen.ai().m.length, 1);
  assert.equal(harness.screen.ai().m[0].st[0], 'B one');

  ownerA.resolve(generated('learner-a', 'A'));
  await staleRun;
  assert.equal(harness.screen.ai().m.length, 1, 'late owner A completion cannot write or clear owner B run state');
  assert.equal(harness.screen.ai().m[0].st[0], 'B one');
});

test('reading screen completions record headings, questions, gaps and distinct combined-exam slices', async () => {
  const harness = createSubjectHarness('reading');

  await harness.screen.startHeadings();
  harness.advance(400);
  harness.screen.completeHeadings(true);
  await harness.screen.startQuestions();
  harness.advance(700);
  while (harness.screen.answerQuestion(true)) {}
  await harness.screen.startGaps();
  harness.advance(300);
  harness.screen.completeGaps(true);
  await harness.screen.startExam();
  harness.advance(1_001);
  harness.screen.completeExam();
  await settle();

  assert.deepEqual(harness.ordinary.map(({ activity, score, maxScore, durationMs }) => (
    { activity, score, maxScore, durationMs }
  )), [
    { activity: 'reading_headings', score: 7, maxScore: 7, durationMs: 400 },
    { activity: 'reading_detail', score: 7, maxScore: 7, durationMs: 700 },
    { activity: 'reading_gaps', score: 6, maxScore: 6, durationMs: 300 },
    { activity: 'reading_headings', score: 7, maxScore: 7, durationMs: 350 },
    { activity: 'reading_detail', score: 13, maxScore: 13, durationMs: 651 },
  ]);
  for (const [index, attempt] of harness.ordinary.entries()) {
    assert.equal(attempt.metadata.source, 'catalog');
    assert.equal(attempt.metadata.readingProvenance, 'canonical');
    assert.equal(typeof attempt.metadata.readingAttemptId, 'string');
    assert.equal(attempt.metadata.readingSetRevision, 1);
    assert.equal(attempt.metadata.readingCatalogRevision, readingPilotCatalog.revision);
    assert.equal(attempt.metadata.readingAnswers.length, attempt.maxScore);
    if (index < 3) assert.equal(attempt.metadata.readingSetId.startsWith('reading-pilot-v1.'), true);
  }
  assert.deepEqual(harness.ordinary.slice(0, 3).map((attempt) => (
    [attempt.metadata.readingKind, attempt.metadata.mode, attempt.metadata.readingSlice]
  )), [
    ['task10', 'reading_headings', 'gist'],
    ['task12_18', 'reading_detail', 'detail'],
    ['task11', 'reading_gaps', 'detail'],
  ]);
  assert.equal(harness.ordinary[3].metadata.readingSlice, 'gist');
  assert.equal(harness.ordinary[4].metadata.readingSlice, 'detail');
  assert.equal(harness.ordinary[3].metadata.readingAttemptId, harness.ordinary[4].metadata.readingAttemptId);
  assert.equal(harness.ordinary[4].metadata.readingSetRefs.split('|').length, 2);
  assert.equal(new Set(harness.ordinary.map((attempt) => attempt.id)).size, 5);
  assert.equal(harness.ordinary.slice(-2).reduce((sum, attempt) => sum + attempt.durationMs, 0), 1_001);
  assert.equal(harness.voiceResults.length, 6, 'three separate results and all three full-section sets are registered');
});

test('reading exact adaptive completion uses only the claim path and a mismatch fails closed', async () => {
  const harness = createSubjectHarness('reading');
  await harness.screen.startAdaptive('task10', 'B1', 'builtin:reading:task10:b1:v1');
  const contract = harness.screen.currentContract();
  assert.equal(contract.kind, 'task10');
  assert.equal(contract.cefr, 'B1');
  harness.setActive({
    module: 'reading', activityId: 'reading_headings', contentRef: contract.contentRef,
    executionClaim: 'a'.repeat(43),
  });
  harness.advance(250);
  harness.screen.completeHeadings(true);
  await settle();

  const completedSet = readingPilotCatalog.sets.find((set) => set.id === harness.adaptive[0].metadata.readingSetId);
  assert.deepEqual(harness.adaptive.map((item) => ({
    ...item, metadata: { ...item.metadata, readingSetId: '<canonical>' },
  })), [{
    module: 'reading', activityId: 'reading_headings', score: 7, maxScore: 7, durationMs: 250,
    metadata: {
      mode: 'reading_headings', source: 'catalog', helpUsed: false, hintsUsed: 0,
      readingProvenance: 'canonical', readingSetId: '<canonical>', readingSetRevision: 1,
      readingKind: 'task10', readingCefr: 'B1', readingContentRef: contract.contentRef,
      readingAttemptId: harness.adaptive[0].metadata.readingAttemptId, readingSlice: 'gist',
      readingIndependent: true,
      readingCatalogRevision: readingPilotCatalog.revision,
      readingAnswers: completedSet.task.answers.join(''),
    },
  }]);
  assert.equal(harness.ordinary.length, 0);

  harness.setActive({
    module: 'reading', activityId: 'reading_detail', contentRef: 'builtin:reading:task12_18:b1:v1',
    executionClaim: 'b'.repeat(43),
  });
  await harness.screen.startGaps();
  harness.advance(100);
  harness.screen.completeGaps(true);
  await settle();
  assert.equal(harness.adaptive.length, 1);
  assert.equal(harness.ordinary.length, 0);
});

test('listening screen completions record matching, true-false, interview and distinct exam slices', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startMatching();
  harness.advance(400);
  await harness.screen.completeMatching(true);
  await harness.screen.startTrueFalse();
  harness.advance(500);
  await harness.screen.completeTrueFalse(true);
  await harness.screen.startInterview();
  harness.advance(600);
  await harness.screen.completeInterview(true);
  await harness.screen.startExam();
  harness.advance(1_001);
  await harness.screen.completeExam();
  await settle();

  assert.deepEqual(harness.ordinary.map(({ activity, score, maxScore, durationMs }) => (
    { activity, score, maxScore, durationMs }
  )), [
    { activity: 'listening_matching', score: 6, maxScore: 6, durationMs: 400 },
    { activity: 'listening_true_false', score: 7, maxScore: 7, durationMs: 500 },
    { activity: 'listening_interview', score: 7, maxScore: 7, durationMs: 600 },
    { activity: 'listening_matching', score: 6, maxScore: 6, durationMs: 300 },
    { activity: 'listening_detail', score: 14, maxScore: 14, durationMs: 701 },
  ]);
  assert.deepEqual(harness.ordinary.map((attempt) => attempt.metadata.mode), [
    'listening_matching', 'listening_true_false', 'listening_interview',
    'listening_exam', 'listening_exam',
  ]);
  assert.equal(harness.ordinary.every((attempt) => attempt.metadata.source === 'builtin'), true);
  assert.equal(harness.ordinary.every((attempt) => attempt.metadata.helpUsed === false), true);
  assert.equal(harness.ordinary.slice(-2).reduce((sum, attempt) => sum + attempt.durationMs, 0), 1_001);
});

test('matching screen renders six speakers and keeps the transcript and explanations behind checking', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startMatching();
  const exercise = harness.element('l_area').innerHTML;
  assert.match(exercise, /Сначала прочитай утверждения/u);
  assert.equal((exercise.match(/<h2>Говорящий [A-F]<\/h2>/gu) || []).length, 6);
  assert.doesNotMatch(exercise, /ТРАНСКРИПТ|<b>Ключ:<\/b>/u);

  await harness.screen.completeMatching(true);
  await settle();

  assert.match(harness.element('l_area').innerHTML, /Транскрипт/u);
  assert.match(harness.element('l_area').innerHTML, /Правильный ответ/u);
  assert.deepEqual(harness.ordinary.map(({ activity, score, maxScore }) => ({ activity, score, maxScore })), [
    { activity: 'listening_matching', score: 6, maxScore: 6 },
  ]);
});

test('true-false screen renders seven statements and reveals auditable answers only after checking', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startTrueFalse();
  const exercise = harness.element('l_area').innerHTML;
  assert.equal((exercise.match(/id="ltf_row_\d+"/gu) || []).length, 7);
  assert.doesNotMatch(exercise, /ТРАНСКРИПТ|<b>В записи:<\/b>/u);

  harness.advance(700);
  await harness.screen.completeTrueFalse(true);
  await settle();

  assert.match(harness.element('l_area').innerHTML, /Транскрипт/u);
  assert.match(harness.element('l_area').innerHTML, /В записи:/u);
  assert.deepEqual(harness.ordinary.map(({ activity, score, maxScore }) => ({ activity, score, maxScore })), [
    { activity: 'listening_true_false', score: 7, maxScore: 7 },
  ]);
});

test('listening screen identifies the synthesized fallback and sends catalog sets to static playback', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startTrueFalse();
  assert.match(harness.element('l_area').innerHTML, /Источник определится при запуске/u);
  await harness.screen.playTrueFalse();

  assert.deepEqual(harness.staticPlays, [{
    setId: LISTENING_TRUE_FALSE_SETS[0].id,
    lines: LISTENING_TRUE_FALSE_SETS[0].script.length,
  }]);
});

test('interview screen uses seven four-option questions and publishes wrong answers for voice tutor', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startInterview();
  const exercise = harness.element('l_area').innerHTML;
  assert.equal((exercise.match(/id="liq_row_\d+"/gu) || []).length, 7);
  assert.equal((exercise.match(/onclick="lIqPick\(\d+,\d+\)"/gu) || []).length, 28);
  assert.match(exercise, />3\./u);
  assert.match(exercise, />9\./u);
  assert.doesNotMatch(exercise, /ТРАНСКРИПТ|data-voice-item/iu);

  harness.advance(750);
  await harness.screen.completeInterview(false);
  await settle();

  assert.match(harness.element('l_area').innerHTML, /Транскрипт/u);
  assert.match(harness.element('l_area').innerHTML, /data-voice-item="listening-pilot-v1\.interview\./u);
  assert.equal(harness.voiceResults.length, 1);
  assert.match(harness.voiceResults[0].setId, /^listening-pilot-v1\.interview\./u);
  assert.equal(harness.voiceResults[0].answers.length, 7);
  assert.deepEqual(harness.ordinary.map(({ activity, maxScore }) => ({ activity, maxScore })), [
    { activity: 'listening_interview', maxScore: 7 },
  ]);
});

test('combined exam numbers interview tasks 3–9 and keeps the Russian explanation in its review', async () => {
  const harness = createSubjectHarness('listening');

  await harness.screen.startExam();
  await harness.screen.showExamInterview();
  const exercise = harness.element('l_area').innerHTML;
  assert.match(exercise, />3\./u);
  assert.match(exercise, />9\./u);
  const explanation = harness.screen.firstExamInterviewExplanation();

  await harness.screen.completeExam(false);
  await settle();

  assert.match(harness.element('l_area').innerHTML, new RegExp(explanation.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
});

const listeningBinding = {
  sessionId: '00000000-0000-4000-8000-000000000088',
  blockId: 'asb_0123456789abcdef_01',
  expectedRevision: 1,
};

test('matching adaptive completion publishes one gist result and no duplicate ordinary attempt', async () => {
  const harness = createSubjectHarness('listening');
  harness.setActive({
    module: 'listening', activityId: 'listening_matching', executionClaim: 'm'.repeat(43), ...listeningBinding,
  });

  await harness.screen.startMatching();
  harness.advance(350);
  await harness.screen.completeMatching(true);
  await harness.screen.completeMatching(true);
  await settle();

  assert.deepEqual(harness.adaptive, [{
    module: 'listening', activityId: 'listening_matching', score: 6, maxScore: 6, durationMs: 350,
    attemptId: harness.state.listeningRunner.evidence.id, listeningBinding,
  }]);
  assert.equal(harness.ordinary.length, 0);
});

test('listening exact adaptive completion is exclusive, mismatch is blocked and slow playback is disclosed', async () => {
  const adaptive = createSubjectHarness('listening');
  adaptive.setActive({
    module: 'listening', activityId: 'listening_interview', executionClaim: 'a'.repeat(43), ...listeningBinding,
  });
  await adaptive.screen.startInterview();
  adaptive.advance(200);
  await adaptive.screen.completeInterview(true);
  await settle();
  assert.deepEqual(adaptive.adaptive, [{
    module: 'listening', activityId: 'listening_interview', score: 7, maxScore: 7, durationMs: 200,
    attemptId: adaptive.state.listeningRunner.evidence.id, listeningBinding,
  }]);
  assert.equal(adaptive.ordinary.length, 0);

  await adaptive.screen.startTrueFalse();
  adaptive.advance(100);
  await adaptive.screen.completeTrueFalse(true);
  await settle();
  assert.equal(adaptive.adaptive.length, 1);
  assert.equal(adaptive.ordinary.length, 0);

  const assisted = createSubjectHarness('listening', { slow: true });
  await assisted.screen.startTrueFalse();
  await assisted.screen.playTrueFalse();
  assisted.advance(300);
  await assisted.screen.completeTrueFalse(true);
  await settle();
  assert.deepEqual(assisted.ordinary[0].metadata, {
    mode: 'listening_true_false', source: 'builtin', helpUsed: true, hintsUsed: 0,
  });
});

test('ordinary and combined listening modes rotate through unseen catalog sets', async () => {
  const ordinary = createSubjectHarness('listening');
  await ordinary.screen.startMatching();
  const firstMatching = ordinary.screen.currentSetIds().matching;
  await ordinary.screen.completeMatching(true);
  await ordinary.screen.startMatching();
  assert.notEqual(ordinary.screen.currentSetIds().matching, firstMatching);
  await ordinary.screen.completeMatching(true);

  await ordinary.screen.startTrueFalse();
  const firstTrueFalse = ordinary.screen.currentSetIds().trueFalse;
  await ordinary.screen.completeTrueFalse(true);
  await ordinary.screen.startTrueFalse();
  assert.notEqual(ordinary.screen.currentSetIds().trueFalse, firstTrueFalse);
  await ordinary.screen.completeTrueFalse(true);

  await ordinary.screen.startInterview();
  const firstInterview = ordinary.screen.currentSetIds().interview;
  await ordinary.screen.completeInterview(true);
  await ordinary.screen.startInterview();
  assert.notEqual(ordinary.screen.currentSetIds().interview, firstInterview);

  const combined = createSubjectHarness('listening');
  await combined.screen.startExam();
  const firstExam = combined.screen.currentSetIds().exam;
  await combined.screen.completeExam(true);
  await combined.screen.startExam();
  const secondExam = combined.screen.currentSetIds().exam;
  assert.notEqual(secondExam.matching, firstExam.matching);
  assert.notEqual(secondExam.trueFalse, firstExam.trueFalse);
  assert.notEqual(secondExam.interview, firstExam.interview);
});

test('revealed transcript and synthesized fallback make later evidence assisted without storing content', async () => {
  const transcript = createSubjectHarness('listening');
  transcript.screen.installMatchingCatalog([LISTENING_MATCHING_SETS[0]]);
  await transcript.screen.startMatching();
  await transcript.screen.completeMatching(true);
  await transcript.screen.startMatching();
  await transcript.screen.completeMatching(true);
  await settle();

  assert.equal(transcript.ordinary[0].metadata.helpUsed, false);
  assert.equal(transcript.ordinary[1].metadata.helpUsed, true);
  assert.doesNotMatch(JSON.stringify(transcript.state.listeningPilotHistory), /Speaker|statement|audio\/listening/iu);

  const fallback = createSubjectHarness('listening', { listeningAudioStatus: 'fallback' });
  await fallback.screen.startInterview();
  await fallback.screen.playInterview();
  await settle();
  await fallback.screen.completeInterview(true);
  await settle();

  assert.equal(fallback.ordinary[0].metadata.helpUsed, true);
  const record = Object.values(fallback.state.listeningPilotHistory.items)[0];
  assert.equal(record.help.synthFallback, true);
});

test('a third ordinary playback is recorded as help while two static MP3 plays stay unassisted', async () => {
  const independent = createSubjectHarness('listening');
  await independent.screen.startTrueFalse();
  await independent.screen.playTrueFalse();
  await independent.screen.playTrueFalse();
  await independent.screen.completeTrueFalse(true);
  await settle();
  assert.equal(independent.ordinary[0].metadata.helpUsed, false);

  const assisted = createSubjectHarness('listening');
  await assisted.screen.startTrueFalse();
  await assisted.screen.playTrueFalse();
  await assisted.screen.playTrueFalse();
  await assisted.screen.playTrueFalse();
  await assisted.screen.completeTrueFalse(true);
  await settle();
  assert.equal(assisted.ordinary[0].metadata.helpUsed, true);
  const record = Object.values(assisted.state.listeningPilotHistory.items)[0];
  assert.equal(record.help.additionalPlaybacks, 1);
});

test('a Listening result is already final while its one owner-bound evidence row waits offline', async () => {
  const harness = createSubjectHarness('listening', { offline: true, listeningArchiveAvailable: false });
  const { screen, state, sync, navigator, posts } = harness;
  await screen.startMatching();
  await screen.completeMatching(true);
  await settle();
  const completedId = state.listeningRunner.evidence.id;
  assert.equal(state.listeningRunner.phase, 'result');
  assert.equal(harness.listeningWorkflow().runner.phase, 'result', 'archive refusal must not keep an editable attempt');
  assert.match(harness.element('l_network_state').textContent, /История пока недоступна/u);
  assert.equal(state.lis.done, 1);
  assert.deepEqual(posts, []);
  assert.deepEqual([...sync.pendingModuleAttempts()].map(({ id }) => id), [completedId]);

  await screen.completeMatching(true);
  await settle();
  assert.equal(state.lis.done, 1);
  assert.deepEqual([...sync.pendingModuleAttempts()].map(({ id }) => id), [completedId]);
  harness.setListeningArchiveAvailable(true);
  await screen.hub();
  assert.equal(state.listeningReviewHistory[0].evidence.id, completedId);
  assert.equal(state.lis.done, 1);

  sync.setOwner('learner-b');
  assert.equal(sync.pendingModuleAttempts().length, 0);
  navigator.onLine = true;
  assert.equal(await sync.flush(), false);
  assert.deepEqual(posts, []);
  sync.setOwner('learner-a');
  assert.equal(await sync.flush(), true);
  assert.equal(await sync.flush(), false);
  const attemptPosts = posts.filter(({ path }) => path === '/api/v1/module-attempts');
  assert.deepEqual(attemptPosts.map(({ body }) => body.id), [completedId]);
  const progressPosts = posts.filter(({ path }) => path === '/api/v1/progress/modules');
  assert.equal(progressPosts.length, 1);
  assert.equal(progressPosts[0].body.modules.lis.done, 1);
  assert.equal(progressPosts[0].body.modules.prog.listen, 100);
  assert.doesNotMatch(JSON.stringify(posts), /"(?:listeningReviewHistory|listeningRunner|answers?|responses|transcript)":/iu);
});

test('a reading screen completion stays in the production offline queue for its owner and flushes once', async () => {
  const harness = createSubjectHarness('reading', { offline: true });
  await harness.screen.startHeadings();
  harness.advance(450);
  harness.screen.completeHeadings(true);
  await settle();

  assert.equal(harness.posts.length, 0);
  assert.equal(harness.sync.pendingModuleAttempts().length, 1);
  assert.equal(harness.sync.pendingModuleAttempts()[0].activity, 'reading_headings');

  harness.sync.setOwner('learner-b');
  assert.equal(harness.sync.pendingModuleAttempts().length, 0);
  harness.navigator.onLine = true;
  assert.equal(await harness.sync.flush(), false);
  assert.equal(harness.posts.length, 0);

  harness.sync.setOwner('learner-a');
  assert.equal(await harness.sync.flush(), true);
  assert.equal(harness.posts.length, 1);
  assert.equal(harness.posts[0].path, '/api/v1/module-attempts');
  assert.equal(harness.posts[0].body.activity, 'reading_headings');
  assert.equal(await harness.sync.flush(), false);
  assert.equal(harness.posts.length, 1);
});
