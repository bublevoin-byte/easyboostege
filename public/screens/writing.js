/*
 * Production Writing route (tasks 37/38 and server-authoritative AI review).
 * The screen is lazy-loaded; the task bank itself is loaded by the shell for offline drafting.
 */
import { readWritingComparison, toggleWritingComparison, writingComparisonRows } from '../writing-comparison.js';
import {cur,registerRouteHook,tab} from '../router.js';
import {
  S,SRV,TOKEN,W37,W38,apiGet,apiIsAuthorityFailure,apiMessage,apiPost,apiPostIdempotent,
  apiResponseOwner,currentOwnerBinding,invalidateLearningAuthority,registerAuthorityReset,
  ringOff,save,setTxt,toast,trWord,ui,writingModule,
} from '../app.js';
import {adaptiveRuntimeSnapshot,completeAdaptiveServerAttempt,openAdaptivePlan} from '../adaptive-session-runtime.js';
import {sanitizeEgeWritingText} from '../../shared/ege-writing-text-sanitizer.js';
import '../modules/writing.js';
import {voiceTutorButton} from '../voice-tutor-loader.js';
import {attachEnglishTextHelp,englishTextHelpMarkup} from '../english-text-help.js';
import {illustrationMarkup,setIllustration} from '../aisy-illustrations.js';
import {prioritizedWritingFeedback,rememberWritingRevision,validWritingAttemptDetail,writingRevisionReference,writingRevisionState} from '../writing-workflow.js';

import { createWritingStatusWatch } from '../writing-status-watch.js';
import { captureWritingContext, parkWritingRecovery, readWritingRecovery, readWritingTabSelection,
  writeWritingRecovery, writeWritingTabSelection, writingCompletionContextMatches,
  writingRecoveryKey, writingRecoverySelection } from '../writing-recovery.js';
import { mountWritingPreparation, PREPARATION_TASK_ID } from '../writing-preparation.js';
import { mountWritingPractice } from '../writing-practice.js';
import { mountWritingSelfCheck } from '../writing-selfcheck.js';

let WRITING_STATUS_WATCH=null;
let ACTIVE_RECOVERY_DRAFT=null;
let WRITING_PLAN_BINDING=null;
let WRITING_AIDS=[];
let PARKING_WRITING=false;
const WRITING_SCREENS=new Set(['scr8','scr12','scr13']);
const MAX_WRITING_DUPLICATE_DRAIN=8;
const MAX_WRITING_EVALUATION_RECORDS=4;
// ai/operations.js permits up to 60s per attempt. The production provider client
// has two providers and one format repair; its queue wait is inside each timeout.
// Reserve another 30s for durable settlement and delivery, then use UUID recovery.
const WRITING_EVALUATION_CLIENT_TIMEOUT_MS=3*60_000+30_000;
const WRITING_EVALUATION_STATUS_TIMEOUT_MS=15_000;
const WRITING_EVALUATION_LONG_WAIT_MS=45_000;
const WRITING_EVALUATION_STORAGE='easyboost.writing-evaluation.v1';
const WRITING_UUID_V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const WRITE={
  37:{label:'ЗАДАНИЕ 37 · ПИСЬМО ДРУГУ'},
  38:{label:'ЗАДАНИЕ 38 · ПРОЕКТ С ДАННЫМИ'},
};
const GUIDE={
  37:'<p><strong>1. Поздоровайся.</strong> На отдельной строке: <i>Dear Emily,</i></p>'
    +'<p><strong>2. Поблагодари за письмо.</strong> Например: <i>Thanks a lot for your email!</i></p>'
    +'<p><strong>3. Ответь на все 3 вопроса друга.</strong> На каждый — 1–2 предложения.</p>'
    +'<p><strong>4. Задай 3 вопроса</strong> о теме из задания.</p>'
    +'<p><strong>5. Заверши письмо.</strong> Объясни, почему заканчиваешь, попрощайся и подпишись на новой строке.</p>'
    +'<p><strong>Проверь:</strong> 100–140 слов, три своих вопроса, без адреса и даты.</p>',
  38:'<p><strong>1. Вступление.</strong> Обозначь тему проекта и источник данных.</p>'
    +'<p><strong>2. Данные.</strong> Опиши 2–3 показателя своими словами.</p>'
    +'<p><strong>3. Сравнение.</strong> Сопоставь 1–2 показателя и объясни различие.</p>'
    +'<p><strong>4. Проблема и решение.</strong> Назови одну проблему по теме и предложи решение.</p>'
    +'<p><strong>5. Вывод.</strong> Сформулируй личное мнение.</p>'
    +'<p><strong>Проверь:</strong> 200–250 слов и пять абзацев.</p>',
};

let curTask=38;
let W_SHEET=false;
let WRITING_BOUND=false;
let REVIEW_BOUND=false;
let REVIEW_ACTION='new';
let REVIEW_CONTEXT=null;
let RENDERED_TASK_IDENTITY=null;
let WRITING_VIEW_GENERATION=0;
let WRITING_AI_GENERATION=0;
let WR_GEN=null;
let WR_GEN_TIMER=null;
let WR_GEN_DUPLICATE_DRAIN=0;
let SUBMISSION=null;
let SUBMIT_PREFLIGHT=null;
let SUBMIT_RUN=0;
let DRAFT_ANNOUNCE_TIMER=null;
let AMBIGUOUS_REQUEST=null;
let STORAGE_FULL_REQUEST=null;
let RETIRE_PENDING=null;
let WRITING_CONFIRMATION=null;
let LAST_LIMIT_STATE={key:null,state:null};
let ARCHIVE_RETURN='scr8';
let REVISION_LOAD=null;
let WRITING_LEARNING=null;
let WRITING_LEARNING_GENERATION=0;
const REVIEW_CACHE=new Map();

function byId(id){return document.getElementById(id)}
function focusWritingRoute(id){
  const target=byId(id)?.querySelector('main[data-aisy-shell-focus]');
  if(target&&byId(id)?.classList.contains('on'))target.focus({preventScroll:true});
}
function evaluationAuthority(authority){
  const username=String(authority?.username||authority?.owner||'');
  const generation=Number(authority?.generation??authority?.ownerGeneration);
  return username&&Number.isSafeInteger(generation)?{username,generation}:null;
}
function evaluationStorageKey(authority){
  const normalized=evaluationAuthority(authority);
  return normalized?WRITING_EVALUATION_STORAGE+':'+encodeURIComponent(normalized.username)+':'+normalized.generation:'';
}
function evaluationRecords(authority){
  const storageKey=evaluationStorageKey(authority);if(!storageKey)return [];
  try{
    const parsed=JSON.parse(localStorage.getItem(storageKey)||'null');
    return Array.isArray(parsed?.records)?parsed.records.filter(function(record){
      return WRITING_UUID_V4.test(String(record?.key||''))&&record?.payload;
    }):[];
  }catch(_){return []}
}
function evaluationIdentity(payload){
  return{
    taskType:String(payload?.taskType||''),
    taskId:String(payload?.taskId||'').trim(),
    answer:sanitizeEgeWritingText(payload?.answer),
  };
}
function sameEvaluationRecord(record,payload){
  return writingModule.sameEvaluationPayload(record?.identity||evaluationIdentity(record?.payload),evaluationIdentity(payload));
}
function evaluationRecordReusable(record,startedAt){
  if(!record?.terminalAt)return true;
  if(record.terminal==='completed'||record.terminal==='expired')return true;
  return Number(record.terminalAt)>startedAt;
}
function writeEvaluationRecords(authority,records){
  const storageKey=evaluationStorageKey(authority);if(!storageKey)return false;
  if(records.length>MAX_WRITING_EVALUATION_RECORDS)return false;
  try{
    if(records.length)localStorage.setItem(storageKey,JSON.stringify({records}));else localStorage.removeItem(storageKey);
    return true;
  }catch(_){return false}
}
function retryStorageError(code){return Object.assign(new Error(code),{code,status:0})}
function withEvaluationLock(authority,operation){
  const storageKey=evaluationStorageKey(authority);
  if(!storageKey||!navigator.locks?.request)return Promise.resolve({error:retryStorageError('WRITING_RETRY_LOCK_UNAVAILABLE')});
  return navigator.locks.request(storageKey+':lock',{mode:'exclusive'},operation).catch(function(){
    return {error:retryStorageError('WRITING_RETRY_LOCK_UNAVAILABLE')};
  });
}
function evaluationRecordLocked(authority,payload,{replaceKey=null,statusOnlyKey=null,startedAt=Date.now(),draftKey=null,adaptiveContext=null}={}){
  let records=evaluationRecords(authority);
  if(statusOnlyKey){
    const existing=records.find(function(record){return record.key===statusOnlyKey&&sameEvaluationRecord(record,payload)});
    // Another tab may already have applied this result and removed its local receipt.
    // The captured owner/key/payload still permit GET, without creating a new receipt.
    return existing?{...existing,created:false}:{key:statusOnlyKey,payload,draftKey,adaptiveContext,created:false};
  }
  const beforePrune=records.length;
  records=records.filter(function(record){
    if(record.key===replaceKey)return true;
    return evaluationRecordReusable(record,startedAt);
  });
  const persistPrune=function(){return records.length===beforePrune||writeEvaluationRecords(authority,records)};
  if(replaceKey){
    const replaced=records.find(function(record){return record.key===replaceKey&&sameEvaluationRecord(record,payload)});
    if(!replaced||replaced.terminal)return {error:retryStorageError('WRITING_EVALUATION_REPEAT_ACK_INVALID')};
    const existingRepeat=[...records].reverse().find(function(record){
      return record.acknowledgeKey===replaceKey&&sameEvaluationRecord(record,payload)
        &&evaluationRecordReusable(record,startedAt);
    });
    if(existingRepeat){
      return persistPrune()?{...existingRepeat,created:false}:{error:retryStorageError('WRITING_RETRY_STORAGE_UNAVAILABLE')};
    }
    if(records.length>=MAX_WRITING_EVALUATION_RECORDS)return {error:retryStorageError('WRITING_RETRY_STORAGE_FULL')};
    const record={key:crypto.randomUUID().toLowerCase(),payload:{...payload},identity:evaluationIdentity(payload),createdAt:Date.now(),draftKey,adaptiveContext,acknowledgeKey:replaced.key};
    return writeEvaluationRecords(authority,records.concat([record]))?{...record,created:true}:{error:retryStorageError('WRITING_RETRY_STORAGE_UNAVAILABLE')};
  }
  const existing=[...records].reverse().find(function(record){
    return sameEvaluationRecord(record,payload)&&evaluationRecordReusable(record,startedAt);
  });
  if(existing)return persistPrune()?{...existing,created:false}:{error:retryStorageError('WRITING_RETRY_STORAGE_UNAVAILABLE')};
  // A previous client may have removed its evaluation receipt while the parked submission survived.
  const matches=recoveryRecords(authority).filter(record=>record.draftKey===draftKey
    &&WRITING_UUID_V4.test(String(record.key||''))
    &&writingModule.sameEvaluationPayload(evaluationIdentity(record.payload),evaluationIdentity(payload)));
  const selection=ACTIVE_RECOVERY_DRAFT;
  const selectedId=writingModule.sameOwner(selection?.authority,authority)?selection.recordId:null;
  const recovered=matches.find(record=>record.id===selectedId)||matches.at(-1);
  if(recovered)return{key:recovered.key,payload:recovered.payload,draftKey,
    adaptiveContext:recovered.adaptiveContext??null,recoveryRecord:recovered,created:false};
  if(records.length>=MAX_WRITING_EVALUATION_RECORDS)return {error:retryStorageError('WRITING_RETRY_STORAGE_FULL')};
  const record={key:crypto.randomUUID().toLowerCase(),payload:{...payload},identity:evaluationIdentity(payload),createdAt:Date.now(),draftKey,adaptiveContext};
  return writeEvaluationRecords(authority,records.concat([record]))?{...record,created:true}:{error:retryStorageError('WRITING_RETRY_STORAGE_UNAVAILABLE')};
}
function evaluationClaimReachedServer(error){
  return ['AI_UNAVAILABLE','AI_NOT_CONFIGURED','AI_RESPONSE_INVALID'].includes(String(error?.code||''));
}
function markEvaluationTerminalLocked(authority,payload,pending,terminal,error){
  const records=evaluationRecords(authority);const record=records.find(function(item){return item.key===pending.key&&sameEvaluationRecord(item,payload)});
  if(!record)return false;
  const terminalAt=Number(record.terminalAt)||Date.now();
  if(!record.terminal||(terminal==='expired'&&record.terminal==='failed')){
    record.terminal=terminal;record.terminalAt=terminalAt;
  }
  const retirePredecessor=Boolean(pending.acknowledgeKey&&(terminal==='completed'||evaluationClaimReachedServer(error)));
  if(retirePredecessor){
    const predecessor=records.find(function(item){return item.key===pending.acknowledgeKey&&sameEvaluationRecord(item,payload)});
    if(predecessor&&!predecessor.terminal){predecessor.terminal='retired';predecessor.terminalAt=terminalAt}
  }
  return writeEvaluationRecords(authority,records);
}
function runEvaluationTransaction(authority,payload,{replaceKey=null,statusOnlyKey=null,startedAt=Date.now(),draftKey=null,adaptiveContext=null,canStart=null,canCommit=null}={},operation){
  return withEvaluationLock(authority,async function(){
    if(canStart&&canStart()!==true)return{cancelled:true};
    const pending=evaluationRecordLocked(authority,payload,{replaceKey,statusOnlyKey,startedAt,draftKey,adaptiveContext});
    if(pending.error)return pending;
    let response=null,error=null;
    try{response=await operation(pending)}catch(caught){error=caught}
    if(response&&(!canCommit||canCommit()===true))markEvaluationTerminalLocked(authority,payload,pending,'completed',null);
    else if(error&&writingModule.evaluationRecoveryExpired(error))markEvaluationTerminalLocked(authority,payload,pending,'expired',error);
    else if(error&&error.preserveEvaluation!==true&&!writingModule.evaluationMayBeInFlight(error))markEvaluationTerminalLocked(authority,payload,pending,'failed',error);
    return{pending,response,error};
  });
}
async function retireOldestEvaluation(request){
  const allowed=new Set(['scr12']);
  if(!requestCurrent(request,allowed))return{cancelled:true};
  const result=await withEvaluationLock(request.authority,function(){
    if(!requestCurrent(request,allowed))return{cancelled:true};
    const records=evaluationRecords(request.authority);
    const oldest=[...records].sort(function(left,right){return Number(left.createdAt||0)-Number(right.createdAt||0)})[0];
    if(!oldest)return{retired:false};
    const remaining=records.filter(function(record){return record.key!==oldest.key});
    if(!requestCurrent(request,allowed))return{cancelled:true};
    return writeEvaluationRecords(request.authority,remaining)?{retired:true,key:oldest.key}:{error:retryStorageError('WRITING_RETRY_STORAGE_UNAVAILABLE')};
  });
  return requestCurrent(request,allowed)?result:{cancelled:true};
}
function markEvaluationApplied(authority,payload,key){
  return withEvaluationLock(authority,function(){
    const records=evaluationRecords(authority);const record=records.find(function(item){return item.key===key&&sameEvaluationRecord(item,payload)});
    if(!record||record.terminal!=='completed')return false;
    /* The server fingerprint coalesces a later identical request even under a new key. Once the
       authoritative result and progress are locally applied, retain no extra copy of the essay. */
    return writeEvaluationRecords(authority,records.filter(function(item){return item.key!==key}));
  });
}
function wrPool(task){const ai=(S&&S.writeAi&&S.writeAi['t'+task])||[];return writingModule.pool(task===37?W37:W38,ai)}
function wrCur(task=curTask,state=S){
  const ai=(state&&state.writeAi&&state.writeAi['t'+task])||[];
  return writingModule.current(writingModule.pool(task===37?W37:W38,ai),task===37?(state?.wIdx37||0):(state?.wIdx38||0));
}
function wrKey(task=curTask,state=S){
  const selected=ACTIVE_RECOVERY_DRAFT;
  if(S&&state===S&&selected?.taskType==='writing_'+task&&selected.taskId===wrCur(task,state)?.id
    &&writingModule.sameOwner(selected.authority,currentOwnerBinding()))return selected.draftKey;
  return writingModule.draftKey(task,task===37?(state?.wIdx37||0):(state?.wIdx38||0));
}
function writingRouteCurrent(allowed=WRITING_SCREENS){return allowed.has(cur())}
function requestCurrent(request,allowed=WRITING_SCREENS){
  return Boolean(request&&S===request.state&&writingRouteCurrent(allowed)
    &&writingModule.requestIsCurrent(request.authority,request.view,currentOwnerBinding(),WRITING_VIEW_GENERATION));
}
function captureRequest(){const authority=currentOwnerBinding();return authority&&S?{authority,state:S,view:WRITING_VIEW_GENERATION}:null}
function capturedAuthorityCurrent(request){return Boolean(request&&S===request.state&&writingModule.sameOwner(request.authority,currentOwnerBinding()))}
async function invalidateCapturedAuthority(request){
  if(!capturedAuthorityCurrent(request))return false;
  return invalidateLearningAuthority({owner:request.authority.username,ownerGeneration:request.authority.generation});
}
function currentWritingPlan(){
  const runtime=adaptiveRuntimeSnapshot(),active=runtime.active,owner=currentOwnerBinding();
  return active?.module==='writing'&&owner?.username===runtime.owner&&owner?.generation===runtime.ownerGeneration?runtime:null;
}
function adaptiveWritingLock(){
  const binding=WRITING_PLAN_BINDING,active=binding&&currentWritingPlan()?.active;
  return active&&binding.sessionId===active.sessionId&&binding.blockId===active.blockId
    &&binding.expectedRevision===active.expectedRevision?active:null;
}

