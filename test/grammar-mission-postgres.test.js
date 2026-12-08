import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import pg from 'pg';
import { createPostgresRepository } from '../storage/postgres-repository.js';
import { createFileRepository } from '../storage/file-repository.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { assertGrammarMissionRepositoryContract, grammarMissionFixture } from './support/grammar-mission-repository-contract.js';

const connectionString = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));
const digestKey = 'grammar-postgres-test-key-of-at-least-32-characters';

async function withGrammarDatabase(run, repositoryOptions = {}) {
  const schema = `grammar_adapter_${crypto.randomBytes(8).toString('hex')}`;
  const admin = new pg.Client({ connectionString });
  await admin.connect();
  let repository;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    const scoped = new URL(connectionString);
    scoped.searchParams.set('options', `-csearch_path=${schema}`);
    const scopedUrl = scoped.toString();
    const client = new pg.Client({ connectionString: scopedUrl });
    await client.connect();
    try {
      const files = (await fs.readdir(migrationsDirectory))
        .filter((name) => /^\d+.*\.sql$/u.test(name))
        .sort();
      for (const file of files) await client.query(await fs.readFile(path.join(migrationsDirectory, file), 'utf8'));
      await client.query(`INSERT INTO users (username, telegram_id) VALUES
        ('grammar-owner', 900001), ('grammar-other', 900002)`);
    } finally {
      await client.end();
    }
    repository = createPostgresRepository(scopedUrl, {
      grammarMissionDigestKey: digestKey, grammarMissionNow: () => 1_000_000,
      ...repositoryOptions,
    });
    await run(repository, scopedUrl);
  } finally {
    if (repository) await repository.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

test('PostgreSQL adapter satisfies the shared grammar mission contract', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  await assertGrammarMissionRepositoryContract(repository, 'grammar-owner', 'grammar-other');
}));

