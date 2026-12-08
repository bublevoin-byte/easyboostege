import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const project = process.env.LISTENING_PROJECT || fileURLToPath(new URL('../', import.meta.url));
const r1 = process.env.LISTENING_R1_DIST;
const origin = `http://127.0.0.1:${await availablePort()}`;
const jwtSecret = randomBytes(32).toString('hex');
const screen = (page) => page.locator('#scr4.on');
const button = (page, name) => screen(page).getByRole('button', { name, exact: true });
const catalog = (page) => screen(page).getByRole('heading', { name: 'Каталог аудирования', exact: true });
const transcript = (page) => screen(page).locator('.listening-transcript').first();
const interviewAnswer = (page, row, option = 0) => screen(page).locator(`#liq_row_${row} button`).nth(option);
const visible = (locator) => locator.waitFor({ state: 'visible', timeout: 10_000 });
const note = (event, details) => console.log(JSON.stringify({ event, ...details }));

function staticAssets(route, directory) {
  const request = route.request();
  const url = new URL(request.url());
  if (url.origin !== origin || request.method() !== 'GET' || url.pathname.startsWith('/api/')) return route.fallback();
  const root = path.resolve(directory);
  const file = path.resolve(root, url.pathname === '/' ? 'index.html' : `.${decodeURIComponent(url.pathname)}`);
  if (!file.startsWith(`${root}${path.sep}`)) return route.fallback();
  return route.fulfill({ path: file }).catch(() => route.fallback());
}

const r1Assets = (route) => staticAssets(route, r1);
const cachedAssets = (route) => staticAssets(route, path.join(project, 'dist/public'));

