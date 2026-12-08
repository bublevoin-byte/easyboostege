/*
 * Экран «Грамматика» (scr3). Раздел 6.1 ТЗ обещает встроенные грамматические тесты без сети:
 * production service worker заранее кладёт этот lazy chunk и его каталог в install-closure,
 * поэтому первый офлайн-переход работает без того, чтобы каждая сессия разбирала весь каталог.
 * В initial graph остаются только общий Grammar domain, сводка плитки (gSync) и формат таймера,
 * который делят экзамены чтения и аудирования.
 */
import {registerRouteHook} from '../router.js';
import {adaptiveBlockKey,isAdaptiveBlockKey} from '../adaptive-activity-contract.js';
import {illustrationMarkup} from '../aisy-illustrations.js';
import {refreshEntry as refreshGrammarMissionEntry,showRestrictedEntry,leave as leaveGrammarMission,finishForLessonChange,resumeCurrent as resumeGrammarMission} from '../grammar-mission-view.js';
import {createGrammarMissionHistory} from '../grammar-mission-history.js';
import {offlineGrammarMissionContinuation} from '../grammar-mission-offline-continuation.js';
import {grammarInputExampleParts,grammarInputPresentation} from '../grammar-response-format.js';
import {registerVoiceTutorError,voiceTutorButton} from '../voice-tutor-loader.js';
import {
  S,SRV,TOKEN,apiGet,apiIsAuthorityFailure,apiPost,apiResponseOwner,currentOwnerBinding,examModule,gExamFmt,gSync,generateAiContent,grammarModule,
  invalidateLearningAuthority,registerAuthorityReset,registerScreenGenerator,save,setTxt,toast,trWord,ui,
} from '../app.js';
import {prepareLearningActivityRecording,recordCompletedLearningActivity} from '../learning-activity-recorder.js';
import {attachEnglishTextHelp,englishTextHelpMarkup} from '../english-text-help.js';
import {GRAMMAR_CATALOG,getGrammarCatalogRuntime,validateGeneratedGrammarSupplement} from '../grammar-catalog.js';
import {GENERATED_GRAMMAR_REVISION,GRAMMAR_ACTIVE_PRACTICE_TYPES,GRAMMAR_PRACTICE_MODES,GRAMMAR_PREACTIVATION_LEGACY_TOPIC_IDS,GRAMMAR_RECOMMENDATION_VERSION,isBuiltinGrammarDiagnosticId,isGrammarConfusionPair,isGrammarErrorCode,parseGrammarConfusionPair,parseGeneratedGrammarItemReference} from '../grammar-domain-contract.js';
import '../modules/exam.js';

