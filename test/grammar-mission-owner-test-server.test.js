import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { OWNER_TEST_GRAMMAR_CATALOG_VERSION } from '../public/grammar-mission-review-policy.js';
import { OWNER_TEST_SOURCE_SHA256 } from '../services/grammar-mission-owner-test-catalog.js';
import { createReleaseServerEnvironment } from '../e2e/aisy-learner-release-safety.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const jwtSecret = 'owner-test-real-production-server-synthetic-secret';
const objectiveId = 'g3.finished_past_vs_present';

async function portAvailable() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject)
    .listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function withProductionServer(scopedUrl, { enabled = true,
  mode = 'owner_test', packSha256 = OWNER_TEST_SOURCE_SHA256 } = {}, run) {
  const port = await portAvailable();
  const origin = `http://127.0.0.1:${port}`;
  let startupError = '';
  const child = spawn(process.execPath, ['server.js'], { cwd: root, windowsHide: true,
    env: createReleaseServerEnvironment({ NODE_ENV: 'production',
      PORT: String(port), APP_URL: `https://127.0.0.1:${port}`,
      DATABASE_PROVIDER: 'postgres', DATABASE_URL: scopedUrl, JWT_SECRET: jwtSecret,
      VK_ID_MODE: 'disabled', TELEGRAM_BOT_TOKEN: '', XAI_ENABLED: 'false', XAI_API_KEY: '',
      XAI_API_URL: 'https://127.0.0.1:9/provider-disabled',
      XAI_RULE_SEARCH_URL: 'https://127.0.0.1:9/provider-disabled',
      XAI_VOICE_REALTIME_URL: 'wss://127.0.0.1:9/provider-disabled',
      GROQ_API_URL: 'https://127.0.0.1:9/provider-disabled',
      XAI_VOICE_MODEL: 'grok-voice-think-fast-1.0', XAI_VOICE_NAME: 'ara',
      GROQ_ENABLED: 'false', GROQ_API_KEY: '', ADAPTIVE_LEARNING_ENABLED: 'false',
      GRAMMAR_MISSIONS_TEST_CATALOG: 'pilot-approved',
      GRAMMAR_MISSIONS_CONTENT_MODE: mode,
      GRAMMAR_MISSIONS_OWNER_TEST_PACK_SHA256: packSha256,
      GRAMMAR_MISSIONS_ENABLED: String(enabled),
      GRAMMAR_MISSIONS_ALLOWLIST: `3:${objectiveId}`,
      GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: OWNER_TEST_GRAMMAR_CATALOG_VERSION,
    }), stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.resume();
  child.stderr.on('data', (chunk) => {
    const line = String(chunk).match(/Error: ([A-Z0-9_ =:-]+)/u);
    if (line) startupError = line[1].slice(0, 120);
  });
  try {
    let ready = false;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && child.exitCode === null) {
      try {
        const response = await fetch(`${origin}/health/ready`, { signal: AbortSignal.timeout(700) });
        if (response.ok) { ready = true; break; }
      } catch { /* Waiting for the local server. */ }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, `Synthetic production server did not start: ${startupError}`);
    const call = async (method, pathname, body, user = 'tester') => {
      const response = await fetch(origin + pathname, { method,
        signal: AbortSignal.timeout(8_000),
        headers: { authorization: `Bearer ${jwt.sign({ u: user }, jwtSecret)}`,
          'x-easyboost-expected-owner': user, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() };
    };
    await run(call);
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([new Promise((resolve) => child.once('exit', resolve)),
        new Promise((resolve) => setTimeout(resolve, 2_000))]);
    }
    if (child.exitCode === null) child.kill('SIGKILL');
  }
}

function issueRequest(mode = 'initial', revision = 0) {
  return { requestId: crypto.randomUUID(), objectiveId, mode,
    expectedObjectiveRevision: revision, resume: false };
}

function completion(manifest, catalog) {
  const answers = manifest.roleAssignments.filter((assignment) => assignment.role !== 'worked')
    .map((assignment, index) => {
    const item = catalog.items.find((row) => row.itemId === assignment.itemRef.itemId
      && row.itemRevision === assignment.itemRef.itemRevision);
    assert.ok(item);
    const correct = item.acceptedVariants[0];
    return { answerId: crypto.randomUUID(), itemRef: assignment.itemRef,
      questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId,
        assignment.role, assignment.order), role: assignment.role, ordinal: assignment.order,
      rawAnswer: correct,
      ...(item.responseKind === 'choice' ? { selectedOptionId: correct } : {}),
      supportEvents: [], action: 'answered', localSequence: index + 1 };
    });
  return { schemaVersion: 1, missionId: manifest.missionId,
    completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
    terminalReason: 'completed', answers, supportEvents: [], serverToken: manifest.serverToken };
}

test('production server gives only the pinned owner-test catalog and preserves old work after off',
  { timeout: 70_000 }, async (t) => {
    const connectionString = process.env.TEST_DATABASE_URL;
    if (!connectionString) { t.skip('TEST_DATABASE_URL is unavailable'); return; }
    const schema = `grammar_owner_test_${crypto.randomBytes(8).toString('hex')}`;
    const admin = new pg.Client({ connectionString });
    await admin.connect();
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      const scoped = new URL(connectionString);
      scoped.searchParams.set('options', `-csearch_path=${schema}`);
      const scopedUrl = scoped.toString();
      const client = new pg.Client({ connectionString: scopedUrl });
      await client.connect();
      try {
        const names = (await fs.readdir(path.join(root, 'migrations')))
          .filter((name) => /^\d+.*\.sql$/u.test(name)).sort();
        for (const name of names) await client.query(await fs.readFile(
          path.join(root, 'migrations', name), 'utf8'));
        await client.query(`INSERT INTO users (username, telegram_id, subscription_until)
          VALUES ('tester', 901101, NOW() + INTERVAL '1 day'),
          ('other', 901102, NOW() + INTERVAL '1 day')`);
        await client.query(`INSERT INTO privacy_consents
          (username, text_processing, voice_processing, policy_version, text_consented_at)
          VALUES ('tester', TRUE, FALSE, '2026-08-26-vk-id-v1', NOW()),
          ('other', TRUE, FALSE, '2026-08-26-vk-id-v1', NOW())`);
      } finally { await client.end(); }

      let pending;
      let pendingAfterModeChange;
      let latestRevision;
      let catalog;
      await withProductionServer(scopedUrl, {}, async (call) => {
        const read = await call('GET', '/api/v1/grammar/catalog');
        assert.equal(read.status, 200, JSON.stringify(read.body));
        catalog = read.body;
        assert.equal(catalog.version, OWNER_TEST_GRAMMAR_CATALOG_VERSION);
        assert.equal(catalog.contentReview, 'owner_test');
        assert.equal(catalog.items.length, 54);
        assert.ok(catalog.items.every((item) => item.review.status === 'owner_test'
          && item.review.independentLanguage === 'pending'));
        const objective = await call('GET', '/api/v1/grammar/objectives');
        assert.equal(objective.body.items[0].issueEnabled, true,
          JSON.stringify(objective.body.items[0]));
        const issued = await call('POST', '/api/v1/grammar/missions', issueRequest());
        assert.equal(issued.status, 201, JSON.stringify(issued.body));
        const first = issued.body.manifest;
        assert.equal(first.catalogVersion, catalog.version);
        const active = await call('GET', '/api/v1/grammar/missions/active');
        assert.equal(active.body.active.catalogVersion, OWNER_TEST_GRAMMAR_CATALOG_VERSION);
        assert.equal(active.body.active.manifest, undefined);
        assert.equal(active.body.active.serverToken, undefined);
        assert.deepEqual((await call('GET', '/api/v1/grammar/missions/active', undefined,
          'other')).body, { active: null });
        const foreign = await call('GET', `/api/v1/grammar/missions/${first.missionId}`, undefined,
          'other');
        assert.equal(foreign.status, 404);
        const envelope = completion(first, catalog);
        const base = `/api/v1/grammar/missions/${first.missionId}`;
        const wrong = structuredClone(envelope);
        wrong.answers[0].itemRef.itemRevision += 1;
        assert.notEqual((await call('POST', `${base}/completions`, wrong)).status, 200);
        const result = await call('POST', `${base}/completions`, envelope);
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.deepEqual((await call('POST', `${base}/completions`, envelope)).body, result.body);
        assert.deepEqual((await call('GET', `${base}/receipt`)).body.receipt,
          result.body.receipt);
        latestRevision = result.body.receipt.objectiveRevision;
        const next = await call('POST', '/api/v1/grammar/missions', issueRequest('guided',
          result.body.receipt.objectiveRevision));
        assert.equal(next.status, 201, JSON.stringify(next.body));
        pending = next.body.manifest;
      });
      await withProductionServer(scopedUrl, { enabled: false }, async (call) => {
        const base = `/api/v1/grammar/missions/${pending.missionId}`;
        const envelope = completion(pending, catalog);
        const result = await call('POST', `${base}/completions`, envelope);
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.deepEqual((await call('GET', `${base}/receipt`)).body.receipt,
          result.body.receipt);
        const denied = await call('POST', '/api/v1/grammar/missions', issueRequest('guided',
          result.body.receipt.objectiveRevision));
        assert.equal(denied.status, 403);
        assert.equal(denied.body.error.code, 'ROLLOUT_DISABLED');
      });
      await withProductionServer(scopedUrl, { packSha256: '0'.repeat(64) }, async (call) => {
        assert.equal((await call('GET', '/api/v1/grammar/objectives')).body.items[0].issueEnabled,
          false);
        assert.notEqual((await call('POST', '/api/v1/grammar/missions', issueRequest())).status,
          201);
      });
      await withProductionServer(scopedUrl, {}, async (call) => {
        const objectives = await call('GET', '/api/v1/grammar/objectives');
        latestRevision = objectives.body.items[0].revision;
        const issued = await call('POST', '/api/v1/grammar/missions',
          issueRequest('guided', latestRevision));
        assert.equal(issued.status, 201, JSON.stringify(issued.body));
        pendingAfterModeChange = issued.body.manifest;
      });
      await withProductionServer(scopedUrl, { mode: 'reviewed' }, async (call) => {
        const envelope = completion(pendingAfterModeChange, catalog);
        const base = `/api/v1/grammar/missions/${pendingAfterModeChange.missionId}`;
        const completed = await call('POST', `${base}/completions`, envelope);
        assert.equal(completed.status, 200, JSON.stringify(completed.body));
        assert.equal(completed.body.receipt.catalogVersion,
          OWNER_TEST_GRAMMAR_CATALOG_VERSION);
        assert.notEqual((await call('POST', '/api/v1/grammar/missions', issueRequest())).status,
          201);
      });
    } finally {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      const cleaned = await admin.query('SELECT to_regnamespace($1) AS name', [schema]);
      assert.equal(cleaned.rows[0].name, null);
      await admin.end();
    }
  });
