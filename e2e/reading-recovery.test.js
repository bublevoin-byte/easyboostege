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
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';

const project = process.env.AISY_CARD11_SOURCE || fileURLToPath(new URL('../', import.meta.url));
const screenshotDirectory = process.env.AISY_CARD11_SCREENSHOTS;
const jwtSecret = randomBytes(32).toString('hex');
const contextOptions = {
  viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true,
  reducedMotion: 'reduce', serviceWorkers: 'block',
};
const owners = Object.fromEntries([
  'normal', 'concurrent', 'interrupted', 'offline', 'refused', 'first', 'second', 'incomplete', 'drafts',
  'help', 'dictionary', 'word', 'table', 'conflict-blank', 'conflict-complete', 'parallel', 'replace-short',
  'idle-full', 'idle-short', 'active-full', 'active-short', 'retired-full', 'retired-short',
].map((suffix) => [suffix, 'card11-reading-' + suffix]));
const fullEndpoint = '/api/v1/reading/full-submissions';
const fullRoute = '**' + fullEndpoint;
const labels = {
  practice: '#aisy-shell-nav [data-destination=practice]',
  screen: '#scr7.on',
  hub: '#scr7.on .reading-hub',
  full: '#scr7.on .reading-full',
  training: '#scr7.on .reading-practice',
  result: '#scr7.on .reading-result',
  back: '#aisy-shell-back',
};
const action = (page, name) => page.locator('[data-reading-action="' + name + '"]');
const dock = (page, name) => page.locator('#r_action_dock').locator('[data-reading-action="' + name + '"]');
const field = (page, kind, position) => page.locator('[data-reading-kind="' + kind + '"] [data-reading-answer][data-position="' + position + '"]');
const visible = (locator) => locator.waitFor({ timeout: 8_000, state: 'visible' });

let browser;
let child;
let dataFile;
let baseUrl;
let temporary;

before(async () => {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-card11-recovery-'));
  dataFile = path.join(temporary, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: Object.fromEntries(Object.values(owners).map((owner) => [owner, {
      created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1' },
    }])),
    progress: Object.fromEntries(Object.values(owners).map((owner) => [owner, {}])),
  }));
  const port = await availablePort();
  baseUrl = 'http://127.0.0.1:' + port;
  const output = [];
  child = spawn(process.execPath, ['server.js'], {
    cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, VK_ID_MODE: 'local',
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
      WORKSHOP_ENABLED: 'true', ADAPTIVE_LEARNING_ENABLED: 'false',
    }),
  });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  if (screenshotDirectory) await fs.mkdir(screenshotDirectory, { recursive: true });
  console.log('Chromium ' + browser.version() + ' at 375×812 CSS px, loopback Express file store');
});

after(async () => {
  await browser?.close();
  await stopProcess(child);
  if (!temporary) return;
  const actual = await fs.realpath(temporary);
  assert.equal(path.dirname(actual), await fs.realpath(os.tmpdir()));
  assert.ok(path.basename(actual).startsWith('aisy-card11-recovery-'));
  await fs.rm(actual, { recursive: true, force: true });
});

async function run(owner, exercise) {
  const { page, context } = await createActiveSubscriptionPage(browser, { baseUrl, username: owner, jwtSecret, contextOptions });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl });
  try {
    await startPage(page);
    await exercise(page, context);
    assert.deepEqual(guard.browserFailures, [], 'no uncaught page exception');
    assert.deepEqual(guard.paidBoundaryCalls, [], 'no paid provider call');
  } catch (error) {
    if (guard.browserFailures.length) console.log({ owner, browserFailures: guard.browserFailures });
    const activePage = context.pages().at(-1);
    if (activePage) await capture(activePage, owner + '-failure').catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

async function startPage(page) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await visible(page.locator('#scr1.on'));
}

async function practice(page) {
  await page.locator(labels.practice).tap();
  await page.locator('#aisy-practice.on .practice-row[data-skill=reading] button').tap();
  await visible(page.locator(labels.screen));
}

async function edinburgh(page) {
  await page.locator('#today-open-workshop').tap();
  await page.locator('#aisy-workshop.on [data-workshop-stage=door] [data-workshop-action=enter]').tap();
  await page.locator('#aisy-workshop.on [data-workshop-stage=room] [data-workshop-action=map]').tap();
  await page.locator('#aisy-workshop.on [data-workshop-stage=map]').getByRole('button', { name: 'Эдинбург — Чтение' })
    .locator('.atlas-interactive-label').tap();
  await visible(page.locator(labels.screen));
}

async function showHub(page) {
  const firstView = page.locator([labels.hub, labels.full, labels.training, labels.result].join(', '));
  await visible(firstView.first());
  if (!await page.locator(labels.hub).isVisible()) await action(page, 'hub').tap();
  await visible(page.locator(labels.hub));
}

async function chooseFull(page, kind) {
  await dock(page, 'full-kind').and(page.locator('[data-kind="' + kind + '"]')).tap();
  await until(() => fullDraft(page), (draft) => draft?.currentKind === kind, kind + ' is the saved active section');
}

async function beginFull(page) {
  await dock(page, 'full-intro').tap();
  await dock(page, 'start-full').tap();
  await visible(page.locator(labels.full));
}

async function fullDraft(page) {
  return page.evaluate(() => {
    const saved = window.S.readingPilotDraft;
    if (!saved) return null;
    const { id, sets, answers, currentKind, currentPosition } = saved;
    return { id, sets, answers, currentKind, currentPosition };
  });
}

async function trainingDraft(page) {
  return page.evaluate(() => {
    const saved = window.S.readingTrainingDraft;
    if (!saved) return null;
    const { set, answers, position, evidence } = saved;
    return { id: evidence.id, set, answers, position };
  });
}

async function trainingSet(page) {
  await visible(page.locator(labels.training));
  return page.evaluate(async () => {
    const { sets } = await window.EasyBoostReading.loadPilotCatalog();
    const ref = window.S.readingTrainingDraft.set;
    return sets.find((set) => set.id === ref.id && set.revision === ref.revision);
  });
}

async function fillFull(page, { incomplete = false } = {}) {
  await beginFull(page);
  const sets = await page.evaluate(async () => {
    const catalog = await window.EasyBoostReading.loadPilotCatalog();
    return window.S.readingPilotDraft.sets.map((ref) => {
      const { kind, task } = catalog.sets.find((set) => set.id === ref.id && set.revision === ref.revision);
      return { kind, choices: kind === 'task12_18' ? task.questions.map((question) => question.answer) : task.answers };
    });
  });
  for (const [sectionIndex, { kind, choices }] of sets.entries()) {
    for (const [index, choice] of choices.entries()) {
      if (incomplete && kind === 'task12_18' && index === choices.length - 1) continue;
      const answer = field(page, kind, index);
      if (kind === 'task12_18') {
        await answer.and(page.locator('[value="' + choice + '"]')).press('Space');
      } else {
        await answer.selectOption(String(choice));
      }
      await until(() => fullDraft(page), (draft) => draft?.answers[kind][index] === choice
        && draft.currentKind === kind && draft.currentPosition === index, kind + ' answer ' + (index + 1) + ' is committed');
    }
    const next = sets[sectionIndex + 1];
    if (next) await chooseFull(page, next.kind);
  }
  return fullDraft(page);
}

async function submitFull(page, { incomplete = false } = {}) {
  await dock(page, 'submit-full').tap();
  if (incomplete) await action(page, 'confirm-submit').tap();
}

