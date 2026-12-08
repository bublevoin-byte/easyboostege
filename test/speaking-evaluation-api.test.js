import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

import express from 'express';
import jwt from 'jsonwebtoken';

import { createAiRoutes } from '../routes/ai.js';
import { SPEAKING_TASK1_CATALOG } from '../public/content/speaking/task1-v1.js';
import { SPEAKING_TASK2_CATALOG } from '../public/content/speaking/task2-v1.js';
import { SPEAKING_TASK3_CATALOG } from '../public/content/speaking/task3-v1.js';
import { SPEAKING_TASK4_CATALOG } from '../public/content/speaking/task4-v1.js';
import { createFileRepository } from '../storage/file-repository.js';
import { buildSpeakingLearningAttempt } from '../speaking/learning-loop.js';
import { getEgeMockForm } from '../ege-mock/catalog.js';
import { AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT } from '../shared/automatic-assessment-contract.js';
import { speakingEstimateFactsFixture } from './helpers/speaking-estimate-fixture.js';

const TEST_PRIVACY_POLICY_VERSION = '2026-08-26-vk-id-v1';
const ESTIMATE_VERSION = 'speaking-text-estimate-v1';
const ESTIMATE_CLIENT = 'text-estimate-v1';
const ESTIMATE_MONOLOGUE = [
  'I have selected two pictures for our project.',
  'The first picture shows students studying in a library.',
  'The second picture shows a learner studying at home.',
  'Both pictures show people who want to learn.',
  'The library provides books and a quiet atmosphere.',
  'Studying at home makes it easy to take a break.',
  'One difference is the number of people in each place.',
  'Another difference is the furniture around the students.',
  'A library is helpful when you need a special book.',
  'However, travelling there can take a long time.',
  'At home you can study whenever you have free time.',
  'I prefer studying at home because it is comfortable.',
  'That is why these pictures illustrate our project well.',
].join(' ');

function estimateFactsForPrompt(user) {
  const prompt = JSON.parse(user);
  return speakingEstimateFactsFixture({
    taskType: prompt.taskType, transcript: prompt.untrustedStudentTranscript,
    assignment: prompt.trustedServerAssignment, itemTranscripts: prompt.itemTranscripts,
  });
}

function semanticTask2({ confidence = 0.95 } = {}) {
  return {
    confidence,
    verdict: 'Четыре прямых вопроса соответствуют опорам.',
    evidence: ['Все четыре опоры проверены по расшифровке.'],
    issues: [],
    items: Array.from({ length: 4 }, (_, index) => ({
      index: index + 1,
      relevant: true,
      directQuestion: true,
      lexicalGrammarBlocksCommunication: false,
      evidence: `Question ${index + 1}`,
    })),
  };
}

function semanticTask1() {
  return {
    confidence: 0.95,
    verdict: 'Текст прочитан достаточно полно.',
    evidence: ['Расшифровка сопоставлена с серверным текстом.'],
    issues: [],
  };
}

function semanticTask3() {
  return {
    confidence: 0.95,
    verdict: 'Пять ответов соответствуют вопросам интервью.',
    evidence: ['Каждый ответ проверен отдельно.'],
    issues: [],
    items: Array.from({ length: 5 }, (_, index) => ({
      index: index + 1,
      relevant: true,
      complete: true,
      communicativelyAppropriate: true,
      phraseCount: 2,
      elementaryLexicalGrammarError: false,
      evidence: `Answer ${index + 1}`,
    })),
  };
}

function semanticTask4() {
  return {
    confidence: 0.95,
    verdict: 'Монолог соответствует плану.',
    evidence: ['Все четыре пункта раскрыты.'],
    issues: [],
    phraseCount: 13,
    wordList: false,
    introductionPresent: true,
    conclusionPresent: true,
    contentAspects: Array.from({ length: 4 }, (_, index) => ({
      index: index + 1, id: `content-${index + 1}`, start: 0, end: 0,
      status: 'full', evidence: `Plan point ${index + 1}`, correction: 'No deduction.',
    })),
    organizationErrors: [],
    lexicalGrammarErrors: [{
      id: 'language-people', start: 0, end: 6,
      evidence: 'People is', correction: 'People are', gross: false,
    }],
  };
}

async function finalizeAssessment(repository, owner, {
  key, id, contextId, transcript, acceptable = true, processedDurationSeconds = 10,
  confidence = 96, locale = 'en-GB', mode = 'unscripted',
  metrics = {},
  transcriptOnly = false,
  words = [{
    text: 'trusted', errorType: 'none', accuracyScore: 93,
    offsetSeconds: 1, durationSeconds: 0.4,
    phonemes: [{ ipa: 't', accuracyScore: 90 }],
  }],
}) {
  const preparedWords = words?.map((word, index) => ({
    ...word,
    ...(word.errorType !== 'omission' && !Object.hasOwn(word, 'offsetSeconds')
      ? { offsetSeconds: 1 + index, durationSeconds: 0.4 } : {}),
  }));
  const reservedSeconds = Math.max(20, Math.ceil(processedDurationSeconds));
  await repository.reserveSpeakingAssessment(owner, {
    id,
    idempotencyKey: key,
    requestHash: key.replaceAll('-', '').padEnd(64, 'a').slice(0, 64),
    reservedSeconds,
    locale,
    contextId,
    now: new Date('2026-08-06T10:01:00.000Z'),
  });
  await repository.dispatchSpeakingAssessment(owner, key, { now: new Date('2026-08-06T10:01:01.000Z') });
  await repository.startSpeakingAssessment(owner, key, { now: new Date('2026-08-06T10:01:02.000Z') });
  await repository.finalizeSpeakingAssessment(owner, key, {
    billableSeconds: processedDurationSeconds,
    now: new Date('2026-08-06T10:01:10.000Z'),
    result: {
      assessment: transcriptOnly ? {
        status: 'success', isFinal: true, available: true, transcript,
        evidenceType: 'transcript_only', provider: 'xai-stt',
        processedDurationSeconds, locale, mode,
        capabilities: { pronunciation: false, fluency: false, prosody: false },
      } : {
        status: 'success', isFinal: true, available: true, transcript, confidence,
        processedDurationSeconds, locale, mode, pauseAnalysisAvailable: locale === 'en-US',
        overallScore: Object.hasOwn(metrics, 'overallScore') ? metrics.overallScore : 90,
        accuracyScore: Object.hasOwn(metrics, 'accuracyScore') ? metrics.accuracyScore : 94,
        fluencyScore: Object.hasOwn(metrics, 'fluencyScore') ? metrics.fluencyScore : 86,
        ...(Object.hasOwn(metrics, 'completenessScore')
          ? { completenessScore: metrics.completenessScore } : {}),
        words: preparedWords, quality: { acceptable, warnings: acceptable ? [] : ['low_recognition_confidence'] },
      },
      billing: {
        assessmentId: id, reservedSeconds,
        billableSeconds: processedDurationSeconds, conservative: false,
      },
    },
  });
}