function recoveryRecords(authority=currentOwnerBinding()){
  if(!authority)return [];
  try{
    return readWritingRecovery(localStorage,authority).records.filter(record=>
      ['writing_37','writing_38'].includes(record.payload.taskType)
      &&new RegExp('^d'+record.payload.taskType.slice(-2)+'_\\d+$','u').test(record.draftKey)
      &&record.payload.taskId.length<=240&&record.payload.answer.length<=20_000&&record.draft.length<=20_000);
  }catch(_){return []}
}
function selectedRecoveryDraft(authority){
  let selected=readWritingTabSelection(sessionStorage,authority);
  if(selected===undefined){
    try{selected=readWritingRecovery(localStorage,authority).selectedDraft}catch(_){return null}
  }
  if(selected?.mode==='parked'){
    return recoveryRecords(authority).find(record=>record.id===selected.recordId&&record.draftKey===selected.draftKey
      &&record.payload.taskId===selected.taskId&&record.payload.taskType===selected.taskType)||null;
  }
  if(selected?.mode==='standalone'&&['writing_37','writing_38'].includes(selected.taskType)
    &&new RegExp('^d'+selected.taskType.slice(-2)+'_\\d+$','u').test(selected.draftKey)
    &&typeof selected.taskId==='string'&&typeof S?.drafts?.[selected.draftKey]==='string'){
    return {draftKey:selected.draftKey,draft:S.drafts[selected.draftKey],
      payload:{taskType:selected.taskType,taskId:selected.taskId}};
  }
  return null;
}
function selectRecoveredDraft(record,authority){
  if(!record)return false;
  const task=Number(record.payload.taskType.slice(-2)),index=wrPool(task).findIndex(item=>item.id===record.payload.taskId);
  if(index<0||!writingModule.sameOwner(authority,currentOwnerBinding()))return false;
  ACTIVE_RECOVERY_DRAFT={authority,recordId:record.id,draftKey:record.draftKey,taskType:record.payload.taskType,taskId:record.payload.taskId};
  S.drafts=S.drafts||{};
  if(typeof S.drafts[record.draftKey]!=='string')S.drafts[record.draftKey]=record.draft;
  if(task===37)S.wIdx37=index;else S.wIdx38=index;
  return task;
}
function recoveryAction(label,run){
  const button=document.createElement('button');
  button.type='button';button.className='writing-text-action';button.textContent=label;
  button.addEventListener('click',run);
  return button;
}
function openRecoveredWriting(id,{status=false}={}){
  const request=captureRequest();
  if(!requestCurrent(request,new Set(['scr8'])))return;
  const record=recoveryRecords(request.authority).find(item=>item.id===id);
  if(!record)return;
  if(status){
    return checkWriting({statusOnlyKey:record.key,statusOnlyPayload:record.payload,recoveryRecord:record});
  }
  if(adaptiveWritingLock())return;
  const task=selectRecoveredDraft(record,request.authority);
  if(!task){
    toast('Эта тема сейчас недоступна. Сохранённый текст можно открыть в списке отложенных работ.');
    return;
  }
  try{writeWritingTabSelection(sessionStorage,request.authority,writingRecoverySelection(
    readWritingRecovery(localStorage,request.authority),record).selectedDraft)}catch(_){}
  setTask(task,{resumeEvaluation:false});
  byId('w_editor')?.focus();
}
function renderWritingRecovery(){
  const editor=byId('w_edglow');
  if(!editor||typeof document.createElement!=='function')return;
  const records=recoveryRecords();
  let host=byId('w_recovery');
  if(!records.length&&!host)return;
  if(!host){
    host=document.createElement('section');host.id='w_recovery';host.className='writing-card';
    host.setAttribute('aria-label','Отложенные письма');editor.before(host);
  }
  host.replaceChildren();host.hidden=!records.length;
  if(!records.length)return;
  const title=document.createElement('p');title.className='writing-section-label';title.textContent='Отложенные письма';
  host.append(title);
  for(const record of records){
    const row=document.createElement('div'),copy=document.createElement('p');
    const task=Number(record.payload.taskType.slice(-2)),topic=wrPool(task).find(item=>item.id===record.payload.taskId);
    copy.textContent=(topic?.topic||topic?.from||WRITE[task].label)+' · сохранено на устройстве';
    const original=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('pre');
    original.className='writing-original';summary.textContent=record.key?'Отправленный текст':'Сохранённый текст';
    body.textContent=record.key?record.payload.answer:record.draft;original.append(summary,body);
    row.append(copy);
    if(!adaptiveWritingLock())row.append(recoveryAction('Открыть письмо',()=>openRecoveredWriting(record.id)));
    if(WRITING_UUID_V4.test(String(record.key||''))){
      const status=recoveryAction('Проверить статус',()=>openRecoveredWriting(record.id,{status:true}));
      status.dataset.writingRecoveryStatus='true';row.append(status);
    }
    row.append(original);host.append(row);
  }
}
async function parkPendingWriting(){
  const saved=AMBIGUOUS_REQUEST,request=captureRequest(),draftKey=wrKey(),draft=byId('w_editor')?.value||'';
  if(PARKING_WRITING||!saved||!requestCurrent(request,new Set(['scr12']))||adaptiveWritingLock()
    ||!writingModule.sameOwner(saved.authority,request.authority)||saved.payload.taskId!==wrCur()?.id)return false;
  const key=writingRecoveryKey(request.authority),sync=window.EasyBoostSync;
  if(!key||typeof sync?.withOwnerIncarnationLock!=='function'||!navigator.locks?.request)return false;
  PARKING_WRITING=true;
  try{
    const current=()=>requestCurrent(request,new Set(['scr12']))&&AMBIGUOUS_REQUEST===saved;
    const parked=await sync.withOwnerIncarnationLock({owner:request.authority.username,ownerGeneration:request.authority.generation},()=>
      navigator.locks.request(key+':lock',{mode:'exclusive'},()=>{
        if(!current())return false;
        const before=readWritingRecovery(localStorage,request.authority);
        const next=parkWritingRecovery(before,{record:{key:saved.key,adaptiveContext:saved.adaptiveContext},
          payload:saved.payload,draftKey,draft,nextDraft:null});
        writeWritingRecovery(localStorage,request.authority,next,before.revision);
        return true;
      }));
    if(!parked||!current())return false;
    ACTIVE_RECOVERY_DRAFT=null;
    writeWritingTabSelection(sessionStorage,request.authority,null);
    tab('scr8',function(){wrNext()});
    return true;
  }catch(_){
    if(requestCurrent(request,new Set(['scr12'])))toast('Не удалось отложить работу. Черновик остаётся доступным.');
    return false;
  }finally{PARKING_WRITING=false}
}
function clearWritingAids(){
  for(const aid of WRITING_AIDS){aid.instance?.dispose();aid.host.remove()}
  WRITING_AIDS=[];
}
function mountWritingAids(topic,lock){
  clearWritingAids();
  if(curTask!==37||lock||!topic||typeof document.createElement!=='function')return;
  const request=captureRequest(),draftKey=wrKey(),editor=byId('w_editor'),card=byId('w_edglow'),taskCard=byId('writing_task_card');
  if(!request||!editor||!card||!taskCard)return;
  const isCurrent=()=>requestCurrent(request,new Set(['scr8']))&&curTask===37&&!adaptiveWritingLock()
    &&wrCur()?.id===topic.id&&wrKey()===draftKey;
  function add(parent,id,label,mount){
    const host=document.createElement('section');host.id=id;host.setAttribute('aria-label',label);parent.append(host);
    const instance=mount(host,()=>host.isConnected&&isCurrent());
    WRITING_AIDS.push({host,instance});
    return instance;
  }
  const authority=request.authority;
  add(taskCard,'writing_preparation_host','Подготовка к письму',(host,isMounted)=>{
    if(topic.id!==PREPARATION_TASK_ID){
      host.append(recoveryAction('Разобрать письмо Emily по шагам',()=>{
        if(isMounted())launchWritingTask(37,PREPARATION_TASK_ID);
      }));
      return null;
    }
    return mountWritingPreparation({host,authority,isCurrent:isMounted,onWrite(){
      if(isMounted()){editor.focus();card.scrollIntoView({block:'start',behavior:'auto'})}
    }});
  });
  const practice=add(card,'writing_practice_host','Тренировка письма',(host,isMounted)=>
    mountWritingPractice({host,editor,authority,isCurrent:isMounted}));
  add(card,'writing_selfcheck_host','Самопроверка письма',(host,isMounted)=>
    mountWritingSelfCheck({host,editor,authority,isCurrent:isMounted,getTask:()=>wrCur(),onPractice(goalId){
      if(isMounted())void practice?.openGoal(goalId);
    }}));
}

