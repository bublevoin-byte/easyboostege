import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {GRAMMAR_CATALOG} from '../../../../public/grammar-catalog.js';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,openPracticeSkill,stopProcess,waitForReady} from '../../../../e2e/browser-server-harness.js';

const root=fileURLToPath(new URL('../../../../',import.meta.url));
const out=fileURLToPath(new URL('./screens/',import.meta.url));
await fs.mkdir(out,{recursive:true});
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-grammar-audit-'));
const username='grammar-audit-local-only',jwtSecret='grammar-audit-local-fixture-secret-20260927';
const dataFile=path.join(temp,'data.json'),port=await availablePort(),baseUrl=`http://127.0.0.1:${port}`;
await fs.writeFile(dataFile,JSON.stringify({users:{[username]:{created:Date.now(),sub_until:Date.now()+86400000,privacy_consent:{text_processing:true,voice_processing:false,policy_version:'2026-08-26-vk-id-v1',updated_at:Date.now()}}},progress:{[username]:{}}}));
const child=spawn(process.execPath,['server.js'],{cwd:root,env:{...process.env,EASYBOOST_DISABLE_DOTENV:'true',NODE_ENV:'test',PORT:String(port),APP_URL:baseUrl,DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:jwtSecret,TELEGRAM_BOT_TOKEN:'',ADMIN_TELEGRAM_ID:'',XAI_ENABLED:'false',VOICE_TUTOR_ENABLED:'false',ADAPTIVE_LEARNING_ENABLED:'false'},windowsHide:true,stdio:['ignore','pipe','pipe']});
const serverLog=[]; child.stdout.on('data',c=>serverLog.push(c.toString()));child.stderr.on('data',c=>serverLog.push(c.toString()));
let browser;const results={baseUrl,built:true,fixture:'separate temporary file; dotenv disabled; AI disabled',checks:[],screens:[],errors:[]};
const itemById=new Map(Object.values(GRAMMAR_CATALOG.bank).flatMap(bank=>Object.values(bank).filter(Array.isArray).flat()).map(q=>[q.id,q]));
try{
 await waitForReady(baseUrl,child,serverLog);browser=await chromium.launch({headless:true,executablePath:await chromeExecutable()});
 const {context,page}=await createActiveSubscriptionPage(browser,{baseUrl,username,jwtSecret,contextOptions:{viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block'}});
 page.on('pageerror',e=>results.errors.push(e.message));
 const shot=async(name)=>{await page.waitForTimeout(400);await page.screenshot({path:path.join(out,name+'.png')});results.screens.push(name)};
 const state=()=>page.evaluate(()=>JSON.parse(JSON.stringify(window.S.grammarRunner)));
 await page.goto(baseUrl,{waitUntil:'networkidle'});await openPracticeSkill(page,'grammar');await page.locator('[data-grammar-dashboard]').waitFor();
 await page.setViewportSize({width:720,height:320});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 results.checks.push({name:'dashboard-720x320',value:await page.evaluate(()=>{const frame=document.querySelector('#frame'),r=frame.getBoundingClientRect();return{width:innerWidth,height:innerHeight,frame:{x:r.x,width:r.width,height:r.height},documentWidth:document.documentElement.scrollWidth,devicePixelRatio}})});
 await page.setViewportSize({width:390,height:844});
 results.checks.push({name:'topic-row-geometry',value:await page.locator('.grammar-topic').evaluateAll(es=>es.slice(0,5).map(e=>{const b=e.getBoundingClientRect(),s=e.querySelector('.grammar-topic__stats').getBoundingClientRect();return{title:e.querySelector('strong').textContent,box:{top:b.top,bottom:b.bottom},stats:{top:s.top,bottom:s.bottom}}}))});
 await page.evaluate(()=>AisyTheme.set('dark'));await shot('15-dark-dashboard');
 await page.evaluate(()=>gStart(2));await page.locator('#g_choice_0').waitFor();let s=await state();let item=itemById.get(s.queue[s.i].id);
 await page.locator('#g_btns [role=radio]').nth((item.a+1)%item.o.length).click();const before=await state();await page.locator('#g_primary_action').dblclick();await page.waitForTimeout(300);const after=await state();results.checks.push({name:'physical-double-click',before:{i:before.i,done:before.done},after:{i:after.i,done:after.done,outcomes:after.itemOutcomes.length,phase:after.phase},feedbackVisible:await page.locator('#g_review_title').count()});await shot('16-double-click-skips-feedback');
 await page.locator('#g_btns [role=radio]').first().click();await page.locator('#g_primary_action').click();await shot('17-dark-feedback');
 await page.evaluate(()=>AisyTheme.set('light'));
 for(const [name,width,height]of[['18-tablet-feedback-portrait',1068,1456],['19-tablet-feedback-landscape',1456,1068]]){await page.setViewportSize({width,height});await shot(name);}
 await page.setViewportSize({width:390,height:844});
 const launcher=page.locator('#asya-launcher');results.checks.push({name:'asya-launcher',visible:await launcher.isVisible()});
 if(await launcher.isVisible()){await launcher.click();await shot('20-asya-panel');results.checks.push({name:'asya-panel',text:(await page.locator('body').innerText()).slice(-9000)});}
 await page.keyboard.press('Escape');await page.evaluate(()=>gExam());await shot('21-exam-entry');await page.locator('#g_primary_action').click();await shot('22-exam-text');
 results.checks.push({name:'exam-first-view',text:await page.locator('#scr3').innerText()});
 await context.close();
}catch(error){results.failure={message:error.message,stack:error.stack};process.exitCode=1;}finally{
 await fs.writeFile(path.join(out,'browser-details.json'),JSON.stringify(results,null,2));await browser?.close();await stopProcess(child);console.log(JSON.stringify({screens:results.screens,checks:results.checks.map(c=>c.name),failure:results.failure},null,2));
}
