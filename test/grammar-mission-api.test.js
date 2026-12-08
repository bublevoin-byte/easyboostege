import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createServer } from 'node:http';
import { createFileRepository } from '../storage/file-repository.js';
import { createGrammarMissionRoutes } from '../routes/grammar-missions.js';
import { createProgressRoutes } from '../routes/progress.js';
import { createGrammarMissionService, PILOT_GRAMMAR_OBJECTIVE } from '../services/grammar-missions.js';
import { createLocalGrammarMissionTestCatalog } from '../services/grammar-missions-test-catalog.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { createGrammarMissionRegistry } from '../public/grammar-mission-content.js';

const testKey = 'grammar-mission-api-isolated-test-digest-key';
const approvedRollout = (catalog) => ({ allowlist: [{ topicId: 3,
  objectiveId: PILOT_GRAMMAR_OBJECTIVE }], approvedCatalogVersion: catalog.version });

async function fixture(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-api-'));
  let now = Date.now();
  const db = createFileRepository(path.join(directory, 'data.json'), {
    grammarMissionDigestKey: testKey, grammarMissionNow: () => now,
  });
  const alice = await db.createTelegramUser(990001, 'Alice');
  const bob = await db.createTelegramUser(990002, 'Bob');
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const service = createGrammarMissionService({ db, catalog, enabled: true,
    ...approvedRollout(catalog), now: () => now });
  let accessAllowed = true;
  const app = express();
  app.use(express.json());
  const authentication = { auth: (req, res, next) => {
      const username = req.get('x-test-user');
      if (!username) return res.status(401).json({ error: { code: 'SESSION_REVOKED' } });
      req.user = username;
      return next();
    } };
  app.use(createGrammarMissionRoutes({ service, authentication,
    access: { requireActiveSubscription: (req, res, next) => accessAllowed ? next()
      : res.status(403).json({ error: { code: 'ACCESS_REQUIRED' } }) },
  }));
  app.use(createProgressRoutes({ authentication, db }));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, user = alice, body) => {
    const response = await fetch(origin + url, { method, headers: {
      'content-type': 'application/json', 'x-test-user': user,
      'x-easyboost-expected-owner': user,
    }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: await response.json() };
  };
  try { await run({ db, call, alice, bob, catalog, service,
    setAccess: (allowed) => { accessAllowed = allowed; }, tick: (delta) => { now += delta; } }); }
  finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(directory, { recursive: true, force: true });
  }
}

test('approved local catalog issues a full reserved form; replay, conflict, read and owner gates', async () => {
  await fixture(async ({ db, call, alice, bob, catalog, tick }) => {
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false };
    const first = await call('POST', '/api/v1/grammar/missions', alice, request);
    assert.equal(first.status, 201);
    assert.equal(first.body.manifest.roleAssignments.length, 4);
    assert.notDeepEqual(first.body.manifest.roleAssignments.map((entry) => entry.itemRef.itemId),
      catalog.forms.find((form) => form.formId === 'g3.form.initial.a')
        .roleAssignments.map((entry) => entry.itemRef.itemId));
    assert.equal(first.body.manifest.issuedAt + 7 * 86_400_000, first.body.manifest.expiresAt);
    assert.equal((await call('GET', '/api/v1/grammar/catalog')).body.items.length, 54);
    assert.deepEqual((await call('POST', '/api/v1/grammar/missions', alice, request)).body, first.body);
    const conflict = await call('POST', '/api/v1/grammar/missions', alice,
      { ...request, requestId: crypto.randomUUID() });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.error.code, 'ACTIVE_MISSION_EXISTS');
    assert.equal(conflict.body.active.manifest.serverToken, undefined);
    const active = await call('GET', '/api/v1/grammar/missions/active');
    assert.equal(active.status, 200);
    assert.equal(active.body.active.missionId, first.body.manifest.missionId);
    assert.equal(active.body.active.recovery, 'ORIGINAL_LOCAL_JOURNAL_REQUIRED');
    assert.equal(active.body.active.catalogVersion, first.body.manifest.catalogVersion);
    assert.equal(active.body.active.serverToken, undefined);
    assert.equal(active.body.active.manifest, undefined);
    assert.deepEqual((await call('GET', '/api/v1/grammar/missions/active', bob)).body, { active: null });
    const read = await call('GET', `/api/v1/grammar/missions/${first.body.manifest.missionId}`);
    assert.equal(read.body.manifest.serverToken, undefined);
    assert.equal(read.body.recovery, 'ORIGINAL_LOCAL_JOURNAL_REQUIRED');
    assert.equal((await call('GET', `/api/v1/grammar/missions/${first.body.manifest.missionId}`, bob)).status, 404);
    tick(8 * 86_400_000);
    assert.equal((await call('GET', `/api/v1/grammar/missions/${first.body.manifest.missionId}`)).body.status,
      'expired');
    assert.equal((await call('GET', '/api/v1/grammar/missions/active')).body.active.status, 'expired');
    assert.equal((await db.getGrammarMissionExposure(alice, PILOT_GRAMMAR_OBJECTIVE)).length, 4);
    assert.equal(catalog.resolveItem(first.body.manifest.roleAssignments[0].itemRef).review.status, 'approved');
  });
});

