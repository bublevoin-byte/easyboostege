import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, openEgeHub, openPracticeSkill, stopProcess, waitForReady } from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const project = fileURLToPath(new URL('..', import.meta.url));
const username = 'mobile-controls-synthetic';
const jwtSecret = 'mobile-controls-local-only-synthetic-secret';
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-mobile-controls-'));
let child;
let browser;
try {
  const dataFile = path.join(temporary, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({ users: { [username]: {
    created: Date.now(), sub_until: Date.now() + 86_400_000,
    privacy_consent: { text_processing: true, voice_processing: false, policy_version: '2026-08-26-vk-id-v1' },
  } }, progress: {} }));
  const baseUrl = `http://127.0.0.1:${await availablePort()}`;
  const output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: project, windowsHide: true,
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(baseUrl).port, APP_URL: baseUrl,
      DATA_FILE: dataFile, DATABASE_PROVIDER: 'file', JWT_SECRET: jwtSecret, ADAPTIVE_LEARNING_ENABLED: 'false' }),
    stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const failures = [];
  for (const width of [320, 390]) {
    const { context, page } = await createActiveSubscriptionPage(browser, { baseUrl, username, jwtSecret,
      contextOptions: { viewport: { width, height: 844 }, colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' } });
    const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
    const goalRequests = [];
    page.on('request', (request) => { if (new URL(request.url()).pathname === '/api/v1/adaptive-learning/goal') goalRequests.push(request.method()); });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.locator('#scr1.on').waitFor({ state: 'visible' });
    if (await page.evaluate(() => document.documentElement.dataset.themePreference) !== 'light') failures.push(`${width}: fresh visit ignores Paper A light default`);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((value) => window.AisyTheme.set(value), theme);
      for (const [destination, id] of [['Сегодня', 'scr1'], ['Практика', 'aisy-practice'], ['ЕГЭ', 'aisy-ege'], ['Прогресс', 'scr10'], ['Профиль', 'scr11']]) {
        if (id === 'aisy-ege') await openEgeHub(page);
        else if (id === 'scr11') await page.locator('#aisy-shell-profile').click();
        else await page.getByRole('navigation', { name: 'Основные разделы' }).getByRole('button', { name: destination, exact: true }).click();
        await page.locator(`#${id}.on`).waitFor({ state: 'visible' });
        await page.waitForLoadState('networkidle');
        const overlap = await launcherOverlap(page);
        if (overlap.length) failures.push(`${width}/${theme}/${id}: Asya covers ${overlap.join(', ')}`);
      }
      const goal = page.locator('#profile_goal_edit');
      if (!await goal.isDisabled()) failures.push(`${width}/${theme}: disabled-rollout goal entry remains actionable`);
      await page.waitForFunction(() => document.getElementById('pf_ai')?.textContent === 'Текст разрешён · доступность при отправке');
      for (const skill of ['vocabulary', 'grammar', 'reading', 'listening', 'writing', 'speaking']) {
        await openPracticeSkill(page, skill);
        const screenId = { vocabulary: 'scr2', grammar: 'scr3', reading: 'scr7', listening: 'scr4', writing: 'scr8', speaking: 'scr9' }[skill];
        await page.locator(`#${screenId}.on`).waitFor({ state: 'visible' });
        await page.waitForLoadState('networkidle');
        const overlap = await launcherOverlap(page);
        if (overlap.length) failures.push(`${width}/${theme}/${skill}: Asya covers ${overlap.join(', ')}`);
        await page.getByRole('button', { name: 'Назад в раздел Практика', exact: true }).click();
      }
    }
    if (goalRequests.length) failures.push(`${width}: disabled rollout requested /goal ${goalRequests.length} times`);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
    await context.close();
  }
  assert.deepEqual(failures, [], failures.join('\n'));
  console.log('MOBILE_CONTROLS_OK: fresh light, explicit themes, Asya clearance on 11 screens, disabled goal entry; 320/390px. No paid calls.');
} finally {
  await browser?.close();
  await stopProcess(child);
  // This exact directory was created by this test and contains synthetic data only.
  await fs.rm(temporary, { recursive: true, force: true });
}

async function launcherOverlap(page) {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
    await Promise.all(finite.map((animation) => animation.finished.catch(() => {})));
  });
  return page.evaluate(() => {
    const launcher = document.getElementById('asya-launcher');
    const target = launcher?.getBoundingClientRect();
    if (!target || launcher.hidden || !launcher.getClientRects().length) return [];
    const controls = [...document.querySelectorAll('.screen.on button, .screen.on input, .screen.on select, #aisy-shell-back')];
    return controls.filter((element) => {
      if (element === launcher || element.hidden || !element.getClientRects().length) return false;
      const bounds = element.getBoundingClientRect();
      const rect = { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom };
      // Scrolled content above its clipping ancestor is not actually under the launcher.
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        const clip = parent.getBoundingClientRect();
        if (/(auto|scroll|hidden|clip)/u.test(style.overflowX)) {
          rect.left = Math.max(rect.left, clip.left); rect.right = Math.min(rect.right, clip.right);
        }
        if (/(auto|scroll|hidden|clip)/u.test(style.overflowY)) {
          rect.top = Math.max(rect.top, clip.top); rect.bottom = Math.min(rect.bottom, clip.bottom);
        }
      }
      if (rect.bottom <= 0 || rect.top >= innerHeight) return false;
      return Math.min(rect.right, target.right) - Math.max(rect.left, target.left) > 1
        && Math.min(rect.bottom, target.bottom) - Math.max(rect.top, target.top) > 1;
    }).map((element) => `${element.id || element.textContent.trim().slice(0, 55)} (${Math.round(element.getBoundingClientRect().top)}..${Math.round(element.getBoundingClientRect().bottom)}; launcher ${Math.round(target.top)}..${Math.round(target.bottom)})`);
  });
}
