import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill,
  stopProcess, waitForReady } from './browser-server-harness.js';
import { createReleaseServerEnvironment } from './aisy-learner-release-safety.js';
import { createOwnerTestGrammarMissionCatalog, OWNER_TEST_SOURCE_SHA256 }
  from '../services/grammar-mission-owner-test-catalog.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const owner = 'grammar-fallback-fixture';
const ownerHeader = { 'X-EasyBoost-Expected-Owner': owner };
const objective = 'g3.finished_past_vs_present';
const missions = '/api/v1/grammar/missions';
const issueRequest = () => ({ requestId: randomUUID(), objectiveId: objective,
  mode: 'guided', expectedObjectiveRevision: 0, resume: false });
const journal = (page) => page.evaluate(() => window.EasyBoostGrammarMissionOutbox.inspect());

async function fixture(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-grammar-fallback-'));
  const dataFile = path.join(tmp, 'data.json');
  const jwtSecret = randomBytes(48).toString('hex');
  const baseUrl = `http://127.0.0.1:${await availablePort()}`;
  const { catalog } = createOwnerTestGrammarMissionCatalog();
  const now = Date.now();
  let child;
  let browser;
  t.after(async () => {
    await browser?.close();
    await stopProcess(child);
    await fs.rm(tmp, { recursive: true, force: true });
  });
  await fs.writeFile(dataFile, JSON.stringify({ users: { [owner]: { created: now,
    sub_until: now + 86_400_000, display_name: 'Grammar fallback fixture',
    privacy_consent: { text_processing: true, voice_processing: false,
      policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() },
  } }, progress: {} }));
  async function setIssuance(enabled, contentMode = 'owner_test') {
    await stopProcess(child);
    const log = [];
    child = spawn(process.execPath, ['server.js'], { cwd: root, windowsHide: true,
      env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(baseUrl).port,
        APP_URL: baseUrl, JWT_SECRET: jwtSecret, VK_ID_MODE: 'local', DATA_FILE: dataFile,
        DATABASE_PROVIDER: 'file', GRAMMAR_MISSIONS_ENABLED: String(enabled),
        GRAMMAR_MISSIONS_CONTENT_MODE: contentMode, GRAMMAR_MISSIONS_ALLOWLIST: `3:${objective}`,
        GRAMMAR_MISSIONS_APPROVED_CATALOG_VERSION: catalog.version,
        GRAMMAR_MISSIONS_OWNER_TEST_PACK_SHA256: OWNER_TEST_SOURCE_SHA256 }),
      stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => log.push(chunk.toString()));
    child.stderr.on('data', (chunk) => log.push(chunk.toString()));
    await waitForReady(baseUrl, child, log);
  }
  await setIssuance(true);
  browser = await chromium.launch({ executablePath: await chromeExecutable(), headless: true });
  const { context, page } = await createActiveSubscriptionPage(browser, { baseUrl, username: owner,
    jwtSecret, contextOptions: { serviceWorkers: 'block' } });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await context.route('**/*', (route) => new URL(route.request().url()).origin === baseUrl
    ? route.continue() : route.abort());
  const issue = (data = issueRequest()) => context.request.post(`${baseUrl}${missions}`,
    { data, headers: { ...ownerHeader, Origin: baseUrl } });
  const catalogResponse = () => context.request.get(`${baseUrl}/api/v1/grammar/catalog`, { headers: ownerHeader });
  async function active() {
    const response = await context.request.get(`${baseUrl}${missions}/active`, { headers: ownerHeader });
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['x-easyboost-response-owner'], owner);
    return (await response.json()).active;
  }
  async function openMap() {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await openPracticeSkill(page, 'grammar');
    await page.locator('[data-gm-entry]').waitFor({ timeout: 5000 });
  }
  return { page, pageErrors, setIssuance, issue, catalogResponse, active, openMap, baseUrl };
}

async function checkLegacyMap(page) {
  await page.locator('[data-gm-entry]').waitFor({ state: 'detached', timeout: 5000 });
  await page.locator('.grammar-recommendation:visible #g_catalog_title').waitFor({ timeout: 5000 });
  const primary = page.getByRole('button', { name: 'Начать практику', exact: true });
  await primary.click({ timeout: 5000 });
  await page.locator('#g_task_title').waitFor({ timeout: 5000 });
}

test('a definite rollout denial clears the retried intent and restores the legacy map', async (t) => {
  const { page, pageErrors, openMap, setIssuance, catalogResponse, active, baseUrl } = await fixture(t);
  await openMap();
  const issueUrl = `${baseUrl}${missions}`;
  let attempted;
  await page.route(issueUrl, async (route) => {
    attempted = route.request().postDataJSON();
    await route.abort('failed');
  }, { times: 1 });
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  await page.locator('[data-gm-entry] [role="alert"]').waitFor({ timeout: 5000 });
  assert.equal((await journal(page)).issueIntent.request.requestId, attempted.requestId);
  assert.equal(await active(), null);

  await setIssuance(false, 'reviewed');
  assert.equal((await catalogResponse()).status(), 409);
  const denial = page.waitForResponse(issueUrl, { timeout: 5000 });
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  const response = await denial;
  assert.deepEqual(response.request().postDataJSON(), attempted);
  assert.equal(response.status(), 403);
  assert.equal((await response.json()).error.code, 'ROLLOUT_DISABLED');
  assert.equal(await active(), null);
  await checkLegacyMap(page);
  assert.equal((await journal(page)).issueIntent, null, 'The confirmed denial resolves the original intent');
  assert.deepEqual(pageErrors, []);
});