test('server rollout and production draft approval fail closed', async () => {
  await fixture(async ({ db, alice, call, catalog }) => {
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false };
    assert.equal((await call('POST', '/api/v1/grammar/missions', alice,
      { ...request, mode: 'delayed' })).body.error.code, 'NOT_DUE');
    assert.equal((await call('POST', '/api/v1/grammar/missions', alice,
      { ...request, objectiveId: 'g4.other' })).body.error.code, 'ROLLOUT_DISABLED');
    await assert.rejects(createGrammarMissionService({ db, enabled: false }).issue(alice, request),
      { code: 'ROLLOUT_DISABLED' });
    await assert.rejects(createGrammarMissionService({ db, enabled: true,
      allowlist: approvedRollout(catalog).allowlist }).issue(alice, request),
      { code: 'ROLLOUT_DISABLED' });
    await assert.rejects(createGrammarMissionService({ db, enabled: true,
      allowlist: approvedRollout(catalog).allowlist,
      approvedCatalogVersion: 'grammar-mission-pilot-v1' }).issue(alice, request),
      { code: 'CATALOG_UNAVAILABLE' });
    assert.equal(createLocalGrammarMissionTestCatalog({ nodeEnv: 'production',
      bindHost: '127.0.0.1', enabled: true }), null);
  });
});

test('catalog read omits draft forms and their otherwise approved items', () => {
  const approved = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const source = { version: approved.version, objectives: structuredClone(approved.objectives),
    items: structuredClone(approved.items), forms: structuredClone(approved.forms) };
  const withheld = source.forms.find((form) => form.formId === 'g3.form.initial.a');
  withheld.review.status = 'draft';
  const catalog = createGrammarMissionRegistry(source);
  const service = createGrammarMissionService({ db: {}, catalog, enabled: true });
  const response = service.catalog();
  assert.equal(response.forms.some((form) => form.formId === withheld.formId), false);
  assert.equal(response.items.some((item) => item.itemId === withheld.roleAssignments[0].itemRef.itemId), false);
  assert.equal(response.forms.length > 0, true);
});

test('independent stage blocks a new initial and keeps guided teaching checkpoint-free', async () => {
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const serverNow = 1_000_000_000;
  const state = { revision: 2, evidenceStage: 'independent',
    lastInitialIssuedAt: serverNow - 2 * 86_400_000 };
  const db = { issueGrammarMission: async (_owner, { createManifest }) =>
    createManifest({ now: serverNow, objective: state, exposure: [] }),
  getGrammarMissionObjective: async () => state,
  getGrammarMissionHistory: async () => ({ items: [], nextCursor: null }),
  getGrammarMissionExposure: async () => [] };
  const service = createGrammarMissionService({ db, catalog, enabled: true,
    ...approvedRollout(catalog), now: () => serverNow });
  const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
    expectedObjectiveRevision: state.revision, resume: false };
  await assert.rejects(service.issue('owner', { ...request, mode: 'initial' }),
    { code: 'ALREADY_INDEPENDENT' });
  const guided = await service.issue('owner', { ...request, mode: 'guided' });
  assert.equal(guided.checkpointKind, null);
  assert.equal(guided.checkpointUnavailableReason, 'already_independent');
  assert.equal((await service.objectives('owner'))[0].initialUnavailableReason, 'ALREADY_INDEPENDENT');
});