async function fillTraining(page, set) {
  for (const [index, value] of set.task.answers.entries()) {
    await field(page, 'task10', index).selectOption(String(value));
    await until(() => trainingDraft(page), (draft) => draft?.answers[index] === value, 'short answer ' + (index + 1) + ' is committed');
  }
  await dock(page, 'submit-training').tap();
  await visible(page.locator(labels.result));
}

async function stateFrom(page, pathname, owner) {
  const response = await page.request.get(baseUrl + pathname, { headers: { 'X-EasyBoost-Expected-Owner': owner } });
  assert.equal(response.status(), 200);
  return response.json();
}

async function fileRows(owner) {
  const data = await fs.readFile(dataFile, 'utf8').then(JSON.parse);
  return (data.module_attempts || []).filter((row) => row.module === 'reading' && row.username === owner);
}

async function until(get, predicate, description) {
  const deadline = Date.now() + 10_000;
  let actual;
  while (Date.now() < deadline) {
    actual = await get();
    if (predicate(actual)) return actual;
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  assert.fail(description + ': ' + JSON.stringify(actual));
}

const rowsFor = (owner, count) => until(() => fileRows(owner), (rows) => rows.length === count,
  'expected ' + count + ' stored Reading rows for ' + owner);
const report = (page, owner) => stateFrom(page, '/api/v1/reading/report?scope=base', owner);
const rewards = (page, owner) => stateFrom(page, '/api/v1/learning-rewards', owner);
const outbox = (page) => page.evaluate(() => window.EasyBoostSync.pendingReadingFullSubmissions());
const requestIds = (attempts) => attempts.map(({ id }) => id).sort();
const orderedRows = (rows) => rows.slice().sort((left, right) => left.id.localeCompare(right.id));

function isAtomicPost(response) {
  return response.request().method() === 'POST' && new URL(response.url()).pathname === fullEndpoint;
}

async function submitAndReadReceipt(page, options) {
  const response = page.waitForResponse(isAtomicPost);
  await submitFull(page, options);
  const received = await response;
  await visible(page.locator(labels.result));
  assert.ok(received.ok(), 'full commit returned HTTP ' + received.status() + ': ' + await received.text());
  await visible(dock(page, 'full-intro'));
  return { status: received.status(), receipt: await received.json(), sent: received.request().postDataJSON().attempts };
}

function assertExactWork(work, expected) {
  assert.equal(work.attemptId, expected.id);
  assert.deepEqual(work.sets.map(({ id, revision, kind }) => ({ id, revision, kind })), expected.sets);
  assert.deepEqual(Object.fromEntries(work.sets.map(({ kind, answers }) => [kind, answers])), expected.answers);
}

function assertCommittedRows(rows, attempts) {
  assert.deepEqual(requestIds(rows), requestIds(attempts), 'each accepted API row survives with its exact ID');
  for (const row of rows) {
    const sent = attempts.find((attempt) => attempt.id === row.id);
    assert.equal(row.metadata.readingSlice, sent.metadata.readingSlice);
    assert.equal(row.metadata.readingAnswers, sent.metadata.readingAnswers);
    assert.equal(row.score, sent.score);
    assert.equal(row.max_score, sent.maxScore);
    assert.equal(Boolean(row.metadata.readingIncomplete), Boolean(sent.metadata.readingIncomplete));
  }
}

async function fullProgress(page, owner) {
  const progress = await stateFrom(page, '/api/v1/progress', owner);
  return progress.readingFullProgress;
}

function assertAcceptedFullProgress(progress, count, correct) {
  assert.equal(progress?.completedSections ?? 0, count);
  const totals = Object.values(progress?.totals || {});
  assert.equal(totals.reduce((sum, item) => sum + item.correct, 0), correct);
  assert.equal(totals.reduce((sum, item) => sum + item.total, 0), 20 * count);
}

async function assertReadingProjection(page, owner, completedSets, correct) {
  const server = await stateFrom(page, '/api/v1/progress', owner);
  const [local, remote] = await page.evaluate(({ owner, legacy, full }) => {
    const project = window.EasyBoostReading.projectReadingProgress;
    return [project(owner, window.S.readingPilot, window.S.readingFullProgress), project(owner, legacy, full)];
  }, { owner, legacy: server.readingPilot || null, full: server.readingFullProgress || null });
  assert.equal(local.completedSets, completedSets);
  assert.equal(remote.completedSets, completedSets);
  assert.deepEqual(local.totals, remote.totals);
  assert.equal(Object.values(local.totals).reduce((sum, item) => sum + item.correct, 0), correct);
}

async function capture(page, name) {
  if (screenshotDirectory) await page.screenshot({ path: path.join(screenshotDirectory, name + '.png'), animations: 'disabled' });
}

async function reopenAfterClose(page, context) {
  await page.close();
  const newPage = await context.newPage();
  await startPage(newPage);
  return newPage;
}

async function openSavedFull(page, owner, expected, { incomplete = false, score = incomplete ? 19 : 20 } = {}) {
  await showHub(page);
  const recent = await until(async () => (await report(page, owner)).base.recentAttempts,
    (items) => items.some((item) => item.kind === 'full' && item.work?.attemptId === expected.id),
    'completed result work is available through the server');
  const index = recent.findIndex((item) => item.kind === 'full' && item.work?.attemptId === expected.id);
  const entry = recent[index];
  assertExactWork(entry.work, expected);
  assert.equal(entry.score, score);
  assert.equal(entry.maxScore, 20);
  assert.equal(Boolean(entry.incomplete), incomplete);
  const button = page.locator('[data-reading-history-kind=full] [data-reading-action=open-history][data-history-index="' + index + '"]');
  const row = page.locator('[data-reading-history-kind=full]').filter({
    has: page.locator('[data-reading-action=open-history][data-history-index="' + index + '"]'),
  });
  await visible(button);
  if (incomplete) assert.match(await row.innerText(), /С пропусками/u);
  await button.tap();
  await visible(page.locator(labels.result));
  assert.equal(await page.locator('[data-reading-review-row]').count(), 20);
  assert.equal(await page.locator('[data-reading-review-row].is-incorrect').count(), 20 - score);
  if (incomplete) assert.match(await page.locator('[data-reading-review-row].is-incorrect').innerText(), /Не отвечено|Нет ответа|Без ответа|Пропуск/u);
  return entry;
}

test('normal full submit survives reload with exact answers and one reward', async () => {
  const owner = owners.normal;
  await run(owner, async (page, context) => {
    await edinburgh(page);
    const draft = await fillFull(page);
    const received = await submitAndReadReceipt(page);
    assert.equal(received.status, 201);
    assertExactWork(received.receipt.work, draft);
    const rows = await rowsFor(owner, 2);
    assert.deepEqual(rows.map((item) => item.metadata.readingSlice).sort(), ['detail', 'gist']);
    assertCommittedRows(rows, received.sent);
    const reopened = await reopenAfterClose(page, context);
    await practice(reopened);
    await openSavedFull(reopened, owner, draft);
    assert.equal((await report(reopened, owner)).evidence.includedAttempts, 1);
    assert.equal((await rewards(reopened, owner)).byModule.reading, 20);
    assertAcceptedFullProgress(await fullProgress(reopened, owner), 1, 20);
    assertAcceptedFullProgress(await reopened.evaluate(() => window.S.readingFullProgress), 1, 20);
    await assertReadingProjection(reopened, owner, 3, 20);
    assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(rows));
  });
});

