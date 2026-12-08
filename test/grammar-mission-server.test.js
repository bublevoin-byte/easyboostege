import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { createLocalGrammarMissionTestCatalog } from '../services/grammar-missions-test-catalog.js';
import { PILOT_GRAMMAR_OBJECTIVE } from '../services/grammar-missions.js';
import { grammarMissionQuestionInstanceId } from '../public/grammar-mission-domain.js';
import { completeShortAdaptiveDiagnostic } from './support/adaptive-diagnostic-public.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
const secret = 'grammar-server-smoke-isolated-jwt-secret-2026';

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject)
    .listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

async function waitForExit(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise((resolve) => {
    let timer;
    const finish = (exited) => {
      clearTimeout(timer);
      child.off('exit', onExit);
      resolve(exited);
    };
    const onExit = () => finish(true);
    child.once('exit', onExit);
    timer = setTimeout(() => finish(false), timeoutMs);
    timer.unref();
  });
}

async function withServer(enabled, run, { approvedCatalogVersion = enabled
  ? 'grammar-mission-pilot-v1' : '', adaptiveEnabled = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'grammar-server-'));
  const dataFile = path.join(directory, 'data.json');
  let child;
  const output = [];
  try {
    const port = await availablePort();
    const origin = `http://127.0.0.1:${port}`;
    const now = Date.now();
    await fs.writeFile(dataFile, JSON.stringify({ users: {
      learner: { created: now, sub_until: now + 3_600_000,
        privacy_consent: { text_processing: true, voice_processing: false,
          policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() } },
      blocked: { created: now, sub_until: now - 3_600_000 },
    } }));
    child = spawn(process.execPath, [serverPath], { cwd: projectDirectory,
      env: { ...process.env, EASYBOOST_DISABLE_DOTENV: 'true', NODE_ENV: 'test',
        PORT: String(port), APP_URL: origin, DATABASE_PROVIDER: 'file', DATA_FILE: dataFile,
        DATABASE_URL: '', JWT_SECRET: secret, TELEGRAM_BOT_TOKEN: '', XAI_API_KEY: '',
        GROQ_API_KEY: '', GROQ_ENABLED: 'false', VK_ID_MODE: 'local', VK_ID_REDIRECT_URI: '',
        GRAMMAR_MISSIONS_ENABLED: String(enabled),
        GRAMMAR_MISSIONS_ALLOWLIST: '3:g3.finished_past_vs_present',
        GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: approvedCatalogVersion,
        GRAMMAR_MISSIONS_TEST_CATALOG: enabled ? 'pilot-approved' : '',
        ADAPTIVE_LEARNING_ENABLED: String(adaptiveEnabled),
      }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const capture = (chunk) => {
      const current = output.join('');
      if (current.length < 8_000) output.push(String(chunk).slice(0, 8_000 - current.length));
    };
    child.stdout.on('data', capture);
    child.stderr.on('data', capture);
    const deadline = Date.now() + 12_000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null || child.signalCode !== null) break;
      try {
        const response = await fetch(`${origin}/health/ready`, { signal: AbortSignal.timeout(700) });
        if (response.ok) { ready = true; break; }
      } catch { /* Startup has not opened the socket yet. */ }
      await new Promise((resolve) => setTimeout(resolve, 75));
    }
    assert.equal(ready, true, `Real server did not become ready: ${output.join('')}`);
    const call = async (method, url, body, user = 'learner') => {
      const response = await fetch(origin + url, { method, signal: AbortSignal.timeout(5_000),
        headers: { authorization: `Bearer ${jwt.sign({ u: user }, secret)}`,
          'x-easyboost-expected-owner': user, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() };
    };
    await run({ call, dataFile, origin });
  } finally {
    let childStopped = true;
    try {
      if (child && child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        if (!await waitForExit(child, 2_000)) {
          child.kill('SIGKILL');
          childStopped = await waitForExit(child, 2_000);
        }
      }
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
    assert.equal(childStopped, true, 'Server child did not exit after SIGKILL');
  }
}

const issueRequest = () => ({ requestId: crypto.randomUUID(), objectiveId: PILOT_GRAMMAR_OBJECTIVE,
  mode: 'initial', expectedObjectiveRevision: 0, resume: false });

test('real server starts with grammar rollout off and keeps auth and subscription gates',
  { timeout: 20_000 }, async () => withServer(false, async ({ call, origin }) => {
    const unauthenticated = await fetch(`${origin}/api/v1/grammar/missions`, {
      method: 'POST', signal: AbortSignal.timeout(5_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(issueRequest()) });
    assert.equal(unauthenticated.status, 401);
    assert.equal((await call('POST', '/api/v1/grammar/missions', issueRequest(), 'blocked')).status, 403);
    const disabled = await call('POST', '/api/v1/grammar/missions', issueRequest());
    assert.equal(disabled.status, 403);
    assert.equal(disabled.body.error.code, 'ROLLOUT_DISABLED');
  }));

test('real server denies an unpinned pilot and offers no new grammar mission block',
  { timeout: 40_000 }, async () => {
    for (const approvedCatalogVersion of ['', 'previous-catalog']) {
      await withServer(true, async ({ call, origin }) => {
        const objective = await call('GET', '/api/v1/grammar/objectives');
        assert.equal(objective.status, 200);
        assert.equal(objective.body.items[0].issueEnabled, false);
        const denied = await call('POST', '/api/v1/grammar/missions', issueRequest());
        assert.equal(denied.body.error.code, 'ROLLOUT_DISABLED');
        const request = (_owner, pathname, options = {}) => fetch(origin + pathname, {
          ...options, signal: AbortSignal.timeout(5_000), headers: {
            authorization: `Bearer ${jwt.sign({ u: 'learner' }, secret)}`,
            'x-easyboost-expected-owner': 'learner', 'content-type': 'application/json',
            ...(options.headers || {}),
          },
        });
        await completeShortAdaptiveDiagnostic(request, 'learner',
          `rollout-${approvedCatalogVersion || 'empty'}`);
        const goal = await request('learner', '/api/v1/adaptive-learning/goal', {
          method: 'PUT', headers: { 'Idempotency-Key': 'grammar-rollout-goal-0001' },
          body: JSON.stringify({ targetExam: 'ege_english', targetScore: 85,
            examDate: '2027-06-01', weeklyMinutes: 300 }),
        });
        assert.equal(goal.status, 201);
        const previewResponse = await request('learner',
          '/api/v1/adaptive-learning/sessions/preview', {
            method: 'POST', body: JSON.stringify({ durationMinutes: 15 }),
          });
        assert.equal(previewResponse.status, 200);
        const preview = (await previewResponse.json()).preview;
        assert.equal(preview.blocks.some((block) => block.launch.kind === 'grammar_mission'), false);
      }, { approvedCatalogVersion, adaptiveEnabled: true });
    }
  });

test('real server completes and abandons missions with durable, replayable receipts',
  { timeout: 25_000 }, async () => withServer(true, async ({ call, dataFile }) => {
    const catalog = createLocalGrammarMissionTestCatalog({ nodeEnv: 'test',
      bindHost: '127.0.0.1', enabled: true });
    const beforeObjectives = await call('GET', '/api/v1/grammar/objectives');
    assert.equal(beforeObjectives.status, 200, JSON.stringify(beforeObjectives.body));
    assert.equal(beforeObjectives.body.items[0].recommendation.action, 'learn');
    const issued = await call('POST', '/api/v1/grammar/missions', issueRequest());
    assert.equal(issued.status, 201, JSON.stringify(issued.body));
    const afterIssueObjectives = await call('GET', '/api/v1/grammar/objectives');
    assert.equal(afterIssueObjectives.status, 200, JSON.stringify(afterIssueObjectives.body));
    assert.equal(typeof afterIssueObjectives.body.items[0].guidedContentAvailable, 'boolean');
    assert.equal(afterIssueObjectives.body.items[0].initialUnavailableReason, 'INITIAL_QUOTA');
    const manifest = issued.body.manifest;
    const base = `/api/v1/grammar/missions/${manifest.missionId}`;
    const answers = manifest.roleAssignments.map((assignment, index) => {
      const item = catalog.resolveItem(assignment.itemRef);
      const correct = item.acceptedVariants[0];
      return { answerId: crypto.randomUUID(), itemRef: assignment.itemRef,
        questionInstanceId: grammarMissionQuestionInstanceId(manifest.missionId,
          assignment.role, assignment.order), role: assignment.role, ordinal: assignment.order,
        rawAnswer: correct, ...(item.responseKind === 'choice' ? { selectedOptionId: correct } : {}),
        supportEvents: [], action: 'answered', localSequence: index + 1 };
    });
    const envelope = { schemaVersion: 1, missionId: manifest.missionId,
      completionId: crypto.randomUUID(), manifestDigest: manifest.manifestDigest,
      terminalReason: 'completed', answers, supportEvents: [], serverToken: manifest.serverToken };
    const completed = await call('POST', `${base}/completions`, envelope);
    assert.equal(completed.status, 200, JSON.stringify(completed.body));
    assert.equal(completed.body.receipt.resultKind, 'independent_pass');
    assert.equal(completed.body.receipt.canonicalOutcomes.length, 4);
    assert.equal(completed.body.plan.status, 'not_applicable');
    assert.equal((await call('GET', `${base}/plan-status`)).body.plan.status, 'not_applicable');
    assert.deepEqual((await call('GET', `${base}/receipt`)).body.receipt, completed.body.receipt);
    assert.deepEqual((await call('POST', `${base}/completions`, envelope)).body, completed.body);

    const next = await call('POST', '/api/v1/grammar/missions', {
      ...issueRequest(), mode: 'guided', expectedObjectiveRevision: completed.body.receipt.objectiveRevision });
    assert.equal(next.status, 201, JSON.stringify(next.body));
    const abandonedBase = `/api/v1/grammar/missions/${next.body.manifest.missionId}`;
    const abandoned = await call('POST', `${abandonedBase}/abandon`, { expectedMissionRevision: 0 });
    assert.equal(abandoned.status, 200, JSON.stringify(abandoned.body));
    assert.equal(abandoned.body.receipt.resultKind, 'partial');
    assert.equal(abandoned.body.receipt.participationFactId, null);
    assert.deepEqual((await call('GET', `${abandonedBase}/receipt`)).body.receipt, abandoned.body.receipt);

    const stored = JSON.parse(await fs.readFile(dataFile, 'utf8'));
    assert.equal(stored.grammar_missions.length, 2);
    assert.deepEqual(stored.grammar_missions.map((row) => row.receipt),
      [completed.body.receipt, abandoned.body.receipt]);
    assert.equal(stored.grammar_missions[1].detail.unknownLocalHistory, true);
    assert.equal(stored.grammar_participation.length, 1);
    assert.equal(stored.grammar_participation[0].receiptId, completed.body.receipt.receiptId);
    assert.equal(stored.grammar_participation[0].summary.grading, 'server_recomputed');
  }));
