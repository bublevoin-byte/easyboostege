/* Bounded local diagnostic for ticket 39; never release acceptance. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from '../../../e2e/browser-server-harness.js';
import {
  createReleaseServerEnvironment, prepareReleaseBrowserBoundary,
} from '../../../e2e/aisy-learner-release-safety.js';

const directory = fileURLToPath(new URL('../../..', import.meta.url));
const waitForTransition = process.argv.includes('--ready');
const startedAt = Date.now();
let browser;
let child;
let fixture;
try {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'practice-transition39-'));
  const baseUrl = `http://127.0.0.1:${await availablePort()}`;
  const jwtSecret = 'practice-transition39-test-secret-at-least-32-chars';
  const dataFile = path.join(fixture, 'data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: { learner: {
      created: now, sub_until: now + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: false,
        policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() },
    } }, progress: { learner: {} },
  }));
  const output = [];
  child = spawn(process.execPath, [path.join(directory, 'server.js')], {
    cwd: directory,
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: new URL(baseUrl).port, APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => output.push(chunk.toString()));
  child.stderr.on('data', chunk => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl, username: 'learner', jwtSecret,
    contextOptions: { viewport: { width: 320, height: 720 }, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const boundary = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
  page.setDefaultTimeout(5_000);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor({ state: 'visible' });
  await page.getByRole('navigation', { name: 'Основные разделы' })
    .getByRole('button', { name: 'Практика', exact: true }).press('Enter');
  await page.locator('#aisy-practice.on').waitFor({ state: 'visible' });
  await page.locator('.practice-row[data-skill="vocabulary"]')
    .getByRole('button', { name: 'Открыть: Слова', exact: true }).press('Enter');
  await page.locator('#scr2.on').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement === document.querySelector('#scr2 main'));
  await page.getByRole('button', { name: /^Начать ·/u }).press('Enter');
  await page.locator('#scr2.on .vocab-practice-card').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.id === 'w_session_title');
  const back = page.getByRole('button', { name: 'Назад в раздел Практика', exact: true });
  await back.press('Enter');
  await page.locator('#aisy-practice.on').waitFor({ state: 'visible' });

  // Hold only the next real browser frame callbacks across the resume transition.
  // Flush them on a native frame before or after the public Back focus operation.
  await page.evaluate(() => {
    const nativeFrame = window.requestAnimationFrame.bind(window);
    const callbacks = [];
    window.requestAnimationFrame = callback => { callbacks.push(callback); return callbacks.length; };
    window.practice39FlushFrame = () => new Promise(resolve => nativeFrame(timestamp => {
      window.requestAnimationFrame = nativeFrame;
      const count = callbacks.length;
      callbacks.splice(0).forEach(callback => callback(timestamp));
      resolve(count);
    }));
  });
  await page.locator('.practice-row[data-skill="vocabulary"][data-state="continue"]')
    .getByRole('button', { name: 'Продолжить: Слова', exact: true }).press('Enter');
  await page.locator('#scr2.on .vocab-practice-card').waitFor({ state: 'visible' });
  let frameCount;
  if (waitForTransition) {
    frameCount = await page.evaluate(() => window.practice39FlushFrame());
    await page.waitForFunction(() => document.activeElement === document.querySelector('#scr2 main'));
  }
  await back.focus();
  if (!waitForTransition) frameCount = await page.evaluate(() => window.practice39FlushFrame());
  const beforeEnter = await page.evaluate(() => ({
    active: document.querySelector('.screen.on')?.id,
    focus: document.activeElement?.id || document.activeElement?.tagName,
    backFocused: document.activeElement?.id === 'aisy-shell-back',
    readingLabel: document.querySelector('.practice-row[data-skill="reading"] button')?.getAttribute('aria-label'),
  }));
  await page.keyboard.press('Enter');
  const reading = page.locator('.practice-row[data-skill="reading"]')
    .getByRole('button', { name: 'Открыть: Чтение', exact: true });
  const evidence = { waitForTransition, frameCount, beforeEnter,
    afterEnter: await page.evaluate(() => document.querySelector('.screen.on')?.id),
    readingAccessible: await reading.count(), browserErrors: boundary.browserFailures,
    networkErrors: boundary.networkGuard.failures, paidCalls: boundary.paidBoundaryCalls,
    elapsedMs: Date.now() - startedAt };
  console.log(JSON.stringify(evidence));
  assert.deepEqual(evidence.browserErrors, []);
  assert.deepEqual(evidence.networkErrors, []);
  assert.deepEqual(evidence.paidCalls, []);
  assert.equal(evidence.readingAccessible, 1,
    'After keyboard Back from resumed Words, the exact Reading action must be accessible');
  await reading.press('Enter');
  await page.locator('#scr7.on .reading-hub').waitFor({ state: 'visible' });
  console.log(`Practice transition diagnostic passed (${Date.now() - startedAt} ms).`);
} finally {
  if (browser) await browser.close();
  await stopProcess(child);
  if (fixture) await fs.rm(fixture, { recursive: true, force: true });
}
