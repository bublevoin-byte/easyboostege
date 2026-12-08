import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openLatestEgeResult,
  stopProcess, waitForReady,
} from './browser-server-harness.js';
import { getEgeMockForm } from '../ege-mock/catalog.js';
import { createFileRepository } from '../storage/file-repository.js';
import { completeEgeMockOralStageLedger } from '../test/support/ege-mock-attempt-contract.js';
import { applyEgeMockSpeakingBridgeEvaluation } from '../ege-mock/speaking-bridge.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const username = 'ege-transcript-feedback-e2e';
const jwtSecret = 'ege-transcript-feedback-e2e-secret-32';
const mutation = (body) => ({
  ...body, idempotencyKey: crypto.randomUUID(), requestHash: crypto.randomBytes(32).toString('hex'),
});
let browser;
let child;
let context;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-ege-transcript-'));
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: { [username]: { created: now, sub_until: now + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: false,
        policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() } } },
    progress: { [username]: {} },
  }), 'utf8');
  const repository = createFileRepository(dataFile);
  const form = getEgeMockForm('ege-en-2026-form-1', 1);
  const started = await repository.startEgeMockAttempt(username, mutation({
    formId: form.id, formRevision: form.revision, catalogFingerprint: form.fingerprint,
  }));
  const written = await repository.submitEgeMockWritten(username, started.attempt.id, mutation({
    expectedRevision: started.attempt.revision,
  }));
  const oral = await repository.startEgeMockOral(username, started.attempt.id, mutation({
    expectedRevision: written.attempt.revision,
  }));
  const staged = await completeEgeMockOralStageLedger(repository, username, oral, mutation);
  await repository.submitEgeMockOral(username, started.attempt.id, mutation({
    expectedRevision: staged.attempt.revision,
  }));
  // Synthetic review verifies completed presentation and recovery; no provider is called.
  const data = JSON.parse(await fs.readFile(dataFile, 'utf8'));
  const attempt = data.ege_mock_attempts.find((item) => item.id === started.attempt.id);
  attempt.writing_assessment.status = 'completed';
  attempt.writing_assessment.items = form.positions.filter((item) => [37, 38].includes(item.position))
    .map((item) => ({ position: item.position, maximum: item.maxScore,
      criteria_ref: item.assessment.criteriaRef, criteria_fingerprint: item.assessment.criteriaFingerprint,
      scope: { fullWords: 0, evaluatedWords: 0, truncated: false,
        evaluatedLimit: item.position === 37 ? 140 : 250 },
    }));
  for (const item of attempt.writing_assessment.items) Object.assign(item, {
    status: 'completed', review: { overall_got: 0, overall_max: item.maximum,
      verdict: 'Ответ не предоставлен.', sub: 'Попробуйте выполнить письменное задание.', errors: [],
      criteria: (item.position === 37
        ? [['Решение коммуникативной задачи', 2], ['Организация текста', 2], ['Языковое оформление', 2]]
        : [['Решение коммуникативной задачи', 3], ['Организация текста', 3], ['Лексика', 3],
          ['Грамматика', 3], ['Орфография и пунктуация', 2]])
        .map(([name, max]) => ({ name, got: 0, max })),
    },
  });
  applyEgeMockSpeakingBridgeEvaluation(attempt, {
    assessment: { status: 'feedback_only', assessmentMode: 'transcript_only' },
    taskResults: [1, 4, 5, 10].map((maximumScore, index) => ({
      taskType: index + 1, maximumScore, earnedScore: null, recordingStatus: 'completed',
      assessmentStatus: 'feedback_only',
      review: { status: 'feedback_only', assessmentMode: 'transcript_only', pronunciationAssessed: false,
        got: null, max: null, criteria: [], verdict: 'Тестовый разбор по расшифровке: основная мысль понятна.',
        fix: [{ note: 'Уточните причину выбора и добавьте один конкретный пример.' }],
      },
    })),
  });
  await fs.writeFile(dataFile, JSON.stringify(data), 'utf8');
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  child = spawn(process.execPath, [path.join(projectDirectory, 'server.js')], {
    cwd: projectDirectory,
    env: { ...process.env, NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      XAI_ENABLED: 'false', VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false',
      SPEAKING_PRONUNCIATION_ENABLED: 'false', TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const harness = await createActiveSubscriptionPage(browser, {
    baseUrl, username, jwtSecret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' },
  });
  context = harness.context;
  const page = harness.page;
  const pageErrors = [];
  const providerCalls = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.method() === 'POST' && /evaluation|pronunciation-assessment|evaluate-speaking/u.test(request.url())) {
      providerCalls.push(request.url());
    }
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await openLatestEgeResult(page);
  await page.getByRole('heading', { name: '0–20 из 82', exact: true }).waitFor();
  const artifactDirectory = path.join(projectDirectory,
    '.scratch/aisy-speaking-xai-20260920/verification');
  await fs.mkdir(artifactDirectory, { recursive: true });
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const area = page.locator('#ege_mock_area');
    assert.match(await area.innerText(), /Разбор речи готов без балла ЕГЭ/u);
    assert.doesNotMatch(await area.innerText(), /Оценка ещё не готова|Получить разбор записей/u);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('.ege-mock__result-summary').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifactDirectory, `mock-transcript-summary-${width}.png`) });
    const details = page.locator('.ege-mock__result-review details').nth(41);
    await details.locator('summary').click();
    await details.scrollIntoViewIfNeeded();
    assert.match(await details.innerText(), /Тестовый разбор/u);
    assert.match(await details.innerText(), /Произношение, интонация и беглость речи не оценивались/u);
    assert.doesNotMatch(await details.locator('summary').innerText(), /0 из 10|не готова/u);
    await page.screenshot({ path: path.join(artifactDirectory, `mock-transcript-review-${width}.png`) });
    await details.locator('summary').click();
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.reload({ waitUntil: 'networkidle' });
  await openLatestEgeResult(page);
  await page.getByRole('heading', { name: '0–20 из 82', exact: true }).waitFor();
  assert.deepEqual(providerCalls, [], 'a completed feedback-only result never retries a paid check on reload');
  assert.deepEqual(pageErrors, []);
  console.log('EGE transcript result passed: completed feedback, null score, mobile/desktop and reload without provider dispatch.');
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  await stopProcess(child);
  if (temporaryDirectory) {
    const resolved = path.resolve(temporaryDirectory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)
      && path.basename(resolved).startsWith('aisy-ege-transcript-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
}