test('a stale second tab cannot duplicate a full attempt or hide its saved work', async () => {
  const owner = owners.concurrent;
  await run(owner, async (first, context) => {
    await edinburgh(first);
    const draft = await fillFull(first);
    await withIsolatedFullDraft(owner, context, draft, async (second, staleContext) => {
      const accepted = await submitAndReadReceipt(first);
      assert.equal(accepted.status, 201);
      assertExactWork(accepted.receipt.work, draft);
      const submitted = await rowsFor(owner, 2);
      await until(() => outbox(first), (rows) => rows.length === 0, 'first tab received both acknowledgements');
      assert.deepEqual(submitted.map((row) => row.metadata.readingSlice).sort(), ['detail', 'gist']);
      assert.ok(submitted.every((row) => row.metadata.readingAttemptId === draft.id));

      const replay = await submitAndReadReceipt(second);
      assert.equal(replay.status, 200);
      assert.equal(replay.receipt.duplicate, true);
      assert.equal(replay.receipt.conflict, false);
      assertExactWork(replay.receipt.work, draft);
      await until(() => outbox(second), (rows) => rows.length === 0, 'stale copy settled its submission');
      await first.close();
      const reopened = await reopenAfterClose(second, staleContext);
      await practice(reopened);
      assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(submitted));
      await openSavedFull(reopened, owner, draft);

      const history = await report(reopened, owner);
      assert.equal(history.evidence.includedAttempts, 1);
      assert.equal(history.evidence.includedRows, 2);
      assert.equal((await rewards(reopened, owner)).byModule.reading, 20);
      const local = await reopened.evaluate(() => window.S.readingFullProgress);
      assertAcceptedFullProgress(local, 1, 20);
      assert.deepEqual(Object.values(local.totals).map((total) => total.correct).sort(), [6, 7, 7]);
      assert.deepEqual(await fullProgress(reopened, owner), local);
      await assertReadingProjection(reopened, owner, 3, 20);
      console.log('Two browser copies submitted the same work. Only the original two rows and one reward remain.');
    });
  });
});

async function withIsolatedFullDraft(owner, originalContext, draft, exercise) {
  // Keep the backend duplicate/conflict scenarios exercising real requests. Same-storage
  // stale edit and tombstone behavior is covered by the dedicated tab tests below.
  const stored = await originalContext.storageState();
  const isolated = await createActiveSubscriptionPage(browser, {
    baseUrl, username: owner, jwtSecret, contextOptions: { ...contextOptions, storageState: stored },
  });
  try {
    const guard = await prepareReleaseBrowserBoundary(isolated.context, { applicationOrigin: baseUrl });
    await startPage(isolated.page);
    await practice(isolated.page);
    await visible(isolated.page.locator(labels.full));
    assert.deepEqual(await fullDraft(isolated.page), draft);
    await exercise(isolated.page, isolated.context);
    assert.deepEqual(guard.browserFailures, []);
    assert.deepEqual(guard.paidBoundaryCalls, []);
  } finally {
    await isolated.context.close();
  }
}

async function changeLastChoice(page, answer) {
  const radio = field(page, 'task12_18', 6).and(page.locator('[value="' + answer + '"]'));
  await radio.press('Space');
  assert.equal(await radio.isChecked(), true);
  await until(() => fullDraft(page), (draft) => draft?.answers.task12_18[6] === answer
    && draft.currentKind === 'task12_18' && draft.currentPosition === 6, 'changed last answer is committed');
}

async function assertConflictScreen(page, acceptedScore) {
  const notice = page.locator('[data-reading-full-conflict]');
  await visible(notice);
  assert.match(await notice.innerText(), /Уже принята другая версия ответов/u);
  assert.match(await page.locator(labels.result).innerText(), new RegExp(acceptedScore + ' из 20 верных полей', 'u'));
  assert.equal(await page.locator('[data-reading-review-row]').count(), 20);
}

test('filling a stale blank after an incomplete commit keeps the accepted 19/20 and zero credit', async () => {
  const owner = owners['conflict-blank'];
  await run(owner, async (first, context) => {
    await edinburgh(first);
    const draft = await fillFull(first, { incomplete: true });
    await withIsolatedFullDraft(owner, context, draft, async (stale, staleContext) => {
      const accepted = await submitAndReadReceipt(first, { incomplete: true });
      assert.equal(accepted.status, 201);
      assert.equal(accepted.receipt.incomplete, true);
      assertExactWork(accepted.receipt.work, draft);
      const before = await rowsFor(owner, 2);
      await first.close();
      const correctChoice = await stale.evaluate(async (current) => {
        const catalog = await window.EasyBoostReading.loadPilotCatalog();
        return catalog.sets.find(({ id, revision }) => id === current.id && revision === current.revision).task.questions[6].answer;
      }, draft.sets.find(({ kind }) => kind === 'task12_18'));
      await changeLastChoice(stale, correctChoice);
      const answer = await submitAndReadReceipt(stale);
      assert.equal(answer.status, 200);
      assert.equal(answer.receipt.conflict, true);
      assert.equal(answer.receipt.incomplete, true);
      assertExactWork(answer.receipt.work, draft);
      await assertConflictScreen(stale, 19);
      assert.match(await stale.locator('[data-reading-review-row].is-incorrect').innerText(), /Нет ответа/u);
      await capture(stale, 'accepted-incomplete-conflict');
      const restarted = await reopenAfterClose(stale, staleContext);
      await edinburgh(restarted);
      await openSavedFull(restarted, owner, draft, { incomplete: true });
      assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(before));
      const history = await report(restarted, owner);
      assert.equal(history.evidence.participationAttempts, 1);
      assert.equal(history.evidence.includedAttempts, 0);
      assert.equal((await rewards(restarted, owner)).byModule.reading || 0, 0);
      assertAcceptedFullProgress(await fullProgress(restarted, owner), 0, 0);
      await assertReadingProjection(restarted, owner, 0, 0);
    });
  });
});

test('a stale wrong answer keeps accepted 20/20 and cannot overwrite a newer full or short work', async () => {
  const owner = owners['conflict-complete'];
  await run(owner, async (first, context) => {
    await edinburgh(first);
    const draft = await fillFull(first);
    await withIsolatedFullDraft(owner, context, draft, async (stale, staleContext) => {
      const accepted = await submitAndReadReceipt(first);
      assert.equal(accepted.status, 201);
      assertExactWork(accepted.receipt.work, draft);

      await showHub(first);
      const newer = await fillFull(first);
      assert.notEqual(newer.id, draft.id);
      assert.equal((await submitAndReadReceipt(first)).status, 201);
      await showHub(first);
      await first.getByRole('button', { name: 'Начать Task 10' }).tap();
      await visible(first.locator(labels.training));
      const short = await trainingDraft(first);
      await fillTraining(first, await trainingSet(first));
      const expectedRows = await rowsFor(owner, 5);
      const legacy = await until(() => stateFrom(first, '/api/v1/progress', owner),
        (progress) => progress.readingPilot?.completedSets === 1, 'newer short progress has reached the server');
      const expectedPoints = (await rewards(first, owner)).byModule.reading;
      assert.ok(expectedPoints > 20);
      const expectedFull = await fullProgress(first, owner);
      assertAcceptedFullProgress(expectedFull, 2, 40);
      await first.close();

      const wrongChoice = (draft.answers.task12_18[6] + 1) % 4;
      await changeLastChoice(stale, wrongChoice);
      const response = await submitAndReadReceipt(stale);
      assert.equal(response.status, 200);
      assert.equal(response.receipt.conflict, true);
      assert.equal(response.receipt.incomplete, false);
      assertExactWork(response.receipt.work, draft);
      await assertConflictScreen(stale, 20);
      const restarted = await reopenAfterClose(stale, staleContext);
      await practice(restarted);
      await openSavedFull(restarted, owner, draft);
      await openSavedFull(restarted, owner, newer);
      assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(expectedRows));
      assert.deepEqual(await fullProgress(restarted, owner), expectedFull);
      const history = await report(restarted, owner);
      assert.equal(history.evidence.includedAttempts, 3);
      assert.equal(history.evidence.includedRows, 5);
      assert.equal(history.base.accuracy.correct, 47);
      assert.equal(history.base.accuracy.total, 47);
      assert.ok(history.base.recentAttempts.some((item) => item.work?.attemptId === short.id));
      assert.equal((await rewards(restarted, owner)).byModule.reading, expectedPoints);
      await assertReadingProjection(restarted, owner, 7, 47);
      assert.deepEqual((await stateFrom(restarted, '/api/v1/progress', owner)).readingPilot, legacy.readingPilot);
    });
  });
});