test('file and PostgreSQL return the same canonical result and millisecond dates', {
  skip: !connectionString,
}, async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-parity-'));
  const file = path.join(directory, 'data.json');
  const fileRepository = createFileRepository(file, {
    grammarMissionDigestKey: digestKey, grammarMissionNow: () => 1_000_000,
  });
  try {
    const fileOwner = await fileRepository.createTelegramUser(991001, 'Parity');
    await withGrammarDatabase(async (postgresRepository, scopedUrl) => {
      const fixture = grammarMissionFixture(350);
      const fileManifest = await fileRepository.issueGrammarMission(fileOwner, fixture);
      const pgManifest = await postgresRepository.issueGrammarMission('grammar-owner', fixture);
      assert.deepEqual(pgManifest, fileManifest);
      const options = { resolveItem: fixture.resolveItem };
      const fileReceipt = await fileRepository.completeGrammarMission(fileOwner,
        fixture.envelope, options);
      const pgReceipt = await postgresRepository.completeGrammarMission('grammar-owner',
        fixture.envelope, options);

      // Only server-created UUIDs differ. The signed payload digest and every
      // instructional, reward, and time field must match exactly.
      for (const receipt of [fileReceipt, pgReceipt]) {
        assert.match(receipt.receiptId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
        assert.match(receipt.participationFactId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
        assert.equal(typeof receipt.acceptedAt, 'number');
        assert.equal(Number.isSafeInteger(receipt.acceptedAt), true);
        assert.equal(receipt.acceptedAt, 1_000_000);
        assert.equal(typeof receipt.eligibleAt, 'number');
        assert.equal(Number.isSafeInteger(receipt.eligibleAt), true);
        assert.equal(receipt.eligibleAt, 87_400_000);
      }
      assert.equal(pgReceipt.payloadDigest, fileReceipt.payloadDigest);
      const normalized = (receipt) => ({ ...receipt,
        receiptId: '<server receipt UUID>', participationFactId: '<server fact UUID>' });
      assert.deepEqual(normalized(pgReceipt), normalized(fileReceipt));
      for (const [repository, owner, receipt] of [
        [fileRepository, fileOwner, fileReceipt],
        [postgresRepository, 'grammar-owner', pgReceipt],
      ]) {
        const facts = await repository.getGrammarMissionFacts(owner);
        assert.equal(facts.participation.length, 1);
        assert.equal(facts.participation[0].id, receipt.participationFactId);
        assert.equal(facts.participation[0].receiptId, receipt.receiptId);
        assert.equal(facts.participation[0].completedAt, receipt.acceptedAt);
        assert.equal(facts.unlocks.length, 1);
        assert.equal(facts.unlocks[0].receiptId, receipt.receiptId);
        assert.equal(facts.unlocks[0].unlockedAt, receipt.acceptedAt);
        assert.deepEqual(await repository.getGrammarMissionReceipt(owner, receipt.missionId), receipt);
        assert.deepEqual((await repository.getGrammarMissionHistory(owner)).items[0].receipt, receipt);
      }
      const client = new pg.Client({ connectionString: scopedUrl });
      await client.connect();
      try {
        const stored = await client.query(`SELECT r.accepted_at, p.completed_at, u.unlocked_at
          FROM grammar_mission_receipts r
          JOIN grammar_mission_participation p USING (username, mission_id, receipt_id)
          JOIN grammar_mission_unlocks u USING (username, receipt_id)
          WHERE r.username = $1 AND r.mission_id = $2`, ['grammar-owner', fixture.manifest.missionId]);
        assert.equal(stored.rowCount, 1);
        for (const value of Object.values(stored.rows[0])) {
          assert.equal(value instanceof Date, true);
          assert.equal(value.getTime(), pgReceipt.acceptedAt);
        }
      } finally { await client.end(); }
    });
  } finally {
    await fileRepository.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('concurrent issue and completion settle as one receipt and one set of facts', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  const fixture = grammarMissionFixture(20);
  const [a, b] = await Promise.all([
    repository.issueGrammarMission('grammar-owner', fixture),
    repository.issueGrammarMission('grammar-owner', fixture),
  ]);
  assert.deepEqual(a, b);
  const [first, second] = await Promise.all([
    repository.completeGrammarMission('grammar-owner', fixture.envelope, { resolveItem: fixture.resolveItem }),
    repository.completeGrammarMission('grammar-owner', fixture.envelope, { resolveItem: fixture.resolveItem }),
  ]);
  assert.deepEqual(first, second);
  const facts = await repository.getGrammarMissionFacts('grammar-owner');
  assert.equal(facts.participation.length, 1);
  assert.equal(facts.unlocks.length, 1);
}));

test('rollback hides all receipt and evidence writes; retry commits once', {
  skip: !connectionString,
}, async () => {
  let fail = false;
  await withGrammarDatabase(async (repository) => {
    const fixture = grammarMissionFixture(30);
    await repository.issueGrammarMission('grammar-owner', fixture);
    fail = true;
    await assert.rejects(repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem }), /controlled rollback/u);
    assert.equal(await repository.getGrammarMissionReceipt('grammar-owner', fixture.manifest.missionId), null);
    assert.equal((await repository.getGrammarMissionFacts('grammar-owner')).participation.length, 0);
    assert.equal((await repository.getGrammarMissionObjective('grammar-owner',
      fixture.manifest.objectiveRef.objectiveId)).revision, 0);
    fail = false;
    const receipt = await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem });
    assert.deepEqual(await repository.getGrammarMissionReceipt('grammar-owner', fixture.manifest.missionId), receipt);
  }, { onGrammarMissionBeforeCommit: async () => {
    if (fail) throw new Error('controlled rollback');
  } });
});

