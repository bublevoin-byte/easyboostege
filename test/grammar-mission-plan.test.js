import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import pg from 'pg';
import { createAdaptiveLearningRoutes } from '../routes/adaptive-learning.js';
import { ADAPTIVE_ACTIVITY_REGISTRY, createAdaptiveLearningSessionFromPreview } from '../adaptive-learning/session.js';
import { createGrammarMissionOutbox } from '../public/grammar-mission-outbox.js';
import { createFileRepository } from '../storage/file-repository.js';
import { createPostgresRepository } from '../storage/postgres-repository.js';
import { completeShortAdaptiveDiagnostic } from './support/adaptive-diagnostic-public.js';
import { grammarMissionFixture } from './support/grammar-mission-repository-contract.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { grammarMissionPlanLogCode } from '../services/grammar-missions.js';
import { createGrammarMissionPlanSync } from '../services/grammar-mission-plan-sync.js';
import { grammarMissionManifestSchema } from '../validation/grammar-mission.js';

const originalBinding = Object.freeze({
  sessionId: '11111111-1111-4111-8111-111111111111',
  blockId: 'asb_0123456789abcdef_01', expectedRevision: 1,
  executionClaim: 'A'.repeat(43),
});
const RETENTION_MS = 90 * 86_400_000;

async function advanceGrammarFromClient(request, owner, intent, key = 'grammar-client-advance-0001') {
  return request(owner, `/api/v1/adaptive-learning/sessions/${intent.sessionId}/advance`, {
    method: 'POST', headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ blockId: intent.blockId, expectedRevision: intent.expectedRevision,
      attempt: { type: 'grammar_mission', id: intent.receiptId } }),
  });
}

function missionPlanWorker(repository, router) {
  return createGrammarMissionPlanSync({
    listPending: repository.listPendingGrammarMissionPlanIntents,
    settle: repository.settleGrammarMissionPlanIntent,
    reconcile: router.reconcileGrammarMissionPlan,
  });
}

function guidedMissionFixture(serial, now, objective) {
  const base = grammarMissionFixture(serial, now);
  const items = Array.from({ length: 6 }, (_, order) => {
    const source = structuredClone(base.resolveItem(base.manifest.roleAssignments[order % 4].itemRef));
    return { ...source, itemId: `guided-${serial}-${order}`,
      familyId: `guided-family-${serial}-${order}`, roleEligibility: ['guided'] };
  });
  const roleAssignments = items.map((item, order) => ({
    itemRef: { catalogVersion: base.manifest.catalogVersion, itemId: item.itemId, itemRevision: 1 },
    familyId: item.familyId, role: 'guided', order,
    ...(item.responseKind === 'choice' ? { optionIdsInOrder: item.options.map((option) => option.optionId) } : {}),
  }));
  const manifest = { ...base.manifest, mode: 'guided', checkpointKind: null,
    checkpointUnavailableReason: objective.evidenceStage === 'independent' ? 'already_independent' : 'quota',
    stageAtIssue: objective.evidenceStage, expectedObjectiveRevision: objective.revision,
    roleAssignments };
  const envelope = { ...base.envelope, terminalReason: 'completed',
    answers: roleAssignments.map((assignment, order) => ({
      answerId: crypto.randomUUID(), itemRef: assignment.itemRef,
      questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId, 'guided', order),
      role: 'guided', ordinal: order, supportEvents: [],
      action: 'dont_know', localSequence: order + 1,
    })) };
  return { ...base, manifest, envelope,
    requestIntent: { mode: 'guided', objectiveId: manifest.objectiveRef.objectiveId,
      expectedObjectiveRevision: objective.revision },
    createManifest: ({ now: instant }) => ({ ...manifest, issuedAt: instant,
      expiresAt: instant + 7 * 86_400_000 }),
    resolveItem: (ref) => items.find((item) => item.itemId === ref.itemId) || null };
}