test('simultaneous different answers yield one whole accepted version without mixing slices', async () => {
  const owner = owners.parallel;
  await run(owner, async (first, context) => {
    await edinburgh(first);
    const shared = await fillFull(first);
    const stored = await context.storageState();
    const other = await createActiveSubscriptionPage(browser, {
      baseUrl, username: owner, jwtSecret, contextOptions: { ...contextOptions, storageState: stored },
    });
    const second = other.page;
    try {
      const otherGuard = await prepareReleaseBrowserBoundary(other.context, { applicationOrigin: baseUrl });
      await startPage(second);
      await practice(second);
      await visible(second.locator(labels.full));
      assert.deepEqual(await fullDraft(second), shared);

      const lastWrong = (shared.answers.task12_18[6] + 1) % 4;
      await changeLastChoice(second, lastWrong);
      const secondAnswers = await fullDraft(second);
      await chooseFull(first, 'task11');
      await chooseFull(first, 'task10');
      const unused = Array.from({ length: 8 }, (_, value) => value).find((value) => !shared.answers.task10.includes(value));
      await field(first, 'task10', 0).selectOption(String(unused));
      await until(() => fullDraft(first), (draft) => draft?.answers.task10[0] === unused, 'changed first answer is committed');
      await chooseFull(first, 'task11');
      await chooseFull(first, 'task12_18');
      const firstAnswers = await fullDraft(first);
      assert.notDeepEqual(firstAnswers.answers.task10, secondAnswers.answers.task10);
      assert.notDeepEqual(firstAnswers.answers.task12_18, secondAnswers.answers.task12_18);

      // Separate browser contexts preserve the real server race, even with client-side owner locks.
      let release;
      let arrivals = 0;
      const together = new Promise((resolve) => { release = resolve; });
      const deferRequest = async (route) => {
        arrivals += 1;
        if (arrivals === 2) release();
        await together;
        const response = await route.fetch();
        await route.fulfill({ response });
      };
      await first.route(fullRoute, deferRequest);
      await second.route(fullRoute, deferRequest);
      const results = await Promise.race([
        Promise.all([submitAndReadReceipt(first), submitAndReadReceipt(second)]),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error('Both real submission requests did not reach the server race')), 8_000).unref();
        }),
      ]).finally(release);
      assert.equal(arrivals, 2);
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 201]);
      const acceptedIndex = results.findIndex(({ status }) => status === 201);
      const accepted = results[acceptedIndex];
      const conflict = results[1 - acceptedIndex];
      const acceptedDraft = [firstAnswers, secondAnswers][acceptedIndex];
      assert.equal(accepted.receipt.conflict, false);
      assert.equal(conflict.receipt.conflict, true);
      assertExactWork(accepted.receipt.work, acceptedDraft);
      assertExactWork(conflict.receipt.work, acceptedDraft);
      await assertConflictScreen([first, second][1 - acceptedIndex], 19);
      const rows = await rowsFor(owner, 2);
      assertCommittedRows(rows, accepted.sent);

      const restarted = await reopenAfterClose(first, context);
      await practice(restarted);
      await openSavedFull(restarted, owner, acceptedDraft, { score: 19 });
      assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(rows));
      assert.equal((await report(restarted, owner)).evidence.includedAttempts, 1);
      assert.equal((await rewards(restarted, owner)).byModule.reading, 20);
      assertAcceptedFullProgress(await fullProgress(restarted, owner), 1, 19);
      await assertReadingProjection(restarted, owner, 3, 19);
      assert.deepEqual(otherGuard.browserFailures, []);
      assert.deepEqual(otherGuard.paidBoundaryCalls, []);
    } finally {
      await other.context.close();
    }
  });
});

test('full submit closes after the real atomic commit and recovers both original IDs', async () => {
  const owner = owners.interrupted;
  await run(owner, async (page, context) => {
    await edinburgh(page);
    const draft = await fillFull(page);
    let responseSeen;
    const firstResponse = new Promise((resolve) => { responseSeen = resolve; });
    let releaseResponse;
    const held = new Promise((resolve) => { releaseResponse = resolve; });
    await page.route(fullRoute, async (route) => {
      const { attempts } = route.request().postDataJSON();
      const response = await route.fetch();
      responseSeen({ status: response.status(), attempts, receipt: await response.json() });
      await held;
      await route.fulfill({ response }).catch(() => {});
    });
    try {
      await submitFull(page);
      const first = await Promise.race([firstResponse, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('Atomic full attempt POST was not observed on server')), 8_000).unref();
      })]);
      assert.equal(first.status, 201);
      assertExactWork(first.receipt.work, draft);
      const before = await fileRows(owner);
      assert.deepEqual(before.map((item) => item.metadata.readingSlice).sort(), ['detail', 'gist']);
      assertCommittedRows(before, first.attempts);
      const pending = await outbox(page);
      assert.equal(pending.length, 1);
      assert.equal(pending[0].id, draft.id);
      assert.equal(pending[0].receipt, undefined);
      assertCommittedRows(before, pending[0].attempts);
      assert.deepEqual(await fullDraft(page), draft, 'no successful response arrived before close');
      await page.close();
      releaseResponse();
      const reopened = await context.newPage();
      const replayResponse = reopened.waitForResponse(isAtomicPost);
      await startPage(reopened);
      await practice(reopened);
      const replay = await replayResponse;
      assert.equal(replay.status(), 200);
      const replayReceipt = await replay.json();
      assert.equal(replayReceipt.duplicate, true);
      assert.equal(replayReceipt.conflict, false);
      assertExactWork(replayReceipt.work, draft);
      const rows = await rowsFor(owner, 2);
      await openSavedFull(reopened, owner, draft);
      assert.deepEqual(orderedRows(rows), orderedRows(before));
      assertCommittedRows(rows, replay.request().postDataJSON().attempts);
      assert.equal((await report(reopened, owner)).evidence.includedAttempts, 1);
      assert.equal((await rewards(reopened, owner)).byModule.reading, 20);
      assertAcceptedFullProgress(await fullProgress(reopened, owner), 1, 20);
      assertAcceptedFullProgress(await reopened.evaluate(() => window.S.readingFullProgress), 1, 20);
    await assertReadingProjection(reopened, owner, 3, 20);
      console.log('Atomic commit stored both rows before close. The retry recovered the original receipt.');
    } finally {
      releaseResponse();
    }
  });
});