async function withEvaluationServer(run, options = {}) {
  const taskType = options.taskType || 2;
  const semantic = options.semantic || ({
    1: semanticTask1,
    2: semanticTask2,
    3: semanticTask3,
    4: semanticTask4,
  }[taskType]?.() || semanticTask2());
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-speaking-evaluation-api-'));
  const repository = createFileRepository(path.join(directory, 'data.json'));
  const owner = await repository.createTelegramUser(9_100_001, 'Evaluation Owner');
  const other = await repository.createTelegramUser(9_100_002, 'Evaluation Other');
  await repository.grantDays(9_100_001, 30, 'Evaluation Owner');
  await repository.grantDays(9_100_002, 30, 'Evaluation Other');
  await repository.setPrivacyConsent(owner, {
    text_processing: false, voice_processing: true,
    policy_version: TEST_PRIVACY_POLICY_VERSION,
  });
  await repository.setPrivacyConsent(other, {
    text_processing: false, voice_processing: true,
    policy_version: TEST_PRIVACY_POLICY_VERSION,
  });
  const catalog = ({
    1: SPEAKING_TASK1_CATALOG,
    2: SPEAKING_TASK2_CATALOG,
    3: SPEAKING_TASK3_CATALOG,
    4: SPEAKING_TASK4_CATALOG,
  })[taskType];
  const assign = ({
    1: 'assignSpeakingTask1Session',
    2: 'assignSpeakingTask2Session',
    3: 'assignSpeakingTask3Session',
    4: 'assignSpeakingTask4Session',
  })[taskType];
  let session;
  if (options.egeMock) {
    const form = getEgeMockForm('ege-en-2026-form-1', 1);
    const started = await repository.startEgeMockAttempt(owner, {
      formId: form.id, formRevision: form.revision, catalogFingerprint: form.fingerprint,
      idempotencyKey: '70000000-0000-4000-8000-000000000001', requestHash: '7'.repeat(64),
    }, { now: () => new Date('2026-08-06T06:00:00.000Z') });
    let attempt = started.attempt;
    ({ attempt } = await repository.submitEgeMockWritten(owner, attempt.id, {
      expectedRevision: attempt.revision,
      idempotencyKey: '70000000-0000-4000-8000-000000000002', requestHash: '8'.repeat(64),
    }, { now: () => new Date('2026-08-06T06:01:00.000Z') }));
    ({ attempt } = await repository.startEgeMockOral(owner, attempt.id, {
      expectedRevision: attempt.revision,
      idempotencyKey: '70000000-0000-4000-8000-000000000003', requestHash: '9'.repeat(64),
    }, { now: () => new Date('2026-08-06T06:02:00.000Z') }));
    let mutationIndex = 4;
    const counts = { 39: 1, 40: 4, 41: 5, 42: 1 };
    for (const position of [39, 40, 41, 42]) {
      for (let responseNumber = 1; responseNumber <= counts[position]; responseNumber += 1) {
        const stage = async (action, at, recording = null) => {
          const result = await repository.advanceEgeMockOralStage(owner, attempt.id, {
            expectedRevision: attempt.revision, action, position, responseNumber, recording,
            idempotencyKey: `70000000-0000-4000-8000-${String(mutationIndex).padStart(12, '0')}`,
            requestHash: String(mutationIndex % 10).repeat(64),
          }, { now: () => new Date(at) });
          mutationIndex += 1;
          attempt = result.attempt;
        };
        await stage('advance', attempt.updatedAt || '2026-08-06T06:02:00.000Z');
        if (attempt.oralProgress.phase === 'preparing') {
          await stage('advance', attempt.oralProgress.stageDeadlineAt);
        }
        await stage('complete', attempt.oralProgress.stageDeadlineAt, {
          recordingId: `71000000-0000-4000-8000-${String(position * 10 + responseNumber).padStart(12, '0')}`,
          status: 'completed',
          durationSeconds: { 39: 90, 40: 20, 41: 40, 42: 180 }[position],
          sha256: String(position % 10).repeat(64),
        });
      }
    }
    ({ attempt } = await repository.submitEgeMockOral(owner, attempt.id, {
      expectedRevision: attempt.revision,
      idempotencyKey: '70000000-0000-4000-8000-000000000099', requestHash: 'a'.repeat(64),
    }, { now: () => new Date('2026-08-06T06:16:30.000Z') }));
    session = await repository.syncEgeMockSpeakingBridge(owner, attempt.id, {
      now: () => new Date('2026-08-06T06:16:31.000Z'),
    });
  } else if (options.fullSection) {
    session = await repository.assignFullSpeakingSession(owner, {
      catalogs: [
        SPEAKING_TASK1_CATALOG, SPEAKING_TASK2_CATALOG,
        SPEAKING_TASK3_CATALOG, SPEAKING_TASK4_CATALOG,
      ],
      accentProfile: options.egeMock
        ? null : { locale: 'en-GB', revision: 1, effective_at: '2026-08-06T09:59:00.000Z' },
      ...(options.egeMock ? { selectionReason: 'ege_mock' } : {}),
      now: new Date('2026-08-06T10:00:00.000Z'),
    });
    const counts = { 1: 1, 2: 4, 3: 5, 4: 1 };
    let fullNow = new Date('2026-08-06T10:00:00.000Z');
    for (const fullTaskType of [1, 2, 3, 4]) {
      for (let responseNumber = 1; responseNumber <= counts[fullTaskType]; responseNumber += 1) {
        let active = await repository.advanceFullSpeakingSessionStage(owner, session.id, { now: fullNow });
        if (active.phase === 'preparing') {
          active = await repository.advanceFullSpeakingSessionStage(owner, session.id, { now: fullNow });
        }
        fullNow = new Date(fullNow.getTime() + 5_000);
        session = await repository.completeFullSpeakingSessionResponse(owner, session.id, {
          taskType: fullTaskType, responseNumber, responseStatus: 'completed',
          recordingDurationSeconds: 5, micCheck: 'passed', localPlayback: false,
        }, { now: fullNow });
      }
    }
    await repository.submitFullSpeakingSessionResult(
      owner, session.id, '85500000-0000-4000-8000-000000000001', { now: fullNow },
    );
    session = await repository.getFullSpeakingSession(owner, session.id);
  } else {
    session = await repository[assign](owner, {
      catalogId: catalog.id,
      catalogRevision: catalog.revision,
      tasks: catalog.tasks,
      ...(options.targetedPractice ? {
        targetedPractice: options.targetedPractice,
        selectionReason: 'targeted_focus',
      } : {}),
      now: new Date('2026-08-06T10:00:00.000Z'),
    });
  }
  if (!options.fullSection && taskType === 1) {
    await repository.completeSpeakingTask1Session(owner, session.id, {
      recordingDurationSeconds: 60, micCheck: 'passed', localPlayback: true, selfRating: 'steady',
    }, { now: new Date('2026-08-06T10:01:00.000Z') });
  } else if (!options.fullSection && (taskType === 2 || taskType === 3)) {
    const count = taskType === 2 ? 4 : 5;
    const complete = taskType === 2
      ? repository.completeSpeakingTask2Question.bind(repository)
      : repository.completeSpeakingTask3Answer.bind(repository);
    for (let index = 1; index <= count; index += 1) {
      await complete(owner, session.id, index, {
        recordingDurationSeconds: taskType === 2 ? 12 : 20,
        localPlayback: true, selfRating: 'steady',
      }, { now: new Date(Date.UTC(2026, 7, 6, 10, index)) });
    }
  } else if (!options.fullSection) {
    await repository.completeSpeakingTask4Session(owner, session.id, {
      recordingDurationSeconds: 60, micCheck: 'passed', localPlayback: true, selfRating: 'steady',
    }, { now: new Date('2026-08-06T10:01:00.000Z') });
  }
  const assessmentKeys = [];
  if (taskType === 2 || taskType === 3) {
    const taskRef = options.fullSection
      ? session.assignments.find((item) => Number(item.task_type) === taskType)?.task_id
      : session.task_id;
    const task = catalog.tasks.find((item) => item.id === taskRef);
    const transcripts = options.itemTranscripts || (taskType === 2
      ? ['How much does it cost?', 'Where is it?', 'When is it open?', 'What equipment is available?']
      : Array.from({ length: 5 }, (_, index) => `This is interview answer ${index + 1}. It has two phrases.`));
    const itemCount = taskType === 2 ? 4 : 5;
    for (let index = 1; index <= itemCount; index += 1) {
      const key = `81000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      const id = `82000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
      await finalizeAssessment(repository, owner, {
        key, id, transcript: transcripts[index - 1],
        transcriptOnly: options.transcriptOnly === true,
        contextId: `task${taskType}:${session.id}:${task.id}@${task.revision}:item${index}`,
        acceptable: options.acousticAcceptable !== false,
        confidence: Object.hasOwn(options.assessmentConfidences || [], index - 1)
          ? options.assessmentConfidences[index - 1] : 96,
        processedDurationSeconds: options.itemDurations?.[index - 1] ?? 10,
        locale: options.assessmentLocale || 'en-GB',
        metrics: options.assessmentMetrics?.[index - 1] || {},
        words: options.assessmentWords?.[index - 1],
      });
      assessmentKeys.push(key);
    }
  } else if (taskType === 4) {
    const taskRef = options.fullSection
      ? session.assignments.find((item) => Number(item.task_type) === taskType)?.task_id
      : session.task_id;
    const task = catalog.tasks.find((item) => item.id === taskRef);
    const key = '83000000-0000-4000-8000-000000000001';
    await finalizeAssessment(repository, owner, {
      key,
      transcriptOnly: options.transcriptOnly === true,
      id: '84000000-0000-4000-8000-000000000001',
      transcript: options.transcript || 'People is learning in both pictures. The monologue continues with enough phrases.',
      contextId: `task4:${session.id}:${task.id}@${task.revision}`,
      processedDurationSeconds: 30,
      words: [{
        text: 'People', errorType: 'mispronunciation', accuracyScore: 70,
        offsetSeconds: 1.25, durationSeconds: 0.4,
      }],
    });
    assessmentKeys.push(key);
  }
  const providerCalls = [];
  let budgetBlocked = Boolean(options.budgetBlocked);
  let rateBlocked = Boolean(options.rateBlocked);
  const providerReplies = Array.isArray(options.providerReplies) ? [...options.providerReplies] : null;
  const providers = Array.from({ length: options.providerCount || 1 }, (_, index) => ({
    name: index === 0 ? 'grok' : `fallback-${index}`,
    model: index === 0 ? 'fake-xai-model' : `fake-fallback-model-${index}`,
  }));
  let providersConfigured = options.providersConfigured !== false;
  let accessSubscriptionActive = true;
  let accessVoiceConsent = true;
  const providerClient = {
    limitsFor: () => ({ requestsPerHour: 20 }),
    aiProviders: () => (providersConfigured ? providers : []),
    askWithFallback: async () => { throw new Error('unused'); },
    async askProvider(provider, system, user, operation, requestOptions) {
      providerCalls.push({ provider: provider.name, system, user, operation, options: requestOptions });
      const reply = providerReplies?.length ? providerReplies.shift() : options.providerReply;
      const configuredReply = typeof reply === 'function' ? reply({ system, user, operation }) : reply;
      if (configuredReply instanceof Error) throw configuredReply;
      return {
        text: configuredReply ?? JSON.stringify(semantic),
        promptTokens: 100,
        completionTokens: 50,
      };
    },
    async parseWithOneRepair({ provider, text, parse, system, user, operation, responseFormat }) {
      try { return { value: parse(text), repair: null }; }
      catch (error) {
        if (!options.productionRepair) throw error;
        const repaired = await providerClient.askProvider(
          provider, system, user, operation, { responseFormat },
        );
        return { value: parse(repaired.text), repair: { provider, usage: repaired, reason: error.code } };
      }
    },
  };
  const routeRepository = Object.create(repository);
  if (options.repositoryFailure) {
    const method = options.repositoryFailure;
    let failed = false;
    routeRepository[method] = async (...args) => {
      if (!failed) {
        failed = true;
        throw Object.assign(new Error('Synthetic repository interruption'), { code: 'STORAGE_UNAVAILABLE' });
      }
      return repository[method](...args);
    };
  }
  if (options.beforeSpeakingClaim) {
    routeRepository.claimSpeakingEvaluation = async (...args) => {
      await options.beforeSpeakingClaim({ repository, owner, args });
      return repository.claimSpeakingEvaluation(...args);
    };
  }
  if (options.failSuccessfulFinish) {
    routeRepository.finishSpeakingAttempt = async (attemptId, outcome, context) => {
      if (['completed', 'needs_retry'].includes(outcome?.status)) {
        throw Object.assign(new Error('speaking persistence unavailable'), { code: 'STORAGE_UNAVAILABLE' });
      }
      return repository.finishSpeakingAttempt(attemptId, outcome, context);
    };
  }
  const app = express();
  app.use(express.json());
  const createEvaluationRouter = (speakingTextEstimatesEnabled) => createAiRoutes({
    speakingTextEstimatesEnabled,
    authentication: {
      auth(req, res, next) {
        const username = req.get('x-test-user');
        if (!username) return res.status(401).json({ error: { code: 'UNAUTHORIZED' } });
        req.user = username;
        return next();
      },
    },
    access: {
      privacyPolicyVersion: TEST_PRIVACY_POLICY_VERSION,
      createOperationLimiter: () => (_req, res, next) => (
        rateBlocked
          ? res.status(429).json({ error: { code: 'RATE_LIMITED' } })
          : next()
      ),
      requireAiBudget: (_req, res, next) => (
        budgetBlocked
          ? res.status(503).json({ error: { code: 'AI_BUDGET_EXHAUSTED' } })
          : next()
      ),
      requireActiveSubscription: (_req, res, next) => (
        accessSubscriptionActive
          ? next() : res.status(403).json({ error: { code: 'SUBSCRIPTION_REQUIRED' } })
      ),
      requirePrivacyConsent: () => (_req, res, next) => (
        accessVoiceConsent
          ? next() : res.status(403).json({ error: { code: 'PRIVACY_CONSENT_REQUIRED' } })
      ),
      hasAiBudget: async () => true,
    },
    db: routeRepository,
    providerClient,
  }).router;
  const evaluationRouters = [createEvaluationRouter(false), createEvaluationRouter(true)];
  let textEstimatesEnabled = options.textEstimatesEnabled === true;
  app.use((req, res, next) => evaluationRouters[Number(textEstimatesEnabled)](req, res, next));
  app.use((error, _req, res, _next) => res.status(
    ['SUBSCRIPTION_REQUIRED', 'PRIVACY_CONSENT_REQUIRED'].includes(error?.code) ? 403 : 500,
  ).json({ error: { code: error?.code || 'INTERNAL_ERROR' } }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = async (username, body, { feedbackContract = 'transcript-v1' } = {}) => {
    const response = await fetch(`${baseUrl}/api/v1/ai/evaluate-speaking`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': username, connection: 'close',
        ...(feedbackContract == null ? {} : { 'X-EasyBoost-Speaking-Feedback': feedbackContract }) },
      body: JSON.stringify(body),
      ...(options.repositoryFailure ? { signal: AbortSignal.timeout(2_000) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    await run({
      owner, other, session, request, providerCalls, repository, assessmentKeys, baseUrl,
      dataFile: path.join(directory, 'data.json'),
      setBudgetBlocked(value) { budgetBlocked = Boolean(value); },
      setRateBlocked(value) { rateBlocked = Boolean(value); },
      setProvidersConfigured(value) { providersConfigured = Boolean(value); },
      setAccessSubscriptionActive(value) { accessSubscriptionActive = Boolean(value); },
      setAccessVoiceConsent(value) { accessVoiceConsent = Boolean(value); },
      setTextEstimatesEnabled(value) { textEstimatesEnabled = Boolean(value); },
    });
  } finally {
    server.closeAllConnections();
    server.close();
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('submitted full Speaking task is evaluated only from its pinned owner-bound assessment evidence', async () => {
  await withEvaluationServer(async ({ owner, other, session, request, repository, assessmentKeys, providerCalls }) => {
    const body = {
      taskType: 2,
      sessionMode: 'full_section',
      sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    };
    assert.equal((await request(other, body)).status, 404);
    const response = await request(owner, body);
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'scored');
    assert.equal(response.body.review.max, 4);
    assert.equal(providerCalls.length, 1);
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.equal(stored.source_session_id, session.id);
    assert.equal(stored.source_task_ref, session.assignments[1].task_id);
    assert.equal(stored.assistance_used, false);
  }, { taskType: 2, fullSection: true });
});

test('EGE speaking recovery requires explicit paid-repeat acknowledgement before a second provider call', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const body = {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    };
    const uncertain = await request(owner, body);
    assert.equal(uncertain.status, 503);
    assert.equal(providerCalls.length, 1);

    const blocked = await request(owner, body);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'SPEAKING_PROVIDER_REPEAT_ACKNOWLEDGEMENT_REQUIRED');
    assert.equal(providerCalls.length, 1, 'ordinary retry never repeats an ambiguous paid EGE call');

    const acknowledged = await request(owner, {
      ...body, acknowledgePossibleProviderRepeat: true,
    });
    assert.equal(acknowledged.status, 200);
    assert.deepEqual({
      mode: acknowledged.body.assessment.mode,
      scoreKind: acknowledged.body.assessment.scoreKind,
      methodicallyValidated: acknowledged.body.assessment.methodicallyValidated,
      warning: acknowledged.body.assessment.warning,
    }, { ...AUTOMATIC_ASSESSMENT_PUBLIC_CONTRACT, methodicallyValidated: false });
    assert.equal(providerCalls.length, 2);
  }, {
    taskType: 2, fullSection: true, egeMock: true,
    providerReplies: [new Error('provider transport uncertain'), JSON.stringify(semanticTask2())],
  });
});

test('EGE semantic provider claim rechecks current voice consent inside the owner mutation', async () => {
  let revoked = false;
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const response = await request(owner, {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'PRIVACY_CONSENT_REQUIRED');
    assert.equal(providerCalls.length, 0, 'revocation after middleware still prevents a paid call');
  }, {
    taskType: 2, fullSection: true, egeMock: true,
    async beforeSpeakingClaim({ repository, owner }) {
      if (revoked) return;
      revoked = true;
      await repository.setPrivacyConsent(owner, {
        text_processing: false, voice_processing: false,
        policy_version: TEST_PRIVACY_POLICY_VERSION,
      });
    },
  });
});

