import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {sanitizeEgeWritingText} from '../shared/ege-writing-text-sanitizer.js';
import {AI_OPERATIONS} from '../ai/operations.js';
import {prioritizedWritingFeedback,rememberWritingRevision,validWritingAttemptDetail,writingRevisionReference,writingRevisionState} from '../public/writing-workflow.js';
import {attachEnglishTextHelp,englishTextHelpMarkup} from '../public/english-text-help.js';
import {readWritingComparison,toggleWritingComparison,writingComparisonRows} from '../public/writing-comparison.js';
import * as writingRecovery from '../public/writing-recovery.js';
import {createWritingStatusWatch} from '../public/writing-status-watch.js';

const [controllerSource,moduleSource,apiSource]=await Promise.all([
  fs.readFile(new URL('../public/screens/writing.js',import.meta.url),'utf8'),
  fs.readFile(new URL('../public/modules/writing.js',import.meta.url),'utf8'),
  fs.readFile(new URL('../public/api.js',import.meta.url),'utf8'),
]);
const warning='Экспериментальная ИИ-оценка. Балл ориентировочный, может содержать ошибки и не является экспертным заключением.';
const copy=(value)=>JSON.parse(JSON.stringify(value));
const original='Dear Emily,\n\n'+Array(100).fill('hello').join(' ')+'\nHow old your dog is?\n\nBest wishes,\nAnn';
const revised=original.replace('How old your dog is?','How old is your dog?');

function fixtureServer(){
  const attempts=new Map(),requests=[],reads=[],statusRequests=[],completedKeys=new Map(),claimedKeys=new Set();
  let nextId=1;
  function response(payload,attemptId,reviewErrors){
    const task=payload.taskType==='writing_37'?37:38;
    const criteria=task===37?[
      {name:'Решение коммуникативной задачи',got:2,max:2},
      {name:'Организация текста',got:1,max:2},
      {name:'Языковое оформление',got:attemptId===1?1:2,max:2},
    ]:[
      {name:'Решение коммуникативной задачи',got:3,max:3},
      {name:'Организация текста',got:3,max:3},{name:'Лексика',got:3,max:3},
      {name:'Грамматика',got:3,max:3},{name:'Орфография и пунктуация',got:2,max:2},
    ];
    const words=sanitizeEgeWritingText(payload.answer).split(/\s+/u).length;
    const review={overall_got:criteria.reduce((sum,item)=>sum+item.got,0),overall_max:task===37?6:14,
      words,in_range:task===37?words>=90&&words<=154:words>=180&&words<=275,
      verdict:'Серверный разбор',sub:'Проверь порядок слов.',criteria,
      errors:reviewErrors??[{kind:'err',title:'Порядок слов в вопросе',wrong:'How old your dog is?',right:'How old is your dog?',
        note:'Поставь глагол перед подлежащим.',example:'Where does your sister study?'}]};
    const work={attemptId,t:task,taskId:payload.taskId,g:review.overall_got,m:review.overall_max,n:words,ts:attemptId};
    const works=[...attempts.values()].map((item)=>item.evaluation.writingProgress.confirmedAttempt).concat([work]);
    const recent=works.slice(-5);
    return {contractVersion:'writing-evaluation-response-v1',attemptId,provider:'fixture',review,
      assessment:{mode:'experimental',scoreKind:'approximate',warning},
      evaluationScope:{fullWords:words,evaluatedWords:words,truncated:false,evaluatedLimit:task===37?140:250},
      voiceTutor:{source:'writing',attemptId,revision:1,criterionChoices:criteria.flatMap((criterion,index)=>criterion.got<criterion.max?[{index,label:criterion.name}]:[])},
      writingProgress:{version:'writing-progress-v1',attemptCount:works.length,
        average:Math.round(recent.reduce((sum,item)=>sum+item.g/item.m,0)/recent.length*100),works,confirmedAttempt:work}};
  }
  return {attempts,requests,reads,statusRequests,hold:null,readHold:null,
    async evaluate(payload,key,headers){
      requests.push({payload:copy(payload),key,headers:copy(headers)});
      if(completedKeys.has(key))return copy(completedKeys.get(key));
      claimedKeys.add(key);
      if(this.hold)await this.hold;
      if(this.evaluationError)throw Object.assign(new Error('controlled evaluation failure'),this.evaluationError);
      const attemptId=nextId++,evaluation=response(payload,attemptId,this.reviewErrors);
      attempts.set(attemptId,{contractVersion:'writing-attempt-detail-v1',attemptId,taskType:payload.taskType,
        taskId:payload.taskId,answer:sanitizeEgeWritingText(payload.answer),evaluation,
        assignment:payload.taskType==='writing_37'
          ?{from:'Archived sender',stimulus:'What did you read last summer? Where did you go? Who travelled with you?',questionsTopic:'the original holiday'}
          :{topic:'Original project topic',rows:[{label:'First',percent:40},{label:'Second',percent:35},{label:'Third',percent:25}]}});
      completedKeys.set(key,evaluation);
      return copy(evaluation);
    },
    async status(key,headers){
      statusRequests.push({key,headers:copy(headers)});
      if(this.statusHold)await this.statusHold;
      if(this.statusError)throw Object.assign(new Error('controlled status failure'),this.statusError);
      if(completedKeys.has(key))return copy(completedKeys.get(key));
      if(claimedKeys.has(key))throw Object.assign(new Error('pending'),this.evaluationError
        ||{code:'WRITING_EVALUATION_IN_PROGRESS',status:409});
      throw Object.assign(new Error('missing evaluation'),{code:'WRITING_EVALUATION_NOT_FOUND',status:404});
    },
    async read(path,headers){
      reads.push({path,headers:copy(headers)});if(this.readHold)await this.readHold;
      const found=attempts.get(Number(path.split('/').at(-1)));
      if(!found)throw Object.assign(new Error('missing'),{code:'WRITING_ATTEMPT_NOT_FOUND',status:404});
      return copy(found);
    },
  };
}