test('worker log code never copies hostile provider or SQL error text', () => {
  assert.equal(grammarMissionPlanLogCode(new Error('SELECT secret from private_table')),
    'RECONCILE_FAILED');
  assert.equal(grammarMissionPlanLogCode({ code: '23505', detail: 'private response' }),
    'RECONCILE_FAILED');
  assert.equal(grammarMissionPlanLogCode(new Error('ADAPTIVE_SESSION_REVISION_CONFLICT')),
    'ADAPTIVE_SESSION_REVISION_CONFLICT');
});

test('PostgreSQL binding advances once and recovers after partial, abandon or expired claim', {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  for (const scenario of ['success', 'expired', 'abandoned', 'partial']) {
  const schema = `grammar_plan_${crypto.randomBytes(8).toString('hex')}`;
  const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await admin.connect();
  let repository;
  let server;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const scoped = new URL(process.env.TEST_DATABASE_URL);
    scoped.searchParams.set('options', `-csearch_path=${schema}`);
    const connectionString = scoped.toString();
    const migrate = new pg.Client({ connectionString });
    await migrate.connect();
    try {
      const migrationDirectory = new URL('../migrations/', import.meta.url);
      const files = (await fs.readdir(migrationDirectory)).filter((name) =>
        /^\d+.*\.sql$/u.test(name)).sort();
      for (const file of files) await migrate.query(await fs.readFile(new URL(file, migrationDirectory), 'utf8'));
    } finally { await migrate.end(); }
    let appNow = Date.now();
    repository = createPostgresRepository(connectionString, {
      grammarMissionDigestKey: 'grammar-plan-postgres-digest-key-2026-10-01',
      grammarMissionNow: () => appNow,
    });
    const owner = await repository.createTelegramUser(887003, 'PG plan learner');
    await repository.grantDays(887003, 30, owner);
    const authentication = { auth(req, _res, next) { req.user = owner; next(); } };
    const registry = { ...ADAPTIVE_ACTIVITY_REGISTRY,
      activities: ADAPTIVE_ACTIVITY_REGISTRY.activities.filter((activity) =>
        activity.launch.kind === 'grammar_mission') };
    let routeNow = new Date();
    const router = createAdaptiveLearningRoutes({ authentication, db: repository,
      enabled: true, now: () => routeNow,
      executionTokenSecret: 'grammar-plan-execution-secret-32-characters',
      activityRegistry: registry });
    const app = express(); app.use(express.json()); app.use(router);
    app.use((error, _req, res, _next) => res.status(500).json({ error: { code: error.message } }));
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const request = async (_username, pathname, options = {}) => fetch(
      `http://127.0.0.1:${server.address().port}${pathname}`,
      { ...options, headers: { 'Content-Type': 'application/json',
        'X-EasyBoost-Expected-Owner': owner, ...(options.headers || {}) } });
    await completeShortAdaptiveDiagnostic(request, owner, 'pg-plan-owner');
    const goal = await request(owner, '/api/v1/adaptive-learning/goal', {
      method: 'PUT', headers: { 'Idempotency-Key': 'grammar-plan-pg-goal-0001' },
      body: JSON.stringify({ targetExam: 'ege_english', targetScore: 85,
        examDate: '2027-06-01', weeklyMinutes: 300 }),
    });
    assert.equal(goal.status, 201);
    const previewResponse = await request(owner, '/api/v1/adaptive-learning/sessions/preview', {
      method: 'POST', body: JSON.stringify({ durationMinutes: 15 }),
    });
    assert.equal(previewResponse.status, 200);
    const preview = (await previewResponse.json()).preview;
    const candidateSession = createAdaptiveLearningSessionFromPreview(preview, {
      id: crypto.randomUUID(), now: routeNow,
    });
    const session = (await repository.createAdaptiveLearningSession(owner, {
      idempotencyKey: 'grammar-plan-pg-session-0001',
      requestHash: crypto.createHash('sha256').update(JSON.stringify([15, preview.previewFingerprint])).digest('hex'),
      planId: preview.planId, planRevision: preview.planRevision,
      previewFingerprint: preview.previewFingerprint, session: candidateSession, now: routeNow,
    })).session;
    const block = session.blocks[0];
    assert.equal(block.launch.kind, 'grammar_mission');
    const startedResponse = await request(owner, `/api/v1/adaptive-learning/sessions/${session.id}/start`, {
      method: 'POST', headers: { 'Idempotency-Key': 'grammar-plan-pg-start-0001' },
      body: JSON.stringify({ blockId: block.id, expectedRevision: 0 }),
    });
    assert.equal(startedResponse.status, 201);
    const started = await startedResponse.json();
    appNow = Date.now();
    const fixture = grammarMissionFixture(490, appNow);
    await repository.issueGrammarMission(owner, fixture);
    const bind = { sessionId: session.id, blockId: block.id,
      expectedRevision: started.execution.revision, executionClaim: started.executionClaim };
    const binding = await repository.bindGrammarMissionPlan(owner, fixture.manifest.missionId, bind);
    assert.deepEqual(await repository.bindGrammarMissionPlan(owner, fixture.manifest.missionId, bind), binding);
    if (scenario === 'expired') {
      const inspector = new pg.Client({ connectionString });
      await inspector.connect();
      try {
        await inspector.query(`UPDATE adaptive_learning_execution_claims
          SET expires_at = issued_at + interval '1 millisecond' WHERE session_id = $1`, [session.id]);
      } finally { await inspector.end(); }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const firstReceipt = scenario === 'abandoned'
      ? await repository.abandonGrammarMission(owner, fixture.manifest.missionId,
        { expectedMissionRevision: 0 })
      : await repository.completeGrammarMission(owner, scenario === 'partial'
        ? { ...fixture.envelope, terminalReason: 'partial', answers: fixture.envelope.answers.slice(0, 1) }
        : fixture.envelope,
        { resolveItem: fixture.resolveItem });
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, firstReceipt.missionId)).status,
      scenario === 'success' ? 'pending' : 'conflict');
    let receipt = firstReceipt;
    if (scenario !== 'success') {
      let newClaim = started;
      if (scenario === 'expired') {
        routeNow = new Date();
        const retryStart = await request(owner,
          `/api/v1/adaptive-learning/sessions/${session.id}/start`, {
            method: 'POST', headers: { 'Idempotency-Key': 'grammar-plan-pg-start-renew-0001' },
            body: JSON.stringify({ blockId: block.id,
              expectedRevision: started.execution.revision }),
          });
        assert.equal(retryStart.status, 201, JSON.stringify(await retryStart.clone().json()));
        newClaim = await retryStart.json();
      }
      const objective = await repository.getGrammarMissionObjective(owner,
        fixture.manifest.objectiveRef.objectiveId);
      appNow = Date.now();
      const fresh = guidedMissionFixture(491, appNow, objective);
      const parsedFresh = grammarMissionManifestSchema.safeParse(fresh.manifest);
      assert.equal(parsedFresh.success, true, JSON.stringify(parsedFresh.error?.issues));
      await repository.issueGrammarMission(owner, fresh);
      await repository.bindGrammarMissionPlan(owner, fresh.manifest.missionId, {
        sessionId: session.id, blockId: block.id,
        expectedRevision: newClaim.execution.revision, executionClaim: newClaim.executionClaim,
      });
      receipt = await repository.completeGrammarMission(owner, fresh.envelope,
        { resolveItem: fresh.resolveItem });
      assert.equal((await repository.getGrammarMissionPlanStatus(owner, firstReceipt.missionId)).status,
        'conflict');
    }
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, receipt.missionId)).status,
      'pending');
    await repository.purgeExpiredGrammarMissionDetails({ now: receipt.acceptedAt + RETENTION_MS });
    assert.deepEqual((await repository.getGrammarMissionPlanForBlock(owner, session.id, block.id))
      .recordedSupportKinds, []);
    assert.equal((await repository.getGrammarMissionPlanForBlock(owner, session.id, block.id)).receipt.receiptId,
      receipt.receiptId);
    const pending = await repository.listPendingGrammarMissionPlanIntents();
    assert.equal(pending.length, 1);
    const intent = pending[0].intent;
    const direct = scenario === 'success' ? await advanceGrammarFromClient(request, owner, intent) : null;
    if (direct) assert.equal(direct.status, 200);
    await missionPlanWorker(repository, router).runOnce();
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, receipt.missionId)).status, 'applied');
    const advanced = await router.reconcileGrammarMissionPlan(owner, intent);
    if (direct) assert.deepEqual(await direct.json(), advanced);
    assert.equal(advanced.completedBlock.evidenceQuality, 'client_reported');
    const facts = await repository.getGrammarMissionFacts(owner);
    assert.equal(facts.participation.length, ['expired', 'partial'].includes(scenario) ? 2 : 1);
    assert.deepEqual(await repository.getGrammarMissionReceipt(owner, receipt.missionId), receipt);
    const inspect = new pg.Client({ connectionString });
    await inspect.connect();
    try {
      const rows = await inspect.query(`SELECT (SELECT COUNT(*) FROM module_attempts WHERE username = $1) AS attempts,
        (SELECT COUNT(*) FROM adaptive_learning_session_events WHERE username = $1
          AND source_type = 'grammar_mission') AS events`, [owner]);
      assert.equal(Number(rows.rows[0].attempts), 0);
      assert.equal(Number(rows.rows[0].events), 1);
    } finally { await inspect.end(); }
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (repository) await repository.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
  }
});

