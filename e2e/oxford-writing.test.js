import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from 'playwright/test';
import { chromeExecutable } from './browser-server-harness.js';
import { startOxfordFixture } from '../evidence/06-pg-fixture.mjs';

const writing = '/api/v1/ai/evaluate-writing';
const statusPath = '/api/v1/ai/writing-evaluation-status';
const history = '/api/v1/ai/writing-attempts';
const sport = 'builtin:writing_38:teen-sport';
const output = path.resolve(process.env.AISY_OXFORD_EVIDENCE || 'evidence/06-web');
const ready = { timeout: 15000 };
const processing = { timeout: 55000 };
const screenshots = [];
const observations = [];
const answer38 = [
  'For my project on why teenagers do sport, I found a survey that describes several reasons for taking part in physical activity. I am going to examine the main figures and say why these activities matter to young people.',
  'According to the survey, keeping fit is the most common reason, chosen by 45% of the teenagers. Meeting friends comes next and accounts for 25%. A further 18% take part to achieve results and win, while 12% gave other reasons.',
  'The figure for keeping fit is 20 percentage points higher than the figure for meeting friends. One explanation is that any kind of regular exercise can improve health, whereas making new friends is more likely in a team or a club.',
  'A problem teenagers can face is that their timetable leaves little time for organised activities. Schools could offer short sessions directly after lessons, so pupils would have a chance to exercise before going home. Local clubs could publish clear information about free activities for beginners.',
  'In my opinion, sport gives teenagers a practical way to look after their health. It can also help them make friends and learn to work with others. I believe opportunities should be available even to young people who do not want to compete.',
].join('\n\n');
const edited38 = answer38.replace('practical way', 'useful daily opportunity');
const letter = [
  'Dear Emily,',
  'Thanks for your letter. It was great to hear about your new flat and school.',
  'I changed schools two years ago when my family moved to another part of town. I usually make new friends by joining a club and speaking to people who share my interests. What I like most about my school is the library, because it is a quiet place to read and work.',
  'I would love to know more about your flat. How many rooms does it have? What can you see from your bedroom window? Have you put any pictures on the walls yet?',
  'Write back soon.',
  'Best wishes,',
  'Alex',
].join('\n');
const recoveryLetter = letter.replace('quiet place to read and work','pleasant place to study with friends');

function record(caseName, evidence = {}) {
  const row = { case: caseName, ...evidence };
  observations.push(row);
  console.log(JSON.stringify(row));
}

async function screenshot(page, name) {
  const file = name + '.png';
  await page.screenshot({ path: path.join(output, file), animations: 'disabled' });
  screenshots.push(file);
}

const editing = (page) => page.locator('#scr8.on #w_editor');
const result = (page) => page.locator('#scr12.on #rv_result');
const primary = (page) => page.locator('#scr8.on #writing_primary_action');
const pathname = (url) => new URL(url).pathname;

async function showToday(page, origin) {
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#scr1.on #today-open-workshop')).toBeVisible(ready);
}

async function login(page, origin) {
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  const signIn = page.getByRole('button', { name: 'Войти через VK ID', exact: true });
  await expect(signIn).toBeEnabled(ready);
  const callback = page.waitForResponse((res) => pathname(res.url()) === '/api/v1/auth/vk/callback');
  await signIn.click();
  assert.equal((await callback).status(), 303);
  await expect(page.locator('#scr1.on #today-open-workshop')).toBeVisible(ready);
}

async function signOut(page, origin) {
  await showToday(page, origin);
  await page.locator('#aisy-shell-header [aria-label="Профиль"]').click();
  await page.locator('#profile_logout').click();
  await page.locator('#profile_action_accept').click();
  await expect(page.getByRole('button', { name: 'Войти через VK ID', exact: true })).toBeVisible(ready);
  await page.waitForLoadState('networkidle');
  await page.goto('about:blank');
}

async function findProject(page) {
  const title = page.locator('#w_comparison .writing-comparison__topic');
  for (let rotation=0; rotation<4; rotation+=1) {
    if (await title.textContent() === 'Why teenagers do sport') return;
    await page.locator('#w_new_topic').click();
  }
  await expect(title).toHaveText('Why teenagers do sport');
}

