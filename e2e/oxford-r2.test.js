import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from 'playwright/test';
import { chromeExecutable } from './browser-server-harness.js';
import { startOxfordFixture } from '../evidence/06-pg-fixture.mjs';

const writing = '/api/v1/ai/evaluate-writing';
const statusPath = '/api/v1/ai/writing-evaluation-status';
const workPath = '/api/v1/ai/writing-attempts';
const projectTitle = 'Why teenagers do sport';
const projectId = 'builtin:writing_38:teen-sport';
const ordinaryKey = 'd38_0';
const restoredKey = 'd38_12345678';
const wait = { timeout: 15000 };
const pendingWait = { timeout: 55000 };
const evidence = path.resolve(process.env.AISY_OXFORD_EVIDENCE || 'evidence/06-r2-web');
const snapshots = [];
const posts = [];
const statusRequests = [];
const external = [];
const browserErrors = [];
const report = [];
const textHash = (value) => createHash('sha256').update(value).digest('hex');

const project = [
  'For my project on why teenagers do sport, I found a survey that describes several reasons for taking part in physical activity. I am going to examine the main figures and say why these activities matter to young people.',
  'According to the survey, keeping fit is the most common reason, chosen by 45% of the teenagers. Meeting friends comes next and accounts for 25%. A further 18% take part to achieve results and win, while 12% gave other reasons.',
  'The figure for keeping fit is 20 percentage points higher than the figure for meeting friends. One explanation is that any kind of regular exercise can improve health, whereas making new friends is more likely in a team or a club.',
  'A problem teenagers can face is that their timetable leaves little time for organised activities. Schools could offer short sessions directly after lessons, so pupils would have a chance to exercise before going home. Local clubs could publish clear information about free activities for beginners.',
  'In my opinion, sport gives teenagers a practical way to look after their health. It can also help them make friends and learn to work with others. I believe opportunities should be available even to young people who do not want to compete.',
].join('\n\n');
const restoredProject = project.replace(
  'The figure for keeping fit is 20 percentage points higher than the figure for meeting friends.',
  'Achieving results and winning is six percentage points more common than the group of other reasons.',
).replace(
  'One explanation is that any kind of regular exercise can improve health, whereas making new friends is more likely in a team or a club.',
  'One possible explanation is that competitions set a clear goal for young people, while the remaining activities usually reflect a range of personal motives.',
);
const makeLetter = (version) => [
  'Dear Emily,',
  'Thanks for your letter. It was great to hear about your new flat and school.',
  'I changed schools two years ago when my family moved to another part of town. I usually make new friends by joining a club and speaking to people who share my interests.',
  version === 'historical' ? 'My favourite place at school is our library because I can read there quietly.'
    : 'What I like most about school is our art room because it always gives me a new idea.',
  'How many rooms does your flat have? What can you see from your window? Have you put pictures on the walls yet?',
  'Write back soon.',
  'Best wishes,',
  'Alex',
].join('\n');

function record(name, detail = {}) {
  const event = { case: name, ...detail };
  report.push(event);
  console.log(JSON.stringify(event));
}

async function screenshot(page, name, visible = null) {
  if (visible) await visible.scrollIntoViewIfNeeded();
  const file = name + '.png';
  await page.screenshot({ path: path.join(evidence, file), animations: 'disabled' });
  snapshots.push(file);
}

const editor = (page) => page.locator('#scr8.on #w_editor');
const result = (page) => page.locator('#scr12.on #rv_result');
const writingButton = (page) => page.locator('#scr8.on #writing_primary_action');
const firstAction = (page) => page.locator('#scr12.on #rv_primary_action');
const comparison = (page) => page.locator('#w_comparison_result');
const selectedRows = (page) => page.locator('#w_comparison [aria-pressed=true]');

async function today(page, origin) {
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#scr1.on #today-open-workshop')).toBeVisible(wait);
}

