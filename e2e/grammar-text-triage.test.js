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
const username = 'grammar-triage-local';
const jwtSecret = 'grammar-triage-local-test-secret-32-characters';
const expectations = [
  ['watch', 'known_error', 'agreement'],
  ['is watching', 'known_error', 'confusion_pair'],
  ['watchse', 'possible_typo', null],
  ['banana', 'unclassified', null],
];

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-triage-'));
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
    progress: { [username]: {} },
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

  for (const [answer, status, errorCode] of expectations) {
    await page.evaluate(() => {
      window.gStart(1);
      const snapshot = window.S.grammarRunner;
      const id = 'core.g.1.f.1';
      const existing = snapshot.queue.findIndex((row) => row.id === id);
      if (existing >= 0) [snapshot.queue[0], snapshot.queue[existing]] = [snapshot.queue[existing], snapshot.queue[0]];
      else snapshot.queue[0] = { id, topicId: 1, transfer: false };
      snapshot.reservedItemIds = snapshot.queue.map((row) => row.id);
      window.save();
    });
    await page.reload({ waitUntil: 'networkidle' });
    await openPracticeSkill(page, 'grammar');
    await page.locator('#g_inp').fill(answer);
    await page.locator('#g_primary_action').click();
    await page.locator('#g_review_title').waitFor();
    const outcome = await page.evaluate(() => window.S.grammarRunner.itemOutcomes[0]);
    assert.equal(outcome.errorCode, errorCode, `${answer}: no invented weakness`);
    assert.equal(outcome.correct, false);
    if (status !== 'known_error') {
      const exact = await page.evaluate(() => window.S.grammarRunner.independentErrors?.[1] || null);
      assert.equal(exact, null, `${answer}: no precise evidence from ${status}`);
    }
  }
  const acceptedVariant = "We're not waiting for anyone.";
  await page.evaluate(() => {
    window.gStart(1);
    const snapshot = window.S.grammarRunner;
    const id = 'core.g.1.correction.5';
    const existing = snapshot.queue.findIndex((row) => row.id === id);
    if (existing >= 0) [snapshot.queue[0], snapshot.queue[existing]] = [snapshot.queue[existing], snapshot.queue[0]];
    else snapshot.queue[0] = { id, topicId: 1, transfer: false };
    snapshot.reservedItemIds = snapshot.queue.map((row) => row.id);
    window.save();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_inp').fill(acceptedVariant);
  await page.locator('#g_primary_action').click();
  await page.locator('#g_review_title').waitFor();
  assert.equal(await page.locator('#g_card').getAttribute('data-verdict'), 'correct');
  assert.equal(await page.locator('#g_review_title').innerText(), acceptedVariant,
    'the accepted learner variant stays the prominent answer');
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar text triage E2E passed for authored, typo and unclassified answers.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
