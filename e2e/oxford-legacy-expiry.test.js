import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from 'playwright/test';
import { chromeExecutable } from './browser-server-harness.js';
import { startOxfordFixture } from '../evidence/06-pg-fixture.mjs';

const writing = '/api/v1/ai/evaluate-writing';
const statusPath = '/api/v1/ai/writing-evaluation-status';
const projectTitle = 'Why teenagers do sport';
const wait = { timeout: 15000 };
const pendingWait = { timeout: 55000 };
const evidence = path.resolve(process.env.AISY_OXFORD_EVIDENCE || 'evidence/06-r3-web');
const snapshots = [];
const posts = [];
const statusRequests = [];
const external = [];
const browserErrors = [];
const report = [];
const textHash = (value) => createHash('sha256').update(value).digest('hex');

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


const beforeFix = process.argv.includes('--baseline');
const archiveOpen = (page) => page.locator('#w_recovery').getByRole('button',{name:'Открыть письмо',exact:true}).last();
const archiveStatus = (page) => page.locator('#w_recovery [data-writing-recovery-status]').last();
const expiryTitle = (page) => page.locator('#scr12.on #rv_error_title');

async function legacyRecord(page, owner, key, removeEvaluation = false) {
  return page.evaluate(({owner,key,removeEvaluation}) => {
    const authority = window.EasyBoostStore.readCurrentOwner();
    if (authority.owner !== owner) throw new Error('Owner changed in fixture');
    const suffix = encodeURIComponent(owner)+':'+(authority.ownerGeneration ?? authority.generation ?? 0);
    const evaluationKey = 'easyboost.writing-evaluation.v1:'+suffix;
    const recoveryKey = 'easyboost.writing-recovery.v1:'+suffix;
    const evaluation = JSON.parse(localStorage.getItem(evaluationKey) || '{"records":[]}');
    if (removeEvaluation) {
      // Fixture setup for the historically reachable state, scoped to the original key.
      evaluation.records = evaluation.records.filter(record => record.key !== key);
      localStorage.setItem(evaluationKey,JSON.stringify(evaluation));
    }
    const recovery = JSON.parse(localStorage.getItem(recoveryKey));
    return { hasEvaluation:evaluation.records.some(record => record.key===key),
      record:recovery.records.find(record => record.key===key) };
  },{owner,key,removeEvaluation});
}