test('guided form atomically includes a fresh initial block and remains readable after rollback', async () => {
  await fixture(async ({ db, alice, catalog }) => {
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'guided', expectedObjectiveRevision: 0, resume: false };
    const live = createGrammarMissionService({ db, catalog, enabled: true,
      ...approvedRollout(catalog) });
    const manifest = await live.issue(alice, request);
    assert.equal(manifest.checkpointKind, 'initial');
    assert.equal(manifest.roleAssignments.length, 16);
    assert.equal(new Set(manifest.roleAssignments.map((entry) => entry.familyId)).size, 16);
    assert.deepEqual(manifest.roleAssignments.map((entry) => entry.order),
      Array.from({ length: 16 }, (_, index) => index));
    const rollback = createGrammarMissionService({ db, catalog, enabled: false });
    assert.equal(rollback.catalog().items.length, 54);
    assert.equal((await rollback.get(alice, manifest.missionId)).manifest.serverToken, undefined);
    assert.deepEqual(await rollback.issue(alice, request), manifest);
    await assert.rejects(rollback.issue(alice, { ...request, requestId: crypto.randomUUID() }),
      { code: 'ACTIVE_MISSION_EXISTS' });
  });
});

function completionFor(manifest, catalog, terminalReason = 'completed') {
  const answers = manifest.roleAssignments.filter((assignment) => assignment.role !== 'worked')
    .map((assignment, localSequence) => {
      const item = catalog.resolveItem(assignment.itemRef);
      const correct = item.acceptedVariants[0];
      return { answerId: crypto.randomUUID(), itemRef: assignment.itemRef,
        questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId || manifest.localMissionId,
          assignment.role, assignment.order), role: assignment.role, ordinal: assignment.order,
        rawAnswer: correct, ...(item.responseKind === 'choice' ? { selectedOptionId: correct } : {}),
        supportEvents: [], action: 'answered', localSequence: localSequence + 1 };
    });
  return { schemaVersion: 1, missionId: manifest.missionId || manifest.localMissionId,
    completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
    terminalReason, answers, supportEvents: [],
    ...(manifest.offlineTraining ? { offlineTraining: true, localManifest: manifest }
      : { serverToken: manifest.serverToken }) };
}

test('completion route regrades, exactly replays and exposes owner-bound receipt after rollout rollback', async () => {
  await fixture(async ({ db, call, alice, bob, catalog, setAccess }) => {
    const issued = await call('POST', '/api/v1/grammar/missions', alice, {
      requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false });
    const manifest = issued.body.manifest;
    const envelope = completionFor(manifest, catalog);
    const url = `/api/v1/grammar/missions/${manifest.missionId}`;
    assert.equal((await call('GET', `${url}/receipt`)).status, 404);
    assert.equal((await call('POST', `${url}/completions`, bob, envelope)).body.error.code,
      'MISSION_NOT_FOUND');
    assert.equal((await call('POST', `${url}/completions`, alice,
      { ...envelope, correct: true })).status, 400);
    const first = await call('POST', `${url}/completions`, alice, envelope);
    assert.equal(first.status, 200);
    assert.equal(first.body.receipt.resultKind, 'independent_pass');
    assert.equal(first.body.receipt.canonicalOutcomes.length, 4);
    assert.equal(first.body.receipt.canonicalOutcomes.every((row) => row.correct), true);
    assert.deepEqual((await call('POST', `${url}/completions`, alice, envelope)).body, first.body);
    assert.equal((await call('POST', `${url}/completions`, alice,
      { ...envelope, answers: envelope.answers.map((answer, index) => index ? answer
        : { ...answer, action: 'dont_know', rawAnswer: undefined,
          selectedOptionId: undefined }) })).body.error.code, 'PAYLOAD_CONFLICT');
    assert.equal((await db.getGrammarMissionFacts(alice)).participation.length, 1);
    const rollback = createGrammarMissionService({ db, catalog, enabled: false });
    assert.deepEqual(await rollback.receipt(alice, manifest.missionId), first.body.receipt);
    assert.deepEqual((await call('GET', `${url}/receipt`)).body.receipt, first.body.receipt);
    assert.equal((await call('GET', `${url}/receipt`, bob)).status, 404);
    setAccess(false);
    assert.equal((await call('GET', `${url}/receipt`)).status, 403);
    assert.equal((await call('POST', `${url}/completions`, alice, envelope)).status, 403);
  });
});

