/* Actual file storage and HTTP routes; no model endpoint or paid provider fixture. */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createFileRepository } from '../storage/file-repository.js';
import { countWords, parseStoredWritingReview } from '../ai/writing.js';
import { getCatalog, GOAL_ID } from '../writing-learning/catalog.js';
import { createLearningState, learningEvidenceOnStart, learningSessionDto, sourceContext, transitionLearningState } from '../writing-learning/domain.js';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';

const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
const jwtSecret = 'writing-learning-browser-secret-32-chars';
const owner = 'writing-learning-browser';
const delayedOwner = 'writing-learning-delayed';
const original = `Dear Ben,

Thanks for your email. It was great to hear from you again.
I usually help my parents by washing the dishes and watering our plants. At weekends I also clean my bedroom. My favourite room is the kitchen because our family has dinner together there and shares the latest news. In the future I would like to live near the sea. I enjoy swimming and walking along the beach with my friends.

You mentioned your new pet. How old your dog is? What colour is it? Where is its favourite place in your house?

I have to go now because my brother needs help with his homework. Write back soon.

Best wishes,
Ann`;
const assignment = { from: 'Ben', stimulus: 'How do you help at home? What is your favourite room? Where would you like to live?', questionsTopic: 'his pet' };
function attempt(id, username) {
  const words = countWords(original, { taskType: 'writing_37', assignment });
  return {
    id, username, task_type: 'writing_37', source_task_ref: 'builtin:writing_37:learning-browser',
    assignment, answer: original, evaluated_answer: original, status: 'completed',
    prompt_version: 'writing-v12', provider: 'browser-seed', model: 'browser-seed',
    idempotency_key: crypto.randomUUID(), request_fingerprint: 'browser-seed',
    created_at: Date.now() - 60_000, evaluated_at: Date.now() - 30_000,
    review: { words, in_range: true, overall_got: 5, overall_max: 6, verdict: 'Сохранённый разбор письма', sub: 'Исправь порядок слов в вопросе.',
      criteria: [{ name: 'Решение коммуникативной задачи', got: 2, max: 2 }, { name: 'Организация текста', got: 2, max: 2 }, { name: 'Языковое оформление', got: 1, max: 2 }],
      errors: [{ kind: 'err', title: 'Порядок слов в вопросе', wrong: 'How old your dog is?', right: 'How old is your dog?', note: 'В прямом вопросе поставь is перед подлежащим.', example: 'How old is your sister?' }],
    },
  };
}
function privateItem(id, value = getCatalog()) {
  if (!value || typeof value !== 'object') return null;
  if (value.id === id) return value;
  for (const child of Object.values(value)) {
    const found = privateItem(id, child);
    if (found) return found;
  }
  return null;
}
function answerFor(dto) {
  if (dto.phase === 'correction') return 'How old is your dog?';
  const row = privateItem(dto.currentItem.id);
  const answer = row?.acceptedAnswers?.[0] || row?.answers?.[0] || row?.accepted?.[0] || row?.answer || row?.correctAnswer;
  assert.equal(typeof answer, 'string', `Missing private browser fixture for ${dto.currentItem.id}`);
  return answer;
}
async function seedDueSession(repository, sourceAttempt) {
  // Only fixture timestamps are old. Runtime browser/server clocks are untouched.
  const now = Date.now() - 25 * 60 * 60 * 1000;
  const source = sourceContext(sourceAttempt);
  assert.ok(source);
  let dto = await repository.createWritingLearningSession(delayedOwner, {
    requestId: crypto.randomUUID(), requestHash: crypto.randomUUID(), sourceAttemptId: sourceAttempt.id, goalId: GOAL_ID, now,
  }, async (evidence) => {
    const nextEvidence = learningEvidenceOnStart(evidence || {}, { now, source });
    const state = createLearningState({ id: crypto.randomUUID(), source, now, previousEvidence: nextEvidence });
    return { state, evidence: nextEvidence, response: learningSessionDto(state, { now, evidence: nextEvidence }) };
  });
  for (let count = 0; dto.phase !== 'result' && count < 30; count += 1) {
    const event = { eventId: crypto.randomUUID(), expectedRevision: dto.revision,
      type: dto.phase === 'lesson' || dto.canContinue ? 'continue' : 'answer' };
    if (event.type === 'answer') event.answer = answerFor(dto);
    dto = await repository.mutateWritingLearningSession(delayedOwner, dto.id, {
      eventId: event.eventId, requestHash: crypto.randomUUID(), expectedRevision: event.expectedRevision, event, now,
    }, (state, evidence) => {
      const outcome = transitionLearningState(state, event, { now, evidence: evidence || {} });
      return { ...outcome, response: learningSessionDto(outcome.state, { now, evidence: outcome.evidence }) };
    });
  }
  assert.equal(dto.phase, 'result');
  const evidence = await repository.getWritingLearningEvidence(delayedOwner, GOAL_ID);
  const state = await repository.getWritingLearningSession(delayedOwner, dto.id);
  assert.ok(state.dueAt <= Date.now());
  assert.ok(evidence.dueAt <= Date.now());
  assert.equal(dto.dueAt, Math.max(state.dueAt, evidence.dueAt));
  return dto.id;
}