function html(value){return ui.escapeHtml(value==null?'':String(value))}
function writingArt(scene,className){
  return typeof illustrationMarkup==='function'?illustrationMarkup(scene,{size:'small',className}):'';
}
function writingStateArt(id,scene){
  const target=byId(id);if(!target)return;target.hidden=!scene;
  if(scene&&typeof setIllustration==='function')setIllustration(target,scene,{size:'small'});
}
function rememberReview(detail){
  REVIEW_CACHE.delete(detail.attemptId);REVIEW_CACHE.set(detail.attemptId,detail);
  if(REVIEW_CACHE.size>6)REVIEW_CACHE.delete(REVIEW_CACHE.keys().next().value);
}
function currentRevision(){return writingRevisionReference(S,wrKey(),wrCur()?.id)}
function draftReviewState(){const reference=currentRevision();return writingRevisionState(reference,reference&&REVIEW_CACHE.get(reference.attemptId),byId('w_editor')?.value)}
function renderRevision(){
  const host=byId('w_revision_panel');if(!host)return;
  const reference=currentRevision();host.hidden=!reference;
  if(!reference){host.replaceChildren();return}
  const revision=draftReviewState();
  const optional=revision.firstFeedback?.kind==='warn';
  const work=curTask===37?'письмо':'текст';
  const reviewedTitle=revision.firstFeedback?(optional?'Можно улучшить '+work:'Исправь '+work+' своими словами'):'Эта версия уже проверена';
  const reviewedCopy=revision.firstFeedback?(optional?'Это необязательное пожелание: балл за него не снижен. Исходное письмо и его разбор останутся в твоих работах.':'Начни с одного замечания. Исходное письмо и его разбор останутся в твоих работах.')
    :'В этом разборе нет замечаний. Можно открыть результат. Если изменишь текст, новую версию нужно проверить отдельно.';
  const title=revision.phase==='unreviewed'?'Новая версия · ещё не проверена'
    :revision.phase==='reviewed'?reviewedTitle:'Продолжение работы над письмом';
  const copy=revision.phase==='unreviewed'?'Ты изменил черновик. Балл и разбор относятся к предыдущей проверенной версии.'
    :revision.phase==='reviewed'?reviewedCopy
      :'Черновик открыт. Сохранённый разбор можно посмотреть при подключении к сети; эта версия не получает нового балла без проверки.';
  host.innerHTML='<div class="aisy-learning-feedback-head">'+writingArt('writing','aisy-learning-feedback-art aisy-learning-revision-art')+'<p class="writing-section-label">'+html(title)+'</p></div><p>'+html(copy)+'</p>'
    +(revision.firstFeedback?'<blockquote>'+html(revision.firstFeedback.wrong||revision.firstFeedback.title)+'</blockquote><p>'+html(revision.firstFeedback.note)+'</p>':'')
    +'<button type="button" class="writing-text-action" id="w_open_original">Открыть исходный разбор</button>';
  byId('w_open_original')?.addEventListener('click',function(){openWritingAttempt(reference.attemptId)});
}
async function loadRevision(){
  const reference=currentRevision();if(!reference||REVIEW_CACHE.has(reference.attemptId))return;
  const request=captureRequest();if(!request)return;
  if(REVISION_LOAD?.reference.attemptId===reference.attemptId&&requestCurrent(REVISION_LOAD.request,new Set(['scr8'])))return;
  const load={request,reference};REVISION_LOAD=load;
  try{
    const detail=await apiGet('/api/v1/ai/writing-attempts/'+reference.attemptId,{headers:{'X-EasyBoost-Expected-Owner':request.authority.username}});
    if(!requestCurrent(request,new Set(['scr8']))||currentRevision()?.attemptId!==reference.attemptId)return;
    if(apiResponseOwner(detail)!==request.authority.username){await invalidateCapturedAuthority(request);return}
    if(!validWritingAttemptDetail(detail,reference.attemptId,writingModule,ui.AI_DISCLAIMER)||detail.taskId!==reference.taskId)return;
    rememberReview(detail);renderRevision();setSubmitting(Boolean(SUBMISSION||SUBMIT_PREFLIGHT));
  }catch(error){if(requestCurrent(request,new Set(['scr8']))&&apiIsAuthorityFailure(error))await invalidateCapturedAuthority(request)}
  finally{if(REVISION_LOAD===load)REVISION_LOAD=null}
}
function originalAssignmentText(detail){
  const assignment=detail?.assignment;
  if(typeof assignment==='string')return assignment.length<=4000?assignment:'';
  if(!assignment||typeof assignment!=='object'||Array.isArray(assignment))return '';
  const bounded=function(value,maximum){return typeof value==='string'&&value.trim().length>0&&value.length<=maximum};
  if(detail.taskType==='writing_37'&&bounded(assignment.from,40)&&bounded(assignment.stimulus,1500)&&bounded(assignment.questionsTopic,120)){
    return 'From: '+assignment.from+'\n\n'+assignment.stimulus+'\n\nНапиши ответ: 100–140 слов. Ответь на 3 вопроса друга и задай 3 вопроса о теме: '+assignment.questionsTopic+'.';
  }
  if(detail.taskType==='writing_38'&&bounded(assignment.topic,300)&&Array.isArray(assignment.rows)&&assignment.rows.length>=3&&assignment.rows.length<=8
    &&(assignment.surveyQuestion==null||bounded(assignment.surveyQuestion,500))
    &&(!Object.hasOwn(assignment,'plan')||writingModule.normalizePlan(assignment.plan))
    &&assignment.rows.every(function(row){return bounded(row?.label,160)&&Number.isInteger(row.percent)&&row.percent>=0&&row.percent<=100})){
    return 'Тема проекта: '+assignment.topic+(assignment.surveyQuestion?'\n\nВопрос опроса: '+assignment.surveyQuestion:'')+'\n\n'+assignment.rows.map(function(row){return row.label+' — '+row.percent+'%'}).join('\n')+(assignment.plan?'\n\nПлан задания:\n'+assignment.plan.map(function(point,index){return (index+1)+'. '+point}).join('\n'):'')+'\n\nНапиши комментарий к данным и вырази своё мнение: 200–250 слов.';
  }
  return '';
}
function showOriginal(detail){
  const original=byId('rv_original');if(original){original.hidden=!detail;original.open=false}
  setTxt('rv_original_text',detail?.answer||'');
  setTxt('rv_original_notice',detail?'Проверенная версия. Изменения в черновике не меняют этот текст и его балл.':'');
  const assignment=byId('rv_assignment'),condition=originalAssignmentText(detail);
  if(assignment){assignment.hidden=!condition;assignment.open=false}
  setTxt('rv_assignment_text',condition);
}
function showExpiredOriginal(answer=''){
  const original=byId('rv_expired_original');
  if(original){original.hidden=!answer;original.open=Boolean(answer)}
  setTxt('rv_expired_original_text',answer);
}
async function openWritingAttempt(attemptId){
  if(!Number.isSafeInteger(attemptId)||attemptId<1)return false;
  const authority=currentOwnerBinding();if(!authority||!S)return false;
  const previous=cur();if(previous!=='scr12')ARCHIVE_RETURN=previous;
  bindReviewControls();
  tab('scr12',function(){
    byId('rv_result').hidden=true;byId('rv_error_state').hidden=true;showOriginal(null);
    const savedNotice=byId('rv_saved_notice');if(savedNotice)savedNotice.hidden=true;
    const notice=byId('rv_archive_notice');if(notice){notice.hidden=false;notice.textContent='Открываем сохранённую работу…'}
    writingStateArt('rv_archive_illustration','thinking');
    byId('rv_edit_action').hidden=true;setButtonLabel(byId('rv_primary_action'),'Вернуться к текущей работе');
    byId('rv_primary_action').disabled=false;byId('rv_primary_action').removeAttribute('aria-busy');REVIEW_ACTION='archive';setTxt('rv_status','Загружаем сохранённый разбор');focusWritingRoute('scr12');
  });
  const request=captureRequest();
  try{
    const detail=await apiGet('/api/v1/ai/writing-attempts/'+attemptId,{headers:{'X-EasyBoost-Expected-Owner':authority.username}});
    if(!requestCurrent(request,new Set(['scr12'])))return false;
    if(apiResponseOwner(detail)!==authority.username){await invalidateCapturedAuthority(request);return false}
    if(!validWritingAttemptDetail(detail,attemptId,writingModule,ui.AI_DISCLAIMER))throw invalidReviewError();
    rememberReview(detail);
    renderReview(detail.evaluation.review,detail.evaluation.evaluationScope,detail.evaluation.voiceTutor,{detail,archive:true});
    focusWritingRoute('scr12');return true;
  }catch(error){
    if(!requestCurrent(request,new Set(['scr12'])))return false;
    if(apiIsAuthorityFailure(error)){await invalidateCapturedAuthority(request);return false}
    const notice=byId('rv_archive_notice');if(notice){notice.hidden=false;notice.textContent='Не удалось открыть сохранённую работу. '+(error?.code==='NETWORK_ERROR'?'Проверь подключение и попробуй снова.':'Вернись к своим работам и повтори открытие. Ваш текущий черновик сохранён.')}
    writingStateArt('rv_archive_illustration','recovery');
    setTxt('rv_status','Сохранённая работа сейчас недоступна');return false;
  }
}
function setButtonLabel(button,label){
  if(!button)return;
  button.textContent=label;button.setAttribute('aria-label',label);
}
function setWaitingPhase(dispatched,longWait=false,readingStatus=false){
  writingStateArt('w_waiting_illustration','thinking');
  const route=byId('scr13')?.querySelector('.writing-route');
  if(route)route.dataset.phase=longWait?'long-pending':dispatched?'dispatched':'preflight';
  const busyNodes=[route,byId('w_waiting_content')].filter(Boolean);
  busyNodes.forEach(function(node){node.setAttribute('aria-busy','true')});
  setTxt('writing_waiting_summary',readingStatus?'Восстанавливаем сохранённую проверку':dispatched?'Ответ отправлен один раз и остаётся в черновике':'Готовим отправку ответа');
  setTxt('writing_waiting_title',readingStatus?'Проверяем статус письма':longWait?'Проверка продолжается':dispatched?'ИИ проверяет письменный ответ':'Готовим проверку');
  setTxt('writing_waiting_copy',readingStatus
    ?'Получаем результат предыдущей отправки. Новая проверка не запускается; письмо остаётся в черновике.'
    :longWait
    ?'Проверка занимает дольше обычного. Ждём ответ сервера; повторно отправлять работу не нужно. Текст сохранён в черновике.'
    :dispatched
    ?'Сервер сверяет работу с критериями задания. Результат появится, когда проверка действительно завершится.'
    :'Проверяем безопасный повтор и возможность отправки. Ответ ещё не передан на проверку.');
  setButtonLabel(byId('w_waiting_primary'),readingStatus?'Проверяем статус…':dispatched?'Проверяем…':'Готовим…');
  if(dispatched)busyNodes.forEach(function(node){node.setAttribute('aria-busy','false')});
}
function setRetirementPending(pending){
  const button=byId('rv_primary_action');if(!button)return;
  button.disabled=Boolean(pending);
  if(pending)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
  if(REVIEW_ACTION==='retire')setButtonLabel(button,pending?'Освобождаем…':'Освободить место');
}
function confirmationFocusable(dialog){
  return Array.from(dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])'))
    .filter(function(node){return node.getClientRects().length>0});
}
function settleWritingConfirmation(accepted){
  const current=WRITING_CONFIRMATION;if(!current)return false;
  WRITING_CONFIRMATION=null;
  if(current.dialog.open)current.dialog.close();
  current.resolve(Boolean(accepted));
  queueMicrotask(function(){
    if(current.returnFocus?.isConnected&&current.returnFocus.getClientRects().length)current.returnFocus.focus({preventScroll:true});
  });
  return true;
}
function bindWritingConfirmation(){
  const dialog=byId('writing_confirm_dialog');if(!dialog||dialog.dataset.bound==='true')return dialog;
  dialog.dataset.bound='true';
  byId('writing_confirm_cancel')?.addEventListener('click',function(){settleWritingConfirmation(false)});
  byId('writing_confirm_accept')?.addEventListener('click',function(){settleWritingConfirmation(true)});
  dialog.addEventListener('cancel',function(event){event.preventDefault();settleWritingConfirmation(false)});
  dialog.addEventListener('keydown',function(event){
    if(event.key==='Escape'){event.preventDefault();settleWritingConfirmation(false);return}
    if(event.key==='Tab'){
      const focusable=confirmationFocusable(dialog);if(!focusable.length){event.preventDefault();dialog.focus();return}
      const first=focusable[0],last=focusable[focusable.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    }
  });
  return dialog;
}
function openWritingConfirmation({title,copy,confirmLabel}){
  const dialog=bindWritingConfirmation();if(!dialog||WRITING_CONFIRMATION)return Promise.resolve(false);
  setTxt('writing_confirm_title',title);setTxt('writing_confirm_copy',copy);setButtonLabel(byId('writing_confirm_accept'),confirmLabel);
  const returnFocus=document.activeElement;
  return new Promise(function(resolve){
    WRITING_CONFIRMATION={dialog,resolve,returnFocus};dialog.showModal();byId('writing_confirm_cancel')?.focus({preventScroll:true});
  });
}
function setSubmitting(value){
  const button=byId('writing_primary_action');
  if(!button)return;
  button.disabled=Boolean(value)||!wrCur();
  if(value)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy');
  setButtonLabel(button,value?'Проверяем…':draftReviewState().phase==='unreviewed'?'Проверить новую версию':'Проверить с ИИ');
}
function announceDraft(copy,state='saved',draftKey=byId('w_editor')?.dataset.draftKey){
  clearTimeout(DRAFT_ANNOUNCE_TIMER);
  DRAFT_ANNOUNCE_TIMER=setTimeout(function(){
    const editor=byId('w_editor'),status=byId('w_draft_status');
    if(!status||editor?.dataset.draftKey!==draftKey)return;
    status.textContent=copy;status.dataset.state=state;
  },450);
}
function countWords(){
  const editor=byId('w_editor');
  const counter=byId('w_count');
  if(!editor||!counter)return 0;
  const st=writingModule.wordCountStatus(editor.value,curTask);
  counter.textContent=st.count+' / '+st.range+' слов · '+st.hint;
  counter.dataset.state=st.state;
  const draftKey=editor.dataset.draftKey||wrKey();
  if(LAST_LIMIT_STATE.key!==draftKey){LAST_LIMIT_STATE={key:draftKey,state:st.state};setTxt('w_limit_status','')}
  else if(LAST_LIMIT_STATE.state!==st.state){
    LAST_LIMIT_STATE={key:draftKey,state:st.state};
    const copy=st.state==='ok'?'Объём в норме: '+st.count+' слов.'
      :st.state==='over'?'Превышен предел: сейчас '+st.count+' слов.'
      :'Объём ниже нормы: сейчас '+st.count+' слов.';
    setTxt('w_limit_status',copy);
  }
  return st.count;
}
function saveDraft(){
  const editor=byId('w_editor');
  if(!editor||!S)return;
  const draftKey=editor.dataset.draftKey||wrKey();
  S.drafts=S.drafts||{};
  S.drafts[draftKey]=editor.value;
  const stored=save({queueNow:true});countWords();announceDraft(stored
    ?'Черновик сохранён на этом устройстве'
    :'Не удалось сохранить черновик на этом устройстве — не закрывайте страницу',stored?'saved':'error',draftKey);
  renderRevision();setSubmitting(Boolean(SUBMISSION||SUBMIT_PREFLIGHT));
}
function radioKey(event){
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  const radios=Array.from(event.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll('[role="radio"]:not(:disabled)')||[]);
  if(!radios.length)return;
  const current=radios.indexOf(event.currentTarget);
  const next=event.key==='Home'?0:event.key==='End'?radios.length-1:
    (current+(event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1)+radios.length)%radios.length;
  event.preventDefault();radios[next].focus();radios[next].click();
}
function bindWritingControls(){
  if(WRITING_BOUND)return;WRITING_BOUND=true;
  byId('w_seg37')?.addEventListener('click',function(){setTask(37)});
  byId('w_seg38')?.addEventListener('click',function(){setTask(38)});
  byId('w_seg37')?.addEventListener('keydown',radioKey);
  byId('w_seg38')?.addEventListener('keydown',radioKey);
  byId('w_editor')?.addEventListener('input',saveDraft);
  byId('writing_primary_action')?.addEventListener('click',checkWriting);
}
function bindReviewControls(){
  if(REVIEW_BOUND)return;REVIEW_BOUND=true;
  document.addEventListener?.('asya:revision-required',function(event){
    const detail=event.detail,review=REVIEW_CONTEXT;
    if(detail?.source!=='writing'||!review||review.archive
      ||!Number.isSafeInteger(detail.attemptId)||detail.attemptId!==review.attemptId
      ||!writingModule.sameOwner(detail.owner,review.request?.authority)
      ||!requestCurrent(review.request,new Set(['scr12']))
      ||!['correct','new','adaptive'].includes(REVIEW_ACTION))return;
    const button=byId(REVIEW_ACTION==='correct'?'rv_primary_action':'rv_edit_action');
    if(!button||button.hidden||button.disabled)return;
    button.focus({preventScroll:true});button.scrollIntoView({block:'nearest'});
  });
  bindWritingConfirmation();
  byId('rv_edit_action')?.addEventListener('click',async function(){
    if(REVIEW_ACTION==='correct'){
      tab('scr8',function(){wrNext()});return;
    }
    if(REVIEW_ACTION==='ambiguous'&&AMBIGUOUS_REQUEST?.allowPaidRepeat===true){
      const captured=AMBIGUOUS_REQUEST,request=captureRequest(),repeatIntentAt=Date.now();
      const confirmed=await openWritingConfirmation({
        title:'Повторить платную проверку?',
        copy:'Предыдущая проверка могла дойти до провайдера. Новый запрос может привести к повторной платной обработке.',
        confirmLabel:'Проверить заново',
      });
      if(confirmed&&requestCurrent(request,new Set(['scr12']))&&AMBIGUOUS_REQUEST===captured){
        const oldKey=captured.key;tab('scr8',function(){checkWriting({acknowledgePossibleProviderRepeatKey:oldKey,repeatIntentAt})});
      }
      return;
    }
    tab('scr8',function(){
      const disclosure=byId('w_task_disclosure');if(disclosure)disclosure.open=false;
      byId('w_editor')?.focus();byId('w_edglow')?.scrollIntoView({block:'nearest'});
    });
  });
  byId('rv_primary_action')?.addEventListener('click',async function(){
    if(REVIEW_ACTION==='correct'){
      tab('scr8',function(){
        const disclosure=byId('w_task_disclosure');if(disclosure)disclosure.open=false;
        byId('w_editor')?.focus();byId('w_edglow')?.scrollIntoView({block:'nearest'});
      });return;
    }
    if(REVIEW_ACTION==='archive'){
      const destination=ARCHIVE_RETURN==='scr12'||ARCHIVE_RETURN==='scr13'?'scr8':ARCHIVE_RETURN;
      tab(destination,function(){if(destination==='scr8')byId('w_editor')?.focus()});return;
    }
    if(REVIEW_ACTION==='ambiguous'){
      const captured=AMBIGUOUS_REQUEST;
      if(captured&&writingModule.sameOwner(captured.authority,currentOwnerBinding())){
        tab('scr8',function(){checkWriting({statusOnlyKey:captured.key,statusOnlyPayload:captured.payload,recoveryRecord:captured.recoveryRecord})});
      }
      return;
    }
    if(REVIEW_ACTION==='missing'&&AMBIGUOUS_REQUEST){
      const captured=AMBIGUOUS_REQUEST;
      if(writingModule.sameOwner(captured.authority,currentOwnerBinding())){
        tab('scr8',function(){checkWriting({allowMissingEvaluationKey:captured.key})});
      }
      return;
    }
    if(REVIEW_ACTION==='retry'){
      tab('scr8',function(){checkWriting()});return;
    }
    if(REVIEW_ACTION==='back'){
      tab('scr8',function(){byId('w_editor')?.focus()});return;
    }
    if(REVIEW_ACTION==='retire'&&STORAGE_FULL_REQUEST){
      if(RETIRE_PENDING)return;
      const captured=STORAGE_FULL_REQUEST,request=captureRequest();
      if(!request||!writingModule.sameOwner(captured.authority,request.authority))return;
      const run={request,captured};RETIRE_PENDING=run;setRetirementPending(true);
      const confirmed=await openWritingConfirmation({
        title:'Освободить место для проверки?',
        copy:'Самая старая запись безопасного повтора будет удалена. Её проверка могла быть оплачена и ещё завершиться; восстановить этот результат после удаления не получится.',
        confirmLabel:'Удалить запись',
      });
      if(RETIRE_PENDING!==run||!requestCurrent(request,new Set(['scr12']))){
        if(RETIRE_PENDING===run){RETIRE_PENDING=null;setRetirementPending(false)}return;
      }
      if(!confirmed){RETIRE_PENDING=null;setRetirementPending(false);return}
      const retired=await retireOldestEvaluation(request);
      if(RETIRE_PENDING!==run||!requestCurrent(request,new Set(['scr12']))){
        if(RETIRE_PENDING===run){RETIRE_PENDING=null;setRetirementPending(false)}return;
      }
      RETIRE_PENDING=null;setRetirementPending(false);
      if(STORAGE_FULL_REQUEST!==captured||retired?.cancelled)return;
      if(retired?.error){renderFailure(retired.error);return}
      STORAGE_FULL_REQUEST=null;tab('scr8',function(){checkWriting()});return;
    }
    if(REVIEW_ACTION==='adaptive'){openAdaptivePlan();return}
    tab('scr8',function(){wrNext()});
  });
}

const comparisonNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 6 });

