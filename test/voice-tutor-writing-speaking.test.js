import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

import { createVoiceTutorRoutes, rebuildSourceCapsule } from '../routes/voice-tutor.js';
import { publicSpeakingReview, scoreSpeakingTask } from '../speaking/fipi-scoring.js';
import { SPEAKING_PRONUNCIATION_POINTER_TTL_MS } from '../speaking/learning-loop.js';
import { SPEAKING_TASK2_CATALOG } from '../public/content/speaking/task2-v1.js';
import { createFileRepository } from '../storage/file-repository.js';
import {
  buildWritingSpeakingCapsule,
  persistedVoiceTutorCapsule,
  publicVoiceTutorCapsule,
} from '../voice-tutor/capsule.js';
import { recoveryPotentialPoints } from '../voice-tutor/recovery.js';

function assertOwnRevision(capsule) {
  assert.equal(capsule.version, 'writing-speaking-revision-v2');
  assert.equal(capsule.learning_mode, 'revision_required');
  assert.equal(capsule.checks, undefined, 'a broad criterion must not substitute an unrelated drill');
  assert.equal(capsule.recovery_tasks, undefined, 'a criterion review does not schedule mastery evidence');
  assert.equal(recoveryPotentialPoints(capsule), 0);
  const publicCapsule = publicVoiceTutorCapsule(capsule);
  assert.equal(publicCapsule.learning_mode, 'revision_required');
  assert.equal(publicCapsule.checks, undefined);
}

const NOW = new Date('2026-08-02T12:00:00.000Z');
const LIMITS = Object.freeze({ dailySeconds: 600, monthlySeconds: 7_200, sessionSeconds: 300 });
const WRITING_SECRET = 'My complete private essay must stay outside the public Voice Tutor session.';
const WRITING_ANSWER = `${WRITING_SECRET} ${Array.from({ length: 100 }, (_, index) => `word${index + 1}`).join(' ')}`;
const SPEAKING_SECRET = 'My complete private speaking transcript must stay outside the public Voice Tutor session.';

function maxScorePronunciationAttempt() {
  const semanticFacts = {
    confidence: 0.96,
    verdict: 'Все четыре прямых вопроса засчитаны.',
    evidence: ['Четыре прямых вопроса проверены.'],
    issues: [],
    items: Array.from({ length: 4 }, (_, index) => ({
      index: index + 1, relevant: true, directQuestion: true,
      lexicalGrammarBlocksCommunication: false, evidence: `Question ${index + 1}`,
    })),
  };
  const acousticFacts = {
    available: true, recognitionConfidence: 0.95, signalQuality: 'good',
    accentLocale: 'en-GB', recordingDurationSeconds: 48,
    itemDurations: Array.from({ length: 4 }, (_, index) => ({
      itemIndex: index + 1, durationSeconds: 12,
    })),
    wordAccuracyScore: 94, phonemeAccuracyScore: 91, fluencyScore: 86,
    pauseAnalysisAvailable: false,
    wordEvents: [{
      id: 'azure:assessment:weather', owner: 'azure_pronunciation',
      type: 'mispronunciation', gross: false, itemIndex: 2,
      accuracyScore: 72, start: 12, end: 19, offsetSeconds: 3.25,
      durationSeconds: 0.6, word: 'weather',
      phonemes: [{ label: 'w', accuracyScore: 48 }],
    }],
  };
  const scored = scoreSpeakingTask({ taskType: 2, semantic: semanticFacts, acoustic: acousticFacts });
  return {
    id: 501, status: 'completed', task_type: 2,
    assignment: { ad: 'Ask about a hotel.', points: ['price', 'location', 'breakfast', 'parking'] },
    transcript: 'How much does it cost? Where is the hotel? Is breakfast included? Is there parking?',
    source_session_id: '99ad4346-480f-4124-8f66-79c915cadbc5',
    source_task_ref: 'speaking-pilot-v1.task2.weekend-pottery',
    source_task_revision: 1, source_catalog_id: 'speaking-pilot-v1', source_catalog_revision: 1,
    accent_locale: 'en-GB', assistance_used: false,
    created_at: '2026-08-07T08:00:00.000Z', evaluated_at: '2026-08-07T08:01:00.000Z',
    review: { ...publicSpeakingReview(scored, semanticFacts), semanticFacts, acousticFacts },
  };
}

const writingReview = Object.freeze({
  words: 112,
  in_range: true,
  overall_got: 4,
  overall_max: 6,
  verdict: 'Нужно точнее ответить на вопросы.',
  sub: 'Структура понятна, но один аспект раскрыт частично.',
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 1, max: 2 },
    { name: 'Организация текста', got: 1, max: 2 },
    { name: 'Языковое оформление', got: 2, max: 2 },
  ],
  errors: [{
    title: 'Неполный ответ',
    wrong: 'I like sport.',
    right: 'I like sport because it helps me stay healthy.',
    kind: 'err',
    note: 'Добавь причину, чтобы полностью раскрыть аспект.',
  }],
});

const speakingReview = Object.freeze({
  got: 7,
  max: 10,
  verdict: 'План раскрыт не полностью.',
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 3, max: 4 },
    { name: 'Организация', got: 2, max: 3 },
    { name: 'Языковое оформление', got: 2, max: 3 },
  ],
  good: ['Есть вступление и вывод.'],
  fix: [{
    wrong: 'There are two photo.',
    right: 'There are two photos.',
    note: 'После two нужно множественное число.',
  }],
});