test('partial, expiry, abandon and late completion preserve terminal practice without a reward', async () => {
  await fixture(async ({ db, call, alice, catalog, tick }) => {
    const issue = async (revision, mode = 'guided') => (await call('POST', '/api/v1/grammar/missions', alice, {
      requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode, expectedObjectiveRevision: revision, resume: false })).body.manifest;
    const first = await issue(0);
    const partial = completionFor(first, catalog, 'partial');
    partial.answers = partial.answers.slice(0, 1);
    const firstUrl = `/api/v1/grammar/missions/${first.missionId}`;
    const saved = await call('POST', `${firstUrl}/completions`, alice, partial);
    assert.equal(saved.body.receipt.resultKind, 'partial');
    assert.equal((await db.getGrammarMissionFacts(alice)).participation[0].rewardEligible, false);
    assert.equal((await db.getGrammarMissionDetail(alice, first.missionId)).detail.answers.length, 1);
    const nextRevision = saved.body.receipt.objectiveRevision;
    const second = await issue(nextRevision);
    tick(8 * 86_400_000);
    const secondUrl = `/api/v1/grammar/missions/${second.missionId}`;
    const expired = await call('POST', `${secondUrl}/completions`, alice,
      completionFor(second, catalog));
    assert.equal(expired.body.receipt.resultKind, 'expired_practice');
    assert.equal((await db.getGrammarMissionFacts(alice)).participation
      .find((fact) => fact.missionId === second.missionId).rewardEligible, true);
    const third = await issue(expired.body.receipt.objectiveRevision);
    const thirdUrl = `/api/v1/grammar/missions/${third.missionId}`;
    assert.equal((await call('POST', `${thirdUrl}/abandon`, alice,
      { expectedMissionRevision: 1 })).body.error.code, 'STALE_MISSION_REVISION');
    const abandoned = await call('POST', `${thirdUrl}/abandon`, alice,
      { expectedMissionRevision: 0 });
    assert.equal(abandoned.body.receipt.resultKind, 'partial');
    assert.equal(abandoned.body.receipt.participationFactId, null);
    assert.deepEqual((await call('POST', `${thirdUrl}/abandon`, alice,
      { expectedMissionRevision: 0 })).body, abandoned.body);
    assert.equal((await call('POST', `${thirdUrl}/completions`, alice,
      completionFor(third, catalog))).body.error.code, 'ALREADY_COMPLETED');
    assert.equal((await db.getGrammarMissionDetail(alice, third.missionId)).resultCode,
      'UNKNOWN_LOCAL_HISTORY');
  });
});