async function testLegacyExpiry(page, fixture, owner, version) {
  const firstBrowserCount = posts.length;
  const firstProviderCount = providerPosts(fixture);
  const answer = makeLetter(version);
  const revised = answer.replace('Thanks for your letter.', 'Thank you very much for writing to me.');
  const sibling = 'A separate saved draft. It is deliberately kept apart from the submitted version. '+version;
  await openWriting(page,fixture.origin,'Oxford',37);
  await setDraft(page,answer);
  const originalDraftKey = await editor(page).getAttribute('data-draft-key');

  const accepted = fixture.schedule('lost-ack');
  const endpoint = '**/api/v1/ai/evaluate-writing';
  let appStatus;
  const dropResponse = async (route) => {
    const response = await route.fetch();
    appStatus = response.status();
    await route.abort('failed');
  };
  await page.route(endpoint,dropResponse);
  const sent = await submit(page);
  assert.equal(sent.request.postDataJSON().answer,answer);
  await expect(firstAction(page)).toHaveText('Проверить статус',pendingWait);
  assert.equal(appStatus,409);
  await accepted.accepted;
  await page.unroute(endpoint,dropResponse);

  const original = async () => (await fixture.pool.query(`SELECT p.attempt_id,p.state,w.status,w.answer
    FROM writing_deferred_provider_phases p JOIN writing_attempts w ON w.id=p.attempt_id
    WHERE w.username=$1 AND w.idempotency_key=$2`,[owner,sent.key])).rows[0];
  await expect.poll(async () => (await original())?.state,pendingWait).toBe('dispatch_ambiguous');
  const row = await original();
  assert.equal((await status(page,fixture.origin,owner,sent.key)).body.error.writingRecoveryMode,'status-only');

  await page.locator('#rv_recovery_park').click();
  await expect(archiveStatus(page)).toBeVisible(wait);
  const siblingKey = await editor(page).getAttribute('data-draft-key');
  assert.notEqual(siblingKey, originalDraftKey);
  await setDraft(page,sibling);
  const restored = await legacyRecord(page,owner,sent.key,true);
  assert.equal(restored.hasEvaluation,false);
  assert.equal(restored.record.payload.answer,answer);
  assert.equal(restored.record.draftKey,originalDraftKey);

  if (version === 'historical') {
    await fixture.pool.query(`UPDATE writing_attempts SET status='failed',error_code='WRITING_RESULT_RECOVERY_EXPIRED',
      evaluated_at=clock_timestamp() WHERE id=$1 AND username=$2`,[row.attempt_id,owner]);
  }
  await fixture.pool.query(`UPDATE writing_deferred_provider_phases SET state=$1,error_code='DEFERRED_RECOVERY_EXPIRED'
    WHERE attempt_id=$2 AND username=$3`,[version==='historical'?'reconciliation':'expired',row.attempt_id,owner]);
  const expired = await status(page,fixture.origin,owner,sent.key);
  assert.equal(expired.http,version==='historical'?502:409);
  assert.equal(expired.body.error.code,version==='historical'?'WRITING_RESULT_RECOVERY_EXPIRED':'WRITING_EVALUATION_SETTLEMENT_UNKNOWN');
  assert.equal(expired.body.error.writingRecoveryMode,version==='historical'?undefined:'expired');

  await openWriting(page,fixture.origin,'Practice',37);
  await archiveOpen(page).click();
  await expect(editor(page)).toHaveValue(answer,wait);
  const startReads = statusRequests.length;
  await archiveStatus(page).click();
  await expect(expiryTitle(page)).toHaveText('Срок восстановления результата истёк',wait);
  await expect(page.locator('#rv_expired_original_text')).toHaveText(answer);
  await firstAction(page).click();
  await expect(editor(page)).toHaveValue(answer,wait);
  await expect(editor(page)).toHaveAttribute('data-draft-key',originalDraftKey);
  await screenshot(page,'returned-'+version,editor(page));

  const rowsForText = async () => (await fixture.pool.query(
    'SELECT id,status FROM writing_attempts WHERE username=$1 AND answer=$2 ORDER BY id',[owner,answer])).rows;
  if (beforeFix) {
    accepted.release();
    fixture.schedule('success');
    const repeated = await submit(page);
    assert.notEqual(repeated.key,sent.key);
    await expect(page.locator('#scr12.on #rv_result')).toBeVisible(pendingWait);
    const rows = await rowsForText();
    assert.equal(rows.length,2);
    assert.equal(posts.length-firstBrowserCount,2);
    assert.equal(providerPosts(fixture)-firstProviderCount,2);
    record('baseline duplicate',{originalKey:sent.key,newKey:repeated.key,rows,appPosts:2,providerPosts:2});
    return;
  }

  await writingButton(page).click();
  await expect(expiryTitle(page)).toHaveText('Срок восстановления результата истёк',wait);
  await firstAction(page).click();
  await expect(editor(page)).toHaveValue(answer,wait);
  await openWriting(page,fixture.origin,'Practice',37);
  await expect(editor(page)).toHaveValue(answer,wait);
  await writingButton(page).click();
  await expect(expiryTitle(page)).toHaveText('Срок восстановления результата истёк',wait);
  const readKeys = await Promise.all(statusRequests.slice(startReads).map(request=>request.headerValue('Idempotency-Key')));
  assert.deepEqual(readKeys,[sent.key,sent.key,sent.key]);
  const rows = await rowsForText();
  assert.equal(rows.length,1);
  assert.equal(Number(rows[0].id),Number(row.attempt_id));
  assert.equal(posts.length-firstBrowserCount,1);
  assert.equal(providerPosts(fixture)-firstProviderCount,1);
  await firstAction(page).click();
  await expect(editor(page)).toHaveValue(answer,wait);
  assert.equal(await page.evaluate(key=>window.S.drafts[key],siblingKey),sibling);
  record('legacy status only',{version,http:expired.http,code:expired.body.error.code,mode:expired.body.error.writingRecoveryMode ?? null,
    originalKey:sent.key,readKeys,rows,appPosts:1,providerPosts:1,draftKey:originalDraftKey,siblingKey,
    originalSha256:textHash(answer),siblingSha256:textHash(sibling)});

  await setDraft(page,revised);
  fixture.schedule('success');
  const edit = await submit(page);
  assert.notEqual(edit.key,sent.key);
  assert.equal(edit.request.postDataJSON().answer,revised);
  await expect(page.locator('#scr12.on #rv_result')).toBeVisible(pendingWait);
  assert.equal((await rowsForText()).length,1);
  assert.equal(posts.length-firstBrowserCount,2);
  assert.equal(providerPosts(fixture)-firstProviderCount,2);
  const revisedRows=(await fixture.pool.query(
    'SELECT id,status FROM writing_attempts WHERE username=$1 AND answer=$2',[owner,revised])).rows;
  assert.equal(revisedRows.length,1);
  assert.equal(revisedRows[0].status,'completed');
  record('edited revision submitted explicitly',{version,key:edit.key,rows:revisedRows,extraAppPosts:1,extraProviderPosts:1});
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
  await testLegacyExpiry(page,fixture,owner,'historical');
  if (!beforeFix) await testLegacyExpiry(page,fixture,owner,'mode');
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
