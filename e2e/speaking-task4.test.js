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
const jwtSecret = 'speaking-task4-e2e-secret-32-characters';
const username = 'speaking-task4-e2e-user';
const transcriptOnly = process.env.SPEAKING_UI_TEST_MODE === 'xai_transcript';
const viewportMatrix = [
  { width: 320, height: 720 },
  { width: 375, height: 667 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];
const recoveryEvidenceDirectory = path.join(projectDirectory, transcriptOnly ? '.scratch/aisy-speaking-xai-20260920/verification' : '.scratch/aisy-speaking-recovery-20260920/verification');

function maximumSeconds(value) {
  return String(value || '').split(',').reduce((maximum, item) => {
    const duration = item.trim();
    const seconds = duration.endsWith('ms')
      ? Number.parseFloat(duration) / 1_000
      : Number.parseFloat(duration);
    return Math.max(maximum, Number.isFinite(seconds) ? seconds : 0);
  }, 0);
}

let browser;
let child;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'easyboost-speaking-task4-e2e-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataFile = path.join(temporaryDirectory, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: {
      [username]: {
        created: Date.now(),
        sub_until: Date.now() + 86_400_000,
        privacy_consent: {
          text_processing: true,
          voice_processing: false,
          policy_version: '2026-08-26-vk-id-v1',
          updated_at: Date.now(),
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
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(port),
      APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file',
      DATA_FILE: dataFile,
      JWT_SECRET: jwtSecret,
      TELEGRAM_BOT_TOKEN: '',
      ADMIN_TELEGRAM_ID: '',
      XAI_ENABLED: 'false',
      GROQ_ENABLED: 'false',
      SPEAKING_PRONUNCIATION_ENABLED: 'false',
      SPEAKING_ASSESSMENT_MODE: transcriptOnly ? 'xai_transcript' : 'azure_pronunciation',
      AZURE_SPEECH_KEY: '',
      AZURE_SPEECH_REGION: '',
      VOICE_TUTOR_ENABLED: 'false',
      ADAPTIVE_LEARNING_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);

  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  for (const viewport of viewportMatrix) {
    const harness = await createActiveSubscriptionPage(browser, {
      baseUrl,
      username,
      jwtSecret,
      contextOptions: { viewport, reducedMotion: 'reduce', serviceWorkers: 'block' },
    });
    const { context, page } = harness;
    const pageErrors = [];
    const assessmentUploads = [];
    const evaluationRequests = [];
    const assessmentRequests = [];
    const paidPathRequests = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
      if (request.url().endsWith('/pronunciation-assessments/status')) assessmentRequests.push(request.url());
      if (/\/(?:pronunciation-assessment|evaluate-speaking)$/u.test(request.url())) paidPathRequests.push(request.url());
    });
    await context.addInitScript(() => {
      window.__e2eMicrophoneMode = 'success';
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
          return { fftSize: 512, getByteTimeDomainData(values) { values.fill(136); } };
        }
        async decodeAudioData() {
          window.__speakingRecordingDecodes = (window.__speakingRecordingDecodes || 0) + 1;
          const samples = new Float32Array(16_000).fill(0.04);
          return { numberOfChannels: 1, length: samples.length, sampleRate: 16_000,
            getChannelData() { return samples; } };
        }
        async close() {}
      }
      Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeAudioContext });
      Object.defineProperty(window, 'webkitAudioContext', { configurable: true, value: FakeAudioContext });
      class E2EMediaRecorder {
        static isTypeSupported(type) { return type === 'audio/webm'; }
        constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
        start() {
          this.state = 'recording';
          window.__speakingRecorderStarts = (window.__speakingRecorderStarts || 0) + 1;
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['task4-e2e-audio'], { type: this.mimeType }) });
          this.onstop?.();
        }
      }
      Object.defineProperty(window, 'MediaRecorder', { configurable: true, value: E2EMediaRecorder });
      Object.defineProperty(window, 'Audio', {
        configurable: true,
        value: class {
          constructor(src) { this.src = src; }
          async play() {
            window.__speakingPlayedUrls = [...(window.__speakingPlayedUrls || []), this.src];
            queueMicrotask(() => this.onended?.());
          }
          pause() {}
        },
      });
    });

    const statusPath = '**/api/v1/speaking/pronunciation-assessments/status';
    const responseOwner = { 'X-EasyBoost-Response-Owner': username };
    const availableStatus = (route) => route.fulfill({
      headers: responseOwner,
      json: { provider: { provider: transcriptOnly ? 'xai-stt' : 'azure-speech', available: true,
        ...(transcriptOnly ? { evidenceType: 'transcript_only', mode: 'xai_transcript' } : {}) },
      quota: { tier: 'premium', limitSeconds: 3_600, remainingSeconds: 3_600 } },
    });
    // Start with an available provider; the real local outage begins before the assessment click.
    await page.route(statusPath, availableStatus);
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.locator('#scr1.on').waitFor({ state: 'visible', timeout: 5_000 });
    await openPracticeSkill(page, 'speaking');
    await page.locator('#scr9.on').waitFor({ state: 'visible', timeout: 5_000 });
    await page.locator('#speaking_pronunciation_status[data-state="ready"]').waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: /Монолог по фото/ }).press('Enter');

    const photo = page.locator('#s9_area img[src^="/assets/speaking/task4-v1/"]');
    await photo.waitFor({ state: 'visible', timeout: 15_000 });
    await page.waitForFunction(() => {
      const image = document.querySelector('#s9_area img[src^="/assets/speaking/task4-v1/"]');
      return Boolean(image?.complete && image.naturalWidth > 0);
    });
    assert.match(await photo.getAttribute('alt'), /^Two photographs for the project/u);
    assert.doesNotMatch(await photo.getAttribute('alt'), /\b(?:answer|better|best|prefer|advantage)\b/iu);
    assert.equal(await page.getByRole('button', { name: 'Другой вариант' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: /Шпаргалка/ }).count(), 0);
    assert.equal(await page.locator('#s9_area').getByText(/Образец ответа|транскрипт/iu).count(), 0);
    assert.equal(await page.locator('#s9_area').getByText(/I have found two photos|That is all I wanted to say/iu).count(), 0);

    const microphone = page.getByRole('button', { name: 'Проверить микрофон' });
    await microphone.focus();
    const focusStyle = await microphone.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        focusVisible: element.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      };
    });
    assert.equal(focusStyle.focusVisible, true);
    assert.notEqual(focusStyle.outlineStyle, 'none');
    assert.ok(focusStyle.outlineWidth >= 3);
    await microphone.press('Enter');
    await page.getByText(/Микрофон готов/).waitFor({ state: 'visible', timeout: 5_000 });
    const preparation = page.getByRole('button', { name: 'Начать подготовку' });
    await preparation.focus();
    await preparation.press('Enter');
    await page.getByRole('button', { name: 'Готово — к записи' }).waitFor({ state: 'visible' });

    const layout = await page.evaluate(() => {
      const image = document.querySelector('#s9_area img');
      const imageRect = image.getBoundingClientRect();
      const controls = [...document.querySelectorAll('#s9_area button')].map((element) => {
        const rect = element.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      });
      const animated = [...document.querySelectorAll('#s9_area *')].map((element) => {
        const style = getComputedStyle(element);
        return { animationDuration: style.animationDuration, transitionDuration: style.transitionDuration };
      });
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        imageLeft: imageRect.left,
        imageRight: imageRect.right,
        controls,
        animated,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      };
    });
    assert.ok(layout.documentWidth <= layout.viewportWidth);
    assert.ok(layout.imageLeft >= -0.5 && layout.imageRight <= layout.viewportWidth + 0.5);
    assert.equal(layout.reducedMotion, true);
    assert.deepEqual(layout.controls.filter((item) => item.width < 44 || item.height < 44), []);
    assert.equal(layout.animated.every((item) => (
      maximumSeconds(item.animationDuration) <= 0.001
        && maximumSeconds(item.transitionDuration) <= 0.001
    )), true);

    await page.getByRole('button', { name: 'Готово — к записи' }).press('Enter');
    await page.getByRole('button', { name: 'Стоп — закончить запись' }).press('Enter');
    await page.getByText('Монолог записан').waitFor({ state: 'visible', timeout: 5_000 });
    await page.getByRole('button', { name: 'Послушать монолог' }).press('Enter');
    await page.getByRole('button', { name: 'Нормально' }).press('Enter');
    await page.getByText('Тренировка задания 4 завершена').waitFor({ state: 'visible', timeout: 5_000 });
    const assessmentContrast = await page.getByRole('button', {
      name: transcriptOnly ? 'Разобрать запись' : 'Оценить по критериям ЕГЭ',
    }).evaluate((button) => {
      const channels = (value) => (value.match(/\d+(?:\.\d+)?/gu) || []).slice(0, 3).map(Number);
      const luminance = (rgb) => {
        const linear = rgb.map((value) => {
          const srgb = value / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      };
      const style = getComputedStyle(button);
      const foreground = luminance(channels(style.color));
      const gradientColors = [...style.backgroundImage.matchAll(/rgb\(([^)]+)\)/gu)]
        .map((match) => match[1]);
      const backgroundColors = gradientColors.length > 0
        ? gradientColors
        : [style.backgroundColor];
      return backgroundColors.map((value) => {
        const background = luminance(channels(value));
        return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
      });
    });
    assert.equal(assessmentContrast.length, 1);
    assert.ok(
      assessmentContrast.every((ratio) => ratio >= 4.5),
      `individual assessment contrast ratios: ${assessmentContrast.join(', ')}`,
    );
    if (viewport.width === 320 || viewport.width === 1440) {
      // Real local server capability says unavailable: no audio or grading request may follow.
      await page.unroute(statusPath, availableStatus);
      const statusRequestsBefore = assessmentRequests.length;
      const decodesBeforeAssessment = await page.evaluate(() => window.__speakingRecordingDecodes || 0);
      await page.getByRole('button', { name: transcriptOnly ? 'Разобрать запись' : 'Оценить по критериям ЕГЭ' }).press('Enter');
      const unavailable = page.locator('#sp_evalbox [data-state="provider-unavailable"]');
      await unavailable.waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await unavailable.getAttribute('role'), 'alert');
      assert.match(await unavailable.innerText(), /Сервис оценки сейчас недоступен.*Запись можно прослушать/su);
      assert.doesNotMatch(await unavailable.innerText(), /не удалось распознать|запиши ещё раз|запишите/iu);
      assert.equal(assessmentRequests.length, statusRequestsBefore + 1);
      assert.deepEqual(paidPathRequests, [], 'unavailable preflight must not upload audio or ask for a grade');
      assert.equal(await page.evaluate(() => window.__speakingRecordingDecodes || 0), decodesBeforeAssessment,
        'unavailable preflight must not decode the recording for upload');
      const retryAvailability = page.getByRole('button', { name: 'Проверить доступность оценки' });
      assert.equal(await retryAvailability.isEnabled(), true);
      await fs.mkdir(recoveryEvidenceDirectory, { recursive: true });
      await page.locator('#toast').waitFor({ state: 'hidden', timeout: 5_000 });
      await unavailable.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(recoveryEvidenceDirectory, `task4-unavailable-${viewport.width}.png`) });
      const retainedPlayback = page.getByRole('button', { name: /Послушать (?:монолог|свою запись)/u });
      assert.equal(await retainedPlayback.count(), 1, 'completed monologue must remain playable when its assessment is unavailable');
      await retainedPlayback.press('Enter');
      const playedUrls = await page.evaluate(() => window.__speakingPlayedUrls);
      assert.equal(playedUrls.length, 2);
      assert.equal(playedUrls[0], playedUrls[1], 'recovery replays the same retained local recording');

      // Synthetic provider recovery exercises the actual built frontend and owner-bound session.
      await page.route(statusPath, availableStatus);
      await page.route('**/api/v1/speaking/task-4/sessions/*/pronunciation-assessment', async (route) => {
        const request = route.request();
        assert.equal(request.headers()['x-easyboost-speaking-feedback'], 'text-estimate-v1');
        assessmentUploads.push({ url: request.url(), key: request.headers()['idempotency-key'],
          contentType: request.headers()['content-type'], bytes: request.postDataBuffer()?.length || 0 });
        await route.fulfill({ status: 200, headers: responseOwner, contentType: 'application/json', body: JSON.stringify({
          billing: { assessmentId: 'synthetic-monologue-assessment' },
          assessment: { status: 'success', transcript: 'These photographs show different ways of studying.' },
        }) });
      });
      await page.route('**/api/v1/ai/evaluate-speaking', async (route) => {
        assert.equal(route.request().headers()['x-easyboost-speaking-feedback'], 'text-estimate-v1');
        evaluationRequests.push(route.request().postDataJSON());
        if (evaluationRequests.length === 1) {
          await route.fulfill({ status: 503, headers: responseOwner, contentType: 'application/json', body: JSON.stringify({
            error: { code: 'AI_PROVIDER_UNAVAILABLE', message: 'Synthetic grading outage' },
          }) });
          return;
        }
        await route.fulfill({ status: 200, headers: responseOwner, contentType: 'application/json', body: JSON.stringify({
          attemptId: 804, review: transcriptOnly ? { status: 'feedback_only', assessmentMode: 'transcript_only',
            pronunciationAssessed: false, got: null, max: null, criteria: [],
            verdict: 'Синтетический разбор для проверки интерфейса. Сравнение понятно, но добавь объяснение своего выбора.',
            good: ['Названы обе фотографии.'],
            fix: [{ wrong: 'he study', right: 'he studies', note: 'В третьем лице единственного числа добавь -s.' }],
            transcript: 'These photographs show different ways of studying.',
            limitations: ['pronunciation_not_assessed', 'ege_score_not_available'],
          } : { got: 8, max: 10, verdict: 'Синтетический результат для проверки интерфейса.',
            criteria: [
              { name: 'Решение коммуникативной задачи', got: 3, max: 4 },
              { name: 'Организация высказывания', got: 2, max: 3 },
              { name: 'Языковое оформление', got: 3, max: 3 },
            ], good: [], fix: [] },
        }) });
      });
      await retryAvailability.press('Enter');
      await page.getByRole('button', { name: 'Повторить оценку', exact: true }).waitFor({ state: 'visible', timeout: 5_000 }).catch(async (error) => {
        await page.screenshot({ path: path.join(recoveryEvidenceDirectory, `task4-recovery-failure-${viewport.width}.png`) });
        throw new Error(`${error.message}\nVisible Speaking screen: ${await page.locator('#scr9').innerText()}\nSynthetic uploads: ${assessmentUploads.length}; synthetic grading requests: ${evaluationRequests.length}`, { cause: error });
      });
      assert.match(await unavailable.innerText(), /Аудио обработано.*заново записывать ответ не нужно/su);
      assert.equal(assessmentUploads.length, 1);
      assert.equal(evaluationRequests.length, 1);
      assert.equal(assessmentUploads[0].contentType, 'audio/wav');
      assert.ok(assessmentUploads[0].bytes > 44);
      assert.equal(evaluationRequests[0].pronunciationAssessmentKey, assessmentUploads[0].key);
      assert.ok(assessmentUploads[0].url.includes(evaluationRequests[0].sessionId));
      assert.equal(evaluationRequests[0].taskType, 4);
      await retainedPlayback.press('Enter');
      assert.equal((await page.evaluate(() => window.__speakingPlayedUrls)).at(-1), playedUrls[0]);
      await page.locator('#toast').waitFor({ state: 'hidden', timeout: 5_000 });
      await unavailable.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(recoveryEvidenceDirectory, `task4-grade-error-${viewport.width}.png`) });
      await page.getByRole('button', { name: 'Повторить оценку', exact: true }).press('Enter');
      await page.locator('#sp_evalbox [data-state="success"]').waitFor({ state: 'visible', timeout: 5_000 });
      if (transcriptOnly) {
        await page.getByText('Разбор по расшифровке', { exact: true }).waitFor({ state: 'visible' });
        assert.match(await page.locator('#sp_evalbox').innerText(), /Произношение, интонация и беглость не оцениваются/u);
        assert.doesNotMatch(await page.locator('#sp_evalbox').innerText(), /Балл ориентировочный/u);
        assert.equal(await page.locator('.speaking-evaluation-score').count(), 0);
        await page.getByText('Расшифровка твоей речи', { exact: true }).press('Enter');
        await page.getByText('These photographs show different ways of studying.', { exact: true }).waitFor({ state: 'visible' });
      } else await page.getByText('8 из 10', { exact: true }).waitFor({ state: 'visible' });
      assert.equal(assessmentUploads.length, 1, 'grading retry must reuse the completed speech assessment');
      assert.deepEqual(evaluationRequests[1], evaluationRequests[0], 'grading retry retains the same session and assessment key');
      assert.equal(await page.evaluate(() => window.__speakingRecorderStarts), 1);
      assert.equal(await page.evaluate(() => window.__speakingRecordingDecodes), decodesBeforeAssessment + 1,
        'grading retry must reuse the prepared WAV without decoding again');
      await page.screenshot({ path: path.join(recoveryEvidenceDirectory, `task4-recovered-${viewport.width}.png`) });
      console.log(`Synthetic provider UI recovery passed at ${viewport.width}px: unavailable preflight, replay, cached grading retry.`);
    }
    assert.deepEqual(pageErrors, []);
    await context.close();
    console.log(`speaking task 4 e2e passed at ${viewport.width}px with reduced motion`);
  }
} finally {
  await browser?.close().catch(() => {});
  await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
