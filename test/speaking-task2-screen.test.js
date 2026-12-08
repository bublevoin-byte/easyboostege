import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {englishTextHelpMarkup} from '../public/english-text-help.js';

const rawSource = await fs.readFile(new URL('../public/screens/speaking.js', import.meta.url), 'utf8');
const executableSource = `${rawSource
  .replace(/^import[\s\S]*?from '[^']+';\r?\n/gmu, '')
  .replace(/export \{[\s\S]*?\};\s*$/u, '')}
window.__speakingScreen={spOpen,launchSpeakingTask,spMicCheck,spPrep,spRec,spFinish,spCompleteTask2Question,spPlayTask2Question,spResumeAdaptiveAssessment,getState:function(){return SP}};`;

function task2Session() {
  return {
    id: '72200000-0000-4000-8000-000000000001',
    task: {
      id: 'speaking-pilot-v1.task2.weekend-pottery', revision: 1, taskType: 2,
      cefr: 'B1', topic: 'Творческие курсы', preparationSeconds: 60, questionSeconds: 20,
      maxScore: 4, instruction: 'Ask four questions.', advertisement: 'A server-owned pottery advertisement.',
      supports: ['course dates', 'participation fee', 'group size', 'tools provided'],
    },
    status: 'assigned', currentQuestion: 1,
    questions: Array.from({ length: 4 }, (_, index) => ({ questionNumber: index + 1, status: 'pending' })),
    assessment: { available: false, reason: 'not_requested', message: 'Later.' },
  };
}

function harness({ recovered = null, restoreError = null, adaptive = null } = {}) {
  const requests = [];
  const area = { innerHTML: '' };
  const elements = new Map([['s9_area', area], ['s9_today', { textContent: '' }]]);
  let session = recovered || task2Session();
  let recording = null;
  const localRecordings = [];
  const speakingModule = {
    config(task) {
      return task === 2
        ? { name: 'Вопросы к объявлению', prep: 60, rec: 80, per: 20, max: 4, sub: 'задание 2 · 4 балла' }
        : { name: 'Чтение вслух', prep: 90, rec: 90, max: 1, sub: 'задание 1 · 1 балл' };
    },
    preferredMimeType: () => 'audio/webm', formatTime: (seconds) => `0:${seconds}`,
    serverTask2Set(value) {
      return value?.task?.supports?.length === 4 && value?.task?.questionSeconds === 20
        ? { id: value.task.id, revision: 1, ad: value.task.advertisement, points: value.task.supports,
          topic: value.task.topic, cefr: value.task.cefr }
        : null;
    },
    normalizeState: (value) => value || { t1: { n: 0 }, t2: { n: 0 }, t3: { n: 0 }, t4: { n: 0 } },
    summary: () => ({ trainings: 0 }), pool: (base) => base, select: (items) => items[0],
    sentences: () => [], TASKS: [1, 2, 3, 4], EXAM_MAX: 20,
  };
  const context = {
    currentUser: adaptive ? 'adaptive-learner' : null,
    window: adaptive ? { EasyBoostSync: { ownerBoundGeneration: () => 1 } } : {}, document: { getElementById: (id) => elements.get(id) || null },
    SPEAKING_TASK1_CATALOG: { tasks: [{ id: 'speaking-pilot-v1.task1.one', revision: 1 }] },
    SPEAKING_TASK2_CATALOG: { tasks: [{ id: session.task.id, revision: 1 }] },
    SPEAKING_TASK3_CATALOG: { tasks: [{ id: 'speaking-pilot-v1.task3.one', revision: 1 }] },
    registerRouteHook() {}, lPlayRaw() {}, lStop() {},closeReadingWordPopover() {},
    S: { spk: { t1: { n: 0 }, t2: { n: 0 }, t3: { n: 0 }, t4: { n: 0 } },
      ...(recovered ? { speakingTask2SessionId: recovered.id } : {}) },
    SRV: true, TOKEN: 'cookie-session', WBTN: 'width:100%;',
    apiMessage: (error) => error.message,
    apiResponseOwner: () => adaptive ? 'adaptive-learner' : null,
    apiIsAuthorityFailure: () => false,
    apiGet: async () => { if (restoreError) throw restoreError; return session; },
    apiPost: async (route, body) => {
      requests.push({ path: route, body });
      return session;
    },
    apiPostBinary() {}, examModule: {}, generateAiContent() {}, save() {},
    setTxt(id, text) { const element = elements.get(id); if (element) element.textContent = text; },
    spSt() { return context.S.spk; }, spSync() {}, speakingModule, toast() {},
    attachEnglishTextHelp() {},englishTextHelpMarkup,
    ui: { escapeHtml: (value) => String(value), animate() {}, AI_DISCLAIMER: '' }, wDeco: () => '',
    adaptiveRuntimeSnapshot: () => ({ active: adaptive }), completeAdaptiveServerAttempt() {}, openAdaptivePlan() {},
    adaptiveSpeakingTask: (reference) => reference.includes(':2:')
      ? { taskNumber: 2, assignment: { ad: 'legacy', points: ['a', 'b', 'c', 'd'] } }
      : { taskNumber: 4, assignment: { topic: 'topic', ph: ['one', 'two'], plan: ['a', 'b', 'c', 'd'] } },
    voiceTutorButton: () => '', createSpeakingTask1BrowserFlow() { throw new Error('task 1 not used'); },
    createSpeakingTask2BrowserFlow({ api }) {
      return {
        state() { return { currentQuestion: session.currentQuestion, questions: session.questions, localRecordings }; },
        async loadAssignment() { return api.post('/api/v1/speaking/task-2/sessions', {}); },
        async restoreSession(id) { requests.push({ path: `/api/v1/speaking/task-2/sessions/${id}`, method: 'GET' }); return api.get(`/api/v1/speaking/task-2/sessions/${id}`); },
        async checkMicrophone() { return { status: 'passed', level: 0.2 }; },
        async startQuestion() {},
        async stopQuestion() {
          recording = { blob: { size: 12 }, url: `blob:question-${session.currentQuestion}`, durationSeconds: 12 };
          localRecordings.push({ questionNumber: session.currentQuestion });
          return recording;
        },
        async playQuestion() { return true; },
        async completeQuestion(selfRating) {
          const questionNumber = session.currentQuestion;
          const body = { recordingDurationSeconds: recording.durationSeconds, localPlayback: true, selfRating };
          requests.push({ path: `/api/v1/speaking/task-2/sessions/${session.id}/questions/${questionNumber}/complete`, body });
          session = structuredClone(session);
          session.questions[questionNumber - 1] = { questionNumber, status: 'completed', ...body };
          session.currentQuestion = Math.min(4, questionNumber + 1);
          session.status = questionNumber === 4 ? 'completed' : 'in_progress';
          return session;
        },
        dispose() {},
      };
    },
    createSpeakingTask3BrowserFlow() { throw new Error('task 3 not used'); },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1,
    URL: { revokeObjectURL() {} }, Blob, Audio: class {}, MediaRecorder: class {},
    console, Object, Number, Math, Array, String, Boolean, Date, Promise,
  };
  vm.runInNewContext(executableSource, context);
  return { screen: context.window.__speakingScreen, requests, area, context };
}