async function login(page, origin) {
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  const signIn = page.getByRole('button', { name: 'Войти через VK ID', exact: true });
  await expect(signIn).toBeEnabled(wait);
  const callback = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/v1/auth/vk/callback');
  await signIn.click();
  assert.equal((await callback).status(),303);
  await expect(page.locator('#scr1.on #today-open-workshop')).toBeVisible(wait);
  const session = await page.request.get(origin + '/api/v1/me');
  assert.equal(session.status(),200);
  const me = await session.json();
  assert.equal(me.active,true);
  assert.equal(me.capabilities.workshop,true);
  return me.username;
}

async function park(page) {
  await page.waitForLoadState('networkidle');
  await page.goto('about:blank');
}

async function logout(page, origin) {
  await today(page,origin);
  await page.locator('#aisy-shell-header [aria-label="Профиль"]').click();
  await page.locator('#profile_logout').click();
  await page.locator('#profile_action_accept').click();
  await expect(page.getByRole('button', { name: 'Войти через VK ID', exact: true })).toBeVisible(wait);
  await park(page);
}

async function selectTask(page, task) {
  const control = page.locator('#w_seg' + task);
  if (await control.getAttribute('aria-checked') !== 'true') await control.click();
  await expect(control).toHaveAttribute('aria-checked','true');
}

async function findProject(page) {
  const heading = page.locator('#w_comparison .writing-comparison__topic');
  for (let hop = 0; hop < 4; hop += 1) {
    if (await heading.textContent() === projectTitle) return;
    await page.locator('#w_new_topic').click();
  }
  await expect(heading).toHaveText(projectTitle);
}

async function openWriting(page, origin, entrance, task) {
  await today(page,origin);
  if (entrance === 'Oxford') {
    await page.locator('#today-open-workshop').click();
    await page.locator('#aisy-workshop.on [data-workshop-action=enter]').click();
    await page.locator('#aisy-workshop.on [data-workshop-action=map]').click();
    await page.locator('#aisy-workshop.on [data-workshop-skill=writing] .atlas-flag').click();
  } else {
    await page.locator('#aisy-shell-nav [data-destination=practice]').click();
    await page.locator('#aisy-practice.on [data-skill=writing] button').click();
  }
  await expect(editor(page)).toBeVisible(wait);
  await selectTask(page,task);
  if (task === 38) await findProject(page);
}

async function setDraft(page, text) {
  await editor(page).fill(text);
  await expect(page.locator('#w_draft_status')).toHaveAttribute('data-state','saved',wait);
}

function pendingPost(page) {
  return page.waitForRequest((request) => request.method() === 'POST' && new URL(request.url()).pathname === writing);
}

async function submit(page) {
  const posted = pendingPost(page);
  await writingButton(page).click();
  const request = await posted;
  const key = await request.headerValue('Idempotency-Key');
  assert.match(key,/^[0-9a-f-]{36}$/i);
  return { request, key };
}

function providerPosts(fixture) {
  return fixture.calls.filter((call) => call.method === 'POST').length;
}

async function status(page, origin, owner, key) {
  const response = await page.request.get(origin + statusPath, {
    headers:{'Idempotency-Key':key,'X-EasyBoost-Expected-Owner':owner},
  });
  return { http:response.status(), body:await response.json() };
}