function comparisonHtml(topic,rows,surveyQuestion){
  return '<section id="w_comparison" class="writing-comparison" aria-labelledby="w_comparison_heading">'
    +'<h2 class="writing-comparison__topic" lang="en">'+html(topic.topic)+'</h2>'+surveyQuestion
    +'<h3 id="w_comparison_heading">Сравнение данных</h3>'
    + rows.map(function(row,index){
      return '<button type="button" class="writing-comparison__row" data-writing-comparison-row="'+index+'" aria-pressed="false">'
        +'<span class="writing-comparison__value"><span lang="en">'+html(row.label)+'</span><b>'+comparisonNumber.format(row.value)+'%</b></span>'
        +'<span class="writing-comparison__track" aria-hidden="true"><span style="inline-size:'+row.value+'%"></span></span></button>';
    }).join('')
    +'<p id="w_comparison_result" class="writing-comparison__result" role="status" aria-live="polite" aria-atomic="true"></p>'
    +'<button type="button" id="w_comparison_write" class="aisy-button writing-comparison__write">Перейти к черновику</button></section>';
}

function bindWritingComparison(prompt,topic,rows,draftKey){
  const mirror=byId('w_editor_comparison');
  const panel=prompt?.querySelector('#w_comparison');
  if(!mirror)return;
  mirror.hidden=true;mirror.textContent='';
  if(!panel||!topic)return;

  const controls=panel.querySelectorAll('[data-writing-comparison-row]');
  const result=panel.querySelector('#w_comparison_result');
  const request=captureRequest();
  const scope={taskId:topic.id,draftKey,ordinaryDraftKey:writingModule.draftKey(38,S.wIdx38||0)};
  const current=()=>requestCurrent(request,new Set(['scr8']))&&curTask===38&&wrCur()?.id===scope.taskId&&wrKey()===draftKey;
  function show(selection){
    const keys=new Set(selection.map(row=>row.key));
    controls.forEach(function(control,index){
      control.setAttribute('aria-pressed',String(keys.has(rows[index].key)));
    });
    const [first,second]=selection;
    const difference=second?'разница '+comparisonNumber.format(Math.abs(first.value-second.value))+' п. п.':'';
    const a=first?comparisonNumber.format(first.value)+'%':'';
    const b=second?comparisonNumber.format(second.value)+'%':'';
    result.textContent=second?a+' и '+b+' · '+difference:
      first?'Выбери второй показатель для сравнения.':'Выбери два показателя на диаграмме.';
    mirror.hidden=!second;
    mirror.textContent=second?first.label+' — '+a+' · '+second.label+' — '+b+' · '+difference:'';
  }

  show(readWritingComparison(S,scope,rows));
  controls.forEach(function(control,index){
    control.addEventListener('click',function(){
      if(!current())return;
      const selection=toggleWritingComparison(S,scope,rows,index);
      if(!selection)return;
      show(selection);
      if(!save())try{toast('Не удалось сохранить выбранные показатели на устройстве.')}catch(_){}
    });
  });
  panel.querySelector('#w_comparison_write').addEventListener('click',function(){
    if(!current())return;
    byId('w_edglow')?.scrollIntoView({block:'start',behavior:'auto'});
    byId('w_editor')?.focus({preventScroll:true});
  });
}

