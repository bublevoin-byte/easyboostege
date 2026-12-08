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
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-clock-r4-'));
const dataFile = path.join(temporary, 'data.json');
const users = Object.fromEntries(['clock-takeover-r4', 'clock-visibility-r4'].map((username) => [username, {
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
  console.log(`Listening exam clock on built Chromium ${browser.version()}`);
});

after(async () => {
  await browser?.close();
  await stopProcess(server);
  await fs.rm(dataFile, { force: true });
  await fs.rmdir(temporary).catch(() => {});
});

const screen = (page) => page.locator('#scr4.on');
const action = (page, name) => screen(page).getByRole('button', { name, exact: true });
const player = (page) => screen(page).locator('.listening-audio');
const field = (page, stage, row, option) => screen(page).locator(`[data-exam-field="sel${stage}-${row}-${option}"]`);
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const checked = (locator) => visible(locator.and(locator.page().locator('[aria-checked=true]')));
const snapshot = (page) => page.evaluate(() => structuredClone(window.S.listeningRunner));
const durableSnapshot = (page) => page.evaluate(() =>
  window.EasyBoostStore.readListeningWorkflow(window.S.listeningRunner.owner).runner);
const clock = (page) => page.locator('#l_today');
const clockSeconds = (text) => text.split(':').reduce((total, part) => 60 * total + Number(part), 0);
const seconds = async (page) => clockSeconds(await clock(page).innerText());

async function openListening(page) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction(() => window.__sub?.active === true);
  await openPracticeSkill(page, 'listening');
  await visible(screen(page).locator('.learning-view-title'));
}

async function runExam(username, exercise) {
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl: origin, username, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: origin });
  try {
    await openListening(page);
    await action(page, 'Полный раздел 1–9').tap();
    await action(page, 'Начать полный раздел').tap();
    await visible(field(page, 'M', 0, 0));
    await exercise(page, context);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally { await context.close(); }
}

async function select(locator) {
  await locator.tap();
  await checked(locator);
}

async function play(page, count) {
  await player(page).locator('#l_playbtn').tap();
  await visible(player(page).and(page.locator('[data-audio-state=playing][data-audio-source=static]')));
  await page.waitForFunction((wanted) => window.S.listeningRunner.plays[0] === wanted, count);
}

async function receipts(context, owner, evidence) {
  const headers = { 'X-EasyBoost-Expected-Owner': owner };
  const result = await Promise.all(Object.values(evidence).map(async ({ id }) => {
    const response = await context.request.get(`${origin}/api/v1/listening/attempts/${id}/receipt`, { headers });
    assert.equal(response.status(), 200);
    return (await response.json()).receipt;
  }));
  assert.ok(result.every(Boolean));
  return result;
}