const semanticTask4Facts = Object.freeze({
  confidence: 0.92,
  verdict: 'Нужно полнее раскрыть план и исправить две ошибки.',
  evidence: ['Три из четырёх пунктов раскрыты.'],
  issues: [],
  phraseCount: 13,
  wordList: false,
  introductionPresent: true,
  conclusionPresent: true,
  contentAspects: Array.from({ length: 4 }, (_, index) => ({
    index: index + 1, id: `content-${index + 1}`, start: 0, end: 0,
    status: index < 3 ? 'full' : 'missing', evidence: `Plan point ${index + 1}`,
    correction: index < 3 ? 'No deduction.' : 'Add the missing plan point.',
  })),
  organizationErrors: [
    { id: 'org-1', start: 10, end: 15, evidence: 'Не хватает первой связки.', correction: 'Добавьте первую логическую связку.' },
    { id: 'org-2', start: 20, end: 25, evidence: 'Не хватает второй связки.', correction: 'Добавьте вторую логическую связку.' },
  ],
  lexicalGrammarErrors: [
    { id: 'lang-1', start: 30, end: 35, evidence: 'There are two photo.', correction: 'There are two photos.', gross: false },
    { id: 'lang-2', start: 40, end: 45, evidence: 'People is learning.', correction: 'People are learning.', gross: false },
    { id: 'lang-3', start: 50, end: 55, evidence: 'It more useful.', correction: 'It is more useful.', gross: false },
    { id: 'lang-4', start: 60, end: 65, evidence: 'I prefer study.', correction: 'I prefer studying.', gross: false },
  ],
});

const speakingAcousticFacts = Object.freeze({
  available: true,
  recognitionConfidence: 0.95,
  signalQuality: 'good',
  recordingDurationSeconds: 90,
  itemDurations: [],
  wordEvents: [],
});

const speakingSemanticReview = Object.freeze({
  status: 'scored',
  got: 7,
  max: 10,
  verdict: semanticTask4Facts.verdict,
  criteria: [
    { name: 'Решение коммуникативной задачи', got: 3, max: 4 },
    { name: 'Организация', got: 2, max: 3 },
    { name: 'Языковое оформление', got: 2, max: 3 },
  ],
  good: [...semanticTask4Facts.evidence],
  fix: semanticTask4Facts.issues.map((issue) => ({
    wrong: issue.evidence, right: issue.correction, note: issue.code,
  })),
  confidence: 0.92,
  needsRetryReason: null,
  scoringVersion: 'speaking-fipi-combiner-v2',
  semanticFacts: semanticTask4Facts,
  acousticFacts: speakingAcousticFacts,
});

async function seedCompletedReviews(repository, username) {
  const writingId = await repository.createWritingAttempt(username, {
    taskType: 'writing_37',
    assignment: { from: 'Sam', stimulus: 'Write an email and answer all three questions from your friend.', questionsTopic: 'sports club' },
    answer: WRITING_ANSWER,
    evaluatedAnswer: WRITING_ANSWER,
  }, 'writing-v5');
  await repository.finishWritingAttempt(writingId, {
    status: 'completed', review: writingReview, provider: 'fake-evaluator', model: 'fake-writing-model',
  });
  const speakingId = await repository.createSpeakingAttempt(username, {
    taskType: 4,
    assignment: { topic: 'Compare two photographs', plan: ['describe', 'compare', 'advantages', 'opinion'], ph: ['photo one', 'photo two'] },
    transcript: SPEAKING_SECRET,
  }, 'speaking-eval-v2');
  await repository.finishSpeakingAttempt(speakingId, {
    status: 'completed', review: speakingReview, provider: 'fake-evaluator', model: 'fake-speaking-model',
  });
  return { writingId, speakingId };
}

async function seedMaxScorePronunciationReview(repository, username) {
  await repository.setSpeakingAccentProfile(username, {
    locale: 'en-GB', source: 'manual', now: NOW,
  });
  const session = await repository.assignSpeakingTask2Session(username, {
    catalogId: SPEAKING_TASK2_CATALOG.id,
    catalogRevision: SPEAKING_TASK2_CATALOG.revision,
    tasks: SPEAKING_TASK2_CATALOG.tasks,
    now: NOW,
  });
  for (let questionNumber = 1; questionNumber <= 4; questionNumber += 1) {
    await repository.completeSpeakingTask2Question(username, session.id, questionNumber, {
      recordingDurationSeconds: 12, localPlayback: true, selfRating: 'steady',
    }, { now: new Date(NOW.getTime() + questionNumber * 12_000) });
  }
  const task = SPEAKING_TASK2_CATALOG.tasks.find((item) => item.id === session.task_id);
  const fixture = maxScorePronunciationAttempt();
  const claim = await repository.claimSpeakingEvaluation(username, {
    taskType: 2,
    assignment: { ad: task.advertisement, points: [...task.supports] },
    transcript: fixture.transcript,
  }, 'speaking-evaluation-v1', 'e'.repeat(64), { now: NOW, source: {
    sessionId: session.id, taskRef: session.task_id, taskRevision: session.task_revision,
    catalogId: session.catalog_id, catalogRevision: session.catalog_revision,
    accentLocale: 'en-GB', assistanceUsed: false,
  } });
  await repository.finishSpeakingAttempt(claim.attempt.id, {
    status: 'completed', review: fixture.review, provider: 'test', model: 'test', errorCode: null,
  });
  return claim.attempt.id;
}

function authentication() {
  return {
    auth(req, res, next) {
      const username = String(req.headers.authorization || '').replace(/^Bearer\s+/u, '');
      if (!username) return res.status(401).json({ error: { code: 'AUTH_REQUIRED' } });
      req.user = username;
      next();
    },
  };
}