test('offline completion accepts only an approved guided plan and no independent roles', async () => {
  await fixture(async ({ db, call, alice, catalog }) => {
    const issued = await call('POST', '/api/v1/grammar/missions', alice, {
      requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false });
    const initial = issued.body.manifest;
    const form = catalog.forms.find((candidate) => candidate.mode === 'guided');
    const localManifest = { schemaVersion: 1, localMissionId: crypto.randomUUID(),
      offlineTraining: true, objectiveRef: form.objectiveRef, topicId: 3,
      policyVersion: 'grammar-missions-v1', catalogVersion: catalog.version,
      mode: 'offlineTraining', checkpointKind: null, issuedAt: Date.now(),
      roleAssignments: structuredClone(form.roleAssignments), manifestDigest: 'a'.repeat(64) };
    const envelope = completionFor(localManifest, catalog);
    const url = `/api/v1/grammar/missions/${localManifest.localMissionId}/completions`;
    const forged = structuredClone(envelope);
    forged.localManifest.roleAssignments[0].itemRef.itemId = catalog.forms
      .find((candidate) => candidate.mode === 'initial').roleAssignments[0].itemRef.itemId;
    assert.equal((await call('POST', url, alice, forged)).body.error.code, 'CATALOG_UNAVAILABLE');
    const checkpoint = structuredClone(envelope);
    checkpoint.localManifest.roleAssignments[0].role = 'initial';
    assert.equal((await call('POST', url, alice, checkpoint)).status, 400);
    const accepted = await call('POST', url, alice, envelope);
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.receipt.resultKind, 'guided');
    assert.equal((await db.getGrammarMissionFacts(alice)).participation[0].rewardEligible, true);
    const stale = await call('POST', `/api/v1/grammar/missions/${initial.missionId}/completions`, alice,
      completionFor(initial, catalog));
    assert.equal(stale.body.receipt.resultKind, 'partial');
    assert.equal((await db.getGrammarMissionDetail(alice, initial.missionId)).resultCode,
      'STALE_EVIDENCE');
    assert.equal(stale.body.receipt.evidenceStage, 'learning');
    const staleFact = (await db.getGrammarMissionFacts(alice)).participation
      .find((fact) => fact.missionId === initial.missionId);
    assert.equal(staleFact.resultKind, 'partial');
    assert.equal(staleFact.rewardEligible, false);
  });
});

test('completion route rejects altered identity, answer refs, support journal and path mismatch', async () => {
  await fixture(async ({ call, alice, catalog }) => {
    const issued = await call('POST', '/api/v1/grammar/missions', alice, {
      requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false });
    const manifest = issued.body.manifest;
    const envelope = completionFor(manifest, catalog);
    const url = `/api/v1/grammar/missions/${manifest.missionId}/completions`;
    const changed = [
      { ...envelope, serverToken: 'x'.repeat(43) },
      { ...envelope, manifestDigest: 'f'.repeat(64) },
      { ...envelope, answers: envelope.answers.map((answer, index) => index ? answer
        : { ...answer, itemRef: { ...answer.itemRef, itemRevision: answer.itemRef.itemRevision + 1 } }) },
      { ...envelope, supportEvents: [{ eventId: crypto.randomUUID(), kind: 'rule',
        questionInstanceId: crypto.randomUUID() }] },
    ];
    for (const tampered of changed) {
      assert.equal((await call('POST', url, alice, tampered)).status, 400);
    }
    assert.equal((await call('POST', `/api/v1/grammar/missions/${crypto.randomUUID()}/completions`,
      alice, envelope)).status, 400);
    const good = await call('POST', url, alice, envelope);
    assert.equal(good.status, 200);
  });
});

test('an issued mission completes after issuance rollout is disabled', async () => {
  await fixture(async ({ call, db, alice, catalog }) => {
    const issued = await call('POST', '/api/v1/grammar/missions', alice, {
      requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false });
    const envelope = completionFor(issued.body.manifest, catalog);
    const rollback = createGrammarMissionService({ db, catalog, enabled: false });
    const receipt = await rollback.complete(alice, envelope);
    assert.equal(receipt.resultKind, 'independent_pass');
    assert.deepEqual(await rollback.complete(alice, envelope), receipt);
  });
});

