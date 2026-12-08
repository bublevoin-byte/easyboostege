import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { readGrammarMissionRolloutConfig } from '../config.js';
import { getGrammarCatalogRuntime, GRAMMAR_CATALOG_RUNTIMES } from '../public/grammar-catalog.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { createGrammarMissionOutbox, grammarMissionOutboxKey } from '../public/grammar-mission-outbox.js';
import { createGrammarMissionRegistry } from '../public/grammar-mission-content.js';
import { createGrammarMissionService, PILOT_GRAMMAR_OBJECTIVE } from '../services/grammar-missions.js';
import { createLocalGrammarMissionTestCatalog } from '../services/grammar-missions-test-catalog.js';
import { createFileRepository } from '../storage/file-repository.js';

const pilot = [{ topicId: 3, objectiveId: 'g3.finished_past_vs_present' }];

test('grammar mission rollout defaults off with only the pilot allowed and no approved catalog pin', () => {
  const rollout = readGrammarMissionRolloutConfig({});
  assert.deepEqual(rollout, { enabled: false, allowlist: pilot, approvedCatalogVersion: '',
    contentMode: 'reviewed', ownerTestPackSha256: '' });
  assert.equal(Object.isFrozen(rollout), true);
  assert.equal(Object.isFrozen(rollout.allowlist), true);
  assert.equal(Object.isFrozen(rollout.allowlist[0]), true);
});

test('explicit pilot rollout parses only the exact topic/objective pair and catalog version', () => {
  const rollout = readGrammarMissionRolloutConfig({
    GRAMMAR_MISSIONS_ENABLED: 'true',
    GRAMMAR_MISSIONS_ALLOWLIST: '3:g3.finished_past_vs_present',
    GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: 'grammar-mission-pilot-v1',
  });
  assert.deepEqual(rollout, { enabled: true, allowlist: pilot,
    approvedCatalogVersion: 'grammar-mission-pilot-v1',
    contentMode: 'reviewed', ownerTestPackSha256: '' });
  assert.deepEqual(readGrammarMissionRolloutConfig({
    GRAMMAR_MISSIONS_ENABLED: '1', GRAMMAR_MISSIONS_ALLOWLIST: '',
  }), { enabled: true, allowlist: [], approvedCatalogVersion: '',
    contentMode: 'reviewed', ownerTestPackSha256: '' });
});

test('unsupported rollout settings fail closed during config parsing', () => {
  for (const value of ['yes', 'TRUE', '2']) {
    assert.throws(() => readGrammarMissionRolloutConfig({ GRAMMAR_MISSIONS_ENABLED: value }),
      /GRAMMAR_MISSIONS_ENABLED must be true, false, 1 or 0/u);
  }
  for (const value of ['4:g3.finished_past_vs_present', '3:g4.other',
    '3:g3.finished_past_vs_present,4:g4.other', ' 3:g3.finished_past_vs_present']) {
    assert.throws(() => readGrammarMissionRolloutConfig({ GRAMMAR_MISSIONS_ALLOWLIST: value }),
      /GRAMMAR_MISSIONS_ALLOWLIST must be empty or/u);
  }
  for (const value of [' grammar-mission-pilot-v1', 'grammar-mission-pilot-v1 ',
    'pilot/v1', 'Актуальная версия']) {
    assert.throws(() => readGrammarMissionRolloutConfig({
      GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: value,
    }), /GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION must be a catalog version/u);
  }
  for (const value of ['', 'OWNER_TEST', 'preview']) {
    if (value === '') continue;
    assert.throws(() => readGrammarMissionRolloutConfig({
      GRAMMAR_MISSIONS_CONTENT_MODE: value,
    }), /GRAMMAR_MISSIONS_CONTENT_MODE must be reviewed or owner_test/u);
  }
  assert.throws(() => readGrammarMissionRolloutConfig({
    GRAMMAR_MISSIONS_OWNER_TEST_PACK_SHA256: 'not-a-digest',
  }), /GRAMMAR_MISSIONS_OWNER_TEST_PACK_SHA256 must be a SHA-256 digest/u);
});

test('the supported legacy grammar snapshot list stays addressable by pinned version and revision', () => {
  assert.deepEqual(GRAMMAR_CATALOG_RUNTIMES.map(({ catalog }) =>
    [catalog.version, catalog.revision]), [
    ['grammar-core-v1', 1], ['grammar-core-v2', 2], ['grammar-core-v3', 3],
    ['grammar-core-v4', 4], ['grammar-core-v5', 5],
  ]);
  for (const { catalog } of GRAMMAR_CATALOG_RUNTIMES) {
    assert.equal(getGrammarCatalogRuntime(catalog.version, catalog.revision)?.catalog, catalog);
    assert.equal(getGrammarCatalogRuntime(catalog.version, catalog.revision + 1), null);
  }
});

