import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,stopProcess,waitForReady} from './browser-server-harness.js';
import {createReleaseServerEnvironment,prepareReleaseBrowserBoundary} from './aisy-learner-release-safety.js';

const project=fileURLToPath(new URL('..',import.meta.url)),owner='words-two-tabs';
const secret='words-two-tabs-synthetic-test-secret-32-plus';
let temporary,child,browser,context;
try{
  temporary=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-words-two-tabs-'));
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
  context=harness.context;const first=harness.page,second=await context.newPage();
  const guards=await prepareReleaseBrowserBoundary(context,{applicationOrigin:baseUrl,
    allowedHttpResponses:[{method:'GET',path:'/api/v1/me',status:401}]});
  await Promise.all([first.goto(baseUrl,{waitUntil:'networkidle'}),second.goto(baseUrl,{waitUntil:'networkidle'})]);
  await Promise.all([first.locator('#scr1.on').waitFor(),second.locator('#scr1.on').waitFor()]);
  await context.setOffline(true);guards.networkGuard.setOffline(true);
  const write=(page,word,prefix)=>page.evaluate(async({word,prefix})=>{
    for(let index=0;index<20;index++){
      const result=window.srsRecordVocabularyOutcome(word,{mode:'english_production',outcome:'correct',
        now:1000+index*31*86400000,sessionId:`${prefix}-${index}`});
      if(!result)throw new Error('Answer failed to persist');
      await new Promise(resolve=>setTimeout(resolve,index%3));
    }
  },{word,prefix});
  await Promise.all([write(first,'reliable','tab-a'),write(second,'friend','tab-b')]);
  const read=()=>first.evaluate(()=>{
    const binding=window.currentOwnerBinding();const state=window.EasyBoostStore.loadLocal(binding.username,binding.generation);
    return {checks:state.wordProgressOutbox?.rewardChecks||[],reliable:state.srs.reliable?.n,friend:state.srs.friend?.n};
  });
  let durable=await read();assert.equal(durable.checks.length,40);assert.equal(durable.reliable,20);assert.equal(durable.friend,20);
  await second.evaluate(()=>{window.S.dayMin=7;window.save()});
  durable=await read();assert.equal(durable.checks.length,40);
  guards.networkGuard.setOffline(false);await context.setOffline(false);
  const deadline=Date.now()+15_000;let stored=[];
  do{
    const data=JSON.parse(await fs.readFile(dataFile,'utf8'));
    stored=(data.learning_reward_checks||[]).filter(row=>row.username===owner);
    if(stored.length===40)break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }while(Date.now()<deadline);
  assert.equal(stored.length,40,'all offline checks reach the real server exactly once');
  assert.equal(new Set(stored.map(row=>`${row.word}:${row.sessionId}`)).size,40);
  assert.deepEqual(guards.browserFailures,[]);assert.deepEqual(guards.paidBoundaryCalls,[]);
  console.log('Two browser tabs preserve and synchronize all 40 independent offline checks.');
}finally{
  if(context)await context.close().catch(()=>{});if(browser)await browser.close().catch(()=>{});await stopProcess(child);
  if(temporary){const resolved=path.resolve(temporary);
    if(path.dirname(resolved)!==path.resolve(os.tmpdir())||!path.basename(resolved).startsWith('aisy-words-two-tabs-'))throw new Error('Unsafe cleanup');
    await fs.rm(resolved,{recursive:true,force:true});}
}
