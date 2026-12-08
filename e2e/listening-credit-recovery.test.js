import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const project = path.resolve(process.env.LISTENING_PROJECT || fileURLToPath(new URL('../', import.meta.url)));
const candidateDist = path.resolve(project, 'dist/public');
const legacyDist = process.env.LISTENING_R1_DIST && path.resolve(process.env.LISTENING_R1_DIST);
const requested = process.argv.slice(2);
const examStages = [['M', 6], ['T', 7], ['I', 7]];
const otherProgress = { read: { texts: 3, ok: 5, tot: 6 }, prog: { read: 83, words: 47 } };
const owners = ['restart-a', 'restart-b', 'owner-switch', 'network', 'short-online', 'short-offline',
  'exam-online', 'exam-offline', 'legacy-result', 'legacy-result-before-progress', 'legacy-question'];
const jwtSecret = randomBytes(32).toString('hex');
const port = await availablePort();
const origin = `http://127.0.0.1:${port}`;

const screen = (page) => page.locator('#scr4.on');
const button = (page, name) => screen(page).getByRole('button', { name, exact: true });
const interviewAnswer = (page, index, option = 0) => screen(page).locator(`#liq_row_${index} button`).nth(option);
const examAnswer = (page, stage, index, option) => screen(page).locator(`[data-exam-field="sel${stage}-${index}-${option}"]`);
const transcript = (page) => screen(page).locator('.listening-transcript').first();
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const ownerHeaders = (owner) => ({ 'X-EasyBoost-Expected-Owner': owner });
const note = (event, details) => console.log(JSON.stringify({ event, ...details }));