function harness(server,{state={},owner='learner',storage=new Map(),tabStorage=new Map()}={}){
  const routeHooks=[],resets=[],nodes=new Map(),transports=[],documentListeners=new Map();
  let current='practice',authority={username:owner,generation:0};
  function node(id){
    if(nodes.has(id))return nodes.get(id);
    const listeners={};
    const value={id,value:'',textContent:'',innerHTML:'',dataset:{},hidden:false,disabled:false,open:false,scrollTop:0,
      classList:{contains:(name)=>name==='on'&&id===current},
      setAttribute(name,text){if(name.startsWith('data-'))this.dataset[name.slice(5)]=text;else this[name]=text},
      removeAttribute(name){if(name==='data-draft-key')delete this.dataset.draftKey;else delete this[name]},
      addEventListener(name,fn){listeners[name]=fn},
      async fire(name){return listeners[name]?.({currentTarget:this,key:'Enter'})},
      querySelector(){return this},querySelectorAll(){return []},contains(){return false},
      focus(){context.document.activeElement=this},scrollIntoView(){},
      replaceChildren(){this.innerHTML=''},insertAdjacentHTML(_position,html){this.innerHTML+=html},
      getClientRects(){return[{}]},showModal(){this.open=true},close(){this.open=false},
    };
    nodes.set(id,value);return value;
  }
  const ids=['scr8','scr12','scr13','w8_area','rv_content','w_editor','w_count','w_limit_status','w_draft_status','w_editor_error',
    'w_prompt','w_revision_panel','writing_primary_action','w_seg37','w_seg38','w_route_status','w_tasklabel',
    'writing_title','w_edglow','writing_waiting_summary','writing_waiting_title','writing_waiting_copy',
    'w_waiting_content','w_waiting_primary','rv_primary_action','rv_edit_action','rv_result','rv_error_state',
    'rv_original','rv_original_text','rv_original_notice','rv_expired_original','rv_expired_original_text',
    'rv_archive_notice','rv_saved_notice','rv_score',
    'rv_assignment','rv_assignment_text',
    'rv_max','rv_ring','rv_verdict','rv_sub','ai_disclaimer','rv_scope_notice','rv_crit','rv_errhdr','rv_err','rv_status',
    'rv_error_kind','rv_error_title','rv_error_copy','writing_review_title'];
  ids.forEach(node);
  const context=vm.createContext({console,URL,AbortController,crypto,setTimeout,clearTimeout,queueMicrotask,
    sanitizeEgeWritingText,prioritizedWritingFeedback,rememberWritingRevision,validWritingAttemptDetail,writingRevisionReference,writingRevisionState,
    attachEnglishTextHelp,englishTextHelpMarkup,readWritingComparison,toggleWritingComparison,writingComparisonRows,
    ...writingRecovery,createWritingStatusWatch,
    sessionStorage:{getItem:(key)=>tabStorage.get(key)??null,setItem:(key,value)=>tabStorage.set(key,value)},
    document:{getElementById:(id)=>nodes.get(id)||null,activeElement:null,
      addEventListener:(name,listener)=>documentListeners.set(name,listener)},
    window:{location:{origin:'http://writing.test',protocol:'http:'}},navigator:{locks:{request:async(_key,_options,operation)=>operation()}},
    localStorage:{getItem:(key)=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:(key)=>storage.delete(key)},
    S:copy(state),SRV:false,TOKEN:'fixture',W37:[
      {id:'builtin:writing_37:first',from:'Emily',stim:'How are you? What do you read? Where do you study?',ask:'your dog'},
      {id:'builtin:writing_37:next',from:'Sam',stim:'What do you eat? Who cooks? Where do you shop?',ask:'your school'},
    ],W38:[{id:'builtin:writing_38:first',topic:'Reading',rows:[['A',30],['B',25],['C',25],['D',20]]}],
    currentOwnerBinding:()=>authority,cur:()=>current,
    registerRouteHook:(hook)=>routeHooks.push(hook),registerAuthorityReset:(hook)=>resets.push(hook),
    tab(id,after){const previous=current;current=id;routeHooks.forEach((hook)=>hook(id,previous));after?.()},
    save:()=>true,setTxt:(id,value)=>{if(nodes.has(id))nodes.get(id).textContent=String(value)},
    toast(){},ringOff(){},apiMessage:()=>'',apiIsAuthorityFailure:(error)=>error?.code==='OWNER_CHANGED'||error?.status===401,
    apiPost(){throw new Error('A task-bank generation was not authorized by this test')},
    async invalidateLearningAuthority(){resets.forEach((hook)=>hook({owner:authority.username,ownerGeneration:authority.generation}));authority=null;context.S=null;current='login'},
    adaptiveRuntimeSnapshot:()=>({active:null}),completeAdaptiveServerAttempt:async()=>null,openAdaptivePlan(){},
    voiceTutorButton:()=>'',ui:{AI_DISCLAIMER:warning,escapeHtml:(value)=>String(value).replace(/[&<>"']/gu,(char)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))},
  });
  const fetchResponse=async(url,options={})=>{
    const headers=new Headers(options.headers),expectedOwner=headers.get('X-EasyBoost-Expected-Owner');
    const pathname=new URL(url).pathname,method=options.method||'GET';
    transports.push({pathname,method,headers:Object.fromEntries(headers),credentials:options.credentials,cache:options.cache});
    const response=(status,body,writingEvaluationState='')=>({ok:status>=200&&status<300,status,
      headers:new Headers({'X-EasyBoost-Response-Owner':server.responseOwner||expectedOwner||'',
        ...(writingEvaluationState?{'X-EasyBoost-Writing-Evaluation-State':writingEvaluationState}:{})}),json:async()=>copy(body)});
    if(!expectedOwner)return response(428,{error:{code:'CLIENT_UPDATE_REQUIRED'}});
    try{
      const capturedHeaders={'X-EasyBoost-Expected-Owner':expectedOwner};
      if(method==='GET'&&pathname==='/api/v1/ai/writing-evaluation-status'){
        assert.equal(options.body,undefined,'status cannot submit the letter');
        assert.equal(headers.has('X-EasyBoost-Acknowledge-Provider-Repeat'),false);
        return response(200,await server.status(headers.get('Idempotency-Key'),capturedHeaders),'completed');
      }
      if(method==='GET')return response(200,await server.read(pathname,capturedHeaders));
      assert.equal(method,'POST');assert.equal(pathname,'/api/v1/ai/evaluate-writing');
      return response(200,await server.evaluate(JSON.parse(options.body),headers.get('Idempotency-Key'),capturedHeaders));
    }catch(error){return response(error.status||500,{error:{code:error.code||'REQUEST_FAILED',writingRecoveryMode:error.writingRecoveryMode}},
      pathname==='/api/v1/ai/writing-evaluation-status'?error.writingEvaluationState||'':'')}
  };
  // A client abort closes its transport; the server may still finish and save the result.
  context.window.fetch=(url,options={})=>new Promise((resolve,reject)=>{
    const abort=()=>reject(Object.assign(new Error('Aborted'),{name:'AbortError'}));
    if(options.signal?.aborted){abort();return}
    options.signal?.addEventListener('abort',abort,{once:true});
    fetchResponse(url,options).then(resolve,reject).finally(()=>options.signal?.removeEventListener('abort',abort));
  });
  vm.runInContext(apiSource,context);
  context.apiGet=context.window.EasyBoostApi.get;
  context.apiPostIdempotent=context.window.EasyBoostApi.postIdempotent;
  context.apiResponseOwner=context.window.EasyBoostApi.responseOwner;
  vm.runInContext(moduleSource,context);context.writingModule=context.window.EasyBoostWriting;
  vm.runInContext(controllerSource.replace(/^import[\s\S]*?;\r?\n/gmu,'').replace(/^export \{.*\};?\r?$/gmu,''),context);
  context.tab('scr8');
  return {context,node,storage,transports,get route(){return current},get state(){return copy(context.S)},
    documentEvent(name,detail){documentListeners.get(name)?.({detail})},
    async input(value){node('w_editor').value=value;await node('w_editor').fire('input')},
    setAdaptiveActive(active){context.adaptiveRuntimeSnapshot=()=>({owner:authority.username,ownerGeneration:authority.generation,active})},
    switchOwner(next){const previous=authority;authority={username:next,generation:0};context.S={};resets.forEach((hook)=>hook({owner:previous.username,ownerGeneration:previous.generation}))},
  };
}

test('Writing37 uses the real controller through edit, reload, recheck and the next bank task',async()=>{
  const server=fixtureServer(),first=harness(server);
  first.context.setTask(37);await first.input(original);
  assert.equal(await first.context.checkWriting(),true);
  assert.equal(first.node('rv_original_text').textContent,sanitizeEgeWritingText(original));
  assert.equal(first.node('rv_assignment').hidden,true,'an immediate evaluation without canonical assignment never guesses its archived condition');
  assert.equal(first.state.essays,1);
  assert.equal(first.node('rv_primary_action').textContent,'Исправить письмо');
  assert.equal(first.node('rv_edit_action').textContent,'Следующее письмо');
  await first.node('rv_primary_action').fire('click');
  await first.input(revised);
  assert.match(first.node('w_revision_panel').innerHTML,/Новая версия · ещё не проверена/u);
  assert.equal(first.state.works[0].g,4,'manual changes cannot create a grade');
  assert.equal(server.requests.length,1,'editing does not call the evaluator');
  assert.equal(server.attempts.get(1).answer,sanitizeEgeWritingText(original));
  const restored=harness(server,{state:first.state,storage:first.storage});
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(restored.node('w_editor').value,revised,'newlines and manual edits survive reopening');
  assert.match(restored.node('w_revision_panel').innerHTML,/Новая версия · ещё не проверена/u);
  assert.equal(restored.node('writing_primary_action').textContent,'Проверить новую версию');
  assert.equal(await restored.context.checkWriting(),true);
  assert.equal(restored.state.essays,2);
  assert.equal(restored.state.works[0].g,4);assert.equal(restored.state.works[1].g,5);
  assert.notEqual(server.requests[0].key,server.requests[1].key,'changed answers use a new evaluation identity');
  assert.equal(server.requests[1].payload.answer,revised);
  await restored.node('rv_edit_action').fire('click');
  assert.equal(restored.route,'scr8');assert.equal(restored.state.wIdx37,1);
  assert.equal(restored.node('w_editor').value,'');assert.equal(restored.state.drafts.d37_0,revised);
  assert.equal(server.requests.length,2,'moving to a new bank task does not invent an assessment');
});

test('Writing37 without feedback keeps next letter primary and edit secondary with matching actions',async()=>{
  const server=fixtureServer(),app=harness(server);server.reviewErrors=[];
  app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  assert.match(app.node('rv_err').innerHTML,/Балл снижен, но.*нет отдельных замечаний/u);
  assert.doesNotMatch(app.node('rv_err').innerHTML,/Сервер не отметил ошибок/u);
  assert.equal(app.node('rv_primary_action').textContent,'Следующее письмо');
  assert.equal(app.node('rv_edit_action').textContent,'Исправить');
  await app.node('rv_edit_action').fire('click');
  assert.equal(app.route,'scr8');assert.equal(app.node('w_editor').value,original);assert.equal(app.state.wIdx37,0);
  assert.match(app.node('w_revision_panel').innerHTML,/Эта версия уже проверена/u);
  assert.doesNotMatch(app.node('w_revision_panel').innerHTML,/Начни с одного замечания/u);
  assert.equal(server.requests.length,1,'editing remains an ungraded local action');
  app.context.tab('scr12');await app.node('rv_primary_action').fire('click');
  assert.equal(app.route,'scr8');assert.equal(app.state.wIdx37,1);assert.equal(app.node('w_editor').value,'');
  assert.equal(app.state.drafts.d37_0,original);assert.equal(server.requests.length,1);
});

const writingAssignment = {
  module:'writing',activityId:'writing_37',contentRef:'builtin:writing_37:first',
  sessionId:'10000000-0000-4000-8000-000000000001',blockId:'asb_aaaaaaaaaaaaaaaa_01',
  expectedRevision:0,executionClaim:'fixture-current-claim',claimExpiresAt:Number.MAX_SAFE_INTEGER,
};
const writingBinding={sessionId:writingAssignment.sessionId,blockId:writingAssignment.blockId,expectedRevision:0};

test('ordinary Writing entry allows a free task choice during a plan and never credits the plan',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.setAdaptiveActive(writingAssignment);
  app.context.tab('aisy-workshop');
  app.context.tab('scr8');
  assert.equal(app.node('w_seg38').disabled,false);
  app.context.setTask(37);app.context.wrNext();
  await app.input(original);await app.context.checkWriting();
  assert.equal(server.requests[0].payload.taskId,'builtin:writing_37:next');
  assert.equal([...app.storage.values()].some(value=>value.includes('fixture-current-claim')),false);
});

test('the secondary next-letter action still respects an assigned adaptive Writing task',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.setAdaptiveActive(writingAssignment);
  assert.equal(app.context.launchWritingTask(37,writingAssignment.contentRef,{adaptiveBinding:writingBinding}),true);
  await app.input(original);await app.context.checkWriting();
  assert.equal(app.node('rv_edit_action').textContent,'Следующее письмо');
  await app.node('rv_edit_action').fire('click');
  assert.equal(app.state.wIdx37,0);assert.equal(app.node('w_editor').value,original);assert.equal(server.requests.length,1);
});

test('archive reads never replace the selected task, working draft or authoritative history',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  app.context.tab('scr8');app.context.wrNext();await app.input('My other unfinished letter.\nKeep this exact text.');
  const before=app.state;
  assert.equal(await app.context.openWritingAttempt(1),true);
  const read=app.transports.find((request)=>request.method==='GET');
  assert.equal(read.headers['x-easyboost-expected-owner'],'learner','the actual GET adapter receives the expected owner as an HTTP header');
  assert.equal(read.credentials,'same-origin');assert.equal(read.cache,'no-store');
  assert.equal(app.node('rv_original_text').textContent,sanitizeEgeWritingText(original));
  assert.equal(app.node('rv_assignment').hidden,false);
  assert.match(app.node('rv_assignment_text').textContent,/What did you read last summer\?/u);
  assert.match(app.node('rv_assignment_text').textContent,/the original holiday/u);
  assert.doesNotMatch(app.node('rv_assignment_text').textContent,/Who cooks|your school/u,'archive condition must not use the newer selected task');
  assert.equal(app.node('rv_edit_action').hidden,true,'archived work is read-only');
  assert.deepEqual(app.state,before,'opening history cannot roll progress or editor state back');
  await app.node('rv_primary_action').fire('click');
  assert.equal(app.node('w_editor').value,before.drafts.d37_1);
  assert.equal(app.state.wIdx37,1);assert.equal(server.requests.length,1);
});

