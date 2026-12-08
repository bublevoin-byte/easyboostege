import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
const jwtSecret = 'speaking-full-e2e-secret-32-characters';
const username = 'speaking-full-e2e-user';
const transcriptOnly = process.env.SPEAKING_UI_TEST_MODE === 'xai_transcript';
const transcriptFeedback = (taskType) => ({
  status: 'feedback_only', assessmentMode: 'transcript_only', pronunciationAssessed: false, got: null, max: null, criteria: [],
  verdict: `Синтетический разбор задания ${taskType}: содержание понятно.`, good: ['Есть аргумент.'],
  fix: [{ wrong: 'he study', right: 'he studies', note: 'В третьем лице добавь -s.' }],
  transcript: `This is a synthetic answer for task ${taskType}.`,
  limitations: ['pronunciation_not_assessed', 'ege_score_not_available'],
});
const viewports = [{ width: 375, height: 667 }, { width: 1440, height: 900 }];

async function openSpeaking(page) {
  await openPracticeSkill(page, 'speaking');
  await page.locator('#scr9.on').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Экзамен · устная часть/u }).press('Enter');
}

async function recordCurrentResponse(page) {
  const prepare = page.getByRole('button', { name: 'Начать подготовку' });
  const ready = page.getByRole('button', { name: 'Готово — к записи' });
  const record = page.getByRole('button', { name: 'Начать запись', exact: true });
  if (await prepare.count()) {
    await prepare.press('Enter');
    await ready.waitFor({ state: 'visible', timeout: 5_000 });
    await ready.press('Enter');
  } else if (await ready.count()) {
    await ready.press('Enter');
  } else {
    await record.waitFor({ state: 'visible', timeout: 5_000 });
    await record.press('Enter');
  }
  const stop = page.getByRole('button', { name: 'Стоп — закончить запись' });
  await stop.waitFor({ state: 'visible', timeout: 5_000 }).catch(async () => {
    throw new Error(`recording did not start: ${await page.locator('#s9_area').innerText()}`);
  });
  await stop.press('Enter');
  const save = page.getByRole('button', { name: 'Сохранить ответ' });
  await save.waitFor({ state: 'visible', timeout: 5_000 });
  await save.press('Enter');
  await save.waitFor({ state: 'hidden', timeout: 5_000 });
}

