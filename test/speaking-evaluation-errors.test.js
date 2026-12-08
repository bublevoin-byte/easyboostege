import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {englishTextHelpMarkup} from '../public/english-text-help.js';

import { convertRecordingToPcm16Wav } from '../public/speaking-pronunciation-audio.js';
import { isSpeakingTextEstimateReview, SPEAKING_ESTIMATE_VERSION, SPEAKING_ESTIMATE_WARNING } from '../public/speaking-estimate-contract.js';
import { speakingPreliminaryMatchesReviews } from '../shared/ege-mock-result-contract.js';

const apiSource = await fs.readFile(new URL('../public/api.js', import.meta.url), 'utf8');
const moduleSource = await fs.readFile(new URL('../public/modules/speaking.js', import.meta.url), 'utf8');
const screenSource = await fs.readFile(new URL('../public/screens/speaking.js', import.meta.url), 'utf8');
const executableScreen = screenSource
  .replace(/^import[\s\S]*?;\r?\n/gmu, '')
  .replace(/export \{[\s\S]*?\};\s*$/u, '');

function evaluationHarness({ failAt, status, code, available = true, remainingSeconds = 3_600, holdStatus, holdReport, taskType = 1, transcriptOnly = false, renderReview = false, noSpeech = false, reviewOverride } = {}) {
  const requests = [];
  const toasts = [];
  const reviews = [];
  const playback = [];
  const area = { innerHTML: '' };
  let conversions = 0;
  let generation = 1;
  let nextKey = 0;
  const box = { innerHTML: '' };
  const localBlob = new Blob(['local playable recording'], { type: 'audio/mp4' });
  const window = {
    location: { origin: 'https://example.test', protocol: 'https:' },
    crypto: { randomUUID: () => `61100000-0000-4000-8000-${String(++nextKey).padStart(12, '0')}` },
    EasyBoostSync: { ownerBoundGeneration: () => generation },
    async fetch(url, options) {
      requests.push({ url, ...options });
      if (url.endsWith('/pronunciation-assessments/status')) {
        if (holdStatus) await holdStatus();
        return new Response(JSON.stringify({
          provider: { provider: transcriptOnly ? 'xai-stt' : 'azure-speech', available,
            ...(transcriptOnly ? { evidenceType: 'transcript_only', mode: 'xai_transcript' } : {}),
            reason: available ? null : 'provider_not_configured' },
          quota: { tier: 'premium', remainingSeconds, limitSeconds: 3_600 },
        }), { status: 200 });
      }
      if (url.endsWith('/learning-report')) {
        if (holdReport) await holdReport();
        return new Response('{}', { status: 200 });
      }
      const uploading = url.endsWith('/pronunciation-assessment');
      if (failAt === 'lost-upload-response' && uploading) throw new Error('response lost after the server accepted audio');
      if ((failAt === 'upload' && uploading) || (failAt === 'grade' && !uploading)) {
        return new Response(JSON.stringify({ error: { code, message: 'Service unavailable' } }), { status });
      }
      if (!uploading) {
        assert.equal(url.endsWith('/evaluate-speaking'), true);
        return new Response(JSON.stringify({ attemptId: 7, review: reviewOverride || (transcriptOnly ? {
          status: 'feedback_only', assessmentMode: 'transcript_only', pronunciationAssessed: false,
          got: null, max: null, criteria: [], verdict: 'Главная мысль понятна.',
          good: ['Ответ связан с заданием.'], fix: [{ wrong: 'he go', right: 'he goes', note: 'В третьем лице добавь -s.' }],
          transcript: 'A clear spoken answer.',
          limitations: ['pronunciation_not_assessed', 'ege_score_not_available'],
        } : { got: 1, max: 1 }) }), { status: 200 });
      }
      return new Response(JSON.stringify({
        billing: { assessmentId: 'assessment-for-this-recording' },
        assessment: { status: noSpeech ? 'no_speech' : 'success', transcript: noSpeech ? '' : 'A clear spoken answer.',
          ...(noSpeech ? { reason: 'speech_not_recognized' } : {}),
          ...(transcriptOnly ? { provider: 'xai-stt', evidenceType: 'transcript_only' } : {}) },
      }), { status: 200 });
    },
  };
  vm.runInNewContext(apiSource, { window });
  vm.runInNewContext(moduleSource.replace(/^import[^;]+;\s*/u, ''), { window });
  class DecodableRecordingContext {
    async decodeAudioData() {
      return {
        numberOfChannels: 1, length: 48_000, sampleRate: 16_000,
        getChannelData: () => new Float32Array(48_000).fill(0.1),
      };
    }

    async close() {}
  }
  const context = {
    isSpeakingTextEstimateReview, speakingPreliminaryMatchesReviews,
    window, Blob, console, clearInterval,
    document: { getElementById: (id) => id === 'sp_evalbox' ? box : id === 's9_area' ? area : null },
    SPEAKING_TASK1_CATALOG: { tasks: [] },
    SPEAKING_TASK2_CATALOG: { tasks: [] },
    SPEAKING_TASK3_CATALOG: { tasks: [] },
    speakingModule: window.EasyBoostSpeaking,
    attachEnglishTextHelp() {},englishTextHelpMarkup,closeReadingWordPopover() {},
    registerRouteHook() {},
    apiGet: window.EasyBoostApi.get,
    apiPostBinary: window.EasyBoostApi.postBinary,
    apiPost: window.EasyBoostApi.post,
    apiMessage: window.EasyBoostApi.messageFor,
    apiIsAuthorityFailure: window.EasyBoostApi.isAuthorityFailure,
    invalidateLearningAuthority() {},
    convertRecordingToPcm16Wav: (blob) => {
      conversions += 1;
      return convertRecordingToPcm16Wav(blob, { AudioContext: DecodableRecordingContext, Blob });
    },
    currentUser: 'speaking-test-owner', SRV: true, TOKEN: null,
    ui: { escapeHtml: (value) => String(value), animate() {}, dismissNotification() {}, AI_DISCLAIMER: 'Экспериментальная ИИ-оценка. Балл ориентировочный.' }, wDeco: () => '',
    spSync() {}, save() {},
    spSt: () => ({ t1: { n: 0 }, t2: { n: 0 }, t3: { n: 0 }, t4: { n: 0 } }), setTxt() {},
    adaptiveRuntimeSnapshot: () => ({ active: null }),
    presentPublicPlan: () => ({ label: 'Premium' }),
    completeAdaptiveServerAttempt: async () => null,
    S: { spkScores: [] },
    localBlob,
    taskType,
    localRecordings: Array.from({ length: taskType === 2 ? 4 : taskType === 3 ? 5 : 1 }, (_, index) => ({
      positionNumber: index + 1, questionNumber: index + 1, blob: localBlob, url: `blob:retained-${index + 1}`,
    })),
    recordPlayback: (position) => playback.push(position),
    showReview: (review) => reviews.push(review),
    renderReview,
    toast: (message) => toasts.push(message),
  };
  vm.runInNewContext(`${executableScreen}
    // Rendering/layout is outside this error regression; evaluation and API paths are real.
    spNormalizeView = function() {};
    if (!renderReview) spShowEval = showReview;
    SP = {
      t: taskType, task1Completed: true, blob: localBlob, url: 'blob:retained-recording',
      phase: 'task'+taskType+'_complete', set: {},
      session: { id: '71100000-0000-4000-8000-000000000001' },
    };
    if(taskType===1)SP_TASK1_FLOW = {};
    if(taskType===2)SP_TASK2_FLOW = { assessmentRecordings: () => localRecordings,
      state: () => ({ localRecordings }), playQuestion: async number => recordPlayback(number) };
    if(taskType===3)SP_TASK3_FLOW = { assessmentRecordings: () => localRecordings,
      state: () => ({ localRecordings }), playAnswer: async number => recordPlayback(number) };
    if(taskType===4)SP_TASK4_FLOW = { playRecording: async () => recordPlayback(1) };
    window.screenUnderTest = { spEval, render: spRender, state: function() { return SP; },
      init: function() { SP=null;SP_TASK1_FLOW=null;SP_TASK2_FLOW=null;SP_TASK3_FLOW=null;SP_TASK4_FLOW=null;return initSpeaking(); },
      history: spLearningReportMarkup,
      fullResult: function(result) { SPE_FLOW=null;speFullFinal(result); },
      replaceSession: function() { SP = { ...SP, session: { id: 'new-session' } }; },
      loseLocalAudio: function() { SP.blob=null;SP.url=null;localRecordings.length=0; } };
  `, context);
  const button = { dataset: {}, textContent: '', setAttribute() {}, removeAttribute() {} };
  return { run: () => window.screenUnderTest.spEval(button), state: window.screenUnderTest.state,
    requests, toasts, box, localBlob, reviews, button, area, playback, scores: () => context.S.spkScores,
    render: window.screenUnderTest.render,
    init: window.screenUnderTest.init, history: window.screenUnderTest.history, fullResult: window.screenUnderTest.fullResult,
    activate: (handler) => vm.runInContext(handler, context),
    loseLocalAudio: window.screenUnderTest.loseLocalAudio,
    conversions: () => conversions,
    configure: (next) => {
      available = next.available; remainingSeconds = next.remainingSeconds ?? remainingSeconds;
      failAt = next.failAt; status = next.status ?? status; code = next.code ?? code;
    },
    replaceSession: window.screenUnderTest.replaceSession,
    replaceOwner: () => { generation += 1; },
  };
}