test('late archived data cannot reopen a route or leak into a different owner',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  let release;server.readHold=new Promise((resolve)=>{release=resolve});
  const pending=app.context.openWritingAttempt(1);
  app.context.tab('scr8');app.switchOwner('second-owner');const before=app.state;
  release();assert.equal(await pending,false);
  assert.deepEqual(app.state,before);assert.equal(app.node('rv_original_text').textContent,'');
  assert.equal(app.node('rv_assignment_text').textContent,'');assert.equal(app.node('rv_assignment').hidden,true);
  assert.equal(app.node('rv_archive_notice').textContent,'');
  assert.equal(app.node('w_revision_panel').innerHTML,'');
});

test('unavailable archived review leaves the current draft intact and does not retry paid evaluation',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(revised);
  assert.equal(await app.context.openWritingAttempt(999),false);
  assert.match(app.node('rv_archive_notice').textContent,/Не удалось открыть/u);
  await app.node('rv_primary_action').fire('click');assert.equal(app.node('w_editor').value,revised);
  assert.equal(server.requests.length,0);
});

test('ordinary provider failure offers a non-paying return to the exact answer and retries only on explicit submit',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'AI_UNAVAILABLE',status:503};
  assert.equal(await app.context.checkWriting(),false);
  assert.equal(app.route,'scr12');assert.equal(app.node('rv_error_state').hidden,false);
  assert.equal(app.node('rv_edit_action').hidden,false);assert.equal(app.node('rv_edit_action').textContent,'К своему ответу');
  assert.equal(app.node('rv_primary_action').textContent,'Повторить проверку');
  const failureStatus=app.node('rv_status').textContent;
  await app.node('rv_edit_action').fire('click');
  assert.equal(app.route,'scr8');assert.equal(app.node('w_editor').value,original);
  assert.equal(app.state.drafts.d37_0,original);assert.equal(app.node('rv_status').textContent,failureStatus);
  assert.equal(server.requests.length,1,'returning to the editor does not repeat a provider request');
  assert.equal(app.state.essays,undefined,'an unavailable provider creates no assessment');
  server.evaluationError=null;
  assert.equal(await app.node('writing_primary_action').fire('click'),true);
  assert.equal(server.requests.length,2);assert.equal(server.requests[1].payload.answer,original);
  assert.equal(app.state.essays,1,'only the explicit successful retry becomes a checked work');
});