const GRAM_Q=[
 {t:['She ','_____',' already finished her homework.'],o:['have','has','had','is'],a:1,e:'<b>She/he/it</b> — третье лицо, поэтому <b>has</b>.'},
 {t:['I ','_____',' this film before.'],o:['see','saw','have seen','seeing'],a:2,e:'Опыт без времени → <b>have seen</b>.'},
 {t:['They ','_____',' just arrived.'],o:['have','has','did','was'],a:0,e:'<b>They</b> → have; <b>just</b> → Present Perfect.'},
 {t:['','_____',' you ever been to London?'],o:['Did','Have','Was','Are'],a:1,e:'<b>ever</b> + опыт → <b>Have you ever been</b>.'},
 {t:['He ','_____',' not called yet.'],o:['did','has','have','is'],a:1,e:'<b>He</b> → has; <b>yet</b> → Present Perfect.'}
];
let gi=0,gScore=0,gAns=false;
let GQ=GRAM_Q.slice();
/* Имена остаются для совместимости со старым loader-контрактом; production использует Grammar 2.0. */
function renderG(){initGrammar()}
function pickG(){return false}
function nextG(){return false}
async function genGrammar(){
  const owner=currentOwnerBinding();if(!owner)throw new Error('Grammar owner is unavailable');const requestGeneration=++G_SCREEN_GENERATION;
  try{const expectedOwnerHeaders=gExpectedOwnerHeaders(owner),d=await generateAiContent('grammar_quiz',{},expectedOwnerHeaders);
    if(requestGeneration!==G_SCREEN_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return false;
    if(!await gConfirmOwnerResponse(owner,d))return false;if(!Array.isArray(d)||!d.length)throw 0;
    GQ=d.filter(x=>x.options&&x.options.length>=2).map(x=>({t:[x.before||'',' _____ ',x.after||''],o:x.options,a:x.answer||0,e:x.explain||''}));
    if(!GQ.length){GQ=GRAM_Q.slice();throw 0}initGrammar();return true
  }catch(error){if(requestGeneration!==G_SCREEN_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return false;
    if(apiIsAuthorityFailure(error)){await gInvalidateOwner(owner);return false}throw error}}
/* ===== GRAMMAR v2: карта тем ЕГЭ + теория + 2 уровня практики ===== */
const G_GROUPS=GRAMMAR_CATALOG.groups;
const G_TOPICS=GRAMMAR_CATALOG.topics;
const G_BANK=GRAMMAR_CATALOG.bank;
const G_CATALOG_RUNTIME=getGrammarCatalogRuntime(GRAMMAR_CATALOG.version,GRAMMAR_CATALOG.revision);
function gGeneratedItems(t){var raw=(S&&S.gramAi&&S.gramAi[t])||[],groups=new Map(),safe=[];
  raw.forEach(function(entry){var q=entry&&entry.q,reference=parseGeneratedGrammarItemReference(q&&q.voice);
    if(!reference||entry.k!==reference.kind)return;var group=groups.get(reference.groupId)||{c:[],f:[]};group[reference.kind][reference.index-1]=q;groups.set(reference.groupId,group)});
  groups.forEach(function(group){if(!group.c.length||!group.f.length||!Array.from(group.c).every(Boolean)||!Array.from(group.f).every(Boolean))return;
    try{var checked=validateGeneratedGrammarSupplement('grammar_topic_set',group);
      checked.c.forEach(function(q){safe.push({k:'c',q:q,voice:q.voice})});checked.f.forEach(function(q){safe.push({k:'f',q:q,voice:q.voice})})}catch(error){}});
  return safe}
function gAddressableItem(t,id,catalogRuntime=G_CATALOG_RUNTIME){var entry=catalogRuntime&&catalogRuntime.getItem(id),builtin=entry&&entry.topicId===t?{q:entry.item,t:entry.topicId,k:entry.kind}:null;if(builtin)return builtin;
  var generated=gGeneratedItems(t).find(function(entry){return entry.q.id===id});return generated?{q:generated.q,t:t,k:generated.q.type,source:'generated'}:null}
function gRunnerCatalogRuntime(runtime){return{catalogBank:runtime.catalog.bank,catalogTopics:runtime.catalog.topics,catalogRuntime:runtime}}
/* --- состояние: S.gram = {tid:{masteryVersion,stage,reviewStep,eligibleAt,ok,err,...}} --- */
let GS=null;
let G_TASK_TOKEN=0,G_TARGET_REQUEST_GENERATION=0,G_EXAM_GENERATION=0,G_TOPIC_GENERATION=0,G_SCREEN_GENERATION=0,G_VIEW_GENERATION=0,G_TARGET_PENDING=false;
function gSameOwner(left,right){return Boolean(left&&right&&left.username===right.username&&left.generation===right.generation)}
function gExpectedOwnerHeaders(owner){return{'X-EasyBoost-Expected-Owner':owner.username}}
function gInvalidateOwner(owner){return invalidateLearningAuthority({owner:owner.username,ownerGeneration:owner.generation})}
async function gConfirmOwnerResponse(owner,payload){if(apiResponseOwner(payload)===owner.username)return true;await gInvalidateOwner(owner);return false}
function gArea(){return document.getElementById('g_area')}
function gIllustration(scene,size='small',className='aisy-learning-feedback-art'){return typeof illustrationMarkup==='function'?illustrationMarkup(scene,{size:size,className:className}):''}
function gDock(){return document.getElementById('g_action_dock')}
function gSetPrimaryAction(label,handler,disabled=false){var dock=gDock();if(!dock)return;
  if(!label){dock.replaceChildren();dock.hidden=true;return}
  dock.hidden=false;dock.innerHTML='<button id="g_primary_action" type="button" class="aisy-button grammar-primary" aria-label="'+ui.escapeHtml(label)+'" '
    +(disabled?'disabled aria-disabled="true" ':'')+'onclick="'+handler+'">'+ui.escapeHtml(label)+'</button>'}
function gEnablePrimaryAction(enabled=true){var action=document.getElementById('g_primary_action');if(!action)return;
  action.disabled=!enabled;action.setAttribute('aria-disabled',String(!enabled))}
function gFocus(id){var target=document.getElementById(id),area=gArea();if(!target)return;
  if(area)area.scrollTop=0;target.focus({preventScroll:true});
  if(area&&typeof target.getBoundingClientRect==='function'&&typeof area.getBoundingClientRect==='function'&&typeof target.scrollIntoView==='function'){
    var targetBox=target.getBoundingClientRect(),areaBox=area.getBoundingClientRect();
    if(targetBox.top<areaBox.top||targetBox.bottom>areaBox.bottom)target.scrollIntoView({block:'nearest',inline:'nearest'})}}
function gSetHeader(title,eyebrow){G_VIEW_GENERATION+=1;var heading=document.getElementById('g_header_title');if(heading)heading.innerHTML=gLanguageParts(title||'Грамматика');var label=document.querySelector('#scr3 .grammar-route__eyebrow');if(label)label.textContent=eyebrow||'Практика · бумажный маршрут'}
function gSetProgress(label,value,summary){var percent=Math.max(0,Math.min(100,Math.round(Number(value)||0))),bar=document.getElementById('g_bar'),track=bar&&bar.parentElement;
  setTxt('g_sumline',summary);if(bar)bar.style.width=Math.max(2,percent)+'%';if(track){track.setAttribute('aria-label',label);track.setAttribute('aria-valuenow',String(percent))}}
function gVoiceRegistrationCurrent(owner,viewGeneration,session,taskToken){return Boolean(owner&&viewGeneration===G_VIEW_GENERATION&&gSameOwner(owner,currentOwnerBinding())
  &&(!session||GS===session&&GS.uiToken===taskToken&&GS.phase==='explain'))}
function gRegisterVoiceError(details,slotId,owner,viewGeneration,session=null,taskToken=null){if(!owner)return;
  registerVoiceTutorError(details,{owner:owner.username},function(){return gVoiceRegistrationCurrent(owner,viewGeneration,session,taskToken)}).then(function(recorded){if(!recorded||!gVoiceRegistrationCurrent(owner,viewGeneration,session,taskToken))return;
    var slot=document.getElementById(slotId);if(slot)slot.innerHTML=voiceTutorButton(recorded)
  }).catch(function(error){if(gVoiceRegistrationCurrent(owner,viewGeneration,session,taskToken)&&apiIsAuthorityFailure(error))return gInvalidateOwner(owner)})}
function gRenderNetworkState(){var state=document.getElementById('g_network_state');if(!state)return;
  var offline=typeof navigator!=='undefined'&&navigator.onLine===false;state.hidden=!offline;
  state.textContent=offline?'Без сети: сохранённые темы и текущий подход доступны. Новая точечная рекомендация потребует подключения.':''}
var G_EVIDENCE_WRITES=new WeakMap();
function gEvidence(activityId,startedAt=Date.now()){return{id:crypto.randomUUID(),activityId:activityId,startedAt:startedAt,reported:false,score:0,maxScore:0,sources:{},helpUsed:false,ownerBinding:currentOwnerBinding()}}
function gReportEvidence(evidence,metadata,durationMs){if(!evidence)return Promise.resolve({recorded:false});if(evidence.reported)return Promise.resolve({recorded:true});
  var pending=G_EVIDENCE_WRITES.get(evidence);if(pending)return pending;
  if(!Number.isFinite(evidence.durationMs))evidence.durationMs=Number.isFinite(durationMs)?Math.max(0,durationMs):Math.max(0,Date.now()-evidence.startedAt);
  var write=recordCompletedLearningActivity({id:evidence.id,module:'grammar',activityId:evidence.activityId,
    score:evidence.score,maxScore:Math.max(1,evidence.maxScore),durationMs:evidence.durationMs,metadata:metadata},{ownerBinding:evidence.ownerBinding,planBlockKey:evidence.planBlockKey})
    .then(function(result){evidence.reported=result?.recorded===true;return result})
    .catch(function(){return{recorded:false,reason:'storage_error'}})
    .finally(function(){G_EVIDENCE_WRITES.delete(evidence)});
  G_EVIDENCE_WRITES.set(evidence,write);return write}
function gEvidenceSource(evidence,fallback){var sources=Object.keys((evidence&&evidence.sources)||{});
  if(sources.length>1)return'mixed';if(sources[0]==='generated')return'generated';if(sources[0]==='builtin')return'builtin';return fallback||'builtin'}
function gTrackEvidenceSource(evidence,item){if(!evidence)return;var source=item&&item.source==='generated'?'generated':'builtin';evidence.sources[source]=true}
function gIsPracticeSession(){return Boolean(GS&&GS.sessionId&&(GS.mode==='rev'||GRAMMAR_PRACTICE_MODES.includes(GS.practiceMode)))}
function gMarkHelp(topic,affectsMastery=true,answerDisclosed=false){if(!GS)return;GS.helpUsed=true;var countsForMastery=answerDisclosed||(affectsMastery&&!GS.answerCommitted);
  if(affectsMastery&&!GS.answerCommitted)GS.answerAssisted=true;
  if(GS.mode==='rev'){var activityId=grammarModule.activityId(topic,'spaced_review');
    if(countsForMastery){GS.helpActivities[topic]=true;GS.helpActivities[activityId]=true}
    var evidence=GS.evidence[activityId];if(evidence)evidence.helpUsed=true}
  else if(countsForMastery)GS.masteryAssisted=true;
  if(gIsPracticeSession())gPersistRunner()}
function gChoiceIds(it){return it&&['c','c2','choice'].includes(it.k)?grammarModule.choiceOptionIds(it.q):null}
function gValidChoiceOrder(order,ids){return Array.isArray(order)&&order.length===ids.length&&new Set(order).size===ids.length&&order.every(function(id){return ids.includes(id)})}
function gEnsureChoiceOrder(it,index){var ids=gChoiceIds(it);if(!ids)return null;if(!gValidChoiceOrder(it.optionIdsInOrder,ids)){
    it.optionIdsInOrder=grammarModule.choiceOptionOrder(it.q,String(GS.sessionId||GS.startedAt||'grammar')+':'+index+':'+it.q.id)}return it.optionIdsInOrder}
function gReviewSnapshot(){if(!GS||GS.mode!=='rev'||!gSameOwner(GS.owner,currentOwnerBinding()))return null;
  return{schema:'grammar-review-runner-v1',owner:{...GS.owner},sessionId:GS.sessionId,catalogVersion:GS.catalogVersion,catalogRevision:GS.catalogRevision,
    queue:GS.queue.map(function(item,index){var order=gEnsureChoiceOrder(item,index);return{id:item.q.id,topicId:item.t,transfer:false,...(order?{optionIdsInOrder:order.slice()}:{})}}),revT:GS.revT.slice(),i:GS.i,ok:GS.ok,done:GS.done,
    phase:GS.phase||'question',selectedChoice:Number.isInteger(GS.selectedChoice)?GS.selectedChoice:null,selectedOptionId:GS.selectedOptionId||null,draftAnswer:String(GS.draftAnswer||'').slice(0,500),
    startedAt:GS.startedAt,finishedAt:GS.finishedAt||null,source:GS.source,helpUsed:Boolean(GS.helpUsed),answerAssisted:Boolean(GS.answerAssisted),
    errT:{...GS.errT},helpActivities:{...GS.helpActivities},errorReasons:{...GS.errorReasons},confusionPairs:{...GS.confusionPairs},
    independentErrors:JSON.parse(JSON.stringify(GS.independentErrors||{})),itemOutcomes:JSON.parse(JSON.stringify(GS.itemOutcomes||[])),
    evidence:JSON.parse(JSON.stringify(GS.evidence)),completionEntries:GS.completionEntries?JSON.parse(JSON.stringify(GS.completionEntries)):null,
    completionResult:GS.phase==='result'?JSON.parse(JSON.stringify(GS.completionResult)):null};
}
function gRestoreReview(snapshot){
  var owner=currentOwnerBinding(),runtime=getGrammarCatalogRuntime(snapshot.catalogVersion,snapshot.catalogRevision),topics=snapshot.revT,raw=snapshot.queue;
  var phases=['question','selected','explain','advance','completion_pending','result'],finishing=['completion_pending','result'].includes(snapshot.phase);
  var releasedOwnerFormat=!snapshot.owner&&Boolean(snapshot.ownerBinding);
  if(!gSameOwner(snapshot.owner||snapshot.ownerBinding,owner)||!runtime||!Array.isArray(topics)||!topics.length||topics.length>20||new Set(topics).size!==topics.length||topics.some(function(topic){return!Number.isInteger(topic)||!G_TOPICS[topic]})
    ||!Array.isArray(raw)||raw.length<1||raw.length>400||!phases.includes(snapshot.phase)||!Number.isInteger(snapshot.i)||snapshot.i<0||snapshot.i>raw.length
    ||!Number.isInteger(snapshot.done)||snapshot.done<0||snapshot.done>raw.length||!Number.isInteger(snapshot.ok)||snapshot.ok<0||snapshot.ok>snapshot.done
    ||snapshot.done!==(snapshot.phase==='explain'?snapshot.i+1:snapshot.i)||(finishing&&snapshot.i!==raw.length)||(!finishing&&snapshot.phase!=='advance'&&snapshot.i>=raw.length)
    ||typeof snapshot.sessionId!=='string'||!/^[0-9a-f-]{36}$/iu.test(snapshot.sessionId)||!Number.isFinite(snapshot.startedAt)||snapshot.startedAt<=0)return null;
  var queue=[];
  for(var entry of raw){if(!entry||!topics.includes(entry.topicId)||entry.transfer)return null;var found=gAddressableItem(entry.topicId,entry.id,runtime);if(!found)return null;
    var restoredItem={k:found.k,q:found.q,t:entry.topicId,voice:found.q.voice||null,source:found.source||'builtin'},optionIds=gChoiceIds(restoredItem);
    if(optionIds){if(entry.optionIdsInOrder!=null&&!gValidChoiceOrder(entry.optionIdsInOrder,optionIds))return null;
      restoredItem.optionIdsInOrder=entry.optionIdsInOrder?entry.optionIdsInOrder.slice():optionIds.slice()}
    else if(entry.optionIdsInOrder!=null)return null;queue.push(restoredItem)}
  if(grammarModule.queueSource(queue)!==snapshot.source)return null;
  var outcomes=snapshot.itemOutcomes;
  if(!Array.isArray(outcomes)||outcomes.length!==snapshot.done||outcomes.some(function(outcome,index){return!outcome||outcome.id!==queue[index].q.id||typeof outcome.correct!=='boolean'})
    ||outcomes.filter(function(outcome){return outcome.correct}).length!==snapshot.ok)return null;
  var evidence={};
  for(var [activityId,value] of Object.entries(snapshot.evidence||{})){
    if(!topics.some(function(topic){return grammarModule.activityId(topic,'spaced_review')===activityId})||!value||typeof value.id!=='string'||!/^[0-9a-f-]{36}$/iu.test(value.id)
      ||value.activityId!==activityId||value.startedAt!==snapshot.startedAt||!Number.isInteger(value.score)||!Number.isInteger(value.maxScore)||value.score<0||value.score>value.maxScore||value.maxScore>snapshot.done)return null;
    evidence[activityId]={...value,reported:value.reported===true,ownerBinding:owner};
  }
  var selectedItem=queue[snapshot.i]||null,selectedIds=gChoiceIds(selectedItem),selectedOptionId=null,selectedChoice=null;
  if(selectedIds){if(snapshot.selectedOptionId!=null){if(typeof snapshot.selectedOptionId!=='string'||!selectedIds.includes(snapshot.selectedOptionId))return null;
      selectedOptionId=snapshot.selectedOptionId;selectedChoice=selectedIds.indexOf(selectedOptionId);
      if(snapshot.selectedChoice!=null&&snapshot.selectedChoice!==selectedChoice)return null}
    else if(Number.isInteger(snapshot.selectedChoice)&&snapshot.selectedChoice>=0&&snapshot.selectedChoice<selectedIds.length){
      selectedChoice=snapshot.selectedChoice;selectedOptionId=selectedIds[selectedChoice]}}
  else if(snapshot.selectedOptionId!=null)return null;
  var state={mode:'rev',owner:owner,sessionId:snapshot.sessionId,catalogVersion:snapshot.catalogVersion,catalogRevision:snapshot.catalogRevision,...gRunnerCatalogRuntime(runtime),
    revT:topics.slice(),queue:queue,i:snapshot.i,ok:snapshot.ok,done:snapshot.done,phase:snapshot.phase==='advance'?'question':snapshot.phase,
    selectedChoice:selectedChoice,selectedOptionId:selectedOptionId,draftAnswer:String(snapshot.draftAnswer||'').slice(0,500),
    startedAt:snapshot.startedAt,finishedAt:releasedOwnerFormat&&finishing?Math.max(snapshot.startedAt,Date.now()):snapshot.finishedAt,source:snapshot.source,helpUsed:Boolean(snapshot.helpUsed),answerCommitted:snapshot.phase==='explain',answerAssisted:Boolean(snapshot.answerAssisted),
    errT:{...(snapshot.errT||{})},helpActivities:{...(snapshot.helpActivities||{})},errorReasons:{...(snapshot.errorReasons||{})},confusionPairs:{...(snapshot.confusionPairs||{})},
    independentErrors:gSafeMixedIndependentErrors(snapshot.independentErrors,topics,runtime),itemOutcomes:JSON.parse(JSON.stringify(outcomes)),evidence:evidence};
  if(finishing){var entries=snapshot.completionEntries;
    if(!Number.isFinite(state.finishedAt)||state.finishedAt<snapshot.startedAt||!Array.isArray(entries)||entries.length!==topics.length||entries.some(function(entry,index){
      var event=entry&&entry.event,topic=topics[index],activityId=grammarModule.activityId(topic,'spaced_review');
      return entry?.topicId!==topic||!event||event.type!=='review_completed'||typeof event.id!=='string'||!/^[0-9a-f-]{36}$/iu.test(event.id)
        ||event.passed!==!state.errT[topic]||event.assisted!==Boolean(state.helpActivities[topic]||state.helpActivities[activityId])
        ||event.source!==gEvidenceSource(state.evidence[activityId],state.source)||!Number.isSafeInteger(event.expectedRevision)||event.expectedRevision<0
        ||!['not_started','learning','learned','confirmed','stable'].includes(event.expectedStage)||!Number.isInteger(event.expectedReviewStep)||event.expectedReviewStep<0||event.expectedReviewStep>5
        ||JSON.stringify(event.independentError||null)!==JSON.stringify(state.errT[topic]&&state.independentErrors[topic]||null);
    })||new Set(entries.map(function(entry){return entry.event.id})).size!==entries.length)return null;
    state.completionEntries=JSON.parse(JSON.stringify(entries));
    if(snapshot.phase==='result'){if(!snapshot.completionResult||typeof snapshot.completionResult!=='object')return null;state.completionResult=JSON.parse(JSON.stringify(snapshot.completionResult))}
  }
  return state;
}
function gRunnerSnapshot(){if(GS?.mode==='rev')return gReviewSnapshot();if(!gIsPracticeSession())return null;return{
  schema:'grammar-runner-v6',catalogVersion:GS.catalogVersion||GRAMMAR_CATALOG.version,catalogRevision:GS.catalogRevision||GRAMMAR_CATALOG.revision,sessionId:GS.sessionId,topicId:GS.t,scope:GS.scope||'topic',mode:GS.practiceMode,
  queue:GS.queue.map(function(item,index){var order=gEnsureChoiceOrder(item,index);return{id:item.q.id,topicId:item.t||GS.t,transfer:Boolean(item.transfer),...(order?{optionIdsInOrder:order.slice()}:{})}}),i:GS.i,ok:GS.ok,done:GS.done,
  source:GS.source,helpUsed:Boolean(GS.helpUsed),masteryAssisted:Boolean(GS.masteryAssisted),phase:GS.phase||'question',selectedChoice:Number.isInteger(GS.selectedChoice)?GS.selectedChoice:null,selectedOptionId:GS.selectedOptionId||null,draftAnswer:String(GS.draftAnswer||'').slice(0,500),
  answerAssisted:Boolean(GS.answerAssisted),errorReasons:{...(GS.errorReasons||{})},confusionPairs:{...(GS.confusionPairs||{})},independentErrors:JSON.parse(JSON.stringify(GS.independentErrors||{})),types:{...(GS.types||{})},typeScores:JSON.parse(JSON.stringify(GS.typeScores||{})),
  reservedItemIds:(GS.reservedItemIds||[]).slice(0,32),itemOutcomes:JSON.parse(JSON.stringify(GS.itemOutcomes||[])),evidence:JSON.parse(JSON.stringify(GS.evidence)),recommendation:GS.recommendation?JSON.parse(JSON.stringify(GS.recommendation)):null,completionEvent:GS.completionEvent?JSON.parse(JSON.stringify(GS.completionEvent)):null,
}}
function gPersistRunner(){var snapshot=gRunnerSnapshot();if(!snapshot||!S)return false;S.grammarRunner=snapshot;return save()}
function gClearRunner(){if(!S||S.grammarRunner==null)return;S.grammarRunner=null;save()}
function gSafeRunnerScores(value){var result={};GRAMMAR_ACTIVE_PRACTICE_TYPES.forEach(function(type){var score=value&&value[type];
  if(!score)return;var total=Number(score.total),correct=Number(score.correct);if(Number.isInteger(total)&&Number.isInteger(correct)&&total>=0&&total<=40&&correct>=0&&correct<=total)result[type]={correct:correct,total:total}});return result}
function gSafeRunnerFlags(value){var result={};GRAMMAR_ACTIVE_PRACTICE_TYPES.forEach(function(type){if(value&&value[type]===true)result[type]=true});return result}
function gSafeRunnerErrors(value,t){var candidate=value&&value[t];return isGrammarErrorCode(candidate)?{[t]:candidate}:{}}
function gSafeRunnerPairs(value,t){var candidate=parseGrammarConfusionPair(value&&value[t]);return candidate?{[t]:candidate}:{}}
function gSafeRecommendation(value,t,catalogVersion,catalogRevision){var pointer=value&&value.pointer,itemIds=value&&value.itemIds,completionToken=value&&value.completionToken;if(!pointer||pointer.version!==GRAMMAR_RECOMMENDATION_VERSION||pointer.catalogVersion!==catalogVersion||pointer.catalogRevision!==catalogRevision||pointer.topicId!==t||!isGrammarErrorCode(pointer.errorCode)||(pointer.confusionPair!=null&&!isGrammarConfusionPair(pointer.confusionPair))||!Number.isInteger(pointer.masteryRevision)||pointer.masteryRevision<0||(pointer.eligibleAt!=null&&(!Number.isFinite(pointer.eligibleAt)||pointer.eligibleAt<0))||typeof pointer.earlyPractice!=='boolean'||!/^[0-9a-f]{64}$/u.test(pointer.stateFingerprint)||!/^[0-9a-f]{64}$/u.test(pointer.ref)||!Array.isArray(itemIds)||itemIds.length!==8||new Set(itemIds).size!==8||itemIds.some(function(id){return typeof id!=='string'||!id})||!/^[A-Za-z0-9_-]{43}$/u.test(String(completionToken||'')))return null;
  return{pointer:{version:pointer.version,catalogVersion:pointer.catalogVersion,catalogRevision:pointer.catalogRevision,topicId:pointer.topicId,errorCode:pointer.errorCode,confusionPair:pointer.confusionPair||null,masteryRevision:pointer.masteryRevision,eligibleAt:pointer.eligibleAt==null?null:pointer.eligibleAt,earlyPractice:pointer.earlyPractice,stateFingerprint:pointer.stateFingerprint,ref:pointer.ref},itemIds:itemIds.slice(),completionToken:completionToken}}
function gExactIndependentError(t,itemId,diagnosticId,reason,pair,legacy=false,catalogRuntime=G_CATALOG_RUNTIME){var found=gAddressableItem(t,itemId,catalogRuntime);if(!found||found.source==='generated'||!isGrammarErrorCode(reason))return null;
  var normalizedPair=pair==null?null:parseGrammarConfusionPair(pair);if(pair!=null&&!normalizedPair)return null;
  if(legacy){var legacyReason=['f','input'].includes(found.k)?'word_or_verb_form':'construction_choice';
    if(legacyReason!==reason||normalizedPair!==null)return null;
    return{itemId:itemId,diagnosticId:null,reason:reason,confusionPair:null}}
  var diagnostic=Array.isArray(found.q.diagnostics)?found.q.diagnostics.find(function(candidate){return candidate&&candidate.id===diagnosticId}):null;
  if(diagnostic){if(diagnostic.errorCode!==reason||(diagnostic.confusionPair||null)!==normalizedPair)return null}
  else{var expectedReason=found.q.errorSkill||(['f','input'].includes(found.k)?'word_or_verb_form':'construction_choice');
    var expectedPair=found.q.confusionPair||null;if(diagnosticId!=null||expectedReason!==reason||expectedPair!==normalizedPair)return null}
  return{itemId:itemId,diagnosticId:diagnosticId==null?null:diagnosticId,reason:reason,confusionPair:normalizedPair}}
function gSafeIndependentErrors(value,t,legacy,catalogRuntime=G_CATALOG_RUNTIME){var candidate=value&&value[t];if(!candidate||typeof candidate!=='object'||Array.isArray(candidate))return{};
  var exact=gExactIndependentError(t,String(candidate.itemId||''),candidate.diagnosticId==null?null:String(candidate.diagnosticId),String(candidate.reason||''),candidate.confusionPair==null?null:String(candidate.confusionPair),legacy,catalogRuntime);
  return exact?{[t]:exact}:{}}
function gSafeMixedIndependentErrors(value,topics,catalogRuntime=G_CATALOG_RUNTIME){var result={};if(!value||typeof value!=='object'||Array.isArray(value))return result;
  topics.forEach(function(topic){var safe=gSafeIndependentErrors(value,topic,false,catalogRuntime);if(safe[topic])result[topic]=safe[topic]});return result}
function gSafeRunnerOutcomes(value,queue,done,active,scope){if(!Array.isArray(value)||value.length!==done)return null;var outcomes=[],legacyAttempts=new Map();
  for(var index=0;index<value.length;index++){var raw=value[index],item=queue[index],type=item&&item.k==='f'?'input':item&&['c','c2'].includes(item.k)?'choice':item&&item.k;
    if(!raw||!item||raw.id!==item.q.id||raw.type!==type||typeof raw.transfer!=='boolean'||raw.transfer!==Boolean(item.transfer)||typeof raw.correct!=='boolean')return null;
    var diagnosticId=raw.diagnosticId==null?null:String(raw.diagnosticId),errorCode=raw.errorCode==null?null:String(raw.errorCode),confusionPair=raw.confusionPair==null?null:String(raw.confusionPair),transferStatus=raw.transferStatus==null?null:String(raw.transferStatus);
    var unclassified=active&&type!=='choice'&&item.q.diagnosticModel==='text-triage-v2'
      &&diagnosticId===null&&errorCode===null&&confusionPair===null&&transferStatus===null;
    if(raw.correct?(errorCode!==null||confusionPair!==null):!unclassified&&!isGrammarErrorCode(errorCode))return null;
    if(confusionPair!==null&&!isGrammarConfusionPair(confusionPair))return null;
    var generated=item&&item.source==='generated',revision=raw.revision==null?null:Number(raw.revision),provenance=raw.source==null?null:String(raw.source);
    if(generated?(revision!==GENERATED_GRAMMAR_REVISION||provenance!=='generated'):(revision!==null||provenance!==null))return null;
    if(transferStatus!==null&&(transferStatus!=='due_next_session'||raw.correct||(active&&!raw.transfer)))return null;
    if(diagnosticId!==null&&!isBuiltinGrammarDiagnosticId(diagnosticId))return null;
    if(active?((type==='choice'&&!raw.correct&&diagnosticId===null)||((type!=='choice'||raw.correct)&&diagnosticId!==null))
      :(diagnosticId!==null||raw.transfer||confusionPair!==null))return null;
    if(!active){var attempt=(legacyAttempts.get(raw.id)||0)+1;legacyAttempts.set(raw.id,attempt);
      if(attempt>2||(attempt===1&&transferStatus!==null)||(attempt===2&&((raw.correct&&transferStatus!==null)||(!raw.correct&&transferStatus!=='due_next_session'))))return null}
    var topicId=Number(raw.topicId);if(scope==='mixed'&&topicId!==item.t||scope!=='mixed'&&raw.topicId!=null)return null;
    outcomes.push({id:raw.id,...(scope==='mixed'?{topicId:topicId}:{}),type:type,transfer:raw.transfer,correct:raw.correct,diagnosticId:diagnosticId,errorCode:errorCode,confusionPair:confusionPair,transferStatus:transferStatus,
      ...(generated?{source:'generated',revision:GENERATED_GRAMMAR_REVISION}:{})})}
  return outcomes}
function gSafeRunnerEvidence(value,t,mode,source){var activityId=grammarModule.activityId(t,mode),id=String(value&&value.id||''),startedAt=Number(value&&value.startedAt);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(id))return gEvidence(activityId);
  var sources=source==='mixed'?{builtin:true,generated:true}:source==='generated'?{generated:true}:{builtin:true};
  return{id:id,activityId:activityId,startedAt:Number.isFinite(startedAt)&&startedAt>=0?startedAt:Date.now(),reported:value?.reported===true,score:0,maxScore:0,sources:sources,helpUsed:Boolean(value&&value.helpUsed),ownerBinding:currentOwnerBinding(),...(Number.isFinite(value?.durationMs)&&value.durationMs>=0?{durationMs:value.durationMs}:{}),
    ...(value?.planBlockKey&&gSameOwner(value.ownerBinding,currentOwnerBinding())&&isAdaptiveBlockKey(value.planBlockKey)?{planBlockKey:value.planBlockKey}:{})}}
function gSafeCompletionEvent(value,state){if(!value||typeof value!=='object'||Array.isArray(value))return null;var allowed=['type','id','assisted','source','completedTypes','typeScores','session','independentError','independentErrors','expectedRevision','expectedStage','expectedReviewStep'];
  if(Object.keys(value).some(function(key){return!allowed.includes(key)}))return null;
  var completedTypes=Object.keys(state.types||{}),session=value.session,expectedItems=state.itemOutcomes,expectedMixedErrors=gMixedIndependentErrorList(state),expectedTopics=gMixedTopicIds(state),expectations=session&&session.topicExpectations;
  if(value.type!=='session_completed'||value.id!==state.sessionId||value.source!==state.source||value.assisted!==state.masteryAssisted
    ||!Array.isArray(value.completedTypes)||JSON.stringify([...value.completedTypes].sort())!==JSON.stringify([...completedTypes].sort())
    ||GRAMMAR_ACTIVE_PRACTICE_TYPES.some(function(type){return JSON.stringify(value.typeScores&&value.typeScores[type]||null)!==JSON.stringify(state.typeScores&&state.typeScores[type]||null)})||!session||session.id!==state.sessionId||session.scope!==state.scope||session.mode!==state.practiceMode||session.source!==state.source
    ||!session.catalog||session.catalog.version!==state.catalogVersion||session.catalog.revision!==state.catalogRevision
    ||JSON.stringify(session.items)!==JSON.stringify(expectedItems)||session.startedAt!==state.evidence.startedAt||session.assisted!==state.masteryAssisted
    ||JSON.stringify(value.independentError||null)!==JSON.stringify(state.scope==='mixed'?null:state.independentErrors[state.t]||null)
    ||JSON.stringify(value.independentErrors||null)!==JSON.stringify(state.scope==='mixed'&&expectedMixedErrors.length?expectedMixedErrors:null)
    ||JSON.stringify(session.recommendation||null)!==JSON.stringify(state.practiceMode==='targeted_practice'?state.recommendation:null)
    ||(state.scope==='mixed'&&(!Array.isArray(expectations)||expectations.length!==expectedTopics.length||expectations.some(function(item,index){return!item||item.topicId!==expectedTopics[index]||!Number.isSafeInteger(item.expectedRevision)||!['not_started','learning','learned','confirmed','stable'].includes(item.expectedStage)||!Number.isInteger(item.expectedReviewStep)||item.expectedReviewStep<0||item.expectedReviewStep>5})||!expectations.some(function(item){return item.topicId===state.t&&item.expectedRevision===value.expectedRevision&&item.expectedStage===value.expectedStage&&item.expectedReviewStep===value.expectedReviewStep})))
    ||(state.scope!=='mixed'&&session.topicExpectations!=null)
    ||!Number.isSafeInteger(value.expectedRevision)||!['not_started','learning','learned','confirmed','stable'].includes(value.expectedStage)||!Number.isInteger(value.expectedReviewStep)||value.expectedReviewStep<0||value.expectedReviewStep>5)return null;
  return JSON.parse(JSON.stringify(value))}
function gSelectedQueueHasExactTransfers(queue){return queue.every(function(item,index){if(!item.transfer)return true;var original=queue[index-1];return Boolean(original&&!original.transfer&&original.t===item.t&&original.k===item.k&&original.q.transferPair===item.q.transferPair)})}
function gRestoreRunner(){var snapshot=S&&S.grammarRunner;if(snapshot?.schema==='grammar-review-runner-v1')return gRestoreReview(snapshot);if(!snapshot||!['grammar-runner-v4','grammar-runner-v5','grammar-runner-v6'].includes(snapshot.schema))return null;
  var t=Number(snapshot.topicId),queueRaw=Array.isArray(snapshot.queue)?snapshot.queue:[];
  var sessionId=String(snapshot.sessionId||''),ok=Number(snapshot.ok),done=Number(snapshot.done),practiceMode=String(snapshot.mode||'');
  var phase=String(snapshot.phase||'question'),completionPending=phase==='completion_pending';
  var terminalAdvance=phase==='advance'&&snapshot.i===queueRaw.length;
  var scope=practiceMode==='mixed_practice'?'mixed':'topic',active=practiceMode!=='legacy_practice'&&GRAMMAR_PRACTICE_MODES.includes(practiceMode),source=String(snapshot.source||'');
  var resolvedRuntime=getGrammarCatalogRuntime(snapshot.catalogVersion,snapshot.catalogRevision);if(!resolvedRuntime)return null;
  var currentCatalog=resolvedRuntime===G_CATALOG_RUNTIME,catalogLevels=resolvedRuntime.catalog.bank[t];
  var catalogHasActivePractice=grammarModule.hasActivePractice(catalogLevels),currentHasActivePractice=grammarModule.hasActivePractice(G_BANK[t]);
  var activatedLegacy=!active&&!catalogHasActivePractice&&currentHasActivePractice&&!currentCatalog&&GRAMMAR_PREACTIVATION_LEGACY_TOPIC_IDS.includes(t);
  if(!GRAMMAR_PRACTICE_MODES.includes(practiceMode)||(snapshot.scope!=null&&snapshot.scope!==scope)||active&&!catalogHasActivePractice||!active&&currentHasActivePractice&&!activatedLegacy
    ||!['builtin','mixed','generated'].includes(source)||(source!=='builtin'&&!snapshot.masteryAssisted)
    ||!G_TOPICS[t]||queueRaw.length<1||queueRaw.length>(active?32:16)||!Number.isInteger(snapshot.i)||snapshot.i<0||snapshot.i>queueRaw.length||(!completionPending&&!terminalAdvance&&snapshot.i>=queueRaw.length)||(completionPending&&snapshot.i!==queueRaw.length)
    ||!['question','selected','explain','advance','completion_pending'].includes(phase)
    ||(phase==='explain'?done!==snapshot.i+1:done!==snapshot.i)
    ||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(sessionId)
    ||!Number.isInteger(ok)||!Number.isInteger(done)||ok<0||done<0||ok>done||done>32)return null;
  var seen=new Set(),queue=[];
  for(var raw of queueRaw){var itemTopic=scope==='mixed'?Number(raw&&raw.topicId):t,found=gAddressableItem(itemTopic,raw&&raw.id,resolvedRuntime);if(!found||(active&&seen.has(raw.id))||(activatedLegacy&&found.source!=='generated'&&!resolvedRuntime.hasLegacyItem(found.q.id)))return null;seen.add(raw.id);
    if(!active&&raw.transfer)return null;var restoredItem={k:found.k,q:found.q,t:itemTopic,voice:found.q.voice||null,source:found.source||'builtin',transfer:Boolean(raw.transfer)};
    var optionIds=gChoiceIds(restoredItem);if(optionIds){if(snapshot.schema==='grammar-runner-v6'&&!gValidChoiceOrder(raw.optionIdsInOrder,optionIds))return null;
      restoredItem.optionIdsInOrder=snapshot.schema==='grammar-runner-v6'?raw.optionIdsInOrder.slice():optionIds.slice()}
    else if(snapshot.schema==='grammar-runner-v6'&&raw.optionIdsInOrder!=null)return null;queue.push(restoredItem)}
  if(scope==='mixed'){var mixedOriginals=queue.filter(function(item){return!item.transfer}),mixedTypes=Object.fromEntries(GRAMMAR_ACTIVE_PRACTICE_TYPES.map(function(type){return[type,mixedOriginals.filter(function(item){return item.k===type}).length]})),mixedTopics=new Map();
    mixedOriginals.forEach(function(item){mixedTopics.set(item.t,(mixedTopics.get(item.t)||0)+1)});if(mixedOriginals.length!==16||Object.values(mixedTypes).some(function(count){return count!==4})||mixedTopics.size<8||Math.max(...mixedTopics.values())>2||source!=='builtin'||!gSelectedQueueHasExactTransfers(queue))return null}
  var recommendation=practiceMode==='targeted_practice'?gSafeRecommendation(snapshot.recommendation,t,snapshot.catalogVersion,snapshot.catalogRevision):null;
  if(practiceMode==='targeted_practice'){var expectedTargeted=recommendation&&grammarModule.buildTargetedPracticeQueue(resolvedRuntime.catalog.bank,recommendation.pointer,{seed:recommendation.pointer.ref}),targetedOriginals=queue.filter(function(item){return!item.transfer});
    if(!recommendation||targetedOriginals.length!==8||source!=='builtin'||queue.some(function(item){return item.t!==t})||JSON.stringify(targetedOriginals.map(function(item){return item.q.id}))!==JSON.stringify(expectedTargeted.map(function(item){return item.q.id}))||JSON.stringify(recommendation.itemIds)!==JSON.stringify(targetedOriginals.map(function(item){return item.q.id}))||!gSelectedQueueHasExactTransfers(queue))return null}
  if(grammarModule.queueSource(queue)!==source)return null;
  var evidence=gSafeRunnerEvidence(snapshot.evidence,t,practiceMode,source);
  var itemOutcomes=gSafeRunnerOutcomes(snapshot.itemOutcomes,queue,done,active,scope);if(!itemOutcomes)return null;
  var selectedItem=queue[snapshot.i]||null,selectedIds=gChoiceIds(selectedItem),selectedOptionId=null,selectedChoice=null;
  if(selectedIds){if(snapshot.schema==='grammar-runner-v6'){
      if(snapshot.selectedOptionId!=null){if(typeof snapshot.selectedOptionId!=='string'||!selectedIds.includes(snapshot.selectedOptionId))return null;
        selectedOptionId=snapshot.selectedOptionId;selectedChoice=selectedIds.indexOf(selectedOptionId);
        if(snapshot.selectedChoice!=null&&snapshot.selectedChoice!==selectedChoice)return null}
      else if(snapshot.selectedChoice!=null)return null
    }else if(Number.isInteger(snapshot.selectedChoice)&&snapshot.selectedChoice>=0&&snapshot.selectedChoice<selectedIds.length){
      selectedChoice=snapshot.selectedChoice;selectedOptionId=selectedIds[selectedChoice]}}
  else if(snapshot.schema==='grammar-runner-v6'&&(snapshot.selectedOptionId!=null||snapshot.selectedChoice!=null))return null;
  var restored={activeRunner:active,practiceMode:practiceMode,scope:scope,catalogVersion:snapshot.catalogVersion,catalogRevision:snapshot.catalogRevision,...gRunnerCatalogRuntime(resolvedRuntime),sessionId:sessionId,t:t,queue:queue,i:snapshot.i,ok:ok,done:done,
    source:source,helpUsed:Boolean(snapshot.helpUsed),masteryAssisted:Boolean(snapshot.masteryAssisted),answerCommitted:false,answerAssisted:Boolean(snapshot.answerAssisted),selectedChoice:selectedChoice,selectedOptionId:selectedOptionId,draftAnswer:String(snapshot.draftAnswer||'').slice(0,500),
    phase:phase,errorReasons:scope==='mixed'?{}:gSafeRunnerErrors(snapshot.errorReasons,t),confusionPairs:scope==='mixed'?{}:gSafeRunnerPairs(snapshot.confusionPairs,t),independentErrors:scope==='mixed'?gSafeMixedIndependentErrors(snapshot.independentErrors,[...new Set(queue.map(function(item){return item.t}))],resolvedRuntime):gSafeIndependentErrors(snapshot.independentErrors,t,!active,resolvedRuntime),types:gSafeRunnerFlags(snapshot.types),
    typeScores:gSafeRunnerScores(snapshot.typeScores),reservedItemIds:active?[...seen]:Array.isArray(snapshot.reservedItemIds)?snapshot.reservedItemIds.filter(function(id){return Boolean(gAddressableItem(t,id,resolvedRuntime))}).slice(0,32):[...seen],itemOutcomes:itemOutcomes,evidence:evidence,recommendation:recommendation};
  if(restored.phase==='advance')restored.phase='question';
  if(restored.phase==='completion_pending'&&Object.keys(restored.types).length){restored.completionEvent=gSafeCompletionEvent(snapshot.completionEvent,restored);if(!restored.completionEvent)return null}
  return restored}
function gRec(t){S.grammarMastery=S.grammarMastery||{};return S.grammarMastery[t]||(S.grammarMastery[t]=grammarModule.migrateMasteryRecord())}
function gSetRec(t,record){S.grammarMastery=S.grammarMastery||{};S.grammarMastery[t]=record;return record}
function gMasteryExpectation(record){return{expectedRevision:record.masteryRevision,expectedStage:record.stage,expectedReviewStep:record.reviewStep}}
function gMixedTopicIds(session){return[...new Set((session.itemOutcomes||[]).filter(function(item){return!item.transfer}).map(function(item){return Number(item.topicId)}).filter(Number.isInteger))]}
function gMixedIndependentErrorList(session){return gMixedTopicIds(session).flatMap(function(topic){var error=session.independentErrors&&session.independentErrors[topic];return error?[{topicId:topic,...error}]:[]})}
function gMasteryOutcomes(result){return result&&Array.isArray(result.results)?result.results:[result]}
function gMasteryDurable(result,event,topicId){
  var syncedRecord=S&&S.grammarMastery&&S.grammarMastery[topicId];
  return grammarModule.completionEventIsDurable({record:syncedRecord,event:event,result:result})
}
function gMasteryProvisional(result){return result===false||Boolean(result&&result.queued===true)}
function gMasteryUnsaved(result){return Boolean(result&&result.queued===false)||gMasteryOutcomes(result).some(function(item){return Boolean(item&&item.conflict)})}
function gMasteryPersistenceLine(result){
  if(gMasteryProvisional(result))return'Сохранено на устройстве, статус обновится после синхронизации';
  if(!gMasteryUnsaved(result))return'';
  if(result&&result.code==='GRAMMAR_MASTERY_QUEUE_FULL')return'Подключитесь для синхронизации: результат не записан';
  if(result&&result.code==='GRAMMAR_MASTERY_QUEUE_LOCK_UNAVAILABLE')return'Безопасное сохранение недоступно: повторите подход в поддерживаемом браузере';
  if(result&&result.code==='GRAMMAR_MASTERY_QUEUE_WRITE_FAILED')return'Не удалось безопасно сохранить результат: освободите место и повторите подход';
  if(result&&result.code==='GRAMMAR_MASTERY_OWNER_CHANGED')return'Аккаунт изменился: войдите снова и повторите синхронизацию';
  if(result&&result.code==='GRAMMAR_MASTERY_OWNER_DELETED')return'Аккаунт удалён: результат нельзя сохранить';
  return'Результат не записан: прогресс изменился, обновите раздел и повторите подход'
}
async function gSubmitMasteryEvent(topicId,event){
  if(!window.EasyBoostSync||typeof window.EasyBoostSync.saveGrammarMasteryEvent!=='function')return false;
  var capturedOwner=currentOwnerBinding(),capturedState=S;
  var response=await window.EasyBoostSync.saveGrammarMasteryEvent(topicId,event);
  if(S!==capturedState||!gSameOwner(capturedOwner,currentOwnerBinding()))return{queued:false,code:'GRAMMAR_MASTERY_OWNER_CHANGED'};
  if(response&&Array.isArray(response.results))response.results.forEach(function(item){if(Number.isInteger(item&&item.topicId)&&item.record)gSetRec(item.topicId,item.record)});
  var result=response&&Array.isArray(response.results)?response.results.find(function(item){return item&&item.eventId===event.id}):response;
  if(result&&result.record)gSetRec(topicId,result.record);
  return event&&event.session&&['mixed_practice','exam_19_24'].includes(event.session.mode)&&response?response:result
}
async function gSubmitMasteryBatch(entries){
  if(!window.EasyBoostSync||typeof window.EasyBoostSync.saveGrammarMasteryEvents!=='function'){
    if(entries.length!==1)return false;
    var single=await gSubmitMasteryEvent(entries[0].topicId,entries[0].event);return single&&single.eventId?{results:[single]}:single
  }
  var capturedOwner=currentOwnerBinding(),capturedState=S;
  var result=await window.EasyBoostSync.saveGrammarMasteryEvents(entries);
  if(S!==capturedState||!gSameOwner(capturedOwner,currentOwnerBinding()))return{queued:false,code:'GRAMMAR_MASTERY_OWNER_CHANGED'};
  if(result&&Array.isArray(result.results)){var byId=new Map(result.results.map(function(item){return[item&&item.eventId,item]}));
    entries.forEach(function(entry){var item=byId.get(entry.event.id);if(item&&item.record)gSetRec(entry.topicId,item.record)})}
  return result
}
function gAnim(){var card=document.getElementById('g_card');if(!card||!card.classList)return;
  card.classList.add('aisy-paper-transition');card.classList.remove('grammar-paper-enter');requestAnimationFrame(function(){card.classList.add('grammar-paper-enter')})}
function gStatusChip(record){var view=grammarModule.masteryView(record);
  var state=view.due?'due':view.participated?'learning':view.stage,label=view.due?view.nextLabel:view.label;
  return '<span class="grammar-status" data-state="'+state+'">'+ui.escapeHtml(label)+'</span>'}
function gLanguageParts(value){return String(value??'').split(/(-?[A-Za-z][A-Za-z0-9'-]*(?:\s+[A-Za-z][A-Za-z0-9'-]*)*)/gu)
  .map(function(part){return /[A-Za-z]/u.test(part)?'<span lang="en">'+ui.escapeHtml(part)+'</span>':ui.escapeHtml(part)}).join('')}