test('mid-transaction SQL failures roll back every grammar table and retry once', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository, scopedUrl) => {
  const client = new pg.Client({ connectionString: scopedUrl });
  await client.connect();
  const tables = ['grammar_missions', 'grammar_mission_receipts',
    'grammar_mission_objectives', 'grammar_mission_exposures',
    'grammar_mission_participation', 'grammar_mission_unlocks'];
  const snapshot = async (owner) => {
    const result = {};
    for (const table of tables) {
      const rows = await client.query(`SELECT to_jsonb(t) AS row FROM ${table} t
        WHERE username = $1 ORDER BY to_jsonb(t)::text`, [owner]);
      result[table] = rows.rows.map((row) => row.row);
    }
    return result;
  };
  try {
    await client.query(`CREATE FUNCTION fail_grammar_write() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'controlled grammar SQL failure'; END $$`);
    for (const [serial, owner, table] of [
      [360, 'grammar-owner', 'grammar_mission_objectives'],
      [361, 'grammar-other', 'grammar_mission_participation'],
    ]) {
      const fixture = grammarMissionFixture(serial);
      await repository.issueGrammarMission(owner, fixture);
      const before = await snapshot(owner);
      await client.query(`CREATE TRIGGER fail_grammar_write BEFORE INSERT ON ${table}
        FOR EACH ROW EXECUTE FUNCTION fail_grammar_write()`);
      try {
        await assert.rejects(repository.completeGrammarMission(owner, fixture.envelope,
          { resolveItem: fixture.resolveItem }), /controlled grammar SQL failure/u);
      } finally {
        await client.query(`DROP TRIGGER fail_grammar_write ON ${table}`);
      }
      assert.deepEqual(await snapshot(owner), before,
        `failed ${table} insert must roll back all touched grammar tables`);
      assert.equal(await repository.getGrammarMissionReceipt(owner, fixture.manifest.missionId), null);
      const receipt = await repository.completeGrammarMission(owner, fixture.envelope,
        { resolveItem: fixture.resolveItem });
      assert.deepEqual(await repository.getGrammarMissionReceipt(owner, fixture.manifest.missionId), receipt);
      const after = await snapshot(owner);
      assert.equal(after.grammar_mission_receipts.length, 1);
      assert.equal(after.grammar_mission_objectives.length, 1);
      assert.equal(after.grammar_mission_participation.length, 1);
      assert.equal(after.grammar_mission_unlocks.length, 1);
      assert.equal(after.grammar_mission_exposures.length, 4);
      assert.equal(after.grammar_missions[0].status, 'completed');
    }
  } finally { await client.end(); }
}));

function offlineFixture(serial, issuedAt, terminalReason) {
  const source = grammarMissionFixture(serial);
  const items = Array.from({ length: 6 }, (_, order) => {
    const original = source.resolveItem(source.manifest.roleAssignments[order % 4].itemRef);
    const { options, correctOptionId, ...item } = original;
    return { ...item, itemId: `offline-${serial}-${order}`,
      familyId: `offline-family-${serial}-${order}`, roleEligibility: ['guided'],
      taskKind: 'input', responseKind: 'sentence', acceptedVariants: ['I finished.'] };
  });
  const localManifest = { schemaVersion: 1, localMissionId: source.manifest.missionId,
    offlineTraining: true, objectiveRef: source.manifest.objectiveRef, topicId: 3,
    policyVersion: source.manifest.policyVersion, catalogVersion: source.manifest.catalogVersion,
    mode: 'offlineTraining', checkpointKind: null, issuedAt,
    roleAssignments: items.map((item, order) => ({
      itemRef: { catalogVersion: source.manifest.catalogVersion,
        itemId: item.itemId, itemRevision: 1 },
      familyId: item.familyId, role: 'guided', order,
    })), manifestDigest: 'c'.repeat(64) };
  const answers = localManifest.roleAssignments.map((assignment, order) => ({
    answerId: `20000000-0000-4000-8000-${String(serial * 10 + order).padStart(12, '0')}`,
    itemRef: assignment.itemRef,
    questionInstanceId: grammarMissionQuestionInstanceId(localManifest.localMissionId, 'guided', order),
    role: 'guided', ordinal: order, rawAnswer: 'I finished.', supportEvents: [],
    action: 'answered', localSequence: order + 1,
  }));
  return { envelope: { schemaVersion: 1, missionId: localManifest.localMissionId,
    completionId: source.envelope.completionId, manifestDigest: localManifest.manifestDigest,
    terminalReason, answers: terminalReason === 'partial' ? answers.slice(0, 1) : answers,
    supportEvents: [], offlineTraining: true, localManifest },
  resolveItem: (ref) => items.find((item) => item.itemId === ref.itemId) || null };
}

test('offline device clocks cannot set accepted time or earn independent evidence', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  for (const [index, issuedAt] of [900_000, 1_100_000].entries()) {
    const fixture = offlineFixture(50 + index, issuedAt, index ? 'partial' : 'completed');
    const receipt = await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem });
    assert.equal(receipt.acceptedAt, 1_000_000);
    assert.equal(receipt.evidenceStage, 'learning');
    assert.equal(receipt.rewardFacts.length, 0);
    assert.equal((await repository.getGrammarMissionDetail('grammar-owner', receipt.missionId))
      .manifest.issuedAt, issuedAt);
    assert.deepEqual(await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem }), receipt);
  }
  const facts = await repository.getGrammarMissionFacts('grammar-owner');
  assert.equal(facts.participation.length, 2);
  assert.equal(facts.participation.filter((fact) => fact.rewardEligible).length, 1);
  assert.ok(facts.participation.every((fact) => fact.completedAt === 1_000_000));
  const objective = await repository.getGrammarMissionObjective('grammar-owner',
    'g3.finished_past_vs_present');
  assert.equal(objective.lastRecordedTeachingAt, 1_000_000);
  assert.equal(objective.lastSuccessfulCheckAt, null);
}));

