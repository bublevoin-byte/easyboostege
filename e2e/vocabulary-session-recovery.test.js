import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { chromium, webkit } from 'playwright';
import {
  availablePort, chromeExecutable, createActiveSubscriptionPage, openPracticeSkill, stopProcess, waitForReady,
} from './browser-server-harness.js';
import { createReleaseServerEnvironment, prepareReleaseBrowserBoundary } from './aisy-learner-release-safety.js';
import { createLocalPcmWav } from './local-audio-fixture.js';
import { migrateVocabularyProgress } from '../public/vocabulary-domain.js';

const project = fileURLToPath(new URL('..', import.meta.url));
const artifacts = path.join(project, '.scratch/aisy-completion-implementation-20260915/words');
const username = 'words-recovery-synthetic';
const otherOwner = 'words-isolation-synthetic';
const jwtSecret = 'words-recovery-only-synthetic-secret-at-least-32';
const browserEngine = process.env.E2E_BROWSER || 'chromium';
if (!['chromium', 'webkit'].includes(browserEngine)) throw new Error('E2E_BROWSER must be chromium or webkit');

async function snapshot(page) {
  return page.evaluate(() => JSON.parse(JSON.stringify(window.S.vocabularyRunner)));
}

async function choices(page) {
  return page.locator('#w_opts [data-vocab-choice]').evaluateAll((nodes) => nodes.map((node) => ({
    value: decodeURIComponent(node.dataset.vocabChoice), checked: node.checked, disabled: node.disabled,
  })));
}