function gRichLanguageParts(value){return String(value??'').split(/(<\/?b>|<br\s*\/?>)/giu)
  .map(function(part){return /^<\/?b>$|^<br\s*\/?>$/iu.test(part)?part:gLanguageParts(part)}).join('')}
function gDateLine(view){if(view.due)return view.nextLabel;
  if(view.eligibleAt!=null)return 'следующая проверка '+new Date(view.eligibleAt).toLocaleDateString('ru-RU',{day:'numeric',month:'short'});
  return view.nextLabel}
function gReviewNextLine(view,failed,now){if(!failed||view.eligibleAt!=null&&view.eligibleAt>now)return gDateLine(view);
  return 'Следующее повторение доступно сейчас (обучающий подход)'}
function gRegressionLine(view){if(!view.regressionReason)return'';
  return '<p class="grammar-regression">Снова в работе: '+ui.escapeHtml(grammarModule.regressionReasonLabel(view.regressionReason))+'</p>'}
function gMasteryQueueAvailable(required){return !window.EasyBoostSync||typeof window.EasyBoostSync.canQueueGrammarMasteryEvent!=='function'||window.EasyBoostSync.canQueueGrammarMasteryEvent(required||1)}
function gShowMasteryQueueFull(){var area=document.getElementById('g_area');if(!area)return;
  gSetHeader('Нужна синхронизация','Грамматика · состояние');area.innerHTML='<section class="grammar-view"><div class="grammar-paper grammar-state" role="alert">'+gIllustration('recovery','small','aisy-learning-state-art')+'<h2 class="grammar-title">Подключитесь для синхронизации</h2><p class="grammar-copy">Очередь результатов заполнена. После синхронизации можно продолжить тренировку.</p></div></section>';gSetPrimaryAction('К темам','gMap()')}