function historyHtml(){
  const works=writingModule.serverWorks(S?.works).slice(-3).reverse();
  if(!works.length)return '<div class="writing-history"><p>Проверенных работ пока нет. После настоящей серверной проверки результат появится здесь.</p></div>';
  return '<div class="writing-history"><p class="writing-section-label">Последние работы</p>'
    +works.map(function(work){const date=new Date(work.ts);return '<button type="button" class="writing-history__item" data-writing-attempt="'+html(work.attemptId)+'"><span>Задание '+html(work.t)+' · '
      +String(date.getDate()).padStart(2,'0')+'.'+String(date.getMonth()+1).padStart(2,'0')+'</span><strong>'+html(work.g)+' из '+html(work.m)+' →</strong></button>'}).join('')+'</div>';
}
function promptHtml(task,topic,lock,comparisonRows){
  if(!topic)return '<p>Не удалось открыть точное задание. Вернитесь к разделу и попробуйте снова.</p>';
  const help=(value)=>englishTextHelpMarkup(value,html,{showToggle:false});
  let result='';
  if(task===37){
    const hasDraft=Boolean(writingModule.draftText(S?.drafts?.[wrKey()]).trim());
    result='<details class="writing-task-disclosure" id="w_task_disclosure"'+(hasDraft?'':' open')+'><summary>Письмо от '+html(topic.from)+' <span>Условие задания</span></summary>'
      +'<div class="writing-stimulus"><p class="writing-email-meta">From: <strong>'+html(topic.from)+'</strong></p><p>'+help(topic.stim)+'</p></div>'
      +'<ul class="writing-task-rules"><li>Ответь на все 3 вопроса друга.</li><li>Задай 3 вопроса о теме <strong>'+help(topic.ask)+'</strong>.</li><li>Напиши 100–140 слов. Соблюдай правила личного письма.</li></ul></details>'
      +'<button type="button" id="w_start_writing" class="writing-text-action">'+(hasDraft?'Продолжить письмо':'Написать письмо')+' <span aria-hidden="true">→</span></button>';
  }else{
    const plan=Object.hasOwn(topic,'plan')?writingModule.normalizePlan(topic.plan):null;
    if(Object.hasOwn(topic,'plan')&&!plan)return '<p>Не удалось открыть полный план задания. Вернитесь к разделу и попробуйте снова.</p>';
    const condition='<p>'+help('Imagine you are doing a project')+' «<strong>'+help(topic.topic)+'</strong>». '+help('Comment on the data and give your opinion')+' (200–250 слов).</p>';
    const surveyQuestion=typeof topic.surveyQuestion==='string'&&topic.surveyQuestion.length<=500
      ?'<p><strong>Вопрос опроса:</strong> '+help(topic.surveyQuestion)+'</p>':'';
    const planHtml=plan?'<p><strong>План задания</strong></p><ol class="writing-task-rules">'+plan.map(function(point){return '<li>'+help(point)+'</li>'}).join('')+'</ol>':'';
    result=comparisonRows.length
      ?comparisonHtml(topic,comparisonRows,surveyQuestion)
        +'<details class="writing-task-disclosure"><summary>Условие задания</summary>'+condition+'</details>'+planHtml
      :condition+surveyQuestion+'<div class="writing-data">'+(topic.rows||[]).map(function(row){return '<div><span>'+help(row[0])+'</span><b>'+html(row[1])+'%</b></div>'}).join('')+'</div>'+planHtml;
  }
  const allEnglish=task===37?[topic.stim,topic.ask].join(' ')
    :['Imagine you are doing a project',topic.topic,'Comment on the data and give your opinion',
      topic.surveyQuestion,...(topic.rows||[]).map((row)=>row[0]),...(Object.hasOwn(topic,'plan')?writingModule.normalizePlan(topic.plan)||[]:[])].filter(Boolean).join(' ');
  const englishHelp='<div class="writing-english-help">'+englishTextHelpMarkup(allEnglish,html,{visibleText:false})+'</div>';
  result=comparisonRows.length?result+englishHelp:englishHelp+result;
  result+='<div class="writing-tools">'
    +(lock?'':'<button type="button" id="w_new_topic" class="writing-tool">Новая тема</button>')
    +'<button type="button" id="w_guide_toggle" class="writing-tool" aria-controls="w_guide" aria-expanded="'+String(W_SHEET)+'">'+(W_SHEET?'Скрыть шпаргалку':'Шпаргалка')+'</button></div>';
  result+='<div id="w_guide" class="writing-guide"'+(W_SHEET?'':' hidden')+'>'+GUIDE[task]+'</div>';
  return result+(task===37?'<details class="writing-history-disclosure"><summary>Мои последние работы</summary>'+historyHtml()+'</details>':historyHtml());
}
function renderTask({restoreFocus=null}={}){
  if(!S)return false;
  const activeId=byId('w_prompt')?.contains(document.activeElement)?document.activeElement?.id:null;
  const focusId=restoreFocus||activeId;
  const lock=adaptiveWritingLock();
  const topic=wrCur();
  byId('scr8')?.querySelector('.writing-route')?.setAttribute('data-task',String(curTask));
  setTxt('writing_title',curTask===37?'Письмо другу':'Проект с данными');
  setTxt('w_tasklabel',WRITE[curTask].label);
  const routeStatus=byId('w_route_status');
  if(routeStatus)routeStatus.textContent=curTask===37?'Задание 37 · 100–140 слов · максимум 6 баллов':'Задание 38 · 200–250 слов · максимум 14 баллов';
  const key=wrKey();
  const comparisonRows=curTask===38&&!lock?writingComparisonRows(topic):[];
  const prompt=byId('w_prompt');if(prompt){prompt.innerHTML=promptHtml(curTask,topic,lock,comparisonRows);
    attachEnglishTextHelp(prompt,(word,context)=>{void trWord(word,context)})}
  bindWritingComparison(prompt,topic,comparisonRows,key);
  byId('w_new_topic')?.addEventListener('click',wrNext);
  byId('w_guide_toggle')?.addEventListener('click',wrSheet);
  byId('w_start_writing')?.addEventListener('click',function(){
    const disclosure=byId('w_task_disclosure');if(disclosure)disclosure.open=false;
    byId('w_editor')?.focus();byId('w_edglow')?.scrollIntoView({block:'start',behavior:'auto'});
  });
  prompt?.querySelectorAll('[data-writing-attempt]').forEach(function(button){button.addEventListener('click',function(){openWritingAttempt(Number(button.dataset.writingAttempt))})});
  const editor=byId('w_editor');
  if(editor&&editor.dataset.draftKey!==key){
    clearTimeout(DRAFT_ANNOUNCE_TIMER);DRAFT_ANNOUNCE_TIMER=null;
    editor.dataset.draftKey=key;
    editor.value=writingModule.draftText(S.drafts?.[key]);
  }
  const status=byId('w_draft_status');if(status){
    delete status.dataset.state;
    status.textContent=editor?.value?'Сохранённый на этом устройстве черновик открыт':'Черновик сохраняется на этом устройстве';
  }
  mountWritingAids(topic,lock);renderWritingRecovery();renderRevision();loadRevision();countWords();setSubmitting(Boolean(SUBMISSION||SUBMIT_PREFLIGHT));
  const identity=JSON.stringify([evaluationAuthority(currentOwnerBinding()),curTask,topic?.id||null,key]);
  if(identity!==RENDERED_TASK_IDENTITY){
    const area=byId('w8_area');if(area)area.scrollTop=0;
    RENDERED_TASK_IDENTITY=identity;
  }
  if(focusId&&writingRouteCurrent(new Set(['scr8'])))queueMicrotask(function(){byId(focusId)?.focus({preventScroll:true})});
  return Boolean(topic);
}
function setTask(value,{resumeEvaluation=true}={}){
  if(!S)return false;
  const lock=adaptiveWritingLock();
  let task=writingModule.selectedTaskType(value);
  if(lock){
    task=lock.activityId==='writing_37'?37:38;
    const exact=wrPool(task).findIndex(function(item){return item&&item.id===lock.contentRef});
    if(exact>=0){if(task===37)S.wIdx37=exact;else S.wIdx38=exact}
  }
  const pool=wrPool(task);const index=writingModule.currentIndex(task===37?S.wIdx37:S.wIdx38,pool.length);
  if(task===37)S.wIdx37=index;else S.wIdx38=index;
  if(ACTIVE_RECOVERY_DRAFT&&(ACTIVE_RECOVERY_DRAFT.taskType!=='writing_'+task
    ||ACTIVE_RECOVERY_DRAFT.taskId!==pool[index]?.id)){
    writeWritingTabSelection(sessionStorage,ACTIVE_RECOVERY_DRAFT.authority,null);
    ACTIVE_RECOVERY_DRAFT=null;
  }
  curTask=task;S.writingTaskType=task;save({queueNow:true});
  const seg37=byId('w_seg37'),seg38=byId('w_seg38');
  [[seg37,37],[seg38,38]].forEach(function(entry){const button=entry[0],kind=entry[1];if(!button)return;
    const active=kind===task;button.disabled=Boolean(lock);button.setAttribute('aria-checked',String(active));button.tabIndex=active?0:-1});
  renderTask();if(resumeEvaluation)queueMicrotask(resumeWritingEvaluation);return Boolean(wrCur());
}
function launchWritingTask(taskType,taskId,{adaptiveBinding=null}={}){
  if(!S||![37,38].includes(taskType)||typeof taskId!=='string')return false;
  const pool=wrPool(taskType);const index=pool.findIndex(function(task){return task&&task.id===taskId});
  if(index<0)return false;
  if(adaptiveBinding){
    const active=currentWritingPlan()?.active;
    if(!active||active.sessionId!==adaptiveBinding.sessionId||active.blockId!==adaptiveBinding.blockId
      ||active.expectedRevision!==adaptiveBinding.expectedRevision||active.activityId!=='writing_'+taskType
      ||active.contentRef!==taskId)return false;
  }
  WRITING_PLAN_BINDING=adaptiveBinding&&{...adaptiveBinding};
  if(taskType===37)S.wIdx37=index;else S.wIdx38=index;
  W_SHEET=false;S.writingTaskType=taskType;save({queueNow:true});setTask(taskType);
  return Boolean(wrCur()&&wrCur().id===taskId);
}
function wrNext(){
  if(!S)return false;
  if(adaptiveWritingLock()){try{toast('В персональном занятии закреплена эта тема. Сначала заверши её.')}catch(_){}return false}
  const pool=wrPool(curTask);const next=writingModule.currentIndex((curTask===37?S.wIdx37:S.wIdx38)+1,pool.length);
  if(curTask===37)S.wIdx37=next;else S.wIdx38=next;
  W_SHEET=false;save({queueNow:true});setTask(curTask);wrGen();return true;
}
function wrSheet(){
  const restoreFocus=document.activeElement?.id==='w_guide_toggle'?'w_guide_toggle':null;
  W_SHEET=!W_SHEET;renderTask({restoreFocus});return W_SHEET;
}

