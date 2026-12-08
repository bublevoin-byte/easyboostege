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

const project = path.resolve(process.env.LISTENING_PROJECT || fileURLToPath(new URL('../', import.meta.url)));
const speechFixture = path.join(project, 'public/audio/listening/listening-pilot-v1/interview/accessible-app-r1-s01-interviewer-female-2.mp3');
const port = await availablePort();
const origin = `http://127.0.0.1:${port}`;
const jwtSecret = randomBytes(32).toString('hex');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-sound-'));
const dataFile = path.join(temporary, 'data.json');
const names = ['cancelled', 'sounded'];
const users = Object.fromEntries(names.map((name) => [name, {
  created: Date.now(), sub_until: Date.now() + 86_400_000,
  privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
}]));
let server;
let browser;

before(async () => {
  await fs.writeFile(dataFile, JSON.stringify({ users, progress: {} }));
  const output = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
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
  console.log(`Listening help on built Chromium ${browser.version()}`);
});

after(async () => {
  await browser?.close();
  await stopProcess(server);
  await fs.rm(dataFile, { force: true });
  await fs.rmdir(temporary).catch(() => {});
});

const screen = (page) => page.locator('#scr4.on');
const button = (page, name) => screen(page).getByRole('button', { name, exact: true });
const field = (page, stage, row, option) => screen(page).locator(`[data-exam-field="sel${stage}-${row}-${option}"]`);
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const snapshot = (page) => page.evaluate(() => structuredClone(window.S.listeningRunner));
const samples = (page) => page.evaluate(() => window.listeningSoundProbe);
const examIds = (runner) => [runner.evidence.gist.id, runner.evidence.detail.id];

async function submitExam(page) {
  for (const [stage, count, next] of [
    ['M', 6, 'Дальше: этап 2'], ['T', 7, 'Дальше: этап 3'], ['I', 7, 'Завершить экзамен'],
  ]) {
    for (let row = 0; row < count; row++) {
      const radio = field(page, stage, row, stage === 'M' ? row : 0);
      await radio.tap();
      await visible(radio.and(page.locator('[aria-checked=true]')));
    }
    await button(page, next).tap();
  }
  await visible(screen(page).locator('.listening-transcript').first());
}

async function readAttempts(context, username) {
  const response = await context.request.get(`${origin}/api/v1/account/export`, {
    headers: { 'X-EasyBoost-Expected-Owner': username },
  });
  assert.equal(response.status(), 200);
  return (await response.json()).module_attempts?.filter((item) => item.module === 'listening') ?? [];
}