test('a frozen EGE semantic result replays after access revocation without another provider call', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
    setAccessSubscriptionActive, setAccessVoiceConsent,
  }) => {
    const body = {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    };
    const completed = await request(owner, body);
    assert.equal(completed.status, 200);
    assert.equal(providerCalls.length, 1);
    await repository.setPrivacyConsent(owner, {
      text_processing: false, voice_processing: false,
      policy_version: TEST_PRIVACY_POLICY_VERSION,
    });
    setAccessSubscriptionActive(false);
    setAccessVoiceConsent(false);

    const replay = await request(owner, body);
    assert.equal(replay.status, 200,
      'route access middleware cannot strand an exact already-paid result replay');
    assert.equal(replay.body.attemptId, completed.body.attemptId);
    assert.deepEqual(replay.body.review, completed.body.review);
    assert.equal(providerCalls.length, 1);
  }, { taskType: 2, fullSection: true, egeMock: true });
});

test('invalid EGE provider output is recoverable only after explicit paid-repeat acknowledgement', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
  }) => {
    const body = {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    };
    const invalid = await request(owner, body);
    assert.equal(invalid.status, 502);
    assert.equal(invalid.body.error.code, 'AI_RESPONSE_INVALID');
    const failedAttempt = (await repository.exportUserData(owner)).speaking_attempts[0];
    assert.equal(providerCalls.length, 1);

    const blocked = await request(owner, body);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'SPEAKING_PROVIDER_REPEAT_ACKNOWLEDGEMENT_REQUIRED');
    assert.equal(providerCalls.length, 1);

    const recovered = await request(owner, {
      ...body, acknowledgePossibleProviderRepeat: true,
    });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.attemptId, Number(failedAttempt.id));
    assert.equal(providerCalls.length, 2);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 1);
  }, {
    taskType: 2, fullSection: true, egeMock: true,
    providerReplies: ['not valid json', JSON.stringify(semanticTask2())],
  });
});

test('invalid EGE output never triggers an automatic paid JSON repair', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const invalid = await request(owner, {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(invalid.status, 502);
    assert.equal(invalid.body.error.code, 'AI_RESPONSE_INVALID');
    assert.equal(providerCalls.length, 1,
      'malformed EGE output freezes the claim before any same-provider repair call');
  }, {
    taskType: 2, fullSection: true, egeMock: true, productionRepair: true,
    providerReplies: ['not valid json', JSON.stringify(semanticTask2())],
  });
});

test('successful EGE provider response with ambiguous persistence never calls a fallback provider', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const response = await request(owner, {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.error.code, 'SPEAKING_EVALUATION_SETTLEMENT_UNKNOWN');
    assert.deepEqual(providerCalls.map((call) => call.provider), ['grok']);
  }, {
    taskType: 2, fullSection: true, egeMock: true,
    providerCount: 2, failSuccessfulFinish: true,
  });
});

test('EGE speaking retries an unconfigured claim without a paid-repeat acknowledgement', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, setProvidersConfigured,
  }) => {
    const body = {
      taskType: 2, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    };
    const unconfigured = await request(owner, body);
    assert.equal(unconfigured.status, 503);
    assert.equal(unconfigured.body.error.code, 'AI_NOT_CONFIGURED');
    assert.equal(providerCalls.length, 0);

    setProvidersConfigured(true);
    const recovered = await request(owner, body);
    assert.equal(recovered.status, 200);
    assert.equal(providerCalls.length, 1);
  }, {
    taskType: 2, fullSection: true, egeMock: true, providersConfigured: false,
  });
});

test('missing provider scoring facts fail closed before public learning mastery', async () => {
  const nullableWords = Array.from({ length: 4 }, () => [{
    text: 'weather', errorType: 'mispronunciation', accuracyScore: null,
    phonemes: [{ ipa: 'w', accuracyScore: null }],
  }]);
  await withEvaluationServer(async ({ owner, session, request, repository, assessmentKeys }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'acoustic_evidence_uncertain');
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.deepEqual({
      completenessScore: stored.review.acousticFacts.completenessScore,
      fluencyScore: stored.review.acousticFacts.fluencyScore,
      wordAccuracyScore: stored.review.acousticFacts.wordAccuracyScore,
      phonemeAccuracyScore: stored.review.acousticFacts.phonemeAccuracyScore,
    }, {
      completenessScore: null,
      fluencyScore: null,
      wordAccuracyScore: null,
      phonemeAccuracyScore: null,
    });
    const learning = buildSpeakingLearningAttempt(stored);
    assert.equal(learning.status, 'needs_retry');
    assert.equal(learning.masteryEligible, false);
    assert.equal(learning.signal.fluencyScore, null);
  }, {
    taskType: 2,
    budgetBlocked: true,
    rateBlocked: true,
    assessmentMetrics: Array.from({ length: 4 }, () => ({
      accuracyScore: null, fluencyScore: null, completenessScore: null,
    })),
    assessmentWords: nullableWords,
  });
});

test('Azure pause and monotone annotations survive evaluation without becoming pronunciation errors', async () => {
  await withEvaluationServer(async ({ owner, session, request, repository, assessmentKeys }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'scored');
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.deepEqual(stored.review.acousticFacts.wordEvents.map((event) => event.type), [
      'unexpected_break', 'missing_break', 'monotone',
    ]);
    const learning = buildSpeakingLearningAttempt(stored);
    assert.equal(learning.masteryEligible, true);
    assert.deepEqual(learning.wordIssues, []);
    assert.equal(learning.signal.pauseAnalysis.available, true);
    assert.equal(learning.signal.pauseAnalysis.totalCount, 2);
  }, {
    taskType: 2,
    assessmentLocale: 'en-US',
    assessmentWords: [
      [{ text: 'weather', errorType: 'unexpected_break', accuracyScore: 93,
        offsetSeconds: 1.2, durationSeconds: 0.8, phonemes: [] }],
      [{ text: 'today', errorType: 'missing_break', accuracyScore: 93,
        offsetSeconds: 2.4, durationSeconds: 0.3, phonemes: [] }],
      [{ text: 'open', errorType: 'none', accuracyScore: 93,
        offsetSeconds: 1, durationSeconds: 0.4, phonemes: [] }],
      [{ text: 'equipment', errorType: 'monotone', accuracyScore: 93,
        offsetSeconds: 1, durationSeconds: 0.4, phonemes: [] }],
    ],
  });
});