test('offline full submission survives close and flushes once after reconnect', async () => {
  const owner = owners.offline;
  await run(owner, async (page, context) => {
    await practice(page);
    const draft = await fillFull(page);
    await context.setOffline(true);
    await submitFull(page);
    await visible(page.locator(labels.result));
    assert.match(await page.locator(labels.result).innerText(), /Предварительный разбор/u);
    const pending = await outbox(page);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].id, draft.id);
    assert.equal(pending[0].receipt, undefined);
    assert.deepEqual(pending[0].attempts.map((row) => row.metadata.readingSlice).sort(), ['detail', 'gist']);
    assert.deepEqual(await fullDraft(page), draft, 'offline preview retains the frozen draft');
    assertAcceptedFullProgress(await page.evaluate(() => window.S.readingFullProgress), 0, 0);
    assert.deepEqual(await fileRows(owner), []);
    await page.close();
    await context.setOffline(false);
    const reopened = await context.newPage();
    await startPage(reopened);
    await edinburgh(reopened);
    const rows = await rowsFor(owner, 2);
    assertCommittedRows(rows, pending[0].attempts);
    await openSavedFull(reopened, owner, draft);
    assert.equal((await report(reopened, owner)).evidence.includedAttempts, 1);
    assert.equal((await rewards(reopened, owner)).byModule.reading, 20);
    assertAcceptedFullProgress(await fullProgress(reopened, owner), 1, 20);
  });
});

function refuseStorageOutbox() {
  const setItem = Storage.prototype.setItem;
  window.allowTestOutboxWrite = () => { Storage.prototype.setItem = setItem; };
  Storage.prototype.setItem = function refuseReadingOutbox(key, value) {
    if (key === 'easyboost_pending_reading_full_submissions_v1') throw new DOMException('Injected storage refusal', 'QuotaExceededError');
    return setItem.call(this, key, value);
  };
}

test('refused local outbox save retains every field after reload and retry', async () => {
  const owner = owners.refused;
  await run(owner, async (page, context) => {
    await practice(page);
    const draft = await fillFull(page);
    await page.evaluate(refuseStorageOutbox);
    await submitFull(page);
    await visible(page.locator('#r_network_state[data-network-state=error]'));
    assert.deepEqual(await fullDraft(page), draft);
    assert.deepEqual(await outbox(page), []);
    assert.deepEqual(await fileRows(owner), []);
    await capture(page, 'storage-refused');
    await page.close();
    const reopened = await context.newPage();
    await reopened.addInitScript(refuseStorageOutbox);
    await startPage(reopened);
    await edinburgh(reopened);
    await visible(reopened.locator('#r_network_state[data-network-state=error]'));
    assert.deepEqual(await fullDraft(reopened), draft);
    await reopened.evaluate(() => window.allowTestOutboxWrite());
    const retried = reopened.waitForResponse(isAtomicPost);
    await dock(reopened, 'retry-full-submit').tap();
    const response = await retried;
    assert.equal(response.status(), 201, 'retry sent both answers to the server: ' + await response.text());
    await visible(reopened.locator(labels.result));
    await visible(dock(reopened, 'full-intro'));
    await rowsFor(owner, 2);
    await openSavedFull(reopened, owner, draft);
  });
});

async function useAccount(context, owner) {
  await context.clearCookies();
  await context.addCookies([{
    url: baseUrl, name: 'eb_token', value: jwt.sign({ u: owner }, jwtSecret, { expiresIn: '1h' }),
    httpOnly: true, sameSite: 'Lax',
  }]);
  const page = await context.newPage();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const retry = page.locator('#access_gate_retry');
  const ready = page.locator('#scr1.on');
  await visible(ready.or(retry).first());
  if (await retry.isVisible()) await retry.tap();
  await visible(ready);
  await page.waitForFunction((username) => window.EasyBoostSync?.currentOwnerBinding()?.username === username, owner);
  return page;
}

test('account swap does not send or show another learner’s offline submission', async () => {
  await run(owners.first, async (page, context) => {
    await edinburgh(page);
    const draft = await fillFull(page);
    await context.setOffline(true);
    await submitFull(page);
    await visible(page.locator(labels.result));
    const pending = await outbox(page);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].id, draft.id);
    await page.close();
    await context.setOffline(false);
    const second = await useAccount(context, owners.second);
    await practice(second);
    await showHub(second);
    assert.deepEqual(await outbox(second), []);
    assert.equal(await trainingDraft(second), null);
    assert.equal(await fullDraft(second), null);
    assert.equal((await report(second, owners.second)).evidence.includedAttempts, 0);
    assert.deepEqual(await fileRows(owners.first), []);
    assert.deepEqual(await fileRows(owners.second), []);
    await second.close();
    const restored = await useAccount(context, owners.first);
    await practice(restored);
    const rows = await rowsFor(owners.first, 2);
    assertCommittedRows(rows, pending[0].attempts);
    assert.deepEqual(await fileRows(owners.second), []);
    await openSavedFull(restored, owners.first, draft);
  });
});

test('nineteen answers retain text review and history without credit for mastery', async () => {
  const owner = owners.incomplete;
  await run(owner, async (page, context) => {
    const adaptiveWrites = [];
    context.on('request', (request) => {
      if (request.method() !== 'GET' && request.url().includes('/api/v1/adaptive-learning/')) adaptiveWrites.push(request.url());
    });
    await edinburgh(page);
    const draft = await fillFull(page, { incomplete: true });
    assert.equal(draft.answers.task12_18[6], null);
    await submitFull(page, { incomplete: true });
    await visible(page.locator(labels.result));
    assert.match(await page.locator(labels.result).innerText(), /11 из 12 первичных баллов/u);
    assert.equal(await page.locator('[data-reading-review-row]').count(), 20);
    assert.equal(await page.locator('.voiceTutorTrigger').count(), 0);
    await capture(page, 'incomplete-full-result');
    const reopened = await reopenAfterClose(page, context);
    await practice(reopened);
    await openSavedFull(reopened, owner, draft, { incomplete: true });
    const history = await report(reopened, owner);
    assert.equal(history.evidence.participationAttempts, 1);
    assert.equal(history.evidence.includedAttempts, 0);
    assert.equal(history.base.accuracy, null);
    assert.equal((await rewards(reopened, owner)).byModule.reading || 0, 0);
    const locally = await reopened.evaluate(() => window.S.readingPilot);
    const progress = await stateFrom(reopened, '/api/v1/progress', owner);
    assert.equal(locally.completedSets, 0);
    assert.ok(Object.values(locally.totals).every((item) => item.correct === 0 && item.total === 0));
    assert.equal(progress.readingPilot?.completedSets ?? 0, 0);
    assertAcceptedFullProgress(progress.readingFullProgress, 0, 0);
    assertAcceptedFullProgress(await reopened.evaluate(() => window.S.readingFullProgress), 0, 0);
    assert.deepEqual(adaptiveWrites, []);
    console.log('19/20 reopened including the empty field, with 1 participation and 0 mastery credit.');
  });
});