test('real Speaking screen runs four task 2 recordings and offers assessment only after completion', async () => {
  const { screen, requests, area, context } = harness();

  assert.equal(await screen.spOpen(2), true);
  assert.match(area.innerHTML, /4 прямых вопроса/u);
  assert.match(area.innerHTML, /20 секунд/u);
  await screen.spMicCheck({ disabled: false });
  screen.spPrep();

  for (let questionNumber = 1; questionNumber <= 4; questionNumber += 1) {
    await screen.spRec();
    assert.equal(screen.getState().qi, questionNumber - 1);
    await screen.spFinish();
    await screen.spPlayTask2Question(questionNumber);
    await screen.spCompleteTask2Question('steady', { disabled: false });
  }

  assert.equal(screen.getState().task2Completed, true);
  assert.equal(context.S.speakingTask2SessionId, undefined);
  assert.match(area.innerHTML, /4 отдельные записи/u);
  assert.match(area.innerHTML, /Оценить по критериям ЕГЭ/u);
  assert.doesNotMatch(area.innerHTML, /Образец ответа|Расшифровка/u);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    { path: '/api/v1/speaking/task-2/sessions', body: {} },
    ...[1, 2, 3, 4].map((questionNumber) => ({
      path: `/api/v1/speaking/task-2/sessions/${task2Session().id}/questions/${questionNumber}/complete`,
      body: { recordingDurationSeconds: 12, localPlayback: true, selfRating: 'steady' },
    })),
  ]);
});

test('real Speaking screen restores the exact current task 2 question before recording', async () => {
  const recovered = task2Session();
  recovered.status = 'in_progress';
  recovered.currentQuestion = 3;
  recovered.questions[0].status = 'completed';
  recovered.questions[1].status = 'completed';
  const { screen, requests, area } = harness({ recovered });

  assert.equal(await screen.spOpen(2), true);
  assert.equal(screen.getState().qi, 2);
  assert.match(area.innerHTML, /Продолжить с вопроса 3 из 4/u);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    { path: `/api/v1/speaking/task-2/sessions/${recovered.id}`, method: 'GET' },
  ]);
});

test('real Speaking screen keeps its recovery pointer after a transient restore failure', async () => {
  const recovered = task2Session();
  recovered.status = 'in_progress';
  recovered.currentQuestion = 3;
  const offline = Object.assign(new Error('Нет подключения к интернету.'), {
    code: 'NETWORK_ERROR', status: 0,
  });
  const { screen, requests, context } = harness({ recovered, restoreError: offline });

  assert.equal(await screen.spOpen(2), false);
  assert.equal(context.S.speakingTask2SessionId, recovered.id);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    { path: `/api/v1/speaking/task-2/sessions/${recovered.id}`, method: 'GET' },
  ]);
});