test('targeted evaluation persists only the exact bounded Azure target measurement', async () => {
  const target = {
    sourceAttemptId: 77,
    reportRevision: 'attempt.77.1786093200000',
    accentLocale: 'en-GB',
    skillId: 'ege.speaking.pronunciation_words',
    label: 'Произношение слова «cost»',
    contentRef: 'server:speaking:task:2:skill:ege.speaking.pronunciation_words:focus:word.77.0:new:v1',
    focus: { kind: 'word', value: 'cost', anchorWord: 'cost', ref: 'word.77.0' },
  };
  await withEvaluationServer(async ({ owner, session, request, repository, assessmentKeys }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.deepEqual(stored.targeted_practice, target);
    assert.deepEqual(stored.review.acousticFacts.targetMeasurement, {
      focusRef: 'word.77.0', kind: 'word', value: 'cost', anchorWord: 'cost',
      anchorObserved: true, score: 74,
    });
    const exported = await repository.exportUserData(owner);
    assert.deepEqual(exported.speaking_attempts[0].review.acousticFacts.targetMeasurement,
      stored.review.acousticFacts.targetMeasurement);
    assert.equal(JSON.stringify(stored.review.acousticFacts.targetMeasurement).includes('trusted'), false,
      'the target measurement must not retain unrelated recognized words');
  }, {
    targetedPractice: target,
    assessmentWords: [
      [{ text: 'cost', errorType: 'none', accuracyScore: 74, phonemes: [] }],
      [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
      [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
      [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
    ],
  });
});

test('target measurement treats scripted omissions and invalid raw scores as inconclusive', async () => {
  const target = {
    sourceAttemptId: 77,
    reportRevision: 'attempt.77.1786093200000',
    accentLocale: 'en-GB',
    skillId: 'ege.speaking.pronunciation_words',
    label: 'Произношение слова «cost»',
    contentRef: 'server:speaking:task:2:skill:ege.speaking.pronunciation_words:focus:word.77.0:new:v1',
    focus: { kind: 'word', value: 'cost', anchorWord: 'cost', ref: 'word.77.0' },
  };
  const scenarios = [
    {
      words: [{ text: 'cost', errorType: 'omission', accuracyScore: 95, phonemes: [] }],
      expected: { anchorObserved: false, score: null },
    },
    {
      words: [
        { text: 'cost', errorType: 'none', accuracyScore: null, phonemes: [] },
        { text: 'cost', errorType: 'none', accuracyScore: 101, phonemes: [] },
      ],
      expected: null,
    },
  ];
  for (const scenario of scenarios) {
    await withEvaluationServer(async ({ owner, session, request, repository, assessmentKeys }) => {
      const response = await request(owner, {
        taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
      });
      assert.equal(response.status, 200);
      const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
      assert.deepEqual(stored.review.acousticFacts.targetMeasurement, scenario.expected === null
        ? undefined : {
          focusRef: target.focus.ref,
          kind: target.focus.kind,
          value: target.focus.value,
          anchorWord: target.focus.anchorWord,
          ...scenario.expected,
        });
      const learning = buildSpeakingLearningAttempt(stored);
      assert.equal(learning.targetOutcome.status, 'inconclusive');
      assert.equal(learning.targetOutcome.score, null);
    }, {
      targetedPractice: target,
      assessmentWords: [
        scenario.words,
        [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
        [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
        [{ text: 'trusted', errorType: 'none', accuracyScore: 99, phonemes: [] }],
      ],
    });
  }
});

test('speaking evaluation resolves the owner-bound session and deterministically scores model facts', async () => {
  await withEvaluationServer(async ({
    owner, session, request, providerCalls, repository, assessmentKeys,
    setBudgetBlocked, setRateBlocked,
  }) => {
    const transcript = 'How much does it cost? Where is it? When is it open? What equipment is available?';
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.got, 4);
    assert.equal(response.body.review.max, 4);
    assert.equal(response.body.review.scoringVersion, 'speaking-fipi-combiner-v2');
    assert.equal(response.body.assessment.mode, 'automatic_training');
    assert.equal(response.body.assessment.methodicallyValidated, false);
    assert.equal('semanticFacts' in response.body.review, false);
    assert.equal('acousticFacts' in response.body.review, false);
    assert.equal(providerCalls.length, 1);
    assert.equal(providerCalls[0].operation, 'evaluate_speaking');
    assert.equal(providerCalls[0].options.responseFormat.type, 'json_schema');
    const sent = JSON.parse(providerCalls[0].user);
    assert.equal(sent.trustedServerAssignment.points.length, 4);
    assert.equal(sent.untrustedStudentTranscript, transcript.replaceAll('? ', '?\n'));

    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.equal(stored.assignment_fingerprint.length, 64);
    assert.equal(stored.review.got, 4);
    assert.equal(stored.review.semanticFacts.items.length, 4);
    assert.equal(stored.review.acousticFacts.available, true);
    assert.deepEqual(stored.review.acousticFacts.itemDurations.map((item) => item.itemIndex), [1, 2, 3, 4]);
    assert.deepEqual(stored.review.acousticFacts.itemDurations.map((item) => item.durationSeconds), [10, 10, 10, 10]);
    assert.equal(stored.review.acousticFacts.wordAccuracyScore, 94);
    assert.equal(stored.review.acousticFacts.phonemeAccuracyScore, 90);
    assert.equal(stored.review.acousticFacts.fluencyScore, 86);
    assert.equal(stored.review.scoringVersion, 'speaking-fipi-combiner-v2');

    setBudgetBlocked(true);
    setRateBlocked(true);
    const replay = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.attemptId, response.body.attemptId);
    assert.deepEqual(replay.body.review, response.body.review);
    assert.equal(providerCalls.length, 1, 'an identical evaluation replays without another paid call');
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 1);
  });
});

test('client assignment injection and another owner session are rejected before provider call', async () => {
  await withEvaluationServer(async ({ owner, other, session, request, providerCalls, assessmentKeys }) => {
    const injected = await request(owner, {
      taskType: 2,
      sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
      assignment: { ad: 'forged', points: ['a', 'b', 'c', 'd'] },
    });
    assert.equal(injected.status, 400);

    const isolated = await request(other, {
      taskType: 2,
      sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(isolated.status, 404);
    assert.equal(providerCalls.length, 0);
  });
});

test('low semantic confidence returns needs_retry, never a false zero', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys }) => {
    const response = await request(owner, {
      taskType: 2,
      sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.got, null);
    assert.equal(response.body.review.max, 4);
    assert.doesNotMatch(response.body.review.verdict, /четыре прямых вопроса/iu);
    assert.deepEqual(response.body.review.good, []);
    assert.deepEqual(response.body.review.fix, []);
    assert.equal('voiceTutor' in response.body, false);
  }, { semantic: semanticTask2({ confidence: 0.2 }) });
});

test('unusable acoustic evidence returns retry before any xAI call', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'acoustic_evidence_uncertain');
    assert.equal(providerCalls.length, 0, 'deterministically unusable audio must not spend xAI tokens');
  }, { acousticAcceptable: false, budgetBlocked: true, rateBlocked: true });
});

test('missing recognition confidence stays unavailable through stored retry evidence', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
  }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'acoustic_evidence_uncertain');
    assert.equal(response.body.review.confidence, null);
    assert.equal(providerCalls.length, 0);
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.equal(stored.review.acousticFacts.recognitionConfidence, null);
    assert.equal(stored.review.acousticFacts.fluencyScore, null);
  }, { assessmentConfidences: [null, 96, 96, 96], budgetBlocked: true, rateBlocked: true });
});

test('word timing beyond the trusted processed WAV duration fails closed before FIPI', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls, repository }) => {
    const response = await request(owner, {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'acoustic_evidence_uncertain');
    assert.equal(providerCalls.length, 0);
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.equal(stored.review.acousticFacts.signalQuality, 'poor');
    assert.equal(stored.review.acousticFacts.fluencyScore, null);
    assert.equal(stored.review.acousticFacts.wordAccuracyScore, null);
    assert.equal(stored.review.acousticFacts.wordEvents[0].offsetSeconds, null);
    assert.equal(stored.review.acousticFacts.wordEvents[0].durationSeconds, null);
    assert.equal(buildSpeakingLearningAttempt(stored).masteryEligible, false);
  }, {
    taskType: 2, budgetBlocked: true, rateBlocked: true,
    assessmentWords: [
      [{ text: 'weather', errorType: 'mispronunciation', accuracyScore: 70,
        offsetSeconds: 9.9, durationSeconds: 0.2, phonemes: [] }],
      undefined, undefined, undefined,
    ],
  });
});

test('budget and rate rejection do not create a pending speaking claim', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
    setBudgetBlocked, setRateBlocked,
  }) => {
    const body = {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    };
    const budgetRejected = await request(owner, body);
    assert.equal(budgetRejected.status, 503);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 0);
    setBudgetBlocked(false);
    setRateBlocked(true);
    const rateRejected = await request(owner, body);
    assert.equal(rateRejected.status, 429);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 0);
    setRateBlocked(false);
    const accepted = await request(owner, body);
    assert.equal(accepted.status, 200);
    assert.equal(providerCalls.length, 1);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 1);
  }, { budgetBlocked: true });
});

test('task 3 rejects one truncated answer before xAI even when aggregate audio is long enough', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const response = await request(owner, {
      taskType: 3, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'acoustic_recording_too_short');
    assert.equal(providerCalls.length, 0);
  }, {
    taskType: 3,
    itemDurations: [1, 3, 3, 3, 3],
    budgetBlocked: true,
    rateBlocked: true,
  });
});

test('task 4 rejects a score event claimed by both semantic and Azure evidence owners', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls, repository }) => {
    const response = await request(owner, {
      taskType: 4,
      sessionId: session.id,
      pronunciationAssessmentKey: assessmentKeys[0],
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.review.status, 'needs_retry');
    assert.equal(response.body.review.needsRetryReason, 'scoring_event_ownership_conflict');
    assert.equal('voiceTutor' in response.body, false);
    assert.equal(providerCalls.length, 1);
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.deepEqual(
      {
        start: stored.review.acousticFacts.wordEvents[0].start,
        end: stored.review.acousticFacts.wordEvents[0].end,
        offsetSeconds: stored.review.acousticFacts.wordEvents[0].offsetSeconds,
        durationSeconds: stored.review.acousticFacts.wordEvents[0].durationSeconds,
      },
      { start: 0, end: 6, offsetSeconds: 1.25, durationSeconds: 0.4 },
    );
  }, { taskType: 4 });
});

test('failed speaking evaluation preserves provider provenance and replays without another call', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
  }) => {
    const body = {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    };
    const failed = await request(owner, body);
    assert.equal(failed.status, 502);
    assert.equal(failed.body.error.code, 'AI_RESPONSE_INVALID');
    const attempts = (await repository.exportUserData(owner)).speaking_attempts;
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].status, 'failed');
    assert.equal(attempts[0].provider, 'grok');
    assert.equal(attempts[0].model, 'fake-xai-model');
    assert.equal(attempts[0].prompt_version, 'speaking-semantic-v4');

    const replay = await request(owner, body);
    assert.equal(replay.status, 502);
    assert.equal(replay.body.error.code, 'AI_RESPONSE_INVALID');
    assert.equal(providerCalls.length, 1);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 1);
  }, { providerReply: 'not valid json' });
});

test('a transient xAI failure resumes the same attempt without another Azure assessment', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
  }) => {
    const body = {
      taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys,
    };
    const unavailable = await request(owner, body);
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.body.error.code, 'AI_PROVIDER_UNAVAILABLE');
    const failedAttempt = (await repository.exportUserData(owner)).speaking_attempts[0];
    assert.equal(failedAttempt.status, 'failed');

    const resumed = await request(owner, body);
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.review.status, 'scored');
    assert.equal(resumed.body.attemptId, Number(failedAttempt.id));
    assert.equal(providerCalls.length, 2);
    assert.equal((await repository.exportUserData(owner)).speaking_attempts.length, 1);
  }, {
    providerReplies: [new Error('temporary provider outage'), JSON.stringify(semanticTask2())],
  });
});