function initGrammar(){if(document.body.dataset.learningAccess==='grammar-only'){void showRestrictedEntry();return}if(!S)return;void prepareLearningActivityRecording().catch(()=>{});gRenderNetworkState();gSync();GS=gRestoreRunner();if(GS){gResume();return}if(gRestoreExamRunner())return;var discarded=Boolean(S.grammarRunner);if(discarded){S.grammarRunner=null;save()}gMap();
  if(discarded){var status=document.getElementById('g_network_state');if(status){status.hidden=false;status.textContent='Сохранённый подход устарел или относится к другому аккаунту. Начните новый подход.'}}}
/* Обработчик разметки не может присвоить переменную модуля, поэтому сброс темы — функция. */
function gToThemes(){var preservePending=Boolean(S?.grammarRunner&&(GS?.phase==='completion_pending'||GS?.mode==='rev'&&Object.values(GS.evidence).some(function(evidence){return !evidence.reported})));GS=null;if(!preservePending)gClearRunner();gMap()}
function gRetryPendingCompletion(){var snapshot=S&&S.grammarRunner;if(!snapshot||snapshot.phase!=='completion_pending'&&!(snapshot.schema==='grammar-review-runner-v1'&&snapshot.phase==='result'&&Object.values(snapshot.evidence||{}).some(function(evidence){return evidence.reported!==true}))&&!(snapshot.schema==='grammar-exam-runner-v1'&&snapshot.completionPending))return false;
  if(snapshot.schema==='grammar-exam-runner-v1'){if(EX?.completionPending)void gExamCheck();else gRestoreExamRunner();return true}
  var pending=gRestoreRunner();if(!pending){gRenderCompletionPending();return true}GS=pending;gResume();return true}
function gMap(){var area=gArea();if(!area)return;
  gSetHeader('Грамматика','Практика · 20 тем');gRenderNetworkState();
  var due=gDue(),dashboard=examModule.grammarDashboard(S.grammarMastery||{},{now:Date.now()});
  var secured=(dashboard.stageCounts.confirmed||0)+(dashboard.stageCounts.stable||0);
  var weakLabels=dashboard.weakErrorTypes.slice(0,3).map(function(item){return grammarModule.regressionReasonLabel(item.errorCode)});
  var recommendation=due.length
    ?{title:'Пора повторить',reason:due.length+' '+(due.length===1?'тема ждёт':due.length<5?'темы ждут':'тем ждут')+' проверки памяти',label:'Начать повторение',handler:'gChooseMapAction(2)'}
    :weakLabels.length
      ?{title:'Точечная практика',reason:'Актуальный фокус: '+weakLabels[0],label:'Подобрать задания',handler:'gChooseMapAction(4)'}
      :{title:'Смешанная практика',reason:'16 заданий по разным темам без подсказки раздела',label:'Начать практику',handler:'gChooseMapAction(3)'};
  var h='<div class="grammar-view">'
    +'<section class="grammar-paper grammar-paper--hero grammar-recommendation aisy-learning-intro" aria-labelledby="g_catalog_title"><div class="aisy-learning-intro__copy">'
    +'<h2 id="g_catalog_title" class="grammar-title" tabindex="-1">'+ui.escapeHtml(recommendation.title)+'</h2>'
    +'<p class="grammar-copy">'+ui.escapeHtml(recommendation.reason)+'</p><div class="grammar-recommendation__meta">'
    +'<span class="grammar-data-pill">≈ 10–15 минут</span><span class="grammar-data-pill">Следующий шаг</span></div></div>'+gIllustration('grammar','section','aisy-learning-intro__art')+'</section>'
    +'<section data-grammar-dashboard role="status" class="grammar-paper grammar-dashboard" aria-label="Сводка освоения грамматики">'
    +'<h2 class="grammar-title">20 тем грамматики</h2>'
    +'<p class="grammar-copy">Подтверждено или устойчиво: '+secured+' · На повторение: '+dashboard.dueTopicIds.length+'</p>'
    +'<div class="grammar-dashboard__metrics"><span class="grammar-data-pill">Устойчиво: '+dashboard.stageCounts.stable+'</span>'
    +'<span class="grammar-data-pill">Слабые места: '+ui.escapeHtml(weakLabels.length?weakLabels.join(' · '):'пока не выявлены')+'</span></div></section>'
    +'<section aria-labelledby="g_routes_title"><h2 id="g_routes_title" class="grammar-section-title">Режимы практики</h2><div class="grammar-route-list">'
    +'<button type="button" class="aisy-choice grammar-route-card" onclick="gChooseMapAction(1)"><strong>Экзамен · задания 19–24</strong><small>'+((S.exam19||{}).n?'Лучший результат: '+S.exam19.best+' из 6':'Текст с пропусками, без подсказок')+'</small></button>'
    +(due.length?'<button type="button" class="aisy-choice grammar-route-card" onclick="gChooseMapAction(2)"><strong>Повторение по сроку</strong><small>'+due.length+' тем ждут проверки памяти</small></button>':'')
    +'<button type="button" class="aisy-choice grammar-route-card" onclick="gChooseMapAction(3)"><strong>Смешанная практика</strong><small>Все четыре типа задания · 16 вопросов</small></button>'
    +'<button type="button" class="aisy-choice grammar-route-card" onclick="gChooseMapAction(4)"><strong>Точечная практика</strong><small>8 заданий по актуальной слабости</small></button>'
    +(gLastResult()?'<button type="button" class="aisy-choice grammar-route-card" id="g_legacy_result_entry"><strong>Последний результат</strong><small>Открыть сохранённый подход</small></button>':'')
    +'<button type="button" class="aisy-choice grammar-route-card" id="g_mission_history_entry"><strong>История миссий</strong><small>Свои ответы и разбор сохранённой версии</small></button></div></section>';
  G_GROUPS.forEach(function(group){
    h+='<section aria-labelledby="g_group_'+group.ids[0]+'"><h2 id="g_group_'+group.ids[0]+'" class="grammar-section-title">'+ui.escapeHtml(group.n)+'</h2><div class="grammar-topic-list">';
    group.ids.forEach(function(t){var record=gRec(t),topic=G_TOPICS[t],view=grammarModule.masteryView(record);
      var pct=view.stage==='learning'?Math.max(view.progress,Math.min(39,Math.round(record.stats.advancedStreak/4*40))):view.progress;
      var stats=record.stats.correct+record.stats.errors>0?'Верно '+record.stats.correct+' · ошибок '+record.stats.errors+' · ':'';
      h+='<button type="button" class="aisy-choice grammar-topic" onclick="gOpen('+t+')">'
        +'<span class="grammar-topic__head"><strong>'+gLanguageParts(topic.n)+'</strong>'+gStatusChip(record)+'</span>'
        +'<span class="grammar-topic__progress" role="progressbar" aria-label="Освоение темы" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct+'" aria-valuetext="Освоено '+pct+' процентов"><span style="--grammar-progress:'+pct+'%"></span></span>'
        +'<small class="grammar-topic__stats">'+stats+ui.escapeHtml(gDateLine(view))+'</small>'+gRegressionLine(view)+'</button>'});
    h+='</div></section>'});
  area.innerHTML=h+'</div>';document.getElementById('g_legacy_result_entry')?.addEventListener('click',gOpenLastResult);document.getElementById('g_mission_history_entry')?.addEventListener('click',gHistory);setTxt('g_today','20 тем'+(due.length?' · '+due.length+' на повторение':''));
  gSetProgress('Устойчиво освоенные темы',Math.round((dashboard.stageCounts.stable||0)/20*100),'Устойчиво освоено '+dashboard.stageCounts.stable+' из 20 тем');
  gSetPrimaryAction(recommendation.label,recommendation.handler);gFocus('g_catalog_title');void refreshGrammarMissionEntry()}
function gHistory(){const area=gArea();if(!area)return;gSetHeader('История миссий','Грамматика · мои ответы');
  setTxt('g_sumline','Сохранённые ответы и разборы твоих миссий');setTxt('g_today','Мои результаты');
  const track=document.querySelector('#scr3 .grammar-route__progress');if(track){track.hidden=true;track.setAttribute('aria-hidden','true')}
  const root=document.createElement('section');root.className='grammar-view grammar-paper';area.replaceChildren(root);
  gSetPrimaryAction('К темам','gMap()');const history=createGrammarMissionHistory(root,{visible:()=>gArea()?.contains(root)&&document.getElementById('scr3')?.classList.contains('on')});
  void history.load({reset:true})}