test('an ambiguous paid outcome keeps its separate status and repeat-confirmation actions',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_SETTLEMENT_UNKNOWN',status:503};
  assert.equal(await app.context.checkWriting(),false);
  assert.equal(app.node('rv_primary_action').textContent,'Проверить статус');
  assert.equal(app.node('rv_edit_action').textContent,'Проверить заново');
  assert.equal(server.requests.length,1);assert.equal(app.state.drafts.d37_0,original);
});

test('both expiry responses show the exact accepted submission and keep the same status key',async()=>{
  const responses=[
    {code:'WRITING_RESULT_RECOVERY_EXPIRED',status:502,writingEvaluationState:'failed'},
    {code:'WRITING_RESULT_RECOVERY_EXPIRED',status:502},
    {code:'WRITING_EVALUATION_SETTLEMENT_UNKNOWN',status:409,writingRecoveryMode:'expired'},
  ];
  for(const expiration of responses){
    const server=fixtureServer(),app=harness(server);
    app.context.setTask(37);await app.input(original);
    server.evaluationError={code:'WRITING_EVALUATION_SETTLEMENT_UNKNOWN',status:409};
    await app.context.checkWriting();
    assert.equal(app.node('rv_primary_action').textContent,'Проверить статус');
    const [{key}]=server.requests;

    server.statusError=expiration;
    await app.node('rv_primary_action').fire('click');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(app.route,'scr12');
    assert.equal(app.node('rv_error_title').textContent,'Срок восстановления результата истёк');
    assert.equal(app.node('rv_expired_original').open,true);
    assert.equal(app.node('rv_expired_original_text').textContent,original);
    assert.equal(app.node('rv_edit_action').hidden,true);
    assert.equal(app.node('rv_primary_action').textContent,'Вернуться к работе');
    await app.node('rv_primary_action').fire('click');
    assert.equal(app.route,'scr8');
    assert.equal(app.node('w_editor').value,original);
    assert.equal(app.node('rv_expired_original_text').textContent,'');
    assert.deepEqual(server.requests.map(item=>item.key),[key]);

    await app.context.checkWriting();
    assert.deepEqual(server.requests.map(item=>item.key),[key]);
    assert.deepEqual(server.statusRequests.map(item=>item.key),[key,key]);
    assert.equal(app.node('rv_error_title').textContent,'Срок восстановления результата истёк');
    app.switchOwner('other-learner');
    assert.equal(app.node('rv_expired_original_text').textContent,'');
  }
});

test('a confirmed deferred 429 rejection keeps explicit retry on a fresh key',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_SETTLEMENT_UNKNOWN',status:409};
  await app.context.checkWriting();
  server.statusError={code:'DEFERRED_CREATE_REJECTED_HTTP_429',status:502,writingEvaluationState:'failed'};
  await app.node('rv_primary_action').fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(app.node('rv_primary_action').textContent,'Повторить проверку');
  assert.equal(app.node('rv_expired_original').hidden,true);
  assert.equal(server.requests.length,1);

  server.evaluationError=null;
  await app.node('rv_primary_action').fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(server.requests.length,2);
  assert.notEqual(server.requests[0].key,server.requests[1].key);
  assert.equal(server.requests[1].payload.answer,original);
  assert.equal(app.node('rv_result').hidden,false);
});

test('the real API adapter exposes a mismatched archive response owner and clears private review state',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  server.responseOwner='another-owner';
  assert.equal(await app.context.openWritingAttempt(1),false);
  assert.equal(app.route,'login');assert.equal(app.state,null);
  assert.equal(app.node('w_editor').value,'');assert.equal(app.node('rv_original_text').textContent,'');
  assert.equal(app.node('w_revision_panel').innerHTML,'');assert.equal(server.requests.length,1);
});

test('Writing37 coalesces double submit and keeps late evaluation out of another route',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const first=app.context.checkWriting(),second=app.context.checkWriting();
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(server.requests.length,1);assert.equal(app.route,'scr13');
  app.context.tab('scr8');release();await Promise.all([first,second]);
  assert.equal(app.route,'scr8');assert.equal(app.state.essays,undefined);
  assert.equal(app.node('w_editor').value,original);
  const envelopes=[...app.storage.entries()].filter(([key])=>key.startsWith('easyboost.writing-evaluation.v1:'));
  assert.equal(envelopes.length,1,'unapplied late evaluation retains its safe replay identity');
  assert.equal(JSON.parse(envelopes[0][1]).records[0].key,server.requests[0].key);
});

test('invalid archived review cannot render server evidence or replace the editor',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  const originalState=app.state;server.attempts.get(1).evaluation.review.overall_got=6;
  assert.equal(await app.context.openWritingAttempt(1),false,'a total inconsistent with rubric criteria fails closed');
  assert.equal(app.node('rv_result').hidden,true);assert.equal(app.node('rv_original_text').textContent,'');
  assert.equal(app.node('rv_assignment').hidden,true);assert.equal(app.node('rv_assignment_text').textContent,'');
  assert.equal(app.node('rv_saved_notice').hidden,true,'loading another work must clear a previous saved banner');
  assert.deepEqual(app.state,originalState);assert.equal(server.requests.length,1);
});

