import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { countWords, parseAndValidateWritingReview } from '../ai/writing.js';
import { availablePort, chromeExecutable, createActiveSubscriptionPage, stopProcess, waitForReady } from './browser-server-harness.js';

// Browser-contract fixtures only: these scores and tutor messages are synthetic,
// not a human-labelled corpus or evidence of a model's pedagogical accuracy.
const projectDirectory = fileURLToPath(new URL('..', import.meta.url));
const username = 'teaching-browser-user', jwtSecret = 'teaching-browser-local-secret-only-32';
const warning = 'Экспериментальная ИИ-оценка. Балл ориентировочный, может содержать ошибки и не является экспертным заключением.';
const answer = `Dear Emily,

Thanks for your email. It was lovely to hear about your new flat. I hope you and your family are enjoying the extra space.

My favourite room is my bedroom because it is quiet and I can read there after school. I usually help my parents with the washing-up and clean my room at weekends. I would prefer to live in a house with a small garden, although a flat near my school would be convenient too.

You mentioned your new pet. How old your dog is? What does it like eating? Who takes it for a walk when you are at school?

Write back soon and tell me more.

Best wishes,
Ann`;
const task38 = { topic: 'What helps teenagers learn English', surveyQuestion: 'Which activity helps you remember new English words best?', rows: [['Reading stories', 40], ['Talking to friends', 30], ['Using word cards', 20], ['Watching videos', 10]], plan: [
  'make an opening statement on the subject of the project;',
  'select and report 2–3 facts;',
  'make 1–2 comparisons where relevant and give your comments;',
  'outline a problem with remembering new words and suggest a solution;',
  'conclude by explaining your opinion on reviewing new words every day.',
] };
const task38Id = 'builtin:writing_38:teaching-survey';
let child, browser, temporaryDirectory;
try {
  temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'aisy-teaching-browser-'));
  const dataFile = path.join(temporaryDirectory, 'data.json'), now = Date.now();
  await fs.writeFile(dataFile, JSON.stringify({
    users: { [username]: { created: now, sub_until: now + 86400000, privacy_consent: { text_processing: true, voice_processing: true, policy_version: '2026-08-26-vk-id-v1', updated_at: new Date(now).toISOString() } } },
    progress: { [username]: {} },
    subscription_entitlements: { [username]: { voice_tutor: { starts_at: new Date(now - 1000).toISOString(), ends_at: new Date(now + 86400000).toISOString() } } },
  }));
  const port = await availablePort(), baseUrl = `http://127.0.0.1:${port}`, output = [];
  child = spawn(process.execPath, ['server.js'], { cwd: projectDirectory, env: {
    ...process.env, NODE_ENV: 'test', PORT: String(port), APP_URL: baseUrl, DATABASE_PROVIDER: 'file', DATA_FILE: dataFile, JWT_SECRET: jwtSecret,
    TELEGRAM_BOT_TOKEN: '', ADMIN_TELEGRAM_ID: '', XAI_ENABLED: 'false', GROQ_ENABLED: 'false', VOICE_TUTOR_ENABLED: 'false', ADAPTIVE_LEARNING_ENABLED: 'false',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', chunk => output.push(chunk.toString())); child.stderr.on('data', chunk => output.push(chunk.toString()));
  await waitForReady(baseUrl, child, output);
  browser = await chromium.launch({ headless: true, executablePath: await chromeExecutable() });
  const { page, context } = await createActiveSubscriptionPage(browser, { baseUrl, username, jwtSecret, contextOptions: { viewport: { width: 320, height: 720 }, reducedMotion: 'reduce', serviceWorkers: 'block' } });
  const screenshots = path.join(projectDirectory, '.scratch', 'aisy-teaching-quality-20260915', 'integration', 'screenshots');
  await fs.mkdir(screenshots, { recursive: true });
  const errors = [], networkTutorCalls = [], attempts = new Map(); let nextAttempt = 2101;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/\/voice-tutor\/|api\.x\.ai/u.test(request.url())) networkTutorCalls.push(request.url()); });
  const json = body => ({ status: 200, contentType: 'application/json', headers: { 'X-EasyBoost-Response-Owner': username }, body: JSON.stringify(body) });
  await page.route('**/task-bank.json', async route => {
    const response = await route.fetch(), bank = await response.json();
    bank.writing_task_38[0] = { id: task38Id, ...task38 };
    await route.fulfill({ response, body: JSON.stringify(bank) });
  });
  await page.route('**/api/v1/tasks/next', route => route.fulfill(json({ taskId: '831', externalId: task38Id, source: 'builtin', task: task38 })));
  await page.route('**/api/v1/ai/writing-attempts/*', route => route.fulfill(json(attempts.get(Number(new URL(route.request().url()).pathname.split('/').at(-1))))));
  await page.route('**/api/v1/ai/evaluate-writing', async route => {
    const payload = route.request().postDataJSON(), attemptId = nextAttempt++;
    const assignment = payload.taskType === 'writing_37' ? { from: 'Emily', stimulus: 'What is your favourite room? How do you help at home? Where would you like to live?', questionsTopic: 'her new pet' } : { ...task38, rows: task38.rows.map(([label, percent]) => ({ label, percent })) };
    const evaluatedInput = { ...payload, assignment }, words = countWords(payload.answer, evaluatedInput);
    const zero = words < 90, task = payload.taskType === 'writing_37' ? 37 : 38;
    const criteria = task === 37 ? [
      { name: 'Решение коммуникативной задачи', got: zero ? 0 : 2, max: 2 },
      { name: 'Организация текста', got: zero ? 0 : 2, max: 2 },
      { name: 'Языковое оформление', got: zero ? 0 : 1, max: 2 },
    ] : [{ name: 'Решение коммуникативной задачи', got: 3, max: 3 }, { name: 'Организация текста', got: 3, max: 3 }, { name: 'Лексика', got: 3, max: 3 }, { name: 'Грамматика', got: 3, max: 3 }, { name: 'Орфография и пунктуация', got: 2, max: 2 }];
    let review = { overall_got: criteria.reduce((sum, item) => sum + item.got, 0), overall_max: task === 37 ? 6 : 14, words, in_range: !zero,
      verdict: zero ? 'Работа не оценивается: недостаточный объём' : 'Проверь порядок слов в вопросе',
      sub: zero ? `В ответе ${words} слов — меньше 90. Поэтому по всем критериям выставлен ноль. Дополни письмо и отправь новую версию.` : 'Есть одна ошибка, влияющая на балл. Необязательное пожелание показано отдельно.',
      criteria, errors: zero || task === 38 ? [] : [
        { kind: 'warn', title: 'Можно сделать завершение теплее', wrong: '', right: '', note: 'Необязательное пожелание: балл не снижен.', example: '' },
        { kind: 'err', title: 'Порядок слов в вопросе', wrong: 'How old your dog is?', right: 'How old is your dog?', note: 'В прямом вопросе глагол is ставится перед подлежащим your dog. Сначала найди их в своём вопросе.', example: 'Where is your sister now?' },
      ] };
    // Use the real v10 deterministic parser for quotations and forced-zero copy.
    // The provider's score remains synthetic; no quality benchmark is implied.
    review = parseAndValidateWritingReview(JSON.stringify(review), evaluatedInput);
    assert.ok(review.errors.every(item => !item.wrong || payload.answer.includes(item.wrong)), 'all current quoted evidence occurs in the assessed answer');
    const work = { attemptId, t: task, taskId: payload.taskId, g: review.overall_got, m: review.overall_max, n: words, ts: Date.now() };
    const works = [...attempts.values()].map(detail => detail.evaluation.writingProgress.confirmedAttempt).concat(work);
    const evaluation = { contractVersion: 'writing-evaluation-response-v1', attemptId, provider: 'synthetic-browser', review,
      assessment: { mode: 'experimental', scoreKind: 'approximate', warning },
      evaluationScope: { fullWords: words, evaluatedWords: words, truncated: false, evaluatedLimit: task === 37 ? 140 : 250 },
      voiceTutor: { source: 'writing', attemptId, revision: 1, criterionChoices: criteria.flatMap((criterion, index) => criterion.got < criterion.max ? [{ index, label: criterion.name }] : []) },
      writingProgress: { version: 'writing-progress-v1', attemptCount: works.length, average: Math.round(works.reduce((sum, item) => sum + item.g / item.m, 0) / works.length * 100), works, confirmedAttempt: work } };
    attempts.set(attemptId, { contractVersion: 'writing-attempt-detail-v1', attemptId, taskType: payload.taskType, taskId: payload.taskId, answer: payload.answer, evaluation,
      assignment });
    await route.fulfill(json(evaluation));
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' }); await page.locator('#scr1.on').waitFor({ state: 'visible' });
  if (await page.locator('#privacySheet.open').count()) await page.locator('#privacyClose').click();
  await page.evaluate(() => window.nav('scr8')); await page.locator('#scr8.on #w_editor').waitFor({ state: 'visible' });
  await page.locator('#w_seg37').click(); await page.locator('#w_editor').fill(answer); await page.locator('#writing_primary_action').click();
  await page.locator('#scr12.on').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.writing-feedback--focus h3').innerText(), 'Порядок слов в вопросе');
  assert.equal(await page.locator('.writing-feedback--focus .writing-review-quote').innerText(), 'How old your dog is?');
  assert.equal(await page.locator('.writing-feedback-explanation').getAttribute('open'), null, 'correction stays behind an intentional reveal');
  assert.equal(await page.locator('.writing-other-feedback').getAttribute('open'), null, 'optional advice does not displace the score-loss issue');
  assert.equal(await page.locator('#rv_score').innerText(), '5');
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 });
    await page.locator('.writing-feedback--focus').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(screenshots, `writing-err-first-${width}.png`) });
  }
  const before = await page.evaluate(() => ({ drafts: window.S.drafts, works: window.S.works, essays: window.S.essays, revisions: window.S.writingRevisions }));
  await page.locator('.writing-feedback-explanation summary').click();
  assert.equal(await page.locator('.writing-feedback__correction').first().innerText(), 'How old is your dog?');
  assert.equal(await page.locator('#w_editor').inputValue(), answer, 'reading a correction never writes it into the draft');

  await page.evaluate(async () => {
    await window.loadVoiceTutor();
    const state = { calls: [], result: { mode: 'text', nonce: 'teaching-nonce', session: { id: 'teaching-session', state: 'diagnose', expires_at: new Date(Date.now() + 300000).toISOString() },
      capsule: { learning_mode: 'revision_required', source: { attempt_type: 'writing', attempt_id: 2101 }, skill: { label: 'Языковое оформление письма' }, item: { prompt: 'Перечитай вопрос из своей работы.', context: { label: 'Фрагмент', text: 'How old your dog is?' } }, rule: { explanation: 'Найди is и подлежащее your dog. В прямом вопросе is стоит перед подлежащим.' }, checks: {} },
      voice_tutor: { daily_remaining_seconds: 240, monthly_remaining_seconds: 1200 } } };
    window.__teachingTutor = state;
    window.configureVoiceTutor({ api: {
      responseOwner: () => window.EasyBoostSync.currentOwnerBinding().username,
      async get() { return { available: true, consent_required: false, reasons: [], policy_version: '2026-08-26-vk-id-v1' }; },
      async postIdempotent(route, body) { state.calls.push({ route, body }); return structuredClone(state.result); },
      async post(route, body) {
        state.calls.push({ route, body });
        if (route.endsWith('/events')) state.result.session.state = body.event.type === 'diagnosis_complete' ? 'explain' : 'ended';
        return structuredClone(state.result);
      },
    } });
  });
  const trigger = page.locator('#rv_err .voiceTutorTrigger').first(); await trigger.click();
  const sheet = page.locator('#voiceTutorSheet.open'); await sheet.waitFor({ state: 'visible' });
  await page.locator('#voiceTutorInput').fill('Не понимаю, куда поставить is.'); await page.locator('#voiceTutorAnswer button').click();
  await page.getByRole('button', { name: 'Перейти к доработке', exact: true }).waitFor({ state: 'visible' });
  assert.match(await page.locator('#voiceTutorCaptions').innerText(), /перед подлежащим/u);
  await page.getByRole('button', { name: 'Перейти к доработке', exact: true }).click();
  await page.waitForFunction(() => document.getElementById('voiceTutorStatus').dataset.state === 'complete');
  assert.equal(await page.locator('#voiceTutorAnswer').isHidden(), true);
  assert.match(await page.locator('#voiceTutorState').innerText(), /самостоятельно исправь.*не меняет.*балл/u);
  assert.doesNotMatch(await sheet.innerText(), /правило проверено на новом примере|освоено|навык восстановлен/iu);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'teaching sheet fits mobile and desktop');
    const finish = page.locator('#voiceTutorFinish'); await finish.scrollIntoViewIfNeeded();
    assert.equal(await finish.evaluate(node => { const rect = node.getBoundingClientRect(); return rect.width >= 44 && rect.height >= 44 && rect.left >= 0 && rect.right <= innerWidth + 1; }), true);
    if (width === 320) assert.equal(await page.locator('#voiceTutorStatus .vtStatusCopy').evaluate(node => node.getBoundingClientRect().width >= 200), true,
      'the completion explanation has a readable full-width column at 320px');
    await page.screenshot({ path: path.join(screenshots, `asya-return-${width}.png`) });
  }
  await page.locator('#voiceTutorFinish').click(); await sheet.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement.id), 'rv_primary_action', 'return focuses the exact current Writing revision action');
  assert.deepEqual(await page.evaluate(() => ({ drafts: window.S.drafts, works: window.S.works, essays: window.S.essays, revisions: window.S.writingRevisions })), before, 'explanation, reveal and return never mutate drafts or learning evidence');
  assert.deepEqual(await page.evaluate(() => window.__teachingTutor.calls.filter(call => call.route.endsWith('/events')).map(call => call.body.event.type)), ['diagnosis_complete', 'explanation_complete']);
  await page.locator('#rv_primary_action').click(); await page.locator('#scr8.on').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#w_editor').inputValue(), answer);
  const revised = answer.replace('How old your dog is?', 'How old is your dog?'); await page.locator('#w_editor').fill(revised);
  assert.match(await page.locator('#w_revision_panel').innerText(), /Новая версия.*ещё не проверена/su);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('asya:revision-required', { detail: { source: 'writing', attemptId: 2101, owner: window.EasyBoostSync.currentOwnerBinding() } })));
  assert.equal(await page.locator('#w_editor').inputValue(), revised, 'late return event cannot replace a self-edited draft');
  assert.equal(attempts.size, 1, 'self-edit is not silently regraded');

  await page.locator('#w_editor').fill('Dear Emily, thank you for your letter. Best wishes, Ann.'); await page.locator('#writing_primary_action').click();
  await page.locator('#scr12.on').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('rv_score').textContent === '0' || !document.getElementById('rv_error_state').hidden);
  assert.equal(await page.locator('#rv_error_state').isHidden(), true, await page.locator('#rv_error_state').innerText());
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('#rv_score').innerText(), '0');
    assert.match(await page.locator('#rv_verdict').innerText(), /Недостаточный объём для оценивания/u);
    assert.match(await page.locator('#rv_sub').innerText(), /Дополни ответ своими словами до 100–140 слов/u);
    assert.match(await page.locator('#rv_err').innerText(), /В ответе 10 слов.*с 90 слов.*за всё задание выставляется ноль/su);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(screenshots, `writing-zero-${width}.png`) });
    const reasonPosition = await page.evaluate(() => {
      const reason = document.getElementById('rv_sub').getBoundingClientRect(), area = document.getElementById('rv_content').getBoundingClientRect();
      return { top: reason.top, bottom: reason.bottom, areaTop: area.top, areaBottom: area.bottom, scrollTop: document.getElementById('rv_content').scrollTop };
    });
    assert.ok(reasonPosition.top >= reasonPosition.areaTop - 1 && reasonPosition.bottom <= reasonPosition.areaBottom + 1,
      `new zero review opens with its reason visible instead of retaining the previous review scroll: ${JSON.stringify(reasonPosition)}`);
  }
  await page.locator('#rv_edit_action').click(); await page.locator('#w_seg38').click();
  assert.equal(await page.locator('#w_prompt').innerText().then(text => text.includes(task38.surveyQuestion)), true,
    'the selected task preserves the survey question supplied by the source bank');
  assert.deepEqual(await page.locator('#w_prompt .writing-task-rules li').allTextContents(), task38.plan,
    'all five authored plan points survive selection, including the exact conclusion requirement');
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 720 : 900 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.match(await page.locator('#w_prompt').innerText(), /Вопрос опроса/u);
    assert.ok((await page.locator('#w_prompt').innerText()).includes(task38.surveyQuestion));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(screenshots, `writing-survey-${width}.png`) });
    const questionPosition = await page.locator('#w_prompt p').filter({ hasText: 'Вопрос опроса:' }).evaluate(node => {
      const question = node.getBoundingClientRect(), area = document.getElementById('w8_area').getBoundingClientRect();
      return { top: question.top, bottom: question.bottom, areaTop: area.top, areaBottom: area.bottom };
    });
    assert.ok(questionPosition.top >= questionPosition.areaTop - 1 && questionPosition.bottom <= questionPosition.areaBottom + 1,
      `switching tasks exposes the selected survey condition rather than the previous editor scroll: ${JSON.stringify(questionPosition)}`);
  }
  await page.setViewportSize({ width: 320, height: 720 });
  const lastPlanPoint = page.locator('#w_prompt .writing-task-rules li').last();
  await lastPlanPoint.scrollIntoViewIfNeeded();
  const finalPointPosition = await lastPlanPoint.evaluate(node => {
    const point = node.getBoundingClientRect(), area = document.getElementById('w8_area').getBoundingClientRect();
    return { top: point.top, bottom: point.bottom, areaTop: area.top, areaBottom: area.bottom };
  });
  assert.ok(finalPointPosition.top >= finalPointPosition.areaTop - 1 && finalPointPosition.bottom <= finalPointPosition.areaBottom + 1,
    'the final authored requirement remains reachable above the fixed action on a narrow phone');
  await page.screenshot({ path: path.join(screenshots, 'writing-full-plan-320.png') });
  assert.deepEqual(errors, []); assert.deepEqual(networkTutorCalls, []);
  await context.close();
  console.log('Teaching feedback Chromium E2E passed: source quotes, err-first, voluntary reveal, self-edit, revision-required return, zero reason and selected survey at 320/1440; synthetic providers only.');
} finally {
  if (browser) await browser.close(); await stopProcess(child);
  if (temporaryDirectory) await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