test('stale full checkpoint persists a partial fact without reward eligibility', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  const initial = grammarMissionFixture(55);
  await repository.issueGrammarMission('grammar-owner', initial);
  const training = offlineFixture(56, 1_000_000, 'completed');
  const practice = await repository.completeGrammarMission('grammar-owner', training.envelope,
    { resolveItem: training.resolveItem });
  assert.equal(practice.resultKind, 'guided');
  const stale = await repository.completeGrammarMission('grammar-owner', initial.envelope,
    { resolveItem: initial.resolveItem });
  assert.equal(stale.resultKind, 'partial');
  assert.equal((await repository.getGrammarMissionDetail('grammar-owner', initial.manifest.missionId))
    .resultCode, 'STALE_EVIDENCE');
  const facts = await repository.getGrammarMissionFacts('grammar-owner');
  const staleFact = facts.participation.find((fact) => fact.missionId === initial.manifest.missionId);
  assert.equal(staleFact.resultKind, 'partial');
  assert.equal(staleFact.rewardEligible, false);
  assert.equal(facts.participation.find((fact) => fact.missionId === training.envelope.missionId)
    .rewardEligible, true);
}));

test('abandon and owner scope preserve one terminal receipt', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  const fixture = grammarMissionFixture(60);
  await repository.issueGrammarMission('grammar-owner', fixture);
  assert.equal((await repository.getGrammarMission('grammar-owner', fixture.manifest.missionId))
    .manifest.serverToken, undefined);
  await assert.rejects(repository.completeGrammarMission('grammar-other', fixture.envelope,
    { resolveItem: fixture.resolveItem }), { code: 'MISSION_NOT_FOUND' });
  await assert.rejects(repository.abandonGrammarMission('grammar-owner', fixture.manifest.missionId,
    { expectedMissionRevision: 1 }), { code: 'STALE_MISSION_REVISION' });
  const receipt = await repository.abandonGrammarMission('grammar-owner', fixture.manifest.missionId,
    { expectedMissionRevision: 0 });
  assert.equal(receipt.participationFactId, null);
  assert.equal((await repository.getGrammarMissionFacts('grammar-owner')).participation.length, 0);
  assert.deepEqual(await repository.abandonGrammarMission('grammar-owner', fixture.manifest.missionId,
    { expectedMissionRevision: 0 }), receipt);
  await assert.rejects(repository.completeGrammarMission('grammar-owner', fixture.envelope,
    { resolveItem: fixture.resolveItem }), { code: 'ALREADY_COMPLETED' });
  assert.equal(await repository.getGrammarMissionReceipt('grammar-other', fixture.manifest.missionId), null);
}));

test('history cursor pages through completed missions without duplicates', {
  skip: !connectionString,
}, async () => {
  let now = 1_000_000;
  await withGrammarDatabase(async (repository) => {
    for (const serial of [70, 71, 72]) {
      const fixture = grammarMissionFixture(serial, now);
      const objective = await repository.getGrammarMissionObjective('grammar-owner',
        fixture.manifest.objectiveRef.objectiveId);
      fixture.manifest.stageAtIssue = objective?.evidenceStage || 'unseen';
      fixture.manifest.expectedObjectiveRevision = objective?.revision || 0;
      fixture.requestIntent.expectedObjectiveRevision = objective?.revision || 0;
      await repository.issueGrammarMission('grammar-owner', fixture);
      await repository.completeGrammarMission('grammar-owner', { ...fixture.envelope,
        terminalReason: 'partial', answers: fixture.envelope.answers.slice(0, 1),
      }, { resolveItem: fixture.resolveItem });
      now += 86_400_001;
    }
    const ids = [];
    let cursor = null;
    for (let pageNumber = 0; pageNumber < 3; pageNumber += 1) {
      const page = await repository.getGrammarMissionHistory('grammar-owner', { cursor, limit: 1 });
      ids.push(page.items[0].missionId);
      assert.equal(page.items[0].mode, 'initial');
      assert.equal(page.items[0].checkpointKind, 'initial');
      assert.deepEqual(page.items[0].recordedSupportKinds, []);
      assert.equal(Object.hasOwn(page.items[0], 'manifest'), false);
      cursor = page.nextCursor;
    }
    assert.equal(new Set(ids).size, 3);
    assert.equal(cursor, null);
    await assert.rejects(repository.getGrammarMissionHistory('grammar-owner', {
      cursor: '10000000-0000-4000-8000-000000999999', limit: 1,
    }), { code: 'VALIDATION_ERROR' });
  }, { grammarMissionNow: () => now });
});