test('archived assignment presentation is bounded and treats canonical strings as literal text',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  const attempt=server.attempts.get(1);
  attempt.assignment={from:'Original sender',stimulus:'<script>not executable</script> What is your hobby? Where do you practise? Who joins you?',questionsTopic:'the old club'};
  assert.equal(await app.context.openWritingAttempt(1),true);
  assert.match(app.node('rv_assignment_text').textContent,/<script>not executable<\/script>/u);
  assert.equal(app.node('rv_assignment_text').innerHTML,'','source text is assigned through textContent, never HTML');
  attempt.assignment='Read-only original condition: answer the original three questions.';
  assert.equal(await app.context.openWritingAttempt(1),true);assert.equal(app.node('rv_assignment_text').textContent,attempt.assignment);
  attempt.assignment='x'.repeat(4001);
  assert.equal(await app.context.openWritingAttempt(1),true);assert.equal(app.node('rv_assignment').hidden,true);
  assert.equal(app.node('rv_assignment_text').textContent,'');
  assert.equal(app.node('rv_original_text').textContent,sanitizeEgeWritingText(original));
  assert.equal(server.requests.length,1);
});

test('Writing38 retains its independent draft and ordinary edit/next controller',async()=>{
  const server=fixtureServer(),app=harness(server);const answer=Array(205).fill('project').join(' ');
  app.context.setTask(38);await app.input(answer);assert.equal(await app.context.checkWriting(),true);
  assert.equal(app.state.works[0].t,38);assert.equal(app.node('rv_primary_action').textContent,'Новая работа');
  await app.node('rv_edit_action').fire('click');assert.equal(app.node('w_editor').value,answer);
  assert.equal(app.node('w_revision_panel').hidden,false);
  assert.match(app.node('w_revision_panel').innerHTML,/Открыть исходный разбор/u);
  assert.equal(app.node('writing_primary_action').textContent,'Проверить с ИИ');
  await app.input(answer+' revised');
  assert.match(app.node('w_revision_panel').innerHTML,/Новая версия · ещё не проверена/u);
  assert.equal(app.node('writing_primary_action').textContent,'Проверить новую версию');
  assert.equal(server.attempts.get(1).answer,answer);
  await app.input(answer);
  app.context.setTask(37);await app.input(original);app.context.setTask(38);
  assert.equal(app.node('w_editor').value,answer);assert.equal(app.state.drafts.d37_0,original);
});

test('Writing38 accepts a delayed successful response after 45 seconds with one evaluation identity',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const server=fixtureServer(),app=harness(server);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const answer=Array(205).fill('project').join(' ');
  app.context.setTask(38);await app.input(answer);
  const submission=app.context.checkWriting();
  await new Promise((resolve)=>setImmediate(resolve));
  t.mock.timers.tick(50_000);
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.route,'scr13','a valid server response at 50 seconds must not require recovery');
  assert.match(app.node('writing_waiting_copy').textContent,/дольше|продолжается/u);
  assert.equal(app.state.essays,undefined);
  assert.equal(server.requests.length,1);
  release();assert.equal(await submission,true);
  assert.equal(app.route,'scr12');assert.equal(app.state.essays,1);assert.equal(server.attempts.size,1);
  assert.equal(app.state.drafts.d38_0,answer);
  assert.match(server.requests[0].key,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
});

test('Writing transport covers fallback and repair then preserves its UUID for a non-paying status replay',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const server=fixtureServer(),app=harness(server);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const answer=Array(205).fill('project').join(' ');
  app.context.setTask(38);await app.input(answer);
  const submission=app.context.checkWriting();
  await new Promise((resolve)=>setImmediate(resolve));
  // Two configured providers and at most one same-provider format repair.
  const providerBudget=AI_OPERATIONS.writing_38.timeoutMs*3;
  t.mock.timers.tick(providerBudget);
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.route,'scr13','provider fallback and repair fit inside the transport budget');
  t.mock.timers.tick(30_000);
  assert.equal(await submission,false,'the transport has a finite settlement/network allowance');
  assert.equal(app.route,'scr12');assert.equal(app.node('rv_primary_action').textContent,'Проверить статус');
  assert.equal(app.state.essays,undefined);assert.equal(app.state.drafts.d38_0,answer);
  release();await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(server.attempts.size,1,'the timed-out server request can finish once');
  await app.node('rv_primary_action').fire('click');
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(server.requests.length,1,'reading status never submits another evaluation');
  assert.equal(server.statusRequests.length,1);assert.equal(server.requests[0].key,server.statusRequests[0].key);
  assert.equal(server.attempts.size,1,'status replay must reuse the saved evaluation without a second charge');
  assert.equal(app.state.essays,1);assert.equal(app.node('rv_result').hidden,false);
});

test('a lost Letter response is recovered on reopening with one submission and the exact saved draft',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const submitted=app.context.checkWriting();await new Promise((resolve)=>setImmediate(resolve));
  app.context.tab('practice');release();await submitted;
  assert.equal(server.attempts.size,1);assert.equal(app.state.essays,undefined);
  const restored=harness(server,{state:app.state,storage:app.storage});
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(restored.route,'scr12');assert.equal(restored.node('rv_result').hidden,false);
  assert.equal(restored.node('rv_score').textContent,'4');
  assert.match(restored.node('rv_err').innerHTML,/Порядок слов в вопросе/u);
  assert.equal(restored.node('rv_original_text').textContent,sanitizeEgeWritingText(original));
  assert.equal(restored.state.drafts.d37_0,original);assert.equal(restored.state.essays,1);
  assert.equal(server.requests.length,1);assert.equal(server.statusRequests.length,1);
  assert.equal(server.statusRequests[0].key,server.requests[0].key);
  const status=restored.transports.find((request)=>request.pathname==='/api/v1/ai/writing-evaluation-status');
  assert.equal(status.method,'GET');assert.equal(status.headers['idempotency-key'],server.requests[0].key);
  assert.equal(status.headers['x-easyboost-expected-owner'],'learner');assert.equal(status.cache,'no-store');
  assert.equal(status.credentials,'same-origin');
  const reopened=harness(server,{state:restored.state,storage:restored.storage});
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(reopened.node('w_editor').value,original);
  assert.equal(reopened.context.draftReviewState().phase,'reviewed');
  assert.match(reopened.node('w_revision_panel').innerHTML,/Открыть исходный разбор/u);
  assert.equal(await reopened.context.openWritingAttempt(1),true);
  assert.equal(reopened.node('rv_score').textContent,'4');assert.equal(server.requests.length,1);
});

test('a missing status never starts AI and allows only an explicit original-key submission',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'NETWORK_ERROR',status:0};await app.context.checkWriting();
  server.statusError={code:'WRITING_EVALUATION_NOT_FOUND',status:404};
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(server.requests.length,1);assert.equal(server.statusRequests.length,1);
  assert.equal(app.node('rv_error_title').textContent,'Проверка не найдена');
  assert.equal(app.node('rv_primary_action').textContent,'Отправить письмо');
  assert.equal(app.state.drafts.d37_0,original);
  server.evaluationError=null;server.statusError=null;
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(server.requests.length,2,'a new POST requires the explicit send action');
  assert.equal(server.requests[1].key,server.requests[0].key,'an in-flight original submission still coalesces');
  assert.equal(app.state.essays,1);assert.equal(app.node('rv_result').hidden,false);
});