async function testExpiry(page, fixture, owner, version) {
  const beforeBrowser = posts.length;
  const beforeProvider = providerPosts(fixture);
  const answer = makeLetter(version);
  await openWriting(page,fixture.origin,'Oxford',37);
  await setDraft(page,answer);
  fixture.schedule('lost-ack');
  let browserResponseDropped = false;
  const dropResponse = async (route) => {
    if (route.request().method() !== 'POST' || browserResponseDropped) return route.continue();
    const actual = await route.fetch();
    assert.equal(actual.status(),409);
    browserResponseDropped = true;
    await route.abort('failed');
  };
  const endpoint = '**/api/v1/ai/evaluate-writing';
  await page.route(endpoint,dropResponse);
  const submitted = await submit(page);
  assert.equal(submitted.request.postDataJSON().answer,answer);
  await expect.poll(() => browserResponseDropped,pendingWait).toBe(true);
  await expectingStatusOnly(page);
  await page.unroute(endpoint,dropResponse);
  const attemptPhases = `SELECT p.attempt_id,p.state,w.status,w.error_code,w.answer
    FROM writing_deferred_provider_phases p JOIN writing_attempts w ON w.id=p.attempt_id
    WHERE w.username=$1 AND w.idempotency_key=$2`;
  const rowForKey = async () => (await fixture.pool.query(attemptPhases,[owner,submitted.key])).rows[0];
  await expect.poll(async () => (await rowForKey())?.state,pendingWait).toBe('dispatch_ambiguous');
  const before = await rowForKey();
  const uncertain = await status(page,fixture.origin,owner,submitted.key);
  assert.equal(before.status,'pending');
  assert.equal(uncertain.http,409);
  assert.equal(uncertain.body.error.writingRecoveryMode,'status-only');

  // Recreate terminal records on the disposable database without waiting for production TTL.
  if (version === 'historical') {
    await fixture.pool.query(`UPDATE writing_attempts SET status='failed',
      error_code='WRITING_RESULT_RECOVERY_EXPIRED', evaluated_at=clock_timestamp()
      WHERE id=$1 AND username=$2`,[before.attempt_id,owner]);
  }
  const phaseState = version === 'historical' ? 'reconciliation' : 'expired';
  await fixture.pool.query(`UPDATE writing_deferred_provider_phases SET state=$1,
    error_code='DEFERRED_RECOVERY_EXPIRED' WHERE attempt_id=$2 AND username=$3`,[phaseState,before.attempt_id,owner]);
  const observed = await status(page,fixture.origin,owner,submitted.key);
  if (version === 'historical') {
    assert.equal(observed.http,502);
    assert.equal(observed.body.error.code,'WRITING_RESULT_RECOVERY_EXPIRED');
    assert.equal(observed.body.error.writingRecoveryMode,undefined);
  } else {
    assert.equal(observed.http,409);
    assert.equal(observed.body.error.writingRecoveryMode,'expired');
  }
  const since = statusRequests.length;
  await firstAction(page).click();
  const title = page.locator('#scr12.on #rv_error_title');
  await expect(title).toHaveText('Срок восстановления результата истёк',wait);
  const original = page.locator('#rv_expired_original_text');
  await expect(original).toHaveText(answer);
  await expect(firstAction(page)).toHaveText('Вернуться к работе');
  await screenshot(page,'expired-'+version,original);
  await firstAction(page).click();
  await expect(editor(page)).toHaveValue(answer,wait);
  await screenshot(page,'source-after-expiry-'+version,editor(page));

  // The ordinary action on the exact unchanged editor payload still reads the expired receipt.
  await writingButton(page).click();
  await expect(title).toHaveText('Срок восстановления результата истёк',wait);
  for (const read of statusRequests.slice(since)) {
    assert.equal(await read.headerValue('Idempotency-Key'),submitted.key);
  }
  assert.ok(statusRequests.length >= since+2);
  assert.equal(posts.length-beforeBrowser,1);
  assert.equal(providerPosts(fixture)-beforeProvider,1);
  const after = await rowForKey();
  assert.equal(after.answer,answer);
  assert.equal(after.attempt_id,before.attempt_id);
  assert.notEqual(after.status,'completed');
  record('expired recovery', {
    version, http:observed.http, code:observed.body.error.code, mode:observed.body.error.writingRecoveryMode ?? null,
    attemptId:Number(after.attempt_id), key:submitted.key, originalSha256:textHash(answer),
    appPosts:posts.length-beforeBrowser, providerPosts:providerPosts(fixture)-beforeProvider,
    sameKeyStatusReads:statusRequests.length-since,
  });
}

async function expectingStatusOnly(page) {
  await expect(firstAction(page)).toHaveText('Проверить статус',pendingWait);
}

async function selectRows(page, first, second) {
  await page.locator('#w_comparison [data-writing-comparison-row="'+first+'"]').click();
  await page.locator('#w_comparison [data-writing-comparison-row="'+second+'"]').click();
}

async function verifyDraft(page, { key, text, pair }) {
  await expect(editor(page)).toHaveAttribute('data-draft-key',key,wait);
  await expect(editor(page)).toHaveValue(text,wait);
  await expect(comparison(page)).toHaveText(pair,wait);
}