async function openLetter(page, attemptId) {
  await openPracticeSkill(page, 'writing');
  await page.locator('#w_seg37').click();
  await page.locator('.writing-history-disclosure > summary').click();
  await page.locator(`[data-writing-attempt="${attemptId}"]`).click();
  await page.locator('#scr12.on').waitFor({ state: 'visible' });
  await page.locator('#rv_score').filter({ hasText: '5' }).waitFor();
  await page.locator('#writing_learning_host .writing-learning').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('#writing_learning_host [aria-busy="false"]'));
}
async function sessionDto(context, baseUrl, username, sessionId) {
  const response = await context.request.get(`${baseUrl}/api/v1/writing-learning/sessions/${sessionId}`, { headers: { 'X-EasyBoost-Expected-Owner': username } });
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['x-easyboost-response-owner'], username);
  return response.json();
}
async function waitPhase(page, phase) {
  await page.locator(`[data-writing-learning-phase="${phase}"][aria-busy="false"]`).waitFor({ state: 'visible' });
}
async function checkGeometry(page) {
  const geometry = await page.locator('.writing-learning').evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth,
    controls: [...node.querySelectorAll('button, textarea')].map((control) => ({ width: control.getBoundingClientRect().width, height: control.getBoundingClientRect().height })) }));
  assert.ok(geometry.scroll <= geometry.width + 1, 'learning cycle must not overflow the phone width');
  assert.ok(geometry.controls.every((control) => control.width >= 44 && control.height >= 44), 'active controls retain touch targets');
}

