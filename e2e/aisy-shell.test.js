import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {
  availablePort,
  chromeExecutable,
  createActiveSubscriptionPage,
  stopProcess,
  waitForReady,
} from './browser-server-harness.js';

const projectDirectory=fileURLToPath(new URL('..',import.meta.url));
const serverPath=fileURLToPath(new URL('../server.js',import.meta.url));
const jwtSecret='aisy-shell-e2e-secret-at-least-32-chars';
const viewports=[
  {width:320,height:720},{width:720,height:320},
  {width:375,height:812},{width:812,height:375},
  {width:768,height:1024},{width:1024,height:768},
  {width:1440,height:900},{width:900,height:1440},
];

let browser;
let child;
let temporaryDirectory;
try{
  temporaryDirectory=await fs.mkdtemp(path.join(os.tmpdir(),'aisy-shell-e2e-'));
  const port=await availablePort();
  const baseUrl=`http://127.0.0.1:${port}`;
  const now=Date.now();
  const dataFile=path.join(temporaryDirectory,'data.json');
  await fs.writeFile(dataFile,JSON.stringify({
    users:{learner:{
      created:now,sub_until:now+86_400_000,
      privacy_consent:{
        text_processing:true,voice_processing:true,
        policy_version:'2026-08-26-vk-id-v1',updated_at:new Date(now).toISOString(),
      },
    }},
    progress:{learner:{}},
  }),'utf8');
  const output=[];
  child=spawn(process.execPath,[serverPath],{
    cwd:projectDirectory,
    env:{
      ...process.env,NODE_ENV:'test',PORT:String(port),APP_URL:baseUrl,
      DATABASE_PROVIDER:'file',DATA_FILE:dataFile,JWT_SECRET:jwtSecret,
      TELEGRAM_BOT_TOKEN:'',ADMIN_TELEGRAM_ID:'',XAI_ENABLED:'false',
      VOICE_TUTOR_ENABLED:'false',ADAPTIVE_LEARNING_ENABLED:'false',
    },
    stdio:['ignore','pipe','pipe'],
  });
  child.stdout.on('data',chunk=>output.push(chunk.toString()));
  child.stderr.on('data',chunk=>output.push(chunk.toString()));
  await waitForReady(baseUrl,child,output);
  browser=await chromium.launch({headless:true,executablePath:await chromeExecutable()});

  const mobile=await createActiveSubscriptionPage(browser,{
    baseUrl,username:'learner',jwtSecret,
    contextOptions:{viewport:{width:375,height:812},reducedMotion:'reduce',serviceWorkers:'block'},
  });
  await mobile.page.goto(baseUrl,{waitUntil:'networkidle'});
  await mobile.page.locator('#scr1.on').waitFor({state:'visible',timeout:5_000});
  const navigation=mobile.page.getByRole('navigation',{name:'Основные разделы'});
  await navigation.waitFor({state:'visible',timeout:5_000});
  const items=navigation.getByRole('button');
  assert.deepEqual(await items.allTextContents(),['Сегодня','Практика','Прогресс']);
  assert.equal(await items.filter({hasText:'Сегодня'}).getAttribute('aria-current'),'page');
  const header=mobile.page.locator('#aisy-shell-header');
  await header.waitFor({state:'visible'});
  await header.getByRole('button',{name:'Профиль',exact:true}).press('Enter');
  await mobile.page.locator('#scr11.on').waitFor({state:'visible'});
  assert.equal(await mobile.page.locator('#aisy-shell-profile').isVisible(),false);
  await mobile.page.locator('#aisy-shell-profile-back').press('Enter');
  await mobile.page.locator('#scr1.on').waitFor({state:'visible'});
  assert.equal(await mobile.page.evaluate(()=>document.activeElement===document.getElementById('scr1')),true,
    'Profile back must restore the previous hub and its focus');

  await items.filter({hasText:'Практика'}).press('Enter');
  await mobile.page.locator('#aisy-practice.on').waitFor({state:'visible',timeout:5_000});
  assert.equal(await items.filter({hasText:'Практика'}).getAttribute('aria-current'),'page');
  assert.equal(await navigation.locator('[aria-current="page"]').count(),1);
  assert.equal(
    await mobile.page.evaluate(()=>document.activeElement===document.querySelector('#aisy-practice main')),
    true,
    'keyboard navigation should move focus to the destination content',
  );
  await mobile.page.locator('#practice-open-exam').press('Enter');
  await mobile.page.locator('#aisy-ege.on').waitFor({state:'visible'});
  assert.equal(await items.filter({hasText:'Практика'}).getAttribute('aria-current'),'page');
  assert.equal(await navigation.locator('[aria-current="page"]').count(),1);
  await items.filter({hasText:'Практика'}).press('Enter');
  await mobile.page.locator('#aisy-practice.on').waitFor({state:'visible'});

  await mobile.page.evaluate(()=>{
    document.getElementById('scr3').dataset.activeAttempt='preserved';
    window.nav('scr3');
  });
  await mobile.page.locator('#scr3.on').waitFor({state:'visible',timeout:5_000});
  const deepBack=mobile.page.getByRole('button',{name:'Назад в раздел Практика',exact:true});
  await deepBack.waitFor({state:'visible',timeout:5_000});
  assert.equal(await header.isVisible(),false);
  assert.equal(await navigation.isVisible(),false);
  assert.ok((await deepBack.boundingBox()).height>=44);
  await mobile.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
  const deepLayout=await mobile.page.evaluate(()=>{
    const back=document.getElementById('aisy-shell-back').getBoundingClientRect();
    const screen=document.getElementById('scr3').getBoundingClientRect();
    return{backBottom:back.bottom,screenTop:screen.top};
  });
  assert.ok(deepLayout.backBottom<=deepLayout.screenTop,'deep back bar must reserve its own header space');
  await deepBack.press('Enter');
  await mobile.page.locator('#aisy-practice.on').waitFor({state:'visible',timeout:5_000});
  assert.equal(await mobile.page.locator('#scr3').getAttribute('data-active-attempt'),'preserved');
  assert.equal(
    await mobile.page.evaluate(()=>document.activeElement===document.querySelector('#aisy-practice main')),
    true,
    'deep back should restore focus to the owning hub',
  );

  for(const viewport of viewports){
    await mobile.page.setViewportSize(viewport);
    await mobile.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const layout=await mobile.page.evaluate(()=>{
      const frame=document.getElementById('frame').getBoundingClientRect();
      const nav=document.getElementById('aisy-shell-nav').getBoundingClientRect();
      const header=document.getElementById('aisy-shell-header').getBoundingClientRect();
      const screen=document.querySelector('.screen.on').getBoundingClientRect();
      const navList=document.querySelector('.aisy-shell-nav__list');
      return{
        viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,
        frameLeft:frame.left,frameRight:frame.right,frameBottom:frame.bottom,frameWidth:frame.width,frameHeight:frame.height,
        headerLeft:header.left,headerRight:header.right,headerBottom:header.bottom,
        screenTop:screen.top,screenBottom:screen.bottom,screenLeft:screen.left,navTop:nav.top,
        navLeft:nav.left,navRight:nav.right,navBottom:nav.bottom,navWidth:nav.width,navHeight:nav.height,
        navColumns:getComputedStyle(navList).gridTemplateColumns.split(' ').filter(Boolean).length,
        navDirection:getComputedStyle(navList).flexDirection,navItems:navList.querySelectorAll('button').length,
        controls:[...document.querySelectorAll('#aisy-shell-nav button, #aisy-shell-header button:not([hidden])')].map(button=>{
          const rect=button.getBoundingClientRect();return{width:rect.width,height:rect.height};
        }),
      };
    });
    assert.ok(layout.documentWidth<=layout.viewport,`horizontal overflow at ${viewport.width}px`);
    assert.ok(layout.frameLeft>=-0.5&&layout.frameRight<=layout.viewport+0.5);
    assert.ok(Math.abs(layout.frameWidth-Math.min(viewport.width,1280))<=1,
      `learner canvas must use the viewport up to 1280px at ${viewport.width}×${viewport.height}`);
    assert.ok(Math.abs(layout.frameHeight-viewport.height)<=1,
      `learner canvas must use the live viewport height at ${viewport.width}×${viewport.height}: ${JSON.stringify(layout)}`);
    assert.ok(Math.abs(layout.frameLeft-(layout.viewport-layout.frameWidth)/2)<=1,
      `learner canvas is not centered at ${viewport.width}×${viewport.height}`);
    const sideRail=viewport.width>=1100;
    assert.ok(Math.abs(layout.navLeft-layout.frameLeft)<=1&&layout.navRight<=layout.frameRight+1,
      `navigation left the learner canvas at ${viewport.width}×${viewport.height}`);
    assert.ok(Math.abs(layout.navBottom-layout.frameBottom)<=1,
      `navigation left the bottom edge at ${viewport.width}×${viewport.height}`);
    assert.equal(layout.navItems,3,`navigation must keep three destinations at ${viewport.width}×${viewport.height}`);
    if(sideRail){
      assert.equal(layout.navDirection,'column',`navigation must stack its destinations at ${viewport.width}×${viewport.height}`);
      assert.ok(Math.abs(layout.navWidth-104)<=1&&layout.navHeight>layout.navWidth,
        `navigation must form a 104px side rail at ${viewport.width}×${viewport.height}`);
      assert.ok(Math.abs(layout.navTop-layout.headerBottom)<=1&&layout.screenLeft>=layout.navRight-1&&layout.screenBottom<=layout.frameBottom+1,
        `root scroller overlaps the side rail or leaves the canvas at ${viewport.width}×${viewport.height}`);
    }else{
      assert.ok(Math.abs(layout.navRight-layout.frameRight)<=1,`bottom navigation must span the learner canvas at ${viewport.width}×${viewport.height}`);
      assert.equal(layout.navColumns,3,`bottom navigation must keep three columns at ${viewport.width}×${viewport.height}`);
      assert.ok(layout.navWidth>layout.navHeight,`navigation became a side rail at ${viewport.width}×${viewport.height}`);
      assert.ok(layout.screenBottom<=layout.navTop+1,`root scroller overlaps bottom navigation at ${viewport.width}×${viewport.height}`);
    }
    assert.ok(Math.abs(layout.headerLeft-layout.frameLeft)<=1&&Math.abs(layout.headerRight-layout.frameRight)<=1,
      `shared header left the learner canvas at ${viewport.width}×${viewport.height}`);
    assert.ok(layout.headerBottom<=layout.screenTop+1,
      `root scroller overlaps the shared header at ${viewport.width}×${viewport.height}`);
    assert.equal(layout.controls.every(control=>control.width>=44&&control.height>=44),true);
  }
  await mobile.context.close();
  console.log('Aisy learner shell Chromium E2E passed.');
}finally{
  if(browser)await browser.close();
  await stopProcess(child);
  if(temporaryDirectory)await fs.rm(temporaryDirectory,{recursive:true,force:true});
}
