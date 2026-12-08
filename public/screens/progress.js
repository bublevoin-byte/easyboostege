import {createGrammarMissionHistory,grammarMissionProjectionText} from '../grammar-mission-history.js';
/*
 * Экран «Прогресс» (scr10). Раздел 6.1 ТЗ обещает просмотр сохранённого прогресса без сети,
 * поэтому этот экран, в отличие от четырёх ленивых, входит в оболочку и грузится сразу.
 * Локальные streak/word counters остаются частью оболочки, а сводка разделов читает server profile.
 */
import {nav,registerRouteHook} from '../router.js';
import {createWritingHistoryController,writingDraftRows} from '../writing-history-view.js';
import '../modules/progress.js';
import {clearAdaptiveOverviewCache,readAdaptiveOverviewCacheSnapshot,safeEgeMockProjection,writeAdaptiveOverviewCache} from '../adaptive-overview-cache.js';
import {adaptiveRuntimeSnapshot,adaptiveSessionReplacementAvailable,advanceAdaptiveBreak,beginAdaptiveBlock,completeAdaptiveVoiceTutorRepeat,finishAdaptiveSession,resumeAdaptiveExecution} from '../adaptive-session-runtime.js';
import {GRAMMAR_CATALOG} from '../grammar-catalog.js';
import {presentCommercialError,presentPublicBrand,presentPublicPlan} from '../commercial-copy.js';
import {EGE_MOCK_FORECAST_METADATA} from '../../shared/ege-mock-forecast-metadata.js';
import {setIllustration} from '../aisy-illustrations.js';
import {boundedDiagnosticRequest,clearDiagnosticPending,diagnosticPendingDisposition,readDiagnosticPending,saveDiagnosticPending} from '../diagnostic-recovery.js';
import {learningGoalPayload,planningDateForYear,planningDateYear,planningYearOptions,presentLearningGoalForecast,targetScorePreset,weeklyTimeLabel} from '../learning-goal-settings.js';
import {S,W37,W38,apiCanUseOfflineFallback,apiGet,apiIsAuthorityFailure,apiMessage,apiPost,apiPostIdempotent,apiPut,apiResponseOwner,apiResponseServerTime,currentUser,invalidateLearningAuthority,profileModule,progressModule,registerAuthorityReset,registerStartHook,setTxt} from '../app.js';

function syncAdaptivePlanEntries(){
  const enabled=window.__sub?.features?.adaptive_learning===true;
  ['profile_adaptive_plan'].forEach(function(id){
    const entry=document.getElementById(id);if(!entry)return;entry.hidden=!enabled;if(!enabled||entry.dataset.bound)return;entry.dataset.bound='true';
    entry.addEventListener('click',function(){nav('aisy-plan',function(){const destination=document.getElementById('adaptive_plan_title');if(!destination||destination.closest('[hidden]'))return;destination.focus();destination.scrollIntoView({block:'start'})})});
  });
  const upgrade=document.getElementById('adaptive_upgrade');
  if(upgrade&&!upgrade.dataset.bound){upgrade.dataset.bound='true';upgrade.addEventListener('click',function(){window.tab('scr11')})}
}
function prepareProgressArt(){
  const nextCard=document.getElementById('progress_next_card');
  const nextLabel=nextCard?.querySelector('.progress-guidance__eyebrow');
  if(nextLabel){
    const heading=document.createElement('h2');heading.id='progress_next_section_title';heading.className='progress-guidance__label';heading.textContent=nextLabel.textContent;
    nextLabel.replaceWith(heading);nextCard.setAttribute('aria-labelledby',heading.id);
  }
  const nextHeading=document.getElementById('progress_next_heading');
  if(nextHeading?.tagName==='H2'){
    const heading=document.createElement('h3');
    [...nextHeading.attributes].forEach(function(attribute){heading.setAttribute(attribute.name,attribute.value)});
    heading.append(...nextHeading.childNodes);nextHeading.replaceWith(heading);
  }
  [
    ['progress_narrative_art','progress_next_card','progress-narrative-art'],
    ['progress_history_art','progress_history','progress-history-art'],
    ['progress_draft_art','progress_draft_empty','progress-draft-art'],
    ['adaptive_session_art','adaptive_session_composer','plan-session-art'],
  ].forEach(function([id,parentId,className]){
    if(document.getElementById(id))return;
    const parent=document.getElementById(parentId);if(!parent)return;
    const art=document.createElement('div');art.id=id;art.className='secondary-art-host '+className;art.hidden=true;
    if(parentId==='progress_draft_empty')parent.before(art);else parent.appendChild(art);
  });
}
function markProgressLoading(){
  const root=document.getElementById('progress_guidance');const state=document.getElementById('progress_state_label');const action=document.getElementById('progress_next_action');const evidence=document.getElementById('evidence_progress_summary');const evidenceSource=document.getElementById('evidence_progress_source');
  if(root){root.dataset.state='loading';root.dataset.source='loading';root.setAttribute('aria-busy','true')}
  if(state)state.textContent='Загрузка · сверяем подтверждённые результаты';
  if(action){action.disabled=true;action.textContent='Подождите…';delete action.dataset.kind}
  if(evidence){evidence.dataset.state='loading';evidence.setAttribute('aria-busy','true')}
  if(evidenceSource){evidenceSource.dataset.source='loading';evidenceSource.textContent='Получаем актуальные данные сервера…'}
  const art=document.getElementById('progress_narrative_art');if(art){art.hidden=false;setIllustration(art,'thinking',{size:'small'})}
}
let adaptiveOverviewLoad=Promise.resolve(null);
function renderProgress(){prepareProgressArt();bindProgressTabs();markProgressLoading();const authority=beginAdaptiveView();if(S){const view=progressModule.overview(S,Date.now());
  setTxt('p_streak',String(view.streak));setTxt('p_words',view.learned)}
  adaptiveOverviewLoad=loadAdaptiveOverview(authority);renderRecoveryMap();if(progressTab==='works'){renderWritingDrafts();writingHistory.activate();void grammarHistory()?.load({reset:true})}}

let progressTab='skills';
let grammarHistoryController=null;
function grammarHistory(){const panel=document.getElementById('progress_works_panel');if(!panel)return null;
  if(!grammarHistoryController){const root=document.createElement('section');root.className='progress-history';root.setAttribute('aria-label','История грамматических миссий');panel.append(root);
    grammarHistoryController=createGrammarMissionHistory(root,{visible:()=>writingHistoryActive()})}
  return grammarHistoryController}
const writingHistory=createWritingHistoryController({
  captureOwner:adaptiveOverviewAuthority,
  isOwnerCurrent:adaptiveOwnerGenerationCurrent,
  getPage:(beforeId,authority)=>apiGet('/api/v1/ai/writing-attempts?limit=20'+(beforeId===null?'':'&beforeId='+beforeId),adaptiveOwnerHeaders(authority)),
  responseOwner:apiResponseOwner,
  invalidateOwner:invalidateLearningAuthority,
  isAuthorityFailure:apiIsAuthorityFailure,
  isOffline:(error)=>navigator.onLine===false||error?.code==='NETWORK_ERROR'||error?.status===0,
  presentError:(error)=>apiMessage(error,'request'),
  render:drawWritingHistory,
});

