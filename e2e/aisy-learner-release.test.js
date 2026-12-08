import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openEgeHub, stopProcess, waitForReady,
} from './browser-server-harness.js';
import {
  createReleaseServerEnvironment, prepareReleaseBrowserBoundary,
} from './aisy-learner-release-safety.js';
import { getEgeMockForm } from '../ege-mock/catalog.js';
import { createFileRepository } from '../storage/file-repository.js';
import { completeEgeMockOralStageLedger } from '../test/support/ege-mock-attempt-contract.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
const username = 'aisy-learner-release-user';
const displayName = 'Мария Тестова';
const jwtSecret = 'aisy-learner-release-e2e-secret-32-characters';
const mutation = (body) => ({
  ...body,
  idempotencyKey: crypto.randomUUID(),
  requestHash: crypto.randomBytes(32).toString('hex'),
});

function scoreLabel(score) {
  const total = score.primaryTotal == null
    ? `${score.range.minimum}–${score.range.maximum}`
    : String(score.primaryTotal);
  return `${total} из ${score.maximum}`;
}

async function browserGet(page, requestPath) {
  return page.evaluate(async (pathName) => {
    const marker = window.EasyBoostStore.readCurrentOwner();
    const response = await fetch(pathName, {
      credentials: 'same-origin',
      headers: { 'X-EasyBoost-Expected-Owner': marker.owner },
    });
    return { status: response.status, body: await response.json() };
  }, requestPath);
}

