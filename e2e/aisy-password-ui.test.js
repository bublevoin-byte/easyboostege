import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { chromium } from 'playwright';
import { chromeExecutable } from './browser-server-harness.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const owner = 'learner_password_ui_fixture';
const login = 'fixture_aisy';
const password = randomBytes(18).toString('base64url');
const fixture = { authenticated: true, username: owner, displayName: 'Ученик', active: true };
const ownerHeaders = { 'x-easyboost-response-owner': owner };
const app = express();
app.use(express.static(path.join(project, 'public')));
app.use('/shared', express.static(path.join(project, 'shared')));
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 730 }, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    localStorage.setItem('aisy.onboarding.completion', JSON.stringify({ version: 1, completedAt: new Date().toISOString() }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  let signedIn = false;
  let linked = false;
  let isVkEnabled = false;
  let isAisyEnabled = true;
  let registrations = 0;
  let loginAttempts = 0;
  let links = 0;
  let meRequests = 0;
  const vkStartSeen = Promise.withResolvers();
  const vkStartReply = Promise.withResolvers();
  const stalledLinkSeen = Promise.withResolvers();
  const stalledLinkReply = Promise.withResolvers();
  const stalledLoginSeen = Promise.withResolvers();
  const stalledLoginReply = Promise.withResolvers();
  let stallNextLink = false;
  let stallNextLogin = false;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/v1/auth/providers') {
      return route.fulfill({ json: { vk: { enabled: isVkEnabled }, ...(isAisyEnabled ? { aisy: { enabled: true } } : {}) } });
    }
    if (pathname === '/api/v1/auth/vk/start') {
      vkStartSeen.resolve();
      await vkStartReply.promise;
      return route.fulfill({ status: 503, json: { error: { code: 'VK_ID_START_FAILED' } } });
    }
    if (pathname === '/api/v1/me') {
      meRequests += 1;
      return signedIn ? route.fulfill({ json: fixture, headers: ownerHeaders }) : route.fulfill({ status: 401, json: {} });
    }
    if (pathname === '/api/v1/auth/aisy/register' || pathname === '/api/v1/auth/aisy/login') {
      const input = request.postDataJSON();
      assert.equal(input.login === login && input.password === password && Object.keys(input).length === 2, true);
      if (pathname.endsWith('/register')) {
        registrations += 1;
      } else {
        if (stallNextLogin) {
          stallNextLogin = false;
          stalledLoginSeen.resolve();
          await stalledLoginReply.promise;
          return route.fulfill({ json: { authenticated: true } }).catch(() => undefined);
        }
        loginAttempts += 1;
        if (loginAttempts === 1) return route.fulfill({ status: 401, json: { error: { code: 'AISY_INVALID_CREDENTIALS' } } });
      }
      signedIn = true;
      return route.fulfill({ status: pathname.endsWith('/register') ? 201 : 200, json: { authenticated: true } });
    }
    if (pathname === '/api/v1/auth/aisy/link') {
      assert.equal(request.headers()['x-easyboost-expected-owner'], owner);
      if (request.method() === 'GET') return route.fulfill({ headers: ownerHeaders, json: { enabled: true, linked } });
      const input = request.postDataJSON();
      assert.equal(input.login === login && input.password === password && Object.keys(input).length === 2, true);
      if (stallNextLink) {
        stallNextLink = false;
        stalledLinkSeen.resolve();
        await stalledLinkReply.promise;
        return route.fulfill({ status: 201, headers: ownerHeaders, json: { linked: true } }).catch(() => undefined);
      }
      links += 1;
      if (links === 1) return route.fulfill({ status: 403, json: { error: { code: 'AISY_RECENT_LOGIN_REQUIRED' } } });
      if (links === 2) return route.fulfill({ status: 409, json: { error: { code: 'AISY_LOGIN_UNAVAILABLE' } } });
      linked = true;
      return route.fulfill({ status: 201, headers: ownerHeaders, json: { linked: true } });
    }
    return route.fulfill({ json: {}, headers: ownerHeaders });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}/`;
  const entry = page.getByRole('button', { name: 'Войти с логином Aisy', exact: true });
  const vk = page.locator('[data-first-launch-login]');
  const dialog = page.locator('#aisy_password_dialog');
  const userField = dialog.getByLabel('Логин', { exact: true });
  const passwordField = dialog.getByLabel('Пароль', { exact: true });
  const repeat = dialog.getByLabel('Повторите пароль', { exact: true });
  const notice = dialog.locator('#aisy_password_status');
  await page.goto(baseUrl);
  await entry.waitFor({ timeout: 8_000 });
  assert.equal(await vk.isEnabled(), false);
  await entry.press('Enter');
  await dialog.getByRole('button', { name: 'Создать аккаунт Aisy', exact: true }).click();
  await userField.fill(login);
  await passwordField.fill(password);
  await repeat.fill(password + 'x');
  await dialog.getByRole('button', { name: 'Зарегистрироваться', exact: true }).click();
  assert.match(await notice.textContent(), /Пароли не совпадают/u, `client errors: ${browserErrors.join(', ')}`);
  assert.equal(registrations, 0);
  await passwordField.fill(password);
  await repeat.fill(password);
  const evidence = process.env.AISY_PASSWORD_UI_EVIDENCE;
  if (evidence) {
    await fs.mkdir(evidence, { recursive: true });
    await screenshotWithoutCredentials(page, dialog, evidence, 'register-390.png');
  }
  await dialog.getByRole('button', { name: 'Зарегистрироваться', exact: true }).press('Enter');
  await page.locator('#scr1.on').waitFor({ state: 'visible' });
  assert.equal(registrations, 1);
  assert.equal(meRequests, 2, 'successful web registration checks the new session once');
  assert.equal(await passwordField.inputValue() === '', true);

  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  const linkEntry = page.getByRole('button', { name: 'Привязать логин Aisy', exact: true });
  await linkEntry.click();
  stallNextLink = true;
  await userField.fill(login);
  await passwordField.fill(password);
  await repeat.fill(password);
  await dialog.getByRole('button', { name: 'Привязать', exact: true }).click();
  await stalledLinkSeen.promise;
  assert.equal(await passwordField.inputValue() === '', true, 'waiting for link clears the captured password');
  assert.equal(await repeat.inputValue() === '', true, 'waiting for link clears the confirmation');
  await notice.filter({ hasText: 'Сервер долго не отвечает' }).waitFor();
  stalledLinkReply.resolve();
  assert.equal(await dialog.getByRole('button', { name: 'Привязать', exact: true }).isEnabled(), true);
  for (const message of [/Войдите снова/u, /Логин уже занят/u, /Логин Aisy привязан/u]) {
    await userField.fill(login);
    await passwordField.fill(password);
    await repeat.fill(password);
    await dialog.getByRole('button', { name: 'Привязать', exact: true }).click();
    await notice.filter({ hasText: message }).waitFor();
    assert.equal(await passwordField.inputValue() === '', true);
    assert.equal(await repeat.inputValue() === '', true);
  }
  await dialog.getByRole('button', { name: 'Готово', exact: true }).click();
  await page.getByText('Вход по логину Aisy подключён', { exact: true }).waitFor();
  assert.equal(links, 3);

  signedIn = false;
  isVkEnabled = true;
  await page.reload();
  await vk.click();
  await vkStartSeen.promise;
  assert.equal(await entry.isEnabled(), false, 'a pending VK start owns the sole client login intent');
  vkStartReply.resolve();
  await page.waitForFunction(() => document.querySelector('[data-first-launch-password]')?.disabled === false);
  const beforeStalledLogin = meRequests;
  await entry.press('Enter');
  stallNextLogin = true;
  await userField.fill(login);
  await passwordField.fill(password);
  await dialog.getByRole('button', { name: 'Войти', exact: true }).click();
  await stalledLoginSeen.promise;
  assert.equal(await passwordField.inputValue() === '', true, 'waiting for sign-in clears the captured password');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  stalledLoginReply.resolve();
  assert.equal(meRequests, beforeStalledLogin, 'a cancelled request cannot trigger a late access refresh');
  await entry.press('Enter');
  await userField.fill(login);
  await passwordField.fill(password);
  await dialog.getByRole('button', { name: 'Войти', exact: true }).click();
  await notice.filter({ hasText: 'Проверьте логин и пароль' }).waitFor();
  assert.equal(await passwordField.inputValue() === '', true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await entry.evaluate((element) => element === document.activeElement), true);
  assert.equal(await vk.isEnabled(), true);
  await entry.click();
  await userField.fill(login);
  await passwordField.fill(password);
  await dialog.getByRole('button', { name: 'Войти', exact: true }).click();
  await page.locator('#scr1.on').waitFor({ state: 'visible' });
  assert.equal(loginAttempts, 2);

  signedIn = false;
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.reload();
  await entry.click();
  if (evidence) await page.screenshot({ path: path.join(evidence, 'login-1000.png') });
  await page.keyboard.press('Escape');

  isAisyEnabled = false;
  await page.reload();
  await page.waitForFunction(() => document.querySelector('[data-first-launch-login]')?.disabled === false);
  assert.equal(await entry.isVisible(), false);
  assert.equal(await vk.isEnabled(), true);
  await context.close();
  console.log('PASS: password registration, link recency and collision, login, focus, delayed VK start and stalled requests');
} finally {
  if (browser) await browser.close();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function screenshotWithoutCredentials(page, dialog, directory, name) {
  const fields = dialog.locator('input');
  for (const field of await fields.all()) await field.evaluate((input) => { input.value = ''; });
  await page.screenshot({ path: path.join(directory, name) });
  await dialog.getByLabel('Логин', { exact: true }).fill(login);
  await dialog.getByLabel('Пароль', { exact: true }).fill(password);
  await dialog.getByLabel('Повторите пароль', { exact: true }).fill(password);
}