test('real generic attempt route rejects forged mission facts and preserves legacy grammar', async () => {
  await fixture(async ({ db, call, alice }) => {
    const legacy = { owner: alice, id: crypto.randomUUID(), module: 'grammar',
      activity: 'grammar_forms_topic_3', score: 1, maxScore: 2,
      metadata: { mode: 'practice' } };
    const forgedActivity = { ...legacy, id: crypto.randomUUID(),
      activity: 'grammar-mission-summary-v1' };
    const forgedMetadata = { ...legacy, id: crypto.randomUUID(),
      metadata: { origin: 'grammar-mission-summary-v1', rewardEligible: true } };
    for (const attempt of [forgedActivity, forgedMetadata]) {
      const response = await call('POST', '/api/v1/module-attempts', alice, attempt);
      assert.equal(response.status, 400);
      assert.equal(response.body.error.code, 'VALIDATION_ERROR');
      assert.equal(await db.getModuleAttempt(alice, attempt.id), null);
    }
    assert.equal((await db.getGrammarMissionFacts(alice)).participation.length, 0);
    const accepted = await call('POST', '/api/v1/module-attempts', alice, legacy);
    assert.equal(accepted.status, 201);
    assert.equal((await db.getModuleAttempt(alice, legacy.id)).activity, legacy.activity);
  });
});

test('legacy progress and a high-scoring grammar attempt cannot mint pilot objective evidence', async () => {
  await fixture(async ({ db, call, alice }) => {
    const legacy = await call('POST', '/api/v1/progress', alice, {
      gram: { 3: { st: 3, pct: 100 } },
    });
    assert.equal(legacy.status, 200);
    const attempt = await call('POST', '/api/v1/module-attempts', alice, {
      owner: alice, id: crypto.randomUUID(), module: 'grammar',
      activity: 'grammar_forms_topic_3', score: 16, maxScore: 16,
      metadata: { mode: 'topic_practice', objectiveId: PILOT_GRAMMAR_OBJECTIVE },
    });
    assert.equal(attempt.status, 201);
    assert.equal(await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE), null);
    assert.equal((await call('GET', '/api/v1/grammar/objectives', alice)).body.items[0]
      .evidenceStage, 'unseen');
  });
});

test('server quota and expected revision apply after an abandoned reservation', async () => {
  await fixture(async ({ db, alice, catalog }) => {
    const service = createGrammarMissionService({ db, catalog, enabled: true,
      ...approvedRollout(catalog) });
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'initial', expectedObjectiveRevision: 0, resume: false };
    const manifest = await service.issue(alice, request);
    await db.abandonGrammarMission(alice, manifest.missionId, { expectedMissionRevision: 0 });
    await assert.rejects(service.issue(alice, { ...request, requestId: crypto.randomUUID() }),
      { code: 'STALE_EVIDENCE' });
    const state = await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE);
    await assert.rejects(service.issue(alice, { ...request, requestId: crypto.randomUUID(),
      expectedObjectiveRevision: state.revision }), { code: 'INITIAL_QUOTA' });
    await assert.rejects(service.issue(alice, { ...request, requestId: crypto.randomUUID(),
      expectedObjectiveRevision: state.revision, resume: true }), { code: 'MISSION_NOT_FOUND' });
  });
});

test('guided teaching can repeat after exposure while the initial quota stays closed', async () => {
  await fixture(async ({ db, alice, catalog }) => {
    const service = createGrammarMissionService({ db, catalog, enabled: true,
      ...approvedRollout(catalog) });
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'guided', expectedObjectiveRevision: 0, resume: false };
    const first = await service.issue(alice, request);
    await db.abandonGrammarMission(alice, first.missionId, { expectedMissionRevision: 0 });
    const state = await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE);
    const repeated = await service.issue(alice, { ...request, requestId: crypto.randomUUID(),
      expectedObjectiveRevision: state.revision });
    assert.equal(repeated.checkpointKind, null);
    assert.equal(repeated.checkpointUnavailableReason, 'quota');
    assert.equal(repeated.roleAssignments.length, 12);
    assert.equal(repeated.roleAssignments[0].familyId, first.roleAssignments[0].familyId);
  });
});

