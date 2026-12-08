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
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-sound-r5-'));
const dataFile = path.join(temporary, 'data.json');
const scenarios = [
  { name: 'quota-close', failWrite: true, retry: false, help: false },
  { name: 'quota-retry', failWrite: true, retry: true, help: true },
  { name: 'lock-after-count', lockAfterCount: true, help: true },
  { name: 'lock-before-sound', lockBeforeSound: true, help: false },
  { name: 'lock-after-official', lockBeforeSound: true, officialFirst: true, help: false },
  { name: 'cancel-before-sound', cancelBeforeSound: true, help: false },
];
const nativeScenarios = [
  { name: 'native-stop-before-start' },
  { name: 'native-stop-after-start', help: true },
  { name: 'native-refused-write', failWrite: true },
  { name: 'native-lock-close', holdLock: true },
];
let server;
let browser;

before(async () => {
  const users = Object.fromEntries([...scenarios, ...nativeScenarios].map(({ name }) => [name, {
    created: Date.now(), sub_until: Date.now() + 86_400_000,
    privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
  }]));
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
  console.log(`Listening assistance on built Chromium ${browser.version()}, ${project}`);
});

after(async () => {
  await browser?.close();
  await stopProcess(server);
  await fs.rm(dataFile, { force: true });
  await fs.rmdir(temporary).catch(() => {});
});

const screen = (page) => page.locator('#scr4.on');
const button = (page, name) => screen(page).getByRole('button', { name, exact: true });
const answer = (page, row, option) => screen(page).locator(`#liq_row_${row} [role=radio]`).nth(option);
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const play = (page) => screen(page).locator('#l_playbtn');
const readDraft = (page) => page.evaluate(() => structuredClone(window.S.listeningRunner));
const readProbe = (page) => page.evaluate(() => ({ ...window.assistanceProbe }));

async function openListening(page) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction(() => window.__sub?.active === true);
  await openPracticeSkill(page, 'listening');
}

async function enableSlow(page) {
  const slow = button(page, '0.7×');
  if (await slow.getAttribute('aria-pressed') !== 'true') await slow.tap();
}

async function installProbe(page, scenario) {
  await page.evaluate(({ failWrite, lockAfterCount }) => {
    const probe = { failedWrites: 0, lockRequested: false, lockHeld: false, decoded: false, peakRms: 0, officialRms: 0 };
    window.assistanceProbe = probe;
    window.holdListeningOwner = () => {
      if (probe.lockRequested) return;
      probe.lockRequested = true;
      void navigator.locks.request('easyboost-owner-incarnation:global', () => {
        probe.lockHeld = true;
        return new Promise(() => {});
      });
    };
    const nativeWrite = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const runner = key.startsWith('easyboost.listening-workflow.v1:') ? JSON.parse(value).runner : null;
      if (failWrite && probe.failedWrites === 0 && runner?.help?.synthFallback) {
        probe.failedWrites++;
        throw new DOMException('Refused one durable assistance write', 'QuotaExceededError');
      }
      const result = Reflect.apply(nativeWrite, this, [key, value]);
      if (lockAfterCount && runner?.plays[0] === 1) window.holdListeningOwner();
      return result;
    };

    const nativePlay = HTMLMediaElement.prototype.play;
    const observed = new WeakSet();
    let output;
    HTMLMediaElement.prototype.play = function (...args) {
      const synthetic = this.src.startsWith('blob:');
      if (this instanceof HTMLAudioElement && (synthetic || this.src.includes('/audio/listening/')) && !observed.has(this)) {
        const audio = this;
        observed.add(audio);
        if (synthetic) audio.addEventListener('playing', () => { probe.decoded = true; }, { once: true });
        output ??= new AudioContext();
        void output.resume();
        const analyser = output.createAnalyser();
        output.createMediaElementSource(audio).connect(analyser).connect(output.destination);
        const pcm = new Float32Array(analyser.fftSize);
        const interval = setInterval(() => {
          if (audio.paused || audio.muted) return;
          analyser.getFloatTimeDomainData(pcm);
          const rms = Math.sqrt(pcm.reduce((sum, point) => sum + point * point, 0) / pcm.length);
          const field = synthetic ? 'peakRms' : 'officialRms';
          probe[field] = Math.max(probe[field], rms);
        }, 25);
        audio.addEventListener('ended', () => clearInterval(interval), { once: true });
        audio.addEventListener('error', () => clearInterval(interval), { once: true });
      }
      return Reflect.apply(nativePlay, this, args);
    };
  }, scenario);
}

