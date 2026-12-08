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
const username = 'grammar-next-recovery-local';
const jwtSecret = 'grammar-next-recovery-test-secret-32-characters';
const itemIndex = new Map(Object.values(GRAMMAR_CATALOG.bank)
  .flatMap((levels) => Object.values(levels).flat()).map((item) => [item.id, item]));

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-next-'));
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
  await page.evaluate(() => window.gStart(1));
  const first = await page.evaluate(() => window.S.grammarRunner.queue[0]);
  const question = itemIndex.get(first.id);
  assert.ok(question);
  if (question.type === 'choice') {
    const displayIndex = first.optionIdsInOrder.indexOf(question.correctOptionId);
    await page.locator(`#g_choice_${displayIndex}`).click();
  } else {
    await page.locator('#g_inp').fill(question.ans[0]);
  }
  await page.locator('#g_primary_action').click();
  await page.locator('#g_review_title').waitFor();
  const checkpoint = await page.evaluate(() => {
    const snapshot = window.S.grammarRunner;
    const secondId = snapshot.queue[1].id;
    snapshot.phase = 'advance';
    snapshot.i = 1;
    snapshot.selectedChoice = null;
    snapshot.selectedOptionId = null;
    window.save();
    return { secondId, id: snapshot.sessionId };
  });

  for (let reload = 0; reload < 2; reload += 1) {
    await page.reload({ waitUntil: 'networkidle' });
    await openPracticeSkill(page, 'grammar');
    await page.locator('#g_task_title').waitFor();
    const restored = await page.evaluate(() => {
      const snapshot = window.S.grammarRunner;
      return { id: snapshot.sessionId, i: snapshot.i, done: snapshot.done,
        itemId: snapshot.queue[snapshot.i].id, outcomes: snapshot.itemOutcomes.length };
    });
    assert.deepEqual(restored, {
      id: checkpoint.id, i: 1, done: 1, itemId: checkpoint.secondId, outcomes: 1,
    }, `reload ${reload + 1} keeps exactly the next unanswered question`);
  }
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar Next recovery E2E passed: two reloads keep one answer and the next question.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