test('Exam clock and final duration retain time across playback and a tab takeover', async () => {
  const owner = 'clock-takeover-r4';
  await runExam(owner, async (first, context) => {
    await visible(clock(first).filter({ hasText: /^0:03$/u }));
    const initial = await snapshot(first);
    const shownMs = await seconds(first) * 1_000;
    await play(first, 1);
    const atPlay = await snapshot(first);
    const second = await context.newPage();
    await openListening(second);
    const answer = field(second, 'M', 0, 2);
    await select(answer);
    const updated = await snapshot(second);

    await visible(screen(first).getByRole('heading', { name: 'Каталог аудирования', exact: true }));
    await action(first, 'Продолжить полный раздел').tap();
    await checked(field(first, 'M', 0, 2));
    const resumed = await snapshot(first);
    const resumedShownMs = await seconds(first) * 1_000;
    console.log(JSON.stringify({ shownMs, atPlayMs: atPlay.elapsedMs, updatedMs: updated.elapsedMs,
      resumedMs: resumed.elapsedMs, resumedShownMs, sameAttempt: resumed.evidence.gist.id === initial.evidence.gist.id,
      answer: resumed.answers[0][0], plays: resumed.plays }));
    assert.ok(atPlay.elapsedMs >= shownMs, 'the playback transaction retains the already displayed time');
    assert.ok(updated.elapsedMs >= atPlay.elapsedMs);
    assert.equal(resumed.evidence.gist.id, initial.evidence.gist.id);
    assert.equal(resumed.evidence.detail.id, initial.evidence.detail.id);
    assert.ok(resumed.elapsedMs >= updated.elapsedMs);
    assert.ok(resumedShownMs >= shownMs);
    assert.deepEqual(resumed.plays, [1, 0, 0]);
    await second.close();

    await play(first, 2);
    await player(first).locator('.listening-audio__stop').tap();
    await player(first).locator('#l_playbtn').tap();
    await visible(first.getByText('На ЕГЭ запись звучит только дважды', { exact: true }));
    for (let row = 1; row < 6; row++) await select(field(first, 'M', row, row === 2 ? 0 : row));
    await action(first, 'Дальше: этап 2').tap();
    for (let row = 0; row < 7; row++) await select(field(first, 'T', row, 0));
    await action(first, 'Дальше: этап 3').tap();
    for (let row = 0; row < 7; row++) await select(field(first, 'I', row, 0));
    const [gist, detail] = await Promise.all([
      ...Object.values(initial.evidence).map(({ id }) => first.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/v1/module-attempts'
        && response.request().method() === 'POST' && response.request().postDataJSON().id === id, { timeout: 10_000 })),
      action(first, 'Завершить экзамен').tap(),
    ]);
    await first.waitForFunction(() => window.S.listeningRunner.phase === 'result');
    const responses = [gist.status(), detail.status()];
    assert.deepEqual(responses, [201, 201]);
    const terminal = await snapshot(first);
    const serverReceipts = await receipts(context, owner, terminal.evidence);
    const serverDurationMs = serverReceipts.reduce((total, receipt) => total + receipt.durationMs, 0);
    assert.deepEqual(terminal.plays, [2, 0, 0]);
    assert.equal(terminal.evidence.gist.id, resumed.evidence.gist.id);
    assert.equal(terminal.answers[0][0], 2);
    assert.ok(terminal.elapsedMs >= resumed.elapsedMs);
    assert.equal(serverDurationMs, terminal.elapsedMs);
    const resultSeconds = Math.floor(serverDurationMs / 1_000);
    const resultTime = `${Math.floor(resultSeconds / 60)}:${String(resultSeconds % 60).padStart(2, '0')}`;
    const resultLine = await screen(first).locator('header.aisy-learning-feedback-head p').innerText();
    assert.ok(resultLine.startsWith(`Время: ${resultTime} · `));
    console.log(JSON.stringify({ terminalMs: terminal.elapsedMs, serverDurationMs, resultTime, responses, plays: terminal.plays }));
  });
});

test('The exam pauses on document visibility change and resumes without background time', async () => {
  await runExam('clock-visibility-r4', async (page) => {
    await select(field(page, 'M', 0, 2));
    await play(page, 1);
    await visible(clock(page).filter({ hasText: /^0:03$/u }));
    const before = await snapshot(page);
    const beforeShownMs = await seconds(page) * 1_000;
    // Headless Chromium keeps test pages visible. Drive the document event separately from the APK's system Home.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const paused = await durableSnapshot(page);
    const stateAfterHide = await player(page).getAttribute('data-audio-state');
    console.log(JSON.stringify({ beforeShownMs, pausedMs: paused.elapsedMs, stateAfterHide }));
    assert.equal(stateAfterHide, 'stopped');
    assert.ok(paused.elapsedMs >= beforeShownMs);
    await page.waitForTimeout(1_500);
    assert.equal(await seconds(page) * 1_000, beforeShownMs);
    assert.equal((await durableSnapshot(page)).elapsedMs, paused.elapsedMs);

    const resumedLabel = await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      return document.getElementById('l_today').textContent;
    });
    await checked(field(page, 'M', 0, 2));
    const resumed = await snapshot(page);
    assert.equal(resumed.elapsedMs, paused.elapsedMs);
    assert.equal(resumed.evidence.gist.id, before.evidence.gist.id);
    assert.deepEqual(resumed.plays, [1, 0, 0]);
    assert.equal(clockSeconds(resumedLabel), Math.floor(paused.elapsedMs / 1_000));
    console.log(JSON.stringify({ beforeShownMs, pausedMs: paused.elapsedMs, resumedMs: resumed.elapsedMs, plays: resumed.plays }));
  });
});
