import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { mergePersonalVocabularyCard } from '../public/vocabulary-domain.js';
import { createVocabularySnapshot } from '../public/vocabulary-runner.js';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady } from './browser-server-harness.js';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';

const project = fileURLToPath(new URL('..', import.meta.url));
const owner = 'vocabulary-release-learner';
const secret = 'vocabulary-release-test-only-secret-32';
const manifest = await fs.readFile(new URL('../dist/public/asset-manifest.json', import.meta.url), 'utf8')
  .then(JSON.parse, (error) => { if (error.code !== 'ENOENT') throw error; });

function modulePath(name) { return '/' + (manifest?.modules[name] ?? name); }

async function openLearner(t) {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-words-r3-'));
  let child;
  let browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      await stopProcess(child);
      await fs.rm(temporary, { recursive: true, force: true });
    }
  });
  const dataFile = path.join(temporary, 'data.json');
  await fs.writeFile(dataFile, JSON.stringify({
    users: { [owner]: { created: Date.now(), sub_until: Date.now() + 86400000,
      privacy_consent: { text_processing: true, voice_processing: false, policy_version: '2026-08-26-vk-id-v1' } } },
    progress: { [owner]: {} },
  }));
  const baseUrl = 'http://127.0.0.1:' + await availablePort();
  const output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: project, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(baseUrl).port, APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: secret, ADAPTIVE_LEARNING_ENABLED: 'false' }) });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const harness = await createActiveSubscriptionPage(browser, { baseUrl, username: owner, jwtSecret: secret,
    contextOptions: { viewport: { width: 390, height: 844 }, serviceWorkers: 'block' } });
  const requested = [];
  harness.page.on('request', (request) => requested.push(new URL(request.url()).pathname));
  await harness.page.goto(baseUrl, { waitUntil: 'networkidle' });
  await harness.page.locator('#scr1.on').waitFor();
  return { ...harness, requested };
}

