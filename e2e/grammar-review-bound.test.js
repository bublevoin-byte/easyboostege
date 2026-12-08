import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady,
} from './browser-server-harness.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const username = 'grammar-review-bound-local';
const jwtSecret = 'grammar-review-bound-local-test-secret-32-characters';
const dueRecord = { masteryVersion: 2, masteryRevision: 1, stage: 'learned', reviewStep: 0, eligibleAt: 1 };
const captureDirectory = process.env.GRAMMAR_REVIEW_CAPTURE_DIR || null;

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-review-bound-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const file = path.join(temporaryDirectory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    users: { [username]: {
      created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: {
        text_processing: true, voice_processing: false,
        policy_version: '2026-08-26-vk-id-v1', updated_at: Date.now(),
      },
    } },
    progress: { [username]: { grammarMastery: { 1: dueRecord } } },
  }));
  const serverLog = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env, EASYBOOST_DISABLE_DOTENV: 'true', NODE_ENV: 'test',
      PORT: String(port), APP_URL: baseUrl, DATABASE_PROVIDER: 'file', DATA_FILE: file,
      JWT_SECRET: jwtSecret, TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '',
      XAI_ENABLED: 'false', VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  server.stdout.on('data', (chunk) => serverLog.push(chunk.toString()));
  server.stderr.on('data', (chunk) => serverLog.push(chunk.toString()));
  await waitForReady(baseUrl, server, serverLog);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl, username, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const pageErrors = [];
  const historyIds = [];
  const masteryEvents = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.method() !== 'POST') return;
    const endpoint = new URL(request.url()).pathname;
    if (endpoint === '/api/v1/module-attempts') historyIds.push(request.postDataJSON().id);
    if (endpoint.includes('/api/v1/grammar/mastery-events')) masteryEvents.push(request.postDataJSON());
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('[data-grammar-dashboard]').waitFor();
  await page.evaluate((record) => {
    window.S.grammarMastery = { 1: record };
    window.save();
    window.gReview();
  }, dueRecord);
  await page.locator('#g_inp').waitFor();
  const initial = await page.evaluate(() => window.S.grammarRunner.queue.length);
  assert.equal(initial, 2, 'one due topic issues two original review questions');

  await page.locator('#g_inp').fill('banana');
  await page.locator('#g_primary_action').click();
  await page.locator('#g_review_title').waitFor();
  assert.match(await page.locator('#g_card').innerText(), /одна учебная повторная попытка/u);
  if (captureDirectory) await page.screenshot({ path: path.join(captureDirectory, 'review-first-error.png'), fullPage: true });
  assert.equal(await page.evaluate(() => window.S.grammarRunner.queue.length), initial + 1);
  await page.locator('#g_primary_action').click();
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_inp').waitFor();
  assert.equal(await page.evaluate(() => window.S.grammarRunner.queue.length), initial + 1);

  let submittedAfterReload = 0;
  while (submittedAfterReload < initial * 2) {
    const input = page.locator('#g_inp');
    if (!await input.isVisible().catch(() => false)) break;
    await input.fill('banana');
    await page.locator('#g_primary_action').click();
    await page.locator('#g_review_title').waitFor();
    submittedAfterReload += 1;
    const length = await page.evaluate(() => window.S.grammarRunner.queue.length);
    assert.ok(length <= initial * 2, 'review queue stays bounded after repeated misses');
    if (submittedAfterReload === initial * 2 - 1) {
      await page.evaluate(() => {
        const owner = window.EasyBoostSync.currentOwnerBinding();
        const attempts = Array.from({ length: 20 }, (_, offset) => ({
          id: `00000000-0000-4000-8000-${String(offset + 1).padStart(12, '0')}`,
          module: 'grammar', activity: 'grammar_forms_topic_1', score: 1, maxScore: 1, durationMs: 1_000,
          metadata: { mode: 'topic_practice', source: 'builtin', grammarTopicId: 1 },
          _ownerGeneration: owner.generation,
        }));
        localStorage.setItem('easyboost_pending_module_attempts_v1',
          JSON.stringify({ version: 1, owners: { [owner.username]: attempts } }));
      });
    }
    await page.locator('#g_primary_action').click();
    if (submittedAfterReload === initial * 2 - 1) break;
    await input.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
  }
  await page.locator('#g_review_result_title').waitFor({ timeout: 15_000 });
  assert.equal(await page.evaluate(() => window.S.grammarRunner.queue.length), initial * 2);
  await page.locator('[data-grammar-history-save="retry"]').waitFor();
  const pending = await page.evaluate(() => window.S.grammarRunner);
  const historyId = Object.values(pending.evidence)[0].id;
  assert.ok(historyId);
  assert.equal(historyIds.includes(historyId), false);
  const masteryCount = masteryEvents.length;
  assert.ok(masteryCount > 0);
  await page.evaluate(() => localStorage.removeItem('easyboost_pending_module_attempts_v1'));
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_review_result_title').waitFor();
  await page.locator('[data-grammar-history-save="retry"]').waitFor({ state: 'detached' });
  assert.equal(historyIds.filter((id) => id === historyId).length, 1);
  assert.equal(masteryEvents.length, masteryCount);
  const persisted = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(persisted.module_attempts.filter((attempt) => attempt.id === historyId
    && attempt.username === username).length, 1);
  if (captureDirectory) {
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(captureDirectory, 'review-result.png'), fullPage: true });
  }
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar due-review E2E passed for bounded queue, reload, history recovery and terminal result.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
