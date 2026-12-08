import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from 'playwright/test';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';
import { createLocalPcmWav, installLocalTtsFixture } from './local-audio-fixture.js';

const source = process.env.AISY_CARD13_SOURCE || fileURLToPath(new URL('../', import.meta.url));
const screenshots = process.env.AISY_CARD13_SCREENSHOTS;
const jwtSecret = randomBytes(32).toString('hex');
const accounts = ['reading', 'questions', 'interview', 'monologue', 'retake', 'review', 'gating',
  'late-open', 'late-retake', 'rating-race', 'unplayed', 'rating-retry', 'rating-accepted', 'rating-count'];
const deadlines = { timeout: 7_000 };
const tasks = ['Чтение вслух', 'Вопросы к объявлению', 'Интервью', 'Монолог по фото'];
const microphone = 'Проверить микрофон';
const reviewReady = '#sp_evalbox [data-state="success"]';
const workshopMusic = '#aisy-workshop [data-workshop-action="music"]';
let temporary;
let server;
let browser;
let baseUrl;

before(async () => {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-london-speaking-'));
  const voiceFile = path.join(temporary, 'synthetic-microphone.wav');
  const wav = createLocalPcmWav();
  for (let point = 0; point < (wav.length - 44) / 2; point += 1) {
    wav.writeInt16LE(Math.round(12_000 * Math.sin(point * 2 * Math.PI * 440 / 8_000)), 44 + point * 2);
  }
  await fs.writeFile(voiceFile, wav);

  const now = new Date();
  const dataFile = path.join(temporary, 'learners.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: Object.fromEntries(accounts.map((account) => [account, {
      created: Number(now), sub_until: Number(now) + 86_400_000,
      privacy_consent: {
        text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1',
        updated_at: now.toISOString(),
      },
    }])),
    progress: Object.fromEntries(accounts.map((account) => [account, {}])),
    speaking_accent_profiles: Object.fromEntries(accounts.filter((account) => account !== 'reading').map((account) => [account, {
      username: account, locale: 'en-GB', revision: 1, source: 'manual', effective_at: now.toISOString(),
      calibration_used: false,
    }])),
  }));
  await fs.access(path.join(source, 'dist/public/index.html'));
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: source, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
  });
  server.stdout.on('data', (chunk) => output.push(String(chunk)));
  server.stderr.on('data', (chunk) => output.push(String(chunk)));
  await waitForReady(baseUrl, server, output);

  browser = await chromium.launch({
    executablePath: await chromeExecutable(), headless: true,
    args: [
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${voiceFile}`,
    ],
  });
  if (screenshots) await fs.mkdir(screenshots, { recursive: true });
  console.log(`Chromium ${browser.version()}, 390×844 mobile CSS pixels. Synthetic PCM microphone and interview prompts. Built Express app.`);
});

after(async () => {
  await browser?.close();
  await stopProcess(server);
  if (!temporary) return;
  const testFolder = await fs.realpath(temporary);
  assert.equal(path.dirname(testFolder), await fs.realpath(os.tmpdir()));
  assert.ok(path.basename(testFolder).startsWith('aisy-london-speaking-'));
  await fs.rm(testFolder, { recursive: true, force: true });
});

function speaking(page) { return page.locator('#scr9.on'); }
function button(page, name) { return speaking(page).getByRole('button', { name, exact: typeof name === 'string' }); }
function heading(page, name) { return speaking(page).getByRole('heading', { name, exact: true }); }

async function screenshot(page, name) {
  if (screenshots) await page.screenshot({ path: path.join(screenshots, `${name}.png`) });
}

async function observeAudio(context) {
  await context.addInitScript(() => {
    if (location.href === 'about:blank') return;
    const state = window.card13Media = { captureRequests: 0, streams: [], playbacks: [], outputGains: [] };
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (options) => {
      state.captureRequests += 1;
      if (state.denyMicrophone) throw new DOMException('Synthetic permission denial', 'NotAllowedError');
      const stream = await capture(options);
      state.streams.push(stream);
      return stream;
    };

    // Measure the actual final music gain, including its echo path, without changing audio.
    const connect = window.AudioNode.prototype.connect;
    const setGain = window.AudioParam.prototype.setValueAtTime;
    window.AudioNode.prototype.connect = function (target, ...args) {
      if (this instanceof GainNode && target instanceof AudioDestinationNode) {
        state.outputGains.push({ parameter: this.gain, value: this.gain.value });
      }
      return Reflect.apply(connect, this, [target, ...args]);
    };
    window.AudioParam.prototype.setValueAtTime = function (value, ...args) {
      const gain = state.outputGains.find((entry) => entry.parameter === this);
      if (gain) gain.value = value;
      return Reflect.apply(setGain, this, [value, ...args]);
    };

    const objectUrls = new Map();
    const createUrl = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = createUrl(blob);
      objectUrls.set(url, blob);
      return url;
    };
    const play = window.HTMLMediaElement.prototype.play;
    window.HTMLMediaElement.prototype.play = async function (...args) {
      await Reflect.apply(play, this, args);
      const blob = objectUrls.get(this.src);
      if (!blob || blob.type === 'audio/wav') return;
      const entry = { seconds: null, src: this.src, hash: null, bytes: 0 };
      state.playbacks.push(entry);
      const decoder = new OfflineAudioContext(1, 16_000, 16_000);
      try {
        const content = await blob.arrayBuffer();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
        entry.bytes = content.byteLength;
        entry.seconds = (await decoder.decodeAudioData(content)).duration;
        entry.hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
      } catch (error) {
        entry.error = error.message;
      }
    };
  });
}

async function run(account, exercise, { allowSyntheticAssessment = false } = {}) {
  const { page, context, session } = await createActiveSubscriptionPage(browser, {
    baseUrl, username: account, jwtSecret,
    contextOptions: {
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      reducedMotion: 'reduce', serviceWorkers: 'block',
    },
  });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
  await observeAudio(context);
  await installLocalTtsFixture(context, baseUrl);
  const providerCalls = [];
  context.on('request', (request) => {
    const endpoint = new URL(request.url()).pathname;
    if (/\/(?:pronunciation-assessment|evaluate-speaking|sample|calibration-samples)$/u.test(endpoint)) {
      providerCalls.push(`${request.method()} ${endpoint}`);
    }
  });
  try {
    assert.equal(session.capabilities.workshop, true);
    assert.equal(session.entitlements.voice_tutor, false);
    await exercise(page, context);
    assert.deepEqual(guard.browserFailures, [], 'no uncaught page exception');
    assert.deepEqual(guard.paidBoundaryCalls, [], 'no paid Voice Tutor, provider, or websocket traffic');
    if (!allowSyntheticAssessment) assert.deepEqual(providerCalls, [], 'no assessment request at all when disabled');
  } catch (error) {
    if (!page.isClosed()) {
      console.error(`State at failure (${account}):`, await speaking(page).innerText({ timeout: 500 }).catch(() => page.url()));
      await screenshot(page, `${account}-failure`).catch(() => {});
    }
    throw error;
  } finally {
    await context.close();
  }
}

async function openLondon(page, { turnOnMusic = false, firstAccent = false } = {}) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.locator('#today-open-workshop').tap();
  const workshop = page.locator('#aisy-workshop.on');
  await workshop.locator('[data-workshop-stage="door"] [data-workshop-action="enter"]').tap();
  if (turnOnMusic) {
    await page.locator(workshopMusic).tap();
    await expect(page.locator(workshopMusic)).toHaveAttribute('data-workshop-playing', 'true', deadlines);
    await page.waitForFunction(() => window.card13Media.outputGains.some(({ value }) => value > 0));
  }
  await workshop.locator('[data-workshop-stage="room"] [data-workshop-action="map"]').tap();
  await workshop.getByRole('button', { name: 'Лондон — Говорение', exact: true }).locator('.atlas-interactive-label').tap();
  await expect(speaking(page)).toBeVisible(deadlines);
  if (firstAccent) {
    await expect(speaking(page)).toContainText('Автоматическое сравнение сейчас недоступно', deadlines);
    await expect(button(page, /калибровк/iu)).toHaveCount(0, deadlines);
    await button(page, /Британский.*en-GB/iu).tap();
  }
  await expect(speaking(page).getByRole('heading', { name: 'Говорение', exact: true })).toBeVisible(deadlines);
  if (turnOnMusic) await assertMusicQuiet(page);
  assert.equal(await page.evaluate(() => window.card13Media.captureRequests), 0, 'entering London never requests the microphone');
}

async function assertMusicQuiet(page) {
  await expect(page.locator(workshopMusic)).toHaveAttribute('data-workshop-playing', 'false', deadlines);
  const gain = await page.evaluate(() => window.card13Media.outputGains.map(({ value }) => value));
  assert.ok(gain.length && gain.every((value) => value === 0), 'the actual workshop output gain and echo output are muted');
}

async function openTask(page, task) {
  const requests = await page.evaluate(() => window.card13Media.captureRequests);
  const sessionFromApi = page.waitForResponse((response) => response.ok()
    && new RegExp(`/api/v1/speaking/task-${task}/sessions(?:/[0-9a-f-]{36})?$`, 'u').test(response.url()));
  await button(page, new RegExp(`^${tasks[task - 1]}`, 'u')).tap();
  const response = await sessionFromApi;
  const session = await response.json();
  assert.match(session.id ?? session.session?.id ?? '', /^[0-9a-f-]{36}$/u, 'the real server assigned this task');
  await expect(speaking(page).locator('#s9_card')).toBeVisible(deadlines);
  assert.equal(await page.evaluate(() => window.card13Media.captureRequests), requests, 'opening a task never requests the microphone');
  return session.id ?? session.session.id;
}

async function checkMic(page) {
  const control = button(page, new RegExp(`^${microphone}(?: ещё раз)?$`, 'u'));
  await control.tap();
  await expect(page.locator('#speaking_mic_status')).toHaveAttribute('data-state', /^(?:ready|quiet)$/u, deadlines);
}

async function prepare(page, task) {
  if (task === 3) {
    await button(page, 'Начать интервью').tap();
    return;
  }
  await button(page, 'Начать подготовку').tap();
  await expect(heading(page, 'Подготовь ответ')).toBeVisible(deadlines);
  await button(page, 'Готово — к записи').tap();
}

async function finishRecording(page, { checkMusic = false } = {}) {
  await expect(speaking(page).locator('[role="status"][data-state="recording"]')).toBeVisible(deadlines);
  if (checkMusic) await assertMusicQuiet(page);
  // Give the real recorder time to acquire at least one audio frame.
  await new Promise((resolve) => setTimeout(resolve, 450));
  await button(page, /^Стоп — закончить (?:запись|ответ)$/u).tap();
}

async function playRecording(page, name) {
  const previous = await page.evaluate(() => window.card13Media.playbacks.length);
  await button(page, name).tap();
  await page.waitForFunction((index) => {
    const sample = window.card13Media.playbacks[index];
    return Boolean(sample?.hash || sample?.error);
  }, previous, deadlines);
  const result = await page.evaluate((index) => window.card13Media.playbacks[index], previous);
  assert.equal(result.error, undefined, 'real recorded audio decodes');
  assert.ok(result.seconds > 0 && result.bytes > 44, 'Chromium played and decoded the actual nonempty recording');
  return result;
}

async function rate(page, task) {
  const confirmation = page.waitForResponse((response) => response.ok()
    && new RegExp(`/api/v1/speaking/task-${task}/sessions/[0-9a-f-]+/(?:questions/[0-9]/|answers/[0-9]/)?complete$`, 'u').test(response.url()));
  await button(page, 'Нормально').tap();
  return (await confirmation).json();
}

async function assertLocalOnly(page) {
  await expect(speaking(page).locator(reviewReady)).toHaveCount(0, deadlines);
  await expect(speaking(page).locator('.voiceTutorTrigger')).toHaveCount(0, deadlines);
  assert.doesNotMatch(await speaking(page).innerText(), /(?:работа|ответ|запись) проверен[ао]?(?!\p{L})/iu);
}

test('London task 1 shows permission recovery before recording, then plays and saves reading aloud without sending audio', async () => {
  await run('reading', async (page) => {
    await openLondon(page, { turnOnMusic: true, firstAccent: true });
    await screenshot(page, '01-london-speaking-hub');
    await expect(page.locator('#speaking_pronunciation_status')).toHaveAttribute('data-state', 'provider-unavailable', deadlines);
    const id = await openTask(page, 1);
    await page.evaluate(() => { window.card13Media.denyMicrophone = true; });
    await button(page, microphone).tap();
    const denied = page.locator('#speaking_mic_status[data-state="permission-denied"]');
    await expect(denied).toBeVisible(deadlines);
    await expect(denied).toHaveAttribute('role', 'alert', deadlines);
    await expect(denied).toContainText(/доступ.*микрофон|микрофон.*настройк/isu, deadlines);
    await assertLocalOnly(page);
    assert.equal(await page.evaluate(() => window.card13Media.captureRequests), 1);
    await screenshot(page, '02-permission-denied');
    await page.evaluate(() => { window.card13Media.denyMicrophone = false; });
    await checkMic(page);
    await prepare(page, 1);
    await finishRecording(page, { checkMusic: true });
    await expect(heading(page, 'Запись готова!')).toBeVisible(deadlines);
    const audio = await playRecording(page, 'Послушать свою запись');
    await assertMusicQuiet(page);
    await openLondon(page);
    assert.equal(await openTask(page, 1), id);
    await expect(speaking(page)).toContainText('Тренировок в этом задании: 1', deadlines);
    const completed = await rate(page, 1);
    assert.ok(['passed', 'quiet'].includes(completed.practice.micCheck));
    assert.equal(completed.practice.localPlayback, true);
    await expect(speaking(page).getByText(/история тренировки сохранена|тренировка.*завершена/iu)).toBeVisible(deadlines);
    await assertLocalOnly(page);
    console.log(`Task 1 played ${audio.bytes} bytes for ${audio.seconds.toFixed(2)} s`);
    await screenshot(page, '03-reading-aloud-recorded');
  });
});

test('London task 2 records, plays and self-rates all four direct questions under one server session', async () => {
  await run('questions', async (page) => {
    await openLondon(page);
    const id = await openTask(page, 2);
    await checkMic(page);
    await prepare(page, 2);
    for (let number = 1; number <= 4; number += 1) {
      if (number > 1) await button(page, `Записать вопрос ${number}`).tap();
      await finishRecording(page);
      await expect(heading(page, `Запись вопроса ${number} готова`)).toBeVisible(deadlines);
      await playRecording(page, `Послушать вопрос ${number}`);
      if (number === 1) {
        await openLondon(page);
        assert.equal(await openTask(page, 2), id);
      }
      const session = await rate(page, 2);
      assert.equal(session.id ?? session.session?.id, id);
      assert.equal(session.questions[number - 1].localPlayback, true);
    }
    await expect(heading(page, '4 отдельные записи завершены')).toBeVisible(deadlines);
    await assertLocalOnly(page);
    await screenshot(page, '04-four-questions-recorded');
  });
});

test('London task 3 plays the interview prompts before recording and retains five playable answers', async () => {
  await run('interview', async (page, context) => {
    let promptRequests = 0;
    context.on('request', (request) => { if (new URL(request.url()).pathname === '/api/v1/tts') promptRequests += 1; });
    await openLondon(page);
    const id = await openTask(page, 3);
    await checkMic(page);
    await prepare(page, 3);
    for (let number = 1; number <= 5; number += 1) {
      if (number > 1) await button(page, `Записать ответ ${number}`).tap();
      await finishRecording(page);
      await expect(heading(page, `Ответ ${number} записан`)).toBeVisible(deadlines);
      await playRecording(page, `Послушать ответ ${number}`);
      const session = await rate(page, 3);
      assert.equal(session.id ?? session.session?.id, id);
    }
    assert.equal(promptRequests, 5);
    await expect(heading(page, '5 отдельных записей завершены')).toBeVisible(deadlines);
    await assertLocalOnly(page);
    await screenshot(page, '05-five-interview-answers');
  });
});

async function recordMonologue(page) {
  const photo = speaking(page).locator('img[src^="/assets/speaking/task4-v1/"]');
  await expect(photo).toBeVisible(deadlines);
  assert.ok(await photo.evaluate((image) => image.complete && image.naturalWidth > 0));
  await checkMic(page);
  await prepare(page, 4);
  await finishRecording(page);
  await expect(heading(page, 'Монолог записан')).toBeVisible(deadlines);
}

test('London task 4 plays the decoded monologue and saves local training with provider unavailable', async () => {
  await run('monologue', async (page) => {
    await openLondon(page);
    const id = await openTask(page, 4);
    await recordMonologue(page);
    await playRecording(page, 'Послушать монолог');
    const session = await rate(page, 4);
    assert.equal(session.id ?? session.session?.id, id);
    await expect(heading(page, 'Тренировка задания 4 завершена')).toBeVisible(deadlines);
    await assertLocalOnly(page);
    await screenshot(page, '06-photo-monologue-completed');
  });
});

test('interrupting a London monologue retake keeps the previous audio and the same draft after reload', async () => {
  await run('retake', async (page) => {
    await openLondon(page);
    const id = await openTask(page, 4);
    await recordMonologue(page);
    const original = await playRecording(page, 'Послушать монолог');
    await button(page, 'Перезаписать монолог').tap();
    await expect(speaking(page).locator('[role="status"][data-state="recording"]')).toBeVisible(deadlines);
    await page.evaluate(() => {
      // Stopping a local track does not dispatch ended. Device removal does.
      const track = window.card13Media.streams.at(-1).getAudioTracks()[0];
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
    const interrupted = speaking(page).getByRole('alert').filter({ hasText: /запись (?:была )?прервана|запись остановилась|микрофон отключ/iu });
    await expect(interrupted).toBeInViewport({ ratio: 0.9, ...deadlines });
    assert.ok(await page.evaluate(() => window.card13Media.streams.every((stream) => (
      stream.getAudioTracks().every((track) => track.readyState === 'ended')
    ))), 'no microphone track remains open after interruption');
    await assertLocalOnly(page);
    await screenshot(page, '07-interrupted-retake');
    const retained = await playRecording(page, 'Послушать монолог');
    assert.equal(retained.hash, original.hash, 'interrupted retake keeps the exact previous recording');
    await openLondon(page);
    assert.equal(await openTask(page, 4), id, 'reconstruct the original server-owned draft');
    const resumed = await playRecording(page, 'Послушать монолог');
    assert.equal(resumed.hash, original.hash, 'cold page navigation restores the exact local recording');
    await screenshot(page, '08-restored-monologue');
  });
});

const reviewPointer = {
  attemptId: 804, revision: 1, attemptSummary: { attemptId: 804 },
  criterion: { index: 0, label: 'Организация монолога' },
};

async function stubLearningReport(page) {
  await page.route('**/api/v1/speaking/learning-report', (route) => route.fulfill({ json: {
    access: { tier: 'premium', remainingSeconds: 100 },
    currentAttempt: { status: 'scored', score: 8, maxScore: 10, verdict: 'Из истории тестового профиля.' },
    premium: { trend: [], voiceTutor: reviewPointer },
  } }));
}

test('a report pointer does not offer a paid voice action to a profile without permission', async () => {
  await run('gating', async (page) => {
    await stubLearningReport(page);
    await openLondon(page);
    await expect(speaking(page).getByText('Последняя оценка: 8 из 10', { exact: true })).toBeVisible(deadlines);
    await assertLocalOnly(page);
  });
});

test('an allowed artificial review displays the returned result only after success and reuses the same WAV assessment on retry', async () => {
  await run('review', async (page) => {
    const uploads = [];
    const grading = [];
    const responseOwner = { 'X-EasyBoost-Response-Owner': 'review' };
    await stubLearningReport(page);
    await page.route('**/api/v1/speaking/pronunciation-assessments/status', (route) => route.fulfill({
      headers: responseOwner,
      json: {
        provider: { provider: 'azure-speech', available: true },
        quota: { tier: 'base', limitSeconds: 120, remainingSeconds: 100 },
      },
    }));
    await page.route('**/api/v1/speaking/task-4/sessions/*/pronunciation-assessment', (route) => {
      const request = route.request();
      const body = request.postDataBuffer();
      uploads.push({
        contentType: request.headers()['content-type'], key: request.headers()['idempotency-key'],
        owner: request.headers()['x-easyboost-expected-owner'],
        signature: body?.subarray(0, 4).toString('ascii'), size: body?.length,
      });
      return route.fulfill({ headers: responseOwner, json: {
        billing: { assessmentId: 'browser-test-assessment' },
        assessment: { status: 'success', transcript: 'These photographs show two ways of travelling.' },
      } });
    });
    await page.route('**/api/v1/ai/evaluate-speaking', (route) => {
      grading.push(route.request().postDataJSON());
      if (grading.length === 1) return route.fulfill({ status: 503, headers: responseOwner, json: {
        error: { code: 'AI_PROVIDER_UNAVAILABLE', message: 'Отказ тестового провайдера.' },
      } });
      return route.fulfill({ headers: responseOwner, json: {
        attemptId: 804, review: { got: 8, max: 10, verdict: 'Синтетический разбор. Названы оба способа путешествовать.',
          criteria: [{ name: 'Организация монолога', got: 2, max: 3 }], good: [], fix: [] },
      } });
    });

    await openLondon(page);
    await expect(page.locator('#speaking_pronunciation_status')).toHaveAttribute('data-state', 'ready', deadlines);
    const sessionId = await openTask(page, 4);
    await recordMonologue(page);
    const original = await playRecording(page, 'Послушать монолог');
    await rate(page, 4);
    await button(page, 'Оценить по критериям ЕГЭ').tap();
    await expect(button(page, 'Повторить оценку')).toBeVisible(deadlines);
    const failureMessage = 'Аудио обработано, но не удалось получить оценку.';
    await expect(speaking(page).locator('#sp_evalbox [role="alert"]')).toContainText(failureMessage, deadlines);
    await assertLocalOnly(page);
    const retained = await playRecording(page, 'Послушать монолог');
    assert.equal(retained.hash, original.hash);
    await screenshot(page, '09-synthetic-review-failure');
    await button(page, 'Повторить оценку').tap();
    await expect(speaking(page).locator(reviewReady)).toContainText('Синтетический разбор. Названы оба способа путешествовать.', deadlines);
    await expect(speaking(page).locator(reviewReady)).toContainText('8 из 10', deadlines);
    assert.equal(await page.locator('#toast').filter({ hasText: failureMessage }).isVisible(), false,
      'the previous grading error must disappear as soon as the learner retries');
    await expect(speaking(page).locator('.voiceTutorTrigger')).toHaveCount(0, deadlines);
    assert.equal(uploads.length, 1, 'retrying grading never sends audio a second time');
    assert.equal(uploads[0].owner, 'review');
    assert.equal(uploads[0].contentType, 'audio/wav');
    assert.equal(uploads[0].signature, 'RIFF');
    assert.ok(uploads[0].size > 44);
    assert.deepEqual(grading, Array(2).fill({ taskType: 4, sessionId, pronunciationAssessmentKey: uploads[0].key }));
    await screenshot(page, '10-synthetic-review-result');
  }, { allowSyntheticAssessment: true });
});

test('late first assignment cannot erase the already captured voice of the same learner in another tab', async () => {
  await run('late-open', async (first, context) => {
    await openLondon(first);
    const second = await context.newPage();
    await openLondon(second);
    const arrived = Promise.withResolvers();
    const release = Promise.withResolvers();
    await first.route('**/api/v1/speaking/task-4/sessions', async (route) => {
      const response = await route.fetch();
      arrived.resolve();
      await release.promise;
      await route.fulfill({ response });
    });
    const firstAssignment = openTask(first, 4);
    await arrived.promise;
    try {
      const secondId = await openTask(second, 4);
      await recordMonologue(second);
      const recording = await playRecording(second, 'Послушать монолог');
      release.resolve();
      await firstAssignment;
      const third = await context.newPage();
      await openLondon(third);
      const thirdId = await openTask(third, 4);
      await screenshot(third, 'cold-after-late-assignment');
      assert.equal(thirdId, secondId, 'return to the session that has a recorded answer');
      assert.equal((await playRecording(third, 'Послушать монолог')).hash, recording.hash);
    } finally { release.resolve(); }
  });
});

test('late retake of a previously confirmed sequential answer cannot silently replace the accepted audio', async () => {
  await run('late-retake', async (main, context) => {
    await openLondon(main);
    const id = await openTask(main, 2);
    await checkMic(main);
    await prepare(main, 2);
    await finishRecording(main);
    const original = await playRecording(main, 'Послушать вопрос 1');
    const stale = await context.newPage();
    await openLondon(stale);
    assert.equal(await openTask(stale, 2), id);
    assert.equal((await playRecording(stale, 'Послушать вопрос 1')).hash, original.hash);
    await rate(main, 2);
    await button(stale, 'Перезаписать вопрос').tap();
    await finishRecording(stale);
    await expect(button(stale, 'Записать вопрос 2')).toBeVisible(deadlines);
    const cold = await context.newPage();
    await openLondon(cold);
    assert.equal(await openTask(cold, 2), id);
    for (let i = 2; i <= 4; i += 1) {
      await button(cold, `Записать вопрос ${i}`).tap();
      await finishRecording(cold);
      await rate(cold, 2);
    }
    const heard = await playRecording(cold, 'Послушать вопрос 1');
    assert.equal(heard.hash, original.hash, 'completed training must use the clip the learner self-rated');
  });
});

test('the first server-accepted voice survives a delayed HTTP response and a second tab re-rating', async () => {
  await run('rating-race', async (first, context) => {
    await openLondon(first);
    const id = await openTask(first, 2);
    await checkMic(first);
    await prepare(first, 2);
    await finishRecording(first);
    const original = await playRecording(first, 'Послушать вопрос 1');
    const stale = await context.newPage();
    await openLondon(stale);
    assert.equal(await openTask(stale, 2), id);
    assert.equal((await playRecording(stale, 'Послушать вопрос 1')).hash, original.hash);
    const arrived = Promise.withResolvers();
    const release = Promise.withResolvers();
    await first.route('**/questions/1/complete', async (route) => {
      const response = await route.fetch();
      assert.equal((await response.json()).questions[0].status, 'completed');
      arrived.resolve();
      await release.promise;
      await route.fulfill({ response });
    });
    try {
      await button(first, 'Нормально').tap();
      await arrived.promise;
      await button(stale, 'Перезаписать вопрос').tap();
      await finishRecording(stale);
      await expect(button(stale, 'Записать вопрос 2')).toBeVisible(deadlines);
    } finally { release.resolve(); }
    await expect(button(first, 'Записать вопрос 2')).toBeVisible(deadlines);
    const cold = await context.newPage();
    await openLondon(cold);
    assert.equal(await openTask(cold, 2), id);
    for (let n = 2; n <= 4; n += 1) {
      await button(cold, 'Записать вопрос ' + n).tap();
      await finishRecording(cold);
      await rate(cold, 2);
    }
    const heard = await playRecording(cold, 'Послушать вопрос 1');
    assert.equal(heard.hash, original.hash, 'the recording belonging to the original accepted completion must play');
  });
});
test('a new unplayed recording stays unplayed on the server after a cold opening', async () => {
  await run('unplayed', async (page, context) => {
    await openLondon(page);
    const id = await openTask(page, 2);
    await checkMic(page);
    await prepare(page, 2);
    await finishRecording(page);
    const first = await playRecording(page, 'Послушать вопрос 1');
    await button(page, 'Перезаписать вопрос').tap();
    await finishRecording(page);
    await expect(button(page, 'Послушать вопрос 1')).toBeVisible(deadlines);
    const cold = await context.newPage();
    await openLondon(cold);
    assert.equal(await openTask(cold, 2), id);
    const saved = await rate(cold, 2);
    console.log('Previous playback:', first.hash, 'new current recording server state:', saved.questions[0]);
    assert.equal(saved.questions[0].localPlayback, false);
    assert.equal(saved.questions[0].status, 'completed');
  });
});

test('after an unknown rating response the same clip and choice can be sent again after a cold opening', async () => {
  await run('rating-retry', async (first, context) => {
    await openLondon(first);
    const id = await openTask(first, 4);
    await recordMonologue(first);
    const original = await playRecording(first, 'Послушать монолог');
    await first.route('**/task-4/sessions/*/complete', (route) => route.abort('failed'));
    await button(first, 'Нормально').tap();
    const retry = 'Повторить отправку: Нормально';
    await expect(button(first, retry)).toBeVisible(deadlines);
    const cold = await context.newPage();
    await openLondon(cold);
    assert.equal(await openTask(cold, 4), id);
    assert.equal((await playRecording(cold, 'Послушать монолог')).hash, original.hash);
    await button(cold, retry).tap();
    await expect(heading(cold, 'Тренировка задания 4 завершена')).toBeVisible(deadlines);
    assert.equal((await playRecording(cold, 'Послушать монолог')).hash, original.hash);
  });
});

test('a cold opening recovers the completed monologue when the server accepted the rating and its response was lost', async () => {
  await run('rating-accepted', async (first, context) => {
    await openLondon(first);
    const id = await openTask(first, 4);
    await recordMonologue(first);
    const original = await playRecording(first, 'Послушать монолог');
    await first.route('**/task-4/sessions/*/complete', async (route) => {
      const completed = await route.fetch();
      assert.equal((await completed.json()).status, 'completed');
      await route.abort('failed');
    });
    await button(first, 'Нормально').tap();
    await expect(button(first, 'Повторить отправку: Нормально')).toBeVisible(deadlines);
    const cold = await context.newPage();
    await openLondon(cold);
    assert.equal(await openTask(cold, 4), id);
    await expect(heading(cold, 'Тренировка задания 4 завершена')).toBeVisible(deadlines);
    assert.equal((await playRecording(cold, 'Послушать монолог')).hash, original.hash);
    await button(cold, 'К заданиям').tap();
    await expect(button(cold, /^Монолог по фото/u)).toContainText(/1\s*$/u, deadlines);
    await openLondon(cold);
    await expect(button(cold, /^Монолог по фото/u)).toContainText(/1\s*$/u, deadlines);
    await openTask(cold, 4);
    await expect(button(cold, 'Начать подготовку')).toBeVisible(deadlines);
  });
});

test('two tabs recovering the final rating and its delayed acknowledgement count the monologue once', async () => {
  await run('rating-count', async (first, context) => {
    await openLondon(first);
    const id = await openTask(first, 4);
    await recordMonologue(first);
    const arrived = Promise.withResolvers();
    const release = Promise.withResolvers();
    await first.route('**/task-4/sessions/*/complete', async (route) => {
      const result = await route.fetch();
      arrived.resolve();
      await release.promise;
      await route.fulfill({ response: result });
    });
    try {
      await button(first, 'Нормально').tap();
      await arrived.promise;
      const second = await context.newPage();
      await openLondon(second);
      assert.equal(await openTask(second, 4), id);
      await expect(heading(second, 'Тренировка задания 4 завершена')).toBeVisible(deadlines);
      await button(second, 'К заданиям').tap();
      await expect(button(second, /^Монолог по фото/u)).toContainText(/1\s*$/u, deadlines);
    } finally { release.resolve(); }
    await expect(heading(first, 'Тренировка задания 4 завершена')).toBeVisible(deadlines);
    await button(first, 'К заданиям').tap();
    await expect(button(first, /^Монолог по фото/u)).toContainText(/1\s*$/u, deadlines);
    await openLondon(first);
    await expect(button(first, /^Монолог по фото/u)).toContainText(/1\s*$/u, deadlines);
  });
});
