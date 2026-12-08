import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady } from './browser-server-harness.js';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';
import { completeShortAdaptiveDiagnostic } from '../test/support/adaptive-diagnostic-public.js';

const candidate = fileURLToPath(new URL('../', import.meta.url));
const clock = new URL('./grammar-missions-test-clock.js', import.meta.url).href;
const oldRoot = process.env.AISY_CARD15_RELEASE_R2;
const evidence = process.env.AISY_CARD15_BROWSER_EVIDENCE;
const testTemp = process.env.AISY_CARD15_TEST_TMP || os.tmpdir();
const owner = 'card15-grammar-fixture';
const jwtSecret = crypto.randomBytes(48).toString('hex');
const ownerHeader = { 'X-EasyBoost-Expected-Owner': owner };
const objective = 'g3.finished_past_vs_present';
const day = 86_400_000;
let directory;
let browser;
let child;
let page;
let stage = 'setup';

async function seedPlan(runtime, dataFile) {
  const load = (file) => import(pathToFileURL(path.join(runtime, file)));
  const [{ createFileRepository }, { createAdaptiveLearningRoutes },
    { ADAPTIVE_ACTIVITY_REGISTRY, createAdaptiveLearningSessionFromPreview }] = await Promise.all([
    load('storage/file-repository.js'), load('routes/adaptive-learning.js'), load('adaptive-learning/session.js'),
  ]);
  const repository = createFileRepository(dataFile, { grammarMissionDigestKey: jwtSecret });
  const app = express();
  const now = new Date();
  const activityRegistry = { ...ADAPTIVE_ACTIVITY_REGISTRY,
    activities: ADAPTIVE_ACTIVITY_REGISTRY.activities.filter((item) => item.launch.kind === 'grammar_mission') };
  app.use(express.json(), createAdaptiveLearningRoutes({ db: repository, enabled: true,
    executionTokenSecret: jwtSecret, activityRegistry, now: () => now,
    authentication: { auth(req, _res, next) { req.user = owner; next(); } } }));
  const listener = http.createServer(app);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const request = (_owner, route, options = {}) => fetch(
    `http://127.0.0.1:${listener.address().port}${route}`,
    { ...options, headers: { ...ownerHeader, 'Content-Type': 'application/json', ...options.headers } });
  try {
    await completeShortAdaptiveDiagnostic(request, owner, 'grammar-card15');
    const goal = await request(owner, '/api/v1/adaptive-learning/goal', {
      method: 'PUT', headers: { 'Idempotency-Key': 'grammar-card15-goal-0001' },
      body: JSON.stringify({ targetExam: 'ege_english', targetScore: 85,
        examDate: new Date(+now + 150 * day).toISOString().slice(0, 10), weeklyMinutes: 300 }),
    });
    assert.equal(goal.status, 201);
    const previewResponse = await request(owner, '/api/v1/adaptive-learning/sessions/preview', {
      method: 'POST', body: JSON.stringify({ durationMinutes: 15 }),
    });
    assert.equal(previewResponse.status, 200);
    const { preview } = await previewResponse.json();
    const session = createAdaptiveLearningSessionFromPreview(preview, { id: crypto.randomUUID(), now });
    assert.equal(session.blocks[0].launch.kind, 'grammar_mission');
    await repository.createAdaptiveLearningSession(owner, {
      idempotencyKey: 'grammar-card15-session-0001',
      requestHash: crypto.createHash('sha256').update(JSON.stringify([15, preview.previewFingerprint])).digest('hex'),
      planId: preview.planId, planRevision: preview.planRevision,
      previewFingerprint: preview.previewFingerprint, session, now,
    });
    return session;
  } finally {
    await new Promise((resolve) => listener.close(resolve));
    await repository.close();
  }
}

async function journal() {
  return page.evaluate(() => window.EasyBoostGrammarMissionOutbox.inspect());
}

async function poll(action, description, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await action()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(description);
}

async function waitDraft(previous) {
  await poll(async () => {
    const draft = (await journal()).active?.draft;
    return draft ? draft.phase !== previous.phase || draft.answers.length > previous.answers.length
      || draft.currentQuestionInstanceId !== previous.currentQuestionInstanceId
      : previous.phase === 'checkpoint_review' && await page.locator('.gm-result').isVisible();
  }, `No durable transition after ${previous.phase}`);
}

