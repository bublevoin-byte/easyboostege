import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,openPracticeSkill,stopProcess,waitForReady} from './browser-server-harness.js';
import {createReleaseServerEnvironment} from './aisy-learner-release-safety.js';

const project=fileURLToPath(new URL('..',import.meta.url));
const owner='review-sol-continuity',secret='review-sol-local-synthetic-secret-32-plus';
let temporary,child,browser,context;
try{
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-sol-continuity-'));
  const dataFile=path.join(temporary,'data.json');
  await fs.writeFile(dataFile,JSON.stringify({users:{[owner]:{created:Date.now(),sub_until:Date.now()+86400000,
    privacy_consent:{text_processing:true,voice_processing:false,policy_version:'2026-08-26-vk-id-v1'}}},progress:{[owner]:{}}}));
  const baseUrl=`http://127.0.0.1:${await availablePort()}`,output=[];
  child=spawn(process.execPath,['server.js'],{cwd:project,windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:createReleaseServerEnvironment({NODE_ENV:'test',PORT:new URL(baseUrl).port,APP_URL:baseUrl,
      DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:secret,ADAPTIVE_LEARNING_ENABLED:'false'})});
  child.stdout.on('data',chunk=>output.push(chunk.toString()));child.stderr.on('data',chunk=>output.push(chunk.toString()));
  await waitForReady(baseUrl,child,output);
  browser=await chromium.launch({headless:true,executablePath:await chromeExecutable()});
  const harness=await createActiveSubscriptionPage(browser,{baseUrl,username:owner,jwtSecret:secret,
    contextOptions:{viewport:{width:390,height:844},serviceWorkers:'block'}});
  context=harness.context;const page=harness.page;
  await page.goto(baseUrl,{waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'vocabulary');
  await page.getByRole('button',{name:/^Начать ·/u}).click();
  await page.locator('#w_session_title').waitFor();
  const before=await page.evaluate(()=>({session:window.S.vocabularyRunner?.sessionId,
    fingerprint:window.S.vocabularyRunner?.catalogFingerprint,phase:window.S.vocabularyRunner?.phase}));
  await page.evaluate(()=>window.trWord('friend',encodeURIComponent('My friend is reliable.')));
  await page.locator('#r_pop[open][data-lookup-state="online"]').waitFor();
  await page.locator('#r_pop_save').click();
  await page.locator('#r_pop[open]').waitFor({state:'hidden',timeout:5_000});
  const afterAdd=await page.evaluate(()=>({saved:window.S.personalWords.some(card=>card.word==='friend'),
    session:window.S.vocabularyRunner?.sessionId,fingerprint:window.S.vocabularyRunner?.catalogFingerprint}));
  await page.reload({waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'vocabulary');await page.locator('#w_home_title').waitFor();
  const afterReload=await page.evaluate(()=>({button:document.getElementById('w_primary_action')?.textContent,
    saved:window.S.personalWords.some(card=>card.word==='friend'),snapshotStillPresent:Boolean(window.S.vocabularyRunner)}));
  assert.equal(afterAdd.saved,true);
  assert.equal(afterReload.saved,true);
  assert.match(afterReload.button,/Продолжить/u);
  await page.getByRole('button',{name:'Продолжить тренировку',exact:true}).click();
  await page.locator('#w_session_title').waitFor();
  assert.equal(await page.evaluate(()=>window.S.vocabularyRunner.sessionId),before.session);
  await page.getByRole('button',{name:'Открыть библиотеку слов',exact:true}).click();
  await page.evaluate(()=>window.wShowMyWords());
  await page.locator('.vocab-word-open').filter({hasText:'friend'}).click();
  const cardId='personal:friend';
  await page.waitForFunction(id=>{
    const binding=window.EasyBoostSync.currentOwnerBinding();
    const persisted=window.EasyBoostStore.readingWordProjection(binding);
    return persisted?.personalWords.some(card=>card.id===id);
  },cardId,{timeout:5_000});
  const lock=await page.evaluateHandle(()=>{
    const released=Promise.withResolvers();
    const gate={entered:false,release:released.resolve};
    const binding=window.EasyBoostSync.currentOwnerBinding();
    void window.EasyBoostOwnerIncarnation.withOwnerLock(binding.username,()=>{
      gate.entered=true;
      return released.promise;
    });
    return gate;
  });
  const deletionSuccess=page.getByText('Личная карточка удалена. Прогресс слова сохранён.',{exact:true});
  try{
    await page.waitForFunction(gate=>gate.entered,lock,{timeout:5_000});
    const globalLock='easyboost-owner-incarnation:global';
    const queuedBefore=await page.evaluate(async name=>{
      const {pending}=await navigator.locks.query();
      return pending.filter(request=>request.name===name).length;
    },globalLock);
    page.once('dialog',dialog=>dialog.accept());
    await page.getByRole('button',{name:'Удалить личную карточку',exact:true}).click();
    await page.waitForFunction(async ({name,before})=>{
      const {pending}=await navigator.locks.query();
      return pending.filter(request=>request.name===name).length>before;
    },{name:globalLock,before:queuedBefore},{timeout:5_000});
    assert.equal(await page.evaluate(id=>{
      const binding=window.EasyBoostSync.currentOwnerBinding();
      return window.EasyBoostStore.readingWordProjection(binding).personalWordTombstones.includes(id);
    },cardId),false,'the held owner lock prevents durable deletion publication');
    assert.equal(await deletionSuccess.count(),0,'deletion success must not appear before durable publication');
  }finally{
    await lock.evaluate(gate=>gate.release());
    await lock.dispose();
  }
  await deletionSuccess.waitFor({state:'visible',timeout:5_000});
  assert.deepEqual(await page.evaluate(id=>{
    const binding=window.EasyBoostSync.currentOwnerBinding();
    const persisted=window.EasyBoostStore.readingWordProjection(binding);
    return {durableTombstone:persisted?.personalWordTombstones.includes(id),
      liveTombstone:window.S.personalWordTombstones.includes(id),
      currentRevision:persisted?.revision===window.S.personalWordProjectionRevision};
  },cardId),{durableTombstone:true,liveTombstone:true,currentRevision:true},
    'deletion success exposes the exact durable tombstone and revision before a new lookup');
  await page.evaluate(()=>window.trWord('friend',encodeURIComponent('My friend is reliable.')));
  await page.locator('#r_pop[open][data-lookup-state="online"]').waitFor();
  await page.locator('#r_pop_save').click();
  await page.locator('#r_pop[open]').waitFor({state:'hidden',timeout:5_000});
  await page.evaluate(()=>window.wShowMyWords());
  assert.equal(await page.locator('.vocab-word-open').filter({hasText:'friend'}).count(),1);
  assert.equal(await page.evaluate(()=>window.S.personalWordTombstones.includes('personal:friend')),false);
  await page.evaluate(()=>window.trWord('kind',encodeURIComponent('She is kind to her friends.')));
  await page.locator('#r_pop[open][data-lookup-state="online"]').waitFor();
  await page.locator('#r_meanings summary').click();
  await page.locator('#r_meaning_list').getByRole('button',{name:'добрый',exact:true}).first().click();
  assert.equal(await page.locator('#r_tr').innerText(),'добрый');
  const geometry=await page.locator('#r_pop').evaluate(node=>({top:node.getBoundingClientRect().top,
    bottom:node.getBoundingClientRect().bottom,height:innerHeight}));
  assert.ok(geometry.top>=0&&geometry.bottom<=geometry.height);
  if(process.env.CAPTURE_AISY_HELP==='1')await page.screenshot({path:path.join(project,'.scratch/words-learning-20260925/fixed-dictionary.png')});
  console.log('Lookup additions preserve active lessons and restore deleted personal cards.');

}finally{
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});await stopProcess(child);
  if(temporary){const p=path.resolve(temporary);if(p.startsWith(path.resolve(os.tmpdir())+path.sep)
    &&path.basename(p).startsWith('aisy-sol-continuity-'))await fs.rm(p,{recursive:true,force:true});}
}