test('reads never expose a completion before commit and a lost response is recoverable', {
  skip: !connectionString,
  timeout: 10_000,
}, async () => {
  let pause = false;
  let entered;
  let release;
  const enteredPromise = new Promise((resolve) => { entered = resolve; });
  const releasePromise = new Promise((resolve) => { release = resolve; });
  await withGrammarDatabase(async (repository) => {
    const fixture = grammarMissionFixture(80);
    await repository.issueGrammarMission('grammar-owner', fixture);
    pause = true;
    const write = repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem });
    let watchdog;
    try {
      await Promise.race([enteredPromise, write.then(() => {
        throw new Error('completion committed before reaching the test latch');
      }), new Promise((_, reject) => {
        watchdog = setTimeout(() => reject(new Error('completion did not reach test latch')), 5_000);
      })]);
      assert.equal(await repository.getGrammarMissionReceipt('grammar-owner', fixture.manifest.missionId), null);
      assert.equal((await repository.getGrammarMissionHistory('grammar-owner')).items.length, 0);
      const beforeFacts = await repository.getGrammarMissionFacts('grammar-owner');
      assert.deepEqual([beforeFacts.participation.length, beforeFacts.unlocks.length], [0, 0]);
    } finally {
      clearTimeout(watchdog);
      release();
    }
    const racingFacts = await Promise.all(Array.from({ length: 8 }, () =>
      repository.getGrammarMissionFacts('grammar-owner')));
    assert.ok(racingFacts.every((facts) => facts.participation.length === facts.unlocks.length));
    const committed = await write;
    const afterFacts = await repository.getGrammarMissionFacts('grammar-owner');
    assert.deepEqual([afterFacts.participation.length, afterFacts.unlocks.length], [1, 1]);
    // Simulate a caller losing the successful POST response after COMMIT.
    assert.deepEqual(await repository.getGrammarMissionReceipt('grammar-owner', fixture.manifest.missionId), committed);
    assert.deepEqual(await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem }), committed);
  }, { onGrammarMissionBeforeCommit: async () => {
    if (pause) { pause = false; entered(); await releasePromise; }
  } });
});