for (const taskType of [1, 2, 3, 4]) {
  test(`Speaking ${taskType} completes xAI transcript feedback without a fake zero or EGE total`, async () => {
    const harness = evaluationHarness({ taskType, transcriptOnly: true, renderReview: true });
    assert.equal(await harness.run(), true);
    assert.deepEqual(harness.scores(), []);
    for (const request of harness.requests.filter((item) => item.method === 'POST')) {
      assert.equal(request.headers['X-EasyBoost-Speaking-Feedback'], 'text-estimate-v1');
    }
    assert.equal(harness.state().blob, harness.localBlob);
    assert.equal(harness.state().calibrationCandidate, null);
    assert.match(harness.box.innerHTML, /Разбор по расшифровке/u);
    assert.match(harness.box.innerHTML, /Произношение[^<]*не оценива/iu);
    assert.match(harness.box.innerHTML, /Главная мысль понятна/u);
    assert.match(harness.box.innerHTML, /he goes/u);
    assert.match(harness.box.innerHTML, /A clear spoken answer/u);
    assert.doesNotMatch(harness.box.innerHTML, /speaking-evaluation-score|0 из|null из|не уверена в доказательствах|Балл ориентировочный/u);
  });
}

test('xAI feedback retry reuses recognized evidence after a grading failure', async () => {
  const harness = evaluationHarness({ transcriptOnly: true, failAt: 'grade', status: 502, code: 'AI_RESPONSE_INVALID' });
  assert.equal(await harness.run(), false);
  assert.equal(harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment')).length, 1);
  harness.configure({ available: false, remainingSeconds: 0 });
  assert.equal(await harness.run(), true);
  assert.equal(harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment')).length, 1);
  assert.deepEqual(harness.scores(), []);
  assert.equal(harness.reviews[0].status, 'feedback_only');
});

test('xAI first entry bypasses acoustic accent selection and calibration', async () => {
  const harness = evaluationHarness({ transcriptOnly: true });
  await harness.init();
  assert.match(harness.area.innerHTML, /Тренировка и экзамен/u);
  assert.match(harness.area.innerHTML, /Разбор по расшифровке/u);
  assert.match(harness.area.innerHTML, /xAI/u);
  assert.doesNotMatch(harness.area.innerHTML, /spAccentSetup|spCalibrationConsentSetup|короткая двойная калибровка/u);
  assert.equal(harness.requests.some((request) => /accent-profile|calibration-consent/u.test(request.url)), false);
});

test('xAI no-speech is shown as recognition failure while preserving playback', async () => {
  const harness = evaluationHarness({ transcriptOnly: true, noSpeech: true });
  assert.equal(await harness.run(), false);
  assert.match(harness.box.innerHTML, /не удалось распознать речь/u);
  assert.doesNotMatch(harness.box.innerHTML, /Сервис оценки сейчас недоступен/u);
  assert.equal(harness.requests.some((request) => request.url.endsWith('/evaluate-speaking')), false);
  assert.deepEqual(harness.scores(), []);
  assert.equal(harness.state().blob, harness.localBlob);
});

test('a required client update preserves local playback and never presents a score', async () => {
  const harness = evaluationHarness({ transcriptOnly: true, failAt: 'upload', status: 428,
    code: 'SPEAKING_CLIENT_UPDATE_REQUIRED' });
  assert.equal(await harness.run(), false);
  assert.match(harness.box.innerHTML, /Обнови приложение/u);
  assert.match(harness.box.innerHTML, /Запись пока остаётся на этом экране/u);
  assert.equal(harness.state().blob, harness.localBlob);
  assert.equal(harness.state().url, 'blob:retained-recording');
  assert.deepEqual(harness.scores(), []);
  assert.equal(harness.button.hidden, true, 'do not invite a repeated paid check from an incompatible client');
});

test('saved xAI history is feedback, not a failed assessment or zero score', () => {
  const harness = evaluationHarness();
  const markup = harness.history({ access: { tier: 'premium', remainingSeconds: 60 },
    currentAttempt: { status: 'feedback_only', score: null, maxScore: null, verdict: 'Содержание понятно.',
      transcript: 'I study with my friends.', strengths: ['Есть пример.'], improvements: [] },
    attemptTimeline: [{ status: 'feedback_only', taskType: 4, attemptId: 7 }] });
  assert.match(markup, /Последний разбор по расшифровке/u);
  assert.match(markup, /Содержание понятно/u);
  assert.doesNotMatch(markup, /нужна новая запись|Оценку нельзя считать надёжной|null из|Качество сигнала/u);
});

test('full xAI result displays saved feedback for each answer without an exam total', () => {
  const harness = evaluationHarness();
  harness.fullResult({ status: 'submitted', earnedScore: null, maximumScore: 20,
    assessment: { available: true, status: 'feedback_only', mode: 'transcript_only', scoreKind: 'none' },
    taskResults: [1, 2, 3, 4].map((taskType) => ({ taskType, earnedScore: null, maximumScore: 10,
      recordingStatus: 'completed', usedSeconds: 30, review: { verdict: `Разбор задания ${taskType}`,
        good: ['Есть аргумент.'], fix: [], transcript: `Transcript for task ${taskType}` } })),
    improvementPlan: { available: true, items: ['Повтори связки.'] } });
  for (const taskType of [1, 2, 3, 4]) assert.match(harness.area.innerHTML, new RegExp(`Разбор задания ${taskType}`, 'u'));
  assert.match(harness.area.innerHTML, /Общий балл ЕГЭ не выставляется/u);
  assert.doesNotMatch(harness.area.innerHTML, /\d+ из 20|— \/|null|оценка запускается отдельно/u);
});

function estimateFixture(taskType = 2, { uncertain = false } = {}) {
  const definitions = taskType === 2 ? Array.from({ length: 4 }, (_, index) => [`Вопрос ${index + 1}`, 1])
    : taskType === 3 ? Array.from({ length: 5 }, (_, index) => [`Ответ ${index + 1}`, 1])
      : [['Решение коммуникативной задачи', 4], ['Организация', 3], ['Языковое оформление', 3]];
  const criteria = uncertain ? [] : definitions.map(([name, maxScore], index) => ({
    name, maxScore, score: index === 0 ? 0 : maxScore,
    explanation: index === 0 ? 'Первый пункт задания не раскрыт.' : 'Пункт раскрыт полностью.',
  }));
  // Zero content also zeros the remaining monologue criteria.
  if (taskType === 4) criteria.forEach((criterion) => { criterion.score = 0; });
  return { taskType, status: uncertain ? 'feedback_only' : 'estimated',
    assessmentMode: 'transcript_only', pronunciationAssessed: false, methodicallyValidated: false,
    masteryEligible: false, scoringVersion: SPEAKING_ESTIMATE_VERSION,
    warning: SPEAKING_ESTIMATE_WARNING, transcript: 'A clear spoken answer.',
    verdict: uncertain ? 'Расшифровку нужно сверить с записью.' : 'Проверь первый пункт.',
    good: ['Речь соответствует теме.'], fix: [{ wrong: '', right: '', note: 'Раскрой первый пункт.' }],
    got: uncertain ? null : criteria.reduce((sum, criterion) => sum + criterion.score, 0),
    max: uncertain ? null : { 2: 4, 3: 5, 4: 10 }[taskType], criteria,
    ...(uncertain ? { reason: 'transcript_uncertain' } : {}),
  };
}

test('new estimates render reasons and preserve legacy score history for tasks 2–4', async () => {
  for (const taskType of [2, 3, 4]) {
    const review = estimateFixture(taskType);
    const harness = evaluationHarness({ taskType, transcriptOnly: true, renderReview: true, reviewOverride: review });
    assert.equal(await harness.run(), true);
    assert.deepEqual(harness.scores(), [], 'training estimates do not enter legacy percent/mastery history');
    assert.match(harness.box.innerHTML, new RegExp(`Предварительно: ${review.got} из ${review.max}`, 'u'));
    assert.match(harness.box.innerHTML, /Первый пункт задания не раскрыт/u);
    assert.match(harness.box.innerHTML, /Произношение, интонация и беглость не проверены/u);
    assert.doesNotMatch(harness.box.innerHTML, /undefined|AI_DISCLAIMER|Передать анонимную запись/u);
    assert.ok(harness.requests.find((request) => request.url.endsWith('/learning-report'))
      .headers['X-EasyBoost-Speaking-Feedback'] === 'text-estimate-v1');
  }
});

test('uncertain and invalid new results never become zero or a successful legacy score', async () => {
  const uncertain = evaluationHarness({ taskType: 2, transcriptOnly: true, renderReview: true,
    reviewOverride: estimateFixture(2, { uncertain: true }) });
  assert.equal(await uncertain.run(), true);
  assert.match(uncertain.box.innerHTML, /Балл пока не выставлен/u);
  assert.doesNotMatch(uncertain.box.innerHTML, /0 из|null из/u);
  const invalid = evaluationHarness({ taskType: 2, transcriptOnly: true, renderReview: true,
    reviewOverride: { ...estimateFixture(2), got: 4 } });
  assert.equal(await invalid.run(), false, 'criterion sum mismatch fails closed');
  assert.deepEqual(invalid.scores(), []);
});

test('history keeps preliminary details and does not show acoustic metrics', () => {
  const harness = evaluationHarness();
  const review = estimateFixture(2);
  const current = { attemptId: 7, taskType: 2, status: review.status, score: review.got, maxScore: review.max,
    review, verdict: review.verdict, transcript: review.transcript, criteria: review.criteria,
    improvements: review.fix, strengths: review.good, provenance: { assistance: 'assisted' } };
  const markup = harness.history({ access: { tier: 'premium', remainingSeconds: 60 },
    currentAttempt: current, attemptTimeline: [current] });
  assert.match(markup, /Предварительно: 3 из 4/u);
  assert.match(markup, /Первый пункт задания не раскрыт/u);
  assert.match(markup, /История попыток/u);
  assert.match(markup, /Предварительно: 3 из 4 · с помощью/u);
  assert.doesNotMatch(markup, /Качество сигнала|Беглость:|Оценку нельзя считать надёжной/u);
});

test('full preliminary result shows partial /19 and reading without zero', () => {
  const harness = evaluationHarness();
  const review = estimateFixture(2);
  harness.fullResult({ status: 'submitted', earnedScore: null, maximumScore: 20,
    preliminary: { score: 3, maximum: 19, assessedTaskTypes: [2], complete: false, assessmentMode: 'transcript_only' },
    assessment: { available: true, status: 'preliminary', mode: 'transcript_only', scoreKind: 'approximate' },
    taskResults: [1, 2, 3, 4].map((taskType) => ({ taskType, earnedScore: null, maximumScore: [0, 1, 4, 5, 10][taskType],
      recordingStatus: 'completed', usedSeconds: 30,
      review: taskType === 2 ? review : { verdict: 'Разбор без балла', good: [], fix: [] },
    })), improvementPlan: { available: false } });
  assert.match(harness.area.innerHTML, /Предварительно по расшифровке: 3 из 19/u);
  assert.match(harness.area.innerHTML, /Оценено заданий: 1 из 3/u);
  assert.match(harness.area.innerHTML, /Чтение вслух не оценено/u);
  const reading = harness.area.innerHTML.split('aria-labelledby="spe_full_result_task_1"')[1].split('</section>')[0];
  assert.doesNotMatch(reading, /0 из 1/u);
  assert.doesNotMatch(harness.area.innerHTML, /3 из 20|Повторить автоматическую оценку/u);
});

for (const scenario of [
  { name: 'disabled or unconfigured pronunciation provider', failAt: 'upload', status: 503,
    code: 'SPEAKING_PRONUNCIATION_UNAVAILABLE' },
  { name: 'grading failure after successful speech recognition', failAt: 'grade', status: 502,
    code: 'AI_RESPONSE_INVALID' },
]) {
  test(`Speaking reports ${scenario.name} without blaming speech recognition`, async () => {
    const harness = evaluationHarness(scenario);
    assert.equal(await harness.run(), false);
    const mutations = harness.requests.filter((request) => request.method === 'POST');
    assert.equal(mutations.length, scenario.failAt === 'upload' ? 1 : 2);
    assert.equal(mutations[0].headers['Content-Type'], 'audio/wav');
    assert.equal(harness.state().blob, harness.localBlob, 'the retry keeps the actual local recording');
    assert.equal(harness.state().url, 'blob:retained-recording');
    assert.deepEqual(harness.scores(), [], 'a technical failure cannot create a zero score');
    assert.equal(harness.state().evaluationError.code, scenario.code);
    assert.match(harness.box.innerHTML, /оценк/iu);
    assert.equal(harness.toasts.length, 1);
    assert.doesNotMatch(harness.toasts[0], /распознат|распознав/iu,
      'a provider/grade error must not be presented as an unrecognizable recording');
    assert.doesNotMatch(harness.state().evaluationError.message, /распознат|распознав/iu);
  });
}

for (const taskType of [1, 2, 3, 4]) {
test(`Speaking ${taskType} stops before upload when the service is unavailable and can retry the same recording`, async () => {
  const harness = evaluationHarness({ available: false, taskType });
  assert.equal(await harness.run(), false);
  assert.equal(harness.requests.length, 1);
  assert.match(harness.requests[0].url, /pronunciation-assessments\/status$/u);
  assert.equal(harness.requests[0].method, undefined);
  assert.equal(harness.conversions(), 0, 'do not process audio while assessment is unavailable');
  assert.equal(harness.state().blob, harness.localBlob);
  assert.match(harness.button.textContent, /Проверить доступность/u);
  assert.match(harness.toasts[0], /недоступ/iu);
  assert.doesNotMatch(harness.toasts[0], /распознат|распознав|микрофон/iu);
  harness.configure({ available: true });
  assert.equal(await harness.run(), true);
  const expectedRecordings = taskType === 2 ? 4 : taskType === 3 ? 5 : 1;
  assert.equal(harness.requests.filter((request) => request.method === 'POST').length, expectedRecordings + 1);
  const uploads = harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment'));
  for (const [index, upload] of uploads.entries()) {
    assert.match(upload.url, new RegExp(`/task-${taskType}/sessions/`, 'u'));
    assert.equal(upload.headers['X-EasyBoost-Expected-Owner'], 'speaking-test-owner');
    assert.equal(upload.headers['X-Speaking-Item'], expectedRecordings > 1 ? String(index + 1) : undefined);
  }
  assert.equal(new Set(uploads.map((upload) => upload.headers['Idempotency-Key'])).size, expectedRecordings);
  assert.equal(harness.reviews.length, 1);
  assert.equal(harness.scores()[0].g, 1);
});
}

test('individual Speaking checks the pending recording duration against quota before uploading', async () => {
  const harness = evaluationHarness({ remainingSeconds: 2 });
  assert.equal(await harness.run(), false);
  assert.equal(harness.requests.filter((request) => request.method === 'POST').length, 0);
  assert.match(harness.box.innerHTML, /лимит/iu);
  assert.equal(harness.state().blob, harness.localBlob);
  assert.deepEqual(harness.scores(), []);
});

test('Speaking checks quota for the whole group before uploading any of its four questions', async () => {
  const harness = evaluationHarness({ taskType: 2, remainingSeconds: 11 });
  assert.equal(await harness.run(), false);
  assert.equal(harness.conversions(), 4);
  assert.equal(harness.requests.filter((request) => request.method === 'POST').length, 0);
  assert.match(harness.box.innerHTML, /лимит/iu);
});

for (const changedBoundary of ['Session', 'Owner']) {
  test(`a late Speaking status response cannot upload after the ${changedBoundary.toLowerCase()} changes`, async () => {
    let release;
    let reached;
    const waiting = new Promise((resolve) => { reached = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    const harness = evaluationHarness({ holdStatus: async () => { reached(); await gate; } });
    const result = harness.run();
    const statusReached = await Promise.race([waiting.then(() => true), result.then(() => false)]);
    assert.equal(statusReached, true, 'the current recording must await the availability preflight');
    harness[`replace${changedBoundary}`]();
    release();
    assert.equal(await result, false);
    assert.equal(harness.requests.filter((request) => request.method === 'POST').length, 0);
    assert.equal(harness.reviews.length, 0);
    assert.equal(harness.toasts.length, 0);
  });
}

test('grading can retry its recognized recording without a second audio upload or new pronunciation quota', async () => {
  const harness = evaluationHarness({ failAt: 'grade', status: 502, code: 'AI_RESPONSE_INVALID' });
  assert.equal(await harness.run(), false);
  const key = harness.requests.find((request) => request.url.endsWith('/pronunciation-assessment')).headers['Idempotency-Key'];
  harness.configure({ available: false, remainingSeconds: 0 });
  assert.equal(await harness.run(), true);
  assert.equal(harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment')).length, 1);
  const grades = harness.requests.filter((request) => request.url.endsWith('/evaluate-speaking'));
  assert.equal(grades.length, 2);
  assert.equal(JSON.parse(grades[1].body).pronunciationAssessmentKey, key);
});

test('a lost upload response can replay the same WAV and key after the remaining provider quota reaches zero', async () => {
  const harness = evaluationHarness({ failAt: 'lost-upload-response', remainingSeconds: 3 });
  assert.equal(await harness.run(), false);
  const original = harness.requests.find((request) => request.url.endsWith('/pronunciation-assessment'));
  assert.ok(original);
  harness.configure({ available: false, remainingSeconds: 0 });
  assert.equal(await harness.run(), true, 'the server can replay already charged evidence without new provider availability');
  const uploads = harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment'));
  assert.equal(uploads.length, 2);
  assert.equal(uploads[1].headers['Idempotency-Key'], original.headers['Idempotency-Key']);
  assert.equal(uploads[1].body, original.body, 'retry must reuse the exact WAV, not encode a different request');
  assert.equal(uploads[1].headers['X-Speech-Locale'], original.headers['X-Speech-Locale']);
  assert.equal(harness.reviews.length, 1);
});

test('a temporary consent rejection cannot erase an earlier upload with an uncertain outcome', async () => {
  const harness = evaluationHarness({ failAt: 'lost-upload-response', remainingSeconds: 3 });
  assert.equal(await harness.run(), false);
  harness.configure({ available: false, remainingSeconds: 0, failAt: 'upload', status: 403, code: 'PRIVACY_CONSENT_REQUIRED' });
  assert.equal(await harness.run(), false);
  harness.configure({ available: false, remainingSeconds: 0 });
  assert.equal(await harness.run(), true, 'after consent is restored the already charged upload must still replay');
  const uploads = harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment'));
  assert.equal(uploads.length, 3);
  assert.equal(new Set(uploads.map((request) => request.headers['Idempotency-Key'])).size, 1);
});

test('partial interview recovery replays the lost response before checking quota for only new recordings', async () => {
  const harness = evaluationHarness({ taskType: 2, failAt: 'lost-upload-response', remainingSeconds: 12 });
  assert.equal(await harness.run(), false);
  harness.configure({ available: false, remainingSeconds: 0 });
  assert.equal(await harness.run(), false);
  assert.equal(harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment')).length, 2,
    'recover the previously sent first question, without sending new questions to an unavailable provider');
  harness.configure({ available: true, remainingSeconds: 9 });
  assert.equal(await harness.run(), true, 'only three unprocessed questions require new quota');
  const uploads = harness.requests.filter((request) => request.url.endsWith('/pronunciation-assessment'));
  assert.equal(uploads.length, 5);
  assert.equal(uploads[0].headers['Idempotency-Key'], uploads[1].headers['Idempotency-Key']);
  assert.deepEqual(uploads.map((request) => request.headers['X-Speaking-Item']), ['1', '1', '2', '3', '4']);
});

test('a rejected late learning report cannot render an assessment in a changed account', async () => {
  let release;
  let reached;
  const waiting = new Promise((resolve) => { reached = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const harness = evaluationHarness({ holdReport: async () => {
    reached(); await gate; throw new Error('connection lost');
  } });
  const result = harness.run();
  assert.equal(await Promise.race([waiting.then(() => true), result.then(() => false)]), true);
  harness.replaceOwner();
  release();
  assert.equal(await result, false);
  assert.equal(harness.reviews.length, 0);
  assert.equal(harness.toasts.length, 0);
});

for (const taskType of [2, 3, 4]) {
  test(`Speaking ${taskType} completion keeps its retained recordings playable after assessment failure`, async () => {
    const harness = evaluationHarness({ taskType, available: false });
    harness.render();
    const handlers = [...harness.area.innerHTML.matchAll(/onclick="(spPlay(?:Task2Question|Task3Answer)?\(\d*\))"/gu)]
      .map((match) => match[1]);
    const expectedCount = taskType === 2 ? 4 : taskType === 3 ? 5 : 1;
    assert.equal(handlers.length, expectedCount, 'completion must expose all currently retained audio controls');
    assert.equal(await harness.run(), false);
    for (const handler of handlers) await harness.activate(handler);
    assert.deepEqual(harness.playback, Array.from({ length: expectedCount }, (_, index) => index + 1));
    assert.equal(harness.requests.filter((request) => request.method === 'POST').length, 0,
      'local playback after provider failure must not upload or complete the task again');
    assert.deepEqual(harness.scores(), []);
    harness.loseLocalAudio();
    harness.render();
    assert.doesNotMatch(harness.area.innerHTML, /onclick="spPlay/gu,
      'a restored session with no local blobs must not promise playable recordings');
  });
}