test('two drafts keep their identities, answer and focus through both cold entry paths', async () => {
  const owner = owners.drafts;
  await run(owner, async (page, context) => {
    await edinburgh(page);
    await page.getByRole('button', { name: 'Начать Task 10' }).tap();
    const short = await setDraftChoice(page, draftModes.short, 2, 4);
    await action(page, 'hub').tap();
    await beginFull(page);
    await chooseFull(page, 'task11');
    await field(page, 'task11', 3).selectOption('2');
    const full = await until(() => fullDraft(page), (draft) => draft?.answers.task11[3] === 2
      && draft.currentPosition === 3, 'full fourth field is committed');
    assert.deepEqual(await trainingDraft(page), short);
    const ordinary = await reopenAfterClose(page, context);
    await practice(ordinary);
    await showHub(ordinary);
    await visible(dock(ordinary, 'resume-training'));
    await visible(dock(ordinary, 'resume-full'));
    await dock(ordinary, 'resume-training').tap();
    await visible(ordinary.locator(labels.training));
    assert.deepEqual(await trainingDraft(ordinary), short);
    assert.equal(await field(ordinary, 'task10', 2).inputValue(), '4');
    assert.equal(await field(ordinary, 'task10', 2).evaluate((element) => document.activeElement === element), true);
    const workshop = await reopenAfterClose(ordinary, context);
    await edinburgh(workshop);
    await showHub(workshop);
    await visible(dock(workshop, 'resume-training'));
    await dock(workshop, 'resume-full').tap();
    await visible(workshop.locator(labels.full));
    assert.deepEqual(await fullDraft(workshop), full);
    assert.equal(await field(workshop, 'task11', 3).inputValue(), '2');
    assert.equal(await field(workshop, 'task11', 3).evaluate((element) => document.activeElement === element), true);
    assert.deepEqual(await trainingDraft(workshop), short);
    await action(workshop, 'hub').tap();
    await capture(workshop, 'resume-both-drafts');
  });
});

test('short replacement requires consent and preserves both drafts on cancel and cold continuation', async () => {
  const owner = owners['replace-short'];
  await run(owner, async (first, context) => {
    await edinburgh(first);
    await first.getByRole('button', { name: 'Начать Task 10' }).tap();
    const initialShort = await setDraftChoice(first, draftModes.short, 2, 4);
    await showHub(first);
    await beginFull(first);
    await chooseFull(first, 'task11');
    await field(first, 'task11', 3).selectOption('2');
    const initialFull = await until(() => fullDraft(first), (draft) => draft?.answers.task11[3] === 2
      && draft.currentPosition === 3, 'full fourth field is committed');
    await showHub(first);

    const launchNext = (page) => page.getByRole('button', { name: 'Начать Task 11', exact: true });
    const confirmation = (page) => page.getByRole('dialog', { name: 'Есть незавершённая тренировка' });
    await launchNext(first).tap();
    await visible(confirmation(first));
    await capture(first, 'short-draft-replacement');
    await confirmation(first).locator(action(first, 'cancel-training-replacement')).tap();
    await visible(first.locator(labels.hub));
    await confirmation(first).waitFor({ state: 'hidden', timeout: 8_000 });
    assert.deepEqual(await trainingDraft(first), initialShort);
    assert.deepEqual(await fullDraft(first), initialFull);

    const restarted = await reopenAfterClose(first, context);
    await practice(restarted);
    await showHub(restarted);
    assert.deepEqual(await trainingDraft(restarted), initialShort);
    assert.deepEqual(await fullDraft(restarted), initialFull);
    await launchNext(restarted).tap();
    await visible(confirmation(restarted));
    await confirmation(restarted).locator(action(restarted, 'continue-saved-training')).tap();
    await visible(field(restarted, 'task10', 2));
    assert.equal(await field(restarted, 'task10', 2).inputValue(), '4');
    assert.equal(await field(restarted, 'task10', 2).evaluate((element) => document.activeElement === element), true);
    assert.deepEqual(await trainingDraft(restarted), initialShort);
    assert.deepEqual(await fullDraft(restarted), initialFull);

    await showHub(restarted);
    await launchNext(restarted).tap();
    await visible(confirmation(restarted));
    await confirmation(restarted).locator(action(restarted, 'replace-saved-training')).tap();
    await visible(restarted.locator('#r_area .reading-practice [data-reading-kind=task11]'));
    const replacement = await trainingDraft(restarted);
    assert.notEqual(replacement.id, initialShort.id);
    assert.match(replacement.set.id, /^reading-pilot-v1\.task11\./u);
    assert.deepEqual(replacement.answers, Array(6).fill(null));
    assert.equal(replacement.position, 0);
    assert.deepEqual(await fullDraft(restarted), initialFull);

    const coldReplacement = await reopenAfterClose(restarted, context);
    await edinburgh(coldReplacement);
    await showHub(coldReplacement);
    assert.deepEqual(await trainingDraft(coldReplacement), replacement);
    assert.deepEqual(await fullDraft(coldReplacement), initialFull);
    assert.deepEqual(await fileRows(owner), []);
  });
});

const draftModes = {
  full: {
    screen: labels.full, begin: beginFull, read: fullDraft, choices: (draft) => draft.answers.task10,
    position: (draft) => draft.currentPosition,
  },
  short: {
    screen: labels.training,
    begin: (page) => page.getByRole('button', { name: 'Начать Task 10' }).tap(),
    read: trainingDraft, choices: (draft) => draft.answers, position: (draft) => draft.position,
  },
};

async function setDraftChoice(page, mode, position, value) {
  await field(page, 'task10', position).selectOption(String(value));
  return until(() => mode.read(page), (draft) => draft && mode.choices(draft)[position] === value
    && mode.position(draft) === position, 'the answer and its position are persisted');
}

async function prepareDraftTabs(stale, context, mode) {
  await edinburgh(stale);
  await mode.begin(stale);
  const first = await setDraftChoice(stale, mode, 0, 3);
  const active = await context.newPage();
  await startPage(active);
  await practice(active);
  await visible(active.locator(mode.screen));
  assert.deepEqual(await mode.read(active), first);
  return { active, first };
}

async function addThreeChoices(page, mode) {
  let latest;
  for (const [position, value] of [[1, 0], [2, 1], [3, 2]]) latest = await setDraftChoice(page, mode, position, value);
  assert.deepEqual(mode.choices(latest), [3, 0, 1, 2, null, null, null]);
  return latest;
}

async function goBackToEdinburghMap(page) {
  await page.locator(labels.back).tap();
  await visible(page.locator('#aisy-workshop.on [data-workshop-stage=map]'));
}

async function assertFocusedChoice(page, kind, position, answer) {
  const control = field(page, kind, position);
  await visible(control);
  assert.equal(await control.inputValue(), String(answer));
  assert.equal(await control.evaluate((element) => document.activeElement === element), true,
    'focus follows the latest saved position');
}

async function assertDraftConflict(page) {
  const note = page.locator('#r_network_state[data-network-state=draft-conflict]');
  await visible(note);
  assert.match(await note.innerText(), /В другой вкладке сохранена более свежая версия/u);
}

test('idle full timer, ordinary save and Back cannot replace newer choices or position', async () => {
  await run(owners['idle-full'], async (stale, context) => {
    const mode = draftModes.full;
    const { active, first } = await prepareDraftTabs(stale, context, mode);
    const latest = await addThreeChoices(active, mode);
    assert.equal(latest.id, first.id);
    await active.close();
    // Let the older tab's one-second timer pass before its ordinary save and route pause.
    await stale.waitForTimeout(1_800);
    await stale.evaluate(() => window.save());
    await goBackToEdinburghMap(stale);
    const cold = await reopenAfterClose(stale, context);
    await practice(cold);
    await visible(cold.locator(mode.screen));
    assert.deepEqual(await mode.read(cold), latest);
    await assertFocusedChoice(cold, 'task10', 3, 2);
  });
});

