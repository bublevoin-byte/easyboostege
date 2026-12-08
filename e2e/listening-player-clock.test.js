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

const project = fileURLToPath(new URL('../', import.meta.url));
const port = await availablePort();
const origin = `http://127.0.0.1:${port}`;
const jwtSecret = randomBytes(32).toString('hex');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-player-'));
const dataFile = path.join(temporary, 'data.json');
const owners = ['buffer', 'race', 'clock', 'speed'].map((name) => `listening-player-${name}`);
const users = Object.fromEntries(owners.map((owner) => [owner, {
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
  console.log(`Listening player on built Chromium ${browser.version()}`);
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
const play = (page) => player(page).locator('#l_playbtn');
const stop = (page) => player(page).locator('.listening-audio__stop');
const catalog = (page) => screen(page).getByRole('heading', { name: 'Каталог аудирования', exact: true });
const field = (page, stage, row, option) => screen(page).locator(`[data-exam-field="sel${stage}-${row}-${option}"]`);
const interview = (page, row, option) => screen(page).locator(`#liq_row_${row} button`).nth(option);
const snapshot = (page) => page.evaluate(() => structuredClone(window.S.listeningRunner));
const attemptId = (runner) => runner.evidence.gist?.id ?? runner.evidence.id;
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const audioState = (page, state) => visible(player(page).and(page.locator(`[data-audio-state=${state}]`)));

async function openListening(page, navigate = true) {
  if (navigate) await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction(() => window.__sub?.active === true);
  await openPracticeSkill(page, 'listening');
  await visible(screen(page).locator('.learning-view-title'));
}

async function startExam(page, replace = false) {
  await action(page, 'Полный раздел 1–9').tap();
  await action(page, 'Начать полный раздел').tap();
  if (replace) await action(page, 'Заменить').tap();
  await visible(field(page, 'M', 0, 0));
}

async function checked(locator) {
  await visible(locator.and(locator.page().locator('[aria-checked=true]')));
}

async function select(locator) {
  await locator.tap();
  await checked(locator);
}

async function fillStage(page, stage, rows) {
  for (let row = 0; row < rows; row++) await select(field(page, stage, row, stage === 'M' ? row : 0));
}

async function withLearner(name, exercise) {
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl: origin, username: `listening-player-${name}`, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const guard = await prepareReleaseBrowserBoundary(context, {
    applicationOrigin: origin,
    allowedHttpResponses: [
      { method: 'GET', path: '/api/v1/tts', status: 503 },
      { method: 'POST', path: '/api/v1/voice-tutor/context-result', status: 403 },
    ],
  });
  await context.addInitScript(() => {
    const seen = new WeakSet();
    const media = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      if (this instanceof HTMLAudioElement && !seen.has(this)) {
        seen.add(this);
        this.addEventListener('playing', () => media.push({ src: new URL(this.currentSrc).pathname, rate: this.playbackRate, muted: this.muted }));
      }
      return Reflect.apply(play, this, args);
    };
    const utterances = [];
    const speak = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = (utterance) => {
      utterance.addEventListener('start', () => utterances.push(utterance.rate));
      return speak(utterance);
    };
    window.listeningMediaTest = { media, utterances };
  });
  try {
    await openListening(page);
    await exercise(page, context);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally {
    await context.close();
  }
}

async function bufferFirstSegment(page) {
  let release;
  let requested;
  const barrier = new Promise((resolve) => { release = resolve; });
  const request = new Promise((resolve) => { requested = resolve; });
  await page.route(/\/audio\/listening\/.*-s01-[^/]+\.mp3(?:\?.*)?$/u, async (route) => {
    requested();
    await barrier;
    await route.continue().catch(() => {});
  });
  const wait = () => Promise.race([request, page.waitForTimeout(5_000).then(() => assert.fail('No first MP3 segment was requested'))]);
  return { wait, release };
}

async function playsAt(page, expected, stage = 0) {
  await page.waitForFunction(({ stage, expected }) => window.S?.listeningRunner?.plays[stage] === expected,
    { stage, expected }, { timeout: 5_000 });
}

async function recordedStarts(page) {
  return page.evaluate(() => window.listeningMediaTest.media.filter((item) => !item.muted && item.src.startsWith('/audio/listening/')));
}

test('Keyboard and touch answers survive backing out during first-segment buffering', async () => {
  await withLearner('buffer', async (page) => {
    await action(page, /^Интервью/u).tap();
    await visible(interview(page, 0, 0));
    const original = await snapshot(page);
    const buffered = await bufferFirstSegment(page);
    try {
      await play(page).tap();
      await buffered.wait();
      await audioState(page, 'buffering');
      await interview(page, 0, 0).press('ArrowRight');
      await checked(interview(page, 0, 1));
      assert.equal(await interview(page, 0, 1).evaluate((node) => node === document.activeElement), true);
      await select(interview(page, 1, 2));
      await audioState(page, 'buffering');
      assert.deepEqual((await snapshot(page)).answers[0].slice(0, 2), [1, 2]);
      await action(page, 'К каталогу').tap();
      await visible(catalog(page));
    } finally { buffered.release(); }

    await action(page, 'Продолжить тренировку').tap();
    await checked(interview(page, 0, 1));
    await checked(interview(page, 1, 2));
    const resumed = await snapshot(page);
    assert.equal(attemptId(resumed), attemptId(original));
    assert.deepEqual(resumed.plays, [0]);
    assert.deepEqual(await recordedStarts(page), []);
    await audioState(page, 'stopped');
    console.log(JSON.stringify({ case: 'buffer', answers: resumed.answers[0].slice(0, 2), plays: resumed.plays, sameAttempt: true }));
  });
});

test('Two tabs cannot both start the final exam playback while one segment buffers', async () => {
  await withLearner('race', async (first, context) => {
    await startExam(first);
    await play(first).tap();
    await audioState(first, 'playing');
    await playsAt(first, 1);
    await stop(first).tap();

    const second = await context.newPage();
    await openListening(second);
    await visible(field(second, 'M', 0, 0));
    const buffered = await bufferFirstSegment(first);
    try {
      await play(first).tap();
      await buffered.wait();
      await play(second).tap();
      await select(field(first, 'M', 0, 2));
      assert.equal((await snapshot(first)).plays[0], 1);
      assert.deepEqual(await recordedStarts(second), []);
      await second.evaluate(() => new Promise((locked) => {
        const barrier = new Promise((release) => { window.releaseOwnerWorkflow = release; });
        void navigator.locks.request('easyboost-owner-incarnation:global', async () => {
          locked();
          await barrier;
        });
      }));
      buffered.release();
      try {
        await first.waitForFunction(() => window.listeningMediaTest.media.filter((entry) => entry.muted).length === 2);
        await audioState(first, 'buffering');
        assert.equal((await snapshot(first)).plays[0], 1);
        assert.equal((await recordedStarts(first)).length, 1, 'a decoded MP3 must stay silent until the last listen is persisted');
      } finally { await second.evaluate(() => window.releaseOwnerWorkflow()); }
    } finally { buffered.release(); }

    await audioState(first, 'playing');
    await playsAt(first, 2);
    await stop(first).tap();
    await play(first).tap();
    await visible(first.getByText('На ЕГЭ запись звучит только дважды', { exact: true }));
    assert.equal((await snapshot(first)).plays[0], 2);
    assert.equal((await recordedStarts(first)).length, 2);
    assert.equal((await recordedStarts(second)).length, 0);
    console.log(JSON.stringify({ case: 'race', starts: [(await recordedStarts(first)).length, (await recordedStarts(second)).length], plays: (await snapshot(first)).plays }));
  });
});

test('Exam clock survives reload and close, pauses in the catalog and ignores a stale tab', async () => {
  await withLearner('clock', async (page, context) => {
    await startExam(page);
    await select(field(page, 'M', 0, 2));
    const initial = await snapshot(page);
    await visible(page.getByRole('timer').getByText('0:03', { exact: true }).or(page.locator('#l_today').filter({ hasText: /^0:03$/u })));
    await page.reload();
    await openListening(page, false);
    await checked(field(page, 'M', 0, 2));
    const restored = await snapshot(page);
    assert.equal(attemptId(restored), attemptId(initial));
    assert.ok(restored.elapsedMs >= 3_000, `reload kept only ${restored.elapsedMs} ms`);

    await action(page, 'К каталогу').tap();
    await visible(catalog(page));
    const paused = await snapshot(page);
    await page.waitForTimeout(1_100);
    await action(page, 'Продолжить полный раздел').tap();
    await checked(field(page, 'M', 0, 2));
    assert.equal((await snapshot(page)).elapsedMs, paused.elapsedMs);

    // Keep an old screen open while the second tab advances the same workflow revision.
    await page.evaluate(() => window.addEventListener('storage', (event) => {
      if (event.key?.startsWith('easyboost.listening-workflow.v1:')) event.stopImmediatePropagation();
    }, true));
    const fresh = await context.newPage();
    await openListening(fresh);
    await select(field(fresh, 'M', 1, 3));
    const updated = await snapshot(fresh);
    // Pause the current view before closing the stale one. Foreground timer ticks also checkpoint.
    const pausedBeforeStaleClose = await fresh.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      return window.EasyBoostStore.readListeningWorkflow(window.S.listeningRunner.owner).runner.elapsedMs;
    });
    await page.waitForTimeout(1_100);
    await page.close();
    const reopened = await context.newPage();
    await openListening(reopened);
    await checked(field(reopened, 'M', 1, 3));
    assert.equal((await snapshot(reopened)).elapsedMs, pausedBeforeStaleClose, 'a stale close cannot update the new revision');
    await fresh.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await fresh.waitForTimeout(1_100);
    await fresh.close();
    const checkpointed = await context.newPage();
    await openListening(checkpointed);
    await checked(field(checkpointed, 'M', 1, 3));
    const afterClose = await snapshot(checkpointed);
    assert.ok(afterClose.elapsedMs >= updated.elapsedMs + 1_000, 'closing the current revision retains time since the last answer');

    await fillStage(checkpointed, 'M', 6);
    await action(checkpointed, 'Дальше: этап 2').tap();
    await fillStage(checkpointed, 'T', 7);
    await action(checkpointed, 'Дальше: этап 3').tap();
    await fillStage(checkpointed, 'I', 7);
    await action(checkpointed, 'Завершить экзамен').tap();
    await visible(action(checkpointed, 'К каталогу'));
    await checkpointed.waitForFunction(() => window.S?.listeningRunner?.phase === 'result');
    const terminal = await snapshot(checkpointed);
    await checkpointed.reload();
    await openListening(checkpointed, false);
    await checkpointed.waitForFunction(() => window.S?.listeningRunner?.phase === 'result');
    assert.equal((await snapshot(checkpointed)).elapsedMs, terminal.elapsedMs);
    assert.equal(attemptId(terminal), attemptId(initial));
    console.log(JSON.stringify({ case: 'clock', reloadMs: restored.elapsedMs, catalogMs: paused.elapsedMs,
      staleRevisionMs: updated.elapsedMs, closeMs: afterClose.elapsedMs, resultMs: terminal.elapsedMs }));
  });
});

test('A restored exam uses normal MP3 speed and reports only actual fallback help', async () => {
  await withLearner('speed', async (first, context) => {
    await action(first, /^Интервью/u).tap();
    await player(first).getByRole('button', { name: '0.7×' }).tap();
    await select(interview(first, 0, 2));
    const second = await context.newPage();
    await openListening(second);
    await action(second, 'К каталогу').tap();
    await startExam(second, true);
    await visible(catalog(first));
    await action(first, 'Продолжить полный раздел').tap();
    assert.equal(await player(first).getByRole('button', { name: '0.7×' }).count(), 0);

    for (let count = 1; count <= 2; count++) {
      await play(first).tap();
      await audioState(first, 'playing');
      await playsAt(first, count);
      assert.equal(await player(first).getAttribute('data-audio-source'), 'static');
      await stop(first).tap();
    }
    await play(first).tap();
    await visible(first.getByText('На ЕГЭ запись звучит только дважды', { exact: true }));
    const starts = await recordedStarts(first);
    assert.deepEqual(starts.map((entry) => entry.rate), [1, 1]);
    assert.deepEqual((await snapshot(first)).help.matching, { slowPlayback: false, additionalPlaybacks: 0, synthFallback: false });

    await fillStage(first, 'M', 6);
    await action(first, 'Дальше: этап 2').tap();
    await visible(field(first, 'T', 0, 0));
    const ttsRequests = [];
    await first.route('**/api/v1/tts?*', (route) => {
      ttsRequests.push(new URL(route.request().url()).searchParams.has('slow'));
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Speech unavailable"}' });
    });
    await first.route(/\/audio\/listening\/.*-s01-[^/]+\.mp3(?:\?.*)?$/u, (route) => route.abort());
    await play(first).tap();
    await audioState(first, 'playing');
    await playsAt(first, 1, 1);
    assert.equal(await player(first).getAttribute('data-audio-source'), 'fallback-error');
    assert.ok(ttsRequests.length > 0 && ttsRequests.every((slow) => !slow));
    const speechRate = await first.evaluate(() => window.listeningMediaTest.utterances[0]);
    assert.ok(Math.abs(speechRate - 0.85) < 0.001);
    const resumed = await snapshot(first);
    assert.deepEqual(resumed.help.true_false, { slowPlayback: false, additionalPlaybacks: 0, synthFallback: true });
    assert.deepEqual(resumed.plays, [2, 1, 0]);
    console.log(JSON.stringify({ case: 'speed', mp3Rates: starts.map((entry) => entry.rate), speechRate, plays: resumed.plays, help: resumed.help }));
  });
});
