import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';

const project = process.env.LISTENING_CLOCK_CONTROL_SOURCE || fileURLToPath(new URL('../', import.meta.url));
const port = await availablePort();
const origin = `http://127.0.0.1:${port}`;
const jwtSecret = randomBytes(32).toString('hex');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-clock-r5-'));
const dataFile = path.join(temporary, 'data.json');
const padKey = 'test-listening-r5-storage-padding';
const evidence = process.env.LISTENING_CLOCK_EVIDENCE;
const owners = ['clock-space-r5', 'clock-cold-r5'];
const users = Object.fromEntries(owners.map((username) => [username, {
  created: Date.now(), sub_until: Date.now() + 86_400_000,
  privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
}]));
let server;
let browser;

before(async () => {
  await fs.writeFile(dataFile, JSON.stringify({ users, progress: {} }));
  const output = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: project,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: origin, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
  });
  server.stdout.on('data', (chunk) => output.push(String(chunk)));
  server.stderr.on('data', (chunk) => output.push(String(chunk)));
  await waitForReady(origin, server, output);
  assert.match(output.join(''), /frontend: dist\/public/u);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  console.log(`Listening exam clock under quota on built Chromium ${browser.version()}`);
});

after(async () => {
  await browser?.close();
  await stopProcess(server);
  await fs.rm(dataFile, { force: true });
  await fs.rmdir(temporary).catch(() => {});
});

const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const screen = (page) => page.locator('#scr4.on');
const action = (page, name) => screen(page).getByRole('button', { name, exact: true });
const field = (page, stage, row, option) => screen(page).locator(`[data-exam-field="sel${stage}-${row}-${option}"]`);
const status = (page) => screen(page).locator('#l_clock_state');
const clock = (page) => screen(page).locator('#l_today');
const clockSeconds = (label) => label.split(':').reduce((total, part) => total * 60 + Number(part), 0);
const clockLabel = (elapsedMs) => {
  const seconds = Math.floor(elapsedMs / 1_000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
const durable = (page) => page.evaluate(() =>
  window.EasyBoostStore.readListeningWorkflow(window.S.listeningRunner.owner).runner);
const snapshot = (page) => page.evaluate(() => structuredClone(window.S.listeningRunner));
const select = async (option) => {
  await option.tap();
  await visible(option.and(option.page().locator('[aria-checked=true]')));
};

async function openListening(page) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction(() => window.__sub?.active === true);
  await openPracticeSkill(page, 'listening');
  await visible(screen(page).locator('.learning-view-title'));
}

async function createExam(owner) {
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl: origin, username: owner, jwtSecret,
    contextOptions: {
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block',
    },
  });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: origin });
  await openListening(page);
  await action(page, 'Полный раздел 1–9').tap();
  await action(page, 'Начать полный раздел').tap();
  await select(field(page, 'M', 0, 0));
  return { context, page, guard };
}

async function fillStorage(page) {
  return page.evaluate((key) => {
    // Fill the real origin quota. No Storage API is intercepted.
    const unit = 'x'.repeat(1_024);
    let minimum = 0;
    let maximum = 8_192;
    let fill = '';
    let exception;
    localStorage.setItem(key, '');
    while (minimum < maximum) {
      const count = Math.ceil((minimum + maximum) / 2);
      try {
        const trial = unit.repeat(count);
        localStorage.setItem(key, trial);
        minimum = count;
        fill = trial;
      } catch (error) {
        exception = error.name;
        maximum = count - 1;
      }
    }
    minimum = 0;
    maximum = 1_023;
    while (minimum < maximum) {
      const count = Math.ceil((minimum + maximum) / 2);
      try {
        localStorage.setItem(key, fill + unit.slice(0, count));
        minimum = count;
      } catch {
        maximum = count - 1;
      }
    }
    const { owner } = window.S.listeningRunner;
    const durableRecord = window.EasyBoostStore.readListeningWorkflow(owner);
    const clockKey = `easyboost.listening-clock.v1:${encodeURIComponent(owner.username)}:${owner.generation}:${durableRecord.revision}`;
    return {
      filled: fill.length + minimum,
      exception,
      elapsedMs: durableRecord.runner.elapsedMs,
      hadClockCheckpoint: localStorage.getItem(clockKey) !== null,
    };
  }, padKey);
}

async function verifyQuotaState(page, initial) {
  assert.equal(initial.exception, 'QuotaExceededError');
  assert.ok(initial.filled > 4_000_000);
  assert.equal(initial.hadClockCheckpoint, false, 'a new clock checkpoint would consume quota');
  const initialDisplay = await clock(page).innerText();
  await page.waitForTimeout(3_300);
  const live = await clock(page).innerText();
  const notice = await status(page).textContent({ timeout: 500 }).catch(() => '');
  const persisted = await durable(page);
  console.log(JSON.stringify({ case: 'quota', ...initial, initialDisplay, live, notice, durableMs: persisted.elapsedMs }));
  assert.ok(clockSeconds(live) - clockSeconds(initialDisplay) >= 2, 'the visible clock keeps running');
  assert.equal(persisted.elapsedMs, initial.elapsedMs);
  assert.equal(await status(page).getAttribute('data-clock-state'), 'unsaved');
  assert.match(notice, /Время пока не сохраняется/u);
  assert.ok(notice.includes(`После перезапуска восстановится ${clockLabel(persisted.elapsedMs)}.`));
  return { live, persisted };
}

