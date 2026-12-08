import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,openPracticeSkill,stopProcess,waitForReady} from './browser-server-harness.js';
import {createReleaseServerEnvironment,prepareReleaseBrowserBoundary} from './aisy-learner-release-safety.js';
const project=process.cwd(),owner='sol-help-review',secret='sol-help-review-local-secret-at-least-32';
let temp,child,browser,context;
try {
  temp=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-sol-help-review-'));
  const dataFile=path.join(temp,'data.json');
  await fs.writeFile(dataFile,JSON.stringify({users:{[owner]:{created:Date.now(),sub_until:Date.now()+86400000,
    privacy_consent:{text_processing:true,voice_processing:false,policy_version:'2026-08-26-vk-id-v1'}}},progress:{[owner]:{}},
    speaking_accent_profiles:{[owner]:{username:owner,locale:'en-GB',revision:1,source:'manual',effective_at:'2026-08-26T00:00:00.000Z',calibration_used:false}}}));
  const baseUrl=`http://127.0.0.1:${await availablePort()}`,output=[];
  child=spawn(process.execPath,['server.js'],{cwd:project,windowsHide:true,env:createReleaseServerEnvironment({NODE_ENV:'test',PORT:new URL(baseUrl).port,APP_URL:baseUrl,DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:secret,ADAPTIVE_LEARNING_ENABLED:'false'}),stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',c=>output.push(c.toString()));child.stderr.on('data',c=>output.push(c.toString()));
  await waitForReady(baseUrl,child,output);
  browser=await chromium.launch({headless:true,executablePath:await chromeExecutable(),args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const harness=await createActiveSubscriptionPage(browser,{baseUrl,username:owner,jwtSecret:secret,contextOptions:{viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce',permissions:['microphone']}});
  context=harness.context;const page=harness.page;
  await context.addInitScript(()=>{
    class FakeAudioContext {
      createMediaStreamSource(){return {connect(){}}}
      createAnalyser(){return {fftSize:512,getByteTimeDomainData(values){values.fill(136)}}}
      async close(){}
    }
    Object.defineProperty(window,'AudioContext',{configurable:true,value:FakeAudioContext});
    Object.defineProperty(window,'webkitAudioContext',{configurable:true,value:FakeAudioContext});
  });
  const guard=await prepareReleaseBrowserBoundary(context,{applicationOrigin:baseUrl,allowedHttpResponses:[{method:'GET',path:'/api/v1/me',status:401}]});
  await page.goto(baseUrl,{waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'reading');await page.locator('[data-reading-action="full-intro"]').waitFor();
  await page.locator('[data-reading-action="full-intro"]').press('Enter');await page.locator('[data-reading-action="start-full"]').press('Enter');
  assert.equal(await page.locator('#r_area .reading-word').count(),0,'no dictionary during the full exam');
  const waitForAnswer=(kind,position,answer)=>page.waitForFunction(
    ({kind,position,answer})=>window.S.readingPilotDraft?.answers[kind]?.[position]===answer,
    {kind,position,answer},
  );
  for(let i=0;i<7;i++){
    await page.locator('[data-reading-kind="task10"] select').nth(i).selectOption(String(i));
    await waitForAnswer('task10',i,i);
  }
  await page.locator('#r_action_dock [data-reading-action="full-kind"][data-kind="task11"]').press('Enter');
  for(let i=0;i<6;i++){
    await page.locator('[data-reading-kind="task11"] select').nth(i).selectOption(String(i));
    await waitForAnswer('task11',i,i);
  }
  await page.locator('#r_action_dock [data-reading-action="full-kind"][data-kind="task12_18"]').press('Enter');
  for(let i=0;i<7;i++){
    await page.locator(`[data-reading-kind="task12_18"] [data-reading-answer][data-position="${i}"]`).first().press('Space');
    await waitForAnswer('task12_18',i,0);
  }
  await page.locator('#r_action_dock [data-reading-action="submit-full"]').press('Enter');
  await page.locator('#scr7 .reading-result').waitFor();
  await page.waitForFunction(async(owner)=>{
    const response=await fetch('/api/v1/learning-rewards',{headers:{'X-EasyBoost-Expected-Owner':owner}});
    if(!response.ok)return false;const data=await response.json();return data.byModule.reading===20;
  },owner);
  assert.ok(await page.locator('#r_area .reading-word').count()>0,'dictionary returns after submission');
  await page.goto(baseUrl,{waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();
  await openPracticeSkill(page,'speaking');await page.locator('#scr9.on #speaking_pronunciation_status').waitFor();
  await page.evaluate(()=>window.spOpen(1));await page.locator('[data-speaking-control="microphone"]').press('Enter');
  await page.locator('#speaking_mic_status[data-state="ready"]').waitFor({timeout:8000});
  await page.clock.install();
  await page.getByRole('button',{name:'Начать подготовку',exact:true}).press('Enter');
  await page.locator('#s9_area .aisy-help-toggle').press('Enter');await page.locator('#s9_area .aisy-help-choice').first().press('Enter');
  await page.locator('#r_pop[data-lookup-state="online"]').waitFor();
  await page.clock.runFor(91_000);
  await page.locator('#s9_area [data-state="recording"]').waitFor();
  assert.equal(await page.locator('#r_pop').evaluate(node=>node.open),false,'recording must never remain behind a dictionary modal');
  console.log('SPEAKING_MODAL_AFTER_PREP',JSON.stringify(await page.evaluate(()=>({modalOpen:document.querySelector('#r_pop').open,recording:document.querySelector('#s9_area [data-state="recording"]')?.textContent,timer:document.querySelector('#s9_timer')?.textContent}))));
  console.log('GUARD',JSON.stringify({browserFailures:guard.browserFailures,paidBoundaryCalls:guard.paidBoundaryCalls}));
} finally {
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});await stopProcess(child);
  if(temp&&path.basename(temp).startsWith('aisy-sol-help-review-')&&path.dirname(temp)===os.tmpdir())await fs.rm(temp,{recursive:true,force:true});
}