function writingHistoryActive(){return progressTab==='works'&&document.getElementById('scr10')?.classList.contains('on')}
function historyDate(value){return value?new Date(value).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric'}):'Дата не сохранена'}
function writingWorkRow(title,detail,meta){
  const button=document.createElement('button');button.type='button';button.className='progress-work';
  const icon=text('span','↗','progress-work__icon');icon.setAttribute('aria-hidden','true');
  const body=document.createElement('span');body.className='progress-work__copy';
  body.append(text('strong',title),text('span',detail,'progress-work__detail'),text('span',meta,'progress-work__meta'));
  button.append(body,icon);return button;
}
function drawWritingHistory(view){
  const root=document.getElementById('progress_history');const list=document.getElementById('progress_work_list');const status=document.getElementById('progress_work_status');const more=document.getElementById('progress_work_more');const retry=document.getElementById('progress_work_retry');
  if(!root||!list||!status||!more||!retry)return;
  root.dataset.state=view.status;root.setAttribute('aria-busy',String(view.status==='loading'));status.textContent=view.message;
  const art=document.getElementById('progress_history_art');if(art){art.hidden=!['empty','ready'].includes(view.status);if(!art.hidden)setIllustration(art,view.status==='empty'?'empty':'progress-folder',{size:'small'})}
  more.hidden=view.nextBeforeId===null;more.disabled=view.status==='loading';retry.hidden=!['error','offline'].includes(view.status);retry.disabled=view.status==='loading';
  list.replaceChildren();
  const authority=adaptiveOverviewAuthority();
  view.items.forEach(function(item){
    const row=document.createElement('li');const button=writingWorkRow(item.title,item.reviewAvailable?'Разбор сохранён'+(item.score?' · '+item.score:''):'Разбор этой работы недоступен',historyDate(item.date));
    button.dataset.writingAttempt=String(item.attemptId);button.disabled=!item.reviewAvailable;
    button.addEventListener('click',async function(){
      if(!writingHistoryActive()||!adaptiveOwnerGenerationCurrent(authority))return;
      button.disabled=true;
      try{const writing=await import('./writing.js');if(writingHistoryActive()&&adaptiveOwnerGenerationCurrent(authority))await writing.openWritingAttempt(item.attemptId)}
      catch(error){if(writingHistoryActive()&&adaptiveOwnerGenerationCurrent(authority))status.textContent=apiMessage(error,'request')}
      finally{if(button.isConnected&&adaptiveOwnerGenerationCurrent(authority))button.disabled=false}
    });row.append(button);list.append(row);
  });
}
function renderWritingDrafts(){
  const list=document.getElementById('progress_draft_list');const empty=document.getElementById('progress_draft_empty');if(!list)return;
  list.replaceChildren();const authority=adaptiveOverviewAuthority();const drafts=authority?writingDraftRows(S,{37:W37,38:W38}):[];
  if(empty)empty.hidden=drafts.length>0;
  const art=document.getElementById('progress_draft_art');if(art){art.hidden=drafts.length>0||!authority;if(!art.hidden)setIllustration(art,'progress-folder',{size:'small'})}
  drafts.forEach(function(draft){
    const row=document.createElement('li');const button=writingWorkRow(draft.title,'Продолжить свой ответ','Текст сохранён · открыть редактор');
    button.dataset.writingDraft=draft.key;
    button.addEventListener('click',async function(){
      if(!writingHistoryActive()||!adaptiveOwnerGenerationCurrent(authority))return;
      if(!writingDraftAllowed(draft))return;
      button.disabled=true;
      try{const writing=await import('./writing.js');if(!writingHistoryActive()||!adaptiveOwnerGenerationCurrent(authority)||!writingDraftAllowed(draft))return;nav('scr8',function(){if(adaptiveOwnerGenerationCurrent(authority))writing.launchWritingTask(draft.taskType,draft.taskId)},{beforeCommit:function(){return writingHistoryActive()&&adaptiveOwnerGenerationCurrent(authority)&&writingDraftAllowed(draft)}})}
      catch(error){if(writingHistoryActive()&&adaptiveOwnerGenerationCurrent(authority))setTxt('progress_work_status',apiMessage(error,'request'))}
      finally{if(button.isConnected&&adaptiveOwnerGenerationCurrent(authority))button.disabled=false}
    });row.append(button);list.append(row);
  });
}
function writingDraftAllowed(draft){
  const active=adaptiveRuntimeSnapshot().active;
  if(active?.module!=='writing'||(active.activityId==='writing_'+draft.taskType&&active.contentRef===draft.taskId))return true;
  setTxt('progress_work_status','В персональном занятии закреплена другая тема. Сначала заверши её.');return false;
}
function selectProgressTab(value,{focus=false}={}){
  progressTab=value==='works'?'works':'skills';
  ['skills','works'].forEach(function(name){
    const tab=document.getElementById('progress_tab_'+name);const panel=document.getElementById('progress_'+name+'_panel');const selected=name===progressTab;
    if(tab){tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;if(focus&&selected)tab.focus()}
    if(panel)panel.hidden=!selected;
  });
  if(progressTab==='works'){renderWritingDrafts();writingHistory.activate();void grammarHistory()?.load({reset:true})}else{writingHistory.deactivate();grammarHistoryController?.clear()}
}
function bindProgressTabs(){
  const tabs=document.getElementById('progress_tabs');if(!tabs||tabs.dataset.bound)return;tabs.dataset.bound='true';
  tabs.addEventListener('click',function(event){const button=event.target.closest('[data-progress-tab]');if(button)selectProgressTab(button.dataset.progressTab)});
  tabs.addEventListener('keydown',function(event){if(!event.target.closest('[data-progress-tab]'))return;if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();selectProgressTab(event.key==='Home'?'skills':event.key==='End'?'works':progressTab==='skills'?'works':'skills',{focus:true})});
  document.getElementById('progress_work_more')?.addEventListener('click',()=>writingHistory.load({more:true}));
  document.getElementById('progress_work_retry')?.addEventListener('click',()=>writingHistory.load());
}
function renderAdaptivePlan(){prepareProgressArt();const authority=beginAdaptiveView();adaptiveOverviewLoad=loadAdaptiveOverview(authority)}

function text(tag,value,className){const node=document.createElement(tag);node.textContent=value;if(className)node.className=className;return node}
function classText(tag,value,className){const node=text(tag,value);node.className=className;return node}
function recoveryStateLabel(state){return state==='recovered'?'Восстановлено':state==='relapsed'?'Ошибка проявилась снова':'В работе'}
function repeatAttemptId(){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'?globalThis.crypto.randomUUID():('00000000-0000-4000-8000-'+Date.now().toString(16).padStart(12,'0').slice(-12))}
function goalIdempotencyKey(){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'?globalThis.crypto.randomUUID():('adaptive-goal-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}
function diagnosticIdempotencyKey(kind){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'?globalThis.crypto.randomUUID():('adaptive-'+kind+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}
function sessionIdempotencyKey(kind){return globalThis.crypto&&typeof globalThis.crypto.randomUUID==='function'?globalThis.crypto.randomUUID():('adaptive-session-'+kind+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))}

function adaptiveModuleLabel(id){return progressModule.EVIDENCE_MODULE_LABELS[id]||id}
const adaptiveReasonLabels={high_uncertainty:'нужно уточнить уровень',due_review:'пора проверить сохранение навыка',critical_retention_expiry:'срочное повторение скоро потеряет актуальность',target_gap:'есть разрыв до цели',high_ege_impact:'сильно влияет на ЕГЭ',deadline_pressure:'экзамен уже близко',maintenance:'поддерживаем навык'};
let adaptiveAccessState=null,adaptiveViewAuthority=null,adaptiveViewToken=0;
let adaptiveLatestOverview=null;
let adaptiveGoalEditIntent=false;
function cachedComparisonProfile(snapshot,currentProfile){
  const cachedFingerprint=snapshot?.payload?.profile?.evidenceFingerprint;
  const currentFingerprint=currentProfile?.evidenceFingerprint;
  return cachedFingerprint&&currentFingerprint&&cachedFingerprint===currentFingerprint
    ? snapshot.previousProfile||null : snapshot?.payload?.profile||null;
}
function evidenceCacheTimestamp(savedAt){const instant=new Date(Number(savedAt));return Number.isFinite(instant.getTime())?instant.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'время сохранения неизвестно'}
function drawProgressNarrative(payload,{source='online',previousProfile=null}={}){
  const root=document.getElementById('progress_guidance');const stateLabel=document.getElementById('progress_state_label');const title=document.getElementById('progress_next_title');const copy=document.getElementById('progress_next_copy');const action=document.getElementById('progress_next_action');const improved=document.getElementById('progress_improved_copy');const changeDetail=document.getElementById('progress_change_detail');const changeSignal=document.querySelector('[data-progress-signal="change"]');const needs=document.getElementById('progress_needs_work_copy');const evidence=document.getElementById('progress_evidence_legend');if(!root||!stateLabel||!title||!copy||!action||!improved||!changeDetail||!needs||!evidence)return;
  const view=progressModule.narrative(payload,{previousProfile:previousProfile});const online=source==='online';const diagnosticAvailable=window.__sub?.features?.adaptive_learning===true;const next=online&&(view.next.kind!=='diagnostic'||diagnosticAvailable)?view.next:{kind:'practice',title:source==='offline'?'Продолжить доступную практику':source==='unavailable'?'Собрать первые результаты':'Начать с доступной практики',text:source==='offline'?'Показана сохранённая сводка. Онлайн-действия станут доступны после подключения.':source==='unavailable'?'Актуальная сводка недоступна. Практика на устройстве поможет собрать новые результаты.':'Диагностика пока недоступна, а практика уже собирает данные для маршрута.',actionLabel:'Открыть Практику'};
  const evidenceCount=Number(payload&&payload.profile&&payload.profile.evidenceCount)||0;const state=source==='unavailable'?'error':source==='offline'?'offline':evidenceCount>0?'ready':'empty';root.dataset.source=source;root.dataset.state=state;stateLabel.textContent=state==='error'?'Ошибка · актуальная сводка недоступна':state==='offline'?'Офлайн · показана сохранённая сводка':state==='empty'?'Пока нет самостоятельных результатов для сравнения':'Актуально · по данным сервера';root.setAttribute('aria-busy','false');title.textContent=next.title;copy.textContent=next.text;improved.textContent=view.change.text;changeDetail.textContent=view.change.detail;if(changeSignal)changeSignal.dataset.direction=view.change.direction;needs.textContent=view.needsWork.text;action.textContent=next.actionLabel;action.disabled=false;action.dataset.kind=next.kind;
  action.onclick=function(){if(action.dataset.kind==='diagnostic'){nav('aisy-plan',function(){const target=document.getElementById('adaptive_diagnostic_start');const fallback=document.getElementById('adaptive_plan_title');const destination=target&&!target.hidden?target:fallback;if(destination){destination.focus();destination.scrollIntoView({block:'center'})}});return}if(action.dataset.kind==='review'){const destination=document.getElementById('voice_recovery_map');if(destination){destination.tabIndex=-1;destination.focus();destination.scrollIntoView({block:'start'})}return}if(typeof window.navigateTopLevel==='function')window.navigateTopLevel('aisy-practice')};
  evidence.replaceChildren();view.evidence.forEach(function(item){const row=document.createElement('li');row.dataset.evidence=item.id;row.appendChild(classText('strong',item.label+': '+item.count,'progress-evidence__label'));row.appendChild(classText('span',item.detail,'progress-evidence__detail'));evidence.appendChild(row)});
  const art=document.getElementById('progress_narrative_art');if(art){art.hidden=false;setIllustration(art,state==='error'||state==='offline'?'recovery':state==='empty'?'empty':next.kind==='review'?'return-book':'progress-folder',{size:state==='empty'?'section':'small'})}
}
function drawEvidenceProgressSummary(profile,{source='online',savedAt=null,unavailable=false,mission=null}={}){
  const root=document.getElementById('evidence_progress_summary');const sourceNode=document.getElementById('evidence_progress_source');const list=document.getElementById('evidence_progress_modules');if(!root||!sourceNode||!list)return;
  root.dataset.source=source;root.setAttribute('aria-busy','false');sourceNode.dataset.source=source;
  if(source==='offline'){sourceNode.replaceChildren(text('span','Сохранённая копия · данные могут быть не свежими · '),text('time',evidenceCacheTimestamp(savedAt)));sourceNode.querySelector('time').dateTime=new Date(Number(savedAt)).toISOString()}
  else sourceNode.textContent=unavailable?'Актуальные данные сейчас недоступны. Сохранённой копии нет.':'Актуально по данным сервера.';
  root.dataset.state=unavailable?'error':source==='offline'?'offline':'ready';list.replaceChildren();
  progressModule.evidenceSummary(profile).forEach(function(module){
    const evidence=profile?.modules?.find((entry)=>entry.id===module.id);
    const independent=Math.max(0,Math.floor(Number(evidence?.independentEvidenceCount)||0));
    const assisted=Math.max(0,Math.floor(Number(evidence?.assistedEvidenceCount)||0));
    const state=unavailable?'unavailable':module.state;
    const stateLabel=unavailable?'Данные сейчас недоступны':independent>0
      ?module.state==='established'?'Есть самостоятельные результаты':'Пока мало самостоятельных данных'
      :assisted>0?'Практика с помощью':'Пока мало данных';
    const item=document.createElement('li');item.className='evidence-progress__module';item.dataset.module=module.id;item.dataset.state=state;item.setAttribute('role','listitem');item.setAttribute('aria-label',module.label+': '+stateLabel);
    item.append(classText('div',module.label,'evidence-progress__module-title'),classText('div',stateLabel,'evidence-progress__state'));
    if(!unavailable&&module.state!=='unobserved'){
      item.append(classText('div','Самостоятельно: '+independent+' · с помощью: '+assisted,'evidence-progress__detail'));
      const details=document.createElement('details');details.className='evidence-progress__basis';details.append(text('summary','На чём основана оценка'));
      if(independent>0){
        details.append(classText('div',module.stateLabel+' Aisy. Это учебная оценка, а не балл ЕГЭ.','evidence-progress__detail'));
        const meter=document.createElement('progress');meter.className='evidence-progress__meter';meter.max=100;meter.value=module.mastery;meter.setAttribute('aria-label',module.label+': освоение '+module.mastery+'%');
        details.append(meter,classText('div','Освоение: '+module.mastery+'%','evidence-progress__metric'),classText('div','Уверенность: '+module.confidence+'% · неопределённость: '+module.uncertainty+'%','evidence-progress__detail'));
      }else details.append(classText('div','Для оценки самостоятельного навыка нужны ответы без помощи. Практика с подсказками сохранена, но не подтверждает владение навыком.','evidence-progress__detail'));
      details.append(classText('div','Свидетельств: '+module.evidenceCount,'evidence-progress__detail'));
      item.append(details);
    }else if(!unavailable)item.append(classText('div','После занятий здесь появятся результаты. Недостаток данных — не низкая оценка.','evidence-progress__detail'));
    if(!unavailable&&module.id==='grammar'&&mission){
      const summary=grammarMissionProjectionText(mission);
      if(summary)item.append(classText('div',summary,'evidence-progress__detail'));
    }
    list.append(item);
  });
}
function drawEgeMockDashboard(summary){
  const root=document.getElementById('ege_mock_dashboard');const score=document.getElementById('ege_mock_dashboard_summary');const forecast=document.getElementById('ege_mock_dashboard_forecast');if(!root||!score||!forecast)return;
  const safeSummary=safeEgeMockProjection(summary);const baseline=safeSummary&&safeSummary.baseline;if(!baseline){root.hidden=true;score.textContent='';forecast.textContent='';return}
  root.hidden=false;const total=baseline.primaryTotal==null?baseline.range.minimum+'–'+baseline.range.maximum:baseline.primaryTotal;score.textContent='Исходная диагностика: '+total+' из '+baseline.maximum+'. Показано завершённых попыток: '+safeSummary.displayedAttempts+'.';const predicted=baseline.forecast.score==null?baseline.forecast.range.minimum+'–'+baseline.forecast.range.maximum:baseline.forecast.score;forecast.textContent=baseline.forecast.label+': '+predicted+'. '+presentPublicBrand(EGE_MOCK_FORECAST_METADATA.disclaimer)+' · '+baseline.forecast.policyId;
}
function adaptiveOverviewAuthority(){try{const generation=window.EasyBoostSync?.ownerBoundGeneration?.(currentUser);
  return currentUser&&Number.isSafeInteger(generation)?{owner:currentUser,ownerGeneration:generation}:null}catch(_){return null}}
function adaptiveOverviewOwner(){return adaptiveOverviewAuthority()?.owner||null}
function adaptiveOverviewGeneration(){return adaptiveOverviewAuthority()?.ownerGeneration??0}
function sameAdaptiveOwner(a,b){return Boolean(a&&b&&a.owner===b.owner&&a.ownerGeneration===b.ownerGeneration)}
function beginAdaptiveView(){const next=adaptiveOverviewAuthority();if(!sameAdaptiveOwner(next,adaptiveViewAuthority)){if(adaptiveViewAuthority)clearAdaptivePrivateUi(adaptiveViewAuthority);adaptiveViewAuthority=next?{...next}:null}adaptiveViewToken+=1;return next?Object.freeze({...next,viewToken:adaptiveViewToken}):null}
function captureAdaptiveAuthority(){const authority=adaptiveOverviewAuthority();return authority&&sameAdaptiveOwner(authority,adaptiveViewAuthority)?Object.freeze({...authority,viewToken:adaptiveViewToken}):null}
function adaptiveAuthorityCurrent(authority){if(!authority)return false;const current=adaptiveOverviewAuthority();return Boolean(current&&sameAdaptiveOwner(current,authority)&&sameAdaptiveOwner(adaptiveViewAuthority,authority)&&authority.viewToken===adaptiveViewToken)}
function adaptiveOwnerGenerationCurrent(authority){const current=adaptiveOverviewAuthority();return Boolean(current&&sameAdaptiveOwner(current,authority))}
function commitAdaptiveUi(authority,commit){if(!adaptiveAuthorityCurrent(authority))return false;commit();return true}
function adaptiveOwnerHeaders(authority){return{headers:{'X-EasyBoost-Expected-Owner':authority.owner}}}
function adaptivePayloadOwned(payload,authority){return Boolean(payload&&authority&&apiResponseOwner(payload)===authority.owner&&adaptiveAuthorityCurrent(authority))}
function adaptiveOwnerHeader(authority){return{'X-EasyBoost-Expected-Owner':authority.owner}}
function adaptiveOwnerError(){return Object.assign(new Error('adaptive owner changed'),{code:'OWNER_CHANGED',status:409})}
function adaptiveViewError(){return Object.assign(new Error('adaptive view changed'),{code:'ADAPTIVE_VIEW_CHANGED',status:409})}
async function invalidateAdaptiveAuthority(authority){return invalidateLearningAuthority(authority)}
async function adaptiveBoundRequest(request,authority){try{const result=await request();if(!adaptiveAuthorityCurrent(authority))throw adaptiveViewError();if(apiResponseOwner(result)!==authority.owner)throw adaptiveOwnerError();return result}catch(error){if(apiIsAuthorityFailure(error)&&adaptiveOwnerGenerationCurrent(authority))await invalidateAdaptiveAuthority(authority);throw error}}
async function adaptiveGet(path,authority=captureAdaptiveAuthority()){if(!adaptiveAuthorityCurrent(authority))throw adaptiveOwnerError();
  return adaptiveBoundRequest(function(){return apiGet(path,adaptiveOwnerHeaders(authority))},authority)}
async function adaptivePost(path,body,authority=captureAdaptiveAuthority()){if(!adaptiveAuthorityCurrent(authority))throw adaptiveOwnerError();
  return adaptiveBoundRequest(function(){return apiPost(path,body,adaptiveOwnerHeader(authority))},authority)}
async function adaptivePostIdempotent(path,body,key,authority=captureAdaptiveAuthority()){if(!adaptiveAuthorityCurrent(authority))throw adaptiveOwnerError();
  return adaptiveBoundRequest(function(){return apiPostIdempotent(path,body,key,adaptiveOwnerHeader(authority))},authority)}
async function adaptivePut(path,body,headers,authority=captureAdaptiveAuthority()){if(!adaptiveAuthorityCurrent(authority))throw adaptiveOwnerError();
  return adaptiveBoundRequest(function(){return apiPut(path,body,headers)},authority)}
function setAdaptiveReadOnly(readOnly){const root=document.getElementById('adaptive_plan');if(!root)return;root.dataset.mode=readOnly?'offline_read_only':'online';if(!readOnly){root.querySelectorAll('[data-adaptive-readonly-disabled="true"]').forEach(function(control){control.disabled=false;delete control.dataset.adaptiveReadonlyDisabled});return}root.querySelectorAll('input,select,textarea,button').forEach(function(control){if(!control.disabled){control.disabled=true;control.dataset.adaptiveReadonlyDisabled='true'}})}
function adaptiveCommercialMessage(error){return presentCommercialError(error,apiMessage(error,'request'))}
function showAdaptivePaywall(message){const paywall=document.getElementById('adaptive_paywall');const copy=document.getElementById('adaptive_paywall_copy');if(!paywall||!copy)return;paywall.hidden=false;if(message)copy.textContent=message}
function applyPreferredAdaptiveSessionDuration(){
  const preferred=profileModule.studyPreferences(S&&S.learnerPreferences).preferredSessionMinutes;
  const inputs=Array.from(document.querySelectorAll('input[name="adaptive_session_duration"]'));
  const matching=inputs.find(function(input){return Number(input.value)===preferred});
  const custom=document.getElementById('adaptive_session_custom');
  inputs.forEach(function(input){input.checked=false});
  if(matching){matching.checked=true;if(custom)custom.value=''}
  else if(custom)custom.value=String(preferred);
}
function applyAdaptiveDurationAccess(){const access=adaptiveAccessState;if(!access)return;const limited=access.tier==='free';const custom=document.getElementById('adaptive_session_custom');const preview=document.getElementById('adaptive_session_preview');const help=document.getElementById('adaptive_session_duration_help');document.querySelectorAll('input[name="adaptive_session_duration"]').forEach(function(input){if(limited)input.checked=false;input.disabled=limited});if(custom){custom.disabled=limited;custom.value=limited?'':custom.value}if(help)help.textContent=limited?'Новые занятия не входят в выданный доступ. Обратитесь к оператору, который выдал доступ.':'От 15 до 120 минут, шаг 5 минут. Начальное значение — сохранённое предпочтение.';if(preview)preview.disabled=limited}
function drawAdaptiveAccess(access){if(!access)return;adaptiveAccessState=access;const limited=access.tier==='free';const presentation=presentPublicPlan(access);const panel=document.getElementById('adaptive_access');const title=document.getElementById('adaptive_access_title');const copy=document.getElementById('adaptive_access_copy');const paywall=document.getElementById('adaptive_paywall');const deep=document.getElementById('adaptive_deep_diagnostic_start');const report=document.getElementById('adaptive_detailed_report');const form=document.getElementById('adaptive_goal_form');if(panel){panel.dataset.tier=presentation.id}if(title)title.textContent=presentation.label;if(copy)copy.textContent=presentation.summary;if(deep)deep.hidden=limited||!(access.capabilities&&access.capabilities.deepDiagnostic);if(report){report.dataset.locked=String(limited||!(access.capabilities&&access.capabilities.detailedReports));report.textContent=!limited&&access.capabilities&&access.capabilities.detailedReports?'Открыть подробный отчёт':'Подробный отчёт · недоступен'}if(paywall)paywall.hidden=!limited;if(form)form.querySelectorAll('input,select,button').forEach(function(control){control.disabled=limited});applyAdaptiveDurationAccess()}
function refreshLearningGoalControls({showPreferences=true}={}){
  const year=document.getElementById('adaptive_exam_year');const date=document.getElementById('adaptive_exam_date');const score=document.getElementById('adaptive_target_score');
  if(year&&date){
    const actualYear=planningDateYear(date.value);const selected=actualYear?String(actualYear):year.value;
    const options=planningYearOptions({date:date.value,selectedYear:selected});
    year.replaceChildren();const placeholder=text('option','Выбери год');placeholder.value='';year.appendChild(placeholder);
    options.forEach(function(value){const option=text('option',String(value));option.value=String(value);year.appendChild(option)});
    const other=text('option','Другой год — выберу в дате');other.value='other';year.appendChild(other);year.value=selected||'';
    const bounds=planningDateForYear(date.value,selected);
    if(bounds.min)date.min=bounds.min;else date.removeAttribute('min');if(bounds.max)date.max=bounds.max;else date.removeAttribute('max');
  }
  document.querySelectorAll('[data-goal-score]').forEach(function(button){button.setAttribute('aria-pressed',String(Boolean(score&&score.value!==''&&Number(score.value)===Number(button.dataset.goalScore))))});
  const help=document.getElementById('adaptive_weekly_time_help');if(help)help.textContent=weeklyTimeLabel(document.getElementById('adaptive_weekly_minutes')?.value)||'Укажи время, которое можешь выделить на подготовку.';
  const grade=document.getElementById('adaptive_goal_grade');if(grade){const preferences=showPreferences?profileModule.studyPreferences(S&&S.learnerPreferences):null;grade.textContent=preferences?.schoolGrade?preferences.schoolGrade+' класс. Уровень английского определяем по твоим ответам.':'Класс можно указать в Профиле. Уровень английского определяем по твоим ответам.'}
}
function bindLearningGoalControls(){
  const form=document.getElementById('adaptive_goal_form');if(!form)return;refreshLearningGoalControls();if(form.dataset.goalSettingsBound)return;form.dataset.goalSettingsBound='true';
  form.addEventListener('input',function(event){if(event.target.id!=='adaptive_exam_year')refreshLearningGoalControls()});
  const year=document.getElementById('adaptive_exam_year');const date=document.getElementById('adaptive_exam_date');
  if(year&&date)year.addEventListener('change',function(){const bounds=planningDateForYear(date.value,year.value);date.value=year.value==='other'?'':bounds.date;delete form.dataset.pendingKey;const errors=document.getElementById('adaptive_goal_errors');if(errors)errors.textContent='';refreshLearningGoalControls();if(!date.value)date.focus()});
  if(date)date.addEventListener('change',function(){refreshLearningGoalControls()});
  form.addEventListener('click',function(event){
    const preset=event.target.closest('[data-goal-score]');if(preset&&!preset.disabled){const score=document.getElementById('adaptive_target_score');if(score){score.value=String(targetScorePreset(preset.dataset.goalScore));score.dispatchEvent(new Event('input',{bubbles:true}));score.focus()}return}
    if(event.target.closest('#adaptive_goal_profile'))nav('scr11',function(){document.getElementById('profile_school_grade')?.focus()});
  });
}
function drawAdaptiveForecast(plan,profile=null,goal=null){
  const section=document.getElementById('adaptive_forecast');const range=document.getElementById('adaptive_forecast_range');const confidence=document.getElementById('adaptive_forecast_confidence');const allocation=document.getElementById('adaptive_weekly_allocation');const choices=document.getElementById('adaptive_plan_choices');if(!section||!range||!confidence||!allocation||!choices)return;
  if(!plan||!plan.forecast||!plan.allocation){section.hidden=true;allocation.replaceChildren();choices.replaceChildren();return}
  section.hidden=false;const disclaimer=document.getElementById('adaptive_forecast_disclaimer');
  const presentation=presentLearningGoalForecast({forecast:plan.forecast,profile,goal});
  range.textContent=presentation.lead;confidence.textContent=presentation.detail;if(disclaimer)disclaimer.textContent=presentation.disclaimer;
  if(!presentation.showAllocation){allocation.replaceChildren();choices.replaceChildren();choices.hidden=false;choices.appendChild(text('div','Обновить дату для плана в цели','adaptive-callout'));return}
  allocation.replaceChildren();(plan.allocation.modules||[]).slice().sort(function(first,second){return second.percentage-first.percentage}).forEach(function(module){const reasons=Array.isArray(module.reasonCodes)?module.reasonCodes.map(function(code){return adaptiveReasonLabels[code]||code}).slice(0,2):[];const row=document.createElement('div');row.className='adaptive-allocation-row';row.appendChild(text('span',adaptiveModuleLabel(module.id)+(reasons.length?' — '+reasons.join(', '):''),'adaptive-allocation-row__copy'));row.appendChild(text('strong',module.percentage+'%','adaptive-allocation-row__value'));allocation.appendChild(row)});
  choices.replaceChildren();choices.hidden=true;
}

function adaptiveDiagnosticDue(payload){return Boolean(payload&&((payload.profile&&payload.profile.needsDiagnostic)||(payload.retention&&payload.retention.rediagnostic&&payload.retention.rediagnostic.due)))}

function drawAdaptivePlan(payload){
  adaptiveLatestOverview=payload;
  const root=document.getElementById('adaptive_plan');const summary=document.getElementById('adaptive_plan_summary');if(!root||!summary)return;
  const goal=payload&&payload.goal;const profile=payload&&payload.profile?payload.profile:{};
  const composer=document.getElementById('adaptive_session_composer');if(composer)composer.hidden=!goal||profile.needsDiagnostic===true;
  const goalNext=document.getElementById('adaptive_goal_next');if(goalNext)goalNext.hidden=!goal||profile.needsDiagnostic===true;
  drawAdaptiveAccess(payload&&payload.access);
  if(goal){document.getElementById('adaptive_target_score').value=goal.targetScore;document.getElementById('adaptive_exam_date').value=goal.examDate;document.getElementById('adaptive_weekly_minutes').value=goal.weeklyMinutes}
  refreshLearningGoalControls();
  const observed=Math.max(0,Number(profile.evidenceCount)||0);const confidence=Math.max(0,Number(profile.confidence)||0);
  const skillCount=Array.isArray(profile.skills)&&profile.skills.length?profile.skills.length:21;const establishedSkillCount=Math.max(0,Math.min(skillCount,Number(profile.establishedSkillCount)||0));
  const modules=Array.isArray(profile.modules)?profile.modules.filter(function(module){return module.evidenceCount>0}).sort(function(first,second){return first.mastery-second.mastery}):[];
  const weakest=modules[0];const state=establishedSkillCount===skillCount&&!profile.preliminary?'Профиль подтверждён':'Профиль предварительный';
  const scheduled=Boolean(payload&&payload.retention&&payload.retention.rediagnostic&&payload.retention.rediagnostic.due&&!profile.needsDiagnostic);const diagnostic=profile.needsDiagnostic?' Нужна короткая диагностика для уточнения.':scheduled?' Пора обновить короткую диагностику; занятия остаются доступны.':'';
  const assisted=Number(profile.assistedEvidenceCount)>0&&establishedSkillCount<skillCount?' Результаты с подсказкой не подтверждают владение навыком.':'';
  const confidenceCopy=Number(profile.independentEvidenceCount)>0?' · уверенность '+confidence+'%':' · пока мало самостоятельных данных';
  const focusCopy=weakest?Number(weakest.independentEvidenceCount)>0
    ?' Сейчас важнее всего: '+adaptiveModuleLabel(weakest.id)+' ('+weakest.mastery+'%).'
    :' '+adaptiveModuleLabel(weakest.id)+': самостоятельный навык пока не оценён. Попробуй новое задание без подсказок.':'';
  summary.textContent=state+' · подтверждено навыков: '+establishedSkillCount+' из '+skillCount+confidenceCopy+' · данных: '+observed+'.'+focusCopy+assisted+diagnostic;
  const focusNode=document.getElementById('adaptive_grammar_focus');const recommendation=payload&&payload.grammarRecommendation;const focus=recommendation&&recommendation.pointer;
  if(focusNode){focusNode.hidden=!focus;if(focus){const topic=GRAMMAR_CATALOG.topics[focus.topicId];const errorLabels={construction_choice:'выбор конструкции',word_or_verb_form:'форма слова или глагола',auxiliary:'вспомогательный глагол',agreement:'согласование',word_order:'порядок слов',negation_or_question:'отрицание или вопрос',confusion_pair:'пара похожих конструкций'};const pair=focus.confusionPair?' · '+focus.confusionPair.replace('__',' ↔ ').replaceAll('_',' '):'';const early=focus.earlyPractice?' · ранняя практика из-за близкого экзамена, без досрочного повышения стадии':'';focusNode.textContent='Точный фокус грамматики: '+(topic&&topic.n||'тема '+focus.topicId)+' · '+(errorLabels[focus.errorCode]||focus.errorCode)+pair+early}}
  drawAdaptiveForecast(payload&&payload.plan,profile,goal);
  const access=payload&&payload.access||adaptiveAccessState;const start=document.getElementById('adaptive_diagnostic_start');if(start)start.hidden=!adaptiveDiagnosticDue(payload)||!access||access.tier==='free'||!(access.capabilities&&access.capabilities.shortDiagnostic);
}

let adaptiveSessionPreview=null;
let adaptiveCurrentSession=null;
let adaptiveCurrentExecution=null;
const adaptiveSessionReasonLabels={due_review:'пора повторить',prerequisite_support:'укрепляет основу',weekly_budget_deficit:'закрывает недельный дефицит',content_coverage_fallback:'замещает недоступный навык ближайшей практикой',high_uncertainty_probe:'уточняет уровень',target_gap:'приближает к цели',plan_priority:'приоритет плана',learner_replacement:'замена по вашему выбору',learner_exclusion:'исходный блок исключён',replacement_too_difficult:'подобрано проще',replacement_too_easy:'подобрано сложнее',replacement_not_relevant:'подобрана другая тема',replacement_accessibility:'подобран доступный формат',replacement_excluded:'время сохранено другим полезным заданием'};
const adaptiveEvidenceLabels={client_reported:'результат задания сохранён',server_verified_unassisted:'самостоятельный результат подтверждён',server_verified_assisted:'результат с проверкой ИИ сохранён'};
const adaptiveEvidenceContextLabels={exam_practice:'экзаменационная практика',planned_practice:'запланированная практика',scheduled_review:'плановое повторение',ai_assisted_review:'проверка с помощью ИИ'};
function adaptiveResultText(result){if(!result)return'';const parts=[];const evidence=result.completedBlock&&adaptiveEvidenceLabels[result.completedBlock.evidenceQuality];if(evidence)parts.push(evidence);const profile=result.profileChange;if(profile&&profile.evidenceSourceCountAfter>profile.evidenceSourceCountBefore)parts.push('новых доказательств: '+(profile.evidenceSourceCountAfter-profile.evidenceSourceCountBefore));const plan=result.planChange;if(plan&&plan.planRevisionAfter>plan.planRevisionBefore)parts.push('план обновлён до ревизии '+plan.planRevisionAfter);const next=result.nextAction;if(next)parts.push(next.type==='take_break'?'дальше — перерыв':next.type==='finish_session'?'дальше — подвести итог занятия':next.type==='start_block'?'дальше — следующий учебный блок':next.type==='create_personal_session'?'дальше — новое персональное занятие':'');return parts.filter(Boolean).join(' · ')}
function adaptiveSessionDuration(){const custom=document.getElementById('adaptive_session_custom');const customValue=Number(custom&&custom.value);if(custom&&custom.value!=='')return customValue;const selected=document.querySelector('input[name="adaptive_session_duration"]:checked');return Number(selected&&selected.value)}
function validAdaptiveSessionDuration(value){return Number.isInteger(value)&&value>=15&&value<=120&&value%5===0}
function adaptiveSessionBlockTitle(block){if(block.kind==='break')return 'Перерыв · '+block.plannedMinutes+' мин';return block.skillLabel+' — '+block.activityLabel+' · '+block.plannedMinutes+' мин'}
function focusAdaptiveSessionAfterAdjustment(){requestAnimationFrame(function(){const start=document.getElementById('adaptive_session_start');if(start&&!start.hidden){start.focus();return}const current=document.querySelector('#adaptive_session_blocks li[data-state="current"]');if(current){current.tabIndex=-1;current.focus()}})}
function drawAdaptiveSession(session,{preview=false,execution=null,summary=null,result=null}={}){
  if(!preview&&session&&session.status==='created'&&!execution)execution={version:'adaptive-execution-v1',revision:0,status:'created',currentBlockId:session.currentBlockId,completedBlockIds:[],readyToFinish:false,startedAt:null,completedAt:null};
  const list=document.getElementById('adaptive_session_blocks');const notice=document.getElementById('adaptive_session_notice');const create=document.getElementById('adaptive_session_create');const start=document.getElementById('adaptive_session_start');const previewButton=document.getElementById('adaptive_session_preview');const custom=document.getElementById('adaptive_session_custom');if(!list||!notice||!create||!start||!previewButton||!custom)return;
  list.replaceChildren();create.hidden=!preview;start.hidden=preview||!session;if(!preview&&session)start.disabled=false;
  const art=document.getElementById('adaptive_session_art');if(art){const current=session?.blocks?.find(function(block){return block.id===(execution?.currentBlockId||session.currentBlockId)});const scene=summary?'progress-folder':execution?.readyToFinish?'thinking':current?.kind==='break'?'pause':preview||session?.status==='created'?'route-guide':null;art.hidden=!scene;if(scene)setIllustration(art,scene,{size:preview?'section':'small'})}
  if(!session){adaptiveSessionPreview=null;adaptiveCurrentSession=null;adaptiveCurrentExecution=null;previewButton.disabled=false;custom.disabled=false;document.querySelectorAll('input[name="adaptive_session_duration"]').forEach(function(input){input.disabled=false});
    if(summary){const actual=summary.actualMinutesComplete?summary.actualLearningMinutes+' мин фактически':'фактическое время известно не для всех блоков';const change=summary.planChange&&summary.planChange.changed?' План обновлён: ревизия '+summary.planChange.planRevisionBefore+' → '+summary.planChange.planRevisionAfter+'.':'';notice.textContent='Занятие завершено: '+summary.completedLearningBlocks+' учебных блоков, '+summary.plannedLearningMinutes+' мин по плану, '+actual+'.'+change+' '+(adaptiveResultText(result)||'Следующий шаг — новое персональное занятие.');(summary.completedWork||[]).forEach(function(work){const item=document.createElement('li');item.className='adaptive-session-block is-completed';item.appendChild(text('div','✓ '+(work.activityLabel||work.activityId)+' · '+work.plannedMinutes+' мин','adaptive-session-block__title'));const timing=work.actualMinutes==null?'точное время не получено':work.actualMinutes+' мин фактически';const context=adaptiveEvidenceContextLabels[work.evidenceContext]||work.evidenceContext||'контекст не указан';const quality=adaptiveEvidenceLabels[work.evidenceQuality]||work.evidenceQuality||'без оценки качества';item.appendChild(text('div',timing+' · '+context+' · '+quality,'adaptive-session-block__detail'));list.appendChild(item)})}
    else notice.textContent='Выберите время, чтобы составить занятие.';applyAdaptiveDurationAccess();return}
  if(preview){adaptiveSessionPreview=session;adaptiveCurrentSession=null;adaptiveCurrentExecution=null;const gaps=session.weeklyBudgetSnapshot&&session.weeklyBudgetSnapshot.coverageGaps||[];notice.textContent='Предпросмотр: '+session.learningMinutes+' мин учёбы'+(session.breakMinutes?' и '+session.breakMinutes+' мин перерыва.':'.')+(gaps.length?' Для '+gaps.length+' навыков пока нет точного встроенного задания; их доля явно отмечена и направлена в ближайшую доступную практику, прежде всего того же раздела.':'')}else{adaptiveCurrentSession=session;adaptiveCurrentExecution=execution;adaptiveSessionPreview=null;const completed=execution&&execution.completedBlockIds&&execution.completedBlockIds.length||0;const feedback=adaptiveResultText(result);notice.textContent='Выполнено '+completed+' из '+session.blocks.length+' блоков. '+(feedback?feedback+'. ':'')+'Результат засчитывается только после подтверждения сервером.'}
  if(!preview){if(execution&&execution.readyToFinish)start.textContent='Завершить занятие';else{const current=(session.blocks||[]).find(function(block){return block.id===(execution&&execution.currentBlockId||session.currentBlockId)});start.textContent=current&&current.kind==='break'?'Засчитать перерыв и продолжить':'Начать следующий блок'}}
  previewButton.disabled=!preview;custom.disabled=!preview;document.querySelectorAll('input[name="adaptive_session_duration"]').forEach(function(input){input.disabled=!preview});
  const completedIds=new Set(execution&&execution.completedBlockIds||[]);
  const replacementAvailable=!preview&&adaptiveSessionReplacementAvailable(session,execution,adaptiveRuntimeSnapshot());
  (session.blocks||[]).forEach(function(block){
    const state=preview?'preview':completedIds.has(block.id)?'completed':block.id===(execution&&execution.currentBlockId)?'current':'pending';
    const item=document.createElement('li');item.dataset.state=state;item.className='adaptive-session-block';if(block.kind==='break')item.dataset.kind='break';
    item.appendChild(text('div',(state==='completed'?'✓ ':state==='current'?'Сейчас · ':'')+adaptiveSessionBlockTitle(block),'adaptive-session-block__title'));
    if(block.kind==='learning'){
      item.dataset.contentRef=block.contentRef;item.dataset.launchKind=block.launch.kind;
      const reasons=(block.reasonCodes||[]).map(function(code){return adaptiveSessionReasonLabels[code]||code}).join(' · ');
      item.appendChild(text('div',reasons,'adaptive-session-block__detail'));
      if(replacementAvailable){
        const controls=document.createElement('div');controls.dataset.adaptiveReplacementControls='true';controls.className='adaptive-replacement-controls';
        const reason=document.createElement('select');reason.id='adaptive_session_replacement_reason_'+block.id;reason.className='adaptive-replacement-controls__select';
        const reasonLabel=text('label','Почему изменить блок?','adaptive-replacement-controls__label');reasonLabel.htmlFor=reason.id;
        [['too_difficult','Слишком сложно'],['too_easy','Слишком легко'],['not_relevant','Не подходит тема'],['accessibility','Нужен другой формат']].forEach(function(option){const node=document.createElement('option');node.value=option[0];node.textContent=option[1];reason.appendChild(node)});
        const replace=document.createElement('button');replace.type='button';replace.textContent='Заменить';replace.className='adaptive-action adaptive-action--quiet';
        const exclude=document.createElement('button');exclude.type='button';exclude.textContent='Исключить этот блок';exclude.className='adaptive-action adaptive-action--quiet';
        async function adjustBlock(button,reasonValue){const authority=captureAdaptiveAuthority();if(!authority)return;
          replace.disabled=true;exclude.disabled=true;reason.disabled=true;notice.textContent=reasonValue==='excluded'?'Исключаем блок и сохраняем длительность занятия…':'Подбираем другой блок…';
          const key=button.dataset.pendingKey||sessionIdempotencyKey(reasonValue==='excluded'?'exclude':'replace');button.dataset.pendingKey=key;
          try{const result=await adaptivePostIdempotent('/api/v1/adaptive-learning/sessions/'+encodeURIComponent(session.id)+'/replace',{blockId:block.id,reason:reasonValue},key,authority);commitAdaptiveUi(authority,function(){delete button.dataset.pendingKey;drawAdaptiveSession(result.session);if(reasonValue==='excluded')notice.textContent='Блок исключён. Длительность занятия сохранена: вместо него добавлено другое полезное задание.';focusAdaptiveSessionAfterAdjustment()})}
          catch(error){commitAdaptiveUi(authority,function(){notice.textContent=apiMessage(error,'request')})}
          finally{commitAdaptiveUi(authority,function(){replace.disabled=false;exclude.disabled=false;reason.disabled=false})}
        }
        replace.addEventListener('click',function(){adjustBlock(replace,reason.value)});
        const exclusion={reason:'excluded'};
        exclude.addEventListener('click',function(){adjustBlock(exclude,exclusion.reason)});
        controls.appendChild(reasonLabel);controls.appendChild(reason);controls.appendChild(replace);controls.appendChild(exclude);item.appendChild(controls);
      }
    }
    list.appendChild(item);
  });
}

function bindAdaptiveSessionComposer(){
  const previewButton=document.getElementById('adaptive_session_preview');const createButton=document.getElementById('adaptive_session_create');const startButton=document.getElementById('adaptive_session_start');const custom=document.getElementById('adaptive_session_custom');const notice=document.getElementById('adaptive_session_notice');if(!previewButton||!createButton||!startButton||!custom||!notice||previewButton.dataset.bound)return;previewButton.dataset.bound='true';
  document.querySelectorAll('input[name="adaptive_session_duration"]').forEach(function(input){input.addEventListener('change',function(){custom.value='';adaptiveSessionPreview=null;createButton.hidden=true})});custom.addEventListener('input',function(){if(custom.value!=='')document.querySelectorAll('input[name="adaptive_session_duration"]').forEach(function(input){input.checked=false});adaptiveSessionPreview=null;createButton.hidden=true});
  previewButton.addEventListener('click',async function(){const duration=adaptiveSessionDuration();if(!validAdaptiveSessionDuration(duration)){notice.textContent='Выберите от 15 до 120 минут с шагом 5 минут.';custom.focus();return}const authority=captureAdaptiveAuthority();if(!authority)return;previewButton.disabled=true;notice.textContent='Составляем занятие по недельному плану…';try{const result=await adaptivePost('/api/v1/adaptive-learning/sessions/preview',{durationMinutes:duration},authority);commitAdaptiveUi(authority,function(){drawAdaptiveSession(result.preview,{preview:true})})}catch(error){commitAdaptiveUi(authority,function(){drawAdaptiveSession(null);notice.textContent=adaptiveCommercialMessage(error);if(['ADAPTIVE_FREE_DEMO_USED','ADAPTIVE_BASE_REQUIRED'].includes(String(error&&error.code)))showAdaptivePaywall(notice.textContent)})}finally{commitAdaptiveUi(authority,function(){previewButton.disabled=false;applyAdaptiveDurationAccess()})}});
  createButton.addEventListener('click',async function(){if(!adaptiveSessionPreview)return;const authority=captureAdaptiveAuthority();if(!authority)return;createButton.disabled=true;notice.textContent='Сохраняем занятие…';const key=createButton.dataset.pendingKey||sessionIdempotencyKey('create');createButton.dataset.pendingKey=key;try{await adaptivePostIdempotent('/api/v1/adaptive-learning/sessions',{durationMinutes:adaptiveSessionPreview.durationMinutes,previewFingerprint:adaptiveSessionPreview.previewFingerprint},key,authority);const current=await adaptiveGet('/api/v1/adaptive-learning/sessions/current',authority);commitAdaptiveUi(authority,function(){delete createButton.dataset.pendingKey;drawAdaptiveSession(current.session,{execution:current.execution})})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=adaptiveCommercialMessage(error);if(['ADAPTIVE_FREE_DEMO_USED','ADAPTIVE_BASE_REQUIRED'].includes(String(error&&error.code)))showAdaptivePaywall(notice.textContent)})}finally{commitAdaptiveUi(authority,function(){createButton.disabled=false})}});
  startButton.addEventListener('click',async function(){const session=adaptiveCurrentSession,execution=adaptiveCurrentExecution,authority=captureAdaptiveAuthority();if(!session||!execution||!authority)return;startButton.disabled=true;try{if(execution.readyToFinish){notice.textContent='Собираем итог занятия…';await finishAdaptiveSession(session,execution);return}const block=(session.blocks||[]).find(function(item){return item.id===execution.currentBlockId});if(!block)return;if(block.kind==='break'){notice.textContent='Перерыв засчитывается…';await advanceAdaptiveBreak(session,block,execution);return}document.querySelectorAll('[data-adaptive-replacement-controls="true"]').forEach(function(controls){controls.hidden=true});notice.textContent='Открываем точное задание…';if(!await beginAdaptiveBlock(session,block,execution))throw new Error('ADAPTIVE_ACTIVITY_LAUNCH_FAILED')}catch(error){commitAdaptiveUi(authority,function(){drawAdaptiveSession(session,{execution});notice.textContent='Не удалось продвинуть занятие. Проверьте сеть и повторите.'})}finally{commitAdaptiveUi(authority,function(){if(session===adaptiveCurrentSession&&execution===adaptiveCurrentExecution)startButton.disabled=false})}});
}