async function until(read, matches, message) {
  const end = Date.now() + 10_000;
  for (;;) {
    const value = await read();
    if (matches(value)) return value;
    if (Date.now() >= end) assert.fail(`${message}: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function readJson({ context, owner }, endpoint) {
  const response = await context.request.get(`${origin}/api/v1/${endpoint}`, {
    headers: { 'X-EasyBoost-Expected-Owner': owner },
  });
  assert.equal(response.status(), 200, endpoint);
  return response.json();
}

async function receipts(fixture) {
  return (await readJson(fixture, 'account/export')).module_attempts?.filter((row) => row.module === 'listening') || [];
}

async function home(page, owner) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
  await page.waitForFunction((username) => window.currentUser === username && window.__sub?.active, owner);
}

async function listening(page) {
  await openPracticeSkill(page, 'listening');
  await visible(screen(page));
}

async function pick(answer) {
  await answer.press('Enter');
  await until(() => answer.getAttribute('aria-checked'), (value) => value === 'true', 'the answer stayed selected');
}

function state(page) {
  return page.evaluate(() => {
    const { listeningRunner: runner, lis, lisExam } = window.S;
    return { id: runner?.evidence?.gist?.id ?? runner?.evidence?.id, detail: runner?.evidence?.detail?.id,
      phase: runner?.phase, answers: runner?.answers, lis, lisExam };
  });
}

function selectedInterview(page) {
  return screen(page).locator('[id^="liq_row_"]').evaluateAll((groups) => groups.map((group) =>
    [...group.querySelectorAll('button')].findIndex((answer) => answer.getAttribute('aria-checked') === 'true')));
}

async function assertSavedAnswers(page, answers, score) {
  await visible(screen(page).getByRole('heading', { name: 'Сохранённые ответы', exact: true }));
  assert.match(await screen(page).innerText(), new RegExp(`Подтверждённый сервером результат — ${score} из 7`, 'u'));
  assert.deepEqual(await screen(page).locator('article.listening-question p').allTextContents(), answers);
  assert.equal(await screen(page).getByRole('radio').count(), 0);
}

async function fillExam(page) {
  await visible(catalog(page));
  await button(page, 'Полный раздел 1–9').press('Enter');
  await button(page, 'Начать полный раздел').press('Enter');
  for (const [part, count, next] of [['M', 6, 2], ['T', 7, 3], ['I', 7, null]]) {
    for (let index = 0; index < count; index++) {
      await pick(screen(page).locator(`[data-exam-field="sel${part}-${index}-${part === 'M' ? index : 0}"]`));
    }
    if (next) await button(page, `Дальше: этап ${next}`).press('Enter');
  }
}

async function refuseArchive(page, holdProgress) {
  await page.evaluate((hold) => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('easyboost.listening-review.v1:')) {
        window.legacyArchiveRefused = true;
        throw new DOMException('Test archive refusal', 'QuotaExceededError');
      }
      return Reflect.apply(write, this, [key, value]);
    };
    if (hold) {
      const schedule = window.setTimeout;
      window.setTimeout = function (callback, delay, ...args) {
        return Reflect.apply(schedule, this, [delay === 600 ? () => {} : callback, delay, ...args]);
      };
    }
  }, holdProgress);
}

async function fillQueue(page, owner, size = 19) {
  const length = await page.evaluate(async ({ username, size }) => {
    for (let index = 0; index < size; index++) {
      await window.EasyBoostSync.saveModuleAttempt({ id: crypto.randomUUID(), module: 'grammar',
        activity: 'grammar_19_24', score: 5, maxScore: 6, durationMs: 90_000, metadata: { source: 'builtin' } },
      { owner: username, ownerGeneration: 0 });
    }
    return window.EasyBoostSync.pendingModuleAttempts().length;
  }, { username: owner, size });
  assert.equal(length, size);
}

async function setOffline({ context, guard }, offline) {
  guard.networkGuard.setOffline(offline);
  await context.setOffline(offline);
}

async function setCachedOffline(fixture, page, offline) {
  if (offline) await fixture.context.route('**/*', cachedAssets);
  else await fixture.context.unroute('**/*', cachedAssets);
  await setOffline(fixture, offline);
  await page.waitForFunction((online) => navigator.onLine === online, !offline);
}

async function examineAggregation(fixture, { partial = false, coldR1 = false, previousExam = false }) {
  const { context, owner, page } = fixture;
  await context.route('**/*', r1Assets);
  await home(page, owner);
  await listening(page);
  let oldReceipts = [];
  if (previousExam) {
    await fillExam(page);
    await button(page, 'Завершить экзамен').press('Enter');
    await visible(transcript(page));
    oldReceipts = await until(() => receipts(fixture), (rows) => rows.length === 2, 'prior exam receipts');
    await until(() => readJson(fixture, 'progress'), (progress) => progress.lisExam?.n === 1, 'prior exam credit');
    await button(page, 'К каталогу').press('Enter');
  }
  await fillExam(page);
  const original = await state(page);
  await setOffline(fixture, true);
  if (partial) await fillQueue(page, owner);
  await refuseArchive(page, !coldR1);
  await button(page, 'Завершить экзамен').press('Enter');
  await visible(transcript(page));
  const queue = await until(() => page.evaluate(() => window.EasyBoostSync.pendingModuleAttempts()
    .filter((entry) => entry.module === 'listening').map((entry) => entry.id).sort()),
  (ids) => ids.length === (partial ? 1 : 2), 'R1 shared queue');
  assert.deepEqual(queue, partial ? [original.id] : [original.id, original.detail].sort());
  assert.equal(await page.evaluate(() => window.legacyArchiveRefused), true);
  await setOffline(fixture, false);
  await page.waitForFunction(() => navigator.onLine);
  await until(() => page.evaluate(async () => {
    await window.EasyBoostSync.flush();
    return window.EasyBoostSync.pendingModuleAttempts().length;
  }), (size) => size === 0, 'R1 shared queue drained by real HTTP delivery');
  const before = await until(() => receipts(fixture), (rows) => rows.length === oldReceipts.length + queue.length, 'R1 receipt delivery');
  const priorCount = previousExam ? 1 : 0;
  const oldProgress = await until(() => readJson(fixture, 'progress'), (progress) =>
    (progress.lis?.done ?? 0) === priorCount + Number(coldR1), 'R1 aggregate on the server');
  await page.close();
  if (coldR1) {
    const reopenedR1 = await context.newPage();
    await home(reopenedR1, owner);
    const hydrated = await reopenedR1.evaluate(() => {
      const local = window.EasyBoostStore.loadLocal(window.currentUser);
      return { id: local.listeningRunner.evidence.gist.id, phase: local.listeningRunner.phase,
        done: local.lis.done, exams: local.lisExam.n, answers: local.listeningRunner.answers.flat().length };
    });
    assert.deepEqual(hydrated, { id: original.id, phase: 'question', done: 1, exams: 1, answers: 20 });
    note('r1-cold-home-hydrated', { owner, ...hydrated });
    await reopenedR1.close();
  }
  await context.unroute('**/*', r1Assets);

  const upgraded = await context.newPage();
  await home(upgraded, owner);
  await listening(upgraded);
  await visible(transcript(upgraded));
  const result = await state(upgraded);
  const expectedCount = priorCount + 1;
  const finalRows = await until(() => receipts(fixture), (rows) => rows.length === expectedCount * 2, 'the two original UUIDs after upgrade');
  await until(() => upgraded.evaluate(() =>
    window.EasyBoostStore.readListeningWorkflow(window.S.listeningRunner.owner).pending.length), (n) => n === 0, 'delivery complete');
  const persisted = await until(() => readJson(fixture, 'progress'), (progress) =>
    (progress.lis?.done ?? 0) === result.lis.done, 'server saw the recovered count');
  await home(upgraded, owner);
  await listening(upgraded);
  await visible(transcript(upgraded));
  const cold = await state(upgraded);
  note('exam-recovered', { owner, coldR1, original: original.id, detail: original.detail,
    previousProgress: oldProgress.lis?.done ?? 0, before: before.map((row) => row.id), after: finalRows.map((row) => row.id),
    local: result.lis.done, exams: result.lisExam?.n, server: persisted.lis?.done, serverExams: persisted.lisExam?.n, cold: cold.lis.done,
    answers: result.answers.flat().length });
  assert.equal(result.phase, 'result');
  assert.equal(result.id, original.id);
  assert.equal(result.detail, original.detail);
  assert.deepEqual(result.answers, original.answers);
  assert.equal(result.answers.flat().length, 20);
  assert.equal(result.lis.done, expectedCount);
  assert.equal(result.lisExam.n, expectedCount);
  assert.deepEqual(['m', 'tf', 'iq'].map((key) => result.lis[key].tot), [6, 7, 7].map((total) => total * expectedCount));
  assert.deepEqual({ lis: persisted.lis, lisExam: persisted.lisExam }, { lis: result.lis, lisExam: result.lisExam });
  assert.deepEqual(cold, result);
  assert.deepEqual(await receipts(fixture), finalRows);
  assert.deepEqual(finalRows.map((row) => row.id).sort(), [...oldReceipts.map((row) => row.id), original.id, original.detail].sort());
  for (const old of before) assert.deepEqual(finalRows.find((row) => row.id === old.id), old);
}

async function staleTab(fixture, { sameScore = false, opensOffline = false, earlyClose = false, noReceipt = false } = {}) {
  const { context, owner, page } = fixture;
  await context.route('**/*', r1Assets);
  await home(page, owner);
  await listening(page);
  await screen(page).locator('button[onclick="lIq()"]').press('Enter');
  for (let index = 0; index < 7; index++) await pick(interviewAnswer(page, index));
  const original = await state(page);
  const stale = await context.newPage();
  await home(stale, owner);
  await listening(stale);
  await visible(interviewAnswer(stale, 0));
  assert.deepEqual((await state(stale)).answers, original.answers);
  if (noReceipt) {
    await setOffline(fixture, true);
    await fillQueue(page, owner, 20);
  }
  const acknowledged = noReceipt ? null : page.waitForResponse((response) => response.url() === `${origin}/api/v1/module-attempts`
    && response.status() === 201 && response.request().postDataJSON().id === original.id);
  await button(page, 'Проверить ответы').press('Enter');
  await acknowledged;
  if (!earlyClose && !noReceipt) {
    await until(() => readJson(fixture, 'progress'), (progress) => progress.lis?.done === 1, 'A saved its aggregate');
  }
  // The R1 receipt follows the synchronous archive write, before the debounced
  // general progress request. Close without reading the result in that branch.
  const { row: changedRow, option } = earlyClose ? { row: 1, option: 1 }
    : await screen(page).locator('[id^="liq_row_"]').evaluateAll((groups, same) => {
    for (const [row, group] of groups.entries()) {
      const question = group.closest('section');
      if (!same && question.classList.contains('is-correct')) return { row, option: 1 };
      if (same && question.classList.contains('is-incorrect')) {
        const correct = question.querySelector('.listening-answer-state').textContent.split('Правильный ответ: ')[1];
        const options = [...group.querySelectorAll('button')];
        const option = options.findIndex((button, index) => index > 0 && button.firstChild.textContent !== correct);
        if (option > 0) return { row, option };
      }
    }
    return {};
  }, sameScore);
  assert.ok(Number.isInteger(changedRow));
  await page.close();
  if (noReceipt) await setOffline(fixture, false);
  const before = await until(() => receipts(fixture), (rows) => rows.length === Number(!noReceipt), 'A saved its receipt');
  if (!noReceipt) {
    assert.equal(before[0].id, original.id);
    assert.equal(before[0].score, 2);
  }
  const initialProgress = await readJson(fixture, 'progress');
  assert.equal(initialProgress.lis?.done ?? 0, earlyClose || noReceipt ? 0 : 1);
  assert.equal(initialProgress.lis?.iq.tot ?? 0, earlyClose || noReceipt ? 0 : 7);
  await pick(interviewAnswer(stale, changedRow, option));
  const changed = await state(stale);
  assert.equal(changed.id, original.id);
  assert.notDeepEqual(changed.answers, original.answers);
  const selectedTexts = await screen(stale).locator('[id^="liq_row_"] [aria-checked="true"]')
    .evaluateAll((buttons) => buttons.map((button) => button.firstChild.textContent));
  await stale.close();
  await context.unroute('**/*', r1Assets);
  note('r1-stale-tab', { owner, id: original.id, confirmed: original.answers, disputed: changed.answers,
    score: before[0]?.score, serverProgress: initialProgress.lis });

  const upgraded = await context.newPage();
  await home(upgraded, owner);
  const submitted = [];
  upgraded.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === `${origin}/api/v1/module-attempts`) {
      submitted.push(request.postDataJSON().id);
    }
  });
  if (opensOffline) await setCachedOffline(fixture, upgraded, true);
  await listening(upgraded);
  const review = screen(upgraded).locator(`[data-listening-review="${original.id}"]`);
  const dispute = screen(upgraded).locator(`button[data-listening-dispute="${original.id}"]`);
  if (opensOffline) {
    await visible(catalog(upgraded));
    assert.equal(await button(upgraded, 'Проверить ответы').count(), 0);
    assert.equal(await review.isEnabled(), true);
    await review.press('Enter');
    await visible(transcript(upgraded));
    assert.deepEqual(await selectedInterview(upgraded), original.answers[0]);
    await button(upgraded, 'К каталогу').press('Enter');
    await dispute.press('Enter');
    await visible(screen(upgraded).getByRole('heading', { name: 'Сохранённые ответы', exact: true }));
    assert.deepEqual(await screen(upgraded).locator('article.listening-question p').allTextContents(), selectedTexts);
    assert.equal(await screen(upgraded).getByRole('radio').count(), 0);
    assert.equal(await button(upgraded, 'Проверить ответы').count(), 0);
    if (earlyClose) {
      await setCachedOffline(fixture, upgraded, false);
      await visible(screen(upgraded).getByRole('heading', { name: 'Сохранённые ответы', exact: true }));
      await button(upgraded, 'К каталогу').press('Enter');
    } else {
      await button(upgraded, 'К каталогу').press('Enter');
      await setCachedOffline(fixture, upgraded, false);
    }
    await upgraded.waitForFunction((id) => {
      const store = window.EasyBoostStore;
      return store.readListeningWorkflow(store.sync.currentOwnerBinding()).disputedDrafts
        ?.some(({ runner, receipts }) => runner.evidence.id === id && receipts[0]?.score === 2);
    }, original.id);
    assert.equal(await button(upgraded, 'Проверить ответы').count(), 0);
  }
  if (noReceipt) {
    await visible(button(upgraded, 'Я уже сдавал эту работу'));
    assert.equal(await button(upgraded, 'Продолжить черновик').count(), 0);
    await button(upgraded, 'Я уже сдавал эту работу').press('Enter');
    await visible(dispute);
    await dispute.press('Enter');
    await visible(screen(upgraded).getByRole('heading', { name: 'Сохранённые ответы', exact: true }));
    assert.match(await screen(upgraded).innerText(), /Разбор этой работы доступен в истории/u);
    assert.deepEqual(await screen(upgraded).locator('article.listening-question p').allTextContents(), selectedTexts);
    await button(upgraded, 'К каталогу').press('Enter');
    await review.press('Enter');
    await visible(transcript(upgraded));
    assert.deepEqual(await selectedInterview(upgraded), original.answers[0]);
    const [receipt] = await until(() => receipts(fixture), (rows) => rows.length === 1, 'the restored original receipt');
    assert.deepEqual([receipt.id, receipt.score, receipt.max_score], [original.id, 2, 7]);
    const progress = await until(() => readJson(fixture, 'progress'), (result) => result.lis?.done === 1, 'restored local-result credit');
    assert.deepEqual(progress.lis.iq, { ok: 2, tot: 7 });
    assert.deepEqual(submitted.filter((id) => id === original.id), [original.id]);
    note('locally-archived-result-delivered', { owner, id: original.id, progress: progress.lis, score: receipt.score });
    return;
  }
  await visible(dispute);
  assert.equal(await review.isEnabled(), true);
  await review.press('Enter');
  await visible(transcript(upgraded));
  assert.deepEqual(await selectedInterview(upgraded), original.answers[0]);
  await button(upgraded, 'К каталогу').press('Enter');
  await dispute.press('Enter');
  await assertSavedAnswers(upgraded, selectedTexts, before[0].score);
  await button(upgraded, 'К каталогу').press('Enter');
  await screen(upgraded).locator('button[onclick="lTf()"]').press('Enter');
  await visible(screen(upgraded).locator('#ltf_row_0'));
  const next = await state(upgraded);
  assert.notEqual(next.id, original.id);
  await home(upgraded, owner);
  await listening(upgraded);
  await visible(screen(upgraded).locator('#ltf_row_0'));
  assert.equal((await state(upgraded)).id, next.id);
  await button(upgraded, 'К каталогу').press('Enter');
  assert.equal(await review.isEnabled(), true);
  await dispute.press('Enter');
  await assertSavedAnswers(upgraded, selectedTexts, before[0].score);
  const preserved = await upgraded.evaluate((id) => {
    const store = window.EasyBoostStore;
    const workflow = store.readListeningWorkflow(store.sync.currentOwnerBinding());
    const entry = workflow.disputedDrafts.find(({ runner }) => runner.evidence.id === id);
    return { answers: entry.runner.answers, receipt: entry.receipts[0] };
  }, original.id);
  assert.deepEqual(preserved.answers, changed.answers);
  assert.equal(preserved.receipt.score, before[0].score);
  await button(upgraded, 'К каталогу').press('Enter');
  await review.press('Enter');
  await visible(transcript(upgraded));
  assert.deepEqual(await selectedInterview(upgraded), original.answers[0]);
  assert.deepEqual(await receipts(fixture), before);
  const serverProgress = await until(() => readJson(fixture, 'progress'), (progress) => progress.lis?.done === 1,
    'one confirmed Listening credit on the server');
  const localProgress = (await state(upgraded)).lis;
  assert.deepEqual(localProgress, serverProgress.lis);
  assert.deepEqual(localProgress.iq, { ok: before[0].score, tot: before[0].max_score });
  assert.equal(serverProgress.prog.listen, Math.round(100 * before[0].score / before[0].max_score));
  assert.deepEqual(submitted, []);
  note('stale-results-retained', { owner, id: original.id, first: original.answers, second: preserved.answers,
    receiptScore: preserved.receipt.score, alternate: next.id, localProgress, serverProgress: serverProgress.lis,
    afterUpgradePosts: submitted });
}

async function openOrdinaryDraftOffline(fixture) {
  const { context, owner, page } = fixture;
  await context.route('**/*', r1Assets);
  await home(page, owner);
  await listening(page);
  await screen(page).locator('button[onclick="lIq()"]').press('Enter');
  await pick(interviewAnswer(page, 0));
  const draft = await state(page);
  await page.close();
  await context.unroute('**/*', r1Assets);

  const upgraded = await context.newPage();
  await home(upgraded, owner);
  await setCachedOffline(fixture, upgraded, true);
  await listening(upgraded);
  await visible(interviewAnswer(upgraded, 0));
  assert.deepEqual(await state(upgraded), draft);
  assert.equal(await button(upgraded, 'Проверить ответы').isEnabled(), false);
  await pick(interviewAnswer(upgraded, 2, 1));
  assert.equal((await state(upgraded)).id, draft.id);
  assert.deepEqual((await state(upgraded)).answers, [[0, null, 1, null, null, null, null]]);
  await button(upgraded, 'К каталогу').press('Enter');
  await visible(catalog(upgraded));
  await button(upgraded, 'Продолжить тренировку').press('Enter');
  await visible(interviewAnswer(upgraded, 0));
  assert.deepEqual(await selectedInterview(upgraded), [0, -1, 1, -1, -1, -1, -1]);
  note('offline-ordinary-draft-retained', { id: draft.id, answers: (await state(upgraded)).answers });
}

async function recoverArchivedExam(fixture, { partial = false, changeAnswer = true } = {}) {
  const { context, owner, page } = fixture;
  async function openHome(target) {
    await home(target, owner);
    await target.waitForLoadState('networkidle');
  }
  await context.route('**/*', r1Assets);
  await openHome(page);
  await listening(page);
  await fillExam(page);
  const original = await state(page);
  const stale = await context.newPage();
  await openHome(stale);
  await listening(stale);
  const selection = screen(stale).locator(`[data-exam-field="selI-0-${changeAnswer ? 1 : 0}"]`);
  await visible(selection);
  assert.deepEqual((await state(stale)).answers, original.answers);

  await setOffline(fixture, true);
  if (partial) await fillQueue(page, owner);
  await button(page, 'Завершить экзамен').press('Enter');
  await visible(transcript(page));
  const expectedQueue = partial ? [original.id] : [original.id, original.detail].sort();
  const queued = await until(() => page.evaluate(() => window.EasyBoostSync.pendingModuleAttempts()
    .filter(({ module }) => module === 'listening').map(({ id }) => id).sort()),
  (ids) => ids.length === expectedQueue.length, 'R1 exam parts queued before closing the tab');
  assert.deepEqual(queued, expectedQueue);
  const archived = await page.evaluate((id) => window.S.listeningReviewHistory.find((row) => row.evidence.gist.id === id), original.id);
  assert.deepEqual(archived.answers, original.answers);
  assert.equal(archived.evidence.detail.id, original.detail);
  await page.close();
  await pick(selection);
  const staleAnswers = (await state(stale)).answers;
  await stale.close();

  await setOffline(fixture, false);
  await context.unroute('**/*', r1Assets);
  const upgraded = await context.newPage();
  await openHome(upgraded);
  const before = await until(() => receipts(fixture), (rows) => rows.length === (partial ? 1 : 2), 'receipts delivered by R1');
  assert.ok(before.some((row) => row.id === original.id));
  await listening(upgraded);
  if (changeAnswer) {
    await visible(screen(upgraded).locator(`[data-listening-dispute="${original.id}"]`));
    await screen(upgraded).locator(`[data-listening-review="${original.id}"]`).press('Enter');
  }
  await visible(transcript(upgraded));
  const after = await until(() => receipts(fixture), (rows) => rows.length === 2, 'one receipt per original exam part');
  assert.deepEqual(after.map((row) => row.id).sort(), [original.id, original.detail].sort());
  assert.deepEqual(after.map((row) => row.max_score).sort((a, b) => a - b), [6, 14]);
  assert.equal(after.reduce((sum, row) => sum + row.duration_ms, 0), archived.elapsedMs);
  for (const receipt of before) assert.deepEqual(after.find((row) => row.id === receipt.id), receipt);

  await button(upgraded, 'К каталогу').press('Enter');
  await screen(upgraded).locator('button[onclick="lTf()"]').press('Enter');
  await visible(screen(upgraded).locator('#ltf_row_0'));
  await upgraded.close();

  const reopened = await context.newPage();
  await openHome(reopened);
  await listening(reopened);
  await visible(screen(reopened).locator('#ltf_row_0'));
  const progress = await until(() => readJson(fixture, 'progress'), (result) => result.lis?.done === 1, 'server exam credit');
  const local = await reopened.evaluate((id) => {
    const store = window.EasyBoostStore;
    const workflow = store.readListeningWorkflow(store.sync.currentOwnerBinding());
    return { lis: window.S.lis, exam: window.S.lisExam,
      archived: window.S.listeningReviewHistory.find((row) => row.evidence.gist.id === id)?.answers,
      disputed: workflow.disputedDrafts?.find((row) => row.runner.evidence.gist.id === id)?.runner.answers };
  }, original.id);
  const score = after.reduce((sum, row) => sum + row.score, 0);
  assert.deepEqual(local.archived, original.answers);
  assert.deepEqual(local.disputed, changeAnswer ? staleAnswers : undefined);
  assert.deepEqual(local.lis, progress.lis);
  assert.equal(local.lis.m.tot + local.lis.tf.tot + local.lis.iq.tot, 20);
  assert.equal(local.lis.m.ok + local.lis.tf.ok + local.lis.iq.ok, score);
  assert.deepEqual(local.exam, { n: 1, last: score, best: score });
  assert.deepEqual(local.exam, progress.lisExam);
  assert.deepEqual(await receipts(fixture), after);
  note('archived-exam-recovered', { owner, partial, initialReceipts: before.length, exam: local.exam, rows: after.map((row) => row.id) });
}

test('Listening preserves real R1 results through the R5 migration', async (t) => {
  assert.ok(r1, 'Set LISTENING_R1_DIST to the built R1 dist/public');
  await fs.access(path.join(r1, 'index.html'));
  await fs.access(path.join(project, 'dist/public/index.html'));
  const cases = {
    'r5-stale-tab': staleTab,
    'r5-stale-tab-same-score': (fixture) => staleTab(fixture, { sameScore: true }),
    'r6-stale-tab-first-open-offline': (fixture) => staleTab(fixture, { opensOffline: true }),
    'r6-stale-tab-receipt-before-aggregate': (fixture) => staleTab(fixture, { earlyClose: true }),
    'r6-stale-tab-receipt-before-aggregate-offline': (fixture) => staleTab(fixture, { earlyClose: true, opensOffline: true }),
    'r6-stale-tab-local-archive-without-receipt': (fixture) => staleTab(fixture, { noReceipt: true }),
    'r6-ordinary-draft-first-open-offline': openOrdinaryDraftOffline,
    'r5-counted-one-receipt': (fixture) => examineAggregation(fixture, { partial: true, coldR1: true }),
    'r5-counted-two-receipts': (fixture) => examineAggregation(fixture, { coldR1: true }),
    'r5-before-aggregate': (fixture) => examineAggregation(fixture, {}),
    'r5-prior-exam-and-before-aggregate': (fixture) => examineAggregation(fixture, { previousExam: true }),
    'r7-archived-exam-partial-control': (fixture) => recoverArchivedExam(fixture, { partial: true, changeAnswer: false }),
    'r7-archived-exam-partial-conflict': (fixture) => recoverArchivedExam(fixture, { partial: true }),
    'r7-archived-exam-fully-delivered-conflict': recoverArchivedExam,
  };
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-listening-r5-legacy-'));
  let browser;
  let server;
  t.after(async () => {
    await browser?.close();
    await stopProcess(server);
    await fs.rm(directory, { recursive: true, force: true });
  });
  const file = path.join(directory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    users: Object.fromEntries(Object.keys(cases).map((owner) => [owner, { created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' } }])),
    progress: Object.fromEntries(Object.keys(cases).map((owner) => [owner, {}])),
  }));
  const output = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(origin).port, APP_URL: origin, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: file, JWT_SECRET: jwtSecret, WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false' }),
  });
  server.stdout.on('data', (data) => output.push(String(data)));
  server.stderr.on('data', (data) => output.push(String(data)));
  await waitForReady(origin, server, output);
  assert.match(output.join(''), /frontend: dist\/public/u);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  note('built-browser', { chromium: browser.version(), project });
  for (const [owner, scenario] of Object.entries(cases)) {
    await t.test(owner, async (subtest) => {
      const fixture = await createActiveSubscriptionPage(browser, { baseUrl: origin, username: owner, jwtSecret,
        contextOptions: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
          reducedMotion: 'reduce', serviceWorkers: 'block' } });
      subtest.after(() => fixture.context.close());
      fixture.context.setDefaultTimeout(10_000);
      const guard = await prepareReleaseBrowserBoundary(fixture.context, { applicationOrigin: origin,
        allowedHttpResponses: [{ method: 'GET', path: '/api/v1/me', status: 401 }] });
      await scenario({ ...fixture, owner, guard });
      assert.deepEqual(guard.browserFailures, []);
      assert.deepEqual(guard.networkGuard.failures, []);
      assert.deepEqual(guard.paidBoundaryCalls, []);
    });
  }
});