test('reconnect durably acknowledges the original vocabulary summary before Words loads', async (t) => {
  const { page, context, requested } = await openLearner(t);
  await page.getByRole('navigation', { name: 'Основные разделы' }).getByRole('button', { name: 'Прогресс' }).click();
  await page.locator('#scr10.on').waitFor();
  await page.getByRole('navigation', { name: 'Основные разделы' }).getByRole('button', { name: 'Сегодня' }).click();
  await page.locator('#scr1.on').waitFor();
  const binding = await page.evaluate(() => window.currentOwnerBinding());
  const sessionId = 'c1100000-0000-4000-8000-000000000001';
  const attemptId = 'c1100000-0000-4000-8000-000000000002';
  const blockId = 'asb_c110000000000001_01';
  const breakId = 'asb_c110000000000001_02';
  const activityId = 'vocabulary_productive_topic_1';
  const startedAt = Date.now() - 15000;
  const task = { word: 'reliable', mode: 'english_production', introduced: false, reviewed: false };
  const runner = createVocabularySnapshot({
    sessionId: attemptId, startedAt, queue: [{ id: 'release-task', ...task }], index: 1, phase: 'summary',
    events: [{ ...task, outcome: 'correct', independentSuccess: true }], summarySaved: true,
    adaptiveMode: 'english_production', adaptiveActivity: activityId, planBlockKey: sessionId + '/' + blockId,
  }, { owner: binding, catalog: [{ w: 'reliable', tr: 'надёжный', ex: 'A reliable friend.' }] });
  assert.ok(runner, 'the saved learner summary must pass the production snapshot validator');
  const runtimeKey = 'easyboost.adaptive.execution.v1:' + encodeURIComponent(owner) + ':g' + binding.generation;
  const active = {
    sessionId, blockId, module: 'vocabulary', activityId, contentRef: 'builtin:vocabulary:active-recall:topic:1:productive:v1',
    evidenceContext: 'planned_practice', executionClaim: 'local_browser_fixture_claim_1234567890',
    claimExpiresAt: startedAt + 3600000, expectedRevision: 1, startedAt,
    pending: { phase: 'advance', advanceKey: 'c1100000-0000-4000-8000-000000000003', attempt: { type: 'module', id: attemptId } },
  };
  const completedBlockIds = [];
  await page.route('**/api/v1/adaptive-learning/sessions/' + sessionId + '/advance', (route) => {
    const { blockId, attempt } = route.request().postDataJSON();
    completedBlockIds.push(blockId);
    return route.fulfill({ json: {
      session: { id: sessionId, blocks: [] },
      execution: { revision: completedBlockIds.length + 1 },
      completedBlock: { blockId, module: attempt ? 'vocabulary' : 'break', activityId, attempt },
    }, headers: { 'x-easyboost-response-owner': owner } });
  });
  await context.setOffline(true);
  await page.evaluate(({ runner, runtimeKey, active }) => {
    window.S.vocabularyRunner = runner;
    if (!window.save({ wordWorkflowWrite: true })) throw new Error('Cannot seed the saved learner summary');
    localStorage.setItem(runtimeKey, JSON.stringify({
      version: 4, owner: runner.owner.username, ownerGeneration: runner.owner.generation,
      runtimeId: 'c1100000-0000-4000-8000-000000000004', revision: 1, savedAt: Date.now(),
      active, control: null, lastResult: null,
    }));
  }, { runner, runtimeKey, active });
  await context.setOffline(false);
  await page.waitForFunction(({ runtimeKey, blockId }) =>
    JSON.parse(localStorage.getItem(runtimeKey))?.lastResult?.completedBlock?.blockId === blockId, { runtimeKey, blockId });
  await page.evaluate(async ({ path, breakId, sessionId }) => {
    const { advanceAdaptiveBreak } = await import(path);
    await advanceAdaptiveBreak({ id: sessionId }, { id: breakId, kind: 'break' }, { revision: 2 });
  }, { path: modulePath('adaptive-session-runtime.js'), breakId, sessionId });
  assert.deepEqual(completedBlockIds, [blockId, breakId]);
  const observed = await page.evaluate(({ runtimeKey, binding }) => ({
    runner: window.EasyBoostStore.loadLocal(binding.username, binding.generation).vocabularyRunner,
    lastBlock: JSON.parse(localStorage.getItem(runtimeKey)).lastResult.completedBlock.blockId,
    rendered: typeof window.wResumePractice === 'function',
  }), { runtimeKey, binding });
  assert.equal(observed.lastBlock, breakId);
  assert.equal(observed.rendered, false);
  assert.ok(!requested.includes(modulePath('screens/words-runtime.js')), 'Words renderer never loaded during reconnect');
  assert.equal(observed.runner.sessionId, attemptId);
  assert.deepEqual(observed.runner.owner, binding);
  assert.equal(observed.runner.moduleAttemptReported, true, 'the original summary is durably marked confirmed');
  assert.equal(observed.runner.adaptiveReported, true);
});