async function resumeAdaptiveSession(authority){if(!adaptiveAuthorityCurrent(authority))return;try{await resumeAdaptiveExecution();if(!adaptiveAuthorityCurrent(authority))return;const result=await adaptiveGet('/api/v1/adaptive-learning/sessions/current',authority);drawAdaptiveSession(result.session,{execution:result.execution,summary:result.summary,result:adaptiveRuntimeSnapshot().lastResult})}catch(error){if(!adaptiveAuthorityCurrent(authority))return;if(Number(error&&error.status)===404){const last=adaptiveRuntimeSnapshot().lastResult;if(!adaptiveAuthorityCurrent(authority))return;drawAdaptiveSession(null,{summary:last&&last.summary,result:last})}else{const notice=document.getElementById('adaptive_session_notice');if(notice)notice.textContent=apiMessage(error,'request')}}}

let adaptiveDiagnosticPayload=null,adaptiveDiagnosticBusy=false;
let adaptiveDiagnosticTimer=null,adaptiveDiagnosticClock=null;
let adaptiveDiagnosticReturn='scr1';
function diagnosticNode(id){return document.getElementById('adaptive_diagnostic_'+id)}
function diagnosticWorkspace(focused){
  focused=Boolean(focused&&!adaptiveGoalEditIntent);
  const route=document.getElementById('aisy-plan');if(route)route.dataset.diagnosticWorkspace=String(focused);
  const back=diagnosticNode('back');if(back){back.hidden=!focused;back.textContent=adaptiveDiagnosticReturn==='scr10'?'Вернуться в Прогресс':adaptiveDiagnosticReturn==='scr11'?'Вернуться в Профиль':adaptiveDiagnosticReturn==='aisy-practice'?'Вернуться в Практику':'Вернуться на Сегодня'}
}
function diagnosticPending(){return readDiagnosticPending(localStorage,currentUser)}
function diagnosticMessage(message){const notice=diagnosticNode('notice');if(notice)notice.textContent=message}
function diagnosticRestoreMessage(error){return [402,403,429].includes(Number(error?.status))?adaptiveCommercialMessage(error):'Не удалось восстановить диагностику. Проверь сеть и повтори проверку сохранения. Продолжим после сверки с сервером.'}
function diagnosticState(state,message){
  const section=document.getElementById('adaptive_diagnostic');if(!section)return;
  section.dataset.state=state;section.setAttribute('aria-busy',String(state==='sending'));
  const locked=['sending','unknown'].includes(state);
  const fieldset=diagnosticNode('question');if(fieldset)fieldset.disabled=locked;
  const submit=diagnosticNode('form')?.querySelector('button[type="submit"]');if(submit){submit.disabled=locked;submit.textContent=state==='sending'?'Сохраняем…':'Ответить'}
  ['start','complete'].forEach(function(id){const control=diagnosticNode(id);if(control)control.disabled=locked});
  const deep=document.getElementById('adaptive_deep_diagnostic_start');if(deep)deep.disabled=locked;
  const retry=diagnosticNode('retry');if(retry){retry.hidden=state!=='unknown';retry.disabled=state==='sending'}
  if(locked){section.hidden=false;diagnosticWorkspace(true);const actions=diagnosticNode('start_actions');if(actions)actions.hidden=true;const entry=diagnosticNode('entry');if(entry)entry.hidden=true}
  if(message)diagnosticMessage(message);
}
function renderDiagnosticFindings(payload){
  const profile=payload?.profile||adaptiveLatestOverview?.profile||{};
  const skills=Array.isArray(profile.skills)?profile.skills:[];
  const observed=skills.filter(function(skill){return Number(skill.independentEvidenceCount)>0});
  const strong=observed.filter(function(skill){return Number(skill.mastery)>=65}).sort((a,b)=>b.mastery-a.mastery).slice(0,2);
  const gaps=observed.filter(function(skill){return Number(skill.mastery)<65}).sort((a,b)=>a.mastery-b.mastery).slice(0,2);
  const findings=diagnosticNode('findings');if(findings){findings.replaceChildren();[
    ['Что уже получилось',strong.length?strong.map(skill=>skill.label).join('; ')+'. Это первые самостоятельные свидетельства.':'В этой проверке пока не выделилась устойчивая сильная сторона. Следующие задания помогут уточнить картину.'],
    ['Что потренировать',gaps.length?gaps.map(skill=>skill.label).join('; ')+'. План учтёт эти ответы при выборе практики.':'В проверенных навыках явный пробел пока не выделился. Проверим сохранение навыка в новых заданиях.'],
  ].forEach(function([heading,copy]){findings.appendChild(text('dt',heading));findings.appendChild(text('dd',copy))})}
  const answered=Number(payload?.diagnostic?.answeredItems)||Number(payload?.result?.answeredItems)||0;
  const summary=diagnosticNode('result_summary');if(summary)summary.textContent='Сохранено ответов: '+answered+'. Они помогут выбрать следующие задания.';
  const confidence=diagnosticNode('confidence');if(confidence)confidence.textContent=(profile.preliminary!==false?'Выводы пока предварительные: короткая выборка не подтверждает весь навык. ':'Профиль учитывает и другие сохранённые самостоятельные работы. ')+(skills.length>observed.length?'Часть навыков ещё не оценена — это не низкая оценка. ':'')+'Письмо и речь нужно проверить в собственных ответах. Это не уровень CEFR и не балл ЕГЭ.';
  const next=diagnosticNode('next');if(next)next.textContent=adaptiveLatestOverview?.goal?'Перейти к занятию':'Настроить цель';
}
function diagnosticDeadline(){
  clearTimeout(adaptiveDiagnosticTimer);adaptiveDiagnosticTimer=null;
  const node=diagnosticNode('deadline');const diagnostic=adaptiveDiagnosticPayload?.diagnostic;
  if(!node||!['in_progress','ready'].includes(diagnostic?.status)){if(node)node.hidden=true;return}
  const expires=Date.parse(diagnostic.expiresAt);if(!Number.isFinite(expires)){node.hidden=true;return}
  node.hidden=false;
  const instant=adaptiveDiagnosticClock?adaptiveDiagnosticClock.server+Date.now()-adaptiveDiagnosticClock.local:Date.now();
  const remaining=Math.max(0,Math.ceil((expires-instant)/1000));
  node.textContent='До завершения попытки: '+Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0')+'. Подтверждённые ответы сохранены.';
  if(!remaining){
    if(!adaptiveDiagnosticBusy&&document.getElementById('aisy-plan')?.classList.contains('on'))void reconcileAdaptiveDiagnostic(false);
    return;
  }
  adaptiveDiagnosticTimer=setTimeout(diagnosticDeadline,1000);
}
function drawAdaptiveDiagnostic(payload){
  adaptiveDiagnosticPayload=payload;
  const section=document.getElementById('adaptive_diagnostic');const title=diagnosticNode('title');const start=diagnosticNode('start');const form=diagnosticNode('form');const fieldset=diagnosticNode('question');const prompt=diagnosticNode('prompt');const choices=diagnosticNode('choices');const audio=diagnosticNode('audio');const complete=diagnosticNode('complete');const progress=diagnosticNode('progress');const label=diagnosticNode('progress_label');const timing=diagnosticNode('timing');
  if(!section||!start||!form||!fieldset||!prompt||!choices||!audio||!complete||!progress||!label||!timing)return;
  const diagnostic=payload?.diagnostic;const item=payload?.item;const status=diagnostic?.status;
  const live=['in_progress','ready'].includes(status);const expired=status==='expired';const completed=status==='completed';
  const depth=diagnostic?.depth==='deep'?'deep':'short';
  const pending=diagnosticPending();
  const state=live?'active':expired?'expired':completed?'result':'entry';
  section.hidden=!diagnostic;section.dataset.diagnosticId=diagnostic?.id||'';section.dataset.itemId=item?.id||'';
  section.dataset.illustrationMode=live?'quiet':'overview';
  if(live||expired)diagnosticWorkspace(true);
  const entry=diagnosticNode('entry');if(entry)entry.hidden=Boolean(live||expired||completed);
  const startActions=diagnosticNode('start_actions');if(startActions)startActions.hidden=live||completed;
  const allowed=adaptiveLatestOverview?.access||adaptiveAccessState;
  start.hidden=live||completed||!allowed?.capabilities?.[depth==='deep'?'deepDiagnostic':'shortDiagnostic']||(!expired&&!adaptiveDiagnosticDue(adaptiveLatestOverview));
  start.dataset.diagnosticDepth=depth;start.textContent=expired?'Начать новую попытку':'Начать короткую диагностику';
  const deep=document.getElementById('adaptive_deep_diagnostic_start');if(deep)deep.hidden=live||expired||completed||!allowed?.capabilities?.deepDiagnostic;
  const deepCopy=diagnosticNode('deep_copy');if(deepCopy)deepCopy.hidden=!deep||deep.hidden;
  if(title)title.textContent=completed?'Диагностика завершена':expired?'Время попытки истекло':depth==='deep'?'Глубокая диагностика':'Короткая диагностика';
  form.hidden=!item||status!=='in_progress';fieldset.disabled=form.hidden;complete.hidden=!live||!diagnostic?.canComplete;
  const result=diagnosticNode('result');if(result)result.hidden=!completed;
  progress.hidden=!live;const progressCaption=diagnosticNode('progress_caption');if(progressCaption)progressCaption.hidden=!live;
  timing.hidden=!live;
  if(live){const maxItems=Math.max(1,Number(diagnostic.maxItems)||1);progress.max=maxItems;progress.value=Math.max(0,Math.min(maxItems,Number(diagnostic.answeredItems)||0));label.textContent='Сохранено '+progress.value+' ответов · не больше '+maxItems;timing.textContent='Обычно около '+diagnostic.estimatedMinutes+' минут. Завершить нужно за '+diagnostic.deadlineMinutes+' минут после старта.'}
  choices.replaceChildren();audio.hidden=true;
  if(item&&!form.hidden){
    prompt.textContent=item.prompt;
    item.choices.forEach(function(choice){const option=document.createElement('label');option.className='aisy-choice adaptive-diagnostic-choice';const input=document.createElement('input');input.type='radio';input.name='adaptive_diagnostic_choice';input.value=choice.id;input.required=true;input.checked=pending?.kind==='answer'&&pending.diagnosticId===diagnostic.id&&pending.body.itemId===item.id&&pending.body.choiceId===choice.id;option.appendChild(input);option.appendChild(text('span',choice.label,'diagnostic-choice-copy'));choices.appendChild(option)});
    audio.hidden=item.presentation!=='audio'||!item.speechText;audio.dataset.speechText=item.speechText||'';
  }
  diagnosticState(state);
  diagnosticMessage(expired?'Незавершённая попытка не вошла в оценку навыков. Новая проверка начнётся с первого вопроса.':completed?'':diagnostic?.canComplete?'Ответов достаточно. Заверши проверку до окончания времени, чтобы сохранить результат.':item?(item.measurementNotice?item.measurementNotice+' ':'')+'Выбери один ответ. Подсказок и исправления после отправки нет.':status==='scheduled'?'Короткая диагностика поможет уточнить профиль и следующий шаг.':'');
  if(completed)renderDiagnosticFindings(payload);
  if(pending)diagnosticState('unknown',pending.kind==='answer'?'Выбор зафиксирован. Перед следующим вопросом нужно сверить сохранение с сервером.':'Исход отправки пока неизвестен. Проверим на сервере, сохранилась ли попытка.');
  diagnosticDeadline();
}