async function until(read, accepts, label) {
  const deadline = Date.now() + 8_000;
  do {
    const observed = await read();
    if (accepts(observed)) return observed;
    if (Date.now() >= deadline) assert.fail(`${label}: ${JSON.stringify(observed)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (true);
}

async function readJson(context, endpoint, owner) {
  const response = await context.request.get(`${origin}/api/v1/${endpoint}`, { headers: ownerHeaders(owner) });
  assert.equal(response.status(), 200, endpoint);
  return response.json();
}

async function writeOtherProgress(context, owner) {
  const response = await context.request.post(`${origin}/api/v1/progress/modules`, {
    headers: { Origin: origin }, data: { owner, modules: otherProgress },
  });
  assert.equal(response.status(), 200);
}

function assertOtherProgress(progress) {
  assert.deepEqual(progress.read, otherProgress.read);
  for (const [field, value] of Object.entries(otherProgress.prog)) assert.equal(progress.prog[field], value);
}

async function attempts(context, owner) {
  return (await readJson(context, 'account/export', owner)).module_attempts
    ?.filter((row) => row.module === 'listening').map(({ id, username, metadata }) => ({
      id, username, rewardSessionId: metadata?.rewardSessionId,
    })) ?? [];
}

async function setSession(context, username) {
  await context.addCookies([{
    name: 'eb_token', url: origin, httpOnly: true, sameSite: 'Lax',
    value: jwt.sign({ u: username }, jwtSecret, { expiresIn: '1h' }),
  }]);
  assert.equal((await readJson(context, 'me', username)).username, username);
}

async function goHome(page, owner) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction((owner) => window.currentUser === owner && window.__sub?.active === true, owner);
}

async function openListening(page) {
  await page.locator('#aisy-shell-nav [data-destination=practice]').tap();
  await page.locator('#aisy-practice.on .practice-row[data-skill=listening] button').tap();
  await visible(screen(page));
}

async function logout(page) {
  await page.locator('#aisy-shell-profile').tap();
  await page.locator('#scr11.on #profile_logout').tap();
  const confirm = page.locator('#profile_action_dialog[open]').getByRole('button', { name: 'Выйти', exact: true });
  await Promise.all([page.waitForEvent('load'), confirm.tap()]);
  await visible(page.locator('#scr5.on'));
}

async function pick(answer) {
  await answer.press('Enter');
  await until(() => answer.getAttribute('aria-checked'), (value) => value === 'true', 'answer persisted');
}

async function fillInterview(page) {
  await screen(page).locator('button[onclick="lIq()"]').press('Enter');
  for (let index = 0; index < 7; index += 1) await pick(interviewAnswer(page, index));
}

async function fillExam(page) {
  await button(page, 'Полный раздел 1–9').press('Enter');
  await button(page, 'Начать полный раздел').press('Enter');
  for (const [stage, count] of examStages) {
    for (let index = 0; index < count; index += 1) {
      await pick(examAnswer(page, stage, index, stage === 'M' ? index : 0));
    }
    if (stage !== 'I') await button(page, `Дальше: этап ${stage === 'M' ? 2 : 3}`).press('Enter');
  }
}

function state(page) {
  return page.evaluate(() => {
    const runner = window.S?.listeningRunner;
    const workflow = runner?.owner && window.EasyBoostStore?.readListeningWorkflow?.(runner.owner);
    return {
      id: runner?.evidence?.gist?.id ?? runner?.evidence?.id,
      phase: runner?.phase, count: window.S?.lis?.done ?? 0, accuracy: window.S?.prog?.listen,
      stats: window.S?.lis, answers: runner?.answers, pending: workflow?.pending?.length ?? 0,
      shared: window.EasyBoostSync.pendingModuleAttempts().length,
    };
  });
}

function simulateInterruption(page) {
  // The next owner transaction cannot start once the terminal snapshot is on disk.
  // Closing this page releases the synthetic lock exactly as browser termination would.
  return page.evaluate(() => {
    const nativeWrite = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      const saved = Reflect.apply(nativeWrite, this, [key, value]);
      if (key.startsWith('easyboost.listening-workflow.v1:') && JSON.parse(value).runner?.phase === 'result'
          && !window.listeningInterruption) {
        window.listeningInterruption = navigator.locks.request('easyboost-owner-incarnation:global', () => new Promise(() => {}));
      }
      return saved;
    };
  });
}

function staticFiles(directory) {
  return async (route) => {
    const { origin: assetOrigin, pathname } = new URL(route.request().url());
    if (assetOrigin !== origin || route.request().method() !== 'GET' || pathname.startsWith('/api/')) return route.fallback();
    const file = path.resolve(directory, pathname === '/' ? 'index.html' : `.${decodeURIComponent(pathname)}`);
    if (!file.startsWith(`${directory}${path.sep}`)) return route.fallback();
    try { return await route.fulfill({ path: file }); } catch { return route.fallback(); }
  };
}

async function offlineHome(fixture, owner) {
  const { context, guard } = fixture;
  const authority = Object.fromEntries(await Promise.all(['me', 'progress'].map(async (name) => [
    name, await readJson(context, name, owner),
  ])));
  const assets = staticFiles(candidateDist);
  const authorityReads = '**/api/v1/{me,progress}';
  const authorityRoute = (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const endpoint = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({ json: authority[endpoint], headers: { 'X-EasyBoost-Response-Owner': owner } });
  };
  // Match the offline app shell and the explicit authority-read fixtures used by the Writing E2E.
  // Delivery, receipt lookups and all other APIs use Chromium's actual offline mode.
  await context.route('**/*', assets);
  await context.route(authorityReads, authorityRoute);
  await setOffline(fixture, true);
  const page = await context.newPage();
  await goHome(page, owner);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  return {
    page,
    async reconnect() {
      await context.unroute(authorityReads, authorityRoute);
      await context.unroute('**/*', assets);
      await context.setOffline(false);
      guard.networkGuard.setOffline(false);
      await page.waitForFunction(() => navigator.onLine === true);
    },
  };
}

async function setOffline({ context, guard }, offline) {
  guard.networkGuard.setOffline(offline);
  await context.setOffline(offline);
}

async function assertDelivery(context, owner, id, count = 1) {
  const rows = await until(() => attempts(context, owner), (rows) => rows.length === count, `${owner} received its result`);
  assert.ok(rows.every((row) => row.username === owner));
  assert.ok(rows.some((row) => row.id === id));
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  if (count === 2) assert.ok(rows.every((row) => row.rewardSessionId === id));
  return rows;
}

async function interruptedResult(fixture, mode = 'online') {
  const { context, page, owner, statuses } = fixture;
  await goHome(page, owner);
  await openListening(page);
  await fillInterview(page);
  const { id } = await state(page);
  await simulateInterruption(page);
  await button(page, 'Проверить ответы').press('Enter');
  await visible(transcript(page));
  const committed = await state(page);
  assert.equal(committed.id, id);
  assert.equal(committed.count, 1);
  assert.equal(committed.pending, 1);
  assert.equal(committed.shared, 0);
  note('terminal-snapshot-before-close', { owner, id, pending: committed.pending, shared: committed.shared });
  await page.close();

  if (mode === 'network') {
    const offline = await offlineHome(fixture, owner);
    assert.deepEqual(await attempts(context, owner), []);
    assert.equal(await screen(offline.page).isVisible(), false);
    await offline.reconnect();
    await assertDelivery(context, owner, id);
    assert.equal(await screen(offline.page).isVisible(), false);
    await until(() => state(offline.page), (current) => current.pending === 0 && current.shared === 0, 'delivery queues acknowledged');
  } else {
    if (mode === 'owner-switch') {
      const attemptWrites = '**/api/v1/module-attempts';
      const unavailable = (route) => route.fulfill({ status: 503, json: { error: 'Temporary test outage' } });
      await context.route(attemptWrites, unavailable);
      const firstOwner = await context.newPage();
      await goHome(firstOwner, owner);
      await logout(firstOwner);
      await setSession(context, 'restart-b');
      await goHome(firstOwner, 'restart-b');
      await firstOwner.waitForLoadState('networkidle');
      assert.deepEqual(await attempts(context, 'restart-b'), []);
      assert.equal((await state(firstOwner)).id, undefined);
      assert.equal((await state(firstOwner)).count, 0);
      await logout(firstOwner);
      await firstOwner.close();
      await setSession(context, owner);
      await context.unroute(attemptWrites, unavailable);
    }
    assert.deepEqual(await attempts(context, owner), []);
    const home = await context.newPage();
    await goHome(home, owner);
    await assertDelivery(context, owner, id);
    assert.equal(await screen(home).isVisible(), false);
    await goHome(home, owner);
    assert.equal((await state(home)).count, 1);
  }
  assert.equal(statuses.filter((status) => status === 201).length, 1);
  assert.equal((await attempts(context, owner)).length, 1);
  note('one-result-from-home', { owner, id, mode, statuses });
}

async function checkProgress(fixture, exam, offline) {
  const { context, page, owner, progressPosts } = fixture;
  await goHome(page, owner);
  await openListening(page);
  await (exam ? fillExam(page) : fillInterview(page));
  if (offline) await setOffline(fixture, true);
  else await writeOtherProgress(context, owner);
  await button(page, exam ? 'Завершить экзамен' : 'Проверить ответы').press('Enter');
  await visible(transcript(page));
  const local = await state(page);
  if (offline) {
    assert.deepEqual(await attempts(context, owner), []);
    await writeOtherProgress(context, owner);
    await setOffline(fixture, false);
  }
  const rows = await assertDelivery(context, owner, local.id, exam ? 2 : 1);
  const summary = await until(() => readJson(context, 'progress', owner),
    (progress) => progress.lis?.done === 1 && progress.prog?.listen === local.accuracy,
    'server GET returned calculated Listening accuracy and counters');
  assert.deepEqual(summary.lis, local.stats);
  assert.deepEqual(['m', 'tf', 'iq'].map((key) => summary.lis[key].tot), exam ? [6, 7, 7] : [0, 0, 7]);
  assert.equal(summary.lisExam?.n ?? 0, exam ? 1 : 0);
  assertOtherProgress(summary);
  assertPrivacy(summary, progressPosts, local.id);
  note('server-progress', { owner, id: local.id, accuracy: summary.prog.listen, counters: summary.lis, rows });
}

function assertPrivacy(progress, posts, id) {
  for (const value of [progress, ...posts]) {
    const payload = JSON.stringify(value);
    assert.doesNotMatch(payload, /listening(?:Runner|ReviewHistory|Completion|Workflow)|"transcript"|"selM"|"answers"/iu);
    assert.ok(!payload.includes(id), 'private Listening UUID leaked into ordinary progress');
  }
}

async function legacyUpgrade(fixture, submitted, beforeProgress = false) {
  assert.ok(legacyDist, 'Set LISTENING_R1_DIST to the built first candidate dist/public');
  await fs.access(path.join(legacyDist, 'index.html'));
  const { context, page, owner, statuses, progressPosts } = fixture;
  const oldAssets = staticFiles(legacyDist);
  await context.route('**/*', oldAssets);
  await goHome(page, owner);
  await openListening(page);
  await fillInterview(page);
  const original = await state(page);
  if (submitted) {
    await page.evaluate((beforeProgress) => {
      const nativeWrite = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('easyboost.listening-review.v1:')) {
          window.legacyArchiveRefused = true;
          throw new DOMException('Synthetic archive refusal', 'QuotaExceededError');
        }
        return Reflect.apply(nativeWrite, this, [key, value]);
      };
      if (beforeProgress) {
        const nativeTimeout = window.setTimeout;
        window.setTimeout = function (callback, delay, ...args) {
          if (delay === 600) {
            window.legacyProgressDelayBlocked = true;
            return Reflect.apply(nativeTimeout, this, [() => {}, delay]);
          }
          return Reflect.apply(nativeTimeout, this, [callback, delay, ...args]);
        };
      }
    }, beforeProgress);
    await button(page, 'Проверить ответы').press('Enter');
    await visible(transcript(page));
    await assertDelivery(context, owner, original.id);
    if (beforeProgress) {
      const local = await until(() => state(page), (current) => current.shared === 0, 'R1 delivered its server attempt');
      assert.equal(local.count, 1);
      assert.equal(await page.evaluate(() => window.legacyProgressDelayBlocked), true);
      assert.equal(await page.evaluate(() => Boolean(window.EasyBoostSync.pendingModules()?.lis?.done)), false);
      assert.equal((await readJson(context, 'progress', owner)).lis?.done ?? 0, 0);
      await writeOtherProgress(context, owner);
      note('r1-result-before-progress', { owner, id: original.id, localCount: local.count, serverCount: 0 });
    } else {
      await until(() => readJson(context, 'progress', owner), (progress) => progress.lis?.done === 1, 'R1 wrote its aggregate');
    }
    assert.equal(await page.evaluate(() => window.legacyArchiveRefused), true);
    assert.deepEqual(statuses, [201]);
  }
  await page.close();
  await context.unroute('**/*', oldAssets);
  const offline = beforeProgress ? { page: await context.newPage() } : await offlineHome(fixture, owner);
  const restored = offline.page;
  if (beforeProgress) {
    await goHome(restored, owner);
    await goHome(restored, owner);
  }
  await openListening(restored);
  if (submitted) {
    if (!beforeProgress) {
      const recovery = screen(restored).getByRole('heading', { name: 'Восстанавливаем сохранённый результат' });
      await visible(recovery.or(interviewAnswer(restored, 0)).first());
      assert.equal(await screen(restored).locator('[role=radio]:enabled').count(), 0,
        'confirmed R1 result is protected while the receipt cannot be reached');
      assert.equal(await screen(restored).getByText('Подключитесь к сети, чтобы восстановить разбор.').isVisible(), true);
      assert.equal((await state(restored)).count, 1);
      await offline.reconnect();
    }
    await visible(transcript(restored).or(screen(restored).locator('[role=radio]:enabled').first()).first());
    assert.equal(await screen(restored).locator('[role=radio]:enabled').count(), 0, 'the credited legacy attempt stays uneditable');
    await visible(transcript(restored));
    const current = await state(restored);
    assert.equal(current.id, original.id);
    assert.equal(current.phase, 'result');
    assert.equal(current.count, 1);
    assert.deepEqual(current.answers, original.answers);
    assert.deepEqual(statuses, [201], 'receipt reconciliation sends no duplicate attempt');
    const progress = await until(() => readJson(context, 'progress', owner),
      (progress) => progress.lis?.done === 1 && progress.prog?.listen === current.accuracy,
      'the ordinary Listening aggregate survived the R1 upgrade');
    if (beforeProgress) {
      assert.equal(progress.prog.listen, 29);
      assertOtherProgress(progress);
      await goHome(restored, owner);
      await openListening(restored);
      await visible(transcript(restored));
      assert.equal((await state(restored)).id, current.id);
      assert.equal((await state(restored)).count, 1);
      assert.deepEqual(statuses, [201]);
    }
    assertPrivacy(progress, progressPosts, current.id);
    await assertDelivery(context, owner, current.id);
    const receiptUrl = `${origin}/api/v1/listening/attempts/${current.id}/receipt`;
    const response = await context.request.get(receiptUrl, { headers: ownerHeaders(owner) });
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['cache-control'], 'no-store');
    const { id, receipt } = await response.json();
    assert.equal(id, original.id);
    assert.deepEqual(Object.keys(receipt).sort(), ['activity', 'durationMs', 'maxScore', 'recordedAt', 'score']);
    assert.equal((await context.request.get(receiptUrl, { headers: ownerHeaders('restart-b') })).status(), 409);
    await restored.close();
    await setSession(context, 'restart-b');
    const otherOwner = await context.request.get(receiptUrl, { headers: ownerHeaders('restart-b') });
    assert.equal(otherOwner.status(), 200);
    assert.deepEqual(await otherOwner.json(), { id: original.id, receipt: null });
  } else {
    await visible(interviewAnswer(restored, 0));
    assert.deepEqual((await state(restored)).answers, original.answers);
    assert.equal((await state(restored)).id, original.id);
    await pick(interviewAnswer(restored, 0, 1));
    await offline.reconnect();
    assert.equal((await state(restored)).phase, 'question');
    assert.equal((await state(restored)).id, original.id);
    assert.deepEqual(await attempts(context, owner), []);
  }
  note('real-r1-state', { owner, id: original.id, submitted, beforeProgress, statuses });
}

const scenarios = {
  'restart-a': interruptedResult,
  'owner-switch': (fixture) => interruptedResult(fixture, 'owner-switch'),
  network: (fixture) => interruptedResult(fixture, 'network'),
  'short-online': (fixture) => checkProgress(fixture, false, false),
  'short-offline': (fixture) => checkProgress(fixture, false, true),
  'exam-online': (fixture) => checkProgress(fixture, true, false),
  'exam-offline': (fixture) => checkProgress(fixture, true, true),
  'legacy-result': (fixture) => legacyUpgrade(fixture, true),
  'legacy-result-before-progress': (fixture) => legacyUpgrade(fixture, true, true),
  'legacy-question': (fixture) => legacyUpgrade(fixture, false),
};

let browser;
let server;
let directory;
try {
  await fs.access(path.join(candidateDist, 'index.html'));
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-credit-'));
  const dataFile = path.join(directory, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: Object.fromEntries(owners.map((owner) => [owner, {
      created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
    }])),
    progress: Object.fromEntries(owners.map((owner) => [owner, {}])),
  }));
  const serverOutput = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: origin, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
  });
  server.stdout.on('data', (data) => serverOutput.push(String(data)));
  server.stderr.on('data', (data) => serverOutput.push(String(data)));
  await waitForReady(origin, server, serverOutput);
  assert.match(serverOutput.join(''), /frontend: dist\/public/u);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  note('built-browser', { chromium: browser.version(), project });
  for (const owner of requested.length ? requested : Object.keys(scenarios)) {
    assert.equal(typeof scenarios[owner], 'function', owner);
    const fixture = await createActiveSubscriptionPage(browser, {
      baseUrl: origin, username: owner, jwtSecret,
      contextOptions: {
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
        reducedMotion: 'reduce', serviceWorkers: 'block',
      },
    });
    const { context } = fixture;
    context.setDefaultTimeout(10_000);
    const statuses = [];
    const progressPosts = [];
    const guard = await prepareReleaseBrowserBoundary(context, {
      applicationOrigin: origin,
      allowedHttpResponses: [
        { method: 'GET', path: '/api/v1/me', status: 401 },
        { method: 'POST', path: '/api/v1/module-attempts', status: 503 },
      ],
    });
    context.on('response', (response) => {
      if (response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/module-attempts') statuses.push(response.status());
    });
    context.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname.startsWith('/api/v1/progress')) progressPosts.push(request.postDataJSON());
    });
    try {
      await scenarios[owner]({ ...fixture, owner, statuses, progressPosts, guard });
      assert.deepEqual(guard.browserFailures, []);
      assert.deepEqual(guard.networkGuard.failures, []);
      assert.deepEqual(guard.paidBoundaryCalls, []);
      note('pass', { owner });
    } catch (error) {
      console.error(error);
      note('fail', { owner, statuses, browser: guard.browserFailures, network: guard.networkGuard.failures });
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await stopProcess(server);
  if (directory) await fs.rm(directory, { recursive: true, force: true });
}
