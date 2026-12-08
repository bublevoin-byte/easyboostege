import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from './browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
const username = 'asya-assistant-user';
const jwtSecret = 'asya-assistant-e2e-secret-32-characters';

let browser;
let child;
let context;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'asya-assistant-'));
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: { [username]: { created: now, sub_until: now + 86_400_000 } },
    progress: { [username]: {} },
    speaking_accent_profiles: {
      [username]: {
        username, locale: 'en-GB', revision: 1, source: 'manual',
        effective_at: new Date(now).toISOString(), calibration_used: false,
      },
    },
  }), 'utf8');
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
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
      VOICE_TUTOR_ENABLED: 'false',
      ADAPTIVE_LEARNING_ENABLED: 'false',
      SPEAKING_PRONUNCIATION_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);

  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const harness = await createActiveSubscriptionPage(browser, {
    baseUrl, username, jwtSecret,
    contextOptions: {
      viewport: { width: 320, height: 720 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    },
  });
  context = harness.context;
  const page = harness.page;
  const pageErrors = [];
  const paidBoundaryCalls = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('request', (request) => {
    if (/\/api\/v1\/voice-tutor\/|x\.ai|api\.x\.ai/iu.test(request.url())) {
      paidBoundaryCalls.push(`${request.method()} ${request.url()}`);
    }
  });
  page.on('websocket', (socket) => paidBoundaryCalls.push(`WS ${socket.url()}`));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor({ state: 'visible', timeout: 5_000 });
  const privacySheet = page.locator('#privacySheet.open');
  if (await privacySheet.count()) await privacySheet.locator('#privacyClose').press('Enter');

  const launcher = page.getByRole('button', { name: 'Открыть Асю' });
  await launcher.press('Enter');
  const assistant = page.locator('#asya-assistant');
  await assistant.waitFor({ state: 'visible' });
  assert.equal(await assistant.getAttribute('role'), 'dialog');
  await page.waitForFunction(() => document.querySelector('#asya-assistant')?.getAttribute('aria-busy') === 'false');
  assert.equal(await assistant.locator('#asya-state').getAttribute('data-state'), 'off');
  const disclosure = await assistant.innerText();
  assert.match(disclosure, /голос передаётся xAI/u);
  assert.match(disclosure, /не сохраняет исходное аудио/u);
  assert.match(await assistant.locator('#asya-capability').innerText(), /отключён на стороне сервиса/u);
  assert.equal(await assistant.locator('#asya-microphone').isDisabled(), true);
  await assistant.locator('#asya-disclosure').check();
  assert.equal(await assistant.locator('#asya-microphone').isDisabled(), true, 'a local checkbox cannot grant server readiness');
  await assistant.locator('#asya-save-consent').press('Enter');
  await page.waitForFunction(() => document.getElementById('asya-consent').hidden);
  assert.equal(await assistant.locator('#asya-microphone').isDisabled(), true, 'server disabled remains distinct from saved consent');
  assert.deepEqual(paidBoundaryCalls, []);
  const input = assistant.locator('#asya-input');
  await input.fill('Как открыть практику?'); await input.press('Enter');
  assert.match(await assistant.locator('#asya-reply').innerText(), /Сегодня, Практика, ЕГЭ, Прогресс и Профиль/u);
  await input.fill('Помоги с английским'); await input.press('Enter');
  assert.match(await assistant.locator('#asya-reply').innerText(), /подключите разговор выше/u);
  assert.equal(await assistant.locator('#asya-state').getAttribute('data-state'), 'off', 'local help never claims a microphone is listening');
  await assistant.getByRole('button', { name: 'Завершить разговор', exact: true }).press('Enter');
  await assistant.waitFor({ state: 'hidden' });
  await page.evaluate(() => { window.__asyaBridgeStarts = 0; const trigger = document.createElement('button'); trigger.className = 'voiceTutorTrigger'; trigger.addEventListener('click', () => window.__asyaBridgeStarts++); document.getElementById('scr1').append(trigger); });
  await launcher.press('Enter'); await assistant.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.__asyaBridgeStarts), 0, 'general entry never chooses a random checked error');
  await assistant.press('Escape');
  await page.evaluate(() => window.tab('scr16')); await page.locator('#scr16.on').waitFor({ state: 'visible' });
  await launcher.press('Enter'); await assistant.waitFor({ state: 'visible' });
  assert.match(await assistant.locator('#asya-context').innerText(), /не подсказывает ответы/u);
  assert.equal(await assistant.locator('#asya-microphone').isDisabled(), true);
  await input.fill('Какой здесь правильный ответ?'); await input.press('Enter');
  assert.match(await assistant.locator('#asya-reply').innerText(), /не подсказывает ответы/u);
  await page.evaluate(() => window.tab('scr1')); await assistant.waitFor({ state: 'hidden' });
  await launcher.press('Enter'); await assistant.waitFor({ state: 'visible' });
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const contour = await page.evaluate(() => ({
      documentOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      frameOverflow: document.getElementById('frame').scrollWidth > document.getElementById('frame').clientWidth,
      shortControls: [...document.querySelectorAll('#asya-assistant button:not([disabled]), #asya-assistant input:not([type="checkbox"])')]
        .filter((control) => control.offsetParent !== null && control.getBoundingClientRect().height < 44)
        .map((control) => control.id || control.textContent.trim()),
      checkboxTarget: document.getElementById('asya-consent').hidden || document.querySelector('.asya-assistant__consent')?.getBoundingClientRect().height >= 44,
    }));
    assert.deepEqual(contour, {
      documentOverflow: false, frameOverflow: false, shortControls: [], checkboxTarget: true,
    });
  }
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(paidBoundaryCalls, []);
  console.log('Aisy Asya Chromium E2E passed: service preflight, inline consent, strict help refusal, local keyboard help and zero paid calls');
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