test('idle short Back cannot erase newer choices, position or successful translation help', async () => {
  const owner = owners['idle-short'];
  await run(owner, async (stale, context) => {
    await installDictionaryResponse(context, owner, { failure: false });
    const mode = draftModes.short;
    const { active, first } = await prepareDraftTabs(stale, context, mode);
    const latest = await addThreeChoices(active, mode);
    assert.equal(latest.id, first.id);
    const set = await trainingSet(active);
    await translation(active, await significantWord(active, set), 'online');
    await active.locator('#r_pop_close').tap();
    await active.waitForFunction(() => window.S.readingTrainingDraft?.evidence.helpUsed === true);
    await active.close();
    await goBackToEdinburghMap(stale);
    const cold = await reopenAfterClose(stale, context);
    await practice(cold);
    await visible(cold.locator(mode.screen));
    assert.deepEqual(await mode.read(cold), latest);
    await assertFocusedChoice(cold, 'task10', 3, 2);
    assert.equal(await cold.evaluate(() => window.S.readingTrainingDraft.evidence.helpUsed), true);
    await fillTraining(cold, set);
    const before = await until(() => report(cold, owner), (current) => current.evidence.includedAttempts === 1,
      'the short attempt reached the report after reload');
    assert.equal(before.evidence.independentAttempts, 0);
    assert.equal(before.evidence.assistedAttempts, 1);
    assert.equal((await rowsFor(owner, 1))[0].id, latest.id);
  });
});

for (const [name, mode] of Object.entries(draftModes)) {
  test('an active stale ' + name + ' edit restores the latest answers before a deliberate retry', async () => {
    await run(owners['active-' + name], async (stale, context) => {
      const { active, first } = await prepareDraftTabs(stale, context, mode);
      const latest = await addThreeChoices(active, mode);
      await active.close();
      assert.equal(latest.id, first.id);

      await field(stale, 'task10', 1).selectOption('5');
      await assertDraftConflict(stale);
      assert.deepEqual(await mode.read(stale), latest);
      await assertFocusedChoice(stale, 'task10', 3, 2);
      await capture(stale, 'draft-conflict-' + name);

      const retried = await setDraftChoice(stale, mode, 1, 5);
      assert.equal(retried.id, latest.id);
      assert.deepEqual(mode.choices(retried), [3, 5, 1, 2, null, null, null]);
      const cold = await reopenAfterClose(stale, context);
      await practice(cold);
      await visible(cold.locator(mode.screen));
      assert.deepEqual(await mode.read(cold), retried);
      await assertFocusedChoice(cold, 'task10', 1, 5);
    });
  });
}

test('a submitted full draft cannot reappear through submission, ordinary save or Back in its other tab', async () => {
  const owner = owners['retired-full'];
  await run(owner, async (stale, context) => {
    await edinburgh(stale);
    const first = await fillFull(stale);
    const active = await context.newPage();
    await startPage(active);
    await practice(active);
    await visible(active.locator(labels.full));
    assert.deepEqual(await fullDraft(active), first);
    const wrongChoice = (first.answers.task12_18[6] + 1) % 4;
    await changeLastChoice(active, wrongChoice);
    const edited = await until(() => fullDraft(active), (draft) => draft?.answers.task12_18[6] === wrongChoice,
      'the second tab persists its own answer');
    assert.equal(edited.id, first.id);
    const accepted = await submitAndReadReceipt(active);
    assert.equal(accepted.status, 201);
    assertExactWork(accepted.receipt.work, edited);
    const rows = await rowsFor(owner, 2);
    await active.close();
    await stale.waitForTimeout(1_200);
    const attempted = [];
    stale.on('request', (request) => {
      if (request.method() === 'POST' && new URL(request.url()).pathname === fullEndpoint) attempted.push(request.postDataJSON());
    });
    await submitFull(stale);
    await assertDraftConflict(stale);
    await stale.evaluate(() => window.save());
    await goBackToEdinburghMap(stale);
    const cold = await reopenAfterClose(stale, context);
    await practice(cold);
    await visible(cold.locator(labels.hub));
    assert.equal(await fullDraft(cold), null);
    await openSavedFull(cold, owner, edited, { score: 19 });
    assert.deepEqual(attempted, []);
    assert.deepEqual(orderedRows(await fileRows(owner)), orderedRows(rows));
    assert.equal((await report(cold, owner)).evidence.includedAttempts, 1);
    assert.equal((await rewards(cold, owner)).byModule.reading, 20);
    await assertReadingProjection(cold, owner, 3, 19);
  });
});

test('a replaced short draft cannot reappear through writes from its other tab', async () => {
  await run(owners['retired-short'], async (stale, context) => {
    const { active, first } = await prepareDraftTabs(stale, context, draftModes.short);
    await showHub(active);
    await active.getByRole('button', { name: 'Начать Task 11', exact: true }).tap();
    const dialog = active.getByRole('dialog', { name: 'Есть незавершённая тренировка' });
    await visible(dialog);
    await dialog.locator(action(active, 'replace-saved-training')).tap();
    const field2 = field(active, 'task11', 2);
    await visible(field2);
    await field2.selectOption('4');
    const replacement = await until(() => trainingDraft(active), (draft) => draft?.answers[2] === 4,
      'replacement stores its answer before the old tab acts');
    assert.notEqual(replacement.id, first.id);
    assert.equal(replacement.position, 2);
    await active.close();

    await field(stale, 'task10', 1).selectOption('5');
    await assertDraftConflict(stale);
    assert.deepEqual(await trainingDraft(stale), replacement);
    await stale.evaluate(() => window.save());
    await goBackToEdinburghMap(stale);
    const cold = await reopenAfterClose(stale, context);
    await practice(cold);
    await visible(cold.locator(labels.training));
    assert.deepEqual(await trainingDraft(cold), replacement);
    await assertFocusedChoice(cold, 'task11', 2, 4);
  });
});

async function significantWord(page, set) {
  const word = await page.locator('#r_area .reading-word').evaluateAll((buttons, evidence) => {
    for (const button of buttons) {
      const word = button.dataset.w;
      if (!/^[a-z]{6,}$/iu.test(word)) continue;
      const context = decodeURIComponent(button.dataset.context || '').toLowerCase();
      if (evidence.some((quote) => context.includes(quote.toLowerCase())
        && quote.toLowerCase().split(/[^a-z]+/u).includes(word))) {
        return { word, encodedContext: button.dataset.context };
      }
    }
    return null;
  }, set.task.evidence.map(({ quote }) => quote));
  assert.ok(word, 'a word in the exact proof and its corresponding passage must be clickable');
  return page.locator('#r_area .reading-word[data-w="' + word.word + '"][data-context="' + word.encodedContext + '"]').first();
}

async function installDictionaryResponse(context, owner, currentState) {
  await context.route('**/api/v1/ai/generate-content', async (route) => {
    const payload = route.request().postDataJSON();
    if (payload.operation !== 'dictionary_lookup') return route.fallback();
    if (currentState.failure) {
      return route.fulfill({ status: 422, json: { error: { code: 'VALIDATION_ERROR', message: 'Synthetic rejection' } } });
    }
    return route.fulfill({
      status: 200, headers: { 'X-EasyBoost-Response-Owner': owner },
      json: { data: { tr: 'тестовый перевод', ipa: '', source: 'core' } },
    });
  });
}

async function translation(page, word, state) {
  await word.tap();
  await visible(page.locator('#r_pop[open][data-lookup-state=' + state + ']'));
}