async function openRestored(page) {
  await page.locator('#w_recovery').getByRole('button',{ name:'Открыть письмо', exact:true }).click();
}

async function openOrdinary(page) {
  await page.locator('#w_seg37').click();
  await page.locator('#w_seg38').click();
  await findProject(page);
}

async function makeLegacyDrafts(page) {
  await page.evaluate(({ taskId, body, draftKey, key }) => {
    const authority = window.EasyBoostStore.readCurrentOwner();
    const generation = authority.ownerGeneration ?? authority.generation ?? 0;
    const record = {
      // This parked draft has not been submitted to the evaluation API.
      id:key,key:null,payload:{taskType:'writing_38',taskId,answer:body},
      draftKey,draft:body,adaptiveContext:null,parkedAt:Date.now(),
    };
    localStorage.setItem('easyboost.writing-recovery.v1:'+encodeURIComponent(authority.owner)+':'+generation,
      JSON.stringify({version:1,owner:authority.owner,ownerGeneration:generation,revision:1,
        records:[record],detachedContext:null,selectedDraft:null}));
    window.S.writingComparisons = window.S.writingComparisons.map(({taskId: topic, keys}) => ({taskId:topic,keys}));
    window.save();
  },{ taskId:projectId, body:restoredProject, draftKey:restoredKey, key:randomUUID() });
}

async function assertHistory(page, origin, owner, entries) {
  await today(page,origin);
  await page.locator('#aisy-shell-nav [data-destination=progress]').click();
  await page.locator('#scr10.on #progress_tab_works').click();
  const items = page.locator('#progress_work_list [data-writing-attempt]');
  await expect(items).toHaveCount(entries.length,wait);
  await screenshot(page,'two-works-in-history');
  for (const { id, text } of entries) {
    const item = page.locator('#progress_work_list [data-writing-attempt="'+id+'"]');
    await item.click();
    await expect(result(page)).toBeVisible(wait);
    const original = page.locator('#scr12.on #rv_original_text');
    const summary = page.locator('#scr12.on #rv_original summary');
    if (await summary.evaluate((element)=>!element.parentElement.open)) await summary.click();
    await expect(original).toHaveText(text);
    await screenshot(page,'checked-'+id,original);
    const detail = await page.request.get(origin+workPath+'/'+id,{headers:{'X-EasyBoost-Expected-Owner':owner}});
    assert.equal(detail.status(),200);
    const body = await detail.json();
    assert.equal(body.attemptId,id);
    assert.equal(body.answer,text);
    assert.equal(body.evaluatedAnswer,text);
    await page.locator('#aisy-shell-back').click();
    await expect(item).toBeVisible(wait);
  }
}