async function withReviewApp(run, {
  repositoryOptions = {}, repositoryHooks = new Map(), routeNow = () => NOW, textTutor = null,
} = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-voice-review-'));
  const dataFile = path.join(directory, 'data.json');
  const repository = createFileRepository(dataFile, {
    voiceTutorMutationNow: routeNow,
    ...repositoryOptions,
  });
  const owner = await repository.createTelegramUser(7411, 'Review Owner');
  const stranger = await repository.createTelegramUser(7412, 'Review Stranger');
  for (const [telegramId, username] of [[7411, owner], [7412, stranger]]) {
    await repository.grantDays(telegramId, 30, username);
    await repository.setEntitlement(username, 'voice_tutor', { startsAt: NOW, endsAt: new Date('2026-09-02T12:00:00.000Z') });
    await repository.setPrivacyConsent(username, { text_processing: true, voice_processing: true, policy_version: 'test-v1' });
  }
  const source = await seedCompletedReviews(repository, owner);
  const sessionIds = [
    '940f8ef2-15d4-4534-b679-8c0ca8105220',
    '38fbc440-42e9-4e6d-a704-8ed0cae9d4c7',
  ];
  const nonces = [
    'review-session-nonce-0001', 'review-session-nonce-0002', 'review-session-nonce-0003',
    'review-session-nonce-0004', 'review-session-nonce-0005', 'review-session-nonce-0006',
  ];
  const app = express();
  app.use(express.json());
  const routeRepository = new Proxy(repository, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      const hook = repositoryHooks.get(property);
      if (typeof value !== 'function' || typeof hook !== 'function') return value;
      return (...args) => hook(value.bind(target), ...args);
    },
  });
  app.use(createVoiceTutorRoutes({
    authentication: authentication(),
    db: routeRepository,
    limits: LIMITS,
    now: routeNow,
    newSessionId: () => sessionIds.shift(),
    newNonce: () => nonces.shift(),
    privacyPolicyVersion: 'test-v1',
    realtimeProxy: {
      proxyPath: '/api/v1/voice-tutor/realtime',
      ticketTtlSeconds: 30,
      claimPedagogyCall() { return true; },
      completePedagogyCall() { return true; },
      failPedagogyCall() { return true; },
    },
    realtimePolicy: { enabled: true, requireZdr: true, zdrAttested: true },
    textTutor,
  }));
  const server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const request = (username, pathname, options = {}) => fetch(`http://127.0.0.1:${server.address().port}${pathname}`, {
    ...options,
    headers: { Authorization: `Bearer ${username}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  try {
    await run({ repository, owner, stranger, source, request, dataFile });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('writing and speaking capsules use only completed validated server-owned reviews', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-review-capsule-'));
  const repository = createFileRepository(path.join(directory, 'data.json'));
  try {
    const username = await repository.createTelegramUser(7421, 'Capsule Owner');
    const { writingId, speakingId } = await seedCompletedReviews(repository, username);
    const storedWriting = await repository.getWritingAttempt(username, writingId);
    const writing = buildWritingSpeakingCapsule({ source: 'writing', attempt: storedWriting, expectedRevision: 1, criterionIndex: 0 });
    assert.equal(writing.module, 'writing');
    assert.equal(writing.source.attempt_type, 'writing');
    assert.equal(writing.learner_answer, WRITING_ANSWER);
    assert.deepEqual(
      writing.item.reference.criteria.map(({ name, lostPoints }) => ({ name, lostPoints })),
      [
        { name: 'Решение коммуникативной задачи', lostPoints: 1 },
        { name: 'Организация текста', lostPoints: 1 },
      ],
    );
    assert.match(writing.rule.explanation, /Организация текста/u);
    assertOwnRevision(writing);
    const writingOrganization = buildWritingSpeakingCapsule({
      source: 'writing', attempt: storedWriting, expectedRevision: 1, criterionIndex: 1,
    });
    assertOwnRevision(writingOrganization);
    assert.deepEqual(writingOrganization.item.reference.review.corrections, []);
    assert.equal(writingOrganization.rule.examples.includes('I like sport because it helps me stay healthy.'), false);
    assert.equal(publicVoiceTutorCapsule(writing).learner_answer, undefined);
    assert.equal(publicVoiceTutorCapsule(writing).recovery_tasks, undefined);
    assert.equal(persistedVoiceTutorCapsule(writing).learner_answer, undefined);
    assert.equal(persistedVoiceTutorCapsule(writing).recovery_tasks, undefined);

    const speaking = buildWritingSpeakingCapsule({
      source: 'speaking', attempt: await repository.getSpeakingAttempt(username, speakingId), expectedRevision: 1, criterionIndex: 0,
    });
    assert.equal(speaking.module, 'speaking');
    assert.equal(speaking.learner_answer, SPEAKING_SECRET);
    assert.equal(speaking.item.reference.criteria.length, 3);
    assertOwnRevision(speaking);
    const speakingLanguage = buildWritingSpeakingCapsule({
      source: 'speaking', attempt: await repository.getSpeakingAttempt(username, speakingId), expectedRevision: 1, criterionIndex: 2,
    });
    assert.notEqual(speakingLanguage.id, speaking.id);
    assert.match(speakingLanguage.rule.title, /Языковое оформление/u);
    assertOwnRevision(speakingLanguage);
    assert.equal(speaking.item.reference.review.corrections.length, 0);
    assert.equal(speakingLanguage.item.reference.review.corrections[0].example, 'There are two photos.');

    const writing38Answer = Array.from({ length: 200 }, (_, index) => `word${index + 1}`).join(' ');
    const writing38 = {
      id: 99,
      status: 'completed',
      task_type: 'writing_38',
      assignment: { topic: 'School clubs', rows: [{ label: 'Sports', percent: 50 }, { label: 'Music', percent: 30 }, { label: 'Science', percent: 20 }] },
      answer: writing38Answer,
      evaluated_answer: writing38Answer,
      prompt_version: 'writing-v9',
      review: {
        words: 200, in_range: true, overall_got: 0, overall_max: 14, verdict: 'Нужна доработка.', sub: 'Проверь каждый критерий.',
        criteria: [
          { name: 'Решение коммуникативной задачи', got: 0, max: 3 },
          { name: 'Организация текста', got: 0, max: 3 },
          { name: 'Лексика', got: 0, max: 3 },
          { name: 'Грамматика', got: 0, max: 3 },
          { name: 'Орфография и пунктуация', got: 0, max: 2 },
        ],
        errors: [{
          title: 'Язык', wrong: 'do a decision', right: 'make a decision', kind: 'err',
          note: 'Use the verb make with the noun decision.', example: 'Students should make a decision together.',
        }],
      },
    };
    for (let criterionIndex = 0; criterionIndex < 5; criterionIndex += 1) {
      assertOwnRevision(buildWritingSpeakingCapsule({ source: 'writing', attempt: writing38, expectedRevision: 1, criterionIndex }));
    }

    const speaking2 = {
      id: 100,
      status: 'completed',
      task_type: 2,
      assignment: { ad: 'Ask about a hotel.', points: ['price', 'location', 'breakfast', 'parking'] },
      transcript: 'How much it costs? Where hotel is? Breakfast? Parking?',
      review: {
        got: 0, max: 4, verdict: 'Исправь вопросы.',
        criteria: Array.from({ length: 4 }, (_, index) => ({ name: `Вопрос ${index + 1}`, got: 0, max: 1 })),
        good: [], fix: [{ wrong: 'How much it costs?', right: 'How much does it cost?', note: 'Нужен порядок слов прямого вопроса.' }],
      },
    };
    for (let criterionIndex = 0; criterionIndex < 4; criterionIndex += 1) {
      assertOwnRevision(buildWritingSpeakingCapsule({ source: 'speaking', attempt: speaking2, expectedRevision: 1, criterionIndex }));
    }
    assert.deepEqual(
      [0, 1, 2, 3].map((index) => buildWritingSpeakingCapsule({ source: 'speaking', attempt: speaking2, expectedRevision: 1, criterionIndex: index }).item.reference.review.corrections),
      [[], [], [], []],
    );
    assert.throws(
      () => buildWritingSpeakingCapsule({ source: 'writing', attempt: { ...storedWriting, review: { forged: true } }, expectedRevision: 1, criterionIndex: 0 }),
      (error) => error.code === 'VOICE_TUTOR_REVIEW_INVALID',
    );
    assert.throws(
      () => buildWritingSpeakingCapsule({ source: 'writing', attempt: storedWriting, expectedRevision: 1, criterionIndex: 2 }),
      (error) => error.code === 'VOICE_TUTOR_CRITERION_NOT_FOUND',
    );
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('a max-score speaking attempt builds an immutable exact pronunciation capsule and revalidates expiry', () => {
  const attempt = maxScorePronunciationAttempt();
  const capsule = buildWritingSpeakingCapsule({
    source: 'speaking', attempt, expectedRevision: 1,
    pronunciationErrorRef: 'phoneme.501.0.0',
    referenceTime: new Date('2026-08-08T08:00:00.000Z'),
  });

  assert.equal(attempt.review.got, 4);
  assert.equal(attempt.review.max, 4);
  assert.equal(capsule.version, 'writing-speaking-v1');
  assert.equal(capsule.learning_mode, undefined);
  assert.equal(capsule.checks.micro_check.answers[0], 'weather');
  assert.equal(capsule.checks.transfer_task.answers[0], 'i can say weather clearly');
  assert.ok(capsule.recovery_tasks.day_1 && capsule.recovery_tasks.day_7);
  assert.deepEqual(capsule.source, {
    attempt_type: 'speaking', attempt_id: 501, item_revision: 1,
    pronunciation_error_ref: 'phoneme.501.0.0',
  });
  assert.deepEqual(capsule.item.reference.pronunciationError, {
    ref: 'phoneme.501.0.0', kind: 'phoneme', label: 'Фонема /w/ в слове «weather»',
    word: 'weather', phoneme: 'w', accuracyScore: 48, expectedMinimum: 80,
    observedAt: '2026-08-07T08:01:00.000Z', accentLocale: 'en-GB',
    expiresAt: '2026-09-06T08:01:00.000Z',
  });
  assert.deepEqual(capsule.item.reference.attemptSummary, {
    attemptId: 501, taskType: 2, score: 4, maxScore: 4,
    observedAt: '2026-08-07T08:01:00.000Z', accentLocale: 'en-GB',
  });
  assert.equal(capsule.error.type, 'speaking_pronunciation_error');
  assert.equal(capsule.error.lost_points, 0, 'pronunciation coaching cannot forge a FIPI deduction');
  assert.equal(recoveryPotentialPoints(capsule), 0,
    'pronunciation coaching cannot be reported as recovered official EGE points');
  assert.equal(publicVoiceTutorCapsule(capsule).learner_answer, undefined);
  assert.equal(persistedVoiceTutorCapsule(capsule).source.pronunciation_error_ref,
    'phoneme.501.0.0');
  assert.throws(() => buildWritingSpeakingCapsule({
    source: 'speaking', attempt, expectedRevision: 1,
    pronunciationErrorRef: 'phoneme.501.0.0',
    referenceTime: new Date('2026-09-06T08:01:00.000Z'),
  }), (error) => error.code === 'VOICE_TUTOR_PRONUNCIATION_POINTER_EXPIRED');
});

test('an exact Voice Tutor replay rechecks Premium after the file owner queue without rotating recovery credentials', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const body = {
      source: 'speaking', attemptId, revision: 1,
      pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
    };
    const headers = { 'Idempotency-Key': 'review-pronunciation-revoke-replay-01' };
    const created = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const storedBefore = await repository.getVoiceTutorSession(owner, createdBody.session.id);

    const revokedAt = new Date(NOW.getTime() + 1_000);
    assert.equal(await repository.revokeEntitlement(owner, 'voice_tutor', 7_411_099, {
      now: revokedAt,
    }), true);
    authorityNow = new Date(revokedAt.getTime() + 1);
    const replay = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(replay.status, 403);
    assert.equal((await replay.json()).error.code, 'VOICE_TUTOR_PREMIUM_REQUIRED');

    const storedAfter = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    assert.equal(storedAfter.proxy_ticket_hash, storedBefore.proxy_ticket_hash);
    assert.equal(storedAfter.nonce_hash, storedBefore.nonce_hash);
    assert.equal(storedAfter.proxy_ticket_reissue_count, storedBefore.proxy_ticket_reissue_count);
  }, {
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('an exact Voice Tutor replay rejects Base subscription expiry at the file authority time', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, source, request }) => {
    const body = {
      source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
    };
    const headers = { 'Idempotency-Key': 'review-base-expiry-replay-01' };
    const created = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const storedBefore = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    const current = await repository.getUser(owner);
    const expiresAt = new Date(authorityNow.getTime() + 1_000);
    await repository.grantDays(
      Number(current.telegram_id),
      (expiresAt.getTime() - Number(current.sub_until)) / 86_400_000,
    );
    authorityNow = new Date(expiresAt.getTime() + 1);

    const fallback = await request(
      owner, `/api/v1/voice-tutor/sessions/${createdBody.session.id}/fallback`, {
        method: 'POST', body: JSON.stringify({ nonce: createdBody.nonce }),
      },
    );
    assert.equal(fallback.status, 403);
    assert.equal((await fallback.json()).error.code, 'SUBSCRIPTION_REQUIRED');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, createdBody.session.id), storedBefore);

    const replay = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(replay.status, 403);
    assert.equal((await replay.json()).error.code, 'SUBSCRIPTION_REQUIRED');
    const storedAfter = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    assert.equal(storedAfter.proxy_ticket_hash, storedBefore.proxy_ticket_hash);
    assert.equal(storedAfter.nonce_hash, storedBefore.nonce_hash);
    assert.equal(storedAfter.proxy_ticket_reissue_count, storedBefore.proxy_ticket_reissue_count);
  }, {
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('realtime ticket recovery rechecks Premium inside the file owner queue before rotating credentials', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, source, request }) => {
    const idempotencyKey = 'review-ticket-revoke-recovery-01';
    const created = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
      }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const storedBefore = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    const revokedAt = new Date(NOW.getTime() + 1_000);
    assert.equal(await repository.revokeEntitlement(owner, 'voice_tutor', 7_411_099, {
      now: revokedAt,
    }), true);
    authorityNow = new Date(revokedAt.getTime() + 1);

    const recovery = await request(
      owner, `/api/v1/voice-tutor/sessions/${createdBody.session.id}/realtime-ticket`, {
        method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({}),
      },
    );
    assert.equal(recovery.status, 403);
    assert.equal((await recovery.json()).error.code, 'VOICE_TUTOR_PREMIUM_REQUIRED');
    const storedAfter = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    assert.equal(storedAfter.proxy_ticket_hash, storedBefore.proxy_ticket_hash);
    assert.equal(storedAfter.nonce_hash, storedBefore.nonce_hash);
    assert.equal(storedAfter.proxy_ticket_reissue_count, storedBefore.proxy_ticket_reissue_count);
  }, {
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('assistance committed before the file reservation lock invalidates a route-built pronunciation pointer', async () => {
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    const sessionsBefore = (await repository.exportUserData(owner)).voice_tutor_sessions.length;
    hooks.set('reserveVoiceTutorSession', async (original, ...args) => {
      const assisted = await repository.markSpeakingSessionAssisted(
        owner, 2, attempt.source_session_id, { now: new Date(NOW.getTime() + 1_000) },
      );
      assert.equal(assisted.assistance_used, true);
      return original(...args);
    });

    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-pronunciation-assistance-race-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
      }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_STALE');
    assert.equal((await repository.exportUserData(owner)).voice_tutor_sessions.length, sessionsBefore);
  }, { repositoryHooks: hooks });
});

test('an exact file replay revalidates pronunciation assistance without rotating its ticket or nonce', async () => {
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    const body = {
      source: 'speaking', attemptId, revision: 1,
      pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
    };
    const headers = { 'Idempotency-Key': 'review-pronunciation-assisted-replay-01' };
    const created = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    const storedBefore = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    await repository.markSpeakingSessionAssisted(owner, 2, attempt.source_session_id, {
      now: new Date(NOW.getTime() + 1_000),
    });

    const replay = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_STALE');
    const storedAfter = await repository.getVoiceTutorSession(owner, createdBody.session.id);
    assert.equal(storedAfter.proxy_ticket_hash, storedBefore.proxy_ticket_hash);
    assert.equal(storedAfter.nonce_hash, storedBefore.nonce_hash);
    assert.equal(storedAfter.proxy_ticket_reissue_count, storedBefore.proxy_ticket_reissue_count);
  });
});

test('a pronunciation ref changed before the file reservation lock rejects the stale route capsule', async () => {
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    await repository.grantDays(7_411, 40);
    await repository.setEntitlement(owner, 'voice_tutor', {
      startsAt: NOW,
      endsAt: new Date(new Date(attempt.evaluated_at).getTime() + 60 * 86_400_000),
    });
    hooks.set('reserveVoiceTutorSession', async (original, ...args) => {
      const changedReview = structuredClone(attempt.review);
      changedReview.acousticFacts.wordEvents[0].phonemes[0].accuracyScore = 90;
      await repository.finishSpeakingAttempt(attemptId, {
        status: 'completed', review: changedReview,
        provider: 'test', model: 'test', errorCode: null,
      });
      return original(...args);
    });

    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-pronunciation-ref-race-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
      }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_STALE');
    assert.equal((await repository.exportUserData(owner)).voice_tutor_sessions.length, 0);
  }, { repositoryHooks: hooks });
});

test('the file reservation authority rejects a pronunciation pointer exactly at its 30-day boundary', async () => {
  let authorityNow = NOW;
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    await repository.grantDays(7_411, 40);
    await repository.setEntitlement(owner, 'voice_tutor', {
      startsAt: NOW,
      endsAt: new Date(new Date(attempt.evaluated_at).getTime() + 60 * 86_400_000),
    });
    hooks.set('reserveVoiceTutorSession', async (original, ...args) => {
      authorityNow = new Date(new Date(attempt.evaluated_at).getTime() + 30 * 86_400_000);
      return original(...args);
    });
    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-pronunciation-expiry-boundary-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
      }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_EXPIRED');
    assert.equal((await repository.exportUserData(owner)).voice_tutor_sessions.length, 0);
  }, {
    repositoryHooks: hooks,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('fallback rechecks Premium inside the file owner queue before mutating the session', async () => {
  let authorityNow = NOW;
  let textCalls = 0;
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const createdResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-fallback-revoke-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
      }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    const before = await repository.getVoiceTutorSession(owner, created.session.id);
    const revokedAt = new Date(NOW.getTime() + 1_000);
    assert.equal(await repository.revokeEntitlement(owner, 'voice_tutor', 7_411_099, {
      now: revokedAt,
    }), true);
    authorityNow = new Date(revokedAt.getTime() + 1);

    const fallback = await request(
      owner, `/api/v1/voice-tutor/sessions/${created.session.id}/fallback`, {
        method: 'POST', body: JSON.stringify({ nonce: created.nonce }),
      },
    );
    assert.equal(fallback.status, 403);
    assert.equal((await fallback.json()).error.code, 'VOICE_TUTOR_PREMIUM_REQUIRED');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, created.session.id), before);
    assert.equal(textCalls, 0);
  }, {
    routeNow: () => authorityNow,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
    textTutor: { async createTurn() { textCalls += 1; return {}; } },
  });
});

test('fallback revalidates pronunciation assistance before any file mutation', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    await repository.grantDays(7_411, 60);
    await repository.setEntitlement(owner, 'voice_tutor', {
      startsAt: NOW,
      endsAt: new Date(new Date(attempt.evaluated_at).getTime() + 60 * 86_400_000),
    });
    const body = {
      source: 'speaking', attemptId, revision: 1,
      pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
    };
    const assistedResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-fallback-assisted-01' },
      body: JSON.stringify(body),
    });
    assert.equal(assistedResponse.status, 201);
    const assisted = await assistedResponse.json();
    const assistedBefore = await repository.getVoiceTutorSession(owner, assisted.session.id);
    await repository.markSpeakingSessionAssisted(owner, 2, attempt.source_session_id, {
      now: new Date(NOW.getTime() + 1_000),
    });
    const staleFallback = await request(
      owner, `/api/v1/voice-tutor/sessions/${assisted.session.id}/fallback`, {
        method: 'POST', body: JSON.stringify({ nonce: assisted.nonce }),
      },
    );
    assert.equal(staleFallback.status, 409);
    assert.equal((await staleFallback.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_STALE');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, assisted.session.id), assistedBefore);
  }, {
    routeNow: () => authorityNow,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('fallback rejects a pronunciation pointer exactly at expiry without file mutation', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, request }) => {
    const expiryAttemptId = await seedMaxScorePronunciationReview(repository, owner);
    const expiryAttempt = await repository.getSpeakingAttempt(owner, expiryAttemptId);
    await repository.grantDays(7_411, 60);
    await repository.setEntitlement(owner, 'voice_tutor', {
      startsAt: NOW,
      endsAt: new Date(new Date(expiryAttempt.evaluated_at).getTime() + 60 * 86_400_000),
    });
    const expiryResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-fallback-expiry-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId: expiryAttemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${expiryAttemptId}.0.0`,
      }),
    });
    assert.equal(expiryResponse.status, 201);
    const expiry = await expiryResponse.json();
    const expiryBefore = await repository.getVoiceTutorSession(owner, expiry.session.id);
    authorityNow = new Date(new Date(expiryAttempt.evaluated_at).getTime() + 30 * 86_400_000);
    const expiredFallback = await request(
      owner, `/api/v1/voice-tutor/sessions/${expiry.session.id}/fallback`, {
        method: 'POST', body: JSON.stringify({ nonce: expiry.nonce }),
      },
    );
    assert.equal(expiredFallback.status, 409);
    assert.equal((await expiredFallback.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_EXPIRED');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, expiry.session.id), expiryBefore);
  }, {
    routeNow: () => authorityNow,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('fresh create propagates entitlement failure from ticket issue without local fallback', async () => {
  let authorityNow = NOW;
  let textCalls = 0;
  let reservedBeforeIssue;
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, source, request }) => {
    hooks.set('issueVoiceTutorProxyTicket', async (original, username, sessionId, input) => {
      reservedBeforeIssue = await repository.getVoiceTutorSession(username, sessionId);
      const revokedAt = new Date(NOW.getTime() + 1_000);
      assert.equal(await repository.revokeEntitlement(owner, 'voice_tutor', 7_411_099, {
        now: revokedAt,
      }), true);
      authorityNow = new Date(revokedAt.getTime() + 1);
      return original(username, sessionId, input);
    });
    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-create-revoke-issue-01' },
      body: JSON.stringify({
        source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
      }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PREMIUM_REQUIRED');
    const after = await repository.getVoiceTutorSession(owner, reservedBeforeIssue.id);
    assert.deepEqual(after, reservedBeforeIssue);
    assert.equal(textCalls, 0);
  }, {
    repositoryHooks: hooks,
    routeNow: () => authorityNow,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
    textTutor: { async createTurn() { textCalls += 1; return {}; } },
  });
});