let browser;
let child;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-speaking-full-e2e-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataFile = path.join(temporaryDirectory, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: {
      [username]: {
        created: Date.now(), sub_until: Date.now() + 86_400_000,
        privacy_consent: {
          text_processing: true, voice_processing: true,
          policy_version: '2026-08-26-vk-id-v1', updated_at: Date.now(),
        },
      },
    },
    progress: { [username]: {} },
    speaking_accent_profiles: transcriptOnly ? {} : {
      [username]: {
        username, locale: 'en-GB', revision: 1, source: 'manual',
        effective_at: '2026-08-06T00:00:00.000Z', calibration_used: false,
      },
    },
  }), 'utf8');

  const output = [];
  child = spawn(process.execPath, [serverPath], {
    cwd: projectDirectory,
    env: {
      ...process.env, NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '', XAI_ENABLED: 'false',
      VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false',
      SPEAKING_ASSESSMENT_MODE: transcriptOnly ? 'xai_transcript' : 'azure_pronunciation',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });

  for (const viewport of viewports) {
    const { context, page } = await createActiveSubscriptionPage(browser, {
      baseUrl, username, jwtSecret,
      contextOptions: { viewport, reducedMotion: 'reduce', serviceWorkers: 'block' },
    });
    const pageErrors = [];
    const fullRequests = [];
    const assessmentUploads = [];
    const evaluationRequests = [];
    const task3RequestOrder = [];
    let holdNextTts = false;
    let releaseHeldTts = null;
    let holdNextStage = false;
    let releaseHeldStage = null;
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/speaking/full-sessions')) {
        fullRequests.push({ method: request.method(), body: request.postData() || '' });
      }
      if (request.url().includes('/api/v1/tts?')) task3RequestOrder.push('tts');
      if (request.url().endsWith('/stage') && request.method() === 'POST') task3RequestOrder.push('stage');
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          async getUserMedia() {
            const track = { readyState: 'live', stop() {} };
            return { getAudioTracks: () => [track], getTracks: () => [track] };
          },
        },
      });
      class FakeAudioContext {
        createMediaStreamSource() { return { connect() {} }; }
        createAnalyser() {
          return {
            fftSize: 512,
            getByteTimeDomainData(values) { values.fill(132); },
          };
        }
        async decodeAudioData() {
          const samples = new Float32Array(16_000).fill(0.04);
          return {
            numberOfChannels: 1,
            length: samples.length,
            sampleRate: 16_000,
            getChannelData() { return samples; },
          };
        }
        async close() {}
      }
      Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeAudioContext });
      Object.defineProperty(window, 'webkitAudioContext', { configurable: true, value: FakeAudioContext });
      class FakeMediaRecorder {
        static isTypeSupported(type) { return type === 'audio/webm'; }
        constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
        start() {
          this.state = 'recording';
          window.__fullSpeakingRecorderStarts = (window.__fullSpeakingRecorderStarts || 0) + 1;
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['full-e2e-local-audio'], { type: this.mimeType }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: FakeMediaRecorder });
      Object.defineProperty(window, 'Audio', {
        configurable: true, value: class {
          constructor(src) { this.src = src; }
          async play() {
            window.__fullSpeakingAudioPlays = (window.__fullSpeakingAudioPlays || 0) + 1;
            queueMicrotask(() => this.onended?.());
          }
          pause() {}
        },
      });
    });
    await page.route('**/api/v1/tts?**', async (route) => {
      if (holdNextTts) await new Promise((resolve) => { releaseHeldTts = resolve; });
      await route.fulfill({
        status: 200, contentType: 'audio/mpeg', body: 'fake-local-task3-question',
      });
    });
    await page.route('**/api/v1/speaking/full-sessions/*/stage', async (route) => {
      if (holdNextStage) await new Promise((resolve) => { releaseHeldStage = resolve; });
      await route.continue();
    });
    await page.route('**/api/v1/speaking/pronunciation-assessments/status', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ provider: { provider: transcriptOnly ? 'xai-stt' : 'azure-speech', available: true,
        ...(transcriptOnly ? { evidenceType: 'transcript_only', mode: 'xai_transcript' } : {}) },
        quota: { tier: 'premium', limitSeconds: 3_600, remainingSeconds: 3_600 } }),
    }));
    await page.route('**/api/v1/speaking/full-sessions/*/pronunciation-assessment', async (route) => {
      const request = route.request();
      const headers = request.headers();
      assert.equal(headers['x-easyboost-speaking-feedback'], 'text-estimate-v1');
      assessmentUploads.push({
        taskType: Number(headers['x-speaking-task']),
        itemNumber: headers['x-speaking-item'] ? Number(headers['x-speaking-item']) : null,
        contentType: headers['content-type'],
        bodyBytes: request.postDataBuffer()?.byteLength || 0,
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          assessment: { status: 'success' },
          billing: { assessmentId: `fake-${assessmentUploads.length}` },
        }),
      });
    });
    await page.route('**/api/v1/ai/evaluate-speaking', async (route) => {
      const request = route.request();
      assert.equal(request.headers()['x-easyboost-speaking-feedback'], 'text-estimate-v1');
      const body = request.postDataJSON();
      evaluationRequests.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ attemptId: 700 + Number(body.taskType) }),
      });
    });
    await page.route('**/api/v1/speaking/full-sessions/*/evaluation', async (route) => {
      assert.equal(route.request().headers()['x-easyboost-speaking-feedback'], 'text-estimate-v1');
      const body = route.request().postDataJSON();
      assert.deepEqual(body.attemptIds, [701, 702, 704]);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'submitted',
          earnedScore: transcriptOnly ? null : 12,
          maximumScore: 20,
          taskResults: [
            { taskType: 1, earnedScore: 1, maximumScore: 1, recordingStatus: 'completed', recordingQuality: 'good', usedSeconds: 1 },
            { taskType: 2, earnedScore: 3, maximumScore: 4, recordingStatus: 'completed', recordingQuality: 'good', usedSeconds: 4 },
            { taskType: 3, earnedScore: 0, maximumScore: 5, recordingStatus: 'skipped', recordingQuality: 'unavailable', usedSeconds: 4 },
            { taskType: 4, earnedScore: 8, maximumScore: 10, recordingStatus: 'completed', recordingQuality: 'acceptable', usedSeconds: 1 },
          ].map((item) => transcriptOnly ? { ...item, earnedScore: null, assessmentStatus: 'feedback_only',
            review: item.recordingStatus === 'completed' ? transcriptFeedback(item.taskType) : null } : item),
          assessment: {
            available: true,
            status: transcriptOnly ? 'feedback_only' : 'scored',
            scoreKind: transcriptOnly ? 'none' : 'approximate',
            methodicallyValidated: false,
            warning: transcriptOnly ? 'Разбор по расшифровке: балл ЕГЭ не выставляется.' : 'Автоматическая тренировочная оценка: результат примерный.',
          },
          improvementPlan: { available: true, items: ['Повтори связки и проверь грамматику.'] },
        }),
      });
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.locator('#scr1.on').waitFor({ state: 'visible' });
    await openSpeaking(page);
    await page.getByRole('button', { name: /(?:Начать|Продолжить) экзамен/u }).press('Enter');
    await page.getByRole('button', { name: 'Проверить микрофон' }).press('Enter');
    await page.getByRole('button', { name: '✓ Микрофон готов' }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Начать подготовку' }).press('Enter');
    await page.waitForTimeout(900);

    // The server-owned preparation deadline and exact current response survive a real reload.
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#scr1.on').waitFor({ state: 'visible' });
    await openSpeaking(page);
    await page.getByRole('button', { name: /Продолжить экзамен/u }).press('Enter');
    await page.getByRole('button', { name: 'Проверить микрофон' }).press('Enter');
    await page.getByRole('button', { name: '✓ Микрофон готов' }).waitFor({ state: 'visible' });

    for (let response = 0; response < 11; response += 1) {
      if (response === 5) {
        task3RequestOrder.length = 0;
        assert.equal(await page.getByRole('button', { name: 'Повторить вопрос' }).count(), 0);
        await page.getByText(/Вопрос прозвучит после запуска/u).waitFor({ state: 'visible' });
        holdNextTts = true;
        holdNextStage = true;
        const recorderStarts = await page.evaluate(() => window.__fullSpeakingRecorderStarts || 0);
        const audioPlays = await page.evaluate(() => window.__fullSpeakingAudioPlays || 0);
        const ttsRequest = page.waitForRequest((request) => request.url().includes('/api/v1/tts?'));
        await page.getByRole('button', { name: 'Начать запись', exact: true }).press('Enter');
        await ttsRequest;
        const skip = page.getByRole('button', { name: 'Пропустить ответ' });
        assert.equal(await skip.isDisabled(), true);
        await page.waitForTimeout(100);
        assert.deepEqual(task3RequestOrder, ['tts']);
        assert.equal(await page.evaluate(() => window.__fullSpeakingRecorderStarts || 0), recorderStarts);
        assert.equal(await page.evaluate(() => window.__fullSpeakingAudioPlays || 0), audioPlays);
        const stageRequest = page.waitForRequest((request) => request.url().includes('/api/v1/speaking/full-sessions/') && request.url().endsWith('/stage'));
        holdNextTts = false;
        releaseHeldTts?.();
        releaseHeldTts = null;
        await stageRequest;
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => window.__fullSpeakingRecorderStarts || 0), recorderStarts);
        holdNextStage = false;
        releaseHeldStage?.();
        releaseHeldStage = null;
        const stop = page.getByRole('button', { name: 'Стоп — закончить запись' });
        await stop.waitFor({ state: 'visible', timeout: 5_000 });
        assert.equal(await page.evaluate(() => window.__fullSpeakingRecorderStarts || 0), recorderStarts + 1);
        assert.equal(await page.evaluate(() => window.__fullSpeakingAudioPlays || 0), audioPlays + 1);
        await stop.press('Enter');
        await skip.waitFor({ state: 'visible', timeout: 5_000 });
        assert.equal(await skip.isDisabled(), false);
        await skip.press('Enter');
        await page.getByText(/Вопрос прозвучит после запуска/u).waitFor({ state: 'visible', timeout: 5_000 });
        continue;
      }
      if (response === 6) task3RequestOrder.length = 0;
      if (response === 10) {
        const photo = page.locator('#s9_area img[src^="/assets/speaking/task4-v1/"]');
        await photo.waitFor({ state: 'visible', timeout: 10_000 });
        await page.waitForFunction(() => {
          const image = document.querySelector('#s9_area img[src^="/assets/speaking/task4-v1/"]');
          return Boolean(image?.complete && image.naturalWidth > 0);
        });
        assert.match(await photo.getAttribute('alt'), /^Two photographs for the project/u);
      }
      await recordCurrentResponse(page);
      if (response === 6) {
        assert.ok(task3RequestOrder.indexOf('tts') >= 0);
        assert.ok(task3RequestOrder.indexOf('stage') > task3RequestOrder.indexOf('tts'));
      }
    }
    await page.getByRole('button', { name: 'Сдать устную часть' }).press('Enter');
    await page.getByText('Устная часть сдана').waitFor({ state: 'visible' });
    await page.getByText(transcriptOnly ? 'Разбор ответов запускается отдельно' : 'Примерная автоматическая оценка запускается отдельно').waitFor({ state: 'visible' });
    assert.equal(await page.getByText(/— \/ \d+ ·/u).count(), transcriptOnly ? 0 : 4);
    await page.getByText(/До отправки:/u).waitFor({ state: 'visible' });
    await page.getByText(transcriptOnly ? /Записи обработает xAI/u : /Azure Speech/u).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: transcriptOnly ? 'Получить разбор ответов' : 'Получить примерную автоматическую оценку' }).press('Enter');
    await page.getByText(transcriptOnly ? 'Разбор ответов готов' : 'Примерный результат: 12 из 20').waitFor({ state: 'visible' });
    await page.getByText('Повтори связки и проверь грамматику.').waitFor({ state: 'visible' });
    assert.deepEqual(assessmentUploads.map((item) => item.taskType), [1, 2, 2, 2, 2, 4]);
    assert.equal(assessmentUploads.every((item) => item.contentType === 'audio/wav' && item.bodyBytes > 44), true);
    assert.deepEqual(evaluationRequests.map((item) => [item.taskType, item.sessionMode]), [
      [1, 'full_section'], [2, 'full_section'], [4, 'full_section'],
    ]);
    const audioPlaysBefore = await page.evaluate(() => window.__fullSpeakingAudioPlays || 0);
    await page.getByRole('button', { name: /Ответ 1/u }).first().press('Enter');
    await page.waitForFunction((before) => (window.__fullSpeakingAudioPlays || 0) > before, audioPlaysBefore);
    assert.equal(await page.locator('#s9_area').getByText(/\b12\s*(?:из|\/)\s*20\b/u).count(), transcriptOnly ? 0 : 1);
    if (transcriptOnly) {
      for (const taskType of [1, 2, 4]) await page.getByText(`Синтетический разбор задания ${taskType}: содержание понятно.`, { exact: true }).waitFor({ state: 'visible' });
      await page.getByText('Расшифровка ответа', { exact: true }).first().press('Enter');
      await page.getByText('This is a synthetic answer for task 1.', { exact: true }).waitFor({ state: 'visible' });
      const directory = path.join(projectDirectory, '.scratch/aisy-speaking-xai-20260920/verification');
      await fs.mkdir(directory, { recursive: true });
      await page.screenshot({ path: path.join(directory, `full-feedback-detail-${viewport.width}.png`) });
      await page.locator('#spe_full_result_title').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(directory, `full-feedback-${viewport.width}.png`), fullPage: true });
    } else assert.equal(await page.locator('#s9_area').getByText(/образец ответа|расшифровк|критерии оценки/iu).count(), 0);

    const layout = await page.evaluate(() => {
      const luminance = (channels) => {
        const linear = channels.map((value) => {
          const srgb = value / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      const rgbChannels = (value) => (value.match(/\d+(?:\.\d+)?/gu) || [])
        .slice(0, 3).map(Number);
      const contrast = (first, second) => {
        const firstLum = luminance(first);
        const secondLum = luminance(second);
        return (Math.max(firstLum, secondLum) + 0.05) / (Math.min(firstLum, secondLum) + 0.05);
      };
      const primaryContrast = [...document.querySelectorAll('#scr9 button.speaking-action--primary:not([hidden])')]
        .flatMap((button) => {
          const style = getComputedStyle(button);
          const text = rgbChannels(style.color);
          const stops = [...style.backgroundImage.matchAll(/rgb\(([^)]+)\)/gu)]
            .map((match) => rgbChannels(match[1]));
          const backgrounds = stops.length ? stops : [rgbChannels(style.backgroundColor)];
          return backgrounds.filter((background) => background.length === 3)
            .map((background) => contrast(text, background));
        });
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        undersized: [...document.querySelectorAll('#scr9 button')].filter((button) => {
          const bounds = button.getBoundingClientRect();
          return bounds.width < 44 || bounds.height < 44;
        }).length,
        primaryContrast,
      };
    });
    assert.ok(layout.documentWidth <= layout.viewportWidth);
    assert.equal(layout.undersized, 0);
    assert.ok(layout.primaryContrast.length > 0);
    assert.ok(
      layout.primaryContrast.every((ratio) => ratio >= 4.5),
      `primary button contrast ratios: ${layout.primaryContrast.join(', ')}`,
    );
    assert.deepEqual(pageErrors, []);
    assert.equal(fullRequests.length >= 28, true);
    assert.equal(fullRequests.some((request) => /full-e2e-local-audio|blob:|transcript|audioBytes/iu.test(request.body)), false);
    assert.equal(fullRequests.filter((request) => request.body.includes('responseStatus')).length, 11);
    await context.close();
    console.log(`full speaking e2e passed at ${viewport.width}px`);
  }
} finally {
  await browser?.close().catch(() => {});
  await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
