import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';

const projectDirectory = process.env.AISY_CARD18_E2E_SOURCE || fileURLToPath(new URL('..', import.meta.url));
const jwtSecret = randomBytes(32).toString('hex');
const now = Date.now();
const answer = Array.from({ length: 110 }, (_, index) => 'word' + index).join(' ');
const workId = 41;
const writingPath = '/api/v1/ai/writing-attempts/' + workId;
const smallScreen = { width: 320, height: 640 };
const options = { viewport: smallScreen, reducedMotion: 'reduce', serviceWorkers: 'block' };
const timeLimit = { timeout: 5000 };
const captureDirectory = process.env.AISY_CARD18_ACCOUNT_SCREENSHOTS;
let browser, child, temporaryDirectory, baseUrl;

async function screenshot(page, name) {
  if (captureDirectory) await page.screenshot({ path: path.join(captureDirectory, name + '.png') });
}

async function visible(locator) {
  await locator.waitFor({ state: 'visible', ...timeLimit });
}

async function focusIs(locator) {
  await locator.evaluate((element) => {
    if (document.activeElement !== element) throw new Error('Видимый элемент не получил фокус');
  });
}

async function limitBrowserNetwork(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === baseUrl ? route.continue() : route.abort('blockedbyclient');
  });
}

before(async () => {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-card18-data-'));
  const port = await availablePort();
  baseUrl = 'http://127.0.0.1:' + port;
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const privacyConsent = {
    text_processing: true, voice_processing: true,
    policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString(),
  };
  await fs.writeFile(dataFile, JSON.stringify({
    users: {
      learner: { created: now, sub_until: now + 86_400_000, privacy_consent: privacyConsent },
      expired: { created: now, sub_until: now - 86_400_000, privacy_consent: privacyConsent },
    },
    progress: { learner: {}, expired: {} },
    writing_attempts: [{
      id: workId, username: 'learner', task_type: 'writing_37', source_task_ref: 'builtin:writing_37:history',
      assignment: { from: 'Emily', stimulus: 'How are you? Where do you live? What do you enjoy?', questionsTopic: 'her new flat' },
      answer, evaluated_answer: answer, prompt_version: 'writing-v9', provider: 'test', model: 'fixture', status: 'completed',
      created_at: now - 4000, evaluated_at: now - 2000,
      review: {
        words: 110, in_range: true, overall_got: 4, overall_max: 6, verdict: 'Разбор готов', sub: 'Учебный разбор',
        criteria: [
          { name: 'Решение коммуникативной задачи', got: 2, max: 2 },
          { name: 'Организация текста', got: 1, max: 2 },
          { name: 'Языковое оформление', got: 1, max: 2 },
        ],
        errors: [],
      },
    }],
  }));
  const output = [];
  child = spawn(process.execPath, [path.join(projectDirectory, 'server.js')], {
    cwd: projectDirectory,
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, JWT_SECRET: jwtSecret,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
});

after(async () => {
  await browser?.close();
  await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
});

test('Workshop opens profile, skills and works with a focused return to the same room', async (t) => {
  const { context, page, session } = await createActiveSubscriptionPage(browser, {
    baseUrl, username: 'learner', jwtSecret, contextOptions: options,
  });
  t.after(() => context.close());
  page.setDefaultTimeout(8000);
  await limitBrowserNetwork(context);
  assert.equal(session.capabilities?.workshop, true);
  await page.goto(baseUrl);
  const entry = page.getByRole('button', { name: 'Открыть мастерскую' });
  await entry.press('Enter', timeLimit);
  await page.getByRole('button', { name: 'Войти в мастерскую' }).press('Enter', timeLimit);
  const room = page.locator('#aisy-workshop.on [data-panel="room"]');
  await visible(room);
  await screenshot(page, 'workshop-320');
  await page.setViewportSize({ width: 1320, height: 900 });
  await screenshot(page, 'workshop-desktop');
  await page.setViewportSize(smallScreen);
  const back = page.getByRole('button', { name: 'Назад в мастерскую', exact: true });
  const targets = [
    { label: 'Профиль', screen: '#scr11.on' },
    { label: 'Мои работы', screen: '#scr10.on', tab: 'Мои работы' },
    { label: 'Прогресс', screen: '#scr10.on', tab: 'Навыки' },
  ];
  for (const { label, screen, tab } of targets) {
    const control = room.getByRole('button', { name: label, exact: true });
    await control.press('Enter', timeLimit);
    await visible(page.locator(screen));
    if (screen === '#scr11.on') {
      await visible(page.getByText('Не входит в текущий доступ', { exact: true }));
      await page.getByLabel('Тёмная', { exact: true }).check(timeLimit);
      assert.equal(await page.evaluate(() => localStorage.getItem('aisy.theme.preference.v1')), 'dark');
    }
    if (tab) {
      const selected = page.getByRole('tab', { name: tab, selected: true });
      await visible(selected);
    }
    await back.press('Enter', timeLimit);
    await visible(room);
    await page.waitForFunction((name) => document.activeElement?.textContent.trim() === name, label);
  }

  await room.getByRole('button', { name: 'Профиль', exact: true }).press('Enter', timeLimit);
  await visible(page.locator('#scr11.on'));
  await page.getByRole('navigation', { name: 'Основные разделы' })
    .getByRole('button', { name: 'Сегодня', exact: true }).click(timeLimit);
  await entry.click(timeLimit);
  await page.getByRole('button', { name: 'Войти в мастерскую' }).press('Enter', timeLimit);
  await visible(room);

  await room.getByRole('button', { name: 'Мои работы', exact: true }).press('Enter', timeLimit);
  const progressWork = page.locator('#progress_work_list [data-writing-attempt="' + workId + '"]');
  const progressRead = page.waitForResponse((response) => new URL(response.url()).pathname === writingPath, timeLimit);
  await progressWork.press('Enter', timeLimit);
  assert.equal((await progressRead).status(), 200);
  await visible(page.locator('#scr12.on #rv_result'));
  await screenshot(page, 'work-from-progress-320');

  await beginWriting();
  const recent = page.locator('#scr8.on [data-writing-attempt="' + workId + '"]');
  const historyRead = page.waitForResponse((response) => new URL(response.url()).pathname === writingPath, timeLimit);
  await recent.press('Enter', timeLimit);
  assert.equal((await historyRead).status(), 200);
  await visible(page.locator('#scr12.on #rv_result'));

  async function beginWriting() {
    await page.getByRole('button', { name: 'Назад в раздел Прогресс', exact: true }).press('Enter', timeLimit);
    await visible(page.locator('#scr10.on'));
    await openPracticeSkill(page, 'writing');
    await visible(page.locator('#scr8.on'));
  }
});

test('Inactive learner can decline voice, export or delete own data and sign out in the browser', async (t) => {
  const context = await browser.newContext({ ...options, acceptDownloads: true });
  t.after(() => context.close());
  await limitBrowserNetwork(context);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await context.addInitScript(() => localStorage.setItem('aisy.onboarding.completion', JSON.stringify({
    version: 1, completedAt: '2026-08-26T00:00:00.000Z',
  })));
  const username = 'expired';
  const signIn = async () => {
    await context.addCookies([{
      name: 'eb_token', value: jwt.sign({ u: username }, jwtSecret, { expiresIn: '1h' }),
      url: baseUrl, httpOnly: true, sameSite: 'Lax',
    }]);
    await page.goto(baseUrl);
  };
  await signIn();
  const gate = page.locator('#access_gate[data-state="inactive"]');
  await visible(gate);
  await focusIs(gate.getByRole('button', { name: 'Повторить проверку' }));
  assert.equal(await page.locator('#scr1.on').count(), 0);
  const signOut = gate.getByRole('button', { name: 'Выйти и сменить аккаунт' });
  await visible(signOut);
  const privacy = gate.getByRole('button', { name: 'Настройки приватности и данных' });
  await privacy.press('Enter', timeLimit);
  const voice = page.getByRole('checkbox', { name: /^Обработка голоса/u });
  await visible(voice);
  assert.equal(await voice.isChecked(), true);
  await voice.press('Space', timeLimit);
  assert.equal(await voice.isChecked(), false);
  const consent = page.waitForResponse((response) => response.request().method() === 'PUT'
    && new URL(response.url()).pathname === '/api/v1/privacy/consent', timeLimit);
  await page.getByRole('button', { name: 'Сохранить выбор' }).press('Enter', timeLimit);
  const saved = await consent;
  assert.equal(saved.status(), 200);
  assert.equal((await saved.json()).voice_processing, false);
  await page.waitForFunction(() => document.activeElement?.id === 'access_gate_privacy');
  await screenshot(page, 'expired-320');

  const exportControl = gate.getByRole('button', { name: 'Скачать мои данные', exact: true });
  await exportControl.press('Enter', timeLimit);
  const dialog = page.locator('#profile_action_dialog[open]');
  await visible(dialog.getByRole('heading', { name: 'Скачать мои данные?' }));
  const downloadPromise = page.waitForEvent('download', timeLimit);
  await dialog.getByRole('button', { name: 'Скачать', exact: true }).press('Enter', timeLimit);
  const download = await downloadPromise;
  const exported = JSON.parse(await fs.readFile(await download.path(), 'utf8'));
  assert.equal(exported.account.username, username);
  assert.equal(exported.writing_attempts?.length ?? 0, 0,
    'an inactive account export cannot include the other learner’s work');

  await signOut.press('Enter', timeLimit);
  await visible(page.locator('#scr5.on'));
  await page.waitForFunction(() => !document.getElementById('access_gate'));
  assert.equal((await context.request.get(baseUrl + '/api/v1/me')).status(), 401);
  await signIn();
  const deleteControl = gate.getByRole('button', { name: 'Удалить аккаунт', exact: true });
  await deleteControl.press('Enter', timeLimit);
  await visible(dialog.getByRole('heading', { name: 'Удалить аккаунт?' }));
  const phrase = dialog.getByRole('textbox');
  await phrase.fill('DELETE');
  const deletionPromise = page.waitForResponse((response) => response.request().method() === 'DELETE'
    && new URL(response.url()).pathname === '/api/v1/account', timeLimit);
  await dialog.getByRole('button', { name: 'Удалить', exact: true }).press('Enter', timeLimit);
  assert.equal((await deletionPromise).status(), 200);
  await page.waitForFunction(() => !document.getElementById('access_gate'));
  assert.equal((await context.request.get(baseUrl + '/api/v1/me')).status(), 401);

  const other = await createActiveSubscriptionPage(browser, { baseUrl, username: 'learner', jwtSecret, contextOptions: options });
  try {
    assert.equal((await other.context.request.get(baseUrl + writingPath, {
      headers: { 'X-EasyBoost-Expected-Owner': 'learner' },
    })).status(), 200);
  } finally { await other.context.close(); }
});