async function answerDraft(catalog, draft, wrong = false) {
  const assignment = draft.manifest.roleAssignments.find(({ role, order }) =>
    `${draft.missionId}:${role}:${order}` === draft.currentQuestionInstanceId);
  assert.ok(assignment);
  const item = catalog.resolveItem(assignment.itemRef);
  assert.ok(item);
  await page.locator('.gm-context').filter({ hasText: item.contextEn }).waitFor({ timeout: 8_000 });
  const answer = item.acceptedVariants[0];
  if (item.responseKind === 'choice') {
    const optionId = wrong
      ? item.options.find((option) => option.optionId !== item.correctOptionId).optionId
      : item.correctOptionId;
    await page.locator(`input[name="gm-choice"][value="${optionId}"]`).check();
  } else if (item.responseKind === 'slots') {
    for (let index = 0; index < item.slots.length; index += 1) {
      await page.locator('.gm-slot input').nth(index).fill(wrong ? 'incorrect' : answer[item.slots[index].id]);
    }
  } else {
    await page.locator('.gm-sentence textarea').fill(wrong ? 'This is an incorrect answer.' : answer);
  }
  await page.locator('#g_primary_action[data-gm-action="check"]').click();
  await waitDraft(draft);
}

async function drive(catalog, stop, limit = 45) {
  for (let step = 0; step < limit; step += 1) {
    const draft = (await journal()).active?.draft;
    if (!draft && await page.locator('.gm-result').isVisible()) return null;
    assert.ok(draft, 'The same mission journal remains available');
    console.log(`Grammar 15 phase ${draft.phase}; recorded ${draft.answers.length}`);
    if (await stop(draft)) return draft;
    if (['guided_question', 'repair_question', 'checkpoint_question'].includes(draft.phase)) {
      await answerDraft(catalog, draft);
      if (draft.phase === 'checkpoint_question') {
        await page.locator('.gm-view h2:text-is("Ответ записан")').waitFor();
        assert.equal(await page.locator('.gm-feedback,[data-verdict]').count(), 0,
          'An independent block withholds answer feedback until the end');
      }
    } else {
      const currentView = {
        intro: '.gm-view h2',
        worked: '.gm-worked',
        guided_feedback: '.gm-feedback',
        guided_complete: '.gm-view h2:text-is("Тренировка завершена")',
        checkpoint_intro: '.gm-view h2:text-is("Проверим себя")',
        checkpoint_recorded: '.gm-view h2:text-is("Ответ записан")',
        checkpoint_complete: '.gm-view h2:text-is("Ответы записаны")',
        checkpoint_review: '.gm-view h2:text-is("Разбор проверки")',
      }[draft.phase];
      assert.ok(currentView, draft.phase);
      await page.locator(currentView).waitFor();
      await page.locator('#g_primary_action').click();
      await waitDraft(draft);
    }
  }
  assert.fail('Grammar Missions exceeded its bounded flow');
}

async function resumeMission() {
  const entry = page.locator('[data-gm-entry]');
  await entry.locator('.gm-entry__actions .gm-entry-button').click({ timeout: 15_000 });
  const choice = page.locator('.gm-takeover button');
  await page.locator('.gm-view').or(choice).first().waitFor({ timeout: 15_000 });
  if (await choice.isVisible()) await choice.click();
  await page.locator('.gm-view').waitFor();
}

async function capture(name) {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = document.getElementById('g_card')?.getAnimations() || [];
    await Promise.allSettled(animations
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished));
  });
  await page.screenshot({ path: path.join(evidence, `${name}.png`) });
}

async function waitForPlan(readDisk, missionId) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const state = await readDisk();
    const status = state.grammar_missions.find((row) => row.missionId === missionId)?.planSync;
    if (status === 'applied') return state;
    assert.equal(status, 'pending', 'The original mission remains bound to its plan block');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail('The server did not apply the original mission to its plan block');
}

async function advanceServer(offsetMs) {
  const signal = AbortSignal.timeout(5_000);
  const ack = once(child, 'message', { signal });
  child.send({ type: 'grammar-journey-clock', offsetMs });
  assert.deepEqual((await ack)[0], { type: 'grammar-journey-clock-set', offsetMs });
}

