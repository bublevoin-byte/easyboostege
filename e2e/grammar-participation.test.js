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
const username = 'grammar-participation-local';
const jwtSecret = 'grammar-participation-test-secret-32-characters';
const itemIndex = new Map(Object.values(GRAMMAR_CATALOG.bank)
  .flatMap((levels) => Object.values(levels).flat())
  .map((item) => [item.id, item]));
const captureDirectory = process.env.GRAMMAR_PARTICIPATION_CAPTURE_DIR || null;

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-participation-'));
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
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('[data-grammar-dashboard]').waitFor();
  await page.evaluate(() => {
    window.gStart(1);
    window.gTheory(1);
    window.gResume();
  });
  await page.locator('#g_card').waitFor();

  for (let index = 0; index < 16; index += 1) {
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
  const result = await page.locator('#g_card').innerText();
  assert.match(result, /Подход выполнен/u);
  assert.match(result, /Для освоения нужен самостоятельный подход/u);
  assert.equal(await page.evaluate(() => window.S.grammarMastery?.[1]?.stage), 'not_started');
  if (captureDirectory) {
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(captureDirectory, 'participation-result.png'), fullPage: true });
  }
  await page.locator('button.grammar-secondary').filter({ hasText: 'К каталогу тем' }).click();
  await page.locator('[data-grammar-dashboard]').waitFor();
  const topic = await page.locator('.grammar-topic').filter({ hasText: 'Present Simple и Continuous' }).first().innerText();
  assert.match(topic, /Подход выполнен/u);
  if (captureDirectory) {
    await page.locator('.grammar-topic').filter({ hasText: 'Present Simple и Continuous' }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(captureDirectory, 'participation-catalog.png'), fullPage: true });
  }
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar participation E2E passed: completed assisted work without mastery promotion.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
