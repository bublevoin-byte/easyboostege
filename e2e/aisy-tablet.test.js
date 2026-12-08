import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {availablePort,chromeExecutable,createActiveSubscriptionPage,openPracticeSkill,openEgeHub,openEgeMock,stopProcess,waitForReady} from './browser-server-harness.js';
import {createReleaseServerEnvironment} from './aisy-learner-release-safety.js';

const project=fileURLToPath(new URL('..',import.meta.url));
const source=process.env.AISY_TABLET_SOURCE_DIRECTORY||project;
const evidence=process.env.AISY_TABLET_EVIDENCE_DIRECTORY||path.join(project,'.scratch/aisy-tablet-20260920/acceptance');
const username='tablet-synthetic-learner',jwtSecret='tablet-local-synthetic-only-secret-20260920';
const matrix=[
  {width:854,height:1280},{width:1280,height:854},
  {width:768,height:1024},{width:1024,height:768},
  {width:640,height:854},{width:390,height:844},{width:1440,height:900},
];
const projectAnswer=`I am doing a project on why teenagers do sport. I have found some survey results and would like to comment on them. The table presents the main reasons why young people choose to exercise regularly.

According to the figures, keeping fit is the most popular reason, chosen by 45% of the respondents. Meeting friends comes second at 25%. Achieving results and winning accounts for 18%, while 12% of teenagers mention other reasons.

The difference between keeping fit and meeting friends is 20 percentage points. This suggests that health is more important to these students than the social side of sport. However, spending time with friends still matters to a considerable number of young people.

One possible problem is that students have little time for exercise because they have a lot of homework. Schools could help by offering short activities after lessons, so teenagers would not have to travel to a separate sports centre. They could also invite classmates to join them and make the activity part of their routine.

In conclusion, I believe that sport is important because it helps teenagers stay healthy and feel more confident. Nevertheless, each person should choose an activity they enjoy. A pleasant routine is easier to maintain than an exhausting programme chosen only to win competitions.`;
const letterAnswer=`Dear Emily,

Thank you for your email. It was lovely to hear about your new flat. I usually do my homework in my bedroom because it is quiet and I can keep all my books nearby. In the evening I sometimes read in the living room with my family. My favourite place at home is the kitchen because we cook dinner and talk about our day together.

You mentioned your new flat. How many rooms does it have? Is there a park nearby? What do you like most about your new neighbourhood?

I need to finish a school project now. Write back soon.

Best wishes,
Alex`;
let browser,child,temporaryDirectory;
const errors=[],failures=[],measurements=[],transitions=[];
async function settle(page){await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));}
async function inspect(page,name,viewport,{screenshot=true}={}){
  await page.setViewportSize(viewport);await settle(page);
  // visualViewport updates CSS viewport variables asynchronously after emulated rotation.
  await page.waitForFunction(height=>Math.abs(document.getElementById('frame').getBoundingClientRect().height-height)<1,viewport.height,{timeout:3000}).catch(()=>{});
  await page.evaluate(async()=>Promise.all([...document.images].filter(image=>image.getClientRects().length).map(image=>image.decode().catch(()=>{}))));
  const metric=await page.evaluate(()=>{
    const rect=node=>{if(!node)return null;const r=node.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
    const visible=node=>Boolean(node&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden');
    const screen=document.querySelector('.screen.on');
    const dock=screen?.querySelector('.writing-action-dock,.learning-action-dock,.speaking-action-dock,.grammar-action-dock,.vocab-action-dock');
    const content=screen?.querySelector('#w8_area,#r_area,#s9_area,#g_area,#w_area');
    const overlay=document.querySelector('#asya-assistant:not([hidden])');
    // Inline dictionary words retain natural word spacing (the inline-text target-size exception).
    const activeControls=[...(overlay&&visible(overlay)?overlay:screen)?.querySelectorAll('button,input,textarea,select')||[]].filter(node=>!node.matches('.reading-word')).map(node=>node.matches('input[type="radio"],input[type="checkbox"]')&&node.labels?.[0]?node.labels[0]:node);
    const shellControls=[...document.querySelectorAll('#aisy-shell-nav button,#aisy-shell-back')];
    const inView=node=>{const r=node.getBoundingClientRect();return visible(node)&&r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight};
    return {viewport:{width:innerWidth,height:innerHeight},document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},frame:rect(document.getElementById('frame')),screen:{id:screen?.id,...rect(screen)},nav:visible(document.getElementById('aisy-shell-nav'))?rect(document.getElementById('aisy-shell-nav')):null,area:visible(content)?rect(content):null,dock:visible(dock)?rect(dock):null,overlay:visible(overlay)?rect(overlay):null,smallControls:[...activeControls,...shellControls].filter(inView).filter(node=>{const r=node.getBoundingClientRect();return r.width<43.5||r.height<43.5}).map(node=>({label:(node.getAttribute('aria-label')||node.textContent||node.id).trim().slice(0,90),...rect(node)}))};
  });
  const label=`${name} ${viewport.width}×${viewport.height}`;
  const check=(condition,message)=>{if(!condition)failures.push(`${label}: ${message}`);};
  check(metric.document.width<=viewport.width+1,`horizontal page overflow ${metric.document.width}px`);
  check(metric.document.height<=viewport.height+1,`page escapes the app viewport ${metric.document.height}px`);
  check(metric.frame.left>=-1&&metric.frame.right<=viewport.width+1,'frame outside viewport');
  check(metric.frame.height>=viewport.height-1&&metric.frame.bottom<=viewport.height+1,'frame does not fit dynamic height');
  if(metric.area&&metric.dock){check(metric.area.height>=80,'answer scroll area collapsed');check(metric.area.bottom<=metric.dock.top+1,'action dock covers answer area');check(metric.dock.bottom<=viewport.height+1,'action dock below viewport');}
  if(metric.overlay)check(metric.overlay.left>=-1&&metric.overlay.right<=viewport.width+1&&metric.overlay.bottom<=viewport.height+1&&metric.overlay.top>=-1,'Asya panel outside viewport');
  if(viewport.width>=1100&&metric.nav)check(metric.nav.right<=metric.screen.left+1,'wide navigation rail must sit beside the learning content');
  if(['writing37','writing38'].includes(name)&&viewport.width>=1000){
    const workspace=await page.evaluate(()=>{const r=node=>{const b=node.getBoundingClientRect();return{left:b.left,right:b.right,top:b.top,bottom:b.bottom,width:b.width,height:b.height}};return{task:r(document.getElementById('writing_task_card')),editor:r(document.getElementById('w_edglow')),textarea:r(document.getElementById('w_editor')),area:r(document.getElementById('w8_area'))};});
    check(workspace.task.width>=280&&workspace.editor.width>=300,'wide Writing must allocate readable task and answer columns');
    check(workspace.editor.left>=workspace.task.right-1,'wide Writing must place the task beside the editor');
    check(workspace.task.top<workspace.area.bottom-80&&workspace.task.bottom>workspace.area.top+80&&workspace.textarea.top<workspace.area.bottom-80&&workspace.textarea.bottom>workspace.area.top+80,'task and answer must both be visible in the writing workspace');
    metric.writingWorkspace=workspace;
  }
  check(metric.smallControls.length===0,`touch targets smaller than 44px: ${JSON.stringify(metric.smallControls)}`);
  measurements.push({name,...metric});
  if(screenshot)await page.screenshot({path:path.join(evidence,`${name}-${viewport.width}x${viewport.height}.png`),scale:'css'});
  await fs.writeFile(path.join(evidence,'result.json'),JSON.stringify({status:'running',synthetic:true,physicalDeviceTested:false,source,measurements,transitions,failures,pageErrors:errors},null,2));
}
async function capture(page,name){for(const viewport of matrix)await inspect(page,name,viewport);console.log(`TABLET ${name}: ${matrix.length} viewports`);}
async function home(page,baseUrl){await page.goto(baseUrl,{waitUntil:'networkidle'});await page.locator('#scr1.on').waitFor();if(await page.locator('#privacySheet.open').count())await page.locator('#privacyClose').click();}
async function seedLocalPlan(page){
  return page.evaluate(async()=>{
    const owner=window.EasyBoostStore.readCurrentOwner().owner;let step=0;
    const request=async(url,method,body)=>{const response=await fetch(url,{method,headers:{'Content-Type':'application/json','X-EasyBoost-Expected-Owner':owner,'Idempotency-Key':`tablet-synthetic-plan-${++step}`},body:JSON.stringify(body)});const value=await response.json();if(!response.ok)throw new Error(`Synthetic plan setup failed: ${url} ${response.status}`);return value;};
    let state=await request('/api/v1/adaptive-learning/diagnostics/start','POST',{depth:'short'});
    while(state.diagnostic.status==='in_progress')state=await request(`/api/v1/adaptive-learning/diagnostics/${state.diagnostic.id}/answers`,'POST',{itemId:state.item.id,choiceId:state.item.choices[0].id});
    await request(`/api/v1/adaptive-learning/diagnostics/${state.diagnostic.id}/complete`,'POST',{});
    await request('/api/v1/adaptive-learning/goal','PUT',{targetExam:'ege_english',targetScore:75,examDate:`${new Date().getUTCFullYear()+1}-06-01`,weeklyMinutes:300});
  });
}
try{
  await fs.mkdir(evidence,{recursive:true});temporaryDirectory=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-tablet-'));
  const now=Date.now(),dataFile=path.join(temporaryDirectory,'data.json');
  await fs.writeFile(dataFile,JSON.stringify({users:{[username]:{created:now,sub_until:now+86400000,privacy_consent:{text_processing:true,voice_processing:true,policy_version:'2026-08-26-vk-id-v1',updated_at:new Date(now).toISOString()}}},progress:{[username]:{}},subscription_entitlements:{[username]:{voice_tutor:{starts_at:new Date(now-1000).toISOString(),ends_at:new Date(now+86400000).toISOString()}}}}));
  const port=await availablePort(),baseUrl=`http://127.0.0.1:${port}`,output=[];
  child=spawn(process.execPath,[path.join(source,'server.js')],{cwd:source,env:createReleaseServerEnvironment({NODE_ENV:'test',PORT:String(port),APP_URL:baseUrl,DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:jwtSecret,ADAPTIVE_LEARNING_ENABLED:'true',SPEAKING_ASSESSMENT_MODE:'xai_transcript'}),stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',chunk=>output.push(chunk.toString()));child.stderr.on('data',chunk=>output.push(chunk.toString()));await waitForReady(baseUrl,child,output);
  browser=await chromium.launch({headless:true,executablePath:await chromeExecutable()});
  const {page,context}=await createActiveSubscriptionPage(browser,{baseUrl,username,jwtSecret,contextOptions:{viewport:matrix[0],isMobile:true,hasTouch:true,deviceScaleFactor:2.5,reducedMotion:'reduce'}});
  page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(['http:','https:'].includes(url.protocol)&&url.origin!==baseUrl){failures.push(`Unexpected external request: ${url.origin}`);return route.abort();}return route.continue();});
  await home(page,baseUrl);assert.equal(await page.locator('meta[name="viewport"]').count(),1,'one canonical viewport declaration');assert.equal(await page.locator('meta[name="viewport"]').getAttribute('content'),'width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content','Android keyboard must resize the content viewport without disabling zoom');await capture(page,'today');await seedLocalPlan(page);await home(page,baseUrl);await page.locator('#today-hero[data-state="ready"]').waitFor();await capture(page,'today-ready');
  await page.locator('#aisy-shell-nav [data-destination="practice"]').tap();await page.locator('#aisy-practice.on').waitFor();await capture(page,'practice');
  await openPracticeSkill(page,'writing');await page.locator('#w_seg38').click();await page.locator('#w_editor').fill(projectAnswer);await page.locator('#w_editor').press('Home');await capture(page,'writing38');
  for(const viewport of [matrix[0],matrix[1],{width:1280,height:480},{width:854,height:620}]){await inspect(page,'writing38-keyboard-rotation',viewport);assert.equal(await page.locator('#w_editor').inputValue(),projectAnswer,'draft must survive rotation and reduced keyboard viewport');assert.equal(await page.locator('#w_seg38').getAttribute('aria-checked'),'true','rotation must preserve current task');}
  await page.setViewportSize(matrix[0]);await page.reload({waitUntil:'networkidle'});await openPracticeSkill(page,'writing');await page.locator('#scr8.on #w_editor').waitFor();await page.waitForFunction(expected=>document.getElementById('w_editor').value===expected,projectAnswer);assert.equal(await page.locator('#w_editor').inputValue(),projectAnswer,'exact long project draft must survive reload');transitions.push('Writing38: exact long draft and selected task preserved through rotation, keyboard viewport and reload');
  await page.locator('#w_seg37').click();await page.locator('#w_editor').fill(letterAnswer);await capture(page,'writing37');
  await home(page,baseUrl);await openPracticeSkill(page,'vocabulary');await page.getByRole('button',{name:/^Начать ·/}).click();await page.locator('.vocab-practice-card').waitFor();await capture(page,'words');
  await home(page,baseUrl);await openPracticeSkill(page,'grammar');await page.getByRole('button',{name:/Экзамен · задания 19–24/}).click();await page.getByRole('button',{name:'Начать',exact:true}).click();await page.locator('#g_ex_0').fill('was');await capture(page,'grammar');assert.equal(await page.locator('#g_ex_0').inputValue(),'was','grammar response preserved across orientations');
  await home(page,baseUrl);await openPracticeSkill(page,'reading');await page.locator('#r_action_dock [data-reading-action="full-intro"]').click();await page.locator('#r_action_dock [data-reading-action="start-full"]').click();await page.locator('#r_action_dock [data-reading-action="full-kind"][data-kind="task11"]').click();await capture(page,'reading11');
  await page.setViewportSize(matrix[1]);await settle(page);await page.locator('#r_area').evaluate(area=>{const passage=area.querySelector('.reading-passage');area.scrollTop+=passage.getBoundingClientRect().top-area.getBoundingClientRect().top+Math.min(600,passage.getBoundingClientRect().height/3);});await settle(page);
  const readingReference=await page.evaluate(()=>{const bounds=selector=>document.querySelector(selector).getBoundingClientRect();const area=bounds('#r_area'),options=bounds('[data-reading-kind="task11"] > .reading-reference-row > .reading-options'),answers=bounds('[data-reading-kind="task11"] > .reading-field-grid');return{referenceVisible:options.top<area.bottom-44&&options.bottom>area.top+44,answersNotOverlapped:options.bottom<=answers.top+1};});assert.equal(readingReference.referenceVisible,true,'Reading reference remains beside the scrolled long passage');assert.equal(readingReference.answersNotOverlapped,true,'Reading reference does not cover the answer grid');await inspect(page,'reading11-scrolled',matrix[1]);
  await page.locator('#r_action_dock [data-reading-action="full-kind"][data-kind="task12_18"]').click();await capture(page,'reading12');
  await home(page,baseUrl);await openPracticeSkill(page,'speaking');await page.getByRole('button',{name:/Монолог по фото/}).click();await page.locator('#s9_area img[src^="/assets/speaking/task4-v1/"]').waitFor();await capture(page,'speaking');
  await home(page,baseUrl);await openEgeHub(page);await capture(page,'ege-hub');await openEgeMock(page);await capture(page,'mock-intro');await page.getByRole('button',{name:'Проверить готовность'}).click();await page.getByText('Техническая проверка завершена. Таймер ещё не запущен.').waitFor({timeout:30000});await page.getByRole('button',{name:'Начать письменную часть'}).click();await page.getByRole('heading',{name:'Задание 1',exact:true}).waitFor();await page.locator('[data-ege-array-index="0"]').selectOption('1');await capture(page,'mock');assert.equal(await page.locator('[data-ege-array-index="0"]').inputValue(),'1','mock response survives every viewport');await page.locator('.ege-mock__review [data-ege-position="19"]').click();await page.locator('[data-ege-text]').fill('learners');await inspect(page,'mock-keyboard',{width:1280,height:480});await page.setViewportSize(matrix[0]);await page.locator('.ege-mock__review [data-ege-position="1"]').click();assert.equal(await page.locator('[data-ege-array-index="0"]').inputValue(),'1','mock response survives task navigation and rotation');transitions.push('Mock: answer preserved across seven viewports, task navigation and reduced keyboard viewport');
  await home(page,baseUrl);await page.locator('#aisy-shell-nav [data-destination="progress"]').tap();await page.locator('#scr10.on').waitFor();await page.locator('#progress_guidance[aria-busy="false"]').waitFor();await capture(page,'progress');await page.locator('#aisy-shell-header').getByRole('button',{name:'Профиль',exact:true}).tap();await page.locator('#scr11.on').waitFor();await capture(page,'profile');
  await home(page,baseUrl);await page.getByRole('button',{name:'Открыть Асю'}).tap();await page.locator('#asya-assistant').waitFor();await capture(page,'asya');await inspect(page,'asya-keyboard',{width:1280,height:480});await inspect(page,'asya-keyboard',{width:854,height:620});await page.locator('#asya-close').tap();transitions.push('Asya: open/close touch controls work in portrait, landscape and keyboard-sized viewport; provider unavailable state is intentional, no voice calls');
  const firstContext=await browser.newContext({viewport:matrix[0],isMobile:true,hasTouch:true,deviceScaleFactor:2.5,reducedMotion:'reduce'});
  await firstContext.route('**/*',route=>{const url=new URL(route.request().url());if(['http:','https:'].includes(url.protocol)&&url.origin!==baseUrl){failures.push(`Unexpected first-launch external request: ${url.origin}`);return route.abort();}return route.continue();});
  const firstPage=await firstContext.newPage();firstPage.on('pageerror',error=>errors.push(error.message));await firstPage.goto(baseUrl,{waitUntil:'networkidle'});await firstPage.getByRole('heading',{name:'Каждый день — понятный шаг',exact:true}).waitFor();for(const viewport of matrix.slice(0,2))await inspect(firstPage,'first-launch',viewport);await firstPage.locator('[data-first-launch-next]').tap();await firstPage.getByRole('heading',{name:'Тренируй формат, а не догадки',exact:true}).waitFor();for(const viewport of matrix.slice(0,2))await inspect(firstPage,'first-launch-step2',viewport);await firstContext.close();
  assert.deepEqual(errors,[],'no browser JavaScript errors');
  await fs.writeFile(path.join(evidence,'result.json'),JSON.stringify({status:failures.length?'failed':'passed',synthetic:true,physicalDeviceTested:false,source,viewports:matrix,measurements,transitions,failures,pageErrors:errors},null,2));
  assert.deepEqual(failures,[],'tablet acceptance geometry');
  console.log(`Aisy tablet acceptance passed: ${measurements.length} screen/viewport captures, touch navigation, rotation/draft recovery, local providers disabled.`);
}finally{
  if(browser)await browser.close();await stopProcess(child);if(temporaryDirectory)await fs.rm(temporaryDirectory,{recursive:true,force:true});
}
