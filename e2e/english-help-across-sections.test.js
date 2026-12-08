import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,openPracticeSkill,stopProcess,waitForReady} from './browser-server-harness.js';
import {createReleaseServerEnvironment,prepareReleaseBrowserBoundary} from './aisy-learner-release-safety.js';

const project=fileURLToPath(new URL('..',import.meta.url));
const captures=process.env.CAPTURE_AISY_HELP==='1'
  ?path.join(project,'.scratch/words-learning-20260925/implementation-live'):null;
async function capture(page,name){if(!captures)return;await fs.mkdir(captures,{recursive:true});
  await page.screenshot({path:path.join(captures,name),animations:'disabled'})}
const owner='english-help-cross-section',secret='english-help-only-local-secret-at-least-32';
let temporary,child,browser,context;
try {
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-help-cross-'));
  const dataFile=path.join(temporary,'data.json');
  await fs.writeFile(dataFile,JSON.stringify({users:{[owner]:{created:Date.now(),
    sub_until:Date.now()+86_400_000,privacy_consent:{text_processing:true,voice_processing:false,
      policy_version:'2026-08-26-vk-id-v1'}}},progress:{[owner]:{}},
    speaking_accent_profiles:{[owner]:{username:owner,locale:'en-GB',revision:1,source:'manual',
      effective_at:'2026-08-26T00:00:00.000Z',calibration_used:false}}}));
  const baseUrl=`http://127.0.0.1:${await availablePort()}`,output=[];
  child=spawn(process.execPath,['server.js'],{cwd:project,windowsHide:true,
    env:createReleaseServerEnvironment({NODE_ENV:'test',PORT:new URL(baseUrl).port,APP_URL:baseUrl,
      DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:secret,ADAPTIVE_LEARNING_ENABLED:'false'}),
    stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',(chunk)=>output.push(chunk.toString()));
  child.stderr.on('data',(chunk)=>output.push(chunk.toString()));
  await waitForReady(baseUrl,child,output);
  browser=await chromium.launch({headless:true,executablePath:await chromeExecutable()});
  const harness=await createActiveSubscriptionPage(browser,{baseUrl,username:owner,jwtSecret:secret,
    contextOptions:{viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'}});
  context=harness.context;const page=harness.page;
  const guard=await prepareReleaseBrowserBoundary(context,{applicationOrigin:baseUrl,
    allowedHttpResponses:[{method:'GET',path:'/api/v1/me',status:401}]});
  await page.goto(baseUrl,{waitUntil:'networkidle'});
  await page.locator('#scr1.on').waitFor();

  await openPracticeSkill(page,'grammar');
  await page.locator('[data-grammar-dashboard]').waitFor();
  await page.evaluate(()=>window.gStart(1));
  await page.locator('#g_btns [role="radio"]').first().waitFor();
  const answerBefore=await page.evaluate(()=>window.S.grammarRunner.selectedChoice);
  await capture(page,'mobile-grammar-task.png');
  await page.locator('.grammar-option-help .aisy-help-toggle').press('Enter');
  await capture(page,'mobile-grammar-word-help.png');
  // Every built-in topic 1 exercise has a lemma covered by the local dictionary.
  await page.locator('.grammar-option-help .aisy-help-choice')
    .filter({hasText:/^(?:go|rain|boil|hear|get|look|know|read)$/u}).first().press('Enter');
  await page.locator('#r_pop[open]').waitFor();
  await page.locator('#r_pop[data-lookup-state="online"]').waitFor();
  assert.equal(await page.evaluate(()=>window.S.grammarRunner.answerAssisted),true);
  assert.equal(await page.evaluate(()=>window.S.grammarRunner.selectedChoice),answerBefore);
  await page.getByRole('button',{name:'Закрыть перевод'}).press('Enter');
  await page.evaluate(()=>window.gExam());
  await page.evaluate(()=>window.gExamStart());
  await page.locator('#g_exam_task_title').waitFor();
  assert.equal(await page.locator('#g_area .aisy-help-toggle').count(),0,'grammar exam cannot reveal answer text');
  await page.locator('#aisy-shell-back').press('Enter');

  await openPracticeSkill(page,'writing');
  await page.locator('#scr8.on #w_editor').waitFor();
  await page.locator('#w_editor').fill('My unfinished answer stays here.');
  await page.locator('#w_prompt .aisy-help-toggle').first().press('Enter');
  await capture(page,'mobile-writing-word-help.png');
  await page.locator('#w_prompt .aisy-help-choice').first().press('Enter');
  await page.locator('#r_pop[open]').waitFor();
  await page.locator('#r_pop[data-lookup-state="online"]').waitFor();
  await page.getByRole('button',{name:'Закрыть перевод'}).press('Enter');
  assert.equal(await page.locator('#w_editor').inputValue(),'My unfinished answer stays here.');
  assert.equal(await page.locator('#w_editor .aisy-help-text').count(),0,'learner writing is not wrapped');
  await page.goto(baseUrl,{waitUntil:'networkidle'});
  await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'speaking');
  await page.locator('#scr9.on #speaking_pronunciation_status').waitFor();
  await page.evaluate(()=>window.spOpen(3));
  await page.locator('#s9_area .speaking-note[lang="en"] .aisy-help-toggle').waitFor();
  await page.locator('#s9_area .speaking-note[lang="en"] .aisy-help-toggle').press('Enter');
  await capture(page,'mobile-speaking-word-help.png');
  await page.locator('#s9_area .speaking-note[lang="en"] .aisy-help-choice').first().press('Enter');
  await page.locator('#r_pop[open]').waitFor();
  await page.locator('#r_pop[data-lookup-state="online"]').waitFor();
  await page.getByRole('button',{name:'Закрыть перевод'}).press('Enter');
  const saved=JSON.parse(await fs.readFile(dataFile,'utf8'));
  assert.equal(saved.speaking_task3_sessions.find((item)=>item.username===owner).assistance_used,true);
  assert.deepEqual(guard.browserFailures,[]);
  // The offline synthetic fixture intentionally has no provider for unrelated
  // background task generation; all three dictionary lookups above returned 200.
  assert.deepEqual(guard.networkGuard.failures.filter((entry)=>
    entry!=='http: POST /api/v1/ai/generate-content -> 503'),[]);
  assert.deepEqual(guard.paidBoundaryCalls,[]);
  console.log('ENGLISH_HELP_OK: grammar assistance, exam guard, writing draft, speaking assistance.');
} finally {
  if(context)await context.close().catch(()=>{});
  if(browser)await browser.close().catch(()=>{});
  await stopProcess(child);
  if(temporary){const resolved=path.resolve(temporary);if(resolved.startsWith(path.resolve(os.tmpdir())+path.sep)
    &&path.basename(resolved).startsWith('aisy-help-cross-'))await fs.rm(resolved,{recursive:true,force:true});}
}