test('reopening a pending Letter shows truthful status and preserves the draft without another submit',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_IN_PROGRESS',status:409};await app.context.checkWriting();
  const restored=harness(server,{state:app.state,storage:app.storage});
  await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(restored.node('rv_error_title').textContent,'Проверка продолжается');
  assert.equal(restored.node('rv_primary_action').textContent,'Проверить статус');
  assert.equal(restored.node('rv_edit_action').textContent,'К письму');
  assert.equal(restored.state.drafts.d37_0,original);assert.equal(server.requests.length,1);
  assert.equal(server.statusRequests.length,1);assert.equal(restored.state.essays,undefined);
});

test('another tab applying a result cannot disable the first tab owner-bound status read',async()=>{
  const server=fixtureServer(),first=harness(server);first.context.setTask(37);await first.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_IN_PROGRESS',status:409};await first.context.checkWriting();
  const second=harness(server,{state:first.state,storage:first.storage});await new Promise((resolve)=>setImmediate(resolve));
  server.evaluationError=null;
  await server.evaluate(server.requests[0].payload,server.requests[0].key,{});
  await second.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(second.node('rv_score').textContent,'4');
  const postCount=server.requests.length,statusCount=server.statusRequests.length;
  assert.equal([...first.storage.keys()].some((key)=>key.startsWith('easyboost.writing-evaluation.v1:')),false);
  await first.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(first.node('rv_score').textContent,'4');assert.equal(first.node('rv_result').hidden,false);
  assert.equal(server.statusRequests.length,statusCount+1);assert.equal(server.requests.length,postCount);
});

test('a captured status cannot apply an old grade to a changed draft after another tab removes its receipt',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_IN_PROGRESS',status:409};await app.context.checkWriting();
  app.storage.clear();app.node('w_editor').value=revised;app.context.S.drafts.d37_0=revised;
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.node('rv_error_title').textContent,'Письмо изменилось после отправки');
  assert.equal(app.node('rv_result').hidden,true);assert.equal(app.state.drafts.d37_0,revised);
  assert.equal(server.statusRequests.length,0);assert.equal(server.requests.length,1);
});

test('returning from Practice while the original request runs restores its result when it finishes',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const submitted=app.context.checkWriting();await new Promise((resolve)=>setImmediate(resolve));
  app.context.tab('practice');app.context.tab('scr8');
  assert.equal(app.route,'scr8');assert.equal(server.statusRequests.length,0);
  release();await submitted;await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.route,'scr12');assert.equal(app.node('rv_score').textContent,'4');
  assert.equal(app.state.drafts.d37_0,original);assert.equal(app.state.essays,1);
  assert.equal(server.requests.length,1);assert.equal(server.statusRequests.length,1);
});

test('a temporary status server error keeps the original identity recoverable after another reload',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  let release;server.hold=new Promise((resolve)=>{release=resolve});
  const submitted=app.context.checkWriting();await new Promise((resolve)=>setImmediate(resolve));
  app.context.tab('practice');release();await submitted;
  server.statusError={code:'INTERNAL_ERROR',status:500};
  const unavailable=harness(server,{state:app.state,storage:app.storage});await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(unavailable.node('rv_error_title').textContent,'Не удалось получить результат');
  assert.equal(unavailable.node('rv_primary_action').textContent,'Проверить статус');
  const envelope=JSON.parse([...app.storage.values()][0]);
  assert.equal(envelope.records[0].key,server.requests[0].key);assert.equal(envelope.records[0].terminal,undefined);
  server.statusError=null;
  const restored=harness(server,{state:unavailable.state,storage:app.storage});await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(restored.node('rv_score').textContent,'4');assert.equal(restored.node('rv_result').hidden,false);
  assert.equal(restored.state.drafts.d37_0,original);assert.equal(restored.state.essays,1);
  assert.equal(server.requests.length,1);assert.equal(server.statusRequests.length,2);
});

test('status timeout is bounded, preserves the receipt and never offers a paid repeat',async(t)=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_IN_PROGRESS',status:409};await app.context.checkWriting();
  let release;server.statusHold=new Promise((resolve)=>{release=resolve});
  const reading=app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.route,'scr13');t.mock.timers.tick(15_000);
  await reading;await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.route,'scr12');assert.equal(app.node('rv_error_title').textContent,'Не удалось получить результат');
  assert.equal(app.node('rv_primary_action').textContent,'Проверить статус');assert.equal(app.node('rv_edit_action').textContent,'К письму');
  assert.equal(app.state.drafts.d37_0,original);assert.equal(server.requests.length,1);
  const envelope=JSON.parse([...app.storage.values()][0]);assert.equal(envelope.records[0].terminal,undefined);
  release();await new Promise((resolve)=>setImmediate(resolve));
});

test('a persisted rate-limit failure permits explicit retry while a temporary GET rate limit preserves identity',async()=>{
  const server=fixtureServer(),app=harness(server);app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_IN_PROGRESS',status:409};await app.context.checkWriting();
  server.statusError={code:'RATE_LIMITED',status:429};
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.node('rv_error_title').textContent,'Не удалось получить результат');
  assert.equal(JSON.parse([...app.storage.values()][0]).records[0].terminal,undefined);
  server.statusError.writingEvaluationState='failed';
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.node('rv_error_title').textContent,'Слишком много запросов');
  assert.equal(JSON.parse([...app.storage.values()][0]).records[0].terminal,'failed');
  server.evaluationError=null;server.statusError=null;
  await app.node('rv_primary_action').fire('click');await new Promise((resolve)=>setImmediate(resolve));
  assert.equal(app.node('rv_result').hidden,false);assert.equal(server.requests.length,2);
  assert.notEqual(server.requests[1].key,server.requests[0].key);
});

test('revision references are bounded metadata and reject unrelated detail without fabricated feedback',()=>{
  const state={};
  for(let index=0;index<40;index++)rememberWritingRevision(state,{draftKey:'d37_'+index,taskId:'task:'+index,attemptId:index+1,answer:'must not persist',score:6});
  assert.equal(state.writingRevisions.items.length,30);
  assert.equal(JSON.stringify(state).includes('score'),false);assert.equal(JSON.stringify(state).includes('must not persist'),false);
  assert.equal(writingRevisionReference(state,'d37_39','wrong-task'),null);
  const reference=writingRevisionReference(state,'d37_39','task:39');
  assert.equal(writingRevisionState(reference,{attemptId:40,taskId:'other-task'},revised).phase,'unavailable');
  assert.equal(rememberWritingRevision(state,{draftKey:'other',taskId:'task',attemptId:1}),false);
});

test('Writing feedback focuses score-loss before optional advice in both review and independent revision',async()=>{
  const server=fixtureServer(),app=harness(server);
  server.reviewErrors=[
    {kind:'warn',title:'Необязательное пожелание',wrong:'',right:'',note:'Это не снижает балл.',example:''},
    {kind:'err',title:'Порядок слов в вопросе',wrong:'How old your dog is?',right:'How old is your dog?',note:'Поставь глагол перед подлежащим.',example:'Where does your sister study?'},
  ];
  app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  const markup=app.node('rv_err').innerHTML;
  assert.ok(markup.indexOf('Порядок слов в вопросе')<markup.indexOf('Остальные замечания'));
  assert.ok(markup.indexOf('Необязательное пожелание')>markup.indexOf('Остальные замечания'));
  assert.match(markup,/Один из вариантов исправления/u);
  await app.node('rv_primary_action').fire('click');
  assert.match(app.node('w_revision_panel').innerHTML,/Поставь глагол перед подлежащим/u);
  assert.doesNotMatch(app.node('w_revision_panel').innerHTML,/Это не снижает балл/u);
});

