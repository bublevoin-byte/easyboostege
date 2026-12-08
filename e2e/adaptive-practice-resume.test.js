import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';

const username = 'adaptive-practice-learner';
const jwtSecret = 'adaptive-practice-test-fixture-secret-only';
const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const binding = {
  sessionId: '00000000-0000-4000-8000-000000000001',
  blockId: 'asb_aaaaaaaaaaaaaaaa_01',
  expectedRevision: 1,
};
const blockKey = binding.sessionId + '/' + binding.blockId;

async function navigate(page, screen) {
  await page.evaluate((id) => window.tab(id), screen);
  await page.locator('#' + screen + '.on').waitFor();
}
async function reenter(page, screen) {
  await navigate(page, 'scr1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#scr1.on').waitFor();
  await navigate(page, screen);
}

let browser;
let server;
const temporaryRoot = await fs.realpath(os.tmpdir());
const directory = await fs.mkdtemp(path.join(temporaryRoot, 'aisy-adaptive-practice-'));
try {
  const port = await availablePort();
  const baseUrl = 'http://127.0.0.1:' + port;
  const dataFile = path.join(directory, 'data.json');
  const now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: {
      [username]: {
        created: now, sub_until: now + 86_400_000,
        privacy_consent: {
          text_processing: true, voice_processing: true,
          policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString(),
        },
      },
    },
    progress: { [username]: {} },
  }));
  const logs = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: projectDirectory,
    env: createReleaseServerEnvironment({
      NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, JWT_SECRET: jwtSecret,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile,
      ADAPTIVE_LEARNING_ENABLED: 'true', VOICE_TUTOR_ENABLED: 'false',
    }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (data) => logs.push(data.toString()));
  server.stderr.on('data', (data) => logs.push(data.toString()));
  await waitForReady(baseUrl, server, logs);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  const { page } = await createActiveSubscriptionPage(browser, {
    baseUrl, username, jwtSecret, contextOptions: { viewport: { width: 390, height: 844 } },
  });
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.locator('#scr1.on').waitFor();
  await navigate(page, 'scr2');
  const openWords = (target) => page.evaluate((adaptiveBinding) =>
    window.launchVocabularyPractice('lexical_choice', 1, { adaptiveBinding }), target);
  assert.equal(await openWords(binding), true);
  await page.locator('[onclick^="wCompleteIntroduction("]').first().click();
  const savedWords = await page.evaluate(() => window.S.vocabularyRunner);
  assert.ok(savedWords.index > 0);
  await reenter(page, 'scr2');
  assert.equal(await openWords(binding), true);
  const resumedWords = await page.evaluate(() => window.S.vocabularyRunner);
  assert.equal(resumedWords.sessionId, savedWords.sessionId);
  assert.equal(resumedWords.index, savedWords.index);
  assert.equal(resumedWords.planBlockKey, blockKey);
  assert.equal(await openWords({ ...binding, blockId: 'asb_aaaaaaaaaaaaaaaa_02' }), true);
  const nextWords = await page.evaluate(() => window.S.vocabularyRunner);
  assert.notEqual(nextWords.sessionId, savedWords.sessionId);
  assert.equal(nextWords.index, 0);
  console.log('Words: same lesson and question after reload, new block creates a different lesson');

  await navigate(page, 'scr3');
  const openGrammar = () => page.evaluate((adaptiveBinding) =>
    window.launchGrammarExam('builtin:exam:grammar:19-24:v1', { adaptiveBinding }), binding);
  assert.equal(await openGrammar(), true);
  await page.locator('#g_ex_0').fill('saved-grammar-answer');
  const savedGrammar = await page.evaluate(() => window.S.grammarRunner);
  await reenter(page, 'scr3');
  assert.equal(await openGrammar(), true);
  const resumedGrammar = await page.evaluate(() => window.S.grammarRunner);
  assert.equal(resumedGrammar.sessionId, savedGrammar.sessionId);
  assert.equal(resumedGrammar.formId, savedGrammar.formId);
  assert.equal(resumedGrammar.evidence.planBlockKey, blockKey);
  assert.equal(await page.locator('#g_ex_0').inputValue(), 'saved-grammar-answer');
  console.log('Grammar 19–24: same attempt and form with the saved answer after reload');

  const openTopic = (target) => page.evaluate((adaptiveBinding) =>
    window.launchGrammarPractice(4, 'builtin:grammar:topic:4', { adaptiveBinding }), target);
  const topicBlock = { ...binding, blockId: 'asb_aaaaaaaaaaaaaaaa_03' };
  assert.equal(await openTopic(topicBlock), true);
  const savedTopic = await page.evaluate(() => window.S.grammarRunner);
  await reenter(page, 'scr3');
  assert.equal(await openTopic(topicBlock), true);
  const resumedTopic = await page.evaluate(() => window.S.grammarRunner);
  assert.equal(resumedTopic.sessionId, savedTopic.sessionId);
  assert.deepEqual(resumedTopic.queue, savedTopic.queue);
  console.log('Grammar topic: same attempt and queue after reload');

  await navigate(page, 'scr8');
  const writingRef = 'builtin:writing_37:emily-new-flat';
  const openWriting = () => page.evaluate((taskId) => window.launchWritingTask(37, taskId), writingRef);
  assert.equal(await openWriting(), true);
  await page.locator('#w_editor').fill('Dear Emily, this draft belongs to my practice.');
  await reenter(page, 'scr8');
  assert.equal(await openWriting(), true);
  assert.equal(await page.locator('#w_editor').inputValue(), 'Dear Emily, this draft belongs to my practice.');
  console.log('Writing: same exact task reopens its saved text after reload');

  await navigate(page, 'scr7');
  const openReading = () => page.evaluate((adaptiveBinding) =>
    window.launchReadingPractice('task10', 'B1', 'builtin:reading:task10:b1:v1', { adaptiveBinding }), binding);
  assert.equal(await openReading(), true);
  const field = page.locator('[data-reading-kind="task10"] [data-reading-answer]').first();
  await field.selectOption('1');
  await page.waitForFunction(() => window.S.readingTrainingDraft?.answers[0] === 1);
  const savedReading = await page.evaluate(() => window.S.readingTrainingDraft);
  await reenter(page, 'scr7');
  assert.equal(await openReading(), true);
  const resumedReading = await page.evaluate(() => window.S.readingTrainingDraft);
  assert.deepEqual(resumedReading.set, savedReading.set);
  assert.equal(resumedReading.evidence.id, savedReading.evidence.id);
  assert.equal(resumedReading.planBlockKey, blockKey);
  assert.equal(await field.inputValue(), '1');
  assert.equal(await page.getByRole('dialog').count(), 0);
  console.log('Reading: same set and attempt with the saved answer after reload');

  // The held summary has a valid owner-bound draft, but no current server session.
  // Simulate transport loss first, then let the ordinary screen observe the real 404.
  await page.route('**/api/v1/adaptive-learning/sessions/current', (route) => route.abort());
  await navigate(page, 'scr2');
  assert.equal(await openWords({ ...binding, blockId: 'asb_aaaaaaaaaaaaaaaa_04' }), true);
  const dockAction = page.locator('#w_primary_action');
  const heldSummary = page.locator('#scr2.on #w_area[data-session-phase="summary"]');
  for (let step = 0; step < 160 && !await heldSummary.count(); step += 1) {
    if (await dockAction.getAttribute('aria-label') === 'Проверить ответ') {
      await page.getByRole('button', { name: 'Не знаю', exact: true }).click();
    } else await dockAction.click();
  }
  await heldSummary.waitFor({ timeout: 5000 });
  const heldAttempt = await page.evaluate(() => window.S.vocabularyRunner);
  assert.equal(heldAttempt.summarySaved, true);
  assert.equal(heldAttempt.moduleAttemptReported, false);
  await page.getByRole('button', { name: 'Повторить отправку', exact: true }).waitFor({ timeout: 5000 });
  await page.unroute('**/api/v1/adaptive-learning/sessions/current');
  await navigate(page, 'scr1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page, 'vocabulary');
  const closeExpiredResult = page.getByRole('button', { name: 'Закрыть итог и вернуться к словам', exact: true });
  await closeExpiredResult.waitFor({ timeout: 5000 });
  assert.equal(await heldSummary.getAttribute('data-session-attempt-id'), heldAttempt.sessionId);
  await closeExpiredResult.click();
  await page.locator('#scr2.on #w_home_title').waitFor();
  assert.equal(await page.evaluate(() => window.S.vocabularyRunner), null);
  await page.locator('#w_budget_20').click();
  await dockAction.click();
  await page.waitForFunction(() => window.S.vocabularyRunner?.phase === 'task');
  const ordinaryWords = await page.evaluate(() => window.S.vocabularyRunner);
  assert.notEqual(ordinaryWords.sessionId, heldAttempt.sessionId);
  assert.equal(ordinaryWords.planBlockKey, undefined);
  console.log('Words: expired saved summary can be closed after reload and ordinary practice opens a new attempt');

} finally {
  await browser?.close();
  await stopProcess(server);
  await fs.rm(directory, { recursive: true, force: true });
}