test('adaptive Speaking waits for its server assignment and restores the current question by block', async () => {
  const recovered = task2Session();
  recovered.status = 'in_progress';
  recovered.currentQuestion = 3;
  const adaptiveBinding = {
    sessionId: '72200000-0000-4000-8000-000000000033',
    blockId: 'asb_0123456789abcdef_01',
    expectedRevision: 1,
  };
  const contentRef = 'server:speaking:task:2:skill:ege.speaking.questions:new:v1';
  const adaptive = { ...adaptiveBinding, module: 'speaking', contentRef, claimExpiresAt: Date.now() + 60_000 };
  const { screen, requests, area } = harness({ recovered, adaptive });
  assert.equal(await screen.launchSpeakingTask(2, contentRef, { adaptiveBinding, authorityCurrent: () => true }), true);
  assert.equal(screen.getState()?.session.id, recovered.id, 'success means the server assignment is already open');
  assert.match(area.innerHTML, /Продолжить с вопроса 3 из 4/u);
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
    { path: '/api/v1/speaking/task-2/sessions', body: { adaptiveAssignment: adaptiveBinding } },
  ]);
});

test('adaptive Speaking offers only missing audio for an unassessed completed assignment', async () => {
  const recovered = task2Session();
  recovered.status = 'completed';
  recovered.currentQuestion = 4;
  recovered.questions.forEach(question => { question.status = 'completed'; });
  const adaptiveBinding = {
    sessionId: '72200000-0000-4000-8000-000000000033',
    blockId: 'asb_0123456789abcdef_01',
    expectedRevision: 1,
  };
  const contentRef = 'server:speaking:task:2:skill:ege.speaking.questions:new:v1';
  const adaptive = { ...adaptiveBinding, module: 'speaking', contentRef, claimExpiresAt: Date.now() + 60_000 };
  const { screen, requests, area } = harness({ recovered, adaptive });
  assert.equal(await screen.launchSpeakingTask(2, contentRef, { adaptiveBinding, authorityCurrent: () => true }), true);
  assert.match(area.innerHTML, /Записать недостающий вопрос 1/u);
  assert.doesNotMatch(area.innerHTML, /Новая тренировка|Оценить по критериям ЕГЭ/u);
  assert.equal(screen.getState().session.id, recovered.id);
  assert.equal(requests.length, 1);

  recovered.adaptiveAssessmentAttemptId = 71;
  assert.equal(await screen.launchSpeakingTask(2, contentRef, { adaptiveBinding, authorityCurrent: () => true }), true);
  assert.match(area.innerHTML, /Разбор сохранён/u);
  assert.doesNotMatch(area.innerHTML, /недостающий вопрос|Оценить по критериям ЕГЭ/u);
});

test('an older confirmed Speaking review stays available after the plan rejects the expired linkage', async () => {
  const recovered = task2Session();
  recovered.status = 'completed';
  recovered.currentQuestion = 4;
  recovered.questions.forEach(question => { question.status = 'completed'; });
  recovered.adaptiveAssessmentAttemptId = 71;
  const adaptiveBinding = {
    sessionId: '72200000-0000-4000-8000-000000000033',
    blockId: 'asb_0123456789abcdef_01',
    expectedRevision: 1,
  };
  const contentRef = 'server:speaking:task:2:skill:ege.speaking.questions:new:v1';
  const adaptive = { ...adaptiveBinding, module: 'speaking', contentRef, claimExpiresAt: Date.now() + 60_000 };
  const { screen, requests, area, context } = harness({ recovered, adaptive });
  let bindings = 0;
  context.completeAdaptiveServerAttempt = async (_module, id) => {
    assert.equal(id, 71);
    bindings += 1;
    const code = bindings === 1 ? 'NETWORK_ERROR' : 'ADAPTIVE_EXECUTION_ATTEMPT_MISMATCH';
    throw Object.assign(new Error(code), { code });
  };
  assert.equal(await screen.launchSpeakingTask(2, contentRef, { adaptiveBinding, authorityCurrent: () => true }), true);
  assert.match(area.innerHTML, /Продолжить личный маршрут/u);
  assert.equal(await screen.spResumeAdaptiveAssessment(), false);
  assert.match(area.innerHTML, /Продолжить личный маршрут/u, 'a transport interruption stays retryable');
  assert.equal(await screen.spResumeAdaptiveAssessment(), false);
  assert.match(area.innerHTML, /Разбор сохранён/u);
  assert.match(area.innerHTML, /К заданиям/u);
  assert.doesNotMatch(area.innerHTML, /Продолжить личный маршрут|Оценить по критериям ЕГЭ/u);
  assert.equal(await screen.spResumeAdaptiveAssessment(), false);
  assert.equal(bindings, 2, 'the expired result cannot trigger another bind');
  assert.equal(requests.length, 1, 'no new assignment or review was requested');
});