test('file plan binding advances once and recovers after partial or abandon of the same block', async () => {
  for (const scenario of ['success', 'abandoned', 'partial']) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-plan-advance-'));
  const file = path.join(directory, 'data.json');
  let current = new Date(Date.now() - 10 * 60_000);
  const repository = createFileRepository(file, {
    grammarMissionDigestKey: 'grammar-plan-test-digest-key-2026-10-01',
    grammarMissionNow: () => current.getTime(), adaptiveMutationNow: () => current,
  });
  const owner = await repository.createTelegramUser(887002, 'Plan learner');
  await repository.grantDays(887002, 30, owner);
  const authentication = { auth(req, _res, next) { req.user = owner; next(); } };
  const registry = { ...ADAPTIVE_ACTIVITY_REGISTRY,
    activities: ADAPTIVE_ACTIVITY_REGISTRY.activities.filter((activity) =>
      activity.launch.kind === 'grammar_mission') };
  const router = createAdaptiveLearningRoutes({ authentication, db: repository,
    enabled: true, now: () => current,
    executionTokenSecret: 'grammar-plan-execution-secret-32-characters', activityRegistry: registry });
  const app = express(); app.use(express.json()); app.use(router);
  app.use((error, _req, res, _next) => res.status(500).json({ error: { code: error.message } }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const request = async (_username, pathname, options = {}) => fetch(
    `http://127.0.0.1:${server.address().port}${pathname}`,
    { ...options, headers: { 'Content-Type': 'application/json',
      'X-EasyBoost-Expected-Owner': owner, ...(options.headers || {}) } });
  try {
    await completeShortAdaptiveDiagnostic(request, owner, 'plan-owner');
    const goal = await request(owner, '/api/v1/adaptive-learning/goal', {
      method: 'PUT', headers: { 'Idempotency-Key': 'grammar-plan-goal-0001' },
      body: JSON.stringify({ targetExam: 'ege_english', targetScore: 85,
        examDate: '2027-06-01', weeklyMinutes: 300 }),
    });
    assert.equal(goal.status, 201);
    const previewResponse = await request(owner, '/api/v1/adaptive-learning/sessions/preview', {
      method: 'POST', body: JSON.stringify({ durationMinutes: 15 }),
    });
    assert.equal(previewResponse.status, 200);
    const preview = (await previewResponse.json()).preview;
    const createdResponse = await request(owner, '/api/v1/adaptive-learning/sessions', {
      method: 'POST', headers: { 'Idempotency-Key': 'grammar-plan-session-0001' },
      body: JSON.stringify({ durationMinutes: 15, previewFingerprint: preview.previewFingerprint }),
    });
    assert.equal(createdResponse.status, 201);
    const session = (await createdResponse.json()).session;
    const block = session.blocks[0];
    assert.equal(block.launch.kind, 'grammar_mission');
    const startedResponse = await request(owner, `/api/v1/adaptive-learning/sessions/${session.id}/start`, {
      method: 'POST', headers: { 'Idempotency-Key': 'grammar-plan-start-0001' },
      body: JSON.stringify({ blockId: block.id, expectedRevision: 0 }),
    });
    assert.equal(startedResponse.status, 201);
    const started = await startedResponse.json();
    const fixture = grammarMissionFixture(480, current.getTime());
    await repository.issueGrammarMission(owner, fixture);
    const bind = { sessionId: session.id, blockId: block.id,
      expectedRevision: started.execution.revision, executionClaim: started.executionClaim };
    const original = await repository.bindGrammarMissionPlan(owner, fixture.manifest.missionId, bind);
    assert.deepEqual(await repository.bindGrammarMissionPlan(owner, fixture.manifest.missionId, bind), original);
    await assert.rejects(repository.bindGrammarMissionPlan(owner, fixture.manifest.missionId,
      { ...bind, executionClaim: 'B'.repeat(43) }), { code: 'PLAN_BIND_CONFLICT' });
    let receipt;
    if (scenario !== 'success') {
      const old = scenario === 'abandoned'
        ? await repository.abandonGrammarMission(owner, fixture.manifest.missionId,
          { expectedMissionRevision: 0 })
        : await repository.completeGrammarMission(owner, {
          ...fixture.envelope, terminalReason: 'partial', answers: fixture.envelope.answers.slice(0, 1),
        }, { resolveItem: fixture.resolveItem });
      assert.equal((await repository.getGrammarMissionPlanStatus(owner, old.missionId)).status,
        'conflict');
      const objective = await repository.getGrammarMissionObjective(owner,
        fixture.manifest.objectiveRef.objectiveId);
      const fresh = guidedMissionFixture(481, current.getTime(), objective);
      await repository.issueGrammarMission(owner, fresh);
      await repository.bindGrammarMissionPlan(owner, fresh.manifest.missionId, bind);
      receipt = await repository.completeGrammarMission(owner, fresh.envelope,
        { resolveItem: fresh.resolveItem });
      assert.deepEqual(await repository.getGrammarMissionReceipt(owner, old.missionId), old);
    } else {
      receipt = await repository.completeGrammarMission(owner, fixture.envelope,
        { resolveItem: fixture.resolveItem });
    }
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, receipt.missionId)).status, 'pending');
    await repository.purgeExpiredGrammarMissionDetails({ now: receipt.acceptedAt + RETENTION_MS });
    assert.deepEqual((await repository.getGrammarMissionPlanForBlock(owner, session.id, block.id))
      .recordedSupportKinds, []);
    assert.equal((await repository.getGrammarMissionPlanForBlock(owner, session.id, block.id)).planStatus,
      'pending');
    const pending = await repository.listPendingGrammarMissionPlanIntents();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].intent.summary.grading, 'server_recomputed');
    current = new Date(new Date(started.claimExpiresAt).getTime() + 1_000);
    const intent = pending[0].intent;
    const direct = scenario === 'success' ? await advanceGrammarFromClient(request, owner, intent) : null;
    if (direct) assert.equal(direct.status, 200);
    await missionPlanWorker(repository, router).runOnce();
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, receipt.missionId)).status, 'applied');
    const advanced = await router.reconcileGrammarMissionPlan(owner, intent);
    assert.equal(advanced.completedBlock.evidenceQuality, 'client_reported');
    if (direct) assert.deepEqual(await direct.json(), advanced);
    const replay = await advanceGrammarFromClient(request, owner, intent, 'grammar-client-advance-0002');
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), advanced);
    const conflict = await advanceGrammarFromClient(request, owner,
      { ...intent, expectedRevision: intent.expectedRevision + 1 }, 'grammar-client-advance-0003');
    assert.equal(conflict.status, 409);
    assert.ok((await conflict.json()).error.code);
    assert.deepEqual(await repository.getGrammarMissionReceipt(owner, receipt.missionId), receipt);
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.module_attempts.length, 0);
    assert.equal(disk.adaptive_learning_session_events.filter((event) =>
      event.source_type === 'grammar_mission' && event.source_ref === receipt.receiptId).length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
  }
});