test('different concurrent issue requests leave one active mission', {
  skip: !connectionString,
}, async () => withGrammarDatabase(async (repository) => {
  const left = grammarMissionFixture(90);
  const right = grammarMissionFixture(91);
  const results = await Promise.allSettled([
    repository.issueGrammarMission('grammar-owner', left),
    repository.issueGrammarMission('grammar-owner', right),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter((result) => result.status === 'rejected'
    && result.reason.code === 'ACTIVE_MISSION_EXISTS').length, 1);
  const chosen = results[0].status === 'fulfilled' ? left : right;
  assert.equal((await repository.getGrammarMissionExposure('grammar-owner',
    chosen.manifest.objectiveRef.objectiveId)).length, 4);
}));

test('teaching exposure prevents reuse as fresh initial evidence', {
  skip: !connectionString,
}, async () => {
  let now = 1_000_000;
  await withGrammarDatabase(async (repository) => {
    const guided = grammarMissionFixture(100, now);
    const items = Array.from({ length: 6 }, (_, index) => {
      const source = guided.resolveItem(guided.manifest.roleAssignments[index % 4].itemRef);
      const { options, correctOptionId, ...item } = source;
      return { ...item, itemId: `taught-${index}`, familyId: `taught-family-${index}`,
        taskKind: 'input', responseKind: 'sentence', acceptedVariants: ['I finished.'],
        roleEligibility: ['guided'] };
    });
    guided.manifest.mode = 'guided';
    guided.manifest.checkpointKind = null;
    guided.manifest.checkpointUnavailableReason = 'content_unavailable';
    guided.manifest.roleAssignments = items.map((item, order) => ({
      itemRef: { catalogVersion: guided.manifest.catalogVersion, itemId: item.itemId, itemRevision: 1 },
      familyId: item.familyId, role: 'guided', order,
    }));
    guided.requestIntent.mode = 'guided';
    guided.resolveItem = (ref) => items.find((item) => item.itemId === ref.itemId) || null;
    await repository.issueGrammarMission('grammar-owner', guided);
    await repository.completeGrammarMission('grammar-owner', { ...guided.envelope,
      terminalReason: 'partial', answers: [],
    }, { resolveItem: guided.resolveItem });
    now += 86_400_001;
    const initial = grammarMissionFixture(101, now);
    const current = await repository.getGrammarMissionObjective('grammar-owner',
      initial.manifest.objectiveRef.objectiveId);
    initial.manifest.expectedObjectiveRevision = current.revision;
    initial.manifest.stageAtIssue = current.evidenceStage;
    initial.requestIntent.expectedObjectiveRevision = current.revision;
    initial.manifest.roleAssignments[0].familyId = items[0].familyId;
    const normalResolver = initial.resolveItem;
    initial.resolveItem = (ref) => {
      const item = normalResolver(ref);
      return item?.itemId === initial.manifest.roleAssignments[0].itemRef.itemId
        ? { ...item, familyId: items[0].familyId } : item;
    };
    await assert.rejects(repository.issueGrammarMission('grammar-owner', initial),
      { code: 'CONTENT_EXHAUSTED' });
  }, { grammarMissionNow: () => now });
});

test('privacy retention and owner export preserve dedupe and remove every grammar owner row', {
  skip: !connectionString,
}, async () => {
  let now = 1_000_000;
  await withGrammarDatabase(async (repository, scopedUrl) => {
    const fixture = grammarMissionFixture(340);
    await repository.issueGrammarMission('grammar-owner', fixture);
    const receipt = await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem });
    const cutoff = receipt.acceptedAt + 90 * 24 * 60 * 60 * 1_000;
    const before = await repository.exportUserData('grammar-owner');
    assert.equal(before.grammar_missions.length, 1);
    assert.equal(before.grammar_mission_receipts.length, 1);
    assert.equal(before.grammar_objectives.length, 1);
    assert.equal(before.grammar_exposures.length, 4);
    assert.equal(before.grammar_participation.length, 1);
    assert.equal(before.grammar_unlocks.length, 1);
    assert.equal(before.grammar_missions[0].manifest.serverToken, undefined);
    assert.equal(before.grammar_mission_receipts[0].receipt.payloadDigest, undefined);
    assert.equal(before.grammar_mission_receipts[0].receipt.completionId, undefined);
    assert.equal(before.grammar_mission_receipts[0].detail.answers.length, 4);
    assert.equal((await repository.exportUserData('grammar-other')).grammar_missions.length, 0);
    now = cutoff - 1;
    assert.equal((await repository.getGrammarMissionDetail('grammar-owner', receipt.missionId))
      .detail.answers.length, 4);
    assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now, limit: 1 }),
      { deletedDetails: 0 });
    now = cutoff;
    assert.equal((await repository.getGrammarMissionDetail('grammar-owner', receipt.missionId)).detail,
      null);
    assert.equal((await repository.exportUserData('grammar-owner')).grammar_mission_receipts[0].detail,
      null);
    assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now, limit: 1 }),
      { deletedDetails: 1 });
    assert.deepEqual(await repository.completeGrammarMission('grammar-owner', fixture.envelope,
      { resolveItem: fixture.resolveItem }), receipt);
    await assert.rejects(repository.completeGrammarMission('grammar-owner', {
      ...fixture.envelope, answers: fixture.envelope.answers.map((answer, index) => index
        ? answer : { ...answer, rawAnswer: 'wrong', selectedOptionId: 'wrong' }),
    }, { resolveItem: fixture.resolveItem }), { code: 'PAYLOAD_CONFLICT' });
    assert.equal((await repository.getGrammarMissionFacts('grammar-owner')).participation.length, 1);
    const client = new pg.Client({ connectionString: scopedUrl });
    await client.connect();
    try {
      const stored = await client.query(`SELECT detail FROM grammar_mission_receipts
        WHERE username = 'grammar-owner'`);
      assert.equal(stored.rows[0].detail, null);
      await repository.deleteUserData('grammar-owner');
      for (const table of ['grammar_missions', 'grammar_mission_receipts',
        'grammar_mission_objectives', 'grammar_mission_exposures',
        'grammar_mission_participation', 'grammar_mission_unlocks']) {
        const rows = await client.query(`SELECT 1 FROM ${table} WHERE username = $1`,
          ['grammar-owner']);
        assert.equal(rows.rowCount, 0, table);
      }
    } finally { await client.end(); }
  }, { grammarMissionNow: () => now });
});