test('an active mission that wins the issue race is shown for the same owner', async (t) => {
  const { page, pageErrors, openMap, issue, active, baseUrl } = await fixture(t);
  await openMap();
  const issueUrl = `${baseUrl}${missions}`;
  let winner;
  await page.route(issueUrl, async (route) => {
    const response = await issue();
    winner = await response.json();
    assert.equal(response.status(), 201);
    await route.continue();
  }, { times: 1 });
  const conflict = page.waitForResponse(issueUrl);
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  const response = await conflict;
  assert.equal(response.status(), 409);
  assert.equal((await response.json()).error.code, 'ACTIVE_MISSION_EXISTS');
  assert.equal((await active()).missionId, winner.manifest.missionId);
  await page.getByRole('heading', { name: 'Миссия начата на другом устройстве' }).waitFor({ timeout: 5000 });
  assert.equal((await journal(page)).issueIntent, null);
  assert.equal((await journal(page)).active, null);
  await page.locator('[data-gm-abandon]').waitFor({ timeout: 5000 });
  assert.deepEqual(pageErrors, []);
});

test('confirmed remote abandon restores the legacy map with issuance disabled', async (t) => {
  const { page, pageErrors, openMap, issue, active, setIssuance } = await fixture(t);
  const response = await issue();
  assert.equal(response.status(), 201);
  const { manifest } = await response.json();
  await setIssuance(false);
  await openMap();
  await page.locator('[data-gm-abandon]').click();
  await checkLegacyMap(page);
  assert.equal(await active(), null);
  const { pending } = await journal(page);
  assert.equal(pending.some((entry) => entry.envelope.missionId === manifest.missionId), false);
  assert.deepEqual(pageErrors, []);
});

test('remote abandon can be retried after a network error', async (t) => {
  const { page, pageErrors, openMap, issue, active, setIssuance, baseUrl } = await fixture(t);
  const response = await issue();
  assert.equal(response.status(), 201);
  const { manifest } = await response.json();
  await setIssuance(false);
  await openMap();
  const abandon = page.locator('[data-gm-abandon]');
  await page.route(`${baseUrl}${missions}/${manifest.missionId}/abandon`,
    (route) => route.abort('failed'), { times: 1 });
  await abandon.click();
  await page.getByText('Не удалось закрыть попытку. Проверь подключение и повтори.').waitFor({ timeout: 5000 });
  assert.equal(await abandon.isEnabled(), true);
  assert.equal((await active()).missionId, manifest.missionId);
  await abandon.click();
  await checkLegacyMap(page);
  assert.equal(await active(), null);
  assert.deepEqual(pageErrors, []);
});

test('an issued mission is replayed with issuance disabled and a full local queue can be retried', async (t) => {
  const { page, pageErrors, openMap, active, setIssuance, baseUrl } = await fixture(t);
  await openMap();
  const issueUrl = `${baseUrl}${missions}`;
  let withheld;
  await page.route(issueUrl, async (route) => {
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    withheld = await response.json();
    await route.abort('failed');
  }, { times: 1 });
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  await page.locator('[data-gm-entry] [role="alert"]').waitFor({ timeout: 5000 });
  const originalIntent = (await journal(page)).issueIntent;
  assert.equal(originalIntent.catalogSnapshot?.version, withheld.manifest.catalogVersion);
  await setIssuance(false, 'reviewed');
  let catalogFetches = 0;
  await page.route(`${baseUrl}/api/v1/grammar/catalog`, (route) => {
    catalogFetches += 1;
    return route.continue();
  });
  const replay = page.waitForResponse(issueUrl);
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  const response = await replay;
  assert.deepEqual(response.request().postDataJSON(), originalIntent.request);
  assert.equal(response.status(), 201);
  await page.locator('.gm-view').waitFor({ timeout: 5000 });
  assert.equal((await journal(page)).active.draft.missionId, withheld.manifest.missionId);
  assert.equal((await active()).missionId, withheld.manifest.missionId);
  assert.equal(catalogFetches, 0, 'Replaying a cached issue works without the current catalog');

  await page.locator('#aisy-shell-back').click();
  await openPracticeSkill(page, 'grammar');
  await page.locator('.grammar-topic').first().click();
  const partial = page.locator('[data-gm-change-action="partial"]');
  await page.evaluate(() => {
    const outbox = window.EasyBoostGrammarMissionOutbox;
    window.EasyBoostGrammarMissionOutbox = { ...outbox,
      queueCompletion: async () => ({ ok: false, code: 'LOCAL_QUEUE_FULL' }) };
    window.addEventListener('grammar-test-queue-restored', () => {
      window.EasyBoostGrammarMissionOutbox = outbox;
    }, { once: true });
  });
  await partial.click();
  await page.getByText(/Очередь результатов заполнена/u).first().waitFor({ timeout: 5000 });
  assert.equal(await partial.isEnabled(), true);
  assert.equal((await journal(page)).active.draft.missionId, withheld.manifest.missionId);
  await page.evaluate(() => window.dispatchEvent(new Event('grammar-test-queue-restored')));
  await partial.click();
  await page.locator('#g_theory_title').waitFor({ timeout: 5000 });
  assert.equal((await journal(page)).active, null);
  assert.deepEqual(pageErrors, []);
});