function focusAdaptiveDiagnosticStep(){requestAnimationFrame(function(){if(adaptiveGoalEditIntent)return;const form=diagnosticNode('form');const answer=form&&!form.hidden?form.querySelector('input[name="adaptive_diagnostic_choice"]:not(:disabled)'):null;const complete=diagnosticNode('complete');const title=diagnosticNode('title');const target=answer||complete&&!complete.hidden&&complete||title;if(target){target.focus();target.scrollIntoView({block:'nearest'})}})}
async function readCurrentDiagnostic(authority){
  const current=await boundedDiagnosticRequest(signal=>adaptiveBoundRequest(()=>apiGet('/api/v1/adaptive-learning/diagnostics/current',{...adaptiveOwnerHeaders(authority),signal}),authority));
  const server=apiResponseServerTime(current);adaptiveDiagnosticClock={server:Number.isFinite(server)?server:Date.now(),local:Date.now()};
  return current;
}
function acceptDiagnosticCurrent(current,authority){
  const pending=readDiagnosticPending(localStorage,authority.owner);
  if(diagnosticPendingDisposition(pending,current)==='settled')clearDiagnosticPending(localStorage,authority.owner,pending.key);
  drawAdaptiveDiagnostic(current);
}
async function openAdaptiveDiagnostic(expectedOwner,canCommit=()=>true){
  const authority=captureAdaptiveAuthority();if(!authority||!sameAdaptiveOwner(authority,expectedOwner))return;
  adaptiveGoalEditIntent=false;
  const payload=await adaptiveOverviewLoad;
  if(!canCommit()||!adaptiveAuthorityCurrent(authority)||window.__sub?.features?.adaptive_learning!==true||adaptiveGoalEditIntent)return;
  diagnosticWorkspace(true);
  if(!payload){diagnosticState('unknown',diagnosticNode('notice')?.textContent||'Не удалось восстановить диагностику. Проверь сеть и нажми «Проверить сохранение и продолжить».');return}
  drawAdaptiveDiagnostic(payload.currentDiagnostic);
  const entry=diagnosticNode('entry');if(entry&&!entry.hidden){const start=diagnosticNode('start');if(start&&!start.hidden){start.focus();entry.scrollIntoView({block:'start'})}}
  else focusAdaptiveDiagnosticStep();
}
async function reconcileAdaptiveDiagnostic(retryPending){
  const authority=captureAdaptiveAuthority();if(!authority||adaptiveDiagnosticBusy)return;
  if(retryPending)adaptiveGoalEditIntent=false;
  adaptiveDiagnosticBusy=true;diagnosticState('sending','Сверяем попытку с сервером…');
  try{
    const current=await readCurrentDiagnostic(authority);if(!adaptiveAuthorityCurrent(authority))return;
    acceptDiagnosticCurrent(current,authority);
    const pending=readDiagnosticPending(localStorage,authority.owner);
    if(pending&&retryPending){adaptiveDiagnosticBusy=false;await sendDiagnosticOperation(pending,authority);return}
    if(pending)diagnosticState('unknown','Сервер ещё не подтвердил отправку. Выбор сохранён на устройстве. Нажми «Проверить сохранение и продолжить»: повторится тот же запрос.');
    else if(current.diagnostic?.status==='completed'){const refreshed=await boundedDiagnosticRequest(signal=>adaptiveBoundRequest(()=>apiGet('/api/v1/adaptive-learning/overview',{...adaptiveOwnerHeaders(authority),signal}),authority));drawAdaptivePlan(refreshed);drawAdaptiveDiagnostic(current)}
  }catch(error){if(adaptiveAuthorityCurrent(authority))diagnosticState('unknown',diagnosticRestoreMessage(error))}
  finally{if(adaptiveOwnerGenerationCurrent(authority))adaptiveDiagnosticBusy=false}
}
async function sendDiagnosticOperation(operation,authority){
  if(!adaptiveAuthorityCurrent(authority)||adaptiveDiagnosticBusy)return;
  adaptiveDiagnosticBusy=true;diagnosticWorkspace(true);diagnosticState('sending',operation.kind==='start'?'Начинаем диагностику…':operation.kind==='complete'?'Сохраняем результат…':'Сохраняем выбранный ответ…');
  try{
    const result=await boundedDiagnosticRequest(signal=>adaptiveBoundRequest(()=>apiPostIdempotent(operation.path,operation.body,operation.key,adaptiveOwnerHeader(authority),{signal}),authority));
    if(!adaptiveAuthorityCurrent(authority))return;
    clearDiagnosticPending(localStorage,authority.owner,operation.key);
    const server=apiResponseServerTime(result);adaptiveDiagnosticClock={server:Number.isFinite(server)?server:Date.now(),local:Date.now()};
    if(result.profile&&adaptiveLatestOverview)drawAdaptivePlan({...adaptiveLatestOverview,profile:result.profile,plan:null});
    drawAdaptiveDiagnostic(result);
    if(operation.kind==='complete'){
      try{const refreshed=await boundedDiagnosticRequest(signal=>adaptiveBoundRequest(()=>apiGet('/api/v1/adaptive-learning/overview',{...adaptiveOwnerHeaders(authority),signal}),authority));drawAdaptivePlan(refreshed);drawAdaptiveDiagnostic(result)}catch(error){if(adaptiveAuthorityCurrent(authority))diagnosticMessage('Результат сохранён. План обновится при следующем подключении.')}
    }
    if(adaptiveAuthorityCurrent(authority))focusAdaptiveDiagnosticStep();
  }catch(error){
    if(!adaptiveAuthorityCurrent(authority))return;
    if(error?.code==='DIAGNOSTIC_TIME_EXPIRED'){
      clearDiagnosticPending(localStorage,authority.owner,operation.key);
      drawAdaptiveDiagnostic({...adaptiveDiagnosticPayload,diagnostic:{...adaptiveDiagnosticPayload?.diagnostic,id:operation.diagnosticId,status:'expired',canComplete:false},item:null});
    }else if([400,402,403,404,422,429].includes(Number(error?.status))){
      clearDiagnosticPending(localStorage,authority.owner,operation.key);drawAdaptiveDiagnostic(adaptiveDiagnosticPayload);diagnosticMessage(adaptiveCommercialMessage(error));
    }else{
      diagnosticState('unknown','Связь прервалась или ответ сервера задержался. Отправленный выбор зафиксирован. Проверим сохранение перед следующим вопросом.');
      adaptiveDiagnosticBusy=false;await reconcileAdaptiveDiagnostic(false);
    }
  }finally{if(adaptiveOwnerGenerationCurrent(authority))adaptiveDiagnosticBusy=false}
}
function prepareDiagnosticOperation(kind,body){
  const authority=captureAdaptiveAuthority();if(!authority||adaptiveDiagnosticBusy)return;
  adaptiveGoalEditIntent=false;
  if(diagnosticPending()){void reconcileAdaptiveDiagnostic(true);return}
  const diagnosticId=adaptiveDiagnosticPayload?.diagnostic?.id||'';
  const path=kind==='start'?'/api/v1/adaptive-learning/diagnostics/start':'/api/v1/adaptive-learning/diagnostics/'+encodeURIComponent(diagnosticId)+(kind==='answer'?'/answers':'/complete');
  try{const pending=saveDiagnosticPending(localStorage,authority.owner,{kind,body,path,diagnosticId,key:diagnosticIdempotencyKey(kind)});void sendDiagnosticOperation(pending,authority)}
  catch(_){diagnosticMessage('Не удалось сохранить отправку на устройстве. Освободи место или разреши хранение данных сайта и повтори. Ответ не отправлен.')}
}
function bindAdaptiveDiagnostic(){
  const section=document.getElementById('adaptive_diagnostic');const start=diagnosticNode('start');const deep=document.getElementById('adaptive_deep_diagnostic_start');const form=diagnosticNode('form');const complete=diagnosticNode('complete');const audio=diagnosticNode('audio');if(!section||!start||!deep||!form||!complete||!audio||section.dataset.bound)return;
  section.dataset.bound='true';
  start.addEventListener('click',function(){prepareDiagnosticOperation('start',start.dataset.diagnosticDepth==='deep'?{depth:'deep'}:{})});
  deep.addEventListener('click',function(){prepareDiagnosticOperation('start',{depth:'deep'})});
  form.addEventListener('submit',function(event){event.preventDefault();if(adaptiveDiagnosticBusy||diagnosticPending())return;const selected=form.querySelector('input[name="adaptive_diagnostic_choice"]:checked');if(!selected){diagnosticMessage('Выбери один ответ.');return}prepareDiagnosticOperation('answer',{itemId:section.dataset.itemId,choiceId:selected.value})});
  complete.addEventListener('click',function(){prepareDiagnosticOperation('complete',{})});
  diagnosticNode('retry')?.addEventListener('click',function(){void reconcileAdaptiveDiagnostic(true)});
  diagnosticNode('back')?.addEventListener('click',function(){window.speechSynthesis?.cancel();diagnosticWorkspace(false);nav(adaptiveDiagnosticReturn)});
  diagnosticNode('next')?.addEventListener('click',function(){diagnosticWorkspace(false);const destination=document.getElementById(adaptiveLatestOverview?.goal?'adaptive_session_composer':'adaptive_goal_form');if(!destination)return;destination.scrollIntoView({block:'start'});destination.querySelector('input,button')?.focus()});
  document.getElementById('adaptive_goal_next')?.addEventListener('click',function(){const destination=document.getElementById('adaptive_session_composer');if(!destination||destination.hidden)return;destination.scrollIntoView({block:'start'});destination.querySelector('input,button')?.focus()});
  audio.addEventListener('click',function(){if(!audio.dataset.speechText||!window.speechSynthesis||!window.SpeechSynthesisUtterance){diagnosticMessage('Озвучка недоступна в этом браузере.');return}window.speechSynthesis.cancel();const utterance=new window.SpeechSynthesisUtterance(audio.dataset.speechText);utterance.lang='en-US';window.speechSynthesis.speak(utterance)});
}
async function resumeAdaptiveDiagnostic(retention,authority){
  if(!adaptiveAuthorityCurrent(authority))return false;
  try{
    const current=await readCurrentDiagnostic(authority);
    acceptDiagnosticCurrent(current,authority);return current;
  }catch(error){
    if(!adaptiveAuthorityCurrent(authority))return false;
    const message=diagnosticRestoreMessage(error);
    diagnosticState('unknown',message);const notice=document.getElementById('adaptive_goal_notice');if(notice)notice.textContent=message;return false;
  }
}