let browser, child, temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-writing-learning-'));
  const dataFile = path.join(temporaryDirectory, 'data.json');
  const primary = attempt(91, owner), delayed = attempt(92, delayedOwner);
  parseStoredWritingReview(primary.review, { taskType: primary.task_type, assignment: primary.assignment,
    answer: primary.answer }, primary.prompt_version);
  const user = { created: Date.now(), sub_until: Date.now() + 86_400_000, privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1', updated_at: new Date().toISOString() } };
  await fs.writeFile(dataFile, JSON.stringify({ users: { [owner]: user, [delayedOwner]: user }, progress: { [owner]: {}, [delayedOwner]: {} }, writing_attempts: [primary, delayed] }), 'utf8');
  const repository = createFileRepository(dataFile);
  const dueSessionId = await seedDueSession(repository, delayed);
  const port = await availablePort(), baseUrl = `http://127.0.0.1:${port}`;
  const output = [];
  child = spawn(process.execPath, [serverPath], { cwd: projectDirectory, env: { ...process.env,
    NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, DATABASE_PROVIDER: 'file', DATA_FILE: dataFile,
    JWT_SECRET: jwtSecret, TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '', XAI_ENABLED: 'false',
    VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false', WRITING_LEARNING_ENABLED: 'true',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { context, page } = await createActiveSubscriptionPage(browser, { baseUrl, username: owner, jwtSecret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const errors = [], posts = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', async (response) => {
    if (response.url().includes('/api/v1/ai/writing-attempts/') && !response.ok()) {
      console.log('SOURCE_RESPONSE', response.status(), await response.text());
    }
  });
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('/writing-learning/')) posts.push({ url: request.url(), body: request.postDataJSON() }); });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor({ state: 'visible' });
  await openLetter(page, 91);
  assert.equal(posts.length, 0, 'opening a stored letter cannot create learning work');
  await checkGeometry(page);
  await page.getByRole('button', { name: 'Начать короткое занятие', exact: true }).press('Enter');
  await waitPhase(page, 'lesson');
  const creation = posts.find((row) => row.url.endsWith('/sessions'));
  assert.ok(creation);
  const optionsResponse = await context.request.get(`${baseUrl}/api/v1/writing-learning/options?attemptId=91`, { headers: { 'X-EasyBoost-Expected-Owner': owner } });
  const sessionId = (await optionsResponse.json()).activeSessionId;
  assert.ok(sessionId);
  await page.getByRole('button', { name: 'Потренироваться', exact: true }).press('Enter');
  await waitPhase(page, 'practice');
  await page.getByRole('button', { name: 'Нужна подсказка', exact: true }).press('Enter');
  await page.getByText('Подсказка для тренировки', { exact: true }).waitFor();
  await page.locator('#writing_learning_answer').waitFor({ state: 'visible' });
  let dto = await sessionDto(context, baseUrl, owner, sessionId);
  for (let step = 0; dto.phase !== 'control' && step < 20; step += 1) {
    if (dto.canContinue) await page.getByRole('button', { name: 'Следующий шаг', exact: true }).press('Enter');
    else {
      await page.locator('#writing_learning_answer').fill(answerFor(dto));
      await page.getByRole('button', { name: 'Проверить ответ', exact: true }).press('Enter');
    }
    await page.waitForFunction((revision) => {
      const root = document.querySelector('#writing_learning_host .writing-learning');
      return root?.getAttribute('aria-busy') === 'false' && Number(root.dataset.writingLearningRevision) > revision
        && !root.querySelector('[role="alert"]');
    }, dto.revision);
    dto = await sessionDto(context, baseUrl, owner, sessionId);
  }
  assert.equal(dto.phase, 'control');
  await waitPhase(page, 'control');
  assert.equal(await page.locator('#rv_err > .writing-feedback').isVisible(), false);
  assert.equal(await page.locator('#rv_original').isVisible(), false);
  assert.equal(await page.locator('#rv_sub').isVisible(), false);
  assert.equal(await page.locator('[data-writing-learning-feedback]').count(), 0);
  assert.equal(await page.locator('#rv_score').textContent(), '5');
  assert.equal(await page.evaluate(() => {
    const event = new CustomEvent('asya:before-open', { cancelable: true });
    document.dispatchEvent(event); return event.defaultPrevented;
  }), true, 'general answer help requires the persisted assisted event during control');
  await page.keyboard.press('Alt+a');
  assert.equal(await page.locator('#asya-assistant').isVisible(), false);
  const beforeHistoryPosts = posts.length;
  await page.evaluate(() => window.tab('scr8'));
  await page.locator('#scr8.on').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#writing_learning_host').count(), 0);
  await page.evaluate(() => window.back());
  await waitPhase(page, 'control');
  assert.equal(posts.length, beforeHistoryPosts, 'route history resumes with GET, not a new action');
  assert.equal((await sessionDto(context, baseUrl, owner, sessionId)).currentItem.id, dto.currentItem.id);
  assert.equal(await page.locator('#rv_err > .writing-feedback').isVisible(), false);
  // Leave/reload/reopen resumes the same issued block without creating a second session.
  const beforeResumePosts = posts.length;
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor({ state: 'visible' });
  let releaseRead, observedRead;
  const readHold = new Promise((resolve) => { releaseRead = resolve; });
  const readObserved = new Promise((resolve) => { observedRead = resolve; });
  const sessionPattern = `**/api/v1/writing-learning/sessions/${sessionId}`;
  await page.route(sessionPattern, async (route) => {
    observedRead(); await readHold; await route.continue();
  });
  const reopening = openLetter(page, 91);
  await readObserved;
  assert.equal(await page.locator('#rv_err > .writing-feedback').isVisible(), false, 'saved source help is hidden before a delayed resume response');
  assert.equal(await page.locator('#rv_original').isVisible(), false);
  assert.equal(await page.evaluate(() => {
    const event = new CustomEvent('asya:before-open', { cancelable: true });
    document.dispatchEvent(event); return event.defaultPrevented;
  }), true);
  releaseRead(); await reopening; await page.unroute(sessionPattern);
  await waitPhase(page, 'control');
  assert.equal(posts.length, beforeResumePosts);
  assert.equal((await sessionDto(context, baseUrl, owner, sessionId)).currentItem.id, dto.currentItem.id);
  const families = [];
  for (let number = 0; number < 3; number += 1) {
    dto = await sessionDto(context, baseUrl, owner, sessionId);
    families.push(dto.currentItem.id);
    assert.equal(dto.feedback, null);
    assert.equal(dto.result, null);
    await page.locator('#writing_learning_answer').fill(answerFor(dto));
    const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/events'));
    await page.getByRole('button', { name: 'Сохранить ответ', exact: true }).press('Enter');
    assert.equal((await saved).status(), 200);
    if (number < 2) {
      await waitPhase(page, 'control');
      assert.equal(await page.locator('[data-writing-learning-feedback]').count(), 0);
    }
  }
  await waitPhase(page, 'result');
  await page.getByRole('heading', { name: 'Самостоятельное применение подтверждено' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Пройти отложенную проверку', exact: true }).count(), 0, '24h due comes from the real server');
  const currentResult = await sessionDto(context, baseUrl, owner, sessionId);
  const earlyRepeat = await context.request.post(`${baseUrl}/api/v1/writing-learning/sessions/${sessionId}/events`, {
    headers: { 'X-EasyBoost-Expected-Owner': owner, Origin: baseUrl }, data: {
      eventId: crypto.randomUUID(), expectedRevision: currentResult.revision, type: 'start_delayed',
    },
  });
  assert.equal(earlyRepeat.status(), 409, 'direct HTTP cannot bypass the server repeat interval');
  assert.equal((await earlyRepeat.json()).error.code, 'WRITING_LEARNING_REPEAT_NOT_DUE');
  assert.equal((await sessionDto(context, baseUrl, owner, sessionId)).revision, currentResult.revision);
  assert.equal(await page.locator('#rv_err > .writing-feedback').isVisible(), true);
  assert.equal(await page.locator('#rv_original').isVisible(), true);
  assert.equal(await page.locator('#rv_sub').isVisible(), true);
  assert.equal(await page.locator('.writing-learning-results > li').count(), 3);
  await checkGeometry(page);
  await page.setViewportSize({ width: 320, height: 720 }); await checkGeometry(page);
  const evidenceDirectory = path.join(projectDirectory, '.scratch', 'aisy-learning-readiness-20261006', 'evidence', 'stage3-browser');
  await fs.mkdir(evidenceDirectory, { recursive: true });
  await page.getByRole('heading', { name: 'Самостоятельное применение подтверждено' }).scrollIntoViewIfNeeded();
  const visibleCard = await page.locator('.writing-learning').evaluate((node) => {
    const card = node.getBoundingClientRect(), content = document.getElementById('rv_content').getBoundingClientRect();
    const x = Math.max(0, card.left, content.left), y = Math.max(0, card.top, content.top);
    return { x, y, width: Math.min(card.right, content.right, innerWidth) - x,
      height: Math.min(card.bottom, content.bottom, innerHeight) - y };
  });
  await page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-result-card-visible-320.png'), clip: visibleCard });
  await page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-result-viewport-320.png'), fullPage: true });
  await page.locator('.writing-learning-results > li').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-result-items-320.png'), fullPage: true });
  await page.getByRole('button', { name: 'Посмотреть исходное письмо', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-result-actions-320.png'), fullPage: true });
  await page.getByRole('button', { name: 'Посмотреть исходное письмо', exact: true }).press('Enter');
  assert.equal(await page.locator('#scr12.on').count(), 1);
  assert.equal(await page.locator('#rv_original').evaluate((node) => node.open), true);
  assert.equal(await page.locator('#rv_original_text').textContent(), original);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'rv_original_text');
  await page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-return-source-320.png'), fullPage: true });

  const delayedContext = await createActiveSubscriptionPage(browser, { baseUrl, username: delayedOwner, jwtSecret,
    contextOptions: { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const foreignSession = await delayedContext.context.request.get(`${baseUrl}/api/v1/writing-learning/sessions/${sessionId}`, {
    headers: { 'X-EasyBoost-Expected-Owner': delayedOwner },
  });
  assert.equal(foreignSession.status(), 404, 'another authenticated owner cannot read this session');
  assert.equal((await foreignSession.json()).error.code, 'WRITING_LEARNING_SESSION_NOT_FOUND');
  await delayedContext.page.goto(baseUrl, { waitUntil: 'networkidle' });
  await delayedContext.page.locator('#scr1.on').waitFor({ state: 'visible' });
  await openLetter(delayedContext.page, 92);
  await delayedContext.page.getByRole('button', { name: 'Пройти отложенную проверку', exact: true }).press('Enter');
  await waitPhase(delayedContext.page, 'delayed_control');
  const delayedFamilies = [];
  // Help is an explicit server event before any rule is shown; it remains assisted after reload.
  await delayedContext.page.getByRole('button', { name: 'Нужна подсказка', exact: true }).press('Enter');
  await delayedContext.page.getByText('В этом блоке использована помощь. Результат будет отмечен как работа с помощью.', { exact: true }).waitFor();
  assert.equal((await sessionDto(delayedContext.context, baseUrl, delayedOwner, dueSessionId)).helpUsed, true);
  await delayedContext.page.reload({ waitUntil: 'networkidle' });
  await delayedContext.page.locator('#scr1.on').waitFor({ state: 'visible' });
  await openLetter(delayedContext.page, 92); await waitPhase(delayedContext.page, 'delayed_control');
  await delayedContext.page.getByText('В этом блоке использована помощь. Результат будет отмечен как работа с помощью.', { exact: true }).scrollIntoViewIfNeeded();
  await delayedContext.page.screenshot({ path: path.join(evidenceDirectory, 'writing-learning-delayed-assisted-375.png'), fullPage: true });
  for (let number = 0; number < 3; number += 1) {
    const delayedDto = await sessionDto(delayedContext.context, baseUrl, delayedOwner, dueSessionId);
    delayedFamilies.push(delayedDto.currentItem.id);
    await delayedContext.page.locator('#writing_learning_answer').fill(answerFor(delayedDto));
    const saved = delayedContext.page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/events'));
    await delayedContext.page.getByRole('button', { name: 'Сохранить ответ', exact: true }).press('Enter');
    assert.equal((await saved).status(), 200);
    await waitPhase(delayedContext.page, number < 2 ? 'delayed_control' : 'result');
  }
  await delayedContext.page.getByRole('heading', { name: 'Практика с помощью завершена' }).waitFor();
  assert.equal(families.some((id) => delayedFamilies.includes(id)), false, 'delayed block uses different issued items');
  assert.deepEqual(errors, []);
  assert.equal(posts.filter((row) => row.url.endsWith('/sessions')).length, 1);
  const stored = JSON.parse(await fs.readFile(dataFile, 'utf8'));
  assert.equal(stored.writing_attempts.length, 2);
  assert.equal(stored.ai_requests.length, 0, 'the learning cycle must not dispatch paid model calls');
  const unchanged = stored.writing_attempts.find((row) => row.id === 91);
  assert.equal(unchanged.answer, original);
  assert.deepEqual(unchanged.review, primary.review);
  assert.equal(stored.writing_learning_sessions.filter((row) => row.username === owner).length, 1);
  assert.equal(stored.writing_learning_creations.filter((row) => row.username === owner).length, 1);
  await fs.writeFile(path.join(evidenceDirectory, 'browser-result.json'), JSON.stringify({
    sourceAttemptId: 91, sessionId, viewport: '320x720 / 375x812', sessionCreations: 1,
    issuedImmediateItems: families, issuedDelayedItems: delayedFamilies, delayedAssisted: true,
    originalLetterPreserved: true, originalGradePreserved: true, paidProviderCalls: 0, pageErrors: errors,
    foreignOwnerSessionRead: '404/no learner content', runtimeClockOverrides: 0,
  }, null, 2), 'utf8');
  console.log('PASS Writing learning: real backend/file DB, same-session reload, hidden control feedback, delayed help, preserved letter/grade, zero provider calls.');
  await context.close(); await delayedContext.context.close();
} catch (error) {
  if (browser) {
    const evidenceDirectory = path.join(projectDirectory, '.scratch', 'aisy-learning-readiness-20261006', 'evidence', 'stage3-browser');
    await fs.mkdir(evidenceDirectory, { recursive: true });
    const pages = browser.contexts().flatMap((context) => context.pages());
    if (pages[0]) {
      console.log('BROWSER_FAILURE', await pages[0].evaluate(() => ({ route: document.querySelector('.screen.on')?.id,
        score: document.querySelector('#rv_score')?.textContent, review: document.querySelector('#rv_content')?.textContent,
        resultHidden: document.querySelector('#rv_result')?.hidden })));
      await pages[0].screenshot({ path: path.join(evidenceDirectory, 'writing-learning-failure.png'), fullPage: true });
    }
  }
  throw error;
} finally {
  if (browser) await browser.close();
  await stopProcess(child);
  if (temporaryDirectory) {
    const safeRoot = path.resolve(os.tmpdir()) + path.sep;
    if (!path.resolve(temporaryDirectory).startsWith(safeRoot)) throw new Error('Unexpected browser fixture directory');
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }
}
