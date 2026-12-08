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
  await page.evaluate(()=>{window.wShowHome();window.S.vocabularyRunner.schemaVersion=1;delete window.S.vocabularyRunner.catalog;window.wShowHome();});
  const before=await page.evaluate(()=>({session:window.S.vocabularyRunner?.sessionId,
    fingerprint:window.S.vocabularyRunner?.catalogFingerprint,phase:window.S.vocabularyRunner?.phase,button:document.getElementById('w_primary_action')?.textContent,schema:window.S.vocabularyRunner?.schemaVersion}));
  await page.evaluate(()=>window.trWord('friend',encodeURIComponent('My friend is reliable.')));
  await page.locator('#r_pop[open][data-lookup-state="online"]').waitFor();
  await page.locator('#r_pop_save').click();
  const afterAdd=await page.evaluate(()=>({saved:window.S.personalWords.some(card=>card.word==='friend'),
    session:window.S.vocabularyRunner?.sessionId,fingerprint:window.S.vocabularyRunner?.catalogFingerprint}));
  await page.reload({waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'vocabulary');await page.locator('#w_home_title').waitFor();
  const afterReload=await page.evaluate(()=>({button:document.getElementById('w_primary_action')?.textContent,
    saved:window.S.personalWords.some(card=>card.word==='friend'),snapshotStillPresent:Boolean(window.S.vocabularyRunner)}));
  assert.equal(afterAdd.saved,true);
  assert.equal(afterReload.saved,true);
  assert.equal(afterReload.snapshotStillPresent,true);
  assert.match(before.button,/Продолжить тренировку/u);
  assert.match(afterReload.button,/Продолжить тренировку/u);
  await page.getByRole('button',{name:'Продолжить тренировку',exact:true}).click();
  await page.locator('#w_session_title').waitFor();
  assert.equal(await page.evaluate(()=>window.S.vocabularyRunner.sessionId),before.session);
}finally{
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});await stopProcess(child);
  if(temporary){const p=path.resolve(temporary);if(p.startsWith(path.resolve(os.tmpdir())+path.sep)
    &&path.basename(p).startsWith('aisy-sol-continuity-'))await fs.rm(p,{recursive:true,force:true});}
}
