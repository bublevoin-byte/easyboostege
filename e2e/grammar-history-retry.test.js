import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { GRAMMAR_CATALOG } from '../public/grammar-catalog.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady,
} from './browser-server-harness.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const username = 'grammar-history-retry-local';
const jwtSecret = 'grammar-history-retry-test-secret-32-characters';
const itemIndex = new Map(Object.values(GRAMMAR_CATALOG.bank)
  .flatMap((levels) => Object.values(levels).flat()).map((item) => [item.id, item]));

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-history-'));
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
    } }, progress: { [username]: {} },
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
  const historyRequests = [];
  const masteryRequests = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/v1/module-attempts')) {
      historyRequests.push(request.postDataJSON());
    }
    if (request.url().includes('/api/v1/grammar/mastery-events')) masteryRequests.push(request.url());
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('[data-grammar-dashboard]').waitFor();
  await page.evaluate(() => window.gStart(1));
  await page.locator('#g_card').waitFor();

  for (let index = 0; index < 16; index += 1) {
    if (index === 15) {
      await page.evaluate(() => {
        const binding = window.EasyBoostSync.currentOwnerBinding();
        const attempts = Array.from({ length: 20 }, (_, offset) => ({
          id: `00000000-0000-4000-8000-${String(offset + 1).padStart(12, '0')}`,
          module: 'grammar', activity: 'grammar_forms_topic_1', score: 1, maxScore: 1,
          durationMs: 1_000, metadata: { mode: 'topic_practice', source: 'builtin', grammarTopicId: 1 },
          _ownerGeneration: binding.generation,
        }));
        localStorage.setItem('easyboost_pending_module_attempts_v1',
          JSON.stringify({ version: 1, owners: { [binding.username]: attempts } }));
      });
    }
    const row = await page.evaluate(() => {
      const snapshot = window.S.grammarRunner;
      return snapshot.queue[snapshot.i];
    });
    const item = itemIndex.get(row.id);
    assert.ok(item, row.id);
    if (item.type === 'choice') {
      const displayIndex = row.optionIdsInOrder.indexOf(item.correctOptionId);
      assert.ok(displayIndex >= 0);
      await page.locator(`#g_choice_${displayIndex}`).click();
    } else {
      await page.locator('#g_inp').fill(item.ans[0]);
    }
    await page.locator('#g_primary_action').click();
    await page.locator('#g_review_title').waitFor();
    await page.locator('#g_primary_action').click();
    if (index < 15) await page.locator('#g_card[data-verdict]').waitFor({ state: 'detached' });
  }

  await page.locator('#g_result_title').waitFor({ timeout: 15_000 });
  await page.locator('[data-grammar-history-save="retry"]').waitFor();
  assert.match(await page.locator('#g_result_title').innerText(), /Подход завершён|Навык устойчив/u);
  assert.equal(historyRequests.length, 0, 'a full local queue must not claim or send the refused attempt');
  assert.ok(await page.evaluate(() => Boolean(window.S.grammarRunner)),
    'the terminal snapshot must remain for an exact history retry');
  const historyId = await page.evaluate(() => window.S.grammarRunner.evidence.id);
  const masteryCount = masteryRequests.length;
  assert.ok(masteryCount > 0, 'the mastery receipt was submitted separately');

  await page.evaluate(() => localStorage.removeItem('easyboost_pending_module_attempts_v1'));
  await page.locator('#g_primary_action').filter({ hasText: 'Повторить запись истории' }).click();
  await page.locator('#g_result_title').waitFor();
  await page.locator('[data-grammar-history-save="retry"]').waitFor({ state: 'detached' });
  await page.waitForFunction(() => window.S.grammarRunner === null);
  assert.equal(historyRequests.length, 1, 'the exact history attempt is sent once after queue space opens');
  assert.equal(historyRequests[0].id, historyId);
  assert.equal(masteryRequests.length, masteryCount, 'history retry does not resubmit confirmed mastery');
  const result = await page.locator('#g_card').innerText();
  const counters = async () => {
    const state = JSON.parse(await fs.readFile(file, 'utf8'));
    return {
      history: state.module_attempts.filter((attempt) => attempt.username === username),
      mastery: state.progress[username].grammarMastery[1],
    };
  };
  const saved = await counters();
  assert.equal(saved.history.length, 1);
  assert.equal(saved.history[0].id, historyId);
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_legacy_result_entry').click();
  await page.locator('#g_result_title').waitFor();
  assert.equal(await page.locator('#g_card').innerText(), result, 'reopening restores the same visible result');
  assert.deepEqual(await counters(), saved, 'reopening leaves history and mastery unchanged');
  assert.equal(historyRequests.length, 1, 'reopening does not resend history');
  assert.equal(masteryRequests.length, masteryCount, 'reopening does not resend mastery');
  assert.equal(await page.evaluate(() => window.S.grammarRunner), null);
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar history retry E2E passed: queue recovery, one history UUID, reopening, no mastery replay.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