for (const username of names) {
  const shouldHearFallback = username === 'sounded';
  test(`Exam receipt records synthetic help only if fallback audio sounded (${username})`, { timeout: 55_000 }, async () => {
    const { context, page } = await createActiveSubscriptionPage(browser, {
      baseUrl: origin, username, jwtSecret,
      contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
    });
    let releaseSpeech;
    const speechGate = new Promise((resolve) => { releaseSpeech = resolve; });
    const statuses = [];
    let requested = 0;
    let delivered = 0;

    try {
      const guard = await prepareReleaseBrowserBoundary(context, {
        applicationOrigin: origin,
        allowedHttpResponses: [{ method: 'POST', path: '/api/v1/voice-tutor/context-result', status: 403 }],
      });
      context.on('response', (response) => {
        if (new URL(response.url()).pathname === '/api/v1/module-attempts' && response.request().method() === 'POST') {
          statuses.push(response.status());
        }
      });
      await context.addInitScript(() => {
        const observed = new WeakSet();
        const probe = [];
        const nativePlay = HTMLMediaElement.prototype.play;
        let output;
        HTMLMediaElement.prototype.play = function (...args) {
          if (this instanceof HTMLAudioElement && !observed.has(this) && (/\/audio\/listening\//u.test(this.src) || this.src.startsWith('blob:'))) {
            observed.add(this);
            output ??= new AudioContext();
            void output.resume();
            const audio = this;
            const result = { src: audio.src, peakRms: 0, ended: false };
            const analyser = output.createAnalyser();
            output.createMediaElementSource(audio).connect(analyser).connect(output.destination);
            const pcm = new Float32Array(analyser.fftSize);
            const timer = setInterval(() => {
              if (!audio.paused && !audio.muted) {
                analyser.getFloatTimeDomainData(pcm);
                const rms = Math.sqrt(pcm.reduce((sum, point) => sum + point * point, 0) / pcm.length);
                result.peakRms = Math.max(result.peakRms, rms);
              }
            }, 25);
            audio.addEventListener('ended', () => { result.ended = true; clearInterval(timer); }, { once: true });
            audio.addEventListener('error', () => { clearInterval(timer); }, { once: true });
            probe.push(result);
          }
          return Reflect.apply(nativePlay, this, args);
        };
        window.listeningSoundProbe = probe;
      });
      await page.route(/\/audio\/listening\/.*\/matching\/.*-s02-[^/]+\.mp3(?:\?.*)?$/u, (route) => route.abort());
      await page.route('**/api/v1/tts?*', async (route) => {
        requested++;
        await speechGate;
        await route.fulfill({ path: speechFixture, contentType: 'audio/mpeg' });
        delivered++;
      });

      await page.goto(origin, { waitUntil: 'domcontentloaded' });
      await visible(page.locator('#scr1.on'));
      await page.waitForFunction(() => window.__sub?.active === true);
      await openPracticeSkill(page, 'listening');
      await button(page, 'Полный раздел 1–9').tap();
      await button(page, 'Начать полный раздел').tap();
      await visible(field(page, 'M', 0, 0));
      const initial = await snapshot(page);
      await Promise.all([
        page.waitForRequest(/\/api\/v1\/tts\?/u, { timeout: 25_000 }),
        screen(page).locator('#l_playbtn').tap(),
      ]);
      await screen(page).locator('[data-audio-source="fallback-error"]').waitFor({ state: 'visible', timeout: 25_000 });
      await page.waitForFunction(() => window.listeningSoundProbe.some((item) => item.ended && /\/matching\/.*-s01-/u.test(item.src)));
      const official = (await samples(page)).find((item) => item.ended);
      assert.ok(official.peakRms > 0.001, 'the first official segment audibly played through');
      assert.ok(requested > 0, 'second-segment failure reaches the pending TTS transport');
      const beforeRelease = await snapshot(page);
      assert.deepEqual(beforeRelease.plays, [1, 0, 0]);
      assert.equal((await samples(page)).some((item) => item.src.startsWith('blob:')), false);

      if (shouldHearFallback) {
        releaseSpeech();
        await page.waitForFunction(() => window.listeningSoundProbe.some((item) => item.src.startsWith('blob:') && item.peakRms > 0.001));
        await page.waitForFunction(() => window.S.listeningRunner.help.matching.synthFallback === true);
      }
      await button(page, 'К каталогу').tap();
      await visible(screen(page).getByRole('heading', { name: 'Каталог аудирования', exact: true }));
      releaseSpeech();
      await button(page, 'Продолжить полный раздел').tap();
      await visible(field(page, 'M', 0, 0));
      const resumed = await snapshot(page);
      assert.deepEqual(examIds(resumed), examIds(initial));
      assert.deepEqual(resumed.plays, [1, 0, 0]);
      await submitExam(page);
      const terminal = await snapshot(page);
      assert.equal(terminal.phase, 'result');
      assert.equal(terminal.answers.flat().filter(Number.isInteger).length, 20);

      let attempts = [];
      const deadline = Date.now() + 8_000;
      do {
        attempts = await readAttempts(context, username);
        if (attempts.length >= 2 && statuses.length >= 2) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < deadline);
      assert.equal(attempts.length, 2);
      assert.ok(delivered > 0, 'the blocked TTS fixture was released');
      const confirmed = examIds(initial).map((id) => attempts.find((attempt) => attempt.id === id));
      assert.ok(confirmed.every(Boolean), 'both persisted rows belong to the same original exam');
      for (const attempt of confirmed) assert.equal(attempt.metadata.rewardSessionId, initial.evidence.gist.id);
      const captured = await samples(page);
      const fallbackRms = Math.max(0, ...captured.filter((item) => item.src.startsWith('blob:')).map((item) => item.peakRms));
      const help = confirmed.map((attempt) => attempt.metadata.helpUsed);
      console.log(JSON.stringify({ case: username, officialRms: official.peakRms, fallbackRms, requested, delivered,
        helpBeforeRelease: beforeRelease.help.matching.synthFallback, helpAfterResume: resumed.help.matching.synthFallback,
        serverHelp: help, statuses, plays: resumed.plays, answers: terminal.answers.flat().length }));
      assert.deepEqual(statuses, [201, 201]);
      assert.equal(fallbackRms > 0.001, shouldHearFallback);
      assert.equal(beforeRelease.help.matching.synthFallback, false);
      assert.equal(resumed.help.matching.synthFallback, shouldHearFallback);
      assert.deepEqual(help, [shouldHearFallback, false]);
      assert.deepEqual(guard.browserFailures, []);
      assert.deepEqual(guard.paidBoundaryCalls, []);
    } finally {
      releaseSpeech();
      await context.close();
    }
  });
}