async function submitAndRead(page, context, owner) {
  for (let row = 1; row < 7; row++) {
    const radio = answer(page, row, 0);
    await radio.tap();
    await visible(radio.and(page.locator('[aria-checked=true]')));
  }
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/v1/module-attempts' && response.request().method() === 'POST');
  await button(page, 'Проверить ответы').tap();
  await visible(screen(page).locator('.listening-transcript').first());
  const response = await responsePromise;
  assert.equal(response.status(), 201);
  const exported = await context.request.get(`${origin}/api/v1/account/export`, {
    headers: { 'X-EasyBoost-Expected-Owner': owner },
  });
  assert.equal(exported.status(), 200);
  const attempts = (await exported.json()).module_attempts.filter((entry) => entry.module === 'listening');
  assert.equal(attempts.length, 1);
  return { attempt: attempts[0], status: response.status() };
}

for (const scenario of scenarios) {
  test(`Recorded listening assistance agrees with sound after a cold return (${scenario.name})`, { timeout: 45_000 }, async () => {
    const { context, page } = await createActiveSubscriptionPage(browser, {
      baseUrl: origin, username: scenario.name, jwtSecret,
      contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
    });
    let releaseTransport;
    let delivered = 0;
    const transport = new Promise((resolve) => { releaseTransport = resolve; });
    try {
      const guard = await prepareReleaseBrowserBoundary(context, {
        applicationOrigin: origin,
        allowedHttpResponses: [{ method: 'POST', path: '/api/v1/voice-tutor/context-result', status: 403 }],
      });
      await context.route('**/api/v1/tts?*', async (route) => {
        await transport;
        await route.fulfill({ path: speechFixture, contentType: 'audio/mpeg' });
        delivered++;
      });
      if (scenario.officialFirst) {
        await context.route(/\/audio\/listening\/.*\/interview\/.*-s02-[^/]+\.mp3(?:\?.*)?$/u, (route) => route.abort());
      }
      await openListening(page);
      await screen(page).getByRole('button', { name: /^Интервью/u }).tap();
      await answer(page, 0, 1).tap();
      await visible(answer(page, 0, 1).and(page.locator('[aria-checked=true]')));
      const original = await readDraft(page);
      await installProbe(page, scenario);
      if (!scenario.officialFirst) await enableSlow(page);
      const requested = page.waitForRequest(scenario.officialFirst ? /\/api\/v1\/tts\?/u : /\/api\/v1\/tts\?.*slow=1/u);
      await play(page).tap();
      await requested;

      if (scenario.lockBeforeSound) {
        await page.evaluate(() => { window.holdListeningOwner(); });
        await page.waitForFunction(() => window.assistanceProbe.lockHeld);
      }
      if (scenario.cancelBeforeSound) {
        await button(page, 'К каталогу').tap();
        await visible(screen(page).getByRole('heading', { name: 'Каталог аудирования', exact: true }));
      }
      releaseTransport();
      if (scenario.failWrite) {
        await page.waitForFunction(() => window.assistanceProbe.failedWrites === 1);
        await visible(screen(page).getByText(/Не удалось сохранить работу на устройстве/u));
        await page.waitForTimeout(300);
        const refused = await readProbe(page);
        const unsounded = await readDraft(page);
        console.log(JSON.stringify({ case: scenario.name, stage: 'write-refused', ...refused, help: unsounded.evidence.helpUsed, plays: unsounded.plays }));
        assert.equal(refused.peakRms, 0, 'a refused write keeps synthesis silent');
        assert.equal(unsounded.evidence.helpUsed, false);
        assert.deepEqual(unsounded.plays, [0]);
        if (scenario.retry) {
          await enableSlow(page);
          await play(page).tap();
        }
      }
      if (scenario.lockAfterCount) await page.waitForFunction(() => window.assistanceProbe.lockHeld);
      if (scenario.lockBeforeSound) await page.waitForFunction(() => window.assistanceProbe.decoded);
      if (scenario.help) await page.waitForFunction(() => window.assistanceProbe.peakRms > 0.001);
      else await page.waitForTimeout(400);

      const beforeClose = await readDraft(page);
      const playback = await readProbe(page);
      console.log(JSON.stringify({ case: scenario.name, stage: 'before-close', ...playback, delivered,
        id: beforeClose.evidence.id, help: beforeClose.evidence.helpUsed, plays: beforeClose.plays }));
      assert.equal(playback.peakRms > 0.001, scenario.help);
      assert.equal(beforeClose.evidence.helpUsed, scenario.help);
      assert.deepEqual(beforeClose.plays, [Number(scenario.help || scenario.officialFirst === true)]);
      assert.equal(playback.officialRms > 0.001, scenario.officialFirst === true);
      assert.ok(delivered > 0, 'TTS fixture reached Chromium');
      await page.close();

      const cold = await context.newPage();
      await openListening(cold);
      await visible(answer(cold, 0, 1).and(cold.locator('[aria-checked=true]')));
      const restored = await readDraft(cold);
      assert.equal(restored.evidence.id, original.evidence.id);
      assert.deepEqual(restored.answers, original.answers);
      assert.deepEqual(restored.plays, beforeClose.plays);
      assert.equal(restored.help.synthFallback, scenario.help);
      assert.equal(restored.help.slowPlayback, scenario.help);
      const submitted = await submitAndRead(cold, context, scenario.name);
      assert.equal(submitted.attempt.id, original.evidence.id);
      assert.equal(submitted.attempt.metadata.helpUsed, scenario.help);
      console.log(JSON.stringify({ case: scenario.name, stage: 'persisted', id: submitted.attempt.id,
        status: submitted.status, serverHelp: submitted.attempt.metadata.helpUsed, plays: restored.plays }));
      assert.deepEqual(guard.browserFailures, []);
      assert.deepEqual(guard.paidBoundaryCalls, []);
    } finally {
      releaseTransport();
      await context.close();
    }
  });
}

