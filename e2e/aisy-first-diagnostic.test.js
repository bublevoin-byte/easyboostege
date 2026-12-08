import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady } from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('..', import.meta.url));
const secret = 'first-diagnostic-local-fixture-secret-at-least-32-characters';
let temporaryDirectory;
let child;
let browser;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-first-diagnostic-'));
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const now = Date.now();
  const learner = (name) => ({ created: now, sub_until: now + 86_400_000, display_name: name,
    privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() } });
  await fs.writeFile(dataFile, JSON.stringify({ users: {
    firstlearner: learner('Новый ученик'), secondlearner: learner('Другой ученик'),
  }, progress: {} }));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const artifactDirectory = process.env.AISY_TODAY_EVIDENCE_DIRECTORY
    || path.join(directory, '.scratch/aisy-completion-implementation-20260915/diagnostic');
  await fs.mkdir(artifactDirectory, { recursive: true });
  const output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: directory,
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: secret, ADAPTIVE_LEARNING_ENABLED: 'true',
      WORKSHOP_ENABLED: 'true' }),
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, { baseUrl, username: 'firstlearner', jwtSecret: secret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const guards = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl,
    allowedHttpResponses: [{ method: 'POST', path: '/api/v1/adaptive-learning/diagnostics/:id/answers', status: 409 },
      { method: 'POST', path: '/api/v1/adaptive-learning/diagnostics/start', status: 429 },
      { method: 'GET', path: '/api/v1/adaptive-learning/sessions/current', status: 404 }, // No personal session yet.
      { method: 'GET', path: '/api/v1/me', status: 401 }] }); // Explicit logout below.
  const starts = [];
  const answerRequests = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/diagnostics/start')) starts.push(request);
    if (request.method() === 'POST' && request.url().endsWith('/answers')) answerRequests.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] });
  });
  const today = async () => {
    await page.locator('#scr1.on #today-hero[data-state="ready"]').waitFor({ state: 'visible', timeout: 10_000 });
  };
  const continueInWorkshop = async () => {
    await page.locator('#today-open-workshop').press('Enter');
    await page.locator('#aisy-workshop.on [data-workshop-action=enter]').press('Enter');
    await page.locator('#aisy-workshop.on [data-workshop-action=map]').press('Enter');
    await page.locator('#aisy-workshop.on [data-workshop-action=continue]').press('Enter');
  };
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await today();
  await page.locator('#today-primary').press('Enter');
  await page.locator('#aisy-plan.on #adaptive_diagnostic_entry').waitFor();
  assert.equal(starts.length, 0, 'Today opens the introduction before any diagnostic starts');
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  await continueInWorkshop();
  await page.locator('#aisy-plan.on #adaptive_diagnostic_entry').waitFor({ timeout: 10_000 });
  assert.equal(starts.length, 0, 'workshop Continue opens the same diagnostic introduction without starting');
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  await page.locator('#aisy-shell-profile').click();
  await page.locator('#profile_adaptive_plan').waitFor({ state: 'visible' });
  await page.locator('#profile_adaptive_plan').click();
  await page.locator('#aisy-plan.on').waitFor({ state: 'visible' });
  assert.equal(starts.length, 0, 'fresh Profile opens the real plan without visiting Progress or starting a test');
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  assert.equal(await page.locator('#today-primary').innerText(), 'Пройти диагностику');
  await page.locator('#today-diagnostic-defer').click({ timeout: 3_000 });
  assert.equal(await page.locator('#today-primary').innerText(), 'Начать практику');
  assert.match(await page.locator('#today-diagnostic-copy').innerText(), /не оценк/u);
  assert.equal(starts.length, 0, 'deferral must not create an assessment');
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  assert.equal(await page.locator('#today-primary').innerText(), 'Начать практику');
  await page.locator('#today-diagnostic-return').click();
  await page.locator('#aisy-plan.on #adaptive_diagnostic_entry').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(starts.length, 0, 'the entry explains timing and purpose before creating a run');
  assert.match(await page.locator('#adaptive_diagnostic_entry').innerText(), /15 минут[\s\S]*20 минут/u);
  await page.screenshot({ path: path.join(artifactDirectory, 'entry-375.png') });
  await page.evaluate(() => {
    window.__diagnosticStorageSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (String(key).startsWith('aisy:diagnostic-pending:')) throw new DOMException('fixture quota', 'QuotaExceededError');
      return window.__diagnosticStorageSet.call(this, key, value);
    };
  });
  await page.locator('#adaptive_diagnostic_start').click();
  await page.getByText(/Не удалось сохранить отправку на устройстве/u).waitFor({ state: 'visible' });
  assert.equal(starts.length, 0, 'a storage failure cannot send an operation without a durable retry key');
  await page.evaluate(() => { Storage.prototype.setItem = window.__diagnosticStorageSet; delete window.__diagnosticStorageSet; });
  await page.route('**/api/v1/adaptive-learning/diagnostics/start', route => route.fulfill({
    status: 429, contentType: 'application/json', body: JSON.stringify({ error: { code: 'DIAGNOSTIC_START_RATE_LIMIT' } }),
  }), { times: 1 });
  await page.locator('#adaptive_diagnostic_start').click();
  await page.getByText('Лимит запросов исчерпан. Попробуйте позже.').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#adaptive_diagnostic_start').isEnabled(), true);
  assert.equal(starts.length, 1, 'the rejected start was requested exactly once');
  await page.locator('#adaptive_diagnostic_start').click();
  await page.locator('#aisy-plan.on #adaptive_diagnostic_form:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(() => {
    const answer = document.querySelector('input[name="adaptive_diagnostic_choice"]');
    const box = answer?.getBoundingClientRect();
    return box && box.top >= 0 && box.bottom <= window.innerHeight && document.activeElement === answer;
  });
  const firstId = await page.locator('#adaptive_diagnostic').getAttribute('data-diagnostic-id');
  const firstItem = await page.locator('#adaptive_diagnostic').getAttribute('data-item-id');
  assert.ok(firstItem);
  assert.equal(starts.length, 2);
  for (const id of ['adaptive_session_composer', 'adaptive_goal_form', 'adaptive_commercial', 'adaptive_deep_diagnostic_start', 'aisy-shell-back']) {
    assert.equal(await page.locator('#' + id).isVisible(), false, `${id} must not compete with the active question`);
  }
  const inspectChoices = async () => {
    const measurements = await page.locator('.adaptive-diagnostic-choice').evaluateAll(labels => labels.map(label => {
      const radio = label.querySelector('input').getBoundingClientRect();
      const copy = label.querySelector('.diagnostic-choice-copy').getBoundingClientRect();
      return { gap: copy.left - radio.right, height: label.getBoundingClientRect().height, overflow: copy.right > label.getBoundingClientRect().right };
    }));
    assert.ok(measurements.every(value => value.gap >= 8 && value.height >= 44 && !value.overflow), JSON.stringify(measurements));
  };
  await inspectChoices();
  await page.screenshot({ path: path.join(artifactDirectory, 'active-375.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await inspectChoices();
  await page.screenshot({ path: path.join(artifactDirectory, 'active-390.png') });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
  await inspectChoices();
  const accepted = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/answers'));
  await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
  assert.equal((await accepted).status(), 201);
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  assert.equal(await page.locator('#today-primary').innerText(), 'Продолжить диагностику');
  await continueInWorkshop();
  await page.locator('#aisy-plan.on #adaptive_diagnostic_form:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#adaptive_diagnostic').getAttribute('data-diagnostic-id'), firstId);
  const resumedItem = await page.locator('#adaptive_diagnostic').getAttribute('data-item-id');
  assert.ok(resumedItem && resumedItem !== firstItem, 'the accepted answer moved the same diagnostic to its next item');
  assert.equal(starts.length, 2, 'workshop resume reads the existing run instead of starting it again');
  console.log('Fresh profile:', { diagnosticId: firstId, firstItem, resumedItem });
  // The server accepts the answer but its response and the immediate reconciliation are lost.
  guards.networkGuard.setOffline(true);
  const acceptedItem = await page.locator('#adaptive_diagnostic').getAttribute('data-item-id');
  await page.route('**/api/v1/adaptive-learning/diagnostics/current', route => route.abort('failed'));
  await page.route('**/api/v1/adaptive-learning/diagnostics/*/answers', async route => {
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    await route.abort('failed');
  }, { times: 1 });
  await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
  await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
  await page.locator('#adaptive_diagnostic[data-state="unknown"]').waitFor();
  assert.equal(await page.locator('#adaptive_diagnostic_question').evaluate(fieldset => fieldset.disabled), true);
  assert.equal(await page.locator('input[name="adaptive_diagnostic_choice"]:enabled').count(), 0);
  assert.equal(await page.locator('input[name="adaptive_diagnostic_choice"]:checked').count(), 1);
  await page.screenshot({ path: path.join(artifactDirectory, 'unknown-375.png') });
  const durable = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('aisy:diagnostic-pending:')).map(key => JSON.parse(localStorage.getItem(key))));
  assert.equal(durable.length, 1);
  assert.equal(durable[0].body.itemId, acceptedItem);
  await page.unroute('**/api/v1/adaptive-learning/diagnostics/current');
  guards.networkGuard.setOffline(false);
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  await page.locator('#today-primary').click();
  await page.locator('#aisy-plan.on #adaptive_diagnostic[data-state="active"]').waitFor();
  assert.notEqual(await page.locator('#adaptive_diagnostic').getAttribute('data-item-id'), acceptedItem);
  assert.equal(answerRequests.length, 2, 'reload reconciles the accepted answer without posting it again');

  // A transport that never completes must unlock recovery after the real 12-second bound.
  guards.networkGuard.setOffline(true);
  let releaseHung;
  await page.route('**/api/v1/adaptive-learning/diagnostics/*/answers', route => new Promise(resolve => {
    releaseHung = async () => { await route.abort('failed').catch(() => {}); resolve(); };
  }), { times: 1 });
  await page.locator('input[name="adaptive_diagnostic_choice"]').last().check();
  await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
  await page.locator('#adaptive_diagnostic[data-state="unknown"]').waitFor({ timeout: 20_000 });
  assert.equal(await page.locator('#adaptive_diagnostic_question').evaluate(fieldset => fieldset.disabled), true);
  assert.equal(await page.locator('input[name="adaptive_diagnostic_choice"]:enabled').count(), 0);
  await releaseHung();
  const retryAccepted = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/answers'));
  await page.locator('#adaptive_diagnostic_retry').click();
  assert.equal((await retryAccepted).status(), 201);
  assert.deepEqual(answerRequests[3], answerRequests[2], 'unknown outcome retries the exact frozen body and idempotency key');
  guards.networkGuard.setOffline(false);
  await page.locator('#adaptive_diagnostic[data-state="active"]').waitFor();
  let answers = 3;
  while (await page.locator('#adaptive_diagnostic_form').isVisible()) {
    assert.ok(answers < 13, 'short diagnostic must remain bounded');
    await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
    await inspectChoices();
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/answers'));
    await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
    const response = await saved;
    assert.equal(response.status(), 201);
    const result = await response.json();
    answers += 1;
    if (result.diagnostic.status === 'ready') break;
    await page.waitForFunction((id) => document.getElementById('adaptive_diagnostic')?.dataset.itemId === id, result.item.id);
  }
  const completed = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/complete'));
  await page.locator('#adaptive_diagnostic_complete').click();
  assert.equal((await completed).status(), 201);
  await page.locator('#adaptive_diagnostic_result').waitFor({ state: 'visible' });
  assert.match(await page.locator('#adaptive_diagnostic_findings').innerText(), /Что уже получилось[\s\S]*Что потренировать/u);
  assert.match(await page.locator('#adaptive_diagnostic_confidence').innerText(), /предварительные[\s\S]*не уровень CEFR/u);
  assert.equal(await page.locator('#adaptive_diagnostic_next').innerText(), 'Настроить цель');
  await page.screenshot({ path: path.join(artifactDirectory, 'result-375.png') });
  await page.locator('#adaptive_diagnostic_next').click();
  await page.locator('#adaptive_goal_form').waitFor({ state: 'visible' });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-hero[data-state="empty"]').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#today-primary').innerText(), 'Настроить цель');
  assert.equal(await page.locator('#today-diagnostic-return').isVisible(), false);
  assert.equal(starts.length, 2, 'completion must not restart first assessment');
  await page.locator('#today-primary').click();
  await page.locator('#adaptive_goal_form').waitFor({ state: 'visible' });
  await page.locator('#adaptive_target_score').fill('80');
  await page.locator('#adaptive_exam_date').fill(new Date(now + 180 * 86_400_000).toISOString().slice(0, 10));
  await page.locator('#adaptive_weekly_minutes').fill('300');
  const goalSaved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith('/adaptive-learning/goal'));
  await page.locator('#adaptive_goal_form button[type="submit"]').click();
  assert.ok((await goalSaved).ok());
  await page.locator('#adaptive_goal_next').click();
  await page.locator('#adaptive_session_composer input[value="15"]').check();
  await page.locator('#adaptive_session_preview').click();
  await page.locator('#adaptive_session_create').waitFor({ state: 'visible' });
  await page.locator('#adaptive_session_create').click();
  await page.locator('#adaptive_session_start').waitFor({ state: 'visible' });
  await page.locator('#adaptive_session_start').click();
  await page.waitForFunction(() => {
    const screen = document.querySelector('.screen.on');
    return screen && !['aisy-plan', 'scr1'].includes(screen.id);
  });
  const session = await (await context.request.get(`${baseUrl}/api/v1/adaptive-learning/sessions/current`)).json();
  assert.ok(session.execution?.currentBlockId, 'the first real assignment belongs to the server-owned session');
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#aisy-shell-profile').click();
  await page.locator('#profile_logout').click();
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'networkidle' }),
    page.locator('#profile_action_accept').click(),
  ]);
  await page.locator('#scr5.on').waitFor({ state: 'visible', timeout: 10_000 });
  await context.addCookies([{ name: 'eb_token', value: jwt.sign({ u: 'secondlearner' }, secret, { expiresIn: '1h' }), url: baseUrl, httpOnly: true, sameSite: 'Lax' }]);
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  assert.equal(await page.locator('#today-primary').innerText(), 'Пройти диагностику', 'another owner has a separate first-step decision');
  guards.networkGuard.setOffline(true);
  await page.route('**/api/v1/adaptive-learning/diagnostics/current', (route) => route.abort('failed'));
  await page.locator('#today-primary').click();
  await page.locator('#aisy-plan.on').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('adaptive_diagnostic_notice')?.textContent.includes('Не удалось восстановить'));
  assert.equal(await page.locator('#adaptive_diagnostic_retry').isVisible(), true, 'a failed restore has a visible recovery action');
  assert.equal(starts.length, 2, 'an unreadable current diagnostic must never silently create another run');
  await page.unroute('**/api/v1/adaptive-learning/diagnostics/current');
  guards.networkGuard.setOffline(false);
  await page.locator('#adaptive_diagnostic_retry').click();
  await page.locator('#adaptive_diagnostic_start').waitFor({ state: 'visible' });
  await page.locator('#adaptive_diagnostic_start').click();
  await page.locator('#adaptive_diagnostic_form').waitFor({ state: 'visible' });
  // The actual server hard deadline is covered by adaptive-diagnostic.test.js; this checks its exact HTTP UI contract.
  await page.route('**/api/v1/adaptive-learning/diagnostics/*/answers', route => route.fulfill({
    status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'DIAGNOSTIC_TIME_EXPIRED' } }),
  }), { times: 1 });
  await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
  await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
  await page.locator('#adaptive_diagnostic[data-state="expired"]').waitFor();
  assert.equal(await page.locator('#adaptive_diagnostic_form').isVisible(), false);
  assert.equal(await page.locator('#adaptive_diagnostic_start').innerText(), 'Начать новую попытку');
  await page.screenshot({ path: path.join(artifactDirectory, 'expired-375.png') });
  assert.equal(starts.length, 3, 'expiry does not silently start a replacement');
  assert.equal(guards.paidBoundaryCalls.length, 0);
  assert.deepEqual(guards.browserFailures, []);
  assert.deepEqual(guards.networkGuard.failures, []);
  console.log('first diagnostic e2e: entry, isolated task canvas, native radio geometry, exact retry after timeout, accepted-answer reload, result-to-goal, owner switch and explicit expiry recovery passed; no paid calls');
} finally {
  if (browser) await browser.close();
  if (child) await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
