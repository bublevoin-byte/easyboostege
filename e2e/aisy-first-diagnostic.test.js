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
  const output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: directory,
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: secret, ADAPTIVE_LEARNING_ENABLED: 'true' }),
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, { baseUrl, username: 'firstlearner', jwtSecret: secret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const guards = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
  const starts = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/diagnostics/start')) starts.push(request);
  });
  const today = async () => {
    await page.locator('#scr1.on #today-hero[data-state="ready"]').waitFor({ state: 'visible', timeout: 10_000 });
  };
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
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
  await page.locator('#scr10.on #adaptive_diagnostic_form:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForFunction(() => {
    const answer = document.querySelector('input[name="adaptive_diagnostic_choice"]');
    const box = answer?.getBoundingClientRect();
    return box && box.top >= 0 && box.bottom <= window.innerHeight && document.activeElement === answer;
  });
  const firstId = await page.locator('#adaptive_diagnostic').getAttribute('data-diagnostic-id');
  assert.equal(starts.length, 1);
  await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
  const accepted = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/answers'));
  await page.locator('#adaptive_diagnostic_form button[type="submit"]').click();
  assert.equal((await accepted).status(), 201);
  await page.reload({ waitUntil: 'networkidle' });
  await today();
  assert.equal(await page.locator('#today-primary').innerText(), 'Продолжить диагностику');
  await page.locator('#today-primary').click();
  await page.locator('#scr10.on #adaptive_diagnostic_form:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#adaptive_diagnostic').getAttribute('data-diagnostic-id'), firstId);
  assert.equal(starts.length, 1, 'resume reads the existing run instead of starting it again');
  let answers = 1;
  while (await page.locator('#adaptive_diagnostic_form').isVisible()) {
    assert.ok(answers < 13, 'short diagnostic must remain bounded');
    await page.locator('input[name="adaptive_diagnostic_choice"]').first().check();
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
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-hero[data-state="empty"]').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#today-primary').innerText(), 'Настроить цель');
  assert.equal(await page.locator('#today-diagnostic-return').isVisible(), false);
  assert.equal(starts.length, 1, 'completion must not restart first assessment');
  await page.locator('#aisy-shell-nav [data-destination="profile"]').click();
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
  await page.route('**/api/v1/adaptive-learning/diagnostics/current', (route) => route.abort('failed'));
  await page.locator('#today-primary').click();
  await page.locator('#scr10.on').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('adaptive_diagnostic_notice')?.textContent.includes('Не удалось восстановить'));
  assert.equal(await page.locator('#adaptive_goal_notice').isVisible(), true, 'a failed restore is explained on the visible plan');
  assert.equal(starts.length, 1, 'an unreadable current diagnostic must never silently create another run');
  assert.equal(guards.paidBoundaryCalls.length, 0);
  assert.deepEqual(guards.browserFailures, []);
  console.log('first diagnostic e2e: defer/reload/return/start/resume/complete/owner-switch/fail-closed current read passed; no paid calls');
} finally {
  if (browser) await browser.close();
  if (child) await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