function criterionMarkup(criterion){
  const got=Number(criterion.got)||0,max=Number(criterion.max)||0;
  return '<div class="writing-criterion"><span>'+html(criterion.name)+'</span><strong>'+got+'/'+max+'</strong>'
    +'<progress value="'+Math.max(0,got)+'" max="'+Math.max(1,max)+'" aria-label="'+html(criterion.name)+': '+got+' из '+max+'"></progress></div>';
}
function feedbackMarkup(item,illustrated=false){
  const warning=item.kind==='warn';
  let details='';
  if(item.right)details+='<dt>Один из вариантов исправления</dt><dd class="writing-feedback__correction">'+html(item.right)+'</dd>';
  if(item.note)details+='<dt>Правило</dt><dd>'+html(item.note)+'</dd>';
  if(item.example)details+='<dt>Пример</dt><dd>'+html(item.example)+'</dd>';
  if(item.wrong)details+='<dt>Фрагмент из работы</dt><dd>'+html(item.wrong)+'</dd>';
  const title='<h3>'+html(item.title||'Комментарий')+'</h3>'+(warning?'<p>Необязательное пожелание · балл не снижен</p>':'');
  const heading=illustrated===true?'<div class="aisy-learning-feedback-head">'+writingArt('explain','aisy-learning-feedback-art')+title+'</div>':title;
  return '<article class="writing-feedback" data-kind="'+(warning?'warn':'err')+'">'+heading+'<dl>'+details+'</dl></article>';
}
function focusedFeedbackMarkup(item){
  return '<article class="writing-feedback writing-feedback--focus" data-kind="'+(item.kind==='warn'?'warn':'err')+'"><div class="aisy-learning-feedback-head">'+writingArt('explain','aisy-learning-feedback-art')+'<h3>'+html(item.title)+'</h3></div>'
    +(item.wrong?'<blockquote class="writing-review-quote">'+html(item.wrong)+'</blockquote>':'')
    +(item.kind==='warn'?'<p>Необязательное пожелание · балл не снижен</p>':'')
    +'<div class="writing-asya-hint"><div><strong>Ася</strong><p>'+html(item.note)+'</p></div></div>'
    +'<details class="writing-feedback-explanation"><summary>Посмотреть исправление и пример</summary><dl>'
    +(item.right?'<dt>Один из вариантов исправления</dt><dd class="writing-feedback__correction">'+html(item.right)+'</dd>':'')
    +(item.example?'<dt>Отдельный пример</dt><dd>'+html(item.example)+'</dd>':'')+'</dl></details></article>';
}
function clearWritingLearning(){
  WRITING_LEARNING_GENERATION++;
  WRITING_LEARNING?.dispose();WRITING_LEARNING=null;
  byId('writing_learning_host')?.remove?.();
}
function mountReviewLearning(detail,context,task){
  clearWritingLearning();
  if(task!==37||!detail||!Number.isSafeInteger(context.attemptId)||context.attemptId<1||!context.request
    ||typeof document.createElement!=='function')return;
  const host=document.createElement('div');host.id='writing_learning_host';byId('rv_err')?.append(host);
  const generation=WRITING_LEARNING_GENERATION;
  const isCurrent=function(){return generation===WRITING_LEARNING_GENERATION&&REVIEW_CONTEXT===context
    &&requestCurrent(context.request,new Set(['scr12']))&&host.isConnected};
  // A saved control may already exist. Hide content help before the lazy module or GET arrives.
  const sourceProtection=new Map();
  const protectedNodes=[...byId('rv_err').children].filter(function(node){return node!==host})
    .concat(['rv_original','rv_assignment','rv_sub','rv_verdict'].map(byId).filter(Boolean));
  protectedNodes.forEach(function(node){sourceProtection.set(node,node.hidden);node.hidden=true});
  const guardAsya=function(event){if(isCurrent())event.preventDefault()};
  document.addEventListener('asya:before-open',guardAsya);
  document.dispatchEvent(new CustomEvent('writing-learning:control',{detail:{active:true,assisted:false}}));
  WRITING_LEARNING={dispose:function(){
    sourceProtection.forEach(function(hidden,node){node.hidden=hidden});sourceProtection.clear();
    document.removeEventListener('asya:before-open',guardAsya);
    document.dispatchEvent(new CustomEvent('writing-learning:control',{detail:{active:false,assisted:false}}));
  }};
  function load(){
    if(!isCurrent())return;
    host.textContent='Получаем сохранённое состояние занятия…';
    import('../writing-learning.js').then(function(module){
      if(!isCurrent())return;
      document.removeEventListener('asya:before-open',guardAsya);
      WRITING_LEARNING=module.mountWritingLearning({host,sourceAttemptId:context.attemptId,apiGet,apiPost,
        authority:context.request.authority,isCurrent,responseOwner:apiResponseOwner,sourceProtection,
        onAuthorityFailure:function(){return invalidateCapturedAuthority(context.request)},
        onReturnToDraft:function(){
          if(!isCurrent())return;
          const original=byId('rv_original'),text=byId('rv_original_text');
          if(original){original.open=true;original.scrollIntoView({block:'nearest'})}
          if(text){text.tabIndex=-1;text.focus({preventScroll:true})}
        }});
    }).catch(function(){
      if(!isCurrent())return;
      const notice=document.createElement('p'),retry=document.createElement('button');
      notice.textContent='Не удалось открыть сохранённое занятие. Письмо и разбор сохранены. Повтори загрузку при подключении к сети.';
      notice.setAttribute('role','alert');retry.type='button';retry.className='aisy-button aisy-button--secondary';
      retry.textContent='Повторить загрузку занятия';retry.addEventListener('click',load);host.replaceChildren(notice,retry);
    });
  }
  load();
}
function renderReview(review,evaluationScope,voiceTutor,{progressStored=true,detail=null,archive=false}={}){
  clearWritingLearning();
  bindReviewControls();
  const context={request:captureRequest(),attemptId:detail?.attemptId??voiceTutor?.attemptId,archive,detail};
  const changed=!REVIEW_CONTEXT||REVIEW_CONTEXT.attemptId!==context.attemptId
    ||!writingModule.sameOwner(REVIEW_CONTEXT.request?.authority,context.request?.authority);
  REVIEW_CONTEXT=context;
  const task=detail?.taskType==='writing_37'?37:detail?.taskType==='writing_38'?38:curTask;
  byId('scr12')?.querySelector('.writing-route')?.setAttribute('data-task',String(task));
  setTxt('writing_review_title',task===37?'Разбор письма':'Разбор работы');
  const totals=writingModule.reviewTotals(review);
  setTxt('rv_score',totals.got);setTxt('rv_max','из '+totals.max);
  const ring=byId('rv_ring');if(ring){ring.max=Math.max(1,totals.max);ring.value=Math.max(0,totals.got)}
  setTxt('rv_verdict',review.verdict||'Разбор готов');setTxt('rv_sub',review.sub||'');
  document.getElementById('ai_disclaimer').textContent=ui.AI_DISCLAIMER;
  const scope=byId('rv_scope_notice'),scopeText=writingModule.evaluationNotice(evaluationScope);
  scope.textContent=scopeText;scope.hidden=!scopeText;
  const criteria=byId('rv_crit');criteria.innerHTML=(review.criteria||[]).map(criterionMarkup).join('');
  const errors=prioritizedWritingFeedback(review.errors);setTxt('rv_errhdr','Замечания · '+errors.length);
  const errorHost=byId('rv_err');
  errorHost.innerHTML=errors.length?(task===37?focusedFeedbackMarkup(errors[0])
    +(errors.length>1?'<details class="writing-other-feedback"><summary>Остальные замечания · '+(errors.length-1)+'</summary>'+errors.slice(1).map(feedbackMarkup).join('')+'</details>':'')
    :errors.map(function(item,index){return feedbackMarkup(item,index===0)}).join('')):'<div class="aisy-learning-feedback-head">'+writingArt('explain','aisy-learning-feedback-art')+'<p>'+(totals.got<totals.max?'Балл снижен, но в этом разборе нет отдельных замечаний. Ориентируйся на итог проверки и критерии выше; отсутствие замечаний не означает отсутствие ошибок.':'В этом разборе нет замечаний. Следующее письмо поможет потренироваться на новой теме.')+'</p></div>';
  if(voiceTutor&&totals.got<totals.max)errorHost.insertAdjacentHTML('beforeend',voiceTutorButton(voiceTutor));
  byId('rv_result').hidden=false;byId('rv_error_state').hidden=true;
  const savedNotice=byId('rv_saved_notice');if(savedNotice){
    savedNotice.textContent=progressStored
      ?'Разбор сохранён на сервере · серверный прогресс обновлён'
      :'Разбор сохранён на сервере · локальную копию прогресса сохранить не удалось';
    savedNotice.hidden=false;
  }
  setTxt('rv_status','Проверка завершена. Балл '+totals.got+' из '+totals.max+'.');
  const edit=byId('rv_edit_action'),primary=byId('rv_primary_action');edit.hidden=false;setButtonLabel(edit,'Исправить');primary.hidden=false;setButtonLabel(primary,'Новая работа');REVIEW_ACTION='new';
  showOriginal(detail);
  if(task===37&&!archive){
    if(errors.length){setButtonLabel(primary,errors.some(function(item){return item.kind==='err'})?'Исправить письмо':'Улучшить письмо');setButtonLabel(edit,'Следующее письмо');REVIEW_ACTION='correct'}
    else setButtonLabel(primary,'Следующее письмо');
  }
  const notice=byId('rv_archive_notice');if(notice){notice.hidden=!archive;notice.textContent=archive?'Сохранённый разбор. Текущий черновик остаётся без изменений.':''}
  writingStateArt('rv_archive_illustration',archive?'return-book':null);
  if(archive){edit.hidden=true;setButtonLabel(primary,'Вернуться к текущей работе');REVIEW_ACTION='archive'}
  if(changed){const area=byId('rv_content');if(area)area.scrollTop=0}
  mountReviewLearning(detail,context,task);
}
function renderFailure(error,submittedAnswer=''){
  clearWritingLearning();
  bindReviewControls();
  REVIEW_CONTEXT=null;
  const failure=writingModule.classifyEvaluationFailure(error);
  let park=byId('rv_recovery_park');
  if(!park&&typeof document.createElement==='function'){
    park=recoveryAction('Отложить и открыть другую тему',()=>{void parkPendingWriting()});park.id='rv_recovery_park';
    byId('rv_error_state')?.append(park);
  }
  if(park)park.hidden=!AMBIGUOUS_REQUEST||!writingModule.evaluationMayBeInFlight(error)
    ||Boolean(adaptiveWritingLock())||AMBIGUOUS_REQUEST.payload.taskId!==wrCur()?.id;
  writingStateArt('rv_error_illustration',['ambiguous','progress-pending','retry-storage-full'].includes(failure.kind)?'thinking':['access','consent'].includes(failure.kind)?'access':'recovery');
  writingStateArt('rv_archive_illustration',null);
  byId('rv_result').hidden=true;byId('rv_error_state').hidden=false;
  const savedNotice=byId('rv_saved_notice');if(savedNotice)savedNotice.hidden=true;
  const archiveNotice=byId('rv_archive_notice');if(archiveNotice)archiveNotice.hidden=true;
  showOriginal(null);
  showExpiredOriginal(failure.kind==='recovery-expired'?submittedAnswer:'');
  setTxt('rv_error_kind',['ambiguous','pending','progress-pending','missing','status-unavailable','recovery-expired'].includes(failure.kind)?'Статус проверки':'Проверка не выполнена');setTxt('rv_error_title',failure.title);setTxt('rv_error_copy',failure.description);setTxt('rv_status',failure.title+'. '+failure.description);
  const edit=byId('rv_edit_action'),primary=byId('rv_primary_action');primary.hidden=false;primary.disabled=false;primary.removeAttribute('aria-busy');edit.disabled=false;
  if(failure.kind==='pending'||failure.kind==='status-unavailable'||(failure.kind==='ambiguous'&&error.writingRecoveryMode==='status-only')){
    edit.hidden=false;setButtonLabel(edit,'К письму');setButtonLabel(primary,'Проверить статус');REVIEW_ACTION='ambiguous';
  }else if(failure.kind==='missing'){
    edit.hidden=false;setButtonLabel(edit,'К письму');
    setButtonLabel(primary,AMBIGUOUS_REQUEST?.recoveryRecord?'Вернуться к работе':'Отправить письмо');
    REVIEW_ACTION=AMBIGUOUS_REQUEST?.recoveryRecord?'back':'missing';
  }else if(failure.kind==='ambiguous'||failure.kind==='progress-pending'){
    edit.hidden=failure.allowPaidRepeat!==true;if(!edit.hidden)setButtonLabel(edit,'Проверить заново');setButtonLabel(primary,'Проверить статус');REVIEW_ACTION='ambiguous';
  }else if(failure.kind==='retry-storage-full'){
    edit.hidden=true;setButtonLabel(primary,'Освободить место');REVIEW_ACTION='retire';
  }else{
    const retry=failure.retryable&&!AMBIGUOUS_REQUEST?.recoveryRecord;
    edit.hidden=!retry;if(retry)setButtonLabel(edit,'К своему ответу');setButtonLabel(primary,retry?'Повторить проверку':'Вернуться к работе');REVIEW_ACTION=retry?'retry':'back';
  }
  return failure;
}
function wrStore(progress,state){
  state.works=progress.works.map(function(work){return{...work}});state.essays=progress.attemptCount;
  state.prog=state.prog||{};state.prog.write=progress.average;
  setTxt('sub_write','работ: '+progress.attemptCount+' · средний '+progress.average+'%');
  try{setTxt('m_write',progress.average);ringOff('ring_write',113.1,progress.average)}catch(_){}
  return true;
}
function showAdaptiveWritingReturn(){
  const host=byId('rv_err');if(!host||byId('adaptive_writing_return'))return;
  const button=document.createElement('button');button.id='adaptive_writing_return';button.type='button';button.className='aisy-button aisy-button--secondary writing-adaptive-return';button.textContent='Вернуться к персональному плану';button.addEventListener('click',openAdaptivePlan);host.appendChild(button);
}
function invalidReviewError(){return Object.assign(new Error('WRITING_EVALUATION_RESPONSE_INVALID'),{code:'WRITING_EVALUATION_RESPONSE_INVALID',status:502})}
function sameSubmission(entry,state,authority,payload,acknowledgeKey){
  return Boolean(entry&&entry.state===state&&writingModule.sameOwner(entry.authority,authority)
    &&writingModule.sameEvaluationPayload(evaluationIdentity(entry.payload),evaluationIdentity(payload))
    &&String(entry.acknowledgeKey||'')===String(acknowledgeKey||''));
}
async function timedEvaluationRequest(payload,idempotencyKey,headers,onLongWait,readingStatus=false,signal){
  const controller=new AbortController();let timedOut=false;
  const abort=()=>controller.abort();
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(function(){timedOut=true;controller.abort()},readingStatus?WRITING_EVALUATION_STATUS_TIMEOUT_MS:WRITING_EVALUATION_CLIENT_TIMEOUT_MS);
  const longWaitTimer=setTimeout(function(){onLongWait?.()},WRITING_EVALUATION_LONG_WAIT_MS);
  try{
    return readingStatus
      ?await apiGet('/api/v1/ai/writing-evaluation-status',{headers:{'X-EasyBoost-Expected-Owner':headers['X-EasyBoost-Expected-Owner'],'Idempotency-Key':idempotencyKey},signal:controller.signal})
      :await apiPostIdempotent('/api/v1/ai/evaluate-writing',payload,idempotencyKey,headers,{signal:controller.signal});
  }
  catch(error){
    const failure=timedOut?Object.assign(new Error('REQUEST_TIMEOUT'),{code:'REQUEST_TIMEOUT',status:0}):error;
    if(readingStatus&&failure.writingEvaluationState!=='failed'&&!writingModule.evaluationRecoveryExpired(failure)){
      failure.preserveEvaluation=true;
      if(!apiIsAuthorityFailure(failure)&&!['WRITING_EVALUATION_IN_PROGRESS','WRITING_EVALUATION_SETTLEMENT_UNKNOWN',
        'WRITING_EVALUATION_NOT_FOUND','WRITING_PROGRESS_UNAVAILABLE','WRITING_REPLAY_CONTRACT_UNAVAILABLE'].includes(failure?.code))
        failure.code='WRITING_EVALUATION_STATUS_UNAVAILABLE';
    }
    throw failure;
  }
  finally{clearTimeout(timer);clearTimeout(longWaitTimer);signal?.removeEventListener('abort',abort)}
}
function stopWritingStatusWatch(){WRITING_STATUS_WATCH?.stop();WRITING_STATUS_WATCH=null}
function validatedWritingResult(response,authority,task,taskId){
  if(apiResponseOwner(response)!==authority.username){
    throw Object.assign(new Error('OWNER_CHANGED'),{code:'OWNER_CHANGED',status:409,preserveEvaluation:true});
  }
  if(!writingModule.validEvaluationResponse(response,task,ui.AI_DISCLAIMER,taskId))throw invalidReviewError();
  return response;
}
async function applyWritingEvaluation(request,payload,task,pending,response,{background=false}={}){
  const allowed=new Set([background?'scr12':'scr13']);
  if(!requestCurrent(request,allowed))return false;
  const {state,authority,recoveryRecord}=request;
  const detail={contractVersion:'writing-attempt-detail-v1',attemptId:response.attemptId,
    taskType:payload.taskType,taskId:payload.taskId,answer:sanitizeEgeWritingText(payload.answer),evaluation:response};
  rememberReview(detail);
  const draftKey=pending.draftKey||request.draftKey;
  const previousRevision=writingRevisionReference(state,draftKey,payload.taskId);
  if(!previousRevision||previousRevision.attemptId<=response.attemptId){
    rememberWritingRevision(state,{draftKey,taskId:payload.taskId,attemptId:response.attemptId});
  }
  wrStore(response.writingProgress,state);
  const progressStored=save({queueNow:true});
  if(progressStored)await markEvaluationApplied(authority,payload,pending.key);
  if(!requestCurrent(request,allowed))return false;
  AMBIGUOUS_REQUEST=null;STORAGE_FULL_REQUEST=null;
  const options={progressStored,detail,archive:Boolean(recoveryRecord)};
  if(recoveryRecord)ARCHIVE_RETURN='scr8';
  const present=()=>{
    renderReview(response.review,response.evaluationScope,response.voiceTutor,options);
    focusWritingRoute('scr12');
  };
  if(background)present();else tab('scr12',present);
  const adaptiveRequest=captureRequest();
  const context=pending.adaptiveContext;
  if(context)completeAdaptiveServerAttempt('writing',response.attemptId,{
    canBind:runtime=>writingCompletionContextMatches(context,runtime),
  }).then(function(result){
    if(result&&requestCurrent(adaptiveRequest,new Set(['scr12'])))showAdaptiveWritingReturn();
  }).catch(function(error){
    if(apiIsAuthorityFailure(error)){void invalidateCapturedAuthority(adaptiveRequest);return}
    if(requestCurrent(adaptiveRequest,new Set(['scr12'])))toast('Работа сохранена, но персональный план пока не обновлён: '+apiMessage(error,'request'));
  });
  return true;
}
function watchWritingStatus(request,payload,task,pending){
  stopWritingStatusWatch();
  const latest={...request,view:WRITING_VIEW_GENERATION};
  const allowed=new Set(['scr12']);
  const isCurrent=()=>requestCurrent(latest,allowed)&&AMBIGUOUS_REQUEST?.key===pending.key;
  WRITING_STATUS_WATCH=createWritingStatusWatch({
    isCurrent,
    async read(signal){
      const outcome=await runEvaluationTransaction(request.authority,payload,{
        statusOnlyKey:pending.key,draftKey:pending.draftKey,adaptiveContext:pending.adaptiveContext,
        canStart:isCurrent,canCommit:isCurrent,
      },async ()=>{
        const response=await timedEvaluationRequest(payload,pending.key,{
          'X-EasyBoost-Expected-Owner':request.authority.username,
        },null,true,signal);
        return validatedWritingResult(response,request.authority,task,payload.taskId);
      });
      if(outcome?.response)return{kind:'complete',...outcome};
      const error=outcome?.error;
      if(error&&writingModule.evaluationRecoveryExpired(error))return{kind:'stopped',error};
      if(error?.code==='WRITING_EVALUATION_IN_PROGRESS')return{kind:'pending',error};
      if(error?.code==='WRITING_EVALUATION_STATUS_UNAVAILABLE')return{kind:'unavailable',error};
      return{kind:'stopped',error};
    },
    onResult:outcome=>applyWritingEvaluation(latest,payload,task,outcome.pending,outcome.response,{background:true}),
    onStop(outcome){
      if(outcome==='limit'){
        setTxt('rv_error_copy','Письмо сохранено. Можно проверить статус этой же отправки позже.');return;
      }
      const error=outcome?.error;if(!error)return;
      if(apiIsAuthorityFailure(error)){void invalidateCapturedAuthority(latest);return}
      if(writingModule.evaluationRecoveryExpired(error)||(error.writingEvaluationState==='failed'&&!latest.recoveryRecord))AMBIGUOUS_REQUEST=null;
      renderFailure(error,payload.answer);
    },
  });
}