// Model visibility in Chromium without relying on focus policy in a headless window.
async function changeVisibility(page, hidden) {
  await page.evaluate((value) => {
    if (value) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

async function finishExam(page, context, owner, initial) {
  for (let row = 1; row < 6; row++) await select(field(page, 'M', row, row));
  await action(page, 'Дальше: этап 2').tap();
  for (let row = 0; row < 7; row++) await select(field(page, 'T', row, 0));
  await action(page, 'Дальше: этап 3').tap();
  for (let row = 0; row < 7; row++) await select(field(page, 'I', row, 0));
  const ids = Object.values(initial.evidence).map(({ id }) => id);
  const posts = ids.map((id) => page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/v1/module-attempts'
    && response.request().method() === 'POST' && response.request().postDataJSON().id === id, { timeout: 10_000 }));
  await action(page, 'Завершить экзамен').tap();
  assert.deepEqual((await Promise.all(posts)).map((response) => response.status()), [201, 201]);
  const terminal = await snapshot(page);
  assert.equal(terminal.phase, 'result');
  assert.deepEqual(Object.values(terminal.evidence).map(({ id }) => id), ids);
  const headers = { 'X-EasyBoost-Expected-Owner': owner };
  const receipts = await Promise.all(ids.map(async (id) => {
    const response = await context.request.get(`${origin}/api/v1/listening/attempts/${id}/receipt`, { headers });
    assert.equal(response.status(), 200);
    return (await response.json()).receipt;
  }));
  assert.equal(receipts.reduce((total, receipt) => total + receipt.durationMs, 0), terminal.elapsedMs);
  assert.match(await screen(page).locator('header.aisy-learning-feedback-head p').innerText(),
    new RegExp(`^Время: ${clockLabel(terminal.elapsedMs)} · `, 'u'));
  console.log(JSON.stringify({ case: 'submitted', ids, restoredMs: initial.elapsedMs, terminalMs: terminal.elapsedMs,
    receiptDurationMs: receipts.map(({ durationMs }) => durationMs) }));
  assert.ok(terminal.elapsedMs >= initial.elapsedMs);
}

test('Exam clock runs during a full quota and checkpoints resume after space is released', async () => {
  const owner = owners[0];
  const { context, page, guard } = await createExam(owner);
  try {
    const initial = await fillStorage(page);
    const { live } = await verifyQuotaState(page, initial);
    if (evidence) await page.screenshot({ path: path.join(evidence, 'quota-warning.png') });
    await changeVisibility(page, true);
    const pausedLive = await clock(page).innerText();
    await page.waitForTimeout(1_200);
    assert.equal(await clock(page).innerText(), pausedLive);
    await changeVisibility(page, false);
    assert.ok(clockSeconds(await clock(page).innerText()) >= clockSeconds(pausedLive),
      'warm return should retain the running clock even when storage is full');
    await page.evaluate((key) => localStorage.removeItem(key), padKey);
    await visible(status(page).and(page.locator('[data-clock-state=saved]')));
    assert.equal(await screen(page).getByText('Не удалось сохранить работу на устройстве.', { exact: false }).isVisible(),
      false, 'a successful checkpoint leaves only the current clock status');
    const afterSpace = await durable(page);
    assert.ok(afterSpace.elapsedMs >= clockSeconds(live) * 1_000);
    if (evidence) await page.screenshot({ path: path.join(evidence, 'quota-recovered.png') });
    await changeVisibility(page, true);
    const paused = await durable(page);
    await page.close();
    const fresh = await context.newPage();
    await openListening(fresh);
    const restored = await snapshot(fresh);
    assert.equal(restored.elapsedMs, paused.elapsedMs);
    assert.deepEqual(restored.evidence, paused.evidence);
    assert.deepEqual(restored.answers, paused.answers);
    assert.equal(await status(fresh).isVisible(), false);
    console.log(JSON.stringify({ case: 'space-released', afterSpaceMs: afterSpace.elapsedMs, pausedMs: paused.elapsedMs,
      restoredMs: restored.elapsedMs, plays: restored.plays }));
    await finishExam(fresh, context, owner, restored);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally { await context.close(); }
});

test('A cold renderer restart restores only the known saved clock while quota stays full', async () => {
  const { context, page, guard } = await createExam(owners[1]);
  try {
    const initial = await fillStorage(page);
    const { live, persisted } = await verifyQuotaState(page, initial);
    const renderer = await context.newCDPSession(page);
    const crash = page.waitForEvent('crash', { timeout: 10_000 });
    // The target may die without acknowledging the CDP command. Wait for its crash event.
    void renderer.send('Page.crash').catch(() => {});
    await crash;
    await page.close().catch(() => {});
    const fresh = await context.newPage();
    await openListening(fresh);
    const restored = await snapshot(fresh);
    assert.equal(await fresh.evaluate((key) => localStorage.getItem(key) !== null, padKey), true);
    assert.equal(restored.elapsedMs, persisted.elapsedMs);
    assert.deepEqual(restored.evidence, persisted.evidence);
    assert.deepEqual(restored.answers, persisted.answers);
    const label = await clock(fresh).innerText();
    console.log(JSON.stringify({ case: 'cold-with-quota', lastLive: live, savedMs: persisted.elapsedMs,
      restoredMs: restored.elapsedMs, restoredLabel: label }));
    assert.ok(clockSeconds(label) < clockSeconds(live));
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally { await context.close(); }
});