let G_LESSON_CHOICE=null;
async function gChooseLesson(action){
  const area=gArea();if(!area)return;
  const view=G_VIEW_GENERATION,owner=currentOwnerBinding();
  const inspection=await window.EasyBoostGrammarMissionOutbox?.inspect();
  if(view!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
  if(!inspection){action();return}
  if(!inspection.ok){gLessonChangeMessage('Не удалось проверить сохранённую миссию. Повтори попытку.');return}
  if(inspection.issueIntent){
    G_LESSON_CHOICE=null;
    const existing=area.querySelector('[data-gm-change]');existing?.remove();
    const panel=document.createElement('section');panel.className='grammar-paper gm-lesson-change';panel.dataset.gmChange='';
    panel.innerHTML='<h2 class="grammar-title">Сначала восстановим выдачу миссии</h2><p class="grammar-copy">Начало этой попытки уже сохранено. Проверим именно её ответ сервера перед новым занятием.</p><div class="gm-lesson-change__actions"><button type="button" class="aisy-choice">Восстановить миссию</button><button type="button" class="gm-secondary">Отмена</button></div>';
    area.querySelector('.grammar-view')?.prepend(panel);
    panel.querySelector('.aisy-choice')?.addEventListener('click',()=>{panel.remove();resumeGrammarMission()});
    panel.querySelector('.gm-secondary')?.addEventListener('click',()=>panel.remove());
    panel.querySelector('button')?.focus();return;
  }
  if(!inspection.active){action();return}
  G_LESSON_CHOICE=action;
  area.querySelector('[data-gm-change]')?.remove();
  const panel=document.createElement('section');panel.className='grammar-paper gm-lesson-change';panel.dataset.gmChange='';
  panel.innerHTML='<h2 class="grammar-title">Сначала сохраним текущую миссию</h2><p class="grammar-copy">Можно продолжить с того же места или завершить частично. После записи результата откроется выбранное занятие.</p><div class="gm-lesson-change__actions"><button type="button" class="aisy-choice" data-gm-change-action="continue">Продолжить текущее</button><button type="button" class="aisy-choice" data-gm-change-action="partial">Завершить частично и начать новое</button><button type="button" class="gm-secondary" data-gm-change-action="cancel">Отмена</button></div><p class="grammar-copy" data-gm-change-message role="alert"></p>';
  area.querySelector('.grammar-view')?.prepend(panel);
  panel.querySelector('[data-gm-change-action="continue"]').addEventListener('click',()=>{panel.remove();resumeGrammarMission()});
  panel.querySelector('[data-gm-change-action="cancel"]').addEventListener('click',()=>{G_LESSON_CHOICE=null;panel.remove()});
  panel.querySelector('[data-gm-change-action="partial"]').addEventListener('click',async(event)=>{
    const button=event.currentTarget;
    const message=panel.querySelector('[data-gm-change-message]');
    const currentPanel=()=>panel.isConnected&&view===G_VIEW_GENERATION&&gSameOwner(owner,currentOwnerBinding());
    button.disabled=true;
    try{const result=await finishForLessonChange();
      if(!currentPanel())return;
      if(!result.ok){message.textContent=result.message;return}
      panel.remove();const next=G_LESSON_CHOICE;G_LESSON_CHOICE=null;next?.()}
    catch(_){if(currentPanel())message.textContent='Не удалось сохранить частичный результат. Текущая миссия осталась открыта.'}
    finally{button.disabled=false}
  });
  panel.querySelector('button')?.focus();
}
function gLessonChangeMessage(message){const area=gArea();if(!area)return;let slot=area.querySelector('[data-gm-change-message]');
  if(!slot){slot=document.createElement('p');slot.className='grammar-copy';slot.dataset.gmChangeMessage='';slot.setAttribute('role','alert');area.querySelector('.grammar-view')?.prepend(slot)}
  slot.textContent=message}
function gOpen(t){void gChooseLesson(()=>gTheory(t,true))}
function gChooseMapAction(kind){const actions={1:gExam,2:gReview,3:gStartMixed,4:gStartTargeted};
  if(actions[kind])void gChooseLesson(actions[kind])}
function gTheory(t,fromMap){var area=gArea();if(!area)return;if(!fromMap)gMarkHelp(t);var topic=(GS&&GS.catalogTopics||G_TOPICS)[t]||G_TOPICS[t];
  gSetHeader(topic.n,'Грамматика · правило');
  area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-paper--hero" aria-labelledby="g_theory_title">'
    +gIllustration('explain')+'<div class="grammar-task-head"><p class="grammar-label">Правило</p>'+gStatusChip(gRec(t))+'</div>'
    +'<h2 id="g_theory_title" class="grammar-title" tabindex="-1">'+gLanguageParts(topic.n)+'</h2>'
    +'<p class="grammar-copy">'+gRichLanguageParts(topic.th)+'</p></section>'
    +'<button type="button" class="aisy-button aisy-button--secondary grammar-secondary" onclick="gMap()">К каталогу тем</button></div>';
  gSetPrimaryAction(fromMap?'Начать практику':'Продолжить практику',fromMap?'gStart('+t+')':'gResume()');gFocus('g_theory_title');gAnim('win','.32s')}
function gShuffle(a){return grammarModule.shuffled(a)}
function gBankEff(t){var b=G_BANK[t]||{};var ai=gGeneratedItems(t);
  return grammarModule.effectiveBank(b,ai)}
function gLvl2(t){return grammarModule.levelTwo(gBankEff(t),t)}
function gDue(){return grammarModule.dueTopics(S.grammarMastery)}
function gStart(t,planBlockKey=null){if(gRetryPendingCompletion())return false;if(!gMasteryQueueAvailable()){gShowMasteryQueueFull();return false}var e=gBankEff(t),r=gRec(t);
  var active=grammarModule.hasActivePractice(G_BANK[t]),sessionId=crypto.randomUUID();
  var queue=active?grammarModule.buildActiveTopicQueue(G_BANK[t],t,GRAMMAR_CATALOG.version+':'+t+':'+sessionId):grammarModule.buildTopicQueue(e,t,r);
  var practiceMode=active?'topic_practice':'legacy_practice',queueSource=grammarModule.queueSource(queue);
  GS={activeRunner:active,practiceMode:practiceMode,catalogVersion:GRAMMAR_CATALOG.version,catalogRevision:GRAMMAR_CATALOG.revision,...gRunnerCatalogRuntime(G_CATALOG_RUNTIME),sessionId:sessionId,t:t,queue:queue,i:0,ok:0,done:0,source:queueSource,helpUsed:false,masteryAssisted:queueSource!=='builtin',answerCommitted:false,answerAssisted:false,phase:'question',reservedItemIds:queue.map(function(item){return item.q.id}),itemOutcomes:[],errorReasons:{},confusionPairs:{},independentErrors:{},types:{},typeScores:{},evidence:gEvidence(grammarModule.activityId(t,practiceMode))};
  if(planBlockKey)GS.evidence.planBlockKey=planBlockKey;
  const previous=S.grammarRunner,persisted=gPersistRunner();
  if(planBlockKey&&!persisted){S.grammarRunner=previous;GS=gRestoreRunner();return false}
  gRenderQ();gGen(t);return true}
function gOpenPlanRunner({adaptiveBinding=null,authorityCurrent=null},open){
  if(!adaptiveBinding)return open(null);
  const key=adaptiveBlockKey(adaptiveBinding),owner=currentOwnerBinding();
  if(!key||!owner)return false;
  return window.EasyBoostSync.withOwnerIncarnationLock({owner:owner.username,ownerGeneration:owner.generation},()=>{
    if(authorityCurrent&&authorityCurrent()!==true)return false;
    const saved=window.EasyBoostStore.loadLocal(owner.username,owner.generation,{restoreListeningReviewHistory:false}).grammarRunner;
    if(saved?.evidence?.planBlockKey===key&&gSameOwner(saved.evidence.ownerBinding,owner)
      &&JSON.stringify(saved)!==JSON.stringify(S.grammarRunner)){
      if(EX?.iv)clearInterval(EX.iv);
      GS=null;EX=null;S.grammarRunner=saved;
    }
    return open(key);
  }).then(opened=>opened===true);
}
function launchGrammarPractice(topicId,contentRef,options={}){
  if(contentRef!=='builtin:grammar:topic:'+topicId||!G_TOPICS[topicId]||!currentOwnerBinding())return false;
  return gOpenPlanRunner(options,key=>{
    if(key&&S?.grammarRunner?.evidence?.planBlockKey===key){
      const runner=GS?.evidence?.planBlockKey===key?GS:gRestoreRunner();
      if(runner?.t===topicId&&runner.evidence.planBlockKey===key
        &&gSameOwner(runner.evidence.ownerBinding,currentOwnerBinding())){
        GS=runner;gResume();return true;
      }
    }
    return gStart(topicId,key);
  });
}
function gStartMixed(){if(gRetryPendingCompletion())return;if(!gMasteryQueueAvailable()){gShowMasteryQueueFull();return}var sessionId=crypto.randomUUID();
  var queue=grammarModule.buildMixedPracticeQueue(G_BANK,S.grammarMastery||{},{seed:GRAMMAR_CATALOG.version+':mixed:'+sessionId,now:Date.now()});if(queue.length!==16){gMap();return}
  var t=queue[0].t;GS={activeRunner:true,practiceMode:'mixed_practice',scope:'mixed',catalogVersion:GRAMMAR_CATALOG.version,catalogRevision:GRAMMAR_CATALOG.revision,...gRunnerCatalogRuntime(G_CATALOG_RUNTIME),sessionId:sessionId,t:t,queue:queue,i:0,ok:0,done:0,source:'builtin',helpUsed:false,masteryAssisted:false,answerCommitted:false,answerAssisted:false,phase:'question',reservedItemIds:queue.map(function(item){return item.q.id}),itemOutcomes:[],errorReasons:{},confusionPairs:{},independentErrors:{},types:{},typeScores:{},evidence:gEvidence(grammarModule.activityId(t,'mixed_practice'))};
  gPersistRunner();gRenderQ()}
function gTargetedUnavailable(){var area=gArea();if(!area)return;var offline=typeof navigator!=='undefined'&&navigator.onLine===false;
  gSetHeader('Точечная практика','Грамматика · рекомендация');
  area.innerHTML='<div class="grammar-view"><section class="grammar-paper grammar-state" role="alert">'+gIllustration('recovery','small','aisy-learning-state-art')
    +'<h2 id="g_targeted_error_title" class="grammar-title" tabindex="-1">'+(offline?'Для точечного подхода нужна сеть':'Рекомендацию не удалось подтвердить')+'</h2>'
    +'<p class="grammar-copy">'+(offline?'Подключитесь к сети и повторите. Каталог и сохранённые подходы доступны без подключения.':'Повторите запрос. Мы не начнём подход, пока сервер не подтвердит владельца и актуальную рекомендацию.')+'</p></section></div>';
  gSetPrimaryAction('Повторить','gStartTargeted()');gFocus('g_targeted_error_title')}
async function gStartTargeted(){if(G_TARGET_PENDING||gRetryPendingCompletion())return;if(!gMasteryQueueAvailable()){gShowMasteryQueueFull();return}
  var owner=currentOwnerBinding(),area=gArea();if(!owner||typeof navigator!=='undefined'&&navigator.onLine===false){gTargetedUnavailable();return}
  G_TARGET_PENDING=true;var requestGeneration=++G_TARGET_REQUEST_GENERATION;
  gSetHeader('Подбираем задания','Грамматика · рекомендация');
  if(area)area.innerHTML='<div class="grammar-view"><section class="grammar-paper grammar-state" role="status" aria-live="polite">'+gIllustration('thinking','small','aisy-learning-state-art')+'<span class="ebstate-spin" aria-hidden="true"></span><h2 class="grammar-title">Собираем точечный подход…</h2><p class="grammar-copy">Проверяем актуальную слабость и восемь подходящих заданий.</p></section></div>';
  gSetPrimaryAction(null);
  var expectedOwnerHeaders=gExpectedOwnerHeaders(owner);
  try{var issued=await apiGet('/api/v1/grammar/recommendation',{headers:expectedOwnerHeaders});
    if(requestGeneration!==G_TARGET_REQUEST_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(!await gConfirmOwnerResponse(owner,issued))return;
    var recommendation=issued&&issued.recommendation;
    var resolved=await apiPost('/api/v1/grammar/recommendation/resolve',{pointer:recommendation&&recommendation.pointer},expectedOwnerHeaders),pointer=resolved&&resolved.recommendation&&resolved.recommendation.pointer;
    if(requestGeneration!==G_TARGET_REQUEST_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(!await gConfirmOwnerResponse(owner,resolved))return;
    if(!pointer||JSON.stringify(pointer)!==JSON.stringify(recommendation.pointer)||!resolved.catalog||resolved.catalog.version!==GRAMMAR_CATALOG.version||resolved.catalog.revision!==GRAMMAR_CATALOG.revision||!/^[A-Za-z0-9_-]{43}$/u.test(String(resolved.completionToken||'')))throw new Error('GRAMMAR_RECOMMENDATION_INVALID');
    var expected=grammarModule.buildTargetedPracticeQueue(G_BANK,pointer,{seed:pointer.ref}),ids=Array.isArray(resolved.itemIds)?resolved.itemIds:[];
    if(expected.length!==8||JSON.stringify(expected.map(function(item){return item.q.id}))!==JSON.stringify(ids))throw new Error('GRAMMAR_RECOMMENDATION_INVALID');
    var sessionId=crypto.randomUUID(),t=pointer.topicId;GS={activeRunner:true,practiceMode:'targeted_practice',scope:'topic',catalogVersion:GRAMMAR_CATALOG.version,catalogRevision:GRAMMAR_CATALOG.revision,...gRunnerCatalogRuntime(G_CATALOG_RUNTIME),sessionId:sessionId,t:t,queue:expected,i:0,ok:0,done:0,source:'builtin',helpUsed:false,masteryAssisted:false,answerCommitted:false,answerAssisted:false,phase:'question',selectedChoice:null,draftAnswer:'',reservedItemIds:ids.slice(),itemOutcomes:[],errorReasons:{},confusionPairs:{},independentErrors:{},types:{},typeScores:{},recommendation:{pointer:pointer,itemIds:ids.slice(),completionToken:resolved.completionToken},evidence:gEvidence(grammarModule.activityId(t,'targeted_practice'))};
    gPersistRunner();gRenderQ()}catch(error){if(requestGeneration!==G_TARGET_REQUEST_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(apiIsAuthorityFailure(error)){await gInvalidateOwner(owner);return}gTargetedUnavailable()}
  finally{if(requestGeneration===G_TARGET_REQUEST_GENERATION)G_TARGET_PENDING=false}}
function gResume(){if(!GS){gMap();return}if(GS.phase==='completion_pending'||GS.mode==='rev'&&GS.phase==='result'){gRenderCompletionPending();gFinish();return}if(GS.phase==='explain'){gExplain(GS.queue[GS.i],null,true);return}gRenderQ(true)}
function gReview(){if(gRetryPendingCompletion())return;var due=gDue();if(!due.length){gMap();return}if(!gMasteryQueueAvailable(due.length)){gShowMasteryQueueFull();return}
  var items=[];
  due.forEach(function(t){items=items.concat(gShuffle(gLvl2(t)).slice(0,2))});
  var queue=gShuffle(items);
  GS={mode:'rev',owner:currentOwnerBinding(),sessionId:crypto.randomUUID(),catalogVersion:GRAMMAR_CATALOG.version,catalogRevision:GRAMMAR_CATALOG.revision,...gRunnerCatalogRuntime(G_CATALOG_RUNTIME),revT:due.slice(),queue:queue,i:0,ok:0,done:0,errT:{},startedAt:Date.now(),source:grammarModule.queueSource(queue),helpUsed:false,answerCommitted:false,answerAssisted:false,phase:'question',selectedChoice:null,draftAnswer:'',itemOutcomes:[],errorReasons:{},independentErrors:{},helpActivities:{},evidence:{}};
  gPersistRunner();gRenderQ()}
function gProgressLine(){if(!GS)return;var total=Math.max(1,GS.queue.length),current=Math.min(total,GS.done+1),percent=Math.round(GS.done/total*100);
  setTxt('g_today',current+' / '+total+' в подходе');gSetProgress('Завершено заданий в подходе',percent,'Завершено '+GS.done+' из '+total+' заданий')}
function gTaskCurrent(token){return Boolean(GS&&GS.uiToken===Number(token)&&GS.queue[GS.i])}
function gRenderQ(preserveAnswerState){var area=gArea();if(!area||!GS)return;gProgressLine();
  attachEnglishTextHelp(area,function(word,context){var current=GS?.queue?.[GS.i];if(!current||GS.answerCommitted)return;
    gMarkHelp(current.t||GS.t);void trWord(word,context)});
  var it=GS.queue[GS.i];if(!it){gFinish();return}
  GS.answerCommitted=false;if(!preserveAnswerState){GS.answerAssisted=false;GS.selectedChoice=null;GS.selectedOptionId=null;GS.draftAnswer=''}
  var isChoice=['c','c2','choice'].includes(it.k);
  var optionIds=isChoice?grammarModule.choiceOptionIds(it.q):null,optionOrder=isChoice?gEnsureChoiceOrder(it,GS.i):null;
  if(!isChoice||!optionIds.includes(GS.selectedOptionId)||GS.selectedChoice!==optionIds.indexOf(GS.selectedOptionId)){
    GS.selectedChoice=null;GS.selectedOptionId=null}
  GS.phase=GS.selectedOptionId?'selected':'question';GS.uiToken=++G_TASK_TOKEN;if(gIsPracticeSession())gPersistRunner();
  var token=GS.uiToken,t=it.t||GS.t,topic=(GS.catalogTopics||G_TOPICS)[t]||G_TOPICS[t],mixed=GS.scope==='mixed',hiddenTopic=mixed||GS.practiceMode==='targeted_practice';
  var labels={choice:'УРОВЕНЬ 1 · ВЫБОР',input:'УРОВЕНЬ 2 · ВВОД',correction:'УРОВЕНЬ 3 · ИСПРАВЛЕНИЕ',transform:'УРОВЕНЬ 4 · ПРЕОБРАЗОВАНИЕ'};
  var level=it.transfer?'ТРАНСФЕР · '+(labels[it.k]||'НОВОЕ ЗАДАНИЕ'):(labels[it.k]||(it.k==='c'?'УРОВЕНЬ 1 · ВЫБОР':'УРОВЕНЬ 2 · КАК НА ЕГЭ'));
  gSetHeader('Задание '+Math.min(GS.done+1,GS.queue.length)+' из '+GS.queue.length,mixed?'Грамматика · смешанный подход':GS.practiceMode==='targeted_practice'?'Грамматика · точечный подход':'Грамматика · '+topic.n);
  var head='<div class="grammar-task-head"><p class="grammar-label" data-grammar-level="'+ui.escapeHtml(it.k)+'">'+ui.escapeHtml(GS.mode==='rev'?'Повторение':level)+'</p>'
    +(hiddenTopic?'':'<button id="g_rule_btn" type="button" class="aisy-button aisy-button--secondary grammar-rule-button" onclick="gTheory('+t+')">Правило</button>')+'</div>';
  var context=mixed?'Смешанная практика · определи правило сам':GS.practiceMode==='targeted_practice'?'Точечная практика · определи правило сам':topic.n;
  if(isChoice){var question=it.q;
    var sentenceContext=question.t[0]+' _____ '+question.t[1];
    var sentenceText=question.t[0]+'   '+question.t[1];
    var sentenceHtml='<span lang="en">'+ui.escapeHtml(question.t[0])+'</span><span class="aisy-sr-only"> пропуск </span><span class="grammar-gap" aria-hidden="true">&nbsp;&nbsp;&nbsp;</span><span lang="en">'+ui.escapeHtml(question.t[1])+'</span>';
    area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-paper--hero" aria-labelledby="g_task_title">'+head
      +'<p class="grammar-copy">'+gLanguageParts(context)+'</p><h2 id="g_task_title" class="grammar-title grammar-title--task" tabindex="-1">'
      +englishTextHelpMarkup(sentenceText,ui.escapeHtml,{context:sentenceContext,showToggle:false,displayHtml:sentenceHtml})+'</h2>'
      +englishTextHelpMarkup(sentenceText,ui.escapeHtml,{context:sentenceContext,visibleText:false})+'</section>'
      +'<div id="g_btns" class="grammar-choice-list" role="radiogroup" aria-labelledby="g_task_title">'
      +optionOrder.map(function(optionId,index){var authoredIndex=optionIds.indexOf(optionId),option=question.o[authoredIndex],selected=optionId===GS.selectedOptionId;return '<button id="g_choice_'+index+'" type="button" class="aisy-choice grammar-choice" role="radio" aria-checked="'+selected+'" tabindex="'+(selected||GS.selectedOptionId==null&&index===0?'0':'-1')+'" onclick="gSelectChoice(this,'+index+','+token+')" onkeydown="gChoiceKey(event,'+index+','+token+')"><span class="grammar-choice__label" lang="en">'+ui.escapeHtml(option)+'</span><span class="grammar-choice__state">'+(selected?'Выбрано':'')+'</span></button>'}).join('')+'</div>'
      +'<div class="grammar-option-help">'+englishTextHelpMarkup(optionOrder.map(function(id){return question.o[optionIds.indexOf(id)]}).join(' · '),ui.escapeHtml,{context:sentenceContext,visibleText:false})+'</div>'
      +'<p id="g_feedback_status" class="grammar-live" role="status" aria-live="polite" aria-atomic="true">'+(GS.selectedOptionId==null?'':'Выбран ответ <span lang="en">'+ui.escapeHtml(question.o[GS.selectedChoice])+'</span>')+'</p></div>';
    gSetPrimaryAction('Проверить ответ','gSubmitChoice('+token+')',GS.selectedOptionId==null);
    gFocus(GS.selectedOptionId==null?'g_choice_0':'g_choice_'+optionOrder.indexOf(GS.selectedOptionId))
  }else{var question=it.q,isInput=it.k==='f'||it.k==='input',presentation=isInput?grammarInputPresentation(question):null,
    instruction=isInput?presentation.instruction:it.k==='correction'?'Перепиши предложение без ошибки':'Выполни преобразование';
    var displayPrompt=presentation?presentation.displayPrompt:question.s;
    var parts=isInput?String(displayPrompt).split('_____'):null;
    var prompt=isInput&&parts.length===2
      ?englishTextHelpMarkup(parts[0]+'   '+parts[1],ui.escapeHtml,{context:displayPrompt,showToggle:false,
        displayHtml:'<span lang="en">'+ui.escapeHtml(parts[0])+'</span><span class="aisy-sr-only"> пропуск </span><span class="grammar-gap" aria-hidden="true">&nbsp;&nbsp;&nbsp;</span><span lang="en">'+ui.escapeHtml(parts[1])+'</span>'})
      :'<span lang="en">'+englishTextHelpMarkup(displayPrompt,ui.escapeHtml,{showToggle:false})+'</span>';
    var promptHelp=englishTextHelpMarkup(displayPrompt,ui.escapeHtml,{visibleText:false});
    var inputLabel=isInput?presentation.inputLabel:it.k==='correction'?'Исправленное предложение':'Преобразованное предложение';
    var answerControl=presentation?.kind==='sentence'
      ?'<textarea id="g_inp" class="grammar-answer-input" lang="en" aria-describedby="g_feedback_status" autocapitalize="sentences" autocomplete="off" spellcheck="false" maxlength="500" rows="2" placeholder="'+ui.escapeHtml(inputLabel)+'" oninput="gInputChanged(this.value,'+token+')">'+ui.escapeHtml(GS.draftAnswer||'')+'</textarea>'
      :'<input id="g_inp" class="grammar-answer-input" lang="en" aria-describedby="g_feedback_status" autocapitalize="sentences" autocomplete="off" spellcheck="false" placeholder="'+ui.escapeHtml(inputLabel)+'" value="'+ui.escapeHtml(GS.draftAnswer||'')+'" oninput="gInputChanged(this.value,'+token+')" onkeydown="if(event.key===\'Enter\'){event.preventDefault();gSubmit('+token+')}">';
    area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-paper--hero" aria-labelledby="g_task_title">'+head
      +'<p class="grammar-copy">'+gLanguageParts(context+' · '+instruction)+'</p><h2 id="g_task_title" class="grammar-title grammar-title--task" tabindex="-1">'+prompt+'</h2>'+promptHelp+'</section>'
      +'<label class="grammar-label" for="g_inp">'+ui.escapeHtml(inputLabel)+'</label>'
      +answerControl
      +'<p id="g_feedback_status" class="grammar-live" role="status" aria-live="polite" aria-atomic="true"></p></div>';
    gSetPrimaryAction('Проверить ответ','gSubmit('+token+')',!String(GS.draftAnswer||'').trim());gFocus('g_inp')}
  gAnim('win','.32s')}
function gSelectChoice(btn,index,token){if(!gTaskCurrent(token)||GS.answerCommitted)return;var choices=Array.from(document.querySelectorAll('#g_btns [role="radio"]'));
  if(!Number.isInteger(index)||index<0||index>=choices.length)return;var it=GS.queue[GS.i],optionIds=grammarModule.choiceOptionIds(it.q),order=gEnsureChoiceOrder(it,GS.i);
  GS.selectedOptionId=order[index];GS.selectedChoice=optionIds.indexOf(GS.selectedOptionId);GS.phase='selected';
  choices.forEach(function(choice,choiceIndex){var selected=choiceIndex===index,state=choice.querySelector('.grammar-choice__state');choice.setAttribute('aria-checked',String(selected));choice.tabIndex=selected?0:-1;if(state)state.textContent=selected?'Выбрано':''});
  var status=document.getElementById('g_feedback_status');if(status)status.innerHTML='Выбран ответ <span lang="en">'+ui.escapeHtml(it.q.o[GS.selectedChoice]||'')+'</span>';
  gEnablePrimaryAction(true);if(gIsPracticeSession())gPersistRunner()}
function gPick(btn,i){gSelectChoice(btn,i,GS&&GS.uiToken)}
function gChoiceKey(event,index,token){if(!gTaskCurrent(token)||!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown','Home','End'].includes(event.key))return;
  var choices=Array.from(document.querySelectorAll('#g_btns [role="radio"]'));if(!choices.length)return;event.preventDefault();
  var next=event.key==='Home'?0:event.key==='End'?choices.length-1:(index+(event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1)+choices.length)%choices.length;
  gSelectChoice(choices[next],next,token);choices[next].focus()}
function gInputChanged(value,token){if(!gTaskCurrent(token)||GS.answerCommitted)return;GS.draftAnswer=String(value||'').slice(0,500);gEnablePrimaryAction(Boolean(GS.draftAnswer.trim()));if(gIsPracticeSession())gPersistRunner()}
function gNorm(v){return grammarModule.normalizeAnswer(v)}
function gExplain(it,userAnswer,restoring,knownCorrect){if(!GS||!it)return;var question=it.q,t=it.t||GS.t,lastOutcome=GS.itemOutcomes&&GS.itemOutcomes.at(-1);
  var correct=typeof knownCorrect==='boolean'?knownCorrect:Boolean(lastOutcome&&lastOutcome.id===question.id&&lastOutcome.correct);
  GS.phase='explain';if(gIsPracticeSession())gPersistRunner();
  var textAnswer=['f','input','correction','transform'].includes(it.k),shownAnswer=userAnswer==null?(textAnswer?GS.draftAnswer:Number.isInteger(GS.selectedChoice)?question.o[GS.selectedChoice]:''):String(userAnswer);
  var right=textAnswer?(correct&&question.diagnosticModel==='text-triage-v2'?shownAnswer.trim():question.ans[0]):question.o[question.a];
  var inputExample=(it.k==='f'||it.k==='input')?grammarInputExampleParts(question,right):null;
  var sentence=inputExample
    ?ui.escapeHtml(inputExample.before)+'<strong>'+ui.escapeHtml(inputExample.answer)+'</strong>'+ui.escapeHtml(inputExample.after)
    :textAnswer?ui.escapeHtml(question.s)+'<br><strong>'+ui.escapeHtml(right)+'</strong>':ui.escapeHtml(question.t[0])+'<strong>'+ui.escapeHtml(right)+'</strong>'+ui.escapeHtml(question.t[1]);
  var topic=(GS.catalogTopics||G_TOPICS)[t]||G_TOPICS[t],reviewAttempt=GS.mode==='rev'
    ?GS.queue.slice(0,GS.i+1).filter(function(entry){return entry.q.id===question.id}).length:0;
  var transferLine=GS.mode==='rev'&&reviewAttempt>1
    ?correct?'Это учебный повтор после показа ответа. Самостоятельное освоение проверим позже.':'Для этого вопроса попытки закончились. Срок следующего повторения появится в результате.'
    :GS.mode==='rev'&&!correct?'Ответ показан. Позже в подходе будет одна учебная повторная попытка; она не повышает освоение темы.'
      :lastOutcome&&lastOutcome.transferStatus==='due_next_session'
        ?'Одна transfer-попытка использована. Эта точная слабость сохранена на следующий подход.'
        :it.transfer?'Это задание проверило перенос правила на новый пример.':'Следующее задание продолжит тот же учебный маршрут.';
  var assisted=Boolean(GS.answerAssisted||it.source==='generated'),answerProvenance=correct?(assisted?'ответ с опорой':'самостоятельный ответ'):'ответ показан';
  var evidence=(it.source==='generated'?'Дополнительный материал':'Проверенная база')+' · '+answerProvenance;
  var checkedControl=textAnswer
    ?'<label class="grammar-label" for="g_review_input">Ваш ответ</label>'
      +(question.answerFormat==='sentence'
        ?'<textarea id="g_review_input" class="grammar-answer-input '+(correct?'is-correct':'is-incorrect')+'" lang="en" rows="2" disabled aria-describedby="g_review_control_state">'+ui.escapeHtml(shownAnswer)+'</textarea>'
        :'<input id="g_review_input" class="grammar-answer-input '+(correct?'is-correct':'is-incorrect')+'" lang="en" value="'+ui.escapeHtml(shownAnswer)+'" disabled aria-describedby="g_review_control_state">')
      +'<p id="g_review_control_state" class="grammar-choice__state">Ваш ответ — '+(correct?'верно':'неверно')+'</p>'
    :'<div class="grammar-choice-list" role="radiogroup" aria-label="Проверенный ответ" aria-disabled="true">'+gEnsureChoiceOrder(it,GS.i).map(function(optionId){var index=grammarModule.choiceOptionIds(question).indexOf(optionId),option=question.o[index],chosen=optionId===GS.selectedOptionId,isRight=index===question.a,state=isRight?(chosen?'Ваш ответ — верно':'Правильный ответ'):chosen?'Ваш ответ — неверно':'';return '<button type="button" class="aisy-choice grammar-choice '+(isRight?'is-correct':chosen?'is-incorrect':'')+'" role="radio" aria-checked="'+chosen+'" disabled aria-disabled="true"><span class="grammar-choice__label" lang="en">'+ui.escapeHtml(option)+'</span><span class="grammar-choice__state">'+state+'</span></button>'}).join('')+'</div>';
  var area=gArea();gSetHeader(correct?'Верно':'Разбор ответа','Грамматика · обратная связь');
  area.innerHTML='<div class="grammar-view"><p id="g_feedback_status" class="grammar-live grammar-live--feedback" role="status" aria-live="polite" aria-atomic="true">'+(correct?'Ответ верный.':'Ответ неверный. Показан разбор.')+'</p><section id="g_card" class="grammar-feedback" data-verdict="'+(correct?'correct':'incorrect')+'" aria-labelledby="g_review_title">'
    +gIllustration('explain')+'<p class="grammar-verdict">'+(correct?'✓ Верно':'✕ Неверно')+'</p><h2 id="g_review_title" class="grammar-feedback__answer" lang="en" tabindex="-1">'+ui.escapeHtml(right)+'</h2>'
    +checkedControl+'<div class="grammar-rule-sheet"><strong>Правило · '+gLanguageParts(topic.n)+'</strong><p>'+(question.e?gLanguageParts(question.e):gRichLanguageParts(topic.th))+'</p></div>'
    +'<p class="grammar-feedback__example" lang="en">'+sentence+'</p>'
    +'<p class="grammar-feedback__evidence">'+ui.escapeHtml(evidence)+'</p><p class="grammar-feedback__evidence">'+ui.escapeHtml(transferLine)+'</p>'
    +'<div id="voice_tutor_grammar_practice"></div></section></div>';
  gSetPrimaryAction(GS.i<GS.queue.length-1?'Следующее задание':'Завершить подход','gAfterExplain(event)');gFocus('g_review_title');
  if(!correct&&!restoring&&it.voice&&userAnswer!=null){var voiceOwner=currentOwnerBinding();
    gRegisterVoiceError({module:'grammar',itemId:it.voice.id,revision:it.voice.revision,learnerAnswer:String(userAnswer)},'voice_tutor_grammar_practice',voiceOwner,G_VIEW_GENERATION,GS,GS.uiToken)}
  gAnim('win','.32s')}
function gAfterExplain(trigger){if(trigger&&Number(trigger.detail)>1&&trigger.pointerType!=='touch'&&trigger.sourceCapabilities?.firesTouchEvents!==true)return;
  if(!GS||GS.phase!=='explain')return;GS.phase='advance';GS.i++;GS.selectedChoice=null;GS.selectedOptionId=null;GS.draftAnswer='';GS.answerCommitted=false;
  if(gIsPracticeSession())gPersistRunner();gSync();save();gRenderQ()}
function gErrorReason(it){if(GS&&GS.practiceMode==='legacy_practice')return it&&['f','input'].includes(it.k)?'word_or_verb_form':'construction_choice';var candidate=it&&((it.errorSkill)||(it.q&&it.q.errorSkill));if(isGrammarErrorCode(candidate))return candidate;
  return it&&['f','input'].includes(it.k)?'word_or_verb_form':'construction_choice'}
function gAnswer(ok,it,checked){if(!GS||GS.answerCommitted)return false;var topic=it.t||GS.t,type=it.k==='f'?'input':it.k==='c'||it.k==='c2'?'choice':it.k;GS.types=GS.types||{};GS.typeScores=GS.typeScores||{};GS.types[type]=true;
  var committedWithoutHelp=!GS.answerAssisted;GS.answerCommitted=true;var rule=document.getElementById('g_rule_btn');if(rule){rule.disabled=true;rule.setAttribute('aria-disabled','true')}
  var score=GS.typeScores[type]||(GS.typeScores[type]={correct:0,total:0});score.total++;if(ok)score.correct++;
  var legacy=GS.practiceMode==='legacy_practice',triaged=checked&&Object.hasOwn(checked,'diagnosticStatus');
  var errorCode=ok?null:(legacy?gErrorReason(it):triaged?checked.errorCode:checked&&checked.errorCode||gErrorReason(it));
  var confusionPair=ok||legacy?null:(triaged?checked.confusionPair:checked&&Object.hasOwn(checked,'confusionPair')?checked.confusionPair:it.q&&it.q.confusionPair||null);
  if(!ok){GS.errorReasons=GS.errorReasons||{};GS.confusionPairs=GS.confusionPairs||{};GS.errorReasons[topic]=errorCode;GS.confusionPairs[topic]=confusionPair;
    if(committedWithoutHelp){var exactError=gExactIndependentError(topic,it.q.id,checked&&checked.diagnosticId||null,errorCode,confusionPair,GS.practiceMode==='legacy_practice',GS.catalogRuntime||G_CATALOG_RUNTIME);if(exactError){GS.independentErrors=GS.independentErrors||{};GS.independentErrors[topic]=exactError}}}
  if(gIsPracticeSession()){GS.itemOutcomes=GS.itemOutcomes||[];GS.itemOutcomes.push({id:it.q.id,...(GS.scope==='mixed'?{topicId:topic}:{}),type:type,transfer:Boolean(it.transfer),correct:Boolean(ok),diagnosticId:GS.activeRunner&&!ok?(checked&&checked.diagnosticId||null):null,errorCode:errorCode,confusionPair:GS.activeRunner?confusionPair:null,transferStatus:null,
    ...(it.source==='generated'?{source:'generated',revision:it.q.revision}:{})})}
  grammarModule.applyAnswer(gRec(topic),GS,it,ok);
  if(GS.mode==='rev'){var activityId=grammarModule.activityId(topic,'spaced_review');var evidence=GS.evidence[activityId];
    if(!evidence)evidence=GS.evidence[activityId]=gEvidence(activityId,GS.startedAt);
    evidence.helpUsed=Boolean(GS.helpActivities[activityId]);gTrackEvidenceSource(evidence,it);evidence.maxScore++;if(ok)evidence.score++}
  return true}
function gCommitWrongState(it,checked){gMarkHelp(it.t||GS.t,true,true);
  if(GS.activeRunner&&(!checked||!checked.diagnosticStatus||checked.diagnosticStatus==='known_error')){var topic=it.t||GS.t,transferResult=grammarModule.enqueueTransferAfterFailure(GS,(GS.catalogBank||G_BANK)[topic],it,GS.sessionId+':transfer:'+GS.done,{errorCode:checked&&checked.errorCode||gErrorReason(it),confusionPair:checked&&Object.hasOwn(checked,'confusionPair')?checked.confusionPair:it.q&&it.q.confusionPair||null});
    if(transferResult&&transferResult.status==='due_next_session'&&GS.itemOutcomes.length)GS.itemOutcomes[GS.itemOutcomes.length-1].transferStatus='due_next_session'}
  GS.phase='explain';if(gIsPracticeSession())gPersistRunner()}
function gSubmitChoice(token){if(!gTaskCurrent(token)||GS.answerCommitted||!GS.selectedOptionId)return;gEnablePrimaryAction(false);
  var it=GS.queue[GS.i],choice=GS.selectedChoice,checked=grammarModule.checkPracticeAnswer(it,{optionId:GS.selectedOptionId}),correct=checked.correct;
  if(!gAnswer(correct,it,checked))return;if(!correct)gCommitWrongState(it,checked);else{GS.phase='explain';if(gIsPracticeSession())gPersistRunner()}
  gExplain(it,it.q.o[choice],false,correct)}
function gSubmit(token){if(!gTaskCurrent(token)||GS.answerCommitted)return;var input=document.getElementById('g_inp'),answer=String(input&&input.value||GS.draftAnswer||'').trim();
  if(!answer){var status=document.getElementById('g_feedback_status');if(status)status.textContent='Введите ответ перед проверкой.';if(input)input.focus();return}
  gEnablePrimaryAction(false);var it=GS.queue[GS.i],checked=grammarModule.checkPracticeAnswer(it,answer),correct=checked.correct;
  if(!gAnswer(correct,it,checked))return;if(!correct)gCommitWrongState(it,checked);else{GS.phase='explain';if(gIsPracticeSession())gPersistRunner()}
  gExplain(it,answer,false,correct)}
function gRenderCompletionPending(){var area=document.getElementById('g_area');if(!area||!GS)return;
  gSetHeader('Сохраняем результат','Грамматика · синхронизация');area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-state" role="status" aria-live="polite">'+gIllustration('thinking','small','aisy-learning-state-art')+'<span class="ebstate-spin" aria-hidden="true"></span><h2 class="grammar-title">Сохраняем результат…</h2><p class="grammar-copy">Точная сессия уже сохранена на устройстве и будет безопасно повторена.</p></section></div>';gSetPrimaryAction(null)}
function gOfferObsoletePlanResult(evidence,title){
  var area=gArea(),snapshot=S?.grammarRunner,owner=currentOwnerBinding();
  gSetHeader(title,'Грамматика · результат');
  area.innerHTML='<div class="grammar-view"><section class="grammar-paper grammar-state" role="status"><h2 class="grammar-title" id="g_obsolete_result" tabindex="-1">'+ui.escapeHtml(title)+'</h2><p class="grammar-copy">Учебный блок уже недоступен. Этот результат не изменит личный маршрут.</p></section></div>';
  var button=document.createElement('button');button.type='button';button.className='aisy-button aisy-button--secondary grammar-secondary';
  button.textContent='Закрыть итог и выбрать тему';
  button.addEventListener('click',function(){
    if(!snapshot||S?.grammarRunner!==snapshot||!gSameOwner(owner,currentOwnerBinding())||evidence.reported)return;
    S.grammarRunner=null;
    if(!save()){S.grammarRunner=snapshot;toast('Устройство не сохранило состояние. Попробуй ещё раз.');return}
    GS=null;EX=null;gMap();
  });
  area.querySelector('.grammar-view').append(button);gSetPrimaryAction(null);gFocus('g_obsolete_result')
}
function gCompletionEvent(session){var current=gRec(session.t),mixed=session.scope==='mixed',independentError=mixed?null:session.independentErrors&&session.independentErrors[session.t],independentErrors=mixed?gMixedIndependentErrorList(session):[],topicExpectations=mixed?gMixedTopicIds(session).map(function(topic){return{topicId:topic,...gMasteryExpectation(gRec(topic))}}):null;
  return{type:'session_completed',id:session.sessionId,assisted:session.masteryAssisted,source:session.source,completedTypes:Object.keys(session.types||{}),typeScores:session.typeScores,session:{id:session.sessionId,scope:session.scope||'topic',mode:session.practiceMode,source:session.source,catalog:{version:session.catalogVersion||GRAMMAR_CATALOG.version,revision:session.catalogRevision||GRAMMAR_CATALOG.revision},items:session.itemOutcomes,startedAt:session.evidence.startedAt,assisted:session.masteryAssisted,...(mixed?{topicExpectations:topicExpectations}:{}),...(session.practiceMode==='targeted_practice'?{recommendation:session.recommendation}:{})},...(independentError?{independentError:independentError}:{}),...(independentErrors.length?{independentErrors:independentErrors}:{}),...gMasteryExpectation(current)}}
function gLastResult(){
  var result=S?.grammarLastResult;
  if(!result||!gSameOwner(result.owner,currentOwnerBinding())||typeof result.sessionId!=='string'||typeof result.historyId!=='string'
    ||!GRAMMAR_PRACTICE_MODES.includes(result.mode)||!G_TOPICS[result.topicId]||!Number.isInteger(result.done)||result.done<1||result.done>32
    ||!Number.isInteger(result.ok)||result.ok<0||result.ok>result.done||typeof result.statusLine!=='string'||result.statusLine.length>500)return null;
  return result
}
function gOpenLastResult(){
  var result=gLastResult();if(!result)return;
  gDrawPracticeResult(result,{durable:true})
}
function gDrawPracticeResult(session,{durable=false,provisional=false,unsaved=false,persistenceLine='',historyPending=false}={}){
  var area=gArea();if(!area)return;
  var mixed=session.mode==='mixed_practice',targeted=session.mode==='targeted_practice',stable=session.stable;
  var topic=(getGrammarCatalogRuntime(session.catalogVersion,session.catalogRevision)?.catalog.topics||G_TOPICS)[session.topicId]||G_TOPICS[session.topicId];
  var sessionLabel=mixed?'Смешанная практика':targeted?'Точечная практика · '+topic.n:topic.n;
  var retryAction=mixed?'gStartMixed()':targeted?'gStartTargeted()':'gStart('+session.topicId+')';
  var resultTitle=unsaved?'Результат не сохранён':provisional?'Результат ждёт синхронизации':stable?'Навык устойчив!':'Подход завершён';
  gSetHeader(resultTitle,'Грамматика · результат');area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-state" aria-labelledby="g_result_title">'
    +gIllustration(unsaved?'recovery':provisional?'thinking':stable?'success':'progress-folder',unsaved||provisional?'small':'section','aisy-learning-state-art')+'<h2 id="g_result_title" class="grammar-title" tabindex="-1">'+resultTitle+'</h2>'
    +'<p class="grammar-copy">'+gLanguageParts(sessionLabel)+'<br>Верно: '+session.ok+' из '+session.done+'<br>'+ui.escapeHtml(provisional?'Статус обновится после синхронизации':session.statusLine)+(persistenceLine?'<br>'+ui.escapeHtml(persistenceLine):'')+(historyPending?'<br><span data-grammar-history-save="retry">История подхода не сохранена; рекомендации могут не обновиться. Синхронизируйте очередь и повторите запись.</span>':'')+(session.assisted?'<br>Ошибки и показанные ответы не повышают соответствующие темы':'')+'</p></section>'
    +(stable?'':'<button type="button" class="aisy-button aisy-button--secondary grammar-secondary" onclick="gToThemes()">К каталогу тем</button>')+'</div>';
  gSetPrimaryAction(historyPending&&durable?'Повторить запись истории':stable?'К темам':durable?'Ещё подход':'Повторить синхронизацию',historyPending&&durable?'gFinish()':stable?'gToThemes()':durable?retryAction:'gFinish()');gFocus('g_result_title');gAnim();gSync();
  gSetProgress('Завершено заданий в подходе',100,'Завершено '+session.done+' из '+session.done+' заданий');setTxt('g_today','Результат · '+session.ok+' из '+session.done)
}
async function gFinish(){
  if(GS?.mode==='rev'){await gFinishRev();return}
  var finished=GS,owner=currentOwnerBinding();
  if(!finished||!owner||finished.completionInFlight)return;
  var result=null,durable=!Object.keys(finished.types||{}).length;
  finished.completionInFlight=true;
  try{
    finished.evidence.score=finished.ok;finished.evidence.maxScore=finished.done;
    var focus=finished.recommendation?.pointer;
    var historyWrite=gReportEvidence(finished.evidence,{mode:finished.practiceMode,source:finished.source,helpUsed:finished.helpUsed,hintsUsed:0,
      ...(finished.scope==='mixed'?{}:{grammarTopicId:finished.t}),grammarErrorCode:focus&&focus.errorCode||finished.errorReasons[finished.t],grammarConfusionPair:focus?focus.confusionPair:finished.confusionPairs[finished.t]});
    if(!durable&&!finished.completionEvent)finished.completionEvent=gCompletionEvent(finished);
    finished.phase='completion_pending';gPersistRunner();gRenderCompletionPending();
    if(!durable){
      if(!gMasteryDurable(null,finished.completionEvent,finished.t))result=await gSubmitMasteryEvent(finished.t,finished.completionEvent);
      if(GS!==finished||!gSameOwner(owner,currentOwnerBinding()))return;
      durable=gMasteryDurable(result,finished.completionEvent,finished.t);
    }
    var historyResult=await historyWrite;
    if(GS!==finished||!gSameOwner(owner,currentOwnerBinding()))return;
    if(durable&&finished.evidence.planBlockKey&&historyResult?.terminal){
      gOfferObsoletePlanResult(finished.evidence,'Подход завершён · '+finished.ok+' из '+finished.done);return
    }
    var historyPending=!finished.evidence.reported,view=grammarModule.masteryView(gRec(finished.t));
    var provisional=gMasteryProvisional(result),unsaved=gMasteryUnsaved(result);
    var stable=finished.scope!=='mixed'&&finished.practiceMode!=='targeted_practice'&&!unsaved&&!provisional&&view.stage==='stable';
    var regression=view.regressionReason?' · Снова в работе: '+grammarModule.regressionReasonLabel(view.regressionReason):'';
    var statusLine=finished.scope==='mixed'?'Результаты тем сверены с их доказательными сроками':view.label+' · '+gDateLine(view)+regression;
    var presentation={owner:owner,sessionId:finished.sessionId,historyId:finished.evidence.id,topicId:finished.t,
      catalogVersion:finished.catalogVersion,catalogRevision:finished.catalogRevision,mode:finished.practiceMode,
      ok:finished.ok,done:finished.done,assisted:finished.masteryAssisted,stable:stable,statusLine:statusLine};
    if(durable&&!historyPending){S.grammarLastResult=presentation;gClearRunner()}else gPersistRunner();
    gDrawPracticeResult(presentation,{durable:durable,provisional:provisional,unsaved:unsaved,
      persistenceLine:gMasteryPersistenceLine(result),historyPending:historyPending});save()
  }finally{finished.completionInFlight=false}
}
async function gFinishRev(){var reviewSession=GS,area=gArea(),rows='';if(!reviewSession||!area||reviewSession.completionInFlight||!gSameOwner(reviewSession.owner,currentOwnerBinding()))return;
  if(reviewSession.i<reviewSession.queue.length)return;
  var restoredResult=reviewSession.phase==='result',finishedAt=reviewSession.finishedAt||Date.now();reviewSession.finishedAt=finishedAt;
  gSetHeader('Сохраняем повторение','Грамматика · синхронизация');area.innerHTML='<div class="grammar-view"><section class="grammar-paper grammar-state" role="status" aria-live="polite">'+gIllustration('thinking','small','aisy-learning-state-art')+'<span class="ebstate-spin" aria-hidden="true"></span><h2 class="grammar-title">Сверяем сроки тем…</h2></section></div>';gSetPrimaryAction(null);
  var durationMs=Math.max(0,finishedAt-reviewSession.startedAt);
  var entries=reviewSession.completionEntries||reviewSession.revT.map(function(t){var bad=reviewSession.errT[t],activityId=grammarModule.activityId(t,'spaced_review'),evidence=reviewSession.evidence[activityId],current=gRec(t);
    var independentError=reviewSession.independentErrors&&reviewSession.independentErrors[t];
    var event={type:'review_completed',id:crypto.randomUUID(),passed:!bad,assisted:Boolean(reviewSession.helpActivities[t]||reviewSession.helpActivities[activityId]),source:gEvidenceSource(evidence,reviewSession.source),...(bad&&independentError?{independentError:independentError}:{}),...gMasteryExpectation(current)};
    return{topicId:t,event:event}});
  reviewSession.completionEntries=entries;
  var batchResult=reviewSession.completionResult;
  var outstanding=entries.filter(function(entry){return !gMasteryDurable(null,entry.event,entry.topicId)});
  reviewSession.completionInFlight=true;
  try{
    var writes=grammarModule.reviewEvidenceSlices(reviewSession.evidence,durationMs).map(function(slice){
      var evidence=reviewSession.evidence[slice.activityId];
      return gReportEvidence(evidence,{mode:'spaced_review',source:gEvidenceSource(evidence,reviewSession.source),helpUsed:evidence.helpUsed,hintsUsed:0},slice.durationMs)
    });
    if(!restoredResult){
      reviewSession.phase='completion_pending';gPersistRunner();
      try{
        batchResult=outstanding.length?await gSubmitMasteryBatch(outstanding):{results:[]};
        if(!batchResult){
          var pending=window.EasyBoostSync?.pendingGrammarMasteryEvents?.()||[];
          batchResult={queued:batchResult===false&&outstanding.every(function(entry){return pending.some(function(item){
            return item.topicId===entry.topicId&&!Number.isInteger(item._conflictRevision)
              &&JSON.stringify(item.event)===JSON.stringify(entry.event)})})};
        }
      }catch(_){batchResult={queued:false}}
    }
    await Promise.all(writes);
  }finally{reviewSession.completionInFlight=false}
  var results=batchResult&&Array.isArray(batchResult.results)?batchResult.results:[];
  if(GS!==reviewSession||!gSameOwner(reviewSession.owner,currentOwnerBinding()))return;
  var historyPending=Object.values(reviewSession.evidence).some(function(evidence){return !evidence.reported});
  var batchProvisional=gMasteryProvisional(batchResult),batchUnsaved=gMasteryUnsaved(batchResult),batchLine=gMasteryPersistenceLine(batchResult);
  var resultsById=new Map(results.map(function(item){return[item&&item.eventId,item]}));
  for(let index=0;index<entries.length;index++){var t=entries[index].topicId,event=entries[index].event,result=resultsById.get(event.id)||batchResult,record=result&&result.record?result.record:gRec(t),line=gMasteryPersistenceLine(result)||batchLine,provisional=gMasteryProvisional(result)||batchProvisional;
    var view=grammarModule.masteryView(record,{now:finishedAt}),eventHistory=Array.isArray(record.masteryHistory)&&record.masteryHistory.find(function(item){return item&&item.eventId===event.id});
    var regressed=Boolean(event.passed===false&&!event.assisted&&result&&(result.applied||result.replay)&&eventHistory&&eventHistory.outcome==='regressed'&&record.lastRegressionReason);
    var state=provisional?'learning':regressed?'due':view.stage,label=provisional?'Ожидает синхронизации':regressed?'Снова в работе':view.label;
    rows+='<li class="grammar-result-row"><span class="grammar-topic__head"><strong>'+gLanguageParts(G_TOPICS[t].n)+'</strong><span class="grammar-status" data-state="'+state+'">'+ui.escapeHtml(label)+'</span></span>'
      +'<small>'+(provisional?'Статус обновится после синхронизации':ui.escapeHtml(gReviewNextLine(view,!event.passed,finishedAt)))+'</small>'+(provisional||!regressed?'':gRegressionLine(view))+(line?'<p class="grammar-regression">'+ui.escapeHtml(line)+'</p>':'')+'</li>'}
  var resultTitle=batchUnsaved?'Результат не сохранён':batchProvisional?'Результат ждёт синхронизации':'Повторение завершено';
  gSetHeader(resultTitle,'Грамматика · результат');area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper" aria-labelledby="g_review_result_title">'
    +gIllustration(batchUnsaved?'recovery':batchProvisional?'thinking':'progress-folder',batchUnsaved||batchProvisional?'small':'section','aisy-learning-state-art')+'<h2 id="g_review_result_title" class="grammar-title" tabindex="-1">'+resultTitle+'</h2><p class="grammar-copy">Повторение по сроку · Верно: '+reviewSession.ok+' из '+reviewSession.done+(historyPending?'<br><span data-grammar-history-save="retry">История повторения не сохранена. Синхронизируйте очередь и повторите запись.</span>':'')+'</p>'
    +'<ul class="grammar-result-list">'+rows+'</ul></section></div>';
  var durable=restoredResult||entries.every(function(entry){return gMasteryDurable(resultsById.get(entry.event.id)||batchResult,entry.event,entry.topicId)});
  if(durable){reviewSession.phase='result';reviewSession.completionResult=batchResult}gPersistRunner();
  gSetPrimaryAction(historyPending?'Повторить запись истории':durable?'К темам':'Повторить синхронизацию',durable&&!historyPending?'gToThemes()':'gFinish()');gSync();
  gSetProgress('Завершено заданий в повторении',100,'Завершено '+reviewSession.done+' из '+reviewSession.done+' заданий');setTxt('g_today','Результат · '+reviewSession.ok+' из '+reviewSession.done);
  save();gFocus('g_review_result_title');gAnim()}
/* ===== ЭКЗАМЕН: задания 19–24 (текст с 6 пропусками) ===== */
const G_EXAMS=GRAMMAR_CATALOG.exams;

let EX=null;
function gExamPool(){var ai=(S&&S.examAi)||[];return G_EXAMS.concat(ai)}
function gExamFormById(id,source,catalogRuntime=G_CATALOG_RUNTIME){var pool=source==='generated'?(S.examAi||[]):catalogRuntime.catalog.exams;return pool.find(function(form){return form&&form.id===id})||null}
function gExamSnapshot(){return S&&S.grammarRunner&&S.grammarRunner.schema==='grammar-exam-runner-v1'?S.grammarRunner:null}
function gPersistExamRunner(){if(!S||!EX)return;var catalog=EX.catalogRuntime?.catalog||GRAMMAR_CATALOG;S.grammarRunner={schema:'grammar-exam-runner-v1',sessionId:EX.sessionId,
  catalogVersion:catalog.version,catalogRevision:catalog.revision,formId:EX.ex.id,formRevision:EX.ex.revision,
  source:EX.source,startedAt:EX.t0,answers:EX.answers.slice(0,6).map(function(answer){return String(answer).slice(0,200)}),
  evidence:EX.evidence,completionPending:Boolean(EX.completionPending),completionAssessment:EX.completionAssessment||null,
  finishedAt:EX.finishedAt||null,masteryConfirmed:Boolean(EX.masteryConfirmed),examRecorded:Boolean(EX.examRecorded),
  errorsRecorded:Boolean(EX.errorsRecorded)};return save()}
function gRestoreExamRunner(){var snapshot=gExamSnapshot(),runtime=snapshot&&getGrammarCatalogRuntime(snapshot.catalogVersion,snapshot.catalogRevision);if(!runtime||!['builtin','generated'].includes(snapshot.source)
  ||typeof snapshot.sessionId!=='string'||!Array.isArray(snapshot.answers)||snapshot.answers.length!==6
  ||!Number.isSafeInteger(snapshot.startedAt)||snapshot.startedAt<0)return false;
  var ex=gExamFormById(snapshot.formId,snapshot.source,runtime);if(!ex||ex.revision!==snapshot.formRevision)return false;
  var owner=currentOwnerBinding();
  if(snapshot.evidence?.ownerBinding&&!gSameOwner(snapshot.evidence.ownerBinding,owner))return false;
  var evidence=snapshot.evidence?.activityId===grammarModule.activityId(null,'exam_19_24')
    ?{...snapshot.evidence,ownerBinding:owner}:gEvidence(grammarModule.activityId(null,'exam_19_24'),snapshot.startedAt);
  var assessment=snapshot.completionAssessment;
  if(snapshot.completionPending&&(!assessment||assessment.event?.event?.id!==snapshot.sessionId
    ||!Number.isInteger(assessment.score)||assessment.score<0||assessment.score>6||!Array.isArray(assessment.errorBank)))return false;
  EX={ex:ex,t0:snapshot.startedAt,sessionId:snapshot.sessionId,source:snapshot.source,catalogRuntime:runtime,answers:snapshot.answers.map(String),
    evidence:evidence,completionPending:Boolean(snapshot.completionPending),completionAssessment:assessment||null,
    finishedAt:snapshot.finishedAt,masteryConfirmed:Boolean(snapshot.masteryConfirmed),examRecorded:Boolean(snapshot.examRecorded),
    errorsRecorded:Boolean(snapshot.errorsRecorded),iv:null};
  if(EX.completionPending)void gExamCheck();else gExamRender();return true}
function gExamProgress(){if(!EX)return;var filled=EX.answers.filter(function(answer){return String(answer||'').trim()}).length;
  gSetProgress('Заполнено ответов экзамена',Math.round(filled/6*100),'Заполнено '+filled+' из 6 ответов')}
function gExamInput(index,value){if(!EX||!Number.isInteger(index)||index<0||index>=6)return;EX.answers[index]=String(value||'').slice(0,200);gPersistExamRunner();gExamProgress()}
async function gStoreExamErrors(errors,owner,viewGeneration,examSession){
  if(!errors.length||typeof SRV==='undefined'||!SRV||!TOKEN)return true;
  try{var response=await apiPost('/api/v1/error-bank',{errors:errors},gExpectedOwnerHeaders(owner));
    if(EX!==examSession||viewGeneration!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return false;
    return gConfirmOwnerResponse(owner,response)
  }catch(error){if(EX!==examSession||viewGeneration!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return false;
    if(apiIsAuthorityFailure(error)){await gInvalidateOwner(owner);return false}return true}}
function gExam(){var area=gArea();if(!area)return;var stats=S.exam19||{};
  gSetHeader('Задания 19–24','Грамматика · экзаменационный режим');
  area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-paper--hero aisy-learning-intro" aria-labelledby="g_exam_intro_title"><div class="aisy-learning-intro__copy">'
    +'<h2 id="g_exam_intro_title" class="grammar-title" tabindex="-1">Задания 19–24</h2>'
    +'<p class="grammar-copy">Связный текст с шестью пропусками. Впиши правильную форму слов, данных заглавными буквами, без вариантов ответа. Таймер начнётся вместе с заданием.</p>'
    +(stats.n?'<div class="grammar-result__meta"><span class="grammar-data-pill">Попыток: '+stats.n+'</span><span class="grammar-data-pill">Последний: '+stats.last+' из 6</span><span class="grammar-data-pill">Лучший: '+stats.best+' из 6</span></div>':'')
    +'</div>'+gIllustration('grammar','section','aisy-learning-intro__art')+'</section><button type="button" class="aisy-button aisy-button--secondary grammar-secondary" onclick="gMap()">К каталогу тем</button></div>';
  gSetProgress('Заполнено ответов экзамена',0,'Заполнено 0 из 6 ответов');setTxt('g_today','6 заданий');
  gSetPrimaryAction('Начать','gExamStart()');gFocus('g_exam_intro_title');gAnim();gExamGen()}
function gExamStart(contentRef,planBlockKey=null){if(gRetryPendingCompletion())return false;var adaptive=contentRef==='builtin:exam:grammar:19-24:v1';var pool=adaptive?G_EXAMS:gExamPool();
  if(!gMasteryQueueAvailable()){gShowMasteryQueueFull();return false}
  S.examIdx=(S.examIdx||0);var ex=adaptive?G_EXAMS[0]:pool[S.examIdx%pool.length];if(!adaptive)S.examIdx++;
  if(EX&&EX.iv)clearInterval(EX.iv);
  var startedAt=Date.now();EX={ex:ex,t0:startedAt,sessionId:crypto.randomUUID(),source:adaptive||G_EXAMS.includes(ex)?'builtin':'generated',catalogRuntime:G_CATALOG_RUNTIME,answers:['','','','','',''],
    evidence:gEvidence(grammarModule.activityId(null,'exam_19_24'),startedAt),iv:null};
  if(planBlockKey)EX.evidence.planBlockKey=planBlockKey;
  const previous=S.grammarRunner,persisted=gPersistExamRunner();
  if(planBlockKey&&!persisted){S.grammarRunner=previous;EX=null;return false}
  gExamRender();return true}
function gExamRender(){if(!EX)return;if(EX.iv)clearInterval(EX.iv);EX.iv=setInterval(function(){if(EX)setTxt('g_exam_timer','Время: '+gExamFmt(Math.floor((Date.now()-EX.t0)/1000)))},1000);
  var exam=EX.ex,area=gArea(),text='';
  exam.tx.forEach(function(segment,index){text+=ui.escapeHtml(segment);if(index<6)text+='<b>'+(19+index)+'</b>&nbsp;<span class="grammar-gap"></span>&nbsp;<small>('+ui.escapeHtml(exam.gaps[index].b)+')</small> '});
  var inputs=exam.gaps.map(function(gap,index){return '<div class="grammar-exam-field"><label for="g_ex_'+index+'"><span class="aisy-sr-only">Пропуск </span>'+(19+index)+' · <span class="aisy-sr-only">форма слова </span><span lang="en">'+ui.escapeHtml(gap.b)+'</span></label>'
      +'<input id="g_ex_'+index+'" class="grammar-exam-input" lang="en" maxlength="200" value="'+ui.escapeHtml(EX.answers[index]||'')+'" oninput="gExamInput('+index+',this.value)" autocapitalize="none" autocomplete="off" spellcheck="false"></div>'}).join('');
  gSetHeader('Задания 19–24','Грамматика · экзаменационный режим');
  area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper grammar-paper--hero" aria-labelledby="g_exam_task_title"><p class="grammar-kicker">Задания 19–24</p>'
    +'<h2 id="g_exam_task_title" class="grammar-title" tabindex="-1">Поставь слова в нужную форму</h2><p id="g_exam_timer" class="grammar-exam-timer">Время: '+gExamFmt(Math.floor((Date.now()-EX.t0)/1000))+'</p><p class="grammar-exam-text" lang="en">'+text+'</p></section>'
    +'<div class="grammar-exam-grid">'+inputs+'</div></div>';
  gExamProgress();setTxt('g_today','В работе · 6 заданий');gSetPrimaryAction('Проверить','gExamCheck()');gFocus('g_ex_0');gAnim()}
async function gExamCheck(){if(!EX||EX.submitting)return;var examSession=EX,owner=currentOwnerBinding();if(!owner)return;
  var viewGeneration=G_VIEW_GENERATION;EX.submitting=true;gEnablePrimaryAction(false);var exam=EX.ex,evidence=EX.evidence,source=EX.source;clearInterval(EX.iv);var seconds=examModule.elapsedSeconds(EX.t0,EX.finishedAt||Date.now());
  EX.answers=exam.gaps.map(function(_gap,index){var input=document.getElementById('g_ex_'+index);return String(input?input.value:EX.answers[index]||'').slice(0,200)});gPersistExamRunner();
  var assessment;try{assessment=EX.completionAssessment||examModule.assessGrammar19To24({id:EX.sessionId,catalog:examSession.catalogRuntime?.catalog||GRAMMAR_CATALOG,form:exam,answers:EX.answers,records:S.grammarMastery||{},startedAt:EX.t0,source:source})}
  catch(_){EX.submitting=false;gExamRender();return}
  var score=assessment.score,rows='',bank=assessment.errorBank,voiceErrors=[];
  EX.completionPending=true;EX.completionAssessment=assessment;EX.finishedAt=EX.finishedAt||Date.now();gPersistExamRunner();
  var topicId=assessment.event.topicId,event=assessment.event.event;
  var confirmed=EX.masteryConfirmed||gMasteryDurable(null,event,topicId);
  var masteryResult=confirmed?null:await gSubmitMasteryEvent(topicId,event);
  if(EX!==examSession||viewGeneration!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
  confirmed=confirmed||gMasteryDurable(masteryResult,event,topicId);
  EX.masteryConfirmed=confirmed;gPersistExamRunner();
  var exactQueue=window.EasyBoostSync?.pendingGrammarMasteryEvents?.().some(function(item){
    return item.topicId===topicId&&!Number.isInteger(item._conflictRevision)&&JSON.stringify(item.event)===JSON.stringify(event)});
  var provisional=!confirmed&&gMasteryProvisional(masteryResult)&&Boolean(exactQueue),unsaved=!confirmed&&!provisional;
  var persistenceLine=masteryResult===false&&!exactQueue?'Результат не записан: повторите синхронизацию':gMasteryPersistenceLine(masteryResult);
  if(!unsaved&&!EX.errorsRecorded){
    if(!await gStoreExamErrors(bank,owner,viewGeneration,examSession))return;
    EX.errorsRecorded=true;gPersistExamRunner();
  }
  if(EX!==examSession||viewGeneration!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
  exam.gaps.forEach(function(gap,index){var learnerAnswer=EX.answers[index]||'',correct=gap.ans.some(function(answer){return examModule.normalizeGrammarAnswer(answer)===examModule.normalizeGrammarAnswer(learnerAnswer)}),voiceSlot='';
    if(!correct&&gap.voice){var slotId='voice_tutor_grammar_'+index;voiceSlot='<div id="'+slotId+'"></div>';voiceErrors.push({slotId:slotId,module:'grammar',itemId:gap.voice.id,revision:gap.voice.revision,learnerAnswer:learnerAnswer})}
    rows+='<li class="grammar-result-row" data-verdict="'+(correct?'correct':'incorrect')+'"><span class="grammar-topic__head"><strong>'+(correct?'✓ Верно':'✕ Неверно')+' · '+(19+index)+' · <span lang="en">'+ui.escapeHtml(gap.b)+'</span> → <span lang="en">'+ui.escapeHtml(gap.ans[0])+'</span></strong>'
      +'<span class="grammar-status" data-state="'+(correct?'stable':'due')+'">'+(correct?'Верно':'Ваш ответ: <span lang="en">'+ui.escapeHtml(learnerAnswer||'—')+'</span>')+'</span></span>'
      +(correct?'':'<small>'+ui.escapeHtml(gap.e)+'</small>'+voiceSlot)+'</li>'});
  if(!unsaved){
    if(!EX.examRecorded){S.exam19=examModule.record(S.exam19,score);EX.examRecorded=true}
    evidence.score=score;evidence.maxScore=6;
    var durationMs=EX.finishedAt-EX.t0;
    gPersistExamRunner();
    var historyResult=await gReportEvidence(evidence,{mode:'exam_19_24',source:source,helpUsed:false,hintsUsed:0},durationMs);
    if(EX!==examSession||viewGeneration!==G_VIEW_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(evidence.planBlockKey&&historyResult?.terminal){
      EX.submitting=false;gOfferObsoletePlanResult(evidence,'Задания 19–24 · '+score+' из 6');return
    }
  }
  var historyPending=!unsaved&&!evidence.reported;
  if((confirmed||provisional)&&!historyPending){EX=null;gClearRunner()}else{EX.submitting=false;gPersistExamRunner()}
  gSync();
  var area=gArea(),resultCopy='Время: '+gExamFmt(seconds)+(score<6?' · слабые темы отмечены к повторению':'')+(provisional?' · статус обновится после синхронизации':'')+(unsaved?' · результат не записан':'')+(persistenceLine?' · '+persistenceLine:'')+(historyPending?' · история экзамена не сохранена; повторите запись':'');
  gSetHeader(score+' из 6','Грамматика · результат экзамена');area.innerHTML='<div class="grammar-view"><section id="g_card" class="grammar-paper" aria-labelledby="g_exam_result_title">'
    +gIllustration(unsaved?'recovery':provisional?'thinking':'progress-folder',unsaved||provisional?'small':'section','aisy-learning-state-art')+'<h2 id="g_exam_result_title" class="grammar-title" tabindex="-1">'+score+' из 6</h2><p class="grammar-copy">Задания 19–24 · '+ui.escapeHtml(resultCopy)+'</p>'
    +'<ul class="grammar-result-list">'+rows+'</ul></section>'
    +(unsaved?'':score<6?'<button type="button" class="aisy-button aisy-button--secondary grammar-secondary" onclick="gExamStart()">Ещё текст</button>':'')
    +'<button type="button" class="aisy-button aisy-button--secondary grammar-secondary" onclick="gMap()">К темам</button></div>';
  gSetProgress('Проверено заданий экзамена',100,'Проверено 6 из 6 заданий');setTxt('g_today','Результат · '+score+' из 6');
  gSetPrimaryAction(historyPending?'Повторить запись истории':unsaved||provisional&&EX?'Повторить сохранение':score<6?'Точная практика по ошибке':'Ещё текст',historyPending||unsaved||provisional&&EX?'gExamCheck()':score<6?'gStartTargeted()':'gExamStart()');gFocus('g_exam_result_title');
  if(!unsaved)voiceErrors.forEach(function(details){gRegisterVoiceError(details,details.slotId,owner,G_VIEW_GENERATION)});
  gAnim();if(!unsaved)gExamGen()}
function launchGrammarExam(contentRef,options={}){
  if(contentRef!=='builtin:exam:grammar:19-24:v1'||!currentOwnerBinding())return false;
  return gOpenPlanRunner(options,key=>{
    const saved=gExamSnapshot();
    if(key&&saved?.evidence?.planBlockKey===key&&saved.formId===G_EXAMS[0]?.id
      &&gSameOwner(saved.evidence.ownerBinding,currentOwnerBinding())){
      if(EX?.sessionId===saved.sessionId){if(!EX.completionPending)gExamRender();return true}
      return gRestoreExamRunner();
    }
    return gExamStart(contentRef,key);
  });
}
/* фоновая генерация новых экзаменационных текстов */
var G_EXGEN=false;
async function gExamGen(){
  if(G_EXGEN)return;if(typeof SRV==='undefined'||!SRV||!TOKEN)return;
  var owner=currentOwnerBinding();if(!owner)return;if(gExamPool().length>=8)return;G_EXGEN=true;var requestGeneration=++G_EXAM_GENERATION;
  var expectedOwnerHeaders=gExpectedOwnerHeaders(owner);
  try{var d=await generateAiContent('grammar_exam_19_24',{},expectedOwnerHeaders);
    if(requestGeneration!==G_EXAM_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(!await gConfirmOwnerResponse(owner,d))return;
    var ex=validateGeneratedGrammarSupplement('grammar_exam_19_24',d);
    S.examAi=(S.examAi||[]).concat([ex]);save()
  }catch(error){if(requestGeneration===G_EXAM_GENERATION&&gSameOwner(owner,currentOwnerBinding())&&apiIsAuthorityFailure(error))await gInvalidateOwner(owner)}
  finally{if(requestGeneration===G_EXAM_GENERATION)G_EXGEN=false}}
/* фоновая ИИ-догенерация заданий по теме */
var G_GEN=false;
async function gGen(t){
  if(G_GEN)return;if(typeof SRV==='undefined'||!SRV||!TOKEN)return;
  var owner=currentOwnerBinding();if(!owner)return;var ai=(S.gramAi&&S.gramAi[t])||[];
  if(ai.length>=15)return;G_GEN=true;var requestGeneration=++G_TOPIC_GENERATION;
  var expectedOwnerHeaders=gExpectedOwnerHeaders(owner);
  try{var tp=G_TOPICS[t],response=await generateAiContent('grammar_topic_set',{topicId:t,topic:tp.n},expectedOwnerHeaders);
    if(requestGeneration!==G_TOPIC_GENERATION||!gSameOwner(owner,currentOwnerBinding()))return;
    if(!await gConfirmOwnerResponse(owner,response))return;
    var d=validateGeneratedGrammarSupplement('grammar_topic_set',response);
    var add=[];d.c.forEach(function(q){add.push({k:'c',q:q,voice:q.voice||null})});d.f.forEach(function(q){add.push({k:'f',q:q,voice:q.voice||null})});
    if(add.length){S.gramAi=S.gramAi||{};S.gramAi[t]=((S.gramAi[t])||[]).concat(add);save()}
  }catch(error){if(requestGeneration===G_TOPIC_GENERATION&&gSameOwner(owner,currentOwnerBinding())&&apiIsAuthorityFailure(error))await gInvalidateOwner(owner)}
  finally{if(requestGeneration===G_TOPIC_GENERATION)G_GEN=false}}
registerRouteHook(function(id){if(id==='scr3')initGrammar()});
/* Экзамен по грамматике не должен тикать в фоне после ухода с экрана. */
registerRouteHook(function(id){if(id!=='scr3'){leaveGrammarMission();G_LESSON_CHOICE=null;if(EX&&EX.iv)clearInterval(EX.iv);EX=null;GS=null;G_TASK_TOKEN+=1;G_TARGET_REQUEST_GENERATION+=1;G_EXAM_GENERATION+=1;G_TOPIC_GENERATION+=1;G_SCREEN_GENERATION+=1;G_VIEW_GENERATION+=1;G_TARGET_PENDING=false;G_EXGEN=false;G_GEN=false;gSetPrimaryAction(null)}});
document.addEventListener('grammar-mission-exit',function(){if(document.body.dataset.learningAccess==='grammar-only')void showRestrictedEntry();else if(document.body.dataset.learningAccess==='active')gMap();else gArea()?.replaceChildren()});
window.addEventListener('online',gRenderNetworkState);
window.addEventListener('offline',gRenderNetworkState);
registerAuthorityReset(function(){leaveGrammarMission();G_LESSON_CHOICE=null;if(EX&&EX.iv)clearInterval(EX.iv);EX=null;GS=null;GQ=GRAM_Q.slice();G_TASK_TOKEN+=1;G_TARGET_REQUEST_GENERATION+=1;G_EXAM_GENERATION+=1;G_TOPIC_GENERATION+=1;G_SCREEN_GENERATION+=1;G_VIEW_GENERATION+=1;G_TARGET_PENDING=false;G_EXGEN=false;G_GEN=false;gSetPrimaryAction(null);var area=gArea();if(area)area.replaceChildren()});
registerScreenGenerator('scr3',genGrammar);

/* Имена для обработчиков этого экрана: загрузчик кладёт их на window вместе с чанком. */
export {
  gAfterExplain,gChoiceKey,gExam,gExamCheck,gExamInput,gExamStart,gFinish,gInputChanged,gMap,gOpen,gPick,gResume,gReview,gSelectChoice,gStart,gStartMixed,gStartTargeted,gSubmit,gSubmitChoice,launchGrammarExam,launchGrammarPractice,
  gTheory,gToThemes,gChooseMapAction,offlineGrammarMissionContinuation,
};