test('PostgreSQL keeps help before zero answers and unknown local history distinct after purge', {
  skip: !connectionString,
}, async () => {
  let now = 1_000_000;
  await withGrammarDatabase(async (repository, scopedUrl) => {
    const helped = grammarMissionFixture(344);
    await repository.issueGrammarMission('grammar-owner', helped);
    const event = { eventId: '30000000-0000-4000-8000-000000000035', kind: 'rule',
      questionInstanceId: helped.envelope.answers[0].questionInstanceId };
    const helpedReceipt = await repository.completeGrammarMission('grammar-owner', {
      ...helped.envelope, terminalReason: 'partial', answers: [], supportEvents: [event],
    }, { resolveItem: helped.resolveItem });
    const unknown = grammarMissionFixture(345);
    await repository.issueGrammarMission('grammar-other', unknown);
    const unknownReceipt = await repository.abandonGrammarMission('grammar-other',
      unknown.manifest.missionId, { expectedMissionRevision: 0 });
    assert.deepEqual((await repository.getGrammarMissionHistory('grammar-owner')).items[0]
      .recordedSupportKinds, ['rule']);
    assert.equal((await repository.getGrammarMissionHistory('grammar-other')).items[0]
      .recordedSupportKinds, null);
    const client = new pg.Client({ connectionString: scopedUrl });
    await client.connect();
    try {
      await client.query('UPDATE grammar_mission_receipts SET recorded_support_kinds = NULL');
      const migration = await fs.readFile(path.join(migrationsDirectory,
        '062_grammar_mission_retention.sql'), 'utf8');
      const backfill = migration.match(/UPDATE grammar_mission_receipts AS receipt[\s\S]*?;/u)?.[0];
      assert.ok(backfill, 'migration includes the support summary backfill');
      await client.query(backfill);
      let rows = await client.query(`SELECT username, recorded_support_kinds
        FROM grammar_mission_receipts ORDER BY username`);
      assert.deepEqual(rows.rows.map((row) => [row.username, row.recorded_support_kinds]), [
        ['grammar-other', null], ['grammar-owner', ['rule']],
      ]);
      await client.query(`UPDATE grammar_mission_receipts SET recorded_support_kinds = NULL
        WHERE username = 'grammar-owner'`);
      now = helpedReceipt.acceptedAt + 90 * 24 * 60 * 60 * 1_000;
      assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now, limit: 1 }),
        { deletedDetails: 1 });
      assert.deepEqual(await repository.purgeExpiredGrammarMissionDetails({ now, limit: 1 }),
        { deletedDetails: 1 });
      assert.deepEqual((await repository.getGrammarMissionHistory('grammar-owner')).items[0]
        .recordedSupportKinds, ['rule']);
      assert.equal((await repository.getGrammarMissionHistory('grammar-other')).items[0]
        .recordedSupportKinds, null);
      assert.equal((await repository.getGrammarMissionDetail('grammar-owner',
        helpedReceipt.missionId)).detail, null);
      assert.equal((await repository.getGrammarMissionDetail('grammar-other',
        unknownReceipt.missionId)).detail, null);
      rows = await client.query(`SELECT username, detail, recorded_support_kinds
        FROM grammar_mission_receipts ORDER BY username`);
      assert.deepEqual(rows.rows.map((row) => [row.username, row.detail,
        row.recorded_support_kinds]), [
        ['grammar-other', null, null], ['grammar-owner', null, ['rule']],
      ]);
    } finally { await client.end(); }
  }, { grammarMissionNow: () => now });
});
