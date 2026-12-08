import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import pg from 'pg';
import { grammarMissionCanonicalReceiptSchema } from '../validation/grammar-mission.js';
import { grammarMissionFixture } from './support/grammar-mission-repository-contract.js';

const connectionString = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));
const uuid = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function withSchema(run) {
  const schema = `grammar_mission_${crypto.randomBytes(8).toString('hex')}`;
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await run(client);
  } finally {
    await client.query('SET search_path TO public').catch(() => {});
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`).catch(() => {});
    await client.end();
  }
}

async function applyBaseMigrations(client) {
  const files = (await fs.readdir(migrationsDirectory))
    .filter((name) => /^\d+.*\.sql$/u.test(name) && Number(name.slice(0, 3)) <= 58)
    .sort();
  for (const file of files) {
    await client.query(await fs.readFile(path.join(migrationsDirectory, file), 'utf8'));
  }
}

async function applyGrammarMigration(client) {
  const sql = await fs.readFile(path.join(migrationsDirectory, '061_grammar_missions.sql'), 'utf8');
  await client.query(sql);
}

async function duplicateRejected(client, sql, params) {
  await assert.rejects(client.query(sql, params), { code: '23505' });
}

test('Grammar Missions migration applies to an empty initialized PostgreSQL schema', {
  skip: !connectionString,
}, async () => withSchema(async (client) => {
  await applyBaseMigrations(client);
  await applyGrammarMigration(client);
  for (const table of ['grammar_mission_objectives', 'grammar_missions',
    'grammar_mission_receipts', 'grammar_mission_exposures',
    'grammar_mission_participation', 'grammar_mission_unlocks']) {
    const result = await client.query('SELECT to_regclass($1) AS name', [table]);
    assert.equal(result.rows[0].name, table);
  }
}));

test('Grammar Missions migration preserves legacy rows and enforces owner-bound uniqueness', {
  skip: !connectionString,
}, async () => withSchema(async (client) => {
  await applyBaseMigrations(client);
  await client.query(`INSERT INTO users (username, telegram_id) VALUES
    ('grammar-owner', 900001), ('grammar-other', 900002)`);
  await client.query(`INSERT INTO user_progress (username, data) VALUES
    ('grammar-owner', '{"grammarMastery":{"legacy":"preserved"}}')`);
  await applyGrammarMigration(client);
  const legacy = await client.query('SELECT data FROM user_progress WHERE username = $1', ['grammar-owner']);
  assert.deepEqual(legacy.rows[0].data.grammarMastery, { legacy: 'preserved' });
  assert.equal((await client.query('SELECT count(*) AS n FROM users')).rows[0].n, '2');

  const insertMission = `INSERT INTO grammar_missions
    (username, mission_id, request_id, request_digest, objective_id, manifest, issued_at, expires_at, status)
    VALUES ($1, $2, $3, 'digest', 'g3.objective', '{}', NOW(), NOW() + interval '7 days', $4)`;
  await client.query(insertMission, ['grammar-owner', uuid(1), uuid(101), 'active']);
  const insertOffline = `INSERT INTO grammar_missions
    (username, mission_id, objective_id, manifest, issued_at, expires_at, offline_training, status)
    VALUES ('grammar-owner', $1, 'g3.objective', $2, NOW(), $3, true, $4)`;
  await client.query(insertOffline, [uuid(4), {
    localMissionId: uuid(4), offlineTraining: true, issuedAt: Date.now(),
  }, null, 'completed']);
  assert.equal((await client.query(`SELECT count(*) AS n FROM grammar_missions
    WHERE username = 'grammar-owner' AND status = 'active'`)).rows[0].n, '1');
  await assert.rejects(client.query(insertOffline, [uuid(5), {}, null, 'active']), { code: '23514' });
  await assert.rejects(client.query(insertOffline,
    [uuid(6), {}, new Date(Date.now() + 86_400_000), 'completed']), { code: '23514' });
  await assert.rejects(client.query(`INSERT INTO grammar_missions
    (username, mission_id, request_id, request_digest, objective_id, manifest, issued_at, status)
    VALUES ('grammar-other', $1, $2, 'digest', 'g3.objective', '{}', NOW(), 'active')`,
  [uuid(7), uuid(107)]), { code: '23514' });
  await duplicateRejected(client, insertMission, ['grammar-owner', uuid(2), uuid(102), 'active']);
  await duplicateRejected(client, insertMission, ['grammar-owner', uuid(3), uuid(101), 'completed']);
  await client.query(insertMission, ['grammar-other', uuid(1), uuid(101), 'active']);
  const insertExposure = `INSERT INTO grammar_mission_exposures
    (username, mission_id, objective_id, family_id, role, assignment_order, item_ref, issued_at)
    VALUES ($1, $2, 'g3.objective', 'family-1', 'initial', $3, '{}', NOW())`;
  await client.query(insertExposure, ['grammar-owner', uuid(1), 0]);
  await duplicateRejected(client, insertExposure, ['grammar-owner', uuid(1), 1]);
  await client.query(`UPDATE grammar_missions SET status = 'completed' WHERE username = 'grammar-owner'`);
  await client.query(insertMission, ['grammar-owner', uuid(2), uuid(102), 'active']);

  const insertReceipt = `INSERT INTO grammar_mission_receipts
    (username, mission_id, receipt_id, completion_id, payload_digest, accepted_at, receipt, plan_sync)
    VALUES ($1, $2, $3, $4, 'digest', NOW(), '{}', 'pending')`;
  await client.query(insertReceipt, ['grammar-owner', uuid(1), uuid(201), uuid(301)]);
  await duplicateRejected(client, insertReceipt, ['grammar-owner', uuid(1), uuid(202), uuid(302)]);
  await duplicateRejected(client, insertReceipt, ['grammar-owner', uuid(2), uuid(202), uuid(301)]);
  await client.query(`UPDATE grammar_missions SET status = 'completed'
    WHERE username = 'grammar-owner' AND mission_id = $1`, [uuid(2)]);
  await client.query(insertReceipt, ['grammar-owner', uuid(2), uuid(202), uuid(302)]);
  await assert.rejects(client.query(insertReceipt,
    ['grammar-other', uuid(999), uuid(201), uuid(301)]), { code: '23503' });
  await assert.rejects(client.query(insertReceipt,
    ['grammar-other', uuid(2), uuid(203), uuid(303)]), { code: '23503' });

  const insertParticipation = `INSERT INTO grammar_mission_participation
    (username, fact_id, mission_id, receipt_id, objective_id, topic_id, kind,
      reward_eligible, completed_at, result_kind)
    VALUES ('grammar-owner', $1, $2, $3, 'g3.objective', 3,
      'grammar-mission-summary-v1', true, NOW(), 'guided')`;
  await assert.rejects(client.query(insertParticipation,
    [uuid(504), uuid(2), uuid(201)]), { code: '23503' });
  await assert.rejects(client.query(insertParticipation,
    [uuid(505), uuid(1), uuid(202)]), { code: '23503' });
  await client.query(insertParticipation, [uuid(501), uuid(1), uuid(201)]);
  await duplicateRejected(client, insertParticipation, [uuid(502), uuid(1), uuid(201)]);

  const insertUnlock = `INSERT INTO grammar_mission_unlocks
    (username, unlock_id, objective_id, stable_criterion_id, receipt_id, policy_version, unlocked_at)
    VALUES ('grammar-owner', $1, 'g3.objective', 'first-independent', $2, $3, NOW())`;
  await client.query(insertUnlock, [uuid(401), uuid(201), 'policy-v1']);
  await duplicateRejected(client, insertUnlock, [uuid(402), uuid(201), 'policy-v2']);
  await assert.rejects(client.query(`INSERT INTO grammar_mission_participation
    (username, fact_id, mission_id, receipt_id, objective_id, topic_id, kind,
      reward_eligible, completed_at, result_kind)
    VALUES ('grammar-owner', $1, $2, $3, 'g3.objective', 3, 'generic-client-row', true, NOW(), 'guided')`,
  [uuid(503), uuid(1), uuid(201)]), { code: '23514' });
}));

test('060–063 upgrade preserves legacy progress and backfills existing mission summaries', {
  skip: !connectionString,
}, async () => withSchema(async (client) => {
  await applyBaseMigrations(client);
  const legacyProgress = { grammarMastery: { oldTopic: { level: 3, dueAt: '2026-09-28' } },
    grammarRunner: { pendingAnswer: 'had already finished', catalogVersion: 'legacy-v1' } };
  await client.query(`INSERT INTO users (username, telegram_id) VALUES
    ('grammar-owner', 900001), ('grammar-other', 900002)`);
  await client.query(`INSERT INTO user_progress (username, data) VALUES ($1, $2)`,
    ['grammar-owner', legacyProgress]);
  const beforeLegacy = (await client.query(`SELECT data FROM user_progress WHERE username = $1`,
    ['grammar-owner'])).rows[0].data;
  for (const migration of ['060_learning_reward_checks.sql', '061_grammar_missions.sql']) {
    await client.query(await fs.readFile(path.join(migrationsDirectory, migration), 'utf8'));
  }
  const originalReceipts = new Map();
  for (const [serial, owner, detail] of [
    [370, 'grammar-owner', { answers: [], supportEvents: [
      { eventId: uuid(370), kind: 'rule', questionInstanceId: 'initial:0' }] }],
    [371, 'grammar-other', { answers: [], supportEvents: [], unknownLocalHistory: true }],
  ]) {
    const fixture = grammarMissionFixture(serial);
    const receipt = { receiptId: uuid(serial + 100), missionId: fixture.manifest.missionId,
      completionId: fixture.envelope.completionId, payloadDigest: 'a'.repeat(64),
      acceptedAt: 1_000_000, objectiveRef: fixture.manifest.objectiveRef,
      catalogVersion: fixture.manifest.catalogVersion, policyVersion: fixture.manifest.policyVersion,
      resultKind: 'partial', canonicalOutcomes: [], participationFactId: null,
      objectiveRevision: 0, evidenceStage: 'unseen', reviewStatus: 'not_due',
      eligibleAt: null, rewardFacts: [], unlockedCriteria: [], planSync: 'pending' };
    assert.equal(grammarMissionCanonicalReceiptSchema.safeParse(receipt).success, true);
    originalReceipts.set(owner, receipt);
    await client.query(`INSERT INTO grammar_missions
      (username, mission_id, objective_id, manifest, issued_at, expires_at, status)
      VALUES ($1,$2,$3,$4,$5,$6,'completed')`, [owner, fixture.manifest.missionId,
      fixture.manifest.objectiveRef.objectiveId, fixture.manifest,
      new Date(fixture.manifest.issuedAt), new Date(fixture.manifest.expiresAt)]);
    await client.query(`INSERT INTO grammar_mission_receipts
      (username, mission_id, receipt_id, completion_id, payload_digest,
       accepted_at, receipt, detail, plan_sync)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending')`, [owner,
      receipt.missionId, receipt.receiptId, receipt.completionId,
      receipt.payloadDigest, new Date(receipt.acceptedAt), receipt, detail]);
  }
  for (const migration of ['062_grammar_mission_retention.sql',
    '063_grammar_mission_plan_intents.sql']) {
    await client.query(await fs.readFile(path.join(migrationsDirectory, migration), 'utf8'));
  }
  const afterLegacy = (await client.query(`SELECT data FROM user_progress WHERE username = $1`,
    ['grammar-owner'])).rows[0].data;
  assert.deepEqual(afterLegacy, beforeLegacy);
  assert.deepEqual(afterLegacy, legacyProgress);
  const rows = await client.query(`SELECT username, receipt, detail, recorded_support_kinds,
    plan_sync, plan_intent FROM grammar_mission_receipts ORDER BY username`);
  assert.deepEqual(rows.rows.map((row) => [row.username, row.recorded_support_kinds,
    row.plan_sync, row.plan_intent]), [
    ['grammar-other', null, 'not_applicable', null],
    ['grammar-owner', ['rule'], 'not_applicable', null],
  ]);
  assert.equal(rows.rows.every((row) =>
    grammarMissionCanonicalReceiptSchema.safeParse(row.receipt).success), true);
  for (const row of rows.rows) assert.deepEqual(row.receipt, originalReceipts.get(row.username));
  assert.equal(rows.rows[1].detail.supportEvents[0].kind, 'rule');
  assert.equal(rows.rows[0].detail.unknownLocalHistory, true);
  assert.equal((await client.query(`SELECT count(*) AS n FROM grammar_mission_objectives`))
    .rows[0].n, '0');
  assert.equal((await client.query(`SELECT count(*) AS n FROM learning_reward_checks`))
    .rows[0].n, '0');
}));