try {
  assert.ok(oldRoot && evidence, 'Set AISY_CARD15_RELEASE_R2 and AISY_CARD15_BROWSER_EVIDENCE');
  const freeze = await fs.readFile(path.join(oldRoot, 'ROOT_FREEZE-r2.json'));
  assert.equal(crypto.createHash('sha256').update(freeze).digest('hex'),
    'a313977d3d87e7658cc12920a7a2a84f1f6a554e524a2f76e96da7fae213675d');
  await fs.access(path.join(candidate, 'dist/public/asset-manifest.json'));
  await fs.mkdir(evidence, { recursive: true });
  await fs.mkdir(testTemp, { recursive: true });
  directory = await fs.mkdtemp(path.join(testTemp, 'aisy-card15-browser-'));
  const runtime = path.join(directory, 'release-r2');
  await fs.cp(path.join(oldRoot, 'app-runtime'), runtime, { recursive: true });
  await fs.mkdir(path.join(runtime, 'dist'));
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  await fs.symlink(path.resolve(oldRoot, 'artifact/public'), path.join(runtime, 'dist/public'), linkType);
  await fs.symlink(path.join(candidate, 'node_modules'), path.join(runtime, 'node_modules'), linkType);
  const { createOwnerTestGrammarMissionCatalog, OWNER_TEST_SOURCE_SHA256 } = await import(
    pathToFileURL(path.join(runtime, 'services/grammar-mission-owner-test-catalog.js')));
  const { catalog } = createOwnerTestGrammarMissionCatalog();
  const dataFile = path.join(directory, 'synthetic-data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({ users: { [owner]: { created: now,
    sub_until: now + 90 * day, display_name: 'Grammar fixture',
    privacy_consent: { text_processing: true, voice_processing: false,
      policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() },
  } }, progress: {} }));
  const plan = await seedPlan(runtime, dataFile);
  const readDisk = async () => JSON.parse(await fs.readFile(dataFile, 'utf8'));
  const baseUrl = `http://127.0.0.1:${await availablePort()}`;
  const log = [];
  async function startServer(source) {
    child = spawn(process.execPath, ['--import', clock, 'server.js'], { cwd: source, windowsHide: true,
      env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(baseUrl).port,
        APP_URL: baseUrl, JWT_SECRET: jwtSecret, VK_ID_MODE: 'local', DATA_FILE: dataFile,
        DATABASE_PROVIDER: 'file', ADAPTIVE_LEARNING_ENABLED: 'true', WORKSHOP_ENABLED: 'true',
        GRAMMAR_MISSIONS_ENABLED: 'true', GRAMMAR_MISSIONS_CONTENT_MODE: 'owner_test',
        GRAMMAR_MISSIONS_ALLOWLIST: `3:${objective}`, GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: catalog.version,
        GRAMMAR_MISSIONS_OWNER_TEST_PACK_SHA256: OWNER_TEST_SOURCE_SHA256 }),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    child.stdout.on('data', (chunk) => log.push(chunk.toString()));
    child.stderr.on('data', (chunk) => log.push(chunk.toString()));
    await waitForReady(baseUrl, child, log);
  }
  stage = 'release-r2 plan and assisted answer';
  await startServer(runtime);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const session = await createActiveSubscriptionPage(browser, { baseUrl, username: owner, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block' } });
  page = session.page;
  const { context } = session;
  await context.addCookies([{ name: 'eb_token', value: jwt.sign({ u: owner }, jwtSecret, { expiresIn: '90d' }),
    url: baseUrl, httpOnly: true, sameSite: 'Lax' }]);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === baseUrl ? route.continue() : route.abort());
  const api = async (endpoint, data) => {
    const response = await (data === undefined
      ? context.request.get(`${baseUrl}${endpoint}`, { headers: ownerHeader })
      : context.request.post(`${baseUrl}${endpoint}`, { data, headers: { ...ownerHeader, Origin: baseUrl } }));
    const body = await response.json();
    assert.equal(response.status(), 200, `Unexpected status on ${endpoint}: ${body.error?.code || 'unknown'}`);
    return body;
  };
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#today-primary').click();
  await page.locator('.gm-view').waitFor({ timeout: 20_000 });
  const guided = await drive(catalog, (draft) => draft.phase === 'guided_question');
  const missionId = guided.missionId;
  assert.equal(guided.manifest.catalogVersion, catalog.version);
  assert.equal((await journal()).active.planBinding.status, 'bound');
  await page.locator('.gm-help-toggle').click();
  await page.locator('[data-gm-help="context_hint"]').click();
  await poll(async () => (await journal()).active?.fences.some((event) => event.kind === 'context_hint'
    && event.questionInstanceId === guided.currentQuestionInstanceId),
    'The r2 hint was not recorded');
  await answerDraft(catalog, guided, true);
  const prior = (await journal()).active.draft;
  assert.equal(prior.answers[0].action, 'answered');
  assert.equal(prior.feedback.grade.correct, false);
  assert.equal(prior.answers[0].supportEvents[0].kind, 'context_hint');

  stage = 'workshop upgrade and exact local continuation';
  await stopProcess(child);
  await startServer(candidate);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#today-open-workshop').tap();
  const workshop = page.locator('#aisy-workshop.on');
  await workshop.locator('[data-workshop-stage="door"] [data-workshop-action="enter"]').tap();
  await workshop.getByRole('button', { name: 'Грамматика', exact: true }).tap();
  await page.locator('#scr3.on').waitFor();
  assert.equal(new URL(page.url()).hash, '#workshop-lesson');
  await resumeMission();
  const resumed = (await journal()).active.draft;
  assert.equal(resumed.missionId, missionId);
  assert.equal(resumed.phase, prior.phase);
  assert.equal(resumed.currentQuestionInstanceId, prior.currentQuestionInstanceId);
  assert.deepEqual(resumed.answers, prior.answers);
  await capture('01-workshop-resumed-feedback');

  stage = 'checkpoint and lost completion response';
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await resumeMission();
  assert.deepEqual((await journal()).active.draft.answers, prior.answers);
  const missionPath = `/api/v1/grammar/missions/${missionId}`;
  const completionRoute = `**${missionPath}/completions`;
  const receiptRoute = `**${missionPath}/receipt`;
  let envelope;
  let originalReceipt;
  await page.route(receiptRoute, (route) => route.abort());
  await page.route(completionRoute, async (route) => {
    if (!envelope) {
      envelope = route.request().postDataJSON();
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      originalReceipt = (await response.json()).receipt;
    }
    // The real server committed successfully. Its first acknowledgement never reaches Chromium.
    await route.abort();
  });
  await drive(catalog, async (draft) => {
    if (draft.phase === 'checkpoint_intro') await capture('02-independent-checkpoint-intro');
    return draft.phase === 'result';
  });
  await poll(async () => (await journal()).pending.some((row) => row.state === 'unknown'),
    'The lost response did not leave the original completion queued');
  assert.ok(originalReceipt);
  assert.equal(await page.getByText('Квитанция сервера получена.').count(), 0);
  assert.deepEqual((await journal()).pending[0].envelope, envelope);
  assert.equal(originalReceipt.resultKind, 'independent_pass');
  assert.equal(originalReceipt.evidenceStage, 'independent');
  assert.ok(originalReceipt.participationFactId);
  assert.ok(originalReceipt.canonicalOutcomes.some((row) => row.role === 'guided' && row.assisted && !row.correct));
  const independent = originalReceipt.canonicalOutcomes.filter((row) => row.role === 'initial');
  assert.equal(independent.length, 4);
  assert.ok(independent.every((row) => row.correct && !row.assisted));
  await capture('03-response-lost-result-pending');

  stage = 'cold reopen, idempotent replay, history and plan';
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  const savedResult = page.locator('[data-gm-entry] .gm-entry-button');
  await savedResult.waitFor({ timeout: 15_000 });
  await resumeMission();
  await page.unroute(receiptRoute);
  await page.unroute(completionRoute);
  const retrySync = page.getByRole('button', { name: 'Проверить синхронизацию', exact: true });
  if (await retrySync.isVisible()) await retrySync.click();
  await page.getByText('Квитанция сервера получена.').waitFor({ timeout: 20_000 });
  await poll(async () => (await journal()).pending.length === 0, 'Recovered receipt left a queued completion');
  // The production worker polls every 30 seconds and also runs on server startup.
  await stopProcess(child);
  await startServer(candidate);
  const stateBefore = await waitForPlan(readDisk, missionId);
  assert.deepEqual((await api(`${missionPath}/completions`, envelope)).receipt, originalReceipt);
  assert.deepEqual((await api(`${missionPath}/receipt`)).receipt, originalReceipt);
  const missionFacts = (state) => ({
    objective: state.grammar_objectives[owner][objective],
    participation: state.grammar_participation.filter((row) => row.missionId === missionId),
    marks: state.grammar_unlocks.filter((row) => row.username === owner),
    plan: state.adaptive_learning_session_events.filter((row) => row.username === owner
      && row.source_type === 'grammar_mission'),
  });
  const facts = missionFacts(await readDisk());
  assert.deepEqual(facts, missionFacts(stateBefore));
  assert.equal(facts.participation.length, 1);
  assert.equal(facts.plan.length, 1);
  const planStatus = (await api(`${missionPath}/plan-status`)).plan;
  assert.equal(planStatus.status, 'applied');
  const history = await api('/api/v1/grammar/missions/history');
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].receiptId, originalReceipt.receiptId);
  assert.equal(history.items[0].planTarget.sessionId, plan.id);
  const detail = await api(`/api/v1/grammar/missions/history/${missionId}`);
  assert.equal(detail.receiptId, originalReceipt.receiptId);
  assert.ok(detail.answers.some((row) => row.supportKinds.includes('context_hint')));
  await capture('04-same-confirmed-result');
  await page.locator('#g_primary_action').click();
  await page.locator('#g_mission_history_entry').click();
  await page.locator('#g_area button.progress-work').first().click();
  await page.getByText(/Твой ответ:/u).first().waitFor();
  await capture('05-history-reopened');

  stage = 'due recall and ordinary practice';
  await advanceServer(2 * day);
  const { items } = await api('/api/v1/grammar/objectives');
  assert.equal(items.find((row) => row.objectiveRef.objectiveId === objective).recallAvailable, true);
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.getByRole('button', { name: 'Проверить память', exact: true }).first().click();
  await page.locator('.gm-view').waitFor();
  const recallId = (await journal()).active.draft.missionId;
  assert.notEqual(recallId, missionId);
  await drive(catalog, (draft) => draft.phase === 'result');
  await page.getByText('Квитанция сервера получена.').waitFor({ timeout: 20_000 });
  const recall = (await api(`/api/v1/grammar/missions/${recallId}/receipt`)).receipt;
  assert.equal(recall.resultKind, 'independent_pass');
  assert.notEqual(recall.evidenceStage, originalReceipt.evidenceStage);
  assert.deepEqual((await api('/api/v1/grammar/missions/history')).items.map((item) => item.receiptId),
    [recall.receiptId, originalReceipt.receiptId]);
  assert.equal(missionFacts(await readDisk()).plan.length, 1);
  await capture('06-due-recall-confirmed');
  await page.locator('#g_primary_action').click();
  await page.getByRole('button', { name: 'Выбрать тему', exact: true }).click();
  await page.locator('.grammar-topic').first().click();
  await page.getByRole('button', { name: 'Начать практику', exact: true }).click();
  await page.locator('#g_task_title').waitFor();
  await capture('07-ordinary-grammar-practice');
  assert.deepEqual(pageErrors, []);
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify({
    legacyArtifact: (JSON.parse(await fs.readFile(path.join(oldRoot,
      'artifact/public/asset-manifest.json'), 'utf8'))).releaseVersion,
    candidateArtifact: JSON.parse(await fs.readFile(path.join(candidate,
      'dist/public/asset-manifest.json'), 'utf8')).releaseVersion,
    missionId, receiptId: originalReceipt.receiptId, completionId: originalReceipt.completionId,
    initialStage: originalReceipt.evidenceStage, recallStage: recall.evidenceStage,
    historicalAnswers: prior.answers.length, canonicalAnswers: originalReceipt.canonicalOutcomes.length,
    initialParticipation: facts.participation.length, planEffects: facts.plan.length,
    historyReceiptIds: [recall.receiptId, originalReceipt.receiptId],
  }, null, 2));
  console.log('Grammar 15 browser PASS: r2 draft, Workshop and Practice, lost ACK, replay, history, plan and recall');
} catch (error) {
  console.error(`Grammar 15 browser failed during ${stage}`);
  if (page) {
    const state = await page.evaluate(async () => {
      const active = (await window.EasyBoostGrammarMissionOutbox?.inspect())?.active?.draft;
      return { phase: active?.phase, question: active?.currentQuestionInstanceId, answers: active?.answers.length,
        heading: document.querySelector('#g_area h2')?.textContent,
        action: document.querySelector('#g_primary_action')?.dataset.gmAction,
        status: document.querySelector('#gm_status,#g_area [role="alert"]')?.textContent };
    }).catch(() => null);
    console.error(JSON.stringify(state));
  }
  if (page && evidence) await capture('failure').catch(() => {});
  throw error;
} finally {
  await browser?.close();
  await stopProcess(child);
  if (directory) await fs.rm(directory, { recursive: true, force: true });
}