async function startReleaseServer({ baseUrl, dataFile, port }) {
  const output = [];
  const server = spawn(process.execPath, [serverPath], {
    cwd: projectDirectory,
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test',
      PORT: String(port),
      APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file',
      DATA_FILE: dataFile,
      JWT_SECRET: jwtSecret,
      ADAPTIVE_LEARNING_ENABLED: 'true',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => output.push(chunk.toString()));
  server.stderr.on('data', (chunk) => output.push(chunk.toString()));
  try {
    await waitForReady(baseUrl, server, output);
  } catch (error) {
    await stopProcess(server).catch(() => {});
    throw error;
  }
  return server;
}

const destinations = [
  { name: 'Сегодня', screen: '#scr1.on', ready: '#today-content:not([hidden])' },
  { name: 'Практика', screen: '#aisy-practice.on', ready: '#practice-skills .practice-row' },
  { name: 'ЕГЭ', screen: '#aisy-ege.on', ready: '#ege-hub-sections > li > button' },
  { name: 'Прогресс', screen: '#scr10.on', ready: '#progress_guidance[aria-busy="false"]' },
  { name: 'Профиль', screen: '#scr11.on', ready: '[data-profile-group="account-data"]' },
];

async function openDestination(page, destination) {
  if (destination.screen === '#aisy-ege.on') await openEgeHub(page);
  else if (destination.screen === '#scr11.on') await page.locator('#aisy-shell-profile').press('Enter');
  else await page.getByRole('navigation', { name: 'Основные разделы' })
    .getByRole('button', { name: destination.name, exact: true }).press('Enter');
  await page.locator(destination.screen).waitFor({ state: 'visible', timeout: 10_000 });
  await page.locator(`${destination.screen} ${destination.ready}`).first()
    .waitFor({ state: 'visible', timeout: 10_000 });
}

async function assertTopLevelAccessibility(page, destination, viewport) {
  await page.setViewportSize(viewport);
  await openDestination(page, destination);
  const state = await page.evaluate((screenSelector) => {
    const active = document.querySelector(screenSelector);
    const main = active.matches('main[aria-labelledby],[role="main"][aria-labelledby]')
      ? active
      : active.querySelector('main[aria-labelledby],[role="main"][aria-labelledby]');
    const heading = main?.querySelector('h1');
    const frame = document.getElementById('frame').getBoundingClientRect();
    const controls = [
      ...active.querySelectorAll('button,input,select,textarea,a[href]'),
      ...document.querySelectorAll('#aisy-shell-header button,#aisy-shell-nav button,#asya-launcher'),
    ].filter((control) => control.getClientRects().length && !control.disabled).map((control) => {
      const touchTarget = control.matches('input[type="radio"],input[type="checkbox"]')
        ? control.closest('label') || control
        : control;
      const rectangle = touchTarget.getBoundingClientRect();
      return {
        label: control.getAttribute('aria-label') || control.textContent?.trim() || control.id,
        width: rectangle.width,
        height: rectangle.height,
      };
    });
    return {
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      frameWidth: frame.width,
      frameLeft: frame.left,
      frameRight: frame.right,
      mainLabel: main?.getAttribute('aria-labelledby') || '',
      headingId: heading?.id || '',
      headingText: heading?.textContent?.trim() || '',
      currentNavigation: document.querySelectorAll('#aisy-shell-nav [aria-current="page"]').length,
      liveStates: active.querySelectorAll('[role="status"][aria-live]').length,
      undersized: controls.filter((control) => control.width < 44 || control.height < 44),
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
  }, destination.screen);
  assert.ok(state.documentWidth <= state.viewportWidth,
    `${destination.name} has horizontal overflow at ${viewport.width}px`);
  assert.ok(state.frameLeft >= -0.5 && state.frameRight <= state.viewportWidth + 0.5);
  assert.ok(Math.abs(state.frameWidth - Math.min(state.viewportWidth, 1280)) <= 1,
    `${destination.name} must use the viewport up to 1280px`);
  assert.ok(Math.abs(state.frameLeft - ((state.viewportWidth - state.frameWidth) / 2)) <= 1,
    `${destination.name} learner canvas must remain centered`);
  assert.equal(state.mainLabel, state.headingId, `${destination.name} main must reference its h1`);
  assert.ok(state.headingText, `${destination.name} must expose a named h1`);
  assert.equal(state.currentNavigation, destination.screen === '#scr11.on' ? 0 : 1,
    'Profile is outside the bottom navigation; the other root hubs select one bottom destination');
  assert.ok(state.liveStates >= 1, `${destination.name} must expose an assistive live state`);
  assert.deepEqual(state.undersized, [], `${destination.name} has a control below 44px`);
  assert.equal(state.reducedMotion, true);
}

let browser;
let child;
let context;
let crossTab;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-learner-release-'));
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: {
      [username]: {
        created: now,
        sub_until: now + 7 * 86_400_000,
        display_name: displayName,
        privacy_consent: {
          text_processing: true,
          voice_processing: true,
          policy_version: '2026-08-26-vk-id-v1',
          updated_at: new Date(now).toISOString(),
        },
      },
    },
    progress: { [username]: {} },
  }), 'utf8');

  let started;
  let expectedScore;

  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  child = await startReleaseServer({ baseUrl, dataFile, port });

  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const harness = await createActiveSubscriptionPage(browser, {
    baseUrl,
    username,
    jwtSecret,
    contextOptions: { viewport: { width: 320, height: 720 }, reducedMotion: 'reduce' },
  });
  context = harness.context;
  const page = harness.page;
  const {
    browserFailures, networkGuard, observedApiRoutes, paidBoundaryCalls,
  } = await prepareReleaseBrowserBoundary(context, {
    applicationOrigin: baseUrl,
    allowedHttpResponses: [
      { method: 'GET', path: '/api/v1/adaptive-learning/sessions/current', status: 404 },
    ],
  });

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#today-title').innerText(), `Здравствуйте, ${displayName}`);
  assert.doesNotMatch(await page.locator('#scr1').innerText(), new RegExp(username, 'u'));
  assert.equal(await page.locator('#today-primary').innerText(), 'Пройти диагностику');
  assert.match(await page.locator('#today-recommendation-reason').innerText(), /профиль предварительный/iu);
  const examGoal = page.getByRole('region', { name: 'Учебный ритм' })
    .getByText('Цель · ЕГЭ по английскому', { exact: true });
  assert.equal(await examGoal.isVisible(), true);
  assert.equal(await page.locator('#scr1 .clayCard').count(), 0);
  const cleanFirstStartOverview = await browserGet(page, '/api/v1/adaptive-learning/overview');
  assert.equal(cleanFirstStartOverview.status, 200);
  assert.equal(Boolean(cleanFirstStartOverview.body.egeMock.baselineAttemptId), false,
    'first-start must be clean before the release test creates any EGE evidence');
  assert.deepEqual(await page.locator('#aisy-shell-nav button').allTextContents(), [
    'Сегодня', 'Практика', 'Прогресс',
  ]);

  const recommendation = page.getByRole('region', { name: 'Ваш следующий шаг' });
  const diagnostic = page.locator('#today-diagnostic[data-state="recommended"]');
  await diagnostic.waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await diagnostic.locator('button:visible').count(), 1,
    'the first diagnostic has one secondary deferral, while Today retains the one primary route CTA');
  assert.match(await page.locator('#today-diagnostic-copy').innerText(), /короткая диагностика.*можно отложить/isu);
  await page.locator('#today-diagnostic-defer').click();
  assert.equal(await page.locator('#today-primary').innerText(), 'Начать практику');
  assert.equal(await page.locator('#today-diagnostic-return').isVisible(), true);
  assert.equal(await page.locator('#today-diagnostic-title').innerText(), 'План пока предварительный');
  assert.equal(await examGoal.isVisible(), true);

  const firstPreferenceSaved = page.waitForResponse((response) => (
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/v1/progress/modules'
  ));
  await recommendation.getByRole('radio', { name: '30 минут' }).press('Space');
  assert.equal((await firstPreferenceSaved).status(), 200);

  crossTab = await context.newPage();
  await crossTab.goto(baseUrl, { waitUntil: 'networkidle' });
  await crossTab.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await crossTab.getByRole('region', { name: 'Ваш следующий шаг' })
      .getByRole('radio', { name: '30 минут' }).getAttribute('aria-checked'),
    'true',
  );
  const secondPreferenceSaved = crossTab.waitForResponse((response) => (
    response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/v1/progress/modules'
  ));
  await crossTab.getByRole('region', { name: 'Ваш следующий шаг' })
    .getByRole('radio', { name: '40 минут' }).press('Space');
  assert.equal((await secondPreferenceSaved).status(), 200);
  await crossTab.close();
  crossTab = null;

  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(
    await page.getByRole('region', { name: 'Ваш следующий шаг' })
      .getByRole('radio', { name: '40 минут' }).getAttribute('aria-checked'),
    'true',
    'a second tab must persist the exact owner-bound preference',
  );
  assert.equal(await page.locator('#today-primary').count(), 1);

  await openDestination(page, destinations[1]);
  assert.deepEqual(await page.locator('#practice-skills h2').allTextContents(), [
    'Слова', 'Грамматика', 'Чтение', 'Аудирование', 'Письмо', 'Говорение',
  ]);
  await page.locator('.practice-row[data-skill="vocabulary"] button').press('Enter');
  await page.locator('#scr2.on').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('scr2')?.contains(document.activeElement), null, {
    timeout: 5_000,
  });
  const practiceBack = page.getByRole('button', { name: 'Назад в раздел Практика', exact: true });
  await practiceBack.focus();
  assert.equal(await practiceBack.evaluate((button) => button === document.activeElement), true,
    'the deep-screen back action must be keyboard focused before activation');
  await page.keyboard.press('Enter');
  await page.locator('#aisy-practice.on').waitFor({ state: 'visible' });

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  if (!await page.evaluate(() => Boolean(navigator.serviceWorker.controller))) {
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15_000 });
  networkGuard.setOffline(true);
  await context.setOffline(true);
  await openDestination(page, destinations[1]);
  await page.locator('#practice-network-state:not([hidden])').waitFor({ state: 'visible' });
  assert.match(await page.locator('#practice-network-state').innerText(), /нет сети/u);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#access_gate[data-state="network-unknown"]').waitFor({ state: 'visible', timeout: 10_000 });
  assert.equal(await page.locator('#scr1.on').count(), 0,
    'offline reload must not present stale subscription authority as current access');
  assert.match(await page.locator('#access_gate_copy').innerText(), /нет связи с сервером|Проверьте сеть/u);
  await context.setOffline(false);
  networkGuard.setOffline(false);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });

  await stopProcess(child);
  child = null;
  const repository = createFileRepository(dataFile);
  const form = getEgeMockForm('ege-en-2026-form-1', 1);
  started = await repository.startEgeMockAttempt(username, mutation({
    formId: form.id,
    formRevision: form.revision,
    catalogFingerprint: form.fingerprint,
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
  const seededResult = await repository.getEgeMockResult(username, started.attempt.id);
  assert.equal(seededResult.available, true);
  expectedScore = scoreLabel(seededResult.result.canonical.score);
  child = await startReleaseServer({ baseUrl, dataFile, port });
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on #today-content:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });

  await openDestination(page, destinations[2]);
  assert.equal(await page.locator('#ege-hub-sections > li').count(), 5);
  assert.equal(await page.locator('#scr16.on').count(), 0);
  const resultResponse = await browserGet(
    page,
    `/api/v1/ege-mocks/attempts/${started.attempt.id}/result`,
  );
  assert.equal(resultResponse.status, 200);
  assert.equal(resultResponse.body.available, true);
  assert.equal(scoreLabel(resultResponse.body.result.canonical.score), expectedScore);
  await page.getByRole('button', { name: /^Открыть результат:/u }).first().press('Enter');
  await page.getByRole('heading', { name: expectedScore, exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await page.locator('.ege-mock__result-review details').count(), 42);
  assert.equal(await page.locator('#ege_mock_result_title').evaluate((node) => node === document.activeElement), true);
  await page.getByRole('button', { name: 'Назад в раздел ЕГЭ', exact: true }).press('Enter');
  await page.locator('#aisy-ege.on').waitFor({ state: 'visible' });

  await openDestination(page, destinations[3]);
  await page.locator('#ege_mock_dashboard:not([hidden])').waitFor({ state: 'visible', timeout: 10_000 });
  const overview = await browserGet(page, '/api/v1/adaptive-learning/overview');
  assert.equal(overview.status, 200);
  assert.ok(overview.body.egeMock.baselineAttemptId === started.attempt.id,
    'Progress must reference the exact seeded EGE attempt');
  const baselineScore = overview.body.egeMock.baseline.primaryTotal == null
    ? `${overview.body.egeMock.baseline.range.minimum}–${overview.body.egeMock.baseline.range.maximum}`
    : String(overview.body.egeMock.baseline.primaryTotal);
  assert.equal(`${baselineScore} из ${overview.body.egeMock.baseline.maximum}`, expectedScore);
  assert.match(await page.locator('#ege_mock_dashboard_summary').innerText(),
    new RegExp(`Исходная диагностика: ${expectedScore.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'));
  assert.match(await page.locator('#progress_guidance').innerText(),
    /Изменение результата.*Что требует внимания.*Следующий шаг/isu);

  await openDestination(page, destinations[4]);
  assert.equal(await page.locator('#scr11 [data-profile-group]').count(), 5);
  assert.match(await page.locator('#scr11').innerText(),
    /Ученик.*Предпочтения.*Доступ.*Ася и приватность.*Аккаунт и данные/isu);
  assert.equal(await page.locator('#pf_plan_name').innerText(), 'Активный доступ');
  assert.doesNotMatch(await page.locator('#scr11').innerText(), /Free|demo|Premium|Base|родител|преподавател|учител/iu);
  const launcher = page.getByRole('button', { name: 'Открыть Асю' });
  await launcher.press('Enter');
  const assistant = page.locator('#asya-assistant');
  await assistant.waitFor({ state: 'visible' });
  assert.match(await assistant.innerText(), /Микрофон выключается.*закрытии панели.*уходе из приложения/isu);
  await page.locator('#asya-assistant[aria-busy="false"]').waitFor();
  assert.equal(await assistant.locator('#asya-microphone').isDisabled(), true,
    'this no-provider learner gate must disclose unavailable voice instead of simulating a conversation');
  await assistant.locator('#asya-input').fill('Ася, как открыть практику?');
  await assistant.locator('#asya-input').press('Enter');
  assert.match(await assistant.locator('#asya-reply').innerText(), /практик/iu);
  assert.match(await assistant.locator('#asya-state').innerText(), /Микрофон выключен/iu);
  assert.equal(await assistant.getAttribute('data-conversation-active'), 'false',
    'local navigation help must never pretend that the microphone or provider is active');
  await assistant.locator('#asya-input').fill('Как вернуться?');
  await assistant.locator('#asya-input').press('Enter');
  assert.match(await assistant.locator('#asya-reply').innerText(), /кнопка возврата/u);
  await assistant.getByRole('button', { name: 'Завершить разговор', exact: true }).press('Enter');
  await assistant.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'asya-launcher');
  assert.deepEqual(paidBoundaryCalls, []);

  const viewportMatrix = [{ width: 320, height: 720 }, { width: 1440, height: 900 }];
  for (const viewport of viewportMatrix) {
    for (const destination of destinations) {
      await assertTopLevelAccessibility(page, destination, viewport);
    }
  }

  assert.ok([...observedApiRoutes].some((route) => (
    route === '/api/v1/ege-mocks/attempts/:id/result'
  )), 'the exact EGE result must cross the browser/API seam');
  assert.ok(observedApiRoutes.has('/api/v1/adaptive-learning/overview'),
    'Progress must cross the browser/API seam');
  assert.deepEqual(browserFailures, []);
  assert.deepEqual(networkGuard.failures, []);
  assert.deepEqual(paidBoundaryCalls, []);
  console.log('Aisy learner release Chromium E2E passed: Today → Practice → EGE result → Progress → Profile/Asya, cross-tab, offline reload and 320/1440 a11y');
} finally {
  if (crossTab) await crossTab.close().catch(() => {});
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (child) await stopProcess(child).catch(() => {});
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {});
}
