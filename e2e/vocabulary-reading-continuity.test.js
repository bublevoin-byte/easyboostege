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
let temporary,child,browser,context,releaseProgress;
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
  await page.evaluate(()=>{window.wShowHome();window.S.vocabularyRunner.schemaVersion=1;delete window.S.vocabularyRunner.catalog;window.wShowHome();});
  const before=await page.evaluate(()=>({session:window.S.vocabularyRunner?.sessionId,
    fingerprint:window.S.vocabularyRunner?.catalogFingerprint,phase:window.S.vocabularyRunner?.phase,button:document.getElementById('w_primary_action')?.textContent,schema:window.S.vocabularyRunner?.schemaVersion}));
  await page.locator('#aisy-shell-back').click();
  await openPracticeSkill(page,'reading');
  await page.getByRole('heading',{name:'Каталог чтения'}).waitFor();
  await page.getByRole('button',{name:'Начать Task 10'}).press('Enter');
  await page.locator('#r_area button[data-w]').first().waitFor();
  await page.evaluate(()=>window.trWord('friend',encodeURIComponent(document.querySelector('#r_area button[data-w]')?.closest('p')?.textContent||'My friend is reliable.')));
  await page.locator('#r_pop[open][data-lookup-state="online"]').waitFor();
  // Hold the queue lock in a separate tab across the reload. A snapshot-only
  // save disappears when the boot response arrives before the queue is written.
  const blocker=await context.newPage();
  await blocker.goto(baseUrl+'/health/ready');
  await blocker.evaluate(()=>new Promise((ready)=>{
    void navigator.locks.request('easyboost-owner-incarnation:global',()=>new Promise((release)=>{
      window.releaseProgressQueueTestLock=release;
      ready();
    }));
  }));
  const progressHeld=Promise.withResolvers(),pendingResponse=Promise.withResolvers();
  releaseProgress=pendingResponse.resolve;
  const personalWordPost=(request)=>request.method()==='POST'
    && request.url().endsWith('/api/v1/progress/modules')
    && request.postDataJSON()?.modules?.personalWords?.some((card)=>card.word==='friend');
  await page.route('**/api/v1/progress/modules',async(route)=>{
    if(!personalWordPost(route.request()))return route.fallback();
    progressHeld.resolve();
    await pendingResponse.promise;
    await route.continue();
  });
  await page.locator('#r_pop').getByRole('button',{name:'+ Учить',exact:true}).click();
  const afterAdd=await page.evaluate(()=>({saved:window.S.personalWords.some(card=>card.word==='friend'),
    queued:window.EasyBoostSync.pendingModules()?.personalWords?.some(card=>card.word==='friend')===true,
    session:window.S.vocabularyRunner?.sessionId,fingerprint:window.S.vocabularyRunner?.catalogFingerprint}));
  await page.reload({waitUntil:'domcontentloaded'});
  await blocker.evaluate(()=>window.releaseProgressQueueTestLock());
  await blocker.close();
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'vocabulary');await page.locator('#w_home_title').waitFor();
  const afterReload=await page.evaluate(()=>({button:document.getElementById('w_primary_action')?.textContent,
    saved:window.S.personalWords.some(card=>card.word==='friend'),snapshotStillPresent:Boolean(window.S.vocabularyRunner)}));
  assert.match(before.button,/Продолжить/u);
  assert.equal(afterAdd.saved,true,'Reading saved the card in the device snapshot');
  assert.equal(afterAdd.queued,false,'the protected progress queue was still held at reload');
  assert.equal(afterReload.saved,true,'the local reading card survived immediate reload before its queue write');
  assert.match(afterReload.button,/Продолжить/u);
  const queueState=()=>page.evaluate(()=>({
    queued:window.EasyBoostSync.pendingModules()?.personalWords?.some(card=>card.word==='friend')===true,
    journal:Object.keys(localStorage).some((key)=>key.includes(':reading-card:')),
  }));
  await Promise.race([progressHeld.promise,new Promise((_,reject)=>{
    setTimeout(()=>reject(new Error('Restored word did not reach progress sync')),5_000).unref();
  })]).catch(async(error)=>{throw new Error(error.message+': '+JSON.stringify(await queueState()),{cause:error})});
  const delivered=page.waitForResponse((response)=>personalWordPost(response.request()));
  releaseProgress();
  assert.equal((await delivered).ok(),true);
  await page.getByRole('button',{name:'Продолжить тренировку',exact:true}).click();
  await page.locator('#w_session_title').waitFor();
  assert.equal(await page.evaluate(()=>window.S.vocabularyRunner.sessionId),before.session);
  console.log('Reading word survives reload before queue write and while progress POST is held. The legacy vocabulary lesson resumes.');
}finally{
  releaseProgress?.();
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});await stopProcess(child);
  if(temporary){const p=path.resolve(temporary);if(p.startsWith(path.resolve(os.tmpdir())+path.sep)
    &&path.basename(p).startsWith('aisy-sol-continuity-'))await fs.rm(p,{recursive:true,force:true});}
}