test('maintenance uses fresh shared recall families and obeys server due, teaching and stage', async () => {
  const serverNow = 1_000_000_000;
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  let state = { revision: 5, evidenceStage: 'independent',
    scheduleDueAt: serverNow - 1, lastRecordedTeachingAt: serverNow - 2 * 86_400_000,
    retryNotBefore: null };
  const exposure = [];
  const requests = new Map();
  const db = { issueGrammarMission: async (_owner, { requestId, createManifest }) => {
    if (requests.has(requestId)) return requests.get(requestId);
    const manifest = createManifest({ now: serverNow, objective: state, exposure });
    requests.set(requestId, manifest);
    exposure.push(...manifest.roleAssignments.map((entry) => ({ familyId: entry.familyId })));
    return manifest;
  } };
  const service = createGrammarMissionService({ db, catalog, enabled: true,
    ...approvedRollout(catalog) });
  const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
    mode: 'delayed', expectedObjectiveRevision: 5, resume: false };
  const delayed = await service.issue('owner', request);
  assert.equal(delayed.checkpointKind, 'delayed');
  assert.deepEqual(await service.issue('owner', request), delayed);
  state = { ...state, evidenceStage: 'recall_5' };
  await assert.rejects(service.issue('owner', { ...request, requestId: crypto.randomUUID(),
    mode: 'delayed' }), { code: 'NOT_DUE' });
  const maintenance = await service.issue('owner', { ...request, requestId: crypto.randomUUID(),
    mode: 'maintenance' });
  assert.equal(maintenance.checkpointKind, 'maintenance');
  assert.equal(maintenance.roleAssignments.length, 3);
  assert.equal(maintenance.roleAssignments.some((entry) =>
    delayed.roleAssignments.some((old) => old.familyId === entry.familyId)), false);
  for (let index = 0; index < 8; index += 1) {
    await service.issue('owner', { ...request, requestId: crypto.randomUUID(), mode: 'maintenance' });
  }
  await assert.rejects(service.issue('owner', { ...request, requestId: crypto.randomUUID(),
    mode: 'maintenance' }), { code: 'CONTENT_EXHAUSTED' });
  state = { ...state, scheduleDueAt: serverNow + 1 };
  await assert.rejects(service.issue('owner', { ...request, requestId: crypto.randomUUID(),
    mode: 'maintenance' }), { code: 'NOT_DUE' });
  state = { ...state, scheduleDueAt: serverNow - 1, lastRecordedTeachingAt: serverNow - 1 };
  await assert.rejects(service.issue('owner', { ...request, requestId: crypto.randomUUID(),
    mode: 'maintenance' }), { code: 'NOT_DUE' });
});

test('objective recall availability follows server time across a retry boundary', async () => {
  let serverNow = 1_000_000_000;
  const eligibleAt = serverNow + 3_600_000;
  const state = { revision: 3, evidenceStage: 'independent',
    scheduleDueAt: serverNow - 1, lastRecordedTeachingAt: serverNow - 2 * 86_400_000,
    retryNotBefore: eligibleAt };
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const service = createGrammarMissionService({ db: {
    getGrammarMissionObjective: async () => state,
    getGrammarMissionHistory: async () => ({ items: [], nextCursor: null }),
    getGrammarMissionExposure: async () => [],
  }, catalog, enabled: true, ...approvedRollout(catalog), now: () => serverNow });
  const before = (await service.objectives('owner'))[0];
  assert.equal(before.reviewStatus, 'retry_due');
  assert.equal(before.recallEligibleAt, eligibleAt);
  assert.equal(before.recallAvailable, false);
  serverNow = eligibleAt;
  const at = (await service.objectives('owner'))[0];
  assert.equal(at.reviewStatus, 'retry_due');
  assert.equal(at.recallAvailable, true);
});