async function submitUnchangedTraining(page, owner) {
  const set = await trainingSet(page);
  await fillTraining(page, set);
  return until(() => report(page, owner), (current) => current.evidence.includedAttempts !== 0, 'training is in report');
}

test('successful in-text translation survives reload as help, failed and post-result requests do not', async () => {
  const owner = owners.help;
  await run(owner, async (page, context) => {
    const state = { failure: false };
    await installDictionaryResponse(context, owner, state);
    await edinburgh(page);
    await page.getByRole('button', { name: 'Начать Task 10' }).tap();
    const prepared = await trainingSet(page);
    const meaningful = await significantWord(page, prepared);
    await translation(page, meaningful, 'online');
    assert.equal(await page.locator('#r_tr').innerText(), 'тестовый перевод');
    await page.locator('#r_pop_close').tap();
    const resumed = await reopenAfterClose(page, context);
    await practice(resumed);
    await visible(resumed.locator(labels.training));
    const firstId = (await trainingDraft(resumed)).id;
    const assisted = await submitUnchangedTraining(resumed, owner);
    assert.equal(assisted.evidence.independentAttempts, 0);
    assert.equal(assisted.evidence.assistedAttempts, 1);
    await dock(resumed, 'repeat').tap();
    await visible(resumed.locator(labels.training));
    const second = await trainingSet(resumed);
    const secondId = (await trainingDraft(resumed)).id;
    state.failure = true;
    await translation(resumed, await significantWord(resumed, second), 'error');
    await resumed.locator('#r_pop_close').tap();
    await fillTraining(resumed, second);
    const after = await until(() => report(resumed, owner), (current) => current.evidence.includedAttempts === 2, 'second work is in report');
    assert.equal(after.evidence.independentAttempts, 1);
    assert.equal(after.evidence.assistedAttempts, 1);
    state.failure = false;
    await translation(resumed, resumed.locator('[data-reading-review-row] .reading-word').first(), 'online');
    await resumed.locator('#r_pop_close').tap();
    const reloaded = await reopenAfterClose(resumed, context);
    await practice(reloaded);
    await showHub(reloaded);
    const nested = await report(reloaded, owner);
    assert.equal(nested.evidence.independentAttempts, 1);
    assert.equal(nested.evidence.assistedAttempts, 1);
    const rows = await rowsFor(owner, 2);
    assert.equal(rows.find((row) => row.id === firstId).metadata.helpUsed, true);
    assert.equal(rows.find((row) => row.id === secondId).metadata.helpUsed, false);
  });
});

async function dictionaryVisit(page, word, returnAction) {
  await word.scrollIntoViewIfNeeded();
  const before = await word.evaluate((element) => element.getBoundingClientRect().top);
  await translation(page, word, 'online');
  await action(page, 'goto-dictionary').tap();
  await visible(page.locator('#scr2.on'));
  await returnAction();
  await visible(page.locator(labels.training));
  const restored = await word.evaluate((element) => ({
    top: element.getBoundingClientRect().top, focused: document.activeElement === element,
  }));
  assert.equal(restored.focused, true);
  assert.ok(Math.abs(before - restored.top) <= 8);
  assert.equal(await page.locator(labels.back).getAttribute('aria-label'), 'Назад к карте');
}

test('dictionary uses both browser and Aisy Back and retains Edinburgh history', async () => {
  const owner = owners.dictionary;
  await run(owner, async (page, context) => {
    await installDictionaryResponse(context, owner, { failure: false });
    await edinburgh(page);
    await page.getByRole('button', { name: 'Начать Task 10' }).tap();
    const sameWord = () => page.locator('#r_area .reading-field-card').nth(3).locator('.reading-word').nth(2);
    await dictionaryVisit(page, sameWord(), () => page.locator(labels.back).tap());
    await dictionaryVisit(page, sameWord(), () => page.goBack());
    await page.goBack();
    await visible(page.locator('#aisy-workshop.on [data-workshop-stage=map]'));
    await page.getByRole('button', { name: 'Эдинбург — Чтение' }).locator('.atlas-interactive-label').tap();
    await visible(page.locator(labels.training));
    await capture(page, 'edinburgh-returned-after-dictionary');
  });
});

test('a saved word survives immediate restart with a delayed, uncommitted POST', async () => {
  const owner = owners.word;
  await run(owner, async (page, context) => {
    await installDictionaryResponse(context, owner, { failure: false });
    await edinburgh(page);
    await page.getByRole('button', { name: 'Начать Task 10' }).tap();
    let requestObserved;
    const observing = new Promise((resolve) => { requestObserved = resolve; });
    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/v1/progress/modules', async (route) => {
      const attempted = route.request().postDataJSON();
      if (!attempted?.modules?.personalWords?.length) return route.fallback();
      requestObserved(attempted.modules.personalWords);
      await blocked;
      await route.abort().catch(() => {});
    });
    try {
      const word = page.locator('#r_area .reading-field-card').nth(3).locator('.reading-word').nth(2);
      const value = await word.getAttribute('data-w');
      await translation(page, word, 'online');
      await page.getByRole('button', { name: '+ Учить', exact: true }).tap();
      const attempted = await Promise.race([observing, new Promise((_, reject) => {
        setTimeout(() => reject(new Error('personal words POST was not attempted')), 8_000).unref();
      })]);
      assert.ok(attempted.some((card) => card.word === value));
      const before = await stateFrom(page, '/api/v1/progress', owner);
      assert.equal((before.personalWords || []).some((card) => card.word === value), false);
      const restarted = await reopenAfterClose(page, context);
      release();
      await restarted.waitForFunction((token) => window.S.personalWords.some((card) => card.word === token), value);
      const synced = await until(() => stateFrom(restarted, '/api/v1/progress', owner),
        (progress) => (progress.personalWords || []).some((card) => card.word === value), 'saved word reached the real server on retry');
      assert.equal(synced.personalWords.filter((card) => card.word === value).length, 1);
    } finally {
      release();
    }
  });
});

test('saved-work table remains legible at 375 CSS pixels', async () => {
  const owner = owners.table;
  await run(owner, async (page) => {
    await practice(page);
    await showHub(page);
    await page.getByRole('button', { name: 'Начать Task 10' }).tap();
    await fillTraining(page, await trainingSet(page));
    await rowsFor(owner, 1);
    await action(page, 'hub').tap();
    const recent = page.getByRole('table', { name: 'Последние сохранённые попытки' });
    await visible(recent);
    await recent.scrollIntoViewIfNeeded();
    await capture(page, 'reading-history-375px');
    const widths = await recent.evaluate((table) => {
      const nodes = [...table.querySelectorAll('thead th, tbody td:last-child')];
      return nodes.map((node) => {
        const range = document.createRange();
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const tokens = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          for (const match of text.data.matchAll(/[А-Яа-яЁё]+/gu)) {
            range.setStart(text, match.index);
            range.setEnd(text, match.index + match[0].length);
            tokens.push({ word: match[0], pieces: range.getClientRects().length });
          }
        }
        return tokens;
      }).flat();
    });
    for (const label of ['Результат', 'Время', 'самостоятельно']) {
      const layout = widths.find(({ word }) => word === label);
      assert.ok(layout, label + ' is present');
      assert.equal(layout.pieces, 1, label + ' fits on one line');
    }
    assert.ok(await page.locator('[data-reading-action=open-history]').first().isVisible());
    assert.equal(await page.locator(labels.screen).evaluate((screen) => Math.max(0, screen.scrollWidth - screen.clientWidth)), 0);
  });
});