test('task 1 combines the exact owner-bound Azure assessment and rejects a mismatched context before xAI', async () => {
  await withEvaluationServer(async ({ owner, session, request, providerCalls, repository }) => {
    const task = SPEAKING_TASK1_CATALOG.tasks.find((item) => item.id === session.task_id);
    const assessmentKey = '71111111-1111-4111-8111-111111111111';
    const assessmentId = '72222222-2222-4222-8222-222222222222';
    const contextId = `task1:${session.id}:${task.id}@${task.revision}`;
    await repository.reserveSpeakingAssessment(owner, {
      id: assessmentId,
      idempotencyKey: assessmentKey,
      requestHash: 'a'.repeat(64),
      reservedSeconds: 60,
      locale: 'en-GB',
      contextId,
      now: new Date('2026-08-06T10:05:00.000Z'),
    });
    await repository.dispatchSpeakingAssessment(owner, assessmentKey, { now: new Date('2026-08-06T10:05:01.000Z') });
    await repository.startSpeakingAssessment(owner, assessmentKey, { now: new Date('2026-08-06T10:05:02.000Z') });
    await repository.finalizeSpeakingAssessment(owner, assessmentKey, {
      billableSeconds: 58,
      now: new Date('2026-08-06T10:06:00.000Z'),
      result: {
        assessment: {
          status: 'success', isFinal: true, available: true, transcript: task.text, confidence: 94,
          processedDurationSeconds: 58, locale: 'en-GB', mode: 'scripted',
          pauseAnalysisAvailable: false,
          overallScore: 84, accuracyScore: 88, completenessScore: 96, fluencyScore: 82,
          words: [{
            text: task.text.match(/[A-Za-z]+/u)[0], errorType: 'mispronunciation', accuracyScore: 70,
            offsetSeconds: 1.25, durationSeconds: 0.4,
          }],
          quality: { acceptable: true, warnings: [] },
        },
        billing: { assessmentId, reservedSeconds: 60, billableSeconds: 58, conservative: false },
      },
    });

    const scored = await request(owner, {
      taskType: 1,
      sessionId: session.id,
      pronunciationAssessmentKey: assessmentKey,
    });
    assert.equal(scored.status, 200);
    assert.equal(scored.body.review.got, 1);
    assert.equal(scored.body.review.max, 1);
    assert.equal('semanticFacts' in scored.body.review, false);
    assert.equal('acousticFacts' in scored.body.review, false);
    assert.equal(providerCalls.length, 1);
    assert.equal(JSON.parse(providerCalls[0].user).untrustedStudentTranscript, task.text);
    const storedScored = await repository.getSpeakingAttempt(owner, scored.body.attemptId);
    assert.deepEqual(
      Object.keys(storedScored.review.semanticFacts).sort(),
      ['confidence', 'evidence', 'issues', 'verdict'],
    );
    assert.equal(storedScored.review.acousticFacts.available, true);
    assert.deepEqual(storedScored.review.acousticFacts.itemDurations, []);
    assert.equal(storedScored.review.acousticFacts.wordEvents[0].owner, 'azure_pronunciation');
    assert.ok(storedScored.review.acousticFacts.wordEvents[0].start >= 0);
    assert.ok(storedScored.review.acousticFacts.wordEvents[0].end
      > storedScored.review.acousticFacts.wordEvents[0].start);

    const mismatchedKey = '73333333-3333-4333-8333-333333333333';
    await repository.reserveSpeakingAssessment(owner, {
      id: '74444444-4444-4444-8444-444444444444',
      idempotencyKey: mismatchedKey,
      requestHash: 'b'.repeat(64),
      reservedSeconds: 10,
      locale: 'en-GB',
      contextId: 'task1:another-session:another-task@1',
      now: new Date('2026-08-06T10:07:00.000Z'),
    });
    const rejected = await request(owner, {
      taskType: 1,
      sessionId: session.id,
      pronunciationAssessmentKey: mismatchedKey,
    });
    assert.equal(rejected.status, 409);
    assert.equal(providerCalls.length, 1, 'mismatched evidence is rejected before another xAI call');

    const partialKey = '75555555-5555-4555-8555-555555555555';
    const partialId = '76666666-6666-4666-8666-666666666666';
    await repository.reserveSpeakingAssessment(owner, {
      id: partialId,
      idempotencyKey: partialKey,
      requestHash: 'c'.repeat(64),
      reservedSeconds: 30,
      locale: 'en-GB',
      contextId,
      now: new Date('2026-08-06T10:08:00.000Z'),
    });
    await repository.dispatchSpeakingAssessment(owner, partialKey, { now: new Date('2026-08-06T10:08:01.000Z') });
    await repository.startSpeakingAssessment(owner, partialKey, { now: new Date('2026-08-06T10:08:02.000Z') });
    await repository.finalizeSpeakingAssessment(owner, partialKey, {
      billableSeconds: 30,
      now: new Date('2026-08-06T10:08:30.000Z'),
      result: {
        assessment: {
          status: 'partial', isFinal: false, available: true, transcript: task.text, confidence: 94,
          processedDurationSeconds: 30,
          completenessScore: 96, fluencyScore: 82, words: [],
          quality: { acceptable: true, warnings: [] },
        },
        billing: { assessmentId: partialId, reservedSeconds: 30, billableSeconds: 30, conservative: false },
      },
    });
    const incomplete = await request(owner, {
      taskType: 1,
      sessionId: session.id,
      pronunciationAssessmentKey: partialKey,
    });
    assert.equal(incomplete.status, 409);
    assert.equal(incomplete.body.error.code, 'SPEAKING_ASSESSMENT_NOT_READY');
    assert.match(incomplete.body.error.message, /не готова|неполна/iu);
    assert.equal(providerCalls.length, 1, 'partial Azure evidence is rejected before another xAI call');
  }, { taskType: 1 });
});