async function waitForSignal(signal, label) {
  let timer;
  try {
    await Promise.race([signal, new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} was not observed within 10 seconds`)), 10_000);
    })]);
  } finally { clearTimeout(timer); }
}

async function assertServerWordProgress(context, baseUrl, owner, word, expected) {
  const canonical = migrateVocabularyProgress({ ...expected, word });
  const deadline = Date.now() + 10_000;
  let last = {};
  do {
    const responses = await Promise.all(['/api/v1/progress', '/api/v1/word-progress'].map((pathname) => (
      context.request.get(baseUrl + pathname, { headers: { 'X-EasyBoost-Expected-Owner': owner }, timeout: 3000 })
    )));
    for (const response of responses) {
      assert.equal(response.status(), 200);
      assert.equal(response.headers()['x-easyboost-response-owner'], owner);
    }
    const [progress, dedicated] = await Promise.all(responses.map((response) => response.json()));
    last = { generic: progress.srs?.[word], dedicated: dedicated.words?.find((row) => row.word === word) };
    if (last.generic && last.dedicated
      && JSON.stringify(migrateVocabularyProgress({ ...last.generic, word })) === JSON.stringify(canonical)
      && JSON.stringify(migrateVocabularyProgress(last.dedicated)) === JSON.stringify(canonical)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  assert.deepEqual(last.generic && migrateVocabularyProgress({ ...last.generic, word }), canonical,
    'reloaded mastery must reach generic server progress without another grading action');
  assert.deepEqual(last.dedicated && migrateVocabularyProgress(last.dedicated), canonical,
    'the exact same single grade must also reach the dedicated word-progress endpoint');
}

async function resumeFromToday(page) {
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page, 'vocabulary');
  await page.locator('#w_primary_action').getByText('Продолжить тренировку', { exact: true }).waitFor();
  await page.locator('#w_primary_action').press('Enter');
  await page.locator('#scr2.on[data-vocabulary-view="practice"]').waitFor();
}

async function assertPracticeGeometry(page, label) {
  const geometry = await page.locator('#scr2').evaluate((screen) => {
    const action = document.getElementById('w_primary_action').getBoundingClientRect();
    const controls = [...screen.querySelectorAll('[data-word-speech], [data-save-word], .vocab-choice')]
      .filter((node) => node.getClientRects().length).map((node) => {
        const bounds = node.getBoundingClientRect();
        return { text: node.textContent.trim(), width: bounds.width, height: bounds.height,
          left: bounds.left, right: bounds.right };
      });
    return { documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth,
      actionTop: action.top, actionBottom: action.bottom, actionHeight: action.height, viewportHeight: innerHeight, controls };
  });
  assert.ok(geometry.documentWidth <= geometry.viewportWidth, `${label}: no horizontal page overflow`);
  assert.ok(geometry.actionTop >= 0 && geometry.actionBottom <= geometry.viewportHeight,
    `${label}: primary action is visible in the first viewport`);
  assert.ok(geometry.actionHeight >= 44, `${label}: primary action has a 44px target`);
  assert.deepEqual(geometry.controls.filter((control) => control.width < 44 || control.height < 44
    || control.left < -1 || control.right > geometry.viewportWidth + 1), [], `${label}: controls fit and remain tappable`);
}

let child;
let browser;
let temporary;
let page;
let releaseAudio;
try {
  await fs.mkdir(artifacts, { recursive: true });
  const manifest = JSON.parse(await fs.readFile(path.join(project, 'dist/public/asset-manifest.json'), 'utf8'));
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-words-recovery-'));
  const dataFile = path.join(temporary, 'data.json'), now = Date.now();
  const user = { created: now, sub_until: now + 86_400_000,
    privacy_consent: { text_processing: true, voice_processing: false, policy_version: '2026-08-26-vk-id-v1' } };
  await fs.writeFile(dataFile, JSON.stringify({ users: { [username]: user, [otherOwner]: user },
    progress: { [username]: {}, [otherOwner]: {} } }));
  const baseUrl = `http://127.0.0.1:${await availablePort()}`, output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: project, windowsHide: true,
    env: createReleaseServerEnvironment({ NODE_ENV: 'test', PORT: new URL(baseUrl).port, APP_URL: baseUrl,
      DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret, ADAPTIVE_LEARNING_ENABLED: 'false' }),
    stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => output.push(chunk.toString()));
  child.stderr.on('data', (chunk) => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = browserEngine === 'webkit' ? await webkit.launch({ headless: true })
    : await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const harness = await createActiveSubscriptionPage(browser, { baseUrl, username, jwtSecret,
    contextOptions: { viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const context = harness.context; page = harness.page; page.setDefaultTimeout(10_000);
  // Seed only UUID creation in this synthetic browser. The real option algorithm and persisted queue run unchanged.
  await context.addInitScript(() => {
    window.e2eWordMedia = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (...args) {
      for (const event of ['playing', 'ended', 'error']) this.addEventListener(event, () => {
        window.e2eWordMedia.push({ event, code: this.error?.code, readyState: this.readyState });
      }, { once: true });
      const result = play.apply(this, args);
      result?.catch(error => window.e2eWordMedia.push({ event: 'rejected', name: error.name, message: error.message }));
      return result;
    };
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value() {
      const next = Number(localStorage.getItem('e2e.words.uuid-counter') || 800) + 1;
      localStorage.setItem('e2e.words.uuid-counter', String(next));
      return `00000000-0000-4000-8000-${next.toString(16).padStart(12, '0')}`;
    } });
  });
  const guard = await prepareReleaseBrowserBoundary(context, { applicationOrigin: baseUrl,
    allowedHttpResponses: [{ method: 'GET', path: '/api/v1/me', status: 401 }] });
  let loggingOut = false;
  const unauthenticatedProbes = [];
  page.on('response', (response) => {
    if (response.status() === 401 && new URL(response.url()).pathname === '/api/v1/me') {
      unauthenticatedProbes.push({ duringExplicitLogout: loggingOut });
    }
  });
  const progressPosts = [], attemptPosts = [], speechRequests = [];
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'POST' && pathname === '/api/v1/progress/modules') progressPosts.push(request.postDataJSON());
    if (request.method() === 'POST' && pathname === '/api/v1/module-attempts') attemptPosts.push(request.postDataJSON());
  });
  const audioReady = new Promise((resolve) => { releaseAudio = resolve; });
  let observeSpeech;
  const speechSeen = new Promise((resolve) => { observeSpeech = resolve; });
  await page.route('**/api/v1/tts?**', async (route) => {
    speechRequests.push(new URL(route.request().url()).searchParams.get('text'));
    observeSpeech();
    await audioReady;
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: createLocalPcmWav(),
      headers: { 'X-EasyBoost-Response-Owner': username, 'Cache-Control': 'no-store' } });
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page, 'vocabulary');
  await page.locator('#w_primary_action').press('Enter');
  await page.locator('#scr2.on[data-vocabulary-view="practice"]').waitFor();
  assert.equal(await page.locator('#w_session_title').innerText(), 'Познакомься со словом');
  const speaker = page.locator('#w_card [data-word-speech]');
  assert.equal(await page.locator('#scr2 [data-word-speech]:visible').count(), 1, 'one word has one visible speech action');
  const word = await page.locator('#w_card .vocab-cue').innerText();
  const speakerBox = await speaker.boundingBox();
  await page.touchscreen.tap(speakerBox.x + speakerBox.width / 2, speakerBox.y + speakerBox.height / 2);
  await speaker.locator('span').getByText('Загружаю звук', { exact: true }).waitFor();
  await page.touchscreen.tap(speakerBox.x + speakerBox.width / 2, speakerBox.y + speakerBox.height / 2);
  assert.equal(await speaker.isDisabled(), true); assert.equal(await speaker.getAttribute('aria-busy'), 'true');
  await page.waitForFunction(() => document.querySelector('[data-word-speech]')?.dataset.speechState === 'loading');
  await waitForSignal(speechSeen, 'synthetic TTS request');
  assert.equal(speechRequests.length, 1, 'rapid repeated taps cannot dispatch another TTS request');
  await page.screenshot({ path: path.join(artifacts, 'mobile-audio-loading.png') });
  releaseAudio();
  await page.locator('[data-word-speech][data-speech-state="playing"]').waitFor();
  await page.locator('[data-word-speech][data-speech-state="idle"]').waitFor();
  assert.equal(speechRequests.length, 1);
  await page.locator('#w_primary_action').press('Enter');
  await page.getByRole('heading', { name: 'Выбери значение', exact: true }).waitFor();
  const currentChoices = await choices(page);
  assert.equal(currentChoices.length, 4); assert.equal(new Set(currentChoices.map((choice) => choice.value)).size, 4);
  const correctAnswer = await page.evaluate((currentWord) => window.EGE_WORDS.find((item) => item.w === currentWord).tr, word);
  const correctIndex = currentChoices.findIndex((choice) => choice.value === correctAnswer);
  assert.ok(correctIndex >= 0, 'the actual card translation is one of the choices');
  await page.locator('#w_opts [data-vocab-choice]').nth(correctIndex).check();
  const selected = await snapshot(page);
  await page.locator('#w_card [data-save-word]').press('Enter');
  assert.equal(await page.locator('#w_card [data-save-word]').innerText(), 'В моих словах');
  assert.equal(await page.locator('#w_card [data-save-word]').isDisabled(), true);
  assert.deepEqual(await snapshot(page), selected, 'saving a word does not grade or reset the current task');
  await page.locator('#toast').waitFor({ state: 'hidden' });
  await assertPracticeGeometry(page, '390px active recognition');
  await page.screenshot({ path: path.join(artifacts, 'mobile-active.png') });
  await page.setViewportSize({ width: 320, height: 844 });
  await assertPracticeGeometry(page, '320px active recognition');
  await page.screenshot({ path: path.join(artifacts, 'mobile-active-320.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertPracticeGeometry(page, 'desktop active recognition');
  await page.screenshot({ path: path.join(artifacts, 'desktop-first-viewport.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Открыть библиотеку слов', exact: true }).press('Enter');
  await page.getByRole('navigation', { name: 'Списки слов' }).getByRole('button', { name: 'Мои слова', exact: true }).press('Enter');
  await page.getByRole('heading', { name: 'Мои слова', exact: true }).waitFor();
  assert.equal(await page.locator('.vocab-word-open').filter({ hasText: word }).count(), 1);
  await page.screenshot({ path: path.join(artifacts, 'mobile-my-words.png') });
  await page.reload({ waitUntil: 'networkidle' });
  await resumeFromToday(page);
  assert.deepEqual(await snapshot(page), selected, 'library navigation and reload preserve the exact active attempt');
  assert.deepEqual(await choices(page), currentChoices.map((choice, index) => ({ ...choice, checked: index === correctIndex })),
    'choice order and pending selection survive reload');
  await page.locator('#w_primary_action').press('Enter');
  await page.locator('#w_area[data-session-phase="answer"]').waitFor();
  const answered = await snapshot(page), gradedEvents = answered.events.filter((event) => !event.introduced).length;
  assert.equal(gradedEvents, 1); assert.equal(answered.pendingResult.outcome, 'correct');
  await page.screenshot({ path: path.join(artifacts, 'mobile-answer.png') });
  const answeredChoices = await choices(page);
  const wordProgress = await page.evaluate((currentWord) => JSON.parse(JSON.stringify(window.S.srs[currentWord])), word);
  await page.reload({ waitUntil: 'networkidle' });
  await resumeFromToday(page);
  assert.deepEqual(await snapshot(page), answered, 'the already graded answer restores without a second grade');
  assert.deepEqual(await choices(page), answeredChoices);
  assert.deepEqual(await page.evaluate((currentWord) => window.S.srs[currentWord] ?? null, word), wordProgress,
    'an immediate reload must preserve the committed word mastery, not only its answer screen');
  await assertServerWordProgress(context, baseUrl, username, word, wordProgress);
  assert.equal((await snapshot(page)).events.filter((event) => !event.introduced).length, 1,
    'server reconciliation must not add another grade');
  const scheduledChecks=answered.queue.filter((task)=>task.mode==='receptive_meaning').length;
  assert.ok(scheduledChecks>=4&&scheduledChecks<=6,'the session keeps its bounded word plan');
  const positions = [correctIndex];
  for (let index = 1; index < scheduledChecks; index += 1) {
    await page.locator('#w_primary_action').press('Enter');
    await page.locator('#w_area[data-session-phase="review"]').waitFor();
    await page.locator('#w_primary_action').press('Enter');
    await page.getByRole('heading', { name: 'Познакомься со словом', exact: true }).waitFor();
    await page.locator('#w_primary_action').press('Enter');
    await page.getByRole('heading', { name: 'Выбери значение', exact: true }).waitFor();
    const taskWord = await page.locator('#w_card .vocab-cue').innerText();
    const correct = await page.evaluate((currentWord) => window.EGE_WORDS.find((item) => item.w === currentWord).tr, taskWord);
    const taskChoices = await choices(page), position = taskChoices.findIndex((choice) => choice.value === correct);
    assert.equal(taskChoices.length, 4); assert.equal(new Set(taskChoices.map((choice) => choice.value)).size, 4);
    assert.ok(position >= 0); positions.push(position);
    await page.locator('#w_opts [data-vocab-choice]').nth(position).check();
    await page.locator('#w_primary_action').press('Enter');
    await page.locator('#w_area[data-session-phase="answer"]').waitFor();
  }
  assert.ok(new Set(positions).size > 1, `the correct choice is not fixed to one position: ${positions}`);
  assert.equal((await snapshot(page)).events.filter((event) => !event.introduced).length, scheduledChecks);
  assert.equal(attemptPosts.length, 0, 'an unfinished session is not a completed module attempt');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Назад в раздел Практика', exact: true }).press('Enter');
  await page.locator('#aisy-shell-profile').press('Enter');
  await page.waitForFunction(() => document.getElementById('profile_action_dialog')?.dataset.bound === 'true');
  await page.locator('#profile_logout').click();
  await page.locator('#profile_action_dialog[open]').waitFor();
  loggingOut = true;
  await Promise.all([
    page.waitForEvent('load'),
    page.locator('#profile_action_dialog').getByRole('button', { name: 'Выйти', exact: true }).click(),
  ]);
  await page.locator('#scr5.on').waitFor();
  loggingOut = false;
  await context.addCookies([{ name: 'eb_token', value: jwt.sign({ u: otherOwner }, jwtSecret, { expiresIn: '1h' }),
    url: baseUrl, httpOnly: true, sameSite: 'Lax' }]);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page, 'vocabulary');
  const isolated = await page.evaluate(() => ({ owner: window.currentUser, runner: window.S.vocabularyRunner ?? null,
    personalWords: window.S.personalWords, srs: window.S.srs }));
  assert.equal(isolated.owner, otherOwner); assert.equal(isolated.runner, null);
  assert.deepEqual(isolated.personalWords, []); assert.deepEqual(isolated.srs, {});
  assert.doesNotMatch(await page.locator('#w_primary_action').innerText(), /Продолжить/u);
  assert.deepEqual(unauthenticatedProbes, [{ duringExplicitLogout: true }],
    'only the deliberate logout may produce a no-session probe');
  for (const post of progressPosts) assert.equal(Object.hasOwn(post.modules || {}, 'vocabularyRunner'), false,
    'the private active task never enters generic progress uploads, including during account switching');
  assert.deepEqual(guard.browserFailures, []); assert.deepEqual(guard.networkGuard.failures, []);
  assert.deepEqual(guard.paidBoundaryCalls, []);
  await fs.writeFile(path.join(artifacts, 'recovery-evidence.json'), JSON.stringify({
    status: 'passed', releaseVersion: manifest.releaseVersion,
    fixture: 'synthetic owner and locally generated PCM, no provider', word,
    sessionId: selected.sessionId, phaseBeforeReload: selected.phase, phaseAfterAnswerReload: answered.phase,
    correctPositions: positions, gradedEvents: scheduledChecks, speechRequests: speechRequests.length, completedAttemptPosts: attemptPosts.length,
    progressPosts: progressPosts.length, privateRunnerUploaded: false, ownerIsolation: true,
    serverGenericSrsConfirmed: true, serverWordProgressConfirmed: true,
  }, null, 2));
  console.log(`WORDS_RECOVERY_OK (${browserEngine}): one pending speech tap, varied choices, My Words, exact task/answer reload, no duplicate grade, owner isolation; 320/390/1440px; no provider calls.`);
  await context.close();
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => {});
    const state = await page.evaluate(() => {
      const runner = window.S?.vocabularyRunner, word = runner?.queue?.[runner.index]?.word;
      return { screen: window.cur?.(), title: document.querySelector('.screen.on h1')?.textContent,
        phase: document.getElementById('w_area')?.dataset.sessionPhase, view: document.getElementById('scr2')?.dataset.vocabularyView,
        primary: document.getElementById('w_primary_action')?.textContent, word, sessionId: runner?.sessionId,
        accountAction: document.getElementById('profile_action_status')?.textContent,
        accountNotice: document.getElementById('profile_account_notice')?.textContent,
        speechState: document.querySelector('[data-word-speech]')?.dataset.speechState,
        mediaEvents: window.e2eWordMedia,
        hasWordMastery: word ? Object.hasOwn(window.S?.srs || {}, word) : null,
        gradedEvents: runner?.events?.filter((event) => !event.introduced).length };
    }).catch(() => ({}));
    console.error('WORDS_RECOVERY_STATE', JSON.stringify(state));
  }
  throw error;
} finally {
  releaseAudio?.();
  await browser?.close();
  await stopProcess(child);
  if (temporary) await fs.rm(temporary, { recursive: true, force: true });
}