test('Asya revision return only focuses the exact current owner review and never edits the draft or score',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  const before=app.state;
  const event={source:'writing',attemptId:1,owner:{username:'learner',generation:0}};
  app.documentEvent('asya:revision-required',event);
  assert.equal(app.context.document.activeElement,app.node('rv_primary_action'));
  assert.equal(app.route,'scr12');assert.deepEqual(app.state,before);
  for(const detail of [
    {...event,attemptId:2}, {...event,source:'speaking'},
    {...event,owner:{username:'other',generation:0}}, {...event,owner:{username:'learner',generation:1}},
  ]){
    app.context.document.activeElement=null;app.documentEvent('asya:revision-required',detail);
    assert.equal(app.context.document.activeElement,null);
  }
  await app.node('rv_primary_action').fire('click');await app.input(revised);
  app.context.document.activeElement=null;app.documentEvent('asya:revision-required',event);
  assert.equal(app.context.document.activeElement,null);assert.equal(app.node('w_editor').value,revised);
  await app.context.checkWriting();
  app.context.document.activeElement=null;app.documentEvent('asya:revision-required',event);
  assert.equal(app.context.document.activeElement,null,'newer reviewed attempt wins');
  assert.equal(server.attempts.size,2);assert.equal(app.state.essays,2);
});

test('Writing38 shows the supplied survey question in the task and historical assignment as literal text',async()=>{
  const server=fixtureServer(),app=harness(server);
  const surveyQuestion='What helped most: books & lessons?';
  app.context.W38[0].surveyQuestion=surveyQuestion;
  app.context.setTask(38);
  assert.match(app.node('w_prompt').innerHTML,/Вопрос опроса/u);
  assert.match(app.node('w_prompt').innerHTML,/What helped most: books &amp; lessons\?/u);
  await app.input(Array(205).fill('project').join(' '));await app.context.checkWriting();
  server.attempts.get(1).assignment.surveyQuestion=surveyQuestion;
  await app.context.openWritingAttempt(1);
  assert.ok(app.node('rv_assignment_text').textContent.includes(surveyQuestion));
  app.context.tab('scr8');delete app.context.W38[0].surveyQuestion;app.context.setTask(38);
  assert.doesNotMatch(app.node('w_prompt').innerHTML,/Вопрос опроса/u,'legacy task gets no invented wording');
});

test('Writing38 shows the exact plan, then reopens the archived plan instead of the current task',async()=>{
  const server=fixtureServer(),app=harness(server);
  const plan=['Opening','Facts','Comparisons','A problem organizing a New Year party & a solution;','Explain why preparing well in advance is important.'];
  app.context.W38[0].plan=plan;app.context.setTask(38);
  assert.match(app.node('w_prompt').innerHTML,/party &amp; a solution/u);
  assert.match(app.node('w_prompt').innerHTML,/preparing well in advance/u);
  assert.equal((app.node('w_prompt').innerHTML.match(/<li>/gu)||[]).length,5);
  await app.input(Array(205).fill('project').join(' '));await app.context.checkWriting();
  server.attempts.get(1).assignment.plan=plan;
  app.context.W38[0].plan=['New introduction','New facts','New comparison','A different problem','A different conclusion'];
  await app.context.openWritingAttempt(1);
  for(const point of plan)assert.ok(app.node('rv_assignment_text').textContent.includes(point));
  assert.doesNotMatch(app.node('rv_assignment_text').textContent,/A different conclusion/u);
  assert.equal(app.node('rv_assignment_text').innerHTML,'');
  const forged=server.requests[0].payload;
  assert.deepEqual(Object.keys(forged).sort(),['answer','taskId','taskType']);
});

test('Writing resets scroll for a different task while preserving the same draft and explicit edit focus',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.context.setTask(37);await app.input(original);
  app.node('w8_area').scrollTop=620;
  app.context.wrSheet();app.context.setTask(37);
  assert.equal(app.node('w8_area').scrollTop,620,'same-task disclosure and rerender retain reading position');
  app.context.tab('aisy-practice');app.context.tab('scr8');
  assert.equal(app.node('w8_area').scrollTop,620,'returning to the same draft retains its position');
  app.context.setTask(38);
  assert.equal(app.node('w8_area').scrollTop,0,'a different task opens at its condition');
  app.node('w8_area').scrollTop=430;app.context.setTask(37);
  assert.equal(app.node('w8_area').scrollTop,0);
  assert.equal(app.node('w_editor').value,original);
  app.node('w8_area').scrollTop=610;await app.context.checkWriting();
  await app.node('rv_primary_action').fire('click');
  assert.equal(app.context.document.activeElement,app.node('w_editor'));
  assert.equal(app.node('w8_area').scrollTop,610,'explicit editing is not replaced by a reset to the condition');
  assert.equal(app.node('w_editor').value,original);
});

test('Writing resets a newly evaluated attempt to its verdict and preserves the same reviewed attempt position',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.context.setTask(37);await app.input(original);await app.context.checkWriting();
  app.node('rv_content').scrollTop=811;
  const detail=server.attempts.get(1),evaluation=detail.evaluation;
  app.context.renderReview(evaluation.review,evaluation.evaluationScope,evaluation.voiceTutor,{detail});
  assert.equal(app.node('rv_content').scrollTop,811,'the same review rerender keeps its reading position');
  await app.node('rv_primary_action').fire('click');await app.input(revised);await app.context.checkWriting();
  assert.equal(app.node('rv_content').scrollTop,0,'new result starts with its own verdict and reason');
  assert.equal(app.node('rv_score').textContent,'5');
  assert.equal(app.state.essays,2);assert.equal(server.attempts.size,2);
});

test('released parked record reads one exact old submission while a different edited draft stays open',async()=>{
  const server=fixtureServer(),app=harness(server);
  const authority={username:'learner',generation:0},key=crypto.randomUUID();
  const payload={taskType:'writing_37',taskId:'builtin:writing_37:first',answer:original};
  await server.evaluate(payload,key,{'X-EasyBoost-Expected-Owner':authority.username});
  const initial=writingRecovery.readWritingRecovery(app.context.localStorage,authority);
  writingRecovery.writeWritingRecovery(app.context.localStorage,authority,writingRecovery.parkWritingRecovery(initial,{
    record:{key,adaptiveContext:null},payload,draftKey:'d37_12345678',draft:'An earlier edited draft',
  }),initial.revision);
  app.context.setTask(37);await app.input(revised);
  assert.equal(await app.context.openRecoveredWriting(key,{status:true}),true);
  assert.equal(app.node('rv_original_text').textContent,original);
  assert.equal(app.state.drafts.d37_0,revised);
  assert.equal(app.node('rv_primary_action').textContent,'Вернуться к текущей работе');
  await app.node('rv_primary_action').fire('click');
  assert.equal(app.node('w_editor').value,revised);
  assert.deepEqual(server.statusRequests.map(item=>item.key),[key]);
  assert.equal(server.requests.length,1,'legacy recovery sends only a status read');
  app.switchOwner('other-learner');
  assert.equal(app.context.recoveryRecords().length,0);
  assert.equal(await app.context.openRecoveredWriting(key,{status:true}),undefined);
  assert.equal(server.statusRequests.length,1);
});

