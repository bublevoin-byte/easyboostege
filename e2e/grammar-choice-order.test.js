import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { GRAMMAR_CATALOG } from '../public/grammar-catalog.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady,
} from './browser-server-harness.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const username = 'grammar-choice-order-local';
const jwtSecret = 'grammar-choice-order-local-test-secret-32-characters';
const question = GRAMMAR_CATALOG.bank[2].c[0];
const wrongIndex = (question.a + 1) % question.o.length;
const wrongOptionId = question.optionIds[wrongIndex];

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-choice-order-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const file = path.join(temporaryDirectory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    users: { [username]: {
      created: Date.now(), sub_until: Date.now() + 86_400_000,
      privacy_consent: {
        text_processing: true, voice_processing: false,
        policy_version: '2026-08-26-vk-id-v1', updated_at: Date.now(),
      },
    } }, progress: { [username]: {} },
  }));
  const serverLog = [];
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env, EASYBOOST_DISABLE_DOTENV: 'true', NODE_ENV: 'test',
      PORT: String(port), APP_URL: baseUrl, DATABASE_PROVIDER: 'file', DATA_FILE: file,
      JWT_SECRET: jwtSecret, TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '',
      XAI_ENABLED: 'false', VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  server.stdout.on('data', (chunk) => serverLog.push(chunk.toString()));
  server.stderr.on('data', (chunk) => serverLog.push(chunk.toString()));
  await waitForReady(baseUrl, server, serverLog);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, {
    baseUrl, username, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' },
  });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('[data-grammar-dashboard]').waitFor();

  async function positionQuestion({ legacy = false } = {}) {
    await page.evaluate(({ id, topicId, authoredIndex, legacySnapshot }) => {
      let snapshot;
      let existing = -1;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        window.gStart(topicId);
        snapshot = window.S.grammarRunner;
        existing = snapshot.queue.findIndex((row) => row.id === id);
        if (existing >= 0) break;
      }
      if (existing < 0) throw new Error('Target choice was not issued in 20 independent sessions');
      [snapshot.queue[0], snapshot.queue[existing]] = [snapshot.queue[existing], snapshot.queue[0]];
      snapshot.reservedItemIds = snapshot.queue.map((row) => row.id);
      if (legacySnapshot) {
        snapshot.schema = 'grammar-runner-v5';
        snapshot.catalogVersion = 'grammar-core-v4';
        snapshot.catalogRevision = 4;
        snapshot.selectedChoice = authoredIndex;
        delete snapshot.selectedOptionId;
        for (const row of snapshot.queue) delete row.optionIdsInOrder;
      }
      window.save();
    }, { id: question.id, topicId: 2, authoredIndex: wrongIndex, legacySnapshot: legacy });
    await page.reload({ waitUntil: 'networkidle' });
    await openPracticeSkill(page, 'grammar');
    await page.locator('#g_btns [role="radio"]').first().waitFor();
  }

  await positionQuestion();
  const original = await page.evaluate(() => ({
    order: window.S.grammarRunner.queue[0].optionIdsInOrder,
    schema: window.S.grammarRunner.schema,
  }));
  assert.equal(original.schema, 'grammar-runner-v6');
  assert.deepEqual(new Set(original.order), new Set(question.optionIds));
  const visible = await page.locator('#g_btns .grammar-choice__label').allInnerTexts();
  assert.deepEqual(visible, original.order.map((id) => question.o[question.optionIds.indexOf(id)]));
  const displayIndex = original.order.indexOf(wrongOptionId);
  await page.locator(`#g_choice_${displayIndex}`).click();
  assert.deepEqual(await page.evaluate(() => ({
    id: window.S.grammarRunner.selectedOptionId,
    index: window.S.grammarRunner.selectedChoice,
  })), { id: wrongOptionId, index: wrongIndex });
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_btns .grammar-choice__label').first().waitFor();
  assert.deepEqual(await page.locator('#g_btns .grammar-choice__label').allInnerTexts(), visible);
  assert.equal(await page.locator(`#g_choice_${displayIndex}`).getAttribute('aria-checked'), 'true');
  await page.locator('#g_primary_action').click();
  await page.locator('#g_review_title').waitFor();
  assert.equal(await page.locator('#g_card').getAttribute('data-verdict'), 'incorrect');
  const outcome = await page.evaluate(() => window.S.grammarRunner.itemOutcomes[0]);
  assert.equal(outcome.diagnosticId, question.diagnostics[wrongIndex]?.id || null);
  assert.equal(outcome.errorCode, question.diagnostics[wrongIndex]?.errorCode || question.errorSkill);
  assert.deepEqual(await page.locator('#g_card .grammar-choice__label').allInnerTexts(), visible);
  const checkedSnapshot = await page.evaluate(() => {
    const snapshot = window.S.grammarRunner;
    return snapshot && {
      schema: snapshot.schema, phase: snapshot.phase, i: snapshot.i,
      selectedChoice: snapshot.selectedChoice, selectedOptionId: snapshot.selectedOptionId,
      queueLength: snapshot.queue?.length, transferIds: snapshot.queue?.filter((row) => row.transfer).map((row) => row.id),
      firstOrder: snapshot.queue?.[0]?.optionIdsInOrder,
    };
  });
  assert.equal(checkedSnapshot.phase, 'explain');
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_review_title').waitFor({ timeout: 5_000 }).catch(async (error) => {
    console.log(JSON.stringify({
      checkedSnapshot,
      runner: await page.evaluate(() => window.S.grammarRunner),
      visible: await page.locator('#g_area').innerText(), pageErrors,
    }));
    throw error;
  });
  assert.equal(await page.locator('#g_card').getAttribute('data-verdict'), 'incorrect');
  assert.deepEqual(await page.locator('#g_card .grammar-choice__label').allInnerTexts(), visible);

  await positionQuestion({ legacy: true });
  assert.equal(await page.evaluate(() => window.S.grammarRunner.catalogVersion), 'grammar-core-v4');
  assert.deepEqual(await page.locator('#g_btns .grammar-choice__label').allInnerTexts(), question.o,
    'an archived index snapshot migrates to authored order');
  assert.equal(await page.locator(`#g_choice_${wrongIndex}`).getAttribute('aria-checked'), 'true');
  assert.equal(await page.evaluate(() => window.S.grammarRunner.selectedOptionId), wrongOptionId);
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar choice order E2E passed for option ID, reload, diagnosis and legacy index.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