function drawAdaptiveDetailedReport(payload){const report=payload&&payload.report;const root=document.getElementById('adaptive_report');const rows=document.getElementById('adaptive_report_rows');const orientation=document.getElementById('adaptive_orientation');const disclaimer=document.getElementById('adaptive_report_disclaimer');if(!report||!root||!rows||!orientation||!disclaimer)return;root.hidden=false;rows.replaceChildren();const guide=report.secondaryOrientation||{};const cefr=guide.cefr&&guide.cefr.range!=='insufficient_evidence'?guide.cefr.range:'пока недостаточно самостоятельных данных';orientation.textContent='Примерный языковой ориентир: CEFR '+cefr+'. Сессий в отчёте: '+report.totals.completedSessions+'.';(report.modules||[]).forEach(function(module){const row=document.createElement('tr');[['th',adaptiveModuleLabel(module.module)],['td',module.completedBlocks],['td',module.plannedMinutes],['td',module.independentEvidence],['td',module.assistedEvidence],['td',module.clientReportedEvidence]].forEach(function(cell,index){const node=text(cell[0],String(cell[1]));if(index===0)node.scope='row';row.appendChild(node)});rows.appendChild(row)});if(!(report.modules||[]).length){const row=document.createElement('tr');const cell=text('td','Завершите первое занятие — данные появятся здесь.');cell.colSpan=6;row.appendChild(cell);rows.appendChild(row)}disclaimer.textContent='Ориентир примерный и неофициальный: это не сертификат и не официальный результат экзамена.'}
function clearAdaptivePrivateUi(authority=adaptiveViewAuthority){
  if(authority&&(!sameAdaptiveOwner(authority,adaptiveViewAuthority)||(Number.isSafeInteger(authority.viewToken)&&authority.viewToken!==adaptiveViewToken)))return false;
  adaptiveLatestOverview=null;adaptiveGoalEditIntent=false;adaptiveDiagnosticBusy=false;adaptiveDiagnosticClock=null;clearTimeout(adaptiveDiagnosticTimer);diagnosticWorkspace(false);
  adaptiveAccessState=null;adaptiveSessionPreview=null;adaptiveCurrentSession=null;adaptiveCurrentExecution=null;
  ['progress_narrative_art','progress_history_art','progress_draft_art','adaptive_session_art'].forEach(function(id){const art=document.getElementById(id);if(art){art.hidden=true;art.replaceChildren()}});
  ['adaptive_target_score','adaptive_exam_date','adaptive_exam_year','adaptive_weekly_minutes'].forEach(function(id){const input=document.getElementById(id);if(input)input.value=''});
  refreshLearningGoalControls({showPreferences:false});
  ['adaptive_access_title','adaptive_access_copy','adaptive_plan_summary','adaptive_grammar_focus','adaptive_goal_notice','adaptive_goal_errors','adaptive_report_notice'].forEach(function(id){const node=document.getElementById(id);if(node)node.textContent=''});
  const grammarFocus=document.getElementById('adaptive_grammar_focus');if(grammarFocus)grammarFocus.hidden=true;
  const access=document.getElementById('adaptive_access');if(access)delete access.dataset.tier;
  const paywall=document.getElementById('adaptive_paywall');if(paywall)paywall.hidden=true;
  const paywallCopy=document.getElementById('adaptive_paywall_copy');if(paywallCopy)paywallCopy.textContent='';
  const deep=document.getElementById('adaptive_deep_diagnostic_start');if(deep)deep.hidden=true;
  const reportButton=document.getElementById('adaptive_detailed_report');if(reportButton){reportButton.dataset.locked='true';reportButton.textContent='Подробный отчёт · недоступен'}
  const forecast=document.getElementById('adaptive_forecast');if(forecast)forecast.hidden=true;
  ['adaptive_weekly_allocation','adaptive_plan_choices'].forEach(function(id){document.getElementById(id)?.replaceChildren()});
  drawAdaptiveSession(null);drawAdaptiveDiagnostic(null);
  const report=document.getElementById('adaptive_report');if(report)report.hidden=true;
  const rows=document.getElementById('adaptive_report_rows');if(rows)rows.replaceChildren();
  const orientation=document.getElementById('adaptive_orientation');if(orientation)orientation.textContent='';
  const disclaimer=document.getElementById('adaptive_report_disclaimer');if(disclaimer)disclaimer.textContent='';
  const recovery=document.getElementById('voice_recovery_map');if(recovery){recovery.replaceChildren();recovery.hidden=true}
  const recoveryScreen=document.getElementById('scr10');if(recoveryScreen){delete recoveryScreen.dataset.adaptiveRecoverySkillId;delete recoveryScreen.dataset.adaptiveRecoveryRepeatId;delete recoveryScreen.dataset.adaptiveRecoveryTaskId}
  const root=document.getElementById('adaptive_plan');if(root)root.querySelectorAll('input,select,textarea,button').forEach(function(control){control.disabled=false;delete control.dataset.adaptiveReadonlyDisabled});
  drawProgressNarrative(null,{source:'unavailable'});drawEvidenceProgressSummary(null,{source:'unavailable',unavailable:true});drawEgeMockDashboard(null);setAdaptiveReadOnly(true);
  ['p_streak','p_words'].forEach(function(id){const counter=document.getElementById(id);if(counter)counter.textContent='—'});
  adaptiveViewAuthority=null;adaptiveViewToken+=1;return true;
}
registerAuthorityReset(function(authority){clearAdaptivePrivateUi(authority)});
registerAuthorityReset(function(authority){if(!writingHistory.reset(authority))return;document.getElementById('progress_draft_list')?.replaceChildren();selectProgressTab('skills')});
function bindAdaptiveCommercial(){const button=document.getElementById('adaptive_detailed_report');const notice=document.getElementById('adaptive_report_notice');if(!button||!notice||button.dataset.bound)return;button.dataset.bound='true';button.addEventListener('click',async function(){const authority=captureAdaptiveAuthority();if(!authority)return;button.disabled=true;notice.textContent='Собираем подтверждённые результаты…';try{const payload=await adaptiveGet('/api/v1/adaptive-learning/reports/detailed',authority);commitAdaptiveUi(authority,function(){drawAdaptiveDetailedReport(payload);notice.textContent='Отчёт обновлён по последним завершённым занятиям.'})}catch(error){commitAdaptiveUi(authority,function(){notice.textContent=adaptiveCommercialMessage(error);if(String(error&&error.code)==='ADAPTIVE_PREMIUM_REQUIRED')showAdaptivePaywall(notice.textContent)})}finally{commitAdaptiveUi(authority,function(){button.disabled=false})}})}