test('off → on → off keeps a pending issued answer, one receipt and its history', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-rollout-'));
  const repository = createFileRepository(path.join(directory, 'data.json'), {
    grammarMissionDigestKey: 'grammar-rollout-isolated-digest-key',
  });
  try {
    const owner = await repository.createTelegramUser(9903501, 'Rollout learner');
    const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
      bindHost: '127.0.0.1', enabled: true });
    const request = { requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
      mode: 'guided', expectedObjectiveRevision: 0, resume: false };
    const service = (rollout) => createGrammarMissionService({ db: repository, catalog,
      ...rollout });
    const off = service({ enabled: false });
    assert.equal(off.issuanceAvailable(), false);
    await assert.rejects(off.issue(owner, request), { code: 'ROLLOUT_DISABLED' });
    const on = service({ enabled: true, allowlist: pilot,
      approvedCatalogVersion: catalog.version });
    assert.equal(on.issuanceAvailable(), true);
    const manifest = await on.issue(owner, request);
    const first = manifest.roleAssignments.find((assignment) => assignment.role === 'guided');
    const item = catalog.resolveItem(first.itemRef);
    const answer = { answerId: crypto.randomUUID(), itemRef: first.itemRef,
      questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId,
        first.role, first.order), role: first.role, ordinal: first.order,
      rawAnswer: item.acceptedVariants[0],
      ...(item.responseKind === 'choice' ? { selectedOptionId: item.acceptedVariants[0] } : {}),
      supportEvents: [], action: 'answered', localSequence: 1 };
    const pending = { schemaVersion: 1, missionId: manifest.missionId,
      completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
      terminalReason: 'partial', answers: [answer], supportEvents: [],
      serverToken: manifest.serverToken };
    const values = new Map();
    const storage = { getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
    const sync = { currentOwnerBinding: () => ({ username: owner, generation: 0 }),
      ownerAuthSnapshot: () => ({ ownerGeneration: 0, deleted: false }),
      withDurableOwnerIncarnationLock: (_guard, action) => action() };
    const locks = { request: (_name, _options, action) => action({}) };
    const journal = (editorId, api) => createGrammarMissionOutbox({ sync, storage, locks,
      editorId, api, now: () => Date.now() });
    const queued = journal('before-rollback', { get: async () => { throw Error('offline'); },
      post: async () => { throw Error('offline'); } });
    assert.equal((await queued.start({ missionId: manifest.missionId, manifest,
      phase: 'guided_question', answer: answer.rawAnswer })).ok, true);
    assert.equal((await queued.queueCompletion(pending, (await queued.inspect()).revision)).ok, true);
    assert.equal(JSON.parse(values.get(grammarMissionOutboxKey(owner, 0))).pending[0]
      .envelope.answers[0].rawAnswer, answer.rawAnswer);
    const rolledBack = service({ enabled: false });
    assert.equal(rolledBack.issuanceAvailable(), false);
    assert.equal((await rolledBack.get(owner, manifest.missionId)).manifest.missionId,
      manifest.missionId);
    assert.deepEqual(await rolledBack.issue(owner, request), manifest,
      'exact issue replay survives disabled issuance');
    await assert.rejects(rolledBack.issue(owner, { ...request, requestId: crypto.randomUUID() }),
      { code: 'ACTIVE_MISSION_EXISTS' });
    const resumed = journal('after-rollback', {
      get: async () => { const receipt = await rolledBack.receipt(owner, manifest.missionId);
        if (!receipt) throw { status: 404 }; return { receipt }; },
      post: async (_path, envelope) => ({ receipt: await rolledBack.complete(owner, envelope) }),
    });
    const flushed = await resumed.flush();
    assert.equal(flushed.status, 'confirmed');
    assert.equal((await resumed.inspect()).pending.length, 0);
    const receipt = flushed.receipt;
    assert.equal(receipt.resultKind, 'partial');
    assert.deepEqual(await rolledBack.complete(owner, pending), receipt);
    assert.deepEqual(await rolledBack.receipt(owner, manifest.missionId), receipt);
    assert.equal((await rolledBack.history(owner, { limit: 10 })).items[0].receiptId,
      receipt.receiptId);
    assert.equal((await repository.getGrammarMissionDetail(owner, manifest.missionId))
      .detail.answers[0].rawAnswer, answer.rawAnswer);
    assert.equal((await repository.getGrammarMissionFacts(owner)).participation.length, 1);
  } finally {
    await repository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('new mission availability requires the same exact pin and approved content as issuance', async () => {
  const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const base = { db: {}, catalog, enabled: true };
  for (const rollout of [
    {},
    { allowlist: pilot },
    { allowlist: [], approvedCatalogVersion: catalog.version },
    { allowlist: pilot, approvedCatalogVersion: 'previous-catalog' },
    { allowlist: [{ topicId: 4, objectiveId: PILOT_GRAMMAR_OBJECTIVE }],
      approvedCatalogVersion: catalog.version },
  ]) {
    assert.equal(createGrammarMissionService({ ...base, ...rollout }).issuanceAvailable(), false);
  }
  assert.equal(createGrammarMissionService({ ...base, allowlist: pilot,
    approvedCatalogVersion: catalog.version }).issuanceAvailable(), true);
  assert.equal(createGrammarMissionService({ db: {}, enabled: true, allowlist: pilot,
    approvedCatalogVersion: catalog.version }).issuanceAvailable(), false,
  'production draft remains unavailable even with a matching operator pin');
});

test('invalid unrelated catalog content cannot leave direct issuance open behind a closed Today gate', async () => {
  const approved = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
    bindHost: '127.0.0.1', enabled: true });
  const catalog = createGrammarMissionRegistry({ version: approved.version,
    objectives: structuredClone(approved.objectives),
    forms: structuredClone(approved.forms),
    items: [...structuredClone(approved.items), {
      ...structuredClone(approved.items[0]), itemId: 'g3.unrelated.invalid',
      roleEligibility: ['not_a_role'],
    }],
  });
  const service = createGrammarMissionService({ db: {
    issueGrammarMission: async (_owner, { createManifest }) => createManifest({
      now: Date.now(), objective: null, exposure: [],
    }),
  }, catalog, enabled: true, allowlist: pilot, approvedCatalogVersion: catalog.version });
  assert.equal(service.issuanceAvailable(), false);
  await assert.rejects(service.issue('owner', { requestId: crypto.randomUUID(),
    objectiveId: PILOT_GRAMMAR_OBJECTIVE, mode: 'guided',
    expectedObjectiveRevision: 0, resume: false }), { code: 'CATALOG_UNAVAILABLE' });
});