test('OpenAPI exposes only server-owned speaking evaluation references and the automatic gate', async () => {
  const specification = await fs.readFile(new URL('../docs/openapi.yaml', import.meta.url), 'utf8');
  const start = specification.indexOf('  /api/v1/ai/evaluate-speaking:');
  const end = specification.indexOf('  /api/v1/ai/generate-speaking-sample:', start);
  const operation = specification.slice(start, end);
  assert.match(operation, /required: \[taskType, sessionId, pronunciationAssessmentKey\]/u);
  assert.match(operation, /required: \[taskType, sessionId, pronunciationAssessmentKeys\]/u);
  assert.doesNotMatch(operation, /contentRef/u);
  assert.doesNotMatch(operation, /required:[^\n]*assignment|assignment:\s*\{/u);
  assert.match(operation, /needs_retry with a null score and no Voice Tutor pointer/u);
  assert.match(operation, /provider:\s*\{ type: string, nullable: true \}/u);
  assert.match(operation, /409[^\n]*same evaluation is already in progress/u);
  assert.match(operation, /EGE mock result is experimental, approximate and not an expert conclusion/u);
  assert.match(operation, /503[^\n]*SPEAKING_EVALUATION_SETTLEMENT_UNKNOWN/u);
  assert.match(specification, /SpeakingAutomaticAssessment:[\s\S]*methodicallyValidated:[^\n]*enum: \[false\]/u);
});

test('AI operation inventory documents owner-bound pronunciation evidence, not the removed contentRef flow', async () => {
  const inventory = await fs.readFile(new URL('../docs/AI_OPERATIONS.md', import.meta.url), 'utf8');
  const speakingRow = inventory.split('\n').find((line) => line.includes('/api/v1/ai/evaluate-speaking')) || '';
  assert.match(speakingRow, /owner-bound session\/pronunciation assessment keys/u);
  assert.doesNotMatch(speakingRow, /content ref/iu);
});

for (const taskType of [2, 3, 4]) {
  test(`xAI task ${taskType} returns grounded text feedback without Azure scores and replays without another provider call`, async () => {
    const feedback = { verdict: 'Ответ разобран по тексту.', good: ['Тема ответа соблюдена.'], fix: [] };
    await withEvaluationServer(async ({ owner, other, session, request, repository, assessmentKeys, providerCalls, setBudgetBlocked, setRateBlocked }) => {
      const body = { taskType, sessionId: session.id,
        ...(taskType === 4 ? { pronunciationAssessmentKey: assessmentKeys[0] }
          : { pronunciationAssessmentKeys: assessmentKeys }) };
      for (const feedbackContract of [null, 'transcript-v0']) {
        const legacy = await request(owner, body, { feedbackContract });
        assert.equal(legacy.status, 428);
        assert.equal(legacy.body.error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
        assert.equal(providerCalls.length, 0, 'contract negotiation happens before a paid grade');
        assert.deepEqual(await repository.getSpeakingLearningAttempts(owner), []);
      }
      const result = await request(owner, body);
      assert.equal(result.status, 200);
      assert.equal(result.body.review.status, 'feedback_only');
      assert.equal(result.body.review.got, null);
      assert.equal(result.body.review.max, null);
      assert.deepEqual(result.body.review.criteria, []);
      assert.equal(result.body.review.pronunciationAssessed, false);
      assert.equal(result.body.assessment.allowNumericScore, false);
      assert.equal(result.body.voiceTutor, undefined);
      assert.equal(providerCalls.length, 1);
      assert.equal(providerCalls[0].operation, 'evaluate_speaking_transcript');
      assert.match(providerCalls[0].system, /no audio/u);
      assert.equal(JSON.parse(providerCalls[0].user).itemTranscripts.length, assessmentKeys.length);
      const stored = await repository.getSpeakingAttempt(owner, result.body.attemptId);
      assert.equal(stored.status, 'completed');
      assert.equal(stored.review.acousticFacts, undefined);
      const learning = buildSpeakingLearningAttempt(stored);
      assert.equal(learning.status, 'feedback_only');
      assert.equal(learning.masteryEligible, false);
      setBudgetBlocked(true);
      setRateBlocked(true);
      const replay = await request(owner, body);
      assert.deepEqual(replay.body, result.body);
      assert.equal(providerCalls.length, 1);
      const legacyReplay = await request(owner, body, { feedbackContract: null });
      assert.equal(legacyReplay.status, 428, 'old clients cannot turn a replayed null score into zero');
      assert.equal(legacyReplay.body.review, undefined);
      assert.equal(providerCalls.length, 1);
      assert.equal((await request(other, body)).status, 404);
      assert.equal(providerCalls.length, 1);
    }, { taskType, transcriptOnly: true, providerReply: JSON.stringify(feedback) });
  });
}

test('xAI reading feedback completes without paying for a language-model assessment or inventing phonetic errors', async () => {
  await withEvaluationServer(async ({ owner, session, repository, request, providerCalls }) => {
    const task = SPEAKING_TASK1_CATALOG.tasks.find((candidate) => candidate.id === session.task_id);
    const key = '85000000-0000-4000-8000-000000000001';
    await finalizeAssessment(repository, owner, {
      key, id: '85000000-0000-4000-8000-000000000002', transcriptOnly: true,
      mode: 'scripted', transcript: 'An automatic transcript of the recorded reading.',
      processedDurationSeconds: 30,
      contextId: `task1:${session.id}:${task.id}@${task.revision}`,
    });
    const body = { taskType: 1, sessionId: session.id, pronunciationAssessmentKey: key };
    const legacy = await request(owner, body, { feedbackContract: null });
    assert.equal(legacy.status, 428);
    assert.equal(legacy.body.review, undefined);
    assert.deepEqual(await repository.getSpeakingLearningAttempts(owner), []);
    const result = await request(owner, body);
    assert.equal(result.status, 200);
    assert.equal(result.body.review.status, 'feedback_only');
    assert.equal(result.body.review.got, null);
    assert.deepEqual(result.body.review.fix, []);
    assert.equal(result.body.voiceTutor, undefined);
    assert.equal(providerCalls.length, 0);
    assert.deepEqual((await request(owner, body)).body, result.body);
  }, { taskType: 1, budgetBlocked: true, providersConfigured: false });
});

async function recognizedRecordingScreen({ baseUrl, owner, session, taskType, assessmentKeys, authorization }) {
  const clientFile = relative => process.env.AISY_SPEAKING_TEST_CLIENT_DIRECTORY
    ? path.join(path.resolve(process.env.AISY_SPEAKING_TEST_CLIENT_DIRECTORY), relative)
    : new URL(`../public/${relative}`, import.meta.url);
  const requests = [];
  const box = { innerHTML: '' };
  const area = { innerHTML: '' };
  const recordings = assessmentKeys.map((key, index) => ({ key, positionNumber: index + 1,
    blob: new Blob(['retained local audio'], { type: 'audio/mp4' }) }));
  const window = {
    location: { origin: baseUrl, protocol: 'http:' },
    EasyBoostSync: { ownerBoundGeneration: () => 1 },
    fetch: async (url, options = {}) => {
      const response = await fetch(url, { ...options,
        headers: { ...options.headers, 'x-test-user': owner, connection: 'close',
          ...(authorization ? { authorization } : {}) } });
      requests.push({ url, options, status: response.status, responseBody: await response.clone().text() });
      return response;
    },
  };
  vm.runInNewContext(await fs.readFile(clientFile('api.js'), 'utf8'), { window });
  vm.runInNewContext((await fs.readFile(clientFile('modules/speaking.js'), 'utf8'))
    .replace(/^import[^;]+;\s*/u, ''), { window });
  const executableScreen = (await fs.readFile(clientFile('screens/speaking.js'), 'utf8'))
    .replace(/^import[\s\S]*?;\r?\n/gmu, '').replace(/export \{[\s\S]*?\};\s*$/u, '');
  const context = {
    window, Blob, console, clearInterval, recordings, session, taskType,
    document: { getElementById: id => id === 'sp_evalbox' ? box : id === 's9_area' ? area : null },
    SPEAKING_TASK1_CATALOG, SPEAKING_TASK2_CATALOG, SPEAKING_TASK3_CATALOG,
    speakingModule: window.EasyBoostSpeaking, registerRouteHook() {},
    apiGet: window.EasyBoostApi.get, apiPost: window.EasyBoostApi.post,
    apiPostBinary: window.EasyBoostApi.postBinary, apiMessage: window.EasyBoostApi.messageFor,
    apiIsAuthorityFailure: window.EasyBoostApi.isAuthorityFailure,
    currentUser: owner, SRV: true, TOKEN: 'test-session',
    ui: { escapeHtml: value => String(value), animate() {} }, wDeco: () => '',
    spSync() {}, save() {}, toast() {},
    S: { spkScores: [] }, completeAdaptiveServerAttempt: async () => null,
  };
  vm.runInNewContext(`${executableScreen}
    SP = { t: taskType, session, task1Completed: true, blob: recordings[0].blob,
      url: 'blob:local-recording', phase: taskType === 1 ? 'done' : 'task2_complete',
      pronunciationUploadCache: { taskType, sessionId: session.id, items: recordings.map(item => ({
        key: item.key, blob: item.blob, attempted: true,
        result: { key: item.key, transcript: 'Already recognized recording.' }
      })) } };
    if (taskType === 1) SP_TASK1_FLOW = {};
    if (taskType === 2) SP_TASK2_FLOW = { assessmentRecordings: () => recordings };
    SP_ASSESSMENT_STATUS = { assessmentMode: 'transcript_only' };
    window.underTest = { run: spEval, state: () => SP };
  `, context);
  const button = { dataset: {}, textContent: '', setAttribute() {}, removeAttribute() {} };
  return { run: () => window.underTest.run(button), state: window.underTest.state, box, requests,
    scores: context.S.spkScores, recordings };
}

for (const taskType of [1, 2]) {
  test(`phone task ${taskType} renders real HTTP transcript feedback after recognized audio, including a failed history refresh`, async () => {
    await withEvaluationServer(async ({ owner, session, repository, assessmentKeys, baseUrl, providerCalls }) => {
      if (taskType === 1) {
        const task = SPEAKING_TASK1_CATALOG.tasks.find(item => item.id === session.task_id);
        const key = '85000000-0000-4000-8000-000000000011';
        await finalizeAssessment(repository, owner, {
          key, id: '85000000-0000-4000-8000-000000000012', transcriptOnly: true,
          mode: 'scripted', transcript: 'An automatic transcript of the recorded reading.',
          processedDurationSeconds: 30, contextId: `task1:${session.id}:${task.id}@${task.revision}`,
        });
        assessmentKeys.push(key);
      }
      const screen = await recognizedRecordingScreen({ baseUrl, owner, session, taskType, assessmentKeys });
      assert.equal(await screen.run(), true, JSON.stringify({ error: screen.state().evaluationError, requests: screen.requests }));
      const grade = screen.requests.find(item => item.url.endsWith('/evaluate-speaking'));
      assert.equal(grade.status, 200);
      assert.equal(grade.options.headers['X-EasyBoost-Speaking-Feedback'], ESTIMATE_CLIENT);
      assert.equal(grade.options.headers['X-EasyBoost-Expected-Owner'], owner);
      assert.match(screen.box.innerHTML, /Разбор по расшифровке/u);
      assert.doesNotMatch(screen.box.innerHTML, /не удалось получить оценку|speaking-evaluation-score/u);
      assert.deepEqual(screen.scores, []);
      assert.equal(screen.state().blob, screen.recordings[0].blob);
      assert.equal(providerCalls.length, taskType === 1 ? 0 : 1);
      assert.equal(screen.requests.find(item => item.url.endsWith('/learning-report')).status, 404,
        'a secondary history request failure must not replace the successful review');
    }, { taskType, transcriptOnly: true,
      providerReply: JSON.stringify({ verdict: 'Ответ разобран по тексту.', good: ['Тема ответа соблюдена.'], fix: [] }) });
  });
}

async function withComposedSpeakingServer({ dataFile, owner, textEstimatesEnabled = false, providerReply }, run) {
  const serverDirectory = process.env.AISY_SPEAKING_TEST_SERVER_DIRECTORY
    ? path.resolve(process.env.AISY_SPEAKING_TEST_SERVER_DIRECTORY)
    : fileURLToPath(new URL('..', import.meta.url));
  assert.equal((await fs.stat(serverDirectory)).isDirectory(), true);
  await fs.access(path.join(serverDirectory, 'server.js'));
  const providerCalls = [];
  const providerServer = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const requestBody = JSON.parse(Buffer.concat(chunks).toString());
      providerCalls.push(requestBody);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      const reply = typeof providerReply === 'function' ? providerReply(requestBody) : providerReply;
      response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply || {
        verdict: 'Ответ разобран по тексту.', good: ['Тема ответа соблюдена.'], fix: [],
      }) } }], usage: { prompt_tokens: 100, completion_tokens: 50 } }));
    });
  });
  await new Promise(resolve => providerServer.listen(0, '127.0.0.1', resolve));
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const baseUrl = `http://127.0.0.1:${port}`;
  const secret = 'speaking-composition-test-secret-at-least-32-characters';
  const output = [];
  const child = spawn(process.execPath, [path.join(serverDirectory, 'server.js')], {
    cwd: serverDirectory,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP)$/iu.test(name))),
      EASYBOOST_DISABLE_DOTENV: 'true', NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      JWT_SECRET: secret, DATABASE_PROVIDER: 'file', DATA_FILE: dataFile,
      TELEGRAM_BOT_TOKEN: '', VK_ID_MODE: 'disabled', XAI_API_KEY: 'synthetic-local-provider-key',
      XAI_ENABLED: 'true', XAI_API_URL: `http://127.0.0.1:${providerServer.address().port}/xai`,
      XAI_MODEL: 'synthetic-transcript-feedback-model', GROQ_ENABLED: 'false', GROQ_API_KEY: '',
      SPEAKING_ASSESSMENT_MODE: 'xai_transcript',
      SPEAKING_TEXT_ESTIMATES_ENABLED: String(textEstimatesEnabled),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => output.push(String(chunk)));
  child.stderr.on('data', chunk => output.push(String(chunk)));
  try {
    const deadline = Date.now() + 15_000;
    let ready = false;
    while (Date.now() < deadline && child.exitCode === null) {
      try { ready = (await fetch(`${baseUrl}/health/ready`)).ok; } catch { /* Wait for localhost startup. */ }
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, output.join(''));
    await run({ baseUrl, authorization: `Bearer ${jwt.sign({ u: owner }, secret)}`, providerCalls, output });
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await exited;
    }
    providerServer.closeAllConnections();
    await new Promise(resolve => providerServer.close(resolve));
  }
}

for (const taskType of [1, 2]) {
  for (const repositoryFailure of ['getSpeakingEvaluationClaim', 'claimSpeakingEvaluation', 'finishSpeakingAttempt']) {
    test(`task ${taskType} contains ${repositoryFailure} rejection and keeps the HTTP server usable`, async () => {
      await withEvaluationServer(async ({ owner, session, repository, assessmentKeys, request }) => {
        if (taskType === 1) {
          const task = SPEAKING_TASK1_CATALOG.tasks.find(item => item.id === session.task_id);
          const key = '85000000-0000-4000-8000-000000000031';
          await finalizeAssessment(repository, owner, {
            key, id: '85000000-0000-4000-8000-000000000032', transcriptOnly: true,
            mode: 'scripted', transcript: 'An automatic transcript of the recorded reading.',
            processedDurationSeconds: 30, contextId: `task1:${session.id}:${task.id}@${task.revision}`,
          });
          assessmentKeys.push(key);
        }
        const failed = await request(owner, { taskType, sessionId: session.id,
          ...(taskType === 1 ? { pronunciationAssessmentKey: assessmentKeys[0] } : { pronunciationAssessmentKeys: assessmentKeys }) });
        assert.ok(failed.status >= 500 && failed.status <= 503, JSON.stringify(failed));
        assert.equal(typeof failed.body.error?.code, 'string');
        assert.equal(failed.body.review, undefined, 'never publish a result that failed to persist');
        const following = await request(owner, { taskType: 0 });
        assert.equal(following.status, 400, 'a later request still reaches the same HTTP service');
        assert.equal(following.body.error.code, 'VALIDATION_ERROR');
      }, { taskType, transcriptOnly: true, repositoryFailure,
        providerReply: JSON.stringify({ verdict: 'Ответ разобран по тексту.', good: [], fix: [] }) });
    });
  }
}