async function loadAdaptiveOverview(overviewAuthority=beginAdaptiveView()){
  if(!adaptiveAuthorityCurrent(overviewAuthority))return;
  const root=document.getElementById('adaptive_plan');const form=document.getElementById('adaptive_goal_form');const notice=document.getElementById('adaptive_goal_notice');const errors=document.getElementById('adaptive_goal_errors');if(!root||!form||!notice||!errors)return;
  const planEnabled=window.__sub?.features?.adaptive_learning===true;root.hidden=!planEnabled;
  if(planEnabled){applyPreferredAdaptiveSessionDuration();bindLearningGoalControls();bindAdaptiveDiagnostic();bindAdaptiveSessionComposer();bindAdaptiveCommercial()}
  if(planEnabled&&!form.dataset.bound){
    form.dataset.bound='true';form.addEventListener('input',function(){delete form.dataset.pendingKey;errors.textContent=''});
    form.addEventListener('submit',async function(event){event.preventDefault();if(!form.reportValidity()){errors.textContent='Проверь целевой балл, дату для плана и доступное время в неделю.';return}let payload;try{payload=learningGoalPayload({targetScore:document.getElementById('adaptive_target_score').value,examDate:document.getElementById('adaptive_exam_date').value,examYear:document.getElementById('adaptive_exam_year')?.value||'',weeklyMinutes:document.getElementById('adaptive_weekly_minutes').value})}catch(error){errors.textContent=error.message;return}const button=form.querySelector('button[type="submit"]');button.disabled=true;errors.textContent='';notice.textContent='Сохраняем цель…';
      const key=form.dataset.pendingKey||goalIdempotencyKey();form.dataset.pendingKey=key;const goalAuthority=captureAdaptiveAuthority();if(!goalAuthority)return;
      try{const saved=await adaptivePut('/api/v1/adaptive-learning/goal',payload,{'Idempotency-Key':key,'X-EasyBoost-Expected-Owner':goalAuthority.owner},goalAuthority);delete form.dataset.pendingKey;drawAdaptivePlan(saved);try{const previous=readAdaptiveOverviewCacheSnapshot(localStorage,goalAuthority.owner,Date.now(),goalAuthority.ownerGeneration);const refreshed=await adaptiveGet('/api/v1/adaptive-learning/overview',goalAuthority);drawProgressNarrative(refreshed,{previousProfile:cachedComparisonProfile(previous,refreshed.profile)});drawEvidenceProgressSummary(refreshed.profile);drawAdaptivePlan(refreshed);drawEgeMockDashboard(refreshed.egeMock);await writeAdaptiveOverviewCache(localStorage,goalAuthority.owner,refreshed,Date.now(),goalAuthority.ownerGeneration)}catch(_){}if(!adaptiveAuthorityCurrent(goalAuthority))return;notice.textContent='Цель сохранена.'}
      catch(error){if(!adaptiveAuthorityCurrent(goalAuthority))return;errors.textContent=adaptiveCommercialMessage(error);notice.textContent='';if(['ADAPTIVE_FREE_DEMO_USED','ADAPTIVE_BASE_REQUIRED'].includes(String(error&&error.code)))showAdaptivePaywall(errors.textContent)}finally{if(adaptiveAuthorityCurrent(goalAuthority))button.disabled=Boolean(adaptiveAccessState&&adaptiveAccessState.tier==='free')}
    });
  }
  const previousSnapshot=readAdaptiveOverviewCacheSnapshot(localStorage,overviewAuthority.owner,Date.now(),overviewAuthority.ownerGeneration);
  try{const payload=await apiGet('/api/v1/adaptive-learning/overview',adaptiveOwnerHeaders(overviewAuthority));if(!adaptivePayloadOwned(payload,overviewAuthority))throw adaptiveOwnerError();drawProgressNarrative(payload,{previousProfile:cachedComparisonProfile(previousSnapshot,payload.profile)});drawEvidenceProgressSummary(payload.profile);drawEgeMockDashboard(payload.egeMock);void adaptiveGet('/api/v1/grammar/missions/history?limit=1',overviewAuthority).then(function(page){if(adaptiveAuthorityCurrent(overviewAuthority))drawEvidenceProgressSummary(payload.profile,{mission:page?.items?.[0]||null})}).catch(function(){});await writeAdaptiveOverviewCache(localStorage,overviewAuthority.owner,payload,Date.now(),overviewAuthority.ownerGeneration);if(!adaptiveAuthorityCurrent(overviewAuthority))return;if(!planEnabled)return;setAdaptiveReadOnly(false);drawAdaptivePlan(payload);notice.textContent='';if(payload.goal){await resumeAdaptiveSession(overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority))return}else drawAdaptiveSession(null);const currentDiagnostic=await resumeAdaptiveDiagnostic(payload.retention,overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority)||!currentDiagnostic)return;return {...payload,currentDiagnostic}}catch(error){if(!adaptiveAuthorityCurrent(overviewAuthority))return;if(!apiCanUseOfflineFallback(error)){if(apiIsAuthorityFailure(error)){await invalidateLearningAuthority(overviewAuthority);return}await clearAdaptiveOverviewCache(localStorage,overviewAuthority);if(!adaptiveAuthorityCurrent(overviewAuthority))return;clearAdaptivePrivateUi(overviewAuthority);drawProgressNarrative(null,{source:'unavailable'});drawEvidenceProgressSummary(null,{source:'unavailable',unavailable:true});drawEgeMockDashboard(null);if(planEnabled){setAdaptiveReadOnly(true);notice.textContent='Сессия изменилась. Обновите страницу и войдите снова.'}return}const cached=previousSnapshot;if(cached){drawProgressNarrative(cached.payload,{source:'offline',previousProfile:cached.previousProfile||null});drawEvidenceProgressSummary(cached.payload.profile,{source:'offline',savedAt:cached.savedAt});drawEgeMockDashboard(cached.payload.egeMock);if(!planEnabled)return;drawAdaptivePlan(cached.payload);drawAdaptiveSession(null);drawAdaptiveDiagnostic(null);setAdaptiveReadOnly(true);notice.textContent='Показан последний сохранённый план только для просмотра. Чтобы изменить цель или начать занятие, восстановите сеть.'}else{clearAdaptivePrivateUi(overviewAuthority);drawProgressNarrative(null,{source:'unavailable'});drawEvidenceProgressSummary(null,{source:'unavailable',unavailable:true});drawEgeMockDashboard(null);if(planEnabled)notice.textContent='План сейчас недоступен онлайн. Сохранённого плана для просмотра нет.'}}
}