test('an older intent with no catalog cache recovers the original owner-test form after rollback', async (t) => {
  const { page, pageErrors, openMap, setIssuance, issue, catalogResponse, baseUrl } = await fixture(t);
  await openMap();
  const original = issueRequest();
  const issued = await issue(original);
  assert.equal(issued.status(), 201);
  const { manifest } = await issued.json();
  const firstWorked = manifest.roleAssignments.find((row) => row.role === 'worked');
  const oldCatalog = await (await catalogResponse()).json();
  const workedItem = oldCatalog.items.find((item) => item.itemId === firstWorked.itemRef.itemId
    && item.itemRevision === firstWorked.itemRef.itemRevision);
  const reserved = await page.evaluate(async (request) => {
    const outbox = window.EasyBoostGrammarMissionOutbox;
    return outbox.reserveIssue(request, (await outbox.inspect()).revision);
  }, original);
  assert.equal(reserved.ok, true);
  assert.equal((await journal(page)).issueIntent.catalogSnapshot, undefined);

  await setIssuance(false, 'reviewed');
  const unavailable = await catalogResponse();
  assert.equal(unavailable.status(), 409);
  assert.equal((await unavailable.json()).error.code, 'CATALOG_UNAVAILABLE');
  await openMap();
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  await page.getByRole('button', { name: 'Продолжить здесь', exact: true }).waitFor({ timeout: 5000 });
  const replay = page.waitForResponse(`${baseUrl}${missions}`, { timeout: 5000 });
  await page.getByRole('button', { name: 'Продолжить здесь', exact: true }).click();
  const response = await replay;
  assert.deepEqual(response.request().postDataJSON(), original);
  assert.equal(response.status(), 201);
  assert.deepEqual((await response.json()).manifest, manifest);
  await page.locator('.gm-view').waitFor({ timeout: 5000 });
  assert.equal((await journal(page)).active.draft.missionId, manifest.missionId);
  assert.equal((await journal(page)).issueIntent, null);
  await page.getByText('Тестовое содержание.', { exact: true }).waitFor({ timeout: 5000 });
  await page.locator('#g_primary_action').click();
  await page.locator('.gm-worked').getByText(workedItem.feedbackRu.workedSentence, { exact: true })
    .waitFor({ timeout: 5000 });
  assert.deepEqual(pageErrors, []);
});

test('late partial failures stay with their original lesson panel after re-entering grammar', async (t) => {
  const { page, pageErrors, openMap } = await fixture(t);
  await openMap();
  await page.locator('[data-gm-entry] .gm-entry-button').click();
  await page.locator('.gm-view').waitFor({ timeout: 5000 });
  await page.locator('#aisy-shell-back').click();
  await openPracticeSkill(page, 'grammar');
  for (const throws of [false, true]) {
    await page.locator('.grammar-topic').first().click();
    await page.evaluate(() => {
      const outbox = window.EasyBoostGrammarMissionOutbox;
      const response = new Promise((resolve, reject) => {
        window.finishGrammarTestQueue = (throws) => {
          window.EasyBoostGrammarMissionOutbox = outbox;
          if (throws) reject(Error('test queue ended after navigation'));
          else resolve({ ok: false, code: 'LOCAL_QUEUE_FULL' });
        };
      });
      window.EasyBoostGrammarMissionOutbox = { ...outbox,
        queueCompletion: async () => { window.grammarTestQueueWaiting = true; return response; } };
      window.grammarTestQueueWaiting = false;
    });
    await page.locator('[data-gm-change-action="partial"]').click();
    await page.waitForFunction(() => window.grammarTestQueueWaiting, null, { timeout: 5000 });
    await page.locator('#aisy-shell-back').click();
    await openPracticeSkill(page, 'grammar');
    await page.locator('.grammar-topic').last().click();
    const newMessage = page.locator('[data-gm-change-message]');
    await newMessage.waitFor({ state: 'attached', timeout: 5000 });
    await page.evaluate((throws) => {
      window.finishGrammarTestQueue(throws);
      return new Promise((resolve) => setTimeout(resolve, 0));
    }, throws);
    assert.equal(await newMessage.textContent(), '');
    await page.locator('[data-gm-change-action="cancel"]').click();
  }
  assert.deepEqual(pageErrors, []);
});