async function useOxford(page, origin, task) {
  await showToday(page, origin);
  await page.locator('#today-open-workshop').click();
  await page.locator('#aisy-workshop.on [data-workshop-action=enter]').click();
  await page.locator('#aisy-workshop.on [data-workshop-action=map]').click();
  await page.locator('#aisy-workshop.on [data-workshop-skill=writing] .atlas-flag').click();
  await expect(editing(page)).toBeVisible();
  const selector = page.locator('#w_seg' + task);
  if (await selector.getAttribute('aria-checked') !== 'true') await selector.click();
  await expect(selector).toHaveAttribute('aria-checked','true');
  if (task===38) await findProject(page);
}

async function openWritingViaPractice(page, origin) {
  await showToday(page, origin);
  await page.locator('#aisy-shell-nav [data-destination=practice]').click();
  await page.locator('#aisy-practice.on [data-skill=writing] button').click();
}

async function usePractice(page, origin, task) {
  await openWritingViaPractice(page, origin);
  await expect(editing(page)).toBeVisible();
  const selector = page.locator('#w_seg' + task);
  if (await selector.getAttribute('aria-checked') !== 'true') await selector.click();
  await expect(selector).toHaveAttribute('aria-checked','true');
  if (task===38) await findProject(page);
}

async function me(context, origin) {
  const response = await context.request.get(origin + '/api/v1/me');
  assert.equal(response.status(), 200);
  const session = await response.json();
  assert.equal(session.active, true);
  assert.equal(session.capabilities.workshop, true);
  return session.username;
}

async function attempt(context, origin, owner, id, answer) {
  const response = await context.request.get(origin + history + '/' + id, { headers: { 'X-EasyBoost-Expected-Owner': owner } });
  const payload = await response.json();
  assert.equal(response.status(),200,payload.error?.code);
  const detail = payload.attempt || payload;
  assert.equal(detail.attemptId, id);
  assert.equal(detail.answer, answer);
  return detail;
}

async function openHistory(page, origin, id) {
  await showToday(page, origin);
  await page.locator('#aisy-shell-nav [data-destination=progress]').click();
  await page.locator('#scr10.on #progress_tab_works').click();
  if (id !== undefined) {
    const entry = page.locator('#progress_work_list [data-writing-attempt="' + id + '"]');
    await expect(entry).toBeEnabled(ready);
    await screenshot(page, 'history-' + id);
    await entry.click();
    await expect(result(page)).toBeVisible(ready);
  }
}

async function originalInReview(page, answer) {
  const details = page.locator('#scr12.on #rv_original');
  if (await details.evaluate((node) => !node.open)) await details.locator('summary').click();
  await expect(page.locator('#scr12.on #rv_original_text')).toHaveText(answer);
}

async function networkBarrier(page) {
  await page.waitForLoadState('networkidle');
  await page.goto('about:blank');
}

async function setAnswer(page, answer) {
  await editing(page).fill(answer);
  await expect(page.locator('#w_draft_status')).toHaveAttribute('data-state','saved');
}

async function submit(page, { double = false } = {}) {
  const sent = page.waitForRequest((req) => req.method() === 'POST' && pathname(req.url()) === writing);
  if (double) await primary(page).evaluate((button) => { button.click(); button.click(); });
  else await primary(page).click();
  const request = await sent;
  const key = await request.headerValue('Idempotency-Key');
  assert.match(key, /^[0-9a-f-]{36}$/i);
  return { key, task: request.postDataJSON(), request };
}

async function compareSport(page) {
  const widget = page.locator('#scr8.on #w_comparison');
  await expect(widget).toContainText('Why teenagers do sport');
  await widget.locator('[data-writing-comparison-row="0"]').click();
  await widget.locator('[data-writing-comparison-row="1"]').click();
  await expect(page.locator('#w_comparison_result')).toContainText('20 п. п.');
  await expect(page.locator('#w_comparison_result')).toContainText('45%');
  await expect(page.locator('#w_comparison_result')).toContainText('25%');
  await screenshot(page, 'comparison-45-25');
  await page.locator('#w_comparison_write').click();
  await expect(editing(page)).toBeFocused();
  await expect(page.locator('#w_editor_comparison')).toContainText('20 п. п.');
}