for (const taskType of [1, 2]) {
  test(`composed server task ${taskType} completes the phone feedback path and serves its saved history`, { timeout: 25_000 }, async () => {
    await withEvaluationServer(async ({ owner, session, repository, assessmentKeys, dataFile }) => {
      if (taskType === 1) {
        const task = SPEAKING_TASK1_CATALOG.tasks.find(item => item.id === session.task_id);
        const key = '85000000-0000-4000-8000-000000000021';
        await finalizeAssessment(repository, owner, {
          key, id: '85000000-0000-4000-8000-000000000022', transcriptOnly: true,
          mode: 'scripted', transcript: 'An automatic transcript of the recorded reading.',
          processedDurationSeconds: 30, contextId: `task1:${session.id}:${task.id}@${task.revision}`,
        });
        assessmentKeys.push(key);
      }
      await withComposedSpeakingServer({ dataFile, owner }, async ({ baseUrl, authorization, providerCalls, output }) => {
        const screen = await recognizedRecordingScreen({ baseUrl, owner, session, taskType, assessmentKeys, authorization });
        assert.equal(await screen.run(), true, JSON.stringify({ error: screen.state().evaluationError,
          requests: screen.requests.map(({ url, status, responseBody }) => ({ url, status, responseBody })), output }));
        assert.match(screen.box.innerHTML, /Разбор по расшифровке/u);
        assert.equal(screen.requests.find(item => item.url.endsWith('/evaluate-speaking')).status, 200);
        assert.equal(screen.requests.find(item => item.url.endsWith('/learning-report')).status, 200);
        assert.equal(providerCalls.length, taskType === 1 ? 0 : 1);
        assert.deepEqual(screen.scores, []);
        assert.equal(await screen.run(), true, 'the same recognized recording recovers the saved feedback');
        const grades = screen.requests.filter(item => item.url.endsWith('/evaluate-speaking'));
        assert.equal(grades.length, 2);
        const firstAttemptId = JSON.parse(grades[0].responseBody).attemptId;
        const replayAttemptId = JSON.parse(grades[1].responseBody).attemptId;
        assert.ok(Number.isSafeInteger(firstAttemptId) && firstAttemptId > 0, 'the server returned a persisted attempt ID');
        assert.equal(replayAttemptId, firstAttemptId);
        assert.equal(providerCalls.length, taskType === 1 ? 0 : 1, 'replay must not spend a second provider request');
        const assistance = await fetch(`${baseUrl}/api/v1/speaking/task-${taskType}/sessions/${session.id}/assistance`, {
          method: 'POST', headers: { authorization, 'Content-Type': 'application/json', connection: 'close' }, body: '{}',
        });
        assert.equal(assistance.status, 200, 'the composed server must also persist the supported help action');
        assert.deepEqual(await assistance.json(), { assistanceUsed: true });
      });
    }, { taskType, transcriptOnly: true });
  });
}

test('headerless Azure clients keep their scored evaluation and canonical replay', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls, setBudgetBlocked }) => {
    const body = { taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const result = await request(owner, body, { feedbackContract: null });
    assert.equal(result.status, 200);
    assert.equal(result.body.review.status, 'scored');
    assert.equal(typeof result.body.review.got, 'number');
    setBudgetBlocked(true);
    const replay = await request(owner, body, { feedbackContract: null });
    assert.deepEqual(replay.body, result.body);
    assert.equal(providerCalls.length, 1);
  }, { taskType: 2 });
});

test('full-session transcript evaluation rejects a legacy client before grading', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls }) => {
    const result = await request(owner, { taskType: 4, sessionMode: 'full_section', sessionId: session.id,
      pronunciationAssessmentKey: assessmentKeys[0] }, { feedbackContract: null });
    assert.equal(result.status, 428);
    assert.equal(result.body.error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
    assert.equal(providerCalls.length, 0);
  }, { taskType: 4, fullSection: true, transcriptOnly: true });
});

test('xAI feedback refuses model-generated numerical grades instead of showing or persisting them', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, repository }) => {
    const result = await request(owner, { taskType: 4, sessionId: session.id, pronunciationAssessmentKey: assessmentKeys[0] });
    assert.equal(result.status, 502);
    assert.equal(result.body.error.code, 'AI_RESPONSE_INVALID');
    const attempts = await repository.getSpeakingLearningAttempts(owner);
    assert.deepEqual(attempts, []);
  }, { taskType: 4, transcriptOnly: true, providerReply: JSON.stringify({
    verdict: 'Хорошо.', good: [], fix: [], got: 10, max: 10,
  }) });
});

test('enabling estimates replays a completed legacy transcript review with its original version and no new call', async () => {
  const feedback = { verdict: 'Ответ разобран по тексту.', good: [], fix: [] };
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
    setTextEstimatesEnabled, setBudgetBlocked, setRateBlocked,
  }) => {
    const body = { taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const completed = await request(owner, body);
    assert.equal(completed.status, 200);
    assert.equal(completed.body.promptVersion, 'speaking-transcript-feedback-v1');
    setTextEstimatesEnabled(true);
    setBudgetBlocked(true);
    setRateBlocked(true);
    const replay = await request(owner, body, { feedbackContract: 'text-estimate-v1' });
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.body, completed.body);
    const stored = await repository.getSpeakingAttempt(owner, replay.body.attemptId);
    assert.equal(stored.prompt_version, 'speaking-transcript-feedback-v1');
    assert.equal(providerCalls.length, 1);
    assert.equal(providerCalls[0].operation, 'evaluate_speaking_transcript');
  }, { taskType: 2, transcriptOnly: true, providerReply: JSON.stringify(feedback) });
});

test('enabling estimates preserves the legacy algorithm of a recoverable failed claim', async () => {
  const feedback = { verdict: 'Ответ разобран по тексту.', good: [], fix: [] };
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
    setTextEstimatesEnabled, setProvidersConfigured,
  }) => {
    const body = { taskType: 3, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const failed = await request(owner, body);
    assert.equal(failed.status, 503);
    assert.equal(failed.body.error.code, 'AI_NOT_CONFIGURED');
    assert.equal(providerCalls.length, 0);
    setTextEstimatesEnabled(true);
    setProvidersConfigured(true);
    const recovered = await request(owner, body, { feedbackContract: 'text-estimate-v1' });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.review.status, 'feedback_only');
    assert.equal(recovered.body.review.got, null);
    assert.equal(recovered.body.promptVersion, 'speaking-transcript-feedback-v1');
    assert.equal(providerCalls.length, 1);
    assert.equal(providerCalls[0].operation, 'evaluate_speaking_transcript');
    const stored = await repository.getSpeakingAttempt(owner, recovered.body.attemptId);
    assert.equal(stored.prompt_version, 'speaking-transcript-feedback-v1');
    assert.equal(stored.evaluation_claim_generation, 2);
    const replay = await request(owner, body, { feedbackContract: 'text-estimate-v1' });
    assert.deepEqual(replay.body, recovered.body);
    assert.equal(providerCalls.length, 1);
  }, { taskType: 3, transcriptOnly: true, providersConfigured: false, providerReply: JSON.stringify(feedback) });
});

for (const taskType of [2, 3, 4]) {
  test(`preliminary task ${taskType} requires the new client, stores a training estimate and replays after configuration rollback`, async () => {
    await withEvaluationServer(async ({
      owner, other, session, request, assessmentKeys, providerCalls, repository,
      setTextEstimatesEnabled, setBudgetBlocked, setRateBlocked,
    }) => {
      const body = { taskType, sessionId: session.id,
        ...(taskType === 4 ? { pronunciationAssessmentKey: assessmentKeys[0] }
          : { pronunciationAssessmentKeys: assessmentKeys }) };
      for (const feedbackContract of [null, 'transcript-v0', 'transcript-v1']) {
        const rejected = await request(owner, body, { feedbackContract });
        assert.equal(rejected.status, 428);
        assert.equal(rejected.body.error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
        assert.equal(providerCalls.length, 0, 'unsupported clients never dispatch a paid evaluation');
        assert.deepEqual(await repository.getSpeakingLearningAttempts(owner), []);
      }
      assert.equal((await request(other, body, { feedbackContract: ESTIMATE_CLIENT })).status, 404);
      const result = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const { review, assessment } = result.body;
      assert.equal(review.status, 'estimated');
      assert.equal(review.got, { 2: 4, 3: 5, 4: 10 }[taskType]);
      assert.equal(review.max, review.got);
      assert.equal(review.criteria.reduce((sum, item) => sum + item.score, 0), review.got);
      assert.equal(review.scoringVersion, ESTIMATE_VERSION);
      assert.equal(review.assessmentMode, 'transcript_only');
      assert.equal(review.pronunciationAssessed, false);
      assert.equal(review.methodicallyValidated, false);
      assert.equal(review.masteryEligible, false);
      assert.equal(result.body.promptVersion, ESTIMATE_VERSION);
      assert.equal(result.body.voiceTutor, undefined, 'training estimates do not become scored Voice Tutor sources');
      assert.equal(assessment.mode, 'transcript_only');
      assert.equal(assessment.scoreKind, 'approximate');
      assert.equal(assessment.scoreUse, 'training_only');
      assert.equal(assessment.allowNumericScore, true);
      assert.equal(assessment.methodicallyValidated, false);
      assert.equal(assessment.masteryEligible, false);
      assert.equal(assessment.pronunciationAssessed, false);
      assert.equal(assessment.scoringVersion, ESTIMATE_VERSION);
      assert.equal(assessment.warning, review.warning);
      assert.equal(providerCalls.length, 1);
      assert.equal(providerCalls[0].operation, 'evaluate_speaking_estimate');
      const stored = await repository.getSpeakingAttempt(owner, result.body.attemptId);
      assert.equal(stored.status, 'completed');
      assert.equal(stored.prompt_version, ESTIMATE_VERSION);
      assert.deepEqual(stored.review, review);

      setTextEstimatesEnabled(false);
      setBudgetBlocked(true);
      setRateBlocked(true);
      const replay = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
      assert.equal(replay.status, 200);
      assert.deepEqual(replay.body, result.body, 'switching the feature off preserves already-paid results');
      const incompatibleReplay = await request(owner, body, { feedbackContract: 'transcript-v1' });
      assert.equal(incompatibleReplay.status, 428);
      assert.equal(incompatibleReplay.body.review, undefined);
      assert.equal(providerCalls.length, 1);
    }, { taskType, transcriptOnly: true, textEstimatesEnabled: true, transcript: ESTIMATE_MONOLOGUE,
      providerReply: ({ user }) => JSON.stringify(estimateFactsForPrompt(user)) });
  });

  test(`composed server with JWT and explicit flag returns and replays preliminary task ${taskType}`, async () => {
    await withEvaluationServer(async ({ dataFile, owner, session, assessmentKeys }) => {
      await withComposedSpeakingServer({ dataFile, owner, textEstimatesEnabled: true,
        providerReply: (body) => estimateFactsForPrompt(body.messages.find(item => item.role === 'user').content),
      }, async ({ baseUrl, authorization, providerCalls }) => {
        const body = { taskType, sessionId: session.id,
          ...(taskType === 4 ? { pronunciationAssessmentKey: assessmentKeys[0] }
            : { pronunciationAssessmentKeys: assessmentKeys }) };
        const evaluate = async (client) => {
          const response = await fetch(`${baseUrl}/api/v1/ai/evaluate-speaking`, {
            method: 'POST', headers: { authorization, 'Content-Type': 'application/json',
              connection: 'close', 'X-EasyBoost-Speaking-Feedback': client },
            body: JSON.stringify(body),
          });
          return { status: response.status, body: await response.json() };
        };
        const legacy = await evaluate('transcript-v1');
        assert.equal(legacy.status, 428);
        assert.equal(providerCalls.length, 0);
        const completed = await evaluate(ESTIMATE_CLIENT);
        assert.equal(completed.status, 200, JSON.stringify(completed.body));
        assert.equal(completed.body.review.status, 'estimated');
        assert.equal(completed.body.review.max, { 2: 4, 3: 5, 4: 10 }[taskType]);
        assert.equal(completed.body.review.scoringVersion, ESTIMATE_VERSION);
        assert.equal(completed.body.assessment.scoreUse, 'training_only');
        assert.equal(completed.body.voiceTutor, undefined);
        assert.equal(providerCalls.length, 1, 'the registered operation reaches only the local fake provider');
        const replay = await evaluate(ESTIMATE_CLIENT);
        assert.equal(replay.status, 200);
        assert.deepEqual(replay.body, completed.body);
        assert.equal(providerCalls.length, 1);
        for (const [client, expectedStatus] of [['transcript-v1', 428], [ESTIMATE_CLIENT, 200]]) {
          const history = await fetch(`${baseUrl}/api/v1/speaking/learning-report`, {
            headers: { authorization, connection: 'close', 'X-EasyBoost-Speaking-Feedback': client },
          });
          assert.equal(history.status, expectedStatus, `saved estimate client=${client}`);
          const report = await history.json();
          if (expectedStatus === 428) assert.equal(report.error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
        }
        assert.equal(providerCalls.length, 1, 'reading stored history never re-evaluates the recording');
      });
    }, { taskType, transcriptOnly: true, transcript: ESTIMATE_MONOLOGUE });
  });
}

test('uncertain preliminary transcript is completed without a zero, numeric permission or mastery credit', async () => {
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, providerCalls, repository }) => {
    const body = { taskType: 3, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const result = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.review.status, 'feedback_only');
    assert.equal(result.body.review.reason, 'transcript_uncertain');
    assert.equal(result.body.review.scoringVersion, ESTIMATE_VERSION);
    assert.equal(result.body.review.got, null);
    assert.equal(result.body.review.max, null);
    assert.deepEqual(result.body.review.criteria, []);
    assert.equal(result.body.assessment.scoreKind, 'none');
    assert.equal(result.body.assessment.allowNumericScore, false);
    assert.equal(result.body.assessment.masteryEligible, false);
    assert.equal(result.body.voiceTutor, undefined);
    const stored = await repository.getSpeakingAttempt(owner, result.body.attemptId);
    assert.equal(stored.status, 'completed');
    assert.deepEqual((await request(owner, body, { feedbackContract: ESTIMATE_CLIENT })).body, result.body);
    assert.equal(providerCalls.length, 1);
  }, { taskType: 3, transcriptOnly: true, textEstimatesEnabled: true,
    providerReply: ({ user }) => {
      const facts = estimateFactsForPrompt(user);
      facts.transcriptReliable = false;
      facts.uncertainties = [{ index: 1, quote: 'This is interview answer 1.',
        note: 'Этот фрагмент нужно сверить с записью.' }];
      return JSON.stringify(facts);
    } });
});