async function checkWriting(options={}){
  stopWritingStatusWatch();
  const authority=currentOwnerBinding();
  if(!authority||!S){tab('scr12',function(){renderFailure({code:'OWNER_CHANGED',status:409});focusWritingRoute('scr12')});return false}
  const recoveryRecord=options.recoveryRecord&&recoveryRecords(authority).find(record=>
    record.id===options.recoveryRecord.id&&record.key===options.statusOnlyKey);
  if(options.recoveryRecord&&!recoveryRecord)return false;
  const editor=byId('w_editor'),answer=editor?.value||'';
  const count=writingModule.countWords(answer),validation=byId('w_editor_error');
  if(count<10&&!recoveryRecord){if(validation){validation.textContent='Напиши хотя бы несколько предложений перед проверкой.';validation.hidden=false}editor?.focus();return false}
  if(validation){validation.textContent='';validation.hidden=true}
  const topic=wrCur();
  if(!topic?.id&&!recoveryRecord){tab('scr12',function(){renderFailure({code:'UNKNOWN_TASK',status:404});focusWritingRoute('scr12')});return false}
  const state=S,task=recoveryRecord?Number(recoveryRecord.payload.taskType.slice(-2)):curTask;
  const draftKey=recoveryRecord?.draftKey||wrKey();
  const lock=adaptiveWritingLock();
  const adaptiveContext=recoveryRecord?recoveryRecord.adaptiveContext:
    lock&&lock.activityId==='writing_'+task&&lock.contentRef===topic?.id?captureWritingContext(currentWritingPlan()):null;
  const payload=recoveryRecord?.payload||writingModule.buildPayload(task,topic,answer);
  if(options.statusOnlyKey&&(!WRITING_UUID_V4.test(String(options.statusOnlyKey))
    ||!writingModule.sameEvaluationPayload(evaluationIdentity(options.statusOnlyPayload),evaluationIdentity(payload)))){
    tab('scr12',function(){renderFailure({code:'WRITING_EVALUATION_STATUS_DRAFT_CHANGED'});focusWritingRoute('scr12')});return false;
  }
  const acknowledgeKey=options?.acknowledgePossibleProviderRepeatKey||null;
  if(sameSubmission(SUBMISSION,state,authority,payload,acknowledgeKey))return SUBMISSION.promise;
  if(sameSubmission(SUBMIT_PREFLIGHT,state,authority,payload,acknowledgeKey))return SUBMIT_PREFLIGHT.promise;
  const run=++SUBMIT_RUN,requestedAt=Date.now();
  // Two already-open confirmation dialogs represent the same repeat intent even if one tab's
  // fast terminal response arrives before its sibling confirms. Ordinary later retries stay new.
  const startedAt=acknowledgeKey&&Number.isSafeInteger(options.repeatIntentAt)
    &&options.repeatIntentAt>0&&options.repeatIntentAt<=requestedAt?options.repeatIntentAt:requestedAt;
  let resolveSubmission;
  const promise=new Promise(function(resolve){resolveSubmission=resolve});
  SUBMIT_PREFLIGHT={run,state,authority,payload,promise};SUBMIT_PREFLIGHT.acknowledgeKey=acknowledgeKey;
  setSubmitting(true);
  tab('scr13',function(){setWaitingPhase(false);focusWritingRoute('scr13')});
  const request={run,state,authority,draftKey,recoveryRecord,view:WRITING_VIEW_GENERATION};
  (async function(){
    try{
      const outcome=await runEvaluationTransaction(authority,payload,{
        replaceKey:acknowledgeKey,statusOnlyKey:options.statusOnlyKey||null,startedAt,draftKey,
        adaptiveContext:options.statusOnlyKey&&!recoveryRecord?null:adaptiveContext,
        canStart:function(){return SUBMIT_PREFLIGHT?.run===run&&requestCurrent(request,new Set(['scr13']))},
        canCommit:function(){return requestCurrent(request,new Set(['scr13']))},
      },async function(pending){
        if(SUBMIT_PREFLIGHT?.run!==run||!requestCurrent(request,new Set(['scr13'])))return null;
        SUBMISSION={run,promise,state,authority,payload,acknowledgeKey};SUBMIT_PREFLIGHT=null;
        if(pending.recoveryRecord)request.recoveryRecord=pending.recoveryRecord;
        const readingStatus=Boolean(options.statusOnlyKey||pending.recoveryRecord
          ||(!pending.created&&options.allowMissingEvaluationKey!==pending.key));
        if(readingStatus)setWaitingPhase(true,false,true);else setWaitingPhase(true);
        const response=await timedEvaluationRequest(payload,pending.key,{
          'X-EasyBoost-Expected-Owner':authority.username,
          ...(pending.acknowledgeKey?{'X-EasyBoost-Acknowledge-Provider-Repeat':pending.acknowledgeKey}:{}),
        },function(){
          if(requestCurrent(request,new Set(['scr13'])))setWaitingPhase(true,true,readingStatus);
        },readingStatus);
        return validatedWritingResult(response,authority,task,payload.taskId);
      });
      if(outcome?.cancelled)return false;
      if(outcome?.error&&!outcome.pending){
        if(!requestCurrent(request,new Set(['scr13'])))return false;
        if(outcome.error.code==='WRITING_RETRY_STORAGE_FULL')STORAGE_FULL_REQUEST={authority,payload};
        tab('scr12',function(){renderFailure(outcome.error);focusWritingRoute('scr12')});return false;
      }
      const pending=outcome?.pending;
      const response=outcome?.response;
      const error=outcome?.error;
      if(!requestCurrent(request,new Set(['scr13'])))return false;
      if(error){
        if(apiIsAuthorityFailure(error)){await invalidateCapturedAuthority(request);return false}
        const uncertain=writingModule.evaluationMayBeInFlight(error);
        if(uncertain||request.recoveryRecord)
          AMBIGUOUS_REQUEST={authority,payload,key:pending.key,recoveryRecord:request.recoveryRecord,
            adaptiveContext:pending.adaptiveContext,
            allowPaidRepeat:!request.recoveryRecord&&writingModule.classifyEvaluationFailure(error).allowPaidRepeat};
        else AMBIGUOUS_REQUEST=null;
        if(error?.code==='WRITING_EVALUATION_REPEAT_ACK_NOT_READY'&&pending.acknowledgeKey)
          AMBIGUOUS_REQUEST={authority,payload,key:pending.acknowledgeKey};
        if(pending.acknowledgeKey&&evaluationClaimReachedServer(error))AMBIGUOUS_REQUEST=null;
        const presentation=error.code==='NETWORK_ERROR'
          ?{code:'WRITING_EVALUATION_STATUS_UNAVAILABLE'}:error;
        tab('scr12',function(){
          renderFailure(presentation,payload.answer);focusWritingRoute('scr12');
          if(error.code==='WRITING_EVALUATION_IN_PROGRESS'&&error.writingRecoveryMode==='status-only')
            watchWritingStatus(request,payload,task,pending);
        });return false;
      }
      if(!response)return false;
      return await applyWritingEvaluation(request,payload,task,pending,response);
    }catch(error){
      if(!requestCurrent(request,new Set(['scr13'])))return false;
      if(apiIsAuthorityFailure(error)){await invalidateCapturedAuthority(request);return false}
      tab('scr12',function(){renderFailure(error,payload.answer);focusWritingRoute('scr12')});return false;
    }finally{
      let released=false,resumeOnReturn=false;
      if(SUBMISSION?.run===run){resumeOnReturn=SUBMISSION.resumeOnReturn===true;SUBMISSION=null;released=true}
      if(SUBMIT_PREFLIGHT?.run===run){resumeOnReturn=resumeOnReturn||SUBMIT_PREFLIGHT.resumeOnReturn===true;SUBMIT_PREFLIGHT=null;released=true}
      if(released&&S===state){
        setSubmitting(false);
        if(resumeOnReturn&&writingModule.sameOwner(authority,currentOwnerBinding()))queueMicrotask(resumeWritingEvaluation);
      }
    }
  })().then(resolveSubmission,resolveSubmission);
  return promise;
}