async function installNativeSpeechControls(page) {
  await page.evaluate(() => {
    const pending = new Set();
    let firstPositive;
    const probe = { queued: {}, cancelled: 0 };
    const synthesis = window.speechSynthesis;
    synthesis.speak = (utterance) => {
      pending.add(utterance);
      probe.queued[utterance.volume] = (probe.queued[utterance.volume] || 0) + 1;
      if (utterance.volume > 0) firstPositive ??= utterance;
      else queueMicrotask(() => {
        if (pending.has(utterance)) utterance.dispatchEvent(new Event('start'));
      });
    };
    synthesis.cancel = () => {
      probe.cancelled += [...pending].filter((utterance) => utterance.volume > 0).length;
      pending.clear();
    };
    probe.start = () => firstPositive.dispatchEvent(new Event('start'));
    window.nativeSpeechProbe = probe;
  });
}

for (const scenario of nativeScenarios) {
  test(`Listening only records a started system utterance (${scenario.name})`, { timeout: 45_000 }, async () => {
    const { context, page } = await createActiveSubscriptionPage(browser, {
      baseUrl: origin, username: scenario.name, jwtSecret,
      contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' },
    });
    let releaseTransport;
    const transport = new Promise((resolve) => { releaseTransport = resolve; });
    try {
      const guard = await prepareReleaseBrowserBoundary(context, {
        applicationOrigin: origin,
        allowedHttpResponses: [
          { method: 'GET', path: '/api/v1/tts', status: 503 },
          { method: 'POST', path: '/api/v1/voice-tutor/context-result', status: 403 },
        ],
      });
      await context.route('**/api/v1/tts?*', async (route) => {
        await transport;
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      });
      await openListening(page);
      await screen(page).getByRole('button', { name: /^Интервью/u }).tap();
      await answer(page, 0, 1).tap();
      await visible(answer(page, 0, 1).and(page.locator('[aria-checked=true]')));
      const original = await readDraft(page);
      await installProbe(page, scenario);
      await installNativeSpeechControls(page);
      await enableSlow(page);
      const requested = page.waitForRequest(/\/api\/v1\/tts\?.*slow=1/u);
      await play(page).tap();
      await requested;
      if (scenario.holdLock) {
        await page.evaluate(() => { window.holdListeningOwner(); });
        await page.waitForFunction(() => window.assistanceProbe.lockHeld);
      }
      const refused = page.waitForResponse((response) =>
        new URL(response.url()).pathname === '/api/v1/tts' && response.status() === 503);
      releaseTransport();
      await refused;
      if (scenario.holdLock) {
        await page.waitForFunction(async () => (await navigator.locks.query()).pending.some((lock) =>
          lock.name === 'easyboost-owner-incarnation:global'));
        assert.deepEqual(await page.evaluate(() => window.nativeSpeechProbe.queued), {});
      } else {
        await page.waitForFunction(() => window.nativeSpeechProbe.queued[1] > 0);
        const queued = await readDraft(page);
        assert.deepEqual(queued.plays, [0], 'queued speech is uncredited');
        assert.equal(queued.evidence.helpUsed, false);
        if (scenario.help || scenario.failWrite) await page.evaluate(() => window.nativeSpeechProbe.start());
        if (scenario.failWrite) {
          await page.waitForFunction(() => window.assistanceProbe.failedWrites === 1);
          await visible(screen(page).getByText(/Не удалось сохранить работу на устройстве/u));
        } else {
          await button(page, 'Остановить воспроизведение').tap();
        }
        assert.ok(await page.evaluate(() => window.nativeSpeechProbe.cancelled > 0));
        await page.evaluate(() => window.nativeSpeechProbe.start());
      }
      const beforeClose = await readDraft(page);
      assert.deepEqual(beforeClose.plays, [Number(Boolean(scenario.help))]);
      assert.equal(beforeClose.evidence.helpUsed, Boolean(scenario.help));
      await page.close();

      const cold = await context.newPage();
      await openListening(cold);
      await visible(answer(cold, 0, 1).and(cold.locator('[aria-checked=true]')));
      const restored = await readDraft(cold);
      assert.equal(restored.evidence.id, original.evidence.id);
      assert.deepEqual(restored.answers, original.answers);
      assert.deepEqual(restored.plays, beforeClose.plays);
      assert.equal(restored.evidence.helpUsed, Boolean(scenario.help));
      const submitted = await submitAndRead(cold, context, scenario.name);
      assert.equal(submitted.attempt.id, original.evidence.id);
      assert.equal(submitted.attempt.metadata.helpUsed, Boolean(scenario.help));
      console.log(JSON.stringify({ case: scenario.name, id: submitted.attempt.id,
        status: submitted.status, serverHelp: submitted.attempt.metadata.helpUsed, plays: restored.plays }));
      assert.deepEqual(guard.browserFailures, []);
      assert.deepEqual(guard.paidBoundaryCalls, []);
    } finally {
      releaseTransport();
      await context.close();
    }
  });
}