test('Reading freezes a legacy queue before it edits an existing personal word', async (t) => {
  const priorExample = 'The volunteer helped at the weekend.';
  const personalWord = mergePersonalVocabularyCard(null, { word: 'volunteer', translation: 'доброволец',
    context: { source: 'lookup', origin: 'other', text: priorExample } });
  const { page } = await openLearner(t);
  assert.equal(await page.evaluate((card) => window.save({ readingWordEdit: { card } }), personalWord), true);
  await openPracticeSkill(page, 'vocabulary');
  await page.locator('#w_home_title').waitFor();
  await page.evaluate(() => window.wShowMyWords());
  await page.getByRole('button', { name: 'Тренировать мои слова' }).click();
  await page.locator('#w_session_title').waitFor();
  const original = await page.evaluate(() => {
    const snapshot = window.S.vocabularyRunner;
    const { catalog, ...legacy } = snapshot;
    window.S.vocabularyRunner = { ...legacy, schemaVersion: 1 };
    if (!window.save({ wordWorkflowWrite: true })) throw new Error('Cannot seed the legacy snapshot');
    return snapshot;
  });
  assert.equal(original.queue[0].word, 'volunteer');
  assert.equal(original.catalog.find((card) => card.w === 'volunteer').ex, priorExample);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor();
  assert.equal(await page.evaluate(() => window.S.vocabularyRunner.schemaVersion), 1);

  await page.route('**/api/v1/ai/generate-content', async (route) => {
    if (route.request().postDataJSON().word !== 'volunteer') return route.continue();
    return route.fulfill({ json: { data: { tr: 'работать волонтёром' } },
      headers: { 'x-easyboost-response-owner': owner } });
  });
  await openPracticeSkill(page, 'reading');
  await page.getByRole('heading', { name: 'Каталог чтения' }).waitFor();
  await page.evaluate(async () => {
    const catalog = await window.EasyBoostReading.loadPilotCatalog();
    let history = window.S.readingPilot.history;
    for (const [index, set] of catalog.sets.filter((item) =>
      item.kind === 'task10' && item.id !== 'reading-pilot-v1.task10.school-volunteers').entries()) {
      history = window.EasyBoostReading.recordAttempt(window.currentOwnerBinding().username, history, set, {
        attemptId: 'legacy-reading-fixture-' + index, score: 7, maxScore: 7,
        attemptedAt: 1700000000000 + index, durationMs: 1, source: 'catalog',
      });
    }
    window.S.readingPilot.history = history;
  });
  await page.getByRole('button', { name: 'Начать Task 10' }).press('Enter');
  await page.locator('#r_area button[data-w="volunteer"]').first().press('Enter');
  const popover = page.locator('#r_pop[open][data-lookup-state="online"]');
  await popover.waitFor();
  assert.equal(await page.evaluate(() => typeof window.wResumePractice), 'undefined');
  await popover.getByRole('button', { name: '+ Учить', exact: true }).press('Enter');
  await page.locator('#r_pop').waitFor({ state: 'hidden' });
  const after = await page.evaluate(() => {
    const binding = window.currentOwnerBinding();
    return {
      card: window.S.personalWords.find((card) => card.word === 'volunteer'),
      frozen: window.EasyBoostStore.loadLocal(binding.username, binding.generation).vocabularyRunner,
    };
  });
  assert.ok(after.card.contexts.some((context) => context.source === 'reading'), 'Reading actually edited the existing word');
  assert.equal(after.frozen.schemaVersion, 2, 'the legacy snapshot is frozen before the card changes');
  assert.deepEqual(after.frozen, original);
  await page.locator('#aisy-shell-back').click();
  await openPracticeSkill(page, 'vocabulary');
  await page.getByRole('button', { name: 'Продолжить тренировку', exact: true }).click();
  await page.locator('#w_session_title').waitFor();
  const resumed = await page.evaluate(() => window.S.vocabularyRunner);
  assert.equal(resumed.sessionId, original.sessionId);
  assert.deepEqual(resumed.owner, original.owner);
  assert.deepEqual(resumed.queue, original.queue);
  assert.deepEqual(resumed.catalog, original.catalog);
});

function holdModule(path) {
  let started;
  let release;
  const requested = new Promise((resolve) => { started = resolve; });
  const ready = new Promise((resolve) => { release = resolve; });
  return { path, requested, release, intercept: async (route) => {
    started();
    await ready;
    return route.continue();
  } };
}

test('a late album load cannot commit ahead of a newer pending navigation', { timeout: 20000 }, async (t) => {
  const { page } = await openLearner(t);
  await page.locator('#aisy-shell-profile').click();
  await page.locator('#scr11.on #profile_achievements').waitFor();
  const album = holdModule(modulePath('screens/words-runtime.js'));
  const practice = holdModule(modulePath('screens/practice.js'));
  await page.route((url) => url.pathname === album.path, album.intercept);
  await page.route((url) => url.pathname === practice.path, practice.intercept);
  let interim;
  try {
    await page.locator('#profile_achievements').click();
    await album.requested;
    await page.getByRole('navigation', { name: 'Основные разделы' }).getByRole('button', { name: 'Практика' }).click();
    await practice.requested;
    album.release();
    await page.waitForFunction(() => typeof window.wResumePractice === 'function');
    interim = await page.evaluate(() => window.cur());
  } finally {
    album.release();
    practice.release();
  }
  assert.equal(interim, 'scr11', 'the original screen stays visible while the newer route is pending');
  await page.locator('#aisy-practice.on').waitFor();
  await page.locator('#aisy-shell-profile').click();
  await page.locator('#scr11.on #profile_achievements').click();
  await page.locator('#scr17.on').waitFor();
  await page.getByRole('button', { name: '← К профилю' }).click();
  await page.locator('#scr11.on').waitFor();
  await page.locator('#aisy-shell-profile-back').click();
  await page.locator('#aisy-practice.on').waitFor();
});