async function wrGen(){
  if(WR_GEN||!SRV||!TOKEN||!S)return false;
  const base=captureRequest();if(!base||!requestCurrent(base,new Set(['scr8'])))return false;
  base.aiGeneration=++WRITING_AI_GENERATION;
  base.kind=wrPool(37).length<6?37:wrPool(38).length<6?38:null;
  if(!base.kind)return false;
  S.writeAi=S.writeAi||{t37:[],t38:[]};WR_GEN=base;
  let added=false,delivered=false;
  try{
    const response=await apiPost('/api/v1/tasks/next',{operation:base.kind===37?'writing_task_37':'writing_task_38'},{'X-EasyBoost-Expected-Owner':base.authority.username});
    if(WR_GEN!==base||base.aiGeneration!==WRITING_AI_GENERATION||!requestCurrent(base,new Set(['scr8'])))return false;
    if(apiResponseOwner(response)!==base.authority.username){await invalidateCapturedAuthority(base);return false}
    const item=writingModule.normalizeGenerated(base.kind,response&&response.task,response&&(response.externalId||response.taskId));
    delivered=Boolean(item);
    if(item&&!wrPool(base.kind).some(function(existing){return existing.id===item.id})){
      base.state.writeAi['t'+base.kind].push(item);save({queueNow:true});added=true;WR_GEN_DUPLICATE_DRAIN=0;
    }else if(item)WR_GEN_DUPLICATE_DRAIN++;
  }catch(error){if(apiIsAuthorityFailure(error))await invalidateCapturedAuthority(base)}
  finally{if(WR_GEN===base)WR_GEN=null}
  if(delivered&&WR_GEN_DUPLICATE_DRAIN<MAX_WRITING_DUPLICATE_DRAIN
    &&requestCurrent(base,new Set(['scr8']))&&(wrPool(37).length<6||wrPool(38).length<6)){
    clearTimeout(WR_GEN_TIMER);WR_GEN_TIMER=setTimeout(wrGen,4000);
  }
  return added;
}

function resumeWritingEvaluation(){
  if(SUBMISSION||SUBMIT_PREFLIGHT||!writingRouteCurrent(new Set(['scr8'])))return false;
  const authority=currentOwnerBinding(),topic=wrCur(),answer=byId('w_editor')?.value;
  if(!authority||!S||!topic?.id||!answer)return false;
  const payload=writingModule.buildPayload(curTask,topic,answer);
  const pending=[...evaluationRecords(authority)].reverse().find(function(record){
    return (!record.terminal||record.terminal==='completed')&&sameEvaluationRecord(record,payload);
  });
  if(!pending)return false;
  void checkWriting({statusOnlyKey:pending.key,statusOnlyPayload:pending.payload});return true;
}
function enterWriting(previous){
  bindWritingControls();bindReviewControls();
  const restoring=!WRITING_SCREENS.has(previous),inFlight=SUBMISSION||SUBMIT_PREFLIGHT;
  if(restoring&&inFlight&&inFlight.state===S&&writingModule.sameOwner(inFlight.authority,currentOwnerBinding()))inFlight.resumeOnReturn=true;
  let task=writingModule.selectedTaskType(S?.writingTaskType);
  const authority=currentOwnerBinding();
  if(restoring&&authority&&S&&!adaptiveWritingLock()){
    const selection=selectedRecoveryDraft(authority);
    if(selection)task=selectRecoveredDraft(selection,authority)||task;
  }
  setTask(task,{resumeEvaluation:restoring});wrGen();focusWritingRoute('scr8');
}
function clearOwnerWritingDom(){
  const comparison=byId('w_editor_comparison');if(comparison){comparison.hidden=true;comparison.textContent=''}
  clearWritingLearning();
  clearWritingAids();
  byId('w_recovery')?.remove();
  ACTIVE_RECOVERY_DRAFT=null;
  REVIEW_CONTEXT=null;
  RENDERED_TASK_IDENTITY=null;
  const editor=byId('w_editor');
  if(editor){editor.value='';editor.removeAttribute('data-draft-key')}
  const draftStatus=byId('w_draft_status');if(draftStatus){draftStatus.textContent='';delete draftStatus.dataset.state}
  const editorError=byId('w_editor_error');if(editorError){editorError.textContent='';editorError.hidden=true}
  ['w_prompt','rv_crit','rv_err'].forEach(function(id){byId(id)?.replaceChildren()});
  const ring=byId('rv_ring');if(ring){ring.value=0;ring.max=14}
  const scope=byId('rv_scope_notice');if(scope){scope.textContent='';scope.hidden=true}
  const result=byId('rv_result'),failure=byId('rv_error_state');if(result)result.hidden=true;if(failure)failure.hidden=true;
  setTxt('rv_score','—');setTxt('rv_max','из —');setTxt('rv_verdict','Разбор готов');setTxt('rv_sub','');setTxt('rv_status','');setTxt('ai_disclaimer','');
  const savedNotice=byId('rv_saved_notice');if(savedNotice)savedNotice.hidden=true;
  const archiveNotice=byId('rv_archive_notice');if(archiveNotice){archiveNotice.textContent='';archiveNotice.hidden=true}
  const revision=byId('w_revision_panel');if(revision){revision.replaceChildren();revision.hidden=true}
  showOriginal(null);showExpiredOriginal();REVIEW_CACHE.clear();REVISION_LOAD=null;ARCHIVE_RETURN='scr8';
  REVIEW_ACTION='new';
  RETIRE_PENDING=null;setRetirementPending(false);settleWritingConfirmation(false);LAST_LIMIT_STATE={key:null,state:null};
  AMBIGUOUS_REQUEST=null;STORAGE_FULL_REQUEST=null;
}
registerRouteHook(function(id,previous){
  if(previous==='scr8'&&id!=='scr8')clearWritingAids();
  if(previous==='scr12'){stopWritingStatusWatch();clearWritingLearning()}
  WRITING_VIEW_GENERATION++;WRITING_AI_GENERATION++;
  if(id==='scr12'&&previous!=='scr12'&&REVIEW_CONTEXT?.detail&&byId('rv_result')?.hidden===false
    &&capturedAuthorityCurrent(REVIEW_CONTEXT.request)){
    const context={...REVIEW_CONTEXT,request:captureRequest()};REVIEW_CONTEXT=context;
    mountReviewLearning(context.detail,context,context.detail.taskType==='writing_37'?37:38);
  }
  if(previous&&previous!==id&&WRITING_CONFIRMATION)settleWritingConfirmation(false);
  if(previous==='scr12'&&id!=='scr12'){RETIRE_PENDING=null;setRetirementPending(false);showExpiredOriginal()}
  clearTimeout(WR_GEN_TIMER);WR_GEN_TIMER=null;
  if(id==='scr8'){if(previous!=='scr8')WR_GEN_DUPLICATE_DRAIN=0;enterWriting(previous);return}
  if(!WRITING_SCREENS.has(id)){WR_GEN=null;W_SHEET=false;WRITING_PLAN_BINDING=null}
});
registerAuthorityReset(function(authority){
  stopWritingStatusWatch();
  WRITING_VIEW_GENERATION++;WRITING_AI_GENERATION++;clearTimeout(WR_GEN_TIMER);WR_GEN_TIMER=null;WR_GEN=null;
  if(SUBMISSION&&authority?.owner===SUBMISSION.authority.username&&authority?.ownerGeneration===SUBMISSION.authority.generation)SUBMISSION=null;
  if(SUBMIT_PREFLIGHT&&authority?.owner===SUBMIT_PREFLIGHT.authority.username&&authority?.ownerGeneration===SUBMIT_PREFLIGHT.authority.generation)SUBMIT_PREFLIGHT=null;
  if(AMBIGUOUS_REQUEST&&authority?.owner===AMBIGUOUS_REQUEST.authority.username&&authority?.ownerGeneration===AMBIGUOUS_REQUEST.authority.generation)AMBIGUOUS_REQUEST=null;
  if(STORAGE_FULL_REQUEST&&authority?.owner===STORAGE_FULL_REQUEST.authority.username&&authority?.ownerGeneration===STORAGE_FULL_REQUEST.authority.generation)STORAGE_FULL_REQUEST=null;
  /* Keep durable exact-request records across an ordinary session reset. They are partitioned by
     owner generation and are removed only by the central confirmed-account-deletion purge. */
  WR_GEN_DUPLICATE_DRAIN=0;WRITING_PLAN_BINDING=null;
  clearTimeout(DRAFT_ANNOUNCE_TIMER);DRAFT_ANNOUNCE_TIMER=null;W_SHEET=false;clearOwnerWritingDom();
});

export {checkWriting,countWords,launchWritingTask,openWritingAttempt,setTask,wrNext,wrSheet};