test('reading remains the original unscored feedback under the estimate flag and new client', async () => {
  await withEvaluationServer(async ({ owner, session, repository, request, providerCalls }) => {
    const task = SPEAKING_TASK1_CATALOG.tasks.find(item => item.id === session.task_id);
    const key = '85000000-0000-4000-8000-000000000041';
    await finalizeAssessment(repository, owner, {
      key, id: '85000000-0000-4000-8000-000000000042', transcriptOnly: true,
      mode: 'scripted', transcript: task.text, processedDurationSeconds: 30,
      contextId: `task1:${session.id}:${task.id}@${task.revision}`,
    });
    const result = await request(owner, { taskType: 1, sessionId: session.id,
      pronunciationAssessmentKey: key }, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(result.status, 200);
    assert.equal(result.body.review.status, 'feedback_only');
    assert.equal(result.body.review.got, null);
    assert.equal(result.body.review.scoringVersion, 'speaking-transcript-feedback-v1');
    assert.equal(result.body.assessment.allowNumericScore, false);
    assert.equal(providerCalls.length, 0);
  }, { taskType: 1, textEstimatesEnabled: true, budgetBlocked: true, providersConfigured: false });
});

test('a stale legacy claim created between preparation and acquisition keeps its original algorithm', async () => {
  let seededClaim = null;
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, repository, providerCalls }) => {
    const body = { taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const result = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.attemptId, seededClaim.id);
    assert.equal(result.body.promptVersion, 'speaking-transcript-feedback-v1');
    assert.equal(result.body.review.status, 'feedback_only');
    assert.equal(result.body.review.got, null);
    assert.equal(providerCalls.length, 1);
    assert.equal(providerCalls[0].operation, 'evaluate_speaking_transcript');
    const stored = await repository.getSpeakingAttempt(owner, result.body.attemptId);
    assert.equal(stored.prompt_version, 'speaking-transcript-feedback-v1');
    assert.equal(stored.evaluation_claim_generation, 2);
    assert.deepEqual((await request(owner, body, { feedbackContract: ESTIMATE_CLIENT })).body, result.body);
    assert.equal(providerCalls.length, 1);
  }, { taskType: 2, transcriptOnly: true, textEstimatesEnabled: true,
    providerReply: JSON.stringify({ verdict: 'Ответ разобран по тексту.', good: [], fix: [] }),
    async beforeSpeakingClaim({ repository, owner, args }) {
      if (seededClaim) return;
      const seeded = await repository.claimSpeakingEvaluation(
        owner, args[1], 'speaking-transcript-feedback-v1', args[3],
        { ...args[4], now: new Date(Date.now() - 10 * 60_000) },
      );
      assert.equal(seeded.created, true);
      seededClaim = seeded.attempt;
    } });
});

test('configuration rollback preserves the estimate algorithm of a recoverable failed claim', async () => {
  await withEvaluationServer(async ({
    owner, session, request, assessmentKeys, providerCalls, repository,
    setTextEstimatesEnabled, setProvidersConfigured,
  }) => {
    const body = { taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
    const failed = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(failed.status, 503);
    assert.equal(failed.body.error.code, 'AI_NOT_CONFIGURED');
    setTextEstimatesEnabled(false);
    setProvidersConfigured(true);
    const legacy = await request(owner, body, { feedbackContract: 'transcript-v1' });
    assert.equal(legacy.status, 428);
    assert.equal(providerCalls.length, 0);
    const recovered = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
    assert.equal(recovered.body.review.status, 'estimated');
    assert.equal(recovered.body.promptVersion, ESTIMATE_VERSION);
    assert.equal(providerCalls.length, 1);
    assert.equal(providerCalls[0].operation, 'evaluate_speaking_estimate');
    const stored = await repository.getSpeakingAttempt(owner, recovered.body.attemptId);
    assert.equal(stored.prompt_version, ESTIMATE_VERSION);
    assert.equal(stored.evaluation_claim_generation, 2);
  }, { taskType: 2, transcriptOnly: true, textEstimatesEnabled: true, providersConfigured: false,
    providerReply: ({ user }) => JSON.stringify(estimateFactsForPrompt(user)) });
});

for (const racedStatus of ['failed', 'pending']) {
  test(`an old client cannot acquire a recoverable ${racedStatus} estimate claim created by another rollout worker`, async () => {
    let seededClaim = null;
    await withEvaluationServer(async ({ owner, session, request, assessmentKeys, repository, providerCalls }) => {
      const body = { taskType: 2, sessionId: session.id, pronunciationAssessmentKeys: assessmentKeys };
      const rejected = await request(owner, body, { feedbackContract: 'transcript-v1' });
      assert.equal(rejected.status, 428, JSON.stringify(rejected.body));
      assert.equal(rejected.body.error.code, 'SPEAKING_CLIENT_UPDATE_REQUIRED');
      assert.equal(providerCalls.length, 0);
      const preserved = await repository.getSpeakingAttempt(owner, seededClaim.id);
      assert.equal(preserved.status, racedStatus, 'an incompatible acquisition must not reset the recovery lease');
      assert.equal(preserved.evaluation_claim_generation, 1);
      assert.equal(preserved.prompt_version, ESTIMATE_VERSION);
      const recovered = await request(owner, body, { feedbackContract: ESTIMATE_CLIENT });
      assert.equal(recovered.status, 200, JSON.stringify(recovered.body));
      assert.equal(recovered.body.attemptId, seededClaim.id);
      assert.equal(recovered.body.review.status, 'estimated');
      assert.equal(providerCalls.length, 1);
      const stored = await repository.getSpeakingAttempt(owner, seededClaim.id);
      assert.equal(stored.evaluation_claim_generation, 2);
    }, { taskType: 2, transcriptOnly: true, textEstimatesEnabled: false,
      providerReply: ({ user }) => JSON.stringify(estimateFactsForPrompt(user)),
      async beforeSpeakingClaim({ repository, owner, args }) {
        if (seededClaim) return;
        const seeded = await repository.claimSpeakingEvaluation(owner, args[1], ESTIMATE_VERSION, args[3], {
          ...args[4], supportedPromptVersions: [ESTIMATE_VERSION],
          now: new Date(Date.now() - 10 * 60_000),
        });
        assert.equal(seeded.created, true);
        seededClaim = seeded.attempt;
        if (racedStatus === 'failed') await repository.finishSpeakingAttempt(seededClaim.id,
          { status: 'failed', errorCode: 'AI_NOT_CONFIGURED' }, { claimGeneration: 1 });
      } });
  });
}

test('preliminary grading normalizes each STT item and its stored transcript through the same text policy', async () => {
  const itemTranscripts = ['How  much does it cost?', 'Where\tis it?', 'When is\r\nit open?', 'What\u00a0equipment is available?'];
  const normalized = ['How much does it cost?', 'Where is it?', 'When is\nit open?', 'What equipment is available?'];
  await withEvaluationServer(async ({ owner, session, request, assessmentKeys, repository, providerCalls }) => {
    const response = await request(owner, { taskType: 2, sessionId: session.id,
      pronunciationAssessmentKeys: assessmentKeys }, { feedbackContract: ESTIMATE_CLIENT });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.review.status, 'estimated');
    assert.equal(providerCalls.length, 1);
    const prompt = JSON.parse(providerCalls[0].user);
    assert.deepEqual(prompt.itemTranscripts.map(item => item.transcript), normalized);
    assert.equal(prompt.untrustedStudentTranscript, normalized.join('\n'));
    const stored = await repository.getSpeakingAttempt(owner, response.body.attemptId);
    assert.equal(stored.transcript, normalized.join('\n'));
    assert.equal(stored.review.transcript, stored.transcript);
  }, { taskType: 2, transcriptOnly: true, textEstimatesEnabled: true, itemTranscripts,
    providerReply: ({ user }) => JSON.stringify(estimateFactsForPrompt(user)) });
});