test('owner-locked issue journal preserves the original claim across lost bind response and takeover', async () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value) };
  const sync = { currentOwnerBinding: () => ({ username: 'alice', generation: 4 }),
    ownerAuthSnapshot: () => ({ deleted: false, ownerGeneration: 4 }),
    withDurableOwnerIncarnationLock: async (_guard, action) => action() };
  const locks = { request: async (_name, _options, action) => action({}) };
  const make = (editorId) => createGrammarMissionOutbox({ sync, storage, locks, editorId,
    api: { get: async () => null, post: async () => null } });
  const first = make('first');
  const request = { requestId: '22222222-2222-4222-8222-222222222222',
    objectiveId: 'g3.finished_past_vs_present', mode: 'guided',
    expectedObjectiveRevision: 0, resume: false };
  assert.equal((await first.reserveIssue(request, 0, originalBinding)).ok, true);
  const second = make('second');
  assert.equal((await second.reserveIssue({ ...request, requestId: '33333333-3333-4333-8333-333333333333' },
    1, { ...originalBinding, executionClaim: 'B'.repeat(43) })).code, 'CONFLICT');
  assert.equal((await second.takeoverIssue(1)).ok, true);
  const draft = { missionId: '44444444-4444-4444-8444-444444444444', phase: 'guided_question',
    manifest: { missionId: '44444444-4444-4444-8444-444444444444',
      objectiveRef: { objectiveId: request.objectiveId }, mode: request.mode,
      expectedObjectiveRevision: 0, roleAssignments: [] } };
  assert.equal((await second.commitIssue(request.requestId, draft, 2)).ok, true);
  const pending = await second.inspect();
  assert.deepEqual(pending.active.planBinding.request, originalBinding);
  assert.equal(pending.active.planBinding.status, 'pending');
  assert.equal((await second.confirmPlanBinding(draft.missionId, pending.revision)).ok, true);
  const confirmed = await second.inspect();
  assert.deepEqual(confirmed.active.planBinding, { status: 'bound' });
  assert.equal(JSON.stringify(confirmed).includes(originalBinding.executionClaim), false);
});