async function submitRepeat(repeat,input,button,notice){
  const answer=String(input.value||'').trim();if(!answer){notice.textContent='Введите ответ.';input.focus();return}
  const authority=captureAdaptiveAuthority();if(!authority)return;
  button.disabled=true;notice.textContent='Проверяем новый пример…';
  try{
    const active=adaptiveRuntimeSnapshot().active;const adaptive=active&&active.activityId==='voice_tutor_recovery';const attemptId=button.dataset.attemptId||repeatAttemptId();button.dataset.attemptId=attemptId;
    const result=adaptive
      ?await completeAdaptiveVoiceTutorRepeat({repeatId:repeat.id,taskId:repeat.task_id,answer:answer,attemptId:attemptId})
      :await adaptivePost('/api/v1/voice-tutor/repeats/'+encodeURIComponent(repeat.id)+'/attempts',{attemptId:attemptId,taskId:repeat.task_id,answer:answer},authority);
    if(!adaptiveAuthorityCurrent(authority))return;
    delete button.dataset.attemptId;
    if(result&&result.queued){input.value='';notice.textContent='Ответ сохранён. Завершим блок после восстановления сети.';return}
    input.value='';notice.textContent=result.attempt&&result.attempt.passed?'Верно — перенос подтверждён.':'Навык нужно повторить ещё раз.';await renderRecoveryMap();
  }catch(error){commitAdaptiveUi(authority,function(){notice.textContent=apiMessage(error,'request')})}finally{commitAdaptiveUi(authority,function(){button.disabled=false})}
}