async function draftChanges(page) {
  await expect(editing(page)).toHaveValue('');
  await compareSport(page);
  await setAnswer(page, answer38);
  await screenshot(page,'writer-project38');
  await page.locator('#w_new_topic').click();
  await expect(page.locator('#w_prompt')).toContainText('How teenagers spend their free time');
  await expect(editing(page)).toHaveValue('');
  assert.equal(await page.locator('#w_prompt [data-writing-comparison-row][aria-pressed=true]').count(),0);
  for (let rotation = 0; rotation < 3; rotation += 1) {
    if ((await page.locator('#w_prompt').textContent()).includes('Why teenagers do sport')) break;
    await page.locator('#w_new_topic').click();
  }
  await expect(page.locator('#w_prompt')).toContainText('Why teenagers do sport');
  await expect(editing(page)).toHaveValue(answer38);
  await expect(page.locator('#w_comparison_result')).toContainText('20 п. п.');
  record('project38 selects source rows and survives theme cycle', { taskId: sport, rows: [45,25], difference: 20 });
}

async function storedVersion(pool,owner,id) {
  const stored = await pool.query('SELECT prompt_version FROM writing_attempts WHERE username=$1 AND id=$2',[owner,id]);
  assert.equal(stored.rowCount,1);
  return stored.rows[0].prompt_version;
}

async function versionedArchive(pool, owner, sourceId, version) {
  const copied = await pool.query(`
    INSERT INTO writing_attempts
      (username, task_type, assignment, answer, evaluated_answer, review, provider, prompt_version, status, model,
       source_task_ref, created_at, evaluated_at)
    SELECT username, task_type, assignment, answer, evaluated_answer, review, provider, $3, status, model,
      source_task_ref, now()-interval '2 days', now()-interval '2 days'
      FROM writing_attempts WHERE id=$1 AND username=$2 RETURNING id
  `, [sourceId,owner,version]);
  assert.equal(copied.rowCount,1);
  return Number(copied.rows[0].id);
}

async function claimedStatus(context, origin, owner, idempotencyKey) {
  const response = await context.request.get(origin + statusPath, {
    headers: { 'Idempotency-Key': idempotencyKey, 'X-EasyBoost-Expected-Owner': owner },
  });
  return { status: response.status(), payload: await response.json() };
}

async function waitForClaim(context, origin, owner, key, wanted) {
  let seen;
  await expect.poll(async () => {
    seen = await claimedStatus(context,origin,owner,key);
    return seen.status;
  },processing).toBe(wanted);
  return seen.payload;
}

async function chooseRecoveryButton(page) {
  const action = page.locator('#scr12.on #rv_primary_action');
  await expect(action).toHaveText(/Проверить статус/u, ready);
  await action.click();
}

let fixture;
let browser;
let page;
const posts = [];
const gets = [];
const browserFailures = [];
const external = [];
const postCalls = () => fixture.calls.filter((call) => call.method === 'POST');
const scope = (response) => response.evaluation || response;
const providerPosts = () => postCalls().length;

