import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

import { GRAMMAR_CATALOG, GRAMMAR_CATALOG_V3 } from '../public/grammar-catalog.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady,
} from './browser-server-harness.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const username = 'grammar-response-format-local';
const jwtSecret = 'grammar-response-format-local-test-secret-32-characters';
const cases = [
  { topicId: 1, id: 'core.g.1.f.8', current: 'Are your cousins waiting outside right now?', old: 'are your cousins waiting' },
  { topicId: 2, id: 'core.g.2.f.8', current: 'Did Maya call you after the lesson yesterday?', old: 'did Maya call' },
  { topicId: 3, id: 'core.g.3.f.8', current: 'Have you ever tried snowboarding?', old: 'have you ever tried' },
];

let browser;
let server;
let temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-response-'));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const file = path.join(temporaryDirectory, 'data.json');
  await fs.writeFile(file, JSON.stringify({
    users: {
      [username]: {
        created: Date.now(), sub_until: Date.now() + 86_400_000,
        privacy_consent: {
          text_processing: true, voice_processing: false,
          policy_version: '2026-08-26-vk-id-v1', updated_at: Date.now(),
        },
      },
    },
    progress: { [username]: {} },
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
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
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

  for (const oldVersion of [false, true]) {
    for (const item of cases) {
      const catalog = oldVersion ? GRAMMAR_CATALOG_V3 : GRAMMAR_CATALOG;
      console.log(`Checking ${catalog.version} ${item.id}`);
      assert.equal(catalog.bank[item.topicId].f[7].id, item.id);
      await page.evaluate(({ topicId, id, version, revision }) => {
        window.gStart(topicId);
        const snapshot = window.S.grammarRunner;
        // Keep a real topic-runner envelope and put the exact bank item first;
        // the rest of the queue is not used by this focused learner journey.
        const existing = snapshot.queue.findIndex((row) => row.id === id);
        if (existing >= 0) [snapshot.queue[0], snapshot.queue[existing]] = [snapshot.queue[existing], snapshot.queue[0]];
        else snapshot.queue[0] = { id, topicId, transfer: false };
        snapshot.reservedItemIds = snapshot.queue.map((row) => row.id);
        snapshot.catalogVersion = version;
        snapshot.catalogRevision = revision;
        window.save();
      }, { topicId: item.topicId, id: item.id, version: catalog.version, revision: catalog.revision });
      await page.reload({ waitUntil: 'networkidle' });
      await openPracticeSkill(page, 'grammar');
      await page.locator('#g_inp').waitFor({ timeout: 5_000 }).catch(async (error) => {
        console.log(JSON.stringify({
          expected: { version: catalog.version, id: item.id },
          runner: await page.evaluate(() => window.S.grammarRunner),
          visible: await page.locator('#g_area').innerText(),
          pageErrors,
        }));
        throw error;
      });

      if (oldVersion) {
        assert.equal(await page.locator('#g_inp').evaluate((element) => element.tagName), 'INPUT');
        assert.match(await page.locator('#g_card').innerText(), /начало вопроса целиком/iu);
        const accessiblePrompt = await page.locator('#g_task_title').getAttribute('aria-label')
          || await page.locator('#g_task_title').innerText();
        assert.doesNotMatch(accessiblePrompt, /_____/u);
      } else {
        assert.equal(await page.locator('#g_inp').evaluate((element) => element.tagName), 'TEXTAREA');
        assert.match(await page.locator('#g_card').innerText(), /весь вопрос/iu);
      }
      await page.locator('#g_inp').fill(oldVersion ? item.old : item.current);
      await page.locator('#g_primary_action').click();
      await page.locator('#g_review_title').waitFor();
      assert.equal(await page.locator('#g_card').getAttribute('data-verdict'), 'correct');
      const example = await page.locator('.grammar-feedback__example').innerText();
      assert.equal(example.trim(), item.current, `${item.id}: a complete grammatical example is visible`);
      assert.doesNotMatch(example, /_____/u);
      assert.equal(await page.locator('#g_review_input').inputValue(), oldVersion ? item.old : item.current);
      await page.reload({ waitUntil: 'networkidle' });
      await openPracticeSkill(page, 'grammar');
      assert.equal(await page.locator('#g_card').getAttribute('data-verdict'), 'correct',
        `${item.id}: the checked answer survives a reload in ${catalog.version}`);
    }
  }
  await page.evaluate(() => {
    window.gExamStart('builtin:exam:grammar:19-24:v1');
    const snapshot = window.S.grammarRunner;
    snapshot.catalogVersion = 'grammar-core-v3';
    snapshot.catalogRevision = 3;
    window.save();
  });
  await page.reload({ waitUntil: 'networkidle' });
  await openPracticeSkill(page, 'grammar');
  await page.locator('#g_ex_0').waitFor();
  for (const [index, gap] of GRAMMAR_CATALOG_V3.exams[0].gaps.entries()) {
    await page.locator(`#g_ex_${index}`).fill(gap.ans[0]);
  }
  assert.equal(await page.evaluate(() => window.S.grammarRunner.catalogVersion), 'grammar-core-v3',
    'editing a restored exam cannot silently switch its catalog version');
  await page.locator('#g_primary_action').click();
  await page.locator('#g_exam_result_title').waitFor({ timeout: 10_000 });
  assert.match(await page.locator('#g_exam_result_title').innerText(), /6 из 6/u);
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('Grammar response format E2E passed for all three v4 questions, v3 topic runners and a v3 exam.');
} finally {
  await browser?.close();
  await stopProcess(server);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