test('durable unknown and expired status suppress repeat while retaining the original WIP key',async()=>{
  const server=fixtureServer(),app=harness(server);
  app.context.setTask(37);await app.input(original);
  server.evaluationError={code:'WRITING_EVALUATION_SETTLEMENT_UNKNOWN',status:409,writingRecoveryMode:'status-only'};
  await app.context.checkWriting();
  assert.equal(app.node('rv_primary_action').textContent,'Проверить статус');
  assert.equal(app.node('rv_edit_action').textContent,'К письму');
  server.statusError={...server.evaluationError,writingRecoveryMode:'expired',writingEvaluationState:'pending'};
  await app.node('rv_primary_action').fire('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(app.node('rv_error_title').textContent,'Срок восстановления результата истёк');
  assert.equal(app.node('rv_primary_action').textContent,'Вернуться к работе');
  assert.equal(server.requests.length,1);
  assert.deepEqual(server.statusRequests.map(item=>item.key),[server.requests[0].key]);
  assert.equal(JSON.parse(app.storage.get('easyboost.writing-evaluation.v1:learner:0')).records[0].key,server.requests[0].key);
});

test('legacy selected draft resumes until the learner explicitly changes topic',async()=>{
  const authority={username:'learner',generation:0},draftKey='d37_12345678',taskId='builtin:writing_37:first';
  const storage=new Map(),tabStorage=new Map(),server=fixtureServer();
  const local={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const initial=writingRecovery.readWritingRecovery(local,authority);
  writingRecovery.writeWritingRecovery(local,authority,{...initial,
    selectedDraft:{mode:'standalone',draftKey,taskType:'writing_37',taskId},
  },initial.revision);
  const app=harness(server,{storage,tabStorage,state:{drafts:{[draftKey]:'Saved release version'}}});
  assert.equal(app.node('w_editor').dataset.draftKey,draftKey);
  assert.equal(app.node('w_editor').value,'Saved release version');
  assert.equal(app.context.wrNext(),true);
  const next=harness(server,{storage,tabStorage,state:app.state});
  assert.equal(next.node('w_editor').dataset.draftKey,'d37_1');
  assert.equal(next.state.drafts[draftKey],'Saved release version');
  assert.equal(server.requests.length,0);
});

test('opening an older release status does not replace the newer revision link for the same draft',async()=>{
  const server=fixtureServer(),authority={username:'learner',generation:0},key=crypto.randomUUID();
  const taskId='builtin:writing_37:first',payload={taskType:'writing_37',taskId,answer:original};
  await server.evaluate(payload,key,{'X-EasyBoost-Expected-Owner':authority.username});
  const app=harness(server);app.context.setTask(37);await app.input(revised);
  assert.equal(await app.context.checkWriting(),true);
  assert.equal(writingRevisionReference(app.state,'d37_0',taskId).attemptId,2);
  await app.node('rv_primary_action').fire('click');
  const initial=writingRecovery.readWritingRecovery(app.context.localStorage,authority);
  writingRecovery.writeWritingRecovery(app.context.localStorage,authority,writingRecovery.parkWritingRecovery(initial,{
    record:{key,adaptiveContext:null},payload,draftKey:'d37_0',draft:revised,
  }),initial.revision);
  assert.equal(await app.context.openRecoveredWriting(key,{status:true}),true);
  assert.equal(app.node('rv_original_text').textContent,original);
  assert.equal(writingRevisionReference(app.state,'d37_0',taskId).attemptId,2);
  assert.equal(app.state.drafts.d37_0,revised);
  assert.deepEqual(server.statusRequests.map(item=>item.key),[key]);
  assert.equal(server.requests.length,2);
});
test('an expired legacy-only receipt stays status-only for its original owner, draft and submitted revision', async () => {
  const server = fixtureServer(), storage = new Map(), tabStorage = new Map();
  const authority = {username:'learner',generation:0}, key = crypto.randomUUID();
  const draftKey = 'd37_12345678', taskId = 'builtin:writing_37:first';
  const v1 = {version:1,owner:authority.username,ownerGeneration:authority.generation,revision:1,
    records:[{id:key,key,payload:{taskType:'writing_37',taskId,answer:original},draftKey,
      draft:revised,adaptiveContext:null,parkedAt:Date.now()}],detachedContext:null,selectedDraft:null};
  storage.set(writingRecovery.writingRecoveryKey(authority),JSON.stringify(v1));
  let app = harness(server,{storage,tabStorage,state:{writingTaskType:37,drafts:{d37_0:original,[draftKey]:original}}});
  app.context.openRecoveredWriting(key);
  assert.equal(app.node('w_editor').dataset.draftKey,draftKey);
  assert.equal(app.node('w_editor').value,original);
  server.statusError={code:'WRITING_RESULT_RECOVERY_EXPIRED',status:502,writingEvaluationState:'failed'};

  await app.context.openRecoveredWriting(key,{status:true});
  assert.equal(app.node('rv_expired_original_text').textContent,original);
  await app.node('rv_primary_action').fire('click');
  await app.context.checkWriting();
  assert.equal(app.node('rv_primary_action').textContent,'Вернуться к работе');
  await app.node('rv_primary_action').fire('click');

  app = harness(server,{storage,tabStorage,state:app.state});
  assert.equal(app.node('w_editor').dataset.draftKey,draftKey);
  await app.context.checkWriting();
  assert.deepEqual(server.statusRequests.map(request=>request.key),[key,key,key]);
  assert.equal(server.requests.length,0);
  assert.equal(app.state.drafts.d37_0,original);
  assert.equal(storage.has('easyboost.writing-evaluation.v1:learner:0'),false,'no extra slot needed');

  await app.node('rv_primary_action').fire('click');
  await app.input(revised);
  await app.context.checkWriting();
  assert.equal(server.requests.length,1,'the edited parked draft text is a new revision, not the submitted answer');
  assert.notEqual(server.requests[0].key,key);
  assert.equal(server.requests[0].payload.answer,revised);

  const otherDraft = harness(server,{storage, state:{writingTaskType:37,drafts:{d37_0:original}}});
  assert.equal(otherDraft.node('w_editor').dataset.draftKey,'d37_0');
  await otherDraft.context.checkWriting();
  assert.equal(server.requests.length,2,'another draft with identical text does not resolve to the parked key');

  const otherOwner = harness(server,{owner:'other',storage,tabStorage,state:{writingTaskType:37,drafts:{[draftKey]:original}}});
  otherOwner.context.openRecoveredWriting(key);
  assert.equal(otherOwner.context.recoveryRecords().length,0);
  assert.equal(server.statusRequests.length,3);
});