async function testDrafts(page, fixture, owner) {
  const origin = fixture.origin;
  const ordinary = {key:ordinaryKey,text:project,pair:'45% и 25% · разница 20 п. п.'};
  const restored = {key:restoredKey,text:restoredProject,pair:'18% и 12% · разница 6 п. п.'};
  await openWriting(page,origin,'Oxford',38);
  await setDraft(page,project);
  await selectRows(page,0,1);
  await verifyDraft(page,ordinary);
  await makeLegacyDrafts(page);
  await openWriting(page,origin,'Practice',38);
  await verifyDraft(page,ordinary);
  await openRestored(page);
  await expect(editor(page)).toHaveValue(restoredProject,wait);
  await expect(selectedRows(page)).toHaveCount(0);
  await selectRows(page,2,3);
  await verifyDraft(page,restored);
  await screenshot(page,'pair-restored',comparison(page));
  await openWriting(page,origin,'Practice',38);
  await verifyDraft(page,restored);

  await openOrdinary(page);
  await verifyDraft(page,ordinary);
  await screenshot(page,'pair-ordinary',comparison(page));
  await page.locator('#w_new_topic').click();
  await expect(page.locator('#w_comparison .writing-comparison__topic')).not.toHaveText(projectTitle);
  await expect(selectedRows(page)).toHaveCount(0);
  await findProject(page);
  await verifyDraft(page,ordinary);
  await openRestored(page);
  await verifyDraft(page,restored);

  await logout(page,origin);
  await fixture.switchOwner('B');
  const other = await login(page,origin);
  assert.notEqual(other,owner);
  await openWriting(page,origin,'Practice',38);
  await expect(editor(page)).toHaveValue('');
  await expect(selectedRows(page)).toHaveCount(0);
  assert.equal(await page.locator('#w_recovery [data-writing-recovery-status]').count(),0);
  await logout(page,origin);
  await fixture.switchOwner('A');
  assert.equal(await login(page,origin),owner);
  await openWriting(page,origin,'Practice',38);
  await verifyDraft(page,restored);
  await openOrdinary(page);
  await verifyDraft(page,ordinary);
  await openRestored(page);
  await verifyDraft(page,restored);
  record('draft comparison isolation', { taskId:projectId, ordinary:ordinary.key, restored:restored.key,
    pairs:[[45,25,20],[18,12,6]], bothReloaded:true, legacyInheritedOnlyByOrdinary:true, isolation:'A to B to A',
    textHashes:[textHash(project),textHash(restoredProject)] });

  const before = providerPosts(fixture);
  const submissions = [];
  for (const draft of [restored,ordinary]) {
    if (draft === ordinary) await openOrdinary(page);
    await verifyDraft(page,draft);
    const { request } = await submit(page);
    assert.equal(request.postDataJSON().answer,draft.text);
    await expect(result(page)).toBeVisible(wait);
    const reply = await request.response();
    assert.equal(reply.status(),200);
    submissions.push({id:(await reply.json()).attemptId,text:draft.text});
    if (draft === restored) {
      await openWriting(page,origin,'Practice',38);
    }
  }
  assert.notEqual(submissions[0].id,submissions[1].id);
  await park(page);
  await fixture.restart();
  await assertHistory(page,origin,owner,submissions);
  assert.equal(providerPosts(fixture)-before,2);
  record('two independent exact revisions reopened after restart',{
    works:submissions.map(({id,text})=>({id,sha256:textHash(text)})), providerPosts:2,
  });
}

let fixture;
let browser;
let page;
try {
  await fs.mkdir(evidence,{recursive:true});
  fixture = await startOxfordFixture();
  browser = await chromium.launch({headless:true,executablePath:await chromeExecutable()});
  const context = await browser.newContext({
    viewport:{width:390,height:844}, deviceScaleFactor:1,
    isMobile:true, hasTouch:true, reducedMotion:'reduce', serviceWorkers:'block',
  });
  await context.addInitScript((origin)=>{
    if (location.origin === origin && !localStorage.getItem('aisy.onboarding.completion')) {
      localStorage.setItem('aisy.onboarding.completion',JSON.stringify({version:1,completedAt:'2026-01-01T00:00:00.000Z'}));
    }
  },fixture.origin);
  await context.route('**/*',(route)=>{
    const target = new URL(route.request().url());
    if (target.origin === fixture.origin) return route.continue();
    external.push(target.origin);
    return route.abort('blockedbyclient');
  });
  page = await context.newPage();
  page.on('pageerror',(error)=>browserErrors.push(error.message));
  page.on('request',(request)=>{
    const url = new URL(request.url());
    if (url.pathname === writing && request.method() === 'POST') posts.push(request);
    if (url.pathname === statusPath && request.method() === 'GET') statusRequests.push(request);
  });
  const owner = await login(page,fixture.origin);
  record('fixture', { pg:fixture.pg, browser:browser.version(), viewport:[390,844] });
  await testExpiry(page,fixture,owner,'historical');
  await testExpiry(page,fixture,owner,'mode');
  await testDrafts(page,fixture,owner);
  assert.deepEqual(external,[]);
  assert.deepEqual(browserErrors,[]);
  record('total', { appPosts:posts.length, providerPosts:providerPosts(fixture), external:external.length, screenshots:snapshots });
} catch(error) {
  if (page) await screenshot(page,'failure').catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  await fixture?.stop();
  await fs.writeFile(path.join(evidence,'observations.json'),JSON.stringify(report,null,2)+'\n');
}