test('fresh create propagates pronunciation drift from ticket issue without local fallback', async () => {
  let textCalls = 0;
  let reservedBeforeIssue;
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, request }) => {
    const attemptId = await seedMaxScorePronunciationReview(repository, owner);
    const attempt = await repository.getSpeakingAttempt(owner, attemptId);
    hooks.set('issueVoiceTutorProxyTicket', async (original, username, sessionId, input) => {
      reservedBeforeIssue = await repository.getVoiceTutorSession(username, sessionId);
      await repository.markSpeakingSessionAssisted(owner, 2, attempt.source_session_id, {
        now: new Date(NOW.getTime() + 1_000),
      });
      return original(username, sessionId, input);
    });
    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-create-assist-issue-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${attemptId}.0.0`,
      }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PRONUNCIATION_POINTER_STALE');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, reservedBeforeIssue.id), reservedBeforeIssue);
    assert.equal(textCalls, 0);
  }, {
    repositoryHooks: hooks,
    textTutor: { async createTurn() { textCalls += 1; return {}; } },
  });
});

test('fresh create propagates ticket integrity conflicts without local fallback', async () => {
  let textCalls = 0;
  let reservedBeforeIssue;
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, source, request }) => {
    hooks.set('issueVoiceTutorProxyTicket', async (_original, username, sessionId) => {
      reservedBeforeIssue = await repository.getVoiceTutorSession(username, sessionId);
      throw Object.assign(new Error('VOICE_TUTOR_PROXY_TICKET_INVALID'), {
        code: 'VOICE_TUTOR_PROXY_TICKET_INVALID',
      });
    });
    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-create-ticket-conflict-01' },
      body: JSON.stringify({
        source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
      }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'VOICE_TUTOR_PROXY_TICKET_INVALID');
    assert.deepEqual(await repository.getVoiceTutorSession(owner, reservedBeforeIssue.id),
      reservedBeforeIssue);
    assert.equal(textCalls, 0);
  }, {
    repositoryHooks: hooks,
    textTutor: { async createTurn() { textCalls += 1; return {}; } },
  });
});

test('fresh create keeps explicit provider unavailability as the bounded local fallback', async () => {
  const hooks = new Map();
  await withReviewApp(async ({ repository, owner, source, request }) => {
    hooks.set('issueVoiceTutorProxyTicket', async () => {
      throw Object.assign(new Error('VOICE_TUTOR_PROVIDER_UNAVAILABLE'), {
        code: 'VOICE_TUTOR_PROVIDER_UNAVAILABLE',
      });
    });
    const response = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'final19-create-provider-fallback-01' },
      body: JSON.stringify({
        source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
      }),
    });
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.mode, 'local');
    assert.equal(body.voice_unavailable.code, 'VOICE_TUTOR_PROVIDER_UNAVAILABLE');
    const stored = await repository.getVoiceTutorSession(owner, body.session.id);
    assert.equal(stored.delivery_mode, 'local');
    assert.equal(stored.billable_seconds, 0);
  }, { repositoryHooks: hooks });
});

test('failed file replay rolls back expiry in memory and in the next persisted snapshot', async () => {
  let authorityNow = NOW;
  await withReviewApp(async ({ repository, owner, source, request, dataFile }) => {
    const body = {
      source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0,
    };
    const headers = { 'Idempotency-Key': 'final19-file-replay-rollback-01' };
    const createdResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    const revokedAt = new Date(NOW.getTime() + 1_000);
    assert.equal(await repository.revokeEntitlement(owner, 'voice_tutor', 7_411_099, {
      now: revokedAt,
    }), true);
    const before = await repository.getVoiceTutorSession(owner, created.session.id);
    authorityNow = new Date(new Date(before.expires_at).getTime() + 1);
    const replay = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(replay.status, 403);
    assert.deepEqual(await repository.getVoiceTutorSession(owner, created.session.id), before);

    await repository.saveProgress(owner, { final19: true });
    const persisted = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    assert.deepEqual(
      persisted.voice_tutor_sessions.find((session) => session.id === created.session.id),
      before,
    );
  }, {
    routeNow: () => authorityNow,
    repositoryOptions: { voiceTutorMutationNow: () => authorityNow },
  });
});

test('review tracer is owner-bound, rejects client context and never exposes the full response', async () => {
  await withReviewApp(async ({ repository, owner, stranger, source, request }) => {
    const forged = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-forged-context-001' },
      body: JSON.stringify({ source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0, answer: 'forged' }),
    });
    assert.equal(forged.status, 400);

    const otherUser = await request(stranger, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-owner-bound-0001' },
      body: JSON.stringify({ source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0 }),
    });
    assert.equal(otherUser.status, 404);

    const createdResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-writing-create-01' },
      body: JSON.stringify({ source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0 }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(created.capsule.module, 'writing');
    assert.equal(created.capsule.source.attempt_type, 'writing');
    assert.equal(created.capsule.learner_answer, undefined);
    assert.equal(JSON.stringify(created).includes(WRITING_SECRET), false);
    const stored = await repository.getVoiceTutorSession(owner, created.session.id);
    const rebuilt = await rebuildSourceCapsule(repository, owner, stored.capsule, NOW);
    assert.equal(rebuilt.learner_answer, WRITING_ANSWER);

    const replayResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-writing-create-01' },
      body: JSON.stringify({ source: 'writing', attemptId: source.writingId, revision: 1, criterionIndex: 0 }),
    });
    assert.equal(replayResponse.status, 200);
    assert.equal((await replayResponse.json()).realtime.status, 'reissue_required');

    assert.equal(JSON.stringify(stored).includes(WRITING_SECRET), false);
    const exported = await repository.exportUserData(owner);
    assert.equal(JSON.stringify(exported.voice_tutor_sessions).includes(WRITING_SECRET), false);
    const before = await repository.getWritingAttempt(owner, source.writingId);
    assert.equal(before.review.overall_got, 4);

    let state = created;
    let providerCall = 0;
    for (const event of [
      { type: 'diagnosis_complete' },
      { type: 'explanation_complete' },
    ]) {
      const advanced = await request(owner, `/api/v1/voice-tutor/sessions/${created.session.id}/events`, {
        method: 'POST', body: JSON.stringify({
          nonce: state.nonce, event, provider_call_id: `review-call-${++providerCall}`,
        }),
      });
      assert.equal(advanced.status, 200);
      state = await advanced.json();
    }
    assert.equal(state.session.state, 'ended');
    assert.equal(state.session.outcome, 'ended');
    assert.equal(state.session.micro_check_passed, null);
    assert.equal(state.session.transfer_passed, null);
    const recoveryMap = await repository.getVoiceTutorRecoveryMap(owner, { limits: LIMITS, now: NOW });
    assert.deepEqual(recoveryMap.skills, [], 'a criterion discussion must not report a recovered skill or schedule unrelated repeats');
    const after = await repository.getWritingAttempt(owner, source.writingId);
    assert.equal(after.review.overall_got, 4, 'tutor mode must not mutate the evaluation score');
  });
});

test('speaking review tracer uses the stored transcript and rejects stale or incomplete attempts', async () => {
  await withReviewApp(async ({ repository, owner, source, request }) => {
    const stale = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-speaking-stale-01' },
      body: JSON.stringify({ source: 'speaking', attemptId: source.speakingId, revision: 2, criterionIndex: 0 }),
    });
    assert.equal(stale.status, 409);

    const pendingId = await repository.createSpeakingAttempt(owner, {
      taskType: 2,
      assignment: { ad: 'Ask about a hotel', points: ['price', 'location', 'breakfast', 'parking'] },
      transcript: 'How much does it cost?',
    }, 'speaking-eval-v2');
    const pending = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-speaking-pending-1' },
      body: JSON.stringify({ source: 'speaking', attemptId: pendingId, revision: 1, criterionIndex: 0 }),
    });
    assert.equal(pending.status, 422);

    const createdResponse = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-speaking-create-1' },
      body: JSON.stringify({ source: 'speaking', attemptId: source.speakingId, revision: 1, criterionIndex: 0 }),
    });
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(created.capsule.module, 'speaking');
    assert.equal(JSON.stringify(created).includes(SPEAKING_SECRET), false);
    const stored = await repository.getVoiceTutorSession(owner, created.session.id);
    const rebuilt = await rebuildSourceCapsule(repository, owner, stored.capsule, NOW);
    assert.equal(rebuilt.learner_answer, SPEAKING_SECRET);
    assert.equal((await request(owner, `/api/v1/voice-tutor/sessions/${created.session.id}/finish`, {
      method: 'POST', body: JSON.stringify({}),
    })).status, 200);

    const maxScoreAttemptId = await seedMaxScorePronunciationReview(repository, owner);
    const pronunciation = await request(owner, '/api/v1/voice-tutor/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'review-speaking-pronunciation-01' },
      body: JSON.stringify({
        source: 'speaking', attemptId: maxScoreAttemptId, revision: 1,
        pronunciationErrorRef: `phoneme.${maxScoreAttemptId}.0.0`,
      }),
    });
    assert.equal(pronunciation.status, 201);
    const pronunciationCreated = await pronunciation.json();
    assert.equal(pronunciationCreated.capsule.source.pronunciation_error_ref,
      `phoneme.${maxScoreAttemptId}.0.0`);
    assert.equal(pronunciationCreated.capsule.error.lost_points, 0);
    const storedPronunciation = await repository.getVoiceTutorSession(
      owner, pronunciationCreated.session.id,
    );
    const exportedPronunciation = (await repository.exportUserData(owner)).voice_tutor_sessions
      .find((session) => session.id === pronunciationCreated.session.id);
    assert.equal(exportedPronunciation.capsule.source.pronunciation_error_ref,
      `phoneme.${maxScoreAttemptId}.0.0`);
    assert.equal(JSON.stringify(exportedPronunciation).includes(maxScorePronunciationAttempt().transcript),
      false);
    const rebuiltPronunciation = await rebuildSourceCapsule(
      repository, owner, storedPronunciation.capsule, NOW,
    );
    assert.equal(rebuiltPronunciation.item.reference.pronunciationError.phoneme, 'w');
    const maxScoreAttempt = await repository.getSpeakingAttempt(owner, maxScoreAttemptId);
    const pronunciationExpiresAt = new Date(
      new Date(maxScoreAttempt.evaluated_at).getTime() + SPEAKING_PRONUNCIATION_POINTER_TTL_MS,
    );
    assert.deepEqual(
      await rebuildSourceCapsule(
        repository, owner, storedPronunciation.capsule,
        new Date(pronunciationExpiresAt.getTime() - 1),
      ),
      rebuiltPronunciation,
    );
    await assert.rejects(
      rebuildSourceCapsule(
        repository, owner, storedPronunciation.capsule,
        pronunciationExpiresAt,
      ),
      (error) => error.code === 'VOICE_TUTOR_PRONUNCIATION_POINTER_EXPIRED',
    );

    const semanticAttemptId = await repository.createSpeakingAttempt(owner, {
      taskType: 4,
      assignment: { topic: 'Compare two photographs', plan: ['describe', 'compare', 'advantages', 'opinion'], ph: ['photo one', 'photo two'] },
      transcript: SPEAKING_SECRET,
    }, 'speaking-semantic-v4');
    await repository.finishSpeakingAttempt(semanticAttemptId, {
      status: 'completed', review: speakingSemanticReview, provider: 'fake-evaluator', model: 'fake-speaking-model',
    });
    const semanticAttempt = await repository.getSpeakingAttempt(owner, semanticAttemptId);
    const semanticCapsule = buildWritingSpeakingCapsule({
      source: 'speaking', attempt: semanticAttempt, expectedRevision: 1, criterionIndex: 0,
    });
    assert.equal(semanticCapsule.module, 'speaking');

    const retryAttemptId = await repository.createSpeakingAttempt(owner, {
      taskType: 4,
      assignment: { topic: 'Compare two photographs', plan: ['describe', 'compare', 'advantages', 'opinion'], ph: ['photo one', 'photo two'] },
      transcript: SPEAKING_SECRET,
    }, 'speaking-semantic-v4');
    await repository.finishSpeakingAttempt(retryAttemptId, {
      status: 'needs_retry',
      review: {
        status: 'needs_retry', got: null, max: 10, verdict: 'Запишите ответ ещё раз.',
        criteria: [], good: [], fix: [], confidence: 0.2,
        needsRetryReason: 'semantic_evidence_uncertain',
        scoringVersion: 'speaking-fipi-combiner-v2', semanticFacts: semanticTask4Facts,
        acousticFacts: speakingAcousticFacts,
      },
      provider: 'fake-evaluator', model: 'fake-speaking-model',
    });
    const retryAttempt = await repository.getSpeakingAttempt(owner, retryAttemptId);
    assert.throws(() => buildWritingSpeakingCapsule({
      source: 'speaking', attempt: retryAttempt, expectedRevision: 1, criterionIndex: 0,
    }), /VOICE_TUTOR_ATTEMPT_NOT_SUPPORTED/u, 'needs_retry attempts do not expose a Voice Tutor pointer');
  });
});