test('objective weakness uses only recent confirmed unassisted known checkpoint errors', async () => {
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const outcome = (diagnosis, assisted = false, correct = false) => ({
    role: 'initial', diagnosis, assisted, correct,
  });
  const row = (resultKind, outcomes) => ({ receipt: { resultKind, catalogVersion: catalog.version,
    objectiveRef: { objectiveId: PILOT_GRAMMAR_OBJECTIVE }, canonicalOutcomes: outcomes } });
  let rows = [row('independent_fail', [outcome('possible_typo')])];
  const service = createGrammarMissionService({ db: {
    getGrammarMissionObjective: async () => null,
    getGrammarMissionHistory: async () => ({ items: rows.slice(0, 20), nextCursor: null }),
    getGrammarMissionExposure: async () => [],
  }, catalog, enabled: true, ...approvedRollout(catalog), now: () => 1_000_000_000 });
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
  rows = [row('assisted_checkpoint', [outcome('known_error', true)])];
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
  rows = [row('expired', [outcome('known_error')])];
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
  rows = [row('independent_fail', [outcome('known_error')])];
  rows[0].receipt.catalogVersion = 'old-catalog';
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
  rows = [row('independent_fail', [outcome('known_error')])];
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, true);
  rows = [row('independent_pass', [outcome(null, false, true)]), ...rows];
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
  rows = Array.from({ length: 20 }, () => row('guided', []));
  rows.push(row('independent_fail', [outcome('known_error')]));
  assert.equal((await service.objectives('owner'))[0].practiceRecommended, false);
});

test('real file repository advances through delayed checks into a fresh maintenance issue', async () => {
  await fixture(async ({ db, alice, catalog, tick }) => {
    const service = createGrammarMissionService({ db, catalog, enabled: true,
      ...approvedRollout(catalog) });
    const seen = new Set();
    const complete = async (manifest) => {
      const role = manifest.checkpointKind;
      const answers = manifest.roleAssignments.map((entry, ordinal) => {
        const item = catalog.resolveItem(entry.itemRef);
        const rawAnswer = item.acceptedVariants[0];
        return { answerId: crypto.randomUUID(), itemRef: entry.itemRef,
          questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId, role, ordinal),
          role, ordinal, rawAnswer,
          ...(item.responseKind === 'choice' ? { selectedOptionId: rawAnswer } : {}),
          supportEvents: [], action: 'answered', localSequence: ordinal + 1 };
      });
      return db.completeGrammarMission(alice, { schemaVersion: 1, missionId: manifest.missionId,
        completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
        serverToken: manifest.serverToken, terminalReason: 'completed', answers, supportEvents: [] },
      { resolveItem: (ref) => catalog.resolveItem(ref) });
    };
    let state = await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE);
    let manifest = await service.issue(alice, { requestId: crypto.randomUUID(),
      objectiveId: PILOT_GRAMMAR_OBJECTIVE, mode: 'initial',
      expectedObjectiveRevision: state?.revision || 0, resume: false });
    assert.equal((await complete(manifest)).evidenceStage, 'independent');
    for (let index = 1; index <= 5; index += 1) {
      state = await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE);
      await assert.rejects(service.issue(alice, { requestId: crypto.randomUUID(),
        objectiveId: PILOT_GRAMMAR_OBJECTIVE, mode: 'delayed',
        expectedObjectiveRevision: state.revision, resume: false }), { code: 'NOT_DUE' });
      tick(state.scheduleDueAt - manifest.issuedAt);
      manifest = await service.issue(alice, { requestId: crypto.randomUUID(),
        objectiveId: PILOT_GRAMMAR_OBJECTIVE, mode: 'delayed',
        expectedObjectiveRevision: state.revision, resume: false });
      for (const assignment of manifest.roleAssignments) {
        assert.equal(seen.has(assignment.familyId), false);
        seen.add(assignment.familyId);
      }
      assert.equal((await complete(manifest)).evidenceStage, `recall_${index}`);
    }
    state = await db.getGrammarMissionObjective(alice, PILOT_GRAMMAR_OBJECTIVE);
    tick(state.scheduleDueAt - manifest.issuedAt);
    const maintenance = await service.issue(alice, { requestId: crypto.randomUUID(),
      objectiveId: PILOT_GRAMMAR_OBJECTIVE, mode: 'maintenance',
      expectedObjectiveRevision: state.revision, resume: false });
    assert.equal(maintenance.roleAssignments.length, 3);
    assert.equal(maintenance.roleAssignments.every((entry) => !seen.has(entry.familyId)), true);
  });
});