function drawRecoveryMap(payload){
  const root=document.getElementById('voice_recovery_map');if(!root)return;
  root.hidden=false;
  const view=progressModule.recoveryOverview(payload);root.replaceChildren();
  root.appendChild(text('h2','Карта освоенных ошибок'));
  const counts=text('div','В работе '+view.counts.open+' · восстановлено '+view.counts.recovered+' · снова проявилось '+view.counts.relapsed,'recovery-map__summary');root.appendChild(counts);
  const stats=document.createElement('div');stats.className='recovery-map__stats';
  [view.rateLabel,view.voiceLabel,view.dueLabel,view.potentialLabel].forEach(function(label){stats.appendChild(text('span',label,'recovery-map__stat'))});root.appendChild(stats);
  const skills=Array.isArray(payload&&payload.skills)?payload.skills:[];
  if(!skills.length)root.appendChild(text('div','После проверенного разбора здесь появятся навыки и повторы через 1 и 7 дней.','adaptive-copy'));
  skills.forEach(function(skill){const row=document.createElement('div');row.className='recovery-map__skill';const copy=document.createElement('div');copy.appendChild(text('div',skill.skill_label,'recovery-map__skill-title'));copy.appendChild(text('div','Потенциал: '+skill.potential_ege_points+' · '+recoveryStateLabel(skill.state),'recovery-map__skill-detail'));row.appendChild(copy);const status=text('span',recoveryStateLabel(skill.state),'profile-state');status.dataset.state=skill.state;row.appendChild(status);root.appendChild(row)});
  if(skills.length){const micro=text('div','Микропроверка: '+skills.map(function(skill){return skill.skill_label+' — '+(skill.initial_micro_check_passed?'пройдена':'нужна работа')}).join(' · '),'recovery-map__micro');root.appendChild(micro)}
  if(view.nextBest){const nextLabel=view.nextBest.skill_label||view.nextBest.skill_id;const nextAction=view.nextBest.type==='repeat'?'готовый повтор':'разбор навыка';root.appendChild(text('div','Следующий полезный разбор: '+nextLabel+' · '+nextAction,'adaptive-callout'))}
  const recoveryScreen=document.getElementById('scr10');const requestedSkill=recoveryScreen?.dataset.adaptiveRecoverySkillId||'';const requestedRepeat=recoveryScreen?.dataset.adaptiveRecoveryRepeatId||'';const requestedTask=recoveryScreen?.dataset.adaptiveRecoveryTaskId||'';
  const repeat=Array.isArray(payload&&payload.due_repeats)?payload.due_repeats.find(function(item){return (item.status==='due'||item.status==='overdue')&&(!requestedRepeat||item.id===requestedRepeat)&&(!requestedTask||item.task_id===requestedTask)&&(!requestedSkill||item.skill_id===requestedSkill)}):null;
  if(repeat){const form=document.createElement('form');form.className='recovery-map__repeat';form.appendChild(text('div','Следующий полезный повтор · '+(repeat.stage==='day_1'?'через 1 день':'через 7 дней'),'recovery-map__repeat-title'));form.appendChild(text('div',repeat.prompt,'recovery-map__repeat-prompt'));const input=document.createElement('input');input.type='text';input.maxLength=200;input.autocomplete='off';input.setAttribute('aria-label','Ответ на новый пример');form.appendChild(input);const button=document.createElement('button');button.type='submit';button.textContent='Проверить новый пример';button.className='adaptive-action adaptive-action--secondary adaptive-action--wide';form.appendChild(button);const notice=text('div','','adaptive-live');form.appendChild(notice);form.addEventListener('submit',function(event){event.preventDefault();submitRepeat(repeat,input,button,notice)});root.appendChild(form)}
  root.appendChild(text('div',view.notice,'adaptive-caption'));
}

async function renderRecoveryMap(){const root=document.getElementById('voice_recovery_map');if(!root)return;const recoveryAuthority=captureAdaptiveAuthority();if(!recoveryAuthority)return;try{const payload=await adaptiveGet('/api/v1/voice-tutor/recovery-map',recoveryAuthority);drawRecoveryMap(payload)}catch(error){if(!adaptiveAuthorityCurrent(recoveryAuthority))return;root.replaceChildren(text('h2','Карта освоенных ошибок'),text('div',apiMessage(error,'request'),'adaptive-copy'))}}

syncAdaptivePlanEntries();
registerStartHook(syncAdaptivePlanEntries);
registerRouteHook(function(id,previous){adaptiveGoalEditIntent=false;if(id==='aisy-plan'&&['scr1','scr10','scr11','aisy-practice'].includes(previous))adaptiveDiagnosticReturn=previous;if(id==='scr10')renderProgress();else{writingHistory.deactivate();grammarHistoryController?.clear()}if(id==='aisy-plan')renderAdaptivePlan()});
window.addEventListener('adaptive-recovery-launch',function(){renderRecoveryMap()});
window.addEventListener('adaptive-goal-edit',function(){if(window.__sub?.features?.adaptive_learning!==true||!document.getElementById('aisy-plan')?.classList.contains('on'))return;adaptiveGoalEditIntent=true;diagnosticWorkspace(false);requestAnimationFrame(function(){const input=document.getElementById('adaptive_target_score');if(!input||input.closest('[hidden]'))return;input.focus();input.scrollIntoView({block:'center'})})});

export {applyPreferredAdaptiveSessionDuration,drawAdaptiveDiagnostic,drawAdaptiveForecast,drawAdaptivePlan,drawAdaptiveSession,drawEgeMockDashboard,drawEvidenceProgressSummary,drawProgressNarrative,drawRecoveryMap,loadAdaptiveOverview,openAdaptiveDiagnostic,renderAdaptivePlan,renderProgress,renderRecoveryMap};
export {selectProgressTab};
