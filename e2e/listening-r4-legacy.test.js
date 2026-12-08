import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import jwt from 'jsonwebtoken';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const project = process.env.LISTENING_PROJECT || fileURLToPath(new URL('../', import.meta.url));
const legacyDist = process.env.LISTENING_R1_DIST;
const builtDist = path.resolve(project, 'dist/public');
const origin = `http://127.0.0.1:${await availablePort()}`;
const secret = randomBytes(32).toString('hex');
const contextOptions = {
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  reducedMotion: 'reduce', serviceWorkers: 'block',
};
const screen = (page) => page.locator('#scr4.on');
const button = (page, name) => screen(page).getByRole('button', { name, exact: true });
const interview = (page) => screen(page).locator('button[onclick="lIq()"]');
const interviewAnswer = (page, row, option = 0) => screen(page).locator(`#liq_row_${row} button`).nth(option);
const transcript = (page) => screen(page).locator('.listening-transcript').first();
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const note = (event, details) => console.log(JSON.stringify({ event, ...details }));

function staticFiles(directory) {
  const root = path.resolve(directory);
  return async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== 'GET' || url.pathname.startsWith('/api/')) {
      return route.fallback();
    }
    const file = path.resolve(root, url.pathname === '/' ? 'index.html' : `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(`${root}${path.sep}`)) return route.fallback();
    try { return await route.fulfill({ path: file }); } catch { return route.fallback(); }
  };
}

async function until(read, matches, message) {
  const deadline = Date.now() + 8_000;
  do {
    const value = await read();
    if (matches(value)) return value;
    if (Date.now() >= deadline) assert.fail(`${message} (${JSON.stringify(value)})`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (true);
}

async function get(context, owner, endpoint) {
  const response = await context.request.get(`${origin}/api/v1/${endpoint}`, {
    headers: { 'X-EasyBoost-Expected-Owner': owner },
  });
  assert.equal(response.status(), 200, endpoint);
  return response.json();
}

async function rows(context, owner) {
  const exported = await get(context, owner, 'account/export');
  return (exported.module_attempts ?? []).filter((row) => row.module === 'listening');
}

async function home(page, owner) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction((username) => window.currentUser === username && window.__sub?.active, owner);
}

async function openListening(page) {
  await openPracticeSkill(page, 'listening');
  await visible(screen(page));
}

async function pick(answer) {
  await answer.press('Enter');
  await until(() => answer.getAttribute('aria-checked'), (value) => value === 'true', 'the answer stayed selected');
}

async function fill(page, exam, answers = 7) {
  await visible(interview(page));
  if (!exam) {
    await interview(page).press('Enter');
    for (let index = 0; index < answers; index++) await pick(interviewAnswer(page, index));
    return;
  }
  await button(page, 'Полный раздел 1–9').press('Enter');
  await button(page, 'Начать полный раздел').press('Enter');
  for (const [stage, count, next] of [['M', 6, 2], ['T', 7, 3], ['I', 7, null]]) {
    for (let index = 0; index < count; index++) {
      const option = stage === 'M' ? index : 0;
      await pick(screen(page).locator(`[data-exam-field="sel${stage}-${index}-${option}"]`));
    }
    if (next) await button(page, `Дальше: этап ${next}`).press('Enter');
  }
}

function state(page) {
  return page.evaluate(() => {
    const { listeningRunner: runner, lis, lisExam } = window.S;
    const primary = runner?.evidence?.gist || runner?.evidence;
    return { id: primary?.id, detail: runner?.evidence?.detail?.id, sets: runner?.sets,
      answers: runner?.answers, phase: runner?.phase, lis, lisExam };
  });
}

function presentation(page) {
  return page.evaluate(() => {
    const saved = window.EasyBoostStore.loadLocal(window.currentUser);
    const [set] = saved.listeningRunner.sets;
    const key = `${set.id}@${set.revision}`;
    return { startedAt: saved.listeningRunner.evidence.startedAt,
      shownAt: saved.listeningPilotHistory.presented[key]?.presentedAt,
      lastScore: saved.listeningPilotHistory.items[key]?.lastScore,
      completedAt: saved.listeningPilotHistory.items[key]?.lastAttemptAt };
  });
}

async function setOffline({ context, guard }, offline) {
  guard.networkGuard.setOffline(offline);
  await context.setOffline(offline);
}

async function refuseArchive(page, holdProgress) {
  await page.evaluate((holdProgress) => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('easyboost.listening-review.v1:')) {
        window.r4RefusedArchive = true;
        throw new DOMException('Test quota refusal', 'QuotaExceededError');
      }
      return Reflect.apply(save, this, [key, value]);
    };
    if (holdProgress) {
      const schedule = window.setTimeout;
      window.setTimeout = function (callback, delay, ...args) {
        return Reflect.apply(schedule, this, [delay === 600 ? () => {} : callback, delay, ...args]);
      };
    }
  }, holdProgress);
}

async function seedQueue(page, owner, count) {
  const queue = await page.evaluate(async ({ owner, count }) => {
    for (let index = 0; index < count; index++) {
      await window.EasyBoostSync.saveModuleAttempt({ id: crypto.randomUUID(), module: 'grammar',
        activity: 'grammar_19_24', score: 5, maxScore: 6, durationMs: 90_000, metadata: { source: 'builtin' } },
      { owner, ownerGeneration: 0 });
    }
    return { length: window.EasyBoostSync.pendingModuleAttempts().length,
      slots: window.EasyBoostSync.availableModuleAttemptSlots() };
  }, { owner, count });
  assert.deepEqual(queue, { length: count, slots: 20 - count });
}

async function r1Submission(fixture, { exam, queueCount, holdProgress = false, missingGist = false }) {
  const { page, context, owner } = fixture;
  const oldAssets = staticFiles(legacyDist);
  await context.route('**/*', oldAssets);
  await home(page, owner);
  await openListening(page);
  await fill(page, exam);
  const original = await state(page);
  await setOffline(fixture, true);
  await seedQueue(page, owner, queueCount);
  await refuseArchive(page, holdProgress);
  await button(page, exam ? 'Завершить экзамен' : 'Проверить ответы').press('Enter');
  await visible(transcript(page));
  assert.equal(await page.evaluate(() => window.r4RefusedArchive), true);
  const expectedOldIds = queueCount === 20 ? [] : holdProgress || missingGist ? [original.id, original.detail] : [original.id];
  const queued = await until(() => page.evaluate(() => window.EasyBoostSync.pendingModuleAttempts()
    .filter((attempt) => attempt.module === 'listening').map((attempt) => attempt.id).sort()),
  (ids) => ids.length === expectedOldIds.length, 'R1 used the real shared queue');
  assert.deepEqual(queued, expectedOldIds.slice().sort());
  if (missingGist) {
    // R1 naturally takes the only free slot with gist. Simulate loss of just that
    // queued row as a control for the reverse partition before real HTTP delivery.
    const remaining = await page.evaluate(({ owner, id }) => {
      const key = 'easyboost_pending_module_attempts_v1';
      const store = JSON.parse(localStorage.getItem(key));
      store.owners[owner] = store.owners[owner].filter((row) => row.id !== id);
      localStorage.setItem(key, JSON.stringify(store));
      return window.EasyBoostSync.pendingModuleAttempts().filter((row) => row.module === 'listening').map((row) => row.id);
    }, { owner, id: original.id });
    assert.deepEqual(remaining, [original.detail]);
  }
  await setOffline(fixture, false);
  await page.waitForFunction(() => navigator.onLine);
  await until(() => page.evaluate(async () => {
    await window.EasyBoostSync.flush();
    return window.EasyBoostSync.pendingModuleAttempts().length;
  }),
    (length) => length === 0, 'R1 drained the shared queue over HTTP');
  const expectedDelivered = missingGist ? [original.detail] : queued;
  const before = await until(() => rows(context, owner), (attempts) => attempts.length === expectedDelivered.length, 'R1 reached the server');
  assert.deepEqual(before.map((row) => row.id).sort(), expectedDelivered);
  const progress = await until(() => get(context, owner, 'progress'),
    (data) => (data.lis?.done ?? 0) === (holdProgress ? 0 : 1), 'R1 server aggregate');
  const snapshot = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((key) => key.startsWith('eb_data_') && key.endsWith('_g0'));
    const data = JSON.parse(localStorage.getItem(key))?.state;
    return { phase: data?.listeningRunner?.phase, stats: data?.lis, exams: data?.lisExam?.n ?? 0 };
  });
  assert.equal(snapshot.phase, 'question');
  note('r1-before-upgrade', { owner, queueCount, original, queued, delivered: expectedDelivered, snapshot,
    server: { lis: progress.lis, lisExam: progress.lisExam, accuracy: progress.prog?.listen } });
  await page.close();
  await context.unroute('**/*', oldAssets);
  return { original, before, progress };
}

async function assertCredit(fixture, page, original, exam, before) {
  const { context, owner } = fixture;
  // R3 briefly exposes either an edit form or a retry screen; log it for the control run.
  const retry = button(page, 'Повторить проверку');
  const alreadySubmitted = button(page, 'Я уже сдавал эту работу');
  await visible(transcript(page).or(retry).or(alreadySubmitted).or(screen(page).locator('[role=radio]:enabled').first()).first());
  if (await retry.isVisible()) await retry.press('Enter');
  const prompted = await alreadySubmitted.isVisible();
  if (prompted) {
    await visible(screen(page).getByRole('heading', { name: 'Сдача не подтверждена сервером' }));
    await visible(button(page, 'Продолжить черновик'));
    assert.deepEqual(await rows(context, owner), before);
    note('confirm-already-submitted', { owner, id: original.id });
    await alreadySubmitted.press('Enter');
  }
  const submit = button(page, exam ? 'Завершить экзамен' : 'Проверить ответы');
  if (await submit.isVisible()) await submit.press('Enter');
  const current = await state(page);
  note('after-upgrade', { owner, current, screen: (await screen(page).innerText()).split('\n').slice(0, 5) });
  await visible(transcript(page));
  const result = await state(page);
  assert.equal(result.phase, 'result');
  assert.equal(result.id, original.id);
  assert.deepEqual(result.answers, original.answers);
  assert.equal(result.lis.done, 1);
  assert.equal(result.lisExam?.n ?? 0, exam ? 1 : 0);
  assert.deepEqual(['m', 'tf', 'iq'].map((key) => result.lis[key].tot), exam ? [6, 7, 7] : [0, 0, 7]);
  if (!exam && !before.length) assert.equal(prompted, true, 'aggregate-only R1 work needs the learner to confirm past submission');
  assert.equal(await screen(page).locator('[role=radio]:enabled').count(), 0);
  const finalRows = await until(() => rows(context, owner), (attempts) => attempts.length === (exam ? 2 : 1), 'one receipt per UUID');
  const ids = exam ? [original.id, original.detail] : [original.id];
  assert.deepEqual(finalRows.map((row) => row.id).sort(), ids.slice().sort());
  if (exam) assert.ok(finalRows.every((row) => row.metadata.rewardSessionId === original.id));
  for (const existing of before) assert.deepEqual(finalRows.find((row) => row.id === existing.id), existing);
  const progress = await until(() => get(context, owner, 'progress'),
    (data) => data.lis?.done === 1 && (data.lisExam?.n ?? 0) === (exam ? 1 : 0), 'server aggregate was recovered exactly once');
  assert.deepEqual(progress.lis, result.lis);
  note('recovered-result', { owner, ids, local: result.lis, exam: result.lisExam, remote: progress.lis });
  await home(page, owner);
  await openListening(page);
  await visible(transcript(page));
  assert.deepEqual(await state(page), result);
  assert.deepEqual(await rows(context, owner), finalRows);
  assert.deepEqual((await get(context, owner, 'progress')).lis, progress.lis);
}

async function useDifferentOwner(context, page, original, currentOwner, owner) {
  await home(page, currentOwner);
  await page.locator('#aisy-shell-profile').tap();
  await page.locator('#scr11.on #profile_logout').tap();
  const confirm = page.locator('#profile_action_dialog[open]').getByRole('button', { name: 'Выйти', exact: true });
  await Promise.all([page.waitForEvent('load'), confirm.tap()]);
  await context.addCookies([{ name: 'eb_token', url: origin, httpOnly: true, sameSite: 'Lax',
    value: jwt.sign({ u: owner }, secret, { expiresIn: '1h' }) }]);
  await home(page, owner);
  await openListening(page);
  await visible(interview(page));
  assert.equal((await state(page)).id, undefined);
  assert.equal((await get(context, owner, `listening/attempts/${original.id}/receipt`)).receipt, null);
  assert.deepEqual(await rows(context, owner), []);
  note('other-account', { owner, unseen: original.id });
}

async function recovery(fixture, options) {
  const { context, owner } = fixture;
  const { original, before } = await r1Submission(fixture, options);
  const page = await context.newPage();
  await home(page, owner);
  await openListening(page);
  await assertCredit(fixture, page, original, options.exam, before);
  if (options.exam) {
    await button(page, 'К каталогу').press('Enter');
    await interview(page).press('Enter');
    await visible(interviewAnswer(page, 0));
    assert.notEqual((await state(page)).id, original.id);
    assert.equal((await get(context, owner, 'progress')).lis.done, 1);
  } else {
    await useDifferentOwner(context, page, original, owner, 'r4-other-owner');
  }
}

async function alternateWork(fixture) {
  const { context, owner } = fixture;
  const { original, before, progress } = await r1Submission(fixture, { exam: true, queueCount: 19 });
  const page = await context.newPage();
  await home(page, owner);
  const assets = staticFiles(builtDist);
  await context.route('**/*', assets);
  await setOffline(fixture, true);
  await openListening(page);
  await visible(button(page, 'Повторить проверку'));
  await button(page, 'К каталогу').press('Enter');
  await visible(interview(page));
  await setOffline(fixture, false);
  await context.unroute('**/*', assets);
  await interview(page).press('Enter');
  await visible(interviewAnswer(page, 0).or(button(page, 'Повторить проверку')).first());
  assert.equal(await interviewAnswer(page, 0).isVisible(), true, 'the learner can start a different format');
  const another = await state(page);
  assert.notEqual(another.id, original.id);
  assert.equal(another.phase, 'question');
  await button(page, 'К каталогу').press('Enter');
  const archived = screen(page).locator(`[data-listening-review="${original.id}"]`);
  await visible(archived);
  const saved = await page.evaluate((id) => window.S.listeningReviewHistory.find((record) => record.evidence.gist?.id === id), original.id);
  assert.equal(saved.phase, 'result');
  assert.deepEqual(saved.answers, original.answers);
  const finalRows = await until(() => rows(context, owner), (attempts) => attempts.length === 2, 'missing exam part delivered after choosing other work');
  assert.deepEqual(finalRows.find((row) => row.id === before[0].id), before[0]);
  const persisted = await get(context, owner, 'progress');
  assert.deepEqual(persisted.lis, progress.lis);
  assert.deepEqual(persisted.lisExam, progress.lisExam);
  note('alternate-work-kept-exam', { owner, original: original.id, fresh: another.id,
    answers: saved.answers.flat().length, ids: finalRows.map((row) => row.id), exams: persisted.lisExam.n });
}

async function checkDraft(fixture, { peer = null, reloadR1 = false, peerFirst = false } = {}) {
  const { context, page, owner } = fixture;
  const assets = staticFiles(legacyDist);
  await context.route('**/*', assets);
  await home(page, owner);
  await openListening(page);
  if (peer) {
    await peer.context.route('**/*', assets);
    await home(peer.page, owner);
    await openListening(peer.page);
    if (peerFirst) await fill(peer.page, false);
  }
  await fill(page, false, peer ? 7 : 2);
  const original = await state(page);
  const originalTiming = peer ? await presentation(page) : null;
  if (peer) {
    if (!peerFirst) await fill(peer.page, false);
    const second = await state(peer.page);
    const secondTiming = await presentation(peer.page);
    assert.deepEqual(second.sets, original.sets);
    assert.deepEqual(second.answers, original.answers);
    assert.notEqual(second.id, original.id);
    await button(peer.page, 'Проверить ответы').press('Enter');
    await visible(transcript(peer.page));
    await until(() => rows(context, owner), (attempts) => attempts.length === 1 && attempts[0].id === second.id, 'the other UUID reached the server');
    await until(() => get(context, owner, 'progress'), (progress) => progress.lis?.done === 1, 'other UUID aggregate');
    assert.equal((await get(context, owner, `listening/attempts/${original.id}/receipt`)).receipt, null);
    note('other-profile-same-answers', { owner, original: original.id, second: second.id, originalTiming, secondTiming });
    if (reloadR1) {
      await home(page, owner);
      const current = await state(page);
      const inherited = await until(() => presentation(page), (timing) => Number.isFinite(timing.completedAt), 'R1 persisted the peer aggregate while retaining the genuine draft');
      assert.equal(current.id, original.id);
      assert.equal(current.phase, 'question');
      assert.deepEqual(current.answers, original.answers);
      assert.equal(current.lis.done, 1);
      assert.equal(inherited.shownAt, secondTiming.shownAt);
      assert.ok(inherited.completedAt > originalTiming.startedAt);
      assert.ok(peerFirst ? inherited.shownAt < originalTiming.startedAt : inherited.shownAt > originalTiming.startedAt);
      note('unsubmitted-after-r1-online-reload', { owner, id: original.id, sameScore: inherited.lastScore, inherited });
    }
  }
  await page.close();
  await context.unroute('**/*', assets);
  const upgraded = await context.newPage();
  await home(upgraded, owner);
  // Serve the already cached shell chunks while the browser is disconnected.
  const cached = staticFiles(builtDist);
  if (!peerFirst) {
    await context.route('**/*', cached);
    await setOffline(fixture, true);
  }
  await openListening(upgraded);
  assert.equal(await upgraded.evaluate(() => navigator.onLine), peerFirst);
  const keepDraft = button(upgraded, 'Продолжить черновик');
  await visible(interviewAnswer(upgraded, 0).or(keepDraft).or(button(upgraded, 'Повторить проверку')).or(transcript(upgraded)).first());
  if (peerFirst) {
    await visible(screen(upgraded).getByRole('heading', { name: 'Сдача не подтверждена сервером' }));
    assert.equal((await get(context, owner, `listening/attempts/${original.id}/receipt`)).receipt, null);
    await keepDraft.press('Enter');
    await visible(interviewAnswer(upgraded, 0));
    await context.route('**/*', cached);
    await setOffline(fixture, true);
  }
  const initial = await state(upgraded);
  note('offline-draft-open', { owner, original: original.id, current: initial, retry: await button(upgraded, 'Повторить проверку').isVisible() });
  assert.equal(await interviewAnswer(upgraded, 0).isVisible(), true);
  assert.equal(initial.id, original.id);
  assert.deepEqual(initial.answers, original.answers);
  await pick(interviewAnswer(upgraded, 0, 1));
  await button(upgraded, 'К каталогу').press('Enter');
  await button(upgraded, 'Продолжить тренировку').press('Enter');
  await visible(interviewAnswer(upgraded, 0, 1));
  const reopened = await state(upgraded);
  assert.equal(reopened.id, original.id);
  assert.deepEqual(reopened.answers, [[1, ...original.answers[0].slice(1)]]);
  note('offline-draft-reopened', { owner, id: reopened.id, answers: reopened.answers });
  await setOffline(fixture, false);
  await context.unroute('**/*', cached);
  assert.equal((await get(context, owner, `listening/attempts/${original.id}/receipt`)).receipt, null);
  assert.equal((await rows(context, owner)).length, peer ? 1 : 0);
}

test('Listening upgrades real R1 browser profiles', async (t) => {
  assert.ok(legacyDist, 'Set LISTENING_R1_DIST to the built R1 dist/public');
  await fs.access(path.join(legacyDist, 'index.html'));
  await fs.access(path.join(builtDist, 'index.html'));
  const cases = {
    'r4-queue-19': { exam: true, queueCount: 19 },
    'r4-missing-gist': { exam: true, queueCount: 18, missingGist: true },
    'r4-alternate-work': null,
    'r4-queue-20': { exam: false, queueCount: 20 },
    'r4-before-aggregate': { exam: true, queueCount: 0, holdProgress: true },
    'r4-same-set': null,
    'r4-same-set-after-r1-reload-offline': null,
    'r4-same-set-older-presentation-online': null,
    'r4-plain-draft': null,
  };
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-legacy-'));
  let server;
  let browser;
  t.after(async () => {
    await browser?.close();
    await stopProcess(server);
    await fs.rm(directory, { recursive: true, force: true });
  });
  const users = [...Object.keys(cases), 'r4-other-owner'];
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    users: Object.fromEntries(users.map((owner) => [owner, { created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' } }])),
    progress: Object.fromEntries(users.map((owner) => [owner, {}])),
  }));
  const output = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(origin).port, APP_URL: origin, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: file, JWT_SECRET: secret, WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false' }),
  });
  server.stdout.on('data', (data) => output.push(String(data)));
  server.stderr.on('data', (data) => output.push(String(data)));
  await waitForReady(origin, server, output);
  assert.match(output.join(''), /frontend: dist\/public/u);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  note('built-browser', { chromium: browser.version(), project });
  for (const [owner, options] of Object.entries(cases)) {
    await t.test(owner, async (subtest) => {
      const fixtures = [];
      async function profile() {
        const fixture = await createActiveSubscriptionPage(browser, { baseUrl: origin, username: owner, jwtSecret: secret, contextOptions });
        subtest.after(() => fixture.context.close());
        fixture.context.setDefaultTimeout(10_000);
        const guard = await prepareReleaseBrowserBoundary(fixture.context, { applicationOrigin: origin,
          allowedHttpResponses: [{ method: 'GET', path: '/api/v1/me', status: 401 }] });
        const result = { ...fixture, owner, guard };
        fixtures.push(result);
        return result;
      }
      const fixture = await profile();
      if (owner === 'r4-alternate-work') await alternateWork(fixture);
      else if (options) await recovery(fixture, options);
      else if (owner.startsWith('r4-same-set')) {
        await checkDraft(fixture, { peer: await profile(), reloadR1: owner !== 'r4-same-set',
          peerFirst: owner === 'r4-same-set-older-presentation-online' });
      } else await checkDraft(fixture);
      for (const { guard } of fixtures) {
        assert.deepEqual(guard.browserFailures, []);
        assert.deepEqual(guard.networkGuard.failures, []);
        assert.deepEqual(guard.paidBoundaryCalls, []);
      }
    });
  }
});