try {
  await fs.mkdir(output,{recursive:true});
  fixture = await startOxfordFixture();
  const origin = fixture.origin;
  record('isolated PostgreSQL and test-only local provider', {pg:fixture.pg});
  browser = await chromium.launch({ headless:true, executablePath:await chromeExecutable() });
  const context = await browser.newContext({
    viewport:{width:390,height:844}, deviceScaleFactor:1, colorScheme:'light',
    isMobile:true, hasTouch:true, reducedMotion:'reduce', serviceWorkers:'block',
  });
  await context.addInitScript((appOrigin) => {
    if (location.origin === appOrigin && !localStorage.getItem('aisy.onboarding.completion')) {
      localStorage.setItem('aisy.onboarding.completion',JSON.stringify({version:1,completedAt:'2026-01-01T00:00:00.000Z'}));
    }
  },origin);
  await context.route('**/*',(route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    external.push(url.origin);
    return route.abort('blockedbyclient');
  });
  page = await context.newPage();
  page.on('pageerror',(error) => browserFailures.push(error.message));
  page.on('request',(request) => {
    if (pathname(request.url()) === writing && request.method() === 'POST') posts.push(request);
    if (pathname(request.url()) === statusPath && request.method() === 'GET') gets.push(request);
  });

  await login(page,origin);
  const ownerA = await me(context,origin);
  await useOxford(page,origin,38);
  await draftChanges(page);
  await usePractice(page,origin,38);
  await expect(editing(page)).toHaveValue(answer38);
  await expect(page.locator('#w_comparison_result')).toContainText('20 п. п.');
  record('same task and draft from Practice and restored document',{taskId:sport});
  await useOxford(page,origin,38);

  const firstCount = providerPosts();
  const uiPostsBefore = posts.length;
  const hold38 = fixture.schedule('hold');
  const project = await submit(page,{double:true});
  assert.equal(project.task.taskId,sport);
  assert.equal(project.task.answer,answer38);
  await expect.poll(providerPosts,ready).toBe(firstCount+1);
  hold38.release();
  await expect(result(page)).toBeVisible(processing);
  const projectResponse = await project.request.response();
  assert.equal(projectResponse.status(),200);
  const projectId = (await projectResponse.json()).attemptId;
  assert.ok(Number.isSafeInteger(projectId));
  assert.equal(providerPosts(),firstCount+1);
  assert.equal(posts.length,uiPostsBefore+1);
  const originalProject = await attempt(context,origin,ownerA,projectId,answer38);
  const projectVersion = await storedVersion(fixture.pool,ownerA,projectId);
  assert.equal(projectVersion,'writing-v9');
  await originalInReview(page,answer38);
  await screenshot(page,'result-project38');
  record('double submit wrote one project and called provider once', {attemptId:projectId,version:projectVersion,key:project.key});

  await page.locator('#scr12.on #rv_edit_action').click();
  await expect(editing(page)).toHaveValue(answer38);
  await setAnswer(page,edited38);
  await expect(page.locator('#w_revision_panel')).toContainText('Новая версия · ещё не проверена',ready);
  const unchanged = await attempt(context,origin,ownerA,projectId,answer38);
  assert.deepEqual(scope(unchanged).review,scope(originalProject).review);
  await usePractice(page,origin,38);
  await expect(editing(page)).toHaveValue(edited38);
  await expect(page.locator('#w_comparison_result')).toContainText('20 п. п.');
  await networkBarrier(page);
  await fixture.restart();
  const projectStatus = await claimedStatus(context,origin,ownerA,project.key);
  assert.equal(projectStatus.status,200);
  assert.equal(projectStatus.payload.attemptId,projectId);
  assert.equal(providerPosts(),firstCount+1);
  await openHistory(page,origin,projectId);
  await originalInReview(page,answer38);
  await screenshot(page,'archived-original-project38');
  await usePractice(page,origin,38);
  await expect(editing(page)).toHaveValue(edited38);
  record('server restart history opens original checked project; edited draft survives', {
    attemptId:projectId, status:projectStatus.status, providerPosts:1,
  });

  const archives = [];
  for (const version of ['writing-v9','writing-v12']) {
    const id = await versionedArchive(fixture.pool,ownerA,projectId,version);
    await attempt(context,origin,ownerA,id,answer38);
    assert.equal(await storedVersion(fixture.pool,ownerA,id),version);
    await openHistory(page,origin,id);
    await originalInReview(page,answer38);
    archives.push({id,version});
  }
  record('history opens legacy PostgreSQL rows without response snapshots', { archives });

  await useOxford(page,origin,37);
  await setAnswer(page,letter);
  await screenshot(page,'writer-letter37');
  const beforeLetter = providerPosts();
  fixture.schedule('reject');
  const rejected = await submit(page);
  assert.equal(rejected.task.taskType,'writing_37');
  const failedButton = page.locator('#scr12.on #rv_primary_action');
  await expect(failedButton).toHaveText(/Повторить проверку/u, processing);
  await screenshot(page,'confirmed-letter-error');
  assert.equal(providerPosts(),beforeLetter+1);
  const failedClaim = await claimedStatus(context,origin,ownerA,rejected.key);
  assert.ok(failedClaim.status>=400);
  const retryRequest = page.waitForRequest((req) => req.method()==='POST' && pathname(req.url())===writing);
  fixture.schedule('success');
  await failedButton.click();
  const retry = await retryRequest;
  const repeatKey = await retry.headerValue('Idempotency-Key');
  assert.notEqual(repeatKey,rejected.key);
  assert.deepEqual(retry.postDataJSON(),rejected.task);
  const repeatResult = await waitForClaim(context,origin,ownerA,repeatKey,200);
  await expect(result(page)).toBeVisible(processing);
  await originalInReview(page,letter);
  assert.equal(providerPosts(),beforeLetter+2);
  record('known rejection and explicit safe retry', {
    failedKey:rejected.key, failedHttp:failedClaim.status, failedCode:failedClaim.payload.error?.code,
    repeatKey, attemptId:repeatResult.attemptId, providerPosts:2,
  });

  await usePractice(page,origin,37);
  await setAnswer(page,recoveryLetter);
  const beforeLoss = providerPosts();
  const held = fixture.schedule('hold');
  let accepted;
  let capturedLoss = false;
  const loseBrowserReply = async (route) => {
    if (route.request().method() !== 'POST' || capturedLoss) return route.continue();
    capturedLoss = true;
    const forwarded = await route.fetch();
    accepted = { code:forwarded.status(), body:await forwarded.json() };
    await route.abort('failed');
  };
  await page.route('**/api/v1/ai/evaluate-writing',loseBrowserReply);
  const loss = await submit(page);
  await expect.poll(() => accepted?.code,ready).toBe(409);
  assert.equal(accepted.body.error?.code,'WRITING_EVALUATION_IN_PROGRESS');
  await page.unroute('**/api/v1/ai/evaluate-writing',loseBrowserReply);
  await expect.poll(providerPosts,ready).toBe(beforeLoss+1);
  await expect(page.locator('#scr12.on #rv_primary_action')).toHaveText(/Проверить статус/u, processing);
  const keyStorage = await page.evaluate((key) => {
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith('easyboost.writing-evaluation.v1:')) continue;
      const envelope = JSON.parse(localStorage.getItem(name));
      const row = envelope.records.find((item) => item.key === key);
      if (!row) continue;
      // Keep the exact accepted payload/key in the pre-Oxford WIP envelope shape.
      delete row.draftKey;
      delete row.adaptiveContext;
      localStorage.setItem(name,JSON.stringify(envelope));
      return true;
    }
    return false;
  },loss.key);
  assert.equal(keyStorage,true,'accepted key persisted after browser response loss in the WIP envelope');
  const pending = await claimedStatus(context,origin,ownerA,loss.key);
  assert.equal(pending.status,409);
  const requestsBeforeRecovery = posts.length;
  await networkBarrier(page);
  await fixture.restart();
  held.release();
  const savedLoss = await waitForClaim(context,origin,ownerA,loss.key,200);
  await openWritingViaPractice(page,origin);
  await expect.poll(async () => {
    for (const statusRequest of gets) {
      if (await statusRequest.headerValue('Idempotency-Key') === loss.key) return true;
    }
    return false;
  },ready).toBe(true);
  if (await page.locator('#scr12.on #rv_error_state').isVisible()) await chooseRecoveryButton(page);
  await expect(result(page)).toBeVisible(processing);
  await originalInReview(page,recoveryLetter);
  await attempt(context,origin,ownerA,savedLoss.attemptId,recoveryLetter);
  assert.equal(await storedVersion(fixture.pool,ownerA,savedLoss.attemptId),'writing-v9');
  assert.equal(posts.length,requestsBeforeRecovery);
  assert.equal(providerPosts(),beforeLoss+1);
  record('accepted POST response lost; same key GET after restart, no second POST', {
    key:loss.key, accepted:accepted.code, beforeRestart:pending.status,
    attemptId:savedLoss.attemptId, providerPosts:1, envelope:'easyboost.writing-evaluation.v1 (pre-Oxford fields)',
  });

  await usePractice(page,origin,37);
  await page.locator('#w_new_topic').click();
  const differentDraft = 'This is a later synthetic draft for a different topic. It must not be replaced by the previously checked letter.';
  await setAnswer(page,differentDraft);
  const authority = await page.evaluate(() => window.EasyBoostStore.readCurrentOwner());
  const generation = authority.ownerGeneration ?? authority.generation ?? 0;
  const legacy = {
    version:1, owner:ownerA, ownerGeneration:generation, revision:1,
    records:[{id:loss.key,key:loss.key,payload:loss.task,draftKey:'d37_0',
      draft:recoveryLetter,adaptiveContext:null,parkedAt:Date.now()}],
    detachedContext:null,selectedDraft:null,
  };
  await page.evaluate(({ snapshot }) => localStorage.setItem(
    'easyboost.writing-recovery.v1:' + encodeURIComponent(snapshot.owner) + ':' + snapshot.ownerGeneration,
    JSON.stringify(snapshot),
  ),{ snapshot:legacy });
  await usePractice(page,origin,37);
  await expect(editing(page)).toHaveValue(differentDraft);
  const recovery = page.locator('#w_recovery [data-writing-recovery-status]');
  await expect(recovery).toBeVisible(ready);
  await recovery.click();
  await expect(result(page)).toBeVisible(processing);
  await originalInReview(page,recoveryLetter);
  await usePractice(page,origin,37);
  await expect(editing(page)).toHaveValue(differentDraft);
  assert.equal(posts.length,requestsBeforeRecovery);
  assert.equal(providerPosts(),beforeLoss+1);
  record('released recovery envelope reopens by original key and leaves the other draft intact',{attemptId:savedLoss.attemptId,key:loss.key});

  await signOut(page,origin);
  await fixture.switchOwner('B');
  await login(page,origin);
  const ownerB = await me(context,origin);
  assert.notEqual(ownerB,ownerA);
  await usePractice(page,origin,38);
  await expect(editing(page)).toHaveValue('');
  assert.equal(await page.locator('#w_prompt [data-writing-comparison-row][aria-pressed=true]').count(),0);
  await openHistory(page,origin);
  await expect(page.locator('#progress_history')).toHaveAttribute('data-state','empty',ready);
  const deniedDetail = await context.request.get(origin + history + '/' + projectId,{
    headers:{'X-EasyBoost-Expected-Owner':ownerB},
  });
  assert.equal(deniedDetail.status(),404);
  const deniedStatus = await claimedStatus(context,origin,ownerB,loss.key);
  assert.equal(deniedStatus.status,404);
  await signOut(page,origin);
  await fixture.switchOwner('A');
  await login(page,origin);
  assert.equal(await me(context,origin),ownerA);
  await usePractice(page,origin,38);
  await expect(editing(page)).toHaveValue(edited38);
  await expect(page.locator('#w_comparison_result')).toContainText('20 п. п.');
  record('same browser switched A to B to A; B cannot read drafts, pairs, works or status', {deniedDetail:404,deniedStatus:404});

  const database = await fixture.pool.query(
    'SELECT id, status, task_type, prompt_version FROM writing_attempts WHERE username=$1 AND idempotency_key IS NOT NULL ORDER BY id',
    [ownerA],
  );
  assert.equal(database.rowCount,4);
  assert.equal(database.rows.filter((row) => row.status==='completed').length,3);
  assert.equal(database.rows.filter((row) => row.status==='failed').length,1);
  assert.equal(providerPosts(),4);
  assert.deepEqual(external,[]);
  assert.deepEqual(browserFailures,[]);
  record('postgresql and provider totals', {
    claims:database.rows, providerPosts:providerPosts(), providerGets:fixture.calls.filter((call) => call.method==='GET').length,
    browserPosts:posts.length, externalRequests:external.length, ignoredProviderCalls:fixture.ignoredCalls.length,
    browserVersion:browser.version(),
    screenshots,
  });
} catch (error) {
  if (page && await fs.stat(output).catch(()=>null)) await screenshot(page,'failure').catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  await fixture?.stop();
  await fs.writeFile(path.join(output,'observations.json'),JSON.stringify(observations,null,2)+'\n');
}