test('file receipt keeps immutable grading while projecting unbound plan status and one summary source', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-plan-file-'));
  const file = path.join(directory, 'data.json');
  const repository = createFileRepository(file, {
    grammarMissionDigestKey: 'grammar-plan-test-digest-key-2026-10-01',
    grammarMissionNow: () => 1_000_000,
  });
  try {
    const owner = await repository.createTelegramUser(887001, 'Plan learner');
    const fixture = grammarMissionFixture(470);
    await repository.issueGrammarMission(owner, fixture);
    const receipt = await repository.completeGrammarMission(owner, fixture.envelope,
      { resolveItem: fixture.resolveItem });
    assert.equal(receipt.planSync, 'pending');
    assert.deepEqual(await repository.getGrammarMissionReceipt(owner, fixture.manifest.missionId), receipt);
    assert.equal((await repository.getGrammarMissionPlanStatus(owner, fixture.manifest.missionId)).status,
      'not_applicable');
    assert.deepEqual(await repository.listPendingGrammarMissionPlanIntents(), []);
    const facts = await repository.getGrammarMissionFacts(owner);
    assert.equal(facts.participation.length, 1);
    assert.equal(facts.participation[0].summary.grading, 'server_recomputed');
    assert.equal(facts.participation[0].summary.checkpointAnswered, 4);
    const sources = await repository.getAdaptiveLearningEvidenceSources(owner);
    assert.equal(sources.attempts.length, 1);
    assert.equal(sources.attempts[0].evidence_quality, 'client_reported');
    assert.equal(sources.attempts[0].metadata.grammarMissionSummary.receiptId, receipt.receiptId);
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(disk.module_attempts.length, 0);
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
