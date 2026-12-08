import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createFileRepository } from '../storage/file-repository.js';
import { createPostgresRepository } from '../storage/postgres-repository.js';
import { createLocalGrammarMissionTestCatalog } from '../services/grammar-missions-test-catalog.js';
import { createGrammarMissionService } from '../services/grammar-missions.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION } from '../public/grammar-mission-review-policy.js';
import { OWNER_TEST_SOURCE_SHA256 } from '../services/grammar-mission-owner-test-catalog.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const digestKey = 'reviewed-owner-test-transition-synthetic-digest-key';
const allowlist = [{ topicId: 3, objectiveId: 'g3.finished_past_vs_present' }];
const reviewedCatalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
  bindHost: '127.0.0.1', enabled: true });

async function proveTransition(repository, owner) {
  const reviewed = createGrammarMissionService({ db: repository, catalog: reviewedCatalog,
    enabled: true, allowlist, approvedCatalogVersion: reviewedCatalog.version });
  assert.equal(reviewed.issuanceAvailable(), true);
  const manifest = await reviewed.issue(owner, { requestId: crypto.randomUUID(),
    objectiveId: 'g3.finished_past_vs_present', mode: 'initial',
    expectedObjectiveRevision: 0, resume: false });
  assert.equal(manifest.catalogVersion, reviewedCatalog.version);

  const ownerTest = createGrammarMissionService({ db: repository, catalog: reviewedCatalog,
    enabled: true, allowlist, contentMode: 'owner_test',
    ownerTestPackSha256: OWNER_TEST_SOURCE_SHA256,
    approvedCatalogVersion: OWNER_TEST_GRAMMAR_CATALOG_VERSION });
  assert.equal(ownerTest.issuanceAvailable(), true);
  const answers = manifest.roleAssignments.map((assignment, index) => {
    const item = reviewedCatalog.resolveItem(assignment.itemRef);
    const variant = item.acceptedVariants[0];
    return { answerId: crypto.randomUUID(), itemRef: assignment.itemRef,
      questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId,
        assignment.role, assignment.order), role: assignment.role,
      ordinal: assignment.order, rawAnswer: variant,
      ...(item.responseKind === 'choice' ? { selectedOptionId: variant } : {}),
      supportEvents: [], action: 'answered', localSequence: index + 1 };
  });
  const envelope = { schemaVersion: 1, missionId: manifest.missionId,
    completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
    terminalReason: 'completed', answers, supportEvents: [],
    serverToken: manifest.serverToken };
  const receipt = await ownerTest.complete(owner, envelope);
  assert.equal(receipt.catalogVersion, reviewedCatalog.version);
  assert.equal(receipt.resultKind, 'independent_pass');
  assert.deepEqual(await ownerTest.complete(owner, envelope), receipt);
  assert.deepEqual(await ownerTest.receipt(owner, manifest.missionId), receipt);
  const history = await ownerTest.history(owner, { limit: 10 });
  assert.equal(history.items[0].catalogVersion, reviewedCatalog.version);
}

test('file: approved reviewed manifest completes exactly after owner-test activation', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'reviewed-owner-test-file-'));
  const repository = createFileRepository(path.join(directory, 'data.json'), {
    grammarMissionDigestKey: digestKey });
  try {
    const owner = await repository.createTelegramUser(9912301, 'Synthetic learner');
    await proveTransition(repository, owner);
  } finally {
    await repository.close?.();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('PostgreSQL: approved reviewed manifest completes exactly after owner-test activation', {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  const schema = `grammar_reviewed_to_test_${crypto.randomBytes(8).toString('hex')}`;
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
      const migrationNames = (await fs.readdir(path.join(root, 'migrations')))
        .filter((name) => /^\d+.*\.sql$/u.test(name)).sort();
      for (const name of migrationNames) await client.query(await fs.readFile(
        path.join(root, 'migrations', name), 'utf8'));
      await client.query("INSERT INTO users (username, telegram_id) VALUES ('synthetic-owner', 9912302)");
    } finally { await client.end(); }
    repository = createPostgresRepository(scopedUrl, { grammarMissionDigestKey: digestKey });
    await proveTransition(repository, 'synthetic-owner');
  } finally {
    if (repository) await repository.close();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    const cleaned = await admin.query('SELECT to_regnamespace($1) AS name', [schema]);
    assert.equal(cleaned.rows[0].name, null);
    await admin.end();
  }
});
